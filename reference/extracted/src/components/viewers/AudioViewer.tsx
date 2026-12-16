import React, { useState, useEffect, useRef } from 'react';
import { Music, Loader2 } from 'lucide-react';
import { MarqueeText } from '../ui/MarqueeText';
import { CustomController } from '../ui/CustomController';
import { Visualizer } from '../ui/Visualizer';
import { usePitchShifter } from '../../hooks/usePitchShifter';

interface AudioViewerProps {
  src: string;
  audioMetadata: any | null;
  coverArtUrl: string | null;
  audioAlbumArtBg: boolean;
  path: string;
  fileName: string;
  fileSize?: number;
  isFullscreen?: boolean;
  toggleFullscreen?: () => void;
  controlsVisible?: boolean;
  restoreState?: { currentTime: number; wasPlaying: boolean } | null;
  onRestoreConsumed?: () => void;
  pitchDisabled?: boolean;
  registerMediaStateProvider?: (provider: (() => { currentTime: number; wasPlaying: boolean } | null) | null) => void;
}

const defaultVisualizerSettings = {
  barCount: 20,
  decayRate: 0.99,
  quantizeSteps: 20,
  maxDecay: 0.995,
  minAttack: 1.005,
  minAdd: 0.1,
  topClipPercent: 0,
  bottomClipPercent: 40
};

export const AudioViewer = ({ src, audioMetadata, coverArtUrl, audioAlbumArtBg, path, fileName, fileSize, isFullscreen, toggleFullscreen, controlsVisible, restoreState, onRestoreConsumed, pitchDisabled, registerMediaStateProvider }: AudioViewerProps) => {
  const mediaRef = useRef<HTMLAudioElement>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  
  const { pitchKey, setPitchKey, isDecoding, initAudio, analyserNode } = usePitchShifter(src, path, mediaRef, fileSize);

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

  return (
    <div className="absolute inset-0 w-full h-full flex items-center justify-center pointer-events-none overflow-hidden">
      {audioAlbumArtBg && coverArtUrl && (
        <div 
          className="absolute inset-0 w-full h-full bg-cover bg-center blur-2xl scale-110 transition-all duration-1000"
          style={{ backgroundImage: `url(${coverArtUrl})` }}
        />
      )}
      <div className="bg-zinc-900/30 backdrop-blur-xl p-10 rounded-3xl border border-white/10 shadow-2xl flex flex-col items-center w-[400px] h-[550px] pointer-events-auto z-10 relative">
        {isDecoding && (
          <div className="absolute inset-0 bg-black/60 rounded-3xl flex flex-col items-center justify-center z-50 backdrop-blur-sm">
            <Loader2 className="w-10 h-10 text-blue-500 animate-spin mb-4" />
            <span className="text-white font-medium tracking-widest">디코딩 중...</span>
          </div>
        )}
        <div className="w-64 h-64 bg-zinc-800 rounded-none flex items-center justify-center mb-8 shrink-0 overflow-hidden shadow-[0_0_30px_rgba(0,0,0,0.5)] relative">
          {coverArtUrl ? (
            <img src={coverArtUrl} alt="Cover Art" className="w-full h-full object-cover" />
          ) : (
            <div className="w-full h-full flex items-center justify-center bg-zinc-800">
              <Music className={`w-24 h-24 text-zinc-600 ${isPlaying ? 'animate-pulse' : ''}`} />
            </div>
          )}
        </div>

        <div className="w-full text-center space-y-2 mb-4 px-4 overflow-hidden">
          <MarqueeText text={audioMetadata?.common.title || fileName} textClassName="text-2xl font-bold text-white" />
          {audioMetadata?.common.artist && <MarqueeText text={audioMetadata.common.artist} textClassName="text-white font-medium" />}
          {audioMetadata?.common.album && <MarqueeText text={audioMetadata.common.album} textClassName="text-white text-sm" />}
        </div>

        <div className="w-[230px] h-16 mt-auto shrink-0">
          <Visualizer analyser={analyserNode} settings={defaultVisualizerSettings} />
        </div>

        <audio
          ref={mediaRef}
          src={src}
          crossOrigin="anonymous"
          autoPlay
          onPlay={initAudio}
          onLoadedMetadata={(event) => {
            if (restoreState) {
              const media = event.currentTarget;
              media.currentTime = Math.min(restoreState.currentTime, Number.isFinite(media.duration) ? media.duration : restoreState.currentTime);
              if (restoreState.wasPlaying) {
                void media.play();
              }
              onRestoreConsumed?.();
            }
          }}
          className="hidden"
        />
      </div>

      <CustomController
        isVideo={false}
        isFullscreen={isFullscreen}
        toggleFullscreen={toggleFullscreen}
        controlsVisible={controlsVisible}
        mediaRef={mediaRef}
        onStateChange={({ isPlaying }) => setIsPlaying(isPlaying)}
        pitchKey={pitchKey}
        onPitchChange={setPitchKey}
        pitchDisabled={pitchDisabled}
      />
    </div>
  );
};
