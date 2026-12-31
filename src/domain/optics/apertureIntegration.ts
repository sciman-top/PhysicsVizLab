/**
 * Deterministic CPU reference implementation of Backward Aperture Integration
 * for geometric screen irradiance, exact solid-angle weighting, finite-aperture
 * defocus, left/right occlusion, special image planes, and B3 collimated parallel beam.
 *
 * Pure domain module: zero DOM / Canvas / React / Three.js dependencies; zero Math.random().
 */

import {
  CANDLE_FLAME_MAX_RADIUS_CM,
  DEFAULT_LENS_RADIUS_CM,
  F_LED_CHIP_HALF_SIDE_CM,
  F_LED_CHIPS,
  HALF_CARD_HEIGHT_CM,
  ONE_OCCLUDER_SPEC,
  SOURCE_TEXTURE_MAX_LOD,
  SOURCE_TEXTURE_RESOLUTION,
  SOURCE_TEXTURE_WORLD_WIDTH_CM,
} from './presets.ts';

export interface DiskSample2D {
  /** Normalized radial coordinate in [-1, 1] along y. */
  readonly u: number;
  /** Normalized radial coordinate in [-1, 1] along z. */
  readonly v: number;
}

const GOLDEN_ANGLE_RAD = Math.PI * (3 - Math.sqrt(5));

/** Deterministic Fibonacci disk samples on the unit disk (zero Math.random). */
export function generateFibonacciDiskSamples(count: number): readonly DiskSample2D[] {
  const safeCount = Number.isFinite(count) ? Math.floor(count) : 1;
  const n = Math.min(65536, Math.max(1, safeCount));
  const out: DiskSample2D[] = [];
  for (let i = 0; i < n; i++) {
    const r = Math.sqrt((i + 0.5) / n);
    const theta = i * GOLDEN_ANGLE_RAD;
    out.push({
      u: r * Math.cos(theta),
      v: r * Math.sin(theta),
    });
  }
  return out;
}

/** Module-level cached 1024-sample Fibonacci disk to avoid hot-path allocations. */
const DEFAULT_144_DISK_SAMPLES: readonly DiskSample2D[] = generateFibonacciDiskSamples(144);
const DEFAULT_1024_DISK_SAMPLES: readonly DiskSample2D[] = generateFibonacciDiskSamples(1024);

/**
 * Analytic geometric circle-of-confusion diameter on the screen (cm):
 *   D_CoC = 2 * R_lens * |1 - x_s / v|
 * In the collimated limit v -> ±Infinity (u = f), D_CoC = 2 * R_lens.
 */
export function analyticCoCDiameterCm(
  lensRadiusCm: number,
  screenXCm: number,
  imageDistanceCm: number,
): number {
  if (Number.isNaN(imageDistanceCm) || Math.abs(imageDistanceCm) < 1e-12) {
    throw new RangeError('imageDistanceCm must be non-NaN and non-zero');
  }
  if (!Number.isFinite(lensRadiusCm) || lensRadiusCm <= 0 || !Number.isFinite(screenXCm)) {
    return 0;
  }
  if (!Number.isFinite(imageDistanceCm)) {
    return 2 * lensRadiusCm;
  }
  const coc = 2 * lensRadiusCm * Math.abs(1 - screenXCm / imageDistanceCm);
  return Number.isFinite(coc) && coc >= 0 ? coc : 0;
}

/**
 * Exact geometric form-factor weight per unit lens area, normalized at reference distance x_ref:
 *   w_k = cosθ_lens * cosθ_screen / d² * x_ref²
 *       = x_s² / (x_s² + (eta - y_s)² + (zeta - z_s)²)² * x_ref²
 * Screen irradiance needs BOTH obliquity factors: cosθ_lens = x_s/d is the projected solid angle
 * of the lens sample, and cosθ_screen = x_s/d is the inclination of the same ray on the screen.
 * (The previous single-factor form over-weighted off-axis screen points by 1/cosθ_screen.)
 */
export function exactSolidAngleWeight(
  screenXCm: number,
  screenYCm: number,
  screenZCm: number,
  etaCm: number,
  zetaCm: number,
  refDistanceCm: number,
): number {
  if (
    !Number.isFinite(screenXCm) ||
    !Number.isFinite(screenYCm) ||
    !Number.isFinite(screenZCm) ||
    !Number.isFinite(etaCm) ||
    !Number.isFinite(zetaCm) ||
    !Number.isFinite(refDistanceCm)
  ) {
    return 0;
  }
  const dy = etaCm - screenYCm;
  const dz = zetaCm - screenZCm;
  const dist2 = screenXCm * screenXCm + dy * dy + dz * dz;
  if (!Number.isFinite(dist2) || dist2 <= 1e-12) return 0;
  const weight = ((screenXCm * screenXCm) / (dist2 * dist2)) * (refDistanceCm * refDistanceCm);
  return Number.isFinite(weight) && weight >= 0 ? weight : 0;
}

/**
 * Computes WebGL2 Mipmap LOD level for the source texture (v2.3.1 Section 4.2):
 *   K = 1 + u/x_s - u/f
 *   Δd = |K| * R_lens * sqrt(π / N)
 *   lod = clamp(log2(Δd * res / W_src_cm), 0, maxLod)
 */
export function computeSourceTextureLod(
  uCm: number,
  fCm: number,
  screenXCm: number,
  lensRadiusCm: number,
  sampleCount: number,
  texResolution = SOURCE_TEXTURE_RESOLUTION,
  texWorldWidthCm = SOURCE_TEXTURE_WORLD_WIDTH_CM,
  maxLod = SOURCE_TEXTURE_MAX_LOD,
): number {
  if (
    !Number.isFinite(uCm) ||
    !Number.isFinite(fCm) ||
    !Number.isFinite(screenXCm) ||
    !Number.isFinite(lensRadiusCm) ||
    lensRadiusCm <= 0 ||
    Math.abs(screenXCm) <= 1e-9 ||
    Math.abs(fCm) <= 1e-9 ||
    !Number.isFinite(texResolution) ||
    texResolution <= 0 ||
    !Number.isFinite(texWorldWidthCm) ||
    texWorldWidthCm <= 0 ||
    !Number.isFinite(maxLod) ||
    maxLod <= 0
  ) {
    return 0;
  }
  const safeSamples = Number.isFinite(sampleCount) ? Math.max(1, sampleCount) : 1;
  const K = 1 + uCm / screenXCm - uCm / fCm;
  if (!Number.isFinite(K) || Math.abs(K) < 1e-5) return 0;
  const deltaD = Math.abs(K) * lensRadiusCm * Math.sqrt(Math.PI / safeSamples);
  const texels = (deltaD * texResolution) / texWorldWidthCm;
  if (!Number.isFinite(texels) || texels <= 1) return 0;
  const lod = Math.log2(texels);
  return Number.isFinite(lod) ? Math.min(maxLod, Math.max(0, lod)) : 0;
}

/**
 * Analytic geometric shadow magnification for an on-axis point source with a right-side occluder (0 < x_o < x_s):
 *   M_shadow = (1 - x_s / v) / (1 - x_o / v)
 * Returns null at the singular real-image plane x_o = v.
 */
export function analyticRightShadowMagnification(
  imageDistanceCm: number,
  occluderXCm: number,
  screenXCm: number,
): number | null {
  if (
    !Number.isFinite(imageDistanceCm) ||
    Math.abs(imageDistanceCm) <= 1e-12 ||
    !Number.isFinite(occluderXCm) ||
    !Number.isFinite(screenXCm)
  ) {
    return null;
  }
  const denom = 1 - occluderXCm / imageDistanceCm;
  if (Math.abs(denom) <= 1e-9) return null;
  return (1 - screenXCm / imageDistanceCm) / denom;
}

export type ApertureSource =
  | { readonly kind: 'disk'; readonly centerYCm: number; readonly centerZCm: number; readonly radiusCm: number }
  | { readonly kind: 'f-led'; readonly offsetYCm?: number }
  | { readonly kind: 'candle'; readonly flameBottomYCm: number; readonly flameHeightCm: number; readonly halfWidthCm?: number };

export type ApertureOccluder =
  | { readonly kind: 'none' }
  /**
   * Half-lens top/bottom opaque card.
   * `cutEdgeYCm` is ALWAYS expressed in **lens-local Y coordinates** (offset relative to `lensOffsetYCm`),
   * matching the GPU shader (`uOccOffsetY`). Callers with world-space Y must query via
   * `isPointOccludedWithLensFrame(occluder, worldYCm, worldZCm, lensOffsetYCm)`.
   */
  | { readonly kind: 'half-lens-top'; readonly xCm: number; readonly cutEdgeYCm?: number; readonly cardSizeCm?: number }
  | { readonly kind: 'half-lens-bottom'; readonly xCm: number; readonly cutEdgeYCm?: number; readonly cardSizeCm?: number }
  | { readonly kind: 'disk'; readonly xCm: number; readonly centerYCm: number; readonly centerZCm: number; readonly radiusCm: number }
  | { readonly kind: 'one-shape'; readonly xCm: number; readonly centerYCm?: number; readonly centerZCm?: number };

/** Returns true if point (y, z) is blocked by the opaque occluder. */
export function isPointOccluded(occluder: ApertureOccluder, yCm: number, zCm: number): boolean {
  if (!Number.isFinite(yCm) || !Number.isFinite(zCm)) return false;
  switch (occluder.kind) {
    case 'none':
      return false;
    case 'half-lens-top': {
      const cutEdge =
        occluder.cutEdgeYCm !== undefined && Number.isFinite(occluder.cutEdgeYCm)
          ? occluder.cutEdgeYCm
          : 0;
      const hasCustomSize = occluder.cardSizeCm !== undefined && Number.isFinite(occluder.cardSizeCm) && occluder.cardSizeCm > 0;
      const cardH = hasCustomSize ? occluder.cardSizeCm! : HALF_CARD_HEIGHT_CM;
      const halfW = cardH * 0.5;
      return (
        Math.abs(zCm) <= halfW &&
        yCm >= cutEdge &&
        yCm <= cutEdge + cardH
      );
    }
    case 'half-lens-bottom': {
      const cutEdge =
        occluder.cutEdgeYCm !== undefined && Number.isFinite(occluder.cutEdgeYCm)
          ? occluder.cutEdgeYCm
          : 0;
      const hasCustomSize = occluder.cardSizeCm !== undefined && Number.isFinite(occluder.cardSizeCm) && occluder.cardSizeCm > 0;
      const cardH = hasCustomSize ? occluder.cardSizeCm! : HALF_CARD_HEIGHT_CM;
      const halfW = cardH * 0.5;
      return (
        Math.abs(zCm) <= halfW &&
        yCm <= cutEdge &&
        yCm >= cutEdge - cardH
      );
    }
    case 'disk': {
      if (!Number.isFinite(occluder.radiusCm) || occluder.radiusCm <= 0) return false;
      const dy = yCm - occluder.centerYCm;
      const dz = zCm - occluder.centerZCm;
      return dy * dy + dz * dz <= occluder.radiusCm * occluder.radiusCm;
    }
    case 'one-shape': {
      const dy = yCm - (occluder.centerYCm ?? 0);
      const dz = zCm - (occluder.centerZCm ?? 0);
      const s = ONE_OCCLUDER_SPEC;
      // Outside the circular window within the black rectangular plate is opaque
      if (Math.abs(dz) <= s.plateHalfWidthCm && Math.abs(dy) <= s.plateHalfHeightCm) {
        if (dz * dz + dy * dy > s.holeRadiusCm * s.holeRadiusCm) {
          return true;
        }
      }
      // Pointed-top "1": upper edge slopes straight from apex (z = -stemHalfWidthCm, y = stemTopYCm)
      // to serif tip (z = serifTipZCm, y = serifTipYCm)
      if (dz >= -s.stemHalfWidthCm && dz <= s.serifTipZCm) {
        const t = (dz + s.stemHalfWidthCm) / (s.serifTipZCm + s.stemHalfWidthCm);
        const yUpper = s.stemTopYCm + t * (s.serifTipYCm - s.stemTopYCm);
        const yLower = dz <= s.stemHalfWidthCm ? s.stemBottomYCm : yUpper - s.serifThicknessCm;
        if (dy >= yLower && dy <= yUpper) {
          return true;
        }
      }
      return false;
    }
  }
}

/** Evaluates source radiance in [0, 1] at object-plane point (y, z). */
export function evaluateSourceRadiance(source: ApertureSource, yCm: number, zCm: number): number {
  switch (source.kind) {
    case 'disk': {
      // Analytic circular disk check (Guard B: no 24 cm texture border clipping for wide backlights)
      if (!Number.isFinite(source.radiusCm) || source.radiusCm <= 0) return 0;
      const dy = yCm - source.centerYCm;
      const dz = zCm - source.centerZCm;
      return dy * dy + dz * dz <= source.radiusCm * source.radiusCm ? 1 : 0;
    }
    case 'f-led': {
      const oy = source.offsetYCm ?? 0;
      for (let i = 0; i < F_LED_CHIPS.length; i++) {
        const c = F_LED_CHIPS[i]!;
        if (
          Math.abs(yCm - (c.y + oy)) <= F_LED_CHIP_HALF_SIDE_CM &&
          Math.abs(zCm - c.z) <= F_LED_CHIP_HALF_SIDE_CM
        ) {
          return 1;
        }
      }
      return 0;
    }
    case 'candle': {
      const h = source.flameHeightCm;
      if (!Number.isFinite(h) || h <= 1e-9) return 0;
      const hw = source.halfWidthCm ?? CANDLE_FLAME_MAX_RADIUS_CM;
      if (!Number.isFinite(hw) || hw <= 0) return 0;
      const localY = yCm - source.flameBottomYCm;
      if (localY < 0 || localY > h) return 0;
      const t = localY / h; // 0 = base, 1 = tip
      // Smooth teardrop envelope
      const widthAtY = hw * Math.sin(Math.PI * Math.pow(t, 0.72));
      if (Math.abs(zCm) > widthAtY) return 0;
      return 0.65 + 0.35 * (1 - Math.abs(zCm) / Math.max(1e-6, widthAtY));
    }
  }
}

export interface ApertureIntegrationParams {
  readonly focalLengthCm: number;
  readonly objectDistanceCm: number;
  readonly screenXCm: number;
  readonly screenYCm: number;
  readonly screenZCm: number;
  readonly lensRadiusCm: number;
  readonly lensOffsetYCm?: number;
  readonly source: ApertureSource;
  readonly occluder?: ApertureOccluder;
  readonly sampleCount?: number;
  /** Optional precomputed Fibonacci samples to avoid regenerating per pixel. */
  readonly samples?: readonly DiskSample2D[];
}

export interface ApertureIntegrationResult {
  /** Exact geometric solid-angle weighted relative irradiance. */
  readonly irradiance: number;
  /** Fraction of aperture samples reaching the source unobstructed (in [0, 1]). */
  readonly hitFraction: number;
  /** Fraction of aperture samples passing all occluders (in [0, 1]). */
  readonly openApertureFraction: number;
  /** Mean object-plane Y hit by unoccluded rays (useful for conjugate hit verification). */
  readonly meanHitYCm: number | null;
  /** Standard deviation of occluder-plane Y hit by rays when occluder is on left (for sharpness check). */
  readonly occluderHitYStdCm: number | null;
  readonly meanOccluderHitYCm: number | null;
}

/**
 * Backward aperture integration at a single screen point (x_s, y_s, z_s).
 * Singularity-free across all u > 0 (including u = f and u < f), handles left/lens/right
 * occlusion and special planes (x_o = v, x_s = v, x_o = x_s) via per-ray geometry.
 */
export function isPointOccludedWithLensFrame(
  occluder: ApertureOccluder,
  yCm: number,
  zCm: number,
  lensOffsetYCm: number,
): boolean {
  // Half-lens card is defined relative to the lens optical axis (matching GPU shader)
  if (occluder.kind === 'half-lens-top' || occluder.kind === 'half-lens-bottom') {
    return isPointOccluded(occluder, yCm - lensOffsetYCm, zCm);
  }
  return isPointOccluded(occluder, yCm, zCm);
}

export function evaluateScreenIrradiance(params: ApertureIntegrationParams): ApertureIntegrationResult {
  const f = params.focalLengthCm;
  const u = params.objectDistanceCm;
  const xs = params.screenXCm;
  const ys = params.screenYCm;
  const zs = params.screenZCm;
  const R = params.lensRadiusCm;
  const lensOffsetY = params.lensOffsetYCm ?? 0;
  const occluder: ApertureOccluder = params.occluder ?? { kind: 'none' };
  const requestedCount = params.sampleCount ?? 144;
  const samples =
    params.samples ??
    (requestedCount === 144 ? DEFAULT_144_DISK_SAMPLES : generateFibonacciDiskSamples(requestedCount));
  const n = samples.length;

  if (
    n === 0 ||
    !Number.isFinite(f) ||
    f <= 1e-9 ||
    !Number.isFinite(u) ||
    u <= 1e-9 ||
    !Number.isFinite(xs) ||
    xs <= 1e-9 ||
    !Number.isFinite(ys) ||
    !Number.isFinite(zs) ||
    !Number.isFinite(lensOffsetY) ||
    !Number.isFinite(R) ||
    R <= 0
  ) {
    return {
      irradiance: 0,
      hitFraction: 0,
      openApertureFraction: 0,
      meanHitYCm: null,
      occluderHitYStdCm: null,
      meanOccluderHitYCm: null,
    };
  }
  const refX = 2 * f;
  const hasFiniteOccX = occluder.kind !== 'none' && Number.isFinite(occluder.xCm);

  // Special case: occluder lies directly on the screen plane (x_o == x_s) -> 1:1 physical blocking
  if (hasFiniteOccX && Math.abs(occluder.xCm - xs) <= 1e-6) {
    if (isPointOccludedWithLensFrame(occluder, ys, zs, lensOffsetY)) {
      return {
        irradiance: 0,
        hitFraction: 0,
        openApertureFraction: 0,
        meanHitYCm: null,
        occluderHitYStdCm: null,
        meanOccluderHitYCm: null,
      };
    }
  }

  let irradianceSum = 0;
  let openCount = 0;
  let hitCount = 0;
  let hitYSum = 0;
  let occYCount = 0;
  let occYSum = 0;
  let occY2Sum = 0;

  for (let i = 0; i < n; i++) {
    const s = samples[i]!;
    if (!Number.isFinite(s.u) || !Number.isFinite(s.v)) continue;
    const eta = lensOffsetY + R * s.u;
    const zeta = R * s.v;

    // 1. Check right-side occluder (0 < x_o < x_s)
    if (hasFiniteOccX && occluder.xCm > 1e-6 && occluder.xCm < xs - 1e-6) {
      const tRight = occluder.xCm / xs;
      const yOcc = eta + tRight * (ys - eta);
      const zOcc = zeta + tRight * (zs - zeta);
      if (isPointOccludedWithLensFrame(occluder, yOcc, zOcc, lensOffsetY)) {
        continue;
      }
    }

    // 2. Check lens-plane occluder (x_o == 0)
    if (hasFiniteOccX && Math.abs(occluder.xCm) <= 1e-6) {
      if (isPointOccludedWithLensFrame(occluder, eta, zeta, lensOffsetY)) {
        continue;
      }
    }

    // 3. Singularity-free backward thin-lens refraction:
    //    m_right = (y_s - eta) / x_s
    //    m_left  = m_right + (eta - lensOffsetY) / f
    const mLeftY = (ys - eta) / xs + (eta - lensOffsetY) / f;
    const mLeftZ = (zs - zeta) / xs + zeta / f;

    // 4. Check left-side occluder (-u <= x_o < 0)
    if (hasFiniteOccX && occluder.xCm < -1e-6 && occluder.xCm >= -u - 1e-6) {
      const yOcc = eta + mLeftY * occluder.xCm;
      const zOcc = zeta + mLeftZ * occluder.xCm;
      occYCount += 1;
      occYSum += yOcc;
      occY2Sum += yOcc * yOcc;
      if (isPointOccludedWithLensFrame(occluder, yOcc, zOcc, lensOffsetY)) {
        continue;
      }
    }

    openCount += 1;

    // 5. Evaluate source plane at x = -u
    const yObj = eta - mLeftY * u;
    const zObj = zeta - mLeftZ * u;
    const radiance = evaluateSourceRadiance(params.source, yObj, zObj);
    if (radiance > 0) {
      hitCount += 1;
      hitYSum += yObj;
      const w = exactSolidAngleWeight(xs, ys, zs, eta, zeta, refX);
      irradianceSum += radiance * w;
    }
  }

  let occluderHitYStdCm: number | null = null;
  let meanOccluderHitYCm: number | null = null;
  if (occYCount > 0) {
    const mean = occYSum / occYCount;
    const variance = Math.max(0, occY2Sum / occYCount - mean * mean);
    meanOccluderHitYCm = mean;
    occluderHitYStdCm = Math.sqrt(variance);
  }

  // Scale by (R / R_ref)^2 so irradiance obeys radiometric flux conservation E ∝ π R² when R changes,
  // while preserving exact unit calibration at DEFAULT_LENS_RADIUS_CM (5.0 cm).
  const areaScale = (R / DEFAULT_LENS_RADIUS_CM) * (R / DEFAULT_LENS_RADIUS_CM);

  return {
    irradiance: (irradianceSum / n) * areaScale,
    hitFraction: hitCount / n,
    openApertureFraction: openCount / n,
    meanHitYCm: hitCount > 0 ? hitYSum / hitCount : null,
    occluderHitYStdCm,
    meanOccluderHitYCm,
  };
}

export interface CollimatedParallelParams {
  readonly focalLengthCm: number;
  readonly screenXCm: number;
  readonly screenYCm: number;
  readonly screenZCm: number;
  readonly lensRadiusCm: number;
  readonly lensOffsetYCm?: number;
  readonly occluder?: ApertureOccluder;
  readonly focalPixelThresholdCm?: number;
  readonly focalAreaSampleCount?: number;
}

export interface CollimatedParallelResult {
  readonly isFocalPlane: boolean;
  /** Signed geometric shadow magnification M = 1 - x_s / f (0 at x_s = f). */
  readonly magnification: number;
  /** Relative geometric irradiance (or open-aperture flux ratio at the focal plane). */
  readonly irradiance: number;
  /** Open aperture fraction A_open / (π R^2) when at the focal plane; null otherwise. */
  readonly focalOpenApertureFraction: number | null;
}

/**
 * Computes open aperture area fraction A_open / (π R^2) for a collimated parallel beam
 * passing through the lens disk and any occluder (honoring occluder.xCm convergence scaling).
 */
export function computeCollimatedFocalOpenFraction(
  lensRadiusCm: number,
  occluder: ApertureOccluder,
  lensOffsetYCm = 0,
  sampleCount = 1024,
  focalLengthCm?: number,
): number {
  if (occluder.kind === 'none') return 1;
  if (!Number.isFinite(lensRadiusCm) || lensRadiusCm <= 0) return 0;
  if (!Number.isFinite(occluder.xCm)) return 1;
  const safeLensOffsetY = Number.isFinite(lensOffsetYCm) ? lensOffsetYCm : 0;

  // If occluder lies behind the focal screen (x_o > f), it cannot block rays arriving at x_s = f
  if (focalLengthCm !== undefined && Number.isFinite(focalLengthCm) && focalLengthCm > 1e-9) {
    if (occluder.xCm > focalLengthCm + 1e-6) {
      return 1;
    }
  }

  const samples =
    sampleCount === 1024 ? DEFAULT_1024_DISK_SAMPLES : generateFibonacciDiskSamples(sampleCount);
  const scaleFactor =
    focalLengthCm !== undefined &&
    Number.isFinite(focalLengthCm) &&
    focalLengthCm > 1e-9 &&
    occluder.xCm > 1e-6
      ? Math.max(0, 1 - occluder.xCm / focalLengthCm)
      : 1;

  let open = 0;
  for (let i = 0; i < samples.length; i++) {
    const s = samples[i]!;
    const etaLocal = lensRadiusCm * s.u;
    const zeta = lensRadiusCm * s.v;
    const yOcc = safeLensOffsetY + scaleFactor * etaLocal;
    const zOcc = scaleFactor * zeta;
    if (!isPointOccludedWithLensFrame(occluder, yOcc, zOcc, safeLensOffsetY)) {
      open += 1;
    }
  }
  return open / samples.length;
}

/**
 * Open aperture area fraction A_open / (π R²) for an occluder that sits in the lens plane. Such an occluder
 * removes aperture, not image parts: the image stays complete and its irradiance scales with this fraction
 * (the "cover half the lens" demonstration). Mode-1 cards take their adjustable cut edge through the optional
 * `cutEdgeYCm` (relative to the lens centre, exactly the GPU shader's `(y - lensOffsetY) >= cutEdge`); every
 * other kind is evaluated with the same `isPointOccluded` truth as the screen integrator.
 */
export function computeLensPlaneOpenFraction(
  lensRadiusCm: number,
  occluder: ApertureOccluder,
  lensOffsetYCm = 0,
): number {
  if (occluder.kind === 'none') return 1;
  if (!Number.isFinite(lensRadiusCm) || lensRadiusCm <= 0) return 0;
  const safeLensOffsetY = Number.isFinite(lensOffsetYCm) ? lensOffsetYCm : 0;
  const hasCustomSize =
    (occluder.kind === 'half-lens-top' || occluder.kind === 'half-lens-bottom') &&
    occluder.cardSizeCm !== undefined &&
    Number.isFinite(occluder.cardSizeCm) &&
    occluder.cardSizeCm > 0;
  const cardH = hasCustomSize ? occluder.cardSizeCm! : HALF_CARD_HEIGHT_CM;
  const halfW = cardH * 0.5;
  if (
    (occluder.kind === 'half-lens-top' || occluder.kind === 'half-lens-bottom') &&
    lensRadiusCm <= halfW
  ) {
    // Share of the disk above line y_rel = lineY: (acos t - t·sqrt(1 - t²)) / π with t = clamp(lineY / R, -1, 1).
    const rawEdge = occluder.cutEdgeYCm;
    const edge = rawEdge !== undefined && Number.isFinite(rawEdge) ? rawEdge : 0;
    const diskAbove = (lineY: number): number => {
      const t = Math.max(-1, Math.min(1, lineY / lensRadiusCm));
      return (Math.acos(t) - t * Math.sqrt(Math.max(0, 1 - t * t))) / Math.PI;
    };
    if (occluder.kind === 'half-lens-top') {
      // Finite classroom black card spans y_rel ∈ [edge, edge + cardH] (width >= 2R).
      const covered = Math.max(0, diskAbove(edge) - diskAbove(edge + cardH));
      return 1 - covered;
    }
    const covered = Math.max(0, diskAbove(edge - cardH) - diskAbove(edge));
    return 1 - covered;
  }
  const samples = DEFAULT_1024_DISK_SAMPLES;
  let open = 0;
  for (let i = 0; i < samples.length; i++) {
    const s = samples[i]!;
    if (
      !isPointOccludedWithLensFrame(
        occluder,
        safeLensOffsetY + lensRadiusCm * s.u,
        lensRadiusCm * s.v,
        safeLensOffsetY,
      )
    ) {
      open += 1;
    }
  }
  return open / samples.length;
}

/**
 * Analytic fast path for Preset B3 (external collimated parallel backlight, v2.3.1 Section 4.2):
 * - Off focal plane: (eta, zeta) = (1 / (1 - x_s/f)) * (y_s - Δy, z_s) + (Δy, 0), M = 1 - x_s/f.
 * - At focal plane (|x_s - f| <= threshold): pure-geometric focal point flux = A_open / (π R^2).
 */
export function evaluateCollimatedParallelIrradiance(
  params: CollimatedParallelParams,
): CollimatedParallelResult {
  const f = params.focalLengthCm;
  const xs = params.screenXCm;
  const ys = params.screenYCm;
  const zs = params.screenZCm;
  const R = params.lensRadiusCm;
  const lensOffsetY = params.lensOffsetYCm ?? 0;
  const occluder: ApertureOccluder = params.occluder ?? { kind: 'none' };
  const rawThreshold = params.focalPixelThresholdCm ?? 1e-4;
  const threshold = Number.isFinite(rawThreshold) ? Math.max(1e-6, rawThreshold) : 1e-4;

  if (
    !Number.isFinite(f) ||
    f <= 1e-9 ||
    !Number.isFinite(xs) ||
    xs <= 0 ||
    !Number.isFinite(ys) ||
    !Number.isFinite(zs) ||
    !Number.isFinite(lensOffsetY) ||
    !Number.isFinite(R) ||
    R <= 0
  ) {
    return {
      isFocalPlane: false,
      magnification: 0,
      irradiance: 0,
      focalOpenApertureFraction: null,
    };
  }
  const M = 1 - xs / f;

  if (Math.abs(xs - f) <= threshold) {
    const openFrac = computeCollimatedFocalOpenFraction(
      R,
      occluder,
      lensOffsetY,
      params.focalAreaSampleCount ?? 1024,
      f,
    );
    const dy = ys - lensOffsetY;
    const atFocus = Math.hypot(dy, zs) <= Math.max(threshold, 0.05);
    return {
      isFocalPlane: true,
      magnification: 0,
      irradiance: atFocus ? openFrac : 0,
      focalOpenApertureFraction: openFrac,
    };
  }

  const etaLocal = (ys - lensOffsetY) / M;
  const zeta = zs / M;
  if (!(etaLocal * etaLocal + zeta * zeta <= R * R)) {
    return {
      isFocalPlane: false,
      magnification: M,
      irradiance: 0,
      focalOpenApertureFraction: null,
    };
  }

  const eta = lensOffsetY + etaLocal;

  // Check occluder: for left-side or lens-plane occluder (x_o <= 0), ray is parallel at (eta, zeta)
  if (occluder.kind !== 'none' && Number.isFinite(occluder.xCm)) {
    if (occluder.xCm <= 1e-6) {
      if (isPointOccludedWithLensFrame(occluder, eta, zeta, lensOffsetY)) {
        return {
          isFocalPlane: false,
          magnification: M,
          irradiance: 0,
          focalOpenApertureFraction: null,
        };
      }
    } else if (occluder.xCm < xs + 1e-6) {
      const mOcc = 1 - occluder.xCm / f;
      const yOcc = lensOffsetY + mOcc * etaLocal;
      const zOcc = mOcc * zeta;
      if (isPointOccludedWithLensFrame(occluder, yOcc, zOcc, lensOffsetY)) {
        return {
          isFocalPlane: false,
          magnification: M,
          irradiance: 0,
          focalOpenApertureFraction: null,
        };
      }
    }
  }

  return {
    isFocalPlane: false,
    magnification: M,
    irradiance: 1 / (M * M),
    focalOpenApertureFraction: null,
  };
}
