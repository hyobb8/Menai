import test from 'node:test';
import assert from 'node:assert/strict';
import {
  GIB,
  MIB,
  buildChildPathEnv,
  computeLowMemCargoEnv,
  extractReleaseNotesFromMarkdown,
  getPythonCandidates,
  mergeChildEnv,
  needsShellForCommand,
  parseMemInfo,
  shouldPruneXwinRelPath,
} from '../../scripts/buildBudget.mjs';

test('parseMemInfo extracts MemTotal, MemAvailable, and SwapTotal in bytes', () => {
  const sample = [
    'MemTotal:        4194304 kB',
    'MemFree:         3145728 kB',
    'MemAvailable:    3407872 kB',
    'SwapTotal:             0 kB',
  ].join('\n');

  const parsed = parseMemInfo(sample);
  assert.equal(parsed.memTotalBytes, 4 * GIB);
  assert.equal(parsed.memAvailableBytes, 3407872 * 1024);
  assert.equal(parsed.swapTotalBytes, 0);
});

test('computeLowMemCargoEnv enables safe caps in 4 GiB swapless Linux container', () => {
  const midAvail = computeLowMemCargoEnv({
    memTotalBytes: 4 * GIB,
    memAvailableBytes: 3 * GIB,
    swapTotalBytes: 0,
    platform: 'linux',
  });
  assert.equal(midAvail.constrained, true);
  assert.equal(midAvail.env.CARGO_BUILD_JOBS, '2');
  assert.equal(midAvail.env.CARGO_PROFILE_RELEASE_LTO, 'false');
  assert.equal(midAvail.env.CARGO_PROFILE_RELEASE_CODEGEN_UNITS, '4');

  const tightAvail = computeLowMemCargoEnv({
    memTotalBytes: 4 * GIB,
    memAvailableBytes: 1800 * MIB,
    swapTotalBytes: 0,
    platform: 'linux',
  });
  assert.equal(tightAvail.constrained, true);
  assert.equal(tightAvail.env.CARGO_BUILD_JOBS, '1');
});

test('computeLowMemCargoEnv leaves native Windows or high-RAM hosts unrestricted', () => {
  const winHost = computeLowMemCargoEnv({
    memTotalBytes: 4 * GIB,
    memAvailableBytes: 2 * GIB,
    swapTotalBytes: 0,
    platform: 'win32',
  });
  assert.equal(winHost.constrained, false);
  assert.deepEqual(winHost.env, {});

  const highRamLinux = computeLowMemCargoEnv({
    memTotalBytes: 16 * GIB,
    memAvailableBytes: 12 * GIB,
    swapTotalBytes: 0,
    platform: 'linux',
  });
  assert.equal(highRamLinux.constrained, false);
});

test('shouldPruneXwinRelPath removes dl/, non-x64 arches, pdbs, and WinRT while keeping x86_64 SDK/CRT', () => {
  assert.equal(shouldPruneXwinRelPath('dl/Win11SDK.msi'), true);
  assert.equal(shouldPruneXwinRelPath('sdk/lib/um/x86/kernel32.lib'), true);
  assert.equal(shouldPruneXwinRelPath('sdk/lib/um/arm64/kernel32.lib'), true);
  assert.equal(shouldPruneXwinRelPath('crt/lib/x86/libcmt.lib'), true);
  assert.equal(shouldPruneXwinRelPath('sdk/include/winrt/wrl.h'), true);
  assert.equal(shouldPruneXwinRelPath('crt/lib/x86_64/vcruntime.pdb'), true);

  assert.equal(shouldPruneXwinRelPath('sdk/lib/um/x86_64/kernel32.lib'), false);
  assert.equal(shouldPruneXwinRelPath('sdk/include/um/Windows.h'), false);
  assert.equal(shouldPruneXwinRelPath('crt/lib/x86_64/libcmt.lib'), false);
  assert.equal(shouldPruneXwinRelPath('DONE'), false);
});

test('buildChildPathEnv and mergeChildEnv use platform delimiters and deduplicate Windows Path case-insensitively', () => {
  const winPath = buildChildPathEnv({
    extraDirs: ['C:\\repo\\menai-app\\node_modules\\.bin', 'C:\\Users\\runner\\.cargo\\bin'],
    baseEnv: { Path: 'C:\\Windows\\System32' },
    platform: 'win32',
  });
  assert.equal(
    winPath,
    'C:\\repo\\menai-app\\node_modules\\.bin;C:\\Users\\runner\\.cargo\\bin;C:\\Windows\\System32'
  );

  const merged = mergeChildEnv({
    baseEnv: { Path: 'C:\\Windows\\System32', TEMP: 'C:\\Temp' },
    extraDirs: ['C:\\bin'],
    extraEnv: { NODE_ENV: 'production' },
    platform: 'win32',
  });
  assert.equal('Path' in merged, false);
  assert.equal(merged.PATH, 'C:\\bin;C:\\Windows\\System32');
  assert.equal(merged.NODE_ENV, 'production');
  assert.equal(merged.TEMP, 'C:\\Temp');

  const linuxPath = buildChildPathEnv({
    extraDirs: ['/app/node_modules/.bin', '/root/.cargo/bin'],
    baseEnv: { PATH: '/usr/bin' },
    platform: 'linux',
  });
  assert.equal(linuxPath, '/app/node_modules/.bin:/root/.cargo/bin:/usr/bin');
});

test('needsShellForCommand and getPythonCandidates handle Windows .cmd wrappers and python executable names', () => {
  assert.equal(needsShellForCommand('npm.cmd', 'win32'), true);
  assert.equal(needsShellForCommand('tauri.bat', 'win32'), true);
  assert.equal(needsShellForCommand('C:\\Program Files\\nodejs\\node.exe', 'win32'), false);
  assert.equal(needsShellForCommand('python', 'win32'), false);
  assert.equal(needsShellForCommand('npm', 'linux'), false);

  assert.deepEqual(getPythonCandidates('win32'), ['python', 'python3']);
  assert.deepEqual(getPythonCandidates('linux'), ['python3', 'python']);
});

test('extractReleaseNotesFromMarkdown strips HTML comments, leading H1, and outer blank lines while preserving bullets', () => {
  const sample = [
    '# 다음 릴리즈 노트',
    '',
    '<!--',
    '안내 주석',
    '-->',
    '',
    '- 새 기능 추가  ',
    '- 버그 수정',
    '',
  ].join('\n');
  assert.equal(extractReleaseNotesFromMarkdown(sample), '- 새 기능 추가\n- 버그 수정');

  const emptyTemplate = '# 다음 릴리즈 노트\n\n<!-- 주석만 있음 -->\n\n';
  assert.equal(extractReleaseNotesFromMarkdown(emptyTemplate), '');
  assert.equal(extractReleaseNotesFromMarkdown(null), '');
});
