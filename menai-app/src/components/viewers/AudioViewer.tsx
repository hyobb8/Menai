import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Loader2, Music, RotateCw } from 'lucide-react';
import { MarqueeText } from '../ui/MarqueeText';
import { CopyActionsConfig, CustomController, SeekStepSettings } from '../ui/CustomController';
import { Visualizer } from '../ui/Visualizer';
import { MediaLoadStatusToast } from '../ui/MediaLoadStatusToast';
import { usePitchShifter } from '../../hooks/usePitchShifter';
import { useMediaLoadRetry } from '../../hooks/useMediaLoadRetry';
import { findActiveLrcLineIndex, parseLrcContent, ParsedLyrics } from '../../lib/lrcParser';
import { decodeSubtitleBytes } from '../../lib/subtitles';
import type { MetadataLoadStatus } from '../../lib/metadataLoader';
import {
  copyImagePixelsOnly,
  findCompanionLyrics,
  probeMediaAccess,
  readBinaryFileBytes,
  RustAudioMetadata,
} from '../../lib/tauriUtils';
import type { RepeatMode } from '../../lib/playbackOrder';

interface AudioViewerProps {
  src: string;
  audioMetadata: RustAudioMetadata | null;
  coverArtUrl: string | null;
  audioAlbumArtBg: boolean;
  metadataStatus?: MetadataLoadStatus;
  onRetryMetadata?: () => void;
  onMediaReady?: () => void;
  path: string;
  fileName: string;
  fileSize?: number;
  isRemote?: boolean;
  isFullscreen?: boolean;
  toggleFullscreen?: () => void;
  controlsVisible?: boolean;
  restoreState?: { currentTime: number; wasPlaying: boolean } | null;
  onRestoreConsumed?: () => void;
  pitchDisabled?: boolean;
  shortcutsDisabled?: boolean;
  registerMediaStateProvider?: (provider: (() => { currentTime: number; wasPlaying: boolean } | null) | null) => void;
  seekSteps: SeekStepSettings;
  repeatMode: RepeatMode;
  shouldLoop?: boolean;
  onCycleRepeatMode: () => void;
  shuffle: boolean;
  onToggleShuffle: () => void;
  onMediaEnded: () => boolean | void;
  onPlayingStateChange?: (isPlaying: boolean) => void;
  onPrevTrack?: () => void;
  onNextTrack?: () => void;
  droppedLyricsPath?: { path: string; nonce: number } | null;
  onRevealInFolder?: () => void;
  copyActions?: CopyActionsConfig;
  onNotify?: (message: string, tone?: 'success' | 'error') => void;
}

const defaultVisualizerSettings = {
  barCount: 20,
  decayRate: 0.99,
  quantizeSteps: 20,
  maxDecay: 0.995,
  minAttack: 1.005,
  minAdd: 0.1,
  topClipPercent: 0,
  bottomClipPercent: 40,
};

export const AudioViewer = ({
  src,
  audioMetadata,
  coverArtUrl,
  audioAlbumArtBg,
  metadataStatus = 'idle',
  onRetryMetadata,
  onMediaReady,
  path,
  fileName,
  fileSize,
  isRemote = false,
  isFullscreen,
  toggleFullscreen,
  controlsVisible,
  restoreState,
  onRestoreConsumed,
  pitchDisabled,
  shortcutsDisabled,
  registerMediaStateProvider,
  seekSteps,
  repeatMode,
  shouldLoop,
  onCycleRepeatMode,
  shuffle,
  onToggleShuffle,
  onMediaEnded,
  onPlayingStateChange,
  onPrevTrack,
  onNextTrack,
  droppedLyricsPath,
  onRevealInFolder,
  copyActions,
  onNotify,
}: AudioViewerProps) => {
  const mediaRef = useRef<HTMLAudioElement>(null);
  const activeLyricRef = useRef<HTMLButtonElement>(null);

  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTimeSec, setCurrentTimeSec] = useState(0);
  const [fileLyrics, setFileLyrics] = useState<ParsedLyrics | null>(null);
  const [lyricsSourceLabel, setLyricsSourceLabel] = useState<string>('LRC');
  const [showLyricsPanel, setShowLyricsPanel] = useState(true);
  const [loadedCoverUrl, setLoadedCoverUrl] = useState<string | null>(null);
  const [failedCoverUrl, setFailedCoverUrl] = useState<string | null>(null);

  const isCoverLoaded = Boolean(coverArtUrl && loadedCoverUrl === coverArtUrl && failedCoverUrl !== coverArtUrl);
  const shouldRenderCoverImg = Boolean(coverArtUrl && failedCoverUrl !== coverArtUrl);
  const activeCoverArtUrl = isCoverLoaded ? coverArtUrl : null;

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

  const { pitchKey, setPitchKey, isDecoding, initAudio, analyserNode } = usePitchShifter(
    effectiveSrc,
    path,
    mediaRef,
    fileSize
  );

  useEffect(() => {
    if (loadStatus === 'ready') {
      onMediaReady?.();
    }
  }, [loadStatus, onMediaReady]);

  const loadLrcFile = useCallback(async (lrcPath: string, announce = false) => {
    const bytes = await readBinaryFileBytes(lrcPath);
    if (!bytes) {
      if (announce) onNotify?.('가사 파일을 읽지 못했습니다.', 'error');
      return;
    }
    const decoded = decodeSubtitleBytes(bytes);
    const parsed = parseLrcContent(decoded);
    if (parsed.lines.length > 0) {
      setFileLyrics(parsed);
      const parts = lrcPath.split(/[/\\]/);
      setLyricsSourceLabel(parts[parts.length - 1] || 'LRC');
      setShowLyricsPanel(true);
      if (announce) onNotify?.('가사 파일이 로드되었습니다.');
    } else if (announce) {
      onNotify?.('표시할 가사 내용이 없습니다.', 'error');
    }
  }, [onNotify]);

  useEffect(() => {
    setFileLyrics(null);
    setShowLyricsPanel(true);
    setCurrentTimeSec(0);
  }, [path]);

  useEffect(() => {
    if (isRemote && loadStatus !== 'ready') return;
    let cancelled = false;

    const loadCompanion = async () => {
      const companion = await findCompanionLyrics(path);
      if (cancelled || !companion) return;
      const bytes = await readBinaryFileBytes(companion);
      if (cancelled || !bytes) return;
      const parsed = parseLrcContent(decodeSubtitleBytes(bytes));
      if (!cancelled && parsed.lines.length > 0) {
        setFileLyrics(parsed);
        const parts = companion.split(/[/\\]/);
        setLyricsSourceLabel(parts[parts.length - 1] || 'LRC');
      }
    };

    void loadCompanion();
    return () => {
      cancelled = true;
    };
  }, [isRemote, loadStatus, path]);

  useEffect(() => {
    if (!droppedLyricsPath?.path) return;
    void loadLrcFile(droppedLyricsPath.path, true);
  }, [droppedLyricsPath, loadLrcFile]);

  const parsedLyrics = useMemo<ParsedLyrics | null>(() => {
    if (fileLyrics && fileLyrics.lines.length > 0) return fileLyrics;
    if (audioMetadata?.lyrics && audioMetadata.lyrics.trim().length > 0) {
      const parsed = parseLrcContent(audioMetadata.lyrics);
      if (parsed.lines.length > 0) return parsed;
    }
    return null;
  }, [audioMetadata?.lyrics, fileLyrics]);

  useEffect(() => {
    const audio = mediaRef.current;
    if (!audio) return;
    const syncTime = () => setCurrentTimeSec(audio.currentTime);
    audio.addEventListener('timeupdate', syncTime);
    audio.addEventListener('seeked', syncTime);
    return () => {
      audio.removeEventListener('timeupdate', syncTime);
      audio.removeEventListener('seeked', syncTime);
    };
  }, [src]);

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

  const activeLineIndex = useMemo(() => {
    if (!parsedLyrics || !parsedLyrics.isSynced) return -1;
    return findActiveLrcLineIndex(parsedLyrics.lines, currentTimeSec, parsedLyrics.offsetMs);
  }, [currentTimeSec, parsedLyrics]);

  useEffect(() => {
    if (activeLineIndex < 0 || !showLyricsPanel) return;
    activeLyricRef.current?.scrollIntoView({
      block: 'center',
      behavior: 'smooth',
    });
  }, [activeLineIndex, showLyricsPanel]);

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

  const handleCopyAlbumArt = useCallback(async () => {
    if (!activeCoverArtUrl) return;
    try {
      const resp = await fetch(activeCoverArtUrl);
      const bytes = new Uint8Array(await resp.arrayBuffer());
      const ok = await copyImagePixelsOnly(bytes);
      onNotify?.(ok ? '앨범아트가 클립보드에 복사되었습니다.' : '앨범아트 복사에 실패했습니다.', ok ? 'success' : 'error');
    } catch {
      onNotify?.('앨범아트 복사에 실패했습니다.', 'error');
    }
  }, [activeCoverArtUrl, onNotify]);

  // Windows SMTC / MediaSession integration
  useEffect(() => {
    if (!('mediaSession' in navigator)) return;
    try {
      const artwork = activeCoverArtUrl ? [{ src: activeCoverArtUrl }] : undefined;
      navigator.mediaSession.metadata = new MediaMetadata({
        title: audioMetadata?.common?.title || fileName,
        artist: audioMetadata?.common?.artist || '',
        album: audioMetadata?.common?.album || '',
        artwork,
      });
      navigator.mediaSession.playbackState = isPlaying ? 'playing' : 'paused';

      const setHandler = (action: MediaSessionAction, handler: MediaSessionActionHandler | null) => {
        try {
          navigator.mediaSession.setActionHandler(action, handler);
        } catch {
          // ignore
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
      // ignore MediaSession failures
    }
  }, [activeCoverArtUrl, audioMetadata, fileName, isPlaying, onNextTrack, onPrevTrack, seekSteps.shift]);

  const hasLyrics = Boolean(parsedLyrics && parsedLyrics.lines.length > 0);
  const displayLyricsSplit = hasLyrics && showLyricsPanel;

  const mergedCopyActions = useMemo<CopyActionsConfig | undefined>(() => {
    if (!copyActions) return undefined;
    return {
      ...copyActions,
      pixelCopyLabel: activeCoverArtUrl ? '앨범아트 복사' : null,
      onCopyPixelsOnly: activeCoverArtUrl
        ? () => {
            void handleCopyAlbumArt();
          }
        : undefined,
    };
  }, [activeCoverArtUrl, copyActions, handleCopyAlbumArt]);

  return (
    <div className="absolute inset-0 w-full h-full flex items-center justify-center pointer-events-none overflow-hidden px-6">
      {audioAlbumArtBg && activeCoverArtUrl && (
        <div
          className="absolute inset-0 w-full h-full bg-cover bg-center blur-2xl scale-110 transition-all duration-1000"
          style={{ backgroundImage: `url(${activeCoverArtUrl})` }}
        />
      )}

      <div
        className={`relative z-10 flex items-center justify-center transition-all duration-300 ${
          displayLyricsSplit ? 'gap-6 flex-col lg:flex-row max-w-5xl w-full' : ''
        }`}
      >
        <div className="bg-zinc-900/35 backdrop-blur-xl p-10 rounded-3xl border border-white/10 shadow-2xl flex flex-col items-center w-[380px] sm:w-[400px] h-[540px] pointer-events-auto relative shrink-0">
          {isDecoding && (
            <div className="absolute inset-0 bg-black/60 rounded-3xl flex flex-col items-center justify-center z-50 backdrop-blur-sm">
              <Loader2 className="w-10 h-10 text-blue-500 animate-spin mb-4" />
              <span className="text-white font-medium tracking-widest">디코딩 중...</span>
            </div>
          )}
          <div className="w-64 h-64 bg-zinc-800 rounded-none flex items-center justify-center mb-8 shrink-0 overflow-hidden shadow-[0_0_30px_rgba(0,0,0,0.5)] relative">
            {!isCoverLoaded && (
              <div className="w-full h-full flex items-center justify-center bg-zinc-800">
                <Music className={`w-24 h-24 text-zinc-600 ${isPlaying ? 'animate-pulse' : ''}`} />
              </div>
            )}
            {shouldRenderCoverImg && coverArtUrl && (
              <img
                key={coverArtUrl}
                src={coverArtUrl}
                alt="앨범아트"
                onLoad={() => setLoadedCoverUrl(coverArtUrl)}
                onError={() => setFailedCoverUrl(coverArtUrl)}
                className={`absolute inset-0 w-full h-full object-cover transition-opacity duration-300 ${
                  isCoverLoaded ? 'opacity-100' : 'opacity-0'
                }`}
              />
            )}
          </div>

          <div className="w-full text-center space-y-2 mb-4 px-4 overflow-hidden">
            <MarqueeText text={audioMetadata?.common?.title || fileName} textClassName="text-2xl font-bold text-white" />
            {audioMetadata?.common?.artist && <MarqueeText text={audioMetadata.common.artist} textClassName="text-white font-medium" />}
            {audioMetadata?.common?.album && <MarqueeText text={audioMetadata.common.album} textClassName="text-white text-sm" />}
            {!audioMetadata && metadataStatus === 'failed' && onRetryMetadata && (
              <button
                type="button"
                onClick={onRetryMetadata}
                className="mt-1 inline-flex items-center gap-1.5 rounded-lg bg-white/10 px-2.5 py-1 text-xs font-medium text-zinc-200 hover:bg-white/20 hover:text-white transition-colors cursor-pointer"
              >
                <RotateCw className="w-3.5 h-3.5" />
                메타데이터 다시 불러오기
              </button>
            )}
          </div>

          <div className="w-[230px] h-16 mt-auto shrink-0">
            <Visualizer analyser={analyserNode} settings={defaultVisualizerSettings} />
          </div>

          <audio
            ref={mediaRef}
            src={effectiveSrc}
            crossOrigin="anonymous"
            autoPlay
            loop={shouldLoop ?? repeatMode === 'one'}
            onEnded={(event) => {
              if (!(shouldLoop ?? repeatMode === 'one')) {
                const shouldReplayCurrent = onMediaEnded();
                if (shouldReplayCurrent) {
                  const media = event.currentTarget;
                  media.currentTime = 0;
                  void media.play().catch(() => {});
                }
              }
            }}
            onPlay={initAudio}
            onCanPlay={markReady}
            onError={markError}
            onLoadedMetadata={(event) => {
              markReady();
              if (restoreState) {
                const media = event.currentTarget;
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
            className="hidden"
          />
        </div>

        {displayLyricsSplit && parsedLyrics && (
          <div
            className="bg-zinc-900/40 backdrop-blur-xl rounded-3xl border border-white/10 shadow-2xl w-[380px] sm:w-[440px] h-[360px] lg:h-[540px] pointer-events-auto flex flex-col overflow-hidden"
            onWheel={(e) => e.stopPropagation()}
            onPointerDown={(e) => e.stopPropagation()}
          >
            <div className="px-6 py-4 border-b border-white/10 flex items-center justify-between">
              <div className="text-xs font-bold uppercase tracking-wider text-zinc-400">
                가사 {fileLyrics ? `· ${lyricsSourceLabel}` : '· 내장 태그'}
              </div>
              <span className="text-[11px] font-mono text-zinc-500">
                {parsedLyrics.isSynced ? '클릭 시 구간 이동' : '텍스트 가사'}
              </span>
            </div>

            <div className="flex-1 overflow-y-auto px-6 py-6 space-y-2.5 custom-scrollbar">
              {parsedLyrics.lines.map((line, idx) => {
                const isActive = idx === activeLineIndex;
                return (
                  <button
                    key={`${idx}-${line.timeSec ?? 'txt'}`}
                    ref={isActive ? activeLyricRef : undefined}
                    type="button"
                    disabled={line.timeSec === null}
                    onClick={() => {
                      if (line.timeSec !== null && mediaRef.current) {
                        mediaRef.current.currentTime = line.timeSec;
                        setCurrentTimeSec(line.timeSec);
                      }
                    }}
                    className={`w-full text-left px-3 py-1.5 rounded-xl transition-all leading-relaxed ${
                      line.timeSec !== null ? 'cursor-pointer hover:bg-white/5' : 'cursor-default'
                    } ${
                      isActive
                        ? 'text-white font-bold text-lg bg-white/10 shadow-sm'
                        : parsedLyrics.isSynced
                        ? 'text-zinc-400 text-sm'
                        : 'text-zinc-200 text-sm'
                    }`}
                  >
                    {line.text}
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>

      <MediaLoadStatusToast
        visible={showPendingBadge}
        status={loadStatus}
        statusText={statusText}
        onRetry={manualRetry}
      />

      <CustomController
        isVideo={false}
        isFullscreen={isFullscreen}
        toggleFullscreen={toggleFullscreen}
        controlsVisible={controlsVisible}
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
        repeatMode={repeatMode}
        onCycleRepeatMode={onCycleRepeatMode}
        shuffle={shuffle}
        onToggleShuffle={onToggleShuffle}
        lyricsToggle={{
          hasLyrics,
          visible: showLyricsPanel,
          onToggle: () => setShowLyricsPanel((prev) => !prev),
        }}
        onRevealInFolder={onRevealInFolder}
        copyActions={mergedCopyActions}
      />
    </div>
  );
};
