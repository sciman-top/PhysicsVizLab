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
  BoxGeometry,
  CylinderGeometry,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  SphereGeometry,
  Sprite,
  TorusGeometry,
  Vector3,
  type Material,
  type Texture,
} from 'three';
import {
  EYE_EMMETROPIA_RETINA_CM,
  EYE_F_MAX_CM,
  EYE_GLASSES_TO_H_CM,
  EYE_N_VITREOUS,
  evaluateEyeViewingConvexLens,
  type EyeViewingLensResult,
} from '../../domain/optics/humanEyeEngine';
import { createAnatomicalEyeballParts } from './humanEyeRig';
import {
  buildBiconcaveLensGeometry,
  buildBiconvexGlassGeometry,
  buildBiconvexGlassesGeometry,
  createCompactBenchRail,
  createCompactCandleAssembly,
  createCompactSaddleMount,
  createCandleFlameMeshGroup,
  createFLedImageArray,
  createFLedLampAssembly,
  createLensBarrelMaterial,
  createOpticalAxisLine,
  createOpticalGlassMaterial,
  createOpticsLabelSprite,
  createRayBatchBuilder,
  createSharedFocalMarker,
} from './sharedOpticsPrimitives';

/** Fixed centered F-LED half-height (total height 1.8 cm, spanning y in [-0.9, +0.9] cm). */
const OBJ_HALF_HEIGHT_CM = 0.9;
const F_LED_HALF_HEIGHT_CM = 1.575;
const LENS_RADIUS_CM = 4.4;
const RAIL_Y_CM = -5.4;
const EYE_VIS_LEN = 6.2; // Visual eyeball length (scene units)
const EYE_VIS_R = 3.1; // Visual eyeball radius (scene units)
/** Inner spherical retina wall apex relative to eyeX: EYE_VIS_R + (EYE_VIS_R - 0.08) - 0.06 = 6.06. */
export const EYE_RETINA_VIS_X = EYE_VIS_LEN - 0.14;
/** Uniform scale applied to the anatomical cutaway eyeball, whose base model is 5.2 × real cm. */
const EYEBALL_SCALE = EYE_VIS_LEN / (EYE_EMMETROPIA_RETINA_CM * 5.2);
/** Pupil capture semi-aperture = inner radius of the scaled cutaway iris (RingGeometry(1.18, 2.95) in humanEyeRig):
 *  ≈ 0.62 scene units, i.e. the 0.25 cm pupil radius. Rays outside it hit the opaque iris and must not enter. */
const EYE_PUPIL_VIS_R = 1.18 * EYEBALL_SCALE;
/** Outer radius of the scaled iris ring plus a small rim tolerance (unentered rays stop here or on the sclera). */
const EYE_IRIS_BLOCK_R = 2.95 * EYEBALL_SCALE + 0.03;

export interface EyeVisualFocusResult {
  /** Signed axial coordinate of secondary image S'' relative to eyeX (scene units). */
  readonly focusVisX: number;
  /** Signed vertical coordinate of secondary image S'' tip (ray intersection point, scene units). */
  readonly focusVisY: number;
  /** Exact half-height of secondary image S'' so its tip coincides with (focusVisX, focusVisY). */
  readonly secondaryHalfHeight: number;
  /** Exact orientation sign (+1 upright, -1 inverted) of secondary image S''. */
  readonly secondarySign: 1 | -1;
  /** True when a real secondary focus exists inside the visible stage bounds. */
  readonly showSecondaryReal: boolean;
  /** True when a virtual secondary focus exists inside the visible stage bounds. */
  readonly showSecondaryVirtual: boolean;
}

/**
 * Pure geometric mapping from physical reduced-eye state (`humanEyeEngine`) into the
 * 3D visual eyeball frame (`EYE_RETINA_VIS_X`), enforcing two optical invariants:
 *   1. Converging-lens law: whenever the incident beam entering the pupil at `eyeX` is
 *      converging (`L2 > 0`, virtual object behind pupil), the eye lens MUST increase
 *      convergence (`0 < focusVisX < 1 / L2` and `focusVisX < EYE_RETINA_VIS_X`), never
 *      diverge it past the virtual object S'.
 *   2. Exact ray-image coincidence: `secondaryHalfHeight === |focusVisY|` with zero
 *      clamping mismatch, so all refracted rays / dashed extensions intersect strictly on
 *      the tip of secondary image S''.
 */
export function computeEyeVisualFocus(params: {
  readonly isBlindAtReal: boolean;
  readonly retinaDistCm: number;
  readonly vitreousImageDistCm: number | null;
  readonly effectiveEyeFocalLengthCm: number;
  readonly primaryImageXCm: number | null;
  readonly eyeXCm: number;
  readonly glassesPowerInvCm: number;
  readonly mChiefAfterG: number;
}): EyeVisualFocusResult {
  const {
    isBlindAtReal,
    retinaDistCm,
    vitreousImageDistCm,
    effectiveEyeFocalLengthCm,
    primaryImageXCm,
    eyeXCm,
    glassesPowerInvCm: P_g,
    mChiefAfterG,
  } = params;

  const retinaPhys = Math.max(1.5, retinaDistCm);
  const axialScale = EYE_RETINA_VIS_X / retinaPhys;
  const hasRealFocus =
    !isBlindAtReal && vitreousImageDistCm !== null && Number.isFinite(vitreousImageDistCm) && vitreousImageDistCm > 1e-4;
  const hasVirtualFocus =
    !isBlindAtReal && vitreousImageDistCm !== null && Number.isFinite(vitreousImageDistCm) && vitreousImageDistCm < -1e-4;

  // Incident vergence L2 entering the eye principal plane H at x = eyeX (L2 > 0 => converging beam).
  let L2: number;
  if (primaryImageXCm === null) {
    const denom = 1 - EYE_GLASSES_TO_H_CM * P_g;
    L2 = Math.abs(denom) > 1e-6 ? P_g / denom : 0;
  } else {
    const xG = eyeXCm - EYE_GLASSES_TO_H_CM;
    const d1 = xG - primaryImageXCm;
    if (Math.abs(d1) < 1e-4) {
      L2 = -1 / EYE_GLASSES_TO_H_CM;
    } else {
      const L1 = -1 / d1;
      const L1Prime = L1 + P_g;
      const denom = 1 - EYE_GLASSES_TO_H_CM * L1Prime;
      L2 = Math.abs(denom) > 1e-6 ? L1Prime / denom : 0;
    }
  }

  let focusVisX = Number.POSITIVE_INFINITY;
  if (hasRealFocus || hasVirtualFocus) {
    const rawFocusVisX = vitreousImageDistCm! * axialScale;
    if (hasRealFocus && L2 > 1e-6) {
      // Visual thin-lens equivalent focal length of the magnified eyeball: matches rawFocusVisX
      // continuously at L2 -> 0+ while strictly guaranteeing 0 < focusVisX < 1 / L2 for all L2 > 0.
      const fVis = EYE_RETINA_VIS_X * (effectiveEyeFocalLengthCm / EYE_F_MAX_CM);
      const dIn = 1 / L2;
      const convergingVisX = (fVis * dIn) / (fVis + dIn);
      focusVisX = Math.min(rawFocusVisX, convergingVisX);
    } else {
      focusVisX = rawFocusVisX;
    }
  }

  const mChiefInside = mChiefAfterG / EYE_N_VITREOUS;
  const focusVisY = hasRealFocus || hasVirtualFocus ? mChiefInside * focusVisX : 0;
  const secondaryHalfHeight = Math.abs(focusVisY);
  const secondarySign: 1 | -1 = focusVisY >= 0 ? 1 : -1;
  const showSecondaryReal = hasRealFocus && focusVisX <= 28 && secondaryHalfHeight <= 10.5;
  const showSecondaryVirtual =
    hasVirtualFocus && focusVisX >= -28 && focusVisX < -0.15 && secondaryHalfHeight <= 10.5;

  return {
    focusVisX,
    focusVisY,
    secondaryHalfHeight,
    secondarySign,
    showSecondaryReal,
    showSecondaryVirtual,
  };
}

const F_LED_EMIT_HEX = 0xff2228;
const PRIMARY_MARKER_HEX = 0x0088ff; // Vivid royal blue (strong AgX contrast vs purple-magenta)
const SECONDARY_MARKER_HEX = 0xd946ef; // Vivid magenta-violet (high separation from blue & red)

/** Fixed fan of ray hit heights on the main convex lens (strictly inside glass aperture [-3.5, +3.5] cm). */
const FIXED_LENS_RAY_YS = [-3.4, -2.55, -1.7, -0.85, 0, 0.85, 1.7, 2.55, 3.4] as const;

export interface EyeViewingLens3DRig {
  readonly group: Group;
  readonly eyeDragHitbox: Mesh;
  readonly focalBeacons: readonly Group[];
  update: (params: {
    enabled: boolean;
    sourceKind?: 'f-led' | 'candle';
    lensFocalLengthCm: number;
    objectDistanceCm: number;
    eyeXCm: number;
    glassesEnabled: boolean;
    glassesFocalCm: number;
    showLabels: boolean;
  }) => EyeViewingLensResult | null;
  dispose: () => void;
}

export function createEyeViewingLens3DRig(): EyeViewingLens3DRig {
  const group = new Group();
  group.visible = false;

  // 1. Shared optical axis & compact anodized single-rail (-26 .. +54 cm, matches Mode A/B bench look)
  const axisLine = createOpticalAxisLine(-26, 54);
  group.add(axisLine);

  const railBar = createCompactBenchRail(-26, 54, RAIL_Y_CM);
  group.add(railBar);

  // Shared F and 2F focal markers — 100% identical visual appearance to Mode A/B imaging experiment!
  const makeFocal = (kind: 'F' | '2F') => {
    const res = createSharedFocalMarker({
      kind,
      stemBottomY: RAIL_Y_CM,
      badgeY: RAIL_Y_CM - 1.55,
      badgeZ: 0.28,
      badgeSize: [2.8, 1.36],
      beaconScale: 0.92,
      alwaysOnTop: false,
    });
    res.group.add(res.axisBeacon);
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

  // 2. Main convex lens at x = 0 — reuses shared biconvex geometry, optical glass & anodized dark-titanium barrel
  const mainLensGroup = new Group();
  let lastMainLensF = 10;
  const mainLensMesh = new Mesh(
    buildBiconvexGlassGeometry(10, LENS_RADIUS_CM),
    createOpticalGlassMaterial({ transparentLite: true }),
  );
  const barrelMat = createLensBarrelMaterial();
  const mainLensRim = new Mesh(new TorusGeometry(LENS_RADIUS_CM + 0.12, 0.26, 18, 56), barrelMat);
  mainLensRim.rotation.y = Math.PI / 2;
  const mainLensBoss = new Mesh(new BoxGeometry(0.76, 0.72, 0.76), barrelMat);
  mainLensBoss.position.set(0, -LENS_RADIUS_CM - 0.35, 0);
  const mainLensSaddle = createCompactSaddleMount(0x0ea5e9, RAIL_Y_CM);
  const mainLensStem = new Mesh(
    new CylinderGeometry(0.16, 0.16, 0.85, 14),
    new MeshStandardMaterial({ color: 0xf1f5f9, metalness: 0.92, roughness: 0.12 }),
  );
  mainLensStem.position.set(0, RAIL_Y_CM + 0.95, 0);
  mainLensGroup.add(mainLensMesh, mainLensRim, mainLensBoss, mainLensStem, mainLensSaddle);
  group.add(mainLensGroup);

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
  });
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
    new MeshBasicMaterial({ color: 0xfef08a }),
  );
  objTip.position.set(0, OBJ_HALF_HEIGHT_CM, 0);
  objectGroup.add(fLedLamp, candleLamp, objSaddle, objStem, candleStem, objTip);
  group.add(objectGroup);

  // 4. Primary image S': matches source appearance (red F-LED 0xff2228 or natural candle flame)
  //    plus a cyan marker dot floating cleanly above the image for quick visual distinction.
  const primaryImageGroup = new Group();
  const primaryImgF = createFLedImageArray(F_LED_EMIT_HEX, 1.0);
  primaryImgF.group.rotation.y = Math.PI / 2;
  const primaryImgCandle = createCandleFlameMeshGroup({
    height: OBJ_HALF_HEIGHT_CM * 2,
    maxRadius: 0.44,
    opacity: 0.92,
    renderOrderBase: 5,
  });
  primaryImgCandle.group.position.set(0, -OBJ_HALF_HEIGHT_CM, 0);
  primaryImgCandle.group.visible = false;
  const primaryImgCandleWrap = new Group();
  primaryImgCandleWrap.add(primaryImgCandle.group);
  const primaryMarkerDot = new Mesh(
    new SphereGeometry(0.32, 16, 16),
    new MeshBasicMaterial({ color: PRIMARY_MARKER_HEX, depthTest: false }),
  );
  primaryMarkerDot.renderOrder = 20;
  primaryImageGroup.add(primaryImgF.group, primaryImgCandleWrap, primaryMarkerDot);
  group.add(primaryImageGroup);

  // 5. Reused Anatomical Cutaway Eyeball Assembly
  const eyeAssembly = new Group();
  const eyeballScale = EYEBALL_SCALE;
  const eyeballParts = createAnatomicalEyeballParts(eyeballScale);
  eyeAssembly.add(eyeballParts.root);
  const crystalLens = eyeballParts.crystalMesh;

  // Secondary image S'' formed by the eye: matches source appearance (red F-LED 0xff2228 or natural candle flame)
  // plus an emerald marker dot floating cleanly above the image for distinction.
  const secondaryImageF = createFLedImageArray(F_LED_EMIT_HEX, 1.0);
  secondaryImageF.group.rotation.y = Math.PI / 2;
  secondaryImageF.group.position.set(EYE_VIS_LEN - 0.12, 0, 0);
  const secondaryImgCandle = createCandleFlameMeshGroup({
    height: OBJ_HALF_HEIGHT_CM * 2,
    maxRadius: 0.44,
    opacity: 0.96,
    renderOrderBase: 8,
  });
  secondaryImgCandle.group.position.set(0, -OBJ_HALF_HEIGHT_CM, 0);
  const secondaryImgCandleWrap = new Group();
  secondaryImgCandleWrap.add(secondaryImgCandle.group);
  secondaryImgCandleWrap.position.set(EYE_VIS_LEN - 0.12, 0, 0);
  secondaryImgCandleWrap.visible = false;
  const secondaryMarkerDot = new Mesh(
    new SphereGeometry(0.28, 16, 16),
    new MeshBasicMaterial({ color: SECONDARY_MARKER_HEX, depthTest: false }),
  );
  secondaryMarkerDot.renderOrder = 21;
  secondaryMarkerDot.visible = false;

  // Optional corrective glasses lens at x = -EYE_GLASSES_TO_H_CM relative to eye H (dynamically switches concave / convex)
  const glassesGroup = new Group();
  glassesGroup.position.set(-EYE_GLASSES_TO_H_CM, 0, 0);
  const glassesMat = createOpticalGlassMaterial({ transparentLite: true });
  const glassesMesh = new Mesh(buildBiconcaveLensGeometry(1.75), glassesMat);
  const glassesRimMat = new MeshStandardMaterial({ color: 0x38bdf8, metalness: 0.8, roughness: 0.25 });
  const glassesRim = new Mesh(new TorusGeometry(1.77, 0.06, 10, 40), glassesRimMat);
  glassesRim.rotation.y = Math.PI / 2;
  glassesGroup.add(glassesMesh, glassesRim);
  let lastGlassesConvex: boolean | null = false;

  // Invisible generous raycast hitbox around the eyeball for smooth direct 3D dragging
  const eyeDragHitbox = new Mesh(
    new BoxGeometry(9.2, 7.6, 5.2),
    new MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }),
  );
  eyeDragHitbox.position.set(EYE_VIS_LEN * 0.42, 0, 0);
  eyeDragHitbox.userData.dragTarget = 'eye-view-eye';

  eyeAssembly.add(secondaryImageF.group, secondaryImgCandleWrap, secondaryMarkerDot, glassesGroup, eyeDragHitbox);
  group.add(eyeAssembly);

  // 6. Labels group (shared optics label sprites)
  const labelsGroup = new Group();
  const lblObject = createOpticsLabelSprite('F-LED 光源', { borderHex: 'rgba(251, 146, 60, 0.85)', textHex: '#ffedd5' });
  const lblCandleObj = createOpticsLabelSprite('蜡烛火焰', { borderHex: 'rgba(251, 146, 60, 0.85)', textHex: '#ffedd5' });
  lblCandleObj.visible = false;
  const lblMainLens = createOpticsLabelSprite('主凸透镜', { borderHex: 'rgba(56, 189, 248, 0.85)', textHex: '#e0f2fe' });
  lblMainLens.position.set(0, 5.7, 0);
  const lblPrimaryImg = createOpticsLabelSprite('一次实像 S′', { borderHex: 'rgba(56, 189, 248, 0.85)', textHex: '#bae6fd' });
  const lblEye = createOpticsLabelSprite('人眼（二次成像）', { borderHex: 'rgba(253, 224, 71, 0.88)', textHex: '#fef9c3' });
  const lblConcaveGlasses = createOpticsLabelSprite('凹透镜', { borderHex: 'rgba(56, 189, 248, 0.9)', textHex: '#bae6fd' });
  const lblConvexGlasses = createOpticsLabelSprite('凸透镜', { borderHex: 'rgba(251, 191, 36, 0.9)', textHex: '#fef3c7' });
  labelsGroup.add(lblObject, lblCandleObj, lblMainLens, lblPrimaryImg, lblEye, lblConcaveGlasses, lblConvexGlasses);
  group.add(labelsGroup);

  // 7. Dynamic rays group (shared ray batch builder)
  const raysGroup = new Group();
  group.add(raysGroup);
  const rayBatch = createRayBatchBuilder(raysGroup);
  const clearRays = () => rayBatch.clear();
  const addTube = (a: Vector3, b: Vector3, hex: number, radius = 0.052, opacity = 1.0) =>
    rayBatch.addTube(a, b, hex, radius, opacity);
  const addDashed = (a: Vector3, b: Vector3, hex: number, opacity = 0.55) =>
    rayBatch.addDashed(a, b, hex, { dashSize: 0.45, gapSize: 0.3, opacity });

  const update = (params: {
    enabled: boolean;
    sourceKind?: 'f-led' | 'candle';
    lensFocalLengthCm: number;
    objectDistanceCm: number;
    eyeXCm: number;
    glassesEnabled: boolean;
    glassesFocalCm: number;
    showLabels: boolean;
  }): EyeViewingLensResult | null => {
    group.visible = params.enabled;
    if (!params.enabled) return null;

    const {
      sourceKind = 'f-led',
      lensFocalLengthCm: f,
      objectDistanceCm: u,
      eyeXCm: eyeX,
      glassesEnabled,
      glassesFocalCm,
      showLabels,
    } = params;
    const isCandle = sourceKind === 'candle';

    const xG = eyeX - EYE_GLASSES_TO_H_CM;
    const useGlasses = glassesEnabled && xG > 1.2;

    const res = evaluateEyeViewingConvexLens({
      lensFocalLengthCm: f,
      objectDistanceCm: u,
      eyeXCm: eyeX,
      glassesFocalLengthCm: useGlasses ? glassesFocalCm : null,
    });

    // Update F / 2F markers and main convex lens physical thickness for current focal length f
    if (Math.abs(f - lastMainLensF) > 0.05) {
      mainLensMesh.geometry.dispose();
      mainLensMesh.geometry = buildBiconvexGlassGeometry(f, LENS_RADIUS_CM);
      lastMainLensF = f;
    }
    fLeftMarker.group.position.set(-f, 0, 0);
    fRightMarker.group.position.set(f, 0, 0);
    twoFLeftMarker.group.position.set(-2 * f, 0, 0);
    twoFRightMarker.group.position.set(2 * f, 0, 0);

    // Hide the floating F/2F beacon ring when it coincides with the F-LED lamp, main lens, glasses, eyeball,
    // or the primary image S' so it never covers foreground optics or the thick cyan 3D F-block image.
    const glassesX = eyeX - EYE_GLASSES_TO_H_CM;
    const primaryXForBeacon =
      res.primaryImageXCm !== null && Math.abs(res.primaryImageXCm) <= 68 ? res.primaryImageXCm : null;
    const isBeaconClear = (mx: number) => {
      if (mx >= -u - 1.55 && mx <= -u + 0.65) return false;
      if (Math.abs(mx) < 0.65) return false;
      if (mx >= eyeX - 0.65 && mx <= eyeX + EYE_VIS_LEN + 0.65) return false;
      if (glassesEnabled && Math.abs(mx - glassesX) < 0.65) return false;
      if (primaryXForBeacon !== null && Math.abs(mx - primaryXForBeacon) < 1.15) return false;
      return true;
    };
    fLeftMarker.axisBeacon.visible = isBeaconClear(-f);
    fRightMarker.axisBeacon.visible = isBeaconClear(f);
    twoFLeftMarker.axisBeacon.visible = isBeaconClear(-2 * f);
    twoFRightMarker.axisBeacon.visible = isBeaconClear(2 * f);

    // Update object & eye positions (object tip NEVER jumps!)
    fLedLamp.visible = !isCandle;
    objStem.visible = !isCandle;
    candleLamp.visible = isCandle;
    candleStem.visible = isCandle;
    objSaddle.position.x = isCandle ? 0 : -0.42 * fLedScale;
    objectGroup.position.set(-u, 0, 0);
    objTip.position.set(0, OBJ_HALF_HEIGHT_CM, 0);
    eyeAssembly.position.set(eyeX, 0, 0);
    glassesGroup.visible = glassesEnabled;
    if (glassesEnabled) {
      const isConvex = glassesFocalCm > 0;
      if (lastGlassesConvex !== isConvex) {
        glassesMesh.geometry.dispose();
        glassesMesh.geometry = isConvex ? buildBiconvexGlassesGeometry(1.75) : buildBiconcaveLensGeometry(1.75);
        glassesMat.color.setHex(isConvex ? 0xfef3c7 : 0xdbeafe);
        glassesRimMat.color.setHex(isConvex ? 0xf59e0b : 0x38bdf8);
        lastGlassesConvex = isConvex;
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
      const isPrimaryVirtual = res.primaryImageType === 'virtual';
      if (isCandle) {
        const cScale = halfH / OBJ_HALF_HEIGHT_CM;
        primaryImgCandleWrap.scale.set(cScale, sign * cScale, cScale);
        primaryImgCandle.outerMat.opacity = isPrimaryVirtual ? 0.42 : 0.98;
        primaryImgCandle.innerMat.opacity = isPrimaryVirtual ? 0.48 : 1.0;
        primaryImgCandle.blueMat.opacity = isPrimaryVirtual ? 0.36 : 0.85;
      } else {
        const sMag = halfH / F_LED_HALF_HEIGHT_CM;
        primaryImgF.group.scale.set(sign * sMag, sign * sMag, 1);
        primaryImgF.mat.color.setHex(F_LED_EMIT_HEX);
        primaryImgF.mat.transparent = isPrimaryVirtual;
        primaryImgF.mat.depthWrite = !isPrimaryVirtual;
        primaryImgF.mat.opacity = isPrimaryVirtual ? 0.45 : 1.0;
        primaryImgF.mat.needsUpdate = true;
      }
      primaryMarkerDot.position.set(0, halfH + 1.45, 0);
    } else {
      primaryImageGroup.visible = false;
    }

    // Update labels (stagger glasses label vertically when close to primary image S' to avoid overlap)
    labelsGroup.visible = showLabels;
    if (showLabels) {
      lblObject.visible = !isCandle;
      lblCandleObj.visible = isCandle;
      lblObject.position.set(-u, OBJ_HALF_HEIGHT_CM + 2.4, 0);
      lblCandleObj.position.set(-u, OBJ_HALF_HEIGHT_CM + 2.4, 0);
      lblEye.position.set(eyeX + EYE_VIS_LEN * 0.5, EYE_VIS_R + 1.8, 0);
      const gX = eyeX - EYE_GLASSES_TO_H_CM;
      const nearPrimary =
        primaryImageGroup.visible && res.primaryImageXCm !== null && Math.abs(res.primaryImageXCm - gX) < 5.5;
      const glassesLblY = nearPrimary ? -EYE_VIS_R - 2.9 : -EYE_VIS_R - 1.3;
      lblConcaveGlasses.visible = glassesEnabled && glassesFocalCm < 0;
      lblConcaveGlasses.position.set(gX, glassesLblY, 0);
      lblConvexGlasses.visible = glassesEnabled && glassesFocalCm > 0;
      lblConvexGlasses.position.set(gX, glassesLblY, 0);
      if (primaryImageGroup.visible && res.primaryImageXCm !== null) {
        lblPrimaryImg.visible = true;
        lblPrimaryImg.position.set(res.primaryImageXCm, -4.6, 0);
      } else {
        lblPrimaryImg.visible = false;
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
    let mChiefAfterG: number;
    if (res.primaryImageXCm === null) {
      const mOut = -y0 / Math.max(0.1, f);
      const denomG = 1 - EYE_GLASSES_TO_H_CM * P_g;
      const yGChief = Math.abs(denomG) > 0.08 ? (-EYE_GLASSES_TO_H_CM * mOut) / denomG : 0;
      mChiefAfterG = mOut - yGChief * P_g;
    } else {
      const v = res.primaryImageXCm;
      const yS = y0 * (res.primaryMagnification ?? -1);
      const d1 = xG - v;
      if (Math.abs(d1) < 0.05) {
        // S' lies right on the glasses plane -> chief ray travels straight from (xG, yS) to (eyeX, 0)
        mChiefAfterG = -yS / EYE_GLASSES_TO_H_CM;
      } else {
        const denom = 1 + EYE_GLASSES_TO_H_CM / d1 - EYE_GLASSES_TO_H_CM * P_g;
        const yGChief = Math.abs(denom) > 1e-4 ? ((EYE_GLASSES_TO_H_CM / d1) * yS) / denom : 0;
        const mBeforeG = (yGChief - yS) / d1;
        mChiefAfterG = mBeforeG - yGChief * P_g;
      }
    }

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
    });
    const { focusVisX, focusVisY, secondaryHalfHeight, secondarySign, showSecondaryReal, showSecondaryVirtual } =
      visFocus;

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

    // Pre-select the entered ray closest to the eye pupil center (the true chief ray!)
    // so it always reads in high-contrast cyan at every eye position.
    let chiefYL: number | null = null;
    let bestAbsYAtEye = Infinity;
    for (const yL of FIXED_LENS_RAY_YS) {
      const m1 = (yL - y0) / u - yL / f;
      const yAtG = yL + m1 * xG;
      const hitsG = useGlasses && Math.abs(yAtG) <= 1.72;
      const mAfterG = hitsG ? m1 - yAtG * P_g : m1;
      const yAtEye = hitsG ? yAtG + EYE_GLASSES_TO_H_CM * mAfterG : yL + m1 * eyeX;
      if (Math.abs(yAtEye) <= EYE_PUPIL_VIS_R && Math.abs(yAtEye) < bestAbsYAtEye) {
        bestAbsYAtEye = Math.abs(yAtEye);
        chiefYL = yL;
      }
    }

    // Trace the FIXED fan of rays through the main convex lens
    const xRightEdge = Math.max(52, eyeX + 8);
    let enteredCount = 0;
    const enteredDashOrigins: Vector3[] = [];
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
    for (const yL of FIXED_LENS_RAY_YS) {
      const pLens = new Vector3(0, yL, 0);
      // Exact thin-lens refraction at x = 0 (strictly independent of eyeX!)
      const m1 = (yL - y0) / u - yL / f;

      // Evaluate height at glasses plane (if enabled) and eye pupil plane x = eyeX
      const yAtG = yL + m1 * xG;
      const hitsGlasses = useGlasses && Math.abs(yAtG) <= 1.72;
      const mAfterG = hitsGlasses ? m1 - yAtG * P_g : m1;
      const yAtEye = hitsGlasses ? yAtG + EYE_GLASSES_TO_H_CM * mAfterG : yL + m1 * eyeX;
      const entersPupil = Math.abs(yAtEye) <= EYE_PUPIL_VIS_R && (!useGlasses || hitsGlasses);

      if (!entersPupil) {
        // Unentered background ray: stays 100% FIXED, refracts if hitting glasses, and stops cleanly if blocked by opaque iris/sclera!
        addTube(pObj, pLens, 0x94a3b8, 0.048, 0.44);
        const startX = hitsGlasses ? xG : 0;
        const startY = hitsGlasses ? yAtG : yL;
        const pSegStart = hitsGlasses ? new Vector3(xG, yAtG, 0) : pLens;
        const segSlope = hitsGlasses ? mAfterG : m1;
        if (hitsGlasses) {
          addTube(pLens, pSegStart, 0x60a5fa, 0.048, 0.4);
        }
        const eyeballHit = findOuterEyeballHit(startX, startY, segSlope);
        if (eyeballHit) {
          addTube(pSegStart, eyeballHit, 0x60a5fa, 0.048, 0.4);
          continue;
        }
        const yEnd = startY + segSlope * (xRightEdge - startX);
        if (Math.abs(yEnd) <= 14) {
          addTube(pSegStart, new Vector3(xRightEdge, yEnd, 0), 0x60a5fa, 0.048, 0.4);
        } else if (Math.abs(segSlope) > 1e-6) {
          // Clip cleanly at y = ±14
          const yClip = Math.sign(yEnd) * 14;
          const xClip = startX + (yClip - startY) / segSlope;
          if (xClip > startX + 0.05) {
            addTube(pSegStart, new Vector3(xClip, yClip, 0), 0x60a5fa, 0.048, 0.4);
          }
        }
        continue;
      }

      // Highlighted ray that physically enters the eye pupil!
      // Distinguish the eye's chief ray (closest to pupil center) in bright electric cyan for back-row legibility.
      const isCenterRay = chiefYL !== null && Math.abs(yL - chiefYL) < 1e-4;
      const rayHex = isCenterRay ? 0x00f0ff : 0xffdf20;
      const innerHex = isCenterRay ? 0x4df4ff : 0xffe84d;
      enteredCount += 1;
      const pGlass = new Vector3(xG, yAtG, 0);
      const pEyeIn = new Vector3(eyeX, yAtEye, 0);
      addTube(pObj, pLens, rayHex, 0.11, 0.98);

      if (hitsGlasses) {
        addTube(pLens, pGlass, rayHex, 0.11, 0.98);
        addTube(pGlass, pEyeIn, innerHex, 0.11, 0.99);
      } else {
        addTube(pLens, pEyeIn, rayHex, 0.11, 0.98);
      }

      // Record origin for clean outer-boundary dashed continuation toward S' (only outer 2 rays drawn after loop!)
      enteredDashOrigins.push(hitsGlasses ? pGlass : pEyeIn);

      // Inside eyeball: exact straight ray driven by the physical conjugate focus (focusVisX, focusVisY)
      // from humanEyeEngine.ts so 3D convergence/divergence matches HUD diagnosis 100%!
      let mInside: number;
      if (isBlindAtReal) {
        mInside = mAfterG / EYE_N_VITREOUS;
      } else if (hasRealFocus || hasVirtualFocus) {
        mInside = (focusVisY - yAtEye) / focusVisX;
      } else {
        mInside = mChiefInside;
      }
      const pRetina = intersectRetinaWall(eyeX, yAtEye, mInside);
      if (isBlindAtReal) {
        addTube(pEyeIn, pRetina, innerHex, 0.095, 0.92);
      } else if (hasRealFocus && focusVisX < pRetina.x - eyeX - 0.08) {
        // Focuses strictly IN FRONT of retina wall (and strictly IN FRONT of S' when u_eye < 0!),
        // then continues in an EXACT straight line to the spherical retina wall!
        const pFocus = new Vector3(eyeX + focusVisX, yAtEye + mInside * focusVisX, 0);
        addTube(pEyeIn, pFocus, innerHex, 0.105, 0.98);
        addTube(pFocus, pRetina, innerHex, 0.085, 0.88);
      } else if (showSecondaryReal && focusVisX > pRetina.x - eyeX + 0.12) {
        // Solid straight line to retina, magenta dashed continuation strictly to S'' tip
        const pFocus = new Vector3(eyeX + focusVisX, yAtEye + mInside * focusVisX, 0);
        addTube(pEyeIn, pRetina, innerHex, 0.105, 0.98);
        addDashed(pRetina, pFocus, SECONDARY_MARKER_HEX, 0.85);
      } else if (showSecondaryVirtual) {
        // Diverging inside eyeball (0 < u_eye < f_eye): solid ray to retina + magenta dashed backward extension strictly to virtual S'' tip
        const pVirtualFocus = new Vector3(eyeX + focusVisX, yAtEye + mInside * focusVisX, 0);
        addTube(pEyeIn, pRetina, innerHex, 0.105, 0.98);
        addDashed(pEyeIn, pVirtualFocus, SECONDARY_MARKER_HEX, 0.8);
      } else {
        addTube(pEyeIn, pRetina, innerHex, 0.108, 0.99);
      }

      arrowCandidates.push({
        isCenter: isCenterRay,
        pObj,
        pLens,
        pMid: hitsGlasses ? pGlass : pEyeIn,
        pEyeIn,
        pInsideEnd: pRetina,
        colorHex: rayHex,
        innerHex,
      });
    }

    // Add staggered directional arrowheads on the chief ray + outer entered rays so they never overlap
    if (arrowCandidates.length > 0) {
      const chiefIdx = arrowCandidates.findIndex((c) => c.isCenter);
      const picked = new Set<number>([0, arrowCandidates.length - 1]);
      if (chiefIdx >= 0) picked.add(chiefIdx);
      picked.forEach((idx) => {
        const c = arrowCandidates[idx]!;
        const tPre = c.isCenter ? 0.54 : idx === 0 ? 0.36 : 0.70;
        const tMid = c.isCenter ? 0.34 : idx === 0 ? 0.24 : 0.78;
        rayBatch.addArrowCone(c.pObj, c.pLens, c.colorHex, { t: tPre, radius: 0.36, length: 0.96 });
        rayBatch.addArrowCone(c.pLens, c.pMid, c.colorHex, { t: tMid, radius: 0.36, length: 0.96 });
        if (c.isCenter) {
          rayBatch.addArrowCone(c.pEyeIn, c.pInsideEnd, c.innerHex, { t: 0.52, radius: 0.28, length: 0.72 });
        }
      });
    }

    // Draw ONLY the top and bottom outer boundary dashed continuations toward virtual-object S' (clutter-free!)
    if (
      enteredDashOrigins.length > 0 &&
      res.primaryImageType === 'real' &&
      res.primaryImageXCm !== null &&
      eyeX < res.primaryImageXCm - 0.5 &&
      res.primaryImageXCm <= 68 &&
      res.primaryMagnification !== null
    ) {
      const targetS = new Vector3(res.primaryImageXCm, y0 * res.primaryMagnification, 0);
      addDashed(enteredDashOrigins[0]!, targetS, 0x22d3ee, 0.78);
      if (enteredDashOrigins.length > 1) {
        addDashed(enteredDashOrigins[enteredDashOrigins.length - 1]!, targetS, 0x22d3ee, 0.78);
      }
    }

    // Fallback when eye sits right at a highly magnified real image (e.g. u=15, v=30 where top tip |y_S'| > pupil):
    // trace the axial center point (-u, 0) whose converging cone hits pupil center (eyeX, 0) and floods the retina!
    if (isBlindAtReal && enteredCount === 0 && res.primaryImageXCm !== null) {
      for (const yL of [-2.55, -1.28, 0, 1.28, 2.55]) {
        const pLens = new Vector3(0, yL, 0);
        const pEyeCenter = new Vector3(eyeX, 0, 0);
        const mAxis = -yL / res.primaryImageXCm;
        const pRetina = intersectRetinaWall(eyeX, 0, mAxis);
        addTube(new Vector3(-u, 0, 0), pLens, 0xfbbf24, 0.048, 0.85);
        addTube(pLens, pEyeCenter, 0xfbbf24, 0.048, 0.85);
        addTube(pEyeCenter, pRetina, 0xfde047, 0.048, 0.85);
      }
    }

    // Update single secondary image S'' (solid opaque for real image, translucent/faded only for virtual image).
    // Half-height strictly equals |focusVisY| so the F/flame tip coincides with the exact ray intersection!
    if (isBlindAtReal) {
      secondaryImageF.group.visible = false;
      secondaryImgCandleWrap.visible = false;
      secondaryMarkerDot.visible = false;
    } else if (showSecondaryReal) {
      const exactHalfH = Math.max(0.05, secondaryHalfHeight);
      const secX = focusVisX;
      secondaryImageF.group.visible = !isCandle;
      secondaryImgCandleWrap.visible = isCandle;
      secondaryMarkerDot.visible = true;
      secondaryMarkerDot.position.set(secX, exactHalfH + 1.15, 0);
      if (isCandle) {
        const cScale = exactHalfH / OBJ_HALF_HEIGHT_CM;
        secondaryImgCandleWrap.position.set(secX, 0, 0);
        secondaryImgCandleWrap.scale.set(cScale, secondarySign * cScale, cScale);
        secondaryImgCandle.outerMat.opacity = 0.98;
        secondaryImgCandle.innerMat.opacity = 1.0;
        secondaryImgCandle.blueMat.opacity = 0.85;
      } else {
        const focusScale = exactHalfH / F_LED_HALF_HEIGHT_CM;
        secondaryImageF.group.position.set(secX, 0, 0);
        secondaryImageF.group.scale.set(secondarySign * focusScale, secondarySign * focusScale, 1.0);
        secondaryImageF.mat.color.setHex(F_LED_EMIT_HEX);
        secondaryImageF.mat.transparent = false;
        secondaryImageF.mat.depthWrite = true;
        secondaryImageF.mat.opacity = 1.0;
        secondaryImageF.mat.needsUpdate = true;
      }
    } else if (showSecondaryVirtual) {
      const exactHalfH = Math.max(0.05, secondaryHalfHeight);
      secondaryImageF.group.visible = !isCandle;
      secondaryImgCandleWrap.visible = isCandle;
      secondaryMarkerDot.visible = true;
      secondaryMarkerDot.position.set(focusVisX, exactHalfH + 1.15, 0);
      if (isCandle) {
        const cScale = exactHalfH / OBJ_HALF_HEIGHT_CM;
        secondaryImgCandleWrap.position.set(focusVisX, 0, 0);
        secondaryImgCandleWrap.scale.set(cScale, secondarySign * cScale, cScale);
        secondaryImgCandle.outerMat.opacity = 0.42;
        secondaryImgCandle.innerMat.opacity = 0.48;
        secondaryImgCandle.blueMat.opacity = 0.36;
      } else {
        const focusScale = exactHalfH / F_LED_HALF_HEIGHT_CM;
        secondaryImageF.group.position.set(focusVisX, 0, 0);
        secondaryImageF.group.scale.set(secondarySign * focusScale, secondarySign * focusScale, 1.0);
        secondaryImageF.mat.color.setHex(F_LED_EMIT_HEX);
        secondaryImageF.mat.transparent = true;
        secondaryImageF.mat.depthWrite = false;
        secondaryImageF.mat.opacity = 0.45;
        secondaryImageF.mat.needsUpdate = true;
      }
    } else {
      secondaryImageF.group.visible = false;
      secondaryImgCandleWrap.visible = false;
      secondaryMarkerDot.visible = false;
    }

    // Slightly thicken crystalline lens with accommodation
    const thickFactor = 1.0 + (EYE_F_MAX_CM - res.effectiveEyeFocalLengthCm) * 1.4;
    crystalLens.scale.set(thickFactor, 1, 1);

    return res;
  };

  const dispose = () => {
    rayBatch.dispose();
    const disposedTextures = new Set<Texture>();
    const disposedMats = new Set<Material>();
    group.traverse((obj) => {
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
        const map = rec.map;
        if (map && typeof (map as Texture).dispose === 'function' && !disposedTextures.has(map as Texture)) {
          disposedTextures.add(map as Texture);
          (map as Texture).dispose();
        }
        mat.dispose();
      }
    });
  };

  return { group, eyeDragHitbox, focalBeacons, update, dispose };
}
