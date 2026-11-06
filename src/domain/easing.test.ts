import { describe, expect, it } from 'vitest';
import { EASING_NAMES, ease } from './easing';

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
