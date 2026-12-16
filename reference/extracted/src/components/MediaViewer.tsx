import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Info, Settings } from 'lucide-react';
import { readFile } from '@tauri-apps/plugin-fs';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { getAvailableRenameTarget, copyFileToClipboard, moveToTrash, readMediaMetadata, renameMediaFile, scanFolder, TauriMediaFile } from '../lib/tauriUtils';
import { MetadataPanel } from './MetadataPanel';
import { SettingsModal, ViewerSettings } from './SettingsModal';
import { AudioViewer } from './viewers/AudioViewer';
import { ImageViewer } from './viewers/ImageViewer';
import { VideoViewer } from './viewers/VideoViewer';

interface MediaViewerProps {
  initialFiles: TauriMediaFile[];
  initialIndex: number;
  onExit: () => void;
}

interface DeleteConfirmModalProps {
  fileName: string;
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

const MAX_AUTO_AUDIO_METADATA_BYTES = 100 * 1024 * 1024;
const MAX_AUTO_IMAGE_METADATA_BYTES = 200 * 1024 * 1024;
const MAX_PITCH_DECODE_BYTES = 150 * 1024 * 1024;

type MetadataLoadStatus = 'idle' | 'skipped' | 'loading' | 'loaded' | 'failed';

interface RenameModalProps {
  currentName: string;
  error: string | null;
  isRenaming: boolean;
  onSubmit: (baseName: string) => void;
  onCancel: () => void;
  onRetry: () => void;
}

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

const splitNameForEdit = (fileName: string) => {
  const dotIndex = fileName.lastIndexOf('.');
  if (dotIndex <= 0) {
    return { baseName: fileName, extension: '' };
  }

  return {
    baseName: fileName.slice(0, dotIndex),
    extension: fileName.slice(dotIndex)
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

const getDefaultSettings = (): ViewerSettings => ({
  viewerBgColor: localStorage.getItem('menai_viewerBgColor') ?? '#000000',
  imageRendering: localStorage.getItem('menai_imageRendering') ?? 'auto',
  audioAlbumArtBg: localStorage.getItem('menai_audioAlbumArtBg') !== 'false',
  confirmBeforeDelete: localStorage.getItem('menai_confirmBeforeDelete') !== 'false',
});

export default function MediaViewer({ initialFiles, initialIndex, onExit }: MediaViewerProps) {
  const [mediaFiles, setMediaFiles] = useState<TauriMediaFile[]>(initialFiles);
  const [currentIndex, setCurrentIndex] = useState<number>(initialIndex);
  const [audioMetadata, setAudioMetadata] = useState<any | null>(null);
  const [imageMetadata, setImageMetadata] = useState<Record<string, any> | null>(null);
  const [coverArtUrl, setCoverArtUrl] = useState<string | null>(null);
  const [metadataStatus, setMetadataStatus] = useState<MetadataLoadStatus>('idle');
  const [metadataError, setMetadataError] = useState<string | null>(null);
  const [resolution, setResolution] = useState<{ w: number; h: number } | null>(null);
  const [settings, setSettings] = useState<ViewerSettings>(getDefaultSettings);
  const [showSettings, setShowSettings] = useState<boolean>(false);
  const [showMetadata, setShowMetadata] = useState<boolean>(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState<boolean>(false);
  const [showRenameModal, setShowRenameModal] = useState<boolean>(false);
  const [renameError, setRenameError] = useState<string | null>(null);
  const [isRenaming, setIsRenaming] = useState<boolean>(false);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  const [controlsVisible, setControlsVisible] = useState<boolean>(true);
  const [restoreState, setRestoreState] = useState<MediaRestoreState | null>(null);
  const [toast, setToast] = useState<ToastState | null>(null);
  const copyImageDataProviderRef = useRef<(() => Promise<Uint8Array | null>) | null>(null);
  const mediaStateProviderRef = useRef<(() => MediaRestoreState | null) | null>(null);
  const controlsHideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const updateSettings = useCallback((newSettings: Partial<ViewerSettings>) => {
    setSettings((prev) => {
      const updated = { ...prev, ...newSettings };

      if (newSettings.viewerBgColor) {
        localStorage.setItem('menai_viewerBgColor', newSettings.viewerBgColor);
      }
      if (newSettings.imageRendering) {
        localStorage.setItem('menai_imageRendering', newSettings.imageRendering);
      }
      if (newSettings.audioAlbumArtBg !== undefined) {
        localStorage.setItem('menai_audioAlbumArtBg', String(newSettings.audioAlbumArtBg));
      }
      if (newSettings.confirmBeforeDelete !== undefined) {
        localStorage.setItem('menai_confirmBeforeDelete', String(newSettings.confirmBeforeDelete));
      }

      return updated;
    });
  }, []);

  const currentFile = mediaFiles[currentIndex];
  const isImage = currentFile?.type === 'image';
  const isVideo = currentFile?.type === 'video';
  const isAudio = currentFile?.type === 'audio';
  const isPitchAvailable = !currentFile || currentFile.size <= MAX_PITCH_DECODE_BYTES;
  const controlsVisibilityClass = controlsVisible
    ? 'opacity-100 pointer-events-auto'
    : 'opacity-0 pointer-events-none';

  useEffect(() => {
    setMediaFiles(initialFiles);
    setCurrentIndex(initialIndex);
    setRestoreState(null);
    setShowRenameModal(false);
    setRenameError(null);
  }, [initialFiles, initialIndex]);

  useEffect(() => {
    if (!currentFile) return;
    void getCurrentWindow().setTitle(`${currentFile.name} - Menai`);
  }, [currentFile]);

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

  const deleteCurrentFile = useCallback(async () => {
    if (!currentFile) return;

    const success = await moveToTrash(currentFile.path);
    setShowDeleteConfirm(false);

    if (!success) {
      alert('파일 삭제에 실패했습니다.');
      return;
    }

    const newFiles = mediaFiles.filter((_, index) => index !== currentIndex);
    if (newFiles.length === 0) {
      onExit();
      return;
    }

    setMediaFiles(newFiles);
    setCurrentIndex((prev) => (prev >= newFiles.length ? 0 : prev));
  }, [currentFile, currentIndex, mediaFiles, onExit]);

  const handleDelete = useCallback(() => {
    if (!currentFile) return;

    if (settings.confirmBeforeDelete) {
      setShowDeleteConfirm(true);
      return;
    }

    void deleteCurrentFile();
  }, [currentFile, deleteCurrentFile, settings.confirmBeforeDelete]);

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
      showToast(target.name === `${trimmedBaseName}${splitNameForEdit(currentFile.name).extension}`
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

  const loadCurrentMetadata = useCallback(async (mode: 'auto' | 'manual' = 'manual') => {
    if (!currentFile || isVideo) return;

    if (
      mode === 'auto'
      && ((isAudio && currentFile.size > MAX_AUTO_AUDIO_METADATA_BYTES)
        || (isImage && currentFile.size > MAX_AUTO_IMAGE_METADATA_BYTES))
    ) {
      setMetadataStatus('skipped');
      setMetadataError(null);
      return;
    }

    setMetadataStatus('loading');
    setMetadataError(null);

    try {
      const metadata = await readMediaMetadata(currentFile.path, currentFile.type);
      setAudioMetadata(metadata.audio);
      setImageMetadata(metadata.image);
      setCoverArtUrl(metadata.coverArtDataUrl);
      setMetadataStatus('loaded');
    } catch (error) {
      console.error('Error loading metadata:', error);
      setMetadataStatus('failed');
      setMetadataError('Metadata load failed');
    }
  }, [currentFile, isAudio, isImage, isVideo]);

  const handleCopy = useCallback(async () => {
    if (!currentFile) return;

    try {
      if (currentFile.type === 'audio') {
        const copied = await copyFileToClipboard(currentFile.path);
        showToast(copied ? '클립보드에 파일 복사됨' : '클립보드 복사 실패', copied ? 'success' : 'error');
        return;
      }

      const imageData = copyImageDataProviderRef.current
        ? await copyImageDataProviderRef.current()
        : await readFile(currentFile.path);

      if (!imageData) {
        showToast('픽셀 데이터 추출 실패', 'error');
        return;
      }

      const copied = await copyFileToClipboard(currentFile.path, Array.from(imageData));
      if (!copied) {
        showToast('클립보드 복사 실패', 'error');
        return;
      }

      showToast(
        currentFile.type === 'video'
          ? '클립보드에 파일 및 현재 프레임 복사됨'
          : '클립보드에 파일 및 픽셀 데이터 복사됨'
      );
    } catch (error) {
      console.error('Error copying media to clipboard:', error);
      showToast('클립보드 복사 실패', 'error');
    }
  }, [currentFile, showToast]);

  useEffect(() => {
    if (!currentFile) return;

    setAudioMetadata(null);
    setImageMetadata(null);
    setCoverArtUrl(null);
    setResolution(null);
    setMetadataStatus(isVideo ? 'idle' : 'loading');
    setMetadataError(null);

    let cancelled = false;

    const loadMetadata = async () => {
      if (isVideo) return;
      if (
        (isAudio && currentFile.size > MAX_AUTO_AUDIO_METADATA_BYTES)
        || (isImage && currentFile.size > MAX_AUTO_IMAGE_METADATA_BYTES)
      ) {
        if (!cancelled) setMetadataStatus('skipped');
        return;
      }

      try {
        const metadata = await readMediaMetadata(currentFile.path, currentFile.type);
        if (cancelled) return;
        setAudioMetadata(metadata.audio);
        setImageMetadata(metadata.image);
        setCoverArtUrl(metadata.coverArtDataUrl);
        setMetadataStatus('loaded');
      } catch (error) {
        console.error('Error loading metadata:', error);
        if (!cancelled) {
          setMetadataStatus('failed');
          setMetadataError('Metadata load failed');
        }
      }
    };

    void loadMetadata();

    return () => {
      cancelled = true;
    };
  }, [currentFile, isAudio, isImage, isVideo]);

  useEffect(() => {
    return () => {
      if (coverArtUrl) {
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
      if (toastTimerRef.current) {
        clearTimeout(toastTimerRef.current);
      }
    };
  }, [currentFile, handlePointerActivity]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (!currentFile) return;

      if (event.altKey && (event.key === 'Enter' || event.code === 'Enter' || event.code === 'NumpadEnter')) {
        event.preventDefault();
        void toggleMaximize();
        return;
      }

      if (showDeleteConfirm) {
        if (event.key === 'Escape') {
          event.preventDefault();
          setShowDeleteConfirm(false);
        } else if (event.key === 'Enter') {
          event.preventDefault();
          void deleteCurrentFile();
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
        case 'ArrowLeft':
          event.preventDefault();
          handlePrev();
          break;
        case 'ArrowRight':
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
          void closeApp();
          break;
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [cancelRename, closeApp, currentFile, deleteCurrentFile, handleCopy, handleDelete, handleNext, handlePrev, openRenameModal, showDeleteConfirm, showRenameModal, toggleFullscreen, toggleMaximize]);

  if (!currentFile) return null;

  return (
    <div
      className="fixed inset-0 w-full h-full overflow-hidden touch-none select-none"
      style={{ backgroundColor: settings.viewerBgColor }}
      onPointerMove={handlePointerActivity}
      onContextMenu={(event) => event.preventDefault()}
    >
      {isImage && <ImageViewer src={currentFile.src} imageRendering={settings.imageRendering} onResolutionChange={setResolution} isFullscreen={isFullscreen} toggleFullscreen={toggleFullscreen} controlsVisible={controlsVisible} />}
      {isVideo && (
        <VideoViewer
          src={currentFile.src}
          path={currentFile.path}
          fileSize={currentFile.size}
          imageRendering={settings.imageRendering}
          onResolutionChange={setResolution}
          isFullscreen={isFullscreen}
          toggleFullscreen={toggleFullscreen}
          controlsVisible={controlsVisible}
          restoreState={restoreState}
          onRestoreConsumed={() => setRestoreState(null)}
          pitchDisabled={!isPitchAvailable}
          registerMediaStateProvider={registerMediaStateProvider}
          registerCopyImageDataProvider={registerCopyImageDataProvider}
        />
      )}
      {isAudio && (
        <AudioViewer
          src={currentFile.src}
          path={currentFile.path}
          fileName={currentFile.name}
          fileSize={currentFile.size}
          audioMetadata={audioMetadata}
          coverArtUrl={coverArtUrl}
          audioAlbumArtBg={settings.audioAlbumArtBg}
          isFullscreen={isFullscreen}
          toggleFullscreen={toggleFullscreen}
          controlsVisible={controlsVisible}
          restoreState={restoreState}
          onRestoreConsumed={() => setRestoreState(null)}
          pitchDisabled={!isPitchAvailable}
          registerMediaStateProvider={registerMediaStateProvider}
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
            lastModified={currentFile.lastModified}
            resolution={resolution}
            imageMetadata={imageMetadata}
            audioMetadata={audioMetadata}
            metadataStatus={metadataStatus}
            metadataError={metadataError}
            onLoadMetadata={() => {
              void loadCurrentMetadata('manual');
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
            void deleteCurrentFile();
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
