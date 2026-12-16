import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Camera,
  Captions,
  Check,
  Copy,
  FileText,
  FlipHorizontal2,
  FlipVertical2,
  Folder,
  FolderOpen,
  Link2,
  Loader2,
  Maximize,
  Minimize,
  MoreHorizontal,
  Pause,
  PictureInPicture,
  Play,
  Repeat,
  Repeat1,
  RotateCcw,
  RotateCw,
  Save,
  Shuffle,
  StepBack,
  StepForward,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  DEFAULT_VOLUME_STEP,
  FINE_VOLUME_STEP,
  formatVolumeOsdLabel,
  normalizeVolume,
  readStoredVolume,
  stepVolume,
} from '../../lib/volumeControl';
import {
  clampTooltipLeftPx,
  computeSeekHoverPosition,
  formatPreviewTimestamp,
} from '../../lib/videoSeekPreview';
import { useVideoSeekPreview } from '../../hooks/useVideoSeekPreview';
import type { RepeatMode } from '../../lib/playbackOrder';
import type { GifPlaybackState } from '../viewers/GifCanvasPlayer';

export interface SeekStepSettings {
  ctrl: number;
  shift: number;
  ctrlShift: number;
}

export interface SubtitleControllerConfig {
  fileName: string | null;
  cueCount: number;
  enabled: boolean;
  syncOffsetSec: number;
  onToggleEnabled: () => void;
  onAdjustSync: (deltaSec: number) => void;
  onResetSync: () => void;
  onOpenSubtitleFile: () => void;
}

export interface LyricsControllerConfig {
  hasLyrics: boolean;
  visible: boolean;
  onToggle: () => void;
}

export interface TransformControllerConfig {
  rotationDeg: number;
  flipH: boolean;
  flipV: boolean;
  onRotateCCW: () => void;
  onRotateCW: () => void;
  onFlipH: () => void;
  onFlipV: () => void;
  onReset: () => void;
  canSaveToFile?: boolean;
  isSaving?: boolean;
  onSaveToFile?: () => void;
}

export interface CopyActionsConfig {
  onCopyFileName: () => void;
  onCopyFilePath: () => void;
  onCopyFolderPath: () => void;
  pixelCopyLabel?: string | null;
  onCopyPixelsOnly?: () => void;
}

interface CustomControllerProps {
  isVideo: boolean;
  previewSrc?: string;
  isMediaReady?: boolean;
  isRemote?: boolean;
  isFullscreen?: boolean;
  toggleFullscreen?: () => void;
  togglePIP?: () => void;
  handleZoomToggle?: (force?: boolean) => void;
  mediaRef?: React.RefObject<HTMLMediaElement | null>;
  onStateChange?: (state: { isPlaying: boolean }) => void;
  pitchKey?: number;
  onPitchChange?: (key: number) => void;
  pitchDisabled?: boolean;
  showMediaControls?: boolean;
  controlsVisible?: boolean;
  shortcutsDisabled?: boolean;
  seekSteps?: SeekStepSettings;
  onStepFrame?: (delta: -1 | 1) => void;
  repeatMode?: RepeatMode;
  onCycleRepeatMode?: () => void;
  shuffle?: boolean;
  onToggleShuffle?: () => void;
  subtitleMenu?: SubtitleControllerConfig;
  lyricsToggle?: LyricsControllerConfig;
  transformControls?: TransformControllerConfig;
  onSaveVideoFrame?: () => void;
  onRevealInFolder?: () => void;
  copyActions?: CopyActionsConfig;
  gifState?: GifPlaybackState;
  onGifTogglePlay?: () => void;
  onGifSeekFrame?: (frame: number) => void;
  onGifSetRate?: (rate: number) => void;
}

const DEFAULT_SEEK_STEPS: SeekStepSettings = {
  ctrl: 1,
  shift: 10,
  ctrlShift: 30,
};

export const CustomController = ({
  isVideo,
  previewSrc,
  isMediaReady = true,
  isRemote = false,
  isFullscreen,
  toggleFullscreen,
  togglePIP,
  handleZoomToggle,
  mediaRef,
  onStateChange,
  pitchKey,
  onPitchChange,
  pitchDisabled = false,
  showMediaControls = true,
  controlsVisible = true,
  shortcutsDisabled = false,
  seekSteps = DEFAULT_SEEK_STEPS,
  onStepFrame,
  repeatMode = 'none',
  onCycleRepeatMode,
  shuffle = false,
  onToggleShuffle,
  subtitleMenu,
  lyricsToggle,
  transformControls,
  onSaveVideoFrame,
  onRevealInFolder,
  copyActions,
  gifState,
  onGifTogglePlay,
  onGifSeekFrame,
  onGifSetRate,
}: CustomControllerProps) => {
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(() => readStoredVolume(localStorage.getItem('menai_volume')));
  const [isMuted, setIsMuted] = useState(() => localStorage.getItem('menai_muted') === 'true');
  const [playbackRate, setPlaybackRate] = useState(() => Number(localStorage.getItem('menai_playbackRate') ?? 1));
  const [isSpaceHeldUI, setIsSpaceHeldUI] = useState(false);
  const [volumeOsd, setVolumeOsd] = useState<{ volume: number; muted: boolean } | null>(null);
  const [actionOsd, setActionOsd] = useState<string | null>(null);
  const [openMenu, setOpenMenu] = useState<'none' | 'rate' | 'pitch' | 'subtitle' | 'more'>('none');
  const [seekHover, setSeekHover] = useState<{
    timeSec: number;
    frameIndex?: number;
    centerX: number;
    barWidth: number;
  } | null>(null);

  const spaceHoldTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const volumeOsdTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const actionOsdTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isSpaceHeldRef = useRef(false);
  const wasPlayingBeforeSeek = useRef(false);
  const rootMenuRef = useRef<HTMLDivElement>(null);
  const seekBarRef = useRef<HTMLDivElement>(null);
  const isSeekDraggingRef = useRef(false);
  const isPointerInsideSeekRef = useRef(false);

  const isGifAnimated = Boolean(gifState?.isAnimated && !showMediaControls);
  const hasAnyPlaybackBar = showMediaControls || isGifAnimated;

  const { previewState, requestPreviewAt, clearPreview } = useVideoSeekPreview({
    enabled: isVideo && showMediaControls && isMediaReady && Boolean(previewSrc),
    disablePrewarm: Boolean(isRemote),
    src: previewSrc,
    duration,
    rotationDeg: transformControls?.rotationDeg ?? 0,
    flipH: transformControls?.flipH ?? false,
    flipV: transformControls?.flipV ?? false,
  });

  useEffect(() => {
    setSeekHover(null);
    clearPreview();
  }, [clearPreview, previewSrc]);

  useEffect(() => {
    if ((!controlsVisible && openMenu === 'none') || openMenu !== 'none') {
      setSeekHover(null);
      clearPreview();
    }
  }, [clearPreview, controlsVisible, openMenu]);

  useEffect(() => {
    const media = mediaRef?.current;
    if (!media) return;

    const handleLoadedMetadata = () => {
      setDuration(Number.isFinite(media.duration) ? media.duration : 0);
      media.volume = volume;
      media.muted = isMuted;
      media.playbackRate = playbackRate;
    };

    const handleDurationChange = () => {
      setDuration(Number.isFinite(media.duration) ? media.duration : 0);
    };
    const handleEmptied = () => {
      setDuration(0);
      setCurrentTime(0);
    };
    const handleTimeUpdate = () => setCurrentTime(media.currentTime);
    const handlePlay = () => {
      setIsPlaying(true);
      onStateChange?.({ isPlaying: true });
    };
    const handlePause = () => {
      setIsPlaying(false);
      onStateChange?.({ isPlaying: false });
    };
    const handleVolumeChange = () => {
      setVolume(media.volume);
      setIsMuted(media.muted);
    };
    const handleRateChange = () => {
      if (!isSpaceHeldRef.current) {
        setPlaybackRate(media.playbackRate);
      }
    };

    media.addEventListener('loadedmetadata', handleLoadedMetadata);
    media.addEventListener('durationchange', handleDurationChange);
    media.addEventListener('emptied', handleEmptied);
    media.addEventListener('timeupdate', handleTimeUpdate);
    media.addEventListener('play', handlePlay);
    media.addEventListener('pause', handlePause);
    media.addEventListener('volumechange', handleVolumeChange);
    media.addEventListener('ratechange', handleRateChange);

    if (media.readyState >= 1) {
      handleLoadedMetadata();
    }
    setIsPlaying(!media.paused);

    return () => {
      media.removeEventListener('loadedmetadata', handleLoadedMetadata);
      media.removeEventListener('durationchange', handleDurationChange);
      media.removeEventListener('emptied', handleEmptied);
      media.removeEventListener('timeupdate', handleTimeUpdate);
      media.removeEventListener('play', handlePlay);
      media.removeEventListener('pause', handlePause);
      media.removeEventListener('volumechange', handleVolumeChange);
      media.removeEventListener('ratechange', handleRateChange);
    };
  }, [isMuted, mediaRef, onStateChange, playbackRate, volume]);

  const showVolumeOsd = useCallback((nextVolume: number, nextMuted: boolean) => {
    setVolumeOsd({ volume: nextVolume, muted: nextMuted });
    if (volumeOsdTimer.current) {
      clearTimeout(volumeOsdTimer.current);
    }
    volumeOsdTimer.current = setTimeout(() => {
      setVolumeOsd(null);
    }, 1200);
  }, []);

  const showActionOsd = useCallback((label: string) => {
    setActionOsd(label);
    if (actionOsdTimer.current) {
      clearTimeout(actionOsdTimer.current);
    }
    actionOsdTimer.current = setTimeout(() => {
      setActionOsd(null);
    }, 1100);
  }, []);

  useEffect(() => {
    return () => {
      if (volumeOsdTimer.current) clearTimeout(volumeOsdTimer.current);
      if (actionOsdTimer.current) clearTimeout(actionOsdTimer.current);
      if (spaceHoldTimer.current) clearTimeout(spaceHoldTimer.current);
    };
  }, []);

  useEffect(() => {
    if (openMenu === 'none') return;
    const handleOutsidePointerDown = (event: PointerEvent) => {
      if (rootMenuRef.current && !rootMenuRef.current.contains(event.target as Node)) {
        setOpenMenu('none');
      }
    };
    window.addEventListener('pointerdown', handleOutsidePointerDown);
    return () => window.removeEventListener('pointerdown', handleOutsidePointerDown);
  }, [openMenu]);

  const togglePlay = useCallback((event?: React.MouseEvent) => {
    event?.stopPropagation();
    if (isGifAnimated) {
      onGifTogglePlay?.();
      return;
    }
    if (!mediaRef?.current) return;

    if (mediaRef.current.paused) {
      void mediaRef.current.play();
    } else {
      mediaRef.current.pause();
    }
  }, [isGifAnimated, mediaRef, onGifTogglePlay]);

  const toggleMute = useCallback((event?: React.MouseEvent) => {
    event?.stopPropagation();
    if (!mediaRef?.current) return;

    const nextMuted = !isMuted;
    let nextVolume = volume;
    if (!nextMuted && volume === 0) {
      nextVolume = 0.5;
      setVolume(nextVolume);
      mediaRef.current.volume = nextVolume;
      localStorage.setItem('menai_volume', String(nextVolume));
    }

    mediaRef.current.muted = nextMuted;
    setIsMuted(nextMuted);
    localStorage.setItem('menai_muted', String(nextMuted));
    showVolumeOsd(nextVolume, nextMuted);
  }, [isMuted, mediaRef, showVolumeOsd, volume]);

  const adjustVolume = useCallback((direction: 'up' | 'down', step: number) => {
    const next = stepVolume(volume, isMuted, direction, step);
    setVolume(next.volume);
    setIsMuted(next.muted);
    localStorage.setItem('menai_volume', String(next.volume));
    localStorage.setItem('menai_muted', String(next.muted));

    if (mediaRef?.current) {
      mediaRef.current.volume = next.volume;
      mediaRef.current.muted = next.muted;
    }

    showVolumeOsd(next.volume, next.muted);
  }, [isMuted, mediaRef, showVolumeOsd, volume]);

  const cyclePlaybackRate = useCallback(() => {
    if (isGifAnimated && gifState && onGifSetRate) {
      const gifRates = [0.5, 1, 1.5, 2, 3];
      const nextRate = gifRates[(gifRates.indexOf(gifState.playbackRate) + 1) % gifRates.length];
      onGifSetRate(nextRate);
      showActionOsd(`GIF ${nextRate}x`);
      return;
    }
    const rates = [1, 1.5, 2, 2.5, 3];
    const nextRate = rates[(rates.indexOf(playbackRate) + 1) % rates.length];
    setPlaybackRate(nextRate);
    localStorage.setItem('menai_playbackRate', String(nextRate));
    if (mediaRef?.current) {
      mediaRef.current.playbackRate = nextRate;
    }
    showActionOsd(`${nextRate}x`);
  }, [gifState, isGifAnimated, mediaRef, onGifSetRate, playbackRate, showActionOsd]);

  const handleVolumeInput = useCallback((event: React.ChangeEvent<HTMLInputElement>) => {
    event.stopPropagation();
    const nextVolume = normalizeVolume(parseFloat(event.target.value));
    const nextMuted = nextVolume <= 0;
    setVolume(nextVolume);
    setIsMuted(nextMuted);
    localStorage.setItem('menai_volume', String(nextVolume));
    localStorage.setItem('menai_muted', String(nextMuted));

    if (!mediaRef?.current) return;

    mediaRef.current.volume = nextVolume;
    mediaRef.current.muted = nextMuted;
  }, [mediaRef]);

  const seekBySeconds = useCallback((deltaSeconds: number) => {
    const media = mediaRef?.current;
    if (!media) return;
    const targetDuration = Number.isFinite(media.duration) ? media.duration : duration;
    const baseTime = Number.isFinite(media.currentTime) ? media.currentTime : currentTime;
    const nextTime = Math.max(0, Math.min(targetDuration || 0, baseTime + deltaSeconds));
    media.currentTime = nextTime;
    setCurrentTime(nextTime);
    const sign = deltaSeconds >= 0 ? '+' : '';
    const formattedDelta = Number.isInteger(deltaSeconds) ? `${sign}${deltaSeconds}초` : `${sign}${deltaSeconds.toFixed(1)}초`;
    showActionOsd(formattedDelta);
  }, [currentTime, duration, mediaRef, showActionOsd]);

  const handleSeek = useCallback((event: React.ChangeEvent<HTMLInputElement>) => {
    event.stopPropagation();
    const nextVal = parseFloat(event.target.value);
    if (isGifAnimated) {
      onGifSeekFrame?.(Math.round(nextVal));
      return;
    }
    setCurrentTime(nextVal);
    if (mediaRef?.current) {
      mediaRef.current.currentTime = nextVal;
    }
  }, [isGifAnimated, mediaRef, onGifSeekFrame]);

  const updateSeekHoverFromClientX = useCallback((clientX: number) => {
    const barEl = seekBarRef.current;
    if (!barEl) return;
    const rect = barEl.getBoundingClientRect();
    if (rect.width <= 0) return;

    if (showMediaControls) {
      if (!Number.isFinite(duration) || duration <= 0) return;
      const pos = computeSeekHoverPosition(clientX, rect.left, rect.width, duration);
      setSeekHover({
        timeSec: pos.timeSec,
        centerX: pos.centerX,
        barWidth: rect.width,
      });
      if (isVideo && previewSrc) {
        requestPreviewAt(pos.timeSec);
      }
      return;
    }

    if (isGifAnimated && gifState && gifState.totalFrames > 0) {
      const maxFrame = Math.max(1, gifState.totalFrames - 1);
      const pos = computeSeekHoverPosition(clientX, rect.left, rect.width, maxFrame);
      setSeekHover({
        timeSec: 0,
        frameIndex: Math.round(pos.timeSec) + 1,
        centerX: pos.centerX,
        barWidth: rect.width,
      });
    }
  }, [duration, gifState, isGifAnimated, isVideo, previewSrc, requestPreviewAt, showMediaControls]);

  const dismissSeekHover = useCallback(() => {
    setSeekHover(null);
    clearPreview();
  }, [clearPreview]);

  const handleSeekKeyDown = useCallback((event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;

    event.preventDefault();
    event.stopPropagation();

    const direction = event.key === 'ArrowRight' ? 1 : -1;
    if (isGifAnimated) {
      onStepFrame?.(direction);
      return;
    }

    let skipAmount = seekSteps.ctrl;
    if (event.ctrlKey && event.shiftKey) skipAmount = seekSteps.ctrlShift;
    else if (event.shiftKey) skipAmount = seekSteps.shift;
    else if (event.ctrlKey) skipAmount = seekSteps.ctrl;
    else skipAmount = 1;

    seekBySeconds(skipAmount * direction);
  }, [isGifAnimated, onStepFrame, seekBySeconds, seekSteps]);

  const handleFrameStepAction = useCallback((delta: -1 | 1) => {
    if (!onStepFrame) return;
    onStepFrame(delta);
    showActionOsd(delta > 0 ? '+1 프레임' : '-1 프레임');
  }, [onStepFrame, showActionOsd]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (shortcutsDisabled) return;
      if (event.target instanceof HTMLInputElement) {
        if (event.target.type !== 'range') return;
        const sliderKind = event.target.dataset.sliderKind;
        if (sliderKind === 'rate' || sliderKind === 'pitch') return;
      }
      if (event.target instanceof HTMLTextAreaElement) return;

      if ((event.key === '[' || event.code === 'BracketLeft') && !event.ctrlKey && !event.altKey && !event.metaKey) {
        if (onStepFrame) {
          event.preventDefault();
          handleFrameStepAction(-1);
          return;
        }
      }
      if ((event.key === ']' || event.code === 'BracketRight') && !event.ctrlKey && !event.altKey && !event.metaKey) {
        if (onStepFrame) {
          event.preventDefault();
          handleFrameStepAction(1);
          return;
        }
      }

      if ((event.key === ',' || event.code === 'Comma') && !event.ctrlKey && !event.altKey && !event.metaKey) {
        if (isVideo && subtitleMenu?.fileName) {
          event.preventDefault();
          subtitleMenu.onAdjustSync(-0.1);
          showActionOsd(`자막 싱크 ${(subtitleMenu.syncOffsetSec - 0.1).toFixed(1)}s`);
          return;
        }
      }
      if ((event.key === '.' || event.code === 'Period') && !event.ctrlKey && !event.altKey && !event.metaKey) {
        if (isVideo && subtitleMenu?.fileName) {
          event.preventDefault();
          subtitleMenu.onAdjustSync(0.1);
          showActionOsd(`자막 싱크 ${(subtitleMenu.syncOffsetSec + 0.1).toFixed(1)}s`);
          return;
        }
      }

      switch (event.key) {
        case 'Enter':
          if (event.altKey) break;
          if (handleZoomToggle) {
            event.preventDefault();
            handleZoomToggle(false);
          }
          break;
        case ' ':
          if (!hasAnyPlaybackBar) break;
          event.preventDefault();
          if (showMediaControls && event.repeat && !isSpaceHeldRef.current) {
            spaceHoldTimer.current = setTimeout(() => {
              isSpaceHeldRef.current = true;
              setIsSpaceHeldUI(true);
              if (mediaRef?.current) {
                mediaRef.current.playbackRate = playbackRate * 2;
              }
            }, 300);
          }
          break;
        case 'm':
        case 'M':
          if (!showMediaControls) break;
          event.preventDefault();
          toggleMute();
          break;
        case 'p':
        case 'P':
          if (!showMediaControls || !togglePIP) break;
          event.preventDefault();
          togglePIP();
          break;
        case 'r':
        case 'R':
          if (!hasAnyPlaybackBar) break;
          event.preventDefault();
          cyclePlaybackRate();
          break;
        case 's':
        case 'S':
          if (event.ctrlKey || event.altKey || event.metaKey) break;
          if (isVideo && subtitleMenu) {
            event.preventDefault();
            subtitleMenu.onToggleEnabled();
            showActionOsd(subtitleMenu.enabled ? '자막 끄기' : '자막 켜기');
          }
          break;
        case 'l':
        case 'L':
          if (event.ctrlKey || event.altKey || event.metaKey) break;
          if (lyricsToggle?.hasLyrics) {
            event.preventDefault();
            lyricsToggle.onToggle();
          }
          break;
        case 'ArrowUp':
        case 'ArrowDown':
          if (!showMediaControls || event.altKey || event.metaKey) break;
          event.preventDefault();
          adjustVolume(
            event.key === 'ArrowUp' ? 'up' : 'down',
            event.ctrlKey ? FINE_VOLUME_STEP : DEFAULT_VOLUME_STEP
          );
          break;
        case 'ArrowLeft':
        case 'ArrowRight': {
          if (!showMediaControls) break;
          // Plain ArrowLeft/ArrowRight switches files in MediaViewer (unless seekbar slider has focus).
          if (!event.ctrlKey && !event.shiftKey) break;
          if (event.altKey || event.metaKey) break;
          event.preventDefault();
          event.stopPropagation();

          let skipAmount = seekSteps.ctrl;
          if (event.ctrlKey && event.shiftKey) skipAmount = seekSteps.ctrlShift;
          else if (event.shiftKey) skipAmount = seekSteps.shift;

          const direction = event.key === 'ArrowRight' ? 1 : -1;
          seekBySeconds(skipAmount * direction);
          break;
        }
      }
    };

    const handleKeyUp = (event: KeyboardEvent) => {
      if (shortcutsDisabled) return;
      if (event.target instanceof HTMLInputElement && event.target.type !== 'range') return;
      if (event.target instanceof HTMLTextAreaElement) return;
      if (event.key !== ' ') return;
      if (!hasAnyPlaybackBar) return;

      event.preventDefault();
      if (spaceHoldTimer.current) {
        clearTimeout(spaceHoldTimer.current);
      }

      if (isSpaceHeldRef.current) {
        isSpaceHeldRef.current = false;
        setIsSpaceHeldUI(false);
        if (mediaRef?.current) {
          mediaRef.current.playbackRate = playbackRate;
        }
      } else {
        togglePlay();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
    };
  }, [
    adjustVolume,
    cyclePlaybackRate,
    handleFrameStepAction,
    handleZoomToggle,
    hasAnyPlaybackBar,
    isVideo,
    lyricsToggle,
    mediaRef,
    onStepFrame,
    playbackRate,
    seekBySeconds,
    seekSteps,
    shortcutsDisabled,
    showActionOsd,
    showMediaControls,
    subtitleMenu,
    toggleMute,
    togglePIP,
    togglePlay,
  ]);

  const formatTime = (time: number) => {
    if (Number.isNaN(time)) return '00:00';
    const total = Math.max(0, Math.floor(time));
    const hours = Math.floor(total / 3600);
    const minutes = Math.floor((total % 3600) / 60).toString().padStart(2, '0');
    const seconds = (total % 60).toString().padStart(2, '0');
    return hours > 0 ? `${hours}:${minutes}:${seconds}` : `${minutes}:${seconds}`;
  };

  const activeRate = isGifAnimated && gifState ? gifState.playbackRate : playbackRate;
  const activePlaying = isGifAnimated && gifState ? gifState.isPlaying : isPlaying;
  const repeatTitle =
    repeatMode === 'none'
      ? '재생 완료: 정지'
      : repeatMode === 'one'
      ? '재생 완료: 하나 반복'
      : '재생 완료: 전체 반복';

  const hasTransformChanges = Boolean(
    transformControls && (transformControls.rotationDeg !== 0 || transformControls.flipH || transformControls.flipV)
  );

  return (
    <>
      {showMediaControls && isSpaceHeldUI && (
        <div className="absolute top-12 left-1/2 -translate-x-1/2 bg-black/70 text-white px-6 py-2 rounded-full font-bold tracking-widest flex items-center gap-2 z-50 pointer-events-none animate-pulse border border-white/10">
          <span>{playbackRate * 2}x</span>
        </div>
      )}

      {showMediaControls && volumeOsd && (
        <div
          className={`absolute left-1/2 -translate-x-1/2 bg-black/75 backdrop-blur-md text-white px-4 py-2 rounded-full font-medium flex items-center gap-3 z-50 pointer-events-none border border-white/10 shadow-2xl ${
            isSpaceHeldUI ? 'top-24' : 'top-14'
          }`}
        >
          {volumeOsd.muted || volumeOsd.volume <= 0 ? (
            <VolumeX className="w-4 h-4 text-zinc-300 shrink-0" />
          ) : (
            <Volume2 className="w-4 h-4 text-blue-400 shrink-0" />
          )}
          <div className="w-20 h-1.5 bg-white/20 rounded-full overflow-hidden">
            <div
              className="h-full bg-blue-500 transition-all duration-100"
              style={{ width: `${volumeOsd.muted ? 0 : Math.round(volumeOsd.volume * 100)}%` }}
            />
          </div>
          <span className="text-xs font-mono tabular-nums min-w-[3.25rem] text-right">
            {formatVolumeOsdLabel(volumeOsd.volume, volumeOsd.muted)}
          </span>
        </div>
      )}

      {actionOsd && (
        <div
          className={`controls-overlay absolute left-1/2 -translate-x-1/2 bg-black/75 backdrop-blur-md text-white px-4 py-1.5 rounded-full text-sm font-mono font-semibold z-50 pointer-events-none border border-white/10 shadow-2xl ${
            volumeOsd || isSpaceHeldUI ? 'top-28' : 'top-14'
          }`}
        >
          {actionOsd}
        </div>
      )}

      <div
        ref={rootMenuRef}
        className={`controls-overlay absolute bottom-0 left-0 right-0 p-6 pt-12 bg-gradient-to-t from-black/90 via-black/50 to-transparent transition-opacity duration-300 z-30 flex flex-col gap-3 ${controlsVisible || openMenu !== 'none' ? 'opacity-100 pointer-events-none' : 'opacity-0 pointer-events-none'}`}
      >
        <div
          ref={seekBarRef}
          onPointerEnter={(event) => {
            isPointerInsideSeekRef.current = true;
            updateSeekHoverFromClientX(event.clientX);
          }}
          onPointerMove={(event) => {
            isPointerInsideSeekRef.current = true;
            updateSeekHoverFromClientX(event.clientX);
          }}
          onPointerLeave={() => {
            isPointerInsideSeekRef.current = false;
            if (!isSeekDraggingRef.current) {
              dismissSeekHover();
            }
          }}
          className="relative w-full h-5 -my-1.5 flex items-center pointer-events-auto group/seek flex-none"
        >
          {seekHover && openMenu === 'none' && (showMediaControls ? duration > 0 : isGifAnimated) && (
            <>
              <div
                className="pointer-events-none absolute top-1/2 -translate-y-1/2 h-3 w-0.5 bg-white/90 rounded-full shadow z-10"
                style={{ left: `${Math.max(0, Math.min(seekHover.barWidth - 2, seekHover.centerX - 1))}px` }}
              />
              {isVideo && showMediaControls && !previewState.unavailable ? (
                <div
                  className="pointer-events-none absolute bottom-full mb-2.5 z-40 rounded-xl bg-zinc-950/92 backdrop-blur-md border border-white/15 p-1.5 shadow-2xl flex flex-col items-center gap-1"
                  style={{
                    left: `${clampTooltipLeftPx(seekHover.centerX, seekHover.barWidth, previewState.size.width + 14, 4)}px`,
                    width: `${previewState.size.width + 14}px`,
                  }}
                >
                  <div
                    className="relative overflow-hidden rounded-lg bg-zinc-900 flex items-center justify-center"
                    style={{
                      width: `${previewState.size.width}px`,
                      height: `${previewState.size.height}px`,
                    }}
                  >
                    {previewState.dataUrl ? (
                      <img
                        src={previewState.dataUrl}
                        alt=""
                        draggable={false}
                        className="w-full h-full object-contain block select-none"
                      />
                    ) : (
                      <Loader2 className="w-5 h-5 text-white/60 animate-spin" />
                    )}
                    {previewState.dataUrl && previewState.isDecoding && (
                      <div className="absolute bottom-1 right-1 rounded-full bg-black/70 p-0.5">
                        <Loader2 className="w-3 h-3 text-white/80 animate-spin" />
                      </div>
                    )}
                  </div>
                  <span className="text-[11px] font-mono font-semibold tabular-nums text-white/95 leading-none pb-0.5">
                    {formatPreviewTimestamp(seekHover.timeSec)}
                  </span>
                </div>
              ) : (
                <div
                  className="pointer-events-none absolute bottom-full mb-2.5 z-40 rounded-lg bg-zinc-950/92 backdrop-blur-md border border-white/15 px-2.5 py-1 shadow-xl text-center whitespace-nowrap"
                  style={{
                    left: `${clampTooltipLeftPx(seekHover.centerX, seekHover.barWidth, 68, 4)}px`,
                    minWidth: '68px',
                  }}
                >
                  <span className="text-[11px] font-mono font-semibold tabular-nums text-white/95 leading-none">
                    {isGifAnimated && seekHover.frameIndex !== undefined
                      ? `#${seekHover.frameIndex}`
                      : formatPreviewTimestamp(seekHover.timeSec)}
                  </span>
                </div>
              )}
            </>
          )}

          {showMediaControls ? (
            <input
              type="range"
              data-slider-kind="seek"
              min={0}
              max={duration || 100}
              step="any"
              value={currentTime}
              onPointerDown={(event) => {
                isSeekDraggingRef.current = true;
                wasPlayingBeforeSeek.current = !mediaRef?.current?.paused;
                mediaRef?.current?.pause();
                updateSeekHoverFromClientX(event.clientX);
              }}
              onPointerUp={() => {
                isSeekDraggingRef.current = false;
                if (wasPlayingBeforeSeek.current) void mediaRef?.current?.play();
                if (!isPointerInsideSeekRef.current) {
                  dismissSeekHover();
                }
              }}
              onPointerCancel={() => {
                isSeekDraggingRef.current = false;
                if (wasPlayingBeforeSeek.current) void mediaRef?.current?.play();
                if (!isPointerInsideSeekRef.current) {
                  dismissSeekHover();
                }
              }}
              onChange={handleSeek}
              onKeyDown={handleSeekKeyDown}
              className="w-full h-1.5 bg-white/30 rounded-lg appearance-none cursor-pointer accent-blue-500 group-hover/seek:h-2 transition-all"
            />
          ) : isGifAnimated && gifState ? (
            <input
              type="range"
              data-slider-kind="seek"
              min={0}
              max={Math.max(1, gifState.totalFrames - 1)}
              step={1}
              value={gifState.currentFrame}
              onChange={handleSeek}
              onKeyDown={handleSeekKeyDown}
              className="w-full h-1.5 bg-white/30 rounded-lg appearance-none cursor-pointer accent-blue-500 group-hover/seek:h-2 transition-all"
            />
          ) : (
            <div className="w-full h-2" />
          )}
        </div>

        <div className="h-8 flex items-center gap-4 pointer-events-auto text-white flex-none">
          <div className="h-8 flex items-center gap-4 min-w-0 flex-1">
            {hasAnyPlaybackBar && (
              <button onClick={togglePlay} className="hover:text-blue-400 transition-colors" aria-label={activePlaying ? '일시정지' : '재생'}>
                {activePlaying ? <Pause className="w-6 h-6 fill-current" /> : <Play className="w-6 h-6 fill-current" />}
              </button>
            )}

            {onStepFrame && (isVideo || isGifAnimated) && (
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={(event) => {
                    event.stopPropagation();
                    handleFrameStepAction(-1);
                  }}
                  className="p-1 rounded-md text-white/80 hover:text-blue-400 hover:bg-white/10 transition-colors"
                  title="이전 프레임 ([)"
                  aria-label="이전 프레임"
                >
                  <StepBack className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={(event) => {
                    event.stopPropagation();
                    handleFrameStepAction(1);
                  }}
                  className="p-1 rounded-md text-white/80 hover:text-blue-400 hover:bg-white/10 transition-colors"
                  title="다음 프레임 (])"
                  aria-label="다음 프레임"
                >
                  <StepForward className="w-4 h-4" />
                </button>
              </div>
            )}

            {showMediaControls && (
              <>
                <div className="flex items-center gap-2 group/vol">
                  <button onClick={toggleMute} className="hover:text-blue-400 transition-colors" aria-label="음소거 토글">
                    {isMuted || volume === 0 ? <VolumeX className="w-5 h-5" /> : <Volume2 className="w-5 h-5" />}
                  </button>
                  <input
                    type="range"
                    data-slider-kind="volume"
                    min={0}
                    max={1}
                    step={0.05}
                    value={isMuted ? 0 : volume}
                    onChange={handleVolumeInput}
                    className="w-0 opacity-0 group-hover/vol:w-20 group-hover/vol:opacity-100 transition-all duration-300 h-1.5 bg-white/30 rounded-lg appearance-none cursor-pointer accent-blue-500"
                  />
                </div>

                <div className="text-sm font-medium font-mono opacity-80 select-none whitespace-nowrap">
                  {formatTime(currentTime)} / {formatTime(duration)}
                </div>

                {onCycleRepeatMode && (
                  <button
                    type="button"
                    onClick={(event) => {
                      event.stopPropagation();
                      onCycleRepeatMode();
                    }}
                    title={repeatTitle}
                    aria-label={repeatTitle}
                    className={`flex items-center gap-1 px-2 py-1 rounded-md text-xs font-medium transition-colors ${
                      repeatMode === 'none'
                        ? 'text-white/50 hover:text-white hover:bg-white/10'
                        : 'text-blue-400 bg-blue-500/15 hover:bg-blue-500/25'
                    }`}
                  >
                    {repeatMode === 'one' ? <Repeat1 className="w-4 h-4" /> : <Repeat className="w-4 h-4" />}
                    <span className="hidden sm:inline">
                      {repeatMode === 'none' ? '없음' : repeatMode === 'one' ? '하나 반복' : '전체 반복'}
                    </span>
                  </button>
                )}

                {onToggleShuffle && (
                  <button
                    type="button"
                    onClick={(event) => {
                      event.stopPropagation();
                      onToggleShuffle();
                    }}
                    title={shuffle ? '셔플 켜짐 (재생 가능한 파일 간 랜덤 이동)' : '셔플 꺼짐'}
                    aria-label="셔플 토글"
                    className={`p-1.5 rounded-md transition-colors ${
                      shuffle
                        ? 'text-blue-400 bg-blue-500/15 hover:bg-blue-500/25'
                        : 'text-white/50 hover:text-white hover:bg-white/10'
                    }`}
                  >
                    <Shuffle className="w-4 h-4" />
                  </button>
                )}
              </>
            )}

            {isGifAnimated && gifState && (
              <div className="text-sm font-medium font-mono opacity-80 select-none whitespace-nowrap">
                GIF {gifState.currentFrame + 1} / {gifState.totalFrames}
              </div>
            )}
          </div>

          <div className="h-8 flex items-center gap-3 relative shrink-0 ml-auto">
            {hasAnyPlaybackBar && (
              <div className="flex flex-col items-end">
                {openMenu === 'rate' && (
                  <div
                    className="absolute bottom-full right-0 mb-4 bg-zinc-900/95 backdrop-blur-xl border border-white/10 rounded-2xl p-4 shadow-2xl w-64 animate-in fade-in slide-in-from-bottom-2 duration-200"
                    onPointerDown={(event) => event.stopPropagation()}
                  >
                    <div className="flex items-center justify-between mb-4">
                      <span className="text-xs font-bold text-zinc-500 uppercase tracking-wider">Playback Speed</span>
                      <span className="text-sm font-mono font-bold text-blue-400">{activeRate.toFixed(2)}x</span>
                    </div>

                    <input
                      type="range"
                      data-slider-kind="rate"
                      min={isGifAnimated ? '0.25' : '0.1'}
                      max="3"
                      step={isGifAnimated ? '0.25' : '0.05'}
                      value={activeRate}
                      onChange={(event) => {
                        const rate = parseFloat(event.target.value);
                        if (isGifAnimated) {
                          onGifSetRate?.(rate);
                          return;
                        }
                        setPlaybackRate(rate);
                        localStorage.setItem('menai_playbackRate', String(rate));
                        if (mediaRef?.current) {
                          mediaRef.current.playbackRate = rate;
                        }
                      }}
                      className="w-full h-1.5 bg-white/20 rounded-lg appearance-none cursor-pointer accent-blue-500 mb-6"
                    />

                    <div className="grid grid-cols-5 gap-1">
                      {(isGifAnimated ? [0.5, 1, 1.5, 2, 3] : [1, 1.5, 2, 2.5, 3]).map((rate) => (
                        <button
                          key={rate}
                          onClick={() => {
                            if (isGifAnimated) {
                              onGifSetRate?.(rate);
                            } else {
                              setPlaybackRate(rate);
                              localStorage.setItem('menai_playbackRate', String(rate));
                              if (mediaRef?.current) {
                                mediaRef.current.playbackRate = rate;
                              }
                            }
                            setOpenMenu('none');
                          }}
                          className={`py-1.5 rounded-lg text-xs font-bold transition-all ${activeRate === rate ? 'bg-blue-600 text-white' : 'bg-white/5 text-zinc-400 hover:bg-white/10 hover:text-white'}`}
                        >
                          {rate}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
                <button
                  onClick={() => setOpenMenu((prev) => (prev === 'rate' ? 'none' : 'rate'))}
                  className={`text-sm font-bold px-3 py-1 rounded-full transition-all border ${openMenu === 'rate' ? 'bg-blue-600 border-blue-500 text-white shadow-lg shadow-blue-600/20' : 'bg-white/10 border-white/10 text-white/80 hover:bg-white/20 hover:text-white'}`}
                  aria-label="재생 속도 조절"
                >
                  {activeRate}x
                </button>
              </div>
            )}

            {showMediaControls && pitchKey !== undefined && onPitchChange && (
              <div className="flex flex-col items-end">
                {openMenu === 'pitch' && (
                  <div
                    className="absolute bottom-full right-0 mb-4 bg-zinc-900/95 backdrop-blur-xl border border-white/10 rounded-2xl p-4 shadow-2xl w-64 animate-in fade-in slide-in-from-bottom-2 duration-200"
                    onPointerDown={(event) => event.stopPropagation()}
                  >
                    <div className="flex items-center justify-between mb-4">
                      <span className="text-xs font-bold text-zinc-500 uppercase tracking-wider">Pitch Control</span>
                      <span className="text-sm font-mono font-bold text-blue-400">{pitchKey > 0 ? `+${pitchKey}` : pitchKey} Key</span>
                    </div>
                    {pitchDisabled && (
                      <p className="mb-4 text-sm text-zinc-300">Large files cannot use key control.</p>
                    )}

                    <input
                      type="range"
                      data-slider-kind="pitch"
                      min="-6"
                      max="6"
                      step="1"
                      value={pitchKey}
                      disabled={pitchDisabled}
                      onChange={(event) => {
                        if (pitchDisabled) return;
                        onPitchChange(parseInt(event.target.value, 10));
                      }}
                      className={`w-full h-1.5 bg-white/20 rounded-lg appearance-none accent-blue-500 mb-6 ${pitchDisabled ? 'cursor-not-allowed opacity-40' : 'cursor-pointer'}`}
                    />

                    <div className="grid grid-cols-5 gap-1">
                      {[-5, -2, 0, 2, 5].map((key) => (
                        <button
                          key={key}
                          disabled={pitchDisabled}
                          onClick={() => {
                            if (pitchDisabled) return;
                            onPitchChange(key);
                            setOpenMenu('none');
                          }}
                          className={`py-1.5 rounded-lg text-xs font-bold transition-all ${pitchDisabled ? 'bg-white/5 text-zinc-600 cursor-not-allowed' : pitchKey === key ? 'bg-blue-600 text-white' : 'bg-white/5 text-zinc-400 hover:bg-white/10 hover:text-white'}`}
                        >
                          {key > 0 ? `+${key}` : key}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
                <button
                  onClick={() => setOpenMenu((prev) => (prev === 'pitch' ? 'none' : 'pitch'))}
                  className={`text-sm font-bold px-3 py-1 rounded-full transition-all border ${pitchDisabled ? 'bg-white/5 border-white/10 text-white/35' : openMenu === 'pitch' ? 'bg-blue-600 border-blue-500 text-white shadow-lg shadow-blue-600/20' : 'bg-white/10 border-white/10 text-white/80 hover:bg-white/20 hover:text-white'}`}
                  title={pitchDisabled ? 'Large files cannot use key control' : undefined}
                  aria-label="피치 조절"
                >
                  {pitchKey > 0 ? `+${pitchKey}` : pitchKey} Key
                </button>
              </div>
            )}

            {isVideo && subtitleMenu && (
              <div className="flex flex-col items-end">
                {openMenu === 'subtitle' && (
                  <div
                    className="absolute bottom-full right-0 mb-4 bg-zinc-900/95 backdrop-blur-xl border border-white/10 rounded-2xl p-4 shadow-2xl w-72 animate-in fade-in slide-in-from-bottom-2 duration-200"
                    onPointerDown={(event) => event.stopPropagation()}
                  >
                    <div className="flex items-center justify-between mb-3">
                      <span className="text-xs font-bold text-zinc-500 uppercase tracking-wider">Subtitles</span>
                      <button
                        type="button"
                        onClick={subtitleMenu.onToggleEnabled}
                        className={`text-xs font-bold px-2.5 py-1 rounded-md transition-colors ${
                          subtitleMenu.enabled ? 'bg-blue-600 text-white' : 'bg-white/10 text-zinc-400 hover:text-white'
                        }`}
                      >
                        {subtitleMenu.enabled ? '표시 중 (S)' : '꺼짐 (S)'}
                      </button>
                    </div>

                    <div className="mb-3 rounded-lg bg-black/40 border border-white/5 px-3 py-2 text-xs text-zinc-300 truncate">
                      {subtitleMenu.fileName
                        ? `${subtitleMenu.fileName} (${subtitleMenu.cueCount})`
                        : '로드된 자막 없음 (드래그&드롭 지원)'}
                    </div>

                    <div className="mb-3">
                      <div className="flex items-center justify-between text-xs text-zinc-400 mb-1.5">
                        <span>싱크 조절 (, / .)</span>
                        <span className="font-mono text-blue-400">
                          {subtitleMenu.syncOffsetSec > 0 ? `+${subtitleMenu.syncOffsetSec.toFixed(1)}` : subtitleMenu.syncOffsetSec.toFixed(1)}s
                        </span>
                      </div>
                      <div className="grid grid-cols-5 gap-1">
                        <button
                          type="button"
                          onClick={() => subtitleMenu.onAdjustSync(-0.5)}
                          className="py-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-xs font-mono text-zinc-200"
                        >
                          -0.5
                        </button>
                        <button
                          type="button"
                          onClick={() => subtitleMenu.onAdjustSync(-0.1)}
                          className="py-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-xs font-mono text-zinc-200"
                        >
                          -0.1
                        </button>
                        <button
                          type="button"
                          onClick={subtitleMenu.onResetSync}
                          className="py-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-xs text-zinc-300"
                        >
                          0초
                        </button>
                        <button
                          type="button"
                          onClick={() => subtitleMenu.onAdjustSync(0.1)}
                          className="py-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-xs font-mono text-zinc-200"
                        >
                          +0.1
                        </button>
                        <button
                          type="button"
                          onClick={() => subtitleMenu.onAdjustSync(0.5)}
                          className="py-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-xs font-mono text-zinc-200"
                        >
                          +0.5
                        </button>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        setOpenMenu('none');
                        subtitleMenu.onOpenSubtitleFile();
                      }}
                      className="w-full flex items-center justify-center gap-2 py-2 rounded-lg bg-white/10 hover:bg-white/15 text-xs font-medium text-white transition-colors"
                    >
                      <FolderOpen className="w-3.5 h-3.5" />
                      <span>자막 파일 불러오기...</span>
                    </button>
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => setOpenMenu((prev) => (prev === 'subtitle' ? 'none' : 'subtitle'))}
                  className={`w-8 h-8 flex items-center justify-center rounded-md transition-colors ${
                    openMenu === 'subtitle'
                      ? 'bg-blue-600 text-white'
                      : subtitleMenu.fileName && subtitleMenu.enabled
                      ? 'text-blue-400 hover:bg-white/10'
                      : 'text-white/70 hover:text-white hover:bg-white/10'
                  }`}
                  title="자막 제어 및 싱크 (S)"
                  aria-label="자막 제어"
                >
                  <Captions className="w-5 h-5" />
                </button>
              </div>
            )}

            {lyricsToggle?.hasLyrics && (
              <button
                type="button"
                onClick={lyricsToggle.onToggle}
                className={`px-2.5 py-1 rounded-full text-xs font-bold border transition-all ${
                  lyricsToggle.visible
                    ? 'bg-blue-600 border-blue-500 text-white shadow-lg shadow-blue-600/20'
                    : 'bg-white/10 border-white/10 text-white/75 hover:bg-white/20 hover:text-white'
                }`}
                title="가사 패널 토글 (L)"
                aria-label="가사 패널 토글"
              >
                가사
              </button>
            )}

            {isVideo && togglePIP && (
              <button onClick={togglePIP} className="hover:text-blue-400 transition-colors" aria-label="PIP 모드" title="PIP 모드 (P)">
                <PictureInPicture className="w-5 h-5" />
              </button>
            )}

            {toggleFullscreen && (
              <button
                onClick={toggleFullscreen}
                className="w-8 h-8 flex items-center justify-center hover:text-blue-400 transition-colors"
                aria-label="전체화면"
                title="전체화면 (F)"
              >
                {isFullscreen ? <Minimize className="w-5 h-5" /> : <Maximize className="w-5 h-5" />}
              </button>
            )}

            {(onRevealInFolder || transformControls || copyActions || onSaveVideoFrame) && (
              <div className="flex flex-col items-end">
                {openMenu === 'more' && (
                  <div
                    className="absolute bottom-full right-0 mb-4 bg-zinc-900/95 backdrop-blur-xl border border-white/10 rounded-2xl p-3 shadow-2xl w-64 text-sm animate-in fade-in slide-in-from-bottom-2 duration-200 space-y-3"
                    onPointerDown={(event) => event.stopPropagation()}
                  >
                    {transformControls && (
                      <div className="space-y-2">
                        <div className="flex items-center justify-between px-1">
                          <span className="text-[11px] font-bold uppercase tracking-wider text-zinc-500">회전 · 반전</span>
                          {hasTransformChanges && (
                            <button
                              type="button"
                              onClick={transformControls.onReset}
                              className="text-[11px] text-blue-400 hover:text-blue-300"
                            >
                              초기화
                            </button>
                          )}
                        </div>
                        <div className="grid grid-cols-4 gap-1.5">
                          <button
                            type="button"
                            onClick={transformControls.onRotateCCW}
                            className="flex flex-col items-center justify-center gap-1 py-2 rounded-lg bg-white/5 hover:bg-white/15 text-xs text-zinc-200 transition-colors"
                            title="반시계 방향 90도 회전"
                          >
                            <RotateCcw className="w-4 h-4" />
                            <span>90°</span>
                          </button>
                          <button
                            type="button"
                            onClick={transformControls.onRotateCW}
                            className="flex flex-col items-center justify-center gap-1 py-2 rounded-lg bg-white/5 hover:bg-white/15 text-xs text-zinc-200 transition-colors"
                            title="시계 방향 90도 회전"
                          >
                            <RotateCw className="w-4 h-4" />
                            <span>90°</span>
                          </button>
                          <button
                            type="button"
                            onClick={transformControls.onFlipH}
                            className={`flex flex-col items-center justify-center gap-1 py-2 rounded-lg text-xs transition-colors ${
                              transformControls.flipH
                                ? 'bg-blue-600/30 text-blue-200 border border-blue-500/40'
                                : 'bg-white/5 hover:bg-white/15 text-zinc-200'
                            }`}
                            title="좌우 반전"
                          >
                            <FlipHorizontal2 className="w-4 h-4" />
                            <span>좌우</span>
                          </button>
                          <button
                            type="button"
                            onClick={transformControls.onFlipV}
                            className={`flex flex-col items-center justify-center gap-1 py-2 rounded-lg text-xs transition-colors ${
                              transformControls.flipV
                                ? 'bg-blue-600/30 text-blue-200 border border-blue-500/40'
                                : 'bg-white/5 hover:bg-white/15 text-zinc-200'
                            }`}
                            title="상하 반전"
                          >
                            <FlipVertical2 className="w-4 h-4" />
                            <span>상하</span>
                          </button>
                        </div>

                        {transformControls.canSaveToFile && transformControls.onSaveToFile && (
                          <button
                            type="button"
                            disabled={!hasTransformChanges || transformControls.isSaving}
                            onClick={() => {
                              setOpenMenu('none');
                              transformControls.onSaveToFile?.();
                            }}
                            className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-blue-600/20 hover:bg-blue-600/30 border border-blue-500/30 text-xs font-medium text-blue-200 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                          >
                            <span className="flex items-center gap-2">
                              <Save className="w-3.5 h-3.5" />
                              <span>{transformControls.isSaving ? '저장 중...' : '원본 방향 저장'}</span>
                            </span>
                            <Check className="w-3.5 h-3.5 opacity-70" />
                          </button>
                        )}
                      </div>
                    )}

                    {(subtitleMenu || onSaveVideoFrame) && (
                      <div className="space-y-1 pt-2 border-t border-white/10">
                        <div className="px-1 text-[11px] font-bold uppercase tracking-wider text-zinc-500">동영상</div>
                        {subtitleMenu && (
                          <button
                            type="button"
                            onClick={() => {
                              setOpenMenu('none');
                              subtitleMenu.onOpenSubtitleFile();
                            }}
                            className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-left text-xs text-zinc-200 hover:bg-white/10 transition-colors"
                          >
                            <Captions className="w-4 h-4 text-zinc-400 shrink-0" />
                            <span>자막 파일 불러오기...</span>
                          </button>
                        )}
                        {onSaveVideoFrame && (
                          <button
                            type="button"
                            onClick={() => {
                              setOpenMenu('none');
                              onSaveVideoFrame();
                            }}
                            className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-left text-xs text-zinc-200 hover:bg-white/10 transition-colors"
                          >
                            <Camera className="w-4 h-4 text-zinc-400 shrink-0" />
                            <span>현재 프레임 PNG 저장...</span>
                          </button>
                        )}
                      </div>
                    )}

                    {onRevealInFolder && (
                      <div className={`space-y-1 ${transformControls || subtitleMenu || onSaveVideoFrame ? 'pt-2 border-t border-white/10' : ''}`}>
                        <div className="px-1 text-[11px] font-bold uppercase tracking-wider text-zinc-500">파일</div>
                        <button
                          type="button"
                          onClick={() => {
                            setOpenMenu('none');
                            onRevealInFolder();
                          }}
                          className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-left text-xs text-zinc-200 hover:bg-white/10 transition-colors"
                        >
                          <FolderOpen className="w-4 h-4 text-blue-400 shrink-0" />
                          <span>폴더에서 보기</span>
                        </button>
                      </div>
                    )}

                    {copyActions && (
                      <div className={`space-y-1 ${onRevealInFolder || transformControls || subtitleMenu || onSaveVideoFrame ? 'pt-2 border-t border-white/10' : ''}`}>
                        <div className="px-1 text-[11px] font-bold uppercase tracking-wider text-zinc-500">복사</div>
                        <button
                          type="button"
                          onClick={() => {
                            setOpenMenu('none');
                            copyActions.onCopyFileName();
                          }}
                          className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-left text-xs text-zinc-200 hover:bg-white/10 transition-colors"
                        >
                          <FileText className="w-4 h-4 text-zinc-400 shrink-0" />
                          <span>파일명 복사</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setOpenMenu('none');
                            copyActions.onCopyFilePath();
                          }}
                          className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-left text-xs text-zinc-200 hover:bg-white/10 transition-colors"
                        >
                          <Link2 className="w-4 h-4 text-zinc-400 shrink-0" />
                          <span>파일 경로 복사</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setOpenMenu('none');
                            copyActions.onCopyFolderPath();
                          }}
                          className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-left text-xs text-zinc-200 hover:bg-white/10 transition-colors"
                        >
                          <Folder className="w-4 h-4 text-zinc-400 shrink-0" />
                          <span>폴더 경로 복사</span>
                        </button>
                        {copyActions.pixelCopyLabel && copyActions.onCopyPixelsOnly && (
                          <button
                            type="button"
                            onClick={() => {
                              setOpenMenu('none');
                              copyActions.onCopyPixelsOnly?.();
                            }}
                            className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-left text-xs text-blue-300 hover:bg-blue-500/15 transition-colors"
                          >
                            <Copy className="w-4 h-4 text-blue-400 shrink-0" />
                            <span>{copyActions.pixelCopyLabel}</span>
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => setOpenMenu((prev) => (prev === 'more' ? 'none' : 'more'))}
                  className={`w-8 h-8 flex items-center justify-center rounded-md transition-colors ${
                    openMenu === 'more'
                      ? 'bg-blue-600 text-white'
                      : 'text-white/80 hover:text-white hover:bg-white/10'
                  }`}
                  aria-label="더 보기 메뉴"
                  title="더 보기 (회전/반전/복사)"
                >
                  <MoreHorizontal className="w-5 h-5" />
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </>
  );
};
