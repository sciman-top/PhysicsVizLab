import { describe, expect, it } from 'vitest';
import { contactSnapTolerance, contactU, createActiveHelixMesh, helixPoint, type HelixConfig } from './helix';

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

  it('creates an active tube only for the requested path interval', () => {
    const partial = createActiveHelixMesh(config, 0.25, 0.75);
    partial.geometry.computeBoundingBox();
    expect(partial.geometry.boundingBox?.min.x).toBeGreaterThanOrEqual(-1.79);
    expect(partial.geometry.boundingBox?.max.x).toBeLessThanOrEqual(1.79);
    expect(partial.name).toBe('ActiveWireSegment');
  });
});

describe('contactU', () => {
  it('snaps the highlight end onto a top-of-coil crossing the slider can touch', () => {
    const turns = 26;
    for (const p of [0, 0.13, 0.25, 0.42, 0.5, 0.75, 0.9, 1]) {
      const u = contactU(p, turns);
      const point = helixPoint(u, { ...config, turns });
      // Top of the coil: y = +radius, z = 0.
      expect(point.y).toBeCloseTo(config.radius, 6);
      expect(point.z).toBeCloseTo(0, 6);
      // Never further than half a turn pitch from the ideal position.
      expect(Math.abs(u - p)).toBeLessThanOrEqual(contactSnapTolerance(turns) + 1e-12);
    }
  });

  it('regression guard: the raw slider position lands off the contactable arc', () => {
    const turns = 26;
    for (const p of [0.25, 0.75]) {
      const raw = helixPoint(p, { ...config, turns });
      expect(raw.y).toBeCloseTo(-config.radius, 6); // bottom of the coil
      const snapped = helixPoint(contactU(p, turns), { ...config, turns });
      expect(snapped.y).toBeCloseTo(config.radius, 6); // top, where the tongue is
    }
  });

  it('clamps out-of-range input and rejects degenerate turn counts', () => {
    expect(contactU(-0.5, 26)).toBe(0);
    expect(contactU(1.5, 26)).toBe(1);
    expect(() => contactU(0.5, 0)).toThrow(RangeError);
  });
});
