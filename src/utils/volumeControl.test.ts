import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_VOLUME_STEP,
  FINE_VOLUME_STEP,
  formatVolumeOsdLabel,
  normalizeVolume,
  readStoredVolume,
  stepVolume,
} from '../../menai-app/src/lib/volumeControl';

test('normalizeVolume clamps bounds and avoids floating-point drift', () => {
  assert.equal(normalizeVolume(1.5), 1);
  assert.equal(normalizeVolume(-0.2), 0);
  assert.equal(normalizeVolume(Number.NaN), 1);
  assert.equal(normalizeVolume(0.1 + 0.2), 0.3);
  assert.equal(readStoredVolume(null), 1);
  assert.equal(readStoredVolume('0.35'), 0.35);
});

test('stepVolume increments and decrements cleanly across mute boundaries', () => {
  assert.deepEqual(stepVolume(0.5, false, 'up', DEFAULT_VOLUME_STEP), {
    volume: 0.55,
    muted: false,
  });
  assert.deepEqual(stepVolume(0.98, false, 'up', DEFAULT_VOLUME_STEP), {
    volume: 1,
    muted: false,
  });
  assert.deepEqual(stepVolume(0.1, false, 'down', DEFAULT_VOLUME_STEP), {
    volume: 0.05,
    muted: false,
  });
  assert.deepEqual(stepVolume(0.05, false, 'down', DEFAULT_VOLUME_STEP), {
    volume: 0,
    muted: true,
  });
});

test('stepVolume unmutes on up and preserves mute on down while muted', () => {
  assert.deepEqual(stepVolume(0.6, true, 'up', DEFAULT_VOLUME_STEP), {
    volume: 0.65,
    muted: false,
  });
  assert.deepEqual(stepVolume(0, true, 'up', DEFAULT_VOLUME_STEP), {
    volume: 0.05,
    muted: false,
  });
  assert.deepEqual(stepVolume(0.6, true, 'down', FINE_VOLUME_STEP), {
    volume: 0.6,
    muted: true,
  });
});

test('formatVolumeOsdLabel formats muted and percentage states cleanly', () => {
  assert.equal(formatVolumeOsdLabel(0.75, false), '75%');
  assert.equal(formatVolumeOsdLabel(0.75, true), '음소거');
  assert.equal(formatVolumeOsdLabel(0, false), '음소거');
});
