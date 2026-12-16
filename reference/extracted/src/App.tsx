import React, { useEffect, useState } from 'react';
import { Upload, FolderOpen } from 'lucide-react';
import { open } from '@tauri-apps/plugin-dialog';
import { getCurrentWebview } from '@tauri-apps/api/webview';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { getCliArgs, resolveDroppedMediaPath, scanDirectory, scanFolder, TauriMediaFile } from './lib/tauriUtils';
import MediaViewer from './components/MediaViewer';

export default function App() {
  const [mediaFiles, setMediaFiles] = useState<TauriMediaFile[]>([]);
  const [initialIndex, setInitialIndex] = useState(0);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    const init = async () => {
      const args = await getCliArgs();
      const filePath = args[1];

      if (filePath) {
        const files = await scanFolder(filePath);
        if (files.length > 0) {
          const index = files.findIndex((file) => file.path === filePath);
          setMediaFiles(files);
          setInitialIndex(index >= 0 ? index : 0);
        }
      }

      setIsLoading(false);
    };

    void init();
  }, []);

  const openMediaPath = async (path: string) => {
    const { files, index } = await resolveDroppedMediaPath(path);
    if (files.length > 0) {
      setMediaFiles(files);
      setInitialIndex(index);
    }
  };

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

        const [path] = event.payload.paths;
        if (path) void openMediaPath(path);
      });
    };

    void setupDropHandler();
    return () => unlisten?.();
  }, []);

  const handleOpenFile = async () => {
    const selected = await open({
      multiple: false,
      filters: [
        {
          name: 'Media',
          extensions: ['jpg', 'jpeg', 'png', 'gif', 'webp', 'bmp', 'mp4', 'webm', 'mkv', 'ts', 'mp3', 'wav', 'ogg', 'flac', 'm4a'],
        },
      ],
    });

    if (selected && typeof selected === 'string') {
      await openMediaPath(selected);
    }
  };

  const handleOpenFolder = async () => {
    const selected = await open({
      directory: true,
      multiple: false,
    });

    if (selected && typeof selected === 'string') {
      const files = await scanDirectory(selected);
      if (files.length > 0) {
        setMediaFiles(files);
        setInitialIndex(0);
      }
    }
  };

  if (isLoading) {
    return <div className="min-h-screen bg-neutral-900 flex items-center justify-center text-white">Loading...</div>;
  }

  if (mediaFiles.length > 0) {
    return <MediaViewer initialFiles={mediaFiles} initialIndex={initialIndex} onExit={() => setMediaFiles([])} />;
  }

  return (
    <div className="min-h-screen bg-neutral-900 flex flex-col items-center justify-center text-white p-4">
      <div className="max-w-md w-full bg-neutral-800 rounded-2xl p-10 text-center border border-neutral-700 shadow-2xl">
        <div className="flex justify-center mb-6 space-x-4 text-neutral-400">
          <Upload className="w-12 h-12" />
          <FolderOpen className="w-12 h-12" />
        </div>
        <h1 className="text-3xl font-bold mb-3 tracking-tight">Menai Desktop</h1>
        <p className="text-neutral-400 mb-10 text-sm">
          미디어 파일이나 폴더를 열어 감상하세요.
          <br />
          파일 연결로 실행해도 같은 폴더의 다른 파일을 함께 탐색할 수 있습니다.
        </p>

        <div className="flex flex-col space-y-4">
          <button
            onClick={handleOpenFile}
            className="cursor-pointer bg-blue-600 hover:bg-blue-500 text-white px-6 py-3 rounded-xl font-medium transition-colors flex items-center justify-center space-x-2"
          >
            <Upload className="w-5 h-5" />
            <span>파일 열기</span>
          </button>

          <button
            onClick={handleOpenFolder}
            className="cursor-pointer bg-neutral-700 hover:bg-neutral-600 text-white px-6 py-3 rounded-xl font-medium transition-colors flex items-center justify-center space-x-2"
          >
            <FolderOpen className="w-5 h-5" />
            <span>폴더 열기</span>
          </button>
        </div>
      </div>
    </div>
  );
}
