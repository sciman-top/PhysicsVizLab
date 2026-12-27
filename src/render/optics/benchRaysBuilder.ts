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
  SphereGeometry,
  Vector2,
  Vector3,
} from 'three';
import { BENCH_MIN_X_CM, SCREEN_SIZE_CM } from '../../domain/optics/presets';
import type { OcclusionClippedRay } from '../../domain/optics/principalRayOcclusion';
import type { PrincipalRay3D } from '../../domain/optics/thinLens3d';
import { createRayBatchBuilder, HALF_CARD_HEIGHT_CM } from './sharedOpticsPrimitives';

const RAY_COLORS: Record<PrincipalRay3D['kind'], number> = {
  parallel: 0xffe600,
  center: 0x00e5ff,
  focal: 0xff4d8d,
};

export interface BenchRaysController {
  updatePrincipalRays: (
    rays: readonly OcclusionClippedRay[],
    screenXCm: number,
    isFrosted: boolean,
    visible: boolean,
    screenOffsetYCm?: number,
  ) => void;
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
  const coneBatch = createRayBatchBuilder(coneGroup);
  const blindZoneBatch = createRayBatchBuilder(blindZoneGroup);

  const addRayTube = (a: Vector3, b: Vector3, colorHex: number, radius = 0.135) =>
    raysBatch.addTube(a, b, colorHex, radius);

  const addDashedLine = (a: Vector3, b: Vector3, colorHex: number) =>
    raysBatch.addDashed(a, b, colorHex, { dashSize: 1.0, gapSize: 0.6, opacity: 0.86 });

  const updatePrincipalRays = (
    rays: readonly OcclusionClippedRay[],
    screenXCm: number,
    _isFrosted: boolean,
    visible: boolean,
    screenOffsetYCm = 0,
  ) => {
    raysBatch.clear();
    raysGroup.visible = visible;
    if (!visible) return;

    for (const ray of rays) {
      const hex = RAY_COLORS[ray.kind];
      const p0 = new Vector3(ray.incident[0].x, ray.incident[0].y, ray.incident[0].z);
      const pHit = new Vector3(ray.incident[1].x, ray.incident[1].y, ray.incident[1].z);

      if (ray.refracted === null) {
        // An occluder absorbed this ray at or before the lens plane: only the incident segment exists.
        addRayTube(p0, pHit, hex, 0.135);
        raysBatch.addArrowCone(p0, pHit, hex, { t: 0.52, radius: 0.34, length: 0.92 });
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

      addRayTube(p0, pHit, hex, 0.135);
      raysBatch.addArrowCone(p0, pHit, hex, { t: 0.52, radius: 0.34, length: 0.92 });
      addRayTube(pHit, pEnd, hex, 0.135);
      raysBatch.addArrowCone(pHit, pEnd, hex, { t: 0.48, radius: 0.34, length: 0.92 });

      if (ray.virtualExtension) {
        const v0 = new Vector3(ray.virtualExtension[0].x, ray.virtualExtension[0].y, 0);
        const v1 = new Vector3(ray.virtualExtension[1].x, ray.virtualExtension[1].y, 0);
        addDashedLine(v0, v1, hex);
      }
      if (ray.focalGuideExtension) {
        const g0 = new Vector3(ray.focalGuideExtension[0].x, ray.focalGuideExtension[0].y, 0);
        const g1 = new Vector3(ray.focalGuideExtension[1].x, ray.focalGuideExtension[1].y, 0);
        addDashedLine(g0, g1, hex);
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

    const edgeDot = new Mesh(
      new SphereGeometry(0.22, 14, 14),
      new MeshBasicMaterial({ color: 0xfacc15 }),
    );
    edgeDot.position.set(xOcc, yB, 0);
    raysGroup.add(edgeDot);

    const dxToSrc = -uSrc - xOcc;
    const dxToLens = 0 - xOcc;
    if (dxToSrc >= -0.05 || dxToLens <= 0.05) return;

    const mSrcMin = (srcMaxYCm - yB) / dxToSrc;
    const mSrcMax = (srcMinYCm - yB) / dxToSrc;
    const rEff = lensRadiusCm * 0.92;
    const mLensMin = (lensOffsetYCm - rEff - yB) / dxToLens;
    const mLensMax = (lensOffsetYCm + rEff - yB) / dxToLens;

    const mMin = Math.max(mSrcMin, mLensMin);
    const mMax = Math.min(mSrcMax, mLensMax);
    if (mMax <= mMin + 1e-4) return;

    const chosen: Array<{ m: number; hex: number }> = [];
    const tryAdd = (m: number, hex: number) => {
      if (m >= mMin && m <= mMax && chosen.every((c) => Math.abs(c.m - m) > 0.02)) {
        chosen.push({ m, hex });
      }
    };
    tryAdd(0, 0xfbbf24);
    tryAdd((lensOffsetYCm - yB) / dxToLens, 0x2dd4bf);
    if (Math.abs(-f - xOcc) > 0.25) {
      tryAdd((lensOffsetYCm - yB) / (-f - xOcc), 0xfb7185);
    }

    const targetCount = Math.min(3, Math.max(2, maxRays));
    const fallbackFracs = [0.08, 0.92, 0.5];
    for (const frac of fallbackFracs) {
      if (chosen.length >= targetCount) break;
      const mFallback = mMin + frac * (mMax - mMin);
      tryAdd(mFallback, 0xf97316);
    }

    for (const { m, hex } of chosen.slice(0, targetCount)) {
      const ySrc = yB + m * dxToSrc;
      const yLens = yB + m * dxToLens;
      const mOut = m - (yLens - lensOffsetYCm) / f;
      const pSrc = new Vector3(-uSrc, ySrc, 0);
      const pEdge = new Vector3(xOcc, yB, 0);
      const pLens = new Vector3(0, yLens, 0);
      const yAtScreen = yLens + mOut * screenXCm;
      const pScreen = new Vector3(screenXCm, yAtScreen, 0);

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
      if (occluderMode === 1) return yAtOcc - lensOffsetYCm >= occluderOffsetYCm;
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
        addRayTube(p0, new Vector3(occluderXCm, yIn, 0), rayHex, 0.06);
        return;
      }

      addRayTube(p0, pLens, rayHex, 0.062);

      if (occluderMode !== 0 && Math.abs(occluderXCm) <= 0.01 && hitsOcc(yIn)) {
        return;
      }

      const slopeOut = (focusPt.y - yIn) / safeF;
      const yAtScreen = yIn + slopeOut * screenFrontX;

      if (occluderMode !== 0 && occluderXCm > 0.01 && occluderXCm < screenFrontX - 0.01) {
        const yAtOcc = yIn + slopeOut * occluderXCm;
        if (hitsOcc(yAtOcc)) {
          addRayTube(pLens, new Vector3(occluderXCm, yAtOcc, 0), rayHex, 0.062);
          return;
        }
      }

      addRayTube(pLens, new Vector3(screenFrontX, yAtScreen, 0), rayHex, 0.062);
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

  const updateCollimatedBeam = (
    lensRadiusCm: number,
    lensOffsetYCm: number,
    focalLengthCm: number,
    screenXCm: number,
    visible: boolean,
  ) => {
    coneBatch.clear();
    coneGroup.visible = visible;
    if (!visible) return;

    const rCone = lensRadiusCm * 0.9;
    const xStart = BENCH_MIN_X_CM - 14;
    const screenFrontX = screenXCm - 0.08;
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
      const mat = new MeshBasicMaterial({
        color: 0xfef3c7,
        transparent: true,
        opacity,
        depthWrite: false,
        side: DoubleSide,
        blending: AdditiveBlending,
      });
      coneGroup.add(new Mesh(geo, mat));
    };

    buildBeamSlice(xStart, rCone, 0, rCone, 0.075);

    if (screenFrontX > focalLengthCm + 0.1) {
      buildBeamSlice(0, rCone, focalLengthCm, 0.08, 0.09);
      const rAtScreen = rCone * ((screenFrontX - focalLengthCm) / focalLengthCm);
      buildBeamSlice(focalLengthCm, 0.08, screenFrontX, rAtScreen, 0.06);
    } else {
      const rAtScreen = Math.max(0.08, rCone * (1 - screenFrontX / focalLengthCm));
      buildBeamSlice(0, rCone, screenFrontX, rAtScreen, 0.085);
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
  ) => {
    coneBatch.clear();
    coneGroup.visible = visible;
    if (!visible) return;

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
      const positions: number[] = [];
      const indices: number[] = [];
      for (let i = 0; i <= segs; i++) {
        const ang = (i / segs) * Math.PI * 2;
        const cy = Math.cos(ang);
        const sz = Math.sin(ang);
        positions.push(xA, cA.x + rA * cy, cA.y + rA * sz);
        positions.push(xB, cB.x + rB * cy, cB.y + rB * sz);
      }
      for (let i = 0; i < segs; i++) {
        const i0 = i * 2;
        indices.push(i0, i0 + 1, i0 + 2, i0 + 2, i0 + 1, i0 + 3);
      }
      const geo = new BufferGeometry();
      geo.setAttribute('position', new Float32BufferAttribute(positions, 3));
      geo.setIndex(indices);
      const mat = new MeshBasicMaterial({
        color: 0xffedd5,
        transparent: true,
        opacity: opacity * 0.56,
        depthWrite: false,
        side: DoubleSide,
        blending: AdditiveBlending,
      });
      coneGroup.add(new Mesh(geo, mat));
    };

    const buildPlanarBeamQuad = (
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
      const positions = new Float32Array([
        xA, yABot, zOff,
        xA, yATop, zOff,
        xB, yBTop, zOff,
        xB, yBBot, zOff,
      ]);
      const geo = new BufferGeometry();
      geo.setAttribute('position', new Float32BufferAttribute(positions, 3));
      geo.setIndex([0, 1, 2, 0, 2, 3]);
      const mat = new MeshBasicMaterial({
        color: hex,
        transparent: true,
        opacity,
        depthWrite: false,
        side: DoubleSide,
        blending: AdditiveBlending,
      });
      coneGroup.add(new Mesh(geo, mat));
    };

    if (occluderMode === 1 && occluderXCm <= 0.05 && occluderXCm > -objectDistanceCm + 0.2) {
      const yCut = lensOffsetYCm + occluderOffsetYCm;
      const yLensMin = lensOffsetYCm - rCone;
      const yLensMax = lensOffsetYCm + rCone;
      const fracOcc = (occluderXCm + objectDistanceCm) / Math.max(0.1, objectDistanceCm);
      const yLensPassMax = Math.min(yLensMax, objectTipYCm + (yCut - objectTipYCm) / Math.max(0.02, fracOcc));

      const yBlockedLensMin = Math.max(yLensMin, yLensPassMax);
      if (yLensMax > yBlockedLensMin + 0.02) {
        const yOccTop = objectTipYCm + fracOcc * (yLensMax - objectTipYCm);
        const yOccBot = objectTipYCm + fracOcc * (yBlockedLensMin - objectTipYCm);
        buildPlanarBeamQuad(-objectDistanceCm, objectTipYCm + 0.04, objectTipYCm - 0.04, occluderXCm, yOccTop, yOccBot, 0xfb923c, 0.14, 0.01);
      }

      if (yLensPassMax > yLensMin + 0.02) {
        buildPlanarBeamQuad(-objectDistanceCm, objectTipYCm + 0.04, objectTipYCm - 0.04, 0, yLensPassMax, yLensMin, 0xffedd5, 0.16, 0.01);

        const mOutTop = (yLensPassMax - objectTipYCm) / objectDistanceCm - (yLensPassMax - lensOffsetYCm) / focalLengthCm;
        const mOutBot = (yLensMin - objectTipYCm) / objectDistanceCm - (yLensMin - lensOffsetYCm) / focalLengthCm;
        const yRightTop = (x: number) => yLensPassMax + mOutTop * x;
        const yRightBot = (x: number) => yLensMin + mOutBot * x;

        const diff = objectDistanceCm - focalLengthCm;
        if (diff > 1e-4) {
          const v = (objectDistanceCm * focalLengthCm) / diff;
          if (v > 0.5 && v < screenXCm - 0.1) {
            const yFocus = yRightTop(v);
            buildPlanarBeamQuad(0, yLensPassMax, yLensMin, v, yFocus + 0.04, yFocus - 0.04, 0xffedd5, 0.18, 0.01);
            buildPlanarBeamQuad(v, yFocus + 0.04, yFocus - 0.04, screenXCm, yRightBot(screenXCm), yRightTop(screenXCm), 0xffedd5, 0.11, 0.01);
            return;
          }
        }
        buildPlanarBeamQuad(0, yLensPassMax, yLensMin, screenXCm, yRightTop(screenXCm), yRightBot(screenXCm), 0xffedd5, 0.15, 0.01);
      }
      return;
    }

    buildConeSlice(-objectDistanceCm, new Vector2(objectTipYCm, 0), 0.08, 0, new Vector2(lensOffsetYCm, 0), rCone, 0.07);

    const mCenter = (lensOffsetYCm - objectTipYCm) / objectDistanceCm;
    const yTopRightAt = (x: number) => {
      const yLens = lensOffsetYCm + rCone;
      const mOut = (yLens - objectTipYCm) / objectDistanceCm - rCone / focalLengthCm;
      return yLens + mOut * x;
    };
    const yBotRightAt = (x: number) => {
      const yLens = lensOffsetYCm - rCone;
      const mOut = (yLens - objectTipYCm) / objectDistanceCm + rCone / focalLengthCm;
      return yLens + mOut * x;
    };

    const yScreenCenter = lensOffsetYCm + mCenter * screenXCm;
    const rAtScreen = 0.5 * Math.abs(yTopRightAt(screenXCm) - yBotRightAt(screenXCm));

    const diff = objectDistanceCm - focalLengthCm;
    if (diff > 1e-4) {
      const v = (objectDistanceCm * focalLengthCm) / diff;
      if (v > 0.5 && v < screenXCm - 0.1) {
        const yFocus = lensOffsetYCm + mCenter * v;
        buildConeSlice(0, new Vector2(lensOffsetYCm, 0), rCone, v, new Vector2(yFocus, 0), 0.08, 0.085);
        buildConeSlice(v, new Vector2(yFocus, 0), 0.08, screenXCm, new Vector2(yScreenCenter, 0), rAtScreen, 0.055);
        return;
      }
    }
    buildConeSlice(0, new Vector2(lensOffsetYCm, 0), rCone, screenXCm, new Vector2(yScreenCenter, 0), rAtScreen, 0.07);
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
    const yMin = -12;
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

    // Build exact convex quad/pentagon polygon bounded by the clipped boundary rays
    const polyPts: Array<[number, number]> = [
      [occluderXCm, yCut],
      [endLower.x, endLower.y],
    ];
    if (Math.abs(endLower.x - xLeft) > 1e-3 || Math.abs(endUpper.x - xLeft) > 1e-3) {
      if (endLower.y >= yMax - 1e-3 && endUpper.x < endLower.x) {
        polyPts.push([endUpper.x, yMax]);
      } else if (endUpper.y >= yMax - 1e-3 && endLower.x <= xLeft + 1e-3) {
        polyPts.push([xLeft, yMax]);
      }
    }
    polyPts.push([endUpper.x, endUpper.y], [occluderXCm, yCardTop]);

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
    coneBatch.dispose();
    blindZoneBatch.dispose();
  };

  return {
    updatePrincipalRays,
    updateOccluderEdgeRays,
    updateCollimatedRays,
    updateCollimatedBeam,
    updateLightCone,
    updateOcclusionBlindZone,
    dispose,
  };
}
