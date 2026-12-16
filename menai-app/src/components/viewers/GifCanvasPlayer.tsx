import React, { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { readBinaryFileBytes } from '../../lib/tauriUtils';

export interface GifPlaybackState {
  isAnimated: boolean;
  isPlaying: boolean;
  currentFrame: number;
  totalFrames: number;
  playbackRate: number;
}

export interface GifPlayerHandle {
  togglePlay: () => void;
  stepFrame: (delta: -1 | 1) => void;
  seekToFrame: (index: number) => void;
  setPlaybackRate: (rate: number) => void;
  captureCurrentFramePng: () => Promise<Uint8Array | null>;
}

interface GifCanvasPlayerProps {
  src: string;
  filePath: string;
  imageRendering: string;
  onMediaLoad: (width: number, height: number) => void;
  onError?: () => void;
  onStateChange?: (state: GifPlaybackState) => void;
}

interface DecodedGifFrame {
  bitmap: ImageBitmap;
  durationMs: number;
}

type ImageDecoderLike = {
  complete: boolean;
  completed: Promise<void>;
  tracks: {
    selectedTrack: {
      frameCount: number;
      animated: boolean;
    } | null;
  };
  decode: (opts: { frameIndex: number }) => Promise<{ image: VideoFrame }>;
  close: () => void;
};

export const GifCanvasPlayer = forwardRef<GifPlayerHandle, GifCanvasPlayerProps>(
  ({ src, filePath, imageRendering, onMediaLoad, onError, onStateChange }, ref) => {
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const [useFallbackImg, setUseFallbackImg] = useState(false);
    const [isPlaying, setIsPlaying] = useState(true);
    const [currentFrame, setCurrentFrame] = useState(0);
    const [totalFrames, setTotalFrames] = useState(0);
    const [playbackRate, setPlaybackRateState] = useState(1);

    const framesRef = useRef<DecodedGifFrame[]>([]);
    const currentFrameRef = useRef(0);
    const isPlayingRef = useRef(true);
    const playbackRateRef = useRef(1);
    const rafRef = useRef<number | null>(null);
    const lastAdvanceTimeRef = useRef<number>(0);

    const drawFrame = useCallback((frameIdx: number) => {
      const frames = framesRef.current;
      const canvas = canvasRef.current;
      if (!canvas || frames.length === 0) return;
      const clamped = ((frameIdx % frames.length) + frames.length) % frames.length;
      const frame = frames[clamped];
      if (!frame) return;

      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(frame.bitmap, 0, 0, canvas.width, canvas.height);
      currentFrameRef.current = clamped;
      setCurrentFrame(clamped);
    }, []);

    useEffect(() => {
      onStateChange?.({
        isAnimated: !useFallbackImg && totalFrames > 1,
        isPlaying,
        currentFrame,
        totalFrames,
        playbackRate,
      });
    }, [currentFrame, isPlaying, onStateChange, playbackRate, totalFrames, useFallbackImg]);

    useEffect(() => {
      let cancelled = false;
      let decoder: ImageDecoderLike | null = null;
      const localFrames: DecodedGifFrame[] = [];

      setUseFallbackImg(false);
      setIsPlaying(true);
      isPlayingRef.current = true;
      setCurrentFrame(0);
      currentFrameRef.current = 0;
      setTotalFrames(0);
      framesRef.current = [];

      const cleanupFrames = (list: DecodedGifFrame[]) => {
        for (const item of list) {
          try {
            item.bitmap.close();
          } catch {
            // ignore
          }
        }
      };

      const loadAnimatedGif = async () => {
        const DecoderCtor = (window as unknown as { ImageDecoder?: new (init: { data: BufferSource; type: string }) => ImageDecoderLike }).ImageDecoder;
        if (!DecoderCtor) {
          setUseFallbackImg(true);
          return;
        }

        try {
          let bytes = await readBinaryFileBytes(filePath);
          if (!bytes) {
            const resp = await fetch(src);
            if (!resp.ok) {
              throw new Error(`HTTP ${resp.status}`);
            }
            bytes = new Uint8Array(await resp.arrayBuffer());
          }
          if (cancelled) return;

          const dataCopy = new Uint8Array(bytes.byteLength);
          dataCopy.set(bytes);
          decoder = new DecoderCtor({ data: dataCopy, type: 'image/gif' });
          await decoder.completed;
          if (cancelled) {
            decoder.close();
            return;
          }

          const track = decoder.tracks.selectedTrack;
          const frameCount = track?.frameCount ?? 1;
          if (!track || frameCount <= 1) {
            decoder.close();
            if (!cancelled) setUseFallbackImg(true);
            return;
          }

          // Decode up to 600 frames so huge GIFs do not exhaust GPU/RAM bitmaps
          const limit = Math.min(frameCount, 600);
          let width = 0;
          let height = 0;

          for (let i = 0; i < limit; i += 1) {
            if (cancelled) break;
            const result = await decoder.decode({ frameIndex: i });
            const videoFrame = result.image;
            if (i === 0) {
              width = videoFrame.displayWidth;
              height = videoFrame.displayHeight;
            }
            const durationUs = videoFrame.duration ?? 100_000;
            const durationMs = Math.max(20, Math.round(durationUs / 1000) || 100);
            const bitmap = await createImageBitmap(videoFrame);
            videoFrame.close();
            localFrames.push({ bitmap, durationMs });

            if (i === 0 && !cancelled) {
              framesRef.current = localFrames;
              const canvas = canvasRef.current;
              if (canvas) {
                canvas.width = width;
                canvas.height = height;
              }
              onMediaLoad(width, height);
              drawFrame(0);
            }
          }

          decoder.close();
          decoder = null;

          if (cancelled) {
            cleanupFrames(localFrames);
            return;
          }

          framesRef.current = localFrames;
          setTotalFrames(localFrames.length);
          lastAdvanceTimeRef.current = performance.now();
        } catch (err) {
          console.warn('WebCodecs GIF decode fallback to <img>:', err);
          decoder?.close();
          cleanupFrames(localFrames);
          if (!cancelled) {
            setUseFallbackImg(true);
          }
        }
      };

      void loadAnimatedGif();

      return () => {
        cancelled = true;
        if (rafRef.current !== null) {
          cancelAnimationFrame(rafRef.current);
          rafRef.current = null;
        }
        try {
          decoder?.close();
        } catch {
          // ignore
        }
        cleanupFrames(framesRef.current);
        framesRef.current = [];
      };
    }, [drawFrame, filePath, onMediaLoad, src]);

    useEffect(() => {
      if (useFallbackImg || totalFrames <= 1) return;

      const tick = (now: number) => {
        if (isPlayingRef.current && framesRef.current.length > 1) {
          const curr = framesRef.current[currentFrameRef.current];
          const delay = (curr?.durationMs ?? 100) / Math.max(0.1, playbackRateRef.current);
          if (now - lastAdvanceTimeRef.current >= delay) {
            lastAdvanceTimeRef.current = now;
            drawFrame(currentFrameRef.current + 1);
          }
        }
        rafRef.current = requestAnimationFrame(tick);
      };

      lastAdvanceTimeRef.current = performance.now();
      rafRef.current = requestAnimationFrame(tick);

      return () => {
        if (rafRef.current !== null) {
          cancelAnimationFrame(rafRef.current);
          rafRef.current = null;
        }
      };
    }, [drawFrame, totalFrames, useFallbackImg]);

    useImperativeHandle(ref, () => ({
      togglePlay: () => {
        if (framesRef.current.length <= 1) return;
        const next = !isPlayingRef.current;
        isPlayingRef.current = next;
        lastAdvanceTimeRef.current = performance.now();
        setIsPlaying(next);
      },
      stepFrame: (delta: -1 | 1) => {
        if (framesRef.current.length <= 1) return;
        isPlayingRef.current = false;
        setIsPlaying(false);
        drawFrame(currentFrameRef.current + delta);
      },
      seekToFrame: (index: number) => {
        if (framesRef.current.length <= 1) return;
        lastAdvanceTimeRef.current = performance.now();
        drawFrame(index);
      },
      setPlaybackRate: (rate: number) => {
        const normalized = Math.max(0.1, Math.min(4, rate));
        playbackRateRef.current = normalized;
        setPlaybackRateState(normalized);
      },
      captureCurrentFramePng: async () => {
        const canvas = canvasRef.current;
        if (!canvas || canvas.width <= 0 || canvas.height <= 0) return null;
        const blob = await new Promise<Blob | null>((resolve) => {
          canvas.toBlob((nextBlob) => resolve(nextBlob), 'image/png');
        });
        if (!blob) return null;
        return new Uint8Array(await blob.arrayBuffer());
      },
    }), [drawFrame]);

    if (useFallbackImg) {
      return (
        <img
          src={src}
          alt="Media"
          className="w-full h-full object-contain pointer-events-none select-none"
          style={{ imageRendering: imageRendering as React.CSSProperties['imageRendering'] }}
          draggable={false}
          onDragStart={(event) => event.preventDefault()}
          onError={onError}
          onLoad={(event) => onMediaLoad(event.currentTarget.naturalWidth, event.currentTarget.naturalHeight)}
        />
      );
    }

    return (
      <canvas
        ref={canvasRef}
        className="w-full h-full object-contain pointer-events-none select-none"
        style={{ imageRendering: imageRendering as React.CSSProperties['imageRendering'] }}
      />
    );
  }
);

GifCanvasPlayer.displayName = 'GifCanvasPlayer';
