import { invoke, convertFileSrc } from '@tauri-apps/api/core';
import { exists, rename, remove } from '@tauri-apps/plugin-fs';
import { basename, dirname, join } from '@tauri-apps/api/path';
import { buildCoverArtStreamUrl } from './metadataLoader';

export interface TauriMediaFile {
  path: string;
  name: string;
  type: 'image' | 'video' | 'audio';
  src: string;
  size: number;
  lastModified?: number;
  mimeType?: string;
  isRemote?: boolean;
}

interface ScannedMediaEntry {
  path: string;
  name: string;
  type: 'image' | 'video' | 'audio';
  size: number;
  lastModified: number;
  mimeType: string;
  isRemote?: boolean;
}

export interface MediaAccessProbeResult {
  reachable: boolean;
  isRemote: boolean;
  timedOut: boolean;
  reason?: string | null;
}

export interface RenameTarget {
  path: string;
  name: string;
}

export interface RustAudioMetadata {
  common: {
    title?: string;
    artist?: string;
    album?: string;
    year?: number;
    genre?: string[];
  };
  format: {
    container?: string;
    codec?: string;
    bitrate?: number;
    sampleRate?: number;
    channels?: number;
    duration?: number;
  };
  lyrics?: string | null;
}

export interface RustMediaMetadata {
  audio: RustAudioMetadata | null;
  image: Record<string, string> | null;
  coverArtDataUrl: string | null;
}

const SUPPORTED_EXTENSIONS = {
  image: ['jpg', 'jpeg', 'png', 'gif', 'webp', 'bmp', 'avif', 'svg', 'ico'],
  video: ['mp4', 'webm', 'mkv', 'ts'],
  audio: ['mp3', 'wav', 'ogg', 'flac', 'm4a']
};

export const getMediaType = (fileName: string): 'image' | 'video' | 'audio' | null => {
  const ext = fileName.split('.').pop()?.toLowerCase() || '';
  if (SUPPORTED_EXTENSIONS.image.includes(ext)) return 'image';
  if (SUPPORTED_EXTENSIONS.video.includes(ext)) return 'video';
  if (SUPPORTED_EXTENSIONS.audio.includes(ext)) return 'audio';
  return null;
};

let cachedMediaStreamBasePromise: Promise<string> | null = null;

const isTauriDesktopRuntime = (): boolean =>
  typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

const getMediaStreamBaseUrl = async (): Promise<string> => {
  if (!isTauriDesktopRuntime()) return '';
  if (!cachedMediaStreamBasePromise) {
    cachedMediaStreamBasePromise = invoke<string>('get_media_stream_base_url').catch(() => {
      cachedMediaStreamBasePromise = null;
      return '';
    });
  }
  return cachedMediaStreamBasePromise;
};

export const getCoverArtStreamUrl = async (
  filePath: string,
  cacheKey?: string
): Promise<string> => {
  const base = await getMediaStreamBaseUrl();
  return buildCoverArtStreamUrl(base, filePath, cacheKey);
};

const toTauriMediaFile = async (entry: ScannedMediaEntry): Promise<TauriMediaFile> => {
  const streamBase = await getMediaStreamBaseUrl();
  const src = streamBase
    ? `${streamBase}&path=${encodeURIComponent(entry.path)}`
    : convertFileSrc(entry.path);
  return {
    path: entry.path,
    name: entry.name,
    type: entry.type,
    src,
    size: entry.size,
    lastModified: entry.lastModified,
    mimeType: entry.mimeType,
    isRemote: Boolean(entry.isRemote),
  };
};

export const probeMediaAccess = async (filePath: string): Promise<MediaAccessProbeResult> => {
  try {
    return await invoke<MediaAccessProbeResult>('probe_media_access', { path: filePath });
  } catch (error) {
    return {
      reachable: false,
      isRemote: false,
      timedOut: false,
      reason: typeof error === 'string' ? error : error instanceof Error ? error.message : String(error),
    };
  }
};

export const inspectMediaFile = async (filePath: string): Promise<TauriMediaFile | null> => {
  try {
    const entry = await invoke<ScannedMediaEntry | null>('inspect_media_file', { path: filePath });
    return entry ? await toTauriMediaFile(entry) : null;
  } catch (error) {
    console.error('Error inspecting media file:', error);
    return null;
  }
};

export const scanDirectory = async (
  directoryPath: string,
  activeFilePath?: string
): Promise<TauriMediaFile[]> => {
  try {
    const entries = await invoke<ScannedMediaEntry[]>('scan_media_directory', {
      dirPath: directoryPath,
      activeFilePath: activeFilePath ?? null,
    });
    return await Promise.all(entries.map(toTauriMediaFile));
  } catch (error) {
    console.error('Error scanning directory:', error);
    return [];
  }
};

export const scanFolder = async (filePath: string): Promise<TauriMediaFile[]> => {
  try {
    const dir = await dirname(filePath);
    return await scanDirectory(dir, filePath);
  } catch (error) {
    console.error('Error scanning folder from file path:', error);
    return [];
  }
};

const splitFileName = (fileName: string): { baseName: string; extension: string } => {
  const dotIndex = fileName.lastIndexOf('.');
  if (dotIndex <= 0) {
    return { baseName: fileName, extension: '' };
  }

  return {
    baseName: fileName.slice(0, dotIndex),
    extension: fileName.slice(dotIndex)
  };
};

export const getAvailableRenameTarget = async (
  currentPath: string,
  currentName: string,
  requestedBaseName: string
): Promise<RenameTarget> => {
  const dir = await dirname(currentPath);
  const { extension } = splitFileName(currentName);
  const normalizedCurrentPath = currentPath.toLowerCase();

  for (let index = 0; index < 1000; index += 1) {
    const nextName = `${requestedBaseName}${index === 0 ? '' : ` (${index})`}${extension}`;
    const nextPath = await join(dir, nextName);

    if (nextPath.toLowerCase() === normalizedCurrentPath) {
      return { path: nextPath, name: nextName };
    }

    const isTaken = await exists(nextPath).catch(() => true);
    if (!isTaken) {
      return { path: nextPath, name: nextName };
    }
  }

  throw new Error('Unable to find an available file name');
};

export const renameMediaFile = async (oldPath: string, newPath: string): Promise<boolean> => {
  try {
    await rename(oldPath, newPath);
    return true;
  } catch (error) {
    console.error('Error renaming file:', error);
    return false;
  }
};

export const resolveDroppedMediaPath = async (path: string): Promise<{ files: TauriMediaFile[]; index: number }> => {
  try {
    const kind = await invoke<'dir' | 'file' | 'none'>('inspect_dropped_path', { path });
    if (kind === 'none') {
      return { files: [], index: 0 };
    }

    if (kind === 'dir') {
      return { files: await scanDirectory(path), index: 0 };
    }

    if (kind !== 'file') {
      return { files: [], index: 0 };
    }

    const files = await scanFolder(path);
    const name = await basename(path);
    const normalizedPath = path.toLowerCase();
    const index = files.findIndex(
      (file) => file.path.toLowerCase() === normalizedPath || file.name === name
    );
    return { files, index: index >= 0 ? index : 0 };
  } catch (error) {
    console.error('Error resolving dropped media path:', error);
    return { files: [], index: 0 };
  }
};

export const deleteFile = async (path: string): Promise<boolean> => {
  try {
    await remove(path);
    return true;
  } catch (error) {
    console.error('Error deleting file:', error);
    return false;
  }
};

export const moveToTrash = async (path: string): Promise<boolean> => {
  try {
    await invoke('move_to_trash', { path });
    return true;
  } catch (error) {
    console.error('Error moving file to trash:', error);
    return false;
  }
};

export interface DeleteFileResult {
  status: 'trashed' | 'deleted_permanently' | 'needs_permanent_confirm';
  message?: string | null;
  isRemoteOrWebdav: boolean;
}

export const deleteMediaFile = async (
  path: string,
  permanent = false
): Promise<{ ok: true; result: DeleteFileResult } | { ok: false; error: string }> => {
  try {
    const result = await invoke<DeleteFileResult>('delete_media_file', { path, permanent });
    return { ok: true, result };
  } catch (error) {
    console.error('Error deleting media file:', error);
    return {
      ok: false,
      error: typeof error === 'string' ? error : error instanceof Error ? error.message : String(error),
    };
  }
};

export const revealInExplorer = async (
  path: string
): Promise<{ ok: boolean; error?: string }> => {
  try {
    await invoke('reveal_in_explorer', { path });
    return { ok: true };
  } catch (error) {
    console.error('Error revealing file in explorer:', error);
    return {
      ok: false,
      error: typeof error === 'string' ? error : error instanceof Error ? error.message : String(error),
    };
  }
};

export const copyFileToClipboard = async (path: string, imageData?: number[]): Promise<boolean> => {
  try {
    await invoke('copy_multi_format', { path, imageData });
    return true;
  } catch (error) {
    console.error('Error copying file to clipboard:', error);
    return false;
  }
};

export const copyTextOnly = async (text: string): Promise<boolean> => {
  try {
    await invoke('copy_text_only', { text });
    return true;
  } catch (error) {
    console.error('Error copying text to clipboard:', error);
    return false;
  }
};

export const copyImagePixelsOnly = async (imageData: Uint8Array | number[]): Promise<boolean> => {
  try {
    const payload = Array.isArray(imageData) ? imageData : Array.from(imageData);
    await invoke('copy_image_pixels_only', { imageData: payload });
    return true;
  } catch (error) {
    console.error('Error copying image pixels to clipboard:', error);
    return false;
  }
};

export const saveImageOrientation = async (
  path: string,
  rotationDeg: number,
  flipH: boolean,
  flipV: boolean
): Promise<{ ok: boolean; error?: string }> => {
  try {
    await invoke('save_image_orientation', { path, rotationDeg, flipH, flipV });
    return { ok: true };
  } catch (error) {
    return { ok: false, error: typeof error === 'string' ? error : String(error) };
  }
};

export const findCompanionSubtitle = async (videoPath: string): Promise<string | null> => {
  try {
    return await invoke<string | null>('find_companion_subtitle', { videoPath });
  } catch (error) {
    console.error('Error finding companion subtitle:', error);
    return null;
  }
};

export const findCompanionLyrics = async (audioPath: string): Promise<string | null> => {
  try {
    return await invoke<string | null>('find_companion_lyrics', { audioPath });
  } catch (error) {
    console.error('Error finding companion lyrics:', error);
    return null;
  }
};

export const readBinaryFileBytes = async (path: string): Promise<Uint8Array | null> => {
  try {
    const bytes = await invoke<number[]>('read_binary_file_bytes', { path });
    return new Uint8Array(bytes);
  } catch (error) {
    console.error('Error reading binary file:', error);
    return null;
  }
};

export const writeBinaryFileBytes = async (path: string, data: Uint8Array): Promise<boolean> => {
  try {
    await invoke('write_binary_file_bytes', { path, data: Array.from(data) });
    return true;
  } catch (error) {
    console.error('Error writing binary file:', error);
    return false;
  }
};

export const setDisplaySleepPrevented = async (display: boolean, system: boolean): Promise<void> => {
  try {
    await invoke('set_display_sleep_prevented', { display, system });
  } catch (error) {
    console.error('Error updating sleep prevention state:', error);
  }
};

export const readMediaMetadata = async (
  path: string,
  mediaType: TauriMediaFile['type'],
  options?: { includeCover?: boolean }
): Promise<RustMediaMetadata> => {
  return await invoke<RustMediaMetadata>('read_media_metadata', {
    path,
    mediaType,
    includeCover: options?.includeCover ?? false,
  });
};

export const getCliArgs = async (): Promise<string[]> => {
  try {
    return await invoke<string[]>('get_args');
  } catch (error) {
    console.error('Error getting CLI args:', error);
    return [];
  }
};
