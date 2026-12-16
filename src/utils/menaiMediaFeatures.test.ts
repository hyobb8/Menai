import test from 'node:test';
import assert from 'node:assert/strict';
import {
  findActiveCues,
  isSubtitleFilePath,
  parseSubtitleContent,
} from '../../menai-app/src/lib/subtitles';
import {
  findActiveLrcLineIndex,
  isLyricsFilePath,
  parseLrcContent,
} from '../../menai-app/src/lib/lrcParser';
import {
  cycleRepeatMode,
  pickNextPlayableIndex,
  shouldNativeLoopCurrentMedia,
} from '../../menai-app/src/lib/playbackOrder';

test('subtitles parses SRT, VTT, ASS, and SMI and honors sync offset', () => {
  assert.equal(isSubtitleFilePath('D:/Movies/test.srt'), true);
  assert.equal(isSubtitleFilePath('D:/Movies/test.SMI'), true);
  assert.equal(isSubtitleFilePath('D:/Movies/test.mp4'), false);

  const srt = `1
00:00:01,000 --> 00:00:03,500
<i>안녕하세요</i>
두 번째 줄

2
00:00:05,000 --> 00:00:07,000
다음 대사`;
  const srtCues = parseSubtitleContent(srt, 'sample.srt');
  assert.equal(srtCues.length, 2);
  assert.equal(srtCues[0].text, '안녕하세요\n두 번째 줄');
  assert.equal(findActiveCues(srtCues, 2.0, 0).length, 1);
  // Delayed by +1.5s -> cue 1 (1s..3.5s) plays at 2.5s..5.0s
  assert.equal(findActiveCues(srtCues, 1.5, 1.5).length, 0);
  assert.equal(findActiveCues(srtCues, 4.0, 1.5).length, 1);

  const vtt = `WEBVTT

00:10.000 --> 00:12.500 align:middle
WebVTT 테스트`;
  const vttCues = parseSubtitleContent(vtt, 'clip.vtt');
  assert.equal(vttCues.length, 1);
  assert.equal(vttCues[0].startMs, 10000);
  assert.equal(vttCues[0].text, 'WebVTT 테스트');

  const ass = `[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
Dialogue: 0,0:00:02.50,0:00:05.00,Default,,0,0,0,,{\\an8}ASS 자막\\N줄바꿈`;
  const assCues = parseSubtitleContent(ass, 'anime.ass');
  assert.equal(assCues.length, 1);
  assert.equal(assCues[0].startMs, 2500);
  assert.equal(assCues[0].text, 'ASS 자막\n줄바꿈');

  const smi = `<SAMI><BODY>
<SYNC Start=1000><P Class=KRCC>첫 번째 문장<br>둘째 줄
<SYNC Start=3000><P Class=KRCC>&nbsp;
<SYNC Start=5000><P Class=KRCC>두 번째 문장
</BODY></SAMI>`;
  const smiCues = parseSubtitleContent(smi, 'drama.smi');
  assert.equal(smiCues.length, 2);
  assert.equal(smiCues[0].endMs, 3000);
  assert.equal(smiCues[0].text, '첫 번째 문장\n둘째 줄');
  assert.equal(smiCues[1].startMs, 5000);
});

test('lrcParser handles multi-timestamp lines, offset, and unsynced lyrics', () => {
  assert.equal(isLyricsFilePath('song.LRC'), true);
  assert.equal(isLyricsFilePath('song.mp3'), false);

  const lrc = `[ti:Test Song]
[offset:500]
[00:10.00][01:00.00]후렴 가사
[00:20.50]두 번째 소절`;
  const parsed = parseLrcContent(lrc);
  assert.equal(parsed.isSynced, true);
  assert.equal(parsed.offsetMs, 500);
  assert.equal(parsed.lines.length, 3);
  assert.equal(parsed.lines[2].timeSec, 60);
  // At 9.6s + 0.5s offset => 10.1s => index 0 active
  assert.equal(findActiveLrcLineIndex(parsed.lines, 9.6, parsed.offsetMs), 0);
  assert.equal(findActiveLrcLineIndex(parsed.lines, 20.1, parsed.offsetMs), 1);

  const plain = parseLrcContent('첫째 줄\n둘째 줄');
  assert.equal(plain.isSynced, false);
  assert.equal(plain.lines.length, 2);
});

test('playbackOrder repeats, shuffles, and skips non-playable image entries', () => {
  assert.equal(cycleRepeatMode('none'), 'one');
  assert.equal(cycleRepeatMode('one'), 'all');
  assert.equal(cycleRepeatMode('all'), 'none');

  const mixed = [
    { type: 'image' as const },
    { type: 'video' as const },
    { type: 'image' as const },
    { type: 'audio' as const },
    { type: 'image' as const },
  ];

  assert.equal(pickNextPlayableIndex(mixed, 1, 'none', false), null);
  assert.equal(pickNextPlayableIndex(mixed, 1, 'one', false), 1);
  // From video at index 1 -> skips image at 2 -> goes to audio at 3
  assert.equal(pickNextPlayableIndex(mixed, 1, 'all', false), 3);
  // Wraps around from audio at 3 -> skips image 4,0 -> goes to video at 1
  assert.equal(pickNextPlayableIndex(mixed, 3, 'all', false), 1);
  // Shuffle avoids current playable index when multiple playable exist
  assert.equal(pickNextPlayableIndex(mixed, 1, 'all', true, () => 0.1), 3);

  // Single playable track in 'all' repeat mode still returns its own index and enables native loop
  const singleAudio = [{ type: 'audio' as const }];
  const singleWithImages = [
    { type: 'image' as const },
    { type: 'video' as const },
    { type: 'image' as const },
  ];
  assert.equal(pickNextPlayableIndex(singleAudio, 0, 'all', false), 0);
  assert.equal(pickNextPlayableIndex(singleWithImages, 1, 'all', true), 1);
  assert.equal(shouldNativeLoopCurrentMedia(singleAudio, 0, 'none'), false);
  assert.equal(shouldNativeLoopCurrentMedia(singleAudio, 0, 'one'), true);
  assert.equal(shouldNativeLoopCurrentMedia(singleAudio, 0, 'all'), true);
  assert.equal(shouldNativeLoopCurrentMedia(singleWithImages, 1, 'all'), true);
  assert.equal(shouldNativeLoopCurrentMedia(singleWithImages, 0, 'all'), false);
  assert.equal(shouldNativeLoopCurrentMedia(mixed, 1, 'all'), false);
  assert.equal(shouldNativeLoopCurrentMedia(mixed, 1, 'one'), true);
});
