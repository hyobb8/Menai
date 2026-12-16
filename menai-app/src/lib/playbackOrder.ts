export type RepeatMode = 'none' | 'one' | 'all';

export function cycleRepeatMode(current: RepeatMode): RepeatMode {
  if (current === 'none') return 'one';
  if (current === 'one') return 'all';
  return 'none';
}

export function isPlayableMediaType(type: 'image' | 'video' | 'audio'): boolean {
  return type === 'video' || type === 'audio';
}

export function pickNextPlayableIndex(
  items: ReadonlyArray<{ type: 'image' | 'video' | 'audio' }>,
  currentIndex: number,
  repeatMode: RepeatMode,
  shuffle: boolean,
  randomFn: () => number = Math.random
): number | null {
  if (items.length === 0 || currentIndex < 0 || currentIndex >= items.length) {
    return null;
  }

  if (repeatMode === 'none') {
    return null;
  }

  if (repeatMode === 'one') {
    return isPlayableMediaType(items[currentIndex].type) ? currentIndex : null;
  }

  const playableIndices: number[] = [];
  for (let i = 0; i < items.length; i += 1) {
    if (isPlayableMediaType(items[i].type)) {
      playableIndices.push(i);
    }
  }

  if (playableIndices.length === 0) {
    return null;
  }

  if (playableIndices.length === 1) {
    return playableIndices[0];
  }

  if (shuffle) {
    const pool = playableIndices.filter((idx) => idx !== currentIndex);
    const chosen = Math.floor(Math.max(0, Math.min(0.999999, randomFn())) * pool.length);
    return pool[chosen] ?? playableIndices[0];
  }

  for (let step = 1; step <= items.length; step += 1) {
    const candidate = (currentIndex + step) % items.length;
    if (isPlayableMediaType(items[candidate].type)) {
      return candidate;
    }
  }

  return null;
}

export function shouldNativeLoopCurrentMedia(
  items: ReadonlyArray<{ type: 'image' | 'video' | 'audio' }>,
  currentIndex: number,
  repeatMode: RepeatMode
): boolean {
  if (items.length === 0 || currentIndex < 0 || currentIndex >= items.length) {
    return false;
  }
  if (!isPlayableMediaType(items[currentIndex].type)) {
    return false;
  }
  if (repeatMode === 'one') {
    return true;
  }
  if (repeatMode !== 'all') {
    return false;
  }

  let playableCount = 0;
  for (let i = 0; i < items.length; i += 1) {
    if (isPlayableMediaType(items[i].type)) {
      playableCount += 1;
      if (playableCount > 1) {
        return false;
      }
    }
  }

  return playableCount === 1;
}
