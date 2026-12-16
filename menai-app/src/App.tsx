import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AlertCircle, Upload, FolderOpen, Loader2, RotateCw, X } from 'lucide-react';
import { open } from '@tauri-apps/plugin-dialog';
import { getCurrentWebview } from '@tauri-apps/api/webview';
import { getCurrentWindow } from '@tauri-apps/api/window';
import {
  getCliArgs,
  inspectMediaFile,
  probeMediaAccess,
  resolveDroppedMediaPath,
  scanDirectory,
  scanFolder,
  TauriMediaFile,
} from './lib/tauriUtils';
import { resolveMediaFailureText } from './lib/mediaLoadRetry';
import { isSubtitleFilePath } from './lib/subtitles';
import { isLyricsFilePath } from './lib/lrcParser';
import { clearActiveSessionPath, readSessionTarget } from './lib/sessionRestore';
import MediaViewer from './components/MediaViewer';

interface OpenErrorState {
  path: string;
  message: string;
}

export default function App() {
  const [mediaFiles, setMediaFiles] = useState<TauriMediaFile[]>([]);
  const [initialIndex, setInitialIndex] = useState(0);
  const [isLoading, setIsLoading] = useState(true);
  const [openingPath, setOpeningPath] = useState<string | null>(null);
  const [openError, setOpenError] = useState<OpenErrorState | null>(null);
  const [droppedSubtitlePath, setDroppedSubtitlePath] = useState<{ path: string; nonce: number } | null>(null);
  const [droppedLyricsPath, setDroppedLyricsPath] = useState<{ path: string; nonce: number } | null>(null);
  const scanTokenRef = useRef(0);
  const scanDelayTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const openNoticeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const launchArgRef = useRef<string | undefined>(undefined);
  const hasMediaOpenRef = useRef(false);
  hasMediaOpenRef.current = mediaFiles.length > 0;

  const clearPendingScan = useCallback(() => {
    if (scanDelayTimerRef.current !== null) {
      clearTimeout(scanDelayTimerRef.current);
      scanDelayTimerRef.current = null;
    }
  }, []);

  const clearOpenNoticeTimer = useCallback(() => {
    if (openNoticeTimerRef.current !== null) {
      clearTimeout(openNoticeTimerRef.current);
      openNoticeTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      clearPendingScan();
      clearOpenNoticeTimer();
    };
  }, [clearOpenNoticeTimer, clearPendingScan]);

  const openMediaPath = useCallback(async (path: string, allowDirectoryFallback = true): Promise<boolean> => {
    const token = ++scanTokenRef.current;
    clearPendingScan();
    setOpenError(null);
    setOpeningPath(path);

    // Fast path: show the clicked/dropped media file immediately without waiting for folder scan.
    const immediateFile = await inspectMediaFile(path);
    if (scanTokenRef.current !== token) return false;

    if (immediateFile) {
      setMediaFiles([immediateFile]);
      setInitialIndex(0);
      setIsLoading(false);
      setOpeningPath(null);
      setOpenError(null);

      // Yield briefly so <video>/<audio>/<img> opens its primary stream before folder enumeration hits WebDAV
      const scanDelayMs = immediateFile.isRemote ? 450 : 220;
      scanDelayTimerRef.current = setTimeout(() => {
        scanDelayTimerRef.current = null;
        if (scanTokenRef.current !== token) return;
        void scanFolder(path).then((files) => {
          if (scanTokenRef.current !== token || files.length === 0) return;
          const normalizedTarget = path.toLowerCase();
          const index = files.findIndex(
            (file) => file.path.toLowerCase() === normalizedTarget || file.name === immediateFile.name
          );
          setMediaFiles(files);
          setInitialIndex(index >= 0 ? index : 0);
        });
      }, scanDelayMs);
      return true;
    }

    // Before falling back to directory/stat probing, check bounded connectivity so dead WebDAV mounts don't chain timeouts
    const probe = await probeMediaAccess(path);
    if (scanTokenRef.current !== token) return false;

    if (probe.reachable) {
      const retryInspect = await inspectMediaFile(path);
      if (scanTokenRef.current !== token) return false;
      if (retryInspect) {
        setMediaFiles([retryInspect]);
        setInitialIndex(0);
        setIsLoading(false);
        setOpeningPath(null);
        setOpenError(null);
        return true;
      }
    }

    if (allowDirectoryFallback && !probe.timedOut) {
      const { files, index } = await resolveDroppedMediaPath(path);
      if (scanTokenRef.current !== token) return false;
      if (files.length > 0) {
        setMediaFiles(files);
        setInitialIndex(index);
        setIsLoading(false);
        setOpeningPath(null);
        setOpenError(null);
        return true;
      }
    }

    setIsLoading(false);
    setOpeningPath(null);
    const reason = probe.reachable ? '파일 읽기에 실패했습니다.' : resolveMediaFailureText(probe);
    setOpenError({ path, message: reason });

    if (hasMediaOpenRef.current) {
      clearOpenNoticeTimer();
      openNoticeTimerRef.current = setTimeout(() => {
        setOpenError(null);
      }, 4000);
    }
    return false;
  }, [clearOpenNoticeTimer, clearPendingScan]);

  useEffect(() => {
    const init = async () => {
      const args = await getCliArgs();
      const filePath = args[1];
      launchArgRef.current = filePath;

      const { targetPath, fallbackPath } = readSessionTarget(filePath);
      if (targetPath) {
        const opened = await openMediaPath(targetPath);
        if (!opened && fallbackPath) {
          await openMediaPath(fallbackPath);
        }
      } else {
        setIsLoading(false);
      }
    };

    void init();
  }, [openMediaPath]);

  useEffect(() => {
    if (mediaFiles.length === 0) {
      void getCurrentWindow().setTitle('Menai');
    }
  }, [mediaFiles.length]);

  useEffect(() => {
    let unlisten: (() => void) | undefined;

    const setupDropHandler = async () => {
      unlisten = await getCurrentWebview().onDragDropEvent((event) => {
        if (event.payload.type !== 'drop') return;

        const paths = event.payload.paths;
        if (!paths || paths.length === 0) return;

        // Attach dropped subtitle/lyrics onto currently playing media without replacing it
        const subPath = paths.find((p) => isSubtitleFilePath(p));
        if (subPath && hasMediaOpenRef.current) {
          setDroppedSubtitlePath({ path: subPath, nonce: Date.now() });
          return;
        }

        const lrcPath = paths.find((p) => isLyricsFilePath(p));
        if (lrcPath && hasMediaOpenRef.current) {
          setDroppedLyricsPath({ path: lrcPath, nonce: Date.now() });
          return;
        }

        const [firstPath] = paths;
        if (firstPath) void openMediaPath(firstPath);
      });
    };

    void setupDropHandler();
    return () => unlisten?.();
  }, [openMediaPath]);

  const handleOpenFile = async () => {
    const selected = await open({
      multiple: false,
      filters: [
        {
          name: 'Media',
          extensions: [
            'jpg',
            'jpeg',
            'png',
            'gif',
            'webp',
            'bmp',
            'avif',
            'svg',
            'ico',
            'mp4',
            'webm',
            'mkv',
            'ts',
            'mp3',
            'wav',
            'ogg',
            'flac',
            'm4a',
          ],
        },
      ],
    });

    if (selected && typeof selected === 'string') {
      await openMediaPath(selected, false);
    }
  };

  const handleOpenFolder = async () => {
    const selected = await open({
      directory: true,
      multiple: false,
    });

    if (selected && typeof selected === 'string') {
      scanTokenRef.current += 1;
      clearPendingScan();
      setOpenError(null);
      setOpeningPath(selected);
      const files = await scanDirectory(selected);
      setOpeningPath(null);
      if (files.length > 0) {
        setMediaFiles(files);
        setInitialIndex(0);
      } else {
        setOpenError({
          path: selected,
          message: '폴더에서 미디어를 찾지 못했거나 읽기에 실패했습니다.',
        });
      }
    }
  };

  if (isLoading) {
    return (
      <div className="min-h-screen bg-neutral-900 flex flex-col items-center justify-center text-white gap-3 p-4">
        <Loader2 className="w-8 h-8 animate-spin text-blue-500" />
        <p className="text-sm font-medium text-neutral-200">미디어를 불러오는 중...</p>
        {openingPath && <p className="text-xs text-neutral-500 max-w-md truncate">{openingPath}</p>}
      </div>
    );
  }

  if (mediaFiles.length > 0) {
    return (
      <>
        <MediaViewer
          initialFiles={mediaFiles}
          initialIndex={initialIndex}
          launchArg={launchArgRef.current}
          onExit={() => {
            clearPendingScan();
            clearActiveSessionPath();
            setMediaFiles([]);
          }}
          droppedSubtitlePath={droppedSubtitlePath}
          droppedLyricsPath={droppedLyricsPath}
        />
        {(openingPath || openError) && (
          <div className="fixed top-16 left-1/2 -translate-x-1/2 z-[90] flex items-center gap-2.5 max-w-[min(90vw,420px)] rounded-xl border border-white/10 bg-black/75 px-3.5 py-2 text-xs text-zinc-100 shadow-2xl backdrop-blur-md">
            {openingPath ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin text-zinc-300 shrink-0" />
                <span className="font-medium whitespace-nowrap">파일 읽는 중...</span>
              </>
            ) : openError ? (
              <>
                <AlertCircle className="w-4 h-4 text-red-400 shrink-0" />
                <span className="font-medium whitespace-nowrap truncate">{openError.message}</span>
                <button
                  type="button"
                  onClick={() => {
                    void openMediaPath(openError.path);
                  }}
                  title="다시 시도"
                  aria-label="다시 시도"
                  className="ml-0.5 inline-flex items-center justify-center w-7 h-7 rounded-lg bg-white/10 hover:bg-white/20 text-zinc-200 hover:text-white transition-colors shrink-0 cursor-pointer"
                >
                  <RotateCw className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setOpenError(null)}
                  title="닫기"
                  aria-label="닫기"
                  className="inline-flex items-center justify-center w-7 h-7 rounded-lg hover:bg-white/10 text-zinc-400 hover:text-white transition-colors shrink-0 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </>
            ) : null}
          </div>
        )}
      </>
    );
  }

  return (
    <div className="min-h-screen bg-neutral-900 flex flex-col items-center justify-center text-white p-4">
      <div className="max-w-md w-full bg-neutral-800 rounded-2xl p-10 text-center border border-neutral-700 shadow-2xl">
        <div className="flex justify-center mb-6 space-x-4 text-neutral-400">
          <Upload className="w-12 h-12" />
          <FolderOpen className="w-12 h-12" />
        </div>
        <h1 className="text-3xl font-bold mb-3 tracking-tight">Menai Desktop</h1>
        <p className="text-neutral-400 mb-8 text-sm">
          미디어 파일이나 폴더를 열어 감상하세요.
          <br />
          파일 연결로 실행해도 같은 폴더의 다른 파일을 함께 탐색할 수 있습니다.
        </p>

        {openingPath && (
          <div className="mb-6 flex items-center justify-center gap-2 rounded-xl border border-white/10 bg-black/40 px-4 py-3 text-xs text-neutral-300">
            <Loader2 className="w-4 h-4 animate-spin text-zinc-300 shrink-0" />
            <span className="truncate">파일 읽는 중: {openingPath}</span>
          </div>
        )}

        {openError && (
          <div className="mb-6 rounded-xl border border-white/10 bg-black/45 p-3.5 text-left">
            <div className="flex items-start gap-2.5">
              <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium text-zinc-100">{openError.message}</p>
                <p className="mt-1 text-xs text-zinc-400 break-all">{openError.path}</p>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    void openMediaPath(openError.path);
                  }}
                  title="다시 시도"
                  aria-label="다시 시도"
                  className="inline-flex items-center justify-center w-7 h-7 rounded-lg bg-white/10 hover:bg-white/20 text-zinc-200 hover:text-white transition-colors cursor-pointer"
                >
                  <RotateCw className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setOpenError(null)}
                  title="닫기"
                  aria-label="닫기"
                  className="inline-flex items-center justify-center w-7 h-7 rounded-lg hover:bg-white/10 text-zinc-400 hover:text-white transition-colors cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>
        )}

        <div className="flex flex-col space-y-4">
          <button
            onClick={handleOpenFile}
            disabled={Boolean(openingPath)}
            className="cursor-pointer bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white px-6 py-3 rounded-xl font-medium transition-colors flex items-center justify-center space-x-2"
          >
            <Upload className="w-5 h-5" />
            <span>파일 열기</span>
          </button>

          <button
            onClick={handleOpenFolder}
            disabled={Boolean(openingPath)}
            className="cursor-pointer bg-neutral-700 hover:bg-neutral-600 disabled:opacity-50 text-white px-6 py-3 rounded-xl font-medium transition-colors flex items-center justify-center space-x-2"
          >
            <FolderOpen className="w-5 h-5" />
            <span>폴더 열기</span>
          </button>
        </div>
      </div>
    </div>
  );
}
