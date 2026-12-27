/**
 * Pure 3D ideal air-to-air thin convex lens solver (strictly n = n' = 1).
 *
 * Reuses `src/domain/solvers/optics2d.ts` for shared regime types & snapping.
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

import {
  snapOpticalDistance,
  type LensRegime,
} from '../solvers/optics2d.ts';
import {
  BENCH_MAX_X_CM,
  BENCH_MIN_X_CM,
  CANDLE_FLAME_HEIGHT_CM,
  SPHERE_CLEARANCE_CM,
  SPHERE_RADIUS_CM,
} from './presets.ts';

export { snapOpticalDistance, type LensRegime };

export const SINGULARITY_EPS_CM = 1e-7;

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
): ParaxialImageSolution {
  if (!Number.isFinite(focalLengthCm) || focalLengthCm <= 0) {
    throw new RangeError('focalLengthCm must be positive and finite');
  }
  if (!Number.isFinite(objectDistanceCm) || objectDistanceCm <= 0) {
    throw new RangeError('objectDistanceCm must be positive and finite');
  }
  if (!Number.isFinite(lensOffsetYCm)) {
    throw new RangeError('lensOffsetYCm must be finite');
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
    isOutOfBenchRange: v > BENCH_MAX_X_CM,
  };
}

export interface CandleBurnDownInput {
  readonly focalLengthCm: number;
  readonly objectDistanceCm: number;
  /** Height of candle holder base relative to principal axis y = 0 (cm). */
  readonly candleBaseYCm: number;
  /** Remaining wax column height (cm). */
  readonly waxHeightCm: number;
  /** Flame height (cm), defaults to constant 1.6 cm (does NOT shrink proportionally with wax). */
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
  readonly kind: 'parallel' | 'center' | 'focal';
  readonly incident: readonly [Vec3, Vec3];
  readonly refracted: readonly [Vec3, Vec3];
  /** Backward dashed extension (for virtual image intersection when u < f, or focal reference). */
  readonly virtualExtension: readonly [Vec3, Vec3] | null;
  /** Optional dashed guide from F1 to object tip for the focal ray when u < f. */
  readonly focalGuideExtension: readonly [Vec3, Vec3] | null;
}

/**
 * Three standard principal rays with exact real/virtual dashed-line semantics across
 * u > f, u = f, and u < f (including the u < f focal ray whose backward extension passes through F1).
 */
export function computeThreePrincipalRays3D(
  focalLengthCm: number,
  objectDistanceCm: number,
  objectTipYCm: number,
  lensOffsetYCm = 0,
  benchMinXCm = BENCH_MIN_X_CM,
  benchMaxXCm = BENCH_MAX_X_CM,
  lensRadiusCm?: number,
): readonly PrincipalRay3D[] {
  if (!Number.isFinite(focalLengthCm) || focalLengthCm <= 0) {
    throw new RangeError('focalLengthCm must be positive and finite');
  }
  if (!Number.isFinite(objectDistanceCm) || objectDistanceCm <= 0) {
    throw new RangeError('objectDistanceCm must be positive and finite');
  }
  const f = focalLengthCm;
  const u = objectDistanceCm;
  const tip: Vec3 = { x: -u, y: objectTipYCm, z: 0 };
  const isVirtual = u < f - SINGULARITY_EPS_CM;
  const maxApertureY = lensRadiusCm !== undefined ? lensRadiusCm * 0.96 : Number.POSITIVE_INFINITY;
  const rays: PrincipalRay3D[] = [];

  const makeRay = (
    kind: PrincipalRay3D['kind'],
    yLens: number,
    focalGuideExtension: readonly [Vec3, Vec3] | null = null,
  ): PrincipalRay3D => {
    const hit: Vec3 = { x: 0, y: yLens, z: 0 };
    const mIn = (yLens - tip.y) / u;
    const mOut = mIn - (yLens - lensOffsetYCm) / f;
    const endRight: Vec3 = { x: benchMaxXCm, y: yLens + mOut * benchMaxXCm, z: 0 };
    const virtualExtension: readonly [Vec3, Vec3] | null = isVirtual
      ? [hit, { x: benchMinXCm, y: yLens + mOut * benchMinXCm, z: 0 }]
      : null;
    return {
      kind,
      incident: [tip, hit],
      refracted: [hit, endRight],
      virtualExtension,
      focalGuideExtension,
    };
  };

  // 1. Parallel to principal axis -> refracts through right focus (+f, lensOffsetY)
  if (Math.abs(tip.y - lensOffsetYCm) <= maxApertureY) {
    rays.push(makeRay('parallel', tip.y));
  }

  // 2. Through optical center (0, lensOffsetY) -> undeflected
  rays.push(makeRay('center', lensOffsetYCm));

  // 3. Through left focus (-f, lensOffsetY) -> refracts parallel to principal axis
  //    Physically only refracts if the intersection at x = 0 falls inside the lens glass aperture!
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

/** Adaptive focal-plane clip half-width ε(f) = min(0.25, 0.015 * f) cm (v2.3.1). */
export function adaptiveFocalClipEps(focalLengthCm: number): number {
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

/** Pre-allocated typed-array pool for CPU Sutherland-Hodgman focal-plane clipping. */
export interface FocalClipPool {
  readonly maxVertices: number;
  readonly realPositions: Float32Array;
  readonly realNormals: Float32Array;
  readonly realUvs: Float32Array;
  readonly virtualPositions: Float32Array;
  readonly virtualNormals: Float32Array;
  readonly virtualUvs: Float32Array;
  // Scratch buffers for a single triangle clipped to up to 4 vertices (at most 2 output triangles)
  readonly _polyA: Float32Array;
  readonly _polyB: Float32Array;
}

const STRIDE = 8; // px, py, pz, nx, ny, nz, u, v

export function createFocalClipPool(maxInputTriangles: number): FocalClipPool {
  // Worst-case each triangle splits into 2 triangles (6 vertices) per side
  const safeTriangles = Number.isFinite(maxInputTriangles) ? Math.max(1, Math.floor(maxInputTriangles)) : 1;
  const maxVertices = Math.max(6, safeTriangles * 6);
  return {
    maxVertices,
    realPositions: new Float32Array(maxVertices * 3),
    realNormals: new Float32Array(maxVertices * 3),
    realUvs: new Float32Array(maxVertices * 2),
    virtualPositions: new Float32Array(maxVertices * 3),
    virtualNormals: new Float32Array(maxVertices * 3),
    virtualUvs: new Float32Array(maxVertices * 2),
    _polyA: new Float32Array(4 * STRIDE),
    _polyB: new Float32Array(4 * STRIDE),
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
  let outCount = 0;
  for (let i = 0; i < 3; i++) {
    const curOff = i * STRIDE;
    const nxtOff = ((i + 1) % 3) * STRIDE;
    const dCur = keepSign * (polyIn[curOff]! + focalLengthCm) - clipEps;
    const dNxt = keepSign * (polyIn[nxtOff]! + focalLengthCm) - clipEps;
    const curIn = dCur >= 0;
    const nxtIn = dNxt >= 0;

    if (curIn) {
      const dst = outCount * STRIDE;
      for (let k = 0; k < STRIDE; k++) polyOut[dst + k] = polyIn[curOff + k]!;
      outCount += 1;
    }

    if (curIn !== nxtIn) {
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
  // Fan-triangulate (0, 1, 2) and optional (0, 2, 3) preserving original winding
  const triCount = vertCount - 2;
  let nextCursor = cursor;
  for (let t = 0; t < triCount; t++) {
    if (nextCursor + 3 > maxVertices) break;
    const indices = [0, t + 1, t + 2];
    for (let k = 0; k < 3; k++) {
      const src = indices[k]! * STRIDE;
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
  const eps = clipEps ?? adaptiveFocalClipEps(focalLengthCm);
  const triCount = srcIndices ? Math.floor(srcIndices.length / 3) : Math.floor(srcPositions.length / 9);
  let realCursor = 0;
  let virtualCursor = 0;

  for (let t = 0; t < triCount; t++) {
    const i0 = srcIndices ? srcIndices[t * 3]! : t * 3;
    const i1 = srcIndices ? srcIndices[t * 3 + 1]! : t * 3 + 1;
    const i2 = srcIndices ? srcIndices[t * 3 + 2]! : t * 3 + 2;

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

    const virtualPolyCount = clipTriangleHalfSpace(pool._polyA, pool._polyB, focalLengthCm, eps, 1);
    virtualCursor = appendClippedPolygon(
      pool._polyB,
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
