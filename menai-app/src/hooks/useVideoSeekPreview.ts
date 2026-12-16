import { useCallback, useEffect, useRef, useState } from 'react';
import {
  buildPrewarmSeekTargets,
  computePreviewFrameSize,
  PreviewSize,
  quantizePreviewTime,
  SeekTargetSpec,
  VideoFrameLruCache,
} from '../lib/videoSeekPreview';

interface UseVideoSeekPreviewOptions {
  enabled: boolean;
  disablePrewarm?: boolean;
  src?: string;
  duration: number;
  rotationDeg?: number;
  flipH?: boolean;
  flipV?: boolean;
}

export interface VideoSeekPreviewState {
  dataUrl: string | null;
  size: PreviewSize;
  isDecoding: boolean;
  unavailable: boolean;
}

interface ActiveSeekTarget {
  key: string;
  seekTime: number;
  isPrewarm: boolean;
  startedAt: number;
}

const DEBOUNCE_MS = 45;
const SEEK_TIMEOUT_MS = 4500;
const PREWARM_INITIAL_DELAY_MS = 800;
const PREWARM_STEP_GAP_MS = 250;
const PREWARM_SLOW_SEEK_CUTOFF_MS = 900;
const MAX_CACHED_FRAMES = 72;

export function useVideoSeekPreview({
  enabled,
  disablePrewarm = false,
  src,
  duration,
  rotationDeg = 0,
  flipH = false,
  flipV = false,
}: UseVideoSeekPreviewOptions) {
  const [previewState, setPreviewState] = useState<VideoSeekPreviewState>({
    dataUrl: null,
    size: { width: 176, height: 99 },
    isDecoding: false,
    unavailable: false,
  });

  const cacheRef = useRef<VideoFrameLruCache>(new VideoFrameLruCache(MAX_CACHED_FRAMES));
  const hiddenVideoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const isMetadataReadyRef = useRef(false);
  const isSeekingRef = useRef(false);
  const isHoverActiveRef = useRef(false);
  const unavailableRef = useRef(false);
  const prewarmAbortedRef = useRef(false);

  const activeTargetRef = useRef<ActiveSeekTarget | null>(null);
  const pendingTargetRef = useRef<{ key: string; seekTime: number } | null>(null);
  const prewarmQueueRef = useRef<SeekTargetSpec[]>([]);

  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const seekTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const prewarmTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const rotationRef = useRef(rotationDeg);
  rotationRef.current = rotationDeg;
  const flipHRef = useRef(flipH);
  flipHRef.current = flipH;
  const flipVRef = useRef(flipV);
  flipVRef.current = flipV;
  const srcRef = useRef(src);
  srcRef.current = src;
  const durationRef = useRef(duration);
  durationRef.current = duration;

  const clearTimers = useCallback(() => {
    if (debounceTimerRef.current !== null) {
      clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    if (seekTimeoutRef.current !== null) {
      clearTimeout(seekTimeoutRef.current);
      seekTimeoutRef.current = null;
    }
    if (prewarmTimerRef.current !== null) {
      clearTimeout(prewarmTimerRef.current);
      prewarmTimerRef.current = null;
    }
  }, []);

  const destroyHiddenVideo = useCallback(() => {
    clearTimers();
    isMetadataReadyRef.current = false;
    isSeekingRef.current = false;
    activeTargetRef.current = null;
    pendingTargetRef.current = null;
    prewarmQueueRef.current = [];

    const video = hiddenVideoRef.current;
    if (video) {
      video.onloadedmetadata = null;
      video.onseeked = null;
      video.onerror = null;
      try {
        video.pause();
        video.removeAttribute('src');
        video.load();
      } catch {
        // ignore cleanup errors
      }
      hiddenVideoRef.current = null;
    }
  }, [clearTimers]);

  // Reset decoder & cache whenever media source changes or preview is disabled
  useEffect(() => {
    cacheRef.current.clear();
    unavailableRef.current = false;
    prewarmAbortedRef.current = false;
    destroyHiddenVideo();
    setPreviewState({
      dataUrl: null,
      size: computePreviewFrameSize(16, 9, rotationRef.current),
      isDecoding: false,
      unavailable: false,
    });

    return () => {
      destroyHiddenVideo();
    };
  }, [destroyHiddenVideo, enabled, src]);

  // Clear cached transformed frames when rotation or flip changes
  useEffect(() => {
    cacheRef.current.clear();
    prewarmQueueRef.current = [];
    setPreviewState((prev) => ({
      ...prev,
      dataUrl: null,
      size: computePreviewFrameSize(
        hiddenVideoRef.current?.videoWidth || 16,
        hiddenVideoRef.current?.videoHeight || 9,
        rotationDeg
      ),
    }));
  }, [flipH, flipV, rotationDeg]);

  const drawVideoFrameToCache = useCallback((video: HTMLVideoElement, key: string) => {
    if (!video.videoWidth || !video.videoHeight) return null;

    const rot = ((rotationRef.current % 360) + 360) % 360;
    const size = computePreviewFrameSize(video.videoWidth, video.videoHeight, rot);

    let canvas = canvasRef.current;
    if (!canvas) {
      canvas = document.createElement('canvas');
      canvasRef.current = canvas;
    }
    canvas.width = size.width;
    canvas.height = size.height;

    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    ctx.save();
    ctx.clearRect(0, 0, size.width, size.height);
    ctx.translate(size.width / 2, size.height / 2);
    if (rot !== 0) {
      ctx.rotate((rot * Math.PI) / 180);
    }
    ctx.scale(flipHRef.current ? -1 : 1, flipVRef.current ? -1 : 1);

    const quarterTurn = rot === 90 || rot === 270;
    const drawW = quarterTurn ? size.height : size.width;
    const drawH = quarterTurn ? size.width : size.height;
    ctx.drawImage(video, -drawW / 2, -drawH / 2, drawW, drawH);
    ctx.restore();

    try {
      const dataUrl = canvas.toDataURL('image/jpeg', 0.78);
      const entry = { dataUrl, width: size.width, height: size.height };
      cacheRef.current.set(key, entry);
      return entry;
    } catch {
      unavailableRef.current = true;
      return null;
    }
  }, []);

  const executePendingSeekRef = useRef<() => void>(() => {});
  const scheduleNextPrewarmRef = useRef<(delayMs?: number) => void>(() => {});

  const ensureHiddenVideo = useCallback(() => {
    if (hiddenVideoRef.current) return hiddenVideoRef.current;
    if (!srcRef.current) return null;

    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.preload = 'metadata';
    video.crossOrigin = 'anonymous';

    video.onloadedmetadata = () => {
      isMetadataReadyRef.current = true;
      if (video.videoWidth && video.videoHeight) {
        const size = computePreviewFrameSize(video.videoWidth, video.videoHeight, rotationRef.current);
        setPreviewState((prev) => ({ ...prev, size }));
      }
      if (pendingTargetRef.current) {
        executePendingSeekRef.current();
      } else if (!disablePrewarm) {
        scheduleNextPrewarmRef.current(PREWARM_STEP_GAP_MS);
      }
    };

    video.onseeked = () => {
      if (seekTimeoutRef.current !== null) {
        clearTimeout(seekTimeoutRef.current);
        seekTimeoutRef.current = null;
      }
      isSeekingRef.current = false;

      const completed = activeTargetRef.current;
      activeTargetRef.current = null;

      if (completed) {
        const elapsedMs = performance.now() - completed.startedAt;
        if (completed.isPrewarm && elapsedMs > PREWARM_SLOW_SEEK_CUTOFF_MS) {
          prewarmAbortedRef.current = true;
          prewarmQueueRef.current = [];
        }

        const entry = drawVideoFrameToCache(video, completed.key);
        if (unavailableRef.current) {
          setPreviewState((prev) => ({
            ...prev,
            dataUrl: null,
            isDecoding: false,
            unavailable: true,
          }));
          pendingTargetRef.current = null;
          prewarmQueueRef.current = [];
          return;
        }

        if (entry && isHoverActiveRef.current && !completed.isPrewarm) {
          const latestPending = pendingTargetRef.current;
          setPreviewState((prev) => ({
            ...prev,
            dataUrl: entry.dataUrl,
            size: { width: entry.width, height: entry.height },
            isDecoding: Boolean(latestPending && latestPending.key !== completed.key),
          }));
        }
      }

      if (isHoverActiveRef.current && pendingTargetRef.current) {
        executePendingSeekRef.current();
      } else {
        setPreviewState((prev) => (prev.isDecoding ? { ...prev, isDecoding: false } : prev));
        if (!isHoverActiveRef.current && !prewarmAbortedRef.current && prewarmQueueRef.current.length > 0) {
          scheduleNextPrewarmRef.current(PREWARM_STEP_GAP_MS);
        }
      }
    };

    video.onerror = () => {
      if (seekTimeoutRef.current !== null) {
        clearTimeout(seekTimeoutRef.current);
        seekTimeoutRef.current = null;
      }
      isSeekingRef.current = false;
      unavailableRef.current = true;
      pendingTargetRef.current = null;
      activeTargetRef.current = null;
      prewarmQueueRef.current = [];
      setPreviewState((prev) => ({
        ...prev,
        isDecoding: false,
        unavailable: true,
      }));
    };

    video.src = srcRef.current;
    video.load();
    hiddenVideoRef.current = video;
    return video;
  }, [drawVideoFrameToCache]);

  const startSeek = useCallback(
    (target: { key: string; seekTime: number }, isPrewarm: boolean) => {
      const video = ensureHiddenVideo();
      if (!video || !isMetadataReadyRef.current) {
        return false;
      }

      activeTargetRef.current = {
        key: target.key,
        seekTime: target.seekTime,
        isPrewarm,
        startedAt: performance.now(),
      };
      isSeekingRef.current = true;

      if (seekTimeoutRef.current !== null) {
        clearTimeout(seekTimeoutRef.current);
      }
      seekTimeoutRef.current = setTimeout(() => {
        isSeekingRef.current = false;
        const timedOut = activeTargetRef.current;
        activeTargetRef.current = null;
        if (timedOut?.isPrewarm) {
          prewarmAbortedRef.current = true;
          prewarmQueueRef.current = [];
        }
        if (isHoverActiveRef.current && pendingTargetRef.current) {
          executePendingSeekRef.current();
        } else {
          setPreviewState((prev) => (prev.isDecoding ? { ...prev, isDecoding: false } : prev));
        }
      }, SEEK_TIMEOUT_MS);

      try {
        if (Math.abs(video.currentTime - target.seekTime) < 0.02 && video.readyState >= 2) {
          video.onseeked?.(new Event('seeked'));
        } else {
          video.currentTime = target.seekTime;
        }
      } catch {
        if (seekTimeoutRef.current !== null) {
          clearTimeout(seekTimeoutRef.current);
          seekTimeoutRef.current = null;
        }
        isSeekingRef.current = false;
        activeTargetRef.current = null;
      }
      return true;
    },
    [ensureHiddenVideo]
  );

  const executePendingSeek = useCallback(() => {
    if (!enabled || unavailableRef.current || isSeekingRef.current) return;

    const target = pendingTargetRef.current;
    if (!target) return;

    const cached = cacheRef.current.get(target.key);
    if (cached) {
      pendingTargetRef.current = null;
      if (isHoverActiveRef.current) {
        setPreviewState({
          dataUrl: cached.dataUrl,
          size: { width: cached.width, height: cached.height },
          isDecoding: false,
          unavailable: false,
        });
      }
      return;
    }

    if (!isMetadataReadyRef.current) {
      ensureHiddenVideo();
      return;
    }

    pendingTargetRef.current = null;
    startSeek(target, false);
  }, [enabled, ensureHiddenVideo, startSeek]);

  executePendingSeekRef.current = executePendingSeek;

  const scheduleNextPrewarm = useCallback(
    (delayMs = PREWARM_STEP_GAP_MS) => {
      if (prewarmTimerRef.current !== null) {
        clearTimeout(prewarmTimerRef.current);
        prewarmTimerRef.current = null;
      }
      if (
        !enabled ||
        disablePrewarm ||
        !srcRef.current ||
        unavailableRef.current ||
        prewarmAbortedRef.current ||
        isHoverActiveRef.current ||
        isSeekingRef.current ||
        prewarmQueueRef.current.length === 0
      ) {
        return;
      }

      prewarmTimerRef.current = setTimeout(() => {
        prewarmTimerRef.current = null;
        if (
          !enabled ||
          unavailableRef.current ||
          prewarmAbortedRef.current ||
          isHoverActiveRef.current ||
          isSeekingRef.current
        ) {
          return;
        }

        while (prewarmQueueRef.current.length > 0) {
          const next = prewarmQueueRef.current.shift()!;
          if (!cacheRef.current.has(next.key)) {
            if (!isMetadataReadyRef.current) {
              prewarmQueueRef.current.unshift(next);
              ensureHiddenVideo();
              return;
            }
            startSeek(next, true);
            return;
          }
        }
      }, delayMs);
    },
    [enabled, ensureHiddenVideo, startSeek]
  );

  scheduleNextPrewarmRef.current = scheduleNextPrewarm;

  // Gently pre-open metadata and warm sparse anchor thumbnails once duration is ready (skipped on remote/WebDAV mounts)
  useEffect(() => {
    if (
      !enabled ||
      disablePrewarm ||
      !src ||
      !Number.isFinite(duration) ||
      duration < 1.5 ||
      unavailableRef.current ||
      prewarmAbortedRef.current
    ) {
      return;
    }

    prewarmQueueRef.current = buildPrewarmSeekTargets(duration, 9);
    const timer = setTimeout(() => {
      if (!enabled || disablePrewarm || unavailableRef.current || prewarmAbortedRef.current || isHoverActiveRef.current) {
        return;
      }
      if (!hiddenVideoRef.current) {
        ensureHiddenVideo();
      } else if (isMetadataReadyRef.current) {
        scheduleNextPrewarm(PREWARM_STEP_GAP_MS);
      }
    }, PREWARM_INITIAL_DELAY_MS);

    return () => {
      clearTimeout(timer);
    };
  }, [disablePrewarm, duration, enabled, ensureHiddenVideo, flipH, flipV, rotationDeg, scheduleNextPrewarm, src]);

  const requestPreviewAt = useCallback(
    (timeSec: number) => {
      if (!enabled || !srcRef.current || !Number.isFinite(duration) || duration <= 0) {
        return;
      }

      isHoverActiveRef.current = true;
      if (prewarmTimerRef.current !== null) {
        clearTimeout(prewarmTimerRef.current);
        prewarmTimerRef.current = null;
      }

      const { bucketTime, seekTime } = quantizePreviewTime(timeSec, duration);
      const key = `${bucketTime}`;

      const cached = cacheRef.current.get(key);
      if (cached) {
        if (debounceTimerRef.current !== null) {
          clearTimeout(debounceTimerRef.current);
          debounceTimerRef.current = null;
        }
        pendingTargetRef.current = null;
        setPreviewState({
          dataUrl: cached.dataUrl,
          size: { width: cached.width, height: cached.height },
          isDecoding: false,
          unavailable: unavailableRef.current,
        });
        return;
      }

      if (unavailableRef.current) return;

      const nearest = cacheRef.current.findNearest(bucketTime, Math.max(4, duration * 0.2));
      pendingTargetRef.current = { key, seekTime };
      setPreviewState((prev) => ({
        ...prev,
        dataUrl: nearest?.dataUrl ?? prev.dataUrl ?? null,
        size: nearest ? { width: nearest.width, height: nearest.height } : prev.size,
        isDecoding: true,
      }));

      // Kick off metadata fetch immediately if not started yet
      if (!hiddenVideoRef.current) {
        ensureHiddenVideo();
      }

      if (debounceTimerRef.current !== null) {
        clearTimeout(debounceTimerRef.current);
      }
      debounceTimerRef.current = setTimeout(() => {
        debounceTimerRef.current = null;
        executePendingSeek();
      }, DEBOUNCE_MS);
    },
    [duration, enabled, ensureHiddenVideo, executePendingSeek]
  );

  const clearPreview = useCallback(() => {
    isHoverActiveRef.current = false;
    pendingTargetRef.current = null;
    if (debounceTimerRef.current !== null) {
      clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    setPreviewState((prev) => (prev.isDecoding ? { ...prev, isDecoding: false } : prev));
    if (!prewarmAbortedRef.current && prewarmQueueRef.current.length > 0) {
      scheduleNextPrewarm(PREWARM_STEP_GAP_MS);
    }
  }, [scheduleNextPrewarm]);

  return {
    previewState,
    requestPreviewAt,
    clearPreview,
  };
}
