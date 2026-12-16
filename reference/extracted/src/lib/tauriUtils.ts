import { invoke } from '@tauri-apps/api/core';
import { exists, readDir, remove, rename, stat } from '@tauri-apps/plugin-fs';

import { basename, dirname, join } from '@tauri-apps/api/path';
import { convertFileSrc } from '@tauri-apps/api/core';

export interface TauriMediaFile {
  path: string;
  name: string;
  type: 'image' | 'video' | 'audio';
  src: string;
  size: number;
  lastModified?: number;
  mimeType?: string;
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
}

export interface RustMediaMetadata {
  audio: RustAudioMetadata | null;
  image: Record<string, string> | null;
  coverArtDataUrl: string | null;
}

const SUPPORTED_EXTENSIONS = {
  image: ['jpg', 'jpeg', 'png', 'gif', 'webp', 'bmp'],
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

const MIME_MAP: Record<string, string> = {
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp', bmp: 'image/bmp',
  mp4: 'video/mp4', webm: 'video/webm', mkv: 'video/x-matroska', ts: 'video/mp2t',
  mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg', flac: 'audio/flac', m4a: 'audio/mp4'
};

const sortMediaFiles = (files: TauriMediaFile[]) =>
  files.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }));

export const scanDirectory = async (directoryPath: string): Promise<TauriMediaFile[]> => {
  try {
    const entries = await readDir(directoryPath);
    const mediaFiles: TauriMediaFile[] = [];

    for (const entry of entries) {
      if (entry.isFile && entry.name) {
        const type = getMediaType(entry.name);
        const ext = entry.name.split('.').pop()?.toLowerCase() || '';
        const mimeType = MIME_MAP[ext] || 'unknown';
        if (type) {
          const fullPath = await join(directoryPath, entry.name);
          try {
            const fileStat = await stat(fullPath);
            mediaFiles.push({
              path: fullPath,
              name: entry.name,
              type,
              src: convertFileSrc(fullPath),
              size: fileStat.size,
              lastModified: fileStat.mtime ? fileStat.mtime.getTime() : 0,
              mimeType
            });
          } catch (e) {
            mediaFiles.push({
              path: fullPath,
              name: entry.name,
              type,
              src: convertFileSrc(fullPath),
              size: 0,
              lastModified: 0,
              mimeType
            });
          }
        }
      }
    }

    return sortMediaFiles(mediaFiles);
  } catch (error) {
    console.error('Error scanning directory:', error);
    return [];
  }
};

export const scanFolder = async (filePath: string): Promise<TauriMediaFile[]> => {
  try {
    const dir = await dirname(filePath);
    return await scanDirectory(dir);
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
    const fileStat = await stat(path);

    if (fileStat.isDirectory) {
      return { files: await scanDirectory(path), index: 0 };
    }

    if (!fileStat.isFile) {
      return { files: [], index: 0 };
    }

    const files = await scanFolder(path);
    const name = await basename(path);
    const index = files.findIndex((file) => file.path === path || file.name === name);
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

export const copyFileToClipboard = async (path: string, imageData?: number[]): Promise<boolean> => {
  try {
    await invoke('copy_multi_format', { path, imageData });
    return true;
  } catch (error) {
    console.error('Error copying file to clipboard:', error);
    return false;
  }
};

export const readMediaMetadata = async (path: string, mediaType: TauriMediaFile['type']): Promise<RustMediaMetadata> => {
  return await invoke<RustMediaMetadata>('read_media_metadata', { path, mediaType });
};

export const getCliArgs = async (): Promise<string[]> => {
  try {
    return await invoke<string[]>('get_args');
  } catch (error) {
    console.error('Error getting CLI args:', error);
    return [];
  }
};
