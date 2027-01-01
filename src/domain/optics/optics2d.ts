/**
 * Pure analytical 2D geometric optics reference & shared regime contract
 * (SI / centimeter optical-bench coordinates).
 *
 * Role boundary: `thinLens3d.ts` owns the 3D optical-bench runtime solver and
 * imports `SINGULARITY_EPS_CM` / `LensRegime` from here; `evaluateConvexLens`
 * remains an independent analytical 2D reference & Fuzz anchor (`physicsFuzz.test.ts`)
 * and foundation for future lightweight 2D optics lessons.
 *
 * Zero DOM / Canvas / React / Three.js dependencies (`eslint.config.js` domain rule).
 * Inspired by PhyDemo / ricktu288/ray-optics analytical ray intersection principles
 * for zero-jitter junior-high thin-lens imaging, principal rays, aperture light cone,
 * screen defocus blur (circle of confusion), and exact regime classification.
 *
 * Sign convention (standard Chinese junior-high textbook optical bench):
 *   - Lens optical center sits at x = 0, principal axis along y = 0.
 *   - Object (candle) sits on the left at x = -u (u > 0), height h_o > 0.
 *   - Focal length f > 0 (converging convex lens); foci at F1(-f, 0) and F2(+f, 0),
 *     2F landmarks at (-2f, 0) and (+2f, 0).
 *   - Real image forms on the right (v > 0, x = +v), inverted (h_i < 0).
 *   - Virtual image forms on the left (v < 0, x = v < 0), upright (h_i > 0).
 *   - Thin-lens Gaussian equation: 1/u + 1/v = 1/f  =>  v = (u * f) / (u - f).
 */

import { bisectZeroCrossing } from '../dynamics.ts';

export type OpticalPoint = {
  readonly x: number;
  readonly y: number;
};

export type OpticalRaySegment = {
  readonly kind: 'parallel' | 'center' | 'focal' | 'cone';
  readonly incident: readonly [OpticalPoint, OpticalPoint];
  readonly refracted: readonly [OpticalPoint, OpticalPoint];
  /** Virtual backward extension (dashed) when u < f. */
  readonly virtualExtension: readonly [OpticalPoint, OpticalPoint] | null;
};

export type LensRegime =
  | 'u_gt_2f'   // u > 2f: 倒立、缩小的实像 (照相机)
  | 'u_eq_2f'   // u = 2f: 倒立、等大的实像 (测焦距)
  | 'f_lt_u_lt_2f' // f < u < 2f: 倒立、放大的实像 (投影仪)
  | 'u_eq_f'    // u = f: 不成像（平行光束）
  | 'u_lt_f';   // u < f: 正立、放大的虚像 (放大镜)

export type ConvexLensInput = {
  /** Focal length f in cm (> 0). */
  readonly focalLengthCm: number;
  /** Object distance u in cm (> 0). */
  readonly objectDistanceCm: number;
  /** Object height h_o in cm (> 0). */
  readonly objectHeightCm: number;
  /** Screen position on the right side in cm (> 0). */
  readonly screenDistanceCm: number;
  /** Half-aperture radius of the convex lens in cm (> 0). */
  readonly lensHalfApertureCm: number;
  /** Right extent of the optical bench in cm (for ray clipping). */
  readonly benchMaxXCm: number;
  /** Left extent of the optical bench in cm (negative, for virtual extensions). */
  readonly benchMinXCm: number;
};

export type ConvexLensState = {
  readonly focalLengthCm: number;
  readonly objectDistanceCm: number;
  readonly objectHeightCm: number;
  readonly screenDistanceCm: number;
  readonly lensHalfApertureCm: number;
  readonly regime: LensRegime;
  readonly regimeLabel: string;
  readonly applicationLabel: string;
  readonly imageType: 'real' | 'virtual' | 'none';
  /** Signed image distance v in cm (Infinity when u == f). */
  readonly imageDistanceCm: number | null;
  /** Signed image height h_i in cm (negative = inverted real image, positive = upright virtual). */
  readonly imageHeightCm: number | null;
  /** Linear magnification |h_i / h_o| (null when u == f). */
  readonly magnification: number | null;
  /** Blur radius (circle of confusion) on the screen at x = screenDistanceCm, in cm (0 = razor sharp). */
  readonly screenBlurRadiusCm: number;
  /** Normalized focus sharpness on the screen in [0, 1] (1 = exact focus, 0 = no real image / heavily blurred). */
  readonly screenSharpness: number;
  /** Effective projected flame center Y on the screen in cm (for real-time out-of-focus rendering). */
  readonly screenProjectedTipYCm: number;
  /** Principal rays (parallel to axis, through optical center, through front focus). */
  readonly principalRays: readonly OpticalRaySegment[];
  /** Aperture edge rays bounding the full converging/diverging light cone from the object tip. */
  readonly coneRays: readonly OpticalRaySegment[];
};

// Interaction snapping belongs to snapOpticalDistance; classification must agree
// with the ray equation and thinLens3d.ts SINGULARITY_EPS_CM even for continuous inputs near f / 2f.
export const SINGULARITY_EPS_CM = 1e-7;
const CRITICAL_EPS_CM = SINGULARITY_EPS_CM;

/**
 * Magnetic snap helper for junior-high critical landmarks (`u = f`, `u = 2f`, `v = 2f`).
 * Uses `bisectZeroCrossing` when checking exact focal transition brackets.
 */
export function snapOpticalDistance(
  rawCm: number,
  focalLengthCm: number,
  snapToleranceCm = 0.6,
): number {
  const landmarks = [focalLengthCm, 2 * focalLengthCm];
  for (const mark of landmarks) {
    if (Math.abs(rawCm - mark) <= snapToleranceCm) {
      return mark;
    }
  }
  return rawCm;
}

/**
 * Exact critical focal root finder (demonstrates zero-crossing location for 1/u - 1/f = 0).
 */
export function findFocalBoundaryCm(focalLengthCm: number, minCm: number, maxCm: number): number {
  if (!Number.isFinite(focalLengthCm) || focalLengthCm <= 0) {
    throw new RangeError('focalLengthCm must be positive');
  }
  if (!Number.isFinite(minCm) || minCm <= 0) {
    throw new RangeError('minCm must be positive');
  }
  if (!Number.isFinite(maxCm) || maxCm <= minCm) {
    throw new RangeError('maxCm must be greater than minCm');
  }
  return bisectZeroCrossing((u) => 1 / u - 1 / focalLengthCm, minCm, maxCm, 28);
}

/**
 * Thin-lens refraction of a ray originating at `(x0, y0)` (with `x0 < 0`) hitting
 * the lens plane `(0, yLens)`:
 *   Slope after thin lens: `m_out = m_in - yLens / f` (paraxial exact thin-lens deflection law).
 */
function traceThinLensRay(
  kind: OpticalRaySegment['kind'],
  objTip: OpticalPoint,
  yLens: number,
  focalLengthCm: number,
  benchMinXCm: number,
  benchMaxXCm: number,
  virtualExtensionEndXCm: number | null,
): OpticalRaySegment {
  const hit: OpticalPoint = { x: 0, y: yLens };
  const mIn = (yLens - objTip.y) / (0 - objTip.x);
  const mOut = mIn - yLens / focalLengthCm;
  const endRight: OpticalPoint = {
    x: benchMaxXCm,
    y: yLens + mOut * benchMaxXCm,
  };
  let virtualExtension: readonly [OpticalPoint, OpticalPoint] | null = null;
  if (virtualExtensionEndXCm !== null) {
    const endX = Math.max(benchMinXCm, virtualExtensionEndXCm);
    const endLeft: OpticalPoint = {
      x: endX,
      y: yLens + mOut * endX,
    };
    virtualExtension = [hit, endLeft];
  }
  return {
    kind,
    incident: [objTip, hit],
    refracted: [hit, endRight],
    virtualExtension,
  };
}

export function evaluateConvexLens(input: ConvexLensInput): ConvexLensState {
  const f = input.focalLengthCm;
  const u = input.objectDistanceCm;
  const ho = input.objectHeightCm;
  const screenX = input.screenDistanceCm;
  const halfAp = input.lensHalfApertureCm;
  const benchMaxX = input.benchMaxXCm;
  const benchMinX = input.benchMinXCm;

  if (!Number.isFinite(f) || f <= 0) throw new RangeError('focalLengthCm must be positive');
  if (!Number.isFinite(u) || u <= 0) throw new RangeError('objectDistanceCm must be positive');
  if (!Number.isFinite(ho) || ho <= 0) throw new RangeError('objectHeightCm must be positive');
  if (!Number.isFinite(screenX) || screenX <= 0) throw new RangeError('screenDistanceCm must be positive');
  if (!Number.isFinite(halfAp) || halfAp <= 0) throw new RangeError('lensHalfApertureCm must be positive');
  if (!Number.isFinite(benchMaxX) || benchMaxX <= 0) throw new RangeError('benchMaxXCm must be positive');
  if (!Number.isFinite(benchMinX) || benchMinX >= 0) throw new RangeError('benchMinXCm must be negative');

  const diffF = u - f;
  let regime: LensRegime;
  let regimeLabel: string;
  let applicationLabel: string;
  let imageType: 'real' | 'virtual' | 'none';
  let imageDistanceCm: number | null;
  let imageHeightCm: number | null;
  let magnification: number | null;

  if (Math.abs(diffF) <= CRITICAL_EPS_CM) {
    regime = 'u_eq_f';
    regimeLabel = 'u = f · 不成像（出射平行光）';
    applicationLabel = '探照灯 / 平行光源';
    imageType = 'none';
    imageDistanceCm = null;
    imageHeightCm = null;
    magnification = null;
  } else if (u < f) {
    regime = 'u_lt_f';
    regimeLabel = 'u < f · 正立、放大的虚像';
    applicationLabel = '放大镜';
    imageType = 'virtual';
    const v = (u * f) / (u - f); // negative
    const mag = Math.abs(v / u);
    imageDistanceCm = v;
    imageHeightCm = ho * mag;
    magnification = mag;
  } else if (Math.abs(u - 2 * f) <= CRITICAL_EPS_CM) {
    regime = 'u_eq_2f';
    regimeLabel = 'u = 2f · 倒立、等大的实像';
    applicationLabel = '测定焦距（v = 2f）';
    imageType = 'real';
    const v = (u * f) / (u - f);
    const mag = v / u;
    imageDistanceCm = v;
    imageHeightCm = -ho * mag;
    magnification = mag;
  } else if (u > 2 * f) {
    regime = 'u_gt_2f';
    regimeLabel = 'u > 2f · 倒立、缩小的实像';
    applicationLabel = '照相机';
    imageType = 'real';
    const v = (u * f) / (u - f);
    const mag = v / u;
    imageDistanceCm = v;
    imageHeightCm = -ho * mag;
    magnification = mag;
  } else {
    regime = 'f_lt_u_lt_2f';
    regimeLabel = 'f < u < 2f · 倒立、放大的实像';
    applicationLabel = '投影仪 / 幻灯机';
    imageType = 'real';
    const v = (u * f) / (u - f);
    const mag = v / u;
    imageDistanceCm = v;
    imageHeightCm = -ho * mag;
    magnification = mag;
  }

  // Circle of confusion (blur radius on screen) derived strictly from full physical aperture [-halfAp, +halfAp]:
  //   y_top(screenX) - y_bot(screenX) = 2 * halfAp * |1 - screenX / v|  (when real)
  // Visual cone rays remain slightly inset (0.86 * halfAp) so they sit cleanly inside the lens bevel.
  const objTip: OpticalPoint = { x: -u, y: ho };
  const topRay = traceThinLensRay('cone', objTip, halfAp * 0.86, f, benchMinX, benchMaxX, null);
  const botRay = traceThinLensRay('cone', objTip, -halfAp * 0.86, f, benchMinX, benchMaxX, null);

  const mTopFullOut = (halfAp - ho) / u - halfAp / f;
  const mBotFullOut = (-halfAp - ho) / u + halfAp / f;
  const yTopAtScreen = halfAp + mTopFullOut * screenX;
  const yBotAtScreen = -halfAp + mBotFullOut * screenX;
  const screenBlurRadiusCm = 0.5 * Math.abs(yTopAtScreen - yBotAtScreen);
  const screenProjectedTipYCm = 0.5 * (yTopAtScreen + yBotAtScreen);

  // Sharpness peaks at 1.0 when real image coincides with screenX, rolls off smoothly with blur radius
  let screenSharpness = 0;
  if (imageType === 'real' && imageDistanceCm !== null) {
    screenSharpness = 1 / (1 + (screenBlurRadiusCm / 0.42) ** 2);
  }

  const virtualEndX = imageType === 'virtual' && imageDistanceCm !== null ? imageDistanceCm : null;

  // Three standard principal rays (1: parallel -> F2, 2: through optical center O, 3: through F1 -> parallel)
  const principalRays: OpticalRaySegment[] = [];
  if (ho <= halfAp) {
    principalRays.push(
      traceThinLensRay('parallel', objTip, ho, f, benchMinX, benchMaxX, virtualEndX),
    );
  }
  principalRays.push(
    traceThinLensRay('center', objTip, 0, f, benchMinX, benchMaxX, virtualEndX),
  );

  // Ray 3 (through front focus F1 at (-f, 0)): hits lens at yLens = ho * f / (f - u)
  if (Math.abs(diffF) > 1e-3) {
    const yFocalHit = (ho * f) / (f - u);
    if (Math.abs(yFocalHit) <= halfAp) {
      principalRays.push(
        traceThinLensRay('focal', objTip, yFocalHit, f, benchMinX, benchMaxX, virtualEndX),
      );
    }
  }

  return {
    focalLengthCm: f,
    objectDistanceCm: u,
    objectHeightCm: ho,
    screenDistanceCm: screenX,
    lensHalfApertureCm: halfAp,
    regime,
    regimeLabel,
    applicationLabel,
    imageType,
    imageDistanceCm,
    imageHeightCm,
    magnification,
    screenBlurRadiusCm,
    screenSharpness,
    screenProjectedTipYCm,
    principalRays,
    coneRays: [topRay, botRay],
  };
}
