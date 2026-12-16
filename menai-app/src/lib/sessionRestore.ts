export const MENAI_SESSION_STORAGE_KEY = 'menai_active_session_v1';

interface StoredSessionPayload {
  launchArg: string;
  currentPath: string;
}

export function serializeSessionState(
  launchArg: string | undefined,
  currentPath: string
): string {
  const payload: StoredSessionPayload = {
    launchArg: launchArg ?? '',
    currentPath,
  };
  return JSON.stringify(payload);
}

export function resolveInitialSessionTarget(
  launchArg: string | undefined,
  storedRaw: string | null
): { targetPath: string | null; fallbackPath: string | null } {
  const normalizedLaunch = launchArg?.trim() ? launchArg : null;

  if (storedRaw) {
    try {
      const parsed = JSON.parse(storedRaw) as Partial<StoredSessionPayload> | null;
      if (
        parsed &&
        typeof parsed.currentPath === 'string' &&
        parsed.currentPath.trim().length > 0 &&
        (parsed.launchArg ?? '') === (launchArg ?? '')
      ) {
        const sameAsLaunch =
          normalizedLaunch !== null &&
          parsed.currentPath.toLowerCase() === normalizedLaunch.toLowerCase();
        return {
          targetPath: parsed.currentPath,
          fallbackPath: sameAsLaunch ? null : normalizedLaunch,
        };
      }
    } catch {
      // Ignore malformed sessionStorage payload
    }
  }

  return {
    targetPath: normalizedLaunch,
    fallbackPath: null,
  };
}

export function readSessionTarget(
  launchArg: string | undefined
): { targetPath: string | null; fallbackPath: string | null } {
  try {
    const raw = typeof sessionStorage !== 'undefined'
      ? sessionStorage.getItem(MENAI_SESSION_STORAGE_KEY)
      : null;
    return resolveInitialSessionTarget(launchArg, raw);
  } catch {
    return resolveInitialSessionTarget(launchArg, null);
  }
}

export function saveActiveSessionPath(
  launchArg: string | undefined,
  currentPath: string
): void {
  try {
    if (typeof sessionStorage !== 'undefined' && currentPath.trim().length > 0) {
      sessionStorage.setItem(
        MENAI_SESSION_STORAGE_KEY,
        serializeSessionState(launchArg, currentPath)
      );
    }
  } catch {
    // Ignore storage quota or security restrictions
  }
}

export function clearActiveSessionPath(): void {
  try {
    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.removeItem(MENAI_SESSION_STORAGE_KEY);
    }
  } catch {
    // Ignore storage errors
  }
}
