import React, { useState, useCallback, RefObject } from 'react';

export function useZoomPan(containerRef: RefObject<HTMLDivElement | null>, rotationDeg: number = 0) {
  const [scale, setScale] = useState<number>(1);
  const [pan, setPan] = useState<{ x: number, y: number }>({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState<boolean>(false);
  const [dragStart, setDragStart] = useState<{ x: number, y: number }>({ x: 0, y: 0 });
  const [resolution, setResolution] = useState<{w: number, h: number} | null>(null);

  const isQuarterTurn = Math.abs(rotationDeg % 180) === 90;
  const effectiveW = resolution ? (isQuarterTurn ? resolution.h : resolution.w) : 0;
  const effectiveH = resolution ? (isQuarterTurn ? resolution.w : resolution.h) : 0;

  const fitScale = resolution && containerRef.current && effectiveW > 0 && effectiveH > 0
    ? Math.min(containerRef.current.clientWidth / effectiveW, containerRef.current.clientHeight / effectiveH)
    : 1;

  const handleMediaLoad = useCallback((w: number, h: number) => {
    setResolution({ w, h });
    if (containerRef.current && w > 0 && h > 0) {
      const cWidth = containerRef.current.clientWidth;
      const cHeight = containerRef.current.clientHeight;
      const effW = isQuarterTurn ? h : w;
      const effH = isQuarterTurn ? w : h;
      const initialFitScale = Math.min(cWidth / effW, cHeight / effH);
      setScale(initialFitScale < 1 ? initialFitScale : 1);
      setPan({ x: 0, y: 0 });
    }
  }, [isQuarterTurn]);

  const refitToViewport = useCallback((nextRotDeg: number) => {
    if (!resolution || !containerRef.current) return;
    const quarter = Math.abs(nextRotDeg % 180) === 90;
    const effW = quarter ? resolution.h : resolution.w;
    const effH = quarter ? resolution.w : resolution.h;
    if (effW <= 0 || effH <= 0) return;
    const nextFit = Math.min(
      containerRef.current.clientWidth / effW,
      containerRef.current.clientHeight / effH
    );
    setScale(nextFit < 1 ? nextFit : 1);
    setPan({ x: 0, y: 0 });
  }, [containerRef, resolution]);

  const handleWheel = useCallback((e: React.WheelEvent, isAudio: boolean) => {
    if ((e.target as Element).closest('.controls-overlay')) return;
    if (isAudio) return;

    const zoomSensitivity = 0.001;
    const delta = -e.deltaY * zoomSensitivity;
    let newScale = scale * (1 + delta);

    if (newScale < 0.1) newScale = 0.1;
    if (newScale > 50) newScale = 50;

    const cross100 = (scale < 1 && newScale > 1) || (scale > 1 && newScale < 1);
    const crossFit = (scale < fitScale && newScale > fitScale) || (scale > fitScale && newScale < fitScale);

    if (cross100) {
      newScale = 1;
    } else if (crossFit) {
      newScale = fitScale;
    }

    if (newScale <= fitScale) {
       setScale(newScale);
       setPan({x: 0, y: 0});
       return;
    }

    if (!containerRef.current) return;
    const rect = containerRef.current.getBoundingClientRect();

    const cursorX = e.clientX - rect.left - rect.width / 2;
    const cursorY = e.clientY - rect.top - rect.height / 2;

    const ratio = newScale / scale;
    const newPanX = cursorX - (cursorX - pan.x) * ratio;
    const newPanY = cursorY - (cursorY - pan.y) * ratio;

    setScale(newScale);
    setPan({ x: newPanX, y: newPanY });
  }, [scale, fitScale, pan]);

  const handlePointerDown = useCallback((e: React.PointerEvent, isAudio: boolean) => {
    if (e.button !== 0) return;
    if ((e.target as Element).closest('.controls-overlay')) return;
    if (isAudio) return;
    if (scale <= fitScale) return;

    setIsDragging(true);
    setDragStart({ x: e.clientX, y: e.clientY });
    e.currentTarget.setPointerCapture(e.pointerId);
  }, [scale, fitScale]);

  const handlePointerMove = useCallback((e: React.PointerEvent) => {
    if (!isDragging) return;
    const dx = e.clientX - dragStart.x;
    const dy = e.clientY - dragStart.y;
    setPan(prev => ({ x: prev.x + dx, y: prev.y + dy }));
    setDragStart({ x: e.clientX, y: e.clientY });
  }, [isDragging, dragStart]);

  const handlePointerUp = useCallback((e: React.PointerEvent) => {
    setIsDragging(false);
    e.currentTarget.releasePointerCapture(e.pointerId);
  }, []);

  const handleZoomToggle = useCallback((isAudio: boolean) => {
    if (isAudio) return;
    if (!resolution || !containerRef.current) return;

    const isFit = Math.abs(scale - fitScale) < 0.001;
    if (isFit) {
      setScale(1);
    } else {
      setScale(fitScale < 1 ? fitScale : 1);
    }
    setPan({ x: 0, y: 0 });
  }, [scale, fitScale, resolution]);

  const resetZoomPan = useCallback(() => {
    setScale(1);
    setPan({ x: 0, y: 0 });
    setResolution(null);
  }, []);

  return {
    scale, pan, isDragging, resolution, fitScale,
    handleWheel, handlePointerDown, handlePointerMove, handlePointerUp,
    handleMediaLoad, handleZoomToggle, resetZoomPan, setPan, refitToViewport
  };
}
