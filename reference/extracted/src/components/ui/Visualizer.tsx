import React, { useEffect, useRef } from 'react';

export interface VisualizerSettings {
  barCount: number;
  decayRate: number;
  quantizeSteps: number;
  maxDecay: number;
  minAttack: number;
  minAdd: number;
  topClipPercent: number;
  bottomClipPercent: number;
}

interface VisualizerProps {
  analyser: AnalyserNode | null;
  settings: VisualizerSettings;
}

export const Visualizer = ({ analyser, settings }: VisualizerProps) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const animationRef = useRef<number | null>(null);
  const dataArrayRef = useRef<Uint8Array | null>(null);
  const timeDataArrayRef = useRef<Uint8Array | null>(null);
  
  const smoothedValues = useRef<number[]>(new Array(2048).fill(0));
  const globalMaxRef = useRef<number>(0);
  const globalMinRef = useRef<number>(255);

  const settingsRef = useRef(settings);
  useEffect(() => {
    settingsRef.current = settings;
  }, [settings]);

  useEffect(() => {
    if (!analyser) return;

    dataArrayRef.current = new Uint8Array(analyser.frequencyBinCount);
    timeDataArrayRef.current = new Uint8Array(analyser.fftSize);

    const draw = () => {
      if (!analyser || !dataArrayRef.current || !timeDataArrayRef.current) return;

      const freqDataArray = dataArrayRef.current;
      const timeDataArray = timeDataArrayRef.current;
      const frequencyBuffer = new Uint8Array(freqDataArray.length);
      const timeDomainBuffer = new Uint8Array(timeDataArray.length);

      analyser.getByteFrequencyData(frequencyBuffer);
      analyser.getByteTimeDomainData(timeDomainBuffer);

      const freqData = frequencyBuffer;
      const { barCount, decayRate, quantizeSteps, maxDecay, minAttack, minAdd, topClipPercent, bottomClipPercent } = settingsRef.current;

      const rawData: number[] = [];
      for (let i = 0; i < barCount; i++) {
        rawData.push(freqData[i * 2] || 0);
      }

      let currentMax = 0;
      let currentMin = 255;
      
      if (topClipPercent > 0 || bottomClipPercent > 0) {
        const sortedData = [...rawData].sort((a, b) => a - b);
        const bottomIndex = Math.floor(sortedData.length * (bottomClipPercent / 100));
        const topIndex = Math.floor(sortedData.length * (1 - topClipPercent / 100)) - 1;
        
        currentMin = sortedData[Math.max(0, bottomIndex)];
        currentMax = sortedData[Math.min(sortedData.length - 1, Math.max(0, topIndex))];
      } else {
        for (let i = 0; i < rawData.length; i++) {
          if (rawData[i] > currentMax) currentMax = rawData[i];
          if (rawData[i] < currentMin) currentMin = rawData[i];
        }
      }

      if (currentMax > globalMaxRef.current) globalMaxRef.current = currentMax;
      else globalMaxRef.current = Math.max(10, globalMaxRef.current * maxDecay);

      if (currentMin < globalMinRef.current) globalMinRef.current = currentMin;
      else globalMinRef.current = Math.min(200, globalMinRef.current * minAttack + minAdd);

      const min = globalMinRef.current;
      const max = globalMaxRef.current;
      const range = Math.max(10, max - min);

      const quantizedData = rawData.map((val) => {
        let normalized = (val - min) / range;
        normalized = Math.max(0, Math.min(1, normalized));
        return Math.round(normalized * quantizeSteps) / quantizeSteps;
      });

      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const w = canvas.width = canvas.clientWidth;
      const h = canvas.height = canvas.clientHeight;
      ctx.clearRect(0, 0, w, h);

      const barWidth = w / barCount;

      const drawBars = (data: number[]) => {
        ctx.fillStyle = '#ffffff'; 
        const centerY = h / 2;
        const barW = Math.max(2, barWidth * 0.3); 
        const radius = barW / 2;

        for (let i = 0; i < barCount; i++) {
          const val = data[i] || 0;
          const barH = Math.max(barW, val * h * 0.53); 
          const x = i * barWidth + (barWidth - barW) / 2;
          const y = centerY - barH / 2;
          
          ctx.beginPath();
          if (ctx.roundRect) {
            ctx.roundRect(x, y, barW, barH, radius);
          } else {
            ctx.rect(x, y, barW, barH);
          }
          ctx.fill();
        }
      };

      const dynamicData = quantizedData.map((target, i) => {
        const old = (smoothedValues.current as number[])[i] || 0;
        let current: number;
        if (target >= old) {
          current = target; 
        } else {
          current = old * decayRate; 
          if (current < target) current = target; 
          if (current < 0.01) current = 0;
        }
        (smoothedValues.current as number[])[i] = current;
        return current;
      });

      const spatial = dynamicData.map((val, i) => {
        const prev = dynamicData[i - 1] ?? val;
        const next = dynamicData[i + 1] ?? val;
        return (prev + val * 2 + next) / 4;
      });
      drawBars(spatial);

      animationRef.current = requestAnimationFrame(draw);
    };

    animationRef.current = requestAnimationFrame(draw);

    return () => {
      if (animationRef.current) cancelAnimationFrame(animationRef.current);
    };
  }, [analyser]);

  return <canvas ref={canvasRef} className="w-full h-full bg-transparent" />;
};
