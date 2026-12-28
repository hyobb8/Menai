import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  MIB,
  computeLowMemCargoEnv,
  extractReleaseNotesFromMarkdown,
  formatMiB,
  getPythonCandidates,
  mergeChildEnv,
  needsShellForCommand,
  parseMemInfo,
  shouldPruneXwinRelPath,
} from './buildBudget.mjs';

const ROOT_DIR = path.resolve(import.meta.dirname, '..');
const MENAI_DIR = path.join(ROOT_DIR, 'menai-app');
const TAURI_DIR = path.join(MENAI_DIR, 'src-tauri');
const IS_WINDOWS_HOST = process.platform === 'win32';
const CARGO_TARGET_DIR =
  process.env.CARGO_TARGET_DIR ||
  (IS_WINDOWS_HOST ? path.join(TAURI_DIR, 'target') : '/tmp/menai-target');
const XWIN_SDK_VERSION = process.env.XWIN_SDK_VERSION || '10.0.22621';
const XWIN_ARCH = process.env.XWIN_ARCH || 'x86_64';
const XWIN_CACHE_DIR =
  process.env.XWIN_CACHE_DIR || '/root/.cache/cargo-xwin/xwin';
const BUILD_META_PATH = path.join(ROOT_DIR, 'build-meta.json');
const BUILD_INFO_PATH = path.join(MENAI_DIR, 'src', 'buildInfo.json');
const DOWNLOADS_DIR = path.join(ROOT_DIR, 'public', 'downloads');
const MANIFEST_PATH = path.join(ROOT_DIR, 'src', 'data', 'releaseManifest.json');
const TAURI_CONF_PATH = path.join(TAURI_DIR, 'tauri.conf.json');
const RELEASE_NOTES_PATH = path.join(ROOT_DIR, 'RELEASE_NOTES.md');

function getArgValue(prefix) {
  const arg = process.argv.find((item) => item.startsWith(prefix));
  return arg ? arg.slice(prefix.length).trim() : '';
}

function dirSizeBytes(targetPath) {
  if (!fs.existsSync(targetPath)) return 0;
  let total = 0;
  const stack = [targetPath];
  while (stack.length > 0) {
    const current = stack.pop();
    let stat;
    try {
      stat = fs.lstatSync(current);
    } catch {
      continue;
    }
    if (stat.isSymbolicLink()) continue;
    if (stat.isFile()) {
      total += stat.size;
    } else if (stat.isDirectory()) {
      try {
        for (const entry of fs.readdirSync(current)) {
          stack.push(path.join(current, entry));
        }
      } catch {
        // ignore unreadable entries
      }
    }
  }
  return total;
}

function readContainerMemoryInfo() {
  if (IS_WINDOWS_HOST) {
    const total = os.totalmem();
    const free = os.freemem();
    return { memTotalBytes: total, memAvailableBytes: free, swapTotalBytes: 0 };
  }
  try {
    const meminfoText = fs.readFileSync('/proc/meminfo', 'utf8');
    const parsed = parseMemInfo(meminfoText);
    if (parsed.memTotalBytes > 0) return parsed;
  } catch {
    // fallback to Node os helpers
  }
  return {
    memTotalBytes: os.totalmem(),
    memAvailableBytes: os.freemem(),
    swapTotalBytes: 0,
  };
}

function getLowMemBuildPlan() {
  const mem = readContainerMemoryInfo();
  const plan = computeLowMemCargoEnv({
    ...mem,
    platform: process.platform,
  });
  return { mem, ...plan };
}

function ensureAvailableMemoryOrThrow(minAvailableMiB, stageLabel) {
  const { mem } = getLowMemBuildPlan();
  if (mem.memAvailableBytes > 0 && mem.memAvailableBytes < minAvailableMiB * MIB) {
    throw new Error(
      `Insufficient available container RAM for ${stageLabel}: ${formatMiB(mem.memAvailableBytes)} available ` +
        `(need >= ${minAvailableMiB} MiB, total ${formatMiB(mem.memTotalBytes)}). ` +
        `Run "node scripts/build-menai.mjs --stage=prune-cache --clean-target" or move Windows builds to GitHub Actions (.github/workflows/build-windows.yml).`
    );
  }
}

function pruneXwinCacheDir() {
  if (!fs.existsSync(XWIN_CACHE_DIR)) {
    return { removedFiles: 0, freedBytes: 0 };
  }
  let removedFiles = 0;
  let freedBytes = 0;

  const walkAndPrune = (dirPath) => {
    let entries;
    try {
      entries = fs.readdirSync(dirPath, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const fullPath = path.join(dirPath, entry.name);
      const relPath = path.relative(XWIN_CACHE_DIR, fullPath);
      if (shouldPruneXwinRelPath(relPath)) {
        const size = dirSizeBytes(fullPath);
        fs.rmSync(fullPath, { recursive: true, force: true });
        removedFiles += 1;
        freedBytes += size;
      } else if (entry.isDirectory()) {
        walkAndPrune(fullPath);
        try {
          if (fs.readdirSync(fullPath).length === 0) {
            fs.rmdirSync(fullPath);
          }
        } catch {
          // ignore non-empty
        }
      }
    }
  };

  walkAndPrune(XWIN_CACHE_DIR);
  return { removedFiles, freedBytes };
}

function createCaseInsensitiveSymlink(dirPath, targetName, linkName) {
  if (!fs.existsSync(dirPath)) return;
  const targetPath = path.join(dirPath, targetName);
  const linkPath = path.join(dirPath, linkName);
  if (fs.existsSync(targetPath) && !fs.existsSync(linkPath)) {
    try {
      fs.symlinkSync(targetName, linkPath);
    } catch {
      // ignore if symlink exists or unsupported
    }
  }
}

function runPruneCacheStage(cleanTarget = false) {
  const xwinResult = pruneXwinCacheDir();
  console.log(
    `[prune] xwin cache: removed ${xwinResult.removedFiles} entries (${formatMiB(xwinResult.freedBytes)} freed)`
  );

  const cargoCacheDir = path.join(os.homedir(), '.cargo', 'registry', 'cache');
  if (fs.existsSync(cargoCacheDir)) {
    const size = dirSizeBytes(cargoCacheDir);
    fs.rmSync(cargoCacheDir, { recursive: true, force: true });
    console.log(`[prune] cargo registry cache: ${formatMiB(size)} freed`);
  }

  const staleRepoTarget = path.join(TAURI_DIR, 'target');
  if (!IS_WINDOWS_HOST && fs.existsSync(staleRepoTarget)) {
    const size = dirSizeBytes(staleRepoTarget);
    fs.rmSync(staleRepoTarget, { recursive: true, force: true });
    console.log(`[prune] stale repo target (${staleRepoTarget}): ${formatMiB(size)} freed`);
  }

  if (cleanTarget && fs.existsSync(CARGO_TARGET_DIR)) {
    const size = dirSizeBytes(CARGO_TARGET_DIR);
    fs.rmSync(CARGO_TARGET_DIR, { recursive: true, force: true });
    console.log(`[prune] CARGO_TARGET_DIR (${CARGO_TARGET_DIR}): ${formatMiB(size)} freed`);
  }
}

function getChildExtraDirs() {
  return [
    path.join(MENAI_DIR, 'node_modules', '.bin'),
    path.join(os.homedir(), '.cargo', 'bin'),
  ];
}

function buildChildEnv(extraEnv = {}) {
  return mergeChildEnv({
    baseEnv: process.env,
    extraDirs: getChildExtraDirs(),
    extraEnv,
    platform: process.platform,
  });
}

function hasBinary(cmd) {
  try {
    execFileSync(IS_WINDOWS_HOST ? 'where' : 'which', [cmd], {
      stdio: 'ignore',
      env: buildChildEnv(),
    });
    return true;
  } catch {
    return false;
  }
}

function runSetupSdkStage() {
  if (IS_WINDOWS_HOST) {
    console.log('[OK] Native Windows host detected; xwin SDK is not required.');
    return;
  }
  ensureAvailableMemoryOrThrow(850, 'setup-sdk');

  if (!hasBinary('cargo-xwin')) {
    throw new Error(
      'cargo-xwin is not installed. Install minimal Rust first (`curl https://sh.rustup.rs -sSf | sh -s -- -y --profile minimal --target x86_64-pc-windows-msvc && cargo install cargo-xwin --locked`).'
    );
  }

  const dlDir = path.join(XWIN_CACHE_DIR, 'dl');
  fs.mkdirSync(XWIN_CACHE_DIR, { recursive: true });

  // Use cargo-xwin/xwin cache download for x86_64 only, then extract & prune immediately
  console.log(`[setup-sdk] Fetching Windows SDK ${XWIN_SDK_VERSION} (${XWIN_ARCH})...`);
  try {
    runCommand(
      'cargo-xwin',
      ['cache', 'xwin', '--xwin-arch', XWIN_ARCH, '--xwin-sdk-version', XWIN_SDK_VERSION],
      MENAI_DIR,
      { XWIN_ARCH, XWIN_SDK_VERSION }
    );
  } catch (err) {
    console.warn(`[WARN] cargo-xwin cache returned error (${err.message}); checking if dl/ can be extracted with msiextract...`);
  }

  if (hasBinary('msiextract') && fs.existsSync(dlDir)) {
    const msiFiles = fs.readdirSync(dlDir).filter((f) => f.toLowerCase().endsWith('.msi'));
    for (const msi of msiFiles) {
      const msiPath = path.join(dlDir, msi);
      const lower = msi.toLowerCase();
      // Skip non-x64 or massive unrelated WinRT/desktop packs when possible
      if (lower.includes('arm') || lower.includes('x86_') || lower.includes('winrt')) {
        fs.unlinkSync(msiPath);
        continue;
      }
      console.log(`[setup-sdk] msiextract ${msi}...`);
      const tmpExtract = path.join(XWIN_CACHE_DIR, '_msi_tmp');
      fs.rmSync(tmpExtract, { recursive: true, force: true });
      fs.mkdirSync(tmpExtract, { recursive: true });
      try {
        execFileSync('msiextract', ['-C', tmpExtract, msiPath], { stdio: 'inherit' });
        for (const sub of ['Windows Kits/10/Include', 'Windows Kits/10/Lib']) {
          const kitRoot = path.join(tmpExtract, sub);
          if (!fs.existsSync(kitRoot)) continue;
          for (const verDir of fs.readdirSync(kitRoot)) {
            const srcBase = path.join(kitRoot, verDir);
            const destBase = path.join(
              XWIN_CACHE_DIR,
              'sdk',
              sub.endsWith('Include') ? 'include' : 'lib'
            );
            fs.mkdirSync(destBase, { recursive: true });
            fs.cpSync(srcBase, destBase, { recursive: true, force: true });
          }
        }
      } finally {
        fs.rmSync(tmpExtract, { recursive: true, force: true });
        fs.rmSync(msiPath, { force: true });
      }
    }
  }

  createCaseInsensitiveSymlink(path.join(XWIN_CACHE_DIR, 'sdk', 'include', 'um'), 'Windows.h', 'windows.h');
  createCaseInsensitiveSymlink(path.join(XWIN_CACHE_DIR, 'sdk', 'lib', 'um', 'x86_64'), 'Kernel32.Lib', 'kernel32.lib');

  const pruneStats = pruneXwinCacheDir();
  fs.writeFileSync(path.join(XWIN_CACHE_DIR, 'DONE'), `${XWIN_ARCH}\n`, 'utf8');
  console.log(
    `[setup-sdk] Slim SDK ready at ${XWIN_CACHE_DIR} (${formatMiB(dirSizeBytes(XWIN_CACHE_DIR))}, pruned ${formatMiB(pruneStats.freedBytes)})`
  );
  checkXwinSdkReady();
}

function runCheckEnvStage() {
  const { mem, constrained, recommendedJobs, env } = getLowMemBuildPlan();
  const xwinBytes = dirSizeBytes(XWIN_CACHE_DIR);
  const targetBytes = dirSizeBytes(CARGO_TARGET_DIR);
  const downloadsBytes = dirSizeBytes(DOWNLOADS_DIR);
  const staleTargetBytes = dirSizeBytes(path.join(TAURI_DIR, 'target'));
  const cargoRegistryBytes = dirSizeBytes(path.join(os.homedir(), '.cargo', 'registry', 'cache'));

  console.log('=== Menai Build Environment Check ===');
  console.log(`Platform            : ${process.platform} (${os.arch()}, ${os.cpus().length} CPUs)`);
  console.log(`Memory Total        : ${formatMiB(mem.memTotalBytes)}`);
  console.log(`Memory Available    : ${formatMiB(mem.memAvailableBytes)}`);
  console.log(`Swap Total          : ${formatMiB(mem.swapTotalBytes)}`);
  console.log(`Low-RAM Mode        : ${constrained ? `ACTIVE (jobs=${recommendedJobs}, LTO=false)` : 'OFF (full release profile)'}`);
  if (constrained) {
    console.log(`Low-RAM Env         : ${JSON.stringify(env)}`);
  }
  console.log(`xwin SDK Cache      : ${formatMiB(xwinBytes)} (${XWIN_CACHE_DIR})`);
  console.log(`CARGO_TARGET_DIR    : ${formatMiB(targetBytes)} (${CARGO_TARGET_DIR})`);
  console.log(`Cargo Cache (.crate): ${formatMiB(cargoRegistryBytes)}`);
  console.log(`public/downloads    : ${formatMiB(downloadsBytes)}`);
  console.log(`Stale repo target   : ${formatMiB(staleTargetBytes)}`);
  if (!IS_WINDOWS_HOST) {
    checkXwinSdkReady();
  }
}

function getKstDateString(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Seoul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  })
    .format(now)
    .replace(/-/g, '');
}

function computeNextDailyBuildVersion() {
  const override = getArgValue('--version=');
  if (override) {
    const match = /^(\d{8})-(\d+)$/.exec(override);
    if (!match) {
      throw new Error(`Invalid --version format "${override}", expected YYYYMMDD-N`);
    }
    return {
      date: match[1],
      count: Number.parseInt(match[2], 10),
      buildVersion: override,
    };
  }

  const today = getKstDateString();
  let meta = { date: today, count: 0 };
  if (fs.existsSync(BUILD_META_PATH)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(BUILD_META_PATH, 'utf8'));
      if (parsed && typeof parsed.date === 'string' && typeof parsed.count === 'number') {
        meta = parsed;
      }
    } catch {
      // ignore corrupted file and reset
    }
  }
  const nextCount = meta.date === today ? meta.count + 1 : 1;
  return {
    date: today,
    count: nextCount,
    buildVersion: `${today}-${nextCount}`,
  };
}

function checkXwinSdkReady() {
  const donePath = path.join(XWIN_CACHE_DIR, 'DONE');
  const winHeaderUpper = path.join(XWIN_CACHE_DIR, 'sdk', 'include', 'um', 'Windows.h');
  const winHeaderLower = path.join(XWIN_CACHE_DIR, 'sdk', 'include', 'um', 'windows.h');
  const kernelLib = path.join(XWIN_CACHE_DIR, 'sdk', 'lib', 'um', 'x86_64', 'kernel32.lib');
  const hasHeader = fs.existsSync(winHeaderUpper) || fs.existsSync(winHeaderLower);
  const ready = fs.existsSync(donePath) && hasHeader && fs.existsSync(kernelLib);
  if (!ready) {
    console.warn(
      `\n[WARN] xwin SDK cache is incomplete at ${XWIN_CACHE_DIR}.\n` +
        `Pinned XWIN_SDK_VERSION=${XWIN_SDK_VERSION}. If this is the first build after cache reset,\n` +
        `pre-warm xwin first with cargo-xwin check before running full tauri build stages.`
    );
  } else {
    console.log(`[OK] xwin SDK cache verified (${XWIN_SDK_VERSION}) at ${XWIN_CACHE_DIR}`);
  }
}

function runCommand(cmd, args, cwd, extraEnv = {}) {
  console.log(`\n> ${cmd} ${args.join(' ')}`);
  execFileSync(cmd, args, {
    cwd,
    stdio: 'inherit',
    shell: needsShellForCommand(cmd, process.platform),
    env: buildChildEnv(extraEnv),
  });
}

let cachedPythonCmd = '';

function resolvePythonCommand() {
  if (cachedPythonCmd) return cachedPythonCmd;
  const env = buildChildEnv();
  for (const candidate of getPythonCandidates(process.platform)) {
    try {
      execFileSync(candidate, ['-c', 'import sys, zipfile'], {
        stdio: 'ignore',
        env,
      });
      cachedPythonCmd = candidate;
      return candidate;
    } catch {
      // try next candidate
    }
  }
  throw new Error(
    `Python 3 with zipfile module not found (tried: ${getPythonCandidates(process.platform).join(', ')}).`
  );
}

function runTypecheckCommand() {
  const tscBin = path.join(MENAI_DIR, 'node_modules', 'typescript', 'bin', 'tsc');
  if (fs.existsSync(tscBin)) {
    runCommand(process.execPath, [tscBin, '--noEmit'], MENAI_DIR);
    return;
  }
  runCommand(IS_WINDOWS_HOST ? 'npx.cmd' : 'npx', ['tsc', '--noEmit'], MENAI_DIR);
}

function runTauriCommand(tauriArgs, extraEnv = {}) {
  const tauriBin = path.join(MENAI_DIR, 'node_modules', '@tauri-apps', 'cli', 'tauri.js');
  if (fs.existsSync(tauriBin)) {
    runCommand(process.execPath, [tauriBin, ...tauriArgs], MENAI_DIR, extraEnv);
    return;
  }
  runCommand(IS_WINDOWS_HOST ? 'tauri.cmd' : 'tauri', tauriArgs, MENAI_DIR, extraEnv);
}

function verifyPeHeader(filePath, allowPe32 = false) {
  const buf = fs.readFileSync(filePath);
  if (buf.length < 0x40 || buf.readUInt16LE(0) !== 0x5a4d) {
    throw new Error(`Invalid DOS header in ${filePath}`);
  }
  const peOffset = buf.readUInt32LE(0x3c);
  if (peOffset + 0x98 > buf.length || buf.readUInt32LE(peOffset) !== 0x00004550) {
    throw new Error(`Invalid PE signature in ${filePath}`);
  }
  const machine = buf.readUInt16LE(peOffset + 4);
  const optMagic = buf.readUInt16LE(peOffset + 24);
  if (allowPe32) {
    const valid =
      (machine === 0x8664 && optMagic === 0x20b) ||
      (machine === 0x014c && optMagic === 0x10b);
    if (!valid) {
      throw new Error(
        `Unexpected installer PE header machine=0x${machine.toString(16)} magic=0x${optMagic.toString(16)} in ${filePath}`
      );
    }
  } else {
    if (machine !== 0x8664) {
      throw new Error(`Unexpected PE machine 0x${machine.toString(16)} in ${filePath}`);
    }
    if (optMagic !== 0x20b) {
      throw new Error(`Expected PE32+ (0x20b), got 0x${optMagic.toString(16)}`);
    }
  }
  return { buf, peOffset, machine };
}

function computeAndPatchPeChecksum(filePath) {
  const { buf, peOffset, machine } = verifyPeHeader(filePath);
  const subsystem = buf.readUInt16LE(peOffset + 24 + 68);
  const checksumOffset = peOffset + 24 + 64;

  // Zero existing CheckSum field in memory while calculating Windows PE checksum
  buf.writeUInt32LE(0, checksumOffset);

  let sum = 0;
  const evenLen = buf.length - (buf.length % 2);
  for (let i = 0; i < evenLen; i += 2) {
    sum += buf.readUInt16LE(i);
    if (sum > 0xffff) {
      sum = (sum & 0xffff) + (sum >>> 16);
    }
  }
  if (buf.length % 2 === 1) {
    sum += buf[buf.length - 1];
    if (sum > 0xffff) {
      sum = (sum & 0xffff) + (sum >>> 16);
    }
  }
  sum = (sum & 0xffff) + (sum >>> 16);
  const checksum = ((sum & 0xffff) + buf.length) >>> 0;

  buf.writeUInt32LE(checksum, checksumOffset);
  fs.writeFileSync(filePath, buf);

  console.log(
    `PE verified (${filePath}): machine=0x${machine.toString(16)}, subsystem=${subsystem}, size=${buf.length}, CheckSum=0x${checksum.toString(16)}`
  );
  return checksum;
}

function sha256File(filePath) {
  const hash = crypto.createHash('sha256');
  hash.update(fs.readFileSync(filePath));
  return hash.digest('hex');
}

function readReleaseNotesFromArgsOrEnv() {
  const text = getArgValue('--notes=');
  if (text) return text;
  const envNotes = process.env.MENAI_RELEASE_NOTES?.trim();
  if (envNotes) return envNotes;
  if (fs.existsSync(RELEASE_NOTES_PATH)) {
    try {
      const fromFile = extractReleaseNotesFromMarkdown(
        fs.readFileSync(RELEASE_NOTES_PATH, 'utf8')
      );
      if (fromFile) return fromFile;
    } catch {
      // fall through to default summary
    }
  }
  return 'Windows x64 빌드 업데이트';
}

function readExistingReleases(fallbackSemver) {
  if (!fs.existsSync(MANIFEST_PATH)) {
    return [];
  }
  try {
    const prev = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'));
    const rawList = Array.isArray(prev.releases)
      ? prev.releases
      : prev && prev.version && Array.isArray(prev.artifacts)
        ? [
            {
              version: prev.version,
              buildVersion: prev.buildVersion ?? prev.version,
              semver: prev.semver ?? fallbackSemver,
              builtAt: prev.builtAt,
              notes: prev.notes ?? '자막·LRC 가사·GIF 프레임 제어, 회전/반전 원본 저장 및 복사 메뉴 개선',
              artifacts: prev.artifacts,
            },
          ]
        : [];

    return rawList.filter((entry) => {
      if (!entry || !entry.version || !Array.isArray(entry.artifacts) || entry.artifacts.length === 0) {
        return false;
      }
      return entry.artifacts.some((artifact) => {
        if (!artifact?.fileName) return false;
        if (typeof artifact.url === 'string' && /^https?:\/\//i.test(artifact.url)) {
          return true;
        }
        return fs.existsSync(path.join(DOWNLOADS_DIR, artifact.fileName));
      });
    });
  } catch {
    return [];
  }
}

function verifyZipArchive(zipPath) {
  const pyCheckScript = `
import sys, zipfile
zip_path = sys.argv[1]
with zipfile.ZipFile(zip_path, 'r') as zf:
    bad = zf.testzip()
    if bad is not None:
        raise RuntimeError(f"ZIP integrity check failed at {bad}")
    names = zf.namelist()
    if 'Menai.exe' not in names:
        raise RuntimeError(f"Missing Menai.exe in {names}")
`;
  runCommand(resolvePythonCommand(), ['-c', pyCheckScript, zipPath], ROOT_DIR);
}

function runPortableStage(buildVersion, builtAt) {
  fs.writeFileSync(
    BUILD_INFO_PATH,
    `${JSON.stringify({ buildVersion, builtAt }, null, 2)}\n`,
    'utf8'
  );

  // 1. Verify TypeScript & bundle Menai frontend in strict production mode
  const npmCmd = IS_WINDOWS_HOST ? 'npm.cmd' : 'npm';

  runTypecheckCommand();
  runCommand(npmCmd, ['run', 'build'], MENAI_DIR, { NODE_ENV: 'production' });

  ensureAvailableMemoryOrThrow(900, 'portable-rust-build');
  const { constrained, env: lowMemEnv } = getLowMemBuildPlan();
  if (constrained) {
    console.log(`[low-ram] Applying memory-capped Cargo settings: ${JSON.stringify(lowMemEnv)}`);
  }

  const tauriArgs = [
    'build',
    ...(IS_WINDOWS_HOST ? [] : ['--runner', 'cargo-xwin']),
    '--target',
    'x86_64-pc-windows-msvc',
    '--no-bundle',
    '--config',
    '{"build":{"beforeBuildCommand":""}}',
  ];

  // 2. Clean portable build (--no-bundle so bundler type patcher never touches Menai.exe)
  runTauriCommand(tauriArgs, {
    MENAI_BUILD_VERSION: buildVersion,
    CARGO_TARGET_DIR,
    XWIN_SDK_VERSION,
    XWIN_ARCH,
    ...lowMemEnv,
  });

  const releaseExeSrc = path.join(
    CARGO_TARGET_DIR,
    'x86_64-pc-windows-msvc',
    'release',
    'Menai.exe'
  );
  if (!fs.existsSync(releaseExeSrc)) {
    throw new Error(`Missing built binary: ${releaseExeSrc}`);
  }

  fs.mkdirSync(DOWNLOADS_DIR, { recursive: true });
  const sameVersionPrefix = `Menai_${buildVersion}_`;
  for (const entry of fs.readdirSync(DOWNLOADS_DIR)) {
    if (entry.startsWith(sameVersionPrefix)) {
      fs.unlinkSync(path.join(DOWNLOADS_DIR, entry));
    }
  }

  const portableExeName = `Menai_${buildVersion}_portable.exe`;
  const portableExeDest = path.join(DOWNLOADS_DIR, portableExeName);
  fs.copyFileSync(releaseExeSrc, portableExeDest);
  computeAndPatchPeChecksum(portableExeDest);

  // Create portable ZIP archive containing clean Menai.exe + README.txt
  const portableZipName = `Menai_${buildVersion}_portable.zip`;
  const portableZipDest = path.join(DOWNLOADS_DIR, portableZipName);
  const readmeText = [
    `Menai Desktop ${buildVersion} (Windows x64 Portable)`,
    '====================================================',
    '',
    '실행 파일: Menai.exe',
    '',
    '1. 원하는 폴더에 압축을 해제한 뒤 Menai.exe를 실행하세요.',
    '2. Windows SmartScreen 경고가 뜨면 "추가 정보" -> "실행"을 선택하세요.',
    '3. 뷰어 내부에서 F1 키를 누르면 설정 및 현재 빌드 버전을 확인할 수 있습니다.',
    '',
  ].join('\r\n');

  const pyZipScript = `
import sys, zipfile
zip_path, exe_src, exe_arcname, readme_text = sys.argv[1], sys.argv[2], sys.argv[3], sys.argv[4]
with zipfile.ZipFile(zip_path, 'w', compression=zipfile.ZIP_DEFLATED, compresslevel=6) as zf:
    zf.write(exe_src, arcname=exe_arcname)
    zf.writestr('README.txt', readme_text.encode('utf-8'))
`;
  runCommand(
    resolvePythonCommand(),
    ['-c', pyZipScript, portableZipDest, portableExeDest, 'Menai.exe', readmeText],
    ROOT_DIR
  );
  verifyZipArchive(portableZipDest);
}

function runNsisStage(buildVersion) {
  const nsisDir = path.join(
    CARGO_TARGET_DIR,
    'x86_64-pc-windows-msvc',
    'release',
    'bundle',
    'nsis'
  );
  if (fs.existsSync(nsisDir)) {
    for (const entry of fs.readdirSync(nsisDir)) {
      if (entry.endsWith('.exe')) {
        fs.unlinkSync(path.join(nsisDir, entry));
      }
    }
  }

  ensureAvailableMemoryOrThrow(700, 'nsis-bundle');
  const { env: lowMemEnv } = getLowMemBuildPlan();
  const nsisTauriArgs = [
    'build',
    ...(IS_WINDOWS_HOST ? [] : ['--runner', 'cargo-xwin']),
    '--target',
    'x86_64-pc-windows-msvc',
    '--config',
    '{"build":{"beforeBuildCommand":""}}',
  ];

  // 3. Build NSIS installer using tauri.conf.json bundle.targets=["nsis"] without re-running frontend build
  runTauriCommand(nsisTauriArgs, {
    MENAI_BUILD_VERSION: buildVersion,
    CARGO_TARGET_DIR,
    XWIN_SDK_VERSION,
    XWIN_ARCH,
    ...lowMemEnv,
  });

  const nsisFiles = fs.readdirSync(nsisDir).filter((f) => f.endsWith('.exe'));
  if (nsisFiles.length === 0) {
    throw new Error(`No NSIS installer .exe found in ${nsisDir}`);
  }
  const nsisSrc = path.join(nsisDir, nsisFiles[0]);
  const setupExeName = `Menai_${buildVersion}_setup.exe`;
  const setupExeDest = path.join(DOWNLOADS_DIR, setupExeName);
  fs.copyFileSync(nsisSrc, setupExeDest);
  verifyPeHeader(setupExeDest, true);
}

function buildArtifactUrl(fileName, buildVersion, githubRepo) {
  if (githubRepo) {
    return `https://github.com/${githubRepo}/releases/download/v${buildVersion}/${fileName}`;
  }
  return `/downloads/${fileName}`;
}

function runManifestStage(nextBuild, builtAt, releaseNotes, semver, tauriConf, githubRepo = '') {
  const { buildVersion } = nextBuild;
  const setupExeName = `Menai_${buildVersion}_setup.exe`;
  const portableZipName = `Menai_${buildVersion}_portable.zip`;
  const portableExeName = `Menai_${buildVersion}_portable.exe`;

  const setupExeDest = path.join(DOWNLOADS_DIR, setupExeName);
  const portableZipDest = path.join(DOWNLOADS_DIR, portableZipName);
  const portableExeDest = path.join(DOWNLOADS_DIR, portableExeName);

  for (const filePath of [setupExeDest, portableZipDest, portableExeDest]) {
    if (!fs.existsSync(filePath)) {
      throw new Error(`Cannot finalize manifest: missing artifact ${filePath}`);
    }
  }

  verifyPeHeader(setupExeDest, true);
  verifyPeHeader(portableExeDest);
  verifyZipArchive(portableZipDest);

  const nowIso = new Date().toISOString();
  const artifacts = [
    {
      id: 'installer',
      kind: 'installer',
      label: 'Windows 설치 프로그램 (권장)',
      shortLabel: 'Setup (.exe)',
      description:
        '연결 프로그램·시작 메뉴 등록과 탐색기 썸네일 배지 억제(TypeOverlay) 레지스트리가 한 번에 구성되어 실사용에 가장 편리합니다.',
      recommended: true,
      fileName: setupExeName,
      url: buildArtifactUrl(setupExeName, buildVersion, githubRepo),
      sizeBytes: fs.statSync(setupExeDest).size,
      sha256: sha256File(setupExeDest),
      updatedAt: nowIso,
    },
    {
      id: 'portable-zip',
      kind: 'portable-zip',
      label: '포터블 ZIP 패키지',
      shortLabel: 'Portable (.zip)',
      description: '설치 없이 압축 해제 후 바로 실행하는 무설치 패키지입니다.',
      recommended: false,
      fileName: portableZipName,
      url: buildArtifactUrl(portableZipName, buildVersion, githubRepo),
      sizeBytes: fs.statSync(portableZipDest).size,
      sha256: sha256File(portableZipDest),
      updatedAt: nowIso,
    },
    {
      id: 'portable',
      kind: 'portable',
      label: '포터블 단일 실행 파일 (.exe)',
      shortLabel: 'Portable (.exe)',
      description:
        '설치 프로그램 패치(--no-bundle) 없이 순수 컴파일하고 Windows PE 체크섬을 기록한 단일 실행 파일입니다.',
      recommended: false,
      fileName: portableExeName,
      url: buildArtifactUrl(portableExeName, buildVersion, githubRepo),
      sizeBytes: fs.statSync(portableExeDest).size,
      sha256: sha256File(portableExeDest),
      updatedAt: nowIso,
    },
  ];

  const previousReleases = readExistingReleases(semver).filter(
    (entry) => entry.version !== buildVersion && entry.buildVersion !== buildVersion
  );
  const currentReleaseEntry = {
    version: buildVersion,
    buildVersion,
    semver,
    builtAt,
    notes: releaseNotes,
    artifacts,
  };

  const manifest = {
    productName: tauriConf.productName ?? 'Menai',
    version: buildVersion,
    semver,
    buildVersion,
    identifier: tauriConf.identifier ?? 'com.menai.viewer',
    targetTriple: 'x86_64-pc-windows-msvc',
    builtAt,
    notes: releaseNotes,
    artifacts,
    releases: [currentReleaseEntry, ...previousReleases],
  };

  fs.writeFileSync(MANIFEST_PATH, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
  fs.writeFileSync(
    BUILD_META_PATH,
    `${JSON.stringify({ date: nextBuild.date, count: nextBuild.count }, null, 2)}\n`,
    'utf8'
  );

  console.log(`\nBuild finalized: ${buildVersion}`);
  for (const a of artifacts) {
    console.log(`- ${a.fileName} (${a.sizeBytes} bytes) sha256=${a.sha256}`);
  }
}

function printUsage() {
  console.log(`Usage: node scripts/build-menai.mjs [options]
Options:
  --check-env               Inspect RAM, xwin SDK cache, target & downloads footprint
  --stage=setup-sdk         Download/extract slim x86_64 xwin SDK and prune dl/ & unused arches
  --stage=portable          Build frontend + portable Menai.exe + portable.zip
  --stage=nsis              Build NSIS setup.exe reusing compiled target
  --stage=manifest          Verify artifacts and update releaseManifest.json + build-meta.json
  --stage=prune-cache       Remove xwin/dl, unused SDK arches, .crate cache, stale repo target
  --stage=all               Run portable -> nsis -> manifest (default)
  --clean-target            Also wipe CARGO_TARGET_DIR after prune-cache or manifest
  --version=YYYYMMDD-N      Pin build version
  --notes="..."             Release notes string`);
}

function main() {
  if (process.argv.includes('--help') || process.argv.includes('-h')) {
    printUsage();
    return;
  }
  if (process.argv.includes('--check-env')) {
    runCheckEnvStage();
    return;
  }

  const stage =
    process.argv.includes('--finalize-only')
      ? 'manifest'
      : getArgValue('--stage=') || 'all';
  const validStages = new Set([
    'all',
    'setup-sdk',
    'portable',
    'nsis',
    'manifest',
    'prune-cache',
  ]);
  if (!validStages.has(stage)) {
    throw new Error(
      `Unsupported --stage="${stage}". Use setup-sdk|portable|nsis|manifest|prune-cache|all`
    );
  }

  const cleanTarget = process.argv.includes('--clean-target');

  if (stage === 'setup-sdk') {
    runSetupSdkStage();
    return;
  }
  if (stage === 'prune-cache') {
    runPruneCacheStage(cleanTarget);
    return;
  }

  const tauriConf = JSON.parse(fs.readFileSync(TAURI_CONF_PATH, 'utf8'));
  const semver = tauriConf.version ?? '0.1.0';
  const nextBuild = computeNextDailyBuildVersion();
  const { buildVersion } = nextBuild;
  let builtAt = new Date().toISOString();
  if ((stage === 'nsis' || stage === 'manifest') && fs.existsSync(BUILD_INFO_PATH)) {
    try {
      const existingInfo = JSON.parse(fs.readFileSync(BUILD_INFO_PATH, 'utf8'));
      if (existingInfo?.buildVersion === buildVersion && existingInfo?.builtAt) {
        builtAt = existingInfo.builtAt;
      }
    } catch {
      // keep current ISO timestamp
    }
  }
  const releaseNotes = readReleaseNotesFromArgsOrEnv();
  const githubRepo = getArgValue('--github-repo=') || '';

  if (!IS_WINDOWS_HOST && (stage === 'all' || stage === 'portable' || stage === 'nsis')) {
    checkXwinSdkReady();
  }

  if (stage === 'all' || stage === 'portable') {
    runPortableStage(buildVersion, builtAt);
  }
  if (stage === 'all' || stage === 'nsis') {
    runNsisStage(buildVersion);
  }
  if (stage === 'all' || stage === 'manifest') {
    runManifestStage(nextBuild, builtAt, releaseNotes, semver, tauriConf, githubRepo);
    if (cleanTarget) {
      runPruneCacheStage(true);
    }
  }
}

main();
