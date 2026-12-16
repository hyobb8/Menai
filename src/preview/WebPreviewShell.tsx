import React, { useCallback, useEffect, useState } from 'react';
import { ArrowLeft, Play } from 'lucide-react';
import MenaiApp from '../../menai-app/src/App';
import { webVfs } from './webVfs';
import { loadSamplePreviewMedia } from './sampleMedia';
import { WEB_PREVIEW_CLOSE_EVENT } from './tauriShim/apiWindow';

interface WebPreviewShellProps {
  onExit: () => void;
}

export function WebPreviewShell({ onExit }: WebPreviewShellProps) {
  const [sessionKey, setSessionKey] = useState(0);
  const [isLoadingSample, setIsLoadingSample] = useState(false);

  useEffect(() => {
    const previousTitle = document.title;
    const handleCloseRequest = () => {
      webVfs.setCliArgs([]);
      setSessionKey((prev) => prev + 1);
    };

    window.addEventListener(WEB_PREVIEW_CLOSE_EVENT, handleCloseRequest);
    return () => {
      window.removeEventListener(WEB_PREVIEW_CLOSE_EVENT, handleCloseRequest);
      webVfs.clearAll();
      document.title = previousTitle;
    };
  }, []);

  const handleOpenSample = useCallback(async () => {
    if (isLoadingSample) return;
    setIsLoadingSample(true);
    try {
      const samplePath = await loadSamplePreviewMedia();
      webVfs.setCliArgs(['menai-web', samplePath]);
      setSessionKey((prev) => prev + 1);
    } finally {
      setIsLoadingSample(false);
    }
  }, [isLoadingSample]);

  return (
    <div className="min-h-screen bg-neutral-900 flex flex-col">
      <header className="shrink-0 border-b border-neutral-800 bg-neutral-950/90 px-4 py-2.5">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={onExit}
              className="inline-flex items-center gap-1.5 rounded-lg border border-neutral-700 bg-neutral-800 px-3 py-1.5 text-xs font-medium text-neutral-200 hover:bg-neutral-700 transition-colors cursor-pointer whitespace-nowrap"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>다운로드 페이지</span>
            </button>
            <div className="flex items-center gap-2 text-xs text-neutral-400 truncate">
              <span className="font-semibold text-blue-400 whitespace-nowrap">웹 미리보기</span>
              <span aria-hidden="true">·</span>
              <span className="truncate">
                내 로컬 파일은 브라우저에서만 열리며 외부로 전송되지 않습니다 (드래그앤드롭 · Esc로 돌아오기)
              </span>
            </div>
          </div>

          <button
            type="button"
            disabled={isLoadingSample}
            onClick={() => {
              void handleOpenSample();
            }}
            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600/20 border border-blue-500/40 px-3 py-1.5 text-xs font-medium text-blue-300 hover:bg-blue-600/30 transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
          >
            <Play className="h-3.5 w-3.5" />
            <span>{isLoadingSample ? '샘플 준비 중...' : '샘플 미디어로 테스트'}</span>
          </button>
        </div>
      </header>

      <div className="flex-1 flex flex-col [&>div]:min-h-0 [&>div]:flex-1">
        <MenaiApp key={sessionKey} />
      </div>
    </div>
  );
}
