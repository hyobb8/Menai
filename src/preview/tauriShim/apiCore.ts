import { getBaseStem, getExtensionLower, inferMimeType, virtualBasename, webVfs } from '../webVfs';

export function convertFileSrc(filePath: string): string {
  return webVfs.getBlobUrl(filePath);
}

function triggerBrowserDownload(fileName: string, bytes: Uint8Array, mimeType = 'application/octet-stream') {
  if (typeof document === 'undefined') return;
  const blob = new Blob([new Uint8Array(bytes)], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  setTimeout(() => {
    URL.revokeObjectURL(url);
    if (link.parentNode) {
      link.parentNode.removeChild(link);
    }
  }, 1500);
}

async function copyTextFallback(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fallback below
    }
  }
  if (typeof document !== 'undefined') {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.select();
    try {
      const ok = document.execCommand('copy');
      document.body.removeChild(textarea);
      return ok;
    } catch {
      document.body.removeChild(textarea);
    }
  }
  return false;
}

async function copyPngBytesToClipboard(bytes: number[] | Uint8Array): Promise<boolean> {
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (typeof navigator === 'undefined' || !navigator.clipboard?.write || typeof ClipboardItem === 'undefined') {
    return false;
  }
  try {
    const blob = new Blob([new Uint8Array(arr)], { type: 'image/png' });
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
    return true;
  } catch {
    return false;
  }
}

async function transformImageOrientationInBrowser(
  path: string,
  rotationDeg: number,
  flipH: boolean,
  flipV: boolean
): Promise<void> {
  const url = webVfs.getBlobUrl(path);
  if (!url || typeof document === 'undefined') {
    throw new Error('원본 이미지를 불러오지 못했습니다.');
  }

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('이미지 디코딩에 실패했습니다.'));
    el.src = url;
  });

  const normRot = ((rotationDeg % 360) + 360) % 360;
  const swap = normRot === 90 || normRot === 270;
  const canvas = document.createElement('canvas');
  canvas.width = swap ? img.naturalHeight : img.naturalWidth;
  canvas.height = swap ? img.naturalWidth : img.naturalHeight;

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas 컨텍스트를 초기화하지 못했습니다.');
  }

  ctx.translate(canvas.width / 2, canvas.height / 2);
  ctx.rotate((normRot * Math.PI) / 180);
  ctx.scale(flipH ? -1 : 1, flipV ? -1 : 1);
  ctx.drawImage(img, -img.naturalWidth / 2, -img.naturalHeight / 2);

  const ext = getExtensionLower(path);
  const outMime = ext === 'jpg' || ext === 'jpeg' ? 'image/jpeg' : ext === 'webp' ? 'image/webp' : 'image/png';
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, outMime, 0.95));
  if (!blob) {
    throw new Error('변환된 이미지 생성에 실패했습니다.');
  }
  const bytes = new Uint8Array(await blob.arrayBuffer());
  webVfs.registerMemoryFile(path, bytes, outMime);
}

async function readImageDimensions(url: string): Promise<{ w: number; h: number } | null> {
  if (!url || typeof Image === 'undefined') return null;
  return new Promise((resolve) => {
    const img = new Image();
    const timer = setTimeout(() => resolve(null), 1500);
    img.onload = () => {
      clearTimeout(timer);
      resolve({ w: img.naturalWidth, h: img.naturalHeight });
    };
    img.onerror = () => {
      clearTimeout(timer);
      resolve(null);
    };
    img.src = url;
  });
}

async function readAudioDuration(url: string): Promise<number | null> {
  if (!url || typeof document === 'undefined') return null;
  return new Promise((resolve) => {
    const audio = document.createElement('audio');
    audio.preload = 'metadata';
    const cleanup = () => {
      audio.removeAttribute('src');
      audio.load();
    };
    const timer = setTimeout(() => {
      cleanup();
      resolve(null);
    }, 2000);
    audio.onloadedmetadata = () => {
      clearTimeout(timer);
      const dur = Number.isFinite(audio.duration) ? audio.duration : null;
      cleanup();
      resolve(dur);
    };
    audio.onerror = () => {
      clearTimeout(timer);
      cleanup();
      resolve(null);
    };
    audio.src = url;
  });
}

export async function invoke<T = unknown>(
  cmd: string,
  args: Record<string, unknown> = {}
): Promise<T> {
  switch (cmd) {
    case 'get_args':
      return webVfs.getCliArgs() as T;

    case 'inspect_media_file': {
      const path = String(args.path ?? '');
      return webVfs.inspectMediaFile(path) as T;
    }

    case 'probe_media_access': {
      const path = String(args.path ?? '');
      const reachable = webVfs.hasFile(path);
      return {
        reachable,
        isRemote: false,
        timedOut: false,
        reason: reachable ? null : '파일을 찾을 수 없습니다.',
      } as T;
    }

    case 'get_media_stream_base_url':
      return '' as T;

    case 'inspect_dropped_path': {
      const path = String(args.path ?? '');
      return (webVfs.hasFile(path) ? 'file' : 'none') as T;
    }

    case 'scan_media_directory': {
      const dirPath = String(args.dirPath ?? '');
      const activeFilePath = args.activeFilePath ? String(args.activeFilePath) : null;
      return webVfs.scanMediaDirectory(dirPath, activeFilePath) as T;
    }

    case 'move_to_trash': {
      const path = String(args.path ?? '');
      webVfs.deleteFile(path);
      return undefined as T;
    }

    case 'delete_media_file': {
      const path = String(args.path ?? '');
      webVfs.deleteFile(path);
      return {
        status: 'trashed',
        message: '웹 미리보기 세션 목록에서 제거되었습니다.',
        isRemoteOrWebdav: false,
      } as T;
    }

    case 'reveal_in_explorer': {
      throw '웹 미리보기에서는 OS 탐색기 열기를 지원하지 않습니다.';
    }

    case 'copy_text_only': {
      const text = String(args.text ?? '');
      const ok = await copyTextFallback(text);
      if (!ok) {
        throw new Error('클립보드 텍스트 복사 권한이 없습니다.');
      }
      return undefined as T;
    }

    case 'copy_image_pixels_only': {
      const imageData = args.imageData as number[] | Uint8Array | undefined;
      if (!imageData) throw new Error('이미지 데이터가 없습니다.');
      const ok = await copyPngBytesToClipboard(imageData);
      if (!ok) {
        throw new Error('브라우저에서 이미지 클립보드 복사가 차단되었습니다.');
      }
      return undefined as T;
    }

    case 'copy_multi_format': {
      const path = String(args.path ?? '');
      const imageData = args.imageData as number[] | Uint8Array | undefined;
      if (imageData && imageData.length > 0) {
        const copiedImg = await copyPngBytesToClipboard(imageData);
        if (copiedImg) return undefined as T;
      }
      const copiedText = await copyTextFallback(virtualBasename(path));
      if (!copiedText) {
        throw new Error('브라우저 클립보드 복사에 실패했습니다.');
      }
      return undefined as T;
    }

    case 'save_image_orientation': {
      const path = String(args.path ?? '');
      const rotationDeg = Number(args.rotationDeg ?? 0);
      const flipH = Boolean(args.flipH);
      const flipV = Boolean(args.flipV);
      await transformImageOrientationInBrowser(path, rotationDeg, flipH, flipV);
      return undefined as T;
    }

    case 'find_companion_subtitle': {
      const videoPath = String(args.videoPath ?? '');
      return webVfs.findCompanionSubtitle(videoPath) as T;
    }

    case 'find_companion_lyrics': {
      const audioPath = String(args.audioPath ?? '');
      return webVfs.findCompanionLyrics(audioPath) as T;
    }

    case 'read_binary_file_bytes': {
      const path = String(args.path ?? '');
      const bytes = await webVfs.readBytes(path);
      return Array.from(bytes) as T;
    }

    case 'write_binary_file_bytes': {
      const path = String(args.path ?? 'export.png');
      const data = args.data as number[] | Uint8Array;
      const bytes = data instanceof Uint8Array ? data : new Uint8Array(data ?? []);
      const name = virtualBasename(path) || 'menai_export.png';
      triggerBrowserDownload(name, bytes, inferMimeType(name));
      return undefined as T;
    }

    case 'set_display_sleep_prevented':
      return undefined as T;

    case 'read_media_metadata': {
      const path = String(args.path ?? '');
      const mediaType = String(args.mediaType ?? 'image');
      const record = webVfs.getRecord(path);
      if (!record) {
        return { audio: null, image: null, coverArtDataUrl: null } as T;
      }

      if (mediaType === 'image') {
        const url = webVfs.getBlobUrl(path);
        const dims = await readImageDimensions(url);
        const info: Record<string, string> = {
          '실행 환경': '웹 미리보기 (가상 파일)',
          '파일 형식': record.mimeType,
          '파일 크기': `${record.size.toLocaleString()} bytes`,
        };
        if (dims) {
          info['원본 해상도'] = `${dims.w} × ${dims.h}`;
        }
        return { audio: null, image: info, coverArtDataUrl: null } as T;
      }

      if (mediaType === 'audio') {
        const url = webVfs.getBlobUrl(path);
        const duration = await readAudioDuration(url);
        const ext = getExtensionLower(record.name).toUpperCase();
        const bitrate =
          duration && duration > 0 ? Math.round((record.size * 8) / duration / 1000) : undefined;
        return {
          audio: {
            common: {
              title: getBaseStem(record.name),
            },
            format: {
              container: ext || undefined,
              codec: record.mimeType,
              duration: duration ?? undefined,
              bitrate,
            },
            lyrics: null,
          },
          image: null,
          coverArtDataUrl: null,
        } as T;
      }

      return { audio: null, image: null, coverArtDataUrl: null } as T;
    }

    default:
      throw new Error(`Unsupported preview command: ${cmd}`);
  }
}
