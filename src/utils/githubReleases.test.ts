import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyArtifactFromAssetName,
  extractSha256FromAssetDigest,
  mergeReleaseHistories,
  normalizeReleaseVersion,
  parseGitHubReleasesToHistory,
  parseReleaseNotesFromBody,
  parseSha256MapFromReleaseBody,
  type GitHubApiRelease,
} from './githubReleases';
import { isExternalDownloadUrl } from './verifiedDownload';
import type { ReleaseHistoryEntry } from './releaseUtils';

test('normalizeReleaseVersion strips leading v before numeric version', () => {
  assert.equal(normalizeReleaseVersion('v20261216-1'), '20261216-1');
  assert.equal(normalizeReleaseVersion('20261203-2'), '20261203-2');
});

test('classifyArtifactFromAssetName classifies setup, portable zip, and portable exe', () => {
  assert.equal(classifyArtifactFromAssetName('Menai_20261216-1_setup.exe')?.kind, 'installer');
  assert.equal(classifyArtifactFromAssetName('Menai_20261216-1_portable.zip')?.kind, 'portable-zip');
  assert.equal(classifyArtifactFromAssetName('Menai_20261216-1_portable.exe')?.kind, 'portable');
  assert.equal(classifyArtifactFromAssetName('README.txt'), null);
});

test('parseSha256MapFromReleaseBody and parseReleaseNotesFromBody extract checksums and summary', () => {
  const body = [
    '## Menai Desktop 20261216-1 (Windows x64)',
    '',
    '재생 안정성 개선 및 단축키 추가',
    '',
    '### 배포 파일 및 SHA-256 체크섬',
    '| 파일 | 크기 | SHA-256 |',
    '|---|---|---|',
    '| `Menai_20261216-1_setup.exe` | 3.02 MB | `aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa` |',
    '| `Menai_20261216-1_portable.zip` | 3.11 MB | `bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb` |',
    '- Windows SmartScreen 경고가 뜨면 **추가 정보 → 실행**을 선택하세요.',
  ].join('\n');

  const map = parseSha256MapFromReleaseBody(body);
  assert.equal(map['Menai_20261216-1_setup.exe'], 'a'.repeat(64));
  assert.equal(map['Menai_20261216-1_portable.zip'], 'b'.repeat(64));
  assert.equal(parseReleaseNotesFromBody(body), '재생 안정성 개선 및 단축키 추가');
  assert.equal(extractSha256FromAssetDigest(`sha256:${'d'.repeat(64)}`), 'd'.repeat(64));
  assert.equal(extractSha256FromAssetDigest('invalid'), '');
});

test('parseGitHubReleasesToHistory maps non-draft releases, prefers asset.digest, and merges without duplicates', () => {
  const apiReleases: GitHubApiRelease[] = [
    {
      tag_name: 'v20261216-1',
      draft: false,
      published_at: '2026-12-16T03:00:00Z',
      body: '- 기능 추가\n- 버그 수정',
      assets: [
        {
          name: 'Menai_20261216-1_setup.exe',
          size: 3100000,
          digest: `sha256:${'e'.repeat(64)}`,
          browser_download_url: 'https://github.com/hyobb8/Menai/releases/download/v20261216-1/Menai_20261216-1_setup.exe',
        },
      ],
    },
    {
      tag_name: 'v20261216-2',
      draft: true,
      assets: [
        {
          name: 'Menai_20261216-2_setup.exe',
          size: 3100000,
          browser_download_url: 'https://example.com/draft.exe',
        },
      ],
    },
  ];

  const parsed = parseGitHubReleasesToHistory(apiReleases);
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].version, '20261216-1');
  assert.equal(parsed[0].notes, '- 기능 추가\n- 버그 수정');
  assert.equal(parsed[0].artifacts[0].sha256, 'e'.repeat(64));

  const localFallback: ReleaseHistoryEntry[] = [
    {
      version: '20261216-1',
      builtAt: '2026-12-16T02:00:00Z',
      artifacts: [],
    },
    {
      version: '20261203-2',
      builtAt: '2026-12-03T12:57:43.851Z',
      artifacts: [],
    },
  ];
  const merged = mergeReleaseHistories(parsed, localFallback);
  assert.deepEqual(
    merged.map((r) => r.version),
    ['20261216-1', '20261203-2']
  );
});

test('isExternalDownloadUrl distinguishes http(s) URLs from local paths', () => {
  assert.equal(isExternalDownloadUrl('https://github.com/hyobb8/Menai/releases/download/v1/a.exe'), true);
  assert.equal(isExternalDownloadUrl('/downloads/Menai_20261203-2_setup.exe'), false);
});
