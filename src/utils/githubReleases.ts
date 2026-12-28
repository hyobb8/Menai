import type { ReleaseArtifact, ReleaseHistoryEntry } from './releaseUtils';

export const GITHUB_OWNER = 'hyobb8';
export const GITHUB_REPO = 'Menai';
export const GITHUB_REPO_FULL = `${GITHUB_OWNER}/${GITHUB_REPO}`;
export const GITHUB_REPO_URL = `https://github.com/${GITHUB_REPO_FULL}`;
export const GITHUB_RELEASES_PAGE_URL = `${GITHUB_REPO_URL}/releases`;
export const GITHUB_RELEASES_API_URL = `https://api.github.com/repos/${GITHUB_REPO_FULL}/releases?per_page=10`;

export interface GitHubReleaseAsset {
  name: string;
  size: number;
  browser_download_url: string;
  digest?: string | null;
  updated_at?: string;
}

export interface GitHubApiRelease {
  tag_name: string;
  name?: string | null;
  body?: string | null;
  draft?: boolean;
  prerelease?: boolean;
  published_at?: string | null;
  created_at?: string | null;
  html_url?: string;
  assets?: GitHubReleaseAsset[];
}

export function normalizeReleaseVersion(tagName: string, releaseName?: string | null): string {
  const raw = (tagName || releaseName || '').trim();
  return raw.replace(/^v(?=\d)/i, '');
}

export function classifyArtifactFromAssetName(fileName: string): {
  id: string;
  kind: ReleaseArtifact['kind'];
  label: string;
  shortLabel: string;
  description: string;
  recommended: boolean;
} | null {
  const lower = fileName.toLowerCase();
  if (lower.endsWith('_setup.exe') || lower.includes('setup') && lower.endsWith('.exe')) {
    return {
      id: 'installer',
      kind: 'installer',
      label: 'Windows 설치 프로그램 (권장)',
      shortLabel: 'Setup (.exe)',
      description:
        '연결 프로그램·시작 메뉴 등록과 탐색기 썸네일 배지 억제(TypeOverlay) 레지스트리가 한 번에 구성되어 실사용에 가장 편리합니다.',
      recommended: true,
    };
  }
  if (lower.endsWith('.zip')) {
    return {
      id: 'portable-zip',
      kind: 'portable-zip',
      label: '포터블 ZIP 패키지',
      shortLabel: 'Portable (.zip)',
      description: '설치 없이 압축 해제 후 바로 실행하는 무설치 패키지입니다.',
      recommended: false,
    };
  }
  if (lower.endsWith('.exe')) {
    return {
      id: 'portable',
      kind: 'portable',
      label: '포터블 단일 실행 파일 (.exe)',
      shortLabel: 'Portable (.exe)',
      description:
        '설치 프로그램 패치(--no-bundle) 없이 순수 컴파일하고 Windows PE 체크섬을 기록한 단일 실행 파일입니다.',
      recommended: false,
    };
  }
  return null;
}

export function parseSha256MapFromReleaseBody(body: string | null | undefined): Record<string, string> {
  const map: Record<string, string> = {};
  if (!body) return map;

  for (const line of body.split(/\r?\n/)) {
    const fileMatch = /(Menai_[^\s`|]+\.(?:exe|zip))/i.exec(line);
    const hashMatch = /\b([a-f0-9]{64})\b/i.exec(line);
    if (fileMatch && hashMatch) {
      map[fileMatch[1]] = hashMatch[1].toLowerCase();
    }
  }
  return map;
}

export function extractSha256FromAssetDigest(digest: string | null | undefined): string {
  if (!digest) return '';
  const match = /^sha256:([a-f0-9]{64})$/i.exec(digest.trim());
  return match ? match[1].toLowerCase() : '';
}

export function parseReleaseNotesFromBody(body: string | null | undefined): string {
  if (!body) return 'GitHub Releases Windows x64 빌드';
  const lines = body
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => {
      if (!line) return false;
      if (/^##\s+Menai Desktop\b/i.test(line)) return false;
      if (/^###\s+배포 파일 및 SHA-256/i.test(line)) return false;
      if (line.startsWith('|')) return false;
      if (line.startsWith('- Windows SmartScreen')) return false;
      return true;
    });
  return lines.length > 0 ? lines.join('\n') : 'GitHub Releases Windows x64 빌드';
}

export function parseGitHubReleasesToHistory(
  apiReleases: GitHubApiRelease[]
): ReleaseHistoryEntry[] {
  if (!Array.isArray(apiReleases)) return [];

  const entries: ReleaseHistoryEntry[] = [];
  for (const rel of apiReleases) {
    if (!rel || rel.draft) continue;
    const assets = Array.isArray(rel.assets) ? rel.assets : [];
    const shaMap = parseSha256MapFromReleaseBody(rel.body);
    const version = normalizeReleaseVersion(rel.tag_name, rel.name);
    const builtAt = rel.published_at || rel.created_at || new Date().toISOString();

    const artifacts: ReleaseArtifact[] = [];
    for (const asset of assets) {
      const meta = classifyArtifactFromAssetName(asset.name);
      if (!meta) continue;
      const sha256 =
        extractSha256FromAssetDigest(asset.digest) || shaMap[asset.name] || '';
      artifacts.push({
        ...meta,
        fileName: asset.name,
        url: asset.browser_download_url,
        sizeBytes: Number(asset.size) || 0,
        sha256,
        updatedAt: asset.updated_at || builtAt,
      });
    }

    if (artifacts.length === 0) continue;

    entries.push({
      version,
      buildVersion: version,
      builtAt,
      notes: parseReleaseNotesFromBody(rel.body),
      artifacts,
    });
  }

  return entries;
}

export function mergeReleaseHistories(
  githubReleases: ReleaseHistoryEntry[],
  localReleases: ReleaseHistoryEntry[]
): ReleaseHistoryEntry[] {
  const seen = new Set<string>();
  const merged: ReleaseHistoryEntry[] = [];

  for (const entry of githubReleases) {
    if (!seen.has(entry.version)) {
      seen.add(entry.version);
      merged.push(entry);
    }
  }
  for (const entry of localReleases) {
    if (!seen.has(entry.version)) {
      seen.add(entry.version);
      merged.push(entry);
    }
  }
  return merged;
}

export async function fetchGitHubReleaseHistory(
  signal?: AbortSignal
): Promise<ReleaseHistoryEntry[]> {
  try {
    const response = await fetch(GITHUB_RELEASES_API_URL, {
      headers: { Accept: 'application/vnd.github+json' },
      signal,
    });
    if (!response.ok) {
      return [];
    }
    const data = (await response.json()) as GitHubApiRelease[];
    return parseGitHubReleasesToHistory(data);
  } catch {
    return [];
  }
}
