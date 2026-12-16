import { useState } from 'react';
import {
  AlertCircle,
  Check,
  Copy,
  Download,
  ExternalLink,
  FileArchive,
  FileCode2,
  Loader2,
  Package,
  ShieldCheck,
} from 'lucide-react';
import {
  findArtifactById,
  formatBuildDate,
  formatBytes,
  getArtifactKindLabel,
  getPrimaryRecommendedArtifact,
  orderArtifactsSetupFirst,
  shortenHash,
  type ReleaseArtifact,
} from '../utils/releaseUtils';
import { GITHUB_RELEASES_PAGE_URL } from '../utils/githubReleases';
import {
  downloadVerifiedArtifact,
  isExternalDownloadUrl,
  type DownloadProgressState,
} from '../utils/verifiedDownload';

interface ArtifactSelectorProps {
  artifacts: ReleaseArtifact[];
  version: string;
  targetTriple: string;
  builtAt: string;
}

export function ArtifactSelector({
  artifacts,
  version,
  targetTriple,
  builtAt,
}: ArtifactSelectorProps) {
  const orderedArtifacts = orderArtifactsSetupFirst(artifacts);
  const initialArtifact = getPrimaryRecommendedArtifact(orderedArtifacts);

  const [selectedId, setSelectedId] = useState<string>(initialArtifact?.id ?? 'installer');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [downloadState, setDownloadState] = useState<DownloadProgressState>({
    status: 'idle',
    percent: null,
  });

  const selected = findArtifactById(orderedArtifacts, selectedId);

  if (!selected) {
    return null;
  }

  const isBusy =
    downloadState.status === 'downloading' || downloadState.status === 'verifying';

  const handleVerifiedDownload = async (artifact: ReleaseArtifact) => {
    if (isBusy) return;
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

  const handleCopyHash = async () => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(selected.sha256);
      }
    } catch {
      // Clipboard API may be blocked in non-HTTPS contexts
    }
    setCopiedId(selected.id);
    window.setTimeout(() => {
      setCopiedId((prev) => (prev === selected.id ? null : prev));
    }, 2000);
  };

  const renderPrimaryButtonLabel = () => {
    if (downloadState.artifactId === selected.id && downloadState.status === 'downloading') {
      return downloadState.percent !== null
        ? `다운로드 중 (${downloadState.percent}%)`
        : '다운로드 중...';
    }
    if (downloadState.artifactId === selected.id && downloadState.status === 'verifying') {
      return 'SHA-256 무결성 검증 중...';
    }
    return `${selected.fileName} 다운로드`;
  };

  return (
    <section
      id="downloads"
      aria-labelledby="download-heading"
      className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-6 md:p-7 space-y-6"
    >
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between border-b border-zinc-800 pb-5">
        <div>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <h2 id="download-heading" className="text-lg font-semibold text-white">
              최신 빌드 다운로드
            </h2>
            <a
              href={GITHUB_RELEASES_PAGE_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-xs font-medium text-blue-400 hover:text-blue-300 transition-colors"
            >
              <span>GitHub Releases</span>
              <ExternalLink className="h-3 w-3" aria-hidden="true" />
            </a>
          </div>
          <p className="mt-1 text-xs sm:text-sm text-zinc-400 tabular-nums">
            빌드 {version} · {targetTriple} · {formatBuildDate(builtAt)}
          </p>
        </div>

        <div
          role="tablist"
          aria-label="배포 파일 형식 선택"
          className="inline-flex max-w-full overflow-x-auto items-center gap-1 rounded-lg border border-zinc-800 bg-zinc-950 p-1 self-start sm:self-auto"
        >
          {orderedArtifacts.map((artifact) => {
            const isSelected = artifact.id === selected.id;
            return (
              <button
                key={artifact.id}
                type="button"
                role="tab"
                aria-selected={isSelected}
                onClick={() => setSelectedId(artifact.id)}
                className={`px-2.5 sm:px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
                  isSelected
                    ? 'bg-zinc-800 text-white'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                {getArtifactKindLabel(artifact.kind)}
              </button>
            );
          })}
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-12 lg:items-center">
        <div className="lg:col-span-7 min-w-0 space-y-2.5">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs sm:text-sm text-zinc-400">
            {selected.kind === 'installer' ? (
              <Package className="h-4 w-4 text-blue-400 shrink-0" aria-hidden="true" />
            ) : selected.kind === 'portable-zip' ? (
              <FileArchive className="h-4 w-4 text-blue-400 shrink-0" aria-hidden="true" />
            ) : (
              <FileCode2 className="h-4 w-4 text-blue-400 shrink-0" aria-hidden="true" />
            )}
            <span className="font-mono text-zinc-200 break-all">{selected.fileName}</span>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums font-mono text-zinc-300">
              {formatBytes(selected.sizeBytes)}
            </span>
            {selected.recommended && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-blue-400 font-medium">권장</span>
              </>
            )}
          </div>

          <h3 className="text-xl font-semibold text-white">{selected.label}</h3>
          <p className="text-sm leading-relaxed text-zinc-400 max-w-xl">
            {selected.description}
          </p>
        </div>

        <div className="lg:col-span-5 min-w-0 flex flex-col gap-3">
          <button
            type="button"
            onClick={() => void handleVerifiedDownload(selected)}
            disabled={isBusy}
            data-testid="primary-download-link"
            className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 sm:px-5 py-3 text-xs sm:text-sm font-semibold text-white hover:bg-blue-500 disabled:opacity-70 disabled:cursor-wait transition-colors whitespace-nowrap cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400"
          >
            {isBusy && downloadState.artifactId === selected.id ? (
              <Loader2 className="h-4 w-4 shrink-0 animate-spin" aria-hidden="true" />
            ) : (
              <Download className="h-4 w-4 shrink-0" aria-hidden="true" />
            )}
            {isBusy && downloadState.artifactId === selected.id ? (
              <span className="truncate">{renderPrimaryButtonLabel()}</span>
            ) : (
              <>
                <span className="truncate">{selected.fileName}</span>
                <span className="shrink-0">다운로드</span>
              </>
            )}
          </button>

          {downloadState.status === 'done' && downloadState.message && (
            <div
              role="status"
              className="flex items-start gap-2 rounded-lg border border-emerald-500/30 bg-emerald-950/30 px-3.5 py-2 text-xs text-emerald-200"
            >
              <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-400 mt-0.5" aria-hidden="true" />
              <span className="break-all">{downloadState.message}</span>
            </div>
          )}

          {downloadState.status === 'error' && downloadState.message && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-lg border border-red-500/30 bg-red-950/35 px-3.5 py-2 text-xs text-red-200"
            >
              <AlertCircle className="h-4 w-4 shrink-0 text-red-400 mt-0.5" aria-hidden="true" />
              <span className="break-words">{downloadState.message}</span>
            </div>
          )}

          {selected.sha256 && (
            <div className="flex items-center justify-between gap-3 rounded-lg bg-zinc-950/80 px-3.5 py-2.5 min-w-0">
              <div className="min-w-0 flex-1">
                <span className="block text-[11px] text-zinc-500">
                  {isExternalDownloadUrl(selected.url)
                    ? 'SHA-256 체크섬 (GitHub Releases)'
                    : 'SHA-256 (저장 전 자동 검증)'}
                </span>
                <code
                  title={selected.sha256}
                  className="block truncate text-xs text-zinc-300 font-mono tabular-nums"
                >
                  {shortenHash(selected.sha256, 12, 8)}
                </code>
              </div>

              <button
                type="button"
                onClick={() => void handleCopyHash()}
                className="inline-flex items-center gap-1.5 rounded-md bg-zinc-800 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-700 transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
              >
                {copiedId === selected.id ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-blue-400" aria-hidden="true" />
                    <span>복사됨</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5 text-zinc-400" aria-hidden="true" />
                    <span>복사</span>
                  </>
                )}
              </button>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
