export interface PreviewFrameEntry {
  dataUrl: string;
  width: number;
  height: number;
}

export interface PreviewSize {
  width: number;
  height: number;
}

export interface SeekHoverPosition {
  ratio: number;
  timeSec: number;
  centerX: number;
}

export function getPreviewBucketIntervalSec(durationSec: number): number {
  if (!Number.isFinite(durationSec) || durationSec <= 0) return 1;
  if (durationSec <= 15) return 0.25;
  if (durationSec <= 60) return 0.5;
  if (durationSec <= 300) return 1;
  if (durationSec <= 900) return 2;
  if (durationSec <= 3600) return 5;
  return Math.min(15, Math.max(5, Math.round(durationSec / 240)));
}

export function quantizePreviewTime(
  timeSec: number,
  durationSec: number
): { bucketTime: number; seekTime: number } {
  if (!Number.isFinite(durationSec) || durationSec <= 0) {
    return { bucketTime: 0, seekTime: 0 };
  }

  const clamped = Math.max(0, Math.min(durationSec, Number.isFinite(timeSec) ? timeSec : 0));
  const interval = getPreviewBucketIntervalSec(durationSec);
  const quantized = Number((Math.round(clamped / interval) * interval).toFixed(2));
  const bucketTime = Math.min(durationSec, Math.max(0, quantized));
  const safeMaxSeek = durationSec > 0.2 ? Math.max(0, durationSec - 0.05) : 0;
  const seekTime = Math.min(safeMaxSeek, bucketTime);

  return { bucketTime, seekTime };
}

export function computeSeekHoverPosition(
  clientX: number,
  rectLeft: number,
  rectWidth: number,
  durationSec: number
): SeekHoverPosition {
  const safeWidth = rectWidth > 0 ? rectWidth : 1;
  const ratio = Math.max(0, Math.min(1, (clientX - rectLeft) / safeWidth));
  const safeDuration = Number.isFinite(durationSec) && durationSec > 0 ? durationSec : 0;
  return {
    ratio,
    timeSec: ratio * safeDuration,
    centerX: ratio * safeWidth,
  };
}

export function computePreviewFrameSize(
  videoWidth: number,
  videoHeight: number,
  rotationDeg = 0,
  maxWidth = 192,
  maxHeight = 128
): PreviewSize {
  if (!Number.isFinite(videoWidth) || !Number.isFinite(videoHeight) || videoWidth <= 0 || videoHeight <= 0) {
    return { width: 176, height: 99 };
  }

  const normalizedRot = ((rotationDeg % 360) + 360) % 360;
  const quarterTurn = normalizedRot === 90 || normalizedRot === 270;
  const srcW = quarterTurn ? videoHeight : videoWidth;
  const srcH = quarterTurn ? videoWidth : videoHeight;

  const scale = Math.min(maxWidth / srcW, maxHeight / srcH, 1);
  const width = Math.max(48, Math.round(srcW * scale));
  const height = Math.max(48, Math.round(srcH * scale));
  return { width, height };
}

export function clampTooltipLeftPx(
  centerX: number,
  barWidth: number,
  cardWidth: number,
  edgePadding = 4
): number {
  if (!Number.isFinite(barWidth) || barWidth <= 0 || cardWidth <= 0) return 0;
  const maxLeft = Math.max(edgePadding, barWidth - cardWidth - edgePadding);
  const idealLeft = centerX - cardWidth / 2;
  return Math.round(Math.max(edgePadding, Math.min(maxLeft, idealLeft)));
}

export function formatPreviewTimestamp(timeSec: number): string {
  if (!Number.isFinite(timeSec) || timeSec < 0) return '00:00';
  const total = Math.floor(timeSec);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60)
    .toString()
    .padStart(2, '0');
  const seconds = (total % 60).toString().padStart(2, '0');
  return hours > 0 ? `${hours}:${minutes}:${seconds}` : `${minutes}:${seconds}`;
}

export interface SeekTargetSpec {
  key: string;
  bucketTime: number;
  seekTime: number;
}

export function buildPrewarmSeekTargets(durationSec: number, count = 9): SeekTargetSpec[] {
  if (!Number.isFinite(durationSec) || durationSec < 1.5 || count <= 0) {
    return [];
  }

  const seen = new Set<string>();
  const targets: SeekTargetSpec[] = [];
  for (let idx = 0; idx < count; idx += 1) {
    const ratio = (idx + 1) / (count + 1);
    const { bucketTime, seekTime } = quantizePreviewTime(durationSec * ratio, durationSec);
    const key = `${bucketTime}`;
    if (!seen.has(key)) {
      seen.add(key);
      targets.push({ key, bucketTime, seekTime });
    }
  }
  return targets;
}

export class VideoFrameLruCache {
  private readonly maxEntries: number;
  private readonly map = new Map<string, PreviewFrameEntry>();

  constructor(maxEntries = 72) {
    this.maxEntries = Math.max(1, maxEntries);
  }

  get size(): number {
    return this.map.size;
  }

  has(key: string): boolean {
    return this.map.has(key);
  }

  get(key: string): PreviewFrameEntry | undefined {
    const existing = this.map.get(key);
    if (!existing) return undefined;
    this.map.delete(key);
    this.map.set(key, existing);
    return existing;
  }

  findNearest(targetTimeSec: number, maxDistanceSec = Infinity): PreviewFrameEntry | undefined {
    if (!Number.isFinite(targetTimeSec) || this.map.size === 0) return undefined;
    let bestEntry: PreviewFrameEntry | undefined;
    let bestDist = Infinity;
    for (const [key, entry] of this.map.entries()) {
      const bucket = Number(key);
      if (!Number.isFinite(bucket)) continue;
      const dist = Math.abs(bucket - targetTimeSec);
      if (dist <= maxDistanceSec && dist < bestDist) {
        bestDist = dist;
        bestEntry = entry;
      }
    }
    return bestEntry;
  }

  set(key: string, value: PreviewFrameEntry): void {
    if (this.map.has(key)) {
      this.map.delete(key);
    } else if (this.map.size >= this.maxEntries) {
      const oldestKey = this.map.keys().next().value;
      if (oldestKey !== undefined) {
        this.map.delete(oldestKey);
      }
    }
    this.map.set(key, value);
  }

  clear(): void {
    this.map.clear();
  }
}
