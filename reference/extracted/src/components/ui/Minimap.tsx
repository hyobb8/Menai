import React from 'react';

interface MinimapProps {
  currentMediaUrl: string;
  isImage: boolean;
  isVideo: boolean;
  resolution: { w: number, h: number } | null;
  scale: number;
  pan: { x: number, y: number };
  fitScale: number;
  containerWidth: number;
  containerHeight: number;
  setPan: React.Dispatch<React.SetStateAction<{ x: number, y: number }>>;
}

export const Minimap = ({ currentMediaUrl, isImage, isVideo, resolution, scale, pan, fitScale, containerWidth, containerHeight, setPan }: MinimapProps) => {
  const [showIndicator, setShowIndicator] = React.useState(false);
  const timerRef = React.useRef<NodeJS.Timeout | null>(null);

  const realZoomPct = Math.round(scale * 100);

  React.useEffect(() => {
    setShowIndicator(true);
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => {
      setShowIndicator(false);
    }, 2000);
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, [scale]);

  const showMinimap = scale > fitScale && resolution;

  const handleMinimapPointerEvent = (e: React.PointerEvent) => {
    if (e.type === 'pointermove' && e.buttons !== 1) return;
    if (e.type === 'pointerdown' && e.button !== 0) return;
    e.stopPropagation();

    const minimapContainer = e.currentTarget as HTMLDivElement;
    const rect = minimapContainer.getBoundingClientRect();

    if (resolution) {
      if (e.type === 'pointerdown') {
        e.currentTarget.setPointerCapture(e.pointerId);
      }

      const cx = (e.clientX - rect.left) / rect.width;
      const cy = (e.clientY - rect.top) / rect.height;

      setPan({
        x: (0.5 - cx) * (resolution.w * scale),
        y: (0.5 - cy) * (resolution.h * scale)
      });
    }
  };

  const handleMinimapPointerUp = (e: React.PointerEvent) => {
    e.currentTarget.releasePointerCapture(e.pointerId);
  };

  if (!resolution) return null;

  const mWidth = resolution.w;
  const mHeight = resolution.h;

  const indicatorWidthPct = (containerWidth / (mWidth * scale)) * 100;
  const indicatorHeightPct = (containerHeight / (mHeight * scale)) * 100;

  const leftCenterPct = 50 - (pan.x / (mWidth * scale)) * 100;
  const topCenterPct = 50 - (pan.y / (mHeight * scale)) * 100;

  const leftPct = leftCenterPct - (indicatorWidthPct / 2);
  const topPct = topCenterPct - (indicatorHeightPct / 2);

  return (
    <div className="controls-overlay absolute right-6 bottom-28 z-20 flex flex-col items-end gap-2 pointer-events-none">
      <div 
        className="zoom-indicator pointer-events-auto mb-1 bg-black/50 backdrop-blur-sm px-2 py-1 rounded text-white text-xs font-mono transition-opacity duration-500"
        style={{ opacity: showIndicator ? 1 : 0 }}
      >
        {realZoomPct}%
      </div>
      {showMinimap && (
        <div
          className="minimap-container pointer-events-auto"
          style={{
            aspectRatio: `${resolution.w} / ${resolution.h}`,
            cursor: 'crosshair'
          }}
          onPointerDown={handleMinimapPointerEvent}
          onPointerMove={handleMinimapPointerEvent}
          onPointerUp={handleMinimapPointerUp}
          onPointerCancel={handleMinimapPointerUp}
        >
          {isVideo ? (
            <video src={currentMediaUrl} className="w-full h-full object-contain opacity-70 pointer-events-none select-none" draggable={false} onDragStart={(e) => e.preventDefault()} />
          ) : isImage ? (
            <img src={currentMediaUrl} className="w-full h-full object-contain opacity-70 pointer-events-none select-none" draggable={false} onDragStart={(e) => e.preventDefault()} />
          ) : null}

          <div
            className="minimap-viewport"
            style={{
              width: `${indicatorWidthPct}%`,
              height: `${indicatorHeightPct}%`,
              left: `${leftPct}%`,
              top: `${topPct}%`,
              boxShadow: '0 0 0 1000px rgba(0, 0, 0, 0.5)'
            }}
          />
        </div>
      )}
    </div>
  );
};
