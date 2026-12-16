export const GIB = 1024 * 1024 * 1024;
export const MIB = 1024 * 1024;

export function parseMemInfo(meminfoText) {
  const result = {
    memTotalBytes: 0,
    memAvailableBytes: 0,
    swapTotalBytes: 0,
  };
  if (typeof meminfoText !== 'string') return result;

  for (const line of meminfoText.split(/\r?\n/)) {
    const match = /^(MemTotal|MemAvailable|SwapTotal):\s+(\d+)\s+kB/i.exec(line.trim());
    if (!match) continue;
    const bytes = Number.parseInt(match[2], 10) * 1024;
    if (match[1] === 'MemTotal') result.memTotalBytes = bytes;
    else if (match[1] === 'MemAvailable') result.memAvailableBytes = bytes;
    else if (match[1] === 'SwapTotal') result.swapTotalBytes = bytes;
  }
  return result;
}

export function computeLowMemCargoEnv({
  memTotalBytes,
  memAvailableBytes,
  swapTotalBytes = 0,
  platform = process.platform,
}) {
  // Native Windows / high-memory hosts (> 6 GiB total RAM or swap present) keep full ThinLTO profile
  const isConstrained =
    platform !== 'win32' &&
    memTotalBytes > 0 &&
    memTotalBytes <= 6 * GIB &&
    swapTotalBytes < 512 * MIB;

  if (!isConstrained) {
    return {
      constrained: false,
      env: {},
      recommendedJobs: null,
    };
  }

  const availGiB = memAvailableBytes / GIB;
  const recommendedJobs = availGiB < 2.2 ? '1' : '2';

  return {
    constrained: true,
    recommendedJobs,
    env: {
      CARGO_BUILD_JOBS: recommendedJobs,
      CARGO_INCREMENTAL: '0',
      CARGO_PROFILE_RELEASE_LTO: 'false',
      CARGO_PROFILE_RELEASE_CODEGEN_UNITS: '4',
      RAYON_NUM_THREADS: recommendedJobs,
    },
  };
}

export function shouldPruneXwinRelPath(relPath) {
  const normalized = String(relPath || '').replace(/\\/g, '/').replace(/^\/+/, '').toLowerCase();
  if (!normalized) return false;

  // Raw downloaded MSI/CAB archives are unnecessary once extracted
  if (normalized === 'dl' || normalized.startsWith('dl/')) {
    return true;
  }

  // Debug symbol files inside SDK/CRT are unused for linking
  if (normalized.endsWith('.pdb') || normalized.endsWith('.ipdb') || normalized.endsWith('.iobj')) {
    return true;
  }

  // Non-x64 architecture subdirectories
  const parts = normalized.split('/');
  const nonX64ArchDirs = new Set(['x86', 'arm', 'arm64', 'aarch64']);
  if (parts.some((seg) => nonX64ArchDirs.has(seg))) {
    return true;
  }

  // Heavy WinRT / CppWinRT / OneCore umbrella headers & libs unused by Menai
  if (
    normalized.includes('/include/winrt') ||
    normalized.includes('/include/cppwinrt') ||
    normalized.includes('/lib/um/x86_64/onecore')
  ) {
    return true;
  }

  return false;
}

export function formatMiB(bytes) {
  return `${Math.round(bytes / MIB)} MiB`;
}
