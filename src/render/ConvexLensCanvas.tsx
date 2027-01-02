import { useEffect, useLayoutEffect, useRef } from 'react';
import { Box3, Group, Mesh, Scene, Vector2, Vector3, type MeshBasicMaterial, type Texture } from 'three';
import {
  BENCH_SAFE_MAX_X_CM,
  BENCH_SAFE_MIN_X_CM,
  CANDLE_FLAME_HEIGHT_CM,
  CANDLE_FLAME_MAX_RADIUS_CM,
  DEFAULT_LENS_RADIUS_CM,
  DEFAULT_OCCLUDER_CARD_SIZE_CM,
  F_LED_CENTER_Y_CM,
  POINT_BULB_CORE_RADIUS_CM,
} from '../domain/optics/presets';
import { resolveOpticalCapabilities } from '../domain/optics/opticalCapabilities';
import {
  clampOccluderXCm,
  resolveEffectiveOpticalOccluderXCm,
} from '../domain/optics/occlusionModel';
import { isPlanarBoxOverlappingLensAperture } from '../domain/optics/pupilRayTrace';
import { solveThinLensParaxial } from '../domain/optics/thinLens3d';
import { prefersReducedMotion } from '../runtime/reducedMotion';
import { getSceneDirector } from '../runtime/sceneDirector';
import { isVideoRenderMode, type QualityMode } from './qualityGovernor';
import { projectObjectBounds, projectWorldPoint } from './threeAnchorProjection';
import { createStudioBackdropTexture } from './studioLookDev';
import {
  createAnalyticLensAperturePass,
  type AnalyticLensAperturePass,
} from './optics/analyticLensAperturePass';
import { createBenchRaysController } from './optics/benchRaysBuilder';
import { createModeAAperturePass } from './optics/modeAAperturePass';
import { createModeADragController, type ModeADragController } from './optics/modeADragController';
import {
  createModeASceneSync,
  installSpatialImageOcclusion,
  type ModeARaysSyncTarget,
} from './optics/modeASceneSync';
import {
  buildUpperSplitParams,
  type ConvexLensCameraPreset,
  type ConvexLensCanvasProps,
  type FLedAlignmentMode,
} from './optics/modeATypes';
import { LAYER_VIRTUAL_IMAGE } from './optics/offscreenPasses';
import { buildOpticalBenchRig, type OpticalBenchRig } from './optics/opticalBenchBuilder';
import { createRailMotionSmoother, type RailMotionSnapshot } from './optics/opticsMotionController';
import { createOpticsSceneHost, type OpticsSceneHost } from './optics/opticsSceneHost';
import { computeCandleFlameSwayCm } from './optics/opticsVisualPolish';

export type {
  ConvexLensCameraPreset,
  ConvexLensCanvasProps,
  FLedAlignmentMode,
};

const CAMERA_PRESETS: Record<
  ConvexLensCameraPreset,
  { pos: [number, number, number]; target: [number, number, number] }
> = {
  'side-2d': { pos: [0, -3.2, 102], target: [0, -3.2, 0] },
  'screen-rear': { pos: [52, 6, 18], target: [20, 0, 0] },
};

function readRailTargets(src: ConvexLensCanvasProps): RailMotionSnapshot {
  return {
    objectDistanceCm: src.objectDistanceCm,
    screenDistanceCm: src.screenDistanceCm,
    lensXCm: src.lensXCm,
    occluderXCm: src.occluderXCm,
    focalLengthCm: src.focalLengthCm,
    lensOffsetYCm: src.lensOffsetYCm,
    sourceOffsetYCm: src.sourceOffsetYCm,
    screenOffsetYCm: src.screenOffsetYCm,
    occluderOffsetYCm: src.occluderOffsetYCm,
    candleBaseYCm: src.candleBaseYCm,
    waxHeightCm: src.waxHeightCm,
  };
}

export function ConvexLensCanvas(props: ConvexLensCanvasProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const propsRef = useRef(props);

  const requestRenderRef = useRef<(() => void) | null>(null);
  const applyCameraPresetRef = useRef<((preset: ConvexLensCameraPreset) => void) | null>(null);
  const lastCameraCmdIdRef = useRef<number>(-1);
  const externalPoseApplierRef = useRef<
    ((pos: [number, number, number], target: [number, number, number], smooth?: boolean) => void) | null
  >(null);
  const setQualityModeRef = useRef<((mode: QualityMode) => void) | null>(null);
  const syncSceneRef = useRef<((probeOnly?: boolean) => void) | null>(null);
  const splitModeToggleRef = useRef<((isSplit: boolean) => void) | null>(null);
  const didInitialSyncRef = useRef(false);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const p0 = propsRef.current;
    const isSplitPaneInit = Boolean(p0.isSplitPane);
    const initTier =
      p0.qualityMode === 'auto' ? (isSplitPaneInit ? 'safe' : 'balanced') : p0.qualityMode;

    const aperturePass = createModeAAperturePass(initTier);
    const splitUpperBackdropHandle = createStudioBackdropTexture({ cornerImprint: false });
    const overlayScene = new Scene();
    const splitViewportSize = new Vector2();
    let lastSourceKey = p0.collimatedParallel ? 'collimated' : p0.sourceKind;

    let isDisposed = false;
    let screenDirty = true;
    let probeOverlayDirty = false;
    let upperScreenDirty = true;
    let skipScreenDirtyInRayAnim = false;
    let lastCandleUpdateMs = 0;
    let lastIdleCandleSubmitMs = 0;
    let prevCandleWorldX: number | null = null;
    let flameTiltPos = 0;
    let flameTiltVel = 0;
    let refineScreenTimer: ReturnType<typeof setTimeout> | null = null;
    let isApplyingExternalPose = false;
    let rayAnimState = {
      progress: 1,
      playing: false,
      lastNonce: p0.rayAnimNonce ?? 0,
    };
    let probeScanState = {
      active: false,
      frac: p0.candleProbeFrac ?? 0.5,
      dir: 1 as 1 | -1,
      lastHudSyncMs: 0,
    };

    const railMotion = createRailMotionSmoother(readRailTargets(p0), {
      omegaRadPerSec: 16.5,
      jumpThresholdCm: 0.65,
    });

    let rig: OpticalBenchRig | null = null;
    let dragCtrl: ModeADragController | null = null;
    let lensRefractionPass: AnalyticLensAperturePass | null = null;
    let latestCandleSwayZ = 0;
    let syncSceneWithParams:
      | ((p: ConvexLensCanvasProps, modeChanged: boolean, raysTarget?: ModeARaysSyncTarget) => void)
      | null = null;
    let upperRaysTarget: ModeARaysSyncTarget | null = null;
    const ensureUpperRaysTarget = (): ModeARaysSyncTarget => {
      if (!upperRaysTarget) {
        const raysGroup = new Group();
        const coneGroup = new Group();
        const blindZoneGroup = new Group();
        raysGroup.visible = false;
        coneGroup.visible = false;
        blindZoneGroup.visible = false;
        rig!.root.add(raysGroup, coneGroup, blindZoneGroup);
        upperRaysTarget = {
          raysGroup,
          coneGroup,
          blindZoneGroup,
          ctrl: createBenchRaysController(raysGroup, coneGroup, blindZoneGroup),
        };
      }
      return upperRaysTarget;
    };

    const host: OpticsSceneHost | null = createOpticsSceneHost({
      container,
      qualityMode: p0.qualityMode,
      autoStartTier: isSplitPaneInit ? 'safe' : 'balanced',
      stencil: true,
      camera: {
        pos: CAMERA_PRESETS['side-2d'].pos,
        target: CAMERA_PRESETS['side-2d'].target,
        fov: 35,
        minDistance: 6,
        maxDistance: 145,
        panBounds: { xMin: -45, xMax: 45, yMin: -18, yMax: 18 },
      },
      getAspect: (w, h) => (propsRef.current.splitConjugate ? w / Math.max(1, h * 0.5) : w / h),
      shouldEnableShadows: (tier) => tier !== 'safe' && !propsRef.current.isSplitPane,
      onTierChange: (tier) => {
        rig?.setQualityTier(tier);
        aperturePass.syncTier(tier, propsRef.current);
        lensRefractionPass?.setQualityTier(tier);
        screenDirty = true;
        upperScreenDirty = true;
      },
      onActiveTierChange: (tier) => propsRef.current.onActiveTierChange?.(tier),
      onRenderStatusChange: (status) => propsRef.current.onRenderStatusChange?.(status),
      onContextLost: () => {
        rayAnimState = { ...rayAnimState, playing: false, progress: 1 };
        dragCtrl?.reset(true);
      },
      onContextRestored: (h) => {
        const restoredScreenTex = aperturePass.handleContextRestored(h.getTier());
        rig?.setScreenTexture(restoredScreenTex);
        splitUpperBackdropHandle.texture.needsUpdate = true;
        screenDirty = true;
        upperScreenDirty = true;
        syncSceneRef.current?.();
      },
      onControlsChange: (h) => {
        if (!isApplyingExternalPose && propsRef.current.onCameraPoseChange) {
          propsRef.current.onCameraPoseChange(
            [h.camera.position.x, h.camera.position.y, h.camera.position.z],
            [h.controls.target.x, h.controls.target.y, h.controls.target.z],
          );
        }
      },
      onFrame: (now, dtSec, h) => {
        if (!rig || !lensRefractionPass || !syncSceneWithParams) return false;
        const p = propsRef.current;
        let keepAnimating = false;

        if (railMotion.isAnimating()) {
          const curRail = railMotion.step(dtSec);
          syncSceneWithParams({ ...p, ...curRail }, false);
          h.markShadowsDirty();
          if (railMotion.isAnimating()) keepAnimating = true;
        }

        if (rig.stepSnapPulse(dtSec)) keepAnimating = true;

        const shouldScanProbe = Boolean(
          p.candleProbeEnabled &&
            p.candleProbeAutoScan &&
            p.sourceKind === 'candle' &&
            !p.collimatedParallel &&
            !p.splitConjugate,
        );
        if (shouldScanProbe) {
          if (!probeScanState.active) {
            probeScanState = {
              active: true,
              frac: Math.max(0, Math.min(1, p.candleProbeFrac ?? 0.5)),
              dir: 1,
              lastHudSyncMs: now,
            };
          }
          const safeStepDt = Math.min(0.05, Math.max(0, dtSec));
          let nextFrac = probeScanState.frac + probeScanState.dir * 0.36 * safeStepDt;
          let nextDir = probeScanState.dir;
          if (nextFrac >= 1) {
            nextFrac = 1;
            nextDir = -1;
          } else if (nextFrac <= 0) {
            nextFrac = 0;
            nextDir = 1;
          }
          probeScanState.frac = nextFrac;
          probeScanState.dir = nextDir;
          const prevSkip = skipScreenDirtyInRayAnim;
          skipScreenDirtyInRayAnim = true;
          try {
            syncSceneWithParams({ ...p, ...railMotion.getCurrent(), candleProbeFrac: nextFrac }, false);
          } finally {
            skipScreenDirtyInRayAnim = prevSkip;
          }
          if (now - probeScanState.lastHudSyncMs >= 100) {
            probeScanState.lastHudSyncMs = now;
            p.onCandleProbeScanSync?.(Number(nextFrac.toFixed(3)));
          }
          keepAnimating = true;
        } else if (probeScanState.active) {
          probeScanState.active = false;
        }

        const reducedMotionActive = prefersReducedMotion();
        if (rayAnimState.playing && !p.rayAnimHidden) {
          const nextProg = reducedMotionActive ? 1 : Math.min(1, rayAnimState.progress + dtSec / 1.35);
          rayAnimState = { ...rayAnimState, progress: nextProg };
          skipScreenDirtyInRayAnim = true;
          try {
            syncSceneRef.current?.();
          } finally {
            skipScreenDirtyInRayAnim = false;
          }
          if (nextProg >= 1) {
            rayAnimState = { ...rayAnimState, playing: false };
            p.onRayAnimComplete?.();
          } else {
            keepAnimating = true;
          }
        }

        let candleSwayOnlyRedraw = false;
        const activeNonCandleMotion = keepAnimating;
        const liveRailNow = railMotion.getCurrent();
        const xSignLive = p.mirrorOpticalX ? -1 : 1;
        rig.setCarriageKnobSpin({
          lensXCm: liveRailNow.lensXCm,
          sourceXCm: liveRailNow.lensXCm - xSignLive * liveRailNow.objectDistanceCm,
          occluderXCm: liveRailNow.lensXCm + xSignLive * liveRailNow.occluderXCm,
        });

        if (!p.collimatedParallel && p.sourceKind === 'candle') {
          const isStaticCandle = reducedMotionActive || h.getTier() === 'safe';
          if (!isStaticCandle) keepAnimating = true;
          const timeSec = isStaticCandle ? 0 : now * 0.001;
          latestCandleSwayZ = isStaticCandle ? 0 : computeCandleFlameSwayCm(timeSec);
          rig.setCandlePhase(timeSec, isStaticCandle ? 0 : 1.0);

          // Inertial underdamped air-drag flame lean coupled to live candle carriage velocity
          const liveCandleWorldX = liveRailNow.lensXCm - xSignLive * liveRailNow.objectDistanceCm;
          if (isStaticCandle || prevCandleWorldX === null) {
            const hadTilt = Math.abs(flameTiltPos) > 0.002;
            prevCandleWorldX = liveCandleWorldX;
            flameTiltPos = 0;
            flameTiltVel = 0;
            rig.setCandleDragTilt(0);
            aperturePass.setCandleTilt(0);
            if (hadTilt && !p.screenRemoved) {
              screenDirty = true;
              if (p.splitConjugate) upperScreenDirty = true;
            }
          } else {
            const safeDt = Math.max(1 / 240, Math.min(0.05, dtSec));
            const velX = Math.max(-75, Math.min(75, (liveCandleWorldX - prevCandleWorldX) / safeDt));
            prevCandleWorldX = liveCandleWorldX;
            const targetTilt = Math.max(-0.78, Math.min(0.78, -velX * 0.0135));
            const omega = 13.5;
            const zeta = 0.44;
            const acc = omega * omega * (targetTilt - flameTiltPos) - 2 * zeta * omega * flameTiltVel;
            const prevTiltPos = flameTiltPos;
            flameTiltVel += acc * safeDt;
            flameTiltPos += flameTiltVel * safeDt;
            let settledToZero = false;
            if (Math.abs(flameTiltPos) < 0.002 && Math.abs(flameTiltVel) < 0.01 && Math.abs(targetTilt) < 0.002) {
              settledToZero = Math.abs(prevTiltPos) >= 0.002;
              flameTiltPos = 0;
              flameTiltVel = 0;
            } else {
              keepAnimating = true;
            }
            rig.setCandleDragTilt(flameTiltPos * xSignLive);
            aperturePass.setCandleTilt(flameTiltPos * xSignLive);
            if (!p.screenRemoved && (Math.abs(flameTiltPos) > 0.012 || settledToZero)) {
              screenDirty = true;
              if (p.splitConjugate) upperScreenDirty = true;
            }
          }

          if (!p.screenRemoved) {
            const swayIntervalMs = p.isSplitPane ? 160 : h.getTier() === 'balanced' ? 135 : 100;
            if (!isStaticCandle && now - lastCandleUpdateMs >= swayIntervalMs) {
              lastCandleUpdateMs = now;
              aperturePass.setCandleSwayZ(latestCandleSwayZ);
              aperturePass.setCandleTilt(flameTiltPos * xSignLive);
              if (!screenDirty) candleSwayOnlyRedraw = true;
              screenDirty = true;
              if (p.splitConjugate) upperScreenDirty = true;
            }
          }
          // Throttle idle candle-sway-only frames (no drag/rail/probe/rayAnim/tilt) to 30fps (high) or 24fps (balanced)
          // so integrated GPUs do not run full 3-pass + 24–36 tap aperture shader at 60fps when the bench is stationary.
          const isIdleCandleOnly =
            !isStaticCandle &&
            !activeNonCandleMotion &&
            flameTiltPos === 0 &&
            flameTiltVel === 0 &&
            !screenDirty &&
            !upperScreenDirty &&
            !probeOverlayDirty &&
            !h.isViewDirty() &&
            !h.cameraMotion.isActive();
          if (isIdleCandleOnly) {
            const minIdleIntervalMs = p.splitConjugate ? 66 : h.getTier() === 'balanced' ? 42 : 33;
            if (now - lastIdleCandleSubmitMs < minIdleIntervalMs) {
              return true;
            }
          }
          probeOverlayDirty = false;
        } else {
          if (Math.abs(flameTiltPos) > 0.002 || prevCandleWorldX !== null) {
            rig.setCandleDragTilt(0);
            aperturePass.setCandleTilt(0);
          }
          prevCandleWorldX = null;
          flameTiltPos = 0;
          flameTiltVel = 0;
        }
        lastIdleCandleSubmitMs = now;

        const renderSingleViewport = (
          viewParams: ConvexLensCanvasProps,
          liveX: number,
          liveY: number,
          liveF: number,
          liveU: number,
          liveOccX: number,
          liveOccOffsetY: number,
          liveSourceOffsetY: number,
          liveCandleBaseY: number,
          liveWaxHeight: number,
          portalBackdropTexture?: Texture,
        ) => {
          const xSign: 1 | -1 = viewParams.mirrorOpticalX ? -1 : 1;
          const clampedOccX = clampOccluderXCm({
            occluderMode: viewParams.occluderMode,
            occluderXCm: liveOccX,
            objectDistanceCm: liveU,
            screenDistanceCm: viewParams.screenDistanceCm,
            screenRemoved: Boolean(viewParams.screenRemoved),
            collimatedParallel: Boolean(viewParams.collimatedParallel),
            lensXCm: liveX,
            mirrorOpticalX: Boolean(viewParams.mirrorOpticalX),
          });
          const minOccLocalX = viewParams.collimatedParallel
            ? (viewParams.mirrorOpticalX ? liveX - BENCH_SAFE_MAX_X_CM : BENCH_SAFE_MIN_X_CM - liveX)
            : -liveU + 0.1;
          const effectiveOpticalOccX = resolveEffectiveOpticalOccluderXCm(
            viewParams.occluderMode,
            clampedOccX,
            DEFAULT_LENS_RADIUS_CM,
            liveF,
            minOccLocalX,
          );
          const fLedOffsetY =
            (viewParams.fLedAlign === 'center-axis' ? -F_LED_CENTER_Y_CM : 0) + liveSourceOffsetY;
          const effectiveSourceOffsetY =
            viewParams.sourceKind === 'f-led' ? fLedOffsetY : liveSourceOffsetY;

          // Single source of truth for occluder capability & through-lens eye accommodation focus
          const opticalCaps = resolveOpticalCapabilities({
            sourceKind: viewParams.sourceKind,
            collimatedParallel: Boolean(viewParams.collimatedParallel),
            focalLengthCm: liveF,
            objectDistanceCm: liveU,
            lensXCm: liveX,
            lensOffsetYCm: liveY,
            occluderMode: viewParams.occluderMode,
            occluderXCm: effectiveOpticalOccX,
            occluderOffsetYCm: liveOccOffsetY,
            occluderCardSizeCm: viewParams.occluderCardSizeCm ?? DEFAULT_OCCLUDER_CARD_SIZE_CM,
            screenDistanceCm: viewParams.screenDistanceCm,
            screenRemoved: Boolean(viewParams.screenRemoved),
            showSpatialImage: Boolean(viewParams.showSpatialImage),
            showSpatialSilhouette: Boolean(viewParams.showSpatialSilhouette),
          });
          const preferOccluderFocus = opticalCaps.preferredLensViewFocusTarget === 'occluder';

          // Update unified single-pass backward pupil-integrated thin-lens refraction shader
          const refractionSol = lensRefractionPass!.update({
            renderer: h.renderer,
            camera: h.camera,
            lensXCm: liveX,
            lensOffsetYCm: liveY,
            focalLengthCm: liveF,
            lensRadiusCm: DEFAULT_LENS_RADIUS_CM,
            xSign,
            sourceKind: viewParams.sourceKind,
            objectDistanceCm: liveU,
            sourceOffsetYCm: effectiveSourceOffsetY,
            sourceRadiusCm: viewParams.sourceDiameterCm * 0.5,
            candleBottomYCm: liveCandleBaseY + Math.max(0.8, liveWaxHeight),
            candleSwayZ: viewParams.sourceKind === 'candle' ? latestCandleSwayZ : 0,
            candleTiltX: viewParams.sourceKind === 'candle' ? flameTiltPos * xSign : 0,
            collimatedParallel: Boolean(viewParams.collimatedParallel),
            occluderMode: viewParams.occluderMode,
            occluderXCm: effectiveOpticalOccX,
            occluderOffsetYCm: liveOccOffsetY,
            occluderCardSizeCm: viewParams.occluderCardSizeCm ?? DEFAULT_OCCLUDER_CARD_SIZE_CM,
            preferOccluderFocus,
            backdropTexture: portalBackdropTexture ?? h.backdropTexture,
          });

          // Hide ONLY foreground REAL aerial images/silhouettes when their true 3D planar bounding box
          // overlaps the lens aperture disk from the image side (virtual aerial images sit behind the
          // lens and are naturally clipped pixel-perfectly by apertureMesh depth!).
          const prevSpatialVis = rig!.spatialImage.group.visible;
          const prevSilhouetteVis = rig!.spatialSilhouette.group.visible;
          let hideSpatialImage = false;
          if (
            refractionSol.active &&
            prevSpatialVis &&
            !rig!.spatialImage.isVirtualStyle() &&
            !viewParams.collimatedParallel
          ) {
            const parax = solveThinLensParaxial(liveF, liveU, liveY, liveX);
            if (parax.signedMagnification !== null && parax.imageDistanceCm !== null) {
              const m = parax.signedMagnification;
              const imgWorldX = rig!.spatialImage.group.position.x;
              let yA: number;
              let yB: number;
              let halfZ: number;
              if (viewParams.sourceKind === 'f-led') {
                yA = liveY + m * (0.2 + fLedOffsetY - liveY);
                yB = liveY + m * (3.35 + fLedOffsetY - liveY);
                halfZ = Math.abs(m) * 1.1;
              } else if (viewParams.sourceKind === 'candle') {
                const fBot = liveCandleBaseY + Math.max(0.8, liveWaxHeight);
                const fTop = fBot + CANDLE_FLAME_HEIGHT_CM;
                yA = liveY + m * (fBot - liveY);
                yB = liveY + m * (fTop - liveY);
                halfZ = Math.abs(m) * CANDLE_FLAME_MAX_RADIUS_CM;
              } else {
                const cyImg = liveY + m * (liveSourceOffsetY - liveY);
                const rPt = Math.max(POINT_BULB_CORE_RADIUS_CM, Math.abs(m) * POINT_BULB_CORE_RADIUS_CM);
                yA = cyImg - rPt;
                yB = cyImg + rPt;
                halfZ = rPt;
              }
              hideSpatialImage = isPlanarBoxOverlappingLensAperture({
                cameraPos: [h.camera.position.x, h.camera.position.y, h.camera.position.z],
                worldXCm: imgWorldX,
                yMinCm: Math.min(yA, yB),
                yMaxCm: Math.max(yA, yB),
                zMinCm: -halfZ,
                zMaxCm: halfZ,
                lensXCm: liveX,
                lensOffsetYCm: liveY,
                lensRadiusCm: DEFAULT_LENS_RADIUS_CM,
              });
            }
          }

          let hideSilhouetteImage = false;
          if (
            refractionSol.active &&
            prevSilhouetteVis &&
            !rig!.spatialSilhouette.isVirtualVisible()
          ) {
            const silBounds = rig!.spatialSilhouette.getActiveWorldBounds();
            if (silBounds) {
              hideSilhouetteImage = isPlanarBoxOverlappingLensAperture({
                cameraPos: [h.camera.position.x, h.camera.position.y, h.camera.position.z],
                worldXCm: silBounds.worldXCm,
                yMinCm: silBounds.yMinCm,
                yMaxCm: silBounds.yMaxCm,
                zMinCm: silBounds.zMinCm,
                zMaxCm: silBounds.zMaxCm,
                lensXCm: liveX,
                lensOffsetYCm: liveY,
                lensRadiusCm: DEFAULT_LENS_RADIUS_CM,
              });
            }
          }

          // Keep focal beacons on the camera side of the lens plane (e.g. +F in Fig. 1) visible in front
          // of opaque apertureMesh with depthTest=true so screens/images closer to camera still occlude them.
          rig!.setFocalBeaconsOverlayMode(false);
          rig!.focalUnderlayGroup.visible = true;
          const camSide = h.camera.position.x - liveX;
          for (const beacon of rig!.focalBeacons) {
            beacon.quaternion.copy(h.camera.quaternion);
            const inRange = beacon.userData.inRange !== false;
            beacon.visible = inRange;
            const isFrontOfLens =
              refractionSol.active && inRange && (beacon.position.x - liveX) * camSide > 0.1;
            const desiredParent = isFrontOfLens ? rig!.focalOverlayGroup : rig!.focalUnderlayGroup;
            if (beacon.parent !== desiredParent) {
              desiredParent.add(beacon);
            }
            beacon.traverse((obj) => {
              const m = (obj as Mesh).material as MeshBasicMaterial | undefined;
              if (m && m.depthTest !== isFrontOfLens) {
                m.depthTest = isFrontOfLens;
              }
            });
          }

          h.renderer.autoClear = true;
          h.renderer.render(h.underlayScene, h.camera);

          const prevAutoClearMain = h.renderer.autoClear;
          try {
            if (hideSpatialImage) rig!.spatialImage.group.visible = false;
            if (hideSilhouetteImage) rig!.spatialSilhouette.group.visible = false;
            h.renderer.autoClear = false;
            h.renderer.clearDepth();
            h.camera.layers.enable(0);
            h.camera.layers.enable(LAYER_VIRTUAL_IMAGE);
            h.renderer.render(h.scene, h.camera);
          } finally {
            rig!.spatialImage.group.visible = prevSpatialVis;
            rig!.spatialSilhouette.group.visible = prevSilhouetteVis;
            h.renderer.autoClear = prevAutoClearMain;
          }

          for (const child of rig!.focalOverlayGroup.children) {
            child.quaternion.copy(h.camera.quaternion);
          }
          const prevAutoClearOverlay = h.renderer.autoClear;
          try {
            h.renderer.autoClear = false;
            h.renderer.render(overlayScene, h.camera);
          } finally {
            h.renderer.autoClear = prevAutoClearOverlay;
          }
        };

        const liveRail = railMotion.getCurrent();
        if (p.splitConjugate) {
          h.renderer.getSize(splitViewportSize);
          const w = splitViewportSize.x;
          const height = splitViewportSize.y;
          const halfH = Math.floor(height * 0.5);
          const upperParams = buildUpperSplitParams(p);
          const lowerParams: ConvexLensCanvasProps = { ...p, ...liveRail };
          const upperRt = aperturePass.ensureUpperScreenRt(h.getTier());

          const upperTarget = ensureUpperRaysTarget();
          const prevLowerRaysVis = rig.raysGroup.visible;
          const prevLowerConeVis = rig.coneGroup.visible;
          const prevLowerBlindVis = rig.blindZoneGroup.visible;
          const prevSkip = skipScreenDirtyInRayAnim;
          let lowerPaneSynced = false;
          skipScreenDirtyInRayAnim = true;
          try {
            // 1. Upper pane: explicitly sync upper uniforms before rendering upperScreenRt & viewport
            rig.raysGroup.visible = false;
            rig.coneGroup.visible = false;
            rig.blindZoneGroup.visible = false;
            syncSceneWithParams(upperParams, false, upperTarget);
            const upperSign: 1 | -1 = upperParams.mirrorOpticalX ? -1 : 1;
            rig.setCandleDragTilt(flameTiltPos * upperSign);
            aperturePass.setCandleTilt(flameTiltPos * upperSign);
            if (!p.screenRemoved && upperScreenDirty) {
              aperturePass.renderToTarget(h.renderer, upperRt, candleSwayOnlyRedraw);
              upperScreenDirty = false;
            }
            h.renderer.setScissorTest(true);

            h.underlayScene.background = splitUpperBackdropHandle.texture;
            rig.setScreenTexture(upperRt.texture);
            h.renderer.setViewport(0, halfH, w, height - halfH);
            h.renderer.setScissor(0, halfH, w, height - halfH);
            renderSingleViewport(
              upperParams,
              upperParams.lensXCm,
              upperParams.lensOffsetYCm,
              upperParams.focalLengthCm,
              upperParams.objectDistanceCm,
              upperParams.occluderXCm,
              upperParams.occluderOffsetYCm,
              upperParams.sourceOffsetYCm,
              upperParams.candleBaseYCm,
              upperParams.waxHeightCm,
              splitUpperBackdropHandle.texture,
            );

            // 2. Lower pane: explicitly sync lower uniforms BEFORE rendering screenRt & viewport
            upperTarget.raysGroup.visible = false;
            upperTarget.coneGroup.visible = false;
            upperTarget.blindZoneGroup.visible = false;
            rig.raysGroup.visible = prevLowerRaysVis;
            rig.coneGroup.visible = prevLowerConeVis;
            rig.blindZoneGroup.visible = prevLowerBlindVis;

            syncSceneWithParams(lowerParams, false);
            lowerPaneSynced = true;
            rig.setCandleDragTilt(flameTiltPos * xSignLive);
            aperturePass.setCandleTilt(flameTiltPos * xSignLive);
            if (!p.screenRemoved && screenDirty) {
              aperturePass.renderToTarget(h.renderer, aperturePass.screenRt, candleSwayOnlyRedraw);
              screenDirty = false;
            }
            h.underlayScene.background = h.backdropTexture;
            rig.setScreenTexture(aperturePass.screenRt.texture);
            h.renderer.setViewport(0, 0, w, halfH);
            h.renderer.setScissor(0, 0, w, halfH);
            renderSingleViewport(
              p,
              liveRail.lensXCm,
              liveRail.lensOffsetYCm ?? p.lensOffsetYCm,
              liveRail.focalLengthCm,
              liveRail.objectDistanceCm,
              liveRail.occluderXCm,
              liveRail.occluderOffsetYCm ?? p.occluderOffsetYCm,
              liveRail.sourceOffsetYCm ?? p.sourceOffsetYCm,
              liveRail.candleBaseYCm ?? p.candleBaseYCm,
              liveRail.waxHeightCm ?? p.waxHeightCm,
            );
          } finally {
            if (!lowerPaneSynced) {
              syncSceneWithParams(lowerParams, false);
            }
            skipScreenDirtyInRayAnim = prevSkip;
            upperTarget.raysGroup.visible = false;
            upperTarget.coneGroup.visible = false;
            upperTarget.blindZoneGroup.visible = false;
            rig.raysGroup.visible = prevLowerRaysVis;
            rig.coneGroup.visible = prevLowerConeVis;
            rig.blindZoneGroup.visible = prevLowerBlindVis;
            h.underlayScene.background = h.backdropTexture;
            h.renderer.setScissorTest(false);
            h.renderer.setViewport(0, 0, w, height);
            rig.setCandleDragTilt(flameTiltPos * xSignLive);
            aperturePass.setCandleTilt(flameTiltPos * xSignLive);
            rig.setScreenTexture(aperturePass.screenRt.texture);
          }
        } else {
          if (!p.screenRemoved && screenDirty) {
            aperturePass.renderToTarget(h.renderer, aperturePass.screenRt, candleSwayOnlyRedraw);
            screenDirty = false;
          }
          renderSingleViewport(
            p,
            liveRail.lensXCm,
            liveRail.lensOffsetYCm ?? p.lensOffsetYCm,
            liveRail.focalLengthCm,
            liveRail.objectDistanceCm,
            liveRail.occluderXCm,
            liveRail.occluderOffsetYCm ?? p.occluderOffsetYCm,
            liveRail.sourceOffsetYCm ?? p.sourceOffsetYCm,
            liveRail.candleBaseYCm ?? p.candleBaseYCm,
            liveRail.waxHeightCm ?? p.waxHeightCm,
          );
        }

        return keepAnimating;
      },
    });

    if (!host) {
      aperturePass.dispose();
      splitUpperBackdropHandle.dispose();
      return;
    }

    const screenTexture = aperturePass.configurePrecision(host.renderer, host.getTier());
    rig = buildOpticalBenchRig(screenTexture, 4096, () => {
      rig?.setQualityTier(host.getTier());
      host.markShadowsDirty();
      host.requestFrame();
    });
    host.scene.add(rig.root);
    host.underlayScene.add(rig.focalUnderlayGroup);
    overlayScene.add(rig.focalOverlayGroup);
    rig.setQualityTier(host.getTier());

    const spatialOcc = installSpatialImageOcclusion(rig);
    lensRefractionPass = createAnalyticLensAperturePass(host.getTier(), host.backdropTexture);
    host.scene.add(lensRefractionPass.apertureMesh);

    syncSceneWithParams = createModeASceneSync({
      rig,
      aperturePass,
      spatialOcc,
      getTier: () => host.getTier(),
      isDragging: () => dragCtrl?.isDragging() ?? false,
      isDisposed: () => isDisposed,
      getSkipScreenDirty: () => skipScreenDirtyInRayAnim,
      getRayAnimState: () => rayAnimState,
      setRayAnimState: (next) => {
        rayAnimState = next;
      },
      onMarkScreenDirty: () => {
        screenDirty = true;
        upperScreenDirty = true;
        host.markShadowsDirty();
        host.requestFrame();
      },
      onScheduleRefine: (cb) => {
        if (refineScreenTimer !== null) clearTimeout(refineScreenTimer);
        refineScreenTimer = setTimeout(() => {
          refineScreenTimer = null;
          cb();
        }, 95);
      },
      onCancelRefine: () => {
        if (refineScreenTimer !== null) {
          clearTimeout(refineScreenTimer);
          refineScreenTimer = null;
        }
      },
      onSyncCompleted: (modeChanged) => {
        dragCtrl?.checkStillValid(modeChanged);
      },
    });

    dragCtrl = createModeADragController({
      canvas: host.canvas,
      camera: host.camera,
      controls: host.controls,
      rig,
      getProps: () => propsRef.current,
      withUpperPaneRig: (fn) => {
        const p = propsRef.current;
        const upper = buildUpperSplitParams(p);
        const r = rig!;
        // Lightweight transform-only swap for hover/pick raycasting (avoids rebuilding rays/cones/uniforms per mousemove)
        const prevLensX = r.lensAssembly.group.position.x;
        const prevSrcX = r.sourceAssembly.group.position.x;
        const prevSrcScaleX = r.sourceAssembly.group.scale.x;
        const prevFLedScaleZ = r.sourceAssembly.fLedGroup.scale.z;
        const prevScrX = r.screenAssembly.group.position.x;
        const prevScrScaleX = r.screenAssembly.group.scale.x;
        const prevScrFrameScaleZ = r.screenAssembly.frameGroup.scale.z;
        const prevOccX = r.occluderAssembly.group.position.x;
        const prevOccScaleX = r.occluderAssembly.group.scale.x;
        const prevOccOneScaleZ = r.occluderAssembly.oneShapeGroup.scale.z;
        try {
          const upperSign = upper.mirrorOpticalX ? -1 : 1;
          r.lensAssembly.group.position.x = upper.lensXCm;
          r.sourceAssembly.group.position.x = upper.lensXCm - upperSign * upper.objectDistanceCm;
          r.sourceAssembly.group.scale.x = upperSign;
          r.sourceAssembly.fLedGroup.scale.z = upperSign;
          r.screenAssembly.group.position.x = upper.lensXCm + upperSign * upper.screenDistanceCm;
          r.screenAssembly.group.scale.x = upperSign;
          r.screenAssembly.frameGroup.scale.z = upperSign;
          r.occluderAssembly.group.position.x = upper.lensXCm + upperSign * upper.occluderXCm;
          r.occluderAssembly.group.scale.x = upperSign;
          r.occluderAssembly.oneShapeGroup.scale.z = upperSign;
          r.lensAssembly.group.updateMatrixWorld(true);
          r.sourceAssembly.group.updateMatrixWorld(true);
          r.screenAssembly.group.updateMatrixWorld(true);
          r.occluderAssembly.group.updateMatrixWorld(true);
          return fn();
        } finally {
          r.lensAssembly.group.position.x = prevLensX;
          r.sourceAssembly.group.position.x = prevSrcX;
          r.sourceAssembly.group.scale.x = prevSrcScaleX;
          r.sourceAssembly.fLedGroup.scale.z = prevFLedScaleZ;
          r.screenAssembly.group.position.x = prevScrX;
          r.screenAssembly.group.scale.x = prevScrScaleX;
          r.screenAssembly.frameGroup.scale.z = prevScrFrameScaleZ;
          r.occluderAssembly.group.position.x = prevOccX;
          r.occluderAssembly.group.scale.x = prevOccScaleX;
          r.occluderAssembly.oneShapeGroup.scale.z = prevOccOneScaleZ;
          r.lensAssembly.group.updateMatrixWorld(true);
          r.sourceAssembly.group.updateMatrixWorld(true);
          r.screenAssembly.group.updateMatrixWorld(true);
          r.occluderAssembly.group.updateMatrixWorld(true);
        }
      },
      onRequestFrame: () => host.requestFrame(),
      onDragEndRestoreQuality: () => {
        aperturePass.syncTier(host.getTier(), propsRef.current);
        screenDirty = true;
        upperScreenDirty = true;
      },
    });

    const syncSceneFromProps = (probeOnly = false) => {
      const p = propsRef.current;
      const currentSourceKey = p.collimatedParallel ? 'collimated' : p.sourceKind;
      const sourcePresetChanged = currentSourceKey !== lastSourceKey;
      lastSourceKey = currentSourceKey;
      const immediate =
        sourcePresetChanged ||
        (dragCtrl?.isDragging() ?? false) ||
        Boolean(p.isSplitPane) ||
        prefersReducedMotion() ||
        isVideoRenderMode();
      railMotion.setTargets(readRailTargets(p), immediate);
      const effectiveProbeFrac = probeScanState.active ? probeScanState.frac : p.candleProbeFrac;
      if (probeOnly) {
        probeOverlayDirty = true;
        const prevSkip = skipScreenDirtyInRayAnim;
        skipScreenDirtyInRayAnim = true;
        try {
          syncSceneWithParams!({ ...p, ...railMotion.getCurrent(), candleProbeFrac: effectiveProbeFrac }, false);
        } finally {
          skipScreenDirtyInRayAnim = prevSkip;
        }
        return;
      }
      syncSceneWithParams!({ ...p, ...railMotion.getCurrent(), candleProbeFrac: effectiveProbeFrac }, false);
    };

    const applyCameraPose = (
      pos: [number, number, number],
      target: [number, number, number],
      smooth = false,
    ) => {
      isApplyingExternalPose = true;
      try {
        host.flyTo(pos, target, host.camera.fov, !smooth || prefersReducedMotion());
      } finally {
        isApplyingExternalPose = false;
      }
    };

    applyCameraPresetRef.current = (preset) => {
      const pCur = propsRef.current;
      if (Boolean(pCur.splitConjugate) || Boolean(pCur.isSplitPane)) {
        if (preset === 'side-2d') {
          host.flyTo([0, 3.0, 88], [0, -5.5, 0], 34, prefersReducedMotion());
        }
        return;
      }
      const cfg = CAMERA_PRESETS[preset];
      host.flyTo(cfg.pos, cfg.target, 35, prefersReducedMotion());
    };
    externalPoseApplierRef.current = applyCameraPose;
    setQualityModeRef.current = (mode) => host.setQualityMode(mode);
    requestRenderRef.current = () => host.requestFrame();
    syncSceneRef.current = syncSceneFromProps;
    splitModeToggleRef.current = (isSplit) => {
      host.updateSize();
      const instant = prefersReducedMotion();
      if (isSplit) {
        host.flyTo([0, 3.0, 88], [0, -5.5, 0], 34, instant);
      } else {
        host.flyTo(CAMERA_PRESETS['side-2d'].pos, CAMERA_PRESETS['side-2d'].target, 35, instant);
      }
      screenDirty = true;
      upperScreenDirty = true;
      syncSceneFromProps();
      host.requestFrame();
    };

    propsRef.current.onRegisterPoseApplier?.(applyCameraPose);
    propsRef.current.onRegisterPoseGetter?.(() => ({
      pos: [host.camera.position.x, host.camera.position.y, host.camera.position.z],
      target: [host.controls.target.x, host.controls.target.y, host.controls.target.z],
    }));
    const unregisterAnchors = getSceneDirector().registerAnchorProvider((targetId) => {
      if (!rig) return null;
      if (targetId === 'screen' || targetId === 'screen-image') {
        return projectObjectBounds(rig.screenAssembly.frontFace, host.camera, host.canvas, 0.008);
      }
      if (targetId === 'occluder') {
        return projectObjectBounds(rig.occluderAssembly.group, host.camera, host.canvas, 0.008);
      }
      if (targetId === 'occluder-top-edge') {
        const occTarget =
          rig.occluderAssembly.oneShapeGroup.visible && rig.occluderAssembly.oneShapeGroup.children[1]
            ? rig.occluderAssembly.oneShapeGroup.children[1]
            : rig.occluderAssembly.group;
        occTarget.updateWorldMatrix(true, true);
        const b = new Box3().setFromObject(occTarget);
        if (b.isEmpty()) return null;
        const c = b.getCenter(new Vector3());
        return projectWorldPoint(new Vector3(c.x, b.max.y, c.z), host.camera, host.canvas);
      }
      if (targetId === 'source') {
        return projectObjectBounds(rig.sourceAssembly.group, host.camera, host.canvas, 0.008);
      }
      return null;
    });

    if (p0.isSplitPane) {
      host.flyTo([0, 3.0, 88], [0, -5.5, 0], 34, true);
    }
    syncSceneFromProps();
    host.requestFrame();

    return () => {
      isDisposed = true;
      unregisterAnchors();
      if (refineScreenTimer !== null) {
        clearTimeout(refineScreenTimer);
        refineScreenTimer = null;
      }
      propsRef.current.onRegisterPoseApplier?.(null);
      propsRef.current.onRegisterPoseGetter?.(null);
      dragCtrl?.dispose();
      if (upperRaysTarget) {
        upperRaysTarget.ctrl.dispose();
        upperRaysTarget.raysGroup.removeFromParent();
        upperRaysTarget.coneGroup.removeFromParent();
        upperRaysTarget.blindZoneGroup.removeFromParent();
        upperRaysTarget = null;
      }
      rig?.dispose();
      lensRefractionPass?.dispose();
      aperturePass.dispose();
      splitUpperBackdropHandle.dispose();
      host.dispose();
      requestRenderRef.current = null;
      applyCameraPresetRef.current = null;
      externalPoseApplierRef.current = null;
      setQualityModeRef.current = null;
      syncSceneRef.current = null;
      splitModeToggleRef.current = null;
      didInitialSyncRef.current = false;
    };
  }, []);

  useLayoutEffect(() => {
    propsRef.current = props;
  });

  useEffect(() => {
    if (!didInitialSyncRef.current) {
      didInitialSyncRef.current = true;
      return;
    }
    syncSceneRef.current?.();
    requestRenderRef.current?.();
  }, [
    props.focalLengthCm,
    props.objectDistanceCm,
    props.screenDistanceCm,
    props.lensXCm,
    props.lensOffsetYCm,
    props.sourceOffsetYCm,
    props.screenOffsetYCm,
    props.screenRemoved,
    props.sourceKind,
    props.fLedAlign,
    props.sourceDiameterCm,
    props.waxHeightCm,
    props.candleBaseYCm,
    props.screenMaterial,
    props.rulerMode,
    props.collimatedParallel,
    props.occluderMode,
    props.occluderXCm,
    props.occluderOffsetYCm,
    props.occluderCardSizeCm,
    props.rayDisplayLevel,
    props.showLightCone,
    props.showSpatialImage,
    props.showSpatialSilhouette,
    props.oneShapeRayTarget,
    props.showBlindZone,
    props.showUmbraZone,
    props.showAxisAndFocal,
    props.reversibilityGhostXCm,
    props.rayAnimNonce,
    props.rayAnimHidden,
    props.reverseRays,
    props.mirrorOpticalX,
    props.splitConjugate?.lensXCm,
    props.splitConjugate?.objectDistanceCm,
    props.splitConjugate?.screenDistanceCm,
    props.splitConjugate?.occluderXCm,
  ]);

  useEffect(() => {
    if (!didInitialSyncRef.current) return;
    if (!props.candleProbeAutoScan) {
      syncSceneRef.current?.(true);
    }
    requestRenderRef.current?.();
  }, [props.candleProbeEnabled, props.candleProbeFrac, props.candleProbeAutoScan]);

  const hasSplitConjugate = Boolean(props.splitConjugate);
  const prevSplitRef = useRef(hasSplitConjugate);
  useEffect(() => {
    if (prevSplitRef.current !== hasSplitConjugate) {
      prevSplitRef.current = hasSplitConjugate;
      splitModeToggleRef.current?.(hasSplitConjugate);
    }
  }, [hasSplitConjugate]);

  useEffect(() => {
    setQualityModeRef.current?.(props.qualityMode);
  }, [props.qualityMode]);

  useEffect(() => {
    const cmd = props.cameraCommand;
    if (!cmd || cmd.id === lastCameraCmdIdRef.current) return;
    lastCameraCmdIdRef.current = cmd.id;
    applyCameraPresetRef.current?.(cmd.preset);
  }, [props.cameraCommand]);

  useEffect(() => {
    if (props.externalCameraPose) {
      externalPoseApplierRef.current?.(
        props.externalCameraPose.pos,
        props.externalCameraPose.target,
      );
    }
  }, [props.externalCameraPose]);

  return (
    <div
      ref={containerRef}
      style={{
        width: '100%',
        height: '100%',
        position: 'relative',
        overflow: 'hidden',
        userSelect: 'none',
      }}
      data-testid="convex-lens-3d-canvas"
    />
  );
}
