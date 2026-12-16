import { Suspense, lazy, useCallback, useEffect, useState } from 'react';
import releaseManifestData from './data/releaseManifest.json';
import { Navbar } from './components/Navbar';
import { ArtifactSelector } from './components/ArtifactSelector';
import { VersionHistorySection } from './components/VersionHistorySection';
import { FormatsAndShortcuts } from './components/FormatsAndShortcuts';
import { getReleaseHistory, type ReleaseManifest } from './utils/releaseUtils';

const WebPreviewShell = lazy(() =>
  import('./preview/WebPreviewShell').then((mod) => ({ default: mod.WebPreviewShell }))
);

const releaseManifest = releaseManifestData as ReleaseManifest;

function isPreviewUrlActive(): boolean {
  if (typeof window === 'undefined') return false;
  const params = new URLSearchParams(window.location.search);
  return params.get('preview') === '1' || window.location.hash === '#preview';
}

export default function App() {
  const releaseHistory = getReleaseHistory(releaseManifest);
  const [showPreview, setShowPreview] = useState<boolean>(() => isPreviewUrlActive());

  useEffect(() => {
    const syncFromUrl = () => {
      setShowPreview(isPreviewUrlActive());
    };
    window.addEventListener('popstate', syncFromUrl);
    window.addEventListener('hashchange', syncFromUrl);
    return () => {
      window.removeEventListener('popstate', syncFromUrl);
      window.removeEventListener('hashchange', syncFromUrl);
    };
  }, []);

  const openPreview = useCallback(() => {
    setShowPreview(true);
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      url.searchParams.set('preview', '1');
      url.hash = '';
      window.history.pushState({}, '', url.toString());
    }
  }, []);

  const exitPreview = useCallback(() => {
    setShowPreview(false);
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      url.searchParams.delete('preview');
      if (url.hash === '#preview') url.hash = '';
      window.history.pushState({}, '', url.toString());
    }
  }, []);

  if (showPreview) {
    return (
      <Suspense
        fallback={
          <div className="min-h-screen bg-neutral-900 flex items-center justify-center text-sm text-neutral-300">
            Menai 웹 미리보기 불러오는 중...
          </div>
        }
      >
        <WebPreviewShell onExit={exitPreview} />
      </Suspense>
    );
  }

  return (
    <div id="top" className="min-h-screen bg-zinc-950 text-zinc-100 flex flex-col">
      <Navbar onOpenPreview={openPreview} />

      <main className="mx-auto w-full max-w-5xl flex-1 px-4 sm:px-6 py-10 md:py-14 space-y-12">
        <section className="space-y-4">
          <div className="flex items-center gap-3">
            <img
              src="/menai-icon-new.png"
              alt="Menai 애플리케이션 아이콘"
              className="h-12 w-12 shrink-0 object-contain"
              referrerPolicy="no-referrer"
            />
            <div className="text-sm text-zinc-400">
              <span>Menai Desktop</span>
              <span aria-hidden="true"> · </span>
              <span className="font-mono text-zinc-300">빌드 {releaseManifest.version}</span>
              <span aria-hidden="true"> · </span>
              <span>Windows x64</span>
            </div>
          </div>

          <h1 className="text-[clamp(2rem,3.5vw,3rem)] font-bold tracking-tight text-white leading-[1.15] text-balance">
            Menai Desktop 다운로드
          </h1>

          <p className="text-sm sm:text-base leading-relaxed text-zinc-400 max-w-2xl">
            이미지·동영상·오디오 통합 데스크톱 뷰어입니다. 연결 프로그램 등록과 탐색기 썸네일 배지 억제까지 한 번에 적용되는{' '}
            <code className="text-zinc-200 font-mono text-sm">Setup (.exe)</code> 설치를 권장하며, 모든 파일은 저장 전 SHA-256 무결성을 자동 검증합니다.
          </p>
        </section>

        <ArtifactSelector
          artifacts={releaseManifest.artifacts}
          version={releaseManifest.version}
          targetTriple={releaseManifest.targetTriple}
          builtAt={releaseManifest.builtAt}
        />

        <VersionHistorySection
          releases={releaseHistory}
          targetTriple={releaseManifest.targetTriple}
        />

        <FormatsAndShortcuts />
      </main>

      <footer className="border-t border-zinc-800/80 py-6">
        <div className="mx-auto flex max-w-5xl flex-col gap-2 px-4 sm:px-6 sm:flex-row sm:items-center sm:justify-between text-xs text-zinc-500">
          <div>
            Menai Desktop · 빌드 {releaseManifest.version} · {releaseManifest.identifier}
          </div>
          <div>
            Windows SmartScreen 경고가 뜨면 &ldquo;추가 정보 → 실행&rdquo;으로 실행하세요.
          </div>
        </div>
      </footer>
    </div>
  );
}
