import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyPreviewMediaType,
  compareNaturalNames,
  normalizeVirtualPath,
  virtualBasename,
  virtualDirname,
  virtualJoin,
  WebVirtualFileStore,
} from '../preview/webVfs';

test('path helpers normalize slashes and compute basename/dirname/join cleanly', () => {
  assert.equal(normalizeVirtualPath('/web-preview//demo\\shot_1.png/'), '/web-preview/demo/shot_1.png');
  assert.equal(virtualBasename('/web-preview/demo/shot_1.png'), 'shot_1.png');
  assert.equal(virtualDirname('/web-preview/demo/shot_1.png'), '/web-preview/demo');
  assert.equal(virtualJoin('/web-preview/demo/', '/sub/track.mp3'), '/web-preview/demo/sub/track.mp3');
});

test('classifyPreviewMediaType matches image, video, audio, and rejects unsupported types', () => {
  assert.equal(classifyPreviewMediaType('photo.WEBP'), 'image');
  assert.equal(classifyPreviewMediaType('clip.mp4'), 'video');
  assert.equal(classifyPreviewMediaType('song.flac'), 'audio');
  assert.equal(classifyPreviewMediaType('subtitles.srt'), null);
  assert.equal(classifyPreviewMediaType('legacy.wmv'), null);
});

test('WebVirtualFileStore scans naturally, finds companion files, renames, and deletes', async () => {
  const store = new WebVirtualFileStore();
  store.registerMemoryFile('/web-preview/album/img_10.png', new Uint8Array([1, 2, 3]), 'image/png', 1_700_000_000_000);
  store.registerMemoryFile('/web-preview/album/img_2.png', new Uint8Array([4, 5]), 'image/png', 1_700_000_000_000);
  store.registerMemoryFile('/web-preview/album/clip.mp4', new Uint8Array([6, 7]), 'video/mp4', 1_700_000_000_000);
  store.registerMemoryFile('/web-preview/album/clip.SRT', new Uint8Array([8, 9]), 'text/plain', 1_700_000_000_000);
  store.registerMemoryFile('/web-preview/album/song.mp3', new Uint8Array([10]), 'audio/mpeg', 1_700_000_000_000);
  store.registerMemoryFile('/web-preview/album/song.lrc', new Uint8Array([11]), 'text/plain', 1_700_000_000_000);

  const scanned = store.scanMediaDirectory('/web-preview/album');
  assert.deepEqual(
    scanned.map((item) => item.name),
    ['clip.mp4', 'img_2.png', 'img_10.png', 'song.mp3']
  );

  assert.equal(store.findCompanionSubtitle('/web-preview/album/clip.mp4'), '/web-preview/album/clip.SRT');
  assert.equal(store.findCompanionLyrics('/web-preview/album/song.mp3'), '/web-preview/album/song.lrc');

  assert.equal(store.renameFile('/web-preview/album/img_2.png', '/web-preview/album/img_02.png'), true);
  assert.equal(store.hasFile('/web-preview/album/img_2.png'), false);
  assert.equal(store.hasFile('/web-preview/album/img_02.png'), true);

  const bytes = await store.readBytes('/web-preview/album/img_02.png');
  assert.deepEqual(Array.from(bytes), [4, 5]);

  assert.equal(store.deleteFile('/web-preview/album/img_02.png'), true);
  assert.equal(store.hasFile('/web-preview/album/img_02.png'), false);
});

test('compareNaturalNames orders numbered filenames numerically', () => {
  const names = ['frame_20.png', 'frame_3.png', 'frame_100.png', 'frame_1.png'];
  names.sort(compareNaturalNames);
  assert.deepEqual(names, ['frame_1.png', 'frame_3.png', 'frame_20.png', 'frame_100.png']);
});
