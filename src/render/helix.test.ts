import { describe, expect, it } from 'vitest';
import { helixPoint, type HelixConfig } from './helix';

const config: HelixConfig = { length: 7, radius: 1.25, turns: 14, samples: 700 };

describe('helixPoint', () => {
  it('keeps endpoints on the axis ends and preserves radius', () => {
    const start = helixPoint(0, config);
    const end = helixPoint(1, config);
    expect(start.x).toBe(-3.5);
    expect(end.x).toBe(3.5);
    expect(Math.hypot(start.y, start.z)).toBeCloseTo(config.radius);
    expect(Math.hypot(end.y, end.z)).toBeCloseTo(config.radius);
  });

  it('is continuous at adjacent samples', () => {
    const a = helixPoint(0.5, config);
    const b = helixPoint(0.5001, config);
    expect(a.distanceTo(b)).toBeLessThan(0.02);
  });
});
