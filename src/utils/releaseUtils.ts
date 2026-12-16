export interface ReleaseArtifact {
  id: string;
  kind: 'portable-zip' | 'portable' | 'installer';
  label: string;
  shortLabel: string;
  description: string;
  recommended: boolean;
  fileName: string;
  url: string;
  sizeBytes: number;
  sha256: string;
  updatedAt: string;
}

export interface ReleaseHistoryEntry {
  version: string;
  buildVersion?: string;
  semver?: string;
  builtAt: string;
  notes?: string;
  artifacts: ReleaseArtifact[];
}

export interface ReleaseManifest {
  productName: string;
  version: string;
  semver?: string;
  buildVersion?: string;
  identifier: string;
  targetTriple: string;
  builtAt: string;
  notes?: string;
  artifacts: ReleaseArtifact[];
  releases?: ReleaseHistoryEntry[];
}

export type FormatCategory = 'image' | 'video' | 'audio';
export type FormatFilter = 'all' | FormatCategory;

export interface MediaFormatItem {
  ext: string;
  category: FormatCategory;
  categoryLabel: string;
  notes: string;
}

export type ShortcutCategory = 'common' | 'visual' | 'playback';
export type ShortcutFilter = 'all' | ShortcutCategory;

export interface ShortcutItem {
  keys: string[];
  label: string;
  note?: string;
  category: ShortcutCategory;
  categoryLabel: string;
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) {
    return '0 B';
  }
  const units = ['B', 'KB', 'MB', 'GB'];
  const exponent = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const value = bytes / Math.pow(1024, exponent);
  const decimals = exponent === 0 ? 0 : value >= 100 ? 1 : 2;
  return `${value.toFixed(decimals)} ${units[exponent]}`;
}

export function formatBuildDate(isoString: string): string {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) {
    return isoString;
  }
  const yyyy = date.getUTCFullYear();
  const mm = String(date.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(date.getUTCDate()).padStart(2, '0');
  const hh = String(date.getUTCHours()).padStart(2, '0');
  const min = String(date.getUTCMinutes()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd} ${hh}:${min} UTC`;
}

export function shortenHash(hash: string, prefixLen = 12, suffixLen = 8): string {
  if (hash.length <= prefixLen + suffixLen + 3) {
    return hash;
  }
  return `${hash.slice(0, prefixLen)}...${hash.slice(-suffixLen)}`;
}

export const ARTIFACT_KINDS_ORDER: ReleaseArtifact['kind'][] = [
  'installer',
  'portable-zip',
  'portable',
];

export function getArtifactKindLabel(kind: ReleaseArtifact['kind']): string {
  switch (kind) {
    case 'installer':
      return 'Setup (.exe)';
    case 'portable-zip':
      return 'Portable (.zip)';
    case 'portable':
      return 'Portable (.exe)';
  }
}

export function findArtifactById(
  artifacts: ReleaseArtifact[],
  id: string
): ReleaseArtifact | undefined {
  return artifacts.find((item) => item.id === id) ?? artifacts[0];
}

export function findArtifactByKind(
  artifacts: ReleaseArtifact[],
  kind: ReleaseArtifact['kind']
): ReleaseArtifact | undefined {
  return artifacts.find((item) => item.kind === kind);
}

export function orderArtifactsSetupFirst(artifacts: ReleaseArtifact[]): ReleaseArtifact[] {
  return [...artifacts].sort(
    (a, b) => ARTIFACT_KINDS_ORDER.indexOf(a.kind) - ARTIFACT_KINDS_ORDER.indexOf(b.kind)
  );
}

export function getPrimaryRecommendedArtifact(
  artifacts: ReleaseArtifact[]
): ReleaseArtifact | undefined {
  return (
    artifacts.find((item) => item.recommended) ??
    findArtifactByKind(artifacts, 'installer') ??
    artifacts[0]
  );
}

export function getReleaseHistory(manifest: ReleaseManifest): ReleaseHistoryEntry[] {
  if (Array.isArray(manifest.releases) && manifest.releases.length > 0) {
    return manifest.releases;
  }
  return [
    {
      version: manifest.version,
      buildVersion: manifest.buildVersion,
      semver: manifest.semver,
      builtAt: manifest.builtAt,
      notes: manifest.notes,
      artifacts: manifest.artifacts,
    },
  ];
}

export function filterFormats(
  formats: MediaFormatItem[],
  filter: FormatFilter
): MediaFormatItem[] {
  if (filter === 'all') {
    return formats;
  }
  return formats.filter((item) => item.category === filter);
}

export function filterShortcuts(
  shortcuts: ShortcutItem[],
  filter: ShortcutFilter
): ShortcutItem[] {
  if (filter === 'all') {
    return shortcuts;
  }
  return shortcuts.filter((item) => item.category === filter);
}

export function bytesToHex(buffer: ArrayBuffer): string {
  const view = new Uint8Array(buffer);
  let hex = '';
  for (let i = 0; i < view.length; i += 1) {
    hex += view[i].toString(16).padStart(2, '0');
  }
  return hex;
}

export type ArtifactValidationResult =
  | { ok: true }
  | { ok: false; code: 'SIZE_MISMATCH' | 'INVALID_MAGIC' | 'HASH_MISMATCH'; message: string };

export function validateArtifactBytes(
  bytes: Uint8Array,
  artifact: Pick<ReleaseArtifact, 'kind' | 'sizeBytes' | 'sha256'>,
  actualSha256?: string
): ArtifactValidationResult {
  if (bytes.byteLength !== artifact.sizeBytes) {
    return {
      ok: false,
      code: 'SIZE_MISMATCH',
      message: `파일 크기 불일치 (기대: ${artifact.sizeBytes} bytes, 수신: ${bytes.byteLength} bytes). 프록시 또는 인증 리디렉션으로 손상되었을 수 있습니다.`,
    };
  }

  if (artifact.kind === 'portable-zip') {
    if (bytes.byteLength < 4 || bytes[0] !== 0x50 || bytes[1] !== 0x4b) {
      return {
        ok: false,
        code: 'INVALID_MAGIC',
        message: '올바른 ZIP 아카이브 헤더(PK)가 아닙니다. 페이지를 새로고침한 뒤 다시 시도해 주세요.',
      };
    }
  } else {
    if (bytes.byteLength < 2 || bytes[0] !== 0x4d || bytes[1] !== 0x5a) {
      return {
        ok: false,
        code: 'INVALID_MAGIC',
        message: '올바른 Windows 실행 파일 헤더(MZ)가 아닙니다. 페이지를 새로고침한 뒤 다시 시도해 주세요.',
      };
    }
  }

  if (actualSha256 && actualSha256.toLowerCase() !== artifact.sha256.toLowerCase()) {
    return {
      ok: false,
      code: 'HASH_MISMATCH',
      message: 'SHA-256 무결성 검증에 실패했습니다. 전송 중 파일이 변조되거나 잘렸습니다.',
    };
  }

  return { ok: true };
}

