import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildPrewarmSeekTargets,
  clampTooltipLeftPx,
  computePreviewFrameSize,
  computeSeekHoverPosition,
  formatPreviewTimestamp,
  getPreviewBucketIntervalSec,
  quantizePreviewTime,
  VideoFrameLruCache,
} from '../../menai-app/src/lib/videoSeekPreview';

test('getPreviewBucketIntervalSec scales gracefully from short clips to long movies', () => {
  assert.equal(getPreviewBucketIntervalSec(10), 0.25);
  assert.equal(getPreviewBucketIntervalSec(45), 0.5);
  assert.equal(getPreviewBucketIntervalSec(180), 1);
  assert.equal(getPreviewBucketIntervalSec(600), 2);
  assert.equal(getPreviewBucketIntervalSec(2400), 5);
  assert.equal(getPreviewBucketIntervalSec(7200), 15);
});

test('quantizePreviewTime snaps to buckets and keeps seekTime safely inside EOF', () => {
  const shortClip = quantizePreviewTime(9.99, 10);
  assert.equal(shortClip.bucketTime, 10);
  assert.equal(shortClip.seekTime, 9.95);

  const midVideo = quantizePreviewTime(123.3, 180);
  assert.equal(midVideo.bucketTime, 123);
  assert.equal(midVideo.seekTime, 123);

  const clampedNeg = quantizePreviewTime(-5, 120);
  assert.equal(clampedNeg.bucketTime, 0);
  assert.equal(clampedNeg.seekTime, 0);

  assert.deepEqual(quantizePreviewTime(10, 0), { bucketTime: 0, seekTime: 0 });
  assert.deepEqual(quantizePreviewTime(Number.NaN, 60), { bucketTime: 0, seekTime: 0 });
});

test('computeSeekHoverPosition maps pointer X cleanly within bar bounds', () => {
  const mid = computeSeekHoverPosition(600, 100, 1000, 200);
  assert.equal(mid.ratio, 0.5);
  assert.equal(mid.timeSec, 100);
  assert.equal(mid.centerX, 500);

  const leftClamp = computeSeekHoverPosition(20, 100, 1000, 200);
  assert.equal(leftClamp.ratio, 0);
  assert.equal(leftClamp.timeSec, 0);
  assert.equal(leftClamp.centerX, 0);

  const rightClamp = computeSeekHoverPosition(1500, 100, 1000, 200);
  assert.equal(rightClamp.ratio, 1);
  assert.equal(rightClamp.timeSec, 200);
  assert.equal(rightClamp.centerX, 1000);
});

test('computePreviewFrameSize preserves aspect ratio and handles 90-degree rotation', () => {
  assert.deepEqual(computePreviewFrameSize(1920, 1080, 0), { width: 192, height: 108 });
  assert.deepEqual(computePreviewFrameSize(1080, 1920, 0), { width: 72, height: 128 });
  assert.deepEqual(computePreviewFrameSize(1920, 1080, 90), { width: 72, height: 128 });
  assert.deepEqual(computePreviewFrameSize(1920, 1080, 270), { width: 72, height: 128 });
  assert.deepEqual(computePreviewFrameSize(1920, 1080, -90), { width: 72, height: 128 });
  assert.deepEqual(computePreviewFrameSize(1000, 1000, 180), { width: 128, height: 128 });
  assert.deepEqual(computePreviewFrameSize(0, 0, 0), { width: 176, height: 99 });
});

test('clampTooltipLeftPx keeps preview card inside bar horizontal bounds', () => {
  assert.equal(clampTooltipLeftPx(10, 1000, 200, 6), 6);
  assert.equal(clampTooltipLeftPx(995, 1000, 200, 6), 794);
  assert.equal(clampTooltipLeftPx(500, 1000, 200, 6), 400);
  assert.equal(clampTooltipLeftPx(50, 150, 180, 6), 6);
});

test('formatPreviewTimestamp formats mm:ss and hh:mm:ss cleanly', () => {
  assert.equal(formatPreviewTimestamp(0), '00:00');
  assert.equal(formatPreviewTimestamp(-10), '00:00');
  assert.equal(formatPreviewTimestamp(Number.NaN), '00:00');
  assert.equal(formatPreviewTimestamp(65.9), '01:05');
  assert.equal(formatPreviewTimestamp(3661), '1:01:01');
});

test('VideoFrameLruCache evicts least recently used entry when full and finds nearest entry', () => {
  const cache = new VideoFrameLruCache(2);
  cache.set('10', { dataUrl: 'a', width: 10, height: 10 });
  cache.set('30', { dataUrl: 'b', width: 10, height: 10 });
  assert.equal(cache.findNearest(14)?.dataUrl, 'a');
  assert.equal(cache.findNearest(25)?.dataUrl, 'b');
  assert.equal(cache.findNearest(50, 10), undefined);
  // Touch '10' so '30' becomes LRU
  assert.equal(cache.get('10')?.dataUrl, 'a');
  cache.set('40', { dataUrl: 'c', width: 10, height: 10 });
  assert.equal(cache.size, 2);
  assert.equal(cache.get('30'), undefined);
  assert.equal(cache.get('10')?.dataUrl, 'a');
  assert.equal(cache.get('40')?.dataUrl, 'c');

  // Re-setting existing key '10' promotes it over '40'
  cache.set('10', { dataUrl: 'a2', width: 12, height: 12 });
  cache.set('50', { dataUrl: 'd', width: 10, height: 10 });
  assert.equal(cache.get('40'), undefined);
  assert.equal(cache.get('10')?.dataUrl, 'a2');
});

test('buildPrewarmSeekTargets spaces anchor points evenly and skips very short clips', () => {
  assert.deepEqual(buildPrewarmSeekTargets(1.0, 9), []);
  const targets = buildPrewarmSeekTargets(100, 9);
  assert.equal(targets.length, 9);
  assert.equal(targets[0].bucketTime, 10);
  assert.equal(targets[4].bucketTime, 50);
  assert.equal(targets[8].bucketTime, 90);
});
