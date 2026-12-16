import React, { useEffect, useRef } from 'react';
import { useZoomPan } from '../../hooks/useZoomPan';
import { Minimap } from '../ui/Minimap';
import { CustomController } from '../ui/CustomController';

interface ImageViewerProps {
  src: string;
  imageRendering: string;
  onResolutionChange?: (res: { w: number; h: number }) => void;
  isFullscreen?: boolean;
  toggleFullscreen?: () => void;
  controlsVisible?: boolean;
}

export const ImageViewer = ({ src, imageRendering, onResolutionChange, isFullscreen, toggleFullscreen, controlsVisible }: ImageViewerProps) => {
  const containerRef = useRef<HTMLDivElement>(null);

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
    setPan
  } = useZoomPan(containerRef);

  useEffect(() => {
    resetZoomPan();
  }, [resetZoomPan, src]);

  useEffect(() => {
    if (resolution && onResolutionChange) {
      onResolutionChange(resolution);
    }
  }, [onResolutionChange, resolution]);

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
          transformOrigin: 'center center'
        }}
      >
        <img
          src={src}
          alt="Media"
          className="w-full h-full object-contain pointer-events-none select-none"
          style={{ imageRendering: imageRendering as React.CSSProperties['imageRendering'] }}
          draggable={false}
          onDragStart={(event) => event.preventDefault()}
          onLoad={(event) => handleMediaLoad(event.currentTarget.naturalWidth, event.currentTarget.naturalHeight)}
        />
      </div>

      {src && (
        <Minimap
          currentMediaUrl={src}
          isImage={true}
          isVideo={false}
          resolution={resolution}
          scale={scale}
          pan={pan}
          fitScale={fitScale}
          containerWidth={containerRef.current?.clientWidth || 1}
          containerHeight={containerRef.current?.clientHeight || 1}
          setPan={setPan}
        />
      )}

      <CustomController
        isVideo={false}
        isFullscreen={isFullscreen}
        toggleFullscreen={toggleFullscreen}
        handleZoomToggle={() => handleZoomToggle(false)}
        showMediaControls={false}
        controlsVisible={controlsVisible}
      />
    </div>
  );
};
