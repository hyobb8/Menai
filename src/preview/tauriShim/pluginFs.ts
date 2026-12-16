import { PreviewFileStat, webVfs } from '../webVfs';

export async function exists(path: string): Promise<boolean> {
  return webVfs.hasFile(path) || webVfs.hasDirectory(path);
}

export async function rename(oldPath: string, newPath: string): Promise<void> {
  const ok = webVfs.renameFile(oldPath, newPath);
  if (!ok) {
    throw new Error(`Virtual file not found: ${oldPath}`);
  }
}

export async function remove(path: string): Promise<void> {
  webVfs.deleteFile(path);
}

export async function stat(path: string): Promise<PreviewFileStat> {
  return webVfs.stat(path);
}

export async function readFile(path: string): Promise<Uint8Array> {
  return await webVfs.readBytes(path);
}
