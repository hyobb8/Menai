import React, { useState, useEffect, useRef } from 'react';
import { PitchShifter } from 'soundtouchjs';
import { readBinaryFileBytes } from '../lib/tauriUtils';

const MAX_PITCH_DECODE_BYTES = 150 * 1024 * 1024;

export const usePitchShifter = (
  src: string | undefined,
  path: string | undefined,
  mediaRef: React.RefObject<HTMLMediaElement | null>,
  fileSize = 0
) => {
  const [pitchKey, setPitchKey] = useState(0);
  const [isDecoding, setIsDecoding] = useState(false);
  const [analyserNode, setAnalyserNode] = useState<AnalyserNode | null>(null);
  
  const audioCtxRef = useRef<AudioContext | null>(null);
  const sourceNodeRef = useRef<MediaElementAudioSourceNode | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const gainNodeRef = useRef<GainNode | null>(null);
  const silentGainNodeRef = useRef<GainNode | null>(null);
  const shifterRef = useRef<any>(null);
  const isDecodedRef = useRef(false);
  const pitchKeyRef = useRef(pitchKey);

  useEffect(() => {
    pitchKeyRef.current = pitchKey;
  }, [pitchKey]);

  // Reset on src change
  useEffect(() => {
    setPitchKey(0);
    isDecodedRef.current = false;

    if (shifterRef.current) {
      shifterRef.current.disconnect();
      shifterRef.current = null;
    }

    if (sourceNodeRef.current && analyserRef.current) {
      sourceNodeRef.current.disconnect();
      sourceNodeRef.current.connect(analyserRef.current);
    }
  }, [src]);

  useEffect(() => {
    if (pitchKey !== 0 && fileSize > MAX_PITCH_DECODE_BYTES) {
      setPitchKey(0);
      return;
    }

    if (pitchKey !== 0 && !isDecodedRef.current && !isDecoding) {
      decodeAndShift();
    } else if (shifterRef.current) {
      shifterRef.current.pitchSemitones = pitchKey;
    }
  }, [pitchKey, fileSize]);

  useEffect(() => {
    const audio = mediaRef.current;
    if (!audio) return;

    const handlePlay = () => {
      if (audioCtxRef.current?.state === 'suspended') {
        audioCtxRef.current.resume();
      }
      if (shifterRef.current && gainNodeRef.current && isDecodedRef.current) {
        if (audio.duration) {
          shifterRef.current.percentagePlayed = audio.currentTime / audio.duration;
        }
        shifterRef.current.connect(gainNodeRef.current);
      }
    };
    const handlePause = () => {
      if (shifterRef.current) {
        shifterRef.current.disconnect();
      }
    };
    const handleSeeked = () => {
      if (shifterRef.current && audio.duration) {
        shifterRef.current.percentagePlayed = audio.currentTime / audio.duration;
      }
    };
    const handleVolumeChange = () => {
      if (gainNodeRef.current) {
        gainNodeRef.current.gain.value = audio.muted ? 0 : audio.volume;
      }
    };
    const handleRateChange = () => {
      if (shifterRef.current) {
        shifterRef.current.tempo = audio.playbackRate;
      }
    };

    audio.addEventListener('play', handlePlay);
    audio.addEventListener('pause', handlePause);
    audio.addEventListener('seeked', handleSeeked);
    audio.addEventListener('volumechange', handleVolumeChange);
    audio.addEventListener('ratechange', handleRateChange);

    return () => {
      audio.removeEventListener('play', handlePlay);
      audio.removeEventListener('pause', handlePause);
      audio.removeEventListener('seeked', handleSeeked);
      audio.removeEventListener('volumechange', handleVolumeChange);
      audio.removeEventListener('ratechange', handleRateChange);
    };
  }, [mediaRef]);

  const initAudio = () => {
    if (!mediaRef.current || audioCtxRef.current) return;

    const AudioContextClass = (window.AudioContext || (window as any).webkitAudioContext);
    const audioContext = new AudioContextClass();
    audioCtxRef.current = audioContext;
    
    const source = audioContext.createMediaElementSource(mediaRef.current);
    sourceNodeRef.current = source;
    
    const analyser = audioContext.createAnalyser();
    analyser.fftSize = 2048;
    analyserRef.current = analyser;
    setAnalyserNode(analyser);

    source.connect(analyser);
    analyser.connect(audioContext.destination);

    const silentGain = audioContext.createGain();
    silentGain.gain.value = 0;
    silentGain.connect(audioContext.destination);
    silentGainNodeRef.current = silentGain;
  };

  const decodeAndShift = async () => {
    if (!mediaRef.current || !src) return;
    if (fileSize > MAX_PITCH_DECODE_BYTES) return;
    
    if (!audioCtxRef.current) {
      initAudio();
    }
    
    if (!audioCtxRef.current || !analyserRef.current) return;

    try {
      setIsDecoding(true);
      const audioContext = audioCtxRef.current;

      const buffer = await readBinaryFileBytes(path!);
      if (!buffer) {
        throw new Error('오디오 데이터를 읽지 못했습니다.');
      }
      // Use slice to ensure proper ArrayBuffer without offset issues
      const cleanArrayBuffer = buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength) as ArrayBuffer;
      const audioBuffer = await audioContext.decodeAudioData(cleanArrayBuffer);

      if (sourceNodeRef.current) {
        sourceNodeRef.current.disconnect();
        if (silentGainNodeRef.current) {
          sourceNodeRef.current.connect(silentGainNodeRef.current);
        }
      }

      const gainNode = audioContext.createGain();
      gainNodeRef.current = gainNode;
      gainNode.connect(analyserRef.current);

      const shifter = new PitchShifter(audioContext, audioBuffer, 8192);
      shifterRef.current = shifter;
      shifter.pitchSemitones = pitchKeyRef.current;
      shifter.tempo = mediaRef.current.playbackRate;
      
      if (mediaRef.current.duration) {
        shifter.percentagePlayed = mediaRef.current.currentTime / mediaRef.current.duration;
      }
      gainNode.gain.value = mediaRef.current.muted ? 0 : mediaRef.current.volume;

      isDecodedRef.current = true;

      if (!mediaRef.current.paused) {
        shifter.connect(gainNode);
      }
      
      setIsDecoding(false);
    } catch (e) {
      console.error("Audio decoding failed", e);
      setIsDecoding(false);
      if (sourceNodeRef.current && analyserRef.current) {
        sourceNodeRef.current.connect(analyserRef.current);
      }
    }
  };

  useEffect(() => {
    return () => {
      if (shifterRef.current) {
        shifterRef.current.disconnect();
        shifterRef.current = null;
      }
      if (sourceNodeRef.current) {
        sourceNodeRef.current.disconnect();
        sourceNodeRef.current = null;
      }
      if (analyserRef.current) {
        analyserRef.current.disconnect();
        analyserRef.current = null;
      }
      if (audioCtxRef.current && audioCtxRef.current.state !== 'closed') {
        void audioCtxRef.current.close();
      }
      audioCtxRef.current = null;
      setAnalyserNode(null);
    };
  }, []);

  return { pitchKey, setPitchKey, isDecoding, initAudio, analyserNode };
};
