import { describe, expect, it } from 'vitest';
import { assertPictureBandMotion, identicalRunLengths } from '../../tools/storyboard/lib/motion.mjs';
import type { PictureBandStats, SceneMotion } from '../../tools/storyboard/lib/motion.mjs';

/**
 * The picture-band gate exists because the full-frame counters cannot fail.
 *
 * Every test here is a case the old gate scored as "motion present" while the
 * picture was standing still (or the reverse). Without these, `0.817` vs `1.000`
 * would be indistinguishable from a threshold that is simply never reached.
 */

const MOTION: SceneMotion = {
  expected: true,
  minUniqueFrames: 2,
  minUniqueFrameRatio: 0.9,
  maxConsecutiveDuplicateFrames: 1,
};

function stats(hashes: readonly string[]): PictureBandStats {
  const runs = identicalRunLengths(hashes);
  const uniqueFrameCount = new Set(hashes).size;
  return { uniqueFrameCount, uniqueFrameRatio: uniqueFrameCount / hashes.length, ...runs };
}

describe('picture-band motion gate', () => {
  it('accepts isolated repeated frames (a subject occluded behind the winding)', () => {
    // The real rheostat shape: 12 frames share one occlusion state, but they are
    // NOT adjacent, so the picture never sits still for two frames in a row.
    const occluded = [2, 5, 8, 21, 24, 27, 30, 33, 36, 52, 55, 58];
    const hashes = Array.from({ length: 60 }, (_, index) =>
      occluded.includes(index) ? 'occluded' : `f${index}`);
    const measured = stats(hashes);
    // 60 frames collapse to 49 distinct picture states: 11 repeats spread over
    // the shot, which is exactly the measured 0.817.
    expect(measured.uniqueFrameCount).toBe(49);
    expect(measured.uniqueFrameRatio).toBeCloseTo(0.8167, 4);
    expect(measured.identicalRuns).toBe(0);
    expect(measured.identicalFrames).toBe(0);
    expect(measured.longestIdenticalRun).toBe(1);
    expect(measured.firstEqualsLast).toBe(false);
    expect(() => assertPictureBandMotion(
      'rheostat',
      { ...MOTION, pictureBand: { minUniqueFrameRatio: 0.8, maxIdenticalRun: 1 } },
      measured,
    )).not.toThrow();
  });

  it('rejects the same scene if it used the default 0.9 ratio', () => {
    // This is the regression guard for ADR-034: a blanket 0.9 threshold would
    // have called correct occlusion a defect.
    const hashes = Array.from({ length: 60 }, (_, index) =>
      [2, 5, 8, 21, 24, 27, 30, 33, 36, 52, 55, 58].includes(index) ? `occluded` : `f${index}`);
    expect(() => assertPictureBandMotion('rheostat', MOTION, stats(hashes)))
      .toThrow(/unique frame ratio 0\.817 is below 0\.9/);
  });

  it('rejects a contiguous freeze, which an averaged ratio would hide', () => {
    // 144 frames, only the middle 12 frozen. Unique ratio is still 0.917, so the
    // ratio test alone passes — the run-length test is what catches it.
    const hashes = Array.from({ length: 144 }, (_, index) =>
      index >= 60 && index < 72 ? 'frozen' : `f${index}`);
    const measured = stats(hashes);
    expect(measured.uniqueFrameRatio).toBeGreaterThan(0.9);
    expect(measured.longestIdenticalRun).toBe(12);
    expect(() => assertPictureBandMotion(
      'joule',
      { ...MOTION, pictureBand: { minUniqueFrameRatio: 0.9, maxIdenticalRun: 2 } },
      measured,
    )).toThrow(/longest run of pixel-identical picture frames is 12/);
  });

  it('rejects a still picture that repeats first and last frame', () => {
    const hashes = ['a', 'b', 'c', 'a'];
    expect(() => assertPictureBandMotion(
      'still',
      { ...MOTION, pictureBand: { minUniqueFrameRatio: 0.5, maxIdenticalRun: 4 } },
      stats(hashes),
    )).toThrow(/identical at first and last frame/);
  });

  it('opts a deliberately still shot out of the gate', () => {
    const hashes = Array.from({ length: 30 }, () => 'still');
    expect(() => assertPictureBandMotion('title-card', { expected: false }, stats(hashes))).not.toThrow();
  });

  it('counts the longest run, not the number of repeats', () => {
    // Two separate 3-frame freezes: identicalRuns must be 2, longest 3.
    const hashes = ['a', 'a', 'a', 'b', 'c', 'c', 'c', 'd'];
    const measured = identicalRunLengths(hashes);
    expect(measured.identicalRuns).toBe(2);
    expect(measured.longestIdenticalRun).toBe(3);
    expect(measured.identicalFrames).toBe(4);
  });

  it('scales contiguous run tolerance proportionally when rendering at higher media fps', () => {
    // At 30 fps vs 12 fps animatic baseline (2.5x), a ~65 ms helix-back
    // occlusion naturally spans 2 adjacent frames (run = 2) while remaining
    // shorter than a single 12 fps interval (83 ms). A 3-frame stall still fails.
    const twoFrameOcclusion = Array.from({ length: 150 }, (_, index) =>
      index === 44 || index === 45 ? 'occluded' : `f${index}`);
    const rheoMotion = { ...MOTION, pictureBand: { minUniqueFrameRatio: 0.8, maxIdenticalRun: 1 } };
    expect(() => assertPictureBandMotion('rheostat 30fps', rheoMotion, stats(twoFrameOcclusion), {
      fps: 30,
      baselineFps: 12,
    })).not.toThrow();

    // Same 2-frame run at 12 fps baseline still fails.
    expect(() => assertPictureBandMotion('rheostat 12fps', rheoMotion, stats(twoFrameOcclusion), {
      fps: 12,
      baselineFps: 12,
    })).toThrow(/longest run of pixel-identical picture frames is 2/);

    // A 3-frame contiguous freeze still fails at 30 fps (effective limit = 2).
    const threeFrameFreeze = Array.from({ length: 150 }, (_, index) =>
      index >= 44 && index <= 46 ? 'frozen' : `f${index}`);
    expect(() => assertPictureBandMotion('rheostat 30fps freeze', rheoMotion, stats(threeFrameFreeze), {
      fps: 30,
      baselineFps: 12,
    })).toThrow(/longest run of pixel-identical picture frames is 3/);
  });
});
