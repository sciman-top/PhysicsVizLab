/**
 * Pure 2D cross-sectional geometric optics locus solver for convex lens imaging.
 *
 * Zero DOM / Canvas / React / Three.js dependencies (`eslint.config.js` domain rule).
 * Reuses `mapPointThinLens3D` and `MODE_B_OBJECT_GEOMETRY` as single source of truth
 * for thin-lens projective mapping and object dimensions.
 */

import { SPHERE_RADIUS_CM } from './presets.ts';
import {
  adaptiveFocalClipEps,
  LENS_INCIDENT_EPS_CM,
  mapPointThinLens3D,
  MODE_B_OBJECT_GEOMETRY,
  SINGULARITY_EPS_CM,
} from './thinLens3d.ts';

export type LocusShape2D = 'square' | 'triangle' | 'circle';

export interface Point2D {
  readonly x: number;
  readonly y: number;
}

export interface Segment2D {
  readonly start: Point2D;
  readonly end: Point2D;
}

export interface Locus2DRayState {
  readonly objectPoint: Point2D;
  readonly imagePoint: Point2D | null;
  readonly imageType: 'real' | 'virtual' | 'none';
  /** Local lateral magnification m = -v_local / u_local (null at u_local = f). */
  readonly localMagnification: number | null;
  /** Parallel-to-axis ray: incident (x0, y0) -> (0, y0). */
  readonly parallelIncident: Segment2D;
  /** Parallel-to-axis ray: refracted from (0, y0) through F2(f, 0) to right viewport bound. */
  readonly parallelRefracted: Segment2D;
  /** Dashed extension of refracted parallel ray (virtual backward to P', or post-focus continuation). */
  readonly parallelExtension: Segment2D | null;
  /** Through-optical-center ray: incident (x0, y0) -> (0, 0). */
  readonly centerIncident: Segment2D;
  /** Through-optical-center ray: refracted from (0, 0) to right viewport bound. */
  readonly centerRefracted: Segment2D;
  /** Dashed backward extension of center ray when image is virtual (u_local < f). */
  readonly centerExtension: Segment2D | null;
}

export interface LocusPolyline2D {
  readonly imageType: 'real' | 'virtual';
  readonly edgeIndex: number;
  readonly points: readonly Point2D[];
}

export const LOCUS_SHAPE_DIMENSIONS_CM = {
  squareHalfSide: MODE_B_OBJECT_GEOMETRY.cube.bodyFrontExtentCm, // 2.8 cm (side = 5.6 cm)
  triangleHalfBase: MODE_B_OBJECT_GEOMETRY.cone.bodyFrontExtentCm, // 3.0 cm (side = 6.0 cm)
  circleRadius: SPHERE_RADIUS_CM, // 3.0 cm
} as const;

function wrapUnitT(t: number): number {
  if (!Number.isFinite(t)) return 0;
  const mod = t % 1;
  return mod < 0 ? mod + 1 : mod;
}

function lerpPoint(a: Point2D, b: Point2D, alpha: number): Point2D {
  return {
    x: a.x + (b.x - a.x) * alpha,
    y: a.y + (b.y - a.y) * alpha,
  };
}

/**
 * Returns the polygon vertices (in cm) for `'square'` or `'triangle'`, centered at `(-objectDistanceCm, 0)`.
 */
export function getShape2DVertices(
  shape: Exclude<LocusShape2D, 'circle'>,
  objectDistanceCm: number,
): readonly Point2D[] {
  const cx = -objectDistanceCm;
  if (shape === 'square') {
    const a = LOCUS_SHAPE_DIMENSIONS_CM.squareHalfSide;
    return [
      { x: cx - a, y: a },
      { x: cx + a, y: a },
      { x: cx + a, y: -a },
      { x: cx - a, y: -a },
    ];
  }
  const halfBase = LOCUS_SHAPE_DIMENSIONS_CM.triangleHalfBase;
  const height = halfBase * Math.sqrt(3);
  const yTop = (2 / 3) * height;
  const yBottom = -(1 / 3) * height;
  return [
    { x: cx, y: yTop },
    { x: cx + halfBase, y: yBottom },
    { x: cx - halfBase, y: yBottom },
  ];
}

/**
 * Samples a point on the 2D shape perimeter at normalized progress `t` in `[0, 1]`.
 */
export function sampleShape2DPoint(
  shape: LocusShape2D,
  objectDistanceCm: number,
  t: number,
): Point2D {
  const u = wrapUnitT(t);
  if (shape === 'circle') {
    const r = LOCUS_SHAPE_DIMENSIONS_CM.circleRadius;
    // Start at top (0, +r) and move clockwise so orientation matches square & triangle
    const angle = Math.PI * 0.5 - u * Math.PI * 2;
    return {
      x: -objectDistanceCm + r * Math.cos(angle),
      y: r * Math.sin(angle),
    };
  }
  const verts = getShape2DVertices(shape, objectDistanceCm);
  const n = verts.length;
  const scaled = u * n;
  const idx = Math.min(n - 1, Math.floor(scaled));
  const localAlpha = scaled - idx;
  const p0 = verts[idx]!;
  const p1 = verts[(idx + 1) % n]!;
  return lerpPoint(p0, p1, localAlpha);
}

/**
 * Computes the two principal rays (parallel-to-axis and through-optical-center),
 * their dashed extensions, and the conjugate image point for a luminous point `(x0, y0)`.
 */
export function computeLocus2DRays(
  point: Point2D,
  focalLengthCm: number,
  xMinCm: number,
  xMaxCm: number,
): Locus2DRayState {
  if (!Number.isFinite(focalLengthCm) || focalLengthCm <= 0) {
    throw new RangeError('focalLengthCm must be positive and finite');
  }
  const { x: x0, y: y0 } = point;
  if (
    !Number.isFinite(x0) ||
    !Number.isFinite(y0) ||
    !Number.isFinite(xMinCm) ||
    !Number.isFinite(xMaxCm)
  ) {
    throw new RangeError('point coordinates and viewport bounds must be finite');
  }

  const parallelIncident: Segment2D = {
    start: { x: x0, y: y0 },
    end: { x: 0, y: y0 },
  };
  const centerIncident: Segment2D = {
    start: { x: x0, y: y0 },
    end: { x: 0, y: 0 },
  };

  // Refracted parallel ray: passes through (0, y0) and F2(f, 0), slope = -y0 / f
  const parallelSlope = -y0 / focalLengthCm;
  const parallelRightY = y0 + parallelSlope * xMaxCm;
  const parallelRefracted: Segment2D = {
    start: { x: 0, y: y0 },
    end: { x: xMaxCm, y: parallelRightY },
  };

  // Reject unphysical points penetrating past or onto the thin-lens plane (x0 > -LENS_INCIDENT_EPS_CM)
  if (x0 > -LENS_INCIDENT_EPS_CM) {
    return {
      objectPoint: point,
      imagePoint: null,
      imageType: 'none',
      localMagnification: null,
      parallelIncident,
      parallelRefracted,
      parallelExtension: null,
      centerIncident,
      centerRefracted: {
        start: { x: 0, y: 0 },
        end: { x: xMaxCm, y: 0 },
      },
      centerExtension: null,
    };
  }

  const denom = x0 + focalLengthCm;
  const isSingular = Math.abs(denom) <= Math.max(SINGULARITY_EPS_CM, 1e-4);

  // Center ray: passes through (x0, y0) and (0, 0), slope = y0 / x0
  const centerSlope = y0 / x0;
  const centerRightY = centerSlope * xMaxCm;
  const centerRefracted: Segment2D = {
    start: { x: 0, y: 0 },
    end: { x: xMaxCm, y: centerRightY },
  };

  if (isSingular) {
    return {
      objectPoint: point,
      imagePoint: null,
      imageType: 'none',
      localMagnification: null,
      parallelIncident,
      parallelRefracted,
      parallelExtension: {
        start: { x: 0, y: y0 },
        end: { x: xMinCm, y: y0 + parallelSlope * xMinCm },
      },
      centerIncident,
      centerRefracted,
      centerExtension: {
        start: { x: x0, y: y0 },
        end: { x: xMinCm, y: centerSlope * xMinCm },
      },
    };
  }

  const mapped = mapPointThinLens3D({ x: x0, y: y0, z: 0 }, focalLengthCm, 0);
  const imagePoint: Point2D = { x: mapped.x, y: mapped.y };
  const isReal = denom < 0;
  const uLocal = -x0;
  const localMagnification = uLocal > 1e-6 ? -mapped.x / uLocal : null;

  if (isReal) {
    const parallelEnd: Point2D =
      imagePoint.x > xMaxCm ? { x: xMaxCm, y: parallelRightY } : imagePoint;
    const centerEnd: Point2D =
      imagePoint.x > xMaxCm ? { x: xMaxCm, y: centerRightY } : imagePoint;
    return {
      objectPoint: point,
      imagePoint,
      imageType: 'real',
      localMagnification,
      parallelIncident,
      parallelRefracted: {
        start: { x: 0, y: y0 },
        end: parallelEnd,
      },
      parallelExtension:
        imagePoint.x < xMaxCm
          ? {
              start: imagePoint,
              end: { x: xMaxCm, y: parallelRightY },
            }
          : null,
      centerIncident,
      centerRefracted: {
        start: { x: 0, y: 0 },
        end: centerEnd,
      },
      centerExtension:
        imagePoint.x < xMaxCm
          ? {
              start: imagePoint,
              end: { x: xMaxCm, y: centerRightY },
            }
          : null,
    };
  }

  // Virtual image (x0 > -f): backward dashed extensions meet at imagePoint on the left, clipped to xMinCm
  const parallelExtEnd: Point2D =
    imagePoint.x < xMinCm ? { x: xMinCm, y: y0 + parallelSlope * xMinCm } : imagePoint;
  const centerExtEnd: Point2D =
    imagePoint.x < xMinCm ? { x: xMinCm, y: centerSlope * xMinCm } : imagePoint;
  return {
    objectPoint: point,
    imagePoint,
    imageType: 'virtual',
    localMagnification,
    parallelIncident,
    parallelRefracted,
    parallelExtension: {
      start: { x: 0, y: y0 },
      end: parallelExtEnd,
    },
    centerIncident,
    centerRefracted,
    centerExtension: {
      start: { x: x0, y: y0 },
      end: centerExtEnd,
    },
  };
}

function clipSegmentToSquareBound(
  a: Point2D,
  b: Point2D,
  bound: number,
): readonly [Point2D, Point2D] | null {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  let t0 = 0;
  let t1 = 1;
  const clip = (p: number, q: number): boolean => {
    if (Math.abs(p) < 1e-12) return q >= 0;
    const r = q / p;
    if (p < 0) {
      if (r > t1) return false;
      if (r > t0) t0 = r;
    } else {
      if (r < t0) return false;
      if (r < t1) t1 = r;
    }
    return true;
  };
  if (
    !clip(-dx, a.x + bound) ||
    !clip(dx, bound - a.x) ||
    !clip(-dy, a.y + bound) ||
    !clip(dy, bound - a.y)
  ) {
    return null;
  }
  return [
    { x: a.x + t0 * dx, y: a.y + t0 * dy },
    { x: a.x + t1 * dx, y: a.y + t1 * dy },
  ];
}

/**
 * Samples the conjugate image locus for `t in [0, maxT]` (default full perimeter `maxT = 1`),
 * automatically splitting polylines across the focal plane asymptote `x = -f` and viewport bounds.
 */
export function sampleShape2DLocusPolylines(
  shape: LocusShape2D,
  objectDistanceCm: number,
  focalLengthCm: number,
  maxT = 1,
  totalSamples = 360,
  maxCoordCm = 120,
): readonly LocusPolyline2D[] {
  if (!Number.isFinite(focalLengthCm) || focalLengthCm <= 0) {
    throw new RangeError('focalLengthCm must be positive and finite');
  }
  if (!Number.isFinite(objectDistanceCm) || objectDistanceCm <= 0) {
    throw new RangeError('objectDistanceCm must be positive and finite');
  }
  if (!Number.isFinite(maxT) || maxT <= 0) return [];
  const clampedMaxT = Math.min(1, maxT);
  const safeTotalSamples = Number.isFinite(totalSamples) && totalSamples > 0 ? totalSamples : 360;
  const safeMaxCoordCm = Number.isFinite(maxCoordCm) && maxCoordCm > 0 ? maxCoordCm : 120;

  const steps = Math.max(1, Math.round(safeTotalSamples * clampedMaxT));
  const focalClipEps = adaptiveFocalClipEps(focalLengthCm);
  const edgeCount = shape === 'square' ? 4 : shape === 'triangle' ? 3 : 1;
  const polylines: { imageType: 'real' | 'virtual'; edgeIndex: number; points: Point2D[] }[] = [];
  let current: { imageType: 'real' | 'virtual'; edgeIndex: number; points: Point2D[] } | null = null;
  let prevSign: number | null = null;
  let prevEdgeIndex: number | null = null;
  let prevMapped: Point2D | null = null;
  let prevInside = false;

  const isInside = (p: Point2D): boolean =>
    Math.abs(p.x) <= safeMaxCoordCm && Math.abs(p.y) <= safeMaxCoordCm;
  const pointsCoincide = (a: Point2D, b: Point2D): boolean =>
    Math.hypot(a.x - b.x, a.y - b.y) <= 1e-9;
  const appendUnique = (pts: Point2D[], pt: Point2D): void => {
    const last = pts[pts.length - 1];
    if (!last || !pointsCoincide(last, pt)) {
      pts.push(pt);
    }
  };

  const pushMappedPoint = (
    mappedPt: Point2D,
    sign: -1 | 1,
    edgeIndex: number,
    splitCorner: boolean,
  ): void => {
    const inside = isInside(mappedPt);
    const imageType: 'real' | 'virtual' = sign < 0 ? 'real' : 'virtual';

    if (prevMapped !== null && prevSign === sign && (inside || prevInside)) {
      if (!inside && prevInside && current !== null) {
        const clipped = clipSegmentToSquareBound(prevMapped, mappedPt, safeMaxCoordCm);
        if (clipped) appendUnique(current.points, clipped[1]);
        current = null;
      } else if (inside && !prevInside) {
        const clipped = clipSegmentToSquareBound(prevMapped, mappedPt, safeMaxCoordCm);
        const startPt = clipped ? clipped[0] : mappedPt;
        const pts: Point2D[] = [startPt];
        appendUnique(pts, mappedPt);
        current = { imageType, edgeIndex, points: pts };
        polylines.push(current);
      } else if (inside) {
        if (current === null) {
          current = { imageType, edgeIndex, points: [mappedPt] };
          polylines.push(current);
        } else if (splitCorner) {
          appendUnique(current.points, mappedPt);
          current = { imageType, edgeIndex, points: [mappedPt] };
          polylines.push(current);
        } else {
          appendUnique(current.points, mappedPt);
        }
      }
    } else if (prevMapped !== null && prevSign === sign && !inside && !prevInside) {
      // Both endpoints fall outside the viewport, but the segment may still cross through it (near-focal high magnification).
      const clipped = clipSegmentToSquareBound(prevMapped, mappedPt, safeMaxCoordCm);
      if (clipped) {
        polylines.push({ imageType, edgeIndex, points: [clipped[0], clipped[1]] });
      }
      current = null;
    } else if (inside) {
      current = { imageType, edgeIndex, points: [mappedPt] };
      polylines.push(current);
    } else {
      current = null;
    }

    prevMapped = mappedPt;
    prevInside = inside;
    prevSign = sign;
    prevEdgeIndex = edgeIndex;
  };

  for (let i = 0; i <= steps; i++) {
    const t = (i / steps) * clampedMaxT;
    const pt = sampleShape2DPoint(shape, objectDistanceCm, t);
    const edgeIndex =
      edgeCount === 1
        ? 0
        : t >= 1 - 1e-9
          ? edgeCount - 1
          : Math.min(edgeCount - 1, Math.floor(t * edgeCount + 1e-9));

    // Reject unphysical points penetrating past the thin-lens plane (x > -LENS_INCIDENT_EPS_CM)
    if (pt.x > -LENS_INCIDENT_EPS_CM) {
      current = null;
      prevSign = null;
      prevEdgeIndex = null;
      prevMapped = null;
      prevInside = false;
      continue;
    }

    // Insert exact polygon corner vertex when crossing into a new edge so corners are never chamfered
    if (edgeCount > 1 && prevEdgeIndex !== null && edgeIndex !== prevEdgeIndex) {
      const cornerPt = sampleShape2DPoint(shape, objectDistanceCm, edgeIndex / edgeCount);
      const cornerDenom = cornerPt.x + focalLengthCm;
      if (cornerPt.x <= -LENS_INCIDENT_EPS_CM && Math.abs(cornerDenom) > focalClipEps) {
        const cornerMapped = mapPointThinLens3D({ x: cornerPt.x, y: cornerPt.y, z: 0 }, focalLengthCm, 0);
        if (Number.isFinite(cornerMapped.x) && Number.isFinite(cornerMapped.y)) {
          pushMappedPoint(
            { x: cornerMapped.x, y: cornerMapped.y },
            cornerDenom < 0 ? -1 : 1,
            edgeIndex,
            true,
          );
        }
      }
    }

    const denom = pt.x + focalLengthCm;
    if (Math.abs(denom) <= focalClipEps) {
      current = null;
      prevSign = null;
      prevEdgeIndex = null;
      prevMapped = null;
      prevInside = false;
      continue;
    }

    const mapped = mapPointThinLens3D({ x: pt.x, y: pt.y, z: 0 }, focalLengthCm, 0);
    if (!Number.isFinite(mapped.x) || !Number.isFinite(mapped.y)) {
      current = null;
      prevSign = denom < 0 ? -1 : 1;
      prevEdgeIndex = edgeIndex;
      prevMapped = null;
      prevInside = false;
      continue;
    }

    pushMappedPoint(
      { x: mapped.x, y: mapped.y },
      denom < 0 ? -1 : 1,
      edgeIndex,
      prevEdgeIndex !== null && prevEdgeIndex !== edgeIndex,
    );
  }

  return polylines;
}
