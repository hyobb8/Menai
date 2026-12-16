export interface LyricLine {
  timeSec: number | null;
  text: string;
}

export interface ParsedLyrics {
  isSynced: boolean;
  offsetMs: number;
  lines: LyricLine[];
}

export function isLyricsFilePath(fileNameOrPath: string): boolean {
  const clean = fileNameOrPath.split(/[?#]/)[0] ?? '';
  return clean.toLowerCase().endsWith('.lrc');
}

export function parseLrcContent(rawText: string): ParsedLyrics {
  const normalized = rawText.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const rawLines = normalized.split('\n');
  const timeTagRegex = /\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?\]/g;
  const metaTagRegex = /^\[([a-zA-Z]+):(.*)\]$/;

  let offsetMs = 0;
  const syncedLines: LyricLine[] = [];
  const plainLines: string[] = [];

  for (const rawLine of rawLines) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;

    timeTagRegex.lastIndex = 0;
    const matches = [...trimmed.matchAll(timeTagRegex)];
    if (matches.length > 0) {
      const strippedText = trimmed.replace(timeTagRegex, '').trim();
      for (const m of matches) {
        const mins = Number(m[1]);
        const secs = Number(m[2]);
        const fracRaw = m[3];
        let fracSec = 0;
        if (fracRaw) {
          fracSec = fracRaw.length === 3 ? Number(fracRaw) / 1000 : Number(fracRaw) / 100;
        }
        const timeSec = Math.max(0, mins * 60 + secs + fracSec);
        syncedLines.push({
          timeSec,
          text: strippedText || '♪',
        });
      }
      continue;
    }

    const metaMatch = trimmed.match(metaTagRegex);
    if (metaMatch) {
      const tag = metaMatch[1].toLowerCase();
      if (tag === 'offset') {
        const parsedOffset = Number(metaMatch[2].trim());
        if (Number.isFinite(parsedOffset)) {
          offsetMs = parsedOffset;
        }
      }
      continue;
    }

    plainLines.push(trimmed);
  }

  if (syncedLines.length > 0) {
    syncedLines.sort((a, b) => (a.timeSec ?? 0) - (b.timeSec ?? 0));
    return {
      isSynced: true,
      offsetMs,
      lines: syncedLines,
    };
  }

  return {
    isSynced: false,
    offsetMs: 0,
    lines: plainLines.map((text) => ({ timeSec: null, text })),
  };
}

export function findActiveLrcLineIndex(
  lines: LyricLine[],
  currentTimeSec: number,
  offsetMs = 0
): number {
  if (lines.length === 0 || !Number.isFinite(currentTimeSec)) return -1;
  const targetSec = currentTimeSec + offsetMs / 1000;
  let active = -1;
  for (let i = 0; i < lines.length; i += 1) {
    const t = lines[i].timeSec;
    if (t === null) continue;
    if (t <= targetSec + 0.05) {
      active = i;
    } else {
      break;
    }
  }
  return active;
}
