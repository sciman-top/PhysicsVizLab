import { describe, expect, it } from 'vitest';
import { prefersReducedMotion } from './reducedMotion';

describe('prefersReducedMotion', () => {
  it('follows the OS preference reported by the matcher', () => {
    expect(prefersReducedMotion({ matches: true })).toBe(true);
    expect(prefersReducedMotion({ matches: false })).toBe(false);
  });

  it('treats a missing matcher (no window, no matchMedia) as motion allowed', () => {
    expect(prefersReducedMotion(null)).toBe(false);
  });

  it('does not throw in a bare Node environment', () => {
    expect(typeof window).toBe('undefined');
    expect(prefersReducedMotion()).toBe(false);
  });
});
