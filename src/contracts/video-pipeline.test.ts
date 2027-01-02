import { describe, expect, it } from 'vitest';
// @ts-expect-error Untyped ESM CLI module tested directly by Vitest
import { applyEasing, escapeFfmpegFilterPath, evalTrack, fmtAssTime, parseArgs } from '../../tools/video/render-lesson-video.mjs';

describe('lesson video renderer core helpers', () => {
  it('supports linear, easeIn, easeOut, easeInOut, and hold easing modes', () => {
    expect(applyEasing(0.5, 'linear')).toBeCloseTo(0.5, 6);
    expect(applyEasing(0.5, 'hold')).toBe(0);
    expect(applyEasing(0.5, 'easeIn')).toBeCloseTo(0.125, 6);
    expect(applyEasing(0.5, 'easeOut')).toBeCloseTo(0.875, 6);
    expect(applyEasing(0.5, 'easeInOut')).toBeCloseTo(0.5, 6);
  });

  it('evaluates linear tracks, hold steps, vec3 tracks, and zero-width jumps deterministically', () => {
    const linearTrack = [
      { at: 0.0, value: 40, easing: 'linear' },
      { at: 1.0, value: 20 },
    ];
    expect(evalTrack(linearTrack, 0.25)).toBeCloseTo(35, 3);
    expect(evalTrack(linearTrack, 0.5)).toBeCloseTo(30, 3);

    const holdTrack = [
      { at: 0.0, value: 6.4, easing: 'hold' },
      { at: 0.5, value: 36.0, easing: 'linear' },
      { at: 1.0, value: 16.0 },
    ];
    expect(evalTrack(holdTrack, 0.49)).toBe(6.4);
    expect(evalTrack(holdTrack, 0.5)).toBe(36.0);
    expect(evalTrack(holdTrack, 0.75)).toBeCloseTo(26.0, 3);

    // Zero-width duplicate timestamp: later-declared keyframe wins cleanly
    const dupTrack = [
      { at: 0.0, value: 10, easing: 'linear' },
      { at: 0.5, value: 20 },
      { at: 0.5, value: 50, easing: 'linear' },
      { at: 1.0, value: 100 },
    ];
    expect(evalTrack(dupTrack, 0.5)).toBe(50);
    expect(evalTrack(dupTrack, 0.75)).toBeCloseTo(75, 3);

    const vecTrack = [
      { at: 0.0, value: [0, 0, 10], easing: 'linear' },
      { at: 1.0, value: [10, 4, 20] },
    ];
    expect(evalTrack(vecTrack, 0.5)).toEqual([5, 2, 15]);
  });

  it('formats ASS timestamps and escapes Windows paths for FFmpeg filtergraphs', () => {
    expect(fmtAssTime(0)).toBe('0:00:00.00');
    expect(fmtAssTime(65.432)).toBe('0:01:05.43');
    expect(escapeFfmpegFilterPath("D:\\CODE\\a'b\\sub.ass")).toBe("D\\:/CODE/a\\'b/sub.ass");
  });

  it('parses valid CLI flags cleanly', () => {
    const parsed = parseArgs([
      'node',
      'render-lesson-video.mjs',
      '--timeline',
      'tl.json',
      '--out',
      'out.mp4',
      '--subtitle-mode',
      'ass',
      '--encoder',
      'auto',
      '--no-static-reuse',
    ]);
    expect(parsed.subtitleMode).toBe('ass');
    expect(parsed.encoder).toBe('auto');
    expect(parsed.staticReuse).toBe(false);
  });
});
