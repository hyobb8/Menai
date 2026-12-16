import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { Loader2 } from 'lucide-react';
import { open, save } from '@tauri-apps/plugin-dialog';
import { useZoomPan } from '../../hooks/useZoomPan';
import { Minimap } from '../ui/Minimap';
import { CopyActionsConfig, CustomController, SeekStepSettings } from '../ui/CustomController';
import { MediaLoadStatusToast } from '../ui/MediaLoadStatusToast';
import { usePitchShifter } from '../../hooks/usePitchShifter';
import { useMediaLoadRetry } from '../../hooks/useMediaLoadRetry';
import {
  findCompanionSubtitle,
  probeMediaAccess,
  readBinaryFileBytes,
  writeBinaryFileBytes,
} from '../../lib/tauriUtils';
import {
  decodeSubtitleBytes,
  findActiveCues,
  parseSubtitleContent,
  SubtitleCue,
} from '../../lib/subtitles';
import type { RepeatMode } from '../../lib/playbackOrder';
import type { SubtitleOutlineStyle } from '../SettingsModal';

interface VideoViewerProps {
  src: string;
  path: string;
  fileName: string;
  fileSize?: number;
  isRemote?: boolean;
  imageRendering: string;
  onResolutionChange?: (res: { w: number; h: number }) => void;
  isFullscreen?: boolean;
  toggleFullscreen?: () => void;
  controlsVisible?: boolean;
  restoreState?: { currentTime: number; wasPlaying: boolean } | null;
  onRestoreConsumed?: () => void;
  pitchDisabled?: boolean;
  shortcutsDisabled?: boolean;
  registerMediaStateProvider?: (provider: (() => { currentTime: number; wasPlaying: boolean } | null) | null) => void;
  registerCopyImageDataProvider?: (provider: (() => Promise<Uint8Array | null>) | null) => void;
  seekSteps: SeekStepSettings;
  subtitleSettings: {
    enabled: boolean;
    fontSize: number;
    color: string;
    outline: SubtitleOutlineStyle;
  };
  onToggleSubtitleSetting: () => void;
  droppedSubtitlePath?: { path: string; nonce: number } | null;
  repeatMode: RepeatMode;
  shouldLoop?: boolean;
  onCycleRepeatMode: () => void;
  shuffle: boolean;
  onToggleShuffle: () => void;
  onMediaEnded: () => boolean | void;
  onPlayingStateChange?: (isPlaying: boolean) => void;
  onPrevTrack?: () => void;
  onNextTrack?: () => void;
  onRevealInFolder?: () => void;
  copyActions?: CopyActionsConfig;
  onNotify?: (message: string, tone?: 'success' | 'error') => void;
}

const getFileNameOnly = (fullPath: string): string => {
  const parts = fullPath.split(/[/\\]/);
  return parts[parts.length - 1] || fullPath;
};

const getBaseStem = (fileName: string): string => {
  const dot = fileName.lastIndexOf('.');
  return dot > 0 ? fileName.slice(0, dot) : fileName;
};

export const VideoViewer = ({
  src,
  path,
  fileName,
  fileSize,
  isRemote = false,
  imageRendering,
  onResolutionChange,
  isFullscreen,
  toggleFullscreen,
  controlsVisible,
  restoreState,
  onRestoreConsumed,
  pitchDisabled,
  shortcutsDisabled,
  registerMediaStateProvider,
  registerCopyImageDataProvider,
  seekSteps,
  subtitleSettings,
  onToggleSubtitleSetting,
  droppedSubtitlePath,
  repeatMode,
  shouldLoop,
  onCycleRepeatMode,
  shuffle,
  onToggleShuffle,
  onMediaEnded,
  onPlayingStateChange,
  onPrevTrack,
  onNextTrack,
  onRevealInFolder,
  copyActions,
  onNotify,
}: VideoViewerProps) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const mediaRef = useRef<HTMLVideoElement>(null);
  const estimatedFpsRef = useRef<number>(30);

  const [rotationDeg, setRotationDeg] = useState(0);
  const [flipH, setFlipH] = useState(false);
  const [flipV, setFlipV] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);

  const [subtitleFileName, setSubtitleFileName] = useState<string | null>(null);
  const [subtitleCues, setSubtitleCues] = useState<SubtitleCue[]>([]);
  const [subtitleSyncSec, setSubtitleSyncSec] = useState(0);
  const [playbackTimeSec, setPlaybackTimeSec] = useState(0);

  const {
    scale,
    pan,
    isDragging,
    resolution,
    fitScale,
    handleWheel,
    handlePointerDown,
    handlePointerMove,
    handlePointerUp,
    handleMediaLoad,
    handleZoomToggle,
    resetZoomPan,
    setPan,
    refitToViewport,
  } = useZoomPan(containerRef, rotationDeg);

  const probeCurrentFile = useCallback(() => probeMediaAccess(path), [path]);

  const {
    effectiveSrc,
    status: loadStatus,
    showPendingBadge,
    statusText,
    markReady,
    markError,
    manualRetry,
  } = useMediaLoadRetry({
    src,
    mediaRef,
    isRemote,
    probeAccess: probeCurrentFile,
  });

  const { pitchKey, setPitchKey, isDecoding, initAudio } = usePitchShifter(effectiveSrc, path, mediaRef, fileSize);

  useEffect(() => {
    setRotationDeg(0);
    setFlipH(false);
    setFlipV(false);
    setPlaybackTimeSec(0);
    estimatedFpsRef.current = 30;
    resetZoomPan();
  }, [src, resetZoomPan]);

  const currentSrcRef = useRef(effectiveSrc);
  currentSrcRef.current = effectiveSrc;

  useEffect(() => {
    const media = mediaRef.current;
    if (media && currentSrcRef.current && media.getAttribute('src') !== currentSrcRef.current) {
      media.src = currentSrcRef.current;
      media.load();
    }
    return () => {
      if (media) {
        media.pause();
        media.removeAttribute('src');
        media.load();
      }
    };
  }, []);

  useEffect(() => {
    if (resolution && onResolutionChange) {
      const quarter = Math.abs(rotationDeg % 180) === 90;
      onResolutionChange(quarter ? { w: resolution.h, h: resolution.w } : resolution);
    }
  }, [resolution, onResolutionChange, rotationDeg]);

  const loadSubtitleFile = useCallback(async (subPath: string, announce = false) => {
    const bytes = await readBinaryFileBytes(subPath);
    if (!bytes) {
      if (announce) onNotify?.('자막 파일을 읽지 못했습니다.', 'error');
      return;
    }
    const text = decodeSubtitleBytes(bytes);
    const name = getFileNameOnly(subPath);
    const cues = parseSubtitleContent(text, name);
    setSubtitleFileName(name);
    setSubtitleCues(cues);
    setSubtitleSyncSec(0);
    if (announce) {
      onNotify?.(cues.length > 0 ? `자막 로드됨: ${name} (${cues.length}개)` : `${name} (표시할 자막 없음)`);
    }
  }, [onNotify]);

  // Reset subtitle state immediately when video path changes
  useEffect(() => {
    setSubtitleFileName(null);
    setSubtitleCues([]);
    setSubtitleSyncSec(0);
  }, [path]);

  // Companion auto-load (for remote/WebDAV paths, defer directory scan until primary stream is ready)
  useEffect(() => {
    if (isRemote && loadStatus !== 'ready') return;
    let cancelled = false;

    const loadCompanion = async () => {
      const companion = await findCompanionSubtitle(path);
      if (cancelled || !companion) return;
      const bytes = await readBinaryFileBytes(companion);
      if (cancelled || !bytes) return;
      const text = decodeSubtitleBytes(bytes);
      const name = getFileNameOnly(companion);
      const cues = parseSubtitleContent(text, name);
      if (!cancelled && cues.length > 0) {
        setSubtitleFileName(name);
        setSubtitleCues(cues);
      }
    };

    void loadCompanion();
    return () => {
      cancelled = true;
    };
  }, [isRemote, loadStatus, path]);

  // Drag & drop subtitle onto active video
  useEffect(() => {
    if (!droppedSubtitlePath?.path) return;
    void loadSubtitleFile(droppedSubtitlePath.path, true);
  }, [droppedSubtitlePath, loadSubtitleFile]);

  const handleOpenSubtitleFile = useCallback(async () => {
    const selected = await open({
      multiple: false,
      filters: [
        {
          name: '자막 파일',
          extensions: ['srt', 'ass', 'ssa', 'vtt', 'smi', 'sami'],
        },
      ],
    });
    if (selected && typeof selected === 'string') {
      await loadSubtitleFile(selected, true);
    }
  }, [loadSubtitleFile]);

  // Estimate FPS via requestVideoFrameCallback & keep crisp time for subtitles
  useEffect(() => {
    const video = mediaRef.current as (HTMLVideoElement & {
      requestVideoFrameCallback?: (cb: (now: number, meta: { mediaTime: number }) => void) => number;
      cancelVideoFrameCallback?: (handle: number) => void;
    }) | null;
    if (!video) return;

    let rvfcId: number | null = null;
    let lastMediaTime: number | null = null;

    const onFrame = (_now: number, meta: { mediaTime: number }) => {
      setPlaybackTimeSec(meta.mediaTime);
      if (lastMediaTime !== null) {
        const dt = meta.mediaTime - lastMediaTime;
        if (dt > 0.005 && dt < 0.25) {
          const instantFps = 1 / dt;
          if (instantFps >= 10 && instantFps <= 240) {
            estimatedFpsRef.current = estimatedFpsRef.current * 0.7 + instantFps * 0.3;
          }
        }
      }
      lastMediaTime = meta.mediaTime;
      if (video.requestVideoFrameCallback) {
        rvfcId = video.requestVideoFrameCallback(onFrame);
      }
    };

    if (video.requestVideoFrameCallback) {
      rvfcId = video.requestVideoFrameCallback(onFrame);
    }

    const onTimeUpdate = () => setPlaybackTimeSec(video.currentTime);
    video.addEventListener('timeupdate', onTimeUpdate);
    video.addEventListener('seeked', onTimeUpdate);

    return () => {
      video.removeEventListener('timeupdate', onTimeUpdate);
      video.removeEventListener('seeked', onTimeUpdate);
      if (rvfcId !== null && video.cancelVideoFrameCallback) {
        video.cancelVideoFrameCallback(rvfcId);
      }
    };
  }, [src]);

  useEffect(() => {
    if (!registerMediaStateProvider) return;

    registerMediaStateProvider(() => {
      const media = mediaRef.current;
      if (!media) return null;

      const currentTime = Number.isFinite(media.currentTime) ? media.currentTime : 0;
      const wasPlaying = !media.paused && !media.ended;
      media.pause();

      return { currentTime, wasPlaying };
    });

    return () => registerMediaStateProvider(null);
  }, [registerMediaStateProvider]);

  const captureCurrentVideoFramePng = useCallback(async (): Promise<Uint8Array | null> => {
    const video = mediaRef.current;
    if (!video || !video.videoWidth || !video.videoHeight) {
      return null;
    }

    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;

    const context = canvas.getContext('2d', { alpha: false });
    if (!context) {
      return null;
    }

    context.drawImage(video, 0, 0, canvas.width, canvas.height);

    const blob = await new Promise<Blob | null>((resolve) => {
      canvas.toBlob((nextBlob) => resolve(nextBlob), 'image/png');
    });

    if (!blob) {
      return null;
    }

    return new Uint8Array(await blob.arrayBuffer());
  }, []);

  useEffect(() => {
    if (!registerCopyImageDataProvider) return;
    registerCopyImageDataProvider(captureCurrentVideoFramePng);
    return () => registerCopyImageDataProvider(null);
  }, [captureCurrentVideoFramePng, registerCopyImageDataProvider]);

  const handleSaveCurrentFrame = useCallback(async () => {
    const pngBytes = await captureCurrentVideoFramePng();
    if (!pngBytes) {
      onNotify?.('현재 프레임을 캡처하지 못했습니다.', 'error');
      return;
    }
    const targetPath = await save({
      defaultPath: `${getBaseStem(fileName)}_frame.png`,
      filters: [{ name: 'PNG 이미지', extensions: ['png'] }],
    });
    if (!targetPath) return;

    const ok = await writeBinaryFileBytes(targetPath, pngBytes);
    onNotify?.(ok ? '현재 프레임이 PNG로 저장되었습니다.' : '프레임 저장에 실패했습니다.', ok ? 'success' : 'error');
  }, [captureCurrentVideoFramePng, fileName, onNotify]);

  const handleStepFrame = useCallback((delta: -1 | 1) => {
    const video = mediaRef.current;
    if (!video) return;
    if (!video.paused) {
      video.pause();
    }
    const fps = estimatedFpsRef.current > 0 ? estimatedFpsRef.current : 30;
    const step = 1 / fps;
    const maxDur = Number.isFinite(video.duration) ? video.duration : Infinity;
    const next = Math.max(0, Math.min(maxDur, video.currentTime + delta * step));
    video.currentTime = next;
    setPlaybackTimeSec(next);
  }, []);

  const togglePIP = useCallback(async () => {
    if (mediaRef.current) {
      try {
        if (document.pictureInPictureElement) await document.exitPictureInPicture();
        else await mediaRef.current.requestPictureInPicture();
      } catch (err) {
        console.error(err);
      }
    }
  }, []);

  const handleRotateCCW = useCallback(() => {
    const next = (rotationDeg + 270) % 360;
    setRotationDeg(next);
    refitToViewport(next);
  }, [refitToViewport, rotationDeg]);

  const handleRotateCW = useCallback(() => {
    const next = (rotationDeg + 90) % 360;
    setRotationDeg(next);
    refitToViewport(next);
  }, [refitToViewport, rotationDeg]);

  const handleResetTransform = useCallback(() => {
    setRotationDeg(0);
    setFlipH(false);
    setFlipV(false);
    refitToViewport(0);
  }, [refitToViewport]);

  // Windows SMTC / MediaSession integration
  useEffect(() => {
    if (!('mediaSession' in navigator)) return;
    try {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: fileName,
        artist: 'Menai Video',
      });
      navigator.mediaSession.playbackState = isPlaying ? 'playing' : 'paused';

      const setHandler = (action: MediaSessionAction, handler: MediaSessionActionHandler | null) => {
        try {
          navigator.mediaSession.setActionHandler(action, handler);
        } catch {
          // ignore unsupported actions
        }
      };

      setHandler('play', () => {
        void mediaRef.current?.play();
      });
      setHandler('pause', () => {
        mediaRef.current?.pause();
      });
      setHandler('stop', () => {
        if (mediaRef.current) {
          mediaRef.current.pause();
          mediaRef.current.currentTime = 0;
        }
      });
      setHandler('previoustrack', onPrevTrack ?? null);
      setHandler('nexttrack', onNextTrack ?? null);
      setHandler('seekbackward', (details) => {
        if (!mediaRef.current) return;
        const offset = details.seekOffset ?? seekSteps.shift;
        mediaRef.current.currentTime = Math.max(0, mediaRef.current.currentTime - offset);
      });
      setHandler('seekforward', (details) => {
        if (!mediaRef.current) return;
        const offset = details.seekOffset ?? seekSteps.shift;
        const dur = Number.isFinite(mediaRef.current.duration) ? mediaRef.current.duration : Infinity;
        mediaRef.current.currentTime = Math.min(dur, mediaRef.current.currentTime + offset);
      });
    } catch {
      // ignore MediaSession errors
    }
  }, [fileName, isPlaying, onNextTrack, onPrevTrack, seekSteps.shift]);

  const activeCues = useMemo(() => {
    if (!subtitleSettings.enabled || subtitleCues.length === 0) return [];
    return findActiveCues(subtitleCues, playbackTimeSec, subtitleSyncSec);
  }, [playbackTimeSec, subtitleCues, subtitleSettings.enabled, subtitleSyncSec]);

  const subtitleOutlineStyle = useMemo<React.CSSProperties>(() => {
    if (subtitleSettings.outline === 'outline') {
      return {
        textShadow:
          '-1.5px -1.5px 0 #000, 1.5px -1.5px 0 #000, -1.5px 1.5px 0 #000, 1.5px 1.5px 0 #000, 0 2px 6px rgba(0,0,0,0.9)',
      };
    }
    if (subtitleSettings.outline === 'shadow') {
      return {
        textShadow: '0 2px 8px rgba(0,0,0,0.95), 0 0 3px rgba(0,0,0,0.9)',
      };
    }
    return {};
  }, [subtitleSettings.outline]);

  const innerTransform = `rotate(${rotationDeg}deg) scaleX(${flipH ? -1 : 1}) scaleY(${flipV ? -1 : 1})`;

  return (
    <div
      className="absolute inset-0 w-full h-full overflow-hidden touch-none select-none"
      ref={containerRef}
      onWheel={(e) => handleWheel(e, false)}
      onPointerDown={(e) => handlePointerDown(e, false)}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      onContextMenu={(e) => e.preventDefault()}
    >
      {isDecoding && (
        <div className="absolute inset-0 bg-black/60 flex flex-col items-center justify-center z-[60] backdrop-blur-sm">
          <Loader2 className="w-10 h-10 text-blue-500 animate-spin mb-4" />
          <span className="text-white font-medium tracking-widest">오디오 디코딩 중...</span>
        </div>
      )}

      <div
        className="absolute"
        style={{
          width: resolution ? `${resolution.w}px` : '100%',
          height: resolution ? `${resolution.h}px` : '100%',
          left: resolution ? '50%' : '0',
          top: resolution ? '50%' : '0',
          transform: resolution
            ? `translate(calc(-50% + ${pan.x}px), calc(-50% + ${pan.y}px)) scale(${scale})`
            : `translate(${pan.x}px, ${pan.y}px) scale(${scale})`,
          cursor: scale > fitScale ? (isDragging ? 'grabbing' : 'grab') : 'default',
          willChange: 'transform',
          transformOrigin: 'center center',
        }}
      >
        <div
          className="w-full h-full"
          style={{
            transform: innerTransform,
            transformOrigin: 'center center',
          }}
        >
          <video
            ref={mediaRef}
            src={effectiveSrc}
            crossOrigin="anonymous"
            autoPlay
            loop={shouldLoop ?? repeatMode === 'one'}
            onEnded={(e) => {
              if (!(shouldLoop ?? repeatMode === 'one')) {
                const shouldReplayCurrent = onMediaEnded();
                if (shouldReplayCurrent) {
                  const media = e.currentTarget;
                  media.currentTime = 0;
                  void media.play().catch(() => {});
                }
              }
            }}
            onPlay={initAudio}
            onCanPlay={markReady}
            onError={markError}
            className="w-full h-full object-contain pointer-events-none select-none"
            style={{ imageRendering: imageRendering as React.CSSProperties['imageRendering'] }}
            draggable={false}
            onDragStart={(e) => e.preventDefault()}
            onLoadedMetadata={(e) => {
              markReady();
              handleMediaLoad(e.currentTarget.videoWidth, e.currentTarget.videoHeight);
              if (restoreState) {
                const media = e.currentTarget;
                media.currentTime = Math.min(
                  restoreState.currentTime,
                  Number.isFinite(media.duration) ? media.duration : restoreState.currentTime
                );
                if (restoreState.wasPlaying) {
                  void media.play();
                }
                onRestoreConsumed?.();
              }
            }}
          />
        </div>
      </div>

      <MediaLoadStatusToast
        visible={showPendingBadge}
        status={loadStatus}
        statusText={statusText}
        onRetry={manualRetry}
      />

      {activeCues.length > 0 && (
        <div
          className={`pointer-events-none absolute left-1/2 -translate-x-1/2 z-20 max-w-[85vw] px-4 text-center transition-all duration-200 ${
            controlsVisible ? 'bottom-24' : 'bottom-8'
          }`}
        >
          <div
            className={`inline-block whitespace-pre-wrap font-semibold leading-snug ${
              subtitleSettings.outline === 'box' ? 'bg-black/75 backdrop-blur-sm px-4 py-1.5 rounded-lg' : ''
            }`}
            style={{
              fontSize: `${subtitleSettings.fontSize}px`,
              color: subtitleSettings.color,
              ...subtitleOutlineStyle,
            }}
          >
            {activeCues.map((cue) => cue.text).join('\n')}
          </div>
        </div>
      )}

      {loadStatus === 'ready' && effectiveSrc && (
        <Minimap
          currentMediaUrl={effectiveSrc}
          isImage={false}
          isVideo={true}
          resolution={resolution}
          scale={scale}
          pan={pan}
          fitScale={fitScale}
          containerWidth={containerRef.current?.clientWidth || 1}
          containerHeight={containerRef.current?.clientHeight || 1}
          setPan={setPan}
          rotationDeg={rotationDeg}
          flipH={flipH}
          flipV={flipV}
        />
      )}

      <CustomController
        isVideo={true}
        previewSrc={effectiveSrc}
        isMediaReady={loadStatus === 'ready'}
        isRemote={isRemote}
        isFullscreen={isFullscreen}
        toggleFullscreen={toggleFullscreen}
        controlsVisible={controlsVisible}
        togglePIP={togglePIP}
        handleZoomToggle={() => handleZoomToggle(false)}
        mediaRef={mediaRef}
        onStateChange={({ isPlaying: nextPlaying }) => {
          setIsPlaying(nextPlaying);
          onPlayingStateChange?.(nextPlaying);
        }}
        pitchKey={pitchKey}
        onPitchChange={setPitchKey}
        pitchDisabled={pitchDisabled}
        shortcutsDisabled={shortcutsDisabled}
        seekSteps={seekSteps}
        onStepFrame={handleStepFrame}
        repeatMode={repeatMode}
        onCycleRepeatMode={onCycleRepeatMode}
        shuffle={shuffle}
        onToggleShuffle={onToggleShuffle}
        subtitleMenu={{
          fileName: subtitleFileName,
          cueCount: subtitleCues.length,
          enabled: subtitleSettings.enabled,
          syncOffsetSec: subtitleSyncSec,
          onToggleEnabled: onToggleSubtitleSetting,
          onAdjustSync: (delta) => setSubtitleSyncSec((prev) => Number((prev + delta).toFixed(1))),
          onResetSync: () => setSubtitleSyncSec(0),
          onOpenSubtitleFile: () => {
            void handleOpenSubtitleFile();
          },
        }}
        transformControls={{
          rotationDeg,
          flipH,
          flipV,
          onRotateCCW: handleRotateCCW,
          onRotateCW: handleRotateCW,
          onFlipH: () => setFlipH((prev) => !prev),
          onFlipV: () => setFlipV((prev) => !prev),
          onReset: handleResetTransform,
          canSaveToFile: false,
        }}
        onSaveVideoFrame={() => {
          void handleSaveCurrentFrame();
        }}
        onRevealInFolder={onRevealInFolder}
        copyActions={copyActions}
      />
    </div>
  );
};
