import { Group, Mesh, MeshBasicMaterial, Plane, Vector3, Vector4 } from 'three';
import {
  BENCH_MAX_X_CM,
  BENCH_MIN_X_CM,
  BENCH_SAFE_MAX_X_CM,
  BENCH_SAFE_MIN_X_CM,
  CANDLE_FLAME_HEIGHT_CM,
  DEFAULT_LENS_RADIUS_CM,
  DEFAULT_OCCLUDER_CARD_SIZE_CM,
  F_LED_CENTER_Y_CM,
  HALF_CARD_HALF_WIDTH_CM,
  ONE_OCCLUDER_SPEC,
  SPATIAL_IMAGE_MAX_DIST_CM,
} from '../../domain/optics/presets';
import {
  clampOccluderXCm,
  resolveEffectiveOpticalOccluderXCm,
  resolveIncidentOccluderVisualXCm,
} from '../../domain/optics/occlusionModel';
import { hasLeftOpticalOccluder } from '../../domain/optics/opticalCapabilities';
import { clipPrincipalRaysAtOccluder } from '../../domain/optics/principalRayOcclusion';
import {
  computePointSourceFanRays3D,
  computeThreePrincipalRays3D,
  evaluateCandleBurnDown,
  solveThinLensParaxial,
} from '../../domain/optics/thinLens3d';
import { isVideoRenderMode, type QualityTier } from '../qualityGovernor';
import type { BenchRaysController } from './benchRaysBuilder';
import { TIER_SAMPLE_COUNT, type ModeAAperturePass } from './modeAAperturePass';
import type { ConvexLensCanvasProps } from './modeATypes';
import { SPATIAL_APERTURE_OCCLUSION_GLSL } from './occluderGlsl';
import { LAYER_VIRTUAL_IMAGE } from './offscreenPasses';
import { BENCH_RAIL_TOP_Y, type OpticalBenchRig } from './opticalBenchBuilder';
import { computeGpuSourceLod } from './screenApertureShader';
import { HALF_CARD_HEIGHT_CM } from './sharedOpticsPrimitives';

export interface SpatialOcclusionUniforms {
  spatialOccA: { value: Vector4 };
  spatialOccB: { value: Vector4 };
}

/**
 * Installs bench-top clip plane, virtual-portal layer assignment, and continuous umbra/penumbra
 * aperture visibility uniforms onto all spatial-image materials once at rig initialization.
 */
export function installSpatialImageOcclusion(rig: OpticalBenchRig): SpatialOcclusionUniforms {
  const SPATIAL_BENCH_TOP_CLIP_Y = BENCH_RAIL_TOP_Y + 0.64;
  const benchTopClipPlane = new Plane(new Vector3(0, 1, 0), -SPATIAL_BENCH_TOP_CLIP_Y);
  const spatialClipPlanesBase = [benchTopClipPlane];
  const spatialOccA = { value: new Vector4(0, 1, 0, 1) };
  const spatialOccB = { value: new Vector4(0, 0, 0, 0) };

  const seen = new Set<MeshBasicMaterial>();
  rig.spatialImage.group.traverse((obj) => {
    obj.layers.set(LAYER_VIRTUAL_IMAGE);
    const m = (obj as Mesh).material;
    if (m && !Array.isArray(m) && !seen.has(m as MeshBasicMaterial)) {
      seen.add(m as MeshBasicMaterial);
      const mat = m as MeshBasicMaterial;
      mat.clippingPlanes = spatialClipPlanesBase;
      const shaderUniforms = (mat as unknown as { uniforms?: Record<string, unknown> }).uniforms;
      if (mat.type === 'ShaderMaterial' && shaderUniforms && 'uPvlSpatialOccA' in shaderUniforms) {
        shaderUniforms.uPvlSpatialOccA = spatialOccA;
        if ('uPvlSpatialOccB' in shaderUniforms) {
          shaderUniforms.uPvlSpatialOccB = spatialOccB;
        }
      } else if (mat.type !== 'ShaderMaterial') {
        const prevOnBeforeCompile = mat.onBeforeCompile;
        const prevCacheKey = mat.customProgramCacheKey?.bind(mat);
        mat.onBeforeCompile = (shader, r) => {
          prevOnBeforeCompile?.(shader, r);
          if (
            !shader.vertexShader.includes('#include <begin_vertex>') ||
            !shader.fragmentShader.includes('#include <tonemapping_fragment>')
          ) {
            return;
          }
          shader.uniforms.uPvlSpatialOccA = spatialOccA;
          shader.uniforms.uPvlSpatialOccB = spatialOccB;
          shader.vertexShader = shader.vertexShader
            .replace(
              '#include <common>',
              '#include <common>\nvarying float vPvlWorldY;\nvarying float vPvlWorldZ;',
            )
            .replace(
              '#include <begin_vertex>',
              '#include <begin_vertex>\n#ifdef USE_INSTANCING\nvec4 pvlWorldPos = modelMatrix * instanceMatrix * vec4(transformed, 1.0);\n#else\nvec4 pvlWorldPos = modelMatrix * vec4(transformed, 1.0);\n#endif\nvPvlWorldY = pvlWorldPos.y;\nvPvlWorldZ = pvlWorldPos.z;',
            );
          shader.fragmentShader = shader.fragmentShader
            .replace(
              '#include <common>',
              `#include <common>\n${SPATIAL_APERTURE_OCCLUSION_GLSL}\nvarying float vPvlWorldY;\nvarying float vPvlWorldZ;`,
            )
            .replace(
              '#include <tonemapping_fragment>',
              'float pvlOccVis = pvlSpatialApertureVisibility(vPvlWorldY, vPvlWorldZ);\nif (pvlOccVis <= 0.001) discard;\ngl_FragColor.a *= pvlOccVis;\n#include <tonemapping_fragment>',
            );
        };
        mat.customProgramCacheKey = () => `${prevCacheKey ? prevCacheKey() : mat.type}|pvl-spatial-occ-v4`;
      }
      mat.needsUpdate = true;
    }
  });

  return { spatialOccA, spatialOccB };
}

export interface ModeASceneSyncContext {
  rig: OpticalBenchRig;
  aperturePass: ModeAAperturePass;
  spatialOcc: SpatialOcclusionUniforms;
  getTier: () => QualityTier;
  isDragging: () => boolean;
  isDisposed: () => boolean;
  getSkipScreenDirty: () => boolean;
  getRayAnimState: () => { progress: number; playing: boolean; lastNonce: number };
  setRayAnimState: (next: { progress: number; playing: boolean; lastNonce: number }) => void;
  onMarkScreenDirty: () => void;
  onScheduleRefine: (cb: () => void) => void;
  onCancelRefine: () => void;
  onSyncCompleted: (modeChanged: boolean) => void;
}

export interface ModeARaysSyncTarget {
  raysGroup: Group;
  coneGroup: Group;
  blindZoneGroup: Group;
  ctrl: BenchRaysController;
}

export function createModeASceneSync(ctx: ModeASceneSyncContext) {
  let lastLensF = -1;
  let lastParamUpdateMs = 0;
  let latestParams: ConvexLensCanvasProps | null = null;
  const raysCacheByGroup = new WeakMap<
    Group,
    { sig: string; raysVisible: boolean; coneVisible: boolean; blindZoneVisible: boolean }
  >();

  return (p: ConvexLensCanvasProps, modeChanged: boolean, raysTarget?: ModeARaysSyncTarget) => {
    latestParams = p;
    const { rig, aperturePass, spatialOcc } = ctx;
    const { screenMat } = aperturePass;
    try {
      const xSign = p.mirrorOpticalX ? -1 : 1;
      rig.root.visible = true;

      // 1. Update lens geometry & markers if focal length changed
      if (Math.abs(p.focalLengthCm - lastLensF) > 0.12) {
        rig.updateLensGeometry(p.focalLengthCm, DEFAULT_LENS_RADIUS_CM);
        lastLensF = p.focalLengthCm;
      }
      const showAxisAndFocal = p.showAxisAndFocal !== false;
      rig.updateFocalMarkers(p.focalLengthCm, p.lensXCm, p.lensOffsetYCm, 1, showAxisAndFocal);

      // 2. Position lens, source, screen, principal axis
      // Seat vertical post stems slightly inside Carriage_PostCollar (top at BENCH_RAIL_TOP_Y + 2.7 = -7.80)
      // so there is zero visible air gap between the chrome post and brass collar in close-up views.
      const stemBaseY = -10.5 + 2.55;
      rig.updateEyeLensModel(false, p.focalLengthCm, p.lensOffsetYCm);
      rig.lensAssembly.group.position.x = p.lensXCm;
      rig.lensAssembly.glassMesh.position.y = p.lensOffsetYCm;
      rig.lensAssembly.groundEdgeMesh.position.y = p.lensOffsetYCm;
      rig.lensAssembly.precisionMountGroup.position.y = p.lensOffsetYCm;
      rig.lensAssembly.rimMesh.position.y = p.lensOffsetYCm;
      rig.lensAssembly.bossMesh.position.y = -(DEFAULT_LENS_RADIUS_CM + 0.55) + p.lensOffsetYCm;
      const lensStemTopY = -(DEFAULT_LENS_RADIUS_CM + 0.55) + p.lensOffsetYCm - 0.35;
      const lensStemLen = Math.max(0.4, lensStemTopY - stemBaseY);
      rig.lensAssembly.stemMesh.scale.set(1, lensStemLen, 1);
      rig.lensAssembly.stemMesh.position.y = stemBaseY + lensStemLen * 0.5;
      rig.lensAssembly.stemMesh.visible = true;
      rig.lensAssembly.dragHitbox.visible = true;
      rig.lensAssembly.dragHitbox.scale.set(1, 1, 1);
      rig.lensAssembly.dragHitbox.position.set(0, p.lensOffsetYCm, 0);
      rig.principalAxisLine.position.y = p.lensOffsetYCm;
      rig.principalAxisLine.visible = showAxisAndFocal;

      rig.sourceAssembly.group.position.x = p.lensXCm - xSign * p.objectDistanceCm;
      rig.sourceAssembly.group.scale.x = xSign;
      rig.sourceAssembly.fLedGroup.scale.z = xSign;
      rig.screenAssembly.group.position.x = p.lensXCm + xSign * p.screenDistanceCm;
      rig.screenAssembly.group.scale.x = xSign;
      rig.screenAssembly.frameGroup.scale.z = xSign;
      rig.screenAssembly.frameGroup.position.y = p.screenOffsetYCm;
      rig.screenAssembly.dragHitbox.position.y = p.screenOffsetYCm;
      const screenStemBaseY = -9.55;
      const screenStemTopY = -8.82 + p.screenOffsetYCm;
      const screenStemLen = Math.max(0.2, screenStemTopY - screenStemBaseY);
      rig.screenAssembly.stemMesh.scale.set(1, screenStemLen, 1);
      rig.screenAssembly.stemMesh.position.y = screenStemBaseY + screenStemLen * 0.5;
      rig.screenAssembly.stemMesh.visible = screenStemTopY > screenStemBaseY + 0.05;

      rig.sourceAssembly.group.visible = !p.collimatedParallel;
      rig.screenAssembly.group.visible = !p.screenRemoved;
      rig.virtualImageGroup.visible = false;
      rig.imagePointMarker.visible = false;

      // 3. Source sub-models & vertical alignment
      const fLedOffsetY = (p.fLedAlign === 'center-axis' ? -F_LED_CENTER_Y_CM : 0) + p.sourceOffsetYCm;
      rig.sourceAssembly.fLedGroup.visible = p.sourceKind === 'f-led';
      rig.sourceAssembly.fLedGroup.position.y = fLedOffsetY;
      rig.sourceAssembly.candleGroup.visible = p.sourceKind === 'candle';
      rig.sourceAssembly.pointBulbGroup.visible = p.sourceKind === 'point-bulb';
      rig.sourceAssembly.pointBulbGroup.position.y = p.sourceOffsetYCm;
      rig.sourceAssembly.uniformDiskGroup.visible = p.sourceKind === 'uniform-disk';
      rig.sourceAssembly.uniformDiskGroup.position.y = p.sourceOffsetYCm;

      const isPointSource = p.sourceKind === 'point-bulb';
      rig.sourceAssembly.carriageGroup.visible = !isPointSource;
      const stemTopY =
        p.sourceKind === 'f-led'
          ? -1.48 + fLedOffsetY
          : p.sourceKind === 'candle'
            ? p.candleBaseYCm - 0.15
            : -p.sourceDiameterCm * 0.5 + p.sourceOffsetYCm;
      const stemLen = Math.max(0.4, stemTopY - stemBaseY);
      rig.sourceAssembly.stemMesh.scale.set(1, stemLen, 1);
      rig.sourceAssembly.stemMesh.position.y = stemBaseY + stemLen * 0.5;
      rig.sourceAssembly.stemMesh.visible = !isPointSource && stemTopY > stemBaseY + 0.1;

      if (isPointSource) {
        rig.sourceAssembly.dragHitbox.position.set(0, p.sourceOffsetYCm, 0);
        rig.sourceAssembly.dragHitbox.scale.set(0.9, 0.26, 0.5);
      } else if (p.sourceKind === 'f-led') {
        rig.sourceAssembly.dragHitbox.position.set(0, -1 + fLedOffsetY, 0);
        rig.sourceAssembly.dragHitbox.scale.set(1, 1, 1);
      } else if (p.sourceKind === 'candle') {
        rig.sourceAssembly.dragHitbox.position.set(0, p.candleBaseYCm + 4.0, 0);
        rig.sourceAssembly.dragHitbox.scale.set(1, 1, 1);
      } else {
        rig.sourceAssembly.dragHitbox.position.set(0, -1 + p.sourceOffsetYCm, 0);
        rig.sourceAssembly.dragHitbox.scale.set(1, 1, 1);
      }

      const effectiveWaxH = Math.max(0.8, p.waxHeightCm);
      if (p.sourceKind === 'candle') {
        rig.sourceAssembly.candleSaucerMesh.position.set(0, p.candleBaseYCm - 0.15, 0);
        rig.sourceAssembly.candleSaucerGlbGroup.position.set(0, p.candleBaseYCm - 0.15, 0);
        rig.sourceAssembly.candleWaxMesh.scale.set(1, effectiveWaxH, 1);
        rig.sourceAssembly.candleWaxMesh.position.set(0, p.candleBaseYCm + effectiveWaxH * 0.5, 0);
        rig.sourceAssembly.candleTopCapGroup.position.set(0, p.candleBaseYCm + effectiveWaxH, 0);
        rig.updateCandleWaxHeight(effectiveWaxH);
        rig.sourceAssembly.candleWickMesh.position.set(0, p.candleBaseYCm + effectiveWaxH + 0.14, 0);
        rig.sourceAssembly.candleFlameGroup.position.set(0, p.candleBaseYCm + effectiveWaxH, 0);
      } else if (p.sourceKind === 'uniform-disk') {
        const scale = (p.sourceDiameterCm * 0.5) / 6.0;
        rig.sourceAssembly.uniformDiskGroup.scale.set(1, scale, scale);
      }

      // 4. Screen material
      rig.setRulerMode(p.rulerMode ?? 'centered');
      const isFrosted = p.screenMaterial === 'frosted-glass';
      const isBlackScreen = p.screenMaterial === 'black-matte';
      rig.screenAssembly.rearFace.visible = isFrosted;
      rig.screenAssembly.backPlate.visible = !isFrosted;
      const frontMat = rig.screenAssembly.frontFace.material as MeshBasicMaterial;
      if (frontMat.transparent !== isFrosted || frontMat.depthWrite !== !isFrosted) {
        frontMat.transparent = isFrosted;
        frontMat.depthWrite = !isFrosted;
        frontMat.needsUpdate = true;
      }
      const backMat = rig.screenAssembly.backPlate.material;
      if (!Array.isArray(backMat) && 'color' in backMat && backMat.color) {
        (backMat.color as { setHex: (h: number) => void }).setHex(isBlackScreen ? 0x111827 : 0xe2e8f0);
      }

      // 5. Occluder positioning
      const hasOcc = p.occluderMode !== 0;
      rig.occluderAssembly.group.visible = hasOcc;
      rig.occluderAssembly.halfCardGroup.visible = p.occluderMode === 1;
      rig.occluderAssembly.oneShapeGroup.visible = p.occluderMode === 2;
      const clampedOccX = clampOccluderXCm({
        occluderMode: p.occluderMode,
        occluderXCm: p.occluderXCm,
        objectDistanceCm: p.objectDistanceCm,
        screenDistanceCm: p.screenDistanceCm,
        screenRemoved: Boolean(p.screenRemoved),
        collimatedParallel: Boolean(p.collimatedParallel),
        lensXCm: p.lensXCm,
        mirrorOpticalX: Boolean(p.mirrorOpticalX),
      });
      const minOccLocalX = p.collimatedParallel
        ? (p.mirrorOpticalX ? p.lensXCm - BENCH_SAFE_MAX_X_CM : BENCH_SAFE_MIN_X_CM - p.lensXCm)
        : -p.objectDistanceCm + 0.1;
      const effectiveOpticalOccX = resolveEffectiveOpticalOccluderXCm(
        p.occluderMode,
        clampedOccX,
        DEFAULT_LENS_RADIUS_CM,
        p.focalLengthCm,
        minOccLocalX,
      );
      const visualOccX = resolveIncidentOccluderVisualXCm(
        p.occluderMode,
        clampedOccX,
        DEFAULT_LENS_RADIUS_CM,
        p.focalLengthCm,
        minOccLocalX,
      );
      rig.occluderAssembly.oneShapeLabel.position.set(
        p.lensXCm + xSign * effectiveOpticalOccX,
        p.occluderOffsetYCm + ONE_OCCLUDER_SPEC.plateHalfHeightCm + 1.15,
        0,
      );
      rig.occluderAssembly.group.position.x = p.lensXCm + xSign * clampedOccX;
      rig.occluderAssembly.group.scale.x = xSign;
      rig.occluderAssembly.oneShapeGroup.scale.z = xSign;
      rig.occluderAssembly.halfCardGroup.position.y = p.lensOffsetYCm + p.occluderOffsetYCm;
      rig.occluderAssembly.oneShapeGroup.position.y = p.occluderOffsetYCm;
      const occCardSize =
        Number.isFinite(p.occluderCardSizeCm) && (p.occluderCardSizeCm ?? 0) > 0
          ? p.occluderCardSizeCm!
          : DEFAULT_OCCLUDER_CARD_SIZE_CM;
      if (p.occluderMode === 2) {
        rig.occluderAssembly.carriageGroup.visible = true;
        const occStemTopY = -ONE_OCCLUDER_SPEC.plateHalfHeightCm + p.occluderOffsetYCm;
        const occStemLen = Math.max(0.15, occStemTopY - stemBaseY);
        rig.occluderAssembly.stemMesh.visible = occStemTopY > stemBaseY + 0.05;
        rig.occluderAssembly.stemMesh.scale.set(1, occStemLen, 1);
        rig.occluderAssembly.stemMesh.position.y = stemBaseY + occStemLen * 0.5;
        rig.occluderAssembly.dragHitbox.position.set(0, p.occluderOffsetYCm, 0);
        rig.occluderAssembly.dragHitbox.scale.set(1, 1.05, 1);
      } else if (p.occluderMode === 1) {
        rig.occluderAssembly.halfCardGroup.position.x = visualOccX - clampedOccX;
        rig.occluderAssembly.halfCardGroup.scale.set(
          1,
          occCardSize / HALF_CARD_HEIGHT_CM,
          occCardSize / (HALF_CARD_HALF_WIDTH_CM * 2),
        );
        rig.occluderAssembly.carriageGroup.visible = false;
        rig.occluderAssembly.stemMesh.visible = false;
        rig.occluderAssembly.dragHitbox.position.set(
          rig.occluderAssembly.halfCardGroup.position.x,
          p.lensOffsetYCm + p.occluderOffsetYCm + occCardSize * 0.5,
          0,
        );
        rig.occluderAssembly.dragHitbox.scale.set(
          1,
          Math.max(0.25, (occCardSize / HALF_CARD_HEIGHT_CM) * 0.9),
          Math.max(0.25, occCardSize / (HALF_CARD_HALF_WIDTH_CM * 2)),
        );
      } else {
        rig.occluderAssembly.carriageGroup.visible = false;
        rig.occluderAssembly.stemMesh.visible = false;
        rig.occluderAssembly.dragHitbox.position.set(0, 0, 0);
        rig.occluderAssembly.dragHitbox.scale.set(1, 1, 1);
      }

      // 6. Paraxial solution, spatial image & occlusion uniforms
      const candleEval = evaluateCandleBurnDown({
        focalLengthCm: p.focalLengthCm,
        objectDistanceCm: p.objectDistanceCm,
        candleBaseYCm: p.candleBaseYCm,
        waxHeightCm: effectiveWaxH,
        flameHeightCm: CANDLE_FLAME_HEIGHT_CM,
        lensOffsetYCm: p.lensOffsetYCm,
        screenOffsetYCm: p.screenOffsetYCm,
      });
      const tipY =
        p.sourceKind === 'candle'
          ? candleEval.flameTopYCm
          : p.sourceKind === 'uniform-disk' || p.sourceKind === 'point-bulb'
            ? p.sourceOffsetYCm
            : 3.35 + fLedOffsetY;

      const sol = solveThinLensParaxial(p.focalLengthCm, p.objectDistanceCm, p.lensOffsetYCm);
      const hasValidSpatialMag =
        !p.collimatedParallel &&
        p.objectDistanceCm > 0.1 &&
        sol.signedMagnification !== null &&
        Math.abs(sol.signedMagnification) > 1e-4;
      if (hasValidSpatialMag && p.occluderMode === 1 && effectiveOpticalOccX <= 0.05) {
        const tOcc = Math.max(0, Math.min(1, (effectiveOpticalOccX + p.objectDistanceCm) / p.objectDistanceCm));
        const yCut = p.lensOffsetYCm + p.occluderOffsetYCm;
        spatialOcc.spatialOccA.value.set(1, 1 / sol.signedMagnification!, p.lensOffsetYCm, tOcc);
        spatialOcc.spatialOccB.value.set(yCut, yCut + occCardSize, 0.5 * occCardSize, tOcc * DEFAULT_LENS_RADIUS_CM);
      } else if (hasValidSpatialMag && p.occluderMode === 2 && effectiveOpticalOccX <= 0.05) {
        const tOcc = Math.max(0, Math.min(1, (effectiveOpticalOccX + p.objectDistanceCm) / p.objectDistanceCm));
        spatialOcc.spatialOccA.value.set(2, 1 / sol.signedMagnification!, p.lensOffsetYCm, tOcc);
        spatialOcc.spatialOccB.value.set(p.occluderOffsetYCm, 0, xSign, tOcc * DEFAULT_LENS_RADIUS_CM);
      } else if (
        hasValidSpatialMag &&
        p.occluderMode === 1 &&
        sol.imageType === 'real' &&
        sol.imageDistanceCm !== null &&
        sol.imageDistanceCm > 0.1 &&
        effectiveOpticalOccX > 0.05 &&
        effectiveOpticalOccX <= sol.imageDistanceCm + 0.05
      ) {
        const tOcc = Math.max(0, Math.min(1, 1 - effectiveOpticalOccX / sol.imageDistanceCm));
        const yCut = p.lensOffsetYCm + p.occluderOffsetYCm;
        spatialOcc.spatialOccA.value.set(1, 1, p.lensOffsetYCm, tOcc);
        spatialOcc.spatialOccB.value.set(yCut, yCut + occCardSize, 0.5 * occCardSize, tOcc * DEFAULT_LENS_RADIUS_CM);
      } else if (
        hasValidSpatialMag &&
        p.occluderMode === 2 &&
        sol.imageType === 'real' &&
        sol.imageDistanceCm !== null &&
        sol.imageDistanceCm > 0.1 &&
        effectiveOpticalOccX > 0.05 &&
        effectiveOpticalOccX <= sol.imageDistanceCm + 0.05
      ) {
        const tOcc = Math.max(0, Math.min(1, 1 - effectiveOpticalOccX / sol.imageDistanceCm));
        spatialOcc.spatialOccA.value.set(2, 1, p.lensOffsetYCm, tOcc);
        spatialOcc.spatialOccB.value.set(p.occluderOffsetYCm, 0, xSign, tOcc * DEFAULT_LENS_RADIUS_CM);
      } else {
        spatialOcc.spatialOccA.value.set(0, 1, 0, 1);
        spatialOcc.spatialOccB.value.set(0, 0, 0, 0);
      }

      const isRealImageCaughtOrBlockedByScreen =
        !p.screenRemoved &&
        sol.imageType === 'real' &&
        sol.imageDistanceCm !== null &&
        (Math.abs(sol.imageDistanceCm - p.screenDistanceCm) <= 1.5 ||
          sol.imageDistanceCm > p.screenDistanceCm + 0.1);
      const canShowSpatial =
        p.showSpatialImage !== false &&
        !p.collimatedParallel &&
        !isRealImageCaughtOrBlockedByScreen &&
        (p.sourceKind === 'f-led' || p.sourceKind === 'candle' || p.sourceKind === 'point-bulb') &&
        sol.imageDistanceCm !== null &&
        sol.signedMagnification !== null &&
        Math.abs(sol.imageDistanceCm) <= SPATIAL_IMAGE_MAX_DIST_CM;

      if (canShowSpatial) {
        const m = sol.signedMagnification!;
        const isVirtual = sol.imageType === 'virtual';
        rig.spatialImage.group.visible = true;
        rig.spatialImage.fLedGroup.visible = p.sourceKind === 'f-led';
        rig.spatialImage.candleGroup.visible = p.sourceKind === 'candle';
        rig.spatialImage.pointBulbGroup.visible = p.sourceKind === 'point-bulb';
        rig.spatialImage.setVirtualStyle(isVirtual);
        rig.spatialImage.setOcclusionDim(1);
        const targetSpatialLayer = isVirtual ? LAYER_VIRTUAL_IMAGE : 0;
        rig.spatialImage.group.traverse((obj) => {
          obj.layers.set(targetSpatialLayer);
        });

        const screenDistErr = Math.abs(sol.imageDistanceCm! - p.screenDistanceCm);
        const canFlatten = !p.screenRemoved && p.screenMaterial !== 'frosted-glass' && !isVirtual;
        const flatT = canFlatten ? Math.max(0, Math.min(1, (1.35 - screenDistErr) / 1.05)) : 0;
        const flatBlend = flatT * flatT * (3 - 2 * flatT);
        const spatialLocalX =
          flatBlend > 0.001
            ? sol.imageDistanceCm! * (1 - flatBlend) + (p.screenDistanceCm - 0.22) * flatBlend
            : sol.imageDistanceCm!;

        if (p.sourceKind === 'f-led') {
          rig.spatialImage.group.position.set(
            p.lensXCm + xSign * spatialLocalX,
            p.lensOffsetYCm + m * (fLedOffsetY - p.lensOffsetYCm),
            0,
          );
          const fScaleX = 1.0 * (1 - flatBlend) + 0.12 * flatBlend;
          rig.spatialImage.group.scale.set(xSign * fScaleX, m, xSign * m);
        } else if (p.sourceKind === 'point-bulb') {
          rig.spatialImage.group.position.set(
            p.lensXCm + xSign * spatialLocalX,
            p.lensOffsetYCm + m * (p.sourceOffsetYCm - p.lensOffsetYCm),
            0,
          );
          const ptScale = Math.min(2.6, Math.max(0.45, Math.abs(m)));
          const ptScaleX = ptScale * (1 - flatBlend) + 0.14 * flatBlend;
          rig.spatialImage.group.scale.set(xSign * ptScaleX, ptScale, xSign * ptScale);
        } else {
          rig.spatialImage.candleSaucerMesh.position.set(0, p.candleBaseYCm - 0.15, 0);
          rig.spatialImage.candleWaxMesh.scale.set(1, effectiveWaxH, 1);
          rig.spatialImage.candleWaxMesh.position.set(0, p.candleBaseYCm + effectiveWaxH * 0.5, 0);
          rig.spatialImage.candleWickMesh.position.set(0, p.candleBaseYCm + effectiveWaxH + 0.14, 0);
          rig.spatialImage.candleFlameGroup.position.set(0, p.candleBaseYCm + effectiveWaxH, 0);
          const naturalScale = Math.min(2.6, Math.max(0.25, Math.abs(m)));
          const thicknessScale = naturalScale * (1 - flatBlend) + 0.08 * flatBlend;
          rig.spatialImage.group.position.set(
            p.lensXCm + xSign * spatialLocalX,
            p.lensOffsetYCm * (1 - m),
            0,
          );
          rig.spatialImage.group.scale.set(xSign * thicknessScale, m, xSign * m);
        }
      } else {
        rig.spatialImage.group.visible = false;
      }

      rig.spatialSilhouette.update({
        visible: p.showSpatialSilhouette === true,
        occluderMode: p.occluderMode,
        occluderXCm: effectiveOpticalOccX,
        occluderOffsetYCm: p.occluderOffsetYCm,
        occluderCardSizeCm: occCardSize,
        focalLengthCm: p.focalLengthCm,
        lensXCm: p.lensXCm,
        lensOffsetYCm: p.lensOffsetYCm,
        objectDistanceCm: p.objectDistanceCm,
        collimatedParallel: Boolean(p.collimatedParallel),
        screenXCm: p.screenDistanceCm,
        screenRemoved: Boolean(p.screenRemoved),
        hasSourceVirtualVisible: rig.spatialImage.group.visible && sol.imageType === 'virtual',
        sourceKind: p.sourceKind,
        xSign,
      });

      if (p.reversibilityGhostXCm !== null) {
        rig.reversibilityGhostGroup.visible = true;
        rig.reversibilityGhostGroup.position.set(p.lensXCm + xSign * p.reversibilityGhostXCm, p.lensOffsetYCm, 0);
      } else {
        rig.reversibilityGhostGroup.visible = false;
      }

      if (p.isSplitPane) {
        const isVFocused =
          sol.imageType === 'real' &&
          sol.imageDistanceCm !== null &&
          Math.abs(sol.imageDistanceCm - p.screenDistanceCm) <= 0.15;
        rig.updateSplitDistLabels({
          visible: true,
          paneKey: p.mirrorOpticalX ? 'upper' : 'lower',
          uXCm: p.lensXCm - xSign * p.objectDistanceCm * 0.5,
          vXCm: p.lensXCm + xSign * p.screenDistanceCm * 0.5,
          uText: `物距 u = ${p.objectDistanceCm.toFixed(1)} cm`,
          vText: isVFocused
            ? `像距 v = ${p.screenDistanceCm.toFixed(1)} cm`
            : `屏距 = ${p.screenDistanceCm.toFixed(1)} cm`,
          vFocused: isVFocused,
        });
      } else {
        rig.updateSplitDistLabels({
          visible: false,
          paneKey: 'lower',
          uXCm: 0,
          vXCm: 0,
          uText: '',
          vText: '',
          vFocused: false,
        });
      }

      // 7. Rays, light cone & blind zone (cached per target group to avoid per-frame rebuilds in splitConjugate / sway)
      const targetRaysGroup = raysTarget ? raysTarget.raysGroup : rig.raysGroup;
      const targetConeGroup = raysTarget ? raysTarget.coneGroup : rig.coneGroup;
      const targetBlindZoneGroup = raysTarget ? raysTarget.blindZoneGroup : rig.blindZoneGroup;
      const raysApi = raysTarget ? raysTarget.ctrl : rig;

      targetRaysGroup.position.x = p.lensXCm;
      targetRaysGroup.scale.x = xSign;
      targetConeGroup.position.x = p.lensXCm;
      targetConeGroup.scale.x = xSign;
      targetBlindZoneGroup.position.x = p.lensXCm;
      targetBlindZoneGroup.scale.x = xSign;

      const showRays =
        !p.rayAnimHidden &&
        (p.rayDisplayLevel === 1 ||
          p.rayDisplayLevel === 2 ||
          p.rayDisplayLevel === 4 ||
          p.rayDisplayLevel === 5 ||
          Boolean(p.reverseRays));
      const rayAnim = ctx.getRayAnimState();
      let rayAnimProgress = rayAnim.progress;
      let rayAnimPlaying = rayAnim.playing;
      let lastRayAnimNonce = rayAnim.lastNonce;
      const curAnimNonce = p.rayAnimNonce ?? 0;
      if (curAnimNonce !== lastRayAnimNonce) {
        lastRayAnimNonce = curAnimNonce;
        rayAnimProgress = 0;
        rayAnimPlaying = true;
      }
      if (p.rayAnimHidden) {
        rayAnimPlaying = false;
      }
      ctx.setRayAnimState({ progress: rayAnimProgress, playing: rayAnimPlaying, lastNonce: lastRayAnimNonce });
      const activeAnimProgress = rayAnimPlaying ? rayAnimProgress : 1;

      const isLeftOneOccluder =
        p.occluderMode === 2 &&
        hasLeftOpticalOccluder({
          sourceKind: p.sourceKind,
          collimatedParallel: p.collimatedParallel,
          objectDistanceCm: p.objectDistanceCm,
          occluderMode: p.occluderMode,
          occluderXCm: effectiveOpticalOccX,
        });
      const isOneShapeNonBacklight =
        p.occluderMode === 2 &&
        (p.sourceKind === 'f-led' || p.sourceKind === 'candle') &&
        !p.collimatedParallel;
      const isFocusedRealImage =
        !p.screenRemoved &&
        sol.imageType === 'real' &&
        sol.imageDistanceCm !== null &&
        Math.abs(p.screenDistanceCm - sol.imageDistanceCm) <= 0.15;
      const useSourceRaysWithOneShape =
        isOneShapeNonBacklight &&
        (p.oneShapeRayTarget === 'source' || (p.oneShapeRayTarget === undefined && isFocusedRealImage));
      const useOccluderEdgeMode = isLeftOneOccluder && !useSourceRaysWithOneShape;
      rig.occluderAssembly.oneShapeLabel.visible = useOccluderEdgeMode;

      const isCandleProbeActive =
        Boolean(p.candleProbeEnabled) &&
        p.sourceKind === 'candle' &&
        !p.collimatedParallel &&
        !useOccluderEdgeMode;
      const clampedProbeFrac = Math.max(0, Math.min(1, p.candleProbeFrac ?? 0.5));
      const probeOriginY = candleEval.flameBottomYCm + clampedProbeFrac * CANDLE_FLAME_HEIGHT_CM;
      const activeRayOriginY = isCandleProbeActive ? probeOriginY : tipY;
      rig.updateCandleProbeMarkers({
        visible: isCandleProbeActive,
        objectXCm: p.lensXCm - xSign * p.objectDistanceCm,
        flameBottomYCm: candleEval.flameBottomYCm,
        flameTopYCm: candleEval.flameTopYCm,
        probeYCm: probeOriginY,
        imagePoint:
          isCandleProbeActive &&
          sol.imageDistanceCm !== null &&
          sol.signedMagnification !== null &&
          Math.abs(sol.imageDistanceCm) <= SPATIAL_IMAGE_MAX_DIST_CM
            ? {
                x: p.lensXCm + xSign * sol.imageDistanceCm,
                y: p.lensOffsetYCm + sol.signedMagnification * (probeOriginY - p.lensOffsetYCm),
                flameBottomYCm: p.lensOffsetYCm + sol.signedMagnification * (candleEval.flameBottomYCm - p.lensOffsetYCm),
                flameTopYCm: p.lensOffsetYCm + sol.signedMagnification * (candleEval.flameTopYCm - p.lensOffsetYCm),
                isVirtual: sol.imageType === 'virtual',
              }
            : null,
      });

      const rawShowCone =
        p.showLightCone !== undefined ? p.showLightCone : p.rayDisplayLevel === 3 || p.rayDisplayLevel === 4;
      const showCone = rawShowCone && !isOneShapeNonBacklight;
      const benchRightLocalX = BENCH_MAX_X_CM - p.lensXCm;
      const effectiveScreenX = p.screenRemoved ? benchRightLocalX : p.screenDistanceCm;
      const effectiveConeRightX =
        p.screenRemoved &&
        !p.collimatedParallel &&
        sol.imageType === 'real' &&
        sol.imageDistanceCm !== null &&
        sol.imageDistanceCm <= SPATIAL_IMAGE_MAX_DIST_CM
          ? Math.max(benchRightLocalX, sol.imageDistanceCm)
          : p.screenRemoved
            ? effectiveScreenX
            : Math.max(0.1, effectiveScreenX - 0.08);

      const raysSig = [
        p.lensXCm,
        p.focalLengthCm,
        p.objectDistanceCm,
        effectiveScreenX,
        effectiveConeRightX,
        p.lensOffsetYCm,
        p.sourceOffsetYCm,
        p.screenOffsetYCm,
        p.sourceKind,
        p.fLedAlign,
        p.sourceDiameterCm,
        p.candleBaseYCm,
        effectiveWaxH,
        p.collimatedParallel ? 1 : 0,
        p.mirrorOpticalX ? 1 : 0,
        p.screenRemoved ? 1 : 0,
        isFrosted ? 1 : 0,
        p.occluderMode,
        effectiveOpticalOccX,
        p.occluderOffsetYCm,
        occCardSize,
        p.showBlindZone !== false ? 1 : 0,
        p.showUmbraZone === true ? 1 : 0,
        p.rayDisplayLevel,
        showRays ? 1 : 0,
        showCone ? 1 : 0,
        p.reverseRays ? 1 : 0,
        activeAnimProgress,
        isCandleProbeActive ? 1 : 0,
        clampedProbeFrac,
        useOccluderEdgeMode ? 1 : 0,
        useSourceRaysWithOneShape ? 1 : 0,
        isFocusedRealImage ? 1 : 0,
      ].join('|');

      const cachedRays = raysCacheByGroup.get(targetRaysGroup);
      if (cachedRays && cachedRays.sig === raysSig) {
        targetRaysGroup.visible = cachedRays.raysVisible;
        targetConeGroup.visible = cachedRays.coneVisible;
        targetBlindZoneGroup.visible = cachedRays.blindZoneVisible;
      } else {
        const umbraSourceKind = p.collimatedParallel
          ? ('collimated' as const)
          : p.sourceKind === 'uniform-disk'
            ? ('extended-disk' as const)
            : p.sourceKind === 'point-bulb'
              ? ('point' as const)
              : undefined;
        let blindZoneLeftCm = p.mirrorOpticalX ? p.lensXCm - BENCH_MAX_X_CM - 4 : BENCH_MIN_X_CM - p.lensXCm - 4;
        if (!p.collimatedParallel && (p.sourceKind === 'f-led' || p.sourceKind === 'uniform-disk')) {
          const occX = effectiveOpticalOccX;
          const uObj = p.objectDistanceCm;
          if (occX < -0.05 && uObj > Math.abs(occX)) {
            const yCut = p.lensOffsetYCm + p.occluderOffsetYCm;
            const yLensBot = p.lensOffsetYCm - DEFAULT_LENS_RADIUS_CM;
            const yLensTop = p.lensOffsetYCm + DEFAULT_LENS_RADIUS_CM;
            const yZoneBotAtObj = yLensBot + ((yCut - yLensBot) / occX) * -uObj;
            const yZoneTopAtObj = yLensTop + ((yCut + occCardSize - yLensTop) / occX) * -uObj;
            const srcCenterY = p.sourceKind === 'f-led' ? 1.75 + fLedOffsetY : p.sourceOffsetYCm;
            const srcHalfH = p.sourceKind === 'f-led' ? 3.35 : p.sourceDiameterCm * 0.5;
            if (Math.max(yZoneBotAtObj, yZoneTopAtObj) >= srcCenterY - srcHalfH && Math.min(yZoneBotAtObj, yZoneTopAtObj) <= srcCenterY + srcHalfH) {
              blindZoneLeftCm = -uObj;
            }
          }
        }
        raysApi.updateOcclusionBlindZone({
          occluderMode: p.occluderMode,
          occluderXCm: effectiveOpticalOccX,
          occluderOffsetYCm: p.occluderOffsetYCm,
          occluderCardSizeCm: occCardSize,
          lensRadiusCm: DEFAULT_LENS_RADIUS_CM,
          lensOffsetYCm: p.lensOffsetYCm,
          xLeftCm: blindZoneLeftCm,
          visible: p.showBlindZone !== false && !p.collimatedParallel,
          showUmbra: p.showUmbraZone === true && umbraSourceKind !== undefined,
          umbraSourceKind,
          objectDistanceCm: p.objectDistanceCm,
          sourceYCm: p.sourceOffsetYCm,
          sourceRadiusCm: p.sourceKind === 'uniform-disk' ? p.sourceDiameterCm * 0.5 : 0,
          focalLengthCm: p.focalLengthCm,
          screenXCm: effectiveScreenX,
        });

        if (p.collimatedParallel) {
          const effectiveCollimatedRayLevel = p.rayDisplayLevel;
          raysApi.updateCollimatedRays(
            p.objectDistanceCm,
            DEFAULT_LENS_RADIUS_CM,
            p.lensOffsetYCm,
            p.focalLengthCm,
            effectiveScreenX,
            p.occluderMode,
            effectiveOpticalOccX,
            p.occluderOffsetYCm,
            effectiveCollimatedRayLevel,
            occCardSize,
          );
          raysApi.updateCollimatedBeam(
            DEFAULT_LENS_RADIUS_CM,
            p.lensOffsetYCm,
            p.focalLengthCm,
            effectiveScreenX,
            showCone,
            p.occluderMode,
            effectiveOpticalOccX,
            p.occluderOffsetYCm,
            occCardSize,
          );
        } else if (useOccluderEdgeMode) {
          const srcMinY =
            p.sourceKind === 'uniform-disk'
              ? p.sourceOffsetYCm - p.sourceDiameterCm * 0.5
              : p.sourceKind === 'candle'
                ? p.candleBaseYCm + effectiveWaxH
                : 0.2 + fLedOffsetY;
          const srcMaxY =
            p.sourceKind === 'uniform-disk'
              ? p.sourceOffsetYCm + p.sourceDiameterCm * 0.5
              : p.sourceKind === 'candle'
                ? p.candleBaseYCm + effectiveWaxH + CANDLE_FLAME_HEIGHT_CM
                : 3.35 + fLedOffsetY;
          raysApi.updateOccluderEdgeRays({
            objectDistanceCm: p.objectDistanceCm,
            srcMinYCm: srcMinY,
            srcMaxYCm: srcMaxY,
            occluderXCm: effectiveOpticalOccX,
            edgeYCm: p.occluderOffsetYCm + ONE_OCCLUDER_SPEC.stemTopYCm,
            lensRadiusCm: DEFAULT_LENS_RADIUS_CM,
            lensOffsetYCm: p.lensOffsetYCm,
            focalLengthCm: p.focalLengthCm,
            screenXCm: effectiveScreenX,
            maxRays: p.rayDisplayLevel === 1 ? 2 : 3,
            visible: showRays,
          });
          raysApi.updateLightCone(
            p.objectDistanceCm,
            tipY,
            DEFAULT_LENS_RADIUS_CM,
            p.lensOffsetYCm,
            p.focalLengthCm,
            effectiveConeRightX,
            showCone,
            p.occluderMode,
            effectiveOpticalOccX,
            p.occluderOffsetYCm,
            p.sourceKind === 'uniform-disk' ? p.sourceDiameterCm * 0.5 : 0,
            occCardSize,
          );
        } else if (
          (p.sourceKind === 'point-bulb' && Math.abs(p.sourceOffsetYCm - p.lensOffsetYCm) <= 0.05) ||
          (isCandleProbeActive && Math.abs(activeRayOriginY - p.lensOffsetYCm) <= 0.08) ||
          (p.rayDisplayLevel === 5 && p.sourceKind !== 'uniform-disk')
        ) {
          const fanOriginY = p.sourceKind === 'point-bulb' ? p.sourceOffsetYCm : activeRayOriginY;
          const fanRayCount: 2 | 3 | 5 =
            p.rayDisplayLevel === 1 ? 2 : p.rayDisplayLevel === 2 ? 3 : 5;
          const fanRays = computePointSourceFanRays3D(
            p.focalLengthCm,
            p.objectDistanceCm,
            fanOriginY,
            p.lensOffsetYCm,
            DEFAULT_LENS_RADIUS_CM,
            BENCH_MAX_X_CM - p.lensXCm,
            fanRayCount,
          );
          raysApi.updatePointSourceRays({
            rays: fanRays,
            objectDistanceCm: p.objectDistanceCm,
            sourceYCm: fanOriginY,
            focalLengthCm: p.focalLengthCm,
            lensOffsetYCm: p.lensOffsetYCm,
            screenXCm: effectiveScreenX,
            screenOffsetYCm: p.screenOffsetYCm,
            occluderMode: p.occluderMode,
            occluderXCm: effectiveOpticalOccX,
            occluderOffsetYCm: p.occluderOffsetYCm,
            occluderCardSizeCm: occCardSize,
            visible: showRays,
            reverseRays: Boolean(p.reverseRays),
            animProgress: activeAnimProgress,
            showVirtualExtensions: p.rayDisplayLevel === 5,
            ignoreOneStem: isLeftOneOccluder && useSourceRaysWithOneShape,
          });
          raysApi.updateLightCone(
            p.objectDistanceCm,
            fanOriginY,
            DEFAULT_LENS_RADIUS_CM,
            p.lensOffsetYCm,
            p.focalLengthCm,
            effectiveConeRightX,
            showCone,
            p.occluderMode,
            effectiveOpticalOccX,
            p.occluderOffsetYCm,
            0,
            occCardSize,
          );
        } else if (p.sourceKind === 'uniform-disk') {
          const showDiskBoundaryRays = showRays;
          raysApi.updateExtendedDiskBoundaryRays({
            objectDistanceCm: p.objectDistanceCm,
            sourceYCm: p.sourceOffsetYCm,
            sourceRadiusCm: p.sourceDiameterCm * 0.5,
            lensRadiusCm: DEFAULT_LENS_RADIUS_CM,
            lensOffsetYCm: p.lensOffsetYCm,
            focalLengthCm: p.focalLengthCm,
            screenXCm: effectiveScreenX,
            occluderMode: p.occluderMode,
            occluderXCm: effectiveOpticalOccX,
            occluderOffsetYCm: p.occluderOffsetYCm,
            occluderCardSizeCm: occCardSize,
            visible: showDiskBoundaryRays,
            reverseRays: Boolean(p.reverseRays),
          });
          raysApi.updateLightCone(
            p.objectDistanceCm,
            tipY,
            DEFAULT_LENS_RADIUS_CM,
            p.lensOffsetYCm,
            p.focalLengthCm,
            effectiveConeRightX,
            showCone,
            p.occluderMode,
            effectiveOpticalOccX,
            p.occluderOffsetYCm,
            p.sourceDiameterCm * 0.5,
            occCardSize,
          );
        } else {
          const occState = {
            occluderMode: p.occluderMode,
            occluderXCm: effectiveOpticalOccX,
            occluderOffsetYCm: p.occluderOffsetYCm,
            occluderCardSizeCm: occCardSize,
            lensOffsetYCm: p.lensOffsetYCm,
            lensRadiusCm: DEFAULT_LENS_RADIUS_CM,
            focalLengthCm: p.focalLengthCm,
            ignoreOneStem: isLeftOneOccluder && useSourceRaysWithOneShape,
          } as const;
          const rayLeftBoundX = p.mirrorOpticalX
            ? Math.min(p.lensXCm - BENCH_MAX_X_CM, -p.objectDistanceCm - 0.5)
            : Math.min(BENCH_MIN_X_CM - p.lensXCm, -p.objectDistanceCm - 0.5);
          const rayRightBoundX = p.mirrorOpticalX
            ? Math.max(p.lensXCm - BENCH_MIN_X_CM, effectiveScreenX + 0.5)
            : Math.max(BENCH_MAX_X_CM - p.lensXCm, effectiveScreenX + 0.5);
          const allRays = computeThreePrincipalRays3D(
            p.focalLengthCm,
            p.objectDistanceCm,
            activeRayOriginY,
            p.lensOffsetYCm,
            rayLeftBoundX,
            rayRightBoundX,
            DEFAULT_LENS_RADIUS_CM,
            true,
          );
          const visibleRays =
            p.rayDisplayLevel === 1
              ? allRays.filter((r) => r.kind === 'parallel' || r.kind === 'center')
              : allRays.filter((r) => r.kind !== 'edge');
          const chosenRays = clipPrincipalRaysAtOccluder(visibleRays, occState);

          raysApi.updatePrincipalRays(
            chosenRays,
            effectiveScreenX,
            isFrosted,
            showRays,
            p.screenOffsetYCm,
            Boolean(p.reverseRays),
            p.lensOffsetYCm,
            DEFAULT_LENS_RADIUS_CM,
            activeAnimProgress,
            sol.imageType === 'real' ? sol.imageDistanceCm : null,
          );
          raysApi.updateLightCone(
            p.objectDistanceCm,
            activeRayOriginY,
            DEFAULT_LENS_RADIUS_CM,
            p.lensOffsetYCm,
            p.focalLengthCm,
            effectiveConeRightX,
            showCone,
            p.occluderMode,
            effectiveOpticalOccX,
            p.occluderOffsetYCm,
            0,
            occCardSize,
          );
        }

        raysCacheByGroup.set(targetRaysGroup, {
          sig: raysSig,
          raysVisible: targetRaysGroup.visible,
          coneVisible: targetConeGroup.visible,
          blindZoneVisible: targetBlindZoneGroup.visible,
        });
      }

      // 8. GPU screen aperture shader uniforms
      const skipDirty = ctx.getSkipScreenDirty();
      const nowMs = performance.now();
      const isRapidParamBurst =
        !skipDirty && !ctx.isDragging() && lastParamUpdateMs > 0 && nowMs - lastParamUpdateMs < 110;
      if (!skipDirty) {
        lastParamUpdateMs = nowMs;
      }
      const baseSamples = TIER_SAMPLE_COUNT[ctx.getTier()];
      const useInteractiveDownsample = !isVideoRenderMode() && (ctx.isDragging() || isRapidParamBurst);
      // Gentler interactive downsample (64 taps vs 48) eliminates the abrupt blurry->sharp two-step pop
      const sampleCount = useInteractiveDownsample ? Math.min(baseSamples, 64) : baseSamples;
      if (isRapidParamBurst && sampleCount < baseSamples) {
        ctx.onScheduleRefine(() => {
          if (ctx.isDisposed() || ctx.isDragging()) return;
          aperturePass.syncTier(ctx.getTier(), latestParams ?? p);
          ctx.onMarkScreenDirty();
        });
      } else if (!useInteractiveDownsample) {
        ctx.onCancelRefine();
      }

      screenMat.uniforms.uFocalLength!.value = p.focalLengthCm;
      screenMat.uniforms.uObjectDistance!.value = p.objectDistanceCm;
      screenMat.uniforms.uScreenX!.value = p.screenDistanceCm;
      screenMat.uniforms.uScreenOffsetY!.value = p.screenOffsetYCm;
      screenMat.uniforms.uLensRadius!.value = DEFAULT_LENS_RADIUS_CM;
      screenMat.uniforms.uLensOffsetY!.value = p.lensOffsetYCm;
      screenMat.uniforms.uSourceKind!.value =
        p.sourceKind === 'f-led'
          ? 0
          : p.sourceKind === 'candle'
            ? 1
            : p.sourceKind === 'point-bulb'
              ? 3
              : 2;
      screenMat.uniforms.uSourceRadius!.value = p.sourceDiameterCm * 0.5;
      screenMat.uniforms.uSourceOffsetY!.value =
        p.sourceKind === 'f-led'
          ? fLedOffsetY
          : p.sourceKind === 'uniform-disk' || p.sourceKind === 'point-bulb'
            ? p.sourceOffsetYCm
            : 0;
      screenMat.uniforms.uCollimated!.value = p.collimatedParallel ? 1 : 0;
      screenMat.uniforms.uOccluderMode!.value = p.occluderMode;
      screenMat.uniforms.uOccluderX!.value = effectiveOpticalOccX;
      screenMat.uniforms.uOccluderOffsetY!.value = p.occluderOffsetYCm;
      screenMat.uniforms.uOccluderCardSize!.value = occCardSize;
      screenMat.uniforms.uSamples!.value = sampleCount;
      screenMat.uniforms.uIsFrosted!.value = isFrosted ? 1 : 0;
      screenMat.uniforms.uIsBlackScreen!.value = isBlackScreen ? 1 : 0;
      screenMat.uniforms.uLod!.value = computeGpuSourceLod(
        p.objectDistanceCm,
        p.focalLengthCm,
        p.screenDistanceCm,
        DEFAULT_LENS_RADIUS_CM,
        sampleCount,
      );
      if (p.sourceKind === 'candle') {
        aperturePass.updateCandleBottomY(p.candleBaseYCm + effectiveWaxH);
      } else {
        aperturePass.setCandleSwayZ(0);
      }
      rig.setCandleLightEnabled(!p.collimatedParallel && p.sourceKind === 'candle');
      rig.setSourceLocalLight(
        p.collimatedParallel ? 'none' : p.sourceKind,
        p.sourceKind === 'f-led' ? fLedOffsetY : p.sourceOffsetYCm,
      );
      rig.setCarriageShadowPositions([
        {
          x: p.lensXCm - xSign * p.objectDistanceCm,
          visible: rig.sourceAssembly.group.visible && rig.sourceAssembly.carriageGroup.visible,
        },
        { x: p.lensXCm, visible: true },
        { x: p.lensXCm + xSign * p.screenDistanceCm, visible: rig.screenAssembly.group.visible },
        { x: p.lensXCm + xSign * clampedOccX, visible: rig.occluderAssembly.carriageGroup.visible },
      ]);
      screenMat.uniforms.uSourceTex!.value = aperturePass.fLedTex;
      if (!skipDirty) {
        ctx.onMarkScreenDirty();
      }
    } finally {
      ctx.onSyncCompleted(modeChanged);
    }
  };
}
