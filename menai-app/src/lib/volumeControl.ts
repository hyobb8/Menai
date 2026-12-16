export const DEFAULT_VOLUME_STEP = 0.05;
export const FINE_VOLUME_STEP = 0.01;

export function normalizeVolume(value: number): number {
  if (!Number.isFinite(value)) return 1;
  const clamped = Math.max(0, Math.min(1, value));
  return Math.round(clamped * 100) / 100;
}

export function readStoredVolume(raw: string | null): number {
  if (raw === null) return 1;
  return normalizeVolume(Number(raw));
}

export function stepVolume(
  currentVolume: number,
  currentMuted: boolean,
  direction: 'up' | 'down',
  step: number = DEFAULT_VOLUME_STEP
): { volume: number; muted: boolean } {
  const safeVolume = normalizeVolume(currentVolume);
  const safeStep = Math.max(0.01, Math.min(0.5, Math.abs(step)));

  if (direction === 'up') {
    if (currentMuted) {
      const next = safeVolume <= 0 ? normalizeVolume(safeStep) : normalizeVolume(safeVolume + safeStep);
      return { volume: next, muted: false };
    }
    return {
      volume: normalizeVolume(safeVolume + safeStep),
      muted: false,
    };
  }

  if (currentMuted) {
    return {
      volume: safeVolume,
      muted: true,
    };
  }

  const next = normalizeVolume(safeVolume - safeStep);
  if (next <= 0) {
    return { volume: 0, muted: true };
  }

  return {
    volume: next,
    muted: false,
  };
}

export function formatVolumeOsdLabel(volume: number, muted: boolean): string {
  const safeVolume = normalizeVolume(volume);
  if (muted || safeVolume <= 0) {
    return '음소거';
  }
  return `${Math.round(safeVolume * 100)}%`;
}
