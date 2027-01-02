import { useEffect, useLayoutEffect, useRef } from 'react';
import { Mesh, Object3D, Plane, Vector3, type Raycaster } from 'three';
import convexBenchGlbUrl from '../../../assets/models/convex-lens/convex-lens-bench.glb?url';
import { createStickySnapper } from '../../domain/optics/stickySnap';
import { isPlanarBoxOverlappingLensAperture } from '../../domain/optics/pupilRayTrace';
import {
  EYE_VIEWING_MIN_GLASSES_TO_EYE_CM,
  F_LED_CENTER_Y_CM,
  F_LED_HALF_SPAN_CM,
  computeEyeViewingMinEyeXCm,
  computeEyeViewingMinGlassesGapCm,
} from '../../domain/optics/presets';
import {
  EYE_EMMETROPIA_RETINA_CM,
  EYE_VIEWING_MAIN_LENS_RADIUS_CM,
} from '../../domain/optics/humanEyeEngine';
import { solveThinLensParaxial } from '../../domain/optics/thinLens3d';
import { prefersReducedMotion } from '../../runtime/reducedMotion';
import { getSceneDirector } from '../../runtime/sceneDirector';
import type { QualityMode, QualityTier } from '../qualityGovernor';
import { projectObjectBounds, projectWorldPoint } from '../threeAnchorProjection';
import { computeAdaptiveDragPlane } from '../ThreeSceneHost';
import { createThreePointerDragController } from '../threePointerDrag';
import {
  createAnalyticLensAperturePass,
  type AnalyticLensAperturePass,
} from './analyticLensAperturePass';
import { createEyeViewingLens3DRig } from './eyeViewingLensRig';
import { createHumanEye3DRig } from './humanEyeRig';
import { LAYER_VIRTUAL_IMAGE } from './offscreenPasses';
import type { Vec3Tuple } from './opticsMotionController';
import { createOpticsSceneHost, type OpticsSceneHost } from './opticsSceneHost';
import {
  computeCandleFlameSwayCm,
  loadOpticalBenchPrecisionGlb,
  type PrecisionBenchGlbParts,
} from './opticsVisualPolish';

export type ModeCCameraPreset = 'eye-lab' | 'eye-view-lens';

const MODE_C_CAMERAS: Record<ModeCCameraPreset, { pos: Vec3Tuple; target: Vec3Tuple; fov: number }> = {
  'eye-lab': { pos: [-1.5, 0, 118], target: [-1.5, 0, 0], fov: 14 },
  'eye-view-lens': { pos: [10.5, -0.8, 82], target: [10.5, -0.8, 0], fov: 35 },
};

export interface ModeCCanvasProps {
  eyeSubMode: 'single-eye' | 'view-lens';
  eyeFocalLengthCm: number;
  eyeAxialElongationCm: number;
  eyeGlassesEnabled: boolean;
  eyeGlassesFocalCm: number;
  eyeObjectAtInfinity: boolean;
  eyeObjectDistCm: number;
  eyeShowLabels: boolean;
  eyeViewSourceKind: 'f-led' | 'candle';
  eyeViewLensF: number;
  eyeViewLensX: number;
  eyeViewObjU: number;
  eyeViewEyeX: number;
  eyeViewGlassesEnabled: boolean;
  eyeViewGlassesFocalCm: number;
  eyeViewGlassesX: number;
  qualityMode: QualityMode;
  cameraCommand: { id: number; preset: ModeCCameraPreset } | null;
  onActiveTierChange?: (tier: QualityTier) => void;
  onDragEyeViewX?: (nextEyeX: number) => void;
  onDragEyeViewLensX?: (nextLensX: number) => void;
  onDragEyeViewObjU?: (nextU: number) => void;
  onDragEyeViewGlassesX?: (nextGlassesX: number) => void;
  onRegisterPoseApplier?: (
    applier: ((pos: [number, number, number], target: [number, number, number], smooth?: boolean) => void) | null,
  ) => void;
  onRegisterPoseGetter?: (
    getter: (() => { pos: [number, number, number]; target: [number, number, number] }) | null,
  ) => void;
  onRenderStatusChange?: (status: { ready: boolean; error?: string }) => void;
}

type EyeDragKind = 'eye-view-eye' | 'eye-view-object' | 'eye-view-glasses' | 'eye-view-lens';

function isObjectChainVisible(obj: Object3D): boolean {
  let cur: Object3D | null = obj;
  while (cur) {
    if (!cur.visible) return false;
    cur = cur.parent;
  }
  return true;
}

function isVisibleSolidMesh(obj: Object3D): boolean {
  if (!(obj instanceof Mesh)) return false;
  if (obj.userData.dragTarget) return false;
  const mat = Array.isArray(obj.material) ? obj.material[0] : obj.material;
  if (mat && 'visible' in mat && mat.visible === false) return false;
  if (mat && 'opacity' in mat && mat.transparent && mat.opacity === 0) return false;
  return true;
}

export function ModeCCanvas(props: ModeCCanvasProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const propsRef = useRef(props);
  useLayoutEffect(() => {
    propsRef.current = props;
  });

  const hostRef = useRef<OpticsSceneHost | null>(null);
  const syncRef = useRef<(() => void) | null>(null);
  const checkDragRef = useRef<(() => void) | null>(null);
  const lastCameraCmdIdRef = useRef<number>(-1);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const p0 = propsRef.current;
    const initCam = MODE_C_CAMERAS[p0.eyeSubMode === 'view-lens' ? 'eye-view-lens' : 'eye-lab'];

    let eyeRig: ReturnType<typeof createHumanEye3DRig> | null = null;
    let eyeViewingRig: ReturnType<typeof createEyeViewingLens3DRig> | null = null;
    let lensRefractionPass: AnalyticLensAperturePass | null = null;
    let precisionGlbParts: PrecisionBenchGlbParts | null = null;
    let precisionGlbRequested = false;
    let disposed = false;
    let dragCtrlReset: (() => void) | null = null;
    let prevCandleWorldX: number | null = null;
    let flameTiltPos = 0;
    let flameTiltVel = 0;

    const host = createOpticsSceneHost({
      container,
      qualityMode: p0.qualityMode,
      stencil: true,
      camera: {
        pos: initCam.pos,
        target: initCam.target,
        fov: initCam.fov,
        minDistance: 6,
        maxDistance: 160,
      },
      onTierChange: (tier) => {
        eyeViewingRig?.setQualityTier(tier);
        lensRefractionPass?.setQualityTier(tier);
      },
      onActiveTierChange: (tier) => propsRef.current.onActiveTierChange?.(tier),
      onRenderStatusChange: (status) => propsRef.current.onRenderStatusChange?.(status),
      onContextLost: () => {
        dragCtrlReset?.();
      },
      onContextRestored: () => {
        syncRef.current?.();
      },
      onFrame: (now, dtSec, h) => {
        const p = propsRef.current;
        const isViewLens = p.eyeSubMode === 'view-lens' && eyeViewingRig !== null;
        const isLiveCandle = isViewLens && p.eyeViewSourceKind === 'candle';
        const isStaticCandle = prefersReducedMotion() || h.getTier() === 'safe';
        let candleSwayZ = 0;
        let tiltSettling = false;
        if (isLiveCandle && eyeViewingRig) {
          const timeSec = isStaticCandle ? 0 : now * 0.001;
          candleSwayZ = isStaticCandle ? 0 : computeCandleFlameSwayCm(timeSec);
          eyeViewingRig.setCandlePhase(timeSec, isStaticCandle ? 0 : 1.0);
          const liveCandleWorldX = p.eyeViewLensX - p.eyeViewObjU;
          if (isStaticCandle || prevCandleWorldX === null) {
            prevCandleWorldX = liveCandleWorldX;
            flameTiltPos = 0;
            flameTiltVel = 0;
            eyeViewingRig.setCandleDragTilt(0);
          } else {
            const safeDt = Math.max(1 / 240, Math.min(0.05, dtSec));
            const velX = Math.max(-75, Math.min(75, (liveCandleWorldX - prevCandleWorldX) / safeDt));
            prevCandleWorldX = liveCandleWorldX;
            const targetTilt = Math.max(-0.72, Math.min(0.72, -velX * 0.0135));
            const omega = 13.5;
            const zeta = 0.44;
            const acc = omega * omega * (targetTilt - flameTiltPos) - 2 * zeta * omega * flameTiltVel;
            flameTiltVel += acc * safeDt;
            flameTiltPos += flameTiltVel * safeDt;
            if (Math.abs(flameTiltPos) < 0.002 && Math.abs(flameTiltVel) < 0.01 && Math.abs(targetTilt) < 0.002) {
              flameTiltPos = 0;
              flameTiltVel = 0;
            } else {
              tiltSettling = true;
            }
            eyeViewingRig.setCandleDragTilt(flameTiltPos);
          }
        } else {
          prevCandleWorldX = null;
          flameTiltPos = 0;
          flameTiltVel = 0;
          eyeViewingRig?.setCandleDragTilt(0);
        }
        if (eyeViewingRig) {
          eyeViewingRig.focalUnderlayGroup.visible = isViewLens;
          if (isViewLens) {
            for (const beacon of eyeViewingRig.focalBeacons) {
              beacon.quaternion.copy(h.camera.quaternion);
            }
          }
        }

        const eyePortal = isViewLens && eyeViewingRig ? eyeViewingRig.getPortalState() : null;
        let hideSchematicPrimary = false;
        if (isViewLens && eyeViewingRig && eyePortal && lensRefractionPass) {
          const modeCFScale = 0.9 / F_LED_HALF_SPAN_CM;
          const refractionSol = lensRefractionPass.update({
            renderer: h.renderer,
            camera: h.camera,
            lensXCm: p.eyeViewLensX,
            lensOffsetYCm: 0,
            focalLengthCm: p.eyeViewLensF,
            lensRadiusCm: eyePortal.lensRadiusCm,
            sourceKind: p.eyeViewSourceKind,
            objectDistanceCm: p.eyeViewObjU,
            sourceOffsetYCm: p.eyeViewSourceKind === 'f-led' ? -F_LED_CENTER_Y_CM * modeCFScale : 0,
            sourceScale: p.eyeViewSourceKind === 'f-led' ? modeCFScale : 1.0,
            candleBottomYCm: -0.9,
            candleFlameHeightCm: 1.8,
            candleMaxRadiusCm: 0.44,
            candleSwayZ,
            candleTiltX: flameTiltPos,
            glassesEnabled: eyePortal.effectiveGlassesEnabled,
            glassesXCm: eyePortal.effectiveGlassesXCm,
            glassesFocalCm: p.eyeViewGlassesFocalCm,
            backdropTexture: h.backdropTexture,
          });
          if (refractionSol.active && eyeViewingRig.primaryImageGroup.visible && !eyePortal.isVirtual) {
            const parax = solveThinLensParaxial(p.eyeViewLensF, p.eyeViewObjU, 0, p.eyeViewLensX);
            const halfH = parax.signedMagnification !== null ? 0.9 * Math.abs(parax.signedMagnification) : 0.9;
            const halfZ =
              parax.signedMagnification !== null
                ? (p.eyeViewSourceKind === 'candle' ? 0.44 : 1.1 * modeCFScale) * Math.abs(parax.signedMagnification)
                : 0.6;
            hideSchematicPrimary = isPlanarBoxOverlappingLensAperture({
              cameraPos: [h.camera.position.x, h.camera.position.y, h.camera.position.z],
              worldXCm: p.eyeViewLensX + eyeViewingRig.primaryImageGroup.position.x,
              yMinCm: -halfH,
              yMaxCm: halfH,
              zMinCm: -halfZ,
              zMaxCm: halfZ,
              lensXCm: p.eyeViewLensX,
              lensOffsetYCm: 0,
              lensRadiusCm: eyePortal.lensRadiusCm,
            });
          }
        } else if (lensRefractionPass) {
          lensRefractionPass.apertureMesh.visible = false;
        }

        h.renderer.autoClear = true;
        h.renderer.render(h.underlayScene, h.camera);

        const prevPrimaryVis = eyeViewingRig?.primaryImageGroup.visible ?? false;
        const prevAutoClear = h.renderer.autoClear;
        try {
          if (hideSchematicPrimary && eyeViewingRig) {
            eyeViewingRig.primaryImageGroup.visible = false;
          }
          h.renderer.autoClear = false;
          h.renderer.clearDepth();
          h.renderer.render(h.scene, h.camera);
        } finally {
          if (eyeViewingRig) {
            eyeViewingRig.primaryImageGroup.visible = prevPrimaryVis;
          }
          h.renderer.autoClear = prevAutoClear;
        }
        const eyePulseActive = !isViewLens && eyeRig ? eyeRig.stepSnapPulse(dtSec) : false;
        const eyeViewPulseActive = isViewLens && eyeViewingRig ? eyeViewingRig.stepSnapPulse(dtSec) : false;
        return (isLiveCandle && !isStaticCandle) || tiltSettling || eyePulseActive || eyeViewPulseActive;
      },
    });

    if (!host) return;
    hostRef.current = host;
    host.camera.layers.enable(0);
    host.camera.layers.enable(LAYER_VIRTUAL_IMAGE);
    lensRefractionPass = createAnalyticLensAperturePass(host.getTier(), host.backdropTexture);
    host.scene.add(lensRefractionPass.apertureMesh);

    const ensureEyeRig = () => {
      if (eyeRig) return eyeRig;
      eyeRig = createHumanEye3DRig(() => host.requestFrame());
      host.scene.add(eyeRig.group);
      return eyeRig;
    };

    const ensureEyeViewingRig = () => {
      if (eyeViewingRig) return eyeViewingRig;
      eyeViewingRig = createEyeViewingLens3DRig(() => host.requestFrame());
      eyeViewingRig.setQualityTier(host.getTier());
      host.scene.add(eyeViewingRig.group);
      host.underlayScene.add(eyeViewingRig.focalUnderlayGroup);
      if (precisionGlbParts?.lensMountTemplate) {
        eyeViewingRig.attachPrecisionLensMount(precisionGlbParts.lensMountTemplate);
      } else if (!precisionGlbRequested) {
        precisionGlbRequested = true;
        loadOpticalBenchPrecisionGlb(convexBenchGlbUrl, (parts) => {
          if (disposed) {
            parts.dispose();
            return;
          }
          precisionGlbParts = parts;
          if (parts.lensMountTemplate) {
            eyeViewingRig?.attachPrecisionLensMount(parts.lensMountTemplate);
            host.markShadowsDirty();
            host.requestFrame();
          }
        });
      }
      return eyeViewingRig;
    };

    // Drag controller for view-lens submode (object, glasses, eye)
    const dragPlane = new Plane(new Vector3(0, 0, 1), 0);
    const dragHitPoint = new Vector3();
    const camDirVec = new Vector3();
    const eyeObjUSnapper = createStickySnapper({ enterRadius: 0.4, exitRadius: 0.75, blendRadius: 0.9 });
    let lastEyeViewSnapKey = '';
    let activeDrag: EyeDragKind | null = null;
    let dragStartHitX = 0;
    let dragStartValX = 0;

    const getDraggableEntries = (): Array<{ root: Object3D; kind: EyeDragKind }> => {
      const p = propsRef.current;
      if (p.eyeSubMode !== 'view-lens' || !eyeViewingRig) return [];
      return [
        ...(p.eyeViewGlassesEnabled && eyeViewingRig.glassesDragHitbox.parent
          ? [{ root: eyeViewingRig.glassesDragHitbox.parent, kind: 'eye-view-glasses' as const }]
          : []),
        ...(eyeViewingRig.lensDragHitbox.parent
          ? [{ root: eyeViewingRig.lensDragHitbox.parent, kind: 'eye-view-lens' as const }]
          : []),
        ...(eyeViewingRig.eyeDragHitbox.parent
          ? [{ root: eyeViewingRig.eyeDragHitbox.parent, kind: 'eye-view-eye' as const }]
          : []),
        ...(eyeViewingRig.objectDragHitbox.parent
          ? [{ root: eyeViewingRig.objectDragHitbox.parent, kind: 'eye-view-object' as const }]
          : []),
      ];
    };

    const pickTarget = (raycaster: Raycaster): { kind: EyeDragKind; point: Vector3 } | null => {
      const entries = getDraggableEntries();
      if (entries.length === 0) return null;
      const hits = raycaster.intersectObjects(
        entries.map((e) => e.root),
        true,
      );
      if (hits.length === 0) return null;
      const resolveKind = (obj: Object3D): EyeDragKind | null => {
        let cur: Object3D | null = obj;
        while (cur) {
          for (const entry of entries) {
            if (cur === entry.root) return entry.kind;
          }
          cur = cur.parent;
        }
        return null;
      };
      let fallback: { kind: EyeDragKind; point: Vector3 } | null = null;
      for (const hit of hits) {
        if (!(hit.object instanceof Mesh) || !isObjectChainVisible(hit.object)) continue;
        const kind = resolveKind(hit.object);
        if (!kind) continue;
        if (isVisibleSolidMesh(hit.object)) return { kind, point: hit.point };
        if (!fallback) fallback = { kind, point: hit.point };
      }
      return fallback;
    };

    const intersectSafe = (raycaster: Raycaster): boolean => {
      if (Math.abs(raycaster.ray.direction.dot(dragPlane.normal)) < 0.08) return false;
      if (!raycaster.ray.intersectPlane(dragPlane, dragHitPoint)) return false;
      return Number.isFinite(dragHitPoint.x) && Math.abs(dragHitPoint.x) <= 200;
    };

    const dragController = createThreePointerDragController(host.canvas, host.camera, host.controls, {
      onHover: (raycaster) => Boolean(pickTarget(raycaster)),
      onPick: (raycaster) => {
        const picked = pickTarget(raycaster);
        if (!picked) return false;
        computeAdaptiveDragPlane(host.camera, picked.point, dragPlane, {
          anchorZZeroForFrontView: true,
          tmpCamDir: camDirVec,
        });
        if (!intersectSafe(raycaster)) return false;
        const p = propsRef.current;
        activeDrag = picked.kind;
        dragStartHitX = dragHitPoint.x;
        dragStartValX =
          picked.kind === 'eye-view-eye'
            ? p.eyeViewLensX + p.eyeViewEyeX
            : picked.kind === 'eye-view-object'
              ? p.eyeViewLensX - p.eyeViewObjU
              : picked.kind === 'eye-view-lens'
                ? p.eyeViewLensX
                : p.eyeViewLensX + p.eyeViewGlassesX;
        eyeObjUSnapper.reset();
        if (picked.kind === 'eye-view-object') {
          eyeObjUSnapper.prime(p.eyeViewObjU, [p.eyeViewLensF, 2 * p.eyeViewLensF]);
        }
        return true;
      },
      onMove: (raycaster) => {
        if (!activeDrag || !intersectSafe(raycaster)) return;
        const rawWorldX = dragStartValX + (dragHitPoint.x - dragStartHitX);
        const p = propsRef.current;
        if (activeDrag === 'eye-view-lens') {
          const clampedLensX = Math.max(-38, Math.min(40, rawWorldX));
          p.onDragEyeViewLensX?.(Number(clampedLensX.toFixed(1)));
        } else if (activeDrag === 'eye-view-eye') {
          const relX = rawWorldX - p.eyeViewLensX;
          const minEyeX = computeEyeViewingMinEyeXCm(
            p.eyeViewLensF,
            p.eyeViewGlassesEnabled,
            EYE_VIEWING_MAIN_LENS_RADIUS_CM,
          );
          p.onDragEyeViewX?.(Number(Math.max(minEyeX, Math.min(50, relX)).toFixed(1)));
        } else if (activeDrag === 'eye-view-glasses') {
          const relX = rawWorldX - p.eyeViewLensX;
          const minGlassesX = computeEyeViewingMinGlassesGapCm(
            p.eyeViewLensF,
            EYE_VIEWING_MAIN_LENS_RADIUS_CM,
          );
          const maxGlassesX = Math.max(minGlassesX, p.eyeViewEyeX - EYE_VIEWING_MIN_GLASSES_TO_EYE_CM);
          p.onDragEyeViewGlassesX?.(Number(Math.max(minGlassesX, Math.min(maxGlassesX, relX)).toFixed(1)));
        } else if (activeDrag === 'eye-view-object') {
          const rawU = Math.max(4, Math.min(35, p.eyeViewLensX - rawWorldX));
          const targets = [p.eyeViewLensF, 2 * p.eyeViewLensF];
          const snappedU = Math.max(4, Math.min(35, eyeObjUSnapper.step(rawU, targets)));
          const hitExact = targets.some((t) => Math.abs(snappedU - t) < 1e-4);
          if (hitExact && eyeViewingRig && !prefersReducedMotion()) {
            const key = `ev_u_${snappedU.toFixed(2)}`;
            if (lastEyeViewSnapKey !== key) {
              lastEyeViewSnapKey = key;
              eyeViewingRig.triggerSnapPulse(-snappedU, 0, 0xf59e0b);
              host.requestFrame();
            }
          } else {
            lastEyeViewSnapKey = '';
          }
          p.onDragEyeViewObjU?.(hitExact ? Number(snappedU.toFixed(4)) : Number(snappedU.toFixed(1)));
        }
      },
      onEnd: () => {
        eyeObjUSnapper.reset();
        lastEyeViewSnapKey = '';
        activeDrag = null;
      },
    });
    dragCtrlReset = () => {
      activeDrag = null;
      dragController.reset(true);
    };

    checkDragRef.current = () => {
      if (!activeDrag) return;
      const p = propsRef.current;
      const valid =
        p.eyeSubMode === 'view-lens' &&
        (activeDrag !== 'eye-view-glasses' || p.eyeViewGlassesEnabled);
      if (!valid) dragController.reset(true);
    };

    let lastShadowSig = '';
    const sync = () => {
      const p = propsRef.current;
      const isViewLens = p.eyeSubMode === 'view-lens';
      if (isViewLens) {
        ensureEyeViewingRig();
      } else {
        ensureEyeRig();
      }
      eyeRig?.update(
        !isViewLens,
        p.eyeFocalLengthCm,
        p.eyeAxialElongationCm,
        p.eyeGlassesEnabled,
        p.eyeGlassesFocalCm,
        p.eyeObjectAtInfinity,
        p.eyeObjectDistCm,
        p.eyeShowLabels,
      );
      eyeViewingRig?.update({
        enabled: isViewLens,
        sourceKind: p.eyeViewSourceKind,
        lensFocalLengthCm: p.eyeViewLensF,
        lensXCm: p.eyeViewLensX,
        objectDistanceCm: p.eyeViewObjU,
        eyeXCm: p.eyeViewEyeX,
        glassesEnabled: p.eyeViewGlassesEnabled,
        glassesFocalCm: p.eyeViewGlassesFocalCm,
        glassesXCm: p.eyeViewGlassesX,
        showLabels: p.eyeShowLabels,
      });
      const shadowSig = isViewLens
        ? `vl|${p.eyeViewSourceKind}|${p.eyeViewLensF}|${p.eyeViewLensX}|${p.eyeViewObjU}|${p.eyeViewEyeX}|${p.eyeViewGlassesEnabled}|${p.eyeViewGlassesFocalCm}|${p.eyeViewGlassesX}`
        : `se|${p.eyeFocalLengthCm}|${p.eyeAxialElongationCm}|${p.eyeGlassesEnabled}|${p.eyeGlassesFocalCm}|${p.eyeObjectAtInfinity}|${p.eyeObjectDistCm}`;
      if (shadowSig !== lastShadowSig) {
        lastShadowSig = shadowSig;
        host.markShadowsDirty();
      }
      host.requestFrame();
    };
    syncRef.current = sync;
    sync();

    const applyCameraPose = (pos: Vec3Tuple, target: Vec3Tuple, smooth = false) => {
      host.flyTo(pos, target, host.camera.fov, !smooth || prefersReducedMotion());
    };
    propsRef.current.onRegisterPoseApplier?.(applyCameraPose);
    propsRef.current.onRegisterPoseGetter?.(() => ({
      pos: [host.camera.position.x, host.camera.position.y, host.camera.position.z],
      target: [host.controls.target.x, host.controls.target.y, host.controls.target.z],
    }));
    const unregisterAnchors = getSceneDirector().registerAnchorProvider((targetId) => {
      const pCur = propsRef.current;
      if (pCur.eyeSubMode === 'single-eye') {
        if (targetId === 'eye-retina') {
          const retinaX = (EYE_EMMETROPIA_RETINA_CM + pCur.eyeAxialElongationCm) * 5.2;
          return projectWorldPoint([retinaX, 0, 0], host.camera, host.canvas);
        }
        if (targetId === 'eye-eyeball' && eyeRig) {
          return projectObjectBounds(eyeRig.group, host.camera, host.canvas, 0.01);
        }
      }
      return null;
    });

    return () => {
      disposed = true;
      unregisterAnchors();
      propsRef.current.onRegisterPoseApplier?.(null);
      propsRef.current.onRegisterPoseGetter?.(null);
      syncRef.current = null;
      checkDragRef.current = null;
      hostRef.current = null;
      dragController.dispose();
      lensRefractionPass?.dispose();
      precisionGlbParts?.dispose();
      eyeRig?.dispose();
      eyeViewingRig?.dispose();
      host.dispose();
    };
  }, []);

  useEffect(() => {
    hostRef.current?.setQualityMode(props.qualityMode);
  }, [props.qualityMode]);

  useEffect(() => {
    checkDragRef.current?.();
    syncRef.current?.();
  }, [
    props.eyeSubMode,
    props.eyeFocalLengthCm,
    props.eyeAxialElongationCm,
    props.eyeGlassesEnabled,
    props.eyeGlassesFocalCm,
    props.eyeObjectAtInfinity,
    props.eyeObjectDistCm,
    props.eyeShowLabels,
    props.eyeViewSourceKind,
    props.eyeViewLensF,
    props.eyeViewLensX,
    props.eyeViewObjU,
    props.eyeViewEyeX,
    props.eyeViewGlassesEnabled,
    props.eyeViewGlassesFocalCm,
    props.eyeViewGlassesX,
  ]);

  useEffect(() => {
    const cmd = props.cameraCommand;
    const host = hostRef.current;
    if (!cmd || !host || cmd.id === lastCameraCmdIdRef.current) return;
    lastCameraCmdIdRef.current = cmd.id;
    const spec = MODE_C_CAMERAS[cmd.preset];
    if (!spec) return;
    host.flyTo(spec.pos, spec.target, spec.fov, prefersReducedMotion());
  }, [props.cameraCommand]);

  return (
    <div
      ref={containerRef}
      style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', overflow: 'hidden' }}
    />
  );
}
