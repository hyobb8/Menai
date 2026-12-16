import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  buildRetryableMediaSrc,
  formatMediaLoadStatusText,
  getMediaRetryDelayMs,
  getMediaStallTimeoutMs,
  MAX_MEDIA_LOAD_RETRIES,
  MediaLoadStatus,
  MediaProbeOutcome,
  resolveMediaFailureText,
  SLOW_LOAD_BADGE_DELAY_MS,
} from '../lib/mediaLoadRetry';

interface UseMediaLoadRetryOptions {
  src: string;
  mediaRef?: React.RefObject<HTMLMediaElement | null>;
  isRemote?: boolean;
  stallTimeoutMs?: number;
  probeAccess?: () => Promise<MediaProbeOutcome>;
}

export function useMediaLoadRetry({
  src,
  mediaRef,
  isRemote = false,
  stallTimeoutMs,
  probeAccess,
}: UseMediaLoadRetryOptions) {
  const effectiveStallTimeoutMs =
    stallTimeoutMs !== undefined ? stallTimeoutMs : getMediaStallTimeoutMs(isRemote);

  const [status, setStatus] = useState<MediaLoadStatus>('loading');
  const [retryCount, setRetryCount] = useState(0);
  const [bustVersion, setBustVersion] = useState(0);
  const [showPendingBadge, setShowPendingBadge] = useState(false);
  const [failureMessage, setFailureMessage] = useState<string | null>(null);

  const statusRef = useRef<MediaLoadStatus>('loading');
  statusRef.current = status;
  const retryCountRef = useRef(0);
  retryCountRef.current = retryCount;
  const srcEpochRef = useRef(0);
  const isProbingRef = useRef(false);
  const stallTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const retryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const badgeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const probeAccessRef = useRef(probeAccess);
  probeAccessRef.current = probeAccess;
  const isRemoteRef = useRef(isRemote);
  isRemoteRef.current = isRemote;

  const clearAllTimers = useCallback(() => {
    if (stallTimerRef.current !== null) {
      clearTimeout(stallTimerRef.current);
      stallTimerRef.current = null;
    }
    if (retryTimerRef.current !== null) {
      clearTimeout(retryTimerRef.current);
      retryTimerRef.current = null;
    }
    if (badgeTimerRef.current !== null) {
      clearTimeout(badgeTimerRef.current);
      badgeTimerRef.current = null;
    }
  }, []);

  // Reset state cleanly whenever base media src changes
  useEffect(() => {
    srcEpochRef.current += 1;
    isProbingRef.current = false;
    clearAllTimers();
    statusRef.current = 'loading';
    retryCountRef.current = 0;
    setStatus('loading');
    setRetryCount(0);
    setBustVersion(0);
    setShowPendingBadge(false);
    setFailureMessage(null);

    badgeTimerRef.current = setTimeout(() => {
      badgeTimerRef.current = null;
      if (statusRef.current !== 'ready') {
        setShowPendingBadge(true);
      }
    }, SLOW_LOAD_BADGE_DELAY_MS);

    return () => {
      srcEpochRef.current += 1;
      clearAllTimers();
    };
  }, [clearAllTimers, src]);

  const failCleanly = useCallback((probe?: MediaProbeOutcome | null) => {
    clearAllTimers();
    statusRef.current = 'failed';
    setFailureMessage(resolveMediaFailureText(probe));
    setStatus('failed');
    setShowPendingBadge(true);
  }, [clearAllTimers]);

  const scheduleRetry = useCallback(() => {
    if (statusRef.current === 'ready' || retryTimerRef.current !== null || isProbingRef.current) {
      return;
    }
    if (stallTimerRef.current !== null) {
      clearTimeout(stallTimerRef.current);
      stallTimerRef.current = null;
    }

    const currentRetry = retryCountRef.current;
    if (currentRetry >= MAX_MEDIA_LOAD_RETRIES) {
      failCleanly();
      return;
    }

    const epochAtSchedule = srcEpochRef.current;
    const probeFn = probeAccessRef.current;

    const queueMediaReload = (nextRetry: number, delayMs: number) => {
      retryCountRef.current = nextRetry;
      statusRef.current = 'retrying';
      setRetryCount(nextRetry);
      setStatus('retrying');
      setShowPendingBadge(true);

      retryTimerRef.current = setTimeout(() => {
        retryTimerRef.current = null;
        if (srcEpochRef.current !== epochAtSchedule || statusRef.current === 'ready') return;
        setBustVersion((prev) => prev + 1);
      }, delayMs);
    };

    if (!probeFn) {
      queueMediaReload(currentRetry + 1, getMediaRetryDelayMs(currentRetry));
      return;
    }

    // Probe filesystem reachability with a bounded Rust timeout BEFORE wedging WebView2 asset:// streams
    isProbingRef.current = true;
    const nextRetry = currentRetry + 1;
    retryCountRef.current = nextRetry;
    statusRef.current = 'retrying';
    setRetryCount(nextRetry);
    setStatus('retrying');
    setShowPendingBadge(true);

    void probeFn()
      .then((probe) => {
        isProbingRef.current = false;
        if (srcEpochRef.current !== epochAtSchedule || statusRef.current === 'ready') return;

        if (probe.reachable) {
          retryTimerRef.current = setTimeout(() => {
            retryTimerRef.current = null;
            if (srcEpochRef.current !== epochAtSchedule || statusRef.current === 'ready') return;
            setBustVersion((prev) => prev + 1);
          }, getMediaRetryDelayMs(currentRetry));
          return;
        }

        // Wait once, verify reachability once, and avoid blind Chromium media.load() storms while offline
        if (currentRetry === 0) {
          retryTimerRef.current = setTimeout(() => {
            retryTimerRef.current = null;
            if (srcEpochRef.current !== epochAtSchedule || statusRef.current === 'ready') return;
            isProbingRef.current = true;
            void probeFn()
              .then((recheck) => {
                isProbingRef.current = false;
                if (srcEpochRef.current !== epochAtSchedule || statusRef.current === 'ready') return;
                if (recheck.reachable) {
                  setBustVersion((prev) => prev + 1);
                } else {
                  failCleanly(recheck);
                }
              })
              .catch(() => {
                isProbingRef.current = false;
                if (srcEpochRef.current === epochAtSchedule) {
                  failCleanly(probe);
                }
              });
          }, getMediaRetryDelayMs(0));
          return;
        }

        failCleanly(probe);
      })
      .catch(() => {
        isProbingRef.current = false;
        if (srcEpochRef.current === epochAtSchedule) {
          failCleanly();
        }
      });
  }, [failCleanly]);

  // Watchdog: if metadata/frame hasn't loaded within stallTimeoutMs while pending, probe & retry gently
  useEffect(() => {
    if (!src || effectiveStallTimeoutMs <= 0) return;
    if (status !== 'loading' && status !== 'retrying') return;
    if (retryTimerRef.current !== null || isProbingRef.current) return;

    if (stallTimerRef.current !== null) {
      clearTimeout(stallTimerRef.current);
    }

    stallTimerRef.current = setTimeout(() => {
      stallTimerRef.current = null;
      if (statusRef.current === 'ready' || isProbingRef.current) return;
      const el = mediaRef?.current;
      if (el && el.readyState >= 1) {
        statusRef.current = 'ready';
        setStatus('ready');
        setShowPendingBadge(false);
        return;
      }
      scheduleRetry();
    }, effectiveStallTimeoutMs);

    return () => {
      if (stallTimerRef.current !== null) {
        clearTimeout(stallTimerRef.current);
        stallTimerRef.current = null;
      }
    };
  }, [bustVersion, effectiveStallTimeoutMs, mediaRef, scheduleRetry, src, status]);

  const effectiveSrc = useMemo(
    () => buildRetryableMediaSrc(src, bustVersion),
    [bustVersion, src]
  );

  // Reload media once on retry attempts (> 0) for <video> / <audio> without redundant double load()
  useEffect(() => {
    if (bustVersion <= 0) return;
    const media = mediaRef?.current;
    if (!media) return;
    try {
      media.pause();
      media.src = effectiveSrc;
      media.load();
      void media.play().catch(() => {});
    } catch {
      // ignore playback interruption
    }
  }, [bustVersion, effectiveSrc, mediaRef]);

  const markReady = useCallback(() => {
    isProbingRef.current = false;
    clearAllTimers();
    statusRef.current = 'ready';
    setStatus('ready');
    setFailureMessage(null);
    setShowPendingBadge(false);
  }, [clearAllTimers]);

  const markError = useCallback(() => {
    if (statusRef.current === 'ready') return;
    scheduleRetry();
  }, [scheduleRetry]);

  const manualRetry = useCallback(() => {
    if (isProbingRef.current) return;
    clearAllTimers();
    const epochAtClick = srcEpochRef.current;
    const probeFn = probeAccessRef.current;
    retryCountRef.current = 0;
    statusRef.current = 'retrying';
    setRetryCount(0);
    setFailureMessage(null);
    setStatus('retrying');
    setShowPendingBadge(true);

    if (!probeFn) {
      setBustVersion((prev) => prev + 1);
      return;
    }

    isProbingRef.current = true;
    void probeFn()
      .then((probe) => {
        isProbingRef.current = false;
        if (srcEpochRef.current !== epochAtClick || statusRef.current === 'ready') return;
        if (probe.reachable) {
          setBustVersion((prev) => prev + 1);
        } else {
          failCleanly(probe);
        }
      })
      .catch(() => {
        isProbingRef.current = false;
        if (srcEpochRef.current === epochAtClick) {
          failCleanly();
        }
      });
  }, [clearAllTimers, failCleanly]);

  const statusText = useMemo(
    () => (showPendingBadge ? formatMediaLoadStatusText(status, retryCount, MAX_MEDIA_LOAD_RETRIES, failureMessage) : null),
    [failureMessage, retryCount, showPendingBadge, status]
  );

  return {
    effectiveSrc,
    status,
    retryCount,
    showPendingBadge,
    statusText,
    markReady,
    markError,
    manualRetry,
  };
}
