import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Loader2 } from 'lucide-react';
import { useZoomPan } from '../../hooks/useZoomPan';
import { Minimap } from '../ui/Minimap';
import { CustomController } from '../ui/CustomController';
import { usePitchShifter } from '../../hooks/usePitchShifter';

interface VideoViewerProps {
  src: string;
  path: string;
  fileSize?: number;
  imageRendering: string;
  onResolutionChange?: (res: { w: number, h: number }) => void;
  isFullscreen?: boolean;
  toggleFullscreen?: () => void;
  controlsVisible?: boolean;
  restoreState?: { currentTime: number; wasPlaying: boolean } | null;
  onRestoreConsumed?: () => void;
  pitchDisabled?: boolean;
  registerMediaStateProvider?: (provider: (() => { currentTime: number; wasPlaying: boolean } | null) | null) => void;
  registerCopyImageDataProvider?: (provider: (() => Promise<Uint8Array | null>) | null) => void;
}

export const VideoViewer = ({ src, path, fileSize, imageRendering, onResolutionChange, isFullscreen, toggleFullscreen, controlsVisible, restoreState, onRestoreConsumed, pitchDisabled, registerMediaStateProvider, registerCopyImageDataProvider }: VideoViewerProps) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const mediaRef = useRef<HTMLVideoElement>(null);

  const {
    scale, pan, isDragging, resolution, fitScale,
    handleWheel, handlePointerDown, handlePointerMove, handlePointerUp,
    handleMediaLoad, handleZoomToggle, resetZoomPan, setPan
  } = useZoomPan(containerRef);

  const { pitchKey, setPitchKey, isDecoding, initAudio } = usePitchShifter(src, path, mediaRef, fileSize);

  useEffect(() => {
    resetZoomPan();
  }, [src, resetZoomPan]);

  useEffect(() => {
    if (resolution && onResolutionChange) onResolutionChange(resolution);
  }, [resolution, onResolutionChange]);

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

  useEffect(() => {
    if (!registerCopyImageDataProvider) return;

    registerCopyImageDataProvider(async () => {
      const video = mediaRef.current;
      if (!video || !video.videoWidth || !video.videoHeight) {
        return null;
      }

      const canvas = document.createElement('canvas');
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;

      const context = canvas.getContext('2d');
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
    });

    return () => {
      registerCopyImageDataProvider(null);
    };
  }, [registerCopyImageDataProvider]);

  const togglePIP = useCallback(async () => {
    if (mediaRef.current) {
      try {
        if (document.pictureInPictureElement) await document.exitPictureInPicture();
        else await mediaRef.current.requestPictureInPicture();
      } catch (err) { console.error(err); }
    }
  }, []);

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
          transformOrigin: 'center center'
        }}
      >
        <video
          ref={mediaRef}
          src={src}
          crossOrigin="anonymous"
          autoPlay
          loop
          onPlay={initAudio}
          className="w-full h-full object-contain pointer-events-none select-none"
          style={{ imageRendering: imageRendering as any }}
          draggable={false}
          onDragStart={(e) => e.preventDefault()}
          onLoadedMetadata={(e) => {
            handleMediaLoad(e.currentTarget.videoWidth, e.currentTarget.videoHeight);
            if (restoreState) {
              const media = e.currentTarget;
              media.currentTime = Math.min(restoreState.currentTime, Number.isFinite(media.duration) ? media.duration : restoreState.currentTime);
              if (restoreState.wasPlaying) {
                void media.play();
              }
              onRestoreConsumed?.();
            }
          }}
        />
      </div>

      {src && <Minimap
        currentMediaUrl={src}
        isImage={false}
        isVideo={true}
        resolution={resolution}
        scale={scale}
        pan={pan}
        fitScale={fitScale}
        containerWidth={containerRef.current?.clientWidth || 1}
        containerHeight={containerRef.current?.clientHeight || 1}
        setPan={setPan}
      />}

      <CustomController
        isVideo={true}
        isFullscreen={isFullscreen}
        toggleFullscreen={toggleFullscreen}
        controlsVisible={controlsVisible}
        togglePIP={togglePIP}
        handleZoomToggle={() => handleZoomToggle(false)}
        mediaRef={mediaRef}
        pitchKey={pitchKey}
        onPitchChange={setPitchKey}
        pitchDisabled={pitchDisabled}
      />
    </div>
  );
};
