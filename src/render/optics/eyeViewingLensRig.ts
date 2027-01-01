/**
 * 3D Secondary-Imaging Visualizer: Direct Eye Observation Through a Convex Lens
 * (王耀强《眼睛直接观察凸透镜成像时的各种问题》).
 *
 * First-principles FORWARD ray tracing:
 *   1. Fixed illuminated point A(-u, +OBJ_HALF_HEIGHT_CM) on the top of the centered F-LED
 *      emits a FIXED fan of rays strictly inside the physical main lens glass aperture
 *      (|y_L| <= 3.6 cm < 4.4 cm). When the eye moves, the object, main lens, primary image S',
 *      and ALL rays before the eye NEVER move or jump!
 *   2. Each ray refracts strictly by the thin-lens equation m1 = (y_L - y0)/u - y_L/f,
 *      so every ray strictly converges at S'(v, y_S') (u > f), exits parallel (u = f), or
 *      diverges from virtual S' (u < f).
 *   3. Only the subset of rays that physically intercept the eye pupil (after optional glasses
 *      refraction at x_g = eyeX - d_gH) enter the eyeball and refract into the vitreous (n' = 1.336)
 *      to form the SINGLE secondary image S'' at exact ratio v'_e / v'_retina!
 *
 * Pure Three.js render module (depends only on domain/optics/humanEyeEngine).
 */

import {
  AdditiveBlending,
  BoxGeometry,
  BufferGeometry,
  CylinderGeometry,
  DoubleSide,
  Float32BufferAttribute,
  Group,
  InstancedMesh,
  Mesh,
  MeshBasicMaterial,
  MeshPhysicalMaterial,
  RingGeometry,
  MeshStandardMaterial,
  SphereGeometry,
  Sprite,
  TorusGeometry,
  Vector3,
  type Material,
  type Object3D,
  type Texture,
} from 'three';
import {
  EYE_F_MAX_CM,
  EYE_GLASSES_TO_H_CM,
  EYE_N_VITREOUS,
  evaluateEyeViewingConvexLens,
  type EyeViewingLensResult,
} from '../../domain/optics/humanEyeEngine';
import {
  computeChiefRaySlopeAfterGlasses,
  computeEyeVisualFocus,
  EYE_IRIS_BLOCK_R,
  EYE_PUPIL_VIS_R,
  EYE_RETINA_VIS_X,
  EYE_VIS_LEN,
  EYE_VIS_R,
  EYEBALL_SCALE,
  F_LED_HALF_HEIGHT_CM,
  LENS_RADIUS_CM,
  OBJ_HALF_HEIGHT_CM,
  RAIL_Y_CM,
} from './eyeViewingOpticsMath';
import { prefersReducedMotion } from '../../runtime/reducedMotion';
import type { QualityTier } from '../qualityGovernor';
import { TEXTURE_SLOTS } from '../ThreeSceneHost';
import { createAnatomicalEyeballParts } from './humanEyeRig';
import { LAYER_VIRTUAL_IMAGE } from './offscreenPasses';
import {
  createGroundGlassEdgeMesh,
  createVolumetricCandleFlame,
  enhanceOpticalLensGlassMaterial,
} from './opticsVisualPolish';
import { syncParaffinWaxMaterial } from './opticsPbrSurfaceMaps';
import {
  buildBiconcaveLensGeometry,
  buildBiconvexGlassGeometry,
  buildBiconvexGlassesGeometry,
  computeBiconvexThicknessScale,
  createCompactBenchRail,
  createCompactCandleAssembly,
  createCompactSaddleMount,
  createFLedImageArray,
  createFLedLampAssembly,
  createLensBarrelMaterial,
  createOpticalAxisLine,
  createOpticalGlassMaterial,
  createOpticalPlaqueMesh,
  createOpticsLabelSprite,
  createRayBatchBuilder,
  createSharedFocalMarker,
} from './sharedOpticsPrimitives';

export {
  computeChiefRaySlopeAfterGlasses,
  computeEyeVisualFocus,
  EYE_RETINA_VIS_X,
};

const F_LED_EMIT_HEX = 0xff2228;
const SECONDARY_MARKER_HEX = 0xe879f9; // Vivid magenta-violet (high separation from blue & red)

/** Fixed fan of ray hit heights on the main convex lens (strictly inside glass aperture [-3.5, +3.5] cm). */
const FIXED_LENS_RAY_YS = [-3.4, -2.55, -1.7, -0.85, 0, 0.85, 1.7, 2.55, 3.4] as const;

export interface EyeViewingLens3DRig {
  readonly group: Group;
  /** Always-on-bottom F/2F focal beacons rendered before the main scene. */
  readonly focalUnderlayGroup: Group;
  readonly eyeDragHitbox: Mesh;
  readonly objectDragHitbox: Mesh;
  readonly glassesDragHitbox: Mesh;
  readonly lensDragHitbox: Mesh;
  readonly focalBeacons: readonly Group[];
  readonly mainLensMesh: Mesh;
  readonly primaryImageGroup: Group;
  /** Non-physical teaching overlays (rays, labels, optical axis, primary ghost) excluded from lens refraction pass. */
  readonly refractionExcludeObjects: readonly Object3D[];
  readonly getPortalState: () => {
    isVirtual: boolean;
    primaryImageXCm: number | null;
    objectDistanceCm: number;
    lensRadiusCm: number;
    visible: boolean;
    effectiveGlassesEnabled: boolean;
    effectiveGlassesXCm: number;
  };
  readonly setPortalStyle: (active: boolean) => void;
  readonly attachPrecisionLensMount: (template: Object3D) => void;
  readonly setQualityTier: (tier: QualityTier) => void;
  readonly setCandlePhase: (timeSec: number, swayStrength?: number) => void;
  readonly setCandleDragTilt: (tiltXCm: number) => void;
  readonly triggerSnapPulse: (worldXCm: number, worldYCm: number, colorHex?: number) => void;
  readonly stepSnapPulse: (dtSec: number) => boolean;
  update: (params: {
    enabled: boolean;
    sourceKind?: 'f-led' | 'candle';
    lensFocalLengthCm: number;
    lensXCm?: number;
    objectDistanceCm: number;
    eyeXCm: number;
    glassesEnabled: boolean;
    glassesFocalCm: number;
    glassesXCm?: number;
    showLabels: boolean;
  }) => EyeViewingLensResult | null;
  dispose: () => void;
}

export function createEyeViewingLens3DRig(onReady?: () => void): EyeViewingLens3DRig {
  const group = new Group();
  group.visible = false;

  // 1. Shared optical axis & compact anodized single-rail (-38 .. +54 cm, covers full u in [4, 35] cm & eyeX in [3, 50] cm)
  const axisLine = createOpticalAxisLine(-38, 54);
  group.add(axisLine);

  // Snap / retinal-focus ripple ring (shared visual cue with Mode A & single-eye mode)
  const snapPulseMat = new MeshBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0,
    blending: AdditiveBlending,
    depthWrite: false,
    depthTest: false,
    side: DoubleSide,
    toneMapped: false,
  });
  const snapPulseMesh = new Mesh(new RingGeometry(0.45, 0.72, 32), snapPulseMat);
  snapPulseMesh.visible = false;
  snapPulseMesh.renderOrder = 22;
  group.add(snapPulseMesh);
  let snapPulseProgress = 1;
  let prevOnRetina: boolean | null = null;
  const triggerSnapPulse = (worldXCm: number, worldYCm: number, colorHex = 0x38bdf8) => {
    if (prefersReducedMotion()) return;
    snapPulseMesh.position.set(worldXCm, worldYCm, 0);
    snapPulseMat.color.setHex(colorHex);
    snapPulseProgress = 0;
    snapPulseMesh.visible = true;
    snapPulseMesh.scale.setScalar(0.85);
    snapPulseMat.opacity = 0.92;
  };
  const stepSnapPulse = (dtSec: number): boolean => {
    if (snapPulseProgress >= 1) return false;
    snapPulseProgress = Math.min(1, snapPulseProgress + dtSec / 0.36);
    const ease = 1 - Math.pow(1 - snapPulseProgress, 3);
    snapPulseMesh.scale.setScalar(0.85 + ease * 2.15);
    snapPulseMat.opacity = (1 - ease) * 0.9;
    if (snapPulseProgress >= 1) {
      snapPulseMesh.visible = false;
      snapPulseMat.opacity = 0;
      return false;
    }
    return true;
  };

  const railBar = createCompactBenchRail(-38, 54, RAIL_Y_CM);
  group.add(railBar);

  const railPlaque = createOpticalPlaqueMesh(7.6, 0.95, onReady);
  // Anchored cleanly beneath the rail with twin brushed-titanium anodized brackets so it never floats in dark void
  railPlaque.position.set(1.5, RAIL_Y_CM - 2.95, 0.54);
  const plaqueBracketMat = new MeshStandardMaterial({ color: 0x64748b, metalness: 0.72, roughness: 0.30 });
  const plaqueBrackets: Mesh[] = [];
  for (const bx of [-2.4, 2.4]) {
    const bracket = new Mesh(new CylinderGeometry(0.10, 0.10, 2.75, 10), plaqueBracketMat);
    bracket.position.set(1.5 + bx, RAIL_Y_CM - 1.48, 0.44);
    plaqueBrackets.push(bracket);
    group.add(bracket);
  }
  group.add(railPlaque);

  // Shared F and 2F focal markers — placed in focalUnderlayGroup so F/2F beacons always sit at the very bottom
  const focalUnderlayGroup = new Group();
  const makeFocal = (kind: 'F' | '2F') => {
    const res = createSharedFocalMarker({
      kind,
      stemBottomY: RAIL_Y_CM,
      badgeY: RAIL_Y_CM - 1.55,
      badgeZ: 0.28,
      badgeSize: [2.8, 1.36],
      beaconScale: 0.92,
      alwaysOnTop: true,
    });
    focalUnderlayGroup.add(res.axisBeacon);
    group.add(res.group);
    return res;
  };
  const fLeftMarker = makeFocal('F');
  const fRightMarker = makeFocal('F');
  const twoFLeftMarker = makeFocal('2F');
  const twoFRightMarker = makeFocal('2F');
  const focalBeacons: Group[] = [
    fLeftMarker.axisBeacon,
    fRightMarker.axisBeacon,
    twoFLeftMarker.axisBeacon,
    twoFRightMarker.axisBeacon,
  ];

  // 2. Main convex lens at x = 0 — unified 1:1 with Mode A's physical N-BK7 crown glass,
  //    ground-glass edge & shared uniform anodized optical barrel (`Bench_LensMount_Template` GLB).
  const mainLensGroup = new Group();
  let lastMainLensF = 10;
  const mainLensGlassMat = createOpticalGlassMaterial();
  const mainLensMesh = new Mesh(
    buildBiconvexGlassGeometry(10, LENS_RADIUS_CM),
    mainLensGlassMat,
  );
  const mainLensGroundEdge = createGroundGlassEdgeMesh(LENS_RADIUS_CM);
  const barrelMat = createLensBarrelMaterial();
  const mainLensRim = new Mesh(new TorusGeometry(LENS_RADIUS_CM + 0.14, 0.28, 20, 64), barrelMat);
  mainLensRim.rotation.y = Math.PI / 2;
  const mainLensBoss = new Mesh(new BoxGeometry(0.84, 0.62, 0.84), barrelMat);
  mainLensBoss.position.set(0, -LENS_RADIUS_CM - 0.5, 0);
  const precisionLensMountGroup = new Group();
  precisionLensMountGroup.visible = false;
  const mountScale = LENS_RADIUS_CM / 4.0;
  precisionLensMountGroup.scale.set(1, mountScale, mountScale);
  const mainLensSaddle = createCompactSaddleMount(0x0ea5e9, RAIL_Y_CM);
  // Connect the wider 4.4 cm lens barrel cleanly to the lowered optical rail with a rigid metallic stem
  const lensStemTopY = -LENS_RADIUS_CM - 0.5 - 0.25;
  const lensStemBotY = RAIL_Y_CM + 1.05;
  const lensStemLen = Math.max(0.4, lensStemTopY - lensStemBotY);
  const mainLensStem = new Mesh(
    new CylinderGeometry(0.18, 0.2, lensStemLen, 14),
    new MeshStandardMaterial({ color: 0xe2e8f0, metalness: 0.88, roughness: 0.16 }),
  );
  mainLensStem.position.set(0, lensStemBotY + lensStemLen * 0.5, 0);
  // Invisible generous raycast hitbox so dragging the convex lens left/right is effortless
  const lensDragHitbox = new Mesh(
    new BoxGeometry(3.2, LENS_RADIUS_CM * 2 + 2.4, LENS_RADIUS_CM * 2 + 1.2),
    new MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }),
  );
  lensDragHitbox.position.set(0, 0, 0);
  lensDragHitbox.userData.dragTarget = 'eye-view-lens';
  mainLensGroup.add(
    mainLensMesh,
    mainLensGroundEdge,
    mainLensRim,
    mainLensBoss,
    precisionLensMountGroup,
    mainLensStem,
    mainLensSaddle,
    lensDragHitbox,
  );
  group.add(mainLensGroup);

  let precisionMountAttached = false;
  const attachPrecisionLensMount = (template: Object3D) => {
    if (precisionMountAttached) return;
    precisionMountAttached = true;
    precisionLensMountGroup.add(template.clone(true));
    precisionLensMountGroup.visible = true;
    mainLensRim.visible = false;
    mainLensBoss.visible = false;
  };

  const setQualityTier = (tier: QualityTier) => {
    if (mainLensGlassMat instanceof MeshPhysicalMaterial) {
      enhanceOpticalLensGlassMaterial(mainLensGlassMat, tier);
    }
  };

  // 3. Reused Precision 3D F-LED Lamp Box + Wax Candle (emitting tips BOTH strictly at y = +OBJ_HALF_HEIGHT_CM!)
  const objectGroup = new Group();
  const fLedScale = OBJ_HALF_HEIGHT_CM / F_LED_HALF_HEIGHT_CM;
  const fLedLamp = createFLedLampAssembly({
    centeredOnAxis: true,
    scale: fLedScale,
    facePlusZ: false,
  });
  const candleLamp = createCompactCandleAssembly({
    flameBaseY: -OBJ_HALF_HEIGHT_CM,
    flameHeight: OBJ_HALF_HEIGHT_CM * 2,
    waxHeight: 2.3,
    flameMaxRadius: 0.44,
    omitFlame: true,
  });
  // Unified Mode A dynamic GLSL3 volumetric candle flame for seamless visual parity
  const liveCandleFlame = createVolumetricCandleFlame(OBJ_HALF_HEIGHT_CM * 2, 0.44, {
    includeLight: true,
    renderOrderBase: 2,
  });
  liveCandleFlame.group.position.set(0, -OBJ_HALF_HEIGHT_CM, 0);
  liveCandleFlame.setLightEnabled(false);
  candleLamp.add(liveCandleFlame.group);
  candleLamp.visible = false;
  const objSaddle = createCompactSaddleMount(0xf59e0b, RAIL_Y_CM);
  objSaddle.position.x = -0.42 * fLedScale;
  const fLedStemHeight = Math.abs(RAIL_Y_CM) - 1.15 - 3.2 * fLedScale;
  const objStem = new Mesh(
    new CylinderGeometry(0.14, 0.14, Math.max(0.4, fLedStemHeight), 12),
    new MeshStandardMaterial({ color: 0xf1f5f9, metalness: 0.92, roughness: 0.12 }),
  );
  objStem.position.set(-0.42 * fLedScale, RAIL_Y_CM + 1.15 + Math.max(0.4, fLedStemHeight) * 0.5, 0);
  const candleStemHeight = Math.abs(RAIL_Y_CM) - 1.15 - 3.4;
  const candleStem = new Mesh(
    new CylinderGeometry(0.14, 0.14, Math.max(0.4, candleStemHeight), 12),
    new MeshStandardMaterial({ color: 0xf1f5f9, metalness: 0.92, roughness: 0.12 }),
  );
  candleStem.position.set(0, RAIL_Y_CM + 1.15 + Math.max(0.4, candleStemHeight) * 0.5, 0);
  candleStem.visible = false;
  const objTip = new Mesh(
    new SphereGeometry(0.15, 12, 12),
    new MeshBasicMaterial({ color: 0xfef08a, toneMapped: false }),
  );
  objTip.position.set(0, OBJ_HALF_HEIGHT_CM, 0);
  // Invisible generous raycast hitbox around the F-LED / candle & saddle for smooth direct 3D dragging
  const objectDragHitbox = new Mesh(
    new BoxGeometry(4.4, 7.6, 4.4),
    new MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }),
  );
  objectDragHitbox.position.set(0, -1.6, 0);
  objectDragHitbox.userData.dragTarget = 'eye-view-object';
  objectGroup.add(fLedLamp, candleLamp, objSaddle, objStem, candleStem, objTip, objectDragHitbox);
  group.add(objectGroup);

  // 4. Primary image S': matches source appearance (red F-LED 0xff2228 or unified volumetric candle flame)
  const primaryImageGroup = new Group();
  const primaryImgF = createFLedImageArray(F_LED_EMIT_HEX, 1.0);
  primaryImgF.group.rotation.y = Math.PI / 2;
  const primaryImgCandle = createVolumetricCandleFlame(OBJ_HALF_HEIGHT_CM * 2, 0.44, {
    includeLight: false,
    renderOrderBase: 5,
  });
  primaryImgCandle.group.position.set(0, -OBJ_HALF_HEIGHT_CM, 0);
  primaryImgCandle.group.visible = false;
  const primaryImgCandleWrap = new Group();
  primaryImgCandleWrap.add(primaryImgCandle.group);
  primaryImageGroup.add(primaryImgF.group, primaryImgCandleWrap);
  primaryImageGroup.traverse((obj) => {
    obj.layers.set(LAYER_VIRTUAL_IMAGE);
  });
  group.add(primaryImageGroup);

  // 5. Reused Anatomical Cutaway Eyeball Assembly (floating freely on the optical axis without a stand)
  const eyeAssembly = new Group();
  const eyeballScale = EYEBALL_SCALE;
  const eyeballParts = createAnatomicalEyeballParts(eyeballScale);
  eyeAssembly.add(eyeballParts.root);
  const crystalLens = eyeballParts.crystalMesh;

  // Secondary image S'' formed by the eye: matches source appearance (red F-LED 0xff2228 or volumetric candle flame)
  const secondaryImageF = createFLedImageArray(F_LED_EMIT_HEX, 1.0);
  secondaryImageF.group.rotation.y = Math.PI / 2;
  secondaryImageF.group.position.set(EYE_VIS_LEN - 0.12, 0, 0);
  const secondaryImgCandle = createVolumetricCandleFlame(OBJ_HALF_HEIGHT_CM * 2, 0.44, {
    includeLight: false,
    renderOrderBase: 8,
  });
  secondaryImgCandle.group.position.set(0, -OBJ_HALF_HEIGHT_CM, 0);
  const secondaryImgCandleWrap = new Group();
  secondaryImgCandleWrap.add(secondaryImgCandle.group);
  secondaryImgCandleWrap.position.set(EYE_VIS_LEN - 0.12, 0, 0);
  secondaryImgCandleWrap.visible = false;

  // Optional second corrective lens (independently draggable on bench between main lens and eye)
  const glassesGroup = new Group();
  glassesGroup.position.set(10, 0, 0);
  const glassesMat = createOpticalGlassMaterial({ transparentLite: true });
  const glassesMesh = new Mesh(buildBiconcaveLensGeometry(1.75), glassesMat);
  const glassesRimMat = new MeshStandardMaterial({ color: 0x38bdf8, metalness: 0.84, roughness: 0.22 });
  const glassesRim = new Mesh(new TorusGeometry(1.77, 0.085, 14, 48), glassesRimMat);
  glassesRim.rotation.y = Math.PI / 2;
  // Optical trial-lens outer grip flange + brass locking collar at stem junction
  const glassesCollar = new Mesh(
    new CylinderGeometry(0.24, 0.28, 0.34, 16),
    new MeshStandardMaterial({ color: 0xd4af37, metalness: 0.88, roughness: 0.24 }),
  );
  glassesCollar.position.set(0, -1.94, 0);
  const glassesSaddle = createCompactSaddleMount(0x38bdf8, RAIL_Y_CM);
  const glassesStemLen = Math.abs(RAIL_Y_CM) - 1.77 - 1.15;
  const glassesStem = new Mesh(
    new CylinderGeometry(0.11, 0.11, Math.max(0.4, glassesStemLen), 12),
    new MeshStandardMaterial({ color: 0xf1f5f9, metalness: 0.92, roughness: 0.12 }),
  );
  glassesStem.position.set(0, -1.77 - Math.max(0.4, glassesStemLen) * 0.5, 0);
  const glassesDragHitbox = new Mesh(
    new BoxGeometry(3.2, 8.6, 4.0),
    new MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }),
  );
  glassesDragHitbox.position.set(0, -1.5, 0);
  glassesDragHitbox.userData.dragTarget = 'eye-view-glasses';
  glassesGroup.add(glassesMesh, glassesRim, glassesCollar, glassesStem, glassesSaddle, glassesDragHitbox);
  let lastGlassesSig = '';

  // Tight raycast hitbox around the eyeball (clear of the second lens in front)
  const eyeDragHitbox = new Mesh(
    new BoxGeometry(7.0, 6.8, 5.2),
    new MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }),
  );
  eyeDragHitbox.position.set(EYE_VIS_LEN * 0.5, 0, 0);
  eyeDragHitbox.userData.dragTarget = 'eye-view-eye';

  eyeAssembly.add(secondaryImageF.group, secondaryImgCandleWrap, eyeDragHitbox);
  group.add(eyeAssembly, glassesGroup);

  // 6. Labels group (shared optics label sprites, scaled for back-row 1080p classroom readability)
  const labelsGroup = new Group();
  const eyeViewLabelScale: [number, number] = [7.6, 1.9];
  const lblMainLens = createOpticsLabelSprite('主凸透镜', { borderHex: 'rgba(56, 189, 248, 0.85)', textHex: '#e0f2fe', scale: eyeViewLabelScale, fontSizePx: 54 });
  lblMainLens.position.set(0, 6.2, 0);
  const lblPrimaryImg = createOpticsLabelSprite('一次实像 S′', { borderHex: 'rgba(56, 189, 248, 0.85)', textHex: '#bae6fd', scale: eyeViewLabelScale, fontSizePx: 54 });
  const lblPrimaryVirtualImg = createOpticsLabelSprite('一次虚像 S′', { borderHex: 'rgba(56, 189, 248, 0.85)', textHex: '#bae6fd', scale: eyeViewLabelScale, fontSizePx: 54 });
  lblPrimaryVirtualImg.visible = false;
  const lblEye = createOpticsLabelSprite('人眼（二次成像）', { borderHex: 'rgba(253, 224, 71, 0.88)', textHex: '#fef9c3', scale: eyeViewLabelScale, fontSizePx: 54 });
  const lblConcaveGlasses = createOpticsLabelSprite('凹透镜', { borderHex: 'rgba(203, 213, 225, 0.88)', textHex: '#f1f5f9', scale: eyeViewLabelScale, fontSizePx: 54 });
  const lblConvexGlasses = createOpticsLabelSprite('凸透镜', { borderHex: 'rgba(203, 213, 225, 0.88)', textHex: '#f1f5f9', scale: eyeViewLabelScale, fontSizePx: 54 });
  labelsGroup.add(lblMainLens, lblPrimaryImg, lblPrimaryVirtualImg, lblEye, lblConcaveGlasses, lblConvexGlasses);
  group.add(labelsGroup);

  // 7. Dynamic rays group (shared ray batch builder)
  const raysGroup = new Group();
  group.add(raysGroup);
  const rayBatch = createRayBatchBuilder(raysGroup);
  const clearRays = () => rayBatch.clear();
  let lastPortalState = {
    isVirtual: false,
    primaryImageXCm: null as number | null,
    objectDistanceCm: 20,
    lensRadiusCm: LENS_RADIUS_CM,
    visible: false,
    effectiveGlassesEnabled: false,
    effectiveGlassesXCm: 8.5,
  };
  let lastPrimaryIsVirtual = false;
  let lastPrimaryIsCandle = false;

  const setPortalStyle = (active: boolean) => {
    if (active) {
      if (lastPrimaryIsCandle) {
        primaryImgCandle.setOpacity(0.95);
      } else {
        primaryImgF.setOpacity(0.95);
      }
    } else if (lastPrimaryIsCandle) {
      primaryImgCandle.setOpacity(lastPrimaryIsVirtual ? 0.44 : 0.96);
    } else {
      primaryImgF.setOpacity(lastPrimaryIsVirtual ? 0.45 : 1.0);
    }
  };

  const addTube = (a: Vector3, b: Vector3, hex: number, radius = 0.032, opacity = 1.0) =>
    rayBatch.addTube(a, b, hex, radius, opacity);
  const addDashed = (a: Vector3, b: Vector3, hex: number, opacity = 0.55) =>
    rayBatch.addDashed(a, b, hex, { dashSize: 0.45, gapSize: 0.3, opacity });

  const update = (params: {
    enabled: boolean;
    sourceKind?: 'f-led' | 'candle';
    lensFocalLengthCm: number;
    lensXCm?: number;
    objectDistanceCm: number;
    eyeXCm: number;
    glassesEnabled: boolean;
    glassesFocalCm: number;
    glassesXCm?: number;
    showLabels: boolean;
  }): EyeViewingLensResult | null => {
    group.visible = params.enabled;
    if (!params.enabled) {
      prevOnRetina = null;
      snapPulseProgress = 1;
      snapPulseMesh.visible = false;
      snapPulseMat.opacity = 0;
      return null;
    }

    const {
      sourceKind = 'f-led',
      lensFocalLengthCm: f,
      lensXCm = 0,
      objectDistanceCm: u,
      eyeXCm: eyeX,
      glassesEnabled,
      glassesFocalCm,
      glassesXCm,
      showLabels,
    } = params;
    const isCandle = sourceKind === 'candle';

    // Slide the whole optical coordinate frame with lensXCm while keeping the bench rail & plaque bolted at world x = 0
    group.position.x = lensXCm;
    focalUnderlayGroup.position.x = lensXCm;
    axisLine.position.x = -lensXCm;
    railBar.position.x = -lensXCm;
    railPlaque.position.x = 1.5 - lensXCm;
    plaqueBrackets[0]!.position.x = 1.5 - 2.4 - lensXCm;
    plaqueBrackets[1]!.position.x = 1.5 + 2.4 - lensXCm;

    const rawXG = glassesXCm ?? eyeX - EYE_GLASSES_TO_H_CM;
    const visualMainHalfThick = Math.min(2.1, 0.14 + (LENS_RADIUS_CM * LENS_RADIUS_CM) / Math.max(4.5, 2 * Math.max(3, f)));
    const visualGlassesHalfThick = 0.72;
    const minVisualGlassesX = visualMainHalfThick + visualGlassesHalfThick + 0.15;
    const maxVisualGlassesX = eyeX - 0.71 - visualGlassesHalfThick - 0.12;
    const hasRoomForGlasses = maxVisualGlassesX >= minVisualGlassesX - 1e-4;
    const xG = hasRoomForGlasses
      ? Math.max(minVisualGlassesX, Math.min(maxVisualGlassesX, rawXG))
      : rawXG;
    const dGH = Math.max(0.05, eyeX - xG);
    const useGlasses = glassesEnabled && hasRoomForGlasses && xG > 0.8 && dGH > 0.6;

    const res = evaluateEyeViewingConvexLens({
      lensFocalLengthCm: f,
      objectDistanceCm: u,
      eyeXCm: eyeX,
      glassesFocalLengthCm: useGlasses ? glassesFocalCm : null,
      glassesXCm: useGlasses ? xG : null,
    });

    // Zero-GC axial scaling of cached base biconvex lens geometry (no per-slide dispose/reallocation)
    if (Math.abs(f - lastMainLensF) > 0.01) {
      mainLensMesh.scale.set(computeBiconvexThicknessScale(f, LENS_RADIUS_CM, 10), 1, 1);
      lastMainLensF = f;
    }
    fLeftMarker.group.position.set(-f, 0, 0);
    fRightMarker.group.position.set(f, 0, 0);
    twoFLeftMarker.group.position.set(-2 * f, 0, 0);
    twoFRightMarker.group.position.set(2 * f, 0, 0);
    fLeftMarker.axisBeacon.position.set(-f, 0, 0);
    fRightMarker.axisBeacon.position.set(f, 0, 0);
    twoFLeftMarker.axisBeacon.position.set(-2 * f, 0, 0);
    twoFRightMarker.axisBeacon.position.set(2 * f, 0, 0);
    fLeftMarker.axisBeacon.visible = true;
    fRightMarker.axisBeacon.visible = true;
    twoFLeftMarker.axisBeacon.visible = true;
    twoFRightMarker.axisBeacon.visible = true;

    // Update object & eye positions (object tip NEVER jumps!)
    fLedLamp.visible = !isCandle;
    objStem.visible = !isCandle;
    candleLamp.visible = isCandle;
    liveCandleFlame.setLightEnabled(isCandle);
    candleStem.visible = isCandle;
    objSaddle.position.x = isCandle ? 0 : -0.42 * fLedScale;
    objectGroup.position.set(-u, 0, 0);
    objTip.position.set(0, OBJ_HALF_HEIGHT_CM, 0);
    eyeAssembly.position.set(eyeX, 0, 0);
    glassesGroup.visible = useGlasses;
    glassesGroup.position.set(xG, 0, 0);
    if (useGlasses) {
      const isConvex = glassesFocalCm > 0;
      const powerStrength = Math.min(1.45, Math.max(0.38, 22 / Math.max(5, Math.abs(glassesFocalCm))));
      const sig = `${isConvex ? 'cx' : 'cc'}_${powerStrength.toFixed(2)}`;
      if (lastGlassesSig !== sig) {
        glassesMesh.geometry.dispose();
        glassesMesh.geometry = isConvex
          ? buildBiconvexGlassesGeometry(1.75, powerStrength)
          : buildBiconcaveLensGeometry(1.75, powerStrength);
        glassesMat.color.setHex(isConvex ? 0xfef3c7 : 0xdbeafe);
        glassesRimMat.color.setHex(isConvex ? 0xf59e0b : 0x38bdf8);
        lastGlassesSig = sig;
      }
    }

    // Update centered primary image S' (F-LED array or candle flame, exact scale m = -v/u)
    const showPrimaryGhost =
      res.primaryImageXCm !== null && res.primaryMagnification !== null && Math.abs(res.primaryImageXCm) <= 68;
    if (showPrimaryGhost) {
      const m = res.primaryMagnification!;
      primaryImageGroup.visible = true;
      primaryImageGroup.position.set(res.primaryImageXCm!, 0, 0);
      const halfH = OBJ_HALF_HEIGHT_CM * Math.abs(m);
      const sign = Math.sign(m) || 1;
      primaryImgF.group.visible = !isCandle;
      primaryImgCandle.group.visible = isCandle;
      primaryImgCandleWrap.visible = isCandle;
      const isTruePrimaryVirtual = res.primaryImageType === 'virtual';
      const isPrimaryTranslucent = isTruePrimaryVirtual || (useGlasses && res.primaryImageXCm! > xG);
      if (isCandle) {
        const cScale = halfH / OBJ_HALF_HEIGHT_CM;
        primaryImgCandleWrap.scale.set(cScale, sign * cScale, cScale);
        primaryImgCandle.setOpacity(isPrimaryTranslucent ? 0.44 : 0.96);
      } else {
        const sMag = halfH / F_LED_HALF_HEIGHT_CM;
        primaryImgF.group.scale.set(sign * sMag, sign * sMag, 1);
        primaryImgF.mat.color.setHex(F_LED_EMIT_HEX);
        primaryImgF.setOpacity(isPrimaryTranslucent ? 0.45 : 1.0);
      }
      lastPrimaryIsVirtual = isPrimaryTranslucent;
      lastPrimaryIsCandle = isCandle;
      lastPortalState = {
        isVirtual: isTruePrimaryVirtual,
        primaryImageXCm: res.primaryImageXCm,
        objectDistanceCm: u,
        lensRadiusCm: LENS_RADIUS_CM,
        visible: true,
        effectiveGlassesEnabled: useGlasses,
        effectiveGlassesXCm: xG,
      };
    } else {
      primaryImageGroup.visible = false;
      lastPrimaryIsVirtual = false;
      lastPrimaryIsCandle = isCandle;
      lastPortalState = {
        isVirtual: false,
        primaryImageXCm: null,
        objectDistanceCm: u,
        lensRadiusCm: LENS_RADIUS_CM,
        visible: false,
        effectiveGlassesEnabled: useGlasses,
        effectiveGlassesXCm: xG,
      };
    }

    // Update labels (stagger glasses label vertically when close to primary image S' to avoid overlap)
    labelsGroup.visible = showLabels;
    if (showLabels) {
      const gX = xG;
      const nearPrimary =
        primaryImageGroup.visible && res.primaryImageXCm !== null && Math.abs(res.primaryImageXCm - gX) < 5.5;
      // Place glasses label above the lens when near primary image S' so it never intrudes into the bench rail (RAIL_Y_CM = -7.6).
      const glassesLblY = nearPrimary ? EYE_VIS_R + 2.6 : -EYE_VIS_R - 1.6;
      lblConcaveGlasses.visible = useGlasses && glassesFocalCm < 0;
      lblConcaveGlasses.position.set(gX, glassesLblY, 0);
      lblConvexGlasses.visible = useGlasses && glassesFocalCm > 0;
      lblConvexGlasses.position.set(gX, glassesLblY, 0);
      if (primaryImageGroup.visible && res.primaryImageXCm !== null) {
        const isPrimaryVirt = res.primaryImageType === 'virtual';
        lblPrimaryImg.visible = !isPrimaryVirt;
        lblPrimaryVirtualImg.visible = isPrimaryVirt;
        lblPrimaryImg.position.set(res.primaryImageXCm, -4.4, 0);
        lblPrimaryVirtualImg.position.set(res.primaryImageXCm, -4.4, 0);
      } else {
        lblPrimaryImg.visible = false;
        lblPrimaryVirtualImg.visible = false;
      }
    }

    clearRays();

    // =========================================================================
    // STRICT FORWARD RAY TRACING FROM FIXED OBJECT POINT A(-u, +OBJ_HALF_HEIGHT_CM)
    // All rays left of the eye depend ONLY on (u, f) — dragging the eye NEVER moves them!
    // =========================================================================
    const y0 = OBJ_HALF_HEIGHT_CM;
    const pObj = new Vector3(-u, y0, 0);
    const P_g = useGlasses && Math.abs(glassesFocalCm) > 1e-3 ? 1 / glassesFocalCm : 0;

    // =========================================================================
    // TRUE SINGLE-SOURCE INTERNAL EYE OPTICS (driven directly by res.eyeResult
    // from humanEyeEngine.ts with exact n' = 1.336 vitreous refractive index &
    // real accommodation range [EYE_F_MIN_CM, EYE_F_MAX_CM]):
    //   - Guarantees 100% agreement between 3D rays/secondary image S'' and HUD
    //     diagnosis across ALL zones (real/virtual/behind-retina/in-front-of-retina).
    // =========================================================================
    const isBlindAtReal = res.zone === 'at-real-image-blind';
    const vEyePhys = res.eyeResult.vitreousImageDistCm;
    const hasRealFocus = !isBlindAtReal && vEyePhys !== null && Number.isFinite(vEyePhys) && vEyePhys > 1e-4;
    const hasVirtualFocus = !isBlindAtReal && vEyePhys !== null && Number.isFinite(vEyePhys) && vEyePhys < -1e-4;

    // Exact chief ray slope entering eye pupil center (eyeX, 0) from primary image S' (or parallel if u=f)
    const mChiefAfterG = computeChiefRaySlopeAfterGlasses({
      objectTipYCm: y0,
      lensFocalLengthCm: f,
      primaryImageXCm: res.primaryImageXCm,
      primaryMagnification: res.primaryMagnification,
      eyeXCm: eyeX,
      glassesPowerInvCm: P_g,
      vitreousImageDistCm: vEyePhys,
      glassesToHCm: dGH,
    });

    // Internal chief ray slope in vitreous (Snell paraxial angle reduction 1/n'), mapped into visual eyeball scale
    const mChiefInside = mChiefAfterG / EYE_N_VITREOUS;
    const visFocus = computeEyeVisualFocus({
      isBlindAtReal,
      retinaDistCm: res.eyeResult.retinaDistCm,
      vitreousImageDistCm: vEyePhys,
      effectiveEyeFocalLengthCm: res.effectiveEyeFocalLengthCm,
      primaryImageXCm: res.primaryImageXCm,
      eyeXCm: eyeX,
      glassesPowerInvCm: P_g,
      mChiefAfterG,
      glassesToHCm: dGH,
    });
    const { focusVisX, focusVisY, secondaryHalfHeight, secondarySign, showSecondaryReal, showSecondaryVirtual } =
      visFocus;
    const isOnRetina =
      showSecondaryReal &&
      Number.isFinite(focusVisX) &&
      Math.abs(focusVisX - EYE_RETINA_VIS_X) <= 0.18;
    if (prevOnRetina === false && isOnRetina) {
      triggerSnapPulse(eyeX + EYE_RETINA_VIS_X - 0.12, focusVisY, 0x38bdf8);
    }
    prevOnRetina = isOnRetina;

    // Helper: intersect an internal vitreous ray starting at (x0, y0) with slope `slope`
    // against the spherical inner retina wall centered at (eyeX + EYE_VIS_R, 0) of radius (EYE_VIS_R - 0.08).
    // Guarantees rays NEVER bend at focus and NEVER poke through the curved eyeball sclera!
    const intersectRetinaWall = (x0: number, y0: number, slope: number): Vector3 => {
      const cx = eyeX + EYE_VIS_R;
      const R = EYE_VIS_R - 0.08;
      // Parameterize ray: x = x0 + t, y = y0 + slope * t (t > 0)
      const dx = x0 - cx;
      const a = 1 + slope * slope;
      const b = 2 * (dx + y0 * slope);
      const c = dx * dx + y0 * y0 - R * R;
      const disc = b * b - 4 * a * c;
      if (disc < 0) {
        return new Vector3(eyeX + EYE_VIS_LEN - 0.1, Math.max(-R, Math.min(R, y0)), 0);
      }
      const t = (-b + Math.sqrt(disc)) / (2 * a);
      const tSafe = Math.max(0.1, t);
      return new Vector3(x0 + tSafe, y0 + slope * tSafe, 0);
    };

    // Helper: clip an unentered background ray starting at (x0, y0Seg) with slope mSeg against the opaque
    // iris ring (x = eyeX) and outer sclera shell so unentered rays NEVER pass through the eyeball!
    const findOuterEyeballHit = (x0: number, y0Seg: number, mSeg: number): Vector3 | null => {
      const dxIris = eyeX - x0;
      const yAtIris = y0Seg + mSeg * dxIris;
      if (dxIris > 0.05 && Math.abs(yAtIris) <= EYE_IRIS_BLOCK_R) {
        return new Vector3(eyeX, yAtIris, 0);
      }
      const cx = eyeX + EYE_VIS_R;
      const rOut = EYE_VIS_R + 0.24;
      const dx0 = x0 - cx;
      const a = 1 + mSeg * mSeg;
      const b = 2 * (dx0 + y0Seg * mSeg);
      const c = dx0 * dx0 + y0Seg * y0Seg - rOut * rOut;
      const disc = b * b - 4 * a * c;
      if (disc < 0) return null;
      const sqrtDisc = Math.sqrt(disc);
      const tHit = (-b - sqrtDisc) / (2 * a);
      if (tHit > 0.05) {
        return new Vector3(x0 + tHit, y0Seg + mSeg * tHit, 0);
      }
      return null;
    };

    // 1. Analytically solve the exact continuous lens-aperture interval [yL_lo, yL_hi] that enters the pupil,
    //    so we can (a) skip background rays that overlap the colored pupil bundle and
    //    (b) render a smooth, flicker-free 3-ray bundle (lower edge, pupil center, upper edge) + subtle beam ribbon!
    const MAIN_APERTURE_R = 3.5;
    const intersectLinearBound = (
      lo: number,
      hi: number,
      a: number,
      b: number,
      boundR: number,
    ): [number, number] => {
      if (Math.abs(a) < 1e-9) {
        return Math.abs(b) <= boundR ? [lo, hi] : [1, -1];
      }
      const r1 = (-boundR - b) / a;
      const r2 = (boundR - b) / a;
      return [Math.max(lo, Math.min(r1, r2)), Math.min(hi, Math.max(r1, r2))];
    };

    const A1 = 1 / u - 1 / f;
    const B1 = -y0 / u;
    let yLo = -MAIN_APERTURE_R;
    let yHi = MAIN_APERTURE_R;

    if (useGlasses) {
      const aG = 1 + A1 * xG;
      const bG = B1 * xG;
      [yLo, yHi] = intersectLinearBound(yLo, yHi, aG, bG, 1.72);
    }

    const evalYAtEye = (yL: number): number => {
      const m1 = A1 * yL + B1;
      if (!useGlasses) return yL + m1 * eyeX;
      const yAtG = yL + m1 * xG;
      const mAfterG = m1 - yAtG * P_g;
      return yAtG + dGH * mAfterG;
    };
    const bEye = evalYAtEye(0);
    const aEye = evalYAtEye(1) - bEye;
    [yLo, yHi] = intersectLinearBound(yLo, yHi, aEye, bEye, EYE_PUPIL_VIS_R);

    const hasEnteredInterval = yHi >= yLo - 1e-4;
    const safeLo = hasEnteredInterval ? Math.max(-MAIN_APERTURE_R, Math.min(MAIN_APERTURE_R, yLo)) : 0;
    const safeHi = hasEnteredInterval ? Math.max(safeLo, Math.min(MAIN_APERTURE_R, yHi)) : 0;

    // 2. Render the FIXED 9-ray slate background fan (never jumps when dragging the eye!),
    //    skipping rays that overlap the active colored pupil bundle to prevent visual clutter.
    const xRightEdge = Math.max(52, eyeX + 8);
    const UNENTERED_RAY_HEX = 0x94a3b8;
    const railClipY = RAIL_Y_CM + 0.35;
    for (const yL of FIXED_LENS_RAY_YS) {
      if (hasEnteredInterval && yL >= safeLo - 0.16 && yL <= safeHi + 0.16) {
        continue;
      }
      const pLens = new Vector3(0, yL, 0);
      const m1 = (yL - y0) / u - yL / f;
      const yAtG = yL + m1 * xG;
      const hitsGlasses = useGlasses && Math.abs(yAtG) <= 1.72;
      const mAfterG = hitsGlasses ? m1 - yAtG * P_g : m1;

      addTube(pObj, pLens, UNENTERED_RAY_HEX, 0.044, 0.52);
      const startX = hitsGlasses ? xG : 0;
      const startY = hitsGlasses ? yAtG : yL;
      const pSegStart = hitsGlasses ? new Vector3(xG, yAtG, 0) : pLens;
      const segSlope = hitsGlasses ? mAfterG : m1;
      if (hitsGlasses) {
        addTube(pLens, pSegStart, UNENTERED_RAY_HEX, 0.044, 0.52);
      }
      const eyeballHit = findOuterEyeballHit(startX, startY, segSlope);
      const missedGlasses = useGlasses && !hitsGlasses;
      const tailRadius = missedGlasses ? 0.018 : 0.028;
      const tailOpacity = missedGlasses ? 0.14 : 0.36;
      if (eyeballHit) {
        addTube(pSegStart, eyeballHit, UNENTERED_RAY_HEX, tailRadius, tailOpacity);
        continue;
      }
      const yEnd = startY + segSlope * (xRightEdge - startX);
      if (yEnd <= 14 && yEnd >= railClipY) {
        addTube(pSegStart, new Vector3(xRightEdge, yEnd, 0), UNENTERED_RAY_HEX, tailRadius, tailOpacity);
      } else if (Math.abs(segSlope) > 1e-6) {
        const yClip = yEnd > 14 ? 14 : railClipY;
        const xClip = startX + (yClip - startY) / segSlope;
        if (xClip > startX + 0.05) {
          addTube(pSegStart, new Vector3(xClip, yClip, 0), UNENTERED_RAY_HEX, tailRadius, tailOpacity);
        }
      }
    }

    let bundleObjY = y0;
    let bundleB1 = B1;
    let bundleFocusY = focusVisY;
    const enteredRays: Array<{ yL: number; isCenter: boolean; colorHex: number; innerHex: number }> = [];
    const populateEnteredRays = (lo: number, hi: number, aE: number, bE: number, evalY: (yL: number) => number) => {
      let yCenter = 0.5 * (lo + hi);
      if (Math.abs(aE) > 1e-9) {
        const yZero = -bE / aE;
        if (yZero >= lo && yZero <= hi) yCenter = yZero;
      }
      if (hi - lo >= 0.06) {
        const [yBot, yTop] = evalY(lo) <= evalY(hi) ? [lo, hi] : [hi, lo];
        enteredRays.push(
          { yL: yBot, isCenter: false, colorHex: 0xff4d8d, innerHex: 0xff77aa },
          { yL: yCenter, isCenter: true, colorHex: 0x00f0ff, innerHex: 0x4df4ff },
          { yL: yTop, isCenter: false, colorHex: 0xffdf20, innerHex: 0xffe84d },
        );
      } else {
        enteredRays.push({ yL: yCenter, isCenter: true, colorHex: 0x00f0ff, innerHex: 0x4df4ff });
      }
    };
    if (hasEnteredInterval) {
      populateEnteredRays(safeLo, safeHi, aEye, bEye, evalYAtEye);
    } else {
      // Fallback when off-axis tip A(+0.9) is vignetted by glasses rim: trace on-axis center bundle (-u, 0)
      let [axLo, axHi] = useGlasses
        ? intersectLinearBound(-MAIN_APERTURE_R, MAIN_APERTURE_R, 1 + A1 * xG, 0, 1.72)
        : [-MAIN_APERTURE_R, MAIN_APERTURE_R];
      const evalAxAtEye = (yL: number): number => {
        const m1 = A1 * yL;
        if (!useGlasses) return yL + m1 * eyeX;
        const yAtG = yL + m1 * xG;
        return yAtG + dGH * (m1 - yAtG * P_g);
      };
      const aAxEye = evalAxAtEye(1);
      [axLo, axHi] = intersectLinearBound(axLo, axHi, aAxEye, 0, EYE_PUPIL_VIS_R);
      if (axHi >= axLo - 1e-4) {
        const clampedLo = Math.max(-MAIN_APERTURE_R, Math.min(MAIN_APERTURE_R, axLo));
        bundleObjY = 0; bundleB1 = 0; bundleFocusY = 0;
        populateEnteredRays(clampedLo, Math.max(clampedLo, Math.min(MAIN_APERTURE_R, axHi)), aAxEye, 0, evalAxAtEye);
      }
    }
    const pBundleObj = new Vector3(-u, bundleObjY, 0);

    // Subtle translucent ribbon filling the continuous pupil-accepted beam envelope (splits cleanly at real focus crossings)
    const addBeamRibbonSegment = (
      a1: Vector3,
      a2: Vector3,
      b1: Vector3,
      b2: Vector3,
      opacity = 0.11,
      hex = 0x38bdf8,
    ) => {
      const z = -0.025;
      const d1 = a1.y - a2.y;
      const d2 = b1.y - b2.y;
      const verts: number[] = [];
      const pushTri = (p1: Vector3, p2: Vector3, p3: Vector3) => {
        verts.push(p1.x, p1.y, z, p2.x, p2.y, z, p3.x, p3.y, z);
      };
      if (d1 * d2 < -1e-6) {
        // Boundaries cross inside segment (e.g. at real primary image S' or intraocular focus): split into two clean triangles
        const tCross = Math.abs(d1) / (Math.abs(d1) + Math.abs(d2));
        const pCross = new Vector3(
          a1.x + tCross * (b1.x - a1.x),
          a1.y + tCross * (b1.y - a1.y),
          z,
        );
        pushTri(a1, a2, pCross);
        pushTri(pCross, b2, b1);
      } else {
        pushTri(a1, a2, b2);
        pushTri(a1, b2, b1);
      }
      const geo = new BufferGeometry();
      geo.setAttribute('position', new Float32BufferAttribute(verts, 3));
      const mat = new MeshBasicMaterial({
        color: hex,
        transparent: true,
        opacity,
        depthWrite: false,
        side: DoubleSide,
        toneMapped: false,
      });
      const mesh = new Mesh(geo, mat);
      mesh.renderOrder = 3;
      raysGroup.add(mesh);
    };

    let enteredCount = 0;
    const enteredDashOrigins: Vector3[] = [];
    const enteredVirtualLensOrigins: Vector3[] = [];
    const outerPaths: Array<{
      pLens: Vector3;
      pGlass: Vector3;
      pEyeIn: Vector3;
      pRetina: Vector3;
      pInsideFocus: Vector3 | null;
    }> = [];
    const arrowCandidates: Array<{
      isCenter: boolean;
      pObj: Vector3;
      pLens: Vector3;
      pMid: Vector3;
      pEyeIn: Vector3;
      pInsideEnd: Vector3;
      colorHex: number;
      innerHex: number;
    }> = [];
    for (const { yL, isCenter: isCenterRay, colorHex: rayHex, innerHex } of enteredRays) {
      const pLens = new Vector3(0, yL, 0);
      const m1 = A1 * yL + bundleB1;
      const yAtG = yL + m1 * xG;
      const hitsGlasses = useGlasses;
      const mAfterG = hitsGlasses ? m1 - yAtG * P_g : m1;
      const yAtEye = hitsGlasses ? yAtG + dGH * mAfterG : yL + m1 * eyeX;
      enteredCount += 1;
      const pGlass = new Vector3(xG, yAtG, 0);
      const pEyeIn = new Vector3(eyeX, yAtEye, 0);
      // Visual hierarchy: prominent cyan chief ray + legible magenta/gold pupil-boundary rays (classroom back-row)
      const outerR = isCenterRay ? 0.074 : 0.054;
      const outerOp = isCenterRay ? 0.99 : 0.92;
      const innerR = isCenterRay ? 0.068 : 0.050;
      const innerOp = isCenterRay ? 0.99 : 0.94;
      addTube(pBundleObj, pLens, rayHex, outerR, outerOp);

      if (hitsGlasses) {
        addTube(pLens, pGlass, rayHex, outerR, outerOp);
        addTube(pGlass, pEyeIn, innerHex, outerR, outerOp);
      } else {
        addTube(pLens, pEyeIn, rayHex, outerR, outerOp);
      }

      // Record outer-boundary origins for clean dashed extensions toward primary image S':
      //   - real S' behind the intercepting element (eye if bare-eye, glasses if wearing glasses)
      //   - virtual S' (u < f): backward dashed extension from main lens pLens to S'
      if (!isCenterRay) {
        enteredDashOrigins.push(hitsGlasses ? pGlass : pEyeIn);
        enteredVirtualLensOrigins.push(pLens);
      }

      // Inside eyeball: exact straight ray driven by the physical conjugate focus (focusVisX, bundleFocusY)
      // from humanEyeEngine.ts so 3D convergence/divergence matches HUD diagnosis 100%!
      const isDegenerateFocus = vEyePhys !== null && Math.abs(vEyePhys) < 1e-2;
      let mInside: number;
      if (isBlindAtReal || isDegenerateFocus) {
        mInside = mAfterG / EYE_N_VITREOUS;
      } else if ((hasRealFocus || hasVirtualFocus) && Math.abs(focusVisX) >= 1e-2) {
        mInside = (bundleFocusY - yAtEye) / focusVisX;
      } else {
        mInside = bundleObjY === 0 ? 0 : mChiefInside;
      }
      const pRetina = intersectRetinaWall(eyeX, yAtEye, mInside);
      let pInsideFocus: Vector3 | null = null;
      if (isBlindAtReal || isDegenerateFocus) {
        addTube(pEyeIn, pRetina, innerHex, innerR * 0.92, innerOp * 0.92);
      } else if (hasRealFocus && focusVisX < pRetina.x - eyeX - 0.08) {
        // Focuses strictly IN FRONT of retina wall (and strictly IN FRONT of S' when u_eye < 0!),
        // then continues in an EXACT straight line to the spherical retina wall!
        const pFocus = new Vector3(eyeX + focusVisX, yAtEye + mInside * focusVisX, 0);
        pInsideFocus = pFocus;
        addTube(pEyeIn, pFocus, innerHex, innerR, innerOp);
        addTube(pFocus, pRetina, innerHex, innerR * 0.85, innerOp * 0.88);
      } else if (showSecondaryReal && focusVisX > pRetina.x - eyeX + 0.12) {
        // Solid straight line to retina, magenta dashed continuation strictly to S'' tip
        const pFocus = new Vector3(eyeX + focusVisX, yAtEye + mInside * focusVisX, 0);
        addTube(pEyeIn, pRetina, innerHex, innerR, innerOp);
        addDashed(pRetina, pFocus, SECONDARY_MARKER_HEX, 0.85);
      } else if (showSecondaryVirtual) {
        // Diverging inside eyeball (0 < u_eye < f_eye): solid ray to retina + magenta dashed backward extension strictly to virtual S'' tip
        const pVirtualFocus = new Vector3(eyeX + focusVisX, yAtEye + mInside * focusVisX, 0);
        addTube(pEyeIn, pRetina, innerHex, innerR, innerOp);
        addDashed(pEyeIn, pVirtualFocus, SECONDARY_MARKER_HEX, 0.8);
      } else {
        addTube(pEyeIn, pRetina, innerHex, innerR, innerOp);
      }

      if (!isCenterRay) {
        outerPaths.push({ pLens, pGlass, pEyeIn, pRetina, pInsideFocus });
      }

      arrowCandidates.push({
        isCenter: isCenterRay,
        pObj: pBundleObj,
        pLens,
        pMid: hitsGlasses ? pGlass : pEyeIn,
        pEyeIn,
        pInsideEnd: pRetina,
        colorHex: rayHex,
        innerHex,
      });
    }

    if (outerPaths.length === 2) {
      const [bBot, bTop] = outerPaths as [
        (typeof outerPaths)[number],
        (typeof outerPaths)[number],
      ];
      addBeamRibbonSegment(pBundleObj, pBundleObj, bBot.pLens, bTop.pLens, 0.10, 0x38bdf8);
      if (useGlasses) {
        addBeamRibbonSegment(bBot.pLens, bTop.pLens, bBot.pGlass, bTop.pGlass, 0.11, 0x38bdf8);
        addBeamRibbonSegment(bBot.pGlass, bTop.pGlass, bBot.pEyeIn, bTop.pEyeIn, 0.12, 0x38bdf8);
      } else {
        addBeamRibbonSegment(bBot.pLens, bTop.pLens, bBot.pEyeIn, bTop.pEyeIn, 0.11, 0x38bdf8);
      }
      if (bBot.pInsideFocus && bTop.pInsideFocus) {
        addBeamRibbonSegment(bBot.pEyeIn, bTop.pEyeIn, bBot.pInsideFocus, bTop.pInsideFocus, 0.13, 0x7dd3fc);
        addBeamRibbonSegment(bBot.pInsideFocus, bTop.pInsideFocus, bBot.pRetina, bTop.pRetina, 0.09, 0x7dd3fc);
      } else {
        addBeamRibbonSegment(bBot.pEyeIn, bTop.pEyeIn, bBot.pRetina, bTop.pRetina, 0.12, 0x7dd3fc);
      }
    }

    // Place directional arrowheads ONLY on the chief ray, nudging away from F / 2F markers so cones never overlap icons
    if (arrowCandidates.length > 0) {
      const chief = arrowCandidates.find((c) => c.isCenter) ?? arrowCandidates[0]!;
      const beaconXs = [-2 * f, -f, f, 2 * f];
      const pickClearT = (xStart: number, xEnd: number, candidates: readonly number[]): number => {
        const dx = xEnd - xStart;
        if (Math.abs(dx) < 1e-3) return candidates[0]!;
        let bestT = candidates[0]!;
        let bestMinDist = -1;
        for (const t of candidates) {
          const xAt = xStart + t * dx;
          let minDist = Infinity;
          for (const bx of beaconXs) {
            minDist = Math.min(minDist, Math.abs(xAt - bx));
          }
          if (minDist >= 1.8) return t;
          if (minDist > bestMinDist) {
            bestMinDist = minDist;
            bestT = t;
          }
        }
        return bestT;
      };
      const tPre = pickClearT(chief.pObj.x, chief.pLens.x, [0.52, 0.38, 0.66, 0.28, 0.76]);
      const tMid = pickClearT(chief.pLens.x, chief.pMid.x, [0.46, 0.32, 0.62, 0.24, 0.74]);
      rayBatch.addArrowCone(chief.pObj, chief.pLens, chief.colorHex, { t: tPre, radius: 0.20, length: 0.56 });
      rayBatch.addArrowCone(chief.pLens, chief.pMid, chief.colorHex, { t: tMid, radius: 0.20, length: 0.56 });
      rayBatch.addArrowCone(chief.pEyeIn, chief.pInsideEnd, chief.innerHex, { t: 0.52, radius: 0.15, length: 0.42 });
    }

    // Draw ONLY the top and bottom outer boundary dashed extensions toward primary image S' (clutter-free!):
    //   1. Real primary image S' acting as virtual object behind eye (bare-eye) or behind glasses (glasses intercept before S')
    //   2. Virtual primary image S' (u < f) to the left of main convex lens
    if (res.primaryImageXCm !== null && res.primaryMagnification !== null && Math.abs(res.primaryImageXCm) <= 68) {
      const targetS = new Vector3(res.primaryImageXCm, bundleObjY * res.primaryMagnification, 0);
      const interceptX = useGlasses ? xG : eyeX;
      if (res.primaryImageType === 'real' && enteredDashOrigins.length > 0 && interceptX < res.primaryImageXCm - 0.5) {
        addDashed(enteredDashOrigins[0]!, targetS, 0x22d3ee, 0.78);
        if (enteredDashOrigins.length > 1) {
          addDashed(enteredDashOrigins[enteredDashOrigins.length - 1]!, targetS, 0x22d3ee, 0.78);
        }
      } else if (res.primaryImageType === 'virtual' && enteredVirtualLensOrigins.length > 0) {
        addDashed(enteredVirtualLensOrigins[0]!, targetS, 0x22d3ee, 0.72);
        if (enteredVirtualLensOrigins.length > 1) {
          addDashed(enteredVirtualLensOrigins[enteredVirtualLensOrigins.length - 1]!, targetS, 0x22d3ee, 0.72);
        }
      }
    }

    // Keep single luminous origin point A(-u, +OBJ_HALF_HEIGHT_CM) even when vignetted.
    void enteredCount;

    // Dim the secondary image slightly when the object tip falls outside the main lens field-stop vignetting cone.
    const tipVignetted =
      res.visiblePrimaryImageHalfHeightCm !== null &&
      res.primaryMagnification !== null &&
      Math.abs(y0 * res.primaryMagnification) > res.visiblePrimaryImageHalfHeightCm + 0.05;
    const realVisOpacity = tipVignetted ? 0.68 : 1.0;

    // Update single secondary image S'' (solid opaque for real image, translucent/faded only for virtual image).
    // Half-height strictly equals |focusVisY| so the F/flame tip coincides with the exact ray intersection!
    if (isBlindAtReal) {
      secondaryImageF.group.visible = false;
      secondaryImgCandleWrap.visible = false;
    } else if (showSecondaryReal) {
      const exactHalfH = Math.max(0.05, secondaryHalfHeight);
      const secX = focusVisX;
      secondaryImageF.group.visible = !isCandle;
      secondaryImgCandleWrap.visible = isCandle;
      if (isCandle) {
        const cScale = exactHalfH / OBJ_HALF_HEIGHT_CM;
        secondaryImgCandleWrap.position.set(secX, 0, 0);
        secondaryImgCandleWrap.scale.set(cScale, secondarySign * cScale, cScale);
        secondaryImgCandle.setOpacity(0.96 * realVisOpacity);
      } else {
        const focusScale = exactHalfH / F_LED_HALF_HEIGHT_CM;
        secondaryImageF.group.position.set(secX, 0, 0);
        secondaryImageF.group.scale.set(secondarySign * focusScale, secondarySign * focusScale, 1.0);
        secondaryImageF.mat.color.setHex(F_LED_EMIT_HEX);
        secondaryImageF.setOpacity(realVisOpacity);
      }
    } else if (showSecondaryVirtual) {
      const exactHalfH = Math.max(0.05, secondaryHalfHeight);
      secondaryImageF.group.visible = !isCandle;
      secondaryImgCandleWrap.visible = isCandle;
      if (isCandle) {
        const cScale = exactHalfH / OBJ_HALF_HEIGHT_CM;
        secondaryImgCandleWrap.position.set(focusVisX, 0, 0);
        secondaryImgCandleWrap.scale.set(cScale, secondarySign * cScale, cScale);
        secondaryImgCandle.setOpacity(0.44);
      } else {
        const focusScale = exactHalfH / F_LED_HALF_HEIGHT_CM;
        secondaryImageF.group.position.set(focusVisX, 0, 0);
        secondaryImageF.group.scale.set(secondarySign * focusScale, secondarySign * focusScale, 1.0);
        secondaryImageF.mat.color.setHex(F_LED_EMIT_HEX);
        secondaryImageF.setOpacity(0.45);
      }
    } else {
      secondaryImageF.group.visible = false;
      secondaryImgCandleWrap.visible = false;
    }

    // Keep "人眼（二次成像）" label anchored to the secondary image S'' world position (eyeX + focusVisX),
    // rather than the fixed eyeball center.
    if (showLabels) {
      const worldSecX = eyeX + focusVisX;
      if (!isBlindAtReal && (showSecondaryReal || showSecondaryVirtual) && Math.abs(worldSecX) <= 68) {
        const insideEyeX = focusVisX >= -1.2 && focusVisX <= EYE_VIS_LEN + 1.2;
        const baseImgTopY = insideEyeX ? EYE_VIS_R + 2.3 : Math.max(EYE_VIS_R + 2.3, secondaryHalfHeight + 1.8);
        const nearMainLens = Math.abs(worldSecX) < 5.0;
        lblEye.visible = true;
        lblEye.position.set(worldSecX, nearMainLens ? Math.max(baseImgTopY, 8.2) : baseImgTopY, 0);
      } else {
        lblEye.visible = false;
      }
    }

    // Slightly thicken crystalline lens with accommodation
    const thickFactor = 1.0 + (EYE_F_MAX_CM - res.effectiveEyeFocalLengthCm) * 1.4;
    crystalLens.scale.set(thickFactor, 1, 1);

    return res;
  };

  const dispose = () => {
    // Detach shared GLB barrel clone before traversal so rig.dispose() never disposes geometry/materials
    // owned by opticalBenchBuilder's shared `precisionGlbParts`.
    precisionLensMountGroup.clear();
    rayBatch.dispose();
    const disposedTextures = new Set<Texture>();
    const disposedMats = new Set<Material>();
    for (const rootObj of [group, focalUnderlayGroup]) {
      rootObj.traverse((obj) => {
        if (obj instanceof InstancedMesh) {
          obj.dispose();
        }
        const m = obj as Mesh;
        // Never dispose shared Three.js Sprite singleton _geometry
        if (!(obj instanceof Sprite) && m.geometry) {
          m.geometry.dispose();
        }
        const rawMat = m.material;
        const mats = Array.isArray(rawMat) ? rawMat : rawMat ? [rawMat] : [];
        for (const mat of mats) {
          if (disposedMats.has(mat)) continue;
          disposedMats.add(mat);
          const rec = mat as unknown as Record<string, unknown>;
          for (const slot of TEXTURE_SLOTS) {
            const tex = rec[slot];
            if (tex && typeof (tex as Texture).dispose === 'function' && !disposedTextures.has(tex as Texture)) {
              disposedTextures.add(tex as Texture);
              (tex as Texture).dispose();
            }
          }
          mat.dispose();
        }
      });
    }
  };

  return {
    group,
    focalUnderlayGroup,
    eyeDragHitbox,
    objectDragHitbox,
    glassesDragHitbox,
    lensDragHitbox,
    focalBeacons,
    mainLensMesh,
    primaryImageGroup,
    refractionExcludeObjects: [
      axisLine,
      raysGroup,
      labelsGroup,
      primaryImageGroup,
      mainLensGroundEdge,
      lensDragHitbox,
      fLeftMarker.group,
      fRightMarker.group,
      twoFLeftMarker.group,
      twoFRightMarker.group,
    ],
    getPortalState: () => lastPortalState,
    setPortalStyle,
    attachPrecisionLensMount,
    setQualityTier,
    setCandlePhase: (timeSec: number, swayStrength = 1.0) => {
      const breath = liveCandleFlame.setPhase(timeSec, swayStrength);
      primaryImgCandle.setPhase(timeSec, swayStrength);
      secondaryImgCandle.setPhase(timeSec, swayStrength);
      syncParaffinWaxMaterial(candleLamp.userData.pvlWaxMat as MeshPhysicalMaterial | undefined, breath);
    },
    setCandleDragTilt: (tiltXCm: number) => {
      liveCandleFlame.setDragTilt(tiltXCm);
      // Thin-lens longitudinal magnification dx'/dx = -m^2 < 0 flips axial drag lean on the primary image
      primaryImgCandle.setDragTilt(-tiltXCm * 0.85);
      secondaryImgCandle.setDragTilt(tiltXCm * 0.75);
    },
    triggerSnapPulse,
    stepSnapPulse,
    update,
    dispose,
  };
}
