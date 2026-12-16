declare module 'soundtouchjs' {
  export class PitchShifter {
    constructor(audioContext: AudioContext, audioBuffer: AudioBuffer, bufferSize?: number);
    pitchSemitones: number;
    tempo: number;
    percentagePlayed: number;
    connect(node: AudioNode): void;
    disconnect(): void;
  }
}
