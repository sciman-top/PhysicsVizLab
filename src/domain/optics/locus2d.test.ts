import { describe, expect, it } from 'vitest';
import {
  computeLocus2DRays,
  getShape2DVertices,
  LOCUS_SHAPE_DIMENSIONS_CM,
  sampleShape2DLocusPolylines,
  sampleShape2DPoint,
} from './locus2d.ts';

describe('locus2d pure geometric optics solver', () => {
  it('maps square corners to an inverted trapezoid when u > f', () => {
    const f = 10;
    const u = 20;
    const a = LOCUS_SHAPE_DIMENSIONS_CM.squareHalfSide;
    const verts = getShape2DVertices('square', u);
    expect(verts).toHaveLength(4);

    // Back-top corner (-u - a, +a) -> smaller |m|
    const backRays = computeLocus2DRays(verts[0]!, f, -60, 60);
    // Front-top corner (-u + a, +a) -> larger |m|
    const frontRays = computeLocus2DRays(verts[1]!, f, -60, 60);

    expect(backRays.imageType).toBe('real');
    expect(frontRays.imageType).toBe('real');
    expect(backRays.imagePoint!.x).toBeCloseTo((f * (-u - a)) / (-u - a + f), 5);
    expect(frontRays.imagePoint!.x).toBeCloseTo((f * (-u + a)) / (-u + a + f), 5);
    // Front edge is magnified more than back edge (trapezoid widens to the right)
    expect(Math.abs(frontRays.imagePoint!.y)).toBeGreaterThan(Math.abs(backRays.imagePoint!.y));
    expect(frontRays.imagePoint!.x).toBeGreaterThan(backRays.imagePoint!.x);
  });

  it('produces virtual backward extensions when luminous point is inside focus (u_local < f)', () => {
    const f = 10;
    const pt = { x: -5, y: 2 };
    const rays = computeLocus2DRays(pt, f, -60, 60);
    expect(rays.imageType).toBe('virtual');
    expect(rays.imagePoint).not.toBeNull();
    expect(rays.imagePoint!.x).toBeCloseTo(-10, 5);
    expect(rays.imagePoint!.y).toBeCloseTo(4, 5);
    expect(rays.parallelExtension).not.toBeNull();
    expect(rays.centerExtension).not.toBeNull();
    expect(rays.parallelExtension!.end.x).toBeCloseTo(-10, 5);
    expect(rays.centerExtension!.end.x).toBeCloseTo(-10, 5);
  });

  it('returns no image point at the focal plane singularity x = -f', () => {
    const f = 10;
    const rays = computeLocus2DRays({ x: -10, y: 3 }, f, -60, 60);
    expect(rays.imageType).toBe('none');
    expect(rays.imagePoint).toBeNull();
    expect(rays.localMagnification).toBeNull();
  });

  it('splits circle locus into real and virtual branches when circle straddles x = -f', () => {
    const f = 10;
    const u = 10; // circle spans [-13, -7], straddling x = -10
    const polylines = sampleShape2DLocusPolylines('circle', u, f, 1, 360, 200);
    const hasReal = polylines.some((p) => p.imageType === 'real' && p.points.length > 5);
    const hasVirtual = polylines.some((p) => p.imageType === 'virtual' && p.points.length > 5);
    expect(hasReal).toBe(true);
    expect(hasVirtual).toBe(true);
  });

  it('samples continuous closed perimeter for equilateral triangle', () => {
    const p0 = sampleShape2DPoint('triangle', 20, 0);
    const p1 = sampleShape2DPoint('triangle', 20, 1);
    expect(p0.x).toBeCloseTo(p1.x, 5);
    expect(p0.y).toBeCloseTo(p1.y, 5);
  });

  it('assigns distinct edgeIndex per edge for square (0..3) and triangle (0..2)', () => {
    const sqPolys = sampleShape2DLocusPolylines('square', 20, 10, 1, 360, 200);
    const sqEdges = new Set(sqPolys.map((p) => p.edgeIndex));
    expect(sqEdges).toEqual(new Set([0, 1, 2, 3]));

    const triPolys = sampleShape2DLocusPolylines('triangle', 20, 10, 1, 360, 200);
    const triEdges = new Set(triPolys.map((p) => p.edgeIndex));
    expect(triEdges).toEqual(new Set([0, 1, 2]));
  });

  it('inserts exact shared polygon corner when scanning past an edge boundary and rejects penetrating vertices', () => {
    const sqPartial = sampleShape2DLocusPolylines('square', 20, 10, 0.37, 100, 200);
    expect(sqPartial.length).toBe(2);
    const endOfEdge0 = sqPartial[0]!.points[sqPartial[0]!.points.length - 1]!;
    const startOfEdge1 = sqPartial[1]!.points[0]!;
    expect(endOfEdge0.x).toBeCloseTo(startOfEdge1.x, 6);
    expect(endOfEdge0.y).toBeCloseTo(startOfEdge1.y, 6);

    // Circle of radius 3 cm placed at u = 1 cm penetrates x >= 0; only x <= -0.05 cm incident points map
    const penetrating = sampleShape2DLocusPolylines('circle', 1, 10, 1, 180, 200);
    for (const poly of penetrating) {
      for (const pt of poly.points) {
        expect(pt.x).toBeLessThan(0);
      }
    }
    expect(() => computeLocus2DRays({ x: -15, y: 2 }, 0, -50, 50)).toThrow(RangeError);
  });

  it('rejects penetrating or non-finite points in computeLocus2DRays and adapts focal clip for small f', () => {
    for (const pt of [
      { x: 0, y: 2 },
      { x: 1.5, y: 2 },
      { x: -0.01, y: 1 },
    ]) {
      const rays = computeLocus2DRays(pt, 10, -60, 60);
      expect(rays.imageType).toBe('none');
      expect(rays.imagePoint).toBeNull();
      expect(rays.localMagnification).toBeNull();
    }
    expect(() => computeLocus2DRays({ x: Number.NaN, y: 1 }, 10, -60, 60)).toThrow(RangeError);

    // Reduced-eye small focal length f = 1.4 cm uses adaptive clip eps (~0.021 cm, not 0.08 cm)
    const smallF = sampleShape2DLocusPolylines('circle', 4.5, 1.4, 1, 360, 200);
    expect(smallF.some((p) => p.imageType === 'real' && p.points.length > 5)).toBe(true);

    // Segment crossing viewport whose both sampled endpoints lie outside maxCoordCm:
    // At u = 4, f = 10, square right vertical edge (x = -1.2, y = ±2.8) maps to (-1.364, ±3.182),
    // both outside [-3, 3]^2 while the connecting segment crosses straight through x = -1.364, y ∈ [-3, 3].
    const crossingBound = sampleShape2DLocusPolylines('square', 4, 10, 1, 4, 3);
    expect(crossingBound.some((p) => p.imageType === 'virtual' && p.points.length === 2)).toBe(true);
    expect(() => sampleShape2DLocusPolylines('circle', Number.NaN, 10)).toThrow(RangeError);
    expect(() => sampleShape2DLocusPolylines('circle', 0, 10)).toThrow(RangeError);
  });
});
