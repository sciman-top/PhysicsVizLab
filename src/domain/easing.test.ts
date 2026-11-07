import { describe, expect, it } from 'vitest';
import { EASING_NAMES, ease } from './easing';
// The production tool is plain ESM, but it imports this very module. That is the
// point of the test below: the ease used to render the film is *this* one.
import { easedShotProgress } from '../../tools/storyboard/runtime.mjs';

describe('ease', () => {
  it.each(EASING_NAMES.map((name) => [name] as const))('%s hits endpoints', (name) => {
    expect(ease(name, 0)).toBe(0);
    expect(ease(name, 1)).toBe(1);
  });

  it.each(EASING_NAMES.map((name) => [name] as const))('%s is monotonic non-decreasing', (name) => {
    let previous = -1;
    for (let i = 0; i <= 100; i += 1) {
      const value = ease(name, i / 100);
      expect(value).toBeGreaterThanOrEqual(previous);
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThanOrEqual(1);
      previous = value;
    }
  });

  it('clamps out-of-range input', () => {
    expect(ease('easeOutCubic', -0.5)).toBe(0);
    expect(ease('easeOutCubic', 1.5)).toBe(1);
  });

  it('easeInOut variants are point-symmetric about (0.5, 0.5)', () => {
    for (const name of ['easeInOutQuad', 'easeInOutCubic'] as const) {
      expect(ease(name, 0.25) + ease(name, 0.75)).toBeCloseTo(1, 12);
      expect(ease(name, 0.4) + ease(name, 0.6)).toBeCloseTo(1, 12);
    }
  });

  it('linear is the identity', () => {
    expect(ease('linear', 0.37)).toBeCloseTo(0.37, 12);
  });
});

describe('the production capture tool uses this module, not a copy', () => {
  // Regression for a real defect: `tools/storyboard/runtime.mjs` carried its own
  // `easingValue()` while this module was referenced by nothing but its own test.
  // The animatic therefore rendered with an untested duplicate, and editing the
  // documented source of truth changed nothing on screen.
  it('passes the real `ease` through when easing a shot', () => {
    const shots = [{ durationSeconds: 4, easing: 'easeInOutCubic' }];
    const seen: Array<[string, number]> = [];
    let result: number | undefined;
    for (const progress of [0, 0.25, 0.5, 1]) {
      result = easedShotProgress(progress, 4, shots, (name: string, value: number) => {
        seen.push([name, value]);
        return ease(name as (typeof EASING_NAMES)[number], value);
      });
      expect(result).toBeCloseTo(ease('easeInOutCubic', progress), 12);
    }
    expect(result).toBe(1);
    expect(seen.map(([name]) => name)).toEqual(['easeInOutCubic', 'easeInOutCubic', 'easeInOutCubic', 'easeInOutCubic']);
  });

  it('rejects an easing name that is not declared in this module', () => {
    expect(() => easedShotProgress(0.5, 4, [{ durationSeconds: 4, easing: 'easeInOutBounce' }]))
      .toThrow(/Unsupported storyboard easing/);
  });

  it('splits a multi-shot timeline at the declared durations', () => {
    const shots = [
      { durationSeconds: 2, easing: 'linear' },
      { durationSeconds: 2, easing: 'linear' },
    ];
    expect(easedShotProgress(0, 4, shots)).toBeCloseTo(0);
    expect(easedShotProgress(0.5, 4, shots)).toBeCloseTo(0.5);
    expect(easedShotProgress(1, 4, shots)).toBeCloseTo(1);
  });
});
