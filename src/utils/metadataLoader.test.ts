import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCoverArtStreamUrl,
  buildMetadataCacheKey,
  hasDisplayableAudioMetadata,
  hasDisplayableImageMetadata,
  MAX_AUTO_IMAGE_METADATA_BYTES,
  MetadataCache,
  resolveMetadataErrorMessage,
  shouldAutoLoadMetadata,
} from '../../menai-app/src/lib/metadataLoader';

test('shouldAutoLoadMetadata auto-loads local & large audio, defers remote until ready, and skips video', () => {
  // Audio: always auto-load locally, including >100MB lossless files
  assert.equal(
    shouldAutoLoadMetadata({ mediaType: 'audio', isRemote: false, mediaReady: false, size: 5 * 1024 * 1024 }),
    'load'
  );
  assert.equal(
    shouldAutoLoadMetadata({ mediaType: 'audio', isRemote: false, mediaReady: false, size: 500 * 1024 * 1024 }),
    'load'
  );
  // Remote audio waits until stream metadata/buffer is ready, then loads automatically
  assert.equal(
    shouldAutoLoadMetadata({ mediaType: 'audio', isRemote: true, mediaReady: false, size: 8 * 1024 * 1024 }),
    'wait'
  );
  assert.equal(
    shouldAutoLoadMetadata({ mediaType: 'audio', isRemote: true, mediaReady: true, size: 8 * 1024 * 1024 }),
    'load'
  );

  // Images: wait on remote until ready, skip only above huge image threshold
  assert.equal(
    shouldAutoLoadMetadata({ mediaType: 'image', isRemote: false, mediaReady: false, size: 12 * 1024 * 1024 }),
    'load'
  );
  assert.equal(
    shouldAutoLoadMetadata({ mediaType: 'image', isRemote: true, mediaReady: false, size: 4 * 1024 * 1024 }),
    'wait'
  );
  assert.equal(
    shouldAutoLoadMetadata({ mediaType: 'image', isRemote: true, mediaReady: true, size: 4 * 1024 * 1024 }),
    'load'
  );
  assert.equal(
    shouldAutoLoadMetadata({
      mediaType: 'image',
      isRemote: false,
      mediaReady: true,
      size: MAX_AUTO_IMAGE_METADATA_BYTES + 1,
    }),
    'skip'
  );

  // Video stays skipped for metadata reader
  assert.equal(
    shouldAutoLoadMetadata({ mediaType: 'video', isRemote: false, mediaReady: true, size: 1024 }),
    'skip'
  );
});

test('buildMetadataCacheKey separates path, size, mtime, and cache bust nonce', () => {
  const k1 = buildMetadataCacheKey('Z:\\음악\\track.flac', 1000, 2000, 0);
  const k2 = buildMetadataCacheKey('Z:\\음악\\track.flac', 1000, 2001, 0);
  const k3 = buildMetadataCacheKey('Z:\\음악\\track.flac', 1000, 2000, 1);
  assert.notEqual(k1, k2);
  assert.notEqual(k1, k3);
  assert.equal(k1, buildMetadataCacheKey('Z:\\음악\\track.flac', 1000, 2000, 0));
});

test('MetadataCache evicts least-recently-used entries cleanly', () => {
  const cache = new MetadataCache<string>(2);
  cache.set('a', 'first');
  cache.set('b', 'second');
  assert.equal(cache.get('a'), 'first'); // refresh 'a'
  cache.set('c', 'third'); // evicts 'b'
  assert.equal(cache.size, 2);
  assert.equal(cache.get('b'), undefined);
  assert.equal(cache.get('a'), 'first');
  assert.equal(cache.get('c'), 'third');
});

test('buildCoverArtStreamUrl switches /media to /cover and encodes Korean paths and + characters', () => {
  const base = 'http://127.0.0.1:54321/media?token=deadbeef';
  const url = buildCoverArtStreamUrl(base, 'Z:\\음악\\a+b test.flac', '1000-2000');
  assert.equal(
    url,
    'http://127.0.0.1:54321/cover?token=deadbeef&path=Z%3A%5C%EC%9D%8C%EC%95%85%5Ca%2Bb%20test.flac&v=1000-2000'
  );
  assert.equal(buildCoverArtStreamUrl('', 'C:\\song.mp3'), '');
});

test('resolveMetadataErrorMessage and displayable metadata helpers return friendly results', () => {
  assert.equal(
    resolveMetadataErrorMessage('파일 응답 시간이 초과되었습니다.'),
    '파일 응답 시간이 초과되어 메타데이터를 불러오지 못했습니다.'
  );
  assert.equal(
    resolveMetadataErrorMessage(new Error('Access is denied')),
    '파일 접근 권한이 없습니다.'
  );
  assert.equal(resolveMetadataErrorMessage(''), '메타데이터를 불러오지 못했습니다.');

  assert.equal(hasDisplayableAudioMetadata(null), false);
  assert.equal(hasDisplayableAudioMetadata({ common: {}, format: {} }), false);
  assert.equal(hasDisplayableAudioMetadata({ common: { title: 'Song' }, format: {} }), true);
  assert.equal(hasDisplayableAudioMetadata({ common: {}, format: { container: 'FLAC' } }), true);
  assert.equal(hasDisplayableImageMetadata({}), false);
  assert.equal(hasDisplayableImageMetadata({ Model: 'X-T5' }), true);
});
