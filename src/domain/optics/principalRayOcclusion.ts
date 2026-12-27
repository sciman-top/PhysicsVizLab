/**
 * Principal-ray occlusion clipping (《凸透镜成像》).
 *
 * The three teaching rays must stop at the first opaque occluder they meet: a ray absorbed by a card
 * never refracts and never reaches the screen, so drawing it through the card would contradict both the
 * screen image (reverse-aperture integration) and the shader. Occluder geometry is judged only by the
 * shared domain predicate `isPointOccluded` (`ONE_OCCLUDER_SPEC`): the same source as the CPU reference,
 * the GPU screen shader and the 3D apparatus mesh.
 *
 * Pure domain module: zero DOM / Canvas / React / Three.js dependencies.
 */

import { isPointOccluded, type ApertureOccluder } from './apertureIntegration.ts';
import type { PrincipalRay3D, Vec3 } from './thinLens3d.ts';

/** 0 = none, 1 = half-lens card (opaque above its cut line), 2 = "1"-shaped perforated board. */
export type PrincipalRayOccluderMode = 0 | 1 | 2;

export interface PrincipalRayOccluderState {
  readonly occluderMode: PrincipalRayOccluderMode;
  /** Signed x of the occluder plane in lens coordinates (0 = lens plane, < 0 source side, > 0 image side). */
  readonly occluderXCm: number;
  /** Height of the half-card cut line / of the "1" board centre (cm). */
  readonly occluderOffsetYCm: number;
  /** Lens axis height (cm): the half-card travels with the lens. */
  readonly lensOffsetYCm: number;
}

export interface OcclusionClippedRay extends Omit<PrincipalRay3D, 'refracted'> {
  /** `null` when an occluder absorbs the ray at or before the lens plane: no refracted segment exists. */
  readonly refracted: readonly [Vec3, Vec3] | null;
}

/** An occluder this close to the lens plane is treated as sitting in it (same tolerance as the collimated rays). */
const PLANE_EPS_CM = 0.01;
/** A ray exactly on the half-card cut line is drawn as passing, like the light cone (measure-zero edge). */
const CUT_LINE_EPS_CM = 1e-4;

function toApertureOccluder(
  state: PrincipalRayOccluderState,
  safeOccluderOffsetYCm: number,
): ApertureOccluder {
  switch (state.occluderMode) {
    case 1:
      return { kind: 'half-lens-top', xCm: state.occluderXCm, cutEdgeYCm: safeOccluderOffsetYCm };
    case 2:
      return { kind: 'one-shape', xCm: state.occluderXCm, centerYCm: safeOccluderOffsetYCm };
    default:
      return { kind: 'none' };
  }
}

/** Point of segment a→b at parameter t, with x pinned exactly onto the occluder plane (no round-off drift). */
function atPlane(a: Vec3, b: Vec3, t: number, xOcc: number): Vec3 {
  return { x: xOcc, y: a.y + t * (b.y - a.y), z: a.z + t * (b.z - a.z) };
}

function absorbed(ray: PrincipalRay3D, at: Vec3): OcclusionClippedRay {
  return {
    kind: ray.kind,
    incident: [ray.incident[0], at],
    refracted: null,
    virtualExtension: null,
    focalGuideExtension: null,
  };
}

/**
 * Clip each principal ray at the occluder plane, in lens coordinates:
 *   - source side (x_o < 0): an absorbed incident ray ends on the card and never refracts;
 *   - lens plane (x_o ≈ 0): absorption is judged at the refraction point itself;
 *   - image side (x_o > 0): an absorbed refracted ray is truncated where the board meets it.
 * Unobstructed rays are returned unchanged (same object).
 */
export function clipPrincipalRaysAtOccluder(
  rays: readonly PrincipalRay3D[],
  state: PrincipalRayOccluderState,
): readonly OcclusionClippedRay[] {
  const xOcc = state.occluderXCm;
  if (!Number.isFinite(xOcc)) return rays;

  const safeLensOffsetY = Number.isFinite(state.lensOffsetYCm) ? state.lensOffsetYCm : 0;
  const safeOccluderOffsetY = Number.isFinite(state.occluderOffsetYCm) ? state.occluderOffsetYCm : 0;
  const occluder = toApertureOccluder(state, safeOccluderOffsetY);
  if (occluder.kind === 'none') return rays;

  // The half-card predicate uses `cutEdgeYCm` in lens-axis coordinates; the "1" board keeps bench coordinates.
  const blocked = (yCm: number, zCm: number) =>
    isPointOccluded(
      occluder,
      occluder.kind === 'one-shape' ? yCm : yCm - safeLensOffsetY - CUT_LINE_EPS_CM,
      zCm,
    );

  return rays.map((ray) => {
    if (ray.isVirtualApertureRay) return ray;
    const [p0, pHit] = ray.incident;
    const pEnd = ray.refracted[1];

    if (xOcc >= p0.x - 1e-6 && xOcc < -PLANE_EPS_CM) {
      const span = pHit.x - p0.x;
      if (span > 1e-12) {
        const t = Math.max(0, Math.min(1, (xOcc - p0.x) / span));
        const at = atPlane(p0, pHit, t, xOcc);
        return blocked(at.y, at.z) ? absorbed(ray, at) : ray;
      }
    }
    if (Math.abs(xOcc) <= PLANE_EPS_CM) {
      return blocked(pHit.y, pHit.z) ? absorbed(ray, pHit) : ray;
    }
    if (xOcc > PLANE_EPS_CM && xOcc <= pEnd.x + 1e-6) {
      const span = pEnd.x - pHit.x;
      if (span > 1e-12) {
        const t = Math.max(0, Math.min(1, (xOcc - pHit.x) / span));
        const at = atPlane(pHit, pEnd, t, xOcc);
        if (blocked(at.y, at.z)) return { ...ray, refracted: [pHit, at] };
      }
    }
    return ray;
  });
}
