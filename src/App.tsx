import { Suspense, lazy, useCallback, useEffect, useState } from 'react';
import { ExternalLink, Play } from 'lucide-react';
import {
  fetchGitHubReleaseHistory,
  GITHUB_RELEASES_PAGE_URL,
  GITHUB_REPO_URL,
} from './utils/githubReleases';
import {
  formatBuildDate,
  formatBytes,
  getArtifactKindLabel,
  orderArtifactsSetupFirst,
  type ReleaseHistoryEntry,
} from './utils/releaseUtils';

const WebPreviewShell = lazy(() =>
  import('./preview/WebPreviewShell').then((mod) => ({ default: mod.WebPreviewShell }))
);

function isPreviewUrlActive(): boolean {
  if (typeof window === 'undefined') return false;
  const params = new URLSearchParams(window.location.search);
  return params.get('preview') === '1' || window.location.hash === '#preview';
}

export default function App() {
  const [latestRelease, setLatestRelease] = useState<ReleaseHistoryEntry | null>(null);
  const [releaseState, setReleaseState] = useState<'loading' | 'ready' | 'unavailable'>('loading');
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

  useEffect(() => {
    const controller = new AbortController();
    void fetchGitHubReleaseHistory(controller.signal).then((releases) => {
      if (controller.signal.aborted) return;
      if (releases.length > 0) {
        setLatestRelease(releases[0]);
        setReleaseState('ready');
      } else {
        setReleaseState('unavailable');
      }
    });
    return () => controller.abort();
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

  const orderedArtifacts = latestRelease ? orderArtifactsSetupFirst(latestRelease.artifacts) : [];

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100 flex items-center justify-center px-4 py-12">
      <main className="w-full max-w-xl space-y-6">
        <div className="flex items-center gap-4">
          <img
            src="/menai-icon-new.png"
            alt="Menai 아이콘"
            className="h-12 w-12 shrink-0 object-contain"
          />
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-white">Menai</h1>
            <p className="text-sm text-zinc-400">내부 개발용 웹 미리보기 · Windows x64</p>
          </div>
        </div>

        <div className="flex flex-wrap gap-3">
          <button
            type="button"
            onClick={openPreview}
            className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-blue-500 transition-colors cursor-pointer"
          >
            <Play className="h-4 w-4" aria-hidden="true" />
            <span>웹 미리보기 열기</span>
          </button>

          <a
            href={GITHUB_RELEASES_PAGE_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-2 rounded-lg border border-zinc-800 bg-zinc-900 px-4 py-2.5 text-sm font-medium text-zinc-200 hover:bg-zinc-800 transition-colors"
          >
            <span>GitHub Releases</span>
            <ExternalLink className="h-3.5 w-3.5 text-zinc-400" aria-hidden="true" />
          </a>

          <a
            href={GITHUB_REPO_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-2 rounded-lg border border-zinc-800 bg-zinc-900 px-4 py-2.5 text-sm font-medium text-zinc-200 hover:bg-zinc-800 transition-colors"
          >
            <span>저장소</span>
            <ExternalLink className="h-3.5 w-3.5 text-zinc-400" aria-hidden="true" />
          </a>
        </div>

        <section className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-5 space-y-3">
          <div className="flex items-center justify-between gap-2 text-xs text-zinc-400">
            <span className="font-medium text-zinc-300">최신 GitHub 릴리즈</span>
            {latestRelease && (
              <span className="font-mono tabular-nums">
                {latestRelease.version} · {formatBuildDate(latestRelease.builtAt)}
              </span>
            )}
          </div>

          {releaseState === 'loading' && (
            <p className="text-sm text-zinc-500">GitHub Releases 확인 중...</p>
          )}

          {releaseState === 'unavailable' && (
            <p className="text-sm text-zinc-400">
              최신 릴리즈 정보를 불러오지 못했습니다. 위{' '}
              <a
                href={GITHUB_RELEASES_PAGE_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="text-blue-400 hover:text-blue-300 underline underline-offset-2"
              >
                GitHub Releases
              </a>
              에서 확인하세요.
            </p>
          )}

          {releaseState === 'ready' && latestRelease && (
            <div className="space-y-3">
              {latestRelease.notes && (
                <p className="text-xs leading-relaxed text-zinc-400 whitespace-pre-line">
                  {latestRelease.notes}
                </p>
              )}
              <div className="flex flex-wrap gap-2">
                {orderedArtifacts.map((artifact) => (
                  <a
                    key={artifact.id}
                    href={artifact.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-md border border-zinc-700 bg-zinc-950 px-3 py-1.5 text-xs text-zinc-200 hover:bg-zinc-800 transition-colors"
                  >
                    <span>{getArtifactKindLabel(artifact.kind)}</span>
                    <span className="font-mono text-zinc-500 tabular-nums">
                      {formatBytes(artifact.sizeBytes)}
                    </span>
                  </a>
                ))}
              </div>
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
