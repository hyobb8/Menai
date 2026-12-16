export type MediaLoadStatus = 'loading' | 'ready' | 'retrying' | 'failed';

export interface MediaProbeOutcome {
  reachable: boolean;
  isRemote?: boolean;
  timedOut?: boolean;
  reason?: string | null;
}

export const MAX_MEDIA_LOAD_RETRIES = 2;
export const RETRY_BACKOFF_MS = [1200, 2800] as const;
export const SLOW_LOAD_BADGE_DELAY_MS = 350;
export const METADATA_STALL_TIMEOUT_MS = 6000;
export const REMOTE_METADATA_STALL_TIMEOUT_MS = 9000;

export function getMediaStallTimeoutMs(isRemote?: boolean): number {
  return isRemote ? REMOTE_METADATA_STALL_TIMEOUT_MS : METADATA_STALL_TIMEOUT_MS;
}

export function getMediaRetryDelayMs(attempt: number): number {
  if (!Number.isFinite(attempt) || attempt < 0) return RETRY_BACKOFF_MS[0];
  const idx = Math.min(RETRY_BACKOFF_MS.length - 1, Math.floor(attempt));
  return RETRY_BACKOFF_MS[idx];
}

export function resolveMediaFailureText(probe?: MediaProbeOutcome | null): string {
  if (probe && !probe.reachable) {
    if (probe.timedOut) {
      return '파일 응답 시간이 초과되었습니다.';
    }
    const reason = (probe.reason ?? '').toLowerCase();
    if (
      reason.includes('찾을 수 없')
      || reason.includes('cannot find')
      || reason.includes('not found')
      || reason.includes('os error 2')
      || reason.includes('os error 3')
      || reason.includes('enoent')
    ) {
      return '파일을 찾을 수 없습니다.';
    }
    if (
      reason.includes('권한')
      || reason.includes('access is denied')
      || reason.includes('permission')
    ) {
      return '파일 접근 권한이 없습니다.';
    }
  }
  return '파일 읽기에 실패했습니다.';
}

export function buildRetryableMediaSrc(baseSrc: string, bustVersion: number): string {
  if (!baseSrc || !Number.isFinite(bustVersion) || bustVersion <= 0) {
    return baseSrc;
  }

  // Browser object/data URLs fail if query parameters are appended
  if (baseSrc.startsWith('blob:') || baseSrc.startsWith('data:')) {
    return baseSrc;
  }

  const hashIdx = baseSrc.indexOf('#');
  const main = hashIdx >= 0 ? baseSrc.slice(0, hashIdx) : baseSrc;
  const hash = hashIdx >= 0 ? baseSrc.slice(hashIdx) : '';
  const sep = main.includes('?') ? '&' : '?';
  return `${main}${sep}retry=${Math.floor(bustVersion)}${hash}`;
}

export function formatMediaLoadStatusText(
  status: MediaLoadStatus,
  retryCount: number,
  maxRetries = MAX_MEDIA_LOAD_RETRIES,
  failureMessage?: string | null
): string | null {
  if (status === 'ready') return null;
  if (status === 'loading') return '파일 읽는 중...';
  if (status === 'retrying') {
    const step = Math.min(maxRetries, Math.max(1, retryCount));
    return `연결 지연 · 다시 시도 중 (${step}/${maxRetries})`;
  }
  return failureMessage || '파일 읽기에 실패했습니다.';
}
