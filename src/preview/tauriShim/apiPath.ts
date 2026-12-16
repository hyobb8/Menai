import { virtualBasename, virtualDirname, virtualJoin } from '../webVfs';

export async function basename(path: string): Promise<string> {
  return virtualBasename(path);
}

export async function dirname(path: string): Promise<string> {
  return virtualDirname(path);
}

export async function join(...paths: string[]): Promise<string> {
  return virtualJoin(...paths);
}
