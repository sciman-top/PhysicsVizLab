/**
 * Exact 2D/3D envelope solver for extended circular luminous sources (e.g. uniform backlight disk)
 * passing through a thin convex lens and optional occluders (half-card or circular "1"-window).
 *
 * All rays in [ySrcBot, ySrcTop] x [yLensBot, yLensTop] passing through a linear aperture constraint
 * lo <= a*yS + b*yL + c <= hi form a convex polygon in (yS, yL) space; the exact envelope of their
 * refracted paths is the pointwise [min, max] of the rays at the polygon's vertices.
 */

import { ONE_OCCLUDER_SPEC } from './presets.ts';

export interface BeamEnvelopeSegment {
  readonly xA: number;
  readonly xB: number;
  readonly yMinA: number;
  readonly yMaxA: number;
  readonly yMinB: number;
  readonly yMaxB: number;
}

export interface ExtendedBeamParams {
  readonly objectDistanceCm: number;
  readonly sourceYCm: number;
  readonly sourceRadiusCm: number;
  readonly lensRadiusCm: number;
  readonly lensOffsetYCm: number;
  readonly focalLengthCm: number;
  readonly screenXCm: number;
  readonly occluderMode: number;
  readonly occluderXCm: number;
  readonly occluderOffsetYCm: number;
  readonly halfCardHeightCm: number;
}

interface Ray2D {
  readonly yS: number;
  readonly yL: number;
  readonly y0: number;
  readonly m: number;
}

function collectPolygonRays(
  ySrcBot: number,
  ySrcTop: number,
  yLensBot: number,
  yLensTop: number,
  safeU: number,
  safeF: number,
  lensOffsetYCm: number,
  a: number,
  b: number,
  c: number,
  lo: number,
  hi: number,
): Ray2D[] {
  const rays: Ray2D[] = [];
  const eps = 1e-5;
  const push = (yS: number, yL: number) => {
    const cS = Math.max(ySrcBot, Math.min(ySrcTop, yS));
    const cL = Math.max(yLensBot, Math.min(yLensTop, yL));
    rays.push({
      yS: cS,
      yL: cL,
      y0: cL,
      m: (cL - cS) / safeU - (cL - lensOffsetYCm) / safeF,
    });
  };

  for (const yS of [ySrcBot, ySrcTop]) {
    for (const yL of [yLensBot, yLensTop]) {
      const val = a * yS + b * yL + c;
      if (val >= lo - eps && val <= hi + eps) {
        push(yS, yL);
      }
    }
  }

  for (const bound of [lo, hi]) {
    if (!Number.isFinite(bound)) continue;
    if (Math.abs(b) > 1e-7) {
      for (const yS of [ySrcBot, ySrcTop]) {
        const yL = (bound - c - a * yS) / b;
        if (yL >= yLensBot - eps && yL <= yLensTop + eps) {
          push(yS, yL);
        }
      }
    }
    if (Math.abs(a) > 1e-7) {
      for (const yL of [yLensBot, yLensTop]) {
        const yS = (bound - c - b * yL) / a;
        if (yS >= ySrcBot - eps && yS <= ySrcTop + eps) {
          push(yS, yL);
        }
      }
    }
  }

  return rays;
}

export function buildEnvelopeSegmentsForRays(
  xStart: number,
  xEnd: number,
  rays: ReadonlyArray<{ readonly y0: number; readonly m: number }>,
): BeamEnvelopeSegment[] {
  if (xEnd <= xStart + 1e-4 || rays.length === 0) return [];
  const xs: number[] = [xStart, xEnd];
  for (let i = 0; i < rays.length; i++) {
    for (let j = i + 1; j < rays.length; j++) {
      const ri = rays[i]!;
      const rj = rays[j]!;
      const dm = ri.m - rj.m;
      if (Math.abs(dm) > 1e-6) {
        const xInt = (rj.y0 - ri.y0) / dm;
        if (xInt > xStart + 1e-4 && xInt < xEnd - 1e-4) {
          xs.push(xInt);
        }
      }
    }
  }
  xs.sort((u, v) => u - v);
  const uniqueXs: number[] = [];
  for (const x of xs) {
    if (uniqueXs.length === 0 || x - uniqueXs[uniqueXs.length - 1]! > 1e-4) {
      uniqueXs.push(x);
    }
  }

  const envAt = (x: number) => {
    let yMin = Number.POSITIVE_INFINITY;
    let yMax = Number.NEGATIVE_INFINITY;
    for (const r of rays) {
      const y = r.y0 + r.m * x;
      if (y < yMin) yMin = y;
      if (y > yMax) yMax = y;
    }
    return { yMin, yMax };
  };

  const out: BeamEnvelopeSegment[] = [];
  for (let k = 0; k < uniqueXs.length - 1; k++) {
    const xA = uniqueXs[k]!;
    const xB = uniqueXs[k + 1]!;
    const a = envAt(xA);
    const b = envAt(xB);
    out.push({ xA, xB, yMinA: a.yMin, yMaxA: a.yMax, yMinB: b.yMin, yMaxB: b.yMax });
  }
  return out;
}

export function computeExtendedDiskPassingPolygons(params: ExtendedBeamParams): Ray2D[][] {
  if (
    !Number.isFinite(params.objectDistanceCm) ||
    !Number.isFinite(params.focalLengthCm) ||
    !Number.isFinite(params.lensRadiusCm) ||
    params.lensRadiusCm <= 0 ||
    !Number.isFinite(params.sourceYCm) ||
    !Number.isFinite(params.sourceRadiusCm) ||
    params.sourceRadiusCm < 0 ||
    !Number.isFinite(params.lensOffsetYCm) ||
    !Number.isFinite(params.occluderXCm) ||
    !Number.isFinite(params.occluderOffsetYCm) ||
    !Number.isFinite(params.screenXCm) ||
    (params.halfCardHeightCm !== undefined && (!Number.isFinite(params.halfCardHeightCm) || params.halfCardHeightCm <= 0))
  ) {
    return [];
  }
  const safeU = Math.max(0.1, params.objectDistanceCm);
  const safeF = Math.max(0.1, params.focalLengthCm);
  const rCone = params.lensRadiusCm * 0.9;
  const ySrcBot = params.sourceYCm - params.sourceRadiusCm;
  const ySrcTop = params.sourceYCm + params.sourceRadiusCm;
  const yLensBot = params.lensOffsetYCm - rCone;
  const yLensTop = params.lensOffsetYCm + rCone;

  const hasActiveOcc =
    params.occluderMode !== 0 &&
    params.occluderXCm > -safeU + 0.1 &&
    params.occluderXCm < params.screenXCm - 0.1;

  if (!hasActiveOcc) {
    return [
      collectPolygonRays(
        ySrcBot,
        ySrcTop,
        yLensBot,
        yLensTop,
        safeU,
        safeF,
        params.lensOffsetYCm,
        0,
        0,
        0,
        Number.NEGATIVE_INFINITY,
        Number.POSITIVE_INFINITY,
      ),
    ];
  }

  let a: number;
  let b: number;
  let c: number;
  if (params.occluderXCm <= 0.05) {
    const t = Math.max(0, Math.min(1, (params.occluderXCm + safeU) / safeU));
    a = 1 - t;
    b = t;
    c = 0;
  } else {
    const xOcc = params.occluderXCm;
    a = -xOcc / safeU;
    b = 1 + xOcc / safeU - xOcc / safeF;
    c = (xOcc / safeF) * params.lensOffsetYCm;
  }

  if (params.occluderMode === 1) {
    const yCut = params.lensOffsetYCm + params.occluderOffsetYCm;
    const yCardTop = yCut + params.halfCardHeightCm;
    const lower = collectPolygonRays(
      ySrcBot,
      ySrcTop,
      yLensBot,
      yLensTop,
      safeU,
      safeF,
      params.lensOffsetYCm,
      a,
      b,
      c,
      Number.NEGATIVE_INFINITY,
      yCut,
    );
    const upper = collectPolygonRays(
      ySrcBot,
      ySrcTop,
      yLensBot,
      yLensTop,
      safeU,
      safeF,
      params.lensOffsetYCm,
      a,
      b,
      c,
      yCardTop,
      Number.POSITIVE_INFINITY,
    );
    return [lower, upper].filter((poly) => poly.length > 0);
  }

  if (params.occluderMode === 2) {
    const holeR = ONE_OCCLUDER_SPEC.holeRadiusCm;
    const plateH = ONE_OCCLUDER_SPEC.plateHalfHeightCm;
    const occY = params.occluderOffsetYCm;
    const lower = collectPolygonRays(
      ySrcBot,
      ySrcTop,
      yLensBot,
      yLensTop,
      safeU,
      safeF,
      params.lensOffsetYCm,
      a,
      b,
      c,
      Number.NEGATIVE_INFINITY,
      occY - plateH,
    );
    const center = collectPolygonRays(
      ySrcBot,
      ySrcTop,
      yLensBot,
      yLensTop,
      safeU,
      safeF,
      params.lensOffsetYCm,
      a,
      b,
      c,
      occY - holeR,
      occY + holeR,
    );
    const upper = collectPolygonRays(
      ySrcBot,
      ySrcTop,
      yLensBot,
      yLensTop,
      safeU,
      safeF,
      params.lensOffsetYCm,
      a,
      b,
      c,
      occY + plateH,
      Number.POSITIVE_INFINITY,
    );
    return [lower, center, upper].filter((poly) => poly.length > 0);
  }

  return [];
}
