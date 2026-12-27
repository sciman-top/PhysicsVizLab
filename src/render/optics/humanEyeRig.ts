/**
 * Phase 4A: 3D Cutaway Reduced-Eye & Myopia Correction Glasses Visualizer.
 *
 * Strictly driven by `src/domain/optics/humanEyeEngine.ts` (n' = 1.336, full 2×2 ABCD).
 * Visual scale factor = EYE_VIS_SCALE (5.2×) so the ~2.3 cm anatomical eyeball reads clearly on
 * the 16:9 classroom stage while every ray focus & blur radius is computed from exact physical cm.
 */

import {
  CylinderGeometry,
  DoubleSide,
  Group,
  LatheGeometry,
  Mesh,
  MeshBasicMaterial,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  RingGeometry,
  SphereGeometry,
  Sprite,
  TorusGeometry,
  Vector2,
  Vector3,
  type Material,
  type Texture,
} from 'three';
import {
  EYE_EMMETROPIA_RETINA_CM,
  EYE_F_MAX_CM,
  EYE_GLASSES_TO_H_CM,
  EYE_N_VITREOUS,
  evaluateHumanEyeABCD,
} from '../../domain/optics/humanEyeEngine';
import {
  buildBiconcaveLensGeometry,
  buildBiconvexGlassesGeometry,
  computeBiconcaveEdgeHalfThicknessCm,
  createDashedStroke,
  createOpticalGlassMaterial,
  createOpticsLabelSprite,
  createRayBatchBuilder,
  EYE_VIS_SCALE,
} from './sharedOpticsPrimitives';

const VIS_SCALE = EYE_VIS_SCALE;

function buildBiconcaveLensGeo(radiusVis: number, powerStrength: number): LatheGeometry {
  return buildBiconcaveLensGeometry(radiusVis, powerStrength);
}

function buildBiconvexGlassesGeo(radiusVis: number, powerStrength: number): LatheGeometry {
  return buildBiconvexGlassesGeometry(radiusVis, powerStrength);
}

function buildEyeballShellGeo(
  radiusY: number,
  limbusX: number,
  limbusRadius: number,
  radialOffset: number,
): LatheGeometry {
  // Open-front anatomical hemisphere (z <= 0 cutaway) stopping cleanly at the anterior limbus
  // so the pupil/cornea opening is NEVER blocked by an opaque sclera wall from any viewing angle!
  const rSphere = radiusY + radialOffset;
  const centerX = radiusY;
  // Angle from posterior pole (+X) toward anterior limbus (-X) where sphere meets limbusRadius
  const rLimbus = Math.min(rSphere * 0.96, limbusRadius + radialOffset * 0.45);
  const sinLimbus = Math.max(0.05, Math.min(0.99, rLimbus / rSphere));
  // theta = 0 at posterior pole (+X), theta = PI at anterior pole (-X)
  const maxTheta = Math.PI - Math.asin(sinLimbus);
  const pts: Vector2[] = [];
  const segs = 36;
  for (let i = 0; i <= segs; i++) {
    const theta = (i / segs) * maxTheta;
    const r = rSphere * Math.sin(theta);
    const x = centerX + rSphere * Math.cos(theta);
    pts.push(new Vector2(r, x));
  }
  // Connect cleanly to the exact limbus ring coordinates
  pts.push(new Vector2(rLimbus, limbusX));
  const geo = new LatheGeometry(pts, 44, Math.PI * 0.5, Math.PI);
  geo.rotateZ(-Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}

function buildCutawayWallRingGeo(radiusY: number, thickness: number, limbusRadius: number): RingGeometry {
  // Partial ring on z = 0 capping the cutaway wall from top limbus around back pole to bottom limbus
  const sinLimbus = Math.min(0.98, limbusRadius / radiusY);
  const halfOpenAngle = Math.asin(sinLimbus); // opening around -X (angle = PI)
  const thetaStart = -(Math.PI - halfOpenAngle);
  const thetaLength = 2 * (Math.PI - halfOpenAngle);
  return new RingGeometry(radiusY, radiusY + thickness, 56, 1, thetaStart, thetaLength);
}

function buildCorneaCapGeo(limbusX: number, limbusRadius: number, sagDepth: number): LatheGeometry {
  // Anatomically faithful anterior corneal dome cap (strictly z <= 0 cutaway, stops cleanly at limbusX!)
  const R = (limbusRadius * limbusRadius + sagDepth * sagDepth) / (2 * sagDepth);
  const centerX = limbusX - sagDepth + R;
  const maxTheta = Math.asin(Math.min(0.999, limbusRadius / R));
  const pts: Vector2[] = [];
  const segs = 20;
  for (let i = 0; i <= segs; i++) {
    const theta = (i / segs) * maxTheta;
    const r = R * Math.sin(theta);
    const x = centerX - R * Math.cos(theta);
    pts.push(new Vector2(r, x));
  }
  const geo = new LatheGeometry(pts, 36, Math.PI * 0.5, Math.PI);
  geo.rotateZ(-Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}

function buildCrystallineLensGeo(radiusVis: number, thicknessFactor: number): LatheGeometry {
  // Realistic human crystalline lens: ~9 mm diameter, ~3.8-4.8 mm thickness (biconvex cutaway).
  // Profile ordered monotonically in x (-halfCenter -> +halfCenter: left r=0->R, right r=R->0)
  // so outward vertex normals satisfy dot(p, n) > 0, without duplicating the equator point (radiusVis, 0).
  const clampedFactor = Number.isFinite(thicknessFactor)
    ? Math.max(0.45, Math.min(2.2, thicknessFactor))
    : 1.0;
  const halfCenter = 0.72 * clampedFactor;
  const pts: Vector2[] = [];
  const segs = 18;
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const r = t * radiusVis;
    const x = -halfCenter * Math.sqrt(Math.max(0, 1 - t * t));
    pts.push(new Vector2(r, x));
  }
  for (let i = segs - 1; i >= 0; i--) {
    const t = i / segs;
    const r = t * radiusVis;
    const x = halfCenter * Math.sqrt(Math.max(0, 1 - t * t));
    pts.push(new Vector2(r, x));
  }
  const geo = new LatheGeometry(pts, 44);
  geo.rotateZ(-Math.PI / 2);
  return geo;
}

export interface HumanEye3DRig {
  readonly group: Group;
  readonly labelsGroup: Group;
  update: (
    enabled: boolean,
    eyeFocalLengthCm: number,
    axialElongationCm: number,
    glassesEnabled: boolean,
    glassesFocalCm: number,
    objectAtInfinity: boolean,
    objectDistCm: number,
    showLabels?: boolean,
  ) => void;
  dispose: () => void;
}

function createAnatomyLabelSprite(text: string): Sprite {
  return createOpticsLabelSprite(text, {
    borderHex: 'rgba(125, 211, 252, 0.85)',
    textHex: '#f8fafc',
    scale: [5.2, 1.3],
    fontSizePx: 54,
  });
}

export interface AnatomicalEyeballParts {
  readonly root: Group;
  readonly scleraShell: Mesh;
  readonly choroidShell: Mesh;
  readonly retinaShell: Mesh;
  readonly wallCutRing: Mesh;
  readonly opticNerveGroup: Group;
  readonly corneaDome: Mesh;
  readonly irisMesh: Mesh;
  readonly crystalMesh: Mesh;
  readonly baseRadius: number;
  readonly baseLength: number;
}

/**
 * Shared anatomically proportioned 3D sagittal-cutaway eyeball factory (sclera + choroid +
 * coral retina + cutaway wall ring + optic nerve stalk + protruding cornea dome + iris +
 * ciliary body + zonule fibers + biconvex crystalline lens).
 * Reused by both `createHumanEye3DRig` (single-eye refraction) and `createEyeViewingLens3DRig`
 * (secondary imaging through convex lens) so eyeball fidelity is 100% consistent.
 */
export function createAnatomicalEyeballParts(scaleRatio = 1.0): AnatomicalEyeballParts {
  const root = new Group();
  const baseRadius = EYE_EMMETROPIA_RETINA_CM * 0.5 * VIS_SCALE; // ~5.91 scene units
  const CORNEA_LIMBUS_X = 0.25;
  const CORNEA_LIMBUS_R = 2.95;
  const CORNEA_SAG = 1.6;

  const scleraMat = new MeshStandardMaterial({
    color: 0xe2e8f0,
    roughness: 0.42,
    metalness: 0.08,
    side: DoubleSide,
  });
  const retinaMat = new MeshStandardMaterial({
    color: 0x4f1e18,
    roughness: 0.72,
    metalness: 0.04,
    side: DoubleSide,
  });
  const corneaMat = new MeshPhysicalMaterial({
    color: 0xe0f2fe,
    transparent: true,
    opacity: 0.34,
    roughness: 0.05,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04,
    depthWrite: false,
    side: DoubleSide,
  });
  const crystalMat = new MeshPhysicalMaterial({
    color: 0xbae6fd,
    transparent: true,
    opacity: 0.42,
    roughness: 0.06,
    clearcoat: 1.0,
    clearcoatRoughness: 0.05,
    depthWrite: false,
  });
  const choroidMat = new MeshStandardMaterial({
    color: 0x36140f,
    roughness: 0.76,
    metalness: 0.02,
    side: DoubleSide,
  });

  const scleraShell = new Mesh(
    buildEyeballShellGeo(baseRadius, CORNEA_LIMBUS_X, CORNEA_LIMBUS_R, 0.36),
    scleraMat,
  );
  const choroidShell = new Mesh(
    buildEyeballShellGeo(baseRadius, CORNEA_LIMBUS_X, CORNEA_LIMBUS_R, 0.16),
    choroidMat,
  );
  const retinaShell = new Mesh(
    buildEyeballShellGeo(baseRadius, CORNEA_LIMBUS_X, CORNEA_LIMBUS_R, 0),
    retinaMat,
  );
  const wallCutRing = new Mesh(
    buildCutawayWallRingGeo(baseRadius, 0.36, CORNEA_LIMBUS_R),
    new MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.45, side: DoubleSide }),
  );
  wallCutRing.position.set(baseRadius, 0, 0);

  const opticNerveGroup = new Group();
  const nerveOuter = new Mesh(
    new CylinderGeometry(0.95, 1.15, 1.5, 20, 1, false, Math.PI * 0.5, Math.PI),
    scleraMat,
  );
  nerveOuter.rotation.z = -Math.PI / 2 - 0.18;
  nerveOuter.position.set(0.55, -0.1, 0);
  const nerveCore = new Mesh(
    new CylinderGeometry(0.55, 0.68, 1.54, 16, 1, false, Math.PI * 0.5, Math.PI),
    new MeshStandardMaterial({ color: 0xfde68a, roughness: 0.55, side: DoubleSide }),
  );
  nerveCore.rotation.z = -Math.PI / 2 - 0.18;
  nerveCore.position.set(0.55, -0.1, 0);
  opticNerveGroup.add(nerveOuter, nerveCore);
  opticNerveGroup.position.set(baseRadius * 2 + 0.15, -0.45, 0);

  const corneaDome = new Mesh(
    buildCorneaCapGeo(CORNEA_LIMBUS_X, CORNEA_LIMBUS_R, CORNEA_SAG),
    corneaMat,
  );
  const irisMesh = new Mesh(
    new RingGeometry(1.18, 2.95, 36, 1, -Math.PI * 0.5, Math.PI),
    new MeshStandardMaterial({ color: 0x1e3a5f, roughness: 0.48, side: DoubleSide }),
  );
  irisMesh.rotation.y = Math.PI / 2;
  irisMesh.position.set(0.25, 0, 0);

  const ciliaryMat = new MeshStandardMaterial({ color: 0x9a3412, roughness: 0.58 });
  const zonuleMat = new MeshBasicMaterial({ color: 0xe2e8f0, transparent: true, opacity: 0.45 });
  for (const signY of [-1, 1]) {
    const ciliary = new Mesh(new SphereGeometry(0.52, 14, 12), ciliaryMat);
    ciliary.scale.set(1.3, 0.85, 0.7);
    ciliary.position.set(1.15, signY * 3.05, -0.25);
    root.add(ciliary);
    for (const dx of [-0.18, 0, 0.18]) {
      const zFiber = new Mesh(new CylinderGeometry(0.025, 0.025, 0.85, 6), zonuleMat);
      zFiber.position.set(1.22 + dx, signY * 2.55, -0.15);
      root.add(zFiber);
    }
  }

  const crystalMesh = new Mesh(buildCrystallineLensGeo(2.25, 1.0), crystalMat);
  crystalMesh.position.set(1.25, 0, 0);

  root.add(
    scleraShell,
    choroidShell,
    retinaShell,
    wallCutRing,
    opticNerveGroup,
    corneaDome,
    irisMesh,
    crystalMesh,
  );

  if (scaleRatio !== 1.0) {
    root.scale.setScalar(scaleRatio);
  }

  return {
    root,
    scleraShell,
    choroidShell,
    retinaShell,
    wallCutRing,
    opticNerveGroup,
    corneaDome,
    irisMesh,
    crystalMesh,
    baseRadius,
    baseLength: baseRadius * 2,
  };
}

export function createHumanEye3DRig(): HumanEye3DRig {
  const group = new Group();
  group.position.set(0, 0, 0);

  // Reuse the single canonical anatomical sagittal-cutaway eyeball factory (zero duplication!)
  const eyeball = createAnatomicalEyeballParts(1.0);
  group.add(eyeball.root);
  const {
    scleraShell,
    choroidShell,
    retinaShell,
    wallCutRing,
    opticNerveGroup,
    crystalMesh,
    baseRadius,
  } = eyeball;

  // Retinal blur/focus glow spot on the retina surface
  const focusSpot = new Mesh(
    new SphereGeometry(0.45, 16, 16),
    new MeshBasicMaterial({ color: 0xfef08a, transparent: true, opacity: 0.88, toneMapped: false }),
  );
  group.add(focusSpot);

  // Distinct glowing focal-point convergence marker (shown when focus is clearly in front of or behind retina)
  const focusPointGroup = new Group();
  const focusPointCore = new Mesh(
    new SphereGeometry(0.24, 16, 16),
    new MeshBasicMaterial({ color: 0x38bdf8, toneMapped: false }),
  );
  const focusPointHalo = new Mesh(
    new TorusGeometry(0.48, 0.06, 10, 28),
    new MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.94, toneMapped: false }),
  );
  focusPointGroup.add(focusPointCore, focusPointHalo);
  focusPointGroup.visible = false;
  group.add(focusPointGroup);

  // Corrective Glasses (dynamically switches between biconcave for myopia and biconvex for hyperopia)
  const glassesGroup = new Group();
  const glassesX = -EYE_GLASSES_TO_H_CM * VIS_SCALE;
  glassesGroup.position.set(glassesX, 0, 0);

  // Shared optical glass material without screen-space transmission double-rim ghosting
  const glassesGlassMat = createOpticalGlassMaterial({ transparentLite: true });
  const glassesMesh = new Mesh(buildBiconcaveLensGeo(3.6, 0.9), glassesGlassMat);
  // Slim metallic lens rim rings (double rim for concave edges, centered rim for convex edge)
  const rimMat = new MeshStandardMaterial({ color: 0x94a3b8, metalness: 0.82, roughness: 0.24 });
  const rimFront = new Mesh(new TorusGeometry(3.61, 0.075, 14, 64), rimMat);
  rimFront.rotation.y = Math.PI / 2;
  rimFront.position.x = -0.82;
  const rimBack = new Mesh(new TorusGeometry(3.61, 0.075, 14, 64), rimMat);
  rimBack.rotation.y = Math.PI / 2;
  rimBack.position.x = 0.82;
  const rimCenter = new Mesh(new TorusGeometry(3.61, 0.09, 14, 64), rimMat);
  rimCenter.rotation.y = Math.PI / 2;
  rimCenter.visible = false;
  glassesGroup.add(glassesMesh, rimFront, rimBack, rimCenter);
  group.add(glassesGroup);
  let lastGlassesSignature = '';

  const raysGroup = new Group();
  group.add(raysGroup);

  /** Radius (scene units) of the dashed label leaders: thin against the ~5.9-unit eyeball radius. */
  const CALLOUT_LEADER_RADIUS = 0.035;

  // Toggleable anatomical component labels (cornea, iris/pupil, crystalline lens, retina, glasses)
  const labelsGroup = new Group();
  const makeCallout = (text: string, anchor: Vector3, labelPos: Vector3) => {
    const g = new Group();
    const sprite = createAnatomyLabelSprite(text);
    sprite.position.copy(labelPos);
    // Thin-cylinder dashes: THREE.Line is locked to 1 px on Windows/ANGLE, too faint for a classroom projector.
    const leader = createDashedStroke([anchor, labelPos], {
      colorHex: 0x7dd3fc,
      opacity: 0.75,
      dashSize: 0.35,
      gapSize: 0.25,
      radius: CALLOUT_LEADER_RADIUS,
    });
    const dotOutline = new Mesh(
      new SphereGeometry(0.24, 10, 10),
      new MeshBasicMaterial({ color: 0x0f172a, toneMapped: false }),
    );
    dotOutline.position.copy(anchor);
    const dot = new Mesh(
      new SphereGeometry(0.16, 10, 10),
      new MeshBasicMaterial({ color: 0x7dd3fc, toneMapped: false }),
    );
    dot.position.copy(anchor);
    g.add(leader.group, dotOutline, dot, sprite);
    labelsGroup.add(g);
    return { group: g, sprite, leader, dot };
  };

  makeCallout('角膜', new Vector3(-1.06, 1.4, 0), new Vector3(-2.6, 5.8, 0));
  makeCallout('虹膜 / 瞳孔', new Vector3(0.25, 2.2, 0), new Vector3(0.4, 7.3, 0));
  makeCallout('晶状体', new Vector3(1.25, -2.0, 0), new Vector3(1.6, -6.4, 0));
  const RETINA_ANCHOR_Y = 3.2;
  const retinaInitialX = baseRadius * (1 + Math.sqrt(Math.max(0, 1 - (RETINA_ANCHOR_Y / baseRadius) ** 2))) - 0.08;
  const retinaCallout = makeCallout(
    '视网膜',
    new Vector3(retinaInitialX, RETINA_ANCHOR_Y, 0),
    new Vector3(retinaInitialX - 1.2, 7.0, 0),
  );
  const concaveCallout = makeCallout('凹透镜（近视眼镜）', new Vector3(glassesX, 3.6, 0), new Vector3(glassesX, 6.8, 0));
  const convexCallout = makeCallout('凸透镜（远视眼镜）', new Vector3(glassesX, 3.6, 0), new Vector3(glassesX, 6.8, 0));
  labelsGroup.visible = false;
  group.add(labelsGroup);

  const rayBatch = createRayBatchBuilder(raysGroup);
  const clearRays = () => rayBatch.clear();
  const addSeg = (a: Vector3, b: Vector3, hex: number, r = 0.095) => rayBatch.addTube(a, b, hex, r);
  const addDashedSeg = (a: Vector3, b: Vector3, hex: number) =>
    rayBatch.addDashed(a, b, hex, { dashSize: 0.55, gapSize: 0.35, opacity: 0.82 });

  let lastCrystalFactor = -1;

  const update = (
    enabled: boolean,
    eyeFocalLengthCm: number,
    axialElongationCm: number,
    glassesEnabled: boolean,
    glassesFocalCm: number,
    objectAtInfinity: boolean,
    objectDistCm: number,
    showLabels = false,
  ) => {
    group.visible = enabled;
    if (!enabled) return;

    // Stretch eyeball posterior wall anchored strictly at anterior limbus (x = 0.25)
    // so cornea-sclera junction stays 100% seamless while posterior pole sits at exact retinaVisX!
    const LIMBUS_X = 0.25;
    const baseLength = baseRadius * 2;
    const retinaCm = Math.max(1.5, EYE_EMMETROPIA_RETINA_CM + axialElongationCm);
    const retinaVisX = retinaCm * VIS_SCALE;
    const stretchX = (retinaVisX - LIMBUS_X) / Math.max(0.5, baseLength - LIMBUS_X);
    const anchorShiftX = LIMBUS_X * (1 - stretchX);
    scleraShell.scale.set(stretchX, 1, 1);
    scleraShell.position.set(anchorShiftX, 0, 0);
    choroidShell.scale.set(stretchX, 1, 1);
    choroidShell.position.set(anchorShiftX, 0, 0);
    retinaShell.scale.set(stretchX, 1, 1);
    retinaShell.position.set(anchorShiftX, 0, 0);
    wallCutRing.scale.set(stretchX, 1, 1);
    wallCutRing.position.set(anchorShiftX + baseRadius * stretchX, 0, 0);
    // Position optic nerve cleanly at the posterior-inferior sclera wall
    const nerveY = -1.75;
    const nerveWallX =
      anchorShiftX + baseRadius * stretchX * (1 + Math.sqrt(Math.max(0, 1 - (nerveY / baseRadius) ** 2)));
    opticNerveGroup.position.set(nerveWallX, nerveY, 0);

    // Update anatomy labels visibility and exact inner-wall retina label anchor
    labelsGroup.visible = showLabels;
    if (showLabels) {
      const exactRetinaX =
        anchorShiftX + baseRadius * stretchX * (1 + Math.sqrt(Math.max(0, 1 - (RETINA_ANCHOR_Y / baseRadius) ** 2))) - 0.08;
      retinaCallout.group.position.x = exactRetinaX - retinaInitialX;
      concaveCallout.group.visible = glassesEnabled && glassesFocalCm < 0;
      convexCallout.group.visible = glassesEnabled && glassesFocalCm > 0;
    }

    // Thicken crystalline lens as eye accommodates (shorter f_eye -> thicker lens)
    const thicknessFactor = Math.max(0.45, Math.min(2.2, 1.0 + (EYE_F_MAX_CM - eyeFocalLengthCm) * 1.85));
    if (Math.abs(thicknessFactor - lastCrystalFactor) > 0.02) {
      crystalMesh.geometry.dispose();
      crystalMesh.geometry = buildCrystallineLensGeo(2.25, thicknessFactor);
      lastCrystalFactor = thicknessFactor;
    }

    glassesGroup.visible = glassesEnabled;
    if (glassesEnabled) {
      const isConvex = glassesFocalCm > 0;
      const powerStrength = Math.min(1.25, Math.max(0.35, 32 / Math.max(8, Math.abs(glassesFocalCm))));
      const sig = `${isConvex ? 'cx' : 'cc'}_${powerStrength.toFixed(2)}`;
      if (lastGlassesSignature !== sig) {
        glassesMesh.geometry.dispose();
        glassesMesh.geometry = isConvex
          ? buildBiconvexGlassesGeo(3.6, powerStrength)
          : buildBiconcaveLensGeo(3.6, powerStrength);
        glassesGlassMat.color.setHex(isConvex ? 0xfef3c7 : 0xdbeafe);
        // Align front/back concave rims precisely to biconcave edge half-thickness (zero glass clipping or gap)
        const rimOffset = computeBiconcaveEdgeHalfThicknessCm(powerStrength);
        rimFront.position.x = -rimOffset;
        rimBack.position.x = rimOffset;
        rimFront.visible = !isConvex;
        rimBack.visible = !isConvex;
        rimCenter.visible = isConvex;
        lastGlassesSignature = sig;
      }
    }

    // Evaluate exact ABCD physics
    const evalRes = evaluateHumanEyeABCD({
      objectCoordXCm: objectAtInfinity ? Number.NEGATIVE_INFINITY : 20 - objectDistCm,
      eyePrincipalPlaneXCm: 20,
      eyeFocalLengthCm,
      axialElongationCm,
      glassesFocalLengthCm: glassesEnabled ? glassesFocalCm : null,
    });

    // Retinal blur spot indicator
    const blurVisR = Math.max(0.28, Math.min(2.6, evalRes.retinalBlurRadiusCm * VIS_SCALE * 1.4));
    focusSpot.position.set(retinaVisX - 0.15, 0, 0);
    focusSpot.scale.set(0.32, blurVisR / 0.45, blurVisR / 0.45);
    const focusSpotMat = focusSpot.material as MeshBasicMaterial;
    focusSpotMat.color.setHex(evalRes.isSharpFocus ? 0x4ade80 : 0xfbbf24);
    focusSpotMat.opacity = evalRes.isSharpFocus ? 0.95 : 0.48;

    // Helper: intersect internal vitreous ray starting at (0, yH) with slope `slope` against the
    // ellipsoidal inner retina wall: ((x - rx)/rx)^2 + (y/ry)^2 = 1 so defocused rays NEVER poke through sclera!
    const rxRet = retinaVisX * 0.5;
    const ryRet = Math.max(1.0, baseRadius - 0.12);
    const intersectCurvedRetina = (y0: number, slope: number): Vector3 => {
      const a = 1 / (rxRet * rxRet) + (slope * slope) / (ryRet * ryRet);
      const b = -2 / rxRet + (2 * y0 * slope) / (ryRet * ryRet);
      const c = (y0 * y0) / (ryRet * ryRet);
      const disc = b * b - 4 * a * c;
      if (disc < 0) {
        return new Vector3(retinaVisX - 0.1, Math.max(-ryRet, Math.min(ryRet, y0)), 0);
      }
      const xHit = Math.max(0.25, (-b + Math.sqrt(disc)) / (2 * a));
      return new Vector3(xHit, y0 + slope * xHit, 0);
    };

    // Draw 5 representative rays using exact thin-lens vergence propagation through glasses -> eye -> retina
    clearRays();
    const xStart = glassesX - 18;
    const rawVPhys = evalRes.vitreousImageDistCm;
    const isParallelInside = rawVPhys === null || !Number.isFinite(rawVPhys);
    const trueFocusVisX = isParallelInside ? Number.POSITIVE_INFINITY : rawVPhys * VIS_SCALE;
    const isDegenerateFocus = !isParallelInside && Math.abs(trueFocusVisX) < 1e-3;
    const isVirtualInside = !isParallelInside && !isDegenerateFocus && rawVPhys < 0;
    const displayFocusVisX = !isParallelInside
      ? Math.max(-22, Math.min(retinaVisX + 7.5, trueFocusVisX))
      : retinaVisX + 20;

    // Show crisp focal-point convergence marker whenever a real focus lies clearly in front of or behind the retina
    if (
      !evalRes.isSharpFocus &&
      !isParallelInside &&
      !isDegenerateFocus &&
      !isVirtualInside &&
      Math.abs(trueFocusVisX - retinaVisX) > 0.28
    ) {
      const isInFront = trueFocusVisX < retinaVisX;
      const fpHex = isInFront ? 0x38bdf8 : 0xe879f9;
      focusPointGroup.visible = true;
      focusPointGroup.position.set(displayFocusVisX, 0, 0);
      (focusPointCore.material as MeshBasicMaterial).color.setHex(fpHex);
      (focusPointHalo.material as MeshBasicMaterial).color.setHex(fpHex);
    } else {
      focusPointGroup.visible = false;
    }

    const rayYs = [-1.15, -0.58, 0, 0.58, 1.15];
    // Physically consistent uniform ray color from object -> glasses -> eye -> retina
    const rayHex = 0xfde047;
    const d1Cm = Math.max(2.0, objectDistCm - EYE_GLASSES_TO_H_CM);
    const P_g = glassesEnabled && Math.abs(glassesFocalCm) > 1e-3 ? 1 / glassesFocalCm : 0;
    const invD1 = objectAtInfinity ? 0 : 1 / d1Cm;

    // Forward ray tracing with FIXED incident rays at the glasses plane (yAtGlasses = y0):
    // putting on or removing glasses NEVER shifts the incoming rays on the left!
    for (const yAtGlasses of rayYs) {
      const mIn = (yAtGlasses * invD1) / VIS_SCALE;
      const yStart = objectAtInfinity ? yAtGlasses : yAtGlasses - mIn * (glassesX - xStart);

      const mAfterG = glassesEnabled ? mIn - (yAtGlasses * P_g) / VIS_SCALE : mIn;
      const yH = yAtGlasses + mAfterG * (0 - glassesX);

      const pStart = new Vector3(xStart, yStart, 0);
      const pGlass = new Vector3(glassesX, yAtGlasses, 0);
      const pLens = new Vector3(0, yH, 0);

      // True internal slope from exact physical focus (guarded against trueFocusVisX -> 0)
      const mInside = isParallelInside
        ? 0
        : isDegenerateFocus
          ? mAfterG / EYE_N_VITREOUS
          : -yH / trueFocusVisX;
      const pRetina = intersectCurvedRetina(yH, mInside);

      if (glassesEnabled) {
        addSeg(pStart, pGlass, rayHex, 0.082);
        addSeg(pGlass, pLens, rayHex, 0.082);
      } else {
        addSeg(pStart, pLens, rayHex, 0.082);
      }

      if (isParallelInside || isDegenerateFocus) {
        addSeg(pLens, pRetina, rayHex, 0.082);
      } else if (isVirtualInside) {
        // Diverging inside vitreous: solid ray to curved retina + dashed backward extension to virtual focus on left
        addSeg(pLens, pRetina, rayHex, 0.082);
        const xExt = Math.max(-22, trueFocusVisX);
        addDashedSeg(pLens, new Vector3(xExt, yH + mInside * xExt, 0), rayHex);
      } else if (trueFocusVisX < pRetina.x - 0.15) {
        // Focuses IN FRONT of retina then diverges to curved retina wall
        const pFocus = new Vector3(trueFocusVisX, 0, 0);
        addSeg(pLens, pFocus, rayHex, 0.082);
        addSeg(pFocus, pRetina, rayHex, 0.075);
      } else if (trueFocusVisX > pRetina.x + 0.18) {
        // Focuses BEHIND retina: solid inside eyeball, dashed continuation along true slope toward focus
        addSeg(pLens, pRetina, rayHex, 0.082);
        const xExt = Math.min(retinaVisX + 7.5, trueFocusVisX);
        addDashedSeg(pRetina, new Vector3(xExt, yH + mInside * xExt, 0), rayHex);
      } else {
        addSeg(pLens, pRetina, rayHex, 0.082);
      }
    }
  };

  const dispose = () => {
    rayBatch.dispose();
    const disposedTextures = new Set<Texture>();
    const disposedMats = new Set<Material>();
    group.traverse((obj) => {
      const m = obj as Mesh;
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

  group.visible = false;
  return { group, labelsGroup, update, dispose };
}
