export type PreviewMediaType = 'image' | 'video' | 'audio';

export interface PreviewScannedMediaEntry {
  path: string;
  name: string;
  type: PreviewMediaType;
  size: number;
  lastModified: number;
  mimeType: string;
}

export interface PreviewFileStat {
  isFile: boolean;
  isDirectory: boolean;
  size: number;
}

export interface VirtualFileRecord {
  path: string;
  name: string;
  dirPath: string;
  size: number;
  lastModified: number;
  mimeType: string;
  file?: File;
  bytes?: Uint8Array;
  blobUrl?: string;
}

const IMAGE_EXTENSIONS = new Set([
  'jpg',
  'jpeg',
  'png',
  'gif',
  'webp',
  'bmp',
  'avif',
  'svg',
  'ico',
]);
const VIDEO_EXTENSIONS = new Set(['mp4', 'webm', 'mkv', 'ts']);
const AUDIO_EXTENSIONS = new Set(['mp3', 'wav', 'ogg', 'flac', 'm4a']);
const SUBTITLE_EXTENSIONS = ['srt', 'ass', 'ssa', 'vtt', 'smi', 'sami'];

const EXTENSION_MIME_MAP: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  gif: 'image/gif',
  webp: 'image/webp',
  bmp: 'image/bmp',
  avif: 'image/avif',
  svg: 'image/svg+xml',
  ico: 'image/x-icon',
  mp4: 'video/mp4',
  webm: 'video/webm',
  mkv: 'video/x-matroska',
  ts: 'video/mp2t',
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  ogg: 'audio/ogg',
  flac: 'audio/flac',
  m4a: 'audio/mp4',
};

export function normalizeVirtualPath(input: string): string {
  const forward = input.replace(/\\/g, '/').replace(/\/+/g, '/');
  if (forward.length > 1 && forward.endsWith('/')) {
    return forward.slice(0, -1);
  }
  return forward;
}

export function virtualBasename(input: string): string {
  const norm = normalizeVirtualPath(input);
  const idx = norm.lastIndexOf('/');
  return idx >= 0 ? norm.slice(idx + 1) : norm;
}

export function virtualDirname(input: string): string {
  const norm = normalizeVirtualPath(input);
  const idx = norm.lastIndexOf('/');
  if (idx < 0) return '';
  if (idx === 0) return '/';
  return norm.slice(0, idx);
}

export function virtualJoin(...parts: string[]): string {
  const filtered = parts
    .filter((p) => p.length > 0)
    .map((p, idx) => {
      const norm = p.replace(/\\/g, '/');
      if (idx === 0) return norm.replace(/\/+$/, '') || '/';
      return norm.replace(/^\/+|\/+$/g, '');
    })
    .filter((p) => p.length > 0);

  if (filtered.length === 0) return '';
  const joined = filtered.join('/').replace(/\/+/g, '/');
  return normalizeVirtualPath(joined);
}

export function getExtensionLower(fileName: string): string {
  const base = virtualBasename(fileName);
  const dot = base.lastIndexOf('.');
  return dot > 0 ? base.slice(dot + 1).toLowerCase() : '';
}

export function getBaseStem(fileName: string): string {
  const base = virtualBasename(fileName);
  const dot = base.lastIndexOf('.');
  return dot > 0 ? base.slice(0, dot) : base;
}

export function classifyPreviewMediaType(fileName: string): PreviewMediaType | null {
  const ext = getExtensionLower(fileName);
  if (IMAGE_EXTENSIONS.has(ext)) return 'image';
  if (VIDEO_EXTENSIONS.has(ext)) return 'video';
  if (AUDIO_EXTENSIONS.has(ext)) return 'audio';
  return null;
}

export function inferMimeType(fileName: string, explicitMime?: string): string {
  if (explicitMime && explicitMime.trim().length > 0) {
    return explicitMime;
  }
  const ext = getExtensionLower(fileName);
  return EXTENSION_MIME_MAP[ext] ?? 'application/octet-stream';
}

const naturalCollator = new Intl.Collator(undefined, {
  numeric: true,
  sensitivity: 'base',
});

export function compareNaturalNames(a: string, b: string): number {
  return naturalCollator.compare(a, b);
}

export class WebVirtualFileStore {
  private files = new Map<string, VirtualFileRecord>();
  private sessionCounter = 0;
  private cliArgs: string[] = [];

  setCliArgs(args: string[]): void {
    this.cliArgs = [...args];
  }

  getCliArgs(): string[] {
    return [...this.cliArgs];
  }

  nextSessionDir(label = 'session'): string {
    this.sessionCounter += 1;
    const safeLabel = label.replace(/[^a-zA-Z0-9._-]/g, '_') || 'session';
    return `/web-preview/${safeLabel}-${this.sessionCounter}`;
  }

  registerMemoryFile(
    rawPath: string,
    bytes: Uint8Array,
    mimeType?: string,
    lastModified = Date.now()
  ): VirtualFileRecord {
    const path = normalizeVirtualPath(rawPath);
    const existing = this.files.get(path);
    if (existing?.blobUrl && typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
      URL.revokeObjectURL(existing.blobUrl);
    }

    const name = virtualBasename(path);
    const record: VirtualFileRecord = {
      path,
      name,
      dirPath: virtualDirname(path),
      size: bytes.byteLength,
      lastModified,
      mimeType: inferMimeType(name, mimeType),
      bytes,
    };
    this.files.set(path, record);
    return record;
  }

  registerBrowserFiles(
    fileList: File[],
    options?: {
      dirPath?: string;
      preserveRelativePaths?: boolean;
    }
  ): { rootDir: string; mediaPaths: string[]; allPaths: string[] } {
    const rootDir = normalizeVirtualPath(options?.dirPath ?? this.nextSessionDir('opened'));
    const allPaths: string[] = [];
    const mediaPaths: string[] = [];

    for (const file of fileList) {
      const rel = options?.preserveRelativePaths && file.webkitRelativePath
        ? file.webkitRelativePath.replace(/\\/g, '/').replace(/^\/+/, '')
        : file.name;
      const targetPath = virtualJoin(rootDir, rel);
      const existing = this.files.get(targetPath);
      if (existing?.blobUrl && typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
        URL.revokeObjectURL(existing.blobUrl);
      }

      const name = virtualBasename(targetPath);
      const record: VirtualFileRecord = {
        path: targetPath,
        name,
        dirPath: virtualDirname(targetPath),
        size: file.size,
        lastModified: file.lastModified || Date.now(),
        mimeType: inferMimeType(name, file.type),
        file,
      };
      this.files.set(targetPath, record);
      allPaths.push(targetPath);
      if (classifyPreviewMediaType(name) !== null) {
        mediaPaths.push(targetPath);
      }
    }

    return { rootDir, mediaPaths, allPaths };
  }

  getRecord(rawPath: string): VirtualFileRecord | null {
    return this.files.get(normalizeVirtualPath(rawPath)) ?? null;
  }

  hasFile(rawPath: string): boolean {
    return this.files.has(normalizeVirtualPath(rawPath));
  }

  hasDirectory(rawPath: string): boolean {
    const norm = normalizeVirtualPath(rawPath);
    if (!norm) return false;
    const prefix = norm === '/' ? '/' : `${norm}/`;
    for (const key of this.files.keys()) {
      if (key.startsWith(prefix)) return true;
    }
    return false;
  }

  stat(rawPath: string): PreviewFileStat {
    const record = this.getRecord(rawPath);
    if (record) {
      return { isFile: true, isDirectory: false, size: record.size };
    }
    if (this.hasDirectory(rawPath)) {
      return { isFile: false, isDirectory: true, size: 0 };
    }
    throw new Error(`Virtual path not found: ${rawPath}`);
  }

  inspectMediaFile(rawPath: string): PreviewScannedMediaEntry | null {
    const record = this.getRecord(rawPath);
    if (!record) return null;
    const mediaType = classifyPreviewMediaType(record.name);
    if (!mediaType) return null;
    return {
      path: record.path,
      name: record.name,
      type: mediaType,
      size: record.size,
      lastModified: Math.floor(record.lastModified / 1000),
      mimeType: record.mimeType,
    };
  }

  scanMediaDirectory(dirPath: string, activeFilePath?: string | null): PreviewScannedMediaEntry[] {
    const normDir = normalizeVirtualPath(dirPath);
    const activeNorm = activeFilePath ? normalizeVirtualPath(activeFilePath) : null;
    const entries: PreviewScannedMediaEntry[] = [];

    for (const record of this.files.values()) {
      if (record.dirPath !== normDir) continue;
      const mediaType = classifyPreviewMediaType(record.name);
      if (!mediaType) continue;
      entries.push({
        path: record.path,
        name: record.name,
        type: mediaType,
        size: record.size,
        lastModified: Math.floor(record.lastModified / 1000),
        mimeType: record.mimeType,
      });
    }

    if (activeNorm && !entries.some((entry) => entry.path === activeNorm)) {
      const inspected = this.inspectMediaFile(activeNorm);
      if (inspected) {
        entries.push(inspected);
      }
    }

    entries.sort((a, b) => compareNaturalNames(a.name, b.name));
    return entries;
  }

  findCompanionSubtitle(videoPath: string): string | null {
    const norm = normalizeVirtualPath(videoPath);
    const dir = virtualDirname(norm);
    const stem = getBaseStem(norm).toLowerCase();
    for (const ext of SUBTITLE_EXTENSIONS) {
      for (const record of this.files.values()) {
        if (record.dirPath !== dir) continue;
        if (getBaseStem(record.name).toLowerCase() === stem && getExtensionLower(record.name) === ext) {
          return record.path;
        }
      }
    }
    return null;
  }

  findCompanionLyrics(audioPath: string): string | null {
    const norm = normalizeVirtualPath(audioPath);
    const dir = virtualDirname(norm);
    const stem = getBaseStem(norm).toLowerCase();
    for (const record of this.files.values()) {
      if (record.dirPath !== dir) continue;
      if (getBaseStem(record.name).toLowerCase() === stem && getExtensionLower(record.name) === 'lrc') {
        return record.path;
      }
    }
    return null;
  }

  renameFile(rawOldPath: string, rawNewPath: string): boolean {
    const oldPath = normalizeVirtualPath(rawOldPath);
    const newPath = normalizeVirtualPath(rawNewPath);
    const record = this.files.get(oldPath);
    if (!record) return false;
    const nextName = virtualBasename(newPath);
    const nextRecord: VirtualFileRecord = {
      ...record,
      path: newPath,
      name: nextName,
      dirPath: virtualDirname(newPath),
      mimeType: inferMimeType(nextName, record.mimeType),
    };
    this.files.delete(oldPath);
    this.files.set(newPath, nextRecord);
    return true;
  }

  deleteFile(rawPath: string): boolean {
    const path = normalizeVirtualPath(rawPath);
    const record = this.files.get(path);
    if (!record) return false;
    if (record.blobUrl && typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
      URL.revokeObjectURL(record.blobUrl);
    }
    this.files.delete(path);
    return true;
  }

  async readBytes(rawPath: string): Promise<Uint8Array> {
    const record = this.getRecord(rawPath);
    if (!record) {
      throw new Error(`Virtual file not found: ${rawPath}`);
    }
    if (record.bytes) {
      return record.bytes;
    }
    if (record.file) {
      const buffer = await record.file.arrayBuffer();
      return new Uint8Array(buffer);
    }
    return new Uint8Array(0);
  }

  getBlobUrl(rawPath: string): string {
    const path = normalizeVirtualPath(rawPath);
    const record = this.files.get(path);
    if (!record) return '';
    if (record.blobUrl) return record.blobUrl;

    if (typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') {
      return '';
    }

    const blob = record.file
      ? record.file
      : new Blob([record.bytes ? new Uint8Array(record.bytes) : new Uint8Array(0)], {
          type: record.mimeType,
        });
    const url = URL.createObjectURL(blob);
    record.blobUrl = url;
    return url;
  }

  clearAll(): void {
    if (typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
      for (const record of this.files.values()) {
        if (record.blobUrl) {
          URL.revokeObjectURL(record.blobUrl);
        }
      }
    }
    this.files.clear();
    this.cliArgs = [];
  }
}

export const webVfs = new WebVirtualFileStore();
