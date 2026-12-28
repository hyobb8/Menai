import { useState } from 'react';
import { AlertCircle, Check, Copy, Download, ExternalLink, Loader2, ShieldCheck } from 'lucide-react';
import {
  ARTIFACT_KINDS_ORDER,
  findArtifactByKind,
  formatBuildDate,
  formatBytes,
  getArtifactKindLabel,
  type ReleaseArtifact,
  type ReleaseHistoryEntry,
} from '../utils/releaseUtils';
import { GITHUB_RELEASES_PAGE_URL } from '../utils/githubReleases';
import { downloadVerifiedArtifact, type DownloadProgressState } from '../utils/verifiedDownload';

interface VersionHistorySectionProps {
  releases: ReleaseHistoryEntry[];
  targetTriple: string;
}

export function VersionHistorySection({ releases, targetTriple }: VersionHistorySectionProps) {
  const [activeKey, setActiveKey] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [downloadState, setDownloadState] = useState<DownloadProgressState>({
    status: 'idle',
    percent: null,
  });

  if (releases.length === 0) {
    return null;
  }

  const isBusy =
    downloadState.status === 'downloading' || downloadState.status === 'verifying';

  const handleVerifiedDownload = async (version: string, artifact: ReleaseArtifact) => {
    if (isBusy) return;
    const itemKey = `${version}:${artifact.id}`;
    setActiveKey(itemKey);
    try {
      await downloadVerifiedArtifact(artifact, setDownloadState);
    } catch (error) {
      setDownloadState({
        status: 'error',
        percent: null,
        artifactId: artifact.id,
        message:
          error instanceof Error
            ? error.message
            : '파일을 내려받는 중 알 수 없는 오류가 발생했습니다.',
      });
    }
  };

  const handleCopyHash = async (key: string, sha256: string) => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(sha256);
      }
    } catch {
      // Ignore clipboard failures in restricted environments
    }
    setCopiedKey(key);
    window.setTimeout(() => {
      setCopiedKey((prev) => (prev === key ? null : prev));
    }, 2000);
  };

  return (
    <section id="history" aria-labelledby="history-heading" className="space-y-5">
      <div className="flex flex-col gap-1.5 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 id="history-heading" className="text-xl font-semibold tracking-tight text-white">
            버전 기록
          </h2>
          <p className="mt-0.5 text-xs sm:text-sm text-zinc-400">
            종류와 버전별로 빌드를 보관하며{' '}
            <a
              href={GITHUB_RELEASES_PAGE_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-blue-400 hover:text-blue-300 underline-offset-2 hover:underline"
            >
              <span>GitHub Releases</span>
              <ExternalLink className="h-3 w-3" aria-hidden="true" />
            </a>
            와 자동 연동됩니다.
          </p>
        </div>
        <p className="text-xs font-mono text-zinc-500 tabular-nums shrink-0 whitespace-nowrap">
          {releases.length}개 빌드 · {targetTriple}
        </p>
      </div>

      {downloadState.status === 'done' && downloadState.message && (
        <div
          role="status"
          className="flex items-start gap-2 rounded-lg border border-emerald-500/30 bg-emerald-950/30 px-4 py-2.5 text-xs text-emerald-200"
        >
          <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-400 mt-0.5" aria-hidden="true" />
          <span className="break-all">{downloadState.message}</span>
        </div>
      )}

      {downloadState.status === 'error' && downloadState.message && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-lg border border-red-500/30 bg-red-950/35 px-4 py-2.5 text-xs text-red-200"
        >
          <AlertCircle className="h-4 w-4 shrink-0 text-red-400 mt-0.5" aria-hidden="true" />
          <span className="break-words">{downloadState.message}</span>
        </div>
      )}

      <div className="overflow-x-auto rounded-xl border border-zinc-800 bg-zinc-900/40">
        <table className="w-full min-w-[680px] border-collapse text-left text-sm">
          <thead>
            <tr className="border-b border-zinc-800 bg-zinc-950/60 text-xs font-medium text-zinc-400">
              <th scope="col" className="px-4 py-3.5 w-[37%]">
                버전
              </th>
              {ARTIFACT_KINDS_ORDER.map((kind) => (
                <th
                  key={kind}
                  scope="col"
                  className="px-4 py-3.5 whitespace-nowrap"
                >
                  <span>{getArtifactKindLabel(kind)}</span>
                  {kind === 'installer' && (
                    <span className="ml-1.5 text-blue-400 font-medium">권장</span>
                  )}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-800/80">
            {releases.map((release, index) => {
              const isLatest = index === 0;
              return (
                <tr key={release.version} className="align-top hover:bg-zinc-900/60 transition-colors">
                  <th scope="row" className="px-4 py-4 font-normal text-left">
                    <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                      <span className="font-mono font-semibold text-white tabular-nums">
                        {release.version}
                      </span>
                      {isLatest && (
                        <>
                          <span aria-hidden="true" className="text-zinc-600">·</span>
                          <span className="text-xs font-medium text-blue-400">최신</span>
                        </>
                      )}
                      <span aria-hidden="true" className="text-zinc-600">·</span>
                      <span className="text-xs font-mono text-zinc-500 tabular-nums">
                        {formatBuildDate(release.builtAt)}
                      </span>
                    </div>
                    {release.notes && (
                      <p className="mt-1.5 text-xs leading-relaxed text-zinc-400 whitespace-pre-line">
                        {release.notes}
                      </p>
                    )}
                  </th>

                  {ARTIFACT_KINDS_ORDER.map((kind) => {
                    const artifact = findArtifactByKind(release.artifacts, kind);
                    if (!artifact) {
                      return (
                        <td key={kind} className="px-4 py-4 text-xs text-zinc-600">
                          —
                        </td>
                      );
                    }
                    const key = `${release.version}:${artifact.id}`;
                    const isItemBusy = isBusy && activeKey === key;
                    const isCopied = copiedKey === key;

                    return (
                      <td key={kind} className="px-4 py-4 whitespace-nowrap">
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleVerifiedDownload(release.version, artifact)}
                            aria-label={`${release.version} ${getArtifactKindLabel(kind)} 다운로드 (${formatBytes(artifact.sizeBytes)})`}
                            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
                              isLatest && kind === 'installer'
                                ? 'bg-blue-600 text-white hover:bg-blue-500'
                                : 'bg-zinc-800 text-zinc-100 hover:bg-zinc-700'
                            }`}
                          >
                            {isItemBusy ? (
                              <>
                                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                                <span className="tabular-nums">
                                  {downloadState.status === 'verifying'
                                    ? '검증'
                                    : downloadState.percent !== null
                                      ? `${downloadState.percent}%`
                                      : '받기'}
                                </span>
                              </>
                            ) : (
                              <>
                                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                                <span className="font-mono tabular-nums">
                                  {formatBytes(artifact.sizeBytes)}
                                </span>
                              </>
                            )}
                          </button>

                          {artifact.sha256 && (
                            <button
                              type="button"
                              onClick={() => void handleCopyHash(key, artifact.sha256)}
                              title={`SHA-256 복사: ${artifact.sha256}`}
                              aria-label={`${artifact.fileName} SHA-256 복사`}
                              className="inline-flex items-center justify-center rounded-md border border-zinc-800 bg-zinc-950/70 p-1.5 text-zinc-400 hover:text-zinc-200 hover:border-zinc-700 transition-colors shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                            >
                              {isCopied ? (
                                <Check className="h-3.5 w-3.5 text-blue-400" aria-hidden="true" />
                              ) : (
                                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                              )}
                            </button>
                          )}
                        </div>
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
