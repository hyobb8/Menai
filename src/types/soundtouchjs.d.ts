declare module 'soundtouchjs' {
  export class PitchShifter {
    constructor(context: AudioContext, buffer: AudioBuffer, bufferSize: number);
    pitchSemitones: number;
    tempo: number;
    percentagePlayed: number;
    connect(node: AudioNode): void;
    disconnect(): void;
  }
}
