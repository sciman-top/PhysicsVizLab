import { describe, expect, it } from 'vitest';
import { createStickySnapper } from './stickySnap';

describe('createStickySnapper (hysteresis + smooth-release)', () => {
  const cfg = { enterRadius: 0.25, exitRadius: 0.5, blendRadius: 1.2 };

  it('locks inside enterRadius and holds steadily across exitRadius despite jitter', () => {
    const snapper = createStickySnapper(cfg);
    const targets = [10, 20];

    // Outside enterRadius -> raw passes through untouched
    expect(snapper.step(9.7, targets)).toBe(9.7);

    // Enters 0.25 radius -> locks to 10
    expect(snapper.step(9.76, targets)).toBe(10);

    // Jitters back out to 9.6 (outside 0.25 enter, inside 0.50 exit) -> stays locked at 10
    expect(snapper.step(9.6, targets)).toBe(10);
    expect(snapper.step(10.49, targets)).toBe(10);
  });

  it('releases smoothly over [exitRadius, blendRadius] without step jumps and remains strictly monotone', () => {
    const snapper = createStickySnapper(cfg);
    const targets = [10];

    snapper.prime(10, targets);
    expect(snapper.step(10.5, targets)).toBe(10);

    let prev = 10;
    for (let raw = 10.52; raw <= 11.4; raw += 0.04) {
      const out = snapper.step(raw, targets);
      expect(out).toBeGreaterThanOrEqual(prev);
      // Max per-step jump stays tiny (no 0.5 cm sudden snap-back)
      expect(out - prev).toBeLessThan(0.15);
      prev = out;
    }

    // Past blendRadius -> tracks raw 1:1
    expect(snapper.step(11.4, targets)).toBeCloseTo(11.4, 9);
  });

  it('releases lock cleanly if the target disappears (e.g. focal length changed)', () => {
    const snapper = createStickySnapper(cfg);
    snapper.prime(10, [10, 20]);
    expect(snapper.step(10.3, [10, 20])).toBe(10);

    // Target 10 removed -> unlocks and follows raw
    expect(snapper.step(10.3, [12, 24])).toBe(10.3);
  });

  it('switches immediately to an adjacent dense target (< blendRadius away) when entering its enterRadius', () => {
    const snapper = createStickySnapper(cfg);
    const denseTargets = [10, 10.75]; // spacing 0.75 < blendRadius 1.2
    snapper.prime(10, denseTargets);
    expect(snapper.step(10.0, denseTargets)).toBe(10);
    // Moving directly onto 10.75 (outside exitRadius=0.5 of 10, inside enterRadius=0.25 of 10.75) snaps to 10.75
    expect(snapper.step(10.72, denseTargets)).toBe(10.75);
  });
});
