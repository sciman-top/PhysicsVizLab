/**
 * Unified Pure-Domain Occlusion, Umbra Blind-Zone & Volumetric Beam Envelope Model (《凸透镜成像》).
 *
 * Single source of truth shared by:
 *   - `benchRaysBuilder.ts` (3D volumetric beams, collimated beams & blind-zone visualization)
 *   - `ConvexLensCanvas.tsx` (attached half-card visual placement & spatial-image umbra clipping)
 *   - `opticalBenchBuilder.ts` (attached half-card visual front-face offset)
 *
 * Pure domain module: zero DOM / Canvas / React / Three.js dependencies.
 */

import { isPointOccluded } from './apertureIntegration.ts';
import {
  BENCH_MIN_X_CM,
  BENCH_SAFE_MAX_X_CM,
  BENCH_SAFE_MIN_X_CM,
  DEFAULT_LENS_RADIUS_CM,
  HALF_CARD_HEIGHT_CM,
  ONE_OCCLUDER_SPEC,
} from './presets.ts';
import {
  buildEnvelopeSegmentsForRays,
  computeExtendedDiskPassingPolygons,
} from './extendedBeamEnvelope.ts';

/** Top surface of the opaque chrome optical bench rail (y = -9.95 cm). */
export const BENCH_TOP_CLIP_Y_CM = -9.95;

/** Default upper Y bound of the 3D stage box used to clip blind-zone boundary rays. */
export const BLIND_ZONE_STAGE_MAX_Y_CM = 18;

/**
 * Computes the visual front-face X coordinate (cm, lens-local) for a half-lens card attached
 * directly in front of the convex lens so it never penetrates the curved glass at any focal length.
 */
export function computeAttachedOccluderVisualXCm(
  lensRadiusCm: number,
  focalLengthCm: number,
): number {
  const safeR = Number.isFinite(lensRadiusCm) ? Math.max(0.5, lensRadiusCm) : DEFAULT_LENS_RADIUS_CM;
  const safeF = Number.isFinite(focalLengthCm) ? Math.max(0.1, focalLengthCm) : 10.0;
  const sag = Math.min(safeR * 0.42, Math.max(0.32, (safeR * safeR) / (1.85 * safeF)));
  return -(0.16 + sag + 0.28);
}

export interface ClampOccluderXParams {
  readonly occluderMode: number;
  readonly occluderXCm: number;
  readonly objectDistanceCm: number;
  readonly screenDistanceCm: number;
  readonly screenRemoved: boolean;
  readonly collimatedParallel: boolean;
  readonly lensXCm?: number;
  readonly mirrorOpticalX?: boolean;
}

/**
 * Single source of truth for clamping lens-local `occluderXCm` across UI sliders, 3D drag,
 * scene state, and WebGL rendering:
 *   - Keeps world X (`lensXCm + occluderXCm`) strictly inside `[BENCH_SAFE_MIN_X_CM, BENCH_SAFE_MAX_X_CM]`
 *   - Honors `collimatedParallel` (infinite object distance) for BOTH mode 1 and mode 2
 *   - Honors `screenRemoved` so right-side mode-2 occluders can slide freely across the right rail
 */
export function clampOccluderXCm(params: ClampOccluderXParams): number {
  const {
    occluderMode,
    occluderXCm,
    objectDistanceCm,
    screenDistanceCm,
    screenRemoved,
    collimatedParallel,
    lensXCm = 0,
    mirrorOpticalX = false,
  } = params;
  if (!Number.isFinite(occluderXCm)) return 0;
  const minRailLocalX = mirrorOpticalX ? lensXCm - BENCH_SAFE_MAX_X_CM : BENCH_SAFE_MIN_X_CM - lensXCm;
  const maxRailLocalX = mirrorOpticalX ? lensXCm - BENCH_SAFE_MIN_X_CM : BENCH_SAFE_MAX_X_CM - lensXCm;
  if (occluderMode === 2) {
    const minX = collimatedParallel ? minRailLocalX : Math.max(minRailLocalX, -objectDistanceCm + 1.5);
    const maxX = screenRemoved ? maxRailLocalX : Math.min(maxRailLocalX, screenDistanceCm - 1.5);
    if (minX > maxX) return occluderXCm;
    const clamped = Math.max(minX, Math.min(maxX, occluderXCm));
    // Exclude the convex lens glass clearance zone (-1.5, +1.5) cm so the 1-shape screen never clips glass
    if (Math.abs(clamped) < 1.5) {
      const preferPos = clamped >= 0 ? 1.5 : -1.5;
      const fallbackPos = -preferPos;
      if (preferPos >= minX && preferPos <= maxX) return preferPos;
      if (fallbackPos >= minX && fallbackPos <= maxX) return fallbackPos;
    }
    return clamped;
  }
  if (occluderMode === 1) {
    const minX = collimatedParallel ? minRailLocalX : Math.max(minRailLocalX, -objectDistanceCm + 1.5);
    if (minX > 0) return 0;
    return Math.max(minX, Math.min(0, occluderXCm));
  }
  return occluderXCm;
}

/**
 * Resolves the effective visual front-face X coordinate of an occluder on the incident side.
 * For `occluderMode === 1` (`occluderXCm <= 0.05`), continuously caps X at `computeAttachedOccluderVisualXCm`
 * so the 3D card, volumetric beams, and principal rays stay monotonically aligned with zero jump or glass clipping.
 */
export function resolveIncidentOccluderVisualXCm(
  occluderMode: number,
  occluderXCm: number,
  lensRadiusCm: number,
  focalLengthCm: number,
  minXCm: number,
): number {
  const clamped = Math.max(minXCm, Math.min(0, occluderXCm));
  if (occluderMode === 1 && occluderXCm <= 0.05) {
    const attachedVisualX = computeAttachedOccluderVisualXCm(lensRadiusCm, focalLengthCm);
    return Math.max(minXCm, Math.min(clamped, attachedVisualX));
  }
  return clamped;
}

/**
 * Resolves the unified optical plane X coordinate (cm, lens-local) shared by GPU screen shader,
 * 3D volumetric beam shader, umbra blind zone, spatial-image clipping, and principal-ray tests:
 *   - Attached half-card (`occluderMode === 1 && |occluderXCm| <= 0.05`): optical plane is strictly `0`
 *     (the thin-lens plane, matching `buildExtendedDiskBeamPlan`, `principalRayOcclusion`, and
 *     `opticalCapabilities` so the image stays complete with zero spurious blind-zone clipping while
 *     the 3D card mesh sits visually at `resolveIncidentOccluderVisualXCm` to clear curved glass).
 *   - Detached incident-side half-card (`occluderMode === 1 && occluderXCm < -0.05`): optical plane
 *     equals the exact 3D card front-face `resolveIncidentOccluderVisualXCm` so card, umbra, shader,
 *     and rays are 100% coplanar with zero floating blind-zone gap.
 *   - All other modes: returns `occluderXCm` unchanged.
 */
export function resolveEffectiveOpticalOccluderXCm(
  occluderMode: number,
  occluderXCm: number,
  lensRadiusCm: number,
  focalLengthCm: number,
  minXCm: number,
): number {
  if (!Number.isFinite(occluderXCm)) return 0;
  if (occluderMode === 1) {
    if (Math.abs(occluderXCm) <= 0.05) return 0;
    if (occluderXCm < -0.05) {
      return resolveIncidentOccluderVisualXCm(1, occluderXCm, lensRadiusCm, focalLengthCm, minXCm);
    }
  }
  return occluderXCm;
}

/**
 * Returns the opaque vertical Y intervals `[yLo, yHi]` blocked by the occluder at its plane (z = 0).
 * - Mode 1 (half-card): `[lensOffsetY + occluderOffsetY, lensOffsetY + occluderOffsetY + cardSize]`
 * - Mode 2 ("1"-screen outer plate around circular hole): `[occY - plateH, occY - holeR]` and `[occY + holeR, occY + plateH]`
 */
export function getOccluderBlockedYIntervals(
  occluderMode: number,
  occluderOffsetYCm: number,
  lensOffsetYCm: number,
  occluderCardSizeCm = HALF_CARD_HEIGHT_CM,
): Array<[number, number]> {
  if (occluderMode === 1) {
    const yCut = lensOffsetYCm + occluderOffsetYCm;
    const size = Number.isFinite(occluderCardSizeCm) && occluderCardSizeCm > 0
      ? occluderCardSizeCm
      : HALF_CARD_HEIGHT_CM;
    return [[yCut, yCut + size]];
  }
  if (occluderMode === 2) {
    const holeR = ONE_OCCLUDER_SPEC.holeRadiusCm;
    const plateH = ONE_OCCLUDER_SPEC.plateHalfHeightCm;
    return [
      [occluderOffsetYCm - plateH, occluderOffsetYCm - holeR],
      [occluderOffsetYCm + holeR, occluderOffsetYCm + plateH],
    ];
  }
  return [];
}

/**
 * Splits base interval `[lo, hi]` by subtracting blocked intervals, returning sorted passing
 * and merged blocked sub-intervals.
 */
export function splitIntervalByBlockers(
  lo: number,
  hi: number,
  blockers: ReadonlyArray<readonly [number, number]>,
): { passing: Array<[number, number]>; blocked: Array<[number, number]> } {
  const clippedBlockers: Array<[number, number]> = [];
  for (const [bLo, bHi] of blockers) {
    const a = Math.max(lo, Math.min(bLo, bHi));
    const b = Math.min(hi, Math.max(bLo, bHi));
    if (b > a + 0.02) clippedBlockers.push([a, b]);
  }
  clippedBlockers.sort((a, b) => a[0] - b[0]);
  const merged: Array<[number, number]> = [];
  for (const seg of clippedBlockers) {
    const last = merged[merged.length - 1];
    if (last && seg[0] <= last[1] + 1e-3) {
      last[1] = Math.max(last[1], seg[1]);
    } else {
      merged.push([seg[0], seg[1]]);
    }
  }
  const passing: Array<[number, number]> = [];
  let cursor = lo;
  for (const [bLo, bHi] of merged) {
    if (bLo > cursor + 0.02) passing.push([cursor, bLo]);
    cursor = Math.max(cursor, bHi);
  }
  if (hi > cursor + 0.02) passing.push([cursor, hi]);
  return { passing, blocked: merged };
}

export interface HalfCardUmbraParams {
  readonly occluderMode: number;
  readonly occluderXCm: number;
  readonly occluderOffsetYCm: number;
  readonly occluderCardSizeCm?: number;
  readonly lensRadiusCm: number;
  readonly lensOffsetYCm: number;
  readonly xLeftCm?: number;
  readonly yMinCm?: number;
  readonly yMaxCm?: number;
}

export interface HalfCardUmbraGeometry {
  readonly active: boolean;
  readonly yCutCm: number;
  readonly yCardTopCm: number;
  readonly yLensBotCm: number;
  readonly yLensTopCm: number;
  readonly slopeLower: number;
  readonly slopeUpper: number;
  readonly hasFiniteApex: boolean;
  readonly xApexCm: number;
  readonly xMinBoundCm: number;
  readonly endLower: { readonly x: number; readonly y: number };
  readonly endUpper: { readonly x: number; readonly y: number };
  /** Ordered convex polygon vertices `[x, y]` in lens-local coordinates (zero self-intersection). */
  readonly polygon2D: ReadonlyArray<readonly [number, number]>;
}

/**
 * Computes the exact 2D umbra (blind-zone) geometry behind a detached half-card (`occluderXCm < -0.05`).
 * When `occluderCardSizeCm < 2 * lensRadiusCm`, the upper and lower boundary rays converge at a finite
 * umbra apex `xApexCm < occluderXCm` and terminate cleanly there without creating a self-intersecting bowtie.
 */
export function computeHalfCardUmbraGeometry(params: HalfCardUmbraParams): HalfCardUmbraGeometry {
  const {
    occluderMode,
    occluderXCm,
    occluderOffsetYCm,
    occluderCardSizeCm = HALF_CARD_HEIGHT_CM,
    lensRadiusCm,
    lensOffsetYCm,
    xLeftCm = BENCH_MIN_X_CM - 4,
    yMinCm = BENCH_TOP_CLIP_Y_CM,
    yMaxCm = BLIND_ZONE_STAGE_MAX_Y_CM,
  } = params;

  const yCutCm = lensOffsetYCm + occluderOffsetYCm;
  const yCardTopCm = yCutCm + occluderCardSizeCm;
  const yLensBotCm = lensOffsetYCm - lensRadiusCm;
  const yLensTopCm = lensOffsetYCm + lensRadiusCm;

  const active =
    occluderMode === 1 &&
    Number.isFinite(occluderXCm) &&
    occluderXCm < -0.05 &&
    Number.isFinite(lensRadiusCm) &&
    lensRadiusCm > 0;

  if (!active) {
    return {
      active: false,
      yCutCm,
      yCardTopCm,
      yLensBotCm,
      yLensTopCm,
      slopeLower: 0,
      slopeUpper: 0,
      hasFiniteApex: false,
      xApexCm: Number.NEGATIVE_INFINITY,
      xMinBoundCm: xLeftCm,
      endLower: { x: occluderXCm, y: yCutCm },
      endUpper: { x: occluderXCm, y: yCardTopCm },
      polygon2D: [],
    };
  }

  const slopeLower = (yCutCm - yLensBotCm) / occluderXCm;
  const slopeUpper = (yCardTopCm - yLensTopCm) / occluderXCm;
  const slopeDiff = slopeLower - slopeUpper;
  const hasFiniteApex = slopeDiff < -1e-5;
  const xApexCm = hasFiniteApex ? (yLensTopCm - yLensBotCm) / slopeDiff : Number.NEGATIVE_INFINITY;
  const xMinBoundCm =
    hasFiniteApex && xApexCm < occluderXCm - 1e-3 ? Math.max(xLeftCm, xApexCm) : xLeftCm;

  const clipBoundaryRay = (yAtLens: number, slope: number): { x: number; y: number } => {
    let x = xMinBoundCm;
    let y = yAtLens + slope * x;
    if (y > yMaxCm && Math.abs(slope) > 1e-6) {
      x = (yMaxCm - yAtLens) / slope;
      y = yMaxCm;
    } else if (y < yMinCm && Math.abs(slope) > 1e-6) {
      x = (yMinCm - yAtLens) / slope;
      y = yMinCm;
    }
    if (x > occluderXCm) {
      x = occluderXCm;
      y = yAtLens + slope * x;
    }
    return { x, y };
  };

  const endLower = clipBoundaryRay(yLensBotCm, slopeLower);
  const endUpper = clipBoundaryRay(yLensTopCm, slopeUpper);

  // Clip the exact convex umbra trapezoid [xMinBoundCm, occluderXCm] against vertical stage bounds [yMinCm, yMaxCm]
  // using Sutherland-Hodgman so cards extending above yMaxCm or below yMinCm never invert or distort the polygon.
  const clipPolyByYHalfSpace = (
    poly: ReadonlyArray<readonly [number, number]>,
    isLowerBound: boolean,
    limitY: number,
  ): Array<[number, number]> => {
    if (poly.length === 0) return [];
    const inside = (pt: readonly [number, number]): boolean =>
      isLowerBound ? pt[1] >= limitY - 1e-6 : pt[1] <= limitY + 1e-6;
    const out: Array<[number, number]> = [];
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i]!;
      const b = poly[(i + 1) % poly.length]!;
      const aIn = inside(a);
      const bIn = inside(b);
      if (aIn) out.push([a[0], a[1]]);
      if (aIn !== bIn) {
        const dy = b[1] - a[1];
        const t = Math.abs(dy) > 1e-12 ? (limitY - a[1]) / dy : 0;
        const clampedT = Math.max(0, Math.min(1, t));
        out.push([a[0] + clampedT * (b[0] - a[0]), limitY]);
      }
    }
    return out;
  };

  const yBotAtMin = yLensBotCm + slopeLower * xMinBoundCm;
  const yTopAtMin = yLensTopCm + slopeUpper * xMinBoundCm;
  const unclippedQuad: Array<[number, number]> = [
    [occluderXCm, yCutCm],
    [xMinBoundCm, yBotAtMin],
    [xMinBoundCm, yTopAtMin],
    [occluderXCm, yCardTopCm],
  ];
  const rawPts = clipPolyByYHalfSpace(
    clipPolyByYHalfSpace(unclippedQuad, true, yMinCm),
    false,
    yMaxCm,
  );

  const polyPts: Array<[number, number]> = [];
  for (const pt of rawPts) {
    const prev = polyPts[polyPts.length - 1];
    if (!prev || Math.hypot(pt[0] - prev[0], pt[1] - prev[1]) > 1e-4) {
      polyPts.push(pt);
    }
  }
  if (polyPts.length > 1) {
    const first = polyPts[0]!;
    const last = polyPts[polyPts.length - 1]!;
    if (Math.hypot(first[0] - last[0], first[1] - last[1]) <= 1e-4) {
      polyPts.pop();
    }
  }

  return {
    active: true,
    yCutCm,
    yCardTopCm,
    yLensBotCm,
    yLensTopCm,
    slopeLower,
    slopeUpper,
    hasFiniteApex,
    xApexCm,
    xMinBoundCm,
    endLower,
    endUpper,
    polygon2D: polyPts,
  };
}

export interface SpatialImageUmbraClipParams {
  readonly occluderMode: number;
  readonly collimatedParallel: boolean;
  readonly occluderXCm: number;
  readonly occluderOffsetYCm: number;
  readonly occluderCardSizeCm: number;
  readonly objectDistanceCm: number;
  readonly lensRadiusCm: number;
  readonly lensOffsetYCm: number;
  readonly signedMagnification: number | null;
  readonly srcMinYCm: number;
  readonly srcMaxYCm: number;
  /** Optional lateral half-width of the source (cm, e.g. F-LED max |z| = 1.08 cm) for exact horizontal umbra check. */
  readonly srcMaxAbsZCm?: number;
}

export interface SpatialImageUmbraClipResult {
  readonly isFullyOccluded: boolean;
  readonly clipActive: boolean;
  /** True when a 3D umbra box `(y in [interiorUmbraMinYCm, interiorUmbraMaxYCm], |z| <= interiorUmbraHalfZCm)` clips the spatial image. */
  readonly hasInteriorUmbra: boolean;
  readonly clipNormalY: number;
  readonly clipConstant: number;
  /** World-space Y interval `[minY, maxY]` of the 3D umbra box on the image (`minY > maxY` when inactive). */
  readonly interiorUmbraMinYCm: number;
  readonly interiorUmbraMaxYCm: number;
  /** World-space lateral half-width `|z| <= halfZ` of the 3D umbra box on the image (`0` when inactive). */
  readonly interiorUmbraHalfZCm: number;
}

/**
 * Evaluates exact 3D umbra clipping of the spatial image for an opaque square half-card
 * positioned between the source and lens (`occluderXCm < -0.05`).
 *
 * A true 3D umbra volume exists at `x = -u` whenever both vertical and horizontal umbra cones
 * have not closed:
 *   - Vertical umbra band: `y in [yCritLow, yCritHigh]` (`yCritHigh > yCritLow`)
 *   - Lateral umbra half-width: `|z| <= zCrit = (0.5 * occluderCardSizeCm - tOcc * lensRadiusCm) / (1 - tOcc)` (`zCrit > 0`)
 *
 * When `zCrit >= srcMaxAbsZCm`, the entire lateral span of the source lies inside umbra (allowing
 * full-hide or single-plane top/bottom clipping). Otherwise, when `zCrit > 0` and the vertical
 * umbra band overlaps `[srcMinYCm, srcMaxYCm]`, an exact 3D `(Y, Z)` umbra box is returned so
 * the spatial image clips the exact same 3D umbra cross-section shown by the purple blind zone.
 */
export function evaluateSpatialImageUmbraClip(
  params: SpatialImageUmbraClipParams,
): SpatialImageUmbraClipResult {
  const none: SpatialImageUmbraClipResult = {
    isFullyOccluded: false,
    clipActive: false,
    hasInteriorUmbra: false,
    clipNormalY: 1,
    clipConstant: 0,
    interiorUmbraMinYCm: 1e6,
    interiorUmbraMaxYCm: -1e6,
    interiorUmbraHalfZCm: 0,
  };
  const {
    occluderMode,
    collimatedParallel,
    occluderXCm,
    occluderOffsetYCm,
    occluderCardSizeCm,
    objectDistanceCm,
    lensRadiusCm,
    lensOffsetYCm,
    signedMagnification,
    srcMinYCm,
    srcMaxYCm,
    srcMaxAbsZCm = 0,
  } = params;

  if (
    occluderMode !== 1 ||
    collimatedParallel ||
    occluderXCm >= -0.05 ||
    occluderXCm < -objectDistanceCm - 1e-6 ||
    objectDistanceCm <= 0.1 ||
    signedMagnification === null ||
    !Number.isFinite(signedMagnification)
  ) {
    return none;
  }

  const m = signedMagnification;
  const tOcc = Math.max(0, Math.min(1, (occluderXCm + objectDistanceCm) / objectDistanceCm));
  const oneMinusT = Math.max(1e-4, 1 - tOcc);
  const cutLineY = lensOffsetYCm + occluderOffsetYCm;
  const yCardTop = cutLineY + occluderCardSizeCm;
  const yCritLow = (cutLineY - tOcc * (lensOffsetYCm - lensRadiusCm)) / oneMinusT;
  const yCritHigh = (yCardTop - tOcc * (lensOffsetYCm + lensRadiusCm)) / oneMinusT;
  const zCrit = (0.5 * occluderCardSizeCm - tOcc * lensRadiusCm) / oneMinusT;

  const hasVerticalUmbra = yCritHigh > yCritLow + 1e-3;
  const hasLateralUmbra = zCrit > 1e-3;
  if (!hasVerticalUmbra || !hasLateralUmbra) {
    return none;
  }

  // No overlap with source vertical extent at all
  if (yCritHigh <= srcMinYCm + 1e-3 || yCritLow >= srcMaxYCm - 1e-3) {
    return none;
  }

  const safeSrcZ = Number.isFinite(srcMaxAbsZCm) ? Math.max(0, srcMaxAbsZCm) : 0;
  const blocksFullWidth = zCrit >= safeSrcZ - 1e-3;
  const lowBlocked = yCritLow <= srcMinYCm + 1e-3;
  const highBlocked = yCritHigh >= srcMaxYCm - 1e-3;

  if (blocksFullWidth && lowBlocked && highBlocked) {
    return {
      isFullyOccluded: true,
      clipActive: false,
      hasInteriorUmbra: false,
      clipNormalY: 1,
      clipConstant: 0,
      interiorUmbraMinYCm: 1e6,
      interiorUmbraMaxYCm: -1e6,
      interiorUmbraHalfZCm: 0,
    };
  }
  if (blocksFullWidth && !lowBlocked && highBlocked && yCritLow < srcMaxYCm - 1e-3) {
    const yImgCrit = lensOffsetYCm + m * (yCritLow - lensOffsetYCm);
    return {
      isFullyOccluded: false,
      clipActive: true,
      hasInteriorUmbra: false,
      clipNormalY: m < 0 ? 1 : -1,
      clipConstant: m < 0 ? -yImgCrit : yImgCrit,
      interiorUmbraMinYCm: 1e6,
      interiorUmbraMaxYCm: -1e6,
      interiorUmbraHalfZCm: 0,
    };
  }
  if (blocksFullWidth && lowBlocked && !highBlocked && yCritHigh > srcMinYCm + 1e-3) {
    const yImgCrit = lensOffsetYCm + m * (yCritHigh - lensOffsetYCm);
    return {
      isFullyOccluded: false,
      clipActive: true,
      hasInteriorUmbra: false,
      clipNormalY: m < 0 ? -1 : 1,
      clipConstant: m < 0 ? yImgCrit : -yImgCrit,
      interiorUmbraMinYCm: 1e6,
      interiorUmbraMaxYCm: -1e6,
      interiorUmbraHalfZCm: 0,
    };
  }

  // Exact 3D (Y, Z) umbra box: covers both full-width interior umbra bands and partial-width 3D umbra cones.
  const yImgA = lensOffsetYCm + m * (yCritLow - lensOffsetYCm);
  const yImgB = lensOffsetYCm + m * (yCritHigh - lensOffsetYCm);
  return {
    isFullyOccluded: false,
    clipActive: false,
    hasInteriorUmbra: true,
    clipNormalY: 1,
    clipConstant: 0,
    interiorUmbraMinYCm: Math.min(yImgA, yImgB),
    interiorUmbraMaxYCm: Math.max(yImgA, yImgB),
    interiorUmbraHalfZCm: Math.abs(m) * zCrit,
  };
}

export interface SpatialPointApertureParams {
  readonly occluderMode?: 0 | 1 | 2;
  readonly worldYCm: number;
  readonly worldZCm: number;
  readonly signedMagnification: number;
  readonly imageDistanceCm?: number | null;
  readonly lensOffsetYCm: number;
  readonly lensRadiusCm: number;
  readonly objectDistanceCm: number;
  readonly occluderXCm: number;
  readonly occluderOffsetYCm: number;
  readonly occluderCardSizeCm: number;
}

/**
 * Computes the exact geometric aperture open-fraction `[0, 1]` for a 3D spatial-image point
 * `(worldYCm, worldZCm)` occluded by either a square card (`occluderMode === 1`) or the
 * "1"-shaped perforated screen (`occluderMode === 2`) on the incident side (`-u <= x_occ <= 0`),
 * lens plane (`x_occ = 0`), or real-image side (`0 < x_occ <= v`).
 *
 * Mirrors `pvlSpatialApertureVisibility` in `occluderGlsl.ts` 1:1.
 */
export function computeSpatialPointOpenFraction(params: SpatialPointApertureParams): number {
  const {
    occluderMode = 1,
    worldYCm,
    worldZCm,
    signedMagnification,
    imageDistanceCm = null,
    lensOffsetYCm,
    lensRadiusCm,
    objectDistanceCm,
    occluderXCm,
    occluderOffsetYCm,
    occluderCardSizeCm,
  } = params;
  if (
    occluderMode === 0 ||
    !Number.isFinite(signedMagnification) ||
    Math.abs(signedMagnification) < 1e-4 ||
    !Number.isFinite(objectDistanceCm) ||
    objectDistanceCm <= 0.1
  ) {
    return 1;
  }

  let tOcc: number;
  let invMagOrOne: number;
  if (occluderXCm <= 0.05) {
    if (occluderXCm < -objectDistanceCm - 1e-6) {
      return 1;
    }
    tOcc = Math.max(0, Math.min(1, (occluderXCm + objectDistanceCm) / objectDistanceCm));
    invMagOrOne = 1 / signedMagnification;
  } else if (
    (occluderMode === 1 || occluderMode === 2) &&
    imageDistanceCm !== null &&
    Number.isFinite(imageDistanceCm) &&
    imageDistanceCm > 0.1 &&
    occluderXCm <= imageDistanceCm + 0.05
  ) {
    tOcc = Math.max(0, Math.min(1, 1 - occluderXCm / imageDistanceCm));
    invMagOrOne = 1;
  } else {
    return 1;
  }

  const yBase = lensOffsetYCm + (worldYCm - lensOffsetYCm) * invMagOrOne;
  const zBase = worldZCm * invMagOrOne;
  const yc = (1 - tOcc) * yBase + tOcc * lensOffsetYCm;
  const zc = (1 - tOcc) * zBase;
  const r = tOcc * Math.max(0.1, lensRadiusCm);

  if (occluderMode === 2) {
    const spec = { kind: 'one-shape' as const, xCm: occluderXCm, centerYCm: occluderOffsetYCm };
    if (r < 1e-4) {
      return isPointOccluded(spec, yc, zc) ? 0 : 1;
    }
    const TAPS = 25;
    let open = 0;
    for (let i = 0; i < TAPS; i++) {
      const rad = r * Math.sqrt((i + 0.5) / TAPS);
      const ang = i * 2.399963229728653;
      if (!isPointOccluded(spec, yc + rad * Math.sin(ang), zc + rad * Math.cos(ang))) {
        open++;
      }
    }
    return open / TAPS;
  }

  const yMin = lensOffsetYCm + occluderOffsetYCm;
  const yMax = yMin + Math.max(0.1, occluderCardSizeCm);
  const halfW = 0.5 * Math.max(0.1, occluderCardSizeCm);

  if (r < 1e-4) {
    const inside = yc >= yMin && yc <= yMax && Math.abs(zc) <= halfW;
    return inside ? 0 : 1;
  }

  // Fast reject: disk completely outside card
  const nearestY = Math.max(yMin, Math.min(yMax, yc));
  const nearestZ = Math.max(-halfW, Math.min(halfW, zc));
  const dx = yc - nearestY;
  const dz = zc - nearestZ;
  if (dx * dx + dz * dz >= r * r) {
    return 1;
  }

  // Fast accept: disk completely inside card (true umbra / blind zone)
  if (yc - r >= yMin && yc + r <= yMax && zc - r >= -halfW && zc + r <= halfW) {
    return 0;
  }

  // 8-strip exact horizontal chord integration of disk ∩ rectangle
  const yLo = Math.max(yc - r, yMin);
  const yHi = Math.min(yc + r, yMax);
  if (yHi <= yLo) return 1;

  const STRIPS = 8;
  const dy = (yHi - yLo) / STRIPS;
  const r2 = r * r;
  let area = 0;
  for (let i = 0; i < STRIPS; i++) {
    const yk = yLo + (i + 0.5) * dy;
    const d = yk - yc;
    const h = Math.sqrt(Math.max(0, r2 - d * d));
    const zLo = Math.max(zc - h, -halfW);
    const zHi = Math.min(zc + h, halfW);
    if (zHi > zLo) {
      area += (zHi - zLo) * dy;
    }
  }
  const blockedFrac = Math.max(0, Math.min(1, area / (Math.PI * r2)));
  return 1 - blockedFrac;
}

export type VolumetricBeamSource =
  | { readonly kind: 'collimated'; readonly xStartCm: number }
  | { readonly kind: 'point'; readonly objectDistanceCm: number; readonly sourceYCm: number }
  | {
      readonly kind: 'extended-disk';
      readonly objectDistanceCm: number;
      readonly sourceYCm: number;
      readonly sourceRadiusCm: number;
    };

export interface VolumetricBeamPlanParams {
  readonly source: VolumetricBeamSource;
  readonly lensRadiusCm: number;
  readonly lensOffsetYCm: number;
  readonly focalLengthCm: number;
  readonly screenXCm: number;
  readonly occluderMode: number;
  readonly occluderXCm: number;
  readonly occluderOffsetYCm: number;
  readonly occluderCardSizeCm?: number;
}

export interface VolumetricBeamSlice {
  readonly xA: number;
  readonly xB: number;
  /** Full unoccluded circular frustum envelope at xA / xB (drives C1 radial normals & cut caps). */
  readonly cFullA: number;
  readonly rFullA: number;
  readonly cFullB: number;
  readonly rFullB: number;
  /** Passing vertical bounds [yBot, yTop] at xA / xB (always yTop >= yBot). */
  readonly yBotA: number;
  readonly yTopA: number;
  readonly yBotB: number;
  readonly yTopB: number;
  /** 'clipped' renders with aClipBounds + 360° cut caps; 'circular' renders a clean circular frustum. */
  readonly style: 'circular' | 'clipped';
  readonly opacity: number;
}

function makeCircularSlice(
  xA: number,
  cA: number,
  rA: number,
  xB: number,
  cB: number,
  rB: number,
  opacity: number,
): VolumetricBeamSlice {
  const safeRA = Math.max(0.04, rA);
  const safeRB = Math.max(0.04, rB);
  return {
    xA,
    xB,
    cFullA: cA,
    rFullA: safeRA,
    cFullB: cB,
    rFullB: safeRB,
    yBotA: cA - safeRA,
    yTopA: cA + safeRA,
    yBotB: cB - safeRB,
    yTopB: cB + safeRB,
    style: 'circular',
    opacity,
  };
}

function makeBandSlice(
  xA: number,
  cFullA: number,
  rFullA: number,
  yA1: number,
  yA2: number,
  xB: number,
  cFullB: number,
  rFullB: number,
  yB1: number,
  yB2: number,
  style: 'circular' | 'clipped',
  opacity: number,
): VolumetricBeamSlice {
  const yBotA = Math.min(yA1, yA2);
  const yTopA = Math.max(yA1, yA2);
  const yBotB = Math.min(yB1, yB2);
  const yTopB = Math.max(yB1, yB2);
  if (style === 'circular') {
    return makeCircularSlice(
      xA,
      0.5 * (yBotA + yTopA),
      Math.max(0.04, 0.5 * (yTopA - yBotA)),
      xB,
      0.5 * (yBotB + yTopB),
      Math.max(0.04, 0.5 * (yTopB - yBotB)),
      opacity,
    );
  }
  return {
    xA,
    xB,
    cFullA,
    rFullA: Math.max(0.04, rFullA),
    cFullB,
    rFullB: Math.max(0.04, rFullB),
    yBotA,
    yTopA,
    yBotB,
    yTopB,
    style: 'clipped',
    opacity,
  };
}

function buildCollimatedBeamPlan(
  xStartCm: number,
  params: VolumetricBeamPlanParams,
): VolumetricBeamSlice[] {
  const slices: VolumetricBeamSlice[] = [];
  const safeF = Math.max(0.1, params.focalLengthCm);
  const rCone = params.lensRadiusCm * 0.9;
  const screenFrontX = params.screenXCm - 0.08;
  const lensY = params.lensOffsetYCm;
  const occCardSize = params.occluderCardSizeCm ?? HALF_CARD_HEIGHT_CM;
  const rawOccBlockers = getOccluderBlockedYIntervals(
    params.occluderMode,
    params.occluderOffsetYCm,
    lensY,
    occCardSize,
  );
  const hasActiveOccluder =
    rawOccBlockers.length > 0 &&
    params.occluderXCm > xStartCm + 0.1 &&
    params.occluderXCm < screenFrontX - 0.1;

  const pushUnoccludedRefracted = (endX: number, opacityPre: number, opacityPost: number) => {
    if (endX <= 0.02) return;
    if (endX > safeF + 0.1) {
      slices.push(makeCircularSlice(0, lensY, rCone, safeF, lensY, 0.08, opacityPre));
      const rEnd = rCone * ((endX - safeF) / safeF);
      slices.push(makeCircularSlice(safeF, lensY, 0.08, endX, lensY, rEnd, opacityPost));
    } else {
      const rEnd = Math.max(0.08, rCone * (1 - endX / safeF));
      slices.push(makeCircularSlice(0, lensY, rCone, endX, lensY, rEnd, opacityPre));
    }
  };

  if (!hasActiveOccluder) {
    slices.push(makeCircularSlice(xStartCm, lensY, rCone, 0, lensY, rCone, 0.16));
    pushUnoccludedRefracted(screenFrontX, 0.18, 0.14);
    return slices;
  }

  const yLensMin = lensY - rCone;
  const yLensMax = lensY + rCone;
  const bandStyle: 'clipped' | 'circular' = params.occluderMode === 1 ? 'clipped' : 'circular';

  if (params.occluderXCm <= 0.05) {
    const stopX = resolveIncidentOccluderVisualXCm(
      params.occluderMode,
      params.occluderXCm,
      params.lensRadiusCm,
      safeF,
      xStartCm + 0.05,
    );
    const { passing } = splitIntervalByBlockers(yLensMin, yLensMax, rawOccBlockers);
    if (stopX > xStartCm + 0.05) {
      slices.push(makeCircularSlice(xStartCm, lensY, rCone, stopX, lensY, rCone, 0.16));
    }
    for (const [yLo, yHi] of passing) {
      if (stopX < -0.02) {
        slices.push(makeBandSlice(stopX, lensY, rCone, yLo, yHi, 0, lensY, rCone, yLo, yHi, bandStyle, 0.16));
      }
      if (screenFrontX <= 0.02) continue;
      const mTop = (lensY - yHi) / safeF;
      const mBot = (lensY - yLo) / safeF;
      if (screenFrontX > safeF + 0.1) {
        slices.push(
          makeBandSlice(0, lensY, rCone, yLo, yHi, safeF, lensY, 0.04, lensY - 0.04, lensY + 0.04, bandStyle, 0.16),
        );
        const rEnd = rCone * ((screenFrontX - safeF) / safeF);
        slices.push(
          makeBandSlice(
            safeF,
            lensY,
            0.04,
            lensY - 0.04,
            lensY + 0.04,
            screenFrontX,
            lensY,
            rEnd,
            yHi + mTop * screenFrontX,
            yLo + mBot * screenFrontX,
            bandStyle,
            0.14,
          ),
        );
      } else {
        const rEnd = Math.max(0.04, rCone * (1 - screenFrontX / safeF));
        slices.push(
          makeBandSlice(
            0,
            lensY,
            rCone,
            yLo,
            yHi,
            screenFrontX,
            lensY,
            rEnd,
            yLo + mBot * screenFrontX,
            yHi + mTop * screenFrontX,
            bandStyle,
            0.16,
          ),
        );
      }
    }
    return slices;
  }

  // Right-side occluder (0.05 < occluderXCm < screenFrontX)
  slices.push(makeCircularSlice(xStartCm, lensY, rCone, 0, lensY, rCone, 0.16));
  const k = 1 - params.occluderXCm / safeF;
  if (Math.abs(k) < 1e-4) {
    const focusBlocked = rawOccBlockers.some(([bLo, bHi]) => lensY >= bLo && lensY <= bHi);
    pushUnoccludedRefracted(focusBlocked ? params.occluderXCm : screenFrontX, 0.16, 0.16);
    return slices;
  }

  pushUnoccludedRefracted(params.occluderXCm, 0.16, 0.16);
  const lensSpaceBlockers: Array<[number, number]> = rawOccBlockers.map(([bLo, bHi]) => {
    const yA = lensY + (bLo - lensY) / k;
    const yB = lensY + (bHi - lensY) / k;
    return [Math.min(yA, yB), Math.max(yA, yB)];
  });
  const { passing } = splitIntervalByBlockers(yLensMin, yLensMax, lensSpaceBlockers);
  const rOccFull = Math.max(0.04, rCone * Math.abs(1 - params.occluderXCm / safeF));
  const rScrFull = Math.max(0.04, rCone * Math.abs(1 - screenFrontX / safeF));

  for (const [yLo, yHi] of passing) {
    const mTop = (lensY - yHi) / safeF;
    const mBot = (lensY - yLo) / safeF;
    const yOccA = yHi + mTop * params.occluderXCm;
    const yOccB = yLo + mBot * params.occluderXCm;
    const yScrA = yHi + mTop * screenFrontX;
    const yScrB = yLo + mBot * screenFrontX;
    if (params.occluderXCm < safeF - 0.1 && screenFrontX > safeF + 0.1) {
      slices.push(
        makeBandSlice(
          params.occluderXCm,
          lensY,
          rOccFull,
          yOccA,
          yOccB,
          safeF,
          lensY,
          0.04,
          lensY - 0.04,
          lensY + 0.04,
          bandStyle,
          0.16,
        ),
      );
      slices.push(
        makeBandSlice(
          safeF,
          lensY,
          0.04,
          lensY - 0.04,
          lensY + 0.04,
          screenFrontX,
          lensY,
          rScrFull,
          yScrA,
          yScrB,
          bandStyle,
          0.16,
        ),
      );
    } else {
      slices.push(
        makeBandSlice(
          params.occluderXCm,
          lensY,
          rOccFull,
          yOccA,
          yOccB,
          screenFrontX,
          lensY,
          rScrFull,
          yScrA,
          yScrB,
          bandStyle,
          0.16,
        ),
      );
    }
  }
  return slices;
}

function buildExtendedDiskBeamPlan(
  objectDistanceCm: number,
  sourceYCm: number,
  sourceRadiusCm: number,
  params: VolumetricBeamPlanParams,
): VolumetricBeamSlice[] {
  const slices: VolumetricBeamSlice[] = [];
  const safeU = Math.max(0.1, objectDistanceCm);
  const safeF = Math.max(0.1, params.focalLengthCm);
  const rCone = params.lensRadiusCm * 0.9;
  const lensY = params.lensOffsetYCm;
  const occCardSize = params.occluderCardSizeCm ?? HALF_CARD_HEIGHT_CM;
  const ySrcTop = sourceYCm + sourceRadiusCm;
  const ySrcBot = sourceYCm - sourceRadiusCm;
  const yLensTop = lensY + rCone;
  const yLensBot = lensY - rCone;

  const occActiveLeft =
    params.occluderMode !== 0 && params.occluderXCm > -safeU + 0.1 && params.occluderXCm <= 0.05;
  const occActiveRight =
    params.occluderMode !== 0 && params.occluderXCm > 0.05 && params.occluderXCm < params.screenXCm - 0.1;

  const isAttachedHalfCard = params.occluderMode === 1 && Math.abs(params.occluderXCm) <= 0.05;
  const effectiveLeftOccX = occActiveLeft
    ? resolveIncidentOccluderVisualXCm(
        params.occluderMode,
        params.occluderXCm,
        params.lensRadiusCm,
        safeF,
        -safeU + 0.1,
      )
    : params.occluderXCm;
  // Attached half-card optical truth plane is strictly x = 0 (only visual mesh is shifted forward to clear glass).
  const opticalLeftOccX = isAttachedHalfCard ? 0 : effectiveLeftOccX;

  const passingPolys = computeExtendedDiskPassingPolygons({
    objectDistanceCm: safeU,
    sourceYCm,
    sourceRadiusCm,
    lensRadiusCm: params.lensRadiusCm,
    lensOffsetYCm: lensY,
    focalLengthCm: safeF,
    screenXCm: params.screenXCm,
    occluderMode: params.occluderMode,
    occluderXCm: opticalLeftOccX,
    occluderOffsetYCm: params.occluderOffsetYCm,
    halfCardHeightCm: occCardSize,
  });

  const makeUnoccludedRightEvaluator = () => {
    const unoccludedPolys = computeExtendedDiskPassingPolygons({
      objectDistanceCm: safeU,
      sourceYCm,
      sourceRadiusCm,
      lensRadiusCm: params.lensRadiusCm,
      lensOffsetYCm: lensY,
      focalLengthCm: safeF,
      screenXCm: params.screenXCm,
      occluderMode: 0,
      occluderXCm: 0,
      occluderOffsetYCm: 0,
      halfCardHeightCm: occCardSize,
    });
    const unoccludedSegs = unoccludedPolys.flatMap((p) => buildEnvelopeSegmentsForRays(0, params.screenXCm, p));
    const evalAt = (x: number) => {
      let yMin = Number.POSITIVE_INFINITY;
      let yMax = Number.NEGATIVE_INFINITY;
      for (const s of unoccludedSegs) {
        if (x < s.xA - 1e-4 || x > s.xB + 1e-4) continue;
        const span = Math.max(1e-6, s.xB - s.xA);
        const u = Math.max(0, Math.min(1, (x - s.xA) / span));
        yMin = Math.min(yMin, s.yMinA + u * (s.yMinB - s.yMinA));
        yMax = Math.max(yMax, s.yMaxA + u * (s.yMaxB - s.yMaxA));
      }
      return Number.isFinite(yMin)
        ? { c: 0.5 * (yMin + yMax), r: Math.max(0.04, 0.5 * (yMax - yMin)) }
        : { c: lensY, r: rCone };
    };
    return { unoccludedPolys, evalAt };
  };

  if (occActiveLeft && (params.occluderMode === 1 || params.occluderXCm < -0.05)) {
    const bandStyle: 'clipped' | 'circular' = params.occluderMode === 1 ? 'clipped' : 'circular';
    const evalRight = bandStyle === 'clipped' ? makeUnoccludedRightEvaluator().evalAt : null;
    const visualOccX = effectiveLeftOccX;
    const tOcc = Math.max(0.02, Math.min(1, (visualOccX + safeU) / safeU));
    const yOccTop = ySrcTop + tOcc * (yLensTop - ySrcTop);
    const yOccBot = ySrcBot + tOcc * (yLensBot - ySrcBot);
    const cOccFull = 0.5 * (yOccTop + yOccBot);
    const rOccFull = Math.max(0.04, 0.5 * (yOccTop - yOccBot));

    slices.push(makeCircularSlice(-safeU, sourceYCm, sourceRadiusCm, visualOccX, cOccFull, rOccFull, 0.16));

    for (const poly of passingPolys) {
      let yOMin = Number.POSITIVE_INFINITY;
      let yOMax = Number.NEGATIVE_INFINITY;
      let yLMin = Number.POSITIVE_INFINITY;
      let yLMax = Number.NEGATIVE_INFINITY;
      for (const r of poly) {
        const yO = r.yS + tOcc * (r.yL - r.yS);
        if (yO < yOMin) yOMin = yO;
        if (yO > yOMax) yOMax = yO;
        if (r.yL < yLMin) yLMin = r.yL;
        if (r.yL > yLMax) yLMax = r.yL;
      }
      if (visualOccX < -0.02) {
        slices.push(
          makeBandSlice(visualOccX, cOccFull, rOccFull, yOMin, yOMax, 0, lensY, rCone, yLMin, yLMax, bandStyle, 0.16),
        );
      }
      for (const s of buildEnvelopeSegmentsForRays(0, params.screenXCm, poly)) {
        const fullA = evalRight ? evalRight(s.xA) : { c: 0.5 * (s.yMinA + s.yMaxA), r: 0.5 * (s.yMaxA - s.yMinA) };
        const fullB = evalRight ? evalRight(s.xB) : { c: 0.5 * (s.yMinB + s.yMaxB), r: 0.5 * (s.yMaxB - s.yMinB) };
        slices.push(
          makeBandSlice(s.xA, fullA.c, fullA.r, s.yMinA, s.yMaxA, s.xB, fullB.c, fullB.r, s.yMinB, s.yMaxB, bandStyle, 0.16),
        );
      }
    }
    return slices;
  }

  if (occActiveRight) {
    const bandStyle: 'clipped' | 'circular' = params.occluderMode === 1 ? 'clipped' : 'circular';
    const { unoccludedPolys, evalAt } = makeUnoccludedRightEvaluator();
    slices.push(makeCircularSlice(-safeU, sourceYCm, sourceRadiusCm, 0, lensY, rCone, 0.14));
    for (const poly of unoccludedPolys) {
      for (const s of buildEnvelopeSegmentsForRays(0, params.occluderXCm, poly)) {
        slices.push(
          makeCircularSlice(
            s.xA,
            0.5 * (s.yMinA + s.yMaxA),
            0.5 * (s.yMaxA - s.yMinA),
            s.xB,
            0.5 * (s.yMinB + s.yMaxB),
            0.5 * (s.yMaxB - s.yMinB),
            0.14,
          ),
        );
      }
    }
    for (const poly of passingPolys) {
      for (const s of buildEnvelopeSegmentsForRays(params.occluderXCm, params.screenXCm, poly)) {
        const fullA = bandStyle === 'clipped' ? evalAt(s.xA) : { c: 0.5 * (s.yMinA + s.yMaxA), r: 0.5 * (s.yMaxA - s.yMinA) };
        const fullB = bandStyle === 'clipped' ? evalAt(s.xB) : { c: 0.5 * (s.yMinB + s.yMaxB), r: 0.5 * (s.yMaxB - s.yMinB) };
        slices.push(
          makeBandSlice(
            s.xA,
            fullA.c,
            fullA.r,
            s.yMinA,
            s.yMaxA,
            s.xB,
            fullB.c,
            fullB.r,
            s.yMinB,
            s.yMaxB,
            bandStyle,
            bandStyle === 'clipped' ? 0.16 : 0.15,
          ),
        );
      }
    }
    return slices;
  }

  // Unoccluded (or lens-plane mode 2)
  slices.push(makeCircularSlice(-safeU, sourceYCm, sourceRadiusCm, 0, lensY, rCone, 0.14));
  for (const poly of passingPolys) {
    for (const s of buildEnvelopeSegmentsForRays(0, params.screenXCm, poly)) {
      slices.push(
        makeCircularSlice(
          s.xA,
          0.5 * (s.yMinA + s.yMaxA),
          0.5 * (s.yMaxA - s.yMinA),
          s.xB,
          0.5 * (s.yMinB + s.yMaxB),
          0.5 * (s.yMaxB - s.yMinB),
          0.14,
        ),
      );
    }
  }
  return slices;
}

function buildPointBeamPlan(
  objectDistanceCm: number,
  sourceYCm: number,
  params: VolumetricBeamPlanParams,
): VolumetricBeamSlice[] {
  const slices: VolumetricBeamSlice[] = [];
  const safeU = Math.max(0.1, objectDistanceCm);
  const safeF = Math.max(0.1, params.focalLengthCm);
  const rCone = params.lensRadiusCm * 0.9;
  const lensY = params.lensOffsetYCm;
  const occCardSize = params.occluderCardSizeCm ?? HALF_CARD_HEIGHT_CM;
  const yLensMin = lensY - rCone;
  const yLensMax = lensY + rCone;

  const slopeOut = (yL: number) => (yL - sourceYCm) / safeU - (yL - lensY) / safeF;
  const yAtX = (yL: number, x: number) => yL + slopeOut(yL) * x;
  const mCenter = (lensY - sourceYCm) / safeU;
  const fullRightAt = (x: number) => ({
    c: lensY + mCenter * x,
    r: Math.max(0.04, 0.5 * Math.abs(yAtX(yLensMax, x) - yAtX(yLensMin, x))),
  });

  const diff = safeU - safeF;
  const hasRealFocus = diff > 1e-4;
  const v = hasRealFocus ? (safeU * safeF) / diff : Number.POSITIVE_INFINITY;

  const rawOccBlockers = getOccluderBlockedYIntervals(
    params.occluderMode,
    params.occluderOffsetYCm,
    lensY,
    occCardSize,
  );
  const occActiveLeft =
    rawOccBlockers.length > 0 && params.occluderXCm > -safeU + 0.2 && params.occluderXCm <= 0.05;
  const occActiveRight =
    rawOccBlockers.length > 0 && params.occluderXCm > 0.05 && params.occluderXCm < params.screenXCm - 0.1;

  const bandStyle: 'clipped' | 'circular' = params.occluderMode === 1 ? 'clipped' : 'circular';

  const pushRefractedBand = (
    startX: number,
    yLo: number,
    yHi: number,
    opacityPre: number,
    opacityPost: number,
  ) => {
    const fStart = startX <= 0.02 ? { c: lensY, r: rCone } : fullRightAt(startX);
    const fEnd = fullRightAt(params.screenXCm);
    const yStartLo = startX <= 0.02 ? yLo : yAtX(yLo, startX);
    const yStartHi = startX <= 0.02 ? yHi : yAtX(yHi, startX);
    if (hasRealFocus && v > startX + 0.1 && v < params.screenXCm - 0.1) {
      const yFocus = yAtX(yHi, v);
      slices.push(
        makeBandSlice(
          startX,
          fStart.c,
          fStart.r,
          yStartLo,
          yStartHi,
          v,
          yFocus,
          0.04,
          yFocus - 0.04,
          yFocus + 0.04,
          bandStyle,
          opacityPre,
        ),
      );
      slices.push(
        makeBandSlice(
          v,
          yFocus,
          0.04,
          yFocus - 0.04,
          yFocus + 0.04,
          params.screenXCm,
          fEnd.c,
          fEnd.r,
          yAtX(yHi, params.screenXCm),
          yAtX(yLo, params.screenXCm),
          bandStyle,
          opacityPost,
        ),
      );
    } else {
      slices.push(
        makeBandSlice(
          startX,
          fStart.c,
          fStart.r,
          yStartLo,
          yStartHi,
          params.screenXCm,
          fEnd.c,
          fEnd.r,
          yAtX(yLo, params.screenXCm),
          yAtX(yHi, params.screenXCm),
          bandStyle,
          opacityPre,
        ),
      );
    }
  };

  if (occActiveLeft) {
    const isAttachedHalfCard = params.occluderMode === 1 && Math.abs(params.occluderXCm) <= 0.05;
    const visualOccX = resolveIncidentOccluderVisualXCm(
      params.occluderMode,
      params.occluderXCm,
      params.lensRadiusCm,
      safeF,
      -safeU + 0.1,
    );
    const fracVis = Math.max(0.02, (visualOccX + safeU) / safeU);
    // Attached half-card blocks strictly at the lens plane x = 0; do not apply parallax projection from visualOccX.
    const lensBlockers: Array<[number, number]> = isAttachedHalfCard
      ? rawOccBlockers
      : rawOccBlockers.map(([bLo, bHi]) => {
          const lA = sourceYCm + (bLo - sourceYCm) / fracVis;
          const lB = sourceYCm + (bHi - sourceYCm) / fracVis;
          return [Math.min(lA, lB), Math.max(lA, lB)];
        });
    const { passing } = splitIntervalByBlockers(yLensMin, yLensMax, lensBlockers);
    const cOccFull = sourceYCm + fracVis * (lensY - sourceYCm);
    const rOccFull = 0.08 + fracVis * (rCone - 0.08);

    slices.push(makeCircularSlice(-safeU, sourceYCm, 0.08, visualOccX, cOccFull, rOccFull, 0.16));
    for (const [yLo, yHi] of passing) {
      if (visualOccX < -0.02) {
        const yOccLo = sourceYCm + fracVis * (yLo - sourceYCm);
        const yOccHi = sourceYCm + fracVis * (yHi - sourceYCm);
        slices.push(makeBandSlice(visualOccX, cOccFull, rOccFull, yOccLo, yOccHi, 0, lensY, rCone, yLo, yHi, bandStyle, 0.16));
      }
      pushRefractedBand(0, yLo, yHi, 0.16, params.occluderMode === 1 ? 0.16 : 0.14);
    }
    return slices;
  }

  if (occActiveRight) {
    const a = 1 + params.occluderXCm * (1 / safeU - 1 / safeF);
    const b = params.occluderXCm * (-sourceYCm / safeU + lensY / safeF);
    let lensBlockers: Array<[number, number]>;
    if (Math.abs(a) < 1e-4) {
      const hitBlocked = rawOccBlockers.some(([bLo, bHi]) => b >= bLo && b <= bHi);
      lensBlockers = hitBlocked ? [[yLensMin, yLensMax]] : [];
    } else {
      lensBlockers = rawOccBlockers.map(([bLo, bHi]) => {
        const lA = (bLo - b) / a;
        const lB = (bHi - b) / a;
        return [Math.min(lA, lB), Math.max(lA, lB)];
      });
    }
    const { passing } = splitIntervalByBlockers(yLensMin, yLensMax, lensBlockers);

    slices.push(makeCircularSlice(-safeU, sourceYCm, 0.08, 0, lensY, rCone, 0.16));
    const fOcc = fullRightAt(params.occluderXCm);
    if (hasRealFocus && v > 0.5 && v < params.occluderXCm - 0.1) {
      const yFoc = lensY + mCenter * v;
      slices.push(makeCircularSlice(0, lensY, rCone, v, yFoc, 0.04, 0.16));
      slices.push(makeCircularSlice(v, yFoc, 0.04, params.occluderXCm, fOcc.c, fOcc.r, 0.16));
    } else {
      slices.push(makeCircularSlice(0, lensY, rCone, params.occluderXCm, fOcc.c, fOcc.r, 0.16));
    }
    for (const [yLo, yHi] of passing) {
      pushRefractedBand(params.occluderXCm, yLo, yHi, 0.16, params.occluderMode === 1 ? 0.16 : 0.14);
    }
    return slices;
  }

  // Unoccluded point/candle/F-LED cone
  slices.push(makeCircularSlice(-safeU, sourceYCm, 0.08, 0, lensY, rCone, 0.14));
  const fScreen = fullRightAt(params.screenXCm);
  if (hasRealFocus && v > 0.5 && v < params.screenXCm - 0.1) {
    const yFocus = lensY + mCenter * v;
    slices.push(makeCircularSlice(0, lensY, rCone, v, yFocus, 0.04, 0.17));
    slices.push(makeCircularSlice(v, yFocus, 0.04, params.screenXCm, fScreen.c, fScreen.r, 0.12));
  } else if (hasRealFocus && v > 0.5 && v <= params.screenXCm && params.screenXCm - v <= 0.15) {
    const yFocus = lensY + mCenter * v;
    slices.push(makeCircularSlice(0, lensY, rCone, v, yFocus, 0.04, 0.16));
  } else {
    slices.push(makeCircularSlice(0, lensY, rCone, params.screenXCm, fScreen.c, fScreen.r, 0.14));
  }
  return slices;
}

/**
 * Unified entry point producing all 3D volumetric beam slices for any source kind
 * (collimated parallel, point/candle/F-LED, or extended uniform backlight disk)
 * across all occluder modes (none, half-card, "1"-screen) and positions (left, attached, right).
 */
export function buildVolumetricBeamPlan(params: VolumetricBeamPlanParams): VolumetricBeamSlice[] {
  if (
    !Number.isFinite(params.lensRadiusCm) ||
    params.lensRadiusCm <= 0 ||
    !Number.isFinite(params.focalLengthCm) ||
    !Number.isFinite(params.lensOffsetYCm) ||
    !Number.isFinite(params.screenXCm)
  ) {
    return [];
  }
  switch (params.source.kind) {
    case 'collimated':
      return buildCollimatedBeamPlan(params.source.xStartCm, params);
    case 'extended-disk':
      return buildExtendedDiskBeamPlan(
        params.source.objectDistanceCm,
        params.source.sourceYCm,
        params.source.sourceRadiusCm,
        params,
      );
    case 'point':
      return buildPointBeamPlan(params.source.objectDistanceCm, params.source.sourceYCm, params);
  }
}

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

export interface RefractedUmbraRay {
  readonly points: ReadonlyArray<readonly [number, number]>;
}

export interface RefractedAntumbraSpan {
  readonly xApexCm: number;
  readonly yApexCm: number;
  readonly xScreenCm: number;
  readonly yBotAtScreenCm: number;
  readonly yTopAtScreenCm: number;
}

export interface RefractedUmbraGeometry {
  readonly active: boolean;
  /** Strictly convex, non-self-intersecting 2D umbra polygons in lens-local `(x, y)` coordinates. */
  readonly polygons2D: ReadonlyArray<ReadonlyArray<readonly [number, number]>>;
  /** Principal boundary rays framing the umbra region (from occluder/source through lens to screen). */
  readonly boundaryRays: ReadonlyArray<RefractedUmbraRay>;
  /** Exact conjugate real-image X plane of the occluder (`v_occ = u_occ * f / (u_occ - f)`) for extended-disk backlight when `0 < v_occ <= screenXCm`. */
  readonly conjugateImageXCm: number | null;
  /** Present when an extended-disk umbra diamond closes strictly before the screen, forming an antumbra (伪本影) onto the screen. */
  readonly antumbraSpan: RefractedAntumbraSpan | null;
  /** Visual centroid inside the primary right-side umbra polygon (or incident umbra fallback) for 3D label placement. */
  readonly labelAnchor: { readonly x: number; readonly y: number } | null;
}

/** Clips a convex 2D polygon against the half-plane `a * x + b * y + c >= 0`. */
function clipConvexPolygonByHalfPlane(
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

function polygonArea2D(poly: ReadonlyArray<readonly [number, number]>): number {
  if (poly.length < 3) return 0;
  let sum = 0;
  for (let i = 0; i < poly.length; i++) {
    const [x1, y1] = poly[i]!;
    const [x2, y2] = poly[(i + 1) % poly.length]!;
    sum += x1 * y2 - x2 * y1;
  }
  return 0.5 * Math.abs(sum);
}

function polygonCentroid2D(poly: ReadonlyArray<readonly [number, number]>): { x: number; y: number } {
  let sx = 0;
  let sy = 0;
  for (const [x, y] of poly) {
    sx += x;
    sy += y;
  }
  const inv = 1 / Math.max(1, poly.length);
  return { x: sx * inv, y: sy * inv };
}

function clipSegmentToYBounds(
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

function clipQuadToYBounds(
  quad: ReadonlyArray<readonly [number, number]>,
  yMin: number,
  yMax: number,
): Array<[number, number]> {
  const step1 = clipConvexPolygonByHalfPlane(quad, 0, 1, -yMin);
  return clipConvexPolygonByHalfPlane(step1, 0, -1, yMax);
}

/**
 * Computes the exact 2D refracted umbra (true shadow core) geometry cast by a movable square card
 * (`occluderMode === 1`) for the three shadow-forming light sources:
 *   - `'collimated'`: sharp parallel-beam umbra crossing at right focus `F`
 *   - `'point'`: sharp point-source umbra crossing at real image `v` (when `u > f`)
 *   - `'extended-disk'`: exact half-plane-clipped refracted umbra core centered around the
 *     occluder's conjugate real-image plane `v_occ = u_occ * f / (u_occ - f)`
 *
 * Pure geometric optics with zero self-intersecting bowties and zero division-by-zero singularities.
 */
export function computeRefractedUmbraGeometry(params: RefractedUmbraParams): RefractedUmbraGeometry {
  const empty: RefractedUmbraGeometry = {
    active: false,
    polygons2D: [],
    boundaryRays: [],
    conjugateImageXCm: null,
    antumbraSpan: null,
    labelAnchor: null,
  };

  const {
    occluderMode,
    sourceKind,
    objectDistanceCm,
    sourceYCm,
    sourceRadiusCm = 0,
    occluderXCm,
    occluderOffsetYCm,
    occluderCardSizeCm = HALF_CARD_HEIGHT_CM,
    lensRadiusCm,
    lensOffsetYCm,
    focalLengthCm,
    screenXCm,
    yMinCm = BENCH_TOP_CLIP_Y_CM,
    yMaxCm = BLIND_ZONE_STAGE_MAX_Y_CM,
  } = params;

  if (
    occluderMode !== 1 ||
    !Number.isFinite(occluderXCm) ||
    !Number.isFinite(lensRadiusCm) ||
    lensRadiusCm <= 0.1 ||
    !Number.isFinite(focalLengthCm) ||
    focalLengthCm <= 0.1 ||
    !Number.isFinite(screenXCm) ||
    screenXCm <= 0.2 ||
    occluderXCm > 0.05
  ) {
    return empty;
  }

  const yCardBot = lensOffsetYCm + occluderOffsetYCm;
  const yCardTop = yCardBot + occluderCardSizeCm;
  const yLensBot = lensOffsetYCm - lensRadiusCm;
  const yLensTop = lensOffsetYCm + lensRadiusCm;
  const polygons2D: Array<Array<[number, number]>> = [];
  const boundaryRays: RefractedUmbraRay[] = [];
  let conjugateImageXCm: number | null = null;
  let antumbraSpan: RefractedAntumbraSpan | null = null;

  const pushIfValid = (poly: Array<[number, number]>) => {
    if (poly.length >= 3 && polygonArea2D(poly) > 0.15) {
      polygons2D.push(poly);
    }
  };

  if (sourceKind === 'collimated') {
    const yLo = Math.max(yLensBot, yCardBot);
    const yHi = Math.min(yLensTop, yCardTop);
    if (yHi <= yLo + 0.05) return empty;

    if (occluderXCm < -0.05) {
      pushIfValid(
        clipQuadToYBounds(
          [
            [occluderXCm, yLo],
            [0, yLo],
            [0, yHi],
            [occluderXCm, yHi],
          ],
          yMinCm,
          yMaxCm,
        ),
      );
    }

    const mHiOut = (lensOffsetYCm - yHi) / focalLengthCm;
    const mLoOut = (lensOffsetYCm - yLo) / focalLengthCm;
    const yHiScreen = yHi + mHiOut * screenXCm;
    const yLoScreen = yLo + mLoOut * screenXCm;

    if (focalLengthCm > 0.05 && focalLengthCm < screenXCm - 0.05) {
      pushIfValid(
        clipQuadToYBounds(
          [
            [0, yLo],
            [focalLengthCm, lensOffsetYCm],
            [0, yHi],
          ],
          yMinCm,
          yMaxCm,
        ),
      );
      pushIfValid(
        clipQuadToYBounds(
          [
            [focalLengthCm, lensOffsetYCm],
            [screenXCm, yHiScreen],
            [screenXCm, yLoScreen],
          ],
          yMinCm,
          yMaxCm,
        ),
      );
    } else {
      pushIfValid(
        clipQuadToYBounds(
          [
            [0, yLo],
            [screenXCm, yLoScreen],
            [screenXCm, yHiScreen],
            [0, yHi],
          ],
          yMinCm,
          yMaxCm,
        ),
      );
    }

    const endHi = clipSegmentToYBounds(0, yHi, screenXCm, yHiScreen, yMinCm, yMaxCm);
    const endLo = clipSegmentToYBounds(0, yLo, screenXCm, yLoScreen, yMinCm, yMaxCm);
    boundaryRays.push({
      points: occluderXCm < -0.05 ? [[occluderXCm, yHi], [0, yHi], endHi] : [[0, yHi], endHi],
    });
    boundaryRays.push({
      points: occluderXCm < -0.05 ? [[occluderXCm, yLo], [0, yLo], endLo] : [[0, yLo], endLo],
    });
  } else if (sourceKind === 'point') {
    const safeU = Math.max(0.2, objectDistanceCm);
    if (occluderXCm <= -safeU + 0.05) return empty;
    const dxOcc = occluderXCm + safeU;
    const yLensHitTop = sourceYCm + ((yCardTop - sourceYCm) / dxOcc) * safeU;
    const yLensHitBot = sourceYCm + ((yCardBot - sourceYCm) / dxOcc) * safeU;
    const yLHi = Math.min(yLensTop, yLensHitTop);
    const yLLo = Math.max(yLensBot, yLensHitBot);
    if (yLHi <= yLLo + 0.05) return empty;

    const mHiIn = (yLHi - sourceYCm) / safeU;
    const mLoIn = (yLLo - sourceYCm) / safeU;
    const yOccHi = sourceYCm + mHiIn * dxOcc;
    const yOccLo = sourceYCm + mLoIn * dxOcc;

    if (occluderXCm < -0.05) {
      pushIfValid(
        clipQuadToYBounds(
          [
            [occluderXCm, yOccLo],
            [0, yLLo],
            [0, yLHi],
            [occluderXCm, yOccHi],
          ],
          yMinCm,
          yMaxCm,
        ),
      );
    }

    const mHiOut = mHiIn - (yLHi - lensOffsetYCm) / focalLengthCm;
    const mLoOut = mLoIn - (yLLo - lensOffsetYCm) / focalLengthCm;
    const yHiScreen = yLHi + mHiOut * screenXCm;
    const yLoScreen = yLLo + mLoOut * screenXCm;
    const denom = mLoOut - mHiOut;
    const xCross = Math.abs(denom) > 1e-6 ? (yLHi - yLLo) / denom : Number.POSITIVE_INFINITY;

    if (xCross > 0.05 && xCross < screenXCm - 0.05) {
      const yCross = yLHi + mHiOut * xCross;
      pushIfValid(
        clipQuadToYBounds(
          [
            [0, yLLo],
            [xCross, yCross],
            [0, yLHi],
          ],
          yMinCm,
          yMaxCm,
        ),
      );
      pushIfValid(
        clipQuadToYBounds(
          [
            [xCross, yCross],
            [screenXCm, yHiScreen],
            [screenXCm, yLoScreen],
          ],
          yMinCm,
          yMaxCm,
        ),
      );
    } else {
      pushIfValid(
        clipQuadToYBounds(
          [
            [0, yLLo],
            [screenXCm, yLoScreen],
            [screenXCm, yHiScreen],
            [0, yLHi],
          ],
          yMinCm,
          yMaxCm,
        ),
      );
    }

    const endHi = clipSegmentToYBounds(0, yLHi, screenXCm, yHiScreen, yMinCm, yMaxCm);
    const endLo = clipSegmentToYBounds(0, yLLo, screenXCm, yLoScreen, yMinCm, yMaxCm);
    boundaryRays.push({
      points: occluderXCm < -0.05 ? [[occluderXCm, yOccHi], [0, yLHi], endHi] : [[0, yLHi], endHi],
    });
    boundaryRays.push({
      points: occluderXCm < -0.05 ? [[occluderXCm, yOccLo], [0, yLLo], endLo] : [[0, yLLo], endLo],
    });
  } else {
    // Extended uniform-disk backlight (`uniform-disk`)
    const safeU = Math.max(0.2, objectDistanceCm);
    if (occluderXCm <= -safeU + 0.05 || occluderXCm >= -0.05) return empty;
    const safeSrcR = Math.max(0.1, sourceRadiusCm);
    const ySrcTop = sourceYCm + safeSrcR;
    const ySrcBot = sourceYCm - safeSrcR;
    const dxOcc = occluderXCm + safeU;

    // 1. Incident-side umbra cone behind the card (x in [occluderXCm, 0])
    const mIncUpper = (yCardTop - ySrcTop) / dxOcc;
    const mIncLower = (yCardBot - ySrcBot) / dxOcc;
    const incSlopeDiff = mIncLower - mIncUpper;
    const xIncApex =
      incSlopeDiff > 1e-6 ? occluderXCm + (yCardTop - yCardBot) / incSlopeDiff : Number.POSITIVE_INFINITY;
    const xIncEnd = Math.min(0, xIncApex);
    if (xIncEnd > occluderXCm + 0.08) {
      const yIncTopEnd = yCardTop + mIncUpper * (xIncEnd - occluderXCm);
      const yIncBotEnd = yCardBot + mIncLower * (xIncEnd - occluderXCm);
      pushIfValid(
        clipQuadToYBounds(
          [
            [occluderXCm, yCardBot],
            [xIncEnd, yIncBotEnd],
            [xIncEnd, yIncTopEnd],
            [occluderXCm, yCardTop],
          ],
          yMinCm,
          yMaxCm,
        ),
      );
    }

    // 2. Refracted right-side umbra polygon (x in [0, screenXCm]) via exact 4-half-plane clipping
    const effLensRangeForEdge = (yEdge: number): [number, number] | null => {
      const yAtLensFromSrcTop = yEdge + ((yEdge - ySrcTop) / dxOcc) * (0 - occluderXCm);
      const yAtLensFromSrcBot = yEdge + ((yEdge - ySrcBot) / dxOcc) * (0 - occluderXCm);
      const lo = Math.max(yLensBot, Math.min(yAtLensFromSrcTop, yAtLensFromSrcBot));
      const hi = Math.min(yLensTop, Math.max(yAtLensFromSrcTop, yAtLensFromSrcBot));
      return hi > lo + 1e-3 ? [lo, hi] : null;
    };

    const rangeBot = effLensRangeForEdge(yCardBot);
    const rangeTop = effLensRangeForEdge(yCardTop);
    if (rangeBot || rangeTop) {
      const kSlope = 1 + occluderXCm / focalLengthCm;
      let rightPoly: Array<[number, number]> = [
        [0, yMinCm],
        [screenXCm, yMinCm],
        [screenXCm, yMaxCm],
        [0, yMaxCm],
      ];

      // For every yL in rangeBot: y_occ(x, y; yL) >= yCardBot (if null, card extends below all source-to-lens rays)
      if (rangeBot) {
        for (const yL of rangeBot) {
          const a = lensOffsetYCm - yCardBot + kSlope * (yL - lensOffsetYCm);
          const b = occluderXCm;
          const c = -occluderXCm * yL;
          rightPoly = clipConvexPolygonByHalfPlane(rightPoly, a, b, c);
        }
      }
      // For every yL in rangeTop: y_occ(x, y; yL) <= yCardTop (if null, card extends above all source-to-lens rays)
      if (rangeTop) {
        for (const yL of rangeTop) {
          const a = -(lensOffsetYCm - yCardTop + kSlope * (yL - lensOffsetYCm));
          const b = -occluderXCm;
          const c = occluderXCm * yL;
          rightPoly = clipConvexPolygonByHalfPlane(rightPoly, a, b, c);
        }
      }

      // Clip to the illuminated light-beam envelope when one side of the card is unconstrained (tall half-card).
      // Use the same visual cone aperture radius (0.9 * lensRadiusCm) as `buildExtendedDiskBeamPlan` so the
      // red umbra boundary stays flush with the outer volumetric light beam and never pokes outside it.
      if (!rangeBot || !rangeTop) {
        const rBeam = lensRadiusCm * 0.9;
        const yBeamTop = lensOffsetYCm + rBeam;
        const yBeamBot = lensOffsetYCm - rBeam;
        const mTT = (yBeamTop - ySrcTop) / safeU - (yBeamTop - lensOffsetYCm) / focalLengthCm;
        const mTB = (yBeamBot - ySrcTop) / safeU - (yBeamBot - lensOffsetYCm) / focalLengthCm;
        const mBT = (yBeamTop - ySrcBot) / safeU - (yBeamTop - lensOffsetYCm) / focalLengthCm;
        const mBB = (yBeamBot - ySrcBot) / safeU - (yBeamBot - lensOffsetYCm) / focalLengthCm;
        if (!rangeTop) {
          // Card extends above all rays -> umbra lies on the lower (inverted) side; clip bottom to lowest lit ray
          const mLow = mTB < mTT ? mTB : mTT;
          const y0Low = mTB < mTT ? yBeamBot : yBeamTop;
          // y >= y0Low + mLow * x  =>  -mLow * x + y - y0Low >= 0
          rightPoly = clipConvexPolygonByHalfPlane(rightPoly, -mLow, 1, -y0Low);
        }
        if (!rangeBot) {
          // Card extends below all rays -> umbra lies on the upper (inverted) side; clip top to highest lit ray
          const mHigh = mBT > mBB ? mBT : mBB;
          const y0High = mBT > mBB ? yBeamTop : yBeamBot;
          // y <= y0High + mHigh * x  =>  mHigh * x - y + y0High >= 0
          rightPoly = clipConvexPolygonByHalfPlane(rightPoly, mHigh, -1, y0High);
        }
      }

      pushIfValid(rightPoly);

      // Compute exact conjugate real-image plane v_occ of the occluder when u_occ > f
      const uOcc = -occluderXCm;
      if (uOcc > focalLengthCm + 0.05) {
        const vOcc = (uOcc * focalLengthCm) / (uOcc - focalLengthCm);
        if (vOcc > 0.2 && vOcc <= screenXCm + 0.2) {
          conjugateImageXCm = vOcc;
        }
      }

      // If the right-side umbra closes strictly before the screen, extend its two closing edges
      // to form the exact antumbra (伪本影) wedge reaching the screen.
      if (rangeBot && rangeTop && rightPoly.length >= 3 && polygonArea2D(rightPoly) > 0.15) {
        let apexIdx = 0;
        for (let i = 1; i < rightPoly.length; i++) {
          if (rightPoly[i]![0] > rightPoly[apexIdx]![0]) apexIdx = i;
        }
        const [xApex, yApex] = rightPoly[apexIdx]!;
        if (xApex < screenXCm - 0.5 && xApex > 0.5) {
          const prev = rightPoly[(apexIdx - 1 + rightPoly.length) % rightPoly.length]!;
          const next = rightPoly[(apexIdx + 1) % rightPoly.length]!;
          const dx1 = xApex - prev[0];
          const dx2 = xApex - next[0];
          if (dx1 > 1e-4 && dx2 > 1e-4) {
            const m1 = (yApex - prev[1]) / dx1;
            const m2 = (yApex - next[1]) / dx2;
            const dxToScreen = screenXCm - xApex;
            const y1 = Math.max(yMinCm, Math.min(yMaxCm, yApex + m1 * dxToScreen));
            const y2 = Math.max(yMinCm, Math.min(yMaxCm, yApex + m2 * dxToScreen));
            antumbraSpan = {
              xApexCm: xApex,
              yApexCm: yApex,
              xScreenCm: screenXCm,
              yBotAtScreenCm: Math.min(y1, y2),
              yTopAtScreenCm: Math.max(y1, y2),
            };
          }
        }
      }

      // Framing rays from card edges through lens extremes stop cleanly at the conjugate plane v_occ
      // (or screenXCm if v_occ is past the screen), never flying past v_occ into outer penumbra space.
      if (rightPoly.length >= 3 && polygonArea2D(rightPoly) > 0.15) {
        const rayStopX = conjugateImageXCm !== null ? Math.min(screenXCm, conjugateImageXCm) : screenXCm;
        const addEdgeRay = (yEdge: number, yL: number) => {
          const mIn = (yL - yEdge) / (0 - occluderXCm);
          const mOut = mIn - (yL - lensOffsetYCm) / focalLengthCm;
          const yEnd = yL + mOut * rayStopX;
          const endPt = clipSegmentToYBounds(0, yL, rayStopX, yEnd, yMinCm, yMaxCm);
          boundaryRays.push({
            points: [
              [occluderXCm, yEdge],
              [0, yL],
              endPt,
            ],
          });
        };
        if (rangeTop) {
          addEdgeRay(yCardTop, rangeTop[0]);
          addEdgeRay(yCardTop, rangeTop[1]);
        }
        if (rangeBot) {
          addEdgeRay(yCardBot, rangeBot[0]);
          addEdgeRay(yCardBot, rangeBot[1]);
        }
      }
    }
  }

  if (polygons2D.length === 0) return empty;

  // Choose the largest right-side polygon (x > 0) as the primary label anchor, falling back to the largest polygon overall.
  let bestRightPoly: Array<[number, number]> | null = null;
  let bestRightArea = 0;
  let bestAnyPoly = polygons2D[0]!;
  let bestAnyArea = polygonArea2D(bestAnyPoly);
  for (const poly of polygons2D) {
    const area = polygonArea2D(poly);
    const centroid = polygonCentroid2D(poly);
    if (area > bestAnyArea) {
      bestAnyArea = area;
      bestAnyPoly = poly;
    }
    if (centroid.x > 0.5 && area > bestRightArea) {
      bestRightArea = area;
      bestRightPoly = poly;
    }
  }
  const anchorPoly = bestRightPoly ?? bestAnyPoly;
  const labelAnchor = polygonCentroid2D(anchorPoly);

  return {
    active: true,
    polygons2D,
    boundaryRays,
    conjugateImageXCm,
    antumbraSpan,
    labelAnchor,
  };
}
