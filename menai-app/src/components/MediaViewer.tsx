import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Info, Settings } from 'lucide-react';
import { getCurrentWindow } from '@tauri-apps/api/window';
import {
  copyFileToClipboard,
  copyImagePixelsOnly,
  copyTextOnly,
  deleteMediaFile,
  getAvailableRenameTarget,
  getCoverArtStreamUrl,
  readBinaryFileBytes,
  readMediaMetadata,
  renameMediaFile,
  revealInExplorer,
  RustAudioMetadata,
  scanFolder,
  setDisplaySleepPrevented,
  TauriMediaFile,
} from '../lib/tauriUtils';
import {
  buildMetadataCacheKey,
  MetadataCache,
  MetadataLoadStatus,
  resolveMetadataErrorMessage,
  shouldAutoLoadMetadata,
} from '../lib/metadataLoader';
import {
  cycleRepeatMode,
  pickNextPlayableIndex,
  RepeatMode,
  shouldNativeLoopCurrentMedia,
} from '../lib/playbackOrder';
import { saveActiveSessionPath } from '../lib/sessionRestore';
import { MetadataPanel } from './MetadataPanel';
import { SettingsModal, SubtitleOutlineStyle, ViewerSettings } from './SettingsModal';
import { AudioViewer } from './viewers/AudioViewer';
import { ImageViewer } from './viewers/ImageViewer';
import { VideoViewer } from './viewers/VideoViewer';
import type { CopyActionsConfig } from './ui/CustomController';

interface MediaViewerProps {
  initialFiles: TauriMediaFile[];
  initialIndex: number;
  launchArg?: string;
  onExit: () => void;
  droppedSubtitlePath?: { path: string; nonce: number } | null;
  droppedLyricsPath?: { path: string; nonce: number } | null;
}

interface DeleteConfirmModalProps {
  fileName: string;
  onConfirm: () => void;
  onCancel: () => void;
}

interface PermanentDeletePrompt {
  filePath: string;
  fileName: string;
  reason: string;
  isRemoteOrWebdav: boolean;
}

interface PermanentDeleteModalProps {
  prompt: PermanentDeletePrompt;
  isDeleting: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

type ToastState = {
  id: number;
  message: string;
  tone: 'success' | 'error';
};

type MediaRestoreState = {
  currentTime: number;
  wasPlaying: boolean;
};

const MAX_PITCH_DECODE_BYTES = 150 * 1024 * 1024;

type CachedMetadataEntry = {
  audio: RustAudioMetadata | null;
  image: Record<string, any> | null;
  coverArtUrl: string | null;
};

interface RenameModalProps {
  currentName: string;
  error: string | null;
  isRenaming: boolean;
  onSubmit: (baseName: string) => void;
  onCancel: () => void;
  onRetry: () => void;
}

const getContainingFolderPath = (fullPath: string): string => {
  const lastSlash = Math.max(fullPath.lastIndexOf('\\'), fullPath.lastIndexOf('/'));
  if (lastSlash < 0) return fullPath;
  if (lastSlash === 2 && /^[a-zA-Z]:\\/.test(fullPath)) {
    return fullPath.slice(0, 3);
  }
  return fullPath.slice(0, lastSlash);
};

const DeleteConfirmModal = ({ fileName, onConfirm, onCancel }: DeleteConfirmModalProps) => (
  <div
    className="controls-overlay absolute inset-0 z-[60] flex items-center justify-center bg-black/65 backdrop-blur-sm pointer-events-auto"
    onClick={onCancel}
  >
    <div
      className="w-full max-w-md mx-4 rounded-2xl border border-white/10 bg-zinc-900/95 shadow-2xl p-6 text-white"
      onClick={(event) => event.stopPropagation()}
    >
      <h3 className="text-xl font-bold">삭제하시겠습니까?</h3>
      <p className="mt-3 text-sm text-zinc-300 break-all">{fileName}</p>
      <p className="mt-2 text-sm text-zinc-500">파일은 휴지통으로 이동됩니다.</p>

      <div className="mt-6 flex justify-end gap-3">
        <button
          type="button"
          onClick={onCancel}
          className="px-4 py-2 rounded-lg bg-zinc-800 text-zinc-200 hover:bg-zinc-700 transition-colors"
        >
          취소
        </button>
        <button
          type="button"
          onClick={onConfirm}
          className="px-4 py-2 rounded-lg bg-blue-600 text-white hover:bg-blue-500 transition-colors"
        >
          확인
        </button>
      </div>
    </div>
  </div>
);

const PermanentDeleteModal = ({
  prompt,
  isDeleting,
  onConfirm,
  onCancel,
}: PermanentDeleteModalProps) => (
  <div
    className="controls-overlay absolute inset-0 z-[65] flex items-center justify-center bg-black/70 backdrop-blur-sm pointer-events-auto"
    onClick={() => {
      if (!isDeleting) onCancel();
    }}
  >
    <div
      className="w-full max-w-md mx-4 rounded-2xl border border-red-500/30 bg-zinc-900/95 shadow-2xl p-6 text-white"
      onClick={(event) => event.stopPropagation()}
    >
      <h3 className="text-xl font-bold text-red-300">휴지통으로 이동할 수 없습니다</h3>
      <p className="mt-3 text-sm text-zinc-200 break-all">{prompt.fileName}</p>
      <p className="mt-2 text-sm text-zinc-400 leading-relaxed">
        {prompt.isRemoteOrWebdav
          ? 'WebDAV / 네트워크 드라이브(Taildrive·RaiDrive 등)에서는 휴지통이 지원되지 않습니다. 이 파일을 휴지통 없이 영구 삭제하시겠습니까?'
          : '휴지통으로 이동할 수 없어 영구 삭제가 필요합니다. 이 파일을 복구 불가능하게 영구 삭제하시겠습니까?'}
      </p>
      <p className="mt-2 rounded-lg bg-black/40 border border-white/5 px-3 py-2 text-xs text-zinc-400 break-all font-mono">
        {prompt.reason}
      </p>

      <div className="mt-6 flex justify-end gap-3">
        <button
          type="button"
          disabled={isDeleting}
          onClick={onCancel}
          className="px-4 py-2 rounded-lg bg-zinc-800 text-zinc-200 hover:bg-zinc-700 transition-colors disabled:opacity-50"
        >
          취소
        </button>
        <button
          type="button"
          disabled={isDeleting}
          onClick={onConfirm}
          className="px-4 py-2 rounded-lg bg-red-600 text-white hover:bg-red-500 transition-colors disabled:opacity-50 font-medium"
        >
          {isDeleting ? '삭제 중...' : '영구 삭제'}
        </button>
      </div>
    </div>
  </div>
);

const splitNameForEdit = (fileName: string) => {
  const dotIndex = fileName.lastIndexOf('.');
  if (dotIndex <= 0) {
    return { baseName: fileName, extension: '' };
  }

  return {
    baseName: fileName.slice(0, dotIndex),
    extension: fileName.slice(dotIndex),
  };
};

const RenameModal = ({ currentName, error, isRenaming, onSubmit, onCancel, onRetry }: RenameModalProps) => {
  const { baseName, extension } = splitNameForEdit(currentName);
  const [nextBaseName, setNextBaseName] = useState(baseName);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
    inputRef.current?.select();
  }, []);

  return (
    <div
      className="controls-overlay absolute inset-0 z-[70] flex items-center justify-center bg-black/65 backdrop-blur-sm pointer-events-auto"
      onClick={onCancel}
    >
      <form
        className="w-full max-w-lg mx-4 rounded-2xl border border-white/10 bg-zinc-900/95 shadow-2xl p-6 text-white"
        onClick={(event) => event.stopPropagation()}
        onSubmit={(event) => {
          event.preventDefault();
          onSubmit(nextBaseName);
        }}
      >
        <h3 className="text-xl font-bold">파일 이름 변경</h3>
        <div className="mt-5 flex items-stretch rounded-xl border border-white/10 bg-black/30 focus-within:border-blue-400/70">
          <input
            ref={inputRef}
            data-rename-input="true"
            value={nextBaseName}
            onChange={(event) => setNextBaseName(event.target.value)}
            className="min-w-0 flex-1 bg-transparent px-4 py-3 text-base text-white outline-none"
            disabled={isRenaming}
          />
          <div className="shrink-0 border-l border-white/10 px-4 py-3 text-zinc-400">
            {extension || ' '}
          </div>
        </div>
        {error && <p className="mt-3 text-sm text-red-300">{error}</p>}

        <div className="mt-6 flex justify-end gap-3">
          <button
            type="button"
            onClick={onCancel}
            className="px-4 py-2 rounded-lg bg-zinc-800 text-zinc-200 hover:bg-zinc-700 transition-colors"
            disabled={isRenaming}
          >
            취소
          </button>
          {error && (
            <button
              type="button"
              onClick={onRetry}
              className="px-4 py-2 rounded-lg bg-zinc-700 text-white hover:bg-zinc-600 transition-colors"
              disabled={isRenaming}
            >
              재시도
            </button>
          )}
          <button
            type="submit"
            className="px-4 py-2 rounded-lg bg-blue-600 text-white hover:bg-blue-500 transition-colors disabled:opacity-60"
            disabled={isRenaming}
          >
            변경
          </button>
        </div>
      </form>
    </div>
  );
};

const readStoredNumber = (key: string, fallback: number): number => {
  const raw = Number(localStorage.getItem(key));
  return Number.isFinite(raw) && raw > 0 ? raw : fallback;
};

const getDefaultSettings = (): ViewerSettings => ({
  viewerBgColor: localStorage.getItem('menai_viewerBgColor') ?? '#000000',
  imageRendering: localStorage.getItem('menai_imageRendering') ?? 'auto',
  audioAlbumArtBg: localStorage.getItem('menai_audioAlbumArtBg') !== 'false',
  confirmBeforeDelete: localStorage.getItem('menai_confirmBeforeDelete') !== 'false',
  seekStepCtrl: readStoredNumber('menai_seekStepCtrl', 1),
  seekStepShift: readStoredNumber('menai_seekStepShift', 10),
  seekStepCtrlShift: readStoredNumber('menai_seekStepCtrlShift', 30),
  subtitleEnabled: localStorage.getItem('menai_subtitleEnabled') !== 'false',
  subtitleFontSize: readStoredNumber('menai_subtitleFontSize', 28),
  subtitleColor: localStorage.getItem('menai_subtitleColor') ?? '#ffffff',
  subtitleOutline: (localStorage.getItem('menai_subtitleOutline') as SubtitleOutlineStyle) || 'outline',
});

export default function MediaViewer({
  initialFiles,
  initialIndex,
  launchArg,
  onExit,
  droppedSubtitlePath,
  droppedLyricsPath,
}: MediaViewerProps) {
  const [mediaFiles, setMediaFiles] = useState<TauriMediaFile[]>(initialFiles);
  const [currentIndex, setCurrentIndex] = useState<number>(initialIndex);
  const [audioMetadata, setAudioMetadata] = useState<RustAudioMetadata | null>(null);
  const [imageMetadata, setImageMetadata] = useState<Record<string, any> | null>(null);
  const [coverArtUrl, setCoverArtUrl] = useState<string | null>(null);
  const [metadataStatus, setMetadataStatus] = useState<MetadataLoadStatus>('idle');
  const [metadataError, setMetadataError] = useState<string | null>(null);
  const [resolution, setResolution] = useState<{ w: number; h: number } | null>(null);
  const [settings, setSettings] = useState<ViewerSettings>(getDefaultSettings);
  const [showSettings, setShowSettings] = useState<boolean>(false);
  const [showMetadata, setShowMetadata] = useState<boolean>(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState<boolean>(false);
  const [permanentDeletePrompt, setPermanentDeletePrompt] = useState<PermanentDeletePrompt | null>(null);
  const [isSuspendingForDelete, setIsSuspendingForDelete] = useState<boolean>(false);
  const [isDeletingFile, setIsDeletingFile] = useState<boolean>(false);
  const [showRenameModal, setShowRenameModal] = useState<boolean>(false);
  const [renameError, setRenameError] = useState<string | null>(null);
  const [isRenaming, setIsRenaming] = useState<boolean>(false);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  const [controlsVisible, setControlsVisible] = useState<boolean>(true);
  const [restoreState, setRestoreState] = useState<MediaRestoreState | null>(null);
  const [toast, setToast] = useState<ToastState | null>(null);
  const [repeatMode, setRepeatMode] = useState<RepeatMode>(() => {
    const saved = localStorage.getItem('menai_repeatMode');
    return saved === 'one' || saved === 'all' ? saved : 'none';
  });
  const [shuffle, setShuffle] = useState<boolean>(() => localStorage.getItem('menai_shuffle') === 'true');
  const [isMediaPlaying, setIsMediaPlaying] = useState<boolean>(false);
  const [mediaCacheBusters, setMediaCacheBusters] = useState<Record<string, number>>({});
  const [mediaReadyKey, setMediaReadyKey] = useState<string | null>(null);

  const copyImageDataProviderRef = useRef<(() => Promise<Uint8Array | null>) | null>(null);
  const mediaStateProviderRef = useRef<(() => MediaRestoreState | null) | null>(null);
  const deleteRestoreRef = useRef<MediaRestoreState | null>(null);
  const controlsHideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const activeMetadataKeyRef = useRef<string | null>(null);
  const completedMetadataKeyRef = useRef<string | null>(null);
  const metadataRequestEpochRef = useRef<number>(0);
  const metadataCacheRef = useRef<MetadataCache<CachedMetadataEntry>>(new MetadataCache(64));

  const updateSettings = useCallback((newSettings: Partial<ViewerSettings>) => {
    setSettings((prev) => {
      const updated = { ...prev, ...newSettings };

      if (newSettings.viewerBgColor !== undefined) {
        localStorage.setItem('menai_viewerBgColor', newSettings.viewerBgColor);
      }
      if (newSettings.imageRendering !== undefined) {
        localStorage.setItem('menai_imageRendering', newSettings.imageRendering);
      }
      if (newSettings.audioAlbumArtBg !== undefined) {
        localStorage.setItem('menai_audioAlbumArtBg', String(newSettings.audioAlbumArtBg));
      }
      if (newSettings.confirmBeforeDelete !== undefined) {
        localStorage.setItem('menai_confirmBeforeDelete', String(newSettings.confirmBeforeDelete));
      }
      if (newSettings.seekStepCtrl !== undefined) {
        localStorage.setItem('menai_seekStepCtrl', String(newSettings.seekStepCtrl));
      }
      if (newSettings.seekStepShift !== undefined) {
        localStorage.setItem('menai_seekStepShift', String(newSettings.seekStepShift));
      }
      if (newSettings.seekStepCtrlShift !== undefined) {
        localStorage.setItem('menai_seekStepCtrlShift', String(newSettings.seekStepCtrlShift));
      }
      if (newSettings.subtitleEnabled !== undefined) {
        localStorage.setItem('menai_subtitleEnabled', String(newSettings.subtitleEnabled));
      }
      if (newSettings.subtitleFontSize !== undefined) {
        localStorage.setItem('menai_subtitleFontSize', String(newSettings.subtitleFontSize));
      }
      if (newSettings.subtitleColor !== undefined) {
        localStorage.setItem('menai_subtitleColor', newSettings.subtitleColor);
      }
      if (newSettings.subtitleOutline !== undefined) {
        localStorage.setItem('menai_subtitleOutline', newSettings.subtitleOutline);
      }

      return updated;
    });
  }, []);

  const currentFile = mediaFiles[currentIndex];
  const currentFileRef = useRef<TauriMediaFile | undefined>(currentFile);
  currentFileRef.current = currentFile;
  const isImage = currentFile?.type === 'image';
  const isVideo = currentFile?.type === 'video';
  const isAudio = currentFile?.type === 'audio';
  const isPitchAvailable = !currentFile || currentFile.size <= MAX_PITCH_DECODE_BYTES;
  const controlsVisibilityClass = controlsVisible
    ? 'opacity-100 pointer-events-auto'
    : 'opacity-0 pointer-events-none';

  const effectiveMediaSrc = useMemo(() => {
    if (!currentFile) return '';
    const bust = mediaCacheBusters[currentFile.path];
    if (!bust || currentFile.src.startsWith('blob:') || currentFile.src.startsWith('data:')) {
      return currentFile.src;
    }
    return `${currentFile.src}${currentFile.src.includes('?') ? '&' : '?'}v=${bust}`;
  }, [currentFile, mediaCacheBusters]);

  useEffect(() => {
    setMediaFiles(initialFiles);
    const activePath = currentFileRef.current?.path?.toLowerCase();
    const preservedIndex = activePath
      ? initialFiles.findIndex((file) => file.path.toLowerCase() === activePath)
      : -1;
    setCurrentIndex(preservedIndex >= 0 ? preservedIndex : initialIndex);
    if (preservedIndex < 0) {
      setRestoreState(null);
      setShowRenameModal(false);
      setRenameError(null);
    }
  }, [initialFiles, initialIndex]);

  useEffect(() => {
    if (!currentFile) return;
    void getCurrentWindow().setTitle(`${currentFile.name} - Menai`);
  }, [currentFile]);

  useEffect(() => {
    if (!currentFile?.path) return;
    saveActiveSessionPath(launchArg, currentFile.path);
  }, [currentFile?.path, launchArg]);

  // Reset playing flag when switching away from video/audio
  useEffect(() => {
    if (isImage) {
      setIsMediaPlaying(false);
    }
  }, [currentFile?.path, isImage]);

  // Prevent monitor/system sleep during active video/audio playback
  useEffect(() => {
    const preventDisplay = Boolean(isVideo && isMediaPlaying);
    const preventSystem = Boolean((isVideo || isAudio) && isMediaPlaying);
    void setDisplaySleepPrevented(preventDisplay, preventSystem);
  }, [isAudio, isMediaPlaying, isVideo]);

  useEffect(() => {
    return () => {
      void setDisplaySleepPrevented(false, false);
    };
  }, []);

  const showRenameModalRef = useRef(showRenameModal);
  showRenameModalRef.current = showRenameModal;
  const showDeleteConfirmRef = useRef(showDeleteConfirm);
  showDeleteConfirmRef.current = showDeleteConfirm;
  const isSuspendingForDeleteRef = useRef(isSuspendingForDelete);
  isSuspendingForDeleteRef.current = isSuspendingForDelete;
  const mediaFilesRef = useRef(mediaFiles);
  mediaFilesRef.current = mediaFiles;
  const lastFocusSyncRef = useRef(0);

  useEffect(() => {
    let cancelled = false;

    const syncExplorerOrderOnFocus = () => {
      if (showRenameModalRef.current || showDeleteConfirmRef.current || isSuspendingForDeleteRef.current) return;
      const activeFile = currentFileRef.current;
      if (!activeFile || activeFile.isRemote) return;

      const now = Date.now();
      if (now - lastFocusSyncRef.current < 350) return;
      lastFocusSyncRef.current = now;

      void scanFolder(activeFile.path).then((nextFiles) => {
        if (cancelled || nextFiles.length === 0) return;
        const prevFiles = mediaFilesRef.current;
        const sameOrder =
          prevFiles.length === nextFiles.length &&
          prevFiles.every((file, index) => file.path === nextFiles[index].path);
        if (sameOrder) return;

        const targetPath = currentFileRef.current?.path?.toLowerCase();
        const preservedIndex = targetPath
          ? nextFiles.findIndex((file) => file.path.toLowerCase() === targetPath)
          : -1;
        setMediaFiles(nextFiles);
        if (preservedIndex >= 0) {
          setCurrentIndex(preservedIndex);
        }
      });
    };

    window.addEventListener('focus', syncExplorerOrderOnFocus);
    return () => {
      cancelled = true;
      window.removeEventListener('focus', syncExplorerOrderOnFocus);
    };
  }, []);

  const handlePointerActivity = useCallback(() => {
    setControlsVisible(true);

    if (controlsHideTimerRef.current) {
      clearTimeout(controlsHideTimerRef.current);
    }

    controlsHideTimerRef.current = setTimeout(() => {
      setControlsVisible(false);
    }, 3000);
  }, []);

  const showToast = useCallback((message: string, tone: ToastState['tone'] = 'success') => {
    if (toastTimerRef.current) {
      clearTimeout(toastTimerRef.current);
    }

    setToast({ id: Date.now(), message, tone });
    toastTimerRef.current = setTimeout(() => {
      setToast(null);
    }, 2200);
  }, []);

  const handleNext = useCallback(() => {
    setCurrentIndex((current) => {
      if (mediaFiles.length === 0) return current;
      return current === mediaFiles.length - 1 ? 0 : current + 1;
    });
  }, [mediaFiles.length]);

  const handlePrev = useCallback(() => {
    setCurrentIndex((current) => {
      if (mediaFiles.length === 0) return current;
      return current === 0 ? mediaFiles.length - 1 : current - 1;
    });
  }, [mediaFiles.length]);

  const handleCycleRepeatMode = useCallback(() => {
    setRepeatMode((prev) => {
      const next = cycleRepeatMode(prev);
      localStorage.setItem('menai_repeatMode', next);
      return next;
    });
  }, []);

  const handleToggleShuffle = useCallback(() => {
    setShuffle((prev) => {
      const next = !prev;
      localStorage.setItem('menai_shuffle', String(next));
      return next;
    });
  }, []);

  const shouldLoopCurrentMedia = useMemo(
    () => shouldNativeLoopCurrentMedia(mediaFiles, currentIndex, repeatMode),
    [currentIndex, mediaFiles, repeatMode]
  );

  const handleMediaEnded = useCallback((): boolean => {
    const nextIndex = pickNextPlayableIndex(mediaFiles, currentIndex, repeatMode, shuffle);
    if (nextIndex === null) return false;
    if (nextIndex !== currentIndex) {
      setCurrentIndex(nextIndex);
      return false;
    }
    return true;
  }, [currentIndex, mediaFiles, repeatMode, shuffle]);

  const cancelPermanentDelete = useCallback(() => {
    if (isDeletingFile) return;
    setPermanentDeletePrompt(null);
    if (deleteRestoreRef.current) {
      setRestoreState(deleteRestoreRef.current);
      deleteRestoreRef.current = null;
    }
    setIsSuspendingForDelete(false);
  }, [isDeletingFile]);

  const deleteCurrentFile = useCallback(async (permanent = false) => {
    const targetFile = permanent && permanentDeletePrompt
      ? { path: permanentDeletePrompt.filePath, name: permanentDeletePrompt.fileName }
      : currentFile;
    if (!targetFile || isDeletingFile) return;

    setIsDeletingFile(true);
    setShowDeleteConfirm(false);

    if (!isSuspendingForDelete) {
      deleteRestoreRef.current = mediaStateProviderRef.current?.() ?? null;
      setIsSuspendingForDelete(true);
      // Allow WebView2/Chromium to unmount <video>/<audio>/<img> and close asset:// file handles before OS delete
      await new Promise((resolve) => setTimeout(resolve, 160));
    }

    const res = await deleteMediaFile(targetFile.path, permanent);

    if (!res.ok) {
      setIsDeletingFile(false);
      setPermanentDeletePrompt(null);
      if (deleteRestoreRef.current) {
        setRestoreState(deleteRestoreRef.current);
        deleteRestoreRef.current = null;
      }
      setIsSuspendingForDelete(false);
      const errMsg = 'error' in res ? res.error : '알 수 없는 오류';
      showToast(`파일 삭제 실패: ${errMsg}`, 'error');
      return;
    }

    if (res.result.status === 'needs_permanent_confirm') {
      setIsDeletingFile(false);
      setPermanentDeletePrompt({
        filePath: targetFile.path,
        fileName: targetFile.name,
        reason: res.result.message || '휴지통으로 이동할 수 없습니다.',
        isRemoteOrWebdav: res.result.isRemoteOrWebdav,
      });
      return;
    }

    deleteRestoreRef.current = null;
    setPermanentDeletePrompt(null);
    setIsSuspendingForDelete(false);
    setIsDeletingFile(false);

    if (res.result.status === 'deleted_permanently') {
      showToast('파일이 영구 삭제되었습니다.');
    }

    const newFiles = mediaFiles.filter((file) => file.path !== targetFile.path);
    if (newFiles.length === 0) {
      onExit();
      return;
    }

    setMediaFiles(newFiles);
    setCurrentIndex((prev) => (prev >= newFiles.length ? 0 : prev));
  }, [
    currentFile,
    isDeletingFile,
    isSuspendingForDelete,
    mediaFiles,
    onExit,
    permanentDeletePrompt,
    showToast,
  ]);

  const handleDelete = useCallback(() => {
    if (!currentFile || isDeletingFile) return;

    if (settings.confirmBeforeDelete) {
      setShowDeleteConfirm(true);
      return;
    }

    void deleteCurrentFile(false);
  }, [currentFile, deleteCurrentFile, isDeletingFile, settings.confirmBeforeDelete]);

  const handleRevealInFolder = useCallback(async () => {
    if (!currentFile) return;
    const res = await revealInExplorer(currentFile.path);
    if (!res.ok) {
      showToast(res.error || '탐색기에서 열기에 실패했습니다.', 'error');
    }
  }, [currentFile, showToast]);

  const toggleFullscreen = useCallback(() => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen().catch(() => {});
    } else if (document.exitFullscreen) {
      document.exitFullscreen();
    }
  }, []);

  const toggleMaximize = useCallback(async () => {
    try {
      await getCurrentWindow().toggleMaximize();
    } catch (error) {
      console.error('Error toggling maximize:', error);
    }
  }, []);

  const closeApp = useCallback(async () => {
    try {
      await getCurrentWindow().close();
    } catch (error) {
      console.error('Error closing app:', error);
    }
  }, []);

  const registerCopyImageDataProvider = useCallback((provider: (() => Promise<Uint8Array | null>) | null) => {
    copyImageDataProviderRef.current = provider;
  }, []);

  const registerMediaStateProvider = useCallback((provider: (() => MediaRestoreState | null) | null) => {
    mediaStateProviderRef.current = provider;
  }, []);

  const openRenameModal = useCallback(() => {
    if (!currentFile) return;
    setRenameError(null);
    setShowRenameModal(true);
    handlePointerActivity();
  }, [currentFile, handlePointerActivity]);

  const renameCurrentFile = useCallback(async (baseName: string) => {
    if (!currentFile || isRenaming) return;

    const trimmedBaseName = baseName.trim();
    if (!trimmedBaseName) {
      setRenameError('파일 이름을 입력해주세요.');
      return;
    }

    if (/[<>:"/\\|?*]/.test(trimmedBaseName) || /[. ]$/.test(trimmedBaseName)) {
      setRenameError('사용할 수 없는 파일명입니다.');
      return;
    }

    setIsRenaming(true);
    setRenameError(null);

    const capturedState = mediaStateProviderRef.current?.() ?? null;

    try {
      const target = await getAvailableRenameTarget(currentFile.path, currentFile.name, trimmedBaseName);

      if (target.path === currentFile.path) {
        setShowRenameModal(false);
        setIsRenaming(false);
        return;
      }

      const renamed = await renameMediaFile(currentFile.path, target.path);
      if (!renamed) {
        setRenameError('파일 이름 변경 실패');
        showToast('파일 이름 변경 실패', 'error');
        return;
      }

      const nextFiles = await scanFolder(target.path);
      const nextIndex = nextFiles.findIndex((file) => file.path === target.path || file.name === target.name);

      if (nextFiles.length > 0) {
        setMediaFiles(nextFiles);
        setCurrentIndex(nextIndex >= 0 ? nextIndex : 0);
      } else {
        setMediaFiles((files) =>
          files.map((file) =>
            file.path === currentFile.path
              ? { ...file, path: target.path, name: target.name }
              : file
          )
        );
      }

      setRestoreState(capturedState);
      setShowRenameModal(false);
      showToast(
        target.name === `${trimmedBaseName}${splitNameForEdit(currentFile.name).extension}`
          ? '파일 이름 변경됨'
          : `${target.name}로 이름 변경됨`
      );
    } catch (error) {
      console.error('Error renaming media:', error);
      setRenameError('파일 이름 변경 실패');
      showToast('파일 이름 변경 실패', 'error');
    } finally {
      setIsRenaming(false);
    }
  }, [currentFile, isRenaming, showToast]);

  const retryRename = useCallback(() => {
    const input = document.querySelector<HTMLInputElement>('input[data-rename-input="true"]');
    if (input) {
      void renameCurrentFile(input.value);
    }
  }, [renameCurrentFile]);

  const cancelRename = useCallback(() => {
    setShowRenameModal(false);
    setRenameError(null);
  }, []);

  const currentFilePath = currentFile?.path;
  const currentFileSize = currentFile?.size ?? 0;
  const currentFileLastModified = currentFile?.lastModified ?? 0;
  const currentFileType = currentFile?.type;
  const currentFileIsRemote = Boolean(currentFile?.isRemote);
  const currentBustNonce = currentFilePath ? (mediaCacheBusters[currentFilePath] ?? 0) : 0;
  const currentMetadataKey = currentFilePath && currentFileType
    ? buildMetadataCacheKey(currentFilePath, currentFileSize, currentFileLastModified, currentBustNonce)
    : '';

  const fetchAndApplyMetadata = useCallback(async (forceManual = false) => {
    if (!currentFilePath || !currentFileType || currentFileType === 'video') return;

    const cacheKey = currentMetadataKey;
    if (!forceManual) {
      const cached = metadataCacheRef.current.get(cacheKey);
      if (cached) {
        completedMetadataKeyRef.current = cacheKey;
        setAudioMetadata(cached.audio);
        setImageMetadata(cached.image);
        setCoverArtUrl(cached.coverArtUrl);
        setMetadataStatus('loaded');
        setMetadataError(null);
        return;
      }
    }

    const requestEpoch = ++metadataRequestEpochRef.current;
    setMetadataStatus('loading');
    setMetadataError(null);

    try {
      const versionTag = `${currentFileSize}-${currentFileLastModified}-${currentBustNonce}`;
      const streamCoverUrl = currentFileType === 'audio'
        ? await getCoverArtStreamUrl(currentFilePath, versionTag)
        : '';
      const metadata = await readMediaMetadata(currentFilePath, currentFileType, {
        includeCover: currentFileType === 'audio' && !streamCoverUrl,
      });

      if (metadataRequestEpochRef.current !== requestEpoch) return;

      const resolvedCoverUrl = currentFileType === 'audio'
        ? (streamCoverUrl || metadata.coverArtDataUrl)
        : null;

      metadataCacheRef.current.set(cacheKey, {
        audio: metadata.audio,
        image: metadata.image,
        coverArtUrl: resolvedCoverUrl,
      });
      completedMetadataKeyRef.current = cacheKey;
      setAudioMetadata(metadata.audio);
      setImageMetadata(metadata.image);
      setCoverArtUrl(resolvedCoverUrl);
      setMetadataStatus('loaded');
    } catch (error) {
      console.error('Error loading metadata:', error);
      if (metadataRequestEpochRef.current !== requestEpoch) return;
      setMetadataStatus('failed');
      setMetadataError(resolveMetadataErrorMessage(error));
    }
  }, [currentBustNonce, currentFileLastModified, currentFilePath, currentFileSize, currentFileType, currentMetadataKey]);

  const handleCurrentMediaReady = useCallback(() => {
    if (!currentMetadataKey) return;
    setMediaReadyKey((prev) => (prev === currentMetadataKey ? prev : currentMetadataKey));
  }, [currentMetadataKey]);

  const handleCopy = useCallback(async () => {
    if (!currentFile) return;

    try {
      if (currentFile.type === 'audio') {
        const copied = await copyFileToClipboard(currentFile.path);
        showToast(copied ? '클립보드에 파일 복사됨' : '클립보드 복사 실패', copied ? 'success' : 'error');
        return;
      }

      if (currentFile.type === 'video') {
        const frameData = await copyImageDataProviderRef.current?.();
        const copied = await copyFileToClipboard(
          currentFile.path,
          frameData ? Array.from(frameData) : undefined
        );
        if (!copied) {
          showToast('클립보드 복사 실패', 'error');
          return;
        }

        showToast(frameData ? '클립보드에 파일 및 현재 프레임 복사됨' : '클립보드에 파일 복사됨');
        return;
      }

      const imageData = (await copyImageDataProviderRef.current?.()) ?? (await readBinaryFileBytes(currentFile.path));
      if (!imageData) {
        showToast('픽셀 데이터 추출 실패', 'error');
        return;
      }

      const copied = await copyFileToClipboard(currentFile.path, Array.from(imageData));
      if (!copied) {
        showToast('클립보드 복사 실패', 'error');
        return;
      }

      showToast('클립보드에 파일 및 픽셀 데이터 복사됨');
    } catch (error) {
      console.error('Error copying media to clipboard:', error);
      showToast('클립보드 복사 실패', 'error');
    }
  }, [currentFile, showToast]);

  const handleCopyPixelsOnly = useCallback(async () => {
    if (!currentFile || currentFile.type === 'audio') return;

    try {
      const imageData = currentFile.type === 'video'
        ? await copyImageDataProviderRef.current?.()
        : (await copyImageDataProviderRef.current?.()) ?? (await readBinaryFileBytes(currentFile.path));
      if (!imageData) {
        showToast(
          currentFile.type === 'video'
            ? '현재 프레임을 추출하지 못했습니다.'
            : '이미지 데이터를 추출하지 못했습니다.',
          'error'
        );
        return;
      }
      const ok = await copyImagePixelsOnly(imageData);
      showToast(
        ok
          ? currentFile.type === 'video'
            ? '현재 프레임 이미지가 클립보드에 복사되었습니다.'
            : '이미지가 클립보드에 복사되었습니다.'
          : '이미지 복사에 실패했습니다.',
        ok ? 'success' : 'error'
      );
    } catch {
      showToast('이미지 복사에 실패했습니다.', 'error');
    }
  }, [currentFile, showToast]);

  const copyActions = useMemo<CopyActionsConfig | undefined>(() => {
    if (!currentFile) return undefined;
    return {
      onCopyFileName: () => {
        void copyTextOnly(currentFile.name).then((ok) =>
          showToast(ok ? '파일명이 복사되었습니다.' : '파일명 복사 실패', ok ? 'success' : 'error')
        );
      },
      onCopyFilePath: () => {
        void copyTextOnly(currentFile.path).then((ok) =>
          showToast(ok ? '파일 경로가 복사되었습니다.' : '파일 경로 복사 실패', ok ? 'success' : 'error')
        );
      },
      onCopyFolderPath: () => {
        const folderPath = getContainingFolderPath(currentFile.path);
        void copyTextOnly(folderPath).then((ok) =>
          showToast(ok ? '폴더 경로가 복사되었습니다.' : '폴더 경로 복사 실패', ok ? 'success' : 'error')
        );
      },
      pixelCopyLabel:
        currentFile.type === 'image'
          ? '이미지 자체 복사'
          : currentFile.type === 'video'
          ? '현재 프레임 복사'
          : null,
      onCopyPixelsOnly:
        currentFile.type === 'audio'
          ? undefined
          : () => {
              void handleCopyPixelsOnly();
            },
    };
  }, [currentFile, handleCopyPixelsOnly, showToast]);

  useEffect(() => {
    if (!currentFilePath || !currentFileType || !currentMetadataKey) return;

    const isNewFile = activeMetadataKeyRef.current !== currentMetadataKey;
    if (isNewFile) {
      activeMetadataKeyRef.current = currentMetadataKey;
      completedMetadataKeyRef.current = null;
      metadataRequestEpochRef.current += 1;
      setAudioMetadata(null);
      setImageMetadata(null);
      setCoverArtUrl(null);
      setResolution(null);
      setMetadataError(null);

      const cached = metadataCacheRef.current.get(currentMetadataKey);
      if (cached) {
        completedMetadataKeyRef.current = currentMetadataKey;
        setAudioMetadata(cached.audio);
        setImageMetadata(cached.image);
        setCoverArtUrl(cached.coverArtUrl);
        setMetadataStatus('loaded');
        return;
      }
    }

    if (completedMetadataKeyRef.current === currentMetadataKey) {
      return;
    }

    const decision = shouldAutoLoadMetadata({
      mediaType: currentFileType,
      isRemote: currentFileIsRemote,
      mediaReady: mediaReadyKey === currentMetadataKey,
      size: currentFileSize,
    });

    if (decision === 'skip') {
      setMetadataStatus(currentFileType === 'video' ? 'idle' : 'skipped');
      return;
    }

    if (decision === 'wait') {
      setMetadataStatus('waiting');
      return;
    }

    void fetchAndApplyMetadata(false);
  }, [
    currentFileIsRemote,
    currentFilePath,
    currentFileSize,
    currentFileType,
    currentMetadataKey,
    fetchAndApplyMetadata,
    mediaReadyKey,
  ]);

  useEffect(() => {
    return () => {
      if (coverArtUrl?.startsWith('blob:')) {
        URL.revokeObjectURL(coverArtUrl);
      }
    };
  }, [coverArtUrl]);

  useEffect(() => {
    const handleFullscreenChange = () => setIsFullscreen(!!document.fullscreenElement);
    document.addEventListener('fullscreenchange', handleFullscreenChange);
    return () => document.removeEventListener('fullscreenchange', handleFullscreenChange);
  }, []);

  useEffect(() => {
    handlePointerActivity();

    return () => {
      if (controlsHideTimerRef.current) {
        clearTimeout(controlsHideTimerRef.current);
      }
    };
  }, [currentFilePath, handlePointerActivity]);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) {
        clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (!currentFile) return;

      if (event.altKey && (event.key === 'Enter' || event.code === 'Enter' || event.code === 'NumpadEnter')) {
        event.preventDefault();
        void toggleMaximize();
        return;
      }

      if (permanentDeletePrompt) {
        if (event.key === 'Escape') {
          event.preventDefault();
          cancelPermanentDelete();
        } else if (event.key === 'Enter') {
          event.preventDefault();
          void deleteCurrentFile(true);
        }
        return;
      }

      if (showDeleteConfirm) {
        if (event.key === 'Escape') {
          event.preventDefault();
          setShowDeleteConfirm(false);
        } else if (event.key === 'Enter') {
          event.preventDefault();
          void deleteCurrentFile(false);
        }
        return;
      }

      if (showRenameModal) {
        if (event.key === 'Escape') {
          event.preventDefault();
          cancelRename();
        }
        return;
      }

      if (event.target instanceof HTMLInputElement && event.target.type !== 'range') return;
      if (event.target instanceof HTMLTextAreaElement) return;

      switch (event.key) {
        case 'c':
        case 'C':
          if (event.ctrlKey) {
            event.preventDefault();
            void handleCopy();
          }
          break;
        case 'ArrowLeft': {
          const sliderKind = (event.target as HTMLElement | null)?.dataset?.sliderKind;
          if (sliderKind === 'seek') break;
          if (event.ctrlKey || event.shiftKey || event.altKey || event.metaKey) break;
          event.preventDefault();
          handlePrev();
          break;
        }
        case 'ArrowRight': {
          const sliderKind = (event.target as HTMLElement | null)?.dataset?.sliderKind;
          if (sliderKind === 'seek') break;
          if (event.ctrlKey || event.shiftKey || event.altKey || event.metaKey) break;
          event.preventDefault();
          handleNext();
          break;
        }
        case 'MediaTrackPrevious':
          event.preventDefault();
          handlePrev();
          break;
        case 'MediaTrackNext':
          event.preventDefault();
          handleNext();
          break;
        case 'F1':
          event.preventDefault();
          setShowSettings((prev) => !prev);
          break;
        case 'F2':
          event.preventDefault();
          openRenameModal();
          break;
        case 'F5':
          // In Web Preview, soft-reload current file + folder list without wiping blob: file handles.
          // In Tauri desktop, WebView2 natively reloads and init() restores currentFile.path from sessionStorage.
          if (!('__TAURI_INTERNALS__' in window)) {
            event.preventDefault();
            const activePath = currentFile.path;
            setMediaCacheBusters((prev) => ({
              ...prev,
              [activePath]: Date.now(),
            }));
            void scanFolder(activePath).then((nextFiles) => {
              if (nextFiles.length === 0) return;
              const target = activePath.toLowerCase();
              const nextIdx = nextFiles.findIndex((file) => file.path.toLowerCase() === target);
              setMediaFiles(nextFiles);
              if (nextIdx >= 0) {
                setCurrentIndex(nextIdx);
              }
            });
            showToast('현재 파일을 새로고침했습니다.');
          }
          break;
        case 'Tab':
          event.preventDefault();
          setShowMetadata((prev) => !prev);
          break;
        case 'Delete':
          event.preventDefault();
          handleDelete();
          break;
        case 'f':
        case 'F':
          event.preventDefault();
          toggleFullscreen();
          break;
        case 'Escape':
          event.preventDefault();
          if (showSettings) {
            setShowSettings(false);
          } else {
            void closeApp();
          }
          break;
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    cancelPermanentDelete,
    cancelRename,
    closeApp,
    currentFile,
    deleteCurrentFile,
    handleCopy,
    handleDelete,
    handleNext,
    handlePrev,
    openRenameModal,
    permanentDeletePrompt,
    showDeleteConfirm,
    showRenameModal,
    showSettings,
    showToast,
    toggleFullscreen,
    toggleMaximize,
  ]);

  if (!currentFile) return null;

  const seekSteps = {
    ctrl: settings.seekStepCtrl,
    shift: settings.seekStepShift,
    ctrlShift: settings.seekStepCtrlShift,
  };

  const activeViewerKey = `${currentFile.path}::${mediaCacheBusters[currentFile.path] ?? 0}`;

  return (
    <div
      className="fixed inset-0 w-full h-full overflow-hidden touch-none select-none"
      style={{ backgroundColor: settings.viewerBgColor }}
      onPointerMove={handlePointerActivity}
      onContextMenu={(event) => event.preventDefault()}
    >
      {!isSuspendingForDelete && isImage && (
        <ImageViewer
          key={activeViewerKey}
          src={effectiveMediaSrc}
          path={currentFile.path}
          fileName={currentFile.name}
          isRemote={currentFile.isRemote}
          imageRendering={settings.imageRendering}
          onResolutionChange={setResolution}
          isFullscreen={isFullscreen}
          toggleFullscreen={toggleFullscreen}
          controlsVisible={controlsVisible}
          shortcutsDisabled={showSettings || showDeleteConfirm || Boolean(permanentDeletePrompt) || showRenameModal}
          onRevealInFolder={() => {
            void handleRevealInFolder();
          }}
          copyActions={copyActions}
          registerCopyImageDataProvider={registerCopyImageDataProvider}
          onOrientationSaved={() => {
            setMediaCacheBusters((prev) => ({
              ...prev,
              [currentFile.path]: Date.now(),
            }));
          }}
          onMediaReady={handleCurrentMediaReady}
          onNotify={showToast}
        />
      )}
      {!isSuspendingForDelete && isVideo && (
        <VideoViewer
          key={activeViewerKey}
          src={effectiveMediaSrc}
          path={currentFile.path}
          fileName={currentFile.name}
          fileSize={currentFile.size}
          isRemote={currentFile.isRemote}
          imageRendering={settings.imageRendering}
          onResolutionChange={setResolution}
          isFullscreen={isFullscreen}
          toggleFullscreen={toggleFullscreen}
          controlsVisible={controlsVisible}
          restoreState={restoreState}
          onRestoreConsumed={() => setRestoreState(null)}
          pitchDisabled={!isPitchAvailable}
          shortcutsDisabled={showSettings || showDeleteConfirm || Boolean(permanentDeletePrompt) || showRenameModal}
          registerMediaStateProvider={registerMediaStateProvider}
          registerCopyImageDataProvider={registerCopyImageDataProvider}
          seekSteps={seekSteps}
          subtitleSettings={{
            enabled: settings.subtitleEnabled,
            fontSize: settings.subtitleFontSize,
            color: settings.subtitleColor,
            outline: settings.subtitleOutline,
          }}
          onToggleSubtitleSetting={() => updateSettings({ subtitleEnabled: !settings.subtitleEnabled })}
          droppedSubtitlePath={droppedSubtitlePath}
          repeatMode={repeatMode}
          shouldLoop={shouldLoopCurrentMedia}
          onCycleRepeatMode={handleCycleRepeatMode}
          shuffle={shuffle}
          onToggleShuffle={handleToggleShuffle}
          onMediaEnded={handleMediaEnded}
          onPlayingStateChange={setIsMediaPlaying}
          onPrevTrack={handlePrev}
          onNextTrack={handleNext}
          onRevealInFolder={() => {
            void handleRevealInFolder();
          }}
          copyActions={copyActions}
          onNotify={showToast}
        />
      )}
      {!isSuspendingForDelete && isAudio && (
        <AudioViewer
          key={activeViewerKey}
          src={effectiveMediaSrc}
          path={currentFile.path}
          fileName={currentFile.name}
          fileSize={currentFile.size}
          isRemote={currentFile.isRemote}
          audioMetadata={audioMetadata}
          coverArtUrl={coverArtUrl}
          audioAlbumArtBg={settings.audioAlbumArtBg}
          metadataStatus={metadataStatus}
          onRetryMetadata={() => {
            void fetchAndApplyMetadata(true);
          }}
          onMediaReady={handleCurrentMediaReady}
          isFullscreen={isFullscreen}
          toggleFullscreen={toggleFullscreen}
          controlsVisible={controlsVisible}
          restoreState={restoreState}
          onRestoreConsumed={() => setRestoreState(null)}
          pitchDisabled={!isPitchAvailable}
          shortcutsDisabled={showSettings || showDeleteConfirm || Boolean(permanentDeletePrompt) || showRenameModal}
          registerMediaStateProvider={registerMediaStateProvider}
          seekSteps={seekSteps}
          repeatMode={repeatMode}
          shouldLoop={shouldLoopCurrentMedia}
          onCycleRepeatMode={handleCycleRepeatMode}
          shuffle={shuffle}
          onToggleShuffle={handleToggleShuffle}
          onMediaEnded={handleMediaEnded}
          onPlayingStateChange={setIsMediaPlaying}
          onPrevTrack={handlePrev}
          onNextTrack={handleNext}
          droppedLyricsPath={droppedLyricsPath}
          onRevealInFolder={() => {
            void handleRevealInFolder();
          }}
          copyActions={copyActions}
          onNotify={showToast}
        />
      )}

      <div
        className={`controls-overlay absolute top-6 left-6 z-40 flex flex-col gap-2 ${
          showMetadata ? 'pointer-events-auto opacity-100' : `${controlsVisibilityClass} transition-opacity duration-300`
        }`}
      >
        {!showMetadata && (
          <button
            type="button"
            onClick={() => setShowMetadata(true)}
            className="pointer-events-auto w-10 h-10 flex items-center justify-center rounded-full bg-black/50 text-white/80 hover:bg-black/80 hover:text-white backdrop-blur-sm transition-all"
            title="메타데이터 보기 (Tab)"
          >
            <Info className="w-5 h-5" />
          </button>
        )}

        {showMetadata && (
          <MetadataPanel
            fileName={currentFile.name}
            filePath={currentFile.path}
            fileSize={currentFile.size}
            fileType={currentFile.mimeType || currentFile.type}
            isRemote={currentFile.isRemote}
            lastModified={currentFile.lastModified}
            resolution={resolution}
            imageMetadata={imageMetadata}
            audioMetadata={audioMetadata}
            metadataStatus={metadataStatus}
            metadataError={metadataError}
            onLoadMetadata={() => {
              void fetchAndApplyMetadata(true);
            }}
            onClose={() => setShowMetadata(false)}
          />
        )}
      </div>

      {mediaFiles.length > 1 && (
        <div className="controls-overlay absolute inset-0 pointer-events-none flex justify-between items-center z-10 px-6">
          <button
            type="button"
            onClick={handlePrev}
            className={`p-4 rounded-full flex items-center justify-center hover:bg-white/10 transition-all duration-300 backdrop-blur-sm ${controlsVisibilityClass}`}
          >
            <ChevronLeft className="w-12 h-12 text-white/70 hover:text-white drop-shadow-lg" />
          </button>

          <button
            type="button"
            onClick={handleNext}
            className={`p-4 rounded-full flex items-center justify-center hover:bg-white/10 transition-all duration-300 backdrop-blur-sm ${controlsVisibilityClass}`}
          >
            <ChevronRight className="w-12 h-12 text-white/70 hover:text-white drop-shadow-lg" />
          </button>
        </div>
      )}

      <div className={`controls-overlay absolute top-0 left-0 right-0 p-4 bg-gradient-to-b from-black/80 to-transparent transition-opacity duration-300 z-20 flex justify-between items-start ${controlsVisibilityClass}`}>
        <div className="w-10 h-10 shrink-0 invisible pointer-events-none">
          <button
            type="button"
            onClick={onExit}
            className="w-10 h-10 flex items-center justify-center rounded-full bg-black/50 text-white/80 hover:bg-black/80 hover:text-white transition-colors backdrop-blur-sm"
            title="닫기 (Esc)"
          >
          </button>
        </div>

        <div className="text-white drop-shadow-md flex flex-col items-center text-center flex-1">
          <button
            type="button"
            onClick={openRenameModal}
            className="pointer-events-auto max-w-2xl truncate text-lg font-medium text-white hover:text-blue-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-400"
            title="Rename (F2)"
          >
            {currentFile.name}
          </button>
          <p className="text-sm text-white/60 mt-1">
            {currentIndex + 1} / {mediaFiles.length}
          </p>
        </div>

        <div className="pointer-events-auto flex items-center justify-end gap-3">
          <button
            type="button"
            className="w-10 h-10 flex items-center justify-center rounded-full bg-black/50 text-white/80 hover:bg-black/80 hover:text-white transition-colors backdrop-blur-sm"
            onClick={() => setShowSettings((prev) => !prev)}
            title="설정 (F1)"
          >
            <Settings className="w-5 h-5" />
          </button>
        </div>
      </div>

      {showSettings && (
        <SettingsModal settings={settings} onUpdateSettings={updateSettings} onClose={() => setShowSettings(false)} />
      )}

      {showDeleteConfirm && (
        <DeleteConfirmModal
          fileName={currentFile.name}
          onCancel={() => setShowDeleteConfirm(false)}
          onConfirm={() => {
            void deleteCurrentFile(false);
          }}
        />
      )}

      {permanentDeletePrompt && (
        <PermanentDeleteModal
          prompt={permanentDeletePrompt}
          isDeleting={isDeletingFile}
          onCancel={cancelPermanentDelete}
          onConfirm={() => {
            void deleteCurrentFile(true);
          }}
        />
      )}

      {showRenameModal && (
        <RenameModal
          currentName={currentFile.name}
          error={renameError}
          isRenaming={isRenaming}
          onSubmit={renameCurrentFile}
          onCancel={cancelRename}
          onRetry={retryRename}
        />
      )}

      {toast && (
        <div className="pointer-events-none fixed left-1/2 bottom-10 z-[80] -translate-x-1/2">
          <div
            key={toast.id}
            className={`rounded-full border px-5 py-2.5 text-sm font-medium text-white shadow-2xl backdrop-blur-md transition-all ${
              toast.tone === 'success'
                ? 'border-white/10 bg-black/75'
                : 'border-red-400/30 bg-red-950/85'
            }`}
          >
            {toast.message}
          </div>
        </div>
      )}
    </div>
  );
}
