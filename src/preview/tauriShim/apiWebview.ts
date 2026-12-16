import { webVfs } from '../webVfs';

export type DragDropPayload =
  | { type: 'enter'; paths: string[]; position: { x: number; y: number } }
  | { type: 'over'; position: { x: number; y: number } }
  | { type: 'drop'; paths: string[]; position: { x: number; y: number } }
  | { type: 'leave' };

export type DragDropEvent = {
  payload: DragDropPayload;
};

type FileSystemEntryLike = {
  isFile: boolean;
  isDirectory: boolean;
  name: string;
  file?: (success: (file: File) => void, error?: (err: unknown) => void) => void;
  createReader?: () => {
    readEntries: (success: (entries: FileSystemEntryLike[]) => void, error?: (err: unknown) => void) => void;
  };
};

async function collectFilesFromEntry(entry: FileSystemEntryLike): Promise<File[]> {
  if (entry.isFile && entry.file) {
    return new Promise((resolve) => {
      entry.file!(
        (file) => resolve([file]),
        () => resolve([])
      );
    });
  }
  if (entry.isDirectory && entry.createReader) {
    const reader = entry.createReader();
    const collected: File[] = [];
    const readBatch = (): Promise<FileSystemEntryLike[]> =>
      new Promise((resolve) => {
        reader.readEntries(
          (entries) => resolve(entries),
          () => resolve([])
        );
      });

    while (true) {
      const batch = await readBatch();
      if (batch.length === 0) break;
      for (const child of batch) {
        const nested = await collectFilesFromEntry(child);
        collected.push(...nested);
      }
    }
    return collected;
  }
  return [];
}

async function extractDroppedFiles(dataTransfer: DataTransfer | null): Promise<File[]> {
  if (!dataTransfer) return [];

  const items = dataTransfer.items ? Array.from(dataTransfer.items) : [];
  const entries: FileSystemEntryLike[] = [];
  for (const item of items) {
    const withEntry = item as DataTransferItem & {
      webkitGetAsEntry?: () => unknown;
    };
    const rawEntry = withEntry.webkitGetAsEntry?.() as FileSystemEntryLike | null | undefined;
    if (rawEntry) {
      entries.push(rawEntry);
    }
  }

  if (entries.length > 0 && entries.some((entry) => entry.isDirectory)) {
    const nested: File[] = [];
    for (const entry of entries) {
      nested.push(...(await collectFilesFromEntry(entry)));
    }
    if (nested.length > 0) return nested;
  }

  return dataTransfer.files ? Array.from(dataTransfer.files) : [];
}

const shimWebview = {
  async onDragDropEvent(handler: (event: DragDropEvent) => void): Promise<() => void> {
    if (typeof window === 'undefined') {
      return () => {};
    }

    const onDragOver = (event: DragEvent) => {
      event.preventDefault();
      if (event.dataTransfer) {
        event.dataTransfer.dropEffect = 'copy';
      }
    };

    const onDrop = (event: DragEvent) => {
      event.preventDefault();
      void extractDroppedFiles(event.dataTransfer).then((files) => {
        if (files.length === 0) return;
        const { mediaPaths, allPaths } = webVfs.registerBrowserFiles(files, {
          preserveRelativePaths: false,
        });
        const ordered = mediaPaths.length > 0 ? [...mediaPaths, ...allPaths.filter((p) => !mediaPaths.includes(p))] : allPaths;
        handler({
          payload: {
            type: 'drop',
            paths: ordered,
            position: { x: event.clientX, y: event.clientY },
          },
        });
      });
    };

    window.addEventListener('dragover', onDragOver);
    window.addEventListener('drop', onDrop);

    return () => {
      window.removeEventListener('dragover', onDragOver);
      window.removeEventListener('drop', onDrop);
    };
  },
};

export function getCurrentWebview() {
  return shimWebview;
}
