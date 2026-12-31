/**
 * Optical Bench 3D Rays, Light Cone, Collimated Beam & Occlusion Blind-Zone Builder.
 *
 * Extracted from `opticalBenchBuilder.ts` to keep apparatus geometry strictly decoupled from
 * dynamic optical-ray visualization. Reuses `createRayBatchBuilder` from `sharedOpticsPrimitives.ts`.
 */

import {
  AdditiveBlending,
  BufferGeometry,
  DoubleSide,
  Float32BufferAttribute,
  Group,
  Mesh,
  MeshBasicMaterial,
  type ShaderMaterial,
  SphereGeometry,
  type Sprite,
  Vector3,
} from 'three';
import {
  BENCH_MIN_X_CM,
  DEFAULT_LENS_RADIUS_CM,
  DEFAULT_OCCLUDER_CARD_SIZE_CM,
  ONE_OCCLUDER_SPEC,
  SCREEN_SIZE_CM,
} from '../../domain/optics/presets';
import { solveSilhouetteConjugate } from '../../domain/optics/opticalCapabilities';
import { isPointOccluded } from '../../domain/optics/apertureIntegration';
import {
  BENCH_TOP_CLIP_Y_CM,
  buildVolumetricBeamPlan,
  computeHalfCardUmbraGeometry,
  computeRefractedUmbraGeometry,
  type RefractedUmbraSourceKind,
  resolveEffectiveOpticalOccluderXCm,
  resolveIncidentOccluderVisualXCm,
  type VolumetricBeamSlice,
} from '../../domain/optics/occlusionModel';
import type { OcclusionClippedRay } from '../../domain/optics/principalRayOcclusion';
import type { PointSourceFanRay3D, PrincipalRay3D } from '../../domain/optics/thinLens3d';
import {
  createOpticsLabelSprite,
  createRayBatchBuilder,
  HALF_CARD_HEIGHT_CM,
} from './sharedOpticsPrimitives';
import {
  createVolumetricBeamMaterial,
  syncVolumetricBeamMaterial,
} from './opticsVisualPolish';

/** Top surface of the opaque chrome optical bench rail (y = -9.95 cm): rays & cones must never penetrate below it. */
const BENCH_TOP_CLIP_Y = BENCH_TOP_CLIP_Y_CM;
/** Cap volumetric cone Z-half-width strictly inside the 16 cm screen width (|z| <= 7.85 cm) so wide diverging cones never overhang past screen borders. */
const MAX_BEAM_HALF_Z_CM = SCREEN_SIZE_CM * 0.5 - 0.15;
/** Shared cut-line tolerance matching `principalRayOcclusion.ts`: a ray sitting strictly on yCut passes. */
const CUT_LINE_EPS_CM = 1e-4;

/** Shared 2D (z = 0) occluder hit test for rays, delegating directly to the single-source `isPointOccluded`. */
function isRayBlockedAtOccluder(
  yAtOcc: number,
  occluderMode: number,
  occluderOffsetYCm: number,
  lensOffsetYCm: number,
  occluderCardSizeCm = HALF_CARD_HEIGHT_CM,
): boolean {
  if (occluderMode === 1) {
    return isPointOccluded(
      { kind: 'half-lens-top', xCm: 0, cutEdgeYCm: occluderOffsetYCm, cardSizeCm: occluderCardSizeCm },
      yAtOcc - lensOffsetYCm - CUT_LINE_EPS_CM,
      0,
    );
  }
  if (occluderMode === 2) {
    return isPointOccluded({ kind: 'one-shape', xCm: 0, centerYCm: occluderOffsetYCm }, yAtOcc, 0);
  }
  return false;
}

const RAY_COLORS: Record<PrincipalRay3D['kind'], number> = {
  parallel: 0xffe600,
  center: 0x00e5ff,
  focal: 0xff6ba8,
  edge: 0x34d399,
};

export interface BenchRaysController {
  updatePrincipalRays: (
    rays: readonly OcclusionClippedRay[],
    screenXCm: number,
    isFrosted: boolean,
    visible: boolean,
    screenOffsetYCm?: number,
    reverseRays?: boolean,
    lensOffsetYCm?: number,
    lensRadiusCm?: number,
    animProgress?: number,
    imageDistanceCm?: number | null,
  ) => void;
  updatePointSourceRays: (params: {
    rays: readonly PointSourceFanRay3D[];
    objectDistanceCm: number;
    sourceYCm: number;
    focalLengthCm: number;
    lensOffsetYCm: number;
    screenXCm: number;
    screenOffsetYCm: number;
    occluderMode: number;
    occluderXCm: number;
    occluderOffsetYCm: number;
    occluderCardSizeCm?: number;
    visible: boolean;
    reverseRays?: boolean;
    animProgress?: number;
    showVirtualExtensions?: boolean;
  }) => void;
  updateExtendedDiskBoundaryRays: (params: {
    objectDistanceCm: number;
    sourceYCm: number;
    sourceRadiusCm: number;
    lensRadiusCm: number;
    lensOffsetYCm: number;
    focalLengthCm: number;
    screenXCm: number;
    occluderMode: number;
    occluderXCm: number;
    occluderOffsetYCm: number;
    occluderCardSizeCm?: number;
    visible: boolean;
    reverseRays?: boolean;
  }) => void;
  updateOccluderEdgeRays: (params: {
    objectDistanceCm: number;
    srcMinYCm: number;
    srcMaxYCm: number;
    occluderXCm: number;
    edgeYCm: number;
    lensRadiusCm: number;
    lensOffsetYCm: number;
    focalLengthCm: number;
    screenXCm: number;
    maxRays: number;
    visible: boolean;
  }) => void;
  updateCollimatedRays: (
    objectDistanceCm: number,
    lensRadiusCm: number,
    lensOffsetYCm: number,
    focalLengthCm: number,
    screenXCm: number,
    occluderMode: number,
    occluderXCm: number,
    occluderOffsetYCm: number,
    rayLevel: number,
    occluderCardSizeCm?: number,
  ) => void;
  updateCollimatedBeam: (
    lensRadiusCm: number,
    lensOffsetYCm: number,
    focalLengthCm: number,
    screenXCm: number,
    visible: boolean,
    occluderMode?: number,
    occluderXCm?: number,
    occluderOffsetYCm?: number,
    occluderCardSizeCm?: number,
  ) => void;
  updateLightCone: (
    objectDistanceCm: number,
    objectTipYCm: number,
    lensRadiusCm: number,
    lensOffsetYCm: number,
    focalLengthCm: number,
    screenXCm: number,
    visible: boolean,
    occluderMode?: number,
    occluderXCm?: number,
    occluderOffsetYCm?: number,
    sourceRadiusCm?: number,
    occluderCardSizeCm?: number,
  ) => void;
  updateOcclusionBlindZone: (params: {
    occluderMode: number;
    occluderXCm: number;
    occluderOffsetYCm: number;
    occluderCardSizeCm?: number;
    lensRadiusCm: number;
    lensOffsetYCm: number;
    xLeftCm?: number;
    visible: boolean;
    showUmbra?: boolean;
    umbraSourceKind?: RefractedUmbraSourceKind;
    objectDistanceCm?: number;
    sourceYCm?: number;
    sourceRadiusCm?: number;
    focalLengthCm?: number;
    screenXCm?: number;
  }) => void;
  dispose: () => void;
}

export function createBenchRaysController(
  raysGroup: Group,
  coneGroup: Group,
  blindZoneGroup: Group,
): BenchRaysController {
  const raysBatch = createRayBatchBuilder(raysGroup);
  const blindZoneBatch = createRayBatchBuilder(blindZoneGroup);
  const zoneLabelsGroup = new Group();
  zoneLabelsGroup.name = 'OcclusionZone_Labels';
  blindZoneGroup.add(zoneLabelsGroup);

  let blindZoneLabelSprite: Sprite | null = null;
  let umbraLabelSprite: Sprite | null = null;
  let antumbraLabelSprite: Sprite | null = null;

  const ensureZoneLabelSprite = (
    slot: 'blind' | 'umbra' | 'antumbra',
  ): Sprite | null => {
    if (typeof document === 'undefined') return null;
    if (slot === 'blind') {
      if (!blindZoneLabelSprite) {
        blindZoneLabelSprite = createOpticsLabelSprite('成像盲区', {
          borderHex: 'rgba(192, 132, 252, 0.95)',
          textHex: '#f3e8ff',
          scale: [9.4, 2.35],
          fontSizePx: 62,
        });
        zoneLabelsGroup.add(blindZoneLabelSprite);
      }
      return blindZoneLabelSprite;
    }
    if (slot === 'antumbra') {
      if (!antumbraLabelSprite) {
        antumbraLabelSprite = createOpticsLabelSprite('伪本影', {
          borderHex: 'rgba(251, 191, 36, 0.95)',
          textHex: '#fef3c7',
          scale: [9.4, 2.35],
          fontSizePx: 62,
        });
        zoneLabelsGroup.add(antumbraLabelSprite);
      }
      return antumbraLabelSprite;
    }
    if (!umbraLabelSprite) {
      umbraLabelSprite = createOpticsLabelSprite('本影', {
        borderHex: 'rgba(251, 113, 133, 0.95)',
        textHex: '#ffe4e6',
        scale: [9.4, 2.35],
        fontSizePx: 62,
      });
      zoneLabelsGroup.add(umbraLabelSprite);
    }
    return umbraLabelSprite;
  };

  const clearBlindZoneKeepingLabels = () => {
    zoneLabelsGroup.removeFromParent();
    blindZoneBatch.clear();
    if (blindZoneLabelSprite) blindZoneLabelSprite.visible = false;
    if (umbraLabelSprite) umbraLabelSprite.visible = false;
    if (antumbraLabelSprite) antumbraLabelSprite.visible = false;
    blindZoneGroup.add(zoneLabelsGroup);
  };
  const sharedBeamMat: ShaderMaterial = createVolumetricBeamMaterial(0xfff3d6, 0.25, {
    fresnelPow: 1.5,
    benchTopClipY: BENCH_TOP_CLIP_Y,
    frontOnly: true,
  });

  // Pooled photon wavefront pulse beads & lens-refraction spark meshes (zero per-frame geometry allocation)
  const wavefrontGroup = new Group();
  wavefrontGroup.name = 'OpticalRay_WavefrontPulses';
  raysGroup.add(wavefrontGroup);
  const pulseGeo = new SphereGeometry(0.26, 12, 10);
  const pulseHaloGeo = new SphereGeometry(0.56, 12, 10);
  const pulsePool: Array<{ core: Mesh; halo: Mesh }> = [];
  let activePulseCount = 0;
  const resetWavefrontPulses = () => {
    activePulseCount = 0;
    for (const item of pulsePool) {
      item.core.visible = false;
      item.halo.visible = false;
    }
  };
  const emitWavefrontPulse = (pos: Vector3, colorHex: number, scale = 1.0, opacity = 0.92) => {
    let slot = pulsePool[activePulseCount];
    if (!slot) {
      const core = new Mesh(
        pulseGeo,
        new MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.95, depthWrite: false, toneMapped: false }),
      );
      const halo = new Mesh(
        pulseHaloGeo,
        new MeshBasicMaterial({
          color: colorHex,
          transparent: true,
          opacity: 0.55,
          blending: AdditiveBlending,
          depthWrite: false,
          toneMapped: false,
        }),
      );
      core.renderOrder = 14;
      halo.renderOrder = 13;
      wavefrontGroup.add(halo, core);
      slot = { core, halo };
      pulsePool.push(slot);
    }
    activePulseCount += 1;
    slot.core.position.copy(pos);
    slot.core.scale.setScalar(scale);
    (slot.core.material as MeshBasicMaterial).opacity = Math.min(1, opacity);
    slot.core.visible = true;
    slot.halo.position.copy(pos);
    slot.halo.scale.setScalar(scale * 1.15);
    const haloMat = slot.halo.material as MeshBasicMaterial;
    haloMat.color.setHex(colorHex);
    haloMat.opacity = Math.min(0.65, opacity * 0.58);
    slot.halo.visible = true;
  };

  const clearRaysKeepingWavefront = () => {
    wavefrontGroup.removeFromParent();
    raysBatch.clear();
    resetWavefrontPulses();
    raysGroup.add(wavefrontGroup);
  };

  const clearConeGroup = () => {
    for (const child of coneGroup.children) {
      child.traverse((node) => {
        const mesh = node as Mesh;
        if (mesh.geometry) {
          mesh.geometry.dispose();
        }
      });
    }
    coneGroup.clear();
  };

  const addRayTube = (a: Vector3, b: Vector3, colorHex: number, radius = 0.135) =>
    raysBatch.addTube(a, b, colorHex, radius);

  const addDashedLine = (a: Vector3, b: Vector3, colorHex: number) =>
    raysBatch.addDashed(a, b, colorHex, { dashSize: 1.0, gapSize: 0.6, opacity: 0.86 });

  /** Stops any downward ray/guide cleanly on top of the opaque chrome optical bench rail (y = BENCH_TOP_CLIP_Y). */
  const clipEndAboveBench = (start: Vector3, end: Vector3): Vector3 => {
    if (end.y < BENCH_TOP_CLIP_Y && start.y > BENCH_TOP_CLIP_Y) {
      const t = (BENCH_TOP_CLIP_Y - start.y) / (end.y - start.y);
      if (t > 0 && t < 1) {
        return new Vector3(start.x + t * (end.x - start.x), BENCH_TOP_CLIP_Y, start.z + t * (end.z - start.z));
      }
    }
    return end;
  };

  const updatePrincipalRays = (
    rays: readonly OcclusionClippedRay[],
    screenXCm: number,
    _isFrosted: boolean,
    visible: boolean,
    screenOffsetYCm = 0,
    reverseRays = false,
    lensOffsetYCm = 0,
    lensRadiusCm = DEFAULT_LENS_RADIUS_CM,
    animProgress = 1,
    imageDistanceCm: number | null = null,
  ) => {
    clearRaysKeepingWavefront();
    raysGroup.visible = visible;
    if (!visible) return;

    const p = Math.max(0, Math.min(1, animProgress));
    const isAnim = p < 0.999;
    // Smooth optical-path easing across incident -> refracted -> virtual extension (no abrupt kink at p = 0.42)
    const smoothstep = (e0: number, e1: number, x: number) => {
      const t = Math.max(0, Math.min(1, (x - e0) / Math.max(1e-5, e1 - e0)));
      return t * t * (3 - 2 * t);
    };
    const pIn = isAnim ? smoothstep(0.0, 0.44, p) : 1;
    const pOut = isAnim ? smoothstep(0.40, 0.88, p) : 1;
    const pExt = isAnim ? smoothstep(0.68, 1.0, p) : 1;
    const arrowScaleForLen = (len: number) => smoothstep(0.65, 2.35, len);

    const STAGGER_T_IN: Record<PrincipalRay3D['kind'], number> = {
      parallel: 0.36,
      center: 0.50,
      focal: 0.64,
      edge: 0.44,
    };
    const STAGGER_T_OUT: Record<PrincipalRay3D['kind'], number> = {
      parallel: 0.34,
      center: 0.48,
      focal: 0.62,
      edge: 0.42,
    };

    const clipByX = (start: Vector3, end: Vector3, targetX: number): Vector3 => {
      const span = end.x - start.x;
      if (Math.abs(span) < 1e-6) return end;
      if (span > 0 && targetX < end.x) {
        const t = Math.max(0, Math.min(1, (targetX - start.x) / span));
        return start.clone().lerp(end, t);
      }
      if (span < 0 && targetX > end.x) {
        const t = Math.max(0, Math.min(1, (targetX - start.x) / span));
        return start.clone().lerp(end, t);
      }
      return end;
    };

    // Synchronize refracted X-coordinate progression across all rays so they meet at the conjugate image point simultaneously
    let maxOutX = 0;
    let minExtX = 0;
    if (isAnim) {
      for (const ray of rays) {
        if (ray.refracted) {
          maxOutX = Math.max(maxOutX, Math.min(screenXCm, ray.refracted[1].x));
        }
        if (ray.virtualExtension) {
          minExtX = Math.min(minExtX, ray.virtualExtension[1].x);
        }
      }
    }
    const curMaxOutX = pOut * maxOutX;
    const curMinExtX = pExt * minExtX;

    let maxVirtualY = lensOffsetYCm + lensRadiusCm;
    let minVirtualY = lensOffsetYCm - lensRadiusCm;
    let hasTopVirtual = false;
    let hasBottomVirtual = false;

    for (const ray of rays) {
      const hex = RAY_COLORS[ray.kind];
      const tIn = STAGGER_T_IN[ray.kind];
      const tOut = STAGGER_T_OUT[ray.kind];
      const p0 = new Vector3(ray.incident[0].x, ray.incident[0].y, ray.incident[0].z);
      const pHit = new Vector3(ray.incident[1].x, ray.incident[1].y, ray.incident[1].z);

      if (ray.refracted === null) {
        const pStop = isAnim ? p0.clone().lerp(pHit, pIn) : pHit;
        const segLen = p0.distanceTo(pStop);
        if (segLen > 0.05) {
          addRayTube(p0, pStop, hex, 0.11);
          const aScale = arrowScaleForLen(segLen);
          if (aScale > 0.05) {
            if (reverseRays) {
              raysBatch.addArrowCone(pStop, p0, hex, { t: 1 - tIn, radius: 0.40 * aScale, length: 1.12 * aScale });
            } else {
              raysBatch.addArrowCone(p0, pStop, hex, { t: tIn, radius: 0.40 * aScale, length: 1.12 * aScale });
            }
          }
          if (isAnim && pIn > 0.02 && pIn < 0.99) {
            emitWavefrontPulse(pStop, hex, 0.96, 0.94);
          }
        }
        continue;
      }

      const pEndRaw = new Vector3(ray.refracted[1].x, ray.refracted[1].y, ray.refracted[1].z);

      let pEnd = pEndRaw;
      if (pEndRaw.x > screenXCm && pEndRaw.x > pHit.x + 1e-5) {
        const t = (screenXCm - pHit.x) / (pEndRaw.x - pHit.x);
        const yAtScreen = pHit.y + t * (pEndRaw.y - pHit.y);
        if (Math.abs(yAtScreen - screenOffsetYCm) <= SCREEN_SIZE_CM * 0.52) {
          pEnd = new Vector3(screenXCm, yAtScreen, 0);
        }
      }
      pEnd = clipEndAboveBench(pHit, pEnd);
      const isRevAnim = isAnim && reverseRays;
      if (isAnim && !reverseRays) {
        pEnd = clipByX(pHit, pEnd, curMaxOutX);
      }
      // Place refracted ray arrows strictly between the lens (x = pHit.x) and the real image (x = imageDistanceCm)
      const imgSpanFrac =
        imageDistanceCm !== null && imageDistanceCm > 1.2 && pEnd.x > pHit.x + 1e-5
          ? Math.max(0.08, Math.min(1, imageDistanceCm / (pEnd.x - pHit.x)))
          : 1;
      const arrowTOut = tOut * imgSpanFrac;

      if (ray.isVirtualApertureRay) {
        // Virtual construction ray on extended lens plane: draw both forward legs dashed WITH directional arrows
        // (backward virtual extensions remain plain dashed lines without arrows).
        const pHitClipped = clipEndAboveBench(p0, pHit);
        if (isRevAnim) {
          const pRevHit = pEnd.clone().lerp(pHit, pIn);
          if (pHit.y >= BENCH_TOP_CLIP_Y && pEnd.distanceTo(pRevHit) > 0.05) {
            addDashedLine(pEnd, pRevHit, hex);
            if (pEnd.distanceTo(pRevHit) > 1.2) {
              raysBatch.addArrowCone(pEnd, pRevHit, hex, { t: 1 - arrowTOut, radius: 0.40, length: 1.12 });
            }
          }
          if (pOut > 0) {
            const pRevObj = pHitClipped.clone().lerp(p0, pOut);
            if (pHitClipped.distanceTo(pRevObj) > 0.05) {
              addDashedLine(pHitClipped, pRevObj, hex);
              if (pHitClipped.distanceTo(pRevObj) > 1.2) {
                raysBatch.addArrowCone(pHitClipped, pRevObj, hex, { t: 1 - tIn, radius: 0.40, length: 1.12 });
              }
            }
          }
        } else {
          const pHitDraw = isAnim ? p0.clone().lerp(pHitClipped, pIn) : pHitClipped;
          if (p0.distanceTo(pHitDraw) > 0.05) {
            addDashedLine(p0, pHitDraw, hex);
            if (p0.distanceTo(pHitDraw) > 1.2) {
              if (reverseRays) {
                raysBatch.addArrowCone(pHitDraw, p0, hex, { t: 1 - tIn, radius: 0.40, length: 1.12 });
              } else {
                raysBatch.addArrowCone(p0, pHitDraw, hex, { t: tIn, radius: 0.40, length: 1.12 });
              }
            }
          }
          if (pOut > 0 && pHit.y >= BENCH_TOP_CLIP_Y && pHit.distanceTo(pEnd) > 0.05) {
            addDashedLine(pHit, pEnd, hex);
            if (pHit.distanceTo(pEnd) > 1.2) {
              if (reverseRays) {
                raysBatch.addArrowCone(pEnd, pHit, hex, { t: 1 - arrowTOut, radius: 0.40, length: 1.12 });
              } else {
                raysBatch.addArrowCone(pHit, pEnd, hex, { t: arrowTOut, radius: 0.40, length: 1.12 });
              }
            }
          }
        }
        if (pHit.y > lensOffsetYCm + lensRadiusCm) {
          hasTopVirtual = true;
          maxVirtualY = Math.max(maxVirtualY, pHit.y);
        } else if (pHit.y < lensOffsetYCm - lensRadiusCm) {
          hasBottomVirtual = true;
          minVirtualY = Math.min(minVirtualY, pHit.y);
        }
      } else if (isRevAnim) {
        const pRevHit = pEnd.clone().lerp(pHit, pIn);
        if (pEnd.distanceTo(pRevHit) > 0.05) {
          addRayTube(pEnd, pRevHit, hex, 0.11);
          if (pEnd.distanceTo(pRevHit) > 1.2) {
            raysBatch.addArrowCone(pEnd, pRevHit, hex, { t: 1 - arrowTOut, radius: 0.40, length: 1.12 });
          }
          if (pIn > 0.02 && pIn < 0.99) {
            emitWavefrontPulse(pRevHit, hex, 1.0, 0.96);
          }
        }
        if (p >= 0.36 && p <= 0.58) {
          const sparkEnv = Math.sin(((p - 0.36) / 0.22) * Math.PI);
          emitWavefrontPulse(pHit, 0xe0f2fe, 0.72 + 0.55 * sparkEnv, 0.85 * sparkEnv);
        }
        if (pOut > 0) {
          const pRevObj = pHit.clone().lerp(p0, pOut);
          if (pHit.distanceTo(pRevObj) > 0.05) {
            addRayTube(pHit, pRevObj, hex, 0.11);
            if (pHit.distanceTo(pRevObj) > 1.2) {
              raysBatch.addArrowCone(pHit, pRevObj, hex, { t: 1 - tIn, radius: 0.40, length: 1.12 });
            }
            if (pOut > 0.02 && pOut < 0.99) {
              emitWavefrontPulse(pRevObj, hex, 1.05, 0.96);
            }
          }
        }
      } else {
        const pHitDraw = isAnim ? p0.clone().lerp(pHit, pIn) : pHit;
        if (p0.distanceTo(pHitDraw) > 0.05) {
          addRayTube(p0, pHitDraw, hex, 0.11);
          if (p0.distanceTo(pHitDraw) > 1.2) {
            if (reverseRays) {
              raysBatch.addArrowCone(pHitDraw, p0, hex, { t: 1 - tIn, radius: 0.40, length: 1.12 });
            } else {
              raysBatch.addArrowCone(p0, pHitDraw, hex, { t: tIn, radius: 0.40, length: 1.12 });
            }
          }
          if (isAnim && pIn > 0.02 && pIn < 0.99) {
            emitWavefrontPulse(pHitDraw, hex, 1.0, 0.96);
          }
        }
        if (isAnim && p >= 0.36 && p <= 0.58) {
          const sparkEnv = Math.sin(((p - 0.36) / 0.22) * Math.PI);
          emitWavefrontPulse(pHit, 0xe0f2fe, 0.72 + 0.55 * sparkEnv, 0.85 * sparkEnv);
        }
        if (pOut > 0 && pHit.distanceTo(pEnd) > 0.05) {
          addRayTube(pHit, pEnd, hex, 0.11);
          if (pHit.distanceTo(pEnd) > 1.2) {
            if (reverseRays) {
              raysBatch.addArrowCone(pEnd, pHit, hex, { t: 1 - arrowTOut, radius: 0.40, length: 1.12 });
            } else {
              raysBatch.addArrowCone(pHit, pEnd, hex, { t: arrowTOut, radius: 0.40, length: 1.12 });
            }
          }
          if (isAnim && pOut > 0.02 && pOut < 0.99) {
            emitWavefrontPulse(pEnd, hex, 1.05, 0.96);
          }
        }
      }

      if (ray.virtualExtension && pExt > 0) {
        const v0 = new Vector3(ray.virtualExtension[0].x, ray.virtualExtension[0].y, 0);
        let v1 = clipEndAboveBench(v0, new Vector3(ray.virtualExtension[1].x, ray.virtualExtension[1].y, 0));
        if (isAnim) v1 = clipByX(v0, v1, curMinExtX);
        if (v0.distanceTo(v1) > 0.05) {
          addDashedLine(v0, v1, hex);
        }
      }
      if (ray.focalGuideExtension && (!isAnim || pIn > 0.1)) {
        const g0 = new Vector3(ray.focalGuideExtension[0].x, ray.focalGuideExtension[0].y, 0);
        const g1 = clipEndAboveBench(g0, new Vector3(ray.focalGuideExtension[1].x, ray.focalGuideExtension[1].y, 0));
        addDashedLine(g0, g1, hex);
      }
    }

    // Draw dashed virtual convex-lens extension along x = 0 whenever a construction ray hits outside the rim
    const VIRTUAL_LENS_EXT_HEX = 0x93c5fd;
    if (hasTopVirtual) {
      const topStart = new Vector3(0, lensOffsetYCm + lensRadiusCm, 0);
      const topEnd = new Vector3(0, maxVirtualY + 0.8, 0);
      addDashedLine(topStart, topEnd, VIRTUAL_LENS_EXT_HEX);
    }
    if (hasBottomVirtual) {
      const botStart = new Vector3(0, lensOffsetYCm - lensRadiusCm, 0);
      const botEnd = new Vector3(0, Math.max(BENCH_TOP_CLIP_Y, minVirtualY - 0.8), 0);
      if (botEnd.y < botStart.y - 0.1) {
        addDashedLine(botStart, botEnd, VIRTUAL_LENS_EXT_HEX);
      }
    }
  };

  const updatePointSourceRays = (params: {
    rays: readonly PointSourceFanRay3D[];
    objectDistanceCm: number;
    sourceYCm: number;
    focalLengthCm: number;
    lensOffsetYCm: number;
    screenXCm: number;
    screenOffsetYCm: number;
    occluderMode: number;
    occluderXCm: number;
    occluderOffsetYCm: number;
    occluderCardSizeCm?: number;
    visible: boolean;
    reverseRays?: boolean;
    animProgress?: number;
    showVirtualExtensions?: boolean;
  }) => {
    clearRaysKeepingWavefront();
    raysGroup.visible = params.visible;
    if (!params.visible) return;

    const {
      rays,
      objectDistanceCm: u,
      sourceYCm,
      focalLengthCm: f,
      lensOffsetYCm,
      screenXCm,
      screenOffsetYCm,
      occluderMode,
      occluderXCm,
      occluderOffsetYCm,
      occluderCardSizeCm = HALF_CARD_HEIGHT_CM,
      reverseRays = false,
      animProgress = 1,
      showVirtualExtensions = false,
    } = params;

    const p = Math.max(0, Math.min(1, animProgress));
    const isAnim = p < 0.999;
    const pIn = isAnim ? Math.min(1, p / 0.45) : 1;
    const pOut = isAnim ? Math.max(0, Math.min(1, (p - 0.45) / 0.55)) : 1;

    const hitsOcc = (yAtOcc: number) =>
      isRayBlockedAtOccluder(yAtOcc, occluderMode, occluderOffsetYCm, lensOffsetYCm, occluderCardSizeCm);

    const isAttachedHalfCard = occluderMode === 1 && Math.abs(occluderXCm) <= 0.05;
    const occOnLeftOrLens =
      occluderMode !== 0 &&
      (isAttachedHalfCard || (occluderXCm > -u + 0.05 && occluderXCm <= 0.01));
    const occOnRight =
      occluderMode !== 0 && !isAttachedHalfCard && occluderXCm > 0.01 && occluderXCm < screenXCm - 0.05;
    const visualStopX = resolveIncidentOccluderVisualXCm(
      occluderMode,
      occluderXCm,
      DEFAULT_LENS_RADIUS_CM,
      f,
      -u + 0.05,
    );
    const realV = u > f + 1e-4 ? (u * f) / (u - f) : Number.POSITIVE_INFINITY;
    let convergingCount = 0;

    for (const ray of rays) {
      const absFrac = Math.abs(ray.apertureFrac);
      const hex = absFrac < 1e-3 ? 0xfbbf24 : absFrac >= 0.75 ? 0xff3b30 : 0xff8a2b;
      const p0 = new Vector3(ray.incident[0].x, ray.incident[0].y, ray.incident[0].z);
      const pHit = new Vector3(ray.incident[1].x, ray.incident[1].y, ray.incident[1].z);

      if (occOnLeftOrLens) {
        const span = Math.max(1e-5, pHit.x - p0.x);
        // Attached half-card judges optical blockage strictly at x = 0 (matches principalRayOcclusion & screen shader),
        // pulling only genuinely blocked rays forward to visualStopX for zero glass-card penetration.
        const blocked = isAttachedHalfCard
          ? hitsOcc(pHit.y)
          : (() => {
              const testX = occluderMode === 1 ? visualStopX : occluderXCm;
              const tOcc = Math.max(0, Math.min(1, (testX - p0.x) / span));
              return hitsOcc(p0.y + tOcc * (pHit.y - p0.y));
            })();
        if (blocked) {
          const stopX = occluderMode === 1 ? visualStopX : occluderXCm;
          const tStop = Math.max(0, Math.min(1, (stopX - p0.x) / span));
          const yStop = p0.y + tStop * (pHit.y - p0.y);
          const pStopFull = new Vector3(stopX, yStop, 0);
          const pStop = isAnim ? p0.clone().lerp(pStopFull, pIn) : pStopFull;
          if (p0.distanceTo(pStop) > 0.05) {
            addRayTube(p0, pStop, hex, 0.125);
            if (p0.distanceTo(pStop) > 1.4) {
              if (reverseRays) {
                raysBatch.addArrowCone(pStop, p0, hex, { t: 0.48, radius: 0.34, length: 0.90 });
              } else {
                raysBatch.addArrowCone(p0, pStop, hex, { t: 0.52, radius: 0.30, length: 0.84 });
              }
            }
          }
          continue;
        }
      }

      let pEnd = new Vector3(ray.refracted[1].x, ray.refracted[1].y, ray.refracted[1].z);
      if (pEnd.x > screenXCm && pEnd.x > pHit.x + 1e-5) {
        const t = (screenXCm - pHit.x) / (pEnd.x - pHit.x);
        const yAtScreen = pHit.y + t * (pEnd.y - pHit.y);
        if (Math.abs(yAtScreen - screenOffsetYCm) <= SCREEN_SIZE_CM * 0.52) {
          pEnd = new Vector3(screenXCm, yAtScreen, 0);
        }
      }

      let blockedBeforeFocus = false;
      if (occOnRight && pEnd.x > occluderXCm) {
        const tOcc = (occluderXCm - pHit.x) / Math.max(1e-5, pEnd.x - pHit.x);
        const yAtOcc = pHit.y + tOcc * (pEnd.y - pHit.y);
        if (hitsOcc(yAtOcc)) {
          pEnd = new Vector3(occluderXCm, yAtOcc, 0);
          if (occluderXCm < realV - 0.05) {
            blockedBeforeFocus = true;
          }
        }
      }
      if (!blockedBeforeFocus) {
        convergingCount++;
      }

      if (pEnd.y < BENCH_TOP_CLIP_Y && pHit.y > BENCH_TOP_CLIP_Y) {
        const tFloor = (BENCH_TOP_CLIP_Y - pHit.y) / (pEnd.y - pHit.y);
        if (tFloor > 0 && tFloor < 1) {
          pEnd = new Vector3(pHit.x + tFloor * (pEnd.x - pHit.x), BENCH_TOP_CLIP_Y, 0);
        }
      }

      if (isAnim && reverseRays) {
        const pRevHit = pEnd.clone().lerp(pHit, pIn);
        if (pEnd.distanceTo(pRevHit) > 0.05) {
          addRayTube(pEnd, pRevHit, hex, 0.125);
          if (pEnd.distanceTo(pRevHit) > 1.6) {
            raysBatch.addArrowCone(pEnd, pRevHit, hex, { t: 0.55, radius: 0.34, length: 0.90 });
          }
        }
        if (pOut > 0) {
          const pRevObj = pHit.clone().lerp(p0, pOut);
          if (pHit.distanceTo(pRevObj) > 0.05) {
            addRayTube(pHit, pRevObj, hex, 0.125);
            if (pHit.distanceTo(pRevObj) > 1.4) {
              raysBatch.addArrowCone(pHit, pRevObj, hex, { t: 0.48, radius: 0.34, length: 0.90 });
            }
          }
        }
      } else {
        const pHitDraw = isAnim ? p0.clone().lerp(pHit, pIn) : pHit;
        if (p0.distanceTo(pHitDraw) > 0.05) {
          addRayTube(p0, pHitDraw, hex, 0.125);
          if (p0.distanceTo(pHitDraw) > 1.4) {
            if (reverseRays) {
              raysBatch.addArrowCone(pHitDraw, p0, hex, { t: 0.48, radius: 0.34, length: 0.90 });
            } else {
              raysBatch.addArrowCone(p0, pHitDraw, hex, { t: 0.52, radius: 0.30, length: 0.84 });
            }
          }
        }

        if (pOut > 0) {
          const pEndDraw = isAnim ? pHit.clone().lerp(pEnd, pOut) : pEnd;
          if (pHit.distanceTo(pEndDraw) > 0.05) {
            addRayTube(pHit, pEndDraw, hex, 0.125);
            if (pHit.distanceTo(pEndDraw) > 1.6) {
              const fanImgFrac =
                Number.isFinite(realV) && realV > 1.2 && pEndDraw.x > pHit.x + 1e-5
                  ? Math.max(0.08, Math.min(1, realV / (pEndDraw.x - pHit.x)))
                  : 1;
              const fanTOut = 0.45 * fanImgFrac;
              if (reverseRays) {
                raysBatch.addArrowCone(pEndDraw, pHit, hex, { t: 1 - fanTOut, radius: 0.34, length: 0.90 });
              } else {
                raysBatch.addArrowCone(pHit, pEndDraw, hex, { t: fanTOut, radius: 0.30, length: 0.84 });
              }
            }
          }
        }
      }

      if (showVirtualExtensions && u < f - 1e-4 && pOut > 0) {
        const virtualX = Math.max(BENCH_MIN_X_CM, (u * f) / (u - f));
        const vEndRaw = new Vector3(virtualX, pHit.y + ray.slopeOut * virtualX, 0);
        const vEnd = clipEndAboveBench(pHit, vEndRaw);
        if (pHit.distanceTo(vEnd) > 0.05) {
          addDashedLine(pHit, vEnd, hex);
        }
      }

      if (ray.unrefractedForwardGuide) {
        const g0 = new Vector3(ray.unrefractedForwardGuide[0].x, ray.unrefractedForwardGuide[0].y, 0);
        const g1Raw = new Vector3(ray.unrefractedForwardGuide[1].x, ray.unrefractedForwardGuide[1].y, 0);
        let gEnd =
          g1Raw.x > screenXCm && g1Raw.x > g0.x + 1e-5
            ? new Vector3(
                screenXCm,
                g0.y + ((screenXCm - g0.x) / (g1Raw.x - g0.x)) * (g1Raw.y - g0.y),
                0,
              )
            : g1Raw;
        if (gEnd.y < BENCH_TOP_CLIP_Y && g0.y > BENCH_TOP_CLIP_Y) {
          const tFloor = (BENCH_TOP_CLIP_Y - g0.y) / (gEnd.y - g0.y);
          if (tFloor > 0 && tFloor < 1) {
            gEnd = new Vector3(g0.x + tFloor * (gEnd.x - g0.x), BENCH_TOP_CLIP_Y, 0);
          }
        }
        raysBatch.addDashed(g0, gEnd, 0x38bdf8, { dashSize: 0.95, gapSize: 0.55, opacity: 0.92 });
      }
    }

    // Highlight real convergence point when u > f, rays have reached v, and the image point stays above the bench rail
    if (convergingCount >= 2 && u > f + 1e-4 && (!isAnim || pOut >= 0.98)) {
      const v = realV;
      if (v > 0.5 && v <= screenXCm + 0.1) {
        const yImg = lensOffsetYCm + (-v / u) * (sourceYCm - lensOffsetYCm);
        if (yImg >= BENCH_TOP_CLIP_Y) {
          const convDot = new Mesh(
            new SphereGeometry(0.24, 16, 16),
            new MeshBasicMaterial({ color: 0xfff3b0, toneMapped: false }),
          );
          convDot.position.set(v, yImg, 0);
          raysGroup.add(convDot);
        }
      }
    }
  };

  const updateExtendedDiskBoundaryRays = (params: {
    objectDistanceCm: number;
    sourceYCm: number;
    sourceRadiusCm: number;
    lensRadiusCm: number;
    lensOffsetYCm: number;
    focalLengthCm: number;
    screenXCm: number;
    occluderMode: number;
    occluderXCm: number;
    occluderOffsetYCm: number;
    occluderCardSizeCm?: number;
    visible: boolean;
    reverseRays?: boolean;
  }) => {
    clearRaysKeepingWavefront();
    raysGroup.visible = params.visible;
    if (!params.visible) return;

    const {
      objectDistanceCm,
      sourceYCm,
      sourceRadiusCm,
      lensRadiusCm,
      lensOffsetYCm,
      focalLengthCm,
      screenXCm,
      occluderMode,
      occluderXCm,
      occluderOffsetYCm,
      occluderCardSizeCm = HALF_CARD_HEIGHT_CM,
      reverseRays = false,
    } = params;

    const safeU = Math.max(0.1, objectDistanceCm);
    const safeF = Math.max(0.1, focalLengthCm);
    const rCone = lensRadiusCm * 0.9;
    const ySrcTop = sourceYCm + sourceRadiusCm;
    const ySrcBot = sourceYCm - sourceRadiusCm;
    const yLensTop = lensOffsetYCm + rCone;
    const yLensBot = lensOffsetYCm - rCone;

    const hitsOcc = (yAtOcc: number) =>
      isRayBlockedAtOccluder(yAtOcc, occluderMode, occluderOffsetYCm, lensOffsetYCm, occluderCardSizeCm);

    const isAttachedHalfCard = occluderMode === 1 && Math.abs(occluderXCm) <= 0.05;
    const occOnLeftOrLens =
      occluderMode !== 0 &&
      (isAttachedHalfCard || (occluderXCm > -safeU + 0.05 && occluderXCm <= 0.01));
    const occOnRight =
      occluderMode !== 0 && !isAttachedHalfCard && occluderXCm > 0.01 && occluderXCm < screenXCm - 0.05;
    const visualStopX = resolveIncidentOccluderVisualXCm(
      occluderMode,
      occluderXCm,
      lensRadiusCm,
      safeF,
      -safeU + 0.05,
    );

    const pairs: Array<{ yS: number; yL: number; hex: number }> = [
      { yS: ySrcTop, yL: yLensTop, hex: 0xffe600 },
      { yS: ySrcTop, yL: yLensBot, hex: 0xffe600 },
      { yS: ySrcBot, yL: yLensTop, hex: 0x00e5ff },
      { yS: ySrcBot, yL: yLensBot, hex: 0x00e5ff },
    ];

    for (const { yS, yL, hex } of pairs) {
      const p0 = new Vector3(-safeU, yS, 0);
      const pHit = new Vector3(0, yL, 0);

      if (occOnLeftOrLens) {
        const span = Math.max(1e-5, pHit.x - p0.x);
        const blocked = isAttachedHalfCard
          ? hitsOcc(pHit.y)
          : (() => {
              const testX = occluderMode === 1 ? visualStopX : occluderXCm;
              const tOcc = Math.max(0, Math.min(1, (testX - p0.x) / span));
              return hitsOcc(p0.y + tOcc * (pHit.y - p0.y));
            })();
        if (blocked) {
          const stopX = occluderMode === 1 ? visualStopX : occluderXCm;
          const tStop = Math.max(0, Math.min(1, (stopX - p0.x) / span));
          const yStop = p0.y + tStop * (pHit.y - p0.y);
          const pStop = new Vector3(stopX, yStop, 0);
          addRayTube(p0, pStop, hex, 0.12);
          if (p0.distanceTo(pStop) > 2.2) {
            raysBatch.addArrowCone(reverseRays ? pStop : p0, reverseRays ? p0 : pStop, hex, {
              t: 0.52,
              radius: 0.30,
              length: 0.84,
            });
          }
          continue;
        }
      }

      addRayTube(p0, pHit, hex, 0.12);
      raysBatch.addArrowCone(reverseRays ? pHit : p0, reverseRays ? p0 : pHit, hex, {
        t: 0.52,
        radius: 0.30,
        length: 0.84,
      });

      const mOut = (yL - yS) / safeU - (yL - lensOffsetYCm) / safeF;
      let endX = screenXCm;
      if (occOnRight) {
        const yAtOcc = yL + mOut * occluderXCm;
        if (hitsOcc(yAtOcc)) {
          endX = occluderXCm;
        }
      }
      const pEnd = clipEndAboveBench(pHit, new Vector3(endX, yL + mOut * endX, 0));
      addRayTube(pHit, pEnd, hex, 0.12);
      if (pHit.distanceTo(pEnd) > 2.5) {
        raysBatch.addArrowCone(reverseRays ? pEnd : pHit, reverseRays ? pHit : pEnd, hex, {
          t: 0.48,
          radius: 0.30,
          length: 0.84,
        });
      }
    }
  };

  const updateOccluderEdgeRays = (params: {
    objectDistanceCm: number;
    srcMinYCm: number;
    srcMaxYCm: number;
    occluderXCm: number;
    edgeYCm: number;
    lensRadiusCm: number;
    lensOffsetYCm: number;
    focalLengthCm: number;
    screenXCm: number;
    maxRays: number;
    visible: boolean;
  }) => {
    clearRaysKeepingWavefront();
    raysGroup.visible = params.visible;
    if (!params.visible) return;

    const {
      objectDistanceCm: uSrc,
      srcMinYCm,
      srcMaxYCm,
      occluderXCm: xOcc,
      edgeYCm: yB,
      lensRadiusCm,
      lensOffsetYCm,
      focalLengthCm: f,
      screenXCm,
      maxRays,
    } = params;

    const safeF = Math.max(0.1, f);
    const dxToSrc = -uSrc - xOcc;
    const dxToLens = 0 - xOcc;
    if (dxToSrc >= -0.05 || dxToLens <= 0.05) return;

    const rEff = lensRadiusCm * 0.92;
    const evalSlopeRange = (candY: number) => {
      const mSrcMin = (srcMaxYCm - candY) / dxToSrc;
      const mSrcMax = (srcMinYCm - candY) / dxToSrc;
      const mLensMin = (lensOffsetYCm - rEff - candY) / dxToLens;
      const mLensMax = (lensOffsetYCm + rEff - candY) / dxToLens;
      const lo = Math.max(mSrcMin, mLensMin);
      const hi = Math.min(mSrcMax, mLensMax);
      return { lo, hi, span: hi - lo };
    };

    // Prefer the top aperture edge yB (ONE_OCCLUDER_SPEC.stemTopYCm); if the source sits lower/higher
    // so that no ray can pass through yB, continuously clamp activeYB toward the aperture center
    // (never jump discontinuously across the aperture).
    const stemTop = ONE_OCCLUDER_SPEC.stemTopYCm;
    const holeCenterY = yB - stemTop;
    let activeYB = yB;
    let range = evalSlopeRange(yB);
    if (range.span <= 1e-4) {
      const yLoCand = holeCenterY - stemTop;
      const yHiCand = yB;
      const steps = 40;
      let bestY = yB;
      let bestSpan = range.span;
      // Search from yB continuously toward holeCenterY - stemTop, stopping at the closest valid point
      for (let i = 1; i <= steps; i++) {
        const cand = yHiCand + (i / steps) * (yLoCand - yHiCand);
        const next = evalSlopeRange(cand);
        if (next.span > 1e-4) {
          bestY = cand;
          range = next;
          break;
        }
        if (next.span > bestSpan) {
          bestY = cand;
          bestSpan = next.span;
          range = next;
        }
      }
      activeYB = bestY;
    }
    const { lo: mMin, hi: mMax } = range;
    if (mMax <= mMin + 1e-4) return;

    // Uniform orange color for all grazing-edge rays from equivalent point B (prevents color flickering)
    const EDGE_RAY_HEX = 0xf97316;
    const clampSlope = (m: number) => Math.max(mMin, Math.min(mMax, m));
    const span = mMax - mMin;
    const minSep = Math.min(0.025, span * 0.22);

    // Continuous slope selection (C0 smooth, zero sudden jumps when dragging source/occluder):
    //   Ray 1: parallel-to-axis ray (m = 0), smoothly clamped to [mMin, mMax] at boundary
    //   Ray 2: optical-center ray, smoothly clamped; smoothly pushed apart only if nearly coincident with Ray 1
    //   Ray 3 (when 3-ray mode): focal ray when well-conditioned, otherwise opposite boundary / midpoint
    const mParallel = clampSlope(0);
    let mCenter = clampSlope((lensOffsetYCm - activeYB) / dxToLens);
    if (Math.abs(mCenter - mParallel) < minSep) {
      const roomUp = mMax - mParallel;
      const roomDown = mParallel - mMin;
      mCenter = roomUp >= roomDown
        ? Math.min(mMax, mParallel + minSep)
        : Math.max(mMin, mParallel - minSep);
    }

    const slopes: number[] = [mParallel, mCenter];
    const targetCount = Math.min(3, Math.max(2, maxRays));
    if (targetCount >= 3 && span > minSep * 1.5) {
      // Strictly C0-continuous third ray (symmetric fan continuation of mParallel -> mCenter),
      // eliminating all threshold/pole jumps across x = -f or aperture boundaries.
      const mThird = clampSlope(2 * mCenter - mParallel);
      slopes.push(mThird);
    }
    const chosen = slopes.map((m) => ({ m, hex: EDGE_RAY_HEX }));

    const edgeDot = new Mesh(
      new SphereGeometry(0.22, 14, 14),
      new MeshBasicMaterial({ color: 0xfacc15 }),
    );
    edgeDot.position.set(xOcc, activeYB, 0);
    raysGroup.add(edgeDot);

    const conj = solveSilhouetteConjugate({
      sourceKind: 'uniform-disk',
      collimatedParallel: false,
      focalLengthCm: safeF,
      objectDistanceCm: uSrc,
      lensXCm: 0,
      lensOffsetYCm,
      occluderMode: 2,
      occluderXCm: xOcc,
      occluderOffsetYCm: 0,
      occluderCardSizeCm: DEFAULT_OCCLUDER_CARD_SIZE_CM,
    });
    const virtualOccX =
      conj !== null && conj.kind === 'virtual' ? Math.max(BENCH_MIN_X_CM, conj.vOccCm) : null;

    for (const { m, hex } of chosen.slice(0, targetCount)) {
      const ySrc = activeYB + m * dxToSrc;
      const yLens = activeYB + m * dxToLens;
      const mOut = m - (yLens - lensOffsetYCm) / safeF;
      const pSrc = new Vector3(-uSrc, ySrc, 0);
      const pEdge = new Vector3(xOcc, activeYB, 0);
      const pLens = new Vector3(0, yLens, 0);
      const yAtScreen = yLens + mOut * screenXCm;
      const pScreen = clipEndAboveBench(pLens, new Vector3(screenXCm, yAtScreen, 0));

      addRayTube(pSrc, pEdge, hex, 0.045);
      if (pSrc.distanceTo(pEdge) > 2.2) {
        raysBatch.addArrowCone(pSrc, pEdge, hex, { t: 0.52, radius: 0.22, length: 0.64 });
      }
      addRayTube(pEdge, pLens, hex, 0.068);
      if (pEdge.distanceTo(pLens) > 2.0) {
        raysBatch.addArrowCone(pEdge, pLens, hex, { t: 0.52, radius: 0.27, length: 0.78 });
      }
      addRayTube(pLens, pScreen, hex, 0.068);
      if (pLens.distanceTo(pScreen) > 2.2) {
        raysBatch.addArrowCone(pLens, pScreen, hex, { t: 0.45, radius: 0.27, length: 0.78 });
      }

      // When u_occ < f (virtual silhouette), extend refracted rays backward to the virtual silhouette edge point
      if (virtualOccX !== null) {
        const yVirt = yLens + mOut * virtualOccX;
        const pVirt = clipEndAboveBench(pLens, new Vector3(virtualOccX, yVirt, 0));
        if (pLens.distanceTo(pVirt) > 0.2) {
          addDashedLine(pLens, pVirt, hex);
        }
      }
    }
  };

  const updateCollimatedRays = (
    _objectDistanceCm: number,
    lensRadiusCm: number,
    lensOffsetYCm: number,
    focalLengthCm: number,
    screenXCm: number,
    occluderMode: number,
    occluderXCm: number,
    occluderOffsetYCm: number,
    rayLevel: number,
    occluderCardSizeCm = HALF_CARD_HEIGHT_CM,
  ) => {
    clearRaysKeepingWavefront();
    const showLines = rayLevel === 1 || rayLevel === 2 || rayLevel === 4 || rayLevel === 5;
    raysGroup.visible = showLines;
    if (!showLines) return;

    const rMax = lensRadiusCm * 0.85;
    const xStart = BENCH_MIN_X_CM - 14;
    const screenFrontX = screenXCm - 0.08;
    let offsets: number[];
    if (occluderMode === 2) {
      // Symmetric, evenly structured collimated rays matching 二线(2) / 三线(3) / 五线(5):
      // ±2.50 cm sit symmetrically inside the 2.65 cm circular window and clear both top and bottom of the "1" stem.
      offsets =
        rayLevel === 1
          ? [-2.50, 2.50]
          : rayLevel === 2
            ? [-2.50, 0, 2.50]
            : [-3.6, -2.50, 0, 2.50, 3.6].filter((v) => Math.abs(v) <= rMax + 0.1);
    } else {
      offsets =
        rayLevel === 1
          ? [-rMax * 0.72, rMax * 0.72]
          : rayLevel === 2
            ? [-rMax * 0.78, 0, rMax * 0.78]
            : [-rMax, -rMax * 0.5, 0, rMax * 0.5, rMax];
    }
    const focusPt = new Vector3(focalLengthCm, lensOffsetYCm, 0);
    const rayHex = 0xfde047;

    const hitsOcc = (yAtOcc: number) => {
      if (occluderMode === 2) {
        const dy = Math.abs(yAtOcc - occluderOffsetYCm);
        // For symmetric non-central collimated rays inside the circular aperture, judge by the outer plate
        // so both upper and lower symmetric rays refract cleanly through F while the central y=0 ray still hits the "1" stem.
        if (dy > 0.5 && dy < ONE_OCCLUDER_SPEC.holeRadiusCm) {
          return false;
        }
      }
      return isRayBlockedAtOccluder(yAtOcc, occluderMode, occluderOffsetYCm, lensOffsetYCm, occluderCardSizeCm);
    };

    const safeF = Math.max(0.1, focalLengthCm);
    const visualStopX = resolveIncidentOccluderVisualXCm(
      occluderMode,
      occluderXCm,
      lensRadiusCm,
      safeF,
      xStart + 0.05,
    );
    let drawnRays = 0;
    const drawSingleCollimatedRay = (yIn: number) => {
      if (Math.abs(yIn - lensOffsetYCm) > lensRadiusCm * 0.94) return;
      drawnRays += 1;
      const p0 = new Vector3(xStart, yIn, 0);
      const pLens = new Vector3(0, yIn, 0);

      if (occluderMode !== 0 && occluderXCm <= 0.01 && occluderXCm > xStart + 0.01 && hitsOcc(yIn)) {
        const pStop = new Vector3(visualStopX, yIn, 0);
        addRayTube(p0, pStop, rayHex, 0.06);
        if (p0.distanceTo(pStop) > 2.2) {
          raysBatch.addArrowCone(p0, pStop, rayHex, { t: 0.65, radius: 0.28, length: 0.80 });
        }
        return;
      }

      addRayTube(p0, pLens, rayHex, 0.062);
      if (p0.distanceTo(pLens) > 2.2) {
        raysBatch.addArrowCone(p0, pLens, rayHex, { t: 0.65, radius: 0.28, length: 0.80 });
      }

      const slopeOut = (focusPt.y - yIn) / safeF;
      const yAtScreen = yIn + slopeOut * screenFrontX;

      if (occluderMode !== 0 && occluderXCm > 0.01 && occluderXCm < screenFrontX - 0.01) {
        const yAtOcc = yIn + slopeOut * occluderXCm;
        if (hitsOcc(yAtOcc)) {
          const pOccEnd = clipEndAboveBench(pLens, new Vector3(occluderXCm, yAtOcc, 0));
          addRayTube(pLens, pOccEnd, rayHex, 0.062);
          if (pLens.distanceTo(pOccEnd) > 2.5) {
            raysBatch.addArrowCone(pLens, pOccEnd, rayHex, { t: 0.48, radius: 0.28, length: 0.80 });
          }
          return;
        }
      }

      const pOutEnd = clipEndAboveBench(pLens, new Vector3(screenFrontX, yAtScreen, 0));
      addRayTube(pLens, pOutEnd, rayHex, 0.062);
      if (pLens.distanceTo(pOutEnd) > 2.5) {
        raysBatch.addArrowCone(pLens, pOutEnd, rayHex, { t: 0.48, radius: 0.28, length: 0.80 });
      }
    };

    const alignRaysToOneWindow = occluderMode === 2 && occluderXCm <= 0.05;
    for (const dy of offsets) {
      const yIn = alignRaysToOneWindow ? occluderOffsetYCm + dy : lensOffsetYCm + dy;
      drawSingleCollimatedRay(yIn);
    }
    if (drawnRays === 0) {
      drawSingleCollimatedRay(lensOffsetYCm - rMax * 0.7);
      drawSingleCollimatedRay(lensOffsetYCm + rMax * 0.7);
    }
  };

  /**
   * Builds a smooth 3D circular volumetric beam frustum with pure radial outward normals (nx = 0)
   * and Z-half-width capped strictly inside `MAX_BEAM_HALF_Z_CM`.
   */
  const addCircularBeamSection = (
    xA: number,
    cA: number,
    rA: number,
    xB: number,
    cB: number,
    rB: number,
  ) => {
    const segs = 28;
    const safeRA = Math.max(0.04, rA);
    const safeRB = Math.max(0.04, rB);
    const rZA = Math.min(safeRA, MAX_BEAM_HALF_Z_CM);
    const rZB = Math.min(safeRB, MAX_BEAM_HALF_Z_CM);
    const positions: number[] = [];
    const normals: number[] = [];
    const indices: number[] = [];
    for (let i = 0; i <= segs; i++) {
      const ang = (i / segs) * Math.PI * 2;
      const cy = Math.cos(ang);
      const sz = Math.sin(ang);
      positions.push(xA, cA + safeRA * cy, rZA * sz);
      positions.push(xB, cB + safeRB * cy, rZB * sz);
      normals.push(0, cy, sz, 0, cy, sz);
    }
    for (let i = 0; i < segs; i++) {
      const i0 = i * 2;
      indices.push(i0, i0 + 2, i0 + 1, i0 + 2, i0 + 3, i0 + 1);
    }
    const geo = new BufferGeometry();
    geo.setAttribute('position', new Float32BufferAttribute(positions, 3));
    geo.setAttribute('normal', new Float32BufferAttribute(normals, 3));
    geo.setIndex(indices);
    coneGroup.add(new Mesh(geo, sharedBeamMat));
  };

  /** Unified renderer consuming pure-domain unoccluded `VolumetricBeamSlice[]`; 3D occlusion runs in GPU fragment shader. */
  const renderBeamSlices = (slices: readonly VolumetricBeamSlice[]) => {
    for (const s of slices) {
      addCircularBeamSection(s.xA, s.cFullA, s.rFullA, s.xB, s.cFullB, s.rFullB);
    }
  };

  const updateCollimatedBeam = (
    lensRadiusCm: number,
    lensOffsetYCm: number,
    focalLengthCm: number,
    screenXCm: number,
    visible: boolean,
    occluderMode = 0,
    occluderXCm = 0,
    occluderOffsetYCm = 0,
    occluderCardSizeCm = HALF_CARD_HEIGHT_CM,
  ) => {
    clearConeGroup();
    coneGroup.visible = visible;
    if (!visible) return;
    const xStart = BENCH_MIN_X_CM - 14;
    const effectiveOpticalX = resolveEffectiveOpticalOccluderXCm(
      occluderMode,
      occluderXCm,
      lensRadiusCm,
      focalLengthCm,
      xStart + 0.05,
    );
    const visualOccX = resolveIncidentOccluderVisualXCm(
      occluderMode,
      occluderXCm,
      lensRadiusCm,
      focalLengthCm,
      xStart + 0.05,
    );
    const useGeometricApertureForOneBoard = occluderMode === 2;
    syncVolumetricBeamMaterial(
      sharedBeamMat,
      {
        beamKind: 0,
        focalLengthCm,
        objectDistanceCm: 100,
        sourceYCm: lensOffsetYCm,
        sourceRadiusCm: 0,
        lensRadiusCm,
        lensOffsetYCm,
        occluderMode: useGeometricApertureForOneBoard ? 0 : occluderMode,
        occluderXCm: effectiveOpticalX,
        occluderVisualXCm: visualOccX,
        occluderOffsetYCm,
        occluderCardSizeCm,
      },
      0.264,
    );
    const rawSlices = buildVolumetricBeamPlan({
      source: { kind: 'collimated', xStartCm: xStart },
      lensRadiusCm,
      lensOffsetYCm,
      focalLengthCm,
      screenXCm,
      occluderMode: useGeometricApertureForOneBoard ? 2 : 0,
      occluderXCm: useGeometricApertureForOneBoard ? effectiveOpticalX : 0,
      occluderOffsetYCm: useGeometricApertureForOneBoard ? occluderOffsetYCm : 0,
      occluderCardSizeCm,
    });
    // For the "1"-board, exclude thin outer-edge bypass slivers rendered as circular tubes so shifting
    // the board vertically never creates a second piercing cylinder above/below the plate rim.
    const slices = useGeometricApertureForOneBoard
      ? rawSlices.filter((s) => {
          if (s.xB <= effectiveOpticalX + 0.05) return true;
          const holeR = ONE_OCCLUDER_SPEC.holeRadiusCm + 0.15;
          if (Math.abs(s.xA - effectiveOpticalX) <= 0.15) {
            const cA = 0.5 * (s.yBotA + s.yTopA);
            return Math.abs(cA - occluderOffsetYCm) <= holeR;
          }
          if (s.xA >= -0.05 && s.xA <= 0.05) {
            const cA = 0.5 * (s.yBotA + s.yTopA);
            return Math.abs(cA - occluderOffsetYCm) <= holeR;
          }
          if (Math.abs(s.xA - focalLengthCm) <= 0.15) {
            const cB = 0.5 * (s.yBotB + s.yTopB);
            const expectedSign = lensOffsetYCm - occluderOffsetYCm;
            const cOnLens = lensOffsetYCm - (cB - lensOffsetYCm) * (focalLengthCm / Math.max(0.1, s.xB - focalLengthCm));
            return Math.abs(cOnLens - occluderOffsetYCm) <= holeR || Math.abs(expectedSign) < 1e-3;
          }
          return true;
        })
      : rawSlices;
    renderBeamSlices(slices);
  };

  const updateLightCone = (
    objectDistanceCm: number,
    objectTipYCm: number,
    lensRadiusCm: number,
    lensOffsetYCm: number,
    focalLengthCm: number,
    screenXCm: number,
    visible: boolean,
    occluderMode = 0,
    occluderXCm = 0,
    occluderOffsetYCm = 0,
    sourceRadiusCm = 0,
    occluderCardSizeCm = HALF_CARD_HEIGHT_CM,
  ) => {
    clearConeGroup();
    coneGroup.visible = visible;
    if (!visible) return;
    const isExtended = sourceRadiusCm > 0.05;
    const minOccX = -Math.max(0.1, objectDistanceCm) + 0.05;
    const effectiveOpticalX = resolveEffectiveOpticalOccluderXCm(
      occluderMode,
      occluderXCm,
      lensRadiusCm,
      focalLengthCm,
      minOccX,
    );
    const visualOccX = resolveIncidentOccluderVisualXCm(
      occluderMode,
      occluderXCm,
      lensRadiusCm,
      focalLengthCm,
      minOccX,
    );
    const useGeometricApertureForOneBoard = occluderMode === 2;
    syncVolumetricBeamMaterial(
      sharedBeamMat,
      {
        beamKind: isExtended ? 2 : 1,
        focalLengthCm,
        objectDistanceCm,
        sourceYCm: objectTipYCm,
        sourceRadiusCm: isExtended ? sourceRadiusCm : 0,
        lensRadiusCm,
        lensOffsetYCm,
        occluderMode: useGeometricApertureForOneBoard ? 0 : occluderMode,
        occluderXCm: effectiveOpticalX,
        occluderVisualXCm: visualOccX,
        occluderOffsetYCm,
        occluderCardSizeCm,
      },
      0.25,
    );
    const rawSlices = buildVolumetricBeamPlan({
      source: isExtended
        ? {
            kind: 'extended-disk',
            objectDistanceCm,
            sourceYCm: objectTipYCm,
            sourceRadiusCm,
          }
        : {
            kind: 'point',
            objectDistanceCm,
            sourceYCm: objectTipYCm,
          },
      lensRadiusCm,
      lensOffsetYCm,
      focalLengthCm,
      screenXCm,
      occluderMode: useGeometricApertureForOneBoard ? 2 : 0,
      occluderXCm: useGeometricApertureForOneBoard ? effectiveOpticalX : 0,
      occluderOffsetYCm: useGeometricApertureForOneBoard ? occluderOffsetYCm : 0,
      occluderCardSizeCm,
    });
    const slices =
      useGeometricApertureForOneBoard && effectiveOpticalX < -0.05
        ? (() => {
            const holeR = ONE_OCCLUDER_SPEC.holeRadiusCm + 0.15;
            const plateBot = occluderOffsetYCm - ONE_OCCLUDER_SPEC.plateHalfHeightCm + 0.12;
            const plateTop = occluderOffsetYCm + ONE_OCCLUDER_SPEC.plateHalfHeightCm - 0.12;
            // Keep only the incident slice before the board (clamped strictly inside the plate face so
            // it never overhangs the plate rim as a floating cylindrical cut) and the circular-aperture bundle.
            const out: typeof rawSlices = [];
            let skipCurrentBundle = false;
            for (const s of rawSlices) {
              if (s.xB <= effectiveOpticalX + 0.05) {
                const yBotB = Math.max(plateBot, s.yBotB);
                const yTopB = Math.min(plateTop, s.yTopB);
                if (yTopB > yBotB + 0.05) {
                  const cB = 0.5 * (yBotB + yTopB);
                  const rB = 0.5 * (yTopB - yBotB);
                  out.push({ ...s, cFullB: cB, rFullB: rB, yBotB, yTopB });
                } else {
                  out.push(s);
                }
                continue;
              }
              if (Math.abs(s.xA - effectiveOpticalX) <= 0.15) {
                const cA = 0.5 * (s.yBotA + s.yTopA);
                skipCurrentBundle = Math.abs(cA - occluderOffsetYCm) > holeR;
              }
              if (!skipCurrentBundle) out.push(s);
            }
            return out;
          })()
        : rawSlices;
    renderBeamSlices(slices);
  };

  const updateOcclusionBlindZone = (params: {
    occluderMode: number;
    occluderXCm: number;
    occluderOffsetYCm: number;
    occluderCardSizeCm?: number;
    lensRadiusCm: number;
    lensOffsetYCm: number;
    xLeftCm?: number;
    visible: boolean;
    showUmbra?: boolean;
    umbraSourceKind?: RefractedUmbraSourceKind;
    objectDistanceCm?: number;
    sourceYCm?: number;
    sourceRadiusCm?: number;
    focalLengthCm?: number;
    screenXCm?: number;
  }) => {
    clearBlindZoneKeepingLabels();
    const umbra = computeHalfCardUmbraGeometry({
      occluderMode: params.occluderMode,
      occluderXCm: params.occluderXCm,
      occluderOffsetYCm: params.occluderOffsetYCm,
      occluderCardSizeCm: params.occluderCardSizeCm ?? HALF_CARD_HEIGHT_CM,
      lensRadiusCm: params.lensRadiusCm,
      lensOffsetYCm: params.lensOffsetYCm,
      xLeftCm: params.xLeftCm,
    });
    const blindActive = params.visible && umbra.active;

    const refractedUmbra =
      params.showUmbra &&
      params.umbraSourceKind !== undefined &&
      params.focalLengthCm !== undefined &&
      params.screenXCm !== undefined
        ? computeRefractedUmbraGeometry({
            occluderMode: params.occluderMode,
            sourceKind: params.umbraSourceKind,
            objectDistanceCm: params.objectDistanceCm ?? 25,
            sourceYCm: params.sourceYCm ?? params.lensOffsetYCm,
            sourceRadiusCm: params.sourceRadiusCm ?? 0,
            occluderXCm: params.occluderXCm,
            occluderOffsetYCm: params.occluderOffsetYCm,
            occluderCardSizeCm: params.occluderCardSizeCm ?? HALF_CARD_HEIGHT_CM,
            lensRadiusCm: params.lensRadiusCm,
            lensOffsetYCm: params.lensOffsetYCm,
            focalLengthCm: params.focalLengthCm,
            screenXCm: params.screenXCm,
          })
        : null;
    const umbraActive = Boolean(refractedUmbra?.active);

    const anyActive = blindActive || umbraActive;
    blindZoneGroup.visible = anyActive;
    if (!anyActive) return;

    if (blindActive) {
      const { yLensBotCm: yLensBot, yLensTopCm: yLensTop, endLower, endUpper, polygon2D: polyPts } = umbra;

      if (polyPts.length >= 3) {
        const cardSize = params.occluderCardSizeCm ?? HALF_CARD_HEIGHT_CM;
        const halfW = cardSize * 0.5;
        const xOcc = Math.min(-0.05, params.occluderXCm);
        const lensR = Math.max(0.1, params.lensRadiusCm);
        // Exact 3D lateral half-width zHalf(x) of the umbra cone formed by the square card (half-width halfW at xOcc)
        // and the circular lens aperture (half-width lensR at x = 0): linearly interpolates to halfW at xOcc
        // and converges to 0 at the same apex when halfW < lensR.
        const slopeZ = (halfW - lensR) / xOcc;
        const zHalfAt = (px: number) => Math.max(0, Math.min(14, halfW + slopeZ * (px - xOcc)));

        const n = polyPts.length;
        const positions: number[] = [];
        // First n vertices: front face (+z), next n vertices: back face (-z)
        for (let i = 0; i < n; i++) {
          const [px, py] = polyPts[i]!;
          positions.push(px, py, zHalfAt(px));
        }
        for (let i = 0; i < n; i++) {
          const [px, py] = polyPts[i]!;
          positions.push(px, py, -zHalfAt(px));
        }

        const indices: number[] = [];
        // Front face (+z) & Back face (-z)
        for (let i = 1; i < n - 1; i++) {
          indices.push(0, i, i + 1);
          indices.push(n, n + i + 1, n + i);
        }
        // Perimeter side faces connecting front (+z) and back (-z) along every polygon edge
        for (let i = 0; i < n; i++) {
          const j = (i + 1) % n;
          const zi = zHalfAt(polyPts[i]![0]);
          const zj = zHalfAt(polyPts[j]![0]);
          if (zi <= 1e-4 && zj <= 1e-4) continue;
          const fI = i;
          const fJ = j;
          const bI = n + i;
          const bJ = n + j;
          indices.push(fI, fJ, bJ);
          indices.push(fI, bJ, bI);
        }

        const polyGeo = new BufferGeometry();
        polyGeo.setAttribute('position', new Float32BufferAttribute(positions, 3));
        polyGeo.setIndex(indices);
        polyGeo.computeVertexNormals();
        const polyMat = new MeshBasicMaterial({
          color: 0x0f172a,
          transparent: true,
          opacity: 0.24,
          depthTest: true,
          depthWrite: false,
          side: DoubleSide,
        });
        const polyMesh = new Mesh(polyGeo, polyMat);
        polyMesh.renderOrder = -2;
        blindZoneGroup.add(polyMesh);

        // Subtle 3D wireframe ridges along front (+z) & back (-z) umbra silhouettes so oblique views read as a true 3D volume
        for (let i = 0; i < n; i++) {
          const j = (i + 1) % n;
          const [x0, y0] = polyPts[i]!;
          const [x1, y1] = polyPts[j]!;
          const z0 = zHalfAt(x0);
          const z1 = zHalfAt(x1);
          if (z0 > 0.05 || z1 > 0.05) {
            blindZoneBatch.addDashed(new Vector3(x0, y0, z0), new Vector3(x1, y1, z1), 0xc084fc, {
              dashSize: 0.55,
              gapSize: 0.4,
              opacity: 0.28,
            });
            blindZoneBatch.addDashed(new Vector3(x0, y0, -z0), new Vector3(x1, y1, -z1), 0xc084fc, {
              dashSize: 0.55,
              gapSize: 0.4,
              opacity: 0.28,
            });
          }
        }

        // Crisp 3D label + leader line pointing into the left imaging blind-zone centroid
        const label = ensureZoneLabelSprite('blind');
        if (label) {
          let sx = 0;
          let sy = 0;
          let maxY = Number.NEGATIVE_INFINITY;
          for (const [px, py] of polyPts) {
            sx += px;
            sy += py;
            if (py > maxY) maxY = py;
          }
          const cx = sx / n;
          const cy = sy / n;
          // Shift label gently right toward the occluder when blind zone sits far left so it never clips off-viewport.
          // Keep vertical anchor slightly lower than the right-side "本影" badge to prevent oblique-view overlap.
          const labelX = Math.max(cx, params.occluderXCm - 3.2);
          const labelY = Math.min(10.4, Math.max(maxY + 1.8, params.lensOffsetYCm + 3.6));
          label.position.set(labelX, labelY, 0.32);
          label.visible = true;
          blindZoneBatch.addTube(
            new Vector3(labelX, labelY - 1.15, 0.14),
            new Vector3(cx, cy, 0.14),
            0xc084fc,
            0.04,
            0.82,
          );
        }
      }

      // Keep the z = 0 principal-plane dashed tangent rays for crisp 2D/classroom geometry instruction
      blindZoneBatch.addDashed(new Vector3(0, yLensBot, 0.04), new Vector3(endLower.x, endLower.y, 0.04), 0xc084fc, {
        dashSize: 0.85,
        gapSize: 0.5,
        opacity: 0.92,
      });
      blindZoneBatch.addDashed(new Vector3(0, yLensTop, 0.04), new Vector3(endUpper.x, endUpper.y, 0.04), 0xc084fc, {
        dashSize: 0.85,
        gapSize: 0.5,
        opacity: 0.92,
      });
    }

    if (umbraActive && refractedUmbra) {
      const UMBRA_BORDER_HEX = 0xfb7185;
      for (const poly of refractedUmbra.polygons2D) {
        if (poly.length < 3) continue;
        const positions: number[] = [];
        const indices: number[] = [];
        for (const [px, py] of poly) {
          positions.push(px, py, 0.02);
        }
        for (let i = 1; i < poly.length - 1; i++) {
          indices.push(0, i, i + 1);
        }
        const geo = new BufferGeometry();
        geo.setAttribute('position', new Float32BufferAttribute(positions, 3));
        geo.setIndex(indices);
        geo.computeVertexNormals();
        const mat = new MeshBasicMaterial({
          color: 0x4c1d35,
          transparent: true,
          opacity: 0.38,
          depthTest: true,
          depthWrite: false,
          side: DoubleSide,
        });
        const mesh = new Mesh(geo, mat);
        mesh.renderOrder = -1;
        blindZoneGroup.add(mesh);

        // Crisp closed perimeter outline strictly tracing the true umbra polygon boundary
        for (let i = 0; i < poly.length; i++) {
          const [x0, y0] = poly[i]!;
          const [x1, y1] = poly[(i + 1) % poly.length]!;
          blindZoneBatch.addTube(new Vector3(x0, y0, 0.07), new Vector3(x1, y1, 0.07), UMBRA_BORDER_HEX, 0.07, 0.92);
        }
      }

      // Subtle dashed construction rays framing how the lens converges the occluder edges onto the umbra
      const isExtendedDisk = params.umbraSourceKind === 'extended-disk';
      for (const ray of refractedUmbra.boundaryRays) {
        for (let i = 0; i < ray.points.length - 1; i++) {
          const [x0, y0] = ray.points[i]!;
          const [x1, y1] = ray.points[i + 1]!;
          blindZoneBatch.addDashed(new Vector3(x0, y0, 0.05), new Vector3(x1, y1, 0.05), UMBRA_BORDER_HEX, {
            dashSize: 0.72,
            gapSize: 0.52,
            opacity: isExtendedDisk ? 0.42 : 0.78,
            radius: isExtendedDisk ? 0.036 : 0.05,
          });
        }
      }

      // Highlight the exact conjugate silhouette real-image plane v_occ in sky-cyan (#38bdf8)
      // clipped strictly to the umbra polygon span at x = vx (no protruding stub ends).
      if (refractedUmbra.conjugateImageXCm !== null) {
        const vx = refractedUmbra.conjugateImageXCm;
        let minYAtV = Number.POSITIVE_INFINITY;
        let maxYAtV = Number.NEGATIVE_INFINITY;
        for (const poly of refractedUmbra.polygons2D) {
          for (let i = 0; i < poly.length; i++) {
            const [x0, y0] = poly[i]!;
            const [x1, y1] = poly[(i + 1) % poly.length]!;
            if (Math.abs(x0 - vx) <= 1e-3) {
              minYAtV = Math.min(minYAtV, y0);
              maxYAtV = Math.max(maxYAtV, y0);
            }
            if ((x0 < vx && x1 > vx) || (x1 < vx && x0 > vx)) {
              const t = (vx - x0) / (x1 - x0);
              const yCross = y0 + t * (y1 - y0);
              minYAtV = Math.min(minYAtV, yCross);
              maxYAtV = Math.max(maxYAtV, yCross);
            }
          }
        }
        if (Number.isFinite(minYAtV) && Number.isFinite(maxYAtV) && maxYAtV > minYAtV + 0.05) {
          blindZoneBatch.addDashed(
            new Vector3(vx, Math.max(BENCH_TOP_CLIP_Y, minYAtV), 0.08),
            new Vector3(vx, Math.min(13, maxYAtV), 0.08),
            0x38bdf8,
            { dashSize: 0.48, gapSize: 0.34, opacity: 0.92, radius: 0.058 },
          );
        }
      }

      if (refractedUmbra.labelAnchor) {
        const label = ensureZoneLabelSprite('umbra');
        if (label) {
          const anchorX = refractedUmbra.labelAnchor.x;
          const anchorY = refractedUmbra.labelAnchor.y;
          let maxRightY = anchorY;
          for (const poly of refractedUmbra.polygons2D) {
            for (const [px, py] of poly) {
              if (Math.abs(px - anchorX) < 6 && py > maxRightY) {
                maxRightY = py;
              }
            }
          }
          // If conjugate plane v_occ is nearby, nudge the red "本影" label slightly horizontally away from v_occ
          // so it never overlaps the sky-cyan "剪影实像" label when both are displayed simultaneously.
          let labelX = anchorX;
          if (refractedUmbra.conjugateImageXCm !== null) {
            const dx = anchorX - refractedUmbra.conjugateImageXCm;
            if (Math.abs(dx) < 5.5) {
              labelX = refractedUmbra.conjugateImageXCm + (dx >= 0 ? 5.6 : -5.6);
            }
          }
          const labelY = Math.min(13.4, Math.max(maxRightY + 3.4, anchorY + 5.2));
          label.position.set(labelX, labelY, 0.34);
          label.visible = true;
          // Crisp leader line from label bottom directly into the umbra core so the target region is unmistakable
          blindZoneBatch.addTube(
            new Vector3(labelX, labelY - 1.15, 0.14),
            new Vector3(anchorX, anchorY, 0.14),
            UMBRA_BORDER_HEX,
            0.045,
            0.88,
          );
        }
      }

      // When an extended-disk umbra diamond closes strictly before the screen, mark the antumbra (伪本影) wedge
      // so students immediately understand why a softer dark spot still appears on the screen past the umbra apex.
      if (refractedUmbra.antumbraSpan) {
        const ant = refractedUmbra.antumbraSpan;
        const ANTUMBRA_HEX = 0xfbbf24;
        blindZoneBatch.addDashed(
          new Vector3(ant.xApexCm, ant.yApexCm, 0.06),
          new Vector3(ant.xScreenCm, ant.yTopAtScreenCm, 0.06),
          ANTUMBRA_HEX,
          { dashSize: 0.65, gapSize: 0.45, opacity: 0.72, radius: 0.045 },
        );
        blindZoneBatch.addDashed(
          new Vector3(ant.xApexCm, ant.yApexCm, 0.06),
          new Vector3(ant.xScreenCm, ant.yBotAtScreenCm, 0.06),
          ANTUMBRA_HEX,
          { dashSize: 0.65, gapSize: 0.45, opacity: 0.72, radius: 0.045 },
        );
        const antLabel = ensureZoneLabelSprite('antumbra');
        if (antLabel) {
          const midX = 0.5 * (ant.xApexCm + ant.xScreenCm);
          const midY = 0.5 * (ant.yTopAtScreenCm + ant.yBotAtScreenCm);
          const antLabelY = Math.min(12.2, Math.max(ant.yTopAtScreenCm + 2.2, midY + 4.0));
          antLabel.position.set(midX, antLabelY, 0.34);
          antLabel.visible = true;
          blindZoneBatch.addTube(
            new Vector3(midX, antLabelY - 1.15, 0.14),
            new Vector3(midX, midY, 0.14),
            ANTUMBRA_HEX,
            0.042,
            0.84,
          );
        }
      }
    }
  };

  const dispose = () => {
    wavefrontGroup.removeFromParent();
    zoneLabelsGroup.removeFromParent();
    for (const spr of [blindZoneLabelSprite, umbraLabelSprite, antumbraLabelSprite]) {
      if (!spr) continue;
      spr.material.map?.dispose();
      spr.material.dispose();
    }
    blindZoneLabelSprite = null;
    umbraLabelSprite = null;
    antumbraLabelSprite = null;
    raysBatch.dispose();
    clearConeGroup();
    sharedBeamMat.dispose();
    blindZoneBatch.dispose();
    pulseGeo.dispose();
    pulseHaloGeo.dispose();
    for (const item of pulsePool) {
      (item.core.material as MeshBasicMaterial).dispose();
      (item.halo.material as MeshBasicMaterial).dispose();
    }
    pulsePool.length = 0;
  };

  return {
    updatePrincipalRays,
    updatePointSourceRays,
    updateExtendedDiskBoundaryRays,
    updateOccluderEdgeRays,
    updateCollimatedRays,
    updateCollimatedBeam,
    updateLightCone,
    updateOcclusionBlindZone,
    dispose,
  };
}
