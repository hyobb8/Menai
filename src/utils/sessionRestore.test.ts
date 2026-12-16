import test from 'node:test';
import assert from 'node:assert/strict';
import {
  resolveInitialSessionTarget,
  serializeSessionState,
} from '../../menai-app/src/lib/sessionRestore';

test('resolveInitialSessionTarget restores active file across F5 reload when launchArg matches', () => {
  const raw = serializeSessionState('Z:\\FolderA\\first.mp4', 'Z:\\FolderB\\dropped.mp4');
  const res = resolveInitialSessionTarget('Z:\\FolderA\\first.mp4', raw);
  assert.deepEqual(res, {
    targetPath: 'Z:\\FolderB\\dropped.mp4',
    fallbackPath: 'Z:\\FolderA\\first.mp4',
  });
});

test('resolveInitialSessionTarget works when app launched with no CLI argument', () => {
  const raw = serializeSessionState(undefined, 'C:\\Photos\\pic.png');
  const res = resolveInitialSessionTarget(undefined, raw);
  assert.deepEqual(res, {
    targetPath: 'C:\\Photos\\pic.png',
    fallbackPath: null,
  });
});

test('resolveInitialSessionTarget ignores mismatched launchArg or malformed JSON', () => {
  const raw = serializeSessionState('C:\\old.mp4', 'C:\\next.mp4');
  assert.deepEqual(resolveInitialSessionTarget('C:\\new.mp4', raw), {
    targetPath: 'C:\\new.mp4',
    fallbackPath: null,
  });
  assert.deepEqual(resolveInitialSessionTarget('C:\\new.mp4', '{bad json'), {
    targetPath: 'C:\\new.mp4',
    fallbackPath: null,
  });
  assert.deepEqual(resolveInitialSessionTarget(undefined, null), {
    targetPath: null,
    fallbackPath: null,
  });
});
