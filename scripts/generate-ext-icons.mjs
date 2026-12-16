import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const ROOT_DIR = path.resolve(import.meta.dirname, '..');
const BASE_SVG_PATH = path.join(ROOT_DIR, 'menai-app', 'icon-draft', 'icon.svg');
const EXT_ICONS_DIR = path.join(ROOT_DIR, 'menai-app', 'src-tauri', 'icons', 'ext');
const TMP_DIR = path.join('/tmp', 'menai-ext-icons');

export const EXT_BADGE_SPECS = [
  // Image extensions (cerulean sky blue)
  { ext: 'jpg', label: 'JPG', category: 'image', bgTop: '#0EA5E9', bgBottom: '#0369A1' },
  { ext: 'jpeg', label: 'JPEG', category: 'image', bgTop: '#0EA5E9', bgBottom: '#0369A1' },
  { ext: 'png', label: 'PNG', category: 'image', bgTop: '#0EA5E9', bgBottom: '#0369A1' },
  { ext: 'gif', label: 'GIF', category: 'image', bgTop: '#0EA5E9', bgBottom: '#0369A1' },
  { ext: 'webp', label: 'WEBP', category: 'image', bgTop: '#0EA5E9', bgBottom: '#0369A1' },
  { ext: 'bmp', label: 'BMP', category: 'image', bgTop: '#0EA5E9', bgBottom: '#0369A1' },
  { ext: 'avif', label: 'AVIF', category: 'image', bgTop: '#0EA5E9', bgBottom: '#0369A1' },
  { ext: 'svg', label: 'SVG', category: 'image', bgTop: '#0EA5E9', bgBottom: '#0369A1' },
  { ext: 'ico', label: 'ICO', category: 'image', bgTop: '#0EA5E9', bgBottom: '#0369A1' },
  // Video extensions (cobalt indigo)
  { ext: 'mp4', label: 'MP4', category: 'video', bgTop: '#3B82F6', bgBottom: '#1D4ED8' },
  { ext: 'webm', label: 'WEBM', category: 'video', bgTop: '#3B82F6', bgBottom: '#1D4ED8' },
  { ext: 'mkv', label: 'MKV', category: 'video', bgTop: '#3B82F6', bgBottom: '#1D4ED8' },
  { ext: 'ts', label: 'TS', category: 'video', bgTop: '#3B82F6', bgBottom: '#1D4ED8' },
  // Audio extensions (deep teal)
  { ext: 'mp3', label: 'MP3', category: 'audio', bgTop: '#14B8A6', bgBottom: '#0F766E' },
  { ext: 'wav', label: 'WAV', category: 'audio', bgTop: '#14B8A6', bgBottom: '#0F766E' },
  { ext: 'ogg', label: 'OGG', category: 'audio', bgTop: '#14B8A6', bgBottom: '#0F766E' },
  { ext: 'flac', label: 'FLAC', category: 'audio', bgTop: '#14B8A6', bgBottom: '#0F766E' },
  { ext: 'm4a', label: 'M4A', category: 'audio', bgTop: '#14B8A6', bgBottom: '#0F766E' },
];

export function buildBadgedSvg(baseSvg, spec) {
  const charCount = spec.label.length;
  const badgeWidth = charCount <= 2 ? 420 : charCount === 3 ? 530 : 620;
  const badgeHeight = 284;
  const badgeRight = 992;
  const badgeBottom = 992;
  const badgeX = badgeRight - badgeWidth;
  const badgeY = badgeBottom - badgeHeight;
  const textX = badgeX + badgeWidth / 2;
  const textY = badgeY + badgeHeight / 2 + 2;
  const fontSize = charCount <= 2 ? 176 : charCount === 3 ? 166 : 146;

  const badgeLayer = `
  <defs>
    <linearGradient id="badgeGrad_${spec.ext}" x1="${badgeX}" y1="${badgeY}" x2="${badgeX}" y2="${badgeBottom}" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="${spec.bgTop}"/>
      <stop offset="100%" stop-color="${spec.bgBottom}"/>
    </linearGradient>
  </defs>
  <rect
    x="${badgeX}"
    y="${badgeY}"
    width="${badgeWidth}"
    height="${badgeHeight}"
    rx="76"
    fill="url(#badgeGrad_${spec.ext})"
    stroke="#0A0C10"
    stroke-width="24"
  />
  <rect
    x="${badgeX + 12}"
    y="${badgeY + 12}"
    width="${badgeWidth - 24}"
    height="${badgeHeight - 24}"
    rx="64"
    fill="none"
    stroke="#FFFFFF"
    stroke-opacity="0.22"
    stroke-width="4"
  />
  <text
    x="${textX}"
    y="${textY}"
    text-anchor="middle"
    dominant-baseline="central"
    fill="#FFFFFF"
    font-family="'Noto Sans', 'Liberation Sans', sans-serif"
    font-weight="800"
    font-size="${fontSize}"
    letter-spacing="-2"
  >${spec.label}</text>
`;

  return baseSvg.replace('</svg>', `${badgeLayer}\n</svg>`);
}

function main() {
  const baseSvg = fs.readFileSync(BASE_SVG_PATH, 'utf8');
  fs.mkdirSync(EXT_ICONS_DIR, { recursive: true });
  fs.mkdirSync(TMP_DIR, { recursive: true });

  const renderPlan = [];
  for (const spec of EXT_BADGE_SPECS) {
    const svgContent = buildBadgedSvg(baseSvg, spec);
    const pngPath = path.join(TMP_DIR, `${spec.ext}.png`);
    const icoPath = path.join(EXT_ICONS_DIR, `${spec.ext}.ico`);
    const b64 = Buffer.from(svgContent, 'utf8').toString('base64');
    renderPlan.push({ ext: spec.ext, pngPath, icoPath, b64 });
  }

  const planPath = path.join(TMP_DIR, 'plan.json');
  fs.writeFileSync(planPath, JSON.stringify(renderPlan), 'utf8');

  // Render all 18 SVGs cleanly in a single headless Chromium session
  const runCode = `async (page) => {
    const plan = ${JSON.stringify(renderPlan.map(({ ext, pngPath, b64 }) => ({ ext, pngPath, b64 })))};
    for (const item of plan) {
      await page.setContent('<!doctype html><html><body style="margin:0;padding:0;background:transparent;overflow:hidden;"><img src="data:image/svg+xml;base64,' + item.b64 + '" style="width:512px;height:512px;display:block;"/></body></html>');
      await page.waitForTimeout(40);
      await page.screenshot({ path: item.pngPath, omitBackground: true });
    }
  }`;

  execFileSync('playwright-cli', ['open', '--browser=chromium', 'about:blank'], {
    cwd: ROOT_DIR,
    stdio: 'inherit',
  });
  try {
    execFileSync('playwright-cli', ['resize', '512', '512'], {
      cwd: ROOT_DIR,
      stdio: 'inherit',
    });
    execFileSync('playwright-cli', ['run-code', runCode], {
      cwd: ROOT_DIR,
      stdio: 'inherit',
    });
  } finally {
    try {
      execFileSync('playwright-cli', ['close'], { cwd: ROOT_DIR, stdio: 'ignore' });
    } catch {
      // ignore close errors
    }
  }

  for (const item of renderPlan) {
    execFileSync(
      'convert',
      [item.pngPath, '-define', 'icon:auto-resize=256,64,48,32,24,16', item.icoPath],
      { cwd: ROOT_DIR, stdio: 'inherit' }
    );
  }

  console.log(`Generated ${renderPlan.length} extension icons in ${EXT_ICONS_DIR}`);
}

main();
