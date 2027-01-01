import { Mesh, Object3D, Plane, Vector3, type PerspectiveCamera, type Raycaster } from 'three';
import type { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import {
  BENCH_SAFE_MAX_X_CM,
  BENCH_SAFE_MIN_X_CM,
  CANDLE_DEFAULT_WAX_HEIGHT_CM,
  CANDLE_FLAME_HEIGHT_CM,
  F_LED_CENTER_Y_CM,
  MAX_OBJECT_DISTANCE_CM,
  MAX_SCREEN_DISTANCE_CM,
  MIN_OBJECT_DISTANCE_CM,
  MIN_SCREEN_DISTANCE_CM,
} from '../../domain/optics/presets';
import { clampOccluderXCm } from '../../domain/optics/occlusionModel';
import { solveSilhouetteConjugate } from '../../domain/optics/opticalCapabilities';
import { createStickySnapper } from '../../domain/optics/stickySnap';
import { solveThinLensParaxial } from '../../domain/optics/thinLens3d';
import { prefersReducedMotion } from '../../runtime/reducedMotion';
import { computeAdaptiveDragPlane } from '../ThreeSceneHost';
import { createThreePointerDragController } from '../threePointerDrag';
import { buildUpperSplitParams, type ConvexLensCanvasProps } from './modeATypes';
import type { OpticalBenchRig } from './opticalBenchBuilder';

export type ModeADragTargetKind = 'candle-probe' | 'source' | 'lens' | 'screen' | 'occluder';

export interface ModeADragControllerOptions {
  canvas: HTMLCanvasElement;
  camera: PerspectiveCamera;
  controls: OrbitControls;
  rig: OpticalBenchRig;
  getProps: () => ConvexLensCanvasProps;
  withUpperPaneRig: <T>(fn: () => T) => T;
  onRequestFrame: () => void;
  onDragEndRestoreQuality: () => void;
}

export interface ModeADragController {
  isDragging(): boolean;
  checkStillValid(modeChanged: boolean): void;
  reset(restoreControls?: boolean): void;
  dispose(): void;
}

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

function computeClampedOccX(p: ConvexLensCanvasProps): number {
  return clampOccluderXCm({
    occluderMode: p.occluderMode,
    occluderXCm: p.occluderXCm,
    objectDistanceCm: p.objectDistanceCm,
    screenDistanceCm: p.screenDistanceCm,
    screenRemoved: Boolean(p.screenRemoved),
    collimatedParallel: Boolean(p.collimatedParallel),
    lensXCm: p.lensXCm,
    mirrorOpticalX: Boolean(p.mirrorOpticalX),
  });
}

export function createModeADragController(options: ModeADragControllerOptions): ModeADragController {
  const { canvas, camera, controls, rig, getProps, withUpperPaneRig, onRequestFrame, onDragEndRestoreQuality } =
    options;

  const dragPlane = new Plane(new Vector3(0, 0, 1), 0);
  const camDirVec = new Vector3();
  const dragHitPoint = new Vector3();

  let activeDrag: ModeADragTargetKind | null = null;
  let dragAxis: 'none' | 'x' | 'y' | 'xy' = 'none';
  let dragStartHitX = 0;
  let dragStartHitY = 0;
  let dragStartValX = 0;
  let dragStartValY = 0;
  let dragOffsetX = 0;
  let dragOffsetY = 0;
  let activeSplitPane: 'lower' | 'upper' = 'lower';
  let lastSnapKey = '';

  const uSnapper = createStickySnapper({ enterRadius: 0.25, exitRadius: 0.48, blendRadius: 1.15 });
  const pointSourceYSnapper = createStickySnapper({ enterRadius: 0.2, exitRadius: 0.4, blendRadius: 0.95 });
  const sourceYSnapper = createStickySnapper({ enterRadius: 0.16, exitRadius: 0.34, blendRadius: 0.85 });
  const lensXSnapper = createStickySnapper({ enterRadius: 0.22, exitRadius: 0.42, blendRadius: 1.0 });
  const lensYSnapper = createStickySnapper({ enterRadius: 0.16, exitRadius: 0.34, blendRadius: 0.85 });
  const screenXSnapper = createStickySnapper({ enterRadius: 0.28, exitRadius: 0.52, blendRadius: 1.25 });
  const screenYSnapper = createStickySnapper({ enterRadius: 0.16, exitRadius: 0.34, blendRadius: 0.85 });
  const occXSnapper = createStickySnapper({ enterRadius: 0.2, exitRadius: 0.38, blendRadius: 0.85 });
  const occYSnapper = createStickySnapper({ enterRadius: 0.16, exitRadius: 0.34, blendRadius: 0.85 });
  const allSnappers = [
    uSnapper,
    pointSourceYSnapper,
    sourceYSnapper,
    lensXSnapper,
    lensYSnapper,
    screenXSnapper,
    screenYSnapper,
    occXSnapper,
    occYSnapper,
  ];

  const emitSnapPulse = (key: string, worldX: number, worldY: number, colorHex = 0x38bdf8) => {
    if (key === lastSnapKey || prefersReducedMotion()) return;
    lastSnapKey = key;
    rig.triggerSnapPulse(worldX, worldY, colorHex);
    onRequestFrame();
  };

  const getActiveDragProps = (): ConvexLensCanvasProps => {
    const p = getProps();
    return p.splitConjugate && activeSplitPane === 'upper' ? buildUpperSplitParams(p) : p;
  };

  const withActivePaneRig = <T,>(fn: () => T): T => {
    const p = getProps();
    if (!p.splitConjugate || activeSplitPane === 'lower') return fn();
    return withUpperPaneRig(fn);
  };

  const getDraggableEntries = (): Array<{ root: Object3D; kind: ModeADragTargetKind }> => {
    const p = getActiveDragProps();
    const probeActive =
      Boolean(p.candleProbeEnabled) &&
      p.sourceKind === 'candle' &&
      !p.collimatedParallel &&
      !(p.occluderMode === 2 && p.occluderXCm < -0.05 && p.oneShapeRayTarget !== 'source');
    const canDragOccluder =
      rig.occluderAssembly.group.visible && Boolean(p.onDragOccluderX || p.onDragOccluderOffsetY);
    return [
      ...(probeActive ? [{ root: rig.candleProbeDragTarget, kind: 'candle-probe' as const }] : []),
      ...(canDragOccluder ? [{ root: rig.occluderAssembly.group, kind: 'occluder' as const }] : []),
      ...(!p.collimatedParallel ? [{ root: rig.sourceAssembly.group, kind: 'source' as const }] : []),
      { root: rig.lensAssembly.group, kind: 'lens' as const },
      ...(!p.screenRemoved ? [{ root: rig.screenAssembly.group, kind: 'screen' as const }] : []),
    ];
  };

  const pickDraggableTarget = (raycaster: Raycaster): { kind: ModeADragTargetKind; point: Vector3 } | null => {
    const entries = getDraggableEntries();
    if (entries.length === 0) return null;
    const hits = raycaster.intersectObjects(
      entries.map((e) => e.root),
      true,
    );
    if (hits.length === 0) return null;

    const resolveKind = (obj: Object3D): ModeADragTargetKind | null => {
      let cur: Object3D | null = obj;
      while (cur) {
        for (const entry of entries) {
          if (cur === entry.root) return entry.kind;
        }
        cur = cur.parent;
      }
      return null;
    };

    let fallbackHit: { kind: ModeADragTargetKind; point: Vector3 } | null = null;
    for (const hit of hits) {
      if (!(hit.object instanceof Mesh) || !isObjectChainVisible(hit.object)) continue;
      const kind = resolveKind(hit.object);
      if (kind === 'candle-probe') return { kind, point: hit.point };
    }
    for (const hit of hits) {
      if (!(hit.object instanceof Mesh) || !isObjectChainVisible(hit.object)) continue;
      const kind = resolveKind(hit.object);
      if (!kind) continue;
      if (isVisibleSolidMesh(hit.object)) return { kind, point: hit.point };
      if (!fallbackHit) fallbackHit = { kind, point: hit.point };
    }
    return fallbackHit;
  };

  const intersectDragPlaneSafely = (raycaster: Raycaster): boolean => {
    if (Math.abs(raycaster.ray.direction.dot(dragPlane.normal)) < 0.08) return false;
    if (!raycaster.ray.intersectPlane(dragPlane, dragHitPoint)) return false;
    return (
      Number.isFinite(dragHitPoint.x) &&
      Number.isFinite(dragHitPoint.y) &&
      Math.abs(dragHitPoint.x) <= 200 &&
      Math.abs(dragHitPoint.y) <= 200
    );
  };

  const dragController = createThreePointerDragController(canvas, camera, controls, {
    mapClientToNdc: (ev, rect, out) => {
      const w = Math.max(1, rect.width);
      const h = Math.max(1, rect.height);
      out.x = ((ev.clientX - rect.left) / w) * 2 - 1;
      if (getProps().splitConjugate) {
        const halfH = Math.max(1, h * 0.5);
        if (!activeDrag) {
          activeSplitPane = ev.clientY - rect.top < halfH ? 'upper' : 'lower';
        }
        const localY = activeSplitPane === 'upper' ? ev.clientY - rect.top : ev.clientY - rect.top - halfH;
        out.y = -(localY / halfH) * 2 + 1;
      } else {
        activeSplitPane = 'lower';
        out.y = -((ev.clientY - rect.top) / h) * 2 + 1;
      }
    },
    onHover: (raycaster) => withActivePaneRig(() => Boolean(pickDraggableTarget(raycaster))),
    onPick: (raycaster) => {
      const picked = withActivePaneRig(() => pickDraggableTarget(raycaster));
      if (!picked) return false;
      computeAdaptiveDragPlane(camera, picked.point, dragPlane, {
        anchorZZeroForFrontView: true,
        tmpCamDir: camDirVec,
      });
      if (!intersectDragPlaneSafely(raycaster)) return false;

      const kind = picked.kind;
      activeDrag = kind;
      dragAxis = kind === 'candle-probe' ? 'y' : 'none';

      const p = getActiveDragProps();
      const xSign = p.mirrorOpticalX ? -1 : 1;
      const curX =
        kind === 'candle-probe' || kind === 'source'
          ? p.lensXCm - xSign * p.objectDistanceCm
          : kind === 'lens'
            ? p.lensXCm
            : kind === 'screen'
              ? p.lensXCm + xSign * p.screenDistanceCm
              : p.lensXCm + xSign * computeClampedOccX(p);
      const curY =
        kind === 'candle-probe'
          ? p.candleBaseYCm +
            p.waxHeightCm +
            Math.max(0, Math.min(1, p.candleProbeFrac ?? 0.5)) * CANDLE_FLAME_HEIGHT_CM
          : kind === 'source'
            ? p.sourceKind === 'candle'
              ? p.candleBaseYCm
              : p.sourceOffsetYCm
            : kind === 'lens'
              ? p.lensOffsetYCm
              : kind === 'screen'
                ? p.screenOffsetYCm
                : p.occluderOffsetYCm;
      dragStartHitX = dragHitPoint.x;
      dragStartHitY = dragHitPoint.y;
      dragStartValX = curX;
      dragStartValY = curY;
      dragOffsetX = curX - dragHitPoint.x;
      dragOffsetY = curY - dragHitPoint.y;

      for (const s of allSnappers) s.reset();
      if (kind === 'source') {
        uSnapper.prime(p.objectDistanceCm, [p.focalLengthCm, 2 * p.focalLengthCm]);
        if (p.sourceKind === 'candle') {
          const alignedBaseY = p.lensOffsetYCm - ((p.waxHeightCm ?? CANDLE_DEFAULT_WAX_HEIGHT_CM) + CANDLE_FLAME_HEIGHT_CM * 0.5);
          sourceYSnapper.prime(p.candleBaseYCm ?? alignedBaseY, [alignedBaseY]);
        } else if (p.sourceKind === 'point-bulb') {
          pointSourceYSnapper.prime(p.sourceOffsetYCm, [p.lensOffsetYCm]);
        } else {
          sourceYSnapper.prime(p.sourceOffsetYCm, [0]);
        }
      } else if (kind === 'lens') {
        lensXSnapper.prime(p.lensXCm, [0]);
        lensYSnapper.prime(p.lensOffsetYCm, [0]);
      } else if (kind === 'screen') {
        const clampedOcc = computeClampedOccX(p);
        const sol = solveThinLensParaxial(p.focalLengthCm, p.objectDistanceCm);
        const screenTargets: number[] = [];
        if (sol.imageType === 'real' && sol.imageDistanceCm !== null) {
          screenTargets.push(sol.imageDistanceCm);
        }
        if (p.occluderMode !== 0 && !p.collimatedParallel && clampedOcc < -0.05) {
          const conj = solveSilhouetteConjugate({
            sourceKind: p.sourceKind,
            collimatedParallel: p.collimatedParallel,
            focalLengthCm: p.focalLengthCm,
            lensXCm: p.lensXCm,
            lensOffsetYCm: p.lensOffsetYCm,
            objectDistanceCm: p.objectDistanceCm,
            occluderMode: p.occluderMode,
            occluderXCm: clampedOcc,
            occluderOffsetYCm: p.occluderOffsetYCm,
            occluderCardSizeCm: p.occluderCardSizeCm ?? 8,
          });
          if (conj && conj.kind === 'real' && conj.vOccCm > 0) {
            screenTargets.push(conj.vOccCm);
          }
        }
        screenXSnapper.prime(p.screenDistanceCm, screenTargets);
        screenYSnapper.prime(p.screenOffsetYCm, [0]);
      } else if (kind === 'occluder') {
        const occTargets =
          p.occluderMode === 1
            ? [0, -p.focalLengthCm, -2 * p.focalLengthCm]
            : [-p.focalLengthCm, -2 * p.focalLengthCm];
        occXSnapper.prime(computeClampedOccX(p), occTargets);
        occYSnapper.prime(p.occluderOffsetYCm, [0]);
      }
      return true;
    },
    onMove: (raycaster) => {
      if (!activeDrag || !intersectDragPlaneSafely(raycaster)) return;

      const p = getActiveDragProps();
      const dx = Math.abs(dragHitPoint.x - dragStartHitX);
      const dy = Math.abs(dragHitPoint.y - dragStartHitY);
      if (dragAxis === 'none') {
        if (activeDrag === 'source' && p.sourceKind === 'point-bulb') {
          dragAxis = 'xy';
        } else if (Math.hypot(dx, dy) > 0.45) {
          const verticalRatio = activeDrag === 'source' ? 1.15 : 1.55;
          dragAxis = dy > dx * verticalRatio ? 'y' : 'x';
        }
      }
      if (dragAxis === 'none') return;

      const rawX = dragAxis === 'x' || dragAxis === 'xy' ? dragHitPoint.x + dragOffsetX : dragStartValX;
      const rawY = dragAxis === 'y' || dragAxis === 'xy' ? dragHitPoint.y + dragOffsetY : dragStartValY;
      const xSign = p.mirrorOpticalX ? -1 : 1;
      const clampedOccX = computeClampedOccX(p);

      if (activeDrag === 'candle-probe') {
        const candleBottomY = p.candleBaseYCm + p.waxHeightCm;
        const nextFrac = Math.max(0, Math.min(1, (rawY - candleBottomY) / CANDLE_FLAME_HEIGHT_CM));
        p.onDragCandleProbeFrac?.(Number(nextFrac.toFixed(3)));
      } else if (activeDrag === 'source') {
        if (dragAxis === 'x' || dragAxis === 'xy') {
          const baseMinU = MIN_OBJECT_DISTANCE_CM;
          const occMinU =
            p.occluderMode !== 0 && clampedOccX < -0.05 && !p.collimatedParallel
              ? -clampedOccX + 1.5
              : baseMinU;
          const minU = Math.max(baseMinU, occMinU, p.minObjectDistanceCm ?? baseMinU);
          const railMaxU = xSign > 0 ? p.lensXCm - BENCH_SAFE_MIN_X_CM : BENCH_SAFE_MAX_X_CM - p.lensXCm;
          const maxU = Math.max(minU, !p.isSplitPane ? railMaxU : Math.min(MAX_OBJECT_DISTANCE_CM, railMaxU));
          const rawU = Math.max(minU, Math.min(maxU, xSign * (p.lensXCm - rawX)));
          const uTargets = [p.focalLengthCm, 2 * p.focalLengthCm];
          const clampedU = Math.max(minU, Math.min(maxU, uSnapper.step(rawU, uTargets)));
          const hitExactTarget = uTargets.some((t) => Math.abs(clampedU - t) < 1e-4);
          if (hitExactTarget) {
            emitSnapPulse(`u_${clampedU.toFixed(2)}`, p.lensXCm - xSign * clampedU, p.lensOffsetYCm, 0xf59e0b);
          } else {
            lastSnapKey = '';
          }
          p.onDragObjectDistance?.(hitExactTarget ? Number(clampedU.toFixed(5)) : Number(clampedU.toFixed(1)));
        }
        if (dragAxis === 'y' || dragAxis === 'xy') {
          if (p.sourceKind === 'candle') {
            const nextBaseY = Math.max(-7.3, Math.min(8.0, rawY));
            const alignedBaseY = p.lensOffsetYCm - ((p.waxHeightCm ?? CANDLE_DEFAULT_WAX_HEIGHT_CM) + CANDLE_FLAME_HEIGHT_CM * 0.5);
            const snappedBaseY = sourceYSnapper.step(nextBaseY, [alignedBaseY]);
            const hitAligned = Math.abs(snappedBaseY - alignedBaseY) < 1e-4;
            p.onDragCandleBaseY?.(hitAligned ? Number(snappedBaseY.toFixed(3)) : Number(snappedBaseY.toFixed(1)));
          } else if (p.sourceKind === 'point-bulb') {
            const snappedY = pointSourceYSnapper.step(Math.max(-8.8, Math.min(20.0, rawY)), [p.lensOffsetYCm]);
            p.onDragSourceOffsetY?.(Number(snappedY.toFixed(1)));
          } else {
            const alignOffset = p.fLedAlign === 'center-axis' ? -F_LED_CENTER_Y_CM : 0;
            const minOffsetY =
              p.sourceKind === 'uniform-disk' ? -7.5 + (p.sourceDiameterCm ?? 12) * 0.5 : -6.0 - alignOffset;
            const snappedY = sourceYSnapper.step(Math.max(minOffsetY, Math.min(20.0, rawY)), [0]);
            p.onDragSourceOffsetY?.(Number(snappedY.toFixed(1)));
          }
        }
      } else if (activeDrag === 'lens') {
        const occAbsX = p.lensXCm + xSign * clampedOccX;
        const minFromOcc =
          p.occluderMode !== 0 && clampedOccX < -0.05
            ? xSign > 0
              ? occAbsX + 1.5
              : Number.NEGATIVE_INFINITY
            : p.occluderMode !== 0 && clampedOccX > 0.05 && xSign < 0
              ? occAbsX + 1.5
              : Number.NEGATIVE_INFINITY;
        const maxFromOcc =
          p.occluderMode !== 0 && clampedOccX > 0.05
            ? xSign > 0
              ? occAbsX - 1.5
              : Number.POSITIVE_INFINITY
            : p.occluderMode !== 0 && clampedOccX < -0.05 && xSign < 0
              ? occAbsX - 1.5
              : Number.POSITIVE_INFINITY;
        const sourceAbsX = p.lensXCm - xSign * p.objectDistanceCm;
        const screenAbsX = p.lensXCm + xSign * p.screenDistanceCm;
        let railMinX: number;
        let railMaxX: number;
        if (xSign > 0) {
          railMinX = Math.max(
            p.collimatedParallel ? BENCH_SAFE_MIN_X_CM : BENCH_SAFE_MIN_X_CM + MIN_OBJECT_DISTANCE_CM,
            p.collimatedParallel ? BENCH_SAFE_MIN_X_CM : sourceAbsX + MIN_OBJECT_DISTANCE_CM,
            minFromOcc,
          );
          railMaxX = Math.min(
            p.screenRemoved ? BENCH_SAFE_MAX_X_CM : BENCH_SAFE_MAX_X_CM - MIN_SCREEN_DISTANCE_CM,
            p.screenRemoved ? BENCH_SAFE_MAX_X_CM : screenAbsX - MIN_SCREEN_DISTANCE_CM,
            maxFromOcc,
          );
        } else {
          railMinX = Math.max(
            p.screenRemoved ? BENCH_SAFE_MIN_X_CM : BENCH_SAFE_MIN_X_CM + MIN_SCREEN_DISTANCE_CM,
            p.screenRemoved ? BENCH_SAFE_MIN_X_CM : screenAbsX + MIN_SCREEN_DISTANCE_CM,
            minFromOcc,
          );
          railMaxX = Math.min(
            p.collimatedParallel ? BENCH_SAFE_MAX_X_CM : BENCH_SAFE_MAX_X_CM - MIN_OBJECT_DISTANCE_CM,
            p.collimatedParallel ? BENCH_SAFE_MAX_X_CM : sourceAbsX - MIN_OBJECT_DISTANCE_CM,
            maxFromOcc,
          );
        }
        const clampedWorldX = railMinX > railMaxX ? p.lensXCm : Math.max(railMinX, Math.min(railMaxX, rawX));
        let nextLensX = Number(p.lensXCm.toFixed(1));
        if (dragAxis === 'x') {
          const focusLensTargets: number[] = [];
          if (!p.collimatedParallel && !p.screenRemoved) {
            const totalSpanL = xSign * (screenAbsX - sourceAbsX);
            const disc = totalSpanL * totalSpanL - 4 * p.focalLengthCm * totalSpanL;
            if (disc >= 0) {
              const root = Math.sqrt(disc);
              const u1 = (totalSpanL - root) * 0.5;
              const u2 = (totalSpanL + root) * 0.5;
              if (u1 >= MIN_OBJECT_DISTANCE_CM) focusLensTargets.push(sourceAbsX + xSign * u1);
              if (u2 >= MIN_OBJECT_DISTANCE_CM && Math.abs(u2 - u1) > 1e-3) focusLensTargets.push(sourceAbsX + xSign * u2);
            }
          }
          const lensTargets = [0, ...focusLensTargets];
          const snappedWorldX = railMinX > railMaxX ? clampedWorldX : lensXSnapper.step(clampedWorldX, lensTargets);
          const finalWorldX =
            railMinX > railMaxX ? p.lensXCm : Math.max(railMinX, Math.min(railMaxX, snappedWorldX));
          nextLensX = Number(finalWorldX.toFixed(1));
          const hitSharpFocus = focusLensTargets.some((t) => Math.abs(finalWorldX - t) < 1e-3);
          if (hitSharpFocus) {
            emitSnapPulse(`lens_focus_${nextLensX.toFixed(2)}`, screenAbsX, p.lensOffsetYCm, 0x10b981);
          } else {
            lastSnapKey = '';
          }
        }
        const nextLensY =
          dragAxis === 'y'
            ? Number(lensYSnapper.step(Math.max(-1.8, Math.min(3.0, rawY)), [0]).toFixed(1))
            : p.lensOffsetYCm;
        p.onDragLensPosition?.(nextLensX, nextLensY);
      } else if (activeDrag === 'screen') {
        if (dragAxis === 'x') {
          const minScreenDist =
            p.occluderMode !== 0 && clampedOccX > 0.05
              ? Math.max(MIN_SCREEN_DISTANCE_CM, clampedOccX + 1.5)
              : MIN_SCREEN_DISTANCE_CM;
          const railMaxScreen = xSign > 0 ? BENCH_SAFE_MAX_X_CM - p.lensXCm : p.lensXCm - BENCH_SAFE_MIN_X_CM;
          const maxScreenDist = Math.max(
            minScreenDist,
            !p.isSplitPane ? railMaxScreen : Math.min(MAX_SCREEN_DISTANCE_CM, railMaxScreen),
          );
          const clampedDist = Math.max(minScreenDist, Math.min(maxScreenDist, xSign * (rawX - p.lensXCm)));
          const sol = p.isSplitPane ? null : solveThinLensParaxial(p.focalLengthCm, p.objectDistanceCm);
          const sourceTarget =
            sol && sol.imageType === 'real' && sol.imageDistanceCm !== null ? sol.imageDistanceCm : null;
          let silhouetteTarget: number | null = null;
          if (!p.isSplitPane && p.occluderMode !== 0 && !p.collimatedParallel && clampedOccX < -0.05) {
            const conj = solveSilhouetteConjugate({
              sourceKind: p.sourceKind,
              collimatedParallel: p.collimatedParallel,
              focalLengthCm: p.focalLengthCm,
              lensXCm: p.lensXCm,
              lensOffsetYCm: p.lensOffsetYCm,
              objectDistanceCm: p.objectDistanceCm,
              occluderMode: p.occluderMode,
              occluderXCm: clampedOccX,
              occluderOffsetYCm: p.occluderOffsetYCm,
              occluderCardSizeCm: p.occluderCardSizeCm ?? 8,
            });
            if (conj && conj.kind === 'real' && conj.vOccCm > 0) {
              silhouetteTarget = conj.vOccCm;
            }
          }
          const screenTargets: number[] = [];
          if (sourceTarget !== null) screenTargets.push(sourceTarget);
          if (silhouetteTarget !== null) screenTargets.push(silhouetteTarget);
          const snappedDist = screenTargets.length > 0 ? screenXSnapper.step(clampedDist, screenTargets) : clampedDist;
          const clampedDistOut = Math.max(minScreenDist, Math.min(maxScreenDist, snappedDist));
          const hitSource = sourceTarget !== null && Math.abs(clampedDistOut - sourceTarget) < 1e-4;
          const hitSilhouette = silhouetteTarget !== null && Math.abs(clampedDistOut - silhouetteTarget) < 1e-4;
          const hitExactScreen = hitSource || hitSilhouette;
          if (hitExactScreen) {
            const pulseColor = hitSource ? 0x10b981 : 0x38bdf8;
            emitSnapPulse(`s_${hitSource ? 'src' : 'occ'}_${clampedDistOut.toFixed(2)}`, p.lensXCm + xSign * clampedDistOut, p.lensOffsetYCm, pulseColor);
          } else {
            lastSnapKey = '';
          }
          p.onDragScreenDistance?.(
            hitExactScreen ? Number(clampedDistOut.toFixed(4)) : Number(clampedDistOut.toFixed(1)),
          );
        } else {
          const nextScreenY = Math.max(-0.7, Math.min(3.5, rawY));
          p.onDragScreenOffsetY?.(Number(screenYSnapper.step(nextScreenY, [0]).toFixed(1)));
        }
      } else if (activeDrag === 'occluder') {
        if (dragAxis === 'x') {
          const relX = xSign * (rawX - p.lensXCm);
          let candidateX = relX;
          if (p.occluderMode === 2 && Math.abs(candidateX) < 1.5) {
            candidateX = relX >= 0 ? 1.5 : -1.5;
          }
          const clampedOcc = clampOccluderXCm({
            occluderMode: p.occluderMode,
            occluderXCm: candidateX,
            objectDistanceCm: p.objectDistanceCm,
            screenDistanceCm: p.screenDistanceCm,
            screenRemoved: Boolean(p.screenRemoved),
            collimatedParallel: Boolean(p.collimatedParallel),
            lensXCm: p.lensXCm,
            mirrorOpticalX: Boolean(p.mirrorOpticalX),
          });
          const occTargets =
            p.occluderMode === 1
              ? [0, -p.focalLengthCm, -2 * p.focalLengthCm]
              : [-p.focalLengthCm, -2 * p.focalLengthCm];
          const snappedOccX = occXSnapper.step(clampedOcc, occTargets);
          const finalOccX = clampOccluderXCm({
            occluderMode: p.occluderMode,
            occluderXCm: snappedOccX,
            objectDistanceCm: p.objectDistanceCm,
            screenDistanceCm: p.screenDistanceCm,
            screenRemoved: Boolean(p.screenRemoved),
            collimatedParallel: Boolean(p.collimatedParallel),
            lensXCm: p.lensXCm,
            mirrorOpticalX: Boolean(p.mirrorOpticalX),
          });
          const hitOccTarget = occTargets.some((t) => Math.abs(finalOccX - t) < 1e-4);
          if (hitOccTarget) {
            const pulseColor = Math.abs(finalOccX) < 1e-4 ? 0x38bdf8 : 0xf59e0b;
            emitSnapPulse(`occ_${finalOccX.toFixed(2)}`, p.lensXCm + xSign * finalOccX, p.lensOffsetYCm, pulseColor);
          } else {
            lastSnapKey = '';
          }
          p.onDragOccluderX?.(Number(finalOccX.toFixed(1)));
        } else if (p.occluderMode === 1) {
          const clampedCutY = Math.max(-6.5, Math.min(5.5, rawY));
          p.onDragOccluderOffsetY?.(Number(occYSnapper.step(clampedCutY, [0]).toFixed(2)));
        } else {
          const clampedOneY = Math.max(-1.4, Math.min(1.4, rawY));
          p.onDragOccluderOffsetY?.(Number(occYSnapper.step(clampedOneY, [0]).toFixed(1)));
        }
      }
    },
    onEnd: () => {
      if (!activeDrag) return;
      for (const s of allSnappers) s.reset();
      lastSnapKey = '';
      activeDrag = null;
      dragAxis = 'none';
      onDragEndRestoreQuality();
      onRequestFrame();
    },
  });

  const checkStillValid = (modeChanged: boolean) => {
    if (!activeDrag) return;
    if (modeChanged) {
      dragController.reset(true);
      return;
    }
    const p = getProps();
    if (activeSplitPane === 'upper' && !p.splitConjugate) {
      dragController.reset(true);
      return;
    }
    const stillValid =
      (activeDrag === 'candle-probe' &&
        Boolean(p.candleProbeEnabled) &&
        p.sourceKind === 'candle' &&
        !p.collimatedParallel &&
        !(p.occluderMode === 2 && p.occluderXCm < -0.05 && p.oneShapeRayTarget !== 'source')) ||
      (activeDrag === 'source' && rig.sourceAssembly.group.visible) ||
      activeDrag === 'lens' ||
      (activeDrag === 'screen' && rig.screenAssembly.group.visible) ||
      (activeDrag === 'occluder' && rig.occluderAssembly.group.visible);
    if (!stillValid) {
      dragController.reset(true);
    }
  };

  return {
    isDragging: () => activeDrag !== null,
    checkStillValid,
    reset: (restoreControls = true) => {
      dragController.reset(restoreControls);
      for (const s of allSnappers) s.reset();
      lastSnapKey = '';
      activeDrag = null;
      dragAxis = 'none';
    },
    dispose: () => {
      activeDrag = null;
      dragController.dispose();
    },
  };
}
