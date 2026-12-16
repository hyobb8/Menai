import { webVfs } from './webVfs';

function createSamplePngBytes(): Promise<Uint8Array> {
  return new Promise((resolve) => {
    const canvas = document.createElement('canvas');
    canvas.width = 1280;
    canvas.height = 720;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      resolve(new Uint8Array(0));
      return;
    }

    const grad = ctx.createLinearGradient(0, 0, canvas.width, canvas.height);
    grad.addColorStop(0, '#090d16');
    grad.addColorStop(0.5, '#0f2342');
    grad.addColorStop(1, '#090d16');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // Subtle grid
    ctx.strokeStyle = 'rgba(255,255,255,0.06)';
    ctx.lineWidth = 1;
    for (let x = 0; x <= canvas.width; x += 64) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, canvas.height);
      ctx.stroke();
    }
    for (let y = 0; y <= canvas.height; y += 64) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(canvas.width, y);
      ctx.stroke();
    }

    // Color calibration bars
    const bars = ['#139CE6', '#22c55e', '#f59e0b', '#ef4444', '#a855f7', '#e4e4e7'];
    bars.forEach((color, idx) => {
      ctx.fillStyle = color;
      ctx.fillRect(280 + idx * 120, 470, 100, 16);
    });

    // Menai ring emblem in center
    ctx.save();
    ctx.translate(640, 290);
    ctx.strokeStyle = '#139CE6';
    ctx.lineWidth = 26;
    ctx.beginPath();
    ctx.arc(0, 0, 92, -Math.PI * 0.75, Math.PI * 1.25);
    ctx.stroke();
    ctx.fillStyle = '#139CE6';
    ctx.beginPath();
    ctx.arc(0, 0, 34, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 34px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('Menai Web Preview · 1280 × 720 Test Card', 640, 435);

    ctx.fillStyle = 'rgba(255,255,255,0.65)';
    ctx.font = '18px monospace';
    ctx.fillText('Zoom (Wheel) · Rotate / Flip · Minimap · Metadata (Tab) · Settings (F1)', 640, 535);

    canvas.toBlob((blob) => {
      if (!blob) {
        resolve(new Uint8Array(0));
        return;
      }
      blob.arrayBuffer().then((buf) => resolve(new Uint8Array(buf)));
    }, 'image/png');
  });
}

function createSampleWavBytes(durationSec = 6): Uint8Array {
  const sampleRate = 22050;
  const numSamples = sampleRate * durationSec;
  const bytesPerSample = 2;
  const dataSize = numSamples * bytesPerSample;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  const writeStr = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i += 1) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // Mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * bytesPerSample, true);
  view.setUint16(32, bytesPerSample, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, dataSize, true);

  const notes = [261.63, 329.63, 392.0, 523.25, 392.0, 329.63];
  for (let i = 0; i < numSamples; i += 1) {
    const t = i / sampleRate;
    const noteIdx = Math.min(notes.length - 1, Math.floor(t));
    const localT = t - noteIdx;
    const freq = notes[noteIdx];
    const env = Math.min(1, localT / 0.03) * Math.exp(-localT * 2.4);
    const sample =
      (Math.sin(2 * Math.PI * freq * t) * 0.55 + Math.sin(2 * Math.PI * freq * 2 * t) * 0.15) *
      env;
    view.setInt16(44 + i * 2, Math.max(-1, Math.min(1, sample)) * 0x7fff, true);
  }

  return new Uint8Array(buffer);
}

const SAMPLE_LRC = `[ti:Menai Preview Chime]
[ar:Menai Test Audio]
[00:00.00]C4 · 도 (웹 미리보기 오디오 샘플)
[00:01.00]E4 · 미 (실시간 비주얼라이저 & LRC 싱크)
[00:02.00]G4 · 솔 (피치 시프트 & 재생 속도 테스트)
[00:03.00]C5 · 높은 도 (L 키로 가사 패널 토글)
[00:04.00]G4 · 솔 (← / → 키로 샘플 전환)
[00:05.00]E4 · 미 (내 로컬 파일은 드래그앤드롭으로 바로 확인)
`;

export async function loadSamplePreviewMedia(): Promise<string> {
  const dir = webVfs.nextSessionDir('sample');
  const pngBytes = await createSamplePngBytes();
  const wavBytes = createSampleWavBytes(6);
  const lrcBytes = new TextEncoder().encode(SAMPLE_LRC);

  const imgPath = `${dir}/01_menai_test_card.png`;
  const wavPath = `${dir}/02_menai_chime.wav`;
  const lrcPath = `${dir}/02_menai_chime.lrc`;

  webVfs.registerMemoryFile(imgPath, pngBytes, 'image/png');
  webVfs.registerMemoryFile(wavPath, wavBytes, 'audio/wav');
  webVfs.registerMemoryFile(lrcPath, lrcBytes, 'text/plain');

  return imgPath;
}
