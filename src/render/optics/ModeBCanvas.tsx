import { useEffect, useLayoutEffect, useRef } from 'react';
import {
  AmbientLight,
  Box3,
  DataTexture,
  DirectionalLight,
  Mesh,
  Object3D,
  OrthographicCamera,
  Plane,
  RGBAFormat,
  Scene,
  UnsignedByteType,
  Vector3,
  type Raycaster,
} from 'three';
import { EYE_N_VITREOUS } from '../../domain/optics/humanEyeEngine';
import {
  BENCH_MAX_X_CM,
  BENCH_MIN_X_CM,
  DEFAULT_LENS_RADIUS_CM,
  MAX_OBJECT_DISTANCE_CM,
  SPHERE_RADIUS_CM,
} from '../../domain/optics/presets';
import { createStickySnapper } from '../../domain/optics/stickySnap';
import {
  getModeBMinObjectDistanceCm,
  getSphereSnapTargets,
  solveThinLensParaxial,
} from '../../domain/optics/thinLens3d';
import { prefersReducedMotion } from '../../runtime/reducedMotion';
import { getSceneDirector } from '../../runtime/sceneDirector';
import type { QualityMode, QualityTier } from '../qualityGovernor';
import { projectObjectBounds, projectWorldPoint } from '../threeAnchorProjection';
import { computeAdaptiveDragPlane } from '../ThreeSceneHost';
import { createThreePointerDragController } from '../threePointerDrag';
import { createModeB3DRig, type ModeBObjectKind } from './modeB3dImage';
import { createRetinaWindowPass } from './offscreenPasses';
import {
  createThinLensRefractionPass,
  isWorldPointOverlappingLensAperture,
  LAYER_OPTICAL_REFRACT,
  markOpticalRefractable,
  type ThinLensRefractionPass,
} from './thinLensRefractionPass';
import { buildOpticalBenchRig, type BenchRulerMode } from './opticalBenchBuilder';
import type { Vec3Tuple } from './opticsMotionController';
import { createOpticsSceneHost, type OpticsSceneHost } from './opticsSceneHost';

export type ModeBCameraPreset = 'side-2d' | 'mode-b-eye';

const MODE_B_CAMERAS: Record<ModeBCameraPreset, { pos: Vec3Tuple; target: Vec3Tuple }> = {
  'side-2d': { pos: [0, -3.2, 102], target: [0, -3.2, 0] },
  // Side-oblique retina close-up framed comfortably so eyeball, retina, and large real image stay visible
  'mode-b-eye': { pos: [1.85, 0.35, 5.4], target: [1.96, 0, 0] },
};

export interface ModeBCanvasProps {
  modeBObject: ModeBObjectKind;
  modeBRetinaEnabled: boolean;
  modeBRetinaDistCm: number;
  modeBRetinaBlurFactor: number;
  overlayRightOffsetPx?: number;
  focalLengthCm: number;
  lensXCm: number;
  lensOffsetYCm: number;
  objectDistanceCm: number;
  rulerMode: BenchRulerMode;
  qualityMode: QualityMode;
  cameraCommand: { id: number; preset: ModeBCameraPreset } | null;
  onActiveTierChange?: (tier: QualityTier) => void;
  onDragObjectDistance?: (nextU: number) => void;
  onDragLensPosition?: (nextLensX: number, nextLensY: number) => void;
  onRegisterPoseApplier?: (
    applier: ((pos: [number, number, number], target: [number, number, number], smooth?: boolean) => void) | null,
  ) => void;
  onRegisterPoseGetter?: (
    getter: (() => { pos: [number, number, number]; target: [number, number, number] }) | null,
  ) => void;
  onRenderStatusChange?: (status: { ready: boolean; error?: string }) => void;
}

type ModeBDragKind = 'source' | 'lens';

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

export function ModeBCanvas(props: ModeBCanvasProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const propsRef = useRef(props);
  useLayoutEffect(() => {
    propsRef.current = props;
  });

  const hostRef = useRef<OpticsSceneHost | null>(null);
  const syncRef = useRef<(() => void) | null>(null);
  const lastCameraCmdIdRef = useRef<number>(-1);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const p0 = propsRef.current;
    const initCam = MODE_B_CAMERAS['side-2d'];

    const imageScene = new Scene();
    const imgAmbient = new AmbientLight(0xdce6f5, 0.32);
    const imgKey = new DirectionalLight(0xfff6eb, 1.55);
    imgKey.position.set(24, 46, 36);
    const imgFill = new DirectionalLight(0xcfe2fb, 0.55);
    imgFill.position.set(-36, 22, 26);
    const imgRim = new DirectionalLight(0xffe8d2, 0.78);
    imgRim.position.set(0, 18, -42);
    imageScene.add(imgAmbient, imgKey, imgFill, imgRim);

    const overlayScene = new Scene();
    const quadCam = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
    const retinaPass = createRetinaWindowPass();
    const dummyScreenTex = new DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1, RGBAFormat, UnsignedByteType);
    dummyScreenTex.needsUpdate = true;

    const realImgWorldCenter = new Vector3();

    let rig: ReturnType<typeof buildOpticalBenchRig> | null = null;
    let modeBRig: ReturnType<typeof createModeB3DRig> | null = null;
    let lensRefractionPass: ThinLensRefractionPass | null = null;
    let refractionExcludeObjects: Object3D[] = [];
    let dragCtrlReset: (() => void) | null = null;

    const host = createOpticsSceneHost({
      container,
      qualityMode: p0.qualityMode,
      extraEnvScenes: [imageScene],
      camera: {
        pos: initCam.pos,
        target: initCam.target,
        fov: 35,
        near: 0.2,
        minDistance: 1.0,
        maxDistance: 145,
      },
      onTierChange: (tier) => {
        rig?.setQualityTier(tier);
        lensRefractionPass?.setQualityTier(tier);
      },
      onActiveTierChange: (tier) => propsRef.current.onActiveTierChange?.(tier),
      onRenderStatusChange: (status) => propsRef.current.onRenderStatusChange?.(status),
      onContextLost: () => {
        dragCtrlReset?.();
      },
      onContextRestored: (h) => {
        retinaPass.resetContext();
        lensRefractionPass?.handleContextRestored(h.getTier());
        syncRef.current?.();
      },
      onFrame: (_now, dtSec, h) => {
        const p = propsRef.current;
        let keepAnimating = false;
        if (rig && rig.stepSnapPulse(dtSec)) {
          keepAnimating = true;
        }

        if (rig) {
          const showBenchAxisBeacons = p.focalLengthCm > 2.2;
          rig.setFocalBeaconsOverlayMode(true);
          rig.focalUnderlayGroup.visible = false;
          for (const beacon of rig.focalBeacons) {
            beacon.quaternion.copy(h.camera.quaternion);
            beacon.visible = showBenchAxisBeacons && beacon.userData.inRange !== false;
          }
          for (const child of rig.focalOverlayGroup.children) {
            child.quaternion.copy(h.camera.quaternion);
          }
        }

        const useEyeLensModel = p.focalLengthCm <= 2.2;
        let hideSchematicImage = false;
        if (rig && lensRefractionPass) {
          if (!useEyeLensModel) {
            const refractionSol = lensRefractionPass.update({
              renderer: h.renderer,
              scene: h.scene,
              camera: h.camera,
              lensXCm: p.lensXCm,
              lensOffsetYCm: p.lensOffsetYCm,
              focalLengthCm: p.focalLengthCm,
              lensRadiusCm: DEFAULT_LENS_RADIUS_CM,
              objectDistanceCm: p.objectDistanceCm,
              glassMesh: rig.lensAssembly.glassMesh,
              backdropTexture: h.backdropTexture,
              excludeObjects: refractionExcludeObjects,
            });
            hideSchematicImage =
              refractionSol.active &&
              refractionSol.isObserverOnImageSide &&
              Boolean(modeBRig) &&
              modeBRig!.getRealImageWorldCenter(realImgWorldCenter) &&
              isWorldPointOverlappingLensAperture(
                h.camera,
                realImgWorldCenter,
                p.lensXCm,
                p.lensOffsetYCm,
                DEFAULT_LENS_RADIUS_CM,
              );
          } else {
            lensRefractionPass.apertureMesh.visible = false;
          }
        }

        // Pass 0: Backdrop
        h.renderer.autoClear = true;
        h.renderer.render(h.underlayScene, h.camera);

        // Pass 1: Bench + Lens + 3D Object
        const prevAutoClear = h.renderer.autoClear;
        try {
          h.renderer.autoClear = false;
          h.renderer.clearDepth();
          h.renderer.render(h.scene, h.camera);

          // Pass 2: Mode B 3D conjugate image sharing Pass 1 depth buffer (zero double-refraction)
          if (modeBRig && !hideSchematicImage) {
            let behindRetinaGhost = false;
            if (p.focalLengthCm <= 2.2) {
              const solB = solveThinLensParaxial(p.focalLengthCm, p.objectDistanceCm, p.lensOffsetYCm);
              const retinaCm = p.modeBRetinaDistCm ?? p.focalLengthCm * EYE_N_VITREOUS;
              const vVitreous = solB.imageDistanceCm !== null ? solB.imageDistanceCm * EYE_N_VITREOUS : null;
              behindRetinaGhost = Boolean(
                solB.imageType === 'real' && vVitreous !== null && vVitreous > retinaCm + 0.08,
              );
            }
            modeBRig.setRealImageAuxiliaryGhost(behindRetinaGhost);
            h.renderer.render(imageScene, h.camera);
          }

          // Pass 3: Always-on-top F/2F beacons & snap pulse
          h.renderer.render(overlayScene, h.camera);
        } finally {
          h.renderer.autoClear = prevAutoClear;
        }

        // Optional Retina Imaging Window
        if (p.modeBRetinaEnabled && modeBRig) {
          modeBRig.setRealImageRetinaOpaqueOverride(true);
          try {
            retinaPass.render({
              renderer: h.renderer,
              imageScene,
              quadCam,
              focalLengthCm: p.focalLengthCm,
              objectDistanceCm: p.objectDistanceCm,
              modeBObject: p.modeBObject,
              lensXCm: p.lensXCm,
              lensOffsetYCm: p.lensOffsetYCm,
              blurFactor: p.modeBRetinaBlurFactor,
              rightOffsetPx: p.overlayRightOffsetPx ?? 346,
              hideMarker: modeBRig.imgCenterMarker,
            });
          } finally {
            modeBRig.setRealImageRetinaOpaqueOverride(false);
          }
        }

        return keepAnimating;
      },
    });

    if (!host) {
      retinaPass.dispose();
      dummyScreenTex.dispose();
      return;
    }
    hostRef.current = host;

    rig = buildOpticalBenchRig(dummyScreenTex, 4096, () => {
      rig?.setQualityTier(host.getTier());
      host.markShadowsDirty();
      host.requestFrame();
    });
    host.scene.add(rig.root);
    host.underlayScene.add(rig.focalUnderlayGroup);
    overlayScene.add(rig.focalOverlayGroup);
    rig.setQualityTier(host.getTier());

    modeBRig = createModeB3DRig();
    // Mode B refracts only the 3D illuminated geometric object itself (never the bench rail/stand/tabletop).
    // Also enable LAYER_OPTICAL_REFRACT on all lights in host.scene so Three.js WebGLRenderer.projectObject
    // illuminates the refracted 3D mesh identically to the main pass instead of rendering it dark.
    markOpticalRefractable(modeBRig.objectGroup);
    host.scene.traverse((obj) => {
      if ((obj as { isLight?: boolean }).isLight) {
        obj.layers.enable(LAYER_OPTICAL_REFRACT);
      }
    });
    host.scene.add(modeBRig.objectGroup);
    imageScene.add(modeBRig.imageGroup);

    lensRefractionPass = createThinLensRefractionPass(host.getTier(), host.backdropTexture);
    host.scene.add(lensRefractionPass.apertureMesh);
    refractionExcludeObjects = [
      rig.principalAxisLine,
      rig.lensAssembly.groundEdgeMesh,
      rig.lensAssembly.dragHitbox,
      rig.focalMarkers.f1,
      rig.focalMarkers.f2,
      rig.focalMarkers.twoF1,
      rig.focalMarkers.twoF2,
    ];

    // Drag controller (object + lens locked strictly to horizontal X-axis along the optical rail)
    const dragPlane = new Plane(new Vector3(0, 0, 1), 0);
    const dragHitPoint = new Vector3();
    const camDirVec = new Vector3();
    const objUSnapper = createStickySnapper({ enterRadius: 0.45, exitRadius: 0.85, blendRadius: 1.0 });
    const lensXSnapper = createStickySnapper({ enterRadius: 0.35, exitRadius: 0.65, blendRadius: 0.8 });
    let activeDrag: ModeBDragKind | null = null;
    let dragStartHitX = 0;
    let dragStartValX = 0;
    let lastSnapKey = '';

    const emitSnapPulse = (key: string, x: number, y: number, colorHex = 0x38bdf8) => {
      if (key === lastSnapKey || prefersReducedMotion() || !rig) return;
      lastSnapKey = key;
      rig.triggerSnapPulse(x, y, colorHex);
      host.requestFrame();
    };

    const pickTarget = (raycaster: Raycaster): { kind: ModeBDragKind; point: Vector3 } | null => {
      const entries: Array<{ root: Object3D; kind: ModeBDragKind }> = [
        ...(modeBRig ? [{ root: modeBRig.objectGroup, kind: 'source' as const }] : []),
        ...(rig ? [{ root: rig.lensAssembly.group, kind: 'lens' as const }] : []),
      ];
      if (entries.length === 0) return null;
      const hits = raycaster.intersectObjects(
        entries.map((e) => e.root),
        true,
      );
      if (hits.length === 0) return null;
      const resolveKind = (obj: Object3D): ModeBDragKind | null => {
        let cur: Object3D | null = obj;
        while (cur) {
          for (const e of entries) if (cur === e.root) return e.kind;
          cur = cur.parent;
        }
        return null;
      };
      let fallback: { kind: ModeBDragKind; point: Vector3 } | null = null;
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
      return (
        Number.isFinite(dragHitPoint.x) &&
        Number.isFinite(dragHitPoint.y) &&
        Math.abs(dragHitPoint.x) <= 200 &&
        Math.abs(dragHitPoint.y) <= 200
      );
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
        dragStartValX = picked.kind === 'source' ? p.lensXCm - p.objectDistanceCm : p.lensXCm;
        objUSnapper.reset();
        lensXSnapper.reset();
        if (picked.kind === 'source') {
          const sphereModeB = p.modeBObject === 'sphere';
          const nPrime = sphereModeB && p.focalLengthCm <= 2.2 ? EYE_N_VITREOUS : 1;
          const minU = getModeBMinObjectDistanceCm(p.modeBObject, p.focalLengthCm);
          const uTargets = sphereModeB
            ? getSphereSnapTargets(p.focalLengthCm, SPHERE_RADIUS_CM, nPrime, minU)
            : [p.focalLengthCm, 2 * p.focalLengthCm];
          objUSnapper.prime(p.objectDistanceCm, uTargets);
        } else {
          lensXSnapper.prime(p.lensXCm, [0]);
        }
        return true;
      },
      onMove: (raycaster) => {
        if (!activeDrag || !intersectSafe(raycaster)) return;
        const dx = dragHitPoint.x - dragStartHitX;
        const rawX = dragStartValX + dx;
        const p = propsRef.current;
        if (activeDrag === 'source') {
          const minU = getModeBMinObjectDistanceCm(p.modeBObject, p.focalLengthCm);
          const maxU = Math.max(minU, Math.min(MAX_OBJECT_DISTANCE_CM, p.lensXCm - BENCH_MIN_X_CM));
          const rawU = Math.max(minU, Math.min(maxU, p.lensXCm - rawX));
          const sphereModeB = p.modeBObject === 'sphere';
          const nPrime = sphereModeB && p.focalLengthCm <= 2.2 ? EYE_N_VITREOUS : 1;
          const uTargets = sphereModeB
            ? getSphereSnapTargets(p.focalLengthCm, SPHERE_RADIUS_CM, nPrime, minU)
            : [p.focalLengthCm, 2 * p.focalLengthCm];
          const snappedU = Math.max(minU, Math.min(maxU, objUSnapper.step(rawU, uTargets)));
          const hitExact = uTargets.some((t) => Math.abs(snappedU - t) < 1e-4);
          if (hitExact) {
            emitSnapPulse(`u_${snappedU.toFixed(2)}`, p.lensXCm - snappedU, p.lensOffsetYCm, 0xfbbf24);
          } else {
            lastSnapKey = '';
          }
          p.onDragObjectDistance?.(hitExact ? Number(snappedU.toFixed(4)) : Number(snappedU.toFixed(1)));
        } else if (activeDrag === 'lens') {
          const clampedX = Math.max(BENCH_MIN_X_CM + 12, Math.min(BENCH_MAX_X_CM - 12, rawX));
          const snappedX = lensXSnapper.step(clampedX, [0]);
          const hitCenter = Math.abs(snappedX) < 1e-4;
          if (hitCenter) {
            emitSnapPulse('lens_0', 0, p.lensOffsetYCm, 0x38bdf8);
          } else {
            lastSnapKey = '';
          }
          const nextX = Number(snappedX.toFixed(1));
          p.onDragLensPosition?.(nextX, p.lensOffsetYCm);
        }
      },
      onEnd: () => {
        objUSnapper.reset();
        lensXSnapper.reset();
        lastSnapKey = '';
        activeDrag = null;
      },
    });
    dragCtrlReset = () => {
      activeDrag = null;
      dragController.reset(true);
    };

    let lastLensF = -1;
    let lastModeBSig = '';
    const sync = () => {
      if (!rig || !modeBRig) return;
      const p = propsRef.current;
      const useEyeLensModel = p.focalLengthCm <= 2.2;

      if (Math.abs(p.focalLengthCm - lastLensF) > 0.04) {
        rig.updateLensGeometry(p.focalLengthCm, DEFAULT_LENS_RADIUS_CM);
        lastLensF = p.focalLengthCm;
      }
      rig.setRulerMode(p.rulerMode);
      rig.updateFocalMarkers(p.focalLengthCm, p.lensXCm, p.lensOffsetYCm, useEyeLensModel ? EYE_N_VITREOUS : 1);
      rig.updateEyeLensModel(useEyeLensModel, p.modeBRetinaDistCm ?? p.focalLengthCm, p.lensOffsetYCm);

      const stemBaseY = -7.95;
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
      rig.lensAssembly.stemMesh.visible = !useEyeLensModel;
      rig.lensAssembly.dragHitbox.visible = !useEyeLensModel;
      rig.lensAssembly.dragHitbox.position.set(0, p.lensOffsetYCm, 0);
      rig.principalAxisLine.position.y = p.lensOffsetYCm;

      // Hide Mode A elements permanently in Mode B canvas
      rig.sourceAssembly.group.visible = false;
      rig.screenAssembly.group.visible = false;
      rig.raysGroup.visible = false;
      rig.coneGroup.visible = false;
      rig.virtualImageGroup.visible = false;
      rig.imagePointMarker.visible = false;
      rig.occluderAssembly.group.visible = false;
      rig.occluderAssembly.oneShapeLabel.visible = false;
      rig.reversibilityGhostGroup.visible = false;
      rig.blindZoneGroup.visible = false;
      rig.setCarriageShadowPositions([
        { x: p.lensXCm - p.objectDistanceCm, visible: false },
        { x: p.lensXCm, visible: !useEyeLensModel },
        { x: p.lensXCm + 20, visible: false },
        { x: 0, visible: false },
      ]);

      const modeBSig = `${p.modeBObject}|${p.focalLengthCm}|${p.objectDistanceCm}|${p.lensXCm}|${p.lensOffsetYCm}|${p.modeBRetinaDistCm}`;
      if (modeBSig !== lastModeBSig) {
        lastModeBSig = modeBSig;
        modeBRig.update(
          true,
          p.modeBObject,
          p.focalLengthCm,
          p.objectDistanceCm,
          p.lensXCm,
          p.lensOffsetYCm,
        );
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
      if (!modeBRig) return null;
      if (targetId === 'modeb-3d-object') {
        return projectObjectBounds(modeBRig.objectGroup, host.camera, host.canvas, 0.01);
      }
      if (targetId === 'modeb-3d-object-near-face') {
        modeBRig.objectGroup.updateWorldMatrix(true, true);
        const b = new Box3().setFromObject(modeBRig.objectGroup);
        if (b.isEmpty()) return null;
        const c = b.getCenter(new Vector3());
        return projectWorldPoint(new Vector3(b.max.x, c.y, c.z), host.camera, host.canvas);
      }
      if (targetId === 'modeb-3d-image') {
        return projectObjectBounds(modeBRig.imageGroup, host.camera, host.canvas, 0.01);
      }
      if (targetId === 'modeb-3d-image-far-face') {
        modeBRig.imageGroup.updateWorldMatrix(true, true);
        const b = new Box3().setFromObject(modeBRig.imageGroup);
        if (b.isEmpty()) return null;
        const c = b.getCenter(new Vector3());
        return projectWorldPoint(new Vector3(b.max.x, c.y, c.z), host.camera, host.canvas);
      }
      if (targetId === 'modeb-3d-image-center') {
        const center = new Vector3();
        if (!modeBRig.getRealImageWorldCenter(center)) return null;
        return projectWorldPoint(center, host.camera, host.canvas);
      }
      return null;
    });

    return () => {
      unregisterAnchors();
      propsRef.current.onRegisterPoseApplier?.(null);
      propsRef.current.onRegisterPoseGetter?.(null);
      syncRef.current = null;
      hostRef.current = null;
      dragController.dispose();
      lensRefractionPass?.dispose();
      retinaPass.dispose();
      modeBRig?.dispose();
      rig?.dispose();
      imageScene.clear();
      imgAmbient.dispose();
      imgKey.dispose();
      imgFill.dispose();
      imgRim.dispose();
      overlayScene.clear();
      dummyScreenTex.dispose();
      host.dispose();
    };
  }, []);

  useEffect(() => {
    hostRef.current?.setQualityMode(props.qualityMode);
  }, [props.qualityMode]);

  useEffect(() => {
    syncRef.current?.();
  }, [
    props.modeBObject,
    props.modeBRetinaEnabled,
    props.modeBRetinaDistCm,
    props.modeBRetinaBlurFactor,
    props.focalLengthCm,
    props.lensXCm,
    props.lensOffsetYCm,
    props.objectDistanceCm,
    props.rulerMode,
  ]);

  useEffect(() => {
    hostRef.current?.requestFrame();
  }, [props.overlayRightOffsetPx]);

  useEffect(() => {
    const cmd = props.cameraCommand;
    const host = hostRef.current;
    if (!cmd || !host || cmd.id === lastCameraCmdIdRef.current) return;
    lastCameraCmdIdRef.current = cmd.id;
    const spec = MODE_B_CAMERAS[cmd.preset];
    if (!spec) return;
    host.flyTo(spec.pos, spec.target, 35, prefersReducedMotion());
  }, [props.cameraCommand]);

  return (
    <div
      ref={containerRef}
      style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', overflow: 'hidden' }}
      data-testid="convex-lens-3d-canvas"
    />
  );
}
