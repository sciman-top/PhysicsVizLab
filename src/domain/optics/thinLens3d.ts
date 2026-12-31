/**
 * Pure 3D ideal air-to-air thin convex lens solver (strictly n = n' = 1).
 *
 * Reuses `src/domain/optics/optics2d.ts` for shared regime types & snapping.
 * Never mixes human-eye vitreous refractive index (n' = 1.336) into external lens state.
 *
 * Coordinate convention (right-handed, cm):
 *   - Lens optical center at (0, lensOffsetY, 0); principal axis along x.
 *   - Object on left: x1 = -u < 0 (u > 0).
 *   - Real image on right: x2 = +v > 0 (D = x1 + f < 0).
 *   - Virtual image on left: x2 = v < 0 (D = x1 + f > 0).
 *   - Projective mapping:
 *       D = x1 + f
 *       x2 = f * x1 / D
 *       y2 = lensOffsetY + f * (y1 - lensOffsetY) / D
 *       z2 = f * z1 / D
 *     Jacobian determinant det(J) = f^4 / D^4 > 0 everywhere (chirality-preserving).
 */

import { SINGULARITY_EPS_CM, type LensRegime } from './optics2d.ts';
import {
  BENCH_MAX_X_CM,
  BENCH_MIN_X_CM,
  CANDLE_FLAME_HEIGHT_CM,
  DEFAULT_LENS_RADIUS_CM,
  SPHERE_CLEARANCE_CM,
  SPHERE_RADIUS_CM,
} from './presets.ts';

export { SINGULARITY_EPS_CM, type LensRegime };

export interface Vec3 {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export interface ParaxialImageSolution {
  readonly focalLengthCm: number;
  readonly objectDistanceCm: number;
  readonly lensOffsetYCm: number;
  readonly regime: LensRegime;
  readonly imageType: 'real' | 'virtual' | 'none';
  /** Signed image distance v (cm): >0 real, <0 virtual, null at u = f. */
  readonly imageDistanceCm: number | null;
  /** Signed lateral magnification m = -v / u (<0 inverted real, >0 upright virtual, null at u = f). */
  readonly signedMagnification: number | null;
  /** True when a real image forms beyond the optical bench right bound. */
  readonly isOutOfBenchRange: boolean;
}

/**
 * Exact paraxial Gaussian thin-lens solver with singularity guard at |u - f| <= SINGULARITY_EPS_CM (1e-7).
 */
export function solveThinLensParaxial(
  focalLengthCm: number,
  objectDistanceCm: number,
  lensOffsetYCm = 0,
  lensXCm = 0,
): ParaxialImageSolution {
  if (!Number.isFinite(focalLengthCm) || focalLengthCm <= 0) {
    throw new RangeError('focalLengthCm must be positive and finite');
  }
  if (!Number.isFinite(objectDistanceCm) || objectDistanceCm <= 0) {
    throw new RangeError('objectDistanceCm must be positive and finite');
  }
  if (!Number.isFinite(lensOffsetYCm) || !Number.isFinite(lensXCm)) {
    throw new RangeError('lensOffsetYCm and lensXCm must be finite');
  }

  const diff = objectDistanceCm - focalLengthCm;
  if (Math.abs(diff) <= SINGULARITY_EPS_CM) {
    return {
      focalLengthCm,
      objectDistanceCm,
      lensOffsetYCm,
      regime: 'u_eq_f',
      imageType: 'none',
      imageDistanceCm: null,
      signedMagnification: null,
      isOutOfBenchRange: false,
    };
  }

  const v = (objectDistanceCm * focalLengthCm) / diff;
  const signedMagnification = -v / objectDistanceCm;

  if (objectDistanceCm < focalLengthCm) {
    return {
      focalLengthCm,
      objectDistanceCm,
      lensOffsetYCm,
      regime: 'u_lt_f',
      imageType: 'virtual',
      imageDistanceCm: v,
      signedMagnification,
      isOutOfBenchRange: false,
    };
  }

  let regime: LensRegime;
  if (Math.abs(objectDistanceCm - 2 * focalLengthCm) <= SINGULARITY_EPS_CM) {
    regime = 'u_eq_2f';
  } else if (objectDistanceCm > 2 * focalLengthCm) {
    regime = 'u_gt_2f';
  } else {
    regime = 'f_lt_u_lt_2f';
  }

  return {
    focalLengthCm,
    objectDistanceCm,
    lensOffsetYCm,
    regime,
    imageType: 'real',
    imageDistanceCm: v,
    signedMagnification,
    isOutOfBenchRange: lensXCm + v > BENCH_MAX_X_CM,
  };
}

export interface CandleBurnDownInput {
  readonly focalLengthCm: number;
  readonly objectDistanceCm: number;
  /** Height of candle holder base relative to principal axis y = 0 (cm). */
  readonly candleBaseYCm: number;
  /** Remaining wax column height (cm). */
  readonly waxHeightCm: number;
  /** Flame height (cm), defaults to constant 4.4 cm (CANDLE_FLAME_HEIGHT_CM; does NOT shrink proportionally with wax). */
  readonly flameHeightCm?: number;
  /** Vertical offset of lens optical center (cm). */
  readonly lensOffsetYCm?: number;
  /** Vertical offset of screen center (cm). */
  readonly screenOffsetYCm?: number;
}

export interface CandleBurnDownResult {
  readonly solution: ParaxialImageSolution;
  readonly flameBottomYCm: number;
  readonly flameCenterYCm: number;
  readonly flameTopYCm: number;
  readonly imageFlameBottomYCm: number | null;
  readonly imageFlameCenterYCm: number | null;
  readonly imageFlameTopYCm: number | null;
  readonly imageFlameHeightCm: number | null;
  /** Image flame center relative to screen center (0 = centered on screen). */
  readonly imageCenterRelativeToScreenCm: number | null;
}

/**
 * Exact candle burn-down and coaxial misalignment solver (TL-07a / TL-07b).
 * Flame height remains constant as wax shortens; shifting the lens by Δy shifts
 * the image by Δy * (1 - m) without altering image height |m| * H_flame.
 */
export function evaluateCandleBurnDown(input: CandleBurnDownInput): CandleBurnDownResult {
  const flameH = input.flameHeightCm ?? CANDLE_FLAME_HEIGHT_CM;
  const lensOffsetY = input.lensOffsetYCm ?? 0;
  const screenOffsetY = input.screenOffsetYCm ?? 0;
  if (
    !Number.isFinite(input.candleBaseYCm) ||
    !Number.isFinite(input.waxHeightCm) ||
    input.waxHeightCm < 0 ||
    !Number.isFinite(flameH) ||
    flameH < 0 ||
    !Number.isFinite(screenOffsetY)
  ) {
    throw new RangeError('Candle dimensions and offsets must be finite (waxHeightCm/flameHeightCm >= 0)');
  }

  const flameBottomYCm = input.candleBaseYCm + input.waxHeightCm;
  const flameTopYCm = flameBottomYCm + flameH;
  const flameCenterYCm = 0.5 * (flameBottomYCm + flameTopYCm);

  const solution = solveThinLensParaxial(input.focalLengthCm, input.objectDistanceCm, lensOffsetY);
  if (solution.signedMagnification === null) {
    return {
      solution,
      flameBottomYCm,
      flameCenterYCm,
      flameTopYCm,
      imageFlameBottomYCm: null,
      imageFlameCenterYCm: null,
      imageFlameTopYCm: null,
      imageFlameHeightCm: null,
      imageCenterRelativeToScreenCm: null,
    };
  }

  const m = solution.signedMagnification;
  const mapY = (y1: number) => lensOffsetY + m * (y1 - lensOffsetY);
  const imageFlameBottomYCm = mapY(flameBottomYCm);
  const imageFlameTopYCm = mapY(flameTopYCm);
  const imageFlameCenterYCm = mapY(flameCenterYCm);
  const imageFlameHeightCm = Math.abs(imageFlameTopYCm - imageFlameBottomYCm);

  return {
    solution,
    flameBottomYCm,
    flameCenterYCm,
    flameTopYCm,
    imageFlameBottomYCm,
    imageFlameCenterYCm,
    imageFlameTopYCm,
    imageFlameHeightCm,
    imageCenterRelativeToScreenCm: imageFlameCenterYCm - screenOffsetY,
  };
}

export interface ReversibilityCheckResult {
  readonly u1: number;
  readonly v1: number;
  readonly m1: number;
  readonly u2: number;
  readonly v2: number;
  readonly m2: number;
  readonly magnificationProduct: number;
}

/**
 * Optical reversibility verification (TL-08): swapping object and real image distances
 * recovers u1 identically and satisfies m1 * m2 === 1.
 */
export function checkOpticalReversibility(
  focalLengthCm: number,
  u1: number,
): ReversibilityCheckResult {
  const first = solveThinLensParaxial(focalLengthCm, u1);
  if (first.imageType !== 'real' || first.imageDistanceCm === null || first.signedMagnification === null) {
    throw new RangeError('Reversibility check requires a real image (u1 > f)');
  }
  const u2 = first.imageDistanceCm;
  const second = solveThinLensParaxial(focalLengthCm, u2);
  if (second.imageDistanceCm === null || second.signedMagnification === null) {
    throw new Error('Unexpected singularity during reversibility check');
  }
  return {
    u1,
    v1: first.imageDistanceCm,
    m1: first.signedMagnification,
    u2,
    v2: second.imageDistanceCm,
    m2: second.signedMagnification,
    magnificationProduct: first.signedMagnification * second.signedMagnification,
  };
}

export interface PrincipalRay3D {
  readonly kind: 'parallel' | 'center' | 'focal' | 'edge';
  readonly incident: readonly [Vec3, Vec3];
  readonly refracted: readonly [Vec3, Vec3];
  /** Backward dashed extension (for virtual image intersection when u < f, or focal reference). */
  readonly virtualExtension: readonly [Vec3, Vec3] | null;
  /** Optional dashed guide from F1 to object tip for the focal ray when u < f. */
  readonly focalGuideExtension: readonly [Vec3, Vec3] | null;
  /** True when the special ray hits outside the physical lens aperture and is drawn as a virtual construction ray. */
  readonly isVirtualApertureRay?: boolean;
}

/**
 * Three standard principal rays with exact real/virtual dashed-line semantics across
 * u > f, u = f, and u < f (including the u < f focal ray whose backward extension passes through F1).
 * When `includeVirtualApertureRays` is true and a principal ray misses the physical lens aperture,
 * it is emitted as a virtual construction ray (`isVirtualApertureRay: true`) alongside a real ray
 * grazing the corresponding lens edge (`kind: 'edge'`).
 */
export function computeThreePrincipalRays3D(
  focalLengthCm: number,
  objectDistanceCm: number,
  objectTipYCm: number,
  lensOffsetYCm = 0,
  benchMinXCm = BENCH_MIN_X_CM,
  benchMaxXCm = BENCH_MAX_X_CM,
  lensRadiusCm?: number,
  includeVirtualApertureRays = false,
): readonly PrincipalRay3D[] {
  if (!Number.isFinite(focalLengthCm) || focalLengthCm <= 0) {
    throw new RangeError('focalLengthCm must be positive and finite');
  }
  if (!Number.isFinite(objectDistanceCm) || objectDistanceCm <= 0) {
    throw new RangeError('objectDistanceCm must be positive and finite');
  }
  if (
    !Number.isFinite(objectTipYCm) ||
    !Number.isFinite(lensOffsetYCm) ||
    !Number.isFinite(benchMinXCm) ||
    !Number.isFinite(benchMaxXCm)
  ) {
    throw new RangeError('objectTipYCm, lensOffsetYCm, and bench bounds must be finite');
  }
  if (lensRadiusCm !== undefined && (!Number.isFinite(lensRadiusCm) || lensRadiusCm <= 0)) {
    throw new RangeError('lensRadiusCm must be positive and finite when specified');
  }
  const f = focalLengthCm;
  const u = objectDistanceCm;
  const tip: Vec3 = { x: -u, y: objectTipYCm, z: 0 };
  const isVirtual = u < f - SINGULARITY_EPS_CM;
  const virtualEndXCm = isVirtual ? Math.max(benchMinXCm, (u * f) / (u - f)) : benchMinXCm;
  const maxApertureY = lensRadiusCm !== undefined ? lensRadiusCm * 0.96 : Number.POSITIVE_INFINITY;
  const rays: PrincipalRay3D[] = [];
  let addedTopEdge = false;
  let addedBottomEdge = false;

  const makeRay = (
    kind: PrincipalRay3D['kind'],
    yLens: number,
    focalGuideExtension: readonly [Vec3, Vec3] | null = null,
    isVirtualApertureRay = false,
  ): PrincipalRay3D => {
    const hit: Vec3 = { x: 0, y: yLens, z: 0 };
    const mIn = (yLens - tip.y) / u;
    const mOut = mIn - (yLens - lensOffsetYCm) / f;
    const endRight: Vec3 = { x: benchMaxXCm, y: yLens + mOut * benchMaxXCm, z: 0 };
    const virtualExtension: readonly [Vec3, Vec3] | null =
      isVirtual && kind !== 'edge'
        ? [hit, { x: virtualEndXCm, y: yLens + mOut * virtualEndXCm, z: 0 }]
        : null;
    return {
      kind,
      incident: [tip, hit],
      refracted: [hit, endRight],
      virtualExtension,
      focalGuideExtension,
      ...(isVirtualApertureRay ? { isVirtualApertureRay: true } : {}),
    };
  };

  const maybeAddEdgeRay = (yOutOfBounds: number) => {
    if (!Number.isFinite(maxApertureY)) return;
    const isTop = yOutOfBounds > lensOffsetYCm;
    if (isTop && !addedTopEdge) {
      addedTopEdge = true;
      rays.push(makeRay('edge', lensOffsetYCm + maxApertureY));
    } else if (!isTop && !addedBottomEdge) {
      addedBottomEdge = true;
      rays.push(makeRay('edge', lensOffsetYCm - maxApertureY));
    }
  };

  // 1. Parallel to principal axis -> refracts through right focus (+f, lensOffsetY)
  if (Math.abs(tip.y - lensOffsetYCm) <= maxApertureY) {
    rays.push(makeRay('parallel', tip.y));
  } else if (includeVirtualApertureRays) {
    rays.push(makeRay('parallel', tip.y, null, true));
    maybeAddEdgeRay(tip.y);
  }

  // 2. Through optical center (0, lensOffsetY) -> undeflected
  rays.push(makeRay('center', lensOffsetYCm));

  // 3. Through left focus (-f, lensOffsetY) -> refracts parallel to principal axis
  //    Physically only refracts if the intersection at x = 0 falls inside the lens glass aperture!
  //    When it misses the aperture, simply omit it (do not emit virtual or rim-edge rays).
  const denom = u - f;
  if (Math.abs(denom) > 1e-3) {
    const yFocalHit = lensOffsetYCm + (f * (tip.y - lensOffsetYCm)) / (f - u);
    if (Math.abs(yFocalHit - lensOffsetYCm) <= maxApertureY) {
      const focalGuide: readonly [Vec3, Vec3] | null = isVirtual
        ? [{ x: -f, y: lensOffsetYCm, z: 0 }, tip]
        : null;
      rays.push(makeRay('focal', yFocalHit, focalGuide));
    }
  }

  return rays;
}

export interface PointSourceFanRay3D {
  /** Normalized aperture fraction h / lensRadius in [-1, +1] (0 = through optical center). */
  readonly apertureFrac: number;
  readonly incident: readonly [Vec3, Vec3];
  readonly refracted: readonly [Vec3, Vec3];
  readonly slopeIn: number;
  readonly slopeOut: number;
  /**
   * Forward unrefracted extension past the lens (x > 0) along the incident direction.
   * Provided for the outer rays when u < f to demonstrate that even still-diverging rays
   * bend inward toward the principal axis / optical center ("会聚作用").
   */
  readonly unrefractedForwardGuide: readonly [Vec3, Vec3] | null;
}

/**
 * Multi-ray fan emitted from a point light bulb at (-u, sourceYCm, 0) through a thin convex lens.
 * Directly demonstrates all three emergence regimes on the principal axis:
 * - u > f: rays converge to the real conjugate point x = u*f / (u - f) and cross
 * - u = f: rays emerge strictly parallel (slopeOut = 0 for on-axis source)
 * - u < f: rays still diverge (0 < |slopeOut| < |slopeIn|), bending inward toward the optical axis
 */
export function computePointSourceFanRays3D(
  focalLengthCm: number,
  objectDistanceCm: number,
  sourceYCm = 0,
  lensOffsetYCm = 0,
  lensRadiusCm = DEFAULT_LENS_RADIUS_CM,
  benchMaxXCm = BENCH_MAX_X_CM,
  rayCount: 2 | 3 | 5 = 5,
): readonly PointSourceFanRay3D[] {
  if (!Number.isFinite(focalLengthCm) || focalLengthCm <= 0) {
    throw new RangeError('focalLengthCm must be positive and finite');
  }
  if (!Number.isFinite(objectDistanceCm) || objectDistanceCm <= 0) {
    throw new RangeError('objectDistanceCm must be positive and finite');
  }
  if (
    !Number.isFinite(sourceYCm) ||
    !Number.isFinite(lensOffsetYCm) ||
    !Number.isFinite(lensRadiusCm) ||
    lensRadiusCm <= 0 ||
    !Number.isFinite(benchMaxXCm) ||
    benchMaxXCm <= 0
  ) {
    throw new RangeError('Point source fan arguments must be finite and valid');
  }

  const f = focalLengthCm;
  const u = objectDistanceCm;
  const origin: Vec3 = { x: -u, y: sourceYCm, z: 0 };
  const isVirtual = u < f - SINGULARITY_EPS_CM;
  const fracs =
    rayCount === 2
      ? ([-0.82, 0.82] as const)
      : rayCount === 3
        ? ([-0.82, 0, 0.82] as const)
        : ([-0.84, -0.42, 0, 0.42, 0.84] as const);

  return fracs.map((frac) => {
    const h = frac * lensRadiusCm;
    const yLens = lensOffsetYCm + h;
    const hit: Vec3 = { x: 0, y: yLens, z: 0 };
    const slopeIn = (yLens - sourceYCm) / u;
    const slopeOut = slopeIn - h / f;
    const endRight: Vec3 = { x: benchMaxXCm, y: yLens + slopeOut * benchMaxXCm, z: 0 };

    let unrefractedForwardGuide: readonly [Vec3, Vec3] | null = null;
    if (isVirtual && Math.abs(frac) >= 0.8 && Math.abs(slopeIn) > 1e-4) {
      const maxDeltaY = 14.5;
      const xLimitByY = (maxDeltaY - Math.abs(h)) / Math.abs(slopeIn);
      const guideLenX = Math.max(4.0, Math.min(benchMaxXCm, 22.0, xLimitByY));
      unrefractedForwardGuide = [
        hit,
        { x: guideLenX, y: yLens + slopeIn * guideLenX, z: 0 },
      ];
    }

    return {
      apertureFrac: frac,
      incident: [origin, hit],
      refracted: [hit, endRight],
      slopeIn,
      slopeOut,
      unrefractedForwardGuide,
    };
  });
}

/** Adaptive focal-plane clip half-width ε(f) = min(0.25, 0.015 * f) cm (v2.3.1). */
export function adaptiveFocalClipEps(focalLengthCm: number): number {
  if (!Number.isFinite(focalLengthCm) || focalLengthCm <= 0) {
    return SINGULARITY_EPS_CM;
  }
  return Math.min(0.25, 0.015 * focalLengthCm);
}

/**
 * Exact 3D projective mapping for thin lens (defaults to external air n' = 1;
 * accepts n' = 1.336 for reduced-eye vitreous imaging so Mode B & Mode C stay 100% consistent).
 */
export function mapPointThinLens3D(
  p1: Vec3,
  focalLengthCm: number,
  lensOffsetYCm = 0,
  clipEps?: number,
  nPrime = 1,
): Vec3 {
  if (!Number.isFinite(focalLengthCm) || focalLengthCm <= 0) {
    throw new RangeError('focalLengthCm must be positive and finite');
  }
  if (!Number.isFinite(nPrime) || nPrime <= 0) {
    throw new RangeError('nPrime must be positive and finite');
  }
  if (
    !Number.isFinite(p1.x) ||
    !Number.isFinite(p1.y) ||
    !Number.isFinite(p1.z) ||
    !Number.isFinite(lensOffsetYCm)
  ) {
    throw new RangeError('Point coordinates and lensOffsetYCm must be finite');
  }
  const D = p1.x + focalLengthCm;
  const rawEps = clipEps ?? SINGULARITY_EPS_CM;
  const eps = Number.isFinite(rawEps) && rawEps > 0 ? rawEps : SINGULARITY_EPS_CM;
  const sideSign = D < 0 ? -1 : 1;
  const safeD = sideSign * Math.max(Math.abs(D), eps);
  const y1Tilde = p1.y - lensOffsetYCm;
  return {
    x: (nPrime * focalLengthCm * p1.x) / safeD,
    y: lensOffsetYCm + (focalLengthCm * y1Tilde) / safeD,
    z: (focalLengthCm * p1.z) / safeD,
  };
}

/**
 * Exact Jacobian matrix J = ∂P2/∂P1 (row-major 3x3) and its positive determinant f^4 / D^4.
 */
export function jacobianThinLens3D(
  p1: Vec3,
  focalLengthCm: number,
  lensOffsetYCm = 0,
  nPrime = 1,
): { readonly matrix: readonly [readonly [number, number, number], readonly [number, number, number], readonly [number, number, number]]; readonly determinant: number } {
  if (!Number.isFinite(focalLengthCm) || focalLengthCm <= 0) {
    throw new RangeError('focalLengthCm must be positive and finite');
  }
  if (!Number.isFinite(nPrime) || nPrime <= 0) {
    throw new RangeError('nPrime must be positive and finite');
  }
  if (
    !Number.isFinite(p1.x) ||
    !Number.isFinite(p1.y) ||
    !Number.isFinite(p1.z) ||
    !Number.isFinite(lensOffsetYCm)
  ) {
    throw new RangeError('Point coordinates and lensOffsetYCm must be finite');
  }
  const f = focalLengthCm;
  const D = p1.x + f;
  if (Math.abs(D) <= SINGULARITY_EPS_CM) {
    throw new RangeError('Jacobian is singular on the focal plane x1 = -f');
  }
  const y1Tilde = p1.y - lensOffsetYCm;
  const invD = 1 / D;
  const invD2 = invD * invD;
  const fInvD = f * invD;
  const matrix: readonly [
    readonly [number, number, number],
    readonly [number, number, number],
    readonly [number, number, number],
  ] = [
    [nPrime * f * f * invD2, 0, 0],
    [-f * y1Tilde * invD2, fInvD, 0],
    [-f * p1.z * invD2, 0, fInvD],
  ];
  const determinant = (nPrime * f * f * f * f) / (D * D * D * D);
  return { matrix, determinant };
}

/**
 * Singularity-free exact inverse-transpose normal transform (M3D-02).
 * Defaults to n' = 1 for external air thin lens; accepts n' = 1.336 for reduced-eye validation.
 *
 * Uses `sideSign = D < 0 ? -1 : 1`, `safeD = sideSign * max(|D|, eps)`, and
 * `|safeD| * n1.x` so even at D = 0 with n1 = (±1, 0, 0) the output is unit-length with zero NaN.
 */
export function mapNormalThinLens3D(
  p1: Vec3,
  n1: Vec3,
  focalLengthCm: number,
  lensOffsetYCm = 0,
  clipEps?: number,
  nPrime = 1,
): Vec3 {
  if (!Number.isFinite(focalLengthCm) || focalLengthCm <= 0) {
    throw new RangeError('focalLengthCm must be positive and finite');
  }
  if (!Number.isFinite(nPrime) || nPrime <= 0) {
    throw new RangeError('nPrime must be positive and finite');
  }
  if (
    !Number.isFinite(p1.x) ||
    !Number.isFinite(p1.y) ||
    !Number.isFinite(p1.z) ||
    !Number.isFinite(n1.x) ||
    !Number.isFinite(n1.y) ||
    !Number.isFinite(n1.z) ||
    !Number.isFinite(lensOffsetYCm)
  ) {
    throw new RangeError('Point, normal, and lensOffsetYCm must be finite');
  }
  const f = focalLengthCm;
  const D = p1.x + f;
  const rawEps = clipEps ?? adaptiveFocalClipEps(f);
  const eps = Number.isFinite(rawEps) && rawEps > 0 ? rawEps : SINGULARITY_EPS_CM;
  const sideSign = D < 0 ? -1 : 1;
  const safeD = sideSign * Math.max(Math.abs(D), eps);
  const y1Tilde = p1.y - lensOffsetYCm;

  const nx = Math.abs(safeD) * n1.x + sideSign * (y1Tilde * n1.y + p1.z * n1.z);
  const ny = sideSign * nPrime * f * n1.y;
  const nz = sideSign * nPrime * f * n1.z;
  const len = Math.hypot(nx, ny, nz);
  if (len <= 1e-12) {
    return { x: sideSign, y: 0, z: 0 };
  }
  return { x: nx / len, y: ny / len, z: nz / len };
}

/**
 * Zero-allocation fused point + inverse-transpose normal transform for hot CPU mesh mapping loops.
 * Writes `[p2.x, p2.y, p2.z, n2.x, n2.y, n2.z]` directly into `outBuf` at `outOffset`.
 * Returns `false` if any mapped position component is non-finite.
 */
export function mapPointAndNormalThinLens3DInto(
  px: number,
  py: number,
  pz: number,
  nxIn: number,
  nyIn: number,
  nzIn: number,
  focalLengthCm: number,
  lensOffsetYCm: number,
  clipEps: number,
  nPrime: number,
  outBuf: Float32Array,
  outOffset: number,
): boolean {
  const f = focalLengthCm;
  const D = px + f;
  const eps = Number.isFinite(clipEps) && clipEps > 0 ? clipEps : SINGULARITY_EPS_CM;
  const sideSign = D < 0 ? -1 : 1;
  const absSafeD = Math.max(Math.abs(D), eps);
  const safeD = sideSign * absSafeD;
  const y1Tilde = py - lensOffsetYCm;

  const x2 = (nPrime * f * px) / safeD;
  const y2 = lensOffsetYCm + (f * y1Tilde) / safeD;
  const z2 = (f * pz) / safeD;
  if (!Number.isFinite(x2) || !Number.isFinite(y2) || !Number.isFinite(z2)) {
    return false;
  }

  const nx = absSafeD * nxIn + sideSign * (y1Tilde * nyIn + pz * nzIn);
  const ny = sideSign * nPrime * f * nyIn;
  const nz = sideSign * nPrime * f * nzIn;
  const len = Math.hypot(nx, ny, nz);

  outBuf[outOffset] = x2;
  outBuf[outOffset + 1] = y2;
  outBuf[outOffset + 2] = z2;
  if (len <= 1e-12) {
    outBuf[outOffset + 3] = sideSign;
    outBuf[outOffset + 4] = 0;
    outBuf[outOffset + 5] = 0;
  } else {
    const invLen = 1 / len;
    outBuf[outOffset + 3] = nx * invLen;
    outBuf[outOffset + 4] = ny * invLen;
    outBuf[outOffset + 5] = nz * invLen;
  }
  return true;
}

/** Pre-allocated typed-array pool for CPU Sutherland-Hodgman focal-plane & AABB clipping. */
export interface FocalClipPool {
  readonly maxVertices: number;
  readonly realPositions: Float32Array;
  readonly realNormals: Float32Array;
  readonly realUvs: Float32Array;
  readonly virtualPositions: Float32Array;
  readonly virtualNormals: Float32Array;
  readonly virtualUvs: Float32Array;
  // Scratch buffers for polygon clipping (up to 12 vertices after 6-plane AABB clipping)
  readonly _polyA: Float32Array;
  readonly _polyB: Float32Array;
  readonly _polyC: Float32Array;
}

const STRIDE = 8; // px, py, pz, nx, ny, nz, u, v
/** Minimum distance on the incident (left) side of the thin lens plane (x1 <= -LENS_INCIDENT_EPS_CM). */
export const LENS_INCIDENT_EPS_CM = 0.05;
/** Display half-extent (cm) of the Mode B 3D conjugate image AABB clipping volume. */
export const MODE_B_IMAGE_BOUND_CM = 75;

export function createFocalClipPool(maxInputTriangles: number): FocalClipPool {
  // Worst-case on the virtual side: dual plane clipping (focal + lens incident) yields up to a 5-gon
  // (3 sub-triangles), each clipped by up to 6 AABB planes into a 9-gon (7 triangles = 21 vertices) -> 63 vertices/tri.
  const safeTriangles = Number.isFinite(maxInputTriangles) ? Math.max(1, Math.floor(maxInputTriangles)) : 1;
  const maxVertices = Math.max(63, safeTriangles * 63);
  return {
    maxVertices,
    realPositions: new Float32Array(maxVertices * 3),
    realNormals: new Float32Array(maxVertices * 3),
    realUvs: new Float32Array(maxVertices * 2),
    virtualPositions: new Float32Array(maxVertices * 3),
    virtualNormals: new Float32Array(maxVertices * 3),
    virtualUvs: new Float32Array(maxVertices * 2),
    _polyA: new Float32Array(12 * STRIDE),
    _polyB: new Float32Array(12 * STRIDE),
    _polyC: new Float32Array(12 * STRIDE),
  };
}

export interface FocalClipResult {
  readonly realVertexCount: number;
  readonly virtualVertexCount: number;
  readonly clipEps: number;
}

function writeVertexToScratch(
  buf: Float32Array,
  slot: number,
  px: number,
  py: number,
  pz: number,
  nx: number,
  ny: number,
  nz: number,
  u: number,
  v: number,
): void {
  const o = slot * STRIDE;
  buf[o] = px;
  buf[o + 1] = py;
  buf[o + 2] = pz;
  buf[o + 3] = nx;
  buf[o + 4] = ny;
  buf[o + 5] = nz;
  buf[o + 6] = u;
  buf[o + 7] = v;
}

/**
 * Clips a polygon (`vertCount` vertices) in `polyIn` against an arbitrary axis-aligned half-space:
 *   `axisSign * coord[axisIdx] + planeOffset >= 0`
 * Writes resulting vertices into `polyOut` and returns vertex count.
 */
function clipPolygonAxisHalfSpace(
  polyIn: Float32Array,
  vertCount: number,
  polyOut: Float32Array,
  axisIdx: 0 | 1 | 2,
  axisSign: -1 | 1,
  planeOffset: number,
): number {
  if (vertCount < 3) return 0;
  const maxOutVerts = Math.floor(polyOut.length / STRIDE);
  let outCount = 0;
  for (let i = 0; i < vertCount; i++) {
    const curOff = i * STRIDE;
    const nxtOff = ((i + 1) % vertCount) * STRIDE;
    const dCur = axisSign * polyIn[curOff + axisIdx]! + planeOffset;
    const dNxt = axisSign * polyIn[nxtOff + axisIdx]! + planeOffset;
    const curIn = dCur >= 0;
    const nxtIn = dNxt >= 0;

    if (curIn && outCount < maxOutVerts) {
      const dst = outCount * STRIDE;
      for (let k = 0; k < STRIDE; k++) polyOut[dst + k] = polyIn[curOff + k]!;
      outCount += 1;
    }

    if (curIn !== nxtIn && outCount < maxOutVerts) {
      const denom = dCur - dNxt;
      const t = Math.abs(denom) > 1e-12 ? dCur / denom : 0.5;
      const dst = outCount * STRIDE;
      const px = polyIn[curOff]! + t * (polyIn[nxtOff]! - polyIn[curOff]!);
      const py = polyIn[curOff + 1]! + t * (polyIn[nxtOff + 1]! - polyIn[curOff + 1]!);
      const pz = polyIn[curOff + 2]! + t * (polyIn[nxtOff + 2]! - polyIn[curOff + 2]!);
      let nx = polyIn[curOff + 3]! + t * (polyIn[nxtOff + 3]! - polyIn[curOff + 3]!);
      let ny = polyIn[curOff + 4]! + t * (polyIn[nxtOff + 4]! - polyIn[curOff + 4]!);
      let nz = polyIn[curOff + 5]! + t * (polyIn[nxtOff + 5]! - polyIn[curOff + 5]!);
      const nLen = Math.hypot(nx, ny, nz);
      if (nLen > 1e-12) {
        nx /= nLen;
        ny /= nLen;
        nz /= nLen;
      }
      const u = polyIn[curOff + 6]! + t * (polyIn[nxtOff + 6]! - polyIn[curOff + 6]!);
      const v = polyIn[curOff + 7]! + t * (polyIn[nxtOff + 7]! - polyIn[curOff + 7]!);
      polyOut[dst] = px;
      polyOut[dst + 1] = py;
      polyOut[dst + 2] = pz;
      polyOut[dst + 3] = nx;
      polyOut[dst + 4] = ny;
      polyOut[dst + 5] = nz;
      polyOut[dst + 6] = u;
      polyOut[dst + 7] = v;
      outCount += 1;
    }
  }
  return outCount;
}

/**
 * Clips a triangle in `polyIn` (3 vertices) against half-space `keepSign * (x + f) >= clipEps`.
 * - For real-image side (`x + f <= -clipEps`), pass `keepSign = -1`.
 * - For virtual-image side (`x + f >= +clipEps`), pass `keepSign = +1`.
 * Writes resulting 0, 3, or 4 polygon vertices into `polyOut` and returns vertex count.
 */
function clipTriangleHalfSpace(
  polyIn: Float32Array,
  polyOut: Float32Array,
  focalLengthCm: number,
  clipEps: number,
  keepSign: -1 | 1,
): number {
  return clipPolygonAxisHalfSpace(polyIn, 3, polyOut, 0, keepSign, keepSign * focalLengthCm - clipEps);
}

function appendClippedPolygon(
  poly: Float32Array,
  vertCount: number,
  outPos: Float32Array,
  outNorm: Float32Array,
  outUv: Float32Array,
  cursor: number,
  maxVertices: number,
): number {
  if (vertCount < 3) return cursor;
  // Fan-triangulate (0, 1, 2) and optional (0, 2, 3) preserving original winding (zero heap allocations)
  const triCount = vertCount - 2;
  let nextCursor = cursor;
  for (let t = 0; t < triCount; t++) {
    if (nextCursor + 3 > maxVertices) break;
    for (let k = 0; k < 3; k++) {
      const vertIdx = k === 0 ? 0 : k === 1 ? t + 1 : t + 2;
      const src = vertIdx * STRIDE;
      const pDst = nextCursor * 3;
      const uDst = nextCursor * 2;
      outPos[pDst] = poly[src]!;
      outPos[pDst + 1] = poly[src + 1]!;
      outPos[pDst + 2] = poly[src + 2]!;
      outNorm[pDst] = poly[src + 3]!;
      outNorm[pDst + 1] = poly[src + 4]!;
      outNorm[pDst + 2] = poly[src + 5]!;
      outUv[uDst] = poly[src + 6]!;
      outUv[uDst + 1] = poly[src + 7]!;
      nextCursor += 1;
    }
  }
  return nextCursor;
}

/**
 * CPU Sutherland-Hodgman dual-plane clipping against `D <= -ε(f)` (real side) and `D >= +ε(f)` (virtual side).
 * Reuses pre-allocated typed arrays in `pool` (no per-call heap allocations).
 */
export function clipMeshAgainstFocalPlane(
  srcPositions: Float32Array,
  srcNormals: Float32Array,
  srcUvs: Float32Array,
  srcIndices: Uint16Array | Uint32Array | null,
  focalLengthCm: number,
  pool: FocalClipPool,
  clipEps?: number,
): FocalClipResult {
  if (!Number.isFinite(focalLengthCm) || focalLengthCm <= 0) {
    throw new RangeError('focalLengthCm must be positive and finite');
  }
  const defaultEps = adaptiveFocalClipEps(focalLengthCm);
  const eps = clipEps !== undefined && Number.isFinite(clipEps) && clipEps > 0 ? clipEps : defaultEps;
  const maxVertexIdx = Math.min(Math.floor(srcPositions.length / 3), Math.floor(srcNormals.length / 3));
  const triCount = srcIndices ? Math.floor(srcIndices.length / 3) : Math.floor(maxVertexIdx / 3);
  let realCursor = 0;
  let virtualCursor = 0;

  for (let t = 0; t < triCount; t++) {
    const i0 = srcIndices ? srcIndices[t * 3]! : t * 3;
    const i1 = srcIndices ? srcIndices[t * 3 + 1]! : t * 3 + 1;
    const i2 = srcIndices ? srcIndices[t * 3 + 2]! : t * 3 + 2;
    if (i0 >= maxVertexIdx || i1 >= maxVertexIdx || i2 >= maxVertexIdx) {
      continue;
    }

    writeVertexToScratch(
      pool._polyA,
      0,
      srcPositions[i0 * 3]!,
      srcPositions[i0 * 3 + 1]!,
      srcPositions[i0 * 3 + 2]!,
      srcNormals[i0 * 3]!,
      srcNormals[i0 * 3 + 1]!,
      srcNormals[i0 * 3 + 2]!,
      srcUvs[i0 * 2] ?? 0,
      srcUvs[i0 * 2 + 1] ?? 0,
    );
    writeVertexToScratch(
      pool._polyA,
      1,
      srcPositions[i1 * 3]!,
      srcPositions[i1 * 3 + 1]!,
      srcPositions[i1 * 3 + 2]!,
      srcNormals[i1 * 3]!,
      srcNormals[i1 * 3 + 1]!,
      srcNormals[i1 * 3 + 2]!,
      srcUvs[i1 * 2] ?? 0,
      srcUvs[i1 * 2 + 1] ?? 0,
    );
    writeVertexToScratch(
      pool._polyA,
      2,
      srcPositions[i2 * 3]!,
      srcPositions[i2 * 3 + 1]!,
      srcPositions[i2 * 3 + 2]!,
      srcNormals[i2 * 3]!,
      srcNormals[i2 * 3 + 1]!,
      srcNormals[i2 * 3 + 2]!,
      srcUvs[i2 * 2] ?? 0,
      srcUvs[i2 * 2 + 1] ?? 0,
    );

    const realPolyCount = clipTriangleHalfSpace(pool._polyA, pool._polyB, focalLengthCm, eps, -1);
    realCursor = appendClippedPolygon(
      pool._polyB,
      realPolyCount,
      pool.realPositions,
      pool.realNormals,
      pool.realUvs,
      realCursor,
      pool.maxVertices,
    );

    const rawVirtualCount = clipTriangleHalfSpace(pool._polyA, pool._polyB, focalLengthCm, eps, 1);
    // Physical incident-side guard: discard any vertex that penetrated past the thin-lens plane (x1 > -0.05 cm)
    // so protruding geometry can NEVER generate unphysical pseudo-virtual images on the right of the lens!
    const virtualPolyCount =
      rawVirtualCount >= 3
        ? clipPolygonAxisHalfSpace(pool._polyB, rawVirtualCount, pool._polyC, 0, -1, -LENS_INCIDENT_EPS_CM)
        : 0;
    virtualCursor = appendClippedPolygon(
      pool._polyC,
      virtualPolyCount,
      pool.virtualPositions,
      pool.virtualNormals,
      pool.virtualUvs,
      virtualCursor,
      pool.maxVertices,
    );
  }

  return {
    realVertexCount: realCursor,
    virtualVertexCount: virtualCursor,
    clipEps: eps,
  };
}

/**
 * Smoothly clips a mapped 3D triangle (written into `pool._polyA[0..3*STRIDE)`) against the symmetric
 * AABB `[-boundLimitCm, +boundLimitCm]^3` using 6-plane Sutherland-Hodgman clipping, eliminating jagged
 * whole-triangle dropouts near the focal plane (paraboloids, hyperboloids, high-magnification frustums).
 */
export function clipMappedTriangleToAABB(
  pool: FocalClipPool,
  boundLimitCm: number,
  outPos: Float32Array,
  outNorm: Float32Array,
  outUv: Float32Array,
  cursor: number,
  maxVertices: number,
): number {
  const a = pool._polyA;
  const x0 = a[0]!;
  const y0 = a[1]!;
  const z0 = a[2]!;
  const x1 = a[STRIDE]!;
  const y1 = a[STRIDE + 1]!;
  const z1 = a[STRIDE + 2]!;
  const x2 = a[2 * STRIDE]!;
  const y2 = a[2 * STRIDE + 1]!;
  const z2 = a[2 * STRIDE + 2]!;

  if (
    !Number.isFinite(boundLimitCm) ||
    boundLimitCm <= 0 ||
    !Number.isFinite(x0) || !Number.isFinite(y0) || !Number.isFinite(z0) ||
    !Number.isFinite(x1) || !Number.isFinite(y1) || !Number.isFinite(z1) ||
    !Number.isFinite(x2) || !Number.isFinite(y2) || !Number.isFinite(z2)
  ) {
    return cursor;
  }

  const L = boundLimitCm;
  // Fast-accept: all 3 vertices strictly inside AABB (zero clipping work for >95% of triangles)
  if (
    Math.abs(x0) <= L && Math.abs(y0) <= L && Math.abs(z0) <= L &&
    Math.abs(x1) <= L && Math.abs(y1) <= L && Math.abs(z1) <= L &&
    Math.abs(x2) <= L && Math.abs(y2) <= L && Math.abs(z2) <= L
  ) {
    return appendClippedPolygon(a, 3, outPos, outNorm, outUv, cursor, maxVertices);
  }

  // Fast-reject: all 3 vertices outside the same half-space
  if (
    (x0 > L && x1 > L && x2 > L) || (x0 < -L && x1 < -L && x2 < -L) ||
    (y0 > L && y1 > L && y2 > L) || (y0 < -L && y1 < -L && y2 < -L) ||
    (z0 > L && z1 > L && z2 > L) || (z0 < -L && z1 < -L && z2 < -L)
  ) {
    return cursor;
  }

  // Ping-pong 6-plane Sutherland-Hodgman clip between _polyA and _polyB
  let src = pool._polyA;
  let dst = pool._polyB;
  let count = 3;
  count = clipPolygonAxisHalfSpace(src, count, dst, 0, -1, L);
  if (count < 3) return cursor;
  [src, dst] = [dst, src];
  count = clipPolygonAxisHalfSpace(src, count, dst, 0, 1, L);
  if (count < 3) return cursor;
  [src, dst] = [dst, src];
  count = clipPolygonAxisHalfSpace(src, count, dst, 1, -1, L);
  if (count < 3) return cursor;
  [src, dst] = [dst, src];
  count = clipPolygonAxisHalfSpace(src, count, dst, 1, 1, L);
  if (count < 3) return cursor;
  [src, dst] = [dst, src];
  count = clipPolygonAxisHalfSpace(src, count, dst, 2, -1, L);
  if (count < 3) return cursor;
  [src, dst] = [dst, src];
  count = clipPolygonAxisHalfSpace(src, count, dst, 2, 1, L);
  if (count < 3) return cursor;

  return appendClippedPolygon(dst, count, outPos, outNorm, outUv, cursor, maxVertices);
}

export type ModeBObjectId = 'cube' | 'sphere' | 'cone';

export interface ModeBObjectGeometrySpec {
  /** Maximum +X protrusion toward the lens across poses (cm), used for physical lens-clearance guards. */
  readonly frontClearanceExtentCm: number;
  /** Body axial front half-extent used for focal-plane straddling classification (cm). */
  readonly bodyFrontExtentCm: number;
  /** Body axial rear half-extent away from the lens (cm). */
  readonly bodyBackExtentCm: number;
  /** Canonical vertical height of the object (cm). */
  readonly heightCm: number;
  /** Safe minimum object distance in external air (f > 2.2 cm). */
  readonly airMinObjectDistanceCm: number;
}

/** Single source of truth for Mode B 3D object physical extents (cm). */
export const MODE_B_OBJECT_GEOMETRY: Record<ModeBObjectId, ModeBObjectGeometrySpec> = {
  sphere: {
    frontClearanceExtentCm: SPHERE_RADIUS_CM,
    bodyFrontExtentCm: SPHERE_RADIUS_CM,
    bodyBackExtentCm: SPHERE_RADIUS_CM,
    heightCm: SPHERE_RADIUS_CM * 2,
    airMinObjectDistanceCm: SPHERE_RADIUS_CM + SPHERE_CLEARANCE_CM, // 3.5 cm (preserves 7-state sphere contract)
  },
  cube: {
    frontClearanceExtentCm: 2.8,
    bodyFrontExtentCm: 2.8,
    bodyBackExtentCm: 2.8,
    heightCm: 5.6,
    airMinObjectDistanceCm: 4.0,
  },
  cone: {
    frontClearanceExtentCm: 3.0,
    bodyFrontExtentCm: 3.0,
    bodyBackExtentCm: 3.0,
    heightCm: 6.0,
    airMinObjectDistanceCm: 4.2,
  },
};

/**
 * Computes the physically safe minimum object distance u (cm) for a Mode B 3D object.
 * - In external air (f > 2.2 cm): guarantees the object stays on the
 *   incident side of the lens while preserving `SPHERE_MIN_U_CM = 3.5 cm` for sphere states 6 & 7.
 * - In reduced-eye mode (f <= 2.2 cm): keeps the entire object safely outside the eye's front focal plane with a
 *   3.8 cm margin (u_min = 8.5 cm for sphere at f = 1.7 cm, front surface 5.5 cm < 10 cm near point) so students can
 *   clearly observe near-point defocus while the real image stays compact (<= ~1.7 cm height) instead of inflating
 *   to multiple times the eyeball diameter behind the retina.
 */
export function getModeBMinObjectDistanceCm(kind: ModeBObjectId, focalLengthCm: number): number {
  const spec = MODE_B_OBJECT_GEOMETRY[kind];
  if (focalLengthCm <= 2.2) {
    return Number(Math.max(spec.airMinObjectDistanceCm, focalLengthCm + spec.frontClearanceExtentCm + 3.8).toFixed(2));
  }
  return spec.airMinObjectDistanceCm;
}

export interface ModeBObjectImagingSummary {
  readonly regime: 'real' | 'straddling-focus' | 'virtual';
  /** Exact maximum real-image transverse height (cm) when the whole body lies in the real region; null otherwise. */
  readonly maxRealImageHeightCm: number | null;
  /** True when the entire real image lies beyond `boundLimitCm` (nothing visible inside the stage clipping cube). */
  readonly isRealImageCompletelyOutOfBounds: boolean;
  /** Nearest & farthest real-image axial X coordinates (cm) when `regime === 'real'`; null otherwise. */
  readonly realImageNearXCm: number | null;
  readonly realImageFarXCm: number | null;
}

/**
 * Exact 3D imaging summary for all 3 Mode B solid objects, accounting for finite axial thickness
 * (so cube near-face height, cone far-base height, focal-plane straddling,
 * and out-of-bounds real images are never misreported by single-point center approximations).
 */
export function evaluateModeBObjectImaging(
  kind: ModeBObjectId,
  focalLengthCm: number,
  objectDistanceCm: number,
  nPrime = 1,
  boundLimitCm = MODE_B_IMAGE_BOUND_CM,
): ModeBObjectImagingSummary {
  if (!Number.isFinite(focalLengthCm) || focalLengthCm <= 0) {
    throw new RangeError('focalLengthCm must be positive');
  }
  if (!Number.isFinite(objectDistanceCm) || objectDistanceCm <= 0) {
    throw new RangeError('objectDistanceCm must be positive');
  }
  if (!Number.isFinite(nPrime) || nPrime <= 0) {
    throw new RangeError('nPrime must be positive');
  }
  if (!Number.isFinite(boundLimitCm) || boundLimitCm <= 0) {
    throw new RangeError('boundLimitCm must be positive');
  }
  const spec = MODE_B_OBJECT_GEOMETRY[kind];
  const tol = 0.05;
  const uFront = objectDistanceCm - spec.bodyFrontExtentCm;
  const uBack = objectDistanceCm + spec.bodyBackExtentCm;

  if (uBack < focalLengthCm - tol) {
    return {
      regime: 'virtual',
      maxRealImageHeightCm: null,
      isRealImageCompletelyOutOfBounds: false,
      realImageNearXCm: null,
      realImageFarXCm: null,
    };
  }

  if (uFront <= focalLengthCm + tol) {
    return {
      regime: 'straddling-focus',
      maxRealImageHeightCm: null,
      isRealImageCompletelyOutOfBounds: false,
      realImageNearXCm: null,
      realImageFarXCm: null,
    };
  }

  const realImageNearXCm = (nPrime * focalLengthCm * uBack) / (uBack - focalLengthCm);
  const realImageFarXCm = (nPrime * focalLengthCm * uFront) / (uFront - focalLengthCm);
  const isRealImageCompletelyOutOfBounds = realImageNearXCm > boundLimitCm;

  let maxRealImageHeightCm: number | null;
  const du = objectDistanceCm - focalLengthCm;
  if (kind === 'sphere') {
    const rad = SPHERE_RADIUS_CM;
    maxRealImageHeightCm = du > rad + tol ? (2 * focalLengthCm * rad) / Math.sqrt(du * du - rad * rad) : null;
  } else if (kind === 'cube') {
    // Largest transverse cross-section of a cube's real frustum is its near face (at u_front = u - 2.8 cm)
    maxRealImageHeightCm = uFront > focalLengthCm + tol ? (focalLengthCm / (uFront - focalLengthCm)) * spec.heightCm : null;
  } else {
    // Cone base (diameter 6.0 cm) lies at the far end (u_back = u + 3.0 cm); tip tapers to 0 at u_front
    maxRealImageHeightCm = (focalLengthCm / (uBack - focalLengthCm)) * spec.heightCm;
  }

  return {
    regime: 'real',
    maxRealImageHeightCm,
    isRealImageCompletelyOutOfBounds,
    realImageNearXCm,
    realImageFarXCm,
  };
}

export type SphereConjugateStateId = 1 | 2 | 3 | 4 | 5 | 6 | 7;

export interface SphereConjugateClassification {
  readonly state: SphereConjugateStateId;
  readonly quadricType: 'oblate-ellipsoid' | 'sphere' | 'prolate-ellipsoid' | 'paraboloid-right' | 'two-sheet-hyperboloid' | 'paraboloid-left' | 'virtual-ellipsoid';
  readonly label: string;
  readonly sphereRadiusCm: number;
  readonly uClampedCm: number;
  /** Axial semi-axis a_x (cm) for ellipsoid / sphere / hyperboloid; null for paraboloids. */
  readonly semiAxisXCm: number | null;
  /** Transverse semi-axis b_yz (cm) for ellipsoid / sphere / hyperboloid; null for paraboloids. */
  readonly semiAxisYZCm: number | null;
}

export interface SphereStateAvailability {
  readonly state6Available: boolean;
  readonly state7Available: boolean;
  readonly minFocalForState6Cm: number;
  readonly sphereRadiusCm: number;
  readonly minObjectDistanceCm: number;
}

const SPHERE_STATE_TOL_CM = 1e-4;

/**
 * UI & preset availability guard for sphere states 6 & 7 (M3D-05).
 * Fixed physical radius r = 3.0 cm and clearance δ = 0.5 cm => u_min = 3.5 cm.
 * State 6 requires f >= 2r + δ = 6.5 cm; State 7 requires f > 6.5 cm + tol so u_min < f - r - tol is reachable.
 */
export function getSpherePresetAvailability(
  focalLengthCm: number,
  radiusCm = SPHERE_RADIUS_CM,
  clearanceCm = SPHERE_CLEARANCE_CM,
): SphereStateAvailability {
  const minFocalForState6Cm = 2 * radiusCm + clearanceCm;
  return {
    state6Available: focalLengthCm >= minFocalForState6Cm - SPHERE_STATE_TOL_CM,
    state7Available: focalLengthCm > minFocalForState6Cm + SPHERE_STATE_TOL_CM,
    minFocalForState6Cm,
    sphereRadiusCm: radiusCm,
    minObjectDistanceCm: radiusCm + clearanceCm,
  };
}

/**
 * Exact object-distance snap targets (cm) for a finite-radius sphere / 2D circle:
 *   - Strict sphere / exact circle: f + sqrt((n' * f)^2 + r^2)
 *   - Right parabola: f + r
 *   - Focus (hyperbola): f
 *   - Left parabola: f - r (when >= minUCm)
 */
export function getSphereSnapTargets(
  focalLengthCm: number,
  radiusCm = SPHERE_RADIUS_CM,
  nPrime = 1,
  minUCm = radiusCm + SPHERE_CLEARANCE_CM,
): readonly number[] {
  const candidates = [
    Number((focalLengthCm + Math.hypot(nPrime * focalLengthCm, radiusCm)).toFixed(5)),
    Number((focalLengthCm + radiusCm).toFixed(4)),
    Number(focalLengthCm.toFixed(2)),
    Number((focalLengthCm - radiusCm).toFixed(4)),
  ];
  return candidates.filter((u) => u >= minUCm - 1e-6);
}

/**
 * Exact classification of the 7 conjugate image states of a sphere of radius r centered at (-u, 0, 0)
 * under thin-lens mapping with image-side refractive index `nPrime` (default 1 for external air;
 * 1.336 for reduced-eye vitreous), based on A = (u - f)^2 - r^2:
 *   a_x  = n' * f^2 * r / |A|
 *   b_yz = f * r / sqrt(|A|)
 *   Strict sphere condition a_x = b_yz <=> u_sphere = f + sqrt((n' * f)^2 + r^2).
 */
export function classifySphereConjugateState(
  focalLengthCm: number,
  objectDistanceCm: number,
  radiusCm = SPHERE_RADIUS_CM,
  clearanceCm = SPHERE_CLEARANCE_CM,
  nPrime = 1,
): SphereConjugateClassification {
  if (!Number.isFinite(focalLengthCm) || focalLengthCm <= 0) {
    throw new RangeError('focalLengthCm must be positive and finite');
  }
  if (!Number.isFinite(objectDistanceCm) || objectDistanceCm <= 0) {
    throw new RangeError('objectDistanceCm must be positive and finite');
  }
  if (!Number.isFinite(radiusCm) || radiusCm <= 0) {
    throw new RangeError('radiusCm must be positive and finite');
  }
  if (!Number.isFinite(clearanceCm) || clearanceCm < 0) {
    throw new RangeError('clearanceCm must be non-negative and finite');
  }
  if (!Number.isFinite(nPrime) || nPrime <= 0) {
    throw new RangeError('nPrime must be positive and finite');
  }
  const f = focalLengthCm;
  const r = radiusCm;
  const uMin = r + clearanceCm;
  const u = Math.max(objectDistanceCm, uMin);
  const A = (u - f) * (u - f) - r * r;
  const tol = SPHERE_STATE_TOL_CM;

  // Semi-axes for non-parabolic cases (A != 0):
  //   a_x  = n' * f^2 * r / |A|
  //   b_yz = f * r / sqrt(|A|)
  const calcAxes = (): { ax: number; byz: number } => {
    const absA = Math.max(1e-9, Math.abs(A));
    return {
      ax: (nPrime * f * f * r) / absA,
      byz: (f * r) / Math.sqrt(absA),
    };
  };

  // Real-side disjoint from focal plane: u > f + r
  if (u > f + r + tol) {
    const uSphere = f + Math.sqrt(nPrime * f * nPrime * f + r * r);
    const { ax, byz } = calcAxes();
    if (Math.abs(u - uSphere) <= tol) {
      return {
        state: 2,
        quadricType: 'sphere',
        label: '状态 2 · 严格旋转球面（实像）',
        sphereRadiusCm: r,
        uClampedCm: u,
        semiAxisXCm: ax,
        semiAxisYZCm: byz,
      };
    }
    if (u > uSphere) {
      return {
        state: 1,
        quadricType: 'oblate-ellipsoid',
        label: '状态 1 · 扁旋转椭球（实像）',
        sphereRadiusCm: r,
        uClampedCm: u,
        semiAxisXCm: ax,
        semiAxisYZCm: byz,
      };
    }
    return {
      state: 3,
      quadricType: 'prolate-ellipsoid',
      label: '状态 3 · 长旋转椭球（实像）',
      sphereRadiusCm: r,
      uClampedCm: u,
      semiAxisXCm: ax,
      semiAxisYZCm: byz,
    };
  }

  // Right-tangent to focal plane: u = f + r
  if (Math.abs(u - (f + r)) <= tol) {
    return {
      state: 4,
      quadricType: 'paraboloid-right',
      label: '状态 4 · 旋转抛物面（实像，开口向右）',
      sphereRadiusCm: r,
      uClampedCm: u,
      semiAxisXCm: null,
      semiAxisYZCm: null,
    };
  }

  // When f < 2r + clearance, u_min >= f - r so state 5 covers [u_min, f + r)
  const avail = getSpherePresetAvailability(f, r, clearanceCm);
  if (!avail.state6Available || u > f - r + tol) {
    const { ax, byz } = calcAxes();
    return {
      state: 5,
      quadricType: 'two-sheet-hyperboloid',
      label: '状态 5 · 双叶旋转双曲面（左叶虚像 + 右叶实像）',
      sphereRadiusCm: r,
      uClampedCm: u,
      semiAxisXCm: ax,
      semiAxisYZCm: byz,
    };
  }

  // Left-tangent to focal plane: u = f - r (requires f >= 2r + clearance)
  if (Math.abs(u - (f - r)) <= tol) {
    return {
      state: 6,
      quadricType: 'paraboloid-left',
      label: '状态 6 · 旋转抛物面（虚像，开口向左）',
      sphereRadiusCm: r,
      uClampedCm: u,
      semiAxisXCm: null,
      semiAxisYZCm: null,
    };
  }

  // Fully inside focal plane: u_min <= u < f - r (requires f > 2r + clearance)
  const { ax, byz } = calcAxes();
  return {
    state: 7,
    quadricType: 'virtual-ellipsoid',
    label: '状态 7 · 焦内虚像旋转椭球',
    sphereRadiusCm: r,
    uClampedCm: u,
    semiAxisXCm: ax,
    semiAxisYZCm: byz,
  };
}
