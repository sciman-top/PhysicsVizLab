/**
 * Pure 2D convex polygon half-plane clipping & 3D lateral umbra half-width helpers
 * shared by `occlusionModel.ts`.
 *
 * Pure domain module: zero DOM / Canvas / React / Three.js dependencies.
 */

import { HALF_CARD_HEIGHT_CM } from './presets.ts';

export type RefractedUmbraSourceKind = 'collimated' | 'point' | 'extended-disk';

export interface RefractedUmbraParams {
  readonly occluderMode: number;
  readonly sourceKind: RefractedUmbraSourceKind;
  readonly objectDistanceCm: number;
  readonly sourceYCm: number;
  readonly sourceRadiusCm?: number;
  readonly occluderXCm: number;
  readonly occluderOffsetYCm: number;
  readonly occluderCardSizeCm?: number;
  readonly lensRadiusCm: number;
  readonly lensOffsetYCm: number;
  readonly focalLengthCm: number;
  readonly screenXCm: number;
  readonly yMinCm?: number;
  readonly yMaxCm?: number;
}

/** Clips a convex 2D polygon against the half-plane `a * x + b * y + c >= 0`. */
export function clipConvexPolygonByHalfPlane(
  poly: ReadonlyArray<readonly [number, number]>,
  a: number,
  b: number,
  c: number,
): Array<[number, number]> {
  if (poly.length === 0) return [];
  const evalFn = (pt: readonly [number, number]) => a * pt[0] + b * pt[1] + c;
  const out: Array<[number, number]> = [];
  for (let i = 0; i < poly.length; i++) {
    const p1 = poly[i]!;
    const p2 = poly[(i + 1) % poly.length]!;
    const d1 = evalFn(p1);
    const d2 = evalFn(p2);
    const in1 = d1 >= -1e-6;
    const in2 = d2 >= -1e-6;
    if (in1) out.push([p1[0], p1[1]]);
    if (in1 !== in2) {
      const denom = d1 - d2;
      const t = Math.abs(denom) > 1e-12 ? Math.max(0, Math.min(1, d1 / denom)) : 0;
      out.push([p1[0] + t * (p2[0] - p1[0]), p1[1] + t * (p2[1] - p1[1])]);
    }
  }
  const deduped: Array<[number, number]> = [];
  for (const pt of out) {
    const prev = deduped[deduped.length - 1];
    if (!prev || Math.hypot(pt[0] - prev[0], pt[1] - prev[1]) > 1e-4) {
      deduped.push(pt);
    }
  }
  if (deduped.length > 1) {
    const first = deduped[0]!;
    const last = deduped[deduped.length - 1]!;
    if (Math.hypot(first[0] - last[0], first[1] - last[1]) <= 1e-4) {
      deduped.pop();
    }
  }
  return deduped;
}

export function polygonArea2D(poly: ReadonlyArray<readonly [number, number]>): number {
  if (poly.length < 3) return 0;
  let sum = 0;
  for (let i = 0; i < poly.length; i++) {
    const [x1, y1] = poly[i]!;
    const [x2, y2] = poly[(i + 1) % poly.length]!;
    sum += x1 * y2 - x2 * y1;
  }
  return 0.5 * Math.abs(sum);
}

export function polygonCentroid2D(poly: ReadonlyArray<readonly [number, number]>): { x: number; y: number } {
  let sx = 0;
  let sy = 0;
  for (const [x, y] of poly) {
    sx += x;
    sy += y;
  }
  const inv = 1 / Math.max(1, poly.length);
  return { x: sx * inv, y: sy * inv };
}

export function clipSegmentToYBounds(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  yMin: number,
  yMax: number,
): [number, number] {
  if (y1 >= yMin && y1 <= yMax) return [x1, y1];
  const dy = y1 - y0;
  if (Math.abs(dy) < 1e-9) return [x1, Math.max(yMin, Math.min(yMax, y1))];
  const targetY = y1 < yMin ? yMin : yMax;
  const t = Math.max(0, Math.min(1, (targetY - y0) / dy));
  return [x0 + t * (x1 - x0), targetY];
}

export function clipQuadToYBounds(
  quad: ReadonlyArray<readonly [number, number]>,
  yMin: number,
  yMax: number,
): Array<[number, number]> {
  const step1 = clipConvexPolygonByHalfPlane(quad, 0, 1, -yMin);
  return clipConvexPolygonByHalfPlane(step1, 0, -1, yMax);
}

export const UMBRA_MAX_LATERAL_HALF_Z_CM = 14;

/**
 * Evaluates the exact symmetric 3D lateral half-width `zHalf(x)` (cm) of the refracted umbra
 * volume cast by the square occluder card (`|z| <= cardSize / 2`) at axial coordinate `xCm`.
 *
 * Uses the same paraxial thin-lens refraction and half-plane intersection equations as the
 * vertical `(x, y)` umbra solver, ensuring the 3D umbra matches both the 2D principal plane
 * and the 2D shadow cast on the screen.
 */
export function evaluateRefractedUmbraHalfZCm(params: RefractedUmbraParams, xCm: number): number {
  const {
    occluderMode,
    sourceKind,
    objectDistanceCm,
    sourceRadiusCm = 0,
    occluderXCm,
    occluderCardSizeCm = HALF_CARD_HEIGHT_CM,
    lensRadiusCm,
    focalLengthCm,
    screenXCm,
  } = params;

  if (
    occluderMode !== 1 ||
    !Number.isFinite(xCm) ||
    !Number.isFinite(occluderXCm) ||
    !Number.isFinite(lensRadiusCm) ||
    lensRadiusCm <= 0.1 ||
    !Number.isFinite(focalLengthCm) ||
    focalLengthCm <= 0.1 ||
    !Number.isFinite(screenXCm) ||
    screenXCm <= 0.2 ||
    occluderXCm > 0.05 ||
    xCm < occluderXCm - 1e-3 ||
    xCm > screenXCm + 1e-3
  ) {
    return 0;
  }

  const halfW = Math.max(0.05, occluderCardSizeCm * 0.5);
  const clampZ = (val: number) => Math.max(0, Math.min(UMBRA_MAX_LATERAL_HALF_Z_CM, val));

  if (sourceKind === 'collimated') {
    const zL = Math.min(halfW, lensRadiusCm);
    if (xCm <= 0) return clampZ(zL);
    return clampZ(Math.abs(zL * (1 - xCm / focalLengthCm)));
  }

  if (sourceKind === 'point') {
    const safeU = Math.max(0.2, objectDistanceCm);
    if (occluderXCm <= -safeU + 0.05) return 0;
    const dxOcc = occluderXCm + safeU;
    const zHit = (halfW / dxOcc) * safeU;
    const zL = Math.min(lensRadiusCm, zHit);
    const mIn = zL / safeU;
    if (xCm <= 0) return clampZ(mIn * (xCm + safeU));
    const mOut = mIn - zL / focalLengthCm;
    return clampZ(Math.abs(zL + mOut * xCm));
  }

  // Extended uniform-disk backlight (`extended-disk`)
  const safeU = Math.max(0.2, objectDistanceCm);
  if (occluderXCm <= -safeU + 0.05 || occluderXCm >= -0.05) return 0;
  const safeSrcR = Math.max(0.1, sourceRadiusCm);
  const dxOcc = occluderXCm + safeU;

  if (xCm <= 0) {
    const mIncUpper = (halfW - safeSrcR) / dxOcc;
    return clampZ(halfW + mIncUpper * (xCm - occluderXCm));
  }

  const rBeam = lensRadiusCm * 0.9;
  const mBT = (rBeam + safeSrcR) / safeU - rBeam / focalLengthCm;
  const mBB = (-rBeam + safeSrcR) / safeU + rBeam / focalLengthCm;
  const zBeamMax = Math.max(0, Math.max(rBeam + mBT * xCm, -rBeam + mBB * xCm));

  const zFromSrcTop = -halfW + ((-halfW - safeSrcR) / dxOcc) * -occluderXCm;
  const zFromSrcBot = -halfW + ((-halfW + safeSrcR) / dxOcc) * -occluderXCm;
  const lo = Math.max(-lensRadiusCm, Math.min(zFromSrcTop, zFromSrcBot));
  const hi = Math.min(lensRadiusCm, Math.max(zFromSrcTop, zFromSrcBot));
  if (hi <= lo + 1e-3) {
    return clampZ(zBeamMax);
  }

  const kSlope = 1 + occluderXCm / focalLengthCm;
  const zAtLo = lo + ((kSlope * lo + halfW) / -occluderXCm) * xCm;
  const zAtHi = hi + ((kSlope * hi + halfW) / -occluderXCm) * xCm;
  return clampZ(Math.min(zBeamMax, Math.min(zAtLo, zAtHi)));
}
