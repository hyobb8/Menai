import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildRetryableMediaSrc,
  formatMediaLoadStatusText,
  getMediaRetryDelayMs,
  getMediaStallTimeoutMs,
  MAX_MEDIA_LOAD_RETRIES,
  METADATA_STALL_TIMEOUT_MS,
  REMOTE_METADATA_STALL_TIMEOUT_MS,
  resolveMediaFailureText,
} from '../../menai-app/src/lib/mediaLoadRetry';

test('getMediaRetryDelayMs uses bounded backoff without rapid WebDAV hammers', () => {
  assert.equal(MAX_MEDIA_LOAD_RETRIES, 2);
  assert.equal(getMediaRetryDelayMs(0), 1200);
  assert.equal(getMediaRetryDelayMs(1), 2800);
  assert.equal(getMediaRetryDelayMs(10), 2800);
  assert.equal(getMediaRetryDelayMs(-1), 1200);
});

test('getMediaStallTimeoutMs gives remote/WebDAV streams extra initial buffering time', () => {
  assert.equal(getMediaStallTimeoutMs(false), METADATA_STALL_TIMEOUT_MS);
  assert.equal(getMediaStallTimeoutMs(undefined), METADATA_STALL_TIMEOUT_MS);
  assert.equal(getMediaStallTimeoutMs(true), REMOTE_METADATA_STALL_TIMEOUT_MS);
  assert.ok(REMOTE_METADATA_STALL_TIMEOUT_MS > METADATA_STALL_TIMEOUT_MS);
});

test('resolveMediaFailureText reports cause-based concise failures without network/WebDAV jargon', () => {
  assert.equal(
    resolveMediaFailureText({ reachable: false, isRemote: true, timedOut: true }),
    '파일 응답 시간이 초과되었습니다.'
  );
  assert.equal(
    resolveMediaFailureText({ reachable: false, isRemote: false, timedOut: false, reason: 'The system cannot find the file specified. (os error 2)' }),
    '파일을 찾을 수 없습니다.'
  );
  assert.equal(
    resolveMediaFailureText({ reachable: false, isRemote: false, timedOut: false, reason: 'Access is denied' }),
    '파일 접근 권한이 없습니다.'
  );
  assert.equal(
    resolveMediaFailureText(null),
    '파일 읽기에 실패했습니다.'
  );
});

test('buildRetryableMediaSrc appends retry query cleanly and protects blob/data URLs', () => {
  assert.equal(buildRetryableMediaSrc('http://127.0.0.1:50000/media?token=abc&path=Z%3A%2Fclip.mp4', 0), 'http://127.0.0.1:50000/media?token=abc&path=Z%3A%2Fclip.mp4');
  assert.equal(
    buildRetryableMediaSrc('http://asset.localhost/Z%3A/clip.mp4', 2),
    'http://asset.localhost/Z%3A/clip.mp4?retry=2'
  );
  assert.equal(
    buildRetryableMediaSrc('http://127.0.0.1:50000/media?token=abc&path=photo.jpg', 1),
    'http://127.0.0.1:50000/media?token=abc&path=photo.jpg&retry=1'
  );
  assert.equal(
    buildRetryableMediaSrc('blob:http://localhost:3000/abc-123', 3),
    'blob:http://localhost:3000/abc-123'
  );
  assert.equal(
    buildRetryableMediaSrc('data:image/png;base64,AAAA', 2),
    'data:image/png;base64,AAAA'
  );
});

test('formatMediaLoadStatusText formats loading, retrying, failed, and custom failure messages', () => {
  assert.equal(formatMediaLoadStatusText('ready', 0), null);
  assert.equal(formatMediaLoadStatusText('loading', 0), '파일 읽는 중...');
  assert.equal(
    formatMediaLoadStatusText('retrying', 1, MAX_MEDIA_LOAD_RETRIES),
    '연결 지연 · 다시 시도 중 (1/2)'
  );
  assert.equal(formatMediaLoadStatusText('failed', 2), '파일 읽기에 실패했습니다.');
  assert.equal(
    formatMediaLoadStatusText('failed', 1, MAX_MEDIA_LOAD_RETRIES, '파일 응답 시간이 초과되었습니다.'),
    '파일 응답 시간이 초과되었습니다.'
  );
});
