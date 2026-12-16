import { bytesToHex, validateArtifactBytes, type ReleaseArtifact } from './releaseUtils';

export interface DownloadProgressState {
  status: 'idle' | 'downloading' | 'verifying' | 'done' | 'error';
  percent: number | null;
  artifactId?: string;
  message?: string;
}

export function isExternalDownloadUrl(url: string): boolean {
  return /^https?:\/\//i.test(url.trim());
}

export async function downloadVerifiedArtifact(
  artifact: ReleaseArtifact,
  onProgress?: (state: DownloadProgressState) => void
): Promise<void> {
  // External hosts (e.g. GitHub Releases) redirect across domains where browser fetch() hits CORS.
  if (isExternalDownloadUrl(artifact.url)) {
    const link = document.createElement('a');
    link.href = artifact.url;
    link.download = artifact.fileName;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);

    onProgress?.({
      status: 'done',
      percent: 100,
      artifactId: artifact.id,
      message: `${artifact.fileName} GitHub Releases에서 다운로드를 시작했습니다.`,
    });
    return;
  }

  onProgress?.({
    status: 'downloading',
    percent: 0,
    artifactId: artifact.id,
  });

  const response = await fetch(artifact.url, {
    credentials: 'include',
    cache: 'no-store',
  });

  if (!response.ok) {
    throw new Error(`다운로드 요청이 실패했습니다 (HTTP ${response.status}).`);
  }

  const contentType = (response.headers.get('content-type') || '').toLowerCase();
  if (contentType.includes('text/html')) {
    throw new Error(
      '바이너리 대신 HTML 인증 페이지가 반환되었습니다. 브라우저를 새로고침(Ctrl+F5)한 뒤 다시 다운로드해 주세요.'
    );
  }

  let bytes: Uint8Array<ArrayBuffer>;
  const contentLengthHeader = response.headers.get('content-length');
  const totalBytes = contentLengthHeader ? Number(contentLengthHeader) : artifact.sizeBytes;

  if (response.body) {
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let received = 0;

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        chunks.push(value);
        received += value.byteLength;
        const percent =
          totalBytes > 0 ? Math.min(100, Math.round((received / totalBytes) * 100)) : null;
        onProgress?.({
          status: 'downloading',
          percent,
          artifactId: artifact.id,
        });
      }
    }

    const combinedBuffer = new ArrayBuffer(received);
    bytes = new Uint8Array(combinedBuffer);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }
  } else {
    const buf = await response.arrayBuffer();
    bytes = new Uint8Array(buf);
  }

  onProgress?.({
    status: 'verifying',
    percent: 100,
    artifactId: artifact.id,
  });

  let actualSha256: string | undefined;
  if (globalThis.crypto?.subtle) {
    const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes.buffer);
    actualSha256 = bytesToHex(digest);
  }

  const validation = validateArtifactBytes(bytes, artifact, actualSha256);
  if (validation.ok === false) {
    throw new Error(validation.message);
  }

  const mimeType =
    artifact.kind === 'portable-zip' ? 'application/zip' : 'application/octet-stream';
  const blob = new Blob([bytes.buffer], { type: mimeType });
  const blobUrl = URL.createObjectURL(blob);

  const link = document.createElement('a');
  link.href = blobUrl;
  link.download = artifact.fileName;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);

  window.setTimeout(() => {
    URL.revokeObjectURL(blobUrl);
  }, 60_000);

  onProgress?.({
    status: 'done',
    percent: 100,
    artifactId: artifact.id,
    message: `${artifact.fileName} SHA-256 무결성 검증 및 저장 완료`,
  });
}
