import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Maximize, Minimize, Pause, PictureInPicture, Play, Volume2, VolumeX } from 'lucide-react';

interface CustomControllerProps {
  isVideo: boolean;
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
}

export const CustomController = ({
  isVideo,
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
  controlsVisible = true
}: CustomControllerProps) => {
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(() => Number(localStorage.getItem('menai_volume') ?? 1));
  const [isMuted, setIsMuted] = useState(() => localStorage.getItem('menai_muted') === 'true');
  const [playbackRate, setPlaybackRate] = useState(() => Number(localStorage.getItem('menai_playbackRate') ?? 1));
  const [isSpaceHeldUI, setIsSpaceHeldUI] = useState(false);
  const [showRateMenu, setShowRateMenu] = useState(false);
  const [showPitchMenu, setShowPitchMenu] = useState(false);

  const spaceHoldTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isSpaceHeldRef = useRef(false);
  const wasPlayingBeforeSeek = useRef(false);

  useEffect(() => {
    const media = mediaRef?.current;
    if (!media) return;

    const handleLoadedMetadata = () => {
      setDuration(media.duration);
      media.volume = volume;
      media.muted = isMuted;
      media.playbackRate = playbackRate;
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
      media.removeEventListener('timeupdate', handleTimeUpdate);
      media.removeEventListener('play', handlePlay);
      media.removeEventListener('pause', handlePause);
      media.removeEventListener('volumechange', handleVolumeChange);
      media.removeEventListener('ratechange', handleRateChange);
    };
  }, [isMuted, mediaRef, onStateChange, playbackRate, volume]);

  const togglePlay = useCallback((event?: React.MouseEvent) => {
    event?.stopPropagation();
    if (!mediaRef?.current) return;

    if (mediaRef.current.paused) {
      void mediaRef.current.play();
    } else {
      mediaRef.current.pause();
    }
  }, [mediaRef]);

  const toggleMute = useCallback((event?: React.MouseEvent) => {
    event?.stopPropagation();
    if (!mediaRef?.current) return;

    const nextMuted = !isMuted;
    mediaRef.current.muted = nextMuted;
    setIsMuted(nextMuted);
    localStorage.setItem('menai_muted', String(nextMuted));

    if (!nextMuted && volume === 0) {
      setVolume(0.5);
      mediaRef.current.volume = 0.5;
      localStorage.setItem('menai_volume', '0.5');
    }
  }, [isMuted, mediaRef, volume]);

  const cyclePlaybackRate = useCallback(() => {
    const rates = [1, 1.5, 2, 2.5, 3];
    const nextRate = rates[(rates.indexOf(playbackRate) + 1) % rates.length];
    setPlaybackRate(nextRate);
    localStorage.setItem('menai_playbackRate', String(nextRate));
    if (mediaRef?.current) {
      mediaRef.current.playbackRate = nextRate;
    }
  }, [mediaRef, playbackRate]);

  const handleVolumeInput = useCallback((event: React.ChangeEvent<HTMLInputElement>) => {
    event.stopPropagation();
    const nextVolume = parseFloat(event.target.value);
    setVolume(nextVolume);
    localStorage.setItem('menai_volume', String(nextVolume));

    if (!mediaRef?.current) return;

    mediaRef.current.volume = nextVolume;
    if (nextVolume > 0 && isMuted) {
      mediaRef.current.muted = false;
      setIsMuted(false);
      localStorage.setItem('menai_muted', 'false');
    } else if (nextVolume === 0 && !isMuted) {
      mediaRef.current.muted = true;
      setIsMuted(true);
      localStorage.setItem('menai_muted', 'true');
    }
  }, [isMuted, mediaRef]);

  const handleSeek = useCallback((event: React.ChangeEvent<HTMLInputElement>) => {
    event.stopPropagation();
    const nextTime = parseFloat(event.target.value);
    setCurrentTime(nextTime);
    if (mediaRef?.current) {
      mediaRef.current.currentTime = nextTime;
    }
  }, [mediaRef]);

  const handleSeekKeyDown = useCallback((event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;

    event.preventDefault();
    event.stopPropagation();

    let skipAmount = 1;
    if (event.ctrlKey && event.shiftKey) skipAmount = 30;
    else if (event.shiftKey) skipAmount = 10;
    else if (event.ctrlKey) skipAmount = 0.1;

    const direction = event.key === 'ArrowRight' ? 1 : -1;
    const nextTime = Math.max(0, Math.min(duration, currentTime + skipAmount * direction));
    setCurrentTime(nextTime);
    if (mediaRef?.current) {
      mediaRef.current.currentTime = nextTime;
    }
  }, [currentTime, duration, mediaRef]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.target instanceof HTMLInputElement && event.target.type !== 'range') return;
      if (event.target instanceof HTMLTextAreaElement) return;

      switch (event.key) {
        case 'Enter':
          if (event.altKey) break;
          if (handleZoomToggle) {
            event.preventDefault();
            handleZoomToggle(false);
          }
          break;
        case ' ':
          if (!showMediaControls) break;
          event.preventDefault();
          if (event.repeat && !isSpaceHeldRef.current) {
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
          if (!showMediaControls) break;
          event.preventDefault();
          cyclePlaybackRate();
          break;
        case 'ArrowLeft':
        case 'ArrowRight':
          if (!showMediaControls) break;
          event.preventDefault();
          let skipAmount = 1;
          if (event.ctrlKey && event.shiftKey) skipAmount = 30;
          else if (event.shiftKey) skipAmount = 10;
          else if (event.ctrlKey) skipAmount = 0.1;

          const direction = event.key === 'ArrowRight' ? 1 : -1;
          const nextTime = Math.max(0, Math.min(duration, currentTime + skipAmount * direction));
          setCurrentTime(nextTime);
          if (mediaRef?.current) {
            mediaRef.current.currentTime = nextTime;
          }
          break;
      }
    };

    const handleKeyUp = (event: KeyboardEvent) => {
      if (event.target instanceof HTMLInputElement && event.target.type !== 'range') return;
      if (event.target instanceof HTMLTextAreaElement) return;
      if (event.key !== ' ') return;
      if (!showMediaControls) return;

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
  }, [currentTime, cyclePlaybackRate, duration, handleZoomToggle, mediaRef, playbackRate, showMediaControls, toggleMute, togglePIP, togglePlay]);

  const formatTime = (time: number) => {
    if (Number.isNaN(time)) return '00:00';
    const minutes = Math.floor(time / 60).toString().padStart(2, '0');
    const seconds = Math.floor(time % 60).toString().padStart(2, '0');
    return `${minutes}:${seconds}`;
  };

  return (
    <>
      {showMediaControls && isSpaceHeldUI && (
        <div className="absolute top-12 left-1/2 -translate-x-1/2 bg-black/70 text-white px-6 py-2 rounded-full font-bold tracking-widest flex items-center gap-2 z-50 pointer-events-none animate-pulse border border-white/10">
          <span>{playbackRate * 2}x</span>
        </div>
      )}

      <div className={`controls-overlay absolute bottom-0 left-0 right-0 p-6 pt-12 bg-gradient-to-t from-black/90 via-black/50 to-transparent transition-opacity duration-300 z-30 flex flex-col gap-3 ${controlsVisible ? 'opacity-100 pointer-events-none' : 'opacity-0 pointer-events-none'}`}>
        <div className="w-full h-2 flex items-center pointer-events-auto group/seek flex-none">
          {showMediaControls ? (
            <input
              type="range"
              min={0}
              max={duration || 100}
              step="any"
              value={currentTime}
              onPointerDown={() => {
                wasPlayingBeforeSeek.current = !mediaRef?.current?.paused;
                mediaRef?.current?.pause();
              }}
              onPointerUp={() => {
                if (wasPlayingBeforeSeek.current) void mediaRef?.current?.play();
              }}
              onPointerCancel={() => {
                if (wasPlayingBeforeSeek.current) void mediaRef?.current?.play();
              }}
              onChange={handleSeek}
              onKeyDown={handleSeekKeyDown}
              className="w-full h-1.5 bg-white/30 rounded-lg appearance-none cursor-pointer accent-blue-500 group-hover/seek:h-2 transition-all"
            />
          ) : (
            <div className="w-full h-2" />
          )}
        </div>

        <div className="h-8 flex items-center gap-4 pointer-events-auto text-white flex-none">
          <div className="h-8 flex items-center gap-5 min-w-0 flex-1">
            {showMediaControls && (
              <>
                <button onClick={togglePlay} className="hover:text-blue-400 transition-colors" aria-label={isPlaying ? '?쇱떆?뺤?' : '?ъ깮'}>
                  {isPlaying ? <Pause className="w-6 h-6 fill-current" /> : <Play className="w-6 h-6 fill-current" />}
                </button>

                <div className="flex items-center gap-2 group/vol">
                  <button onClick={toggleMute} className="hover:text-blue-400 transition-colors" aria-label="?뚯냼嫄??좉?">
                    {isMuted || volume === 0 ? <VolumeX className="w-5 h-5" /> : <Volume2 className="w-5 h-5" />}
                  </button>
                  <input
                    type="range"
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
              </>
            )}
          </div>

          <div className="h-8 flex items-center gap-4 relative shrink-0 ml-auto">
            {showMediaControls && (
              <>
                <div className="flex flex-col items-end">
                  {showRateMenu && (
                    <div
                      className="absolute bottom-full right-0 mb-4 bg-zinc-900/95 backdrop-blur-xl border border-white/10 rounded-2xl p-4 shadow-2xl w-64 animate-in fade-in slide-in-from-bottom-2 duration-200"
                      onPointerDown={(event) => event.stopPropagation()}
                    >
                      <div className="flex items-center justify-between mb-4">
                        <span className="text-xs font-bold text-zinc-500 uppercase tracking-wider">Playback Speed</span>
                        <span className="text-sm font-mono font-bold text-blue-400">{playbackRate.toFixed(2)}x</span>
                      </div>

                      <input
                        type="range"
                        min="0.1"
                        max="3"
                        step="0.05"
                        value={playbackRate}
                        onChange={(event) => {
                          const rate = parseFloat(event.target.value);
                          setPlaybackRate(rate);
                          localStorage.setItem('menai_playbackRate', String(rate));
                          if (mediaRef?.current) {
                            mediaRef.current.playbackRate = rate;
                          }
                        }}
                        className="w-full h-1.5 bg-white/20 rounded-lg appearance-none cursor-pointer accent-blue-500 mb-6"
                      />

                      <div className="grid grid-cols-5 gap-1">
                        {[1, 1.5, 2, 2.5, 3].map((rate) => (
                          <button
                            key={rate}
                            onClick={() => {
                              setPlaybackRate(rate);
                              localStorage.setItem('menai_playbackRate', String(rate));
                              if (mediaRef?.current) {
                                mediaRef.current.playbackRate = rate;
                              }
                              setShowRateMenu(false);
                            }}
                            className={`py-1.5 rounded-lg text-xs font-bold transition-all ${playbackRate === rate ? 'bg-blue-600 text-white' : 'bg-white/5 text-zinc-400 hover:bg-white/10 hover:text-white'}`}
                          >
                            {rate}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                  <button
                    onClick={() => {
                      setShowRateMenu((prev) => !prev);
                      setShowPitchMenu(false);
                    }}
                    className={`text-sm font-bold px-3 py-1 rounded-full transition-all border ${showRateMenu ? 'bg-blue-600 border-blue-500 text-white shadow-lg shadow-blue-600/20' : 'bg-white/10 border-white/10 text-white/80 hover:bg-white/20 hover:text-white'}`}
                    aria-label="?ъ깮 ?띾룄 議곗젅"
                  >
                    {playbackRate}x
                  </button>
                </div>

                {pitchKey !== undefined && onPitchChange && (
                  <div className="flex flex-col items-end">
                    {showPitchMenu && (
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
                                setShowPitchMenu(false);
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
                      onClick={() => {
                        setShowPitchMenu((prev) => !prev);
                        setShowRateMenu(false);
                      }}
                      className={`text-sm font-bold px-3 py-1 rounded-full transition-all border ${pitchDisabled ? 'bg-white/5 border-white/10 text-white/35' : showPitchMenu ? 'bg-blue-600 border-blue-500 text-white shadow-lg shadow-blue-600/20' : 'bg-white/10 border-white/10 text-white/80 hover:bg-white/20 hover:text-white'}`}
                      title={pitchDisabled ? 'Large files cannot use key control' : undefined}
                      aria-label="?쇱튂 議곗젅"
                    >
                      {pitchKey > 0 ? `+${pitchKey}` : pitchKey} Key
                    </button>
                  </div>
                )}

                {isVideo && togglePIP && (
                  <button onClick={togglePIP} className="hover:text-blue-400 transition-colors" aria-label="PIP 紐⑤뱶">
                    <PictureInPicture className="w-5 h-5" />
                  </button>
                )}
              </>
            )}

            {toggleFullscreen && (
              <button
                onClick={toggleFullscreen}
                className="w-8 h-8 flex items-center justify-center hover:text-blue-400 transition-colors"
                aria-label="?꾩껜?붾㈃"
              >
                {isFullscreen ? <Minimize className="w-5 h-5" /> : <Maximize className="w-5 h-5" />}
              </button>
            )}
          </div>
        </div>
      </div>
    </>
  );
};
