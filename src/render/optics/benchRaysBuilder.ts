/**
 * Optical Bench 3D Rays, Light Cone, Collimated Beam & Occlusion Blind-Zone Builder.
 *
 * Extracted from `opticalBenchBuilder.ts` to keep apparatus geometry strictly decoupled from
 * dynamic optical-ray visualization. Reuses `createRayBatchBuilder` from `sharedOpticsPrimitives.ts`.
 */

import {
  BufferGeometry,
  DoubleSide,
  Float32BufferAttribute,
  Group,
  Mesh,
  MeshBasicMaterial,
  type ShaderMaterial,
  SphereGeometry,
  Vector2,
  Vector3,
} from 'three';
import {
  BENCH_MIN_X_CM,
  DEFAULT_LENS_RADIUS_CM,
  ONE_OCCLUDER_SPEC,
  SCREEN_SIZE_CM,
} from '../../domain/optics/presets';
import {
  buildEnvelopeSegmentsForRays,
  computeExtendedDiskPassingPolygons,
  type BeamEnvelopeSegment,
} from '../../domain/optics/extendedBeamEnvelope';
import type { OcclusionClippedRay } from '../../domain/optics/principalRayOcclusion';
import type { PointSourceFanRay3D, PrincipalRay3D } from '../../domain/optics/thinLens3d';
import { createRayBatchBuilder, HALF_CARD_HEIGHT_CM } from './sharedOpticsPrimitives';
import { createVolumetricBeamMaterial } from './opticsVisualPolish';

/** Top surface of the opaque chrome optical bench rail (y = -9.95 cm): rays & cones must never penetrate below it. */
const BENCH_TOP_CLIP_Y = -9.95;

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
    visible: boolean;
    reverseRays?: boolean;
    animProgress?: number;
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
  ) => void;
  updateOcclusionBlindZone: (params: {
    occluderMode: number;
    occluderXCm: number;
    occluderOffsetYCm: number;
    lensRadiusCm: number;
    lensOffsetYCm: number;
    visible: boolean;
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
  const beamMatCache = new Map<string, ShaderMaterial>();

  const getCachedBeamMat = (hex: number, opacity: number, fresnelPow: number): ShaderMaterial => {
    const key = `${hex}_${Math.round(opacity * 1000)}_${Math.round(fresnelPow * 100)}`;
    let mat = beamMatCache.get(key);
    if (!mat) {
      mat = createVolumetricBeamMaterial(hex, opacity, {
        fresnelPow,
        benchTopClipY: BENCH_TOP_CLIP_Y,
      });
      beamMatCache.set(key, mat);
    }
    return mat;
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
  ) => {
    raysBatch.clear();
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
      if (isAnim) {
        pEnd = clipByX(pHit, pEnd, curMaxOutX);
      }

      if (ray.isVirtualApertureRay) {
        // Virtual construction ray on extended lens plane: draw both forward legs dashed WITH directional arrows
        // (backward virtual extensions remain plain dashed lines without arrows).
        const pHitClipped = clipEndAboveBench(p0, pHit);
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
              raysBatch.addArrowCone(pEnd, pHit, hex, { t: 1 - tOut, radius: 0.40, length: 1.12 });
            } else {
              raysBatch.addArrowCone(pHit, pEnd, hex, { t: tOut, radius: 0.40, length: 1.12 });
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
        }
        if (pOut > 0 && pHit.distanceTo(pEnd) > 0.05) {
          addRayTube(pHit, pEnd, hex, 0.11);
          if (pHit.distanceTo(pEnd) > 1.2) {
            if (reverseRays) {
              raysBatch.addArrowCone(pEnd, pHit, hex, { t: 1 - tOut, radius: 0.40, length: 1.12 });
            } else {
              raysBatch.addArrowCone(pHit, pEnd, hex, { t: tOut, radius: 0.40, length: 1.12 });
            }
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
    visible: boolean;
    reverseRays?: boolean;
    animProgress?: number;
  }) => {
    raysBatch.clear();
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
      reverseRays = false,
      animProgress = 1,
    } = params;

    const p = Math.max(0, Math.min(1, animProgress));
    const isAnim = p < 0.999;
    const pIn = isAnim ? Math.min(1, p / 0.45) : 1;
    const pOut = isAnim ? Math.max(0, Math.min(1, (p - 0.45) / 0.55)) : 1;

    const hitsOcc = (yAtOcc: number) => {
      if (occluderMode === 1) {
        const yCut = lensOffsetYCm + occluderOffsetYCm;
        return yAtOcc >= yCut && yAtOcc <= yCut + HALF_CARD_HEIGHT_CM;
      }
      if (occluderMode === 2) {
        const yLocal = yAtOcc - occluderOffsetYCm;
        if (Math.abs(yLocal) > ONE_OCCLUDER_SPEC.holeRadiusCm && Math.abs(yLocal) <= ONE_OCCLUDER_SPEC.plateHalfHeightCm) {
          return true;
        }
        if (yLocal >= ONE_OCCLUDER_SPEC.stemBottomYCm && yLocal <= ONE_OCCLUDER_SPEC.stemTopYCm) {
          return true;
        }
      }
      return false;
    };

    const occOnLeftOrLens = occluderMode !== 0 && occluderXCm > -u + 0.05 && occluderXCm <= 0.05;
    const occOnRight = occluderMode !== 0 && occluderXCm > 0.05 && occluderXCm < screenXCm - 0.05;
    let passingCount = 0;

    for (const ray of rays) {
      const absFrac = Math.abs(ray.apertureFrac);
      const hex = absFrac < 1e-3 ? 0xfbbf24 : absFrac >= 0.75 ? 0xff3b30 : 0xff8a2b;
      const p0 = new Vector3(ray.incident[0].x, ray.incident[0].y, ray.incident[0].z);
      const pHit = new Vector3(ray.incident[1].x, ray.incident[1].y, ray.incident[1].z);

      if (occOnLeftOrLens) {
        const tOcc = (occluderXCm - p0.x) / Math.max(1e-5, pHit.x - p0.x);
        const yAtOcc = p0.y + tOcc * (pHit.y - p0.y);
        if (hitsOcc(yAtOcc)) {
          const pStopFull = new Vector3(occluderXCm, yAtOcc, 0);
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

      passingCount++;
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

      let pEnd = new Vector3(ray.refracted[1].x, ray.refracted[1].y, ray.refracted[1].z);
      if (pEnd.x > screenXCm && pEnd.x > pHit.x + 1e-5) {
        const t = (screenXCm - pHit.x) / (pEnd.x - pHit.x);
        const yAtScreen = pHit.y + t * (pEnd.y - pHit.y);
        if (Math.abs(yAtScreen - screenOffsetYCm) <= SCREEN_SIZE_CM * 0.52) {
          pEnd = new Vector3(screenXCm, yAtScreen, 0);
        }
      }

      if (occOnRight && pEnd.x > occluderXCm) {
        const tOcc = (occluderXCm - pHit.x) / Math.max(1e-5, pEnd.x - pHit.x);
        const yAtOcc = pHit.y + tOcc * (pEnd.y - pHit.y);
        if (hitsOcc(yAtOcc)) {
          pEnd = new Vector3(occluderXCm, yAtOcc, 0);
        }
      }

      if (pEnd.y < BENCH_TOP_CLIP_Y && pHit.y > BENCH_TOP_CLIP_Y) {
        const tFloor = (BENCH_TOP_CLIP_Y - pHit.y) / (pEnd.y - pHit.y);
        if (tFloor > 0 && tFloor < 1) {
          pEnd = new Vector3(pHit.x + tFloor * (pEnd.x - pHit.x), BENCH_TOP_CLIP_Y, 0);
        }
      }

      if (pOut > 0) {
        const pEndDraw = isAnim ? pHit.clone().lerp(pEnd, pOut) : pEnd;
        if (pHit.distanceTo(pEndDraw) > 0.05) {
          addRayTube(pHit, pEndDraw, hex, 0.125);
          if (pHit.distanceTo(pEndDraw) > 1.6) {
            if (reverseRays) {
              raysBatch.addArrowCone(pEndDraw, pHit, hex, { t: 0.55, radius: 0.34, length: 0.90 });
            } else {
              raysBatch.addArrowCone(pHit, pEndDraw, hex, { t: 0.45, radius: 0.30, length: 0.84 });
            }
          }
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

    // Highlight real convergence point when u > f and at least 2 rays pass through the lens
    if (passingCount >= 2 && u > f + 1e-4) {
      const v = (u * f) / (u - f);
      if (v > 0.5 && v <= screenXCm + 0.1) {
        const yImg = lensOffsetYCm + (-v / u) * (sourceYCm - lensOffsetYCm);
        const convDot = new Mesh(
          new SphereGeometry(0.24, 16, 16),
          new MeshBasicMaterial({ color: 0xfff3b0, toneMapped: false }),
        );
        convDot.position.set(v, yImg, 0);
        raysGroup.add(convDot);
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
    visible: boolean;
    reverseRays?: boolean;
  }) => {
    raysBatch.clear();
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
      reverseRays = false,
    } = params;

    const safeU = Math.max(0.1, objectDistanceCm);
    const safeF = Math.max(0.1, focalLengthCm);
    const rCone = lensRadiusCm * 0.9;
    const ySrcTop = sourceYCm + sourceRadiusCm;
    const ySrcBot = sourceYCm - sourceRadiusCm;
    const yLensTop = lensOffsetYCm + rCone;
    const yLensBot = lensOffsetYCm - rCone;

    const hitsOcc = (yAtOcc: number) => {
      if (occluderMode === 1) {
        const yCut = lensOffsetYCm + occluderOffsetYCm;
        return yAtOcc >= yCut && yAtOcc <= yCut + HALF_CARD_HEIGHT_CM;
      }
      if (occluderMode === 2) {
        const yLocal = yAtOcc - occluderOffsetYCm;
        if (Math.abs(yLocal) > ONE_OCCLUDER_SPEC.holeRadiusCm && Math.abs(yLocal) <= ONE_OCCLUDER_SPEC.plateHalfHeightCm) {
          return true;
        }
        if (yLocal >= ONE_OCCLUDER_SPEC.stemBottomYCm && yLocal <= ONE_OCCLUDER_SPEC.stemTopYCm) {
          return true;
        }
      }
      return false;
    };

    const occOnLeftOrLens = occluderMode !== 0 && occluderXCm > -safeU + 0.05 && occluderXCm <= 0.05;
    const occOnRight = occluderMode !== 0 && occluderXCm > 0.05 && occluderXCm < screenXCm - 0.05;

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
        const tOcc = (occluderXCm - p0.x) / Math.max(1e-5, pHit.x - p0.x);
        const yAtOcc = p0.y + tOcc * (pHit.y - p0.y);
        if (hitsOcc(yAtOcc)) {
          const pStop = new Vector3(occluderXCm, yAtOcc, 0);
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
    raysBatch.clear();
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

    // Prefer the top aperture edge yB; if the source sits lower (e.g., centered F-LED),
    // fall back to the bottom edge or interior of the "1" aperture so rays always appear.
    const holeCenterY = yB - 2.02;
    const holeCandidates = [
      yB,
      holeCenterY - 2.02,
      holeCenterY + 1.5,
      holeCenterY + 1.0,
      holeCenterY + 0.5,
      holeCenterY,
      holeCenterY - 0.5,
      holeCenterY - 1.0,
      holeCenterY - 1.5,
    ];
    let activeYB = yB;
    let range = evalSlopeRange(yB);
    if (range.span <= 1e-4) {
      for (const cand of holeCandidates) {
        const next = evalSlopeRange(cand);
        if (next.span > 1e-4) {
          activeYB = cand;
          range = next;
          break;
        }
      }
    }
    const { lo: mMin, hi: mMax } = range;
    if (mMax <= mMin + 1e-4) return;

    // Uniform orange color for all grazing-edge rays from equivalent point B (prevents color flickering)
    const EDGE_RAY_HEX = 0xf97316;
    const chosen: Array<{ m: number; hex: number }> = [];
    const tryAdd = (m: number) => {
      if (m >= mMin && m <= mMax && chosen.every((c) => Math.abs(c.m - m) > 0.02)) {
        chosen.push({ m, hex: EDGE_RAY_HEX });
      }
    };
    tryAdd(0);
    tryAdd((lensOffsetYCm - activeYB) / dxToLens);
    if (Math.abs(-safeF - xOcc) > 0.25) {
      tryAdd((lensOffsetYCm - activeYB) / (-safeF - xOcc));
    }

    const targetCount = Math.min(3, Math.max(2, maxRays));
    const fallbackFracs = [0.08, 0.92, 0.5];
    for (const frac of fallbackFracs) {
      if (chosen.length >= targetCount) break;
      const mFallback = mMin + frac * (mMax - mMin);
      tryAdd(mFallback);
    }
    if (chosen.length === 0) return;

    const edgeDot = new Mesh(
      new SphereGeometry(0.22, 14, 14),
      new MeshBasicMaterial({ color: 0xfacc15 }),
    );
    edgeDot.position.set(xOcc, activeYB, 0);
    raysGroup.add(edgeDot);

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
      addRayTube(pEdge, pLens, hex, 0.068);
      addRayTube(pLens, pScreen, hex, 0.068);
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
  ) => {
    raysBatch.clear();
    const showLines = rayLevel === 1 || rayLevel === 2 || rayLevel === 4;
    raysGroup.visible = showLines;
    if (!showLines) return;

    const rMax = lensRadiusCm * 0.85;
    const xStart = BENCH_MIN_X_CM - 14;
    const screenFrontX = screenXCm - 0.08;
    let offsets: number[];
    if (occluderMode === 2) {
      offsets =
        rayLevel === 1
          ? [2.03, 2.61]
          : [-3.3, -1.2, 0.4, 2.03, 2.61, 3.3].filter((v) => Math.abs(v) <= rMax + 0.1);
    } else {
      offsets =
        rayLevel === 1
          ? [-rMax, rMax]
          : [-rMax, -rMax * 0.5, 0, rMax * 0.5, rMax];
    }
    const focusPt = new Vector3(focalLengthCm, lensOffsetYCm, 0);
    const rayHex = 0xfde047;

    const hitsOcc = (yAtOcc: number) => {
      if (occluderMode === 1) {
        const yCut = lensOffsetYCm + occluderOffsetYCm;
        return yAtOcc >= yCut && yAtOcc <= yCut + HALF_CARD_HEIGHT_CM;
      }
      if (occluderMode === 2) {
        const yLocal = yAtOcc - occluderOffsetYCm;
        if (Math.abs(yLocal) > 2.65 && Math.abs(yLocal) <= 4.6) return true;
        if (yLocal >= -2.7 && yLocal <= 2.01) return true;
        return false;
      }
      return false;
    };

    const safeF = Math.max(0.1, focalLengthCm);
    let drawnRays = 0;
    const drawSingleCollimatedRay = (yIn: number) => {
      if (Math.abs(yIn - lensOffsetYCm) > lensRadiusCm * 0.94) return;
      drawnRays += 1;
      const p0 = new Vector3(xStart, yIn, 0);
      const pLens = new Vector3(0, yIn, 0);

      if (occluderMode !== 0 && occluderXCm < -0.01 && occluderXCm > xStart + 0.01 && hitsOcc(yIn)) {
        const pStop = new Vector3(occluderXCm, yIn, 0);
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

      if (occluderMode !== 0 && Math.abs(occluderXCm) <= 0.01 && hitsOcc(yIn)) {
        return;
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

    for (const dy of offsets) {
      const yIn = occluderMode === 2 ? occluderOffsetYCm + dy : lensOffsetYCm + dy;
      drawSingleCollimatedRay(yIn);
    }
    if (drawnRays === 0) {
      drawSingleCollimatedRay(lensOffsetYCm - rMax * 0.7);
      drawSingleCollimatedRay(lensOffsetYCm + rMax * 0.7);
    }
  };

  /**
   * Builds a genuine 3D volumetric beam slab (depth +/-0.30 cm along Z with smooth computed normals
   * and Fresnel roll-off) so occluded optical beams stay tangible from oblique camera angles instead
   * of collapsing into edge-on 2D paper ribbons.
   */
  const addPlanarBeamQuad = (
    xA: number,
    yATop: number,
    yABot: number,
    xB: number,
    yBTop: number,
    yBBot: number,
    hex: number,
    opacity: number,
    zOff = 0,
  ) => {
    const hz = 0.30;
    const zF = zOff + hz;
    const zB = zOff - hz;
    const positions = new Float32Array([
      // Front face (+Z)
      xA, yABot, zF,  xA, yATop, zF,  xB, yBTop, zF,  xB, yBBot, zF,
      // Back face (-Z)
      xA, yABot, zB,  xB, yBBot, zB,  xB, yBTop, zB,  xA, yATop, zB,
      // Top face
      xA, yATop, zF,  xA, yATop, zB,  xB, yBTop, zB,  xB, yBTop, zF,
      // Bottom face
      xA, yABot, zB,  xA, yABot, zF,  xB, yBBot, zF,  xB, yBBot, zB,
    ]);
    const geo = new BufferGeometry();
    geo.setAttribute('position', new Float32BufferAttribute(positions, 3));
    geo.setIndex([
      0, 1, 2, 0, 2, 3,
      4, 5, 6, 4, 6, 7,
      8, 9, 10, 8, 10, 11,
      12, 13, 14, 12, 14, 15,
    ]);
    geo.computeVertexNormals();
    const mat = getCachedBeamMat(hex, opacity * 0.72, 1.25);
    coneGroup.add(new Mesh(geo, mat));
  };

  /** Splits base interval [lo, hi] by subtracting blocked intervals, returning sorted passing & clipped blocked intervals. */
  const splitIntervalByBlockers = (
    lo: number,
    hi: number,
    blockers: ReadonlyArray<readonly [number, number]>,
  ): { passing: Array<[number, number]>; blocked: Array<[number, number]> } => {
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
  ) => {
    clearConeGroup();
    coneGroup.visible = visible;
    if (!visible) return;

    const safeF = Math.max(0.1, focalLengthCm);
    const rCone = lensRadiusCm * 0.9;
    const xStart = BENCH_MIN_X_CM - 14;
    const screenFrontX = screenXCm - 0.08;

    const occBlockedYIntervals = (): Array<[number, number]> => {
      if (occluderMode === 1) {
        const yCut = lensOffsetYCm + occluderOffsetYCm;
        return [[yCut, yCut + HALF_CARD_HEIGHT_CM]];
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
    };

    const rawOccBlockers = occBlockedYIntervals();
    const hasActiveOccluder =
      rawOccBlockers.length > 0 && occluderXCm > xStart + 0.1 && occluderXCm < screenFrontX - 0.1;

    if (hasActiveOccluder) {
      const yLensMin = lensOffsetYCm - rCone;
      const yLensMax = lensOffsetYCm + rCone;

      const drawRefractedCollimatedBand = (yLo: number, yHi: number, endX: number, hex: number, opacity: number) => {
        if (endX <= 0.02 || yHi <= yLo + 0.02) return;
        const mTop = (lensOffsetYCm - yHi) / safeF;
        const mBot = (lensOffsetYCm - yLo) / safeF;
        if (endX > safeF + 0.1) {
          addPlanarBeamQuad(0, yHi, yLo, safeF, lensOffsetYCm + 0.04, lensOffsetYCm - 0.04, hex, opacity, 0.01);
          addPlanarBeamQuad(
            safeF,
            lensOffsetYCm + 0.04,
            lensOffsetYCm - 0.04,
            endX,
            yLo + mBot * endX,
            yHi + mTop * endX,
            hex,
            opacity * 0.85,
            0.01,
          );
        } else {
          addPlanarBeamQuad(0, yHi, yLo, endX, yHi + mTop * endX, yLo + mBot * endX, hex, opacity, 0.01);
        }
      };

      if (occluderXCm <= 0.05) {
        // Occluder on left of (or at) lens plane: truncate blocked collimated bands at occluderXCm
        const stopX = Math.min(0, occluderXCm);
        const { passing, blocked } = splitIntervalByBlockers(yLensMin, yLensMax, rawOccBlockers);
        for (const [yLo, yHi] of blocked) {
          if (stopX > xStart + 0.05) {
            addPlanarBeamQuad(xStart, yHi, yLo, stopX, yHi, yLo, 0xfb923c, 0.16, 0.01);
          }
        }
        for (const [yLo, yHi] of passing) {
          addPlanarBeamQuad(xStart, yHi, yLo, 0, yHi, yLo, 0xfef3c7, 0.21, 0.01);
          drawRefractedCollimatedBand(yLo, yHi, screenFrontX, 0xfef3c7, 0.22);
        }
      } else {
        // Occluder on right of lens plane (0.05 < occluderXCm < screenFrontX)
        addPlanarBeamQuad(xStart, yLensMax, yLensMin, 0, yLensMax, yLensMin, 0xfef3c7, 0.18, 0.01);
        const k = 1 - occluderXCm / safeF;
        if (Math.abs(k) < 1e-4) {
          // Occluder sits right on the focal plane x = safeF
          const focusBlocked = rawOccBlockers.some(([bLo, bHi]) => lensOffsetYCm >= bLo && lensOffsetYCm <= bHi);
          drawRefractedCollimatedBand(
            yLensMin,
            yLensMax,
            focusBlocked ? occluderXCm : screenFrontX,
            focusBlocked ? 0xfb923c : 0xfef3c7,
            0.2,
          );
        } else {
          const lensSpaceBlockers: Array<[number, number]> = rawOccBlockers.map(([bLo, bHi]) => {
            const yA = lensOffsetYCm + (bLo - lensOffsetYCm) / k;
            const yB = lensOffsetYCm + (bHi - lensOffsetYCm) / k;
            return [Math.min(yA, yB), Math.max(yA, yB)];
          });
          const { passing, blocked } = splitIntervalByBlockers(yLensMin, yLensMax, lensSpaceBlockers);
          for (const [yLo, yHi] of blocked) {
            drawRefractedCollimatedBand(yLo, yHi, occluderXCm, 0xfb923c, 0.16);
          }
          for (const [yLo, yHi] of passing) {
            drawRefractedCollimatedBand(yLo, yHi, screenFrontX, 0xfef3c7, 0.22);
          }
        }
      }
      return;
    }

    const segs = 28;
    const buildBeamSlice = (xA: number, rA: number, xB: number, rB: number, opacity: number) => {
      const positions: number[] = [];
      const indices: number[] = [];
      for (let i = 0; i <= segs; i++) {
        const ang = (i / segs) * Math.PI * 2;
        const cy = Math.cos(ang);
        const sz = Math.sin(ang);
        positions.push(xA, lensOffsetYCm + rA * cy, rA * sz);
        positions.push(xB, lensOffsetYCm + rB * cy, rB * sz);
      }
      for (let i = 0; i < segs; i++) {
        const i0 = i * 2;
        indices.push(i0, i0 + 1, i0 + 2, i0 + 2, i0 + 1, i0 + 3);
      }
      const geo = new BufferGeometry();
      geo.setAttribute('position', new Float32BufferAttribute(positions, 3));
      geo.setIndex(indices);
      geo.computeVertexNormals();
      const mat = getCachedBeamMat(0xfff3d6, opacity * 1.15, 1.5);
      coneGroup.add(new Mesh(geo, mat));
    };

    buildBeamSlice(xStart, rCone, 0, rCone, 0.16);

    if (screenFrontX > safeF + 0.1) {
      buildBeamSlice(0, rCone, safeF, 0.08, 0.19);
      const rAtScreen = rCone * ((screenFrontX - safeF) / safeF);
      buildBeamSlice(safeF, 0.08, screenFrontX, rAtScreen, 0.14);
    } else {
      const rAtScreen = Math.max(0.08, rCone * (1 - screenFrontX / safeF));
      buildBeamSlice(0, rCone, screenFrontX, rAtScreen, 0.17);
    }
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
  ) => {
    clearConeGroup();
    coneGroup.visible = visible;
    if (!visible) return;

    const safeF = Math.max(0.1, focalLengthCm);
    const safeU = Math.max(0.1, objectDistanceCm);
    const rCone = lensRadiusCm * 0.9;
    const segs = 28;
    const buildConeSlice = (
      xA: number,
      cA: Vector2,
      rA: number,
      xB: number,
      cB: Vector2,
      rB: number,
      opacity: number,
    ) => {
      // Keep the volumetric cone above the optical bench rail (BENCH_RAIL_TOP_Y = -10.5) so wide
      // extended-source beams never pierce through the rail and ruler.
      const minBeamY = -10.25;
      const positions: number[] = [];
      const indices: number[] = [];
      for (let i = 0; i <= segs; i++) {
        const ang = (i / segs) * Math.PI * 2;
        const cy = Math.cos(ang);
        const sz = Math.sin(ang);
        positions.push(xA, Math.max(minBeamY, cA.x + rA * cy), cA.y + rA * sz);
        positions.push(xB, Math.max(minBeamY, cB.x + rB * cy), cB.y + rB * sz);
      }
      for (let i = 0; i < segs; i++) {
        const i0 = i * 2;
        indices.push(i0, i0 + 1, i0 + 2, i0 + 2, i0 + 1, i0 + 3);
      }
      const geo = new BufferGeometry();
      geo.setAttribute('position', new Float32BufferAttribute(positions, 3));
      geo.setIndex(indices);
      geo.computeVertexNormals();
      const mat = getCachedBeamMat(0xfff3d6, opacity * 1.15, 1.5);
      coneGroup.add(new Mesh(geo, mat));
    };

    // Extended circular luminous surface (e.g. uniform backlight disk):
    // Cover the entire luminous face on the left and the exact convex-polygon ray envelope
    // across occluderMode 0 (clear), 1 (half-card), and 2 ("1"-shaped window).
    if (sourceRadiusCm > 0.05) {
      const ySrcTop = objectTipYCm + sourceRadiusCm;
      const ySrcBot = objectTipYCm - sourceRadiusCm;
      const yLensTop = lensOffsetYCm + rCone;
      const yLensBot = lensOffsetYCm - rCone;
      const minBeamY = -10.25;

      const renderSegments = (segs: readonly BeamEnvelopeSegment[], asPlanar: boolean, opacity: number) => {
        for (const s of segs) {
          if (asPlanar) {
            addPlanarBeamQuad(
              s.xA,
              Math.max(minBeamY, s.yMaxA),
              Math.max(minBeamY, s.yMinA),
              s.xB,
              Math.max(minBeamY, s.yMaxB),
              Math.max(minBeamY, s.yMinB),
              0xffedd5,
              opacity,
              0.01,
            );
          } else {
            buildConeSlice(
              s.xA,
              new Vector2(0.5 * (s.yMinA + s.yMaxA), 0),
              Math.max(0.04, 0.5 * (s.yMaxA - s.yMinA)),
              s.xB,
              new Vector2(0.5 * (s.yMinB + s.yMaxB), 0),
              Math.max(0.04, 0.5 * (s.yMaxB - s.yMinB)),
              opacity,
            );
          }
        }
      };

      const passingPolys = computeExtendedDiskPassingPolygons({
        objectDistanceCm: safeU,
        sourceYCm: objectTipYCm,
        sourceRadiusCm,
        lensRadiusCm,
        lensOffsetYCm,
        focalLengthCm: safeF,
        screenXCm,
        occluderMode,
        occluderXCm,
        occluderOffsetYCm,
        halfCardHeightCm: HALF_CARD_HEIGHT_CM,
      });

      const occActiveLeft = occluderMode !== 0 && occluderXCm > -safeU + 0.1 && occluderXCm <= 0.05;
      const occActiveRight = occluderMode !== 0 && occluderXCm > 0.05 && occluderXCm < screenXCm - 0.1;

      if (occluderMode === 1 && occActiveLeft) {
        if (occluderXCm < -0.05) {
          const t = Math.max(0.02, (occluderXCm + safeU) / safeU);
          const yOccTop = ySrcTop + t * (yLensTop - ySrcTop);
          const yOccBot = ySrcBot + t * (yLensBot - ySrcBot);
          const yCut = lensOffsetYCm + occluderOffsetYCm;
          const yCardTop = yCut + HALF_CARD_HEIGHT_CM;
          if (yOccTop > yCut + 0.05) {
            addPlanarBeamQuad(
              -safeU,
              ySrcTop,
              ySrcBot,
              occluderXCm,
              Math.min(yOccTop, yCardTop),
              Math.max(yOccBot, yCut),
              0xfb923c,
              0.14,
              0.01,
            );
          }
          for (const poly of passingPolys) {
            let ySMin = Number.POSITIVE_INFINITY;
            let ySMax = Number.NEGATIVE_INFINITY;
            let yOMin = Number.POSITIVE_INFINITY;
            let yOMax = Number.NEGATIVE_INFINITY;
            let yLMin = Number.POSITIVE_INFINITY;
            let yLMax = Number.NEGATIVE_INFINITY;
            for (const r of poly) {
              if (r.yS < ySMin) ySMin = r.yS;
              if (r.yS > ySMax) ySMax = r.yS;
              const yO = r.yS + t * (r.yL - r.yS);
              if (yO < yOMin) yOMin = yO;
              if (yO > yOMax) yOMax = yO;
              if (r.yL < yLMin) yLMin = r.yL;
              if (r.yL > yLMax) yLMax = r.yL;
            }
            addPlanarBeamQuad(-safeU, ySMax, ySMin, occluderXCm, yOMax, yOMin, 0xffedd5, 0.16, 0.01);
            addPlanarBeamQuad(occluderXCm, yOMax, yOMin, 0, yLMax, yLMin, 0xffedd5, 0.18, 0.01);
          }
        } else {
          addPlanarBeamQuad(-safeU, ySrcTop, ySrcBot, 0, yLensTop, yLensBot, 0xffedd5, 0.16, 0.01);
        }
        for (const poly of passingPolys) {
          renderSegments(buildEnvelopeSegmentsForRays(0, screenXCm, poly), true, 0.18);
        }
        return;
      }

      if (occluderMode === 2 && occActiveLeft && occluderXCm < -0.05) {
        const holeR = ONE_OCCLUDER_SPEC.holeRadiusCm;
        buildConeSlice(
          -safeU,
          new Vector2(objectTipYCm, 0),
          sourceRadiusCm,
          occluderXCm,
          new Vector2(occluderOffsetYCm, 0),
          holeR,
          0.14,
        );
        for (const poly of passingPolys) {
          let yLMin = Number.POSITIVE_INFINITY;
          let yLMax = Number.NEGATIVE_INFINITY;
          for (const r of poly) {
            if (r.yL < yLMin) yLMin = r.yL;
            if (r.yL > yLMax) yLMax = r.yL;
          }
          buildConeSlice(
            occluderXCm,
            new Vector2(occluderOffsetYCm, 0),
            holeR,
            0,
            new Vector2(0.5 * (yLMin + yLMax), 0),
            Math.max(0.08, 0.5 * (yLMax - yLMin)),
            0.16,
          );
          renderSegments(buildEnvelopeSegmentsForRays(0, screenXCm, poly), false, 0.15);
        }
        return;
      }

      buildConeSlice(-safeU, new Vector2(objectTipYCm, 0), sourceRadiusCm, 0, new Vector2(lensOffsetYCm, 0), rCone, 0.14);
      if (occActiveRight) {
        const unoccludedPolys = computeExtendedDiskPassingPolygons({
          objectDistanceCm: safeU,
          sourceYCm: objectTipYCm,
          sourceRadiusCm,
          lensRadiusCm,
          lensOffsetYCm,
          focalLengthCm: safeF,
          screenXCm,
          occluderMode: 0,
          occluderXCm: 0,
          occluderOffsetYCm: 0,
          halfCardHeightCm: HALF_CARD_HEIGHT_CM,
        });
        for (const poly of unoccludedPolys) {
          renderSegments(buildEnvelopeSegmentsForRays(0, occluderXCm, poly), false, 0.14);
        }
        for (const poly of passingPolys) {
          renderSegments(buildEnvelopeSegmentsForRays(occluderXCm, screenXCm, poly), occluderMode === 1, 0.15);
        }
      } else {
        for (const poly of passingPolys) {
          renderSegments(buildEnvelopeSegmentsForRays(0, screenXCm, poly), false, 0.14);
        }
      }
      return;
    }

    if (occluderMode === 1 && occluderXCm <= 0.05 && occluderXCm > -safeU + 0.2) {
      const yCut = lensOffsetYCm + occluderOffsetYCm;
      const yCardTop = yCut + HALF_CARD_HEIGHT_CM;
      const yLensMin = lensOffsetYCm - rCone;
      const yLensMax = lensOffsetYCm + rCone;
      const fracOcc = (occluderXCm + safeU) / safeU;
      const safeFracOcc = Math.max(0.02, fracOcc);
      const yLensCardBot = objectTipYCm + (yCut - objectTipYCm) / safeFracOcc;
      const yLensCardTop = objectTipYCm + (yCardTop - objectTipYCm) / safeFracOcc;

      const { passing, blocked } = splitIntervalByBlockers(yLensMin, yLensMax, [[yLensCardBot, yLensCardTop]]);
      for (const [yBlkMin, yBlkMax] of blocked) {
        const yOccTop = objectTipYCm + fracOcc * (yBlkMax - objectTipYCm);
        const yOccBot = objectTipYCm + fracOcc * (yBlkMin - objectTipYCm);
        addPlanarBeamQuad(
          -safeU,
          objectTipYCm + 0.04,
          objectTipYCm - 0.04,
          occluderXCm,
          yOccTop,
          yOccBot,
          0xfb923c,
          0.14,
          0.01,
        );
      }

      const diff = safeU - safeF;
      const hasRealFocus = diff > 1e-4;
      const v = hasRealFocus ? (safeU * safeF) / diff : Number.POSITIVE_INFINITY;

      for (const [yPassMin, yPassMax] of passing) {
        addPlanarBeamQuad(
          -safeU,
          objectTipYCm + 0.04,
          objectTipYCm - 0.04,
          0,
          yPassMax,
          yPassMin,
          0xffedd5,
          0.16,
          0.01,
        );

        const mOutTop = (yPassMax - objectTipYCm) / safeU - (yPassMax - lensOffsetYCm) / safeF;
        const mOutBot = (yPassMin - objectTipYCm) / safeU - (yPassMin - lensOffsetYCm) / safeF;
        const yRightTop = (x: number) => yPassMax + mOutTop * x;
        const yRightBot = (x: number) => yPassMin + mOutBot * x;

        if (hasRealFocus && v > 0.5 && v < screenXCm - 0.1) {
          const yFocus = yRightTop(v);
          addPlanarBeamQuad(0, yPassMax, yPassMin, v, yFocus + 0.04, yFocus - 0.04, 0xffedd5, 0.18, 0.01);
          addPlanarBeamQuad(
            v,
            yFocus + 0.04,
            yFocus - 0.04,
            screenXCm,
            yRightBot(screenXCm),
            yRightTop(screenXCm),
            0xffedd5,
            0.11,
            0.01,
          );
        } else {
          addPlanarBeamQuad(0, yPassMax, yPassMin, screenXCm, yRightTop(screenXCm), yRightBot(screenXCm), 0xffedd5, 0.15, 0.01);
        }
      }
      return;
    }

    // Mode 2 ("1"-shaped perforated board) on left side of lens: clip cone through the circular window
    if (occluderMode === 2 && occluderXCm < -0.05 && occluderXCm > -safeU + 0.2) {
      const holeR = ONE_OCCLUDER_SPEC.holeRadiusCm;
      const winBot = occluderOffsetYCm - holeR;
      const winTop = occluderOffsetYCm + holeR;
      const plateBot = occluderOffsetYCm - ONE_OCCLUDER_SPEC.plateHalfHeightCm;
      const plateTop = occluderOffsetYCm + ONE_OCCLUDER_SPEC.plateHalfHeightCm;
      const yLensMin = lensOffsetYCm - rCone;
      const yLensMax = lensOffsetYCm + rCone;
      const fracOcc = Math.max(0.02, (occluderXCm + safeU) / safeU);
      const yLensPlateBot = objectTipYCm + (plateBot - objectTipYCm) / fracOcc;
      const yLensWinBot = objectTipYCm + (winBot - objectTipYCm) / fracOcc;
      const yLensWinTop = objectTipYCm + (winTop - objectTipYCm) / fracOcc;
      const yLensPlateTop = objectTipYCm + (plateTop - objectTipYCm) / fracOcc;

      const { passing, blocked } = splitIntervalByBlockers(yLensMin, yLensMax, [
        [yLensPlateBot, yLensWinBot],
        [yLensWinTop, yLensPlateTop],
      ]);
      for (const [yBlkMin, yBlkMax] of blocked) {
        const yOccTop = objectTipYCm + fracOcc * (yBlkMax - objectTipYCm);
        const yOccBot = objectTipYCm + fracOcc * (yBlkMin - objectTipYCm);
        addPlanarBeamQuad(
          -safeU,
          objectTipYCm + 0.04,
          objectTipYCm - 0.04,
          occluderXCm,
          yOccTop,
          yOccBot,
          0xfb923c,
          0.16,
          0.01,
        );
      }

      const diff = safeU - safeF;
      const hasRealFocus = diff > 1e-4;
      const v = hasRealFocus ? (safeU * safeF) / diff : Number.POSITIVE_INFINITY;

      for (const [yPassMin, yPassMax] of passing) {
        addPlanarBeamQuad(
          -safeU,
          objectTipYCm + 0.04,
          objectTipYCm - 0.04,
          0,
          yPassMax,
          yPassMin,
          0xffedd5,
          0.2,
          0.01,
        );
        const mOutTop = (yPassMax - objectTipYCm) / safeU - (yPassMax - lensOffsetYCm) / safeF;
        const mOutBot = (yPassMin - objectTipYCm) / safeU - (yPassMin - lensOffsetYCm) / safeF;
        const yRightTop = (x: number) => yPassMax + mOutTop * x;
        const yRightBot = (x: number) => yPassMin + mOutBot * x;
        if (hasRealFocus && v > 0.5 && v < screenXCm - 0.1) {
          const yFocus = yRightTop(v);
          addPlanarBeamQuad(0, yPassMax, yPassMin, v, yFocus + 0.04, yFocus - 0.04, 0xffedd5, 0.21, 0.01);
          addPlanarBeamQuad(
            v,
            yFocus + 0.04,
            yFocus - 0.04,
            screenXCm,
            yRightBot(screenXCm),
            yRightTop(screenXCm),
            0xffedd5,
            0.14,
            0.01,
          );
        } else {
          addPlanarBeamQuad(0, yPassMax, yPassMin, screenXCm, yRightTop(screenXCm), yRightBot(screenXCm), 0xffedd5, 0.18, 0.01);
        }
      }
      return;
    }

    // Mode 2 ("1"-shaped perforated board) at lens plane or right side: clip cone through the circular window
    // instead of letting the translucent cone blast through the solid outer black plate.
    if (occluderMode === 2 && occluderXCm >= -0.05 && occluderXCm < screenXCm - 0.1) {
      const holeR = ONE_OCCLUDER_SPEC.holeRadiusCm;
      const winBot = occluderOffsetYCm - holeR;
      const winTop = occluderOffsetYCm + holeR;
      const plateBot = occluderOffsetYCm - ONE_OCCLUDER_SPEC.plateHalfHeightCm;
      const plateTop = occluderOffsetYCm + ONE_OCCLUDER_SPEC.plateHalfHeightCm;
      const yLensMin = lensOffsetYCm - rCone;
      const yLensMax = lensOffsetYCm + rCone;
      const diff2 = safeU - safeF;
      const hasReal2 = diff2 > 1e-4;
      const v2 = hasReal2 ? (safeU * safeF) / diff2 : Number.POSITIVE_INFINITY;

      // Map a ray starting at (-safeU, objectTipYCm) passing lens at yL to its Y at x >= 0
      const slopeOut = (yL: number) => (yL - objectTipYCm) / safeU - (yL - lensOffsetYCm) / safeF;
      const yAtX = (yL: number, x: number) => yL + slopeOut(yL) * x;

      // Compute lens-space interval of rays blocked by the opaque outer plate around the window
      const rawPlateBlockers: Array<[number, number]> = [
        [plateBot, winBot],
        [winTop, plateTop],
      ];
      let lensBlockers: Array<[number, number]>;
      if (occluderXCm <= 0.05) {
        lensBlockers = rawPlateBlockers;
      } else {
        // yAtX(yL, xOcc) = a * yL + b where a = 1 + xOcc*(1/safeU - 1/safeF)
        const a = 1 + occluderXCm * (1 / safeU - 1 / safeF);
        const b = occluderXCm * (-objectTipYCm / safeU + lensOffsetYCm / safeF);
        if (Math.abs(a) < 1e-4) {
          const hitBlocked = rawPlateBlockers.some(([lo, hi]) => b >= lo && b <= hi);
          lensBlockers = hitBlocked ? [[yLensMin, yLensMax]] : [];
        } else {
          lensBlockers = rawPlateBlockers.map(([lo, hi]) => {
            const lA = (lo - b) / a;
            const lB = (hi - b) / a;
            return [Math.min(lA, lB), Math.max(lA, lB)];
          });
        }
      }

      const { passing, blocked } = splitIntervalByBlockers(yLensMin, yLensMax, lensBlockers);
      addPlanarBeamQuad(-safeU, objectTipYCm + 0.04, objectTipYCm - 0.04, 0, yLensMax, yLensMin, 0xffedd5, 0.14, 0.01);
      for (const [yLo, yHi] of blocked) {
        if (occluderXCm > 0.05) {
          addPlanarBeamQuad(0, yHi, yLo, occluderXCm, yAtX(yHi, occluderXCm), yAtX(yLo, occluderXCm), 0xfb923c, 0.12, 0.01);
        }
      }
      for (const [yLo, yHi] of passing) {
        if (hasReal2 && v2 > 0.5 && v2 < screenXCm - 0.1) {
          const yFoc = yAtX(yHi, v2);
          addPlanarBeamQuad(0, yHi, yLo, v2, yFoc + 0.04, yFoc - 0.04, 0xffedd5, 0.16, 0.01);
          addPlanarBeamQuad(v2, yFoc + 0.04, yFoc - 0.04, screenXCm, yAtX(yLo, screenXCm), yAtX(yHi, screenXCm), 0xffedd5, 0.10, 0.01);
        } else {
          addPlanarBeamQuad(0, yHi, yLo, screenXCm, yAtX(yHi, screenXCm), yAtX(yLo, screenXCm), 0xffedd5, 0.14, 0.01);
        }
      }
      return;
    }

    // (Extended circular luminous surface already handled at top of updateLightCone)
    buildConeSlice(-safeU, new Vector2(objectTipYCm, 0), 0.08, 0, new Vector2(lensOffsetYCm, 0), rCone, 0.14);

    const mCenter = (lensOffsetYCm - objectTipYCm) / safeU;
    const yTopRightAt = (x: number) => {
      const yLens = lensOffsetYCm + rCone;
      const mOut = (yLens - objectTipYCm) / safeU - rCone / safeF;
      return yLens + mOut * x;
    };
    const yBotRightAt = (x: number) => {
      const yLens = lensOffsetYCm - rCone;
      const mOut = (yLens - objectTipYCm) / safeU + rCone / safeF;
      return yLens + mOut * x;
    };

    const yScreenCenter = lensOffsetYCm + mCenter * screenXCm;
    const rAtScreen = 0.5 * Math.abs(yTopRightAt(screenXCm) - yBotRightAt(screenXCm));

    const diff = safeU - safeF;
    if (diff > 1e-4) {
      const v = (safeU * safeF) / diff;
      if (v > 0.5 && v < screenXCm - 0.1) {
        const yFocus = lensOffsetYCm + mCenter * v;
        buildConeSlice(0, new Vector2(lensOffsetYCm, 0), rCone, v, new Vector2(yFocus, 0), 0.08, 0.17);
        buildConeSlice(v, new Vector2(yFocus, 0), 0.08, screenXCm, new Vector2(yScreenCenter, 0), rAtScreen, 0.12);
        return;
      }
    }
    buildConeSlice(0, new Vector2(lensOffsetYCm, 0), rCone, screenXCm, new Vector2(yScreenCenter, 0), rAtScreen, 0.14);
  };

  const updateOcclusionBlindZone = (params: {
    occluderMode: number;
    occluderXCm: number;
    occluderOffsetYCm: number;
    lensRadiusCm: number;
    lensOffsetYCm: number;
    visible: boolean;
  }) => {
    blindZoneBatch.clear();
    const { occluderMode, occluderXCm, occluderOffsetYCm, lensRadiusCm, lensOffsetYCm, visible } = params;
    const active = visible && occluderMode === 1 && occluderXCm < -0.45;
    blindZoneGroup.visible = active;
    if (!active) return;

    const yCut = lensOffsetYCm + occluderOffsetYCm;
    const yCardTop = yCut + HALF_CARD_HEIGHT_CM;
    const yLensBot = lensOffsetYCm - lensRadiusCm;
    const yLensTop = lensOffsetYCm + lensRadiusCm;

    const slopeLower = (yCut - yLensBot) / occluderXCm;
    const slopeUpper = (yCardTop - yLensTop) / occluderXCm;

    // Intersect boundary rays cleanly with the stage box [xLeft, 0] x [yMin, yMax] WITHOUT altering ray slope!
    const xLeft = BENCH_MIN_X_CM - 4;
    const yMin = BENCH_TOP_CLIP_Y;
    const yMax = 18;
    const clipBoundaryRay = (yAtLens: number, slope: number): { x: number; y: number } => {
      let x = xLeft;
      let y = yAtLens + slope * x;
      if (y > yMax && Math.abs(slope) > 1e-6) {
        x = (yMax - yAtLens) / slope;
        y = yMax;
      } else if (y < yMin && Math.abs(slope) > 1e-6) {
        x = (yMin - yAtLens) / slope;
        y = yMin;
      }
      if (x > occluderXCm) {
        x = occluderXCm;
        y = yAtLens + slope * x;
      }
      return { x, y };
    };

    const endLower = clipBoundaryRay(yLensBot, slopeLower);
    const endUpper = clipBoundaryRay(yLensTop, slopeUpper);

    // Build exact convex polygon traversing the stage box boundary in order:
    // bottom edge (y = yMin, rank 0) -> left edge (x = xLeft, rank 1) -> top edge (y = yMax, rank 2),
    // inserting every traversed box corner ([xLeft, yMin], [xLeft, yMax]) and deduplicating adjacent points.
    const EDGE_EPS = 1e-3;
    const boundaryEdgeRank = (pt: { x: number; y: number }): 0 | 1 | 2 => {
      if (pt.y <= yMin + EDGE_EPS && pt.x > xLeft + EDGE_EPS) return 0;
      if (pt.x <= xLeft + EDGE_EPS) return 1;
      if (pt.y >= yMax - EDGE_EPS) return 2;
      return 1;
    };
    const eLow = boundaryEdgeRank(endLower);
    const eHigh = boundaryEdgeRank(endUpper);
    const rawPts: Array<[number, number]> = [
      [occluderXCm, yCut],
      [endLower.x, endLower.y],
    ];
    if (eLow < 1 && eHigh >= 1) {
      rawPts.push([xLeft, yMin]);
    }
    if (eLow < 2 && eHigh >= 2) {
      rawPts.push([xLeft, yMax]);
    }
    rawPts.push([endUpper.x, endUpper.y], [occluderXCm, yCardTop]);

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

    if (polyPts.length >= 3) {
      const positions: number[] = [];
      for (const [px, py] of polyPts) {
        positions.push(px, py, -0.06);
      }
      const indices: number[] = [];
      for (let i = 1; i < polyPts.length - 1; i++) {
        indices.push(0, i, i + 1);
      }
      const polyGeo = new BufferGeometry();
      polyGeo.setAttribute('position', new Float32BufferAttribute(positions, 3));
      polyGeo.setIndex(indices);
      const polyMat = new MeshBasicMaterial({
        color: 0x0f172a,
        transparent: true,
        opacity: 0.56,
        depthWrite: false,
        side: DoubleSide,
      });
      blindZoneGroup.add(new Mesh(polyGeo, polyMat));
    }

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
  };

  const dispose = () => {
    raysBatch.dispose();
    clearConeGroup();
    beamMatCache.forEach((m) => m.dispose());
    beamMatCache.clear();
    blindZoneBatch.dispose();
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
