import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useZoomPan } from '../../hooks/useZoomPan';
import { useMediaLoadRetry } from '../../hooks/useMediaLoadRetry';
import { Minimap } from '../ui/Minimap';
import { CopyActionsConfig, CustomController } from '../ui/CustomController';
import { MediaLoadStatusToast } from '../ui/MediaLoadStatusToast';
import { GifCanvasPlayer, GifPlaybackState, GifPlayerHandle } from './GifCanvasPlayer';
import { probeMediaAccess, saveImageOrientation } from '../../lib/tauriUtils';

interface ImageViewerProps {
  src: string;
  path: string;
  fileName: string;
  isRemote?: boolean;
  imageRendering: string;
  onResolutionChange?: (res: { w: number; h: number }) => void;
  isFullscreen?: boolean;
  toggleFullscreen?: () => void;
  controlsVisible?: boolean;
  shortcutsDisabled?: boolean;
  copyActions?: CopyActionsConfig;
  onRevealInFolder?: () => void;
  registerCopyImageDataProvider?: (provider: (() => Promise<Uint8Array | null>) | null) => void;
  onOrientationSaved?: () => void;
  onMediaReady?: () => void;
  onNotify?: (message: string, tone?: 'success' | 'error') => void;
}

const SAVABLE_IMAGE_EXTENSIONS = new Set(['jpg', 'jpeg', 'png', 'webp', 'bmp', 'gif']);

export const ImageViewer = ({
  src,
  path,
  fileName,
  isRemote = false,
  imageRendering,
  onResolutionChange,
  isFullscreen,
  toggleFullscreen,
  controlsVisible,
  shortcutsDisabled,
  copyActions,
  onRevealInFolder,
  registerCopyImageDataProvider,
  onOrientationSaved,
  onMediaReady,
  onNotify,
}: ImageViewerProps) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const imgRef = useRef<HTMLImageElement>(null);
  const gifRef = useRef<GifPlayerHandle>(null);

  const [rotationDeg, setRotationDeg] = useState(0);
  const [flipH, setFlipH] = useState(false);
  const [flipV, setFlipV] = useState(false);
  const [isSavingOrientation, setIsSavingOrientation] = useState(false);
  const [gifState, setGifState] = useState<GifPlaybackState>({
    isAnimated: false,
    isPlaying: false,
    currentFrame: 0,
    totalFrames: 0,
    playbackRate: 1,
  });

  const fileExt = useMemo(() => {
    const dot = fileName.lastIndexOf('.');
    return dot >= 0 ? fileName.slice(dot + 1).toLowerCase() : '';
  }, [fileName]);

  const isGif = fileExt === 'gif';
  const canSaveToFile = SAVABLE_IMAGE_EXTENSIONS.has(fileExt) && !(isGif && gifState.isAnimated);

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
    isRemote,
    stallTimeoutMs: isGif ? 0 : undefined,
    probeAccess: probeCurrentFile,
  });

  const handleLoaded = useCallback(
    (width: number, height: number) => {
      markReady();
      handleMediaLoad(width, height);
    },
    [handleMediaLoad, markReady]
  );

  useEffect(() => {
    if (loadStatus === 'ready') {
      onMediaReady?.();
    }
  }, [loadStatus, onMediaReady]);

  useEffect(() => {
    setRotationDeg(0);
    setFlipH(false);
    setFlipV(false);
    setGifState({
      isAnimated: false,
      isPlaying: false,
      currentFrame: 0,
      totalFrames: 0,
      playbackRate: 1,
    });
    resetZoomPan();
  }, [path, resetZoomPan]);

  const currentSrcRef = useRef(effectiveSrc);
  currentSrcRef.current = effectiveSrc;

  useEffect(() => {
    const img = imgRef.current;
    if (img && currentSrcRef.current && img.getAttribute('src') !== currentSrcRef.current) {
      img.src = currentSrcRef.current;
    }
    if (!isGif && img && img.complete && img.naturalWidth > 0) {
      handleLoaded(img.naturalWidth, img.naturalHeight);
    }
    return () => {
      if (img) {
        img.removeAttribute('src');
      }
    };
  }, [effectiveSrc, handleLoaded, isGif]);

  useEffect(() => {
    if (resolution && onResolutionChange) {
      const quarter = Math.abs(rotationDeg % 180) === 90;
      onResolutionChange(quarter ? { w: resolution.h, h: resolution.w } : resolution);
    }
  }, [onResolutionChange, resolution, rotationDeg]);

  const captureCurrentImagePng = useCallback(async (): Promise<Uint8Array | null> => {
    if (isGif && gifState.isAnimated && gifRef.current) {
      return await gifRef.current.captureCurrentFramePng();
    }
    const img = imgRef.current;
    if (!img || !img.naturalWidth || !img.naturalHeight) return null;

    const canvas = document.createElement('canvas');
    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    try {
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise<Blob | null>((resolve) => {
        canvas.toBlob((b) => resolve(b), 'image/png');
      });
      if (!blob) return null;
      return new Uint8Array(await blob.arrayBuffer());
    } catch {
      return null;
    }
  }, [gifState.isAnimated, isGif]);

  useEffect(() => {
    if (!registerCopyImageDataProvider) return;
    registerCopyImageDataProvider(captureCurrentImagePng);
    return () => registerCopyImageDataProvider(null);
  }, [captureCurrentImagePng, registerCopyImageDataProvider]);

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

  const handleSaveOrientationToDisk = useCallback(async () => {
    if (isSavingOrientation) return;
    if (rotationDeg === 0 && !flipH && !flipV) {
      onNotify?.('변경된 방향이 없습니다.', 'error');
      return;
    }
    if (!canSaveToFile) {
      onNotify?.('이 이미지 형식은 원본 방향 저장을 지원하지 않습니다.', 'error');
      return;
    }

    setIsSavingOrientation(true);
    try {
      const result = await saveImageOrientation(path, rotationDeg, flipH, flipV);
      if (!result.ok) {
        onNotify?.(result.error || '방향 저장에 실패했습니다.', 'error');
        return;
      }
      setRotationDeg(0);
      setFlipH(false);
      setFlipV(false);
      onOrientationSaved?.();
      onNotify?.('원본 이미지 방향이 저장되었습니다. (메타데이터·날짜 유지)');
    } finally {
      setIsSavingOrientation(false);
    }
  }, [canSaveToFile, flipH, flipV, isSavingOrientation, onNotify, onOrientationSaved, path, rotationDeg]);

  const innerTransform = `rotate(${rotationDeg}deg) scaleX(${flipH ? -1 : 1}) scaleY(${flipV ? -1 : 1})`;

  return (
    <div
      className="absolute inset-0 w-full h-full overflow-hidden touch-none select-none"
      ref={containerRef}
      onWheel={(event) => handleWheel(event, false)}
      onPointerDown={(event) => handlePointerDown(event, false)}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      onContextMenu={(event) => event.preventDefault()}
    >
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
          {isGif ? (
            <GifCanvasPlayer
              ref={gifRef}
              src={effectiveSrc}
              filePath={path}
              imageRendering={imageRendering}
              onMediaLoad={handleLoaded}
              onError={markError}
              onStateChange={setGifState}
            />
          ) : (
            <img
              ref={imgRef}
              src={effectiveSrc}
              alt="Media"
              className="w-full h-full object-contain pointer-events-none select-none"
              style={{ imageRendering: imageRendering as React.CSSProperties['imageRendering'] }}
              draggable={false}
              onDragStart={(event) => event.preventDefault()}
              onError={markError}
              onLoad={(event) => handleLoaded(event.currentTarget.naturalWidth, event.currentTarget.naturalHeight)}
            />
          )}
        </div>
      </div>

      <MediaLoadStatusToast
        visible={showPendingBadge}
        status={loadStatus}
        statusText={statusText}
        onRetry={manualRetry}
      />

      {loadStatus === 'ready' && effectiveSrc && (
        <Minimap
          currentMediaUrl={effectiveSrc}
          isImage={true}
          isVideo={false}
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
        isVideo={false}
        isFullscreen={isFullscreen}
        toggleFullscreen={toggleFullscreen}
        handleZoomToggle={() => handleZoomToggle(false)}
        showMediaControls={false}
        controlsVisible={controlsVisible}
        shortcutsDisabled={shortcutsDisabled}
        gifState={isGif ? gifState : undefined}
        onGifTogglePlay={isGif ? () => gifRef.current?.togglePlay() : undefined}
        onGifSeekFrame={isGif ? (frame) => gifRef.current?.seekToFrame(frame) : undefined}
        onGifSetRate={isGif ? (rate) => gifRef.current?.setPlaybackRate(rate) : undefined}
        onStepFrame={isGif && gifState.isAnimated ? (delta) => gifRef.current?.stepFrame(delta) : undefined}
        transformControls={{
          rotationDeg,
          flipH,
          flipV,
          onRotateCCW: handleRotateCCW,
          onRotateCW: handleRotateCW,
          onFlipH: () => setFlipH((prev) => !prev),
          onFlipV: () => setFlipV((prev) => !prev),
          onReset: handleResetTransform,
          canSaveToFile,
          isSaving: isSavingOrientation,
          onSaveToFile: () => {
            void handleSaveOrientationToDisk();
          },
        }}
        onRevealInFolder={onRevealInFolder}
        copyActions={copyActions}
      />
    </div>
  );
};
