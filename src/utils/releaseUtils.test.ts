import test from 'node:test';
import assert from 'node:assert/strict';
import {
  bytesToHex,
  filterFormats,
  filterShortcuts,
  findArtifactById,
  findArtifactByKind,
  formatBuildDate,
  formatBytes,
  getArtifactKindLabel,
  getPrimaryRecommendedArtifact,
  getReleaseHistory,
  orderArtifactsSetupFirst,
  shortenHash,
  validateArtifactBytes,
  type MediaFormatItem,
  type ReleaseArtifact,
  type ReleaseManifest,
  type ShortcutItem,
} from './releaseUtils';

test('formatBytes formats zero, KB, and MB accurately', () => {
  assert.equal(formatBytes(0), '0 B');
  assert.equal(formatBytes(-10), '0 B');
  assert.equal(formatBytes(512), '512 B');
  assert.equal(formatBytes(7091200), '6.76 MB');
  assert.equal(formatBytes(2476302), '2.36 MB');
});

test('formatBuildDate formats ISO string in UTC', () => {
  assert.equal(formatBuildDate('2026-11-19T21:55:29.927Z'), '2026-11-19 21:55 UTC');
  assert.equal(formatBuildDate('invalid-date'), 'invalid-date');
});

test('shortenHash abbreviates long SHA-256 digests and preserves short strings', () => {
  const digest = 'dbef95d9ec3dcec76a4621236f10b3d87d0e17b06ac4a2ccdc9c3133fe341f27';
  assert.equal(shortenHash(digest), 'dbef95d9ec3d...fe341f27');
  assert.equal(shortenHash('short'), 'short');
});

test('findArtifactById finds matching artifact and falls back to first', () => {
  const artifacts: ReleaseArtifact[] = [
    {
      id: 'portable-zip',
      kind: 'portable-zip',
      label: 'Portable ZIP',
      shortLabel: 'Portable ZIP',
      description: 'Portable ZIP',
      recommended: true,
      fileName: 'Menai_20261120-1_portable.zip',
      url: '/downloads/Menai_20261120-1_portable.zip',
      sizeBytes: 3000000,
      sha256: 'zipsha',
      updatedAt: '2026-11-20T00:00:00Z',
    },
    {
      id: 'portable',
      kind: 'portable',
      label: 'Portable',
      shortLabel: 'Portable EXE',
      description: 'Portable',
      recommended: false,
      fileName: 'Menai_20261120-1_portable.exe',
      url: '/downloads/Menai_20261120-1_portable.exe',
      sizeBytes: 7170048,
      sha256: 'abc',
      updatedAt: '2026-11-20T00:00:00Z',
    },
    {
      id: 'installer',
      kind: 'installer',
      label: 'Installer',
      shortLabel: 'Installer EXE',
      description: 'Installer',
      recommended: false,
      fileName: 'Menai_20261120-1_setup.exe',
      url: '/downloads/Menai_20261120-1_setup.exe',
      sizeBytes: 2500000,
      sha256: 'def',
      updatedAt: '2026-11-20T00:00:00Z',
    },
  ];
  assert.equal(findArtifactById(artifacts, 'installer')?.fileName, 'Menai_20261120-1_setup.exe');
  assert.equal(findArtifactById(artifacts, 'portable')?.fileName, 'Menai_20261120-1_portable.exe');
  assert.equal(findArtifactById(artifacts, 'missing')?.fileName, 'Menai_20261120-1_portable.zip');
});

test('filterFormats and filterShortcuts filter by category', () => {
  const formats: MediaFormatItem[] = [
    { ext: '.png', category: 'image', categoryLabel: '이미지', notes: 'PNG' },
    { ext: '.mp4', category: 'video', categoryLabel: '동영상', notes: 'MP4' },
    { ext: '.flac', category: 'audio', categoryLabel: '오디오', notes: 'FLAC' },
  ];
  assert.equal(filterFormats(formats, 'all').length, 3);
  assert.deepEqual(
    filterFormats(formats, 'video').map((item) => item.ext),
    ['.mp4']
  );

  const shortcuts: ShortcutItem[] = [
    { keys: ['F1'], label: '설정 열기', category: 'common', categoryLabel: '공통' },
    { keys: ['Enter'], label: '줌 토글', category: 'visual', categoryLabel: '이미지 / 동영상' },
    { keys: ['Space'], label: '재생', category: 'playback', categoryLabel: '동영상 / 음악' },
  ];
  assert.equal(filterShortcuts(shortcuts, 'all').length, 3);
  assert.deepEqual(
    filterShortcuts(shortcuts, 'playback').map((item) => item.label),
    ['재생']
  );
});

test('bytesToHex converts binary buffers into lowercase hex digests', () => {
  const bytes = new Uint8Array([0x00, 0x4d, 0x5a, 0xff]);
  assert.equal(bytesToHex(bytes.buffer), '004d5aff');
});

test('validateArtifactBytes verifies magic headers, size, and sha256', () => {
  const zipBytes = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00]);
  const exeBytes = new Uint8Array([0x4d, 0x5a, 0x90, 0x00, 0x03, 0x00]);
  const htmlBytes = new Uint8Array([0x3c, 0x21, 0x44, 0x4f, 0x43, 0x54]); // "<!DOCT"

  assert.deepEqual(
    validateArtifactBytes(
      zipBytes,
      { kind: 'portable-zip', sizeBytes: 6, sha256: 'abc123' },
      'ABC123'
    ),
    { ok: true }
  );

  assert.deepEqual(
    validateArtifactBytes(
      exeBytes,
      { kind: 'portable', sizeBytes: 6, sha256: 'def456' },
      'def456'
    ),
    { ok: true }
  );

  const badZip = validateArtifactBytes(htmlBytes, {
    kind: 'portable-zip',
    sizeBytes: 6,
    sha256: 'abc123',
  });
  assert.equal(badZip.ok, false);
  if (!badZip.ok) assert.equal(badZip.code, 'INVALID_MAGIC');

  const truncated = validateArtifactBytes(exeBytes.slice(0, 4), {
    kind: 'installer',
    sizeBytes: 6,
    sha256: 'def456',
  });
  assert.equal(truncated.ok, false);
  if (!truncated.ok) assert.equal(truncated.code, 'SIZE_MISMATCH');

  const badHash = validateArtifactBytes(
    exeBytes,
    { kind: 'portable', sizeBytes: 6, sha256: 'expected' },
    'actual'
  );
  assert.equal(badHash.ok, false);
  if (!badHash.ok) assert.equal(badHash.code, 'HASH_MISMATCH');
});

test('getReleaseHistory returns preserved releases or synthesizes latest entry', () => {
  const sampleArtifact: ReleaseArtifact = {
    id: 'portable-zip',
    kind: 'portable-zip',
    label: 'Portable ZIP',
    shortLabel: 'Portable ZIP',
    description: 'Portable ZIP',
    recommended: true,
    fileName: 'Menai_20261125-1_portable.zip',
    url: '/downloads/Menai_20261125-1_portable.zip',
    sizeBytes: 3300000,
    sha256: 'abc123',
    updatedAt: '2026-11-25T00:00:00Z',
  };

  const singleManifest: ReleaseManifest = {
    productName: 'Menai',
    version: '20261125-1',
    identifier: 'com.menai.viewer',
    targetTriple: 'x86_64-pc-windows-msvc',
    builtAt: '2026-11-25T00:00:00Z',
    artifacts: [sampleArtifact],
  };
  assert.equal(getReleaseHistory(singleManifest).length, 1);
  assert.equal(getReleaseHistory(singleManifest)[0].version, '20261125-1');

  const multiManifest: ReleaseManifest = {
    ...singleManifest,
    releases: [
      {
        version: '20261125-1',
        builtAt: '2026-11-25T00:00:00Z',
        notes: 'WebDAV fix',
        artifacts: [sampleArtifact],
      },
      {
        version: '20261121-1',
        builtAt: '2026-11-20T15:45:07.225Z',
        notes: 'Previous build',
        artifacts: [{ ...sampleArtifact, fileName: 'Menai_20261121-1_portable.zip', url: '/downloads/Menai_20261121-1_portable.zip' }],
      },
    ],
  };
  assert.equal(getReleaseHistory(multiManifest).length, 2);
  assert.equal(getReleaseHistory(multiManifest)[1].version, '20261121-1');
});

test('orderArtifactsSetupFirst, findArtifactByKind, and getPrimaryRecommendedArtifact prioritize Setup', () => {
  const artifacts: ReleaseArtifact[] = [
    {
      id: 'portable-zip',
      kind: 'portable-zip',
      label: 'Portable ZIP',
      shortLabel: 'Portable (.zip)',
      description: 'ZIP',
      recommended: false,
      fileName: 'Menai_setup_test_portable.zip',
      url: '/downloads/Menai_setup_test_portable.zip',
      sizeBytes: 3000000,
      sha256: 'zip',
      updatedAt: '2026-11-26T00:00:00Z',
    },
    {
      id: 'portable',
      kind: 'portable',
      label: 'Portable EXE',
      shortLabel: 'Portable (.exe)',
      description: 'EXE',
      recommended: false,
      fileName: 'Menai_setup_test_portable.exe',
      url: '/downloads/Menai_setup_test_portable.exe',
      sizeBytes: 7000000,
      sha256: 'exe',
      updatedAt: '2026-11-26T00:00:00Z',
    },
    {
      id: 'installer',
      kind: 'installer',
      label: 'Setup',
      shortLabel: 'Setup (.exe)',
      description: 'Setup',
      recommended: true,
      fileName: 'Menai_setup_test_setup.exe',
      url: '/downloads/Menai_setup_test_setup.exe',
      sizeBytes: 2500000,
      sha256: 'setup',
      updatedAt: '2026-11-26T00:00:00Z',
    },
  ];

  assert.equal(getArtifactKindLabel('installer'), 'Setup (.exe)');
  assert.equal(getArtifactKindLabel('portable-zip'), 'Portable (.zip)');
  assert.equal(getArtifactKindLabel('portable'), 'Portable (.exe)');

  const ordered = orderArtifactsSetupFirst(artifacts);
  assert.deepEqual(
    ordered.map((a) => a.kind),
    ['installer', 'portable-zip', 'portable']
  );

  assert.equal(findArtifactByKind(artifacts, 'installer')?.fileName, 'Menai_setup_test_setup.exe');
  assert.equal(getPrimaryRecommendedArtifact(artifacts)?.kind, 'installer');
  assert.equal(
    getPrimaryRecommendedArtifact(artifacts.map((a) => ({ ...a, recommended: false })))?.kind,
    'installer'
  );
});

