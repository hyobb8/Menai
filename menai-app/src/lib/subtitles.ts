export interface SubtitleCue {
  id: number;
  startMs: number;
  endMs: number;
  text: string;
}

const SUBTITLE_EXTENSIONS = new Set(['srt', 'ass', 'ssa', 'vtt', 'smi', 'sami']);

export function getFileExtension(fileNameOrPath: string): string {
  const clean = fileNameOrPath.split(/[?#]/)[0] ?? '';
  const dot = clean.lastIndexOf('.');
  if (dot < 0) return '';
  return clean.slice(dot + 1).toLowerCase();
}

export function isSubtitleFilePath(fileNameOrPath: string): boolean {
  return SUBTITLE_EXTENSIONS.has(getFileExtension(fileNameOrPath));
}

export function decodeSubtitleBytes(bytes: Uint8Array): string {
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
    return new TextDecoder('utf-16le').decode(bytes.subarray(2));
  }
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    return new TextDecoder('utf-16be').decode(bytes.subarray(2));
  }
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    return new TextDecoder('utf-8').decode(bytes.subarray(3));
  }

  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    try {
      return new TextDecoder('euc-kr').decode(bytes);
    } catch {
      return new TextDecoder('utf-8').decode(bytes);
    }
  }
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&nbsp;/gi, ' ')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'");
}

function cleanCueText(raw: string): string {
  const normalizedBreaks = raw
    .replace(/\r\n?/g, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/\\N|\\n/g, '\n')
    .replace(/\\h/g, ' ');
  const withoutTags = normalizedBreaks
    .replace(/\{[^}]*\}/g, '')
    .replace(/<[^>]+>/g, '');
  const decoded = decodeHtmlEntities(withoutTags);
  return decoded
    .split('\n')
    .map((line) => line.replace(/[ \t]+/g, ' ').trim())
    .filter((line, idx, arr) => line.length > 0 || (idx > 0 && idx < arr.length - 1))
    .join('\n')
    .trim();
}

function parseTimestampToMs(raw: string): number | null {
  const trimmed = raw.trim().replace(',', '.');
  const parts = trimmed.split(':');
  if (parts.length < 2 || parts.length > 3) return null;

  let hours = 0;
  let minutes = 0;
  let seconds = 0;

  if (parts.length === 3) {
    hours = Number(parts[0]);
    minutes = Number(parts[1]);
    seconds = Number(parts[2]);
  } else {
    minutes = Number(parts[0]);
    seconds = Number(parts[1]);
  }

  if (!Number.isFinite(hours) || !Number.isFinite(minutes) || !Number.isFinite(seconds)) {
    return null;
  }
  return Math.max(0, Math.round((hours * 3600 + minutes * 60 + seconds) * 1000));
}

function parseSrtOrVtt(content: string): SubtitleCue[] {
  const normalized = content.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const blocks = normalized.split(/\n{2,}/);
  const cues: SubtitleCue[] = [];
  let nextId = 1;

  for (const block of blocks) {
    const lines = block
      .split('\n')
      .map((l) => l.trimEnd())
      .filter((l) => l.trim().length > 0);
    if (lines.length === 0) continue;

    if (
      lines[0].startsWith('WEBVTT') ||
      lines[0].startsWith('NOTE') ||
      lines[0].startsWith('STYLE') ||
      lines[0].startsWith('REGION')
    ) {
      continue;
    }

    const timingIdx = lines.findIndex((line) => line.includes('-->'));
    if (timingIdx < 0) continue;

    const timingLine = lines[timingIdx];
    const arrowParts = timingLine.split('-->');
    if (arrowParts.length < 2) continue;

    const startMs = parseTimestampToMs(arrowParts[0]);
    const endToken = arrowParts[1].trim().split(/\s+/)[0] ?? '';
    const endMs = parseTimestampToMs(endToken);
    if (startMs === null || endMs === null || endMs <= startMs) continue;

    const body = cleanCueText(lines.slice(timingIdx + 1).join('\n'));
    if (!body) continue;

    cues.push({
      id: nextId++,
      startMs,
      endMs,
      text: body,
    });
  }

  return cues.sort((a, b) => a.startMs - b.startMs);
}

function parseAssOrSsa(content: string): SubtitleCue[] {
  const lines = content.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split('\n');
  let inEvents = false;
  let formatFields: string[] = [];
  const cues: SubtitleCue[] = [];
  let nextId = 1;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith(';')) continue;
    if (line.startsWith('[') && line.endsWith(']')) {
      inEvents = line.toLowerCase() === '[events]';
      continue;
    }
    if (!inEvents) continue;

    if (line.toLowerCase().startsWith('format:')) {
      formatFields = line
        .slice('format:'.length)
        .split(',')
        .map((f) => f.trim().toLowerCase());
      continue;
    }

    if (line.toLowerCase().startsWith('dialogue:')) {
      const payload = line.slice('dialogue:'.length).trimStart();
      const fields = formatFields.length > 0
        ? formatFields
        : ['layer', 'start', 'end', 'style', 'name', 'marginl', 'marginr', 'marginv', 'effect', 'text'];

      const values: string[] = [];
      let cursor = 0;
      for (let i = 0; i < fields.length - 1; i += 1) {
        const comma = payload.indexOf(',', cursor);
        if (comma < 0) break;
        values.push(payload.slice(cursor, comma).trim());
        cursor = comma + 1;
      }
      values.push(payload.slice(cursor));

      const startIdx = fields.indexOf('start');
      const endIdx = fields.indexOf('end');
      const textIdx = fields.indexOf('text');
      if (startIdx < 0 || endIdx < 0 || textIdx < 0) continue;

      const startMs = parseTimestampToMs(values[startIdx] ?? '');
      const endMs = parseTimestampToMs(values[endIdx] ?? '');
      if (startMs === null || endMs === null || endMs <= startMs) continue;

      const text = cleanCueText(values[textIdx] ?? '');
      if (!text) continue;

      cues.push({
        id: nextId++,
        startMs,
        endMs,
        text,
      });
    }
  }

  return cues.sort((a, b) => a.startMs - b.startMs);
}

function parseSmi(content: string): SubtitleCue[] {
  const cleaned = content
    .replace(/^\uFEFF/, '')
    .replace(/\r\n?/g, '\n')
    .replace(/<!--[\s\S]*?-->/g, '');

  const syncRegex = /<sync\b[^>]*\bstart\s*=\s*['"]?(\d+)['"]?[^>]*>/gi;
  const markers: { startMs: number; index: number; headerEnd: number }[] = [];
  let match: RegExpExecArray | null;
  while ((match = syncRegex.exec(cleaned)) !== null) {
    const startMs = Number(match[1]);
    if (Number.isFinite(startMs)) {
      markers.push({
        startMs,
        index: match.index,
        headerEnd: match.index + match[0].length,
      });
    }
  }

  const cues: SubtitleCue[] = [];
  let nextId = 1;

  for (let i = 0; i < markers.length; i += 1) {
    const curr = markers[i];
    const next = markers[i + 1];
    const endPos = next ? next.index : cleaned.indexOf('</body', curr.headerEnd);
    const sliceEnd = endPos >= 0 ? endPos : cleaned.length;
    const rawSegment = cleaned.slice(curr.headerEnd, sliceEnd);
    const text = cleanCueText(rawSegment);
    if (!text) continue;

    const endMs = next ? Math.max(curr.startMs + 250, next.startMs) : curr.startMs + 4000;
    cues.push({
      id: nextId++,
      startMs: curr.startMs,
      endMs,
      text,
    });
  }

  return cues;
}

export function parseSubtitleContent(content: string, fileName: string): SubtitleCue[] {
  const ext = getFileExtension(fileName);
  if (ext === 'ass' || ext === 'ssa') {
    return parseAssOrSsa(content);
  }
  if (ext === 'smi' || ext === 'sami') {
    return parseSmi(content);
  }
  if (ext === 'srt' || ext === 'vtt') {
    return parseSrtOrVtt(content);
  }
  // Auto-detect fallback
  if (/<sync\b/i.test(content)) return parseSmi(content);
  if (/\[events\]/i.test(content)) return parseAssOrSsa(content);
  return parseSrtOrVtt(content);
}

export function findActiveCues(
  cues: SubtitleCue[],
  currentTimeSec: number,
  syncOffsetSec: number
): SubtitleCue[] {
  if (cues.length === 0 || !Number.isFinite(currentTimeSec)) return [];
  // Positive syncOffsetSec delays subtitles (shown later in video)
  const targetMs = (currentTimeSec - syncOffsetSec) * 1000;
  return cues.filter((cue) => targetMs >= cue.startMs && targetMs <= cue.endMs);
}
