export const METADATA_CACHE_MAX_ENTRIES = 64;
export const MAX_AUTO_IMAGE_METADATA_BYTES = 200 * 1024 * 1024;

export type MetadataMediaType = 'image' | 'video' | 'audio';
export type MetadataLoadStatus = 'idle' | 'waiting' | 'loading' | 'loaded' | 'skipped' | 'failed';
export type MetadataAutoLoadDecision = 'load' | 'wait' | 'skip';

export interface AutoLoadMetadataParams {
  mediaType: MetadataMediaType;
  isRemote: boolean;
  mediaReady: boolean;
  size: number;
}

export function buildMetadataCacheKey(
  path: string,
  size: number,
  lastModified = 0,
  bustNonce = 0
): string {
  const safeSize = Number.isFinite(size) ? Math.max(0, Math.floor(size)) : 0;
  const safeModified = Number.isFinite(lastModified) ? Math.max(0, Math.floor(lastModified)) : 0;
  const safeBust = Number.isFinite(bustNonce) ? Math.max(0, Math.floor(bustNonce)) : 0;
  return `${path}::${safeSize}::${safeModified}::${safeBust}`;
}

export class MetadataCache<T> {
  private readonly entries = new Map<string, T>();
  private readonly maxEntries: number;

  constructor(maxEntries = METADATA_CACHE_MAX_ENTRIES) {
    this.maxEntries = Math.max(1, Math.floor(maxEntries));
  }

  get size(): number {
    return this.entries.size;
  }

  get(key: string): T | undefined {
    const value = this.entries.get(key);
    if (value === undefined) return undefined;
    // Refresh recency for LRU eviction
    this.entries.delete(key);
    this.entries.set(key, value);
    return value;
  }

  set(key: string, value: T): void {
    if (this.entries.has(key)) {
      this.entries.delete(key);
    }
    this.entries.set(key, value);
    while (this.entries.size > this.maxEntries) {
      const oldestKey = this.entries.keys().next().value;
      if (oldestKey === undefined) break;
      this.entries.delete(oldestKey);
    }
  }

  delete(key: string): boolean {
    return this.entries.delete(key);
  }

  clear(): void {
    this.entries.clear();
  }
}

/**
 * Decides whether metadata should load immediately, wait for the primary media
 * stream to become ready (avoiding I/O contention on remote/WebDAV drives), or
 * skip automatically (only video or extraordinarily huge images).
 */
export function shouldAutoLoadMetadata({
  mediaType,
  isRemote,
  mediaReady,
  size,
}: AutoLoadMetadataParams): MetadataAutoLoadDecision {
  if (mediaType === 'video') {
    return 'skip';
  }

  if (mediaType === 'image' && size > MAX_AUTO_IMAGE_METADATA_BYTES) {
    return 'skip';
  }

  if (isRemote && !mediaReady) {
    return 'wait';
  }

  return 'load';
}

/**
 * Converts the localhost media streaming base URL (`.../media?token=...`) into
 * a `/cover` URL for zero-Base64 album art streaming with native browser caching.
 */
export function buildCoverArtStreamUrl(
  mediaStreamBaseUrl: string,
  filePath: string,
  cacheKey?: string
): string {
  const base = mediaStreamBaseUrl.trim();
  if (!base || !filePath) return '';

  const qIdx = base.indexOf('?');
  const originAndRoute = qIdx >= 0 ? base.slice(0, qIdx) : base;
  const query = qIdx >= 0 ? base.slice(qIdx + 1) : '';
  const coverRoute = originAndRoute.endsWith('/media')
    ? `${originAndRoute.slice(0, -'/media'.length)}/cover`
    : `${originAndRoute.replace(/\/+$/, '')}/cover`;

  const params: string[] = [];
  if (query) {
    params.push(query);
  }
  params.push(`path=${encodeURIComponent(filePath)}`);
  if (cacheKey) {
    params.push(`v=${encodeURIComponent(cacheKey)}`);
  }

  return `${coverRoute}?${params.join('&')}`;
}

export function resolveMetadataErrorMessage(error: unknown): string {
  const raw =
    typeof error === 'string'
      ? error
      : error instanceof Error
      ? error.message
      : '';
  const lower = raw.toLowerCase();

  if (lower.includes('시간이 초과') || lower.includes('응답이 지연') || lower.includes('timeout')) {
    return '파일 응답 시간이 초과되어 메타데이터를 불러오지 못했습니다.';
  }
  if (lower.includes('찾을 수 없') || lower.includes('not found') || lower.includes('os error 2')) {
    return '파일을 찾을 수 없습니다.';
  }
  if (lower.includes('권한') || lower.includes('access is denied') || lower.includes('permission')) {
    return '파일 접근 권한이 없습니다.';
  }
  return raw.trim() || '메타데이터를 불러오지 못했습니다.';
}

export function hasDisplayableAudioMetadata(audio: {
  common?: {
    title?: string | null;
    artist?: string | null;
    album?: string | null;
    year?: number | null;
    genre?: string[] | null;
  } | null;
  format?: {
    container?: string | null;
    codec?: string | null;
    bitrate?: number | null;
    sampleRate?: number | null;
    channels?: number | null;
    duration?: number | null;
  } | null;
  lyrics?: string | null;
} | null | undefined): boolean {
  if (!audio) return false;
  const c = audio.common;
  const f = audio.format;
  return Boolean(
    c?.title
    || c?.artist
    || c?.album
    || c?.year
    || (c?.genre && c.genre.length > 0)
    || f?.container
    || f?.codec
    || f?.bitrate
    || f?.sampleRate
    || audio.lyrics
  );
}

export function hasDisplayableImageMetadata(
  image: Record<string, unknown> | null | undefined
): boolean {
  return Boolean(image && Object.keys(image).length > 0);
}
