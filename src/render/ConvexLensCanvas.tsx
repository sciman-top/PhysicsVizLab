import { useEffect, useLayoutEffect, useRef } from 'react';
import { Scene } from 'three';
import { solveThinLensParaxial } from '../domain/optics/thinLens3d';
import { prefersReducedMotion } from '../runtime/reducedMotion';
import type { QualityMode } from './qualityGovernor';
import { createStudioBackdropTexture } from './studioLookDev';
import { createModeAAperturePass } from './optics/modeAAperturePass';
import { createModeADragController, type ModeADragController } from './optics/modeADragController';
import { createModeASceneSync, installSpatialImageOcclusion } from './optics/modeASceneSync';
import {
  buildUpperSplitParams,
  type ConvexLensCameraPreset,
  type ConvexLensCanvasProps,
  type FLedAlignmentMode,
} from './optics/modeATypes';
import { createVirtualPortalPass, LAYER_VIRTUAL_IMAGE } from './optics/offscreenPasses';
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
  studio: { pos: [-11.5, 7.6, 86], target: [-1.0, -1.8, 0] },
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

    let isDisposed = false;
    let screenDirty = true;
    let upperScreenDirty = true;
    let skipScreenDirtyInRayAnim = false;
    let lastCandleUpdateMs = 0;
    let refineScreenTimer: ReturnType<typeof setTimeout> | null = null;
    let isApplyingExternalPose = false;
    let rayAnimState = {
      progress: 1,
      playing: false,
      lastNonce: p0.rayAnimNonce ?? 0,
    };

    const railMotion = createRailMotionSmoother(readRailTargets(p0), {
      omegaRadPerSec: 16.5,
      jumpThresholdCm: 0.65,
    });

    let rig: OpticalBenchRig | null = null;
    let dragCtrl: ModeADragController | null = null;
    let virtualPortalPass: ReturnType<typeof createVirtualPortalPass> | null = null;
    let syncSceneWithParams: ((p: ConvexLensCanvasProps, modeChanged: boolean) => void) | null = null;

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
      shouldEnableShadows: (tier) => tier === 'high' && !propsRef.current.isSplitPane,
      onTierChange: (tier) => {
        rig?.setQualityTier(tier);
        aperturePass.syncTier(tier, propsRef.current);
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
        aperturePass.handleContextRestored(h.getTier());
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
        if (!rig || !virtualPortalPass || !syncSceneWithParams) return false;
        const p = propsRef.current;
        let keepAnimating = false;

        if (railMotion.isAnimating()) {
          const curRail = railMotion.step(dtSec);
          syncSceneWithParams({ ...p, ...curRail }, false);
          if (railMotion.isAnimating()) keepAnimating = true;
        }

        if (rig.stepSnapPulse(dtSec)) keepAnimating = true;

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
        if (!p.collimatedParallel && p.sourceKind === 'candle') {
          const isStaticCandle = reducedMotionActive || h.getTier() === 'safe';
          if (!isStaticCandle) keepAnimating = true;
          const timeSec = isStaticCandle ? 0 : now * 0.001;
          rig.setCandlePhase(timeSec, isStaticCandle ? 0 : 1.0);
          if (!p.screenRemoved) {
            const swayIntervalMs = p.isSplitPane ? 160 : 100;
            if (!isStaticCandle && now - lastCandleUpdateMs >= swayIntervalMs) {
              lastCandleUpdateMs = now;
              aperturePass.setCandleSwayZ(computeCandleFlameSwayCm(timeSec));
              if (!screenDirty) candleSwayOnlyRedraw = true;
              screenDirty = true;
              if (p.splitConjugate) upperScreenDirty = true;
            }
          }
        }

        const renderSingleViewport = (
          viewParams: ConvexLensCanvasProps,
          liveX: number,
          liveY: number,
          liveF: number,
          liveU: number,
        ) => {
          const xSign = viewParams.mirrorOpticalX ? -1 : 1;
          const solView = !viewParams.collimatedParallel
            ? solveThinLensParaxial(liveF, liveU, liveY)
            : null;
          const dxFromLens = h.camera.position.x - liveX;
          const lensDistXZ = Math.max(1e-3, Math.hypot(dxFromLens, h.camera.position.z));
          const isViewingFromImageSide =
            dxFromLens * xSign > 1.5 && Math.abs(dxFromLens) / lensDistXZ >= 0.42;
          const useModeAVirtualPortal = Boolean(
            !viewParams.collimatedParallel &&
              solView?.imageType === 'virtual' &&
              solView.imageDistanceCm !== null &&
              rig!.spatialImage.group.visible &&
              isViewingFromImageSide,
          );

          rig!.setFocalBeaconsOverlayMode(false);
          rig!.focalUnderlayGroup.visible = true;
          for (const beacon of rig!.focalBeacons) {
            beacon.quaternion.copy(h.camera.quaternion);
            beacon.visible = beacon.userData.inRange !== false;
          }

          h.renderer.autoClear = true;
          h.renderer.render(h.underlayScene, h.camera);

          const prevAutoClearMain = h.renderer.autoClear;
          try {
            h.renderer.autoClear = false;
            h.renderer.clearDepth();
            if (useModeAVirtualPortal) {
              virtualPortalPass!.render({
                renderer: h.renderer,
                scene: h.scene,
                camera: h.camera,
                rig: rig!,
                lensXCm: liveX,
                lensOffsetYCm: liveY,
              });
            } else {
              h.camera.layers.enable(0);
              h.camera.layers.enable(LAYER_VIRTUAL_IMAGE);
              h.renderer.render(h.scene, h.camera);
            }
          } finally {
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
          const w = container.clientWidth;
          const height = container.clientHeight;
          const halfH = Math.floor(height * 0.5);
          const upperParams = buildUpperSplitParams(p);
          const upperRt = aperturePass.ensureUpperScreenRt(h.getTier());

          if (!p.screenRemoved && screenDirty) {
            aperturePass.renderToTarget(h.renderer, aperturePass.screenRt, candleSwayOnlyRedraw);
            screenDirty = false;
          }

          const prevSkip = skipScreenDirtyInRayAnim;
          skipScreenDirtyInRayAnim = true;
          try {
            syncSceneWithParams(upperParams, false);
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
            );

            h.underlayScene.background = h.backdropTexture;
            syncSceneWithParams({ ...p, ...liveRail }, false);
            rig.setScreenTexture(aperturePass.screenRt.texture);
            h.renderer.setViewport(0, 0, w, halfH);
            h.renderer.setScissor(0, 0, w, halfH);
            renderSingleViewport(
              p,
              liveRail.lensXCm,
              liveRail.lensOffsetYCm ?? p.lensOffsetYCm,
              liveRail.focalLengthCm,
              liveRail.objectDistanceCm,
            );
          } finally {
            skipScreenDirtyInRayAnim = prevSkip;
            h.underlayScene.background = h.backdropTexture;
            h.renderer.setScissorTest(false);
            h.renderer.setViewport(0, 0, w, height);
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

    rig = buildOpticalBenchRig(aperturePass.screenRt.texture, 4096, () => {
      rig?.setQualityTier(host.getTier());
      host.markShadowsDirty();
      host.requestFrame();
    });
    host.scene.add(rig.root);
    host.underlayScene.add(rig.focalUnderlayGroup);
    overlayScene.add(rig.focalOverlayGroup);
    rig.setQualityTier(host.getTier());

    const spatialOcc = installSpatialImageOcclusion(rig);
    virtualPortalPass = createVirtualPortalPass(host.backdropTexture);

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
        }, 160);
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
          r.root.updateMatrixWorld(true);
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
          r.root.updateMatrixWorld(true);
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
      const immediate = (dragCtrl?.isDragging() ?? false) || Boolean(p.isSplitPane) || prefersReducedMotion();
      railMotion.setTargets(readRailTargets(p), immediate);
      if (probeOnly) {
        const prevSkip = skipScreenDirtyInRayAnim;
        skipScreenDirtyInRayAnim = true;
        try {
          syncSceneWithParams!({ ...p, ...railMotion.getCurrent() }, false);
        } finally {
          skipScreenDirtyInRayAnim = prevSkip;
        }
        return;
      }
      syncSceneWithParams!({ ...p, ...railMotion.getCurrent() }, false);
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
      const cfg = CAMERA_PRESETS[preset];
      host.flyTo(cfg.pos, cfg.target, 35, prefersReducedMotion());
    };
    externalPoseApplierRef.current = applyCameraPose;
    setQualityModeRef.current = (mode) => host.setQualityMode(mode);
    requestRenderRef.current = () => host.requestFrame();
    syncSceneRef.current = syncSceneFromProps;
    splitModeToggleRef.current = (isSplit) => {
      host.updateSize();
      if (isSplit) {
        host.flyTo([0, 3.0, 88], [0, -5.5, 0], 34, true);
      } else {
        host.flyTo(CAMERA_PRESETS['side-2d'].pos, CAMERA_PRESETS['side-2d'].target, 35, true);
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

    if (p0.isSplitPane) {
      host.flyTo([0, 3.0, 88], [0, -5.5, 0], 34, true);
    }
    syncSceneFromProps();
    host.requestFrame();

    return () => {
      isDisposed = true;
      if (refineScreenTimer !== null) {
        clearTimeout(refineScreenTimer);
        refineScreenTimer = null;
      }
      propsRef.current.onRegisterPoseApplier?.(null);
      propsRef.current.onRegisterPoseGetter?.(null);
      dragCtrl?.dispose();
      rig?.dispose();
      virtualPortalPass?.dispose();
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
    props.showBlindZone,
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
    syncSceneRef.current?.(true);
    requestRenderRef.current?.();
  }, [props.candleProbeEnabled, props.candleProbeFrac]);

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
    if (props.cameraCommand) {
      applyCameraPresetRef.current?.(props.cameraCommand.preset);
    }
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
