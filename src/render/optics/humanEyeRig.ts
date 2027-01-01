/**
 * Phase 4A: 3D Cutaway Reduced-Eye & Myopia Correction Glasses Visualizer.
 *
 * Strictly driven by `src/domain/optics/humanEyeEngine.ts` (n' = 1.336, full 2×2 ABCD).
 * Visual scale factor = EYE_VIS_SCALE (5.2×) so the ~2.3 cm anatomical eyeball reads clearly on
 * the 16:9 classroom stage while every ray focus & blur radius is computed from exact physical cm.
 */

import {
  AdditiveBlending,
  CanvasTexture,
  CircleGeometry,
  Color,
  CylinderGeometry,
  DoubleSide,
  Group,
  LatheGeometry,
  Mesh,
  MeshBasicMaterial,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  RingGeometry,
  Shape,
  ShapeGeometry,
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
import { prefersReducedMotion } from '../../runtime/reducedMotion';
import {
  buildBiconcaveLensGeometry,
  buildBiconvexGlassesGeometry,
  computeBiconcaveEdgeHalfThicknessCm,
  createDashedStroke,
  createOpticalGlassMaterial,
  createOpticalPlaqueMesh,
  createOpticsLabelSprite,
  createRayBatchBuilder,
  EYE_VIS_SCALE,
} from './sharedOpticsPrimitives';
import { createAnatomicalEyeTextures } from './opticsVisualPolish';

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

function buildOpticNerveSheathGeo(): LatheGeometry {
  // Smooth flared dural sheath continuing seamlessly from outer sclera wall (x >= 0.22) outward along +X,
  // open-ended on the inner side so it NEVER pokes an opaque white cap into the vitreous chamber!
  const pts: Vector2[] = [
    new Vector2(1.16, 0.22),
    new Vector2(1.04, 0.36),
    new Vector2(0.95, 0.62),
    new Vector2(0.90, 1.05),
    new Vector2(0.88, 1.65),
    new Vector2(0.86, 1.86),
    new Vector2(0.58, 1.86),
  ];
  const geo = new LatheGeometry(pts, 28, Math.PI * 0.5, Math.PI);
  geo.rotateZ(-Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}

function buildOpticNerveBundleGeo(): LatheGeometry {
  // Central myelinated optic nerve fiber bundle converging smoothly from the lamina cribrosa / optic disc
  // (x = 0.06, flush with retinal back wall) outward along +X to the cutaway nerve end (x = 1.90).
  const pts: Vector2[] = [
    new Vector2(0.62, 0.06),
    new Vector2(0.59, 0.26),
    new Vector2(0.57, 0.72),
    new Vector2(0.56, 1.38),
    new Vector2(0.55, 1.90),
    new Vector2(0.0, 1.90),
  ];
  const geo = new LatheGeometry(pts, 24, Math.PI * 0.5, Math.PI);
  geo.rotateZ(-Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}

function buildOpticNerveCutWallGeo(signY: 1 | -1): ShapeGeometry {
  // Clean sagittal cutaway cross-section strip on z = 0 connecting wallCutRing seamlessly to the nerve sheath
  const shape = new Shape();
  shape.moveTo(0.22, signY * 1.16);
  shape.lineTo(0.36, signY * 1.04);
  shape.lineTo(0.62, signY * 0.95);
  shape.lineTo(1.05, signY * 0.90);
  shape.lineTo(1.65, signY * 0.88);
  shape.lineTo(1.86, signY * 0.86);
  shape.lineTo(1.86, signY * 0.56);
  shape.lineTo(0.72, signY * 0.57);
  shape.lineTo(0.26, signY * 0.59);
  shape.closePath();
  return new ShapeGeometry(shape);
}

function buildOpticNerveCoreCutGeo(): ShapeGeometry {
  // Flat sagittal cutaway face for the inner nerve fiber bundle (flush with retina back wall, zero cavity poke)
  const shape = new Shape();
  shape.moveTo(0.08, -0.58);
  shape.lineTo(0.32, -0.57);
  shape.lineTo(1.90, -0.55);
  shape.lineTo(1.90, 0.55);
  shape.lineTo(0.32, 0.57);
  shape.lineTo(0.08, 0.58);
  shape.quadraticCurveTo(0.01, 0, 0.08, -0.58);
  return new ShapeGeometry(shape);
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
  stepSnapPulse: (dtSec: number) => boolean;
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

  const eyeTextures = createAnatomicalEyeTextures();

  const scleraMat = new MeshPhysicalMaterial({
    color: eyeTextures.scleraMap ? 0xffffff : 0xe8e4de,
    ...(eyeTextures.scleraMap ? { map: eyeTextures.scleraMap } : {}),
    roughness: 0.28,
    metalness: 0.02,
    clearcoat: 0.62,
    clearcoatRoughness: 0.12,
    side: DoubleSide,
  });
  const retinaMat = new MeshStandardMaterial({
    color: eyeTextures.retinaMap ? 0xffffff : 0x5c221a,
    ...(eyeTextures.retinaMap ? { map: eyeTextures.retinaMap } : {}),
    roughness: 0.66,
    metalness: 0.04,
    side: DoubleSide,
  });
  const corneaMat = new MeshPhysicalMaterial({
    color: 0xe8f6ff,
    emissive: new Color(0x38bdf8),
    emissiveIntensity: 0.06,
    transparent: true,
    opacity: 0.44,
    roughness: 0.025,
    ior: 1.376,
    clearcoat: 1.0,
    clearcoatRoughness: 0.02,
    iridescence: 0.28,
    iridescenceIOR: 1.34,
    envMapIntensity: 1.65,
    depthWrite: false,
    side: DoubleSide,
  });
  const crystalMat = new MeshPhysicalMaterial({
    color: 0xd8f0ff,
    emissive: new Color(0x0ea5e9),
    emissiveIntensity: 0.07,
    transparent: true,
    opacity: 0.56,
    roughness: 0.04,
    ior: 1.41,
    clearcoat: 1.0,
    clearcoatRoughness: 0.025,
    iridescence: 0.26,
    iridescenceIOR: 1.376,
    envMapIntensity: 1.75,
    depthWrite: false,
  });
  const choroidMat = new MeshStandardMaterial({
    color: 0x3b1510,
    roughness: 0.74,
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
  // Anatomically distinct 3-layer histological cutaway wall (outer ivory sclera / dark brown choroid / coral retina)
  const wallCutMat = new MeshStandardMaterial({ color: 0xe2dfd8, roughness: 0.44, side: DoubleSide });
  const wallCutRing = new Mesh(
    buildCutawayWallRingGeo(baseRadius, 0.36, CORNEA_LIMBUS_R),
    wallCutMat,
  );
  const choroidCutRing = new Mesh(
    buildCutawayWallRingGeo(baseRadius, 0.22, CORNEA_LIMBUS_R),
    new MeshStandardMaterial({ color: 0x45221a, roughness: 0.62, side: DoubleSide }),
  );
  choroidCutRing.position.z = 0.004;
  const retinaCutRing = new Mesh(
    buildCutawayWallRingGeo(baseRadius, 0.11, CORNEA_LIMBUS_R),
    new MeshStandardMaterial({ color: 0xb84634, roughness: 0.56, side: DoubleSide }),
  );
  retinaCutRing.position.z = 0.008;
  wallCutRing.add(choroidCutRing, retinaCutRing);
  wallCutRing.position.set(baseRadius, 0, 0);

  // Anatomically faithful sagittal-cutaway optic nerve & flush optic disc (zero vitreous cavity clipping):
  //   - Flared dural sheath continues smoothly from the outer sclera wall along the exact sphere normal
  //   - Flat z = 0 cutaway wall strips merge seamlessly into `wallCutRing`
  //   - Warm pale-gold myelinated nerve bundle + fine central retinal vessel exit through the lamina cribrosa
  const opticNerveGroup = new Group();
  const nerveSheath = new Mesh(buildOpticNerveSheathGeo(), scleraMat);
  const nerveBundleMat = new MeshStandardMaterial({ color: 0xf4d894, roughness: 0.58, side: DoubleSide });
  const nerveBundle = new Mesh(buildOpticNerveBundleGeo(), nerveBundleMat);
  const nerveCutTop = new Mesh(buildOpticNerveCutWallGeo(1), wallCutMat);
  nerveCutTop.position.z = 0.004;
  const nerveCutBot = new Mesh(buildOpticNerveCutWallGeo(-1), wallCutMat);
  nerveCutBot.position.z = 0.004;
  const nerveCoreCut = new Mesh(
    buildOpticNerveCoreCutGeo(),
    new MeshStandardMaterial({ color: 0xf7e1a8, roughness: 0.62, side: DoubleSide }),
  );
  nerveCoreCut.position.z = 0.008;
  // Subtle central retinal artery & vein running down the axis of the optic nerve cutaway
  const centralVessel = new Mesh(
    new CylinderGeometry(0.048, 0.048, 1.8, 8),
    new MeshStandardMaterial({ color: 0xb91c1c, roughness: 0.55 }),
  );
  centralVessel.rotation.z = -Math.PI / 2;
  centralVessel.position.set(0.98, 0, 0.015);
  opticNerveGroup.add(nerveSheath, nerveBundle, nerveCutTop, nerveCutBot, nerveCoreCut, centralVessel);

  const defaultNerveY = -1.75;
  const defaultNerveRelX = Math.sqrt(Math.max(0, baseRadius * baseRadius - defaultNerveY * defaultNerveY));
  opticNerveGroup.position.set(baseRadius + defaultNerveRelX, defaultNerveY, 0);
  opticNerveGroup.rotation.z = Math.atan2(defaultNerveY, defaultNerveRelX);

  const corneaDome = new Mesh(
    buildCorneaCapGeo(CORNEA_LIMBUS_X, CORNEA_LIMBUS_R, CORNEA_SAG),
    corneaMat,
  );
  const irisMesh = new Mesh(
    new RingGeometry(1.18, 2.95, 48, 1, -Math.PI * 0.5, Math.PI),
    new MeshStandardMaterial({
      color: eyeTextures.irisMap ? 0xffffff : 0x1e3a5f,
      ...(eyeTextures.irisMap ? { map: eyeTextures.irisMap } : {}),
      roughness: 0.42,
      metalness: 0.06,
      side: DoubleSide,
    }),
  );
  irisMesh.rotation.y = Math.PI / 2;
  irisMesh.position.set(0.25, 0, 0);

  const ciliaryMat = new MeshPhysicalMaterial({
    color: 0xa63a18,
    roughness: 0.42,
    clearcoat: 0.42,
    clearcoatRoughness: 0.20,
    sheen: 0.48,
    sheenColor: new Color(0xffb4a2),
    sheenRoughness: 0.46,
  });
  const zonuleMat = new MeshBasicMaterial({ color: 0xe2e8f0, transparent: true, opacity: 0.46 });
  // Sculpted pleated ciliary muscular crown (anatomically triangular wedge rather than bare squashed sphere)
  const buildCiliaryCrownGeo = () => {
    const pts: Vector2[] = [
      new Vector2(0.01, -0.52),
      new Vector2(0.32, -0.44),
      new Vector2(0.56, -0.22),
      new Vector2(0.62, 0.04),
      new Vector2(0.46, 0.28),
      new Vector2(0.24, 0.44),
      new Vector2(0.01, 0.48),
    ];
    const geo = new LatheGeometry(pts, 20);
    return geo;
  };
  const ciliaryGeo = buildCiliaryCrownGeo();
  const ciliaryNodes: Array<{ body: Mesh; signY: number; fibers: Mesh[] }> = [];
  for (const signY of [-1, 1]) {
    const ciliary = new Mesh(ciliaryGeo, ciliaryMat);
    ciliary.position.set(1.15, signY * 3.12, -0.25);
    ciliary.scale.set(1.35, signY * 0.82, 0.72);
    ciliary.rotation.z = signY * 0.26;
    root.add(ciliary);
    const fibers: Mesh[] = [];
    const fiberOffsets = [-0.26, -0.15, -0.05, 0.05, 0.15, 0.26];
    for (const dx of fiberOffsets) {
      const zFiber = new Mesh(new CylinderGeometry(0.016, 0.019, 0.90, 6), zonuleMat);
      zFiber.position.set(1.22 + dx, signY * 2.60, -0.15);
      // Fan zonule suspensory ligaments radially toward the crystalline lens equator
      zFiber.rotation.z = -signY * dx * 0.65;
      root.add(zFiber);
      fibers.push(zFiber);
    }
    ciliaryNodes.push({ body: ciliary, signY, fibers });
  }

  const crystalMesh = new Mesh(buildCrystallineLensGeo(2.25, 1.0), crystalMat);
  crystalMesh.position.set(1.25, 0, 0);
  crystalMesh.userData.__ciliaryNodes = ciliaryNodes;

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

export function createHumanEye3DRig(onReady?: () => void): HumanEye3DRig {
  const group = new Group();
  group.position.set(0, 0, 0);

  // Integral anodized maker plaque mounted below the anatomical cutaway (raster PNG, immune to text stripping)
  const makerPlaque = createOpticalPlaqueMesh(11.0, 1.375, onReady);
  makerPlaque.position.set(5.5, -9.8, 0);
  group.add(makerPlaque);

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

  // Soft radial Gaussian retinal blur/focus spot conformed to the posterior retina wall
  let focusSpotTex: CanvasTexture | null = null;
  if (typeof document !== 'undefined') {
    const fc = document.createElement('canvas');
    fc.width = 128;
    fc.height = 128;
    const fctx = fc.getContext('2d');
    if (fctx) {
      const fg = fctx.createRadialGradient(64, 64, 2, 64, 64, 62);
      fg.addColorStop(0.0, 'rgba(255, 255, 255, 1.0)');
      fg.addColorStop(0.32, 'rgba(255, 255, 255, 0.82)');
      fg.addColorStop(0.68, 'rgba(255, 255, 255, 0.28)');
      fg.addColorStop(1.0, 'rgba(255, 255, 255, 0.0)');
      fctx.fillStyle = fg;
      fctx.fillRect(0, 0, 128, 128);
    }
    focusSpotTex = new CanvasTexture(fc);
    focusSpotTex.needsUpdate = true;
  }
  const focusSpotGeo = new CircleGeometry(1.0, 32);
  focusSpotGeo.rotateY(-Math.PI / 2);
  const focusSpot = new Mesh(
    focusSpotGeo,
    new MeshBasicMaterial({
      color: 0xfef08a,
      ...(focusSpotTex ? { map: focusSpotTex } : {}),
      transparent: true,
      opacity: 0.92,
      blending: AdditiveBlending,
      depthWrite: false,
      side: DoubleSide,
      toneMapped: false,
    }),
  );
  focusSpot.renderOrder = 6;
  const focusCausticCore = new Mesh(
    focusSpotGeo,
    new MeshBasicMaterial({
      color: 0xffffff,
      ...(focusSpotTex ? { map: focusSpotTex } : {}),
      transparent: true,
      opacity: 0.85,
      blending: AdditiveBlending,
      depthWrite: false,
      side: DoubleSide,
      toneMapped: false,
    }),
  );
  focusCausticCore.scale.set(1, 0.42, 0.42);
  focusCausticCore.position.x = -0.02;
  focusCausticCore.renderOrder = 7;
  focusSpot.add(focusCausticCore);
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

  // Sharp-focus ripple ring (plays when adjusting axial length / lens / glasses brings focus onto the retina)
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
  let prevIsSharpFocus: boolean | null = null;
  const triggerSnapPulse = (x: number, colorHex = 0x38bdf8) => {
    if (prefersReducedMotion()) return;
    snapPulseMesh.position.set(x, 0, 0);
    snapPulseMat.color.setHex(colorHex);
    snapPulseProgress = 0;
    snapPulseMesh.visible = true;
    snapPulseMesh.scale.setScalar(0.85);
    snapPulseMat.opacity = 0.92;
  };
  const stepSnapPulse = (dtSec: number): boolean => {
    if (snapPulseProgress >= 1) return false;
    snapPulseProgress = Math.min(1, snapPulseProgress + dtSec / 0.38);
    const ease = 1 - Math.pow(1 - snapPulseProgress, 3);
    snapPulseMesh.scale.setScalar(0.85 + ease * 2.35);
    snapPulseMat.opacity = (1 - ease) * 0.9;
    if (snapPulseProgress >= 1) {
      snapPulseMesh.visible = false;
      snapPulseMat.opacity = 0;
      return false;
    }
    return true;
  };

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
  // Subtle eyeglass frame top bridge lug & temple hinge cue so the lens reads immediately as glasses
  const frameLugMat = new MeshStandardMaterial({ color: 0x64748b, metalness: 0.85, roughness: 0.22 });
  const frameBridgeLug = new Mesh(new CylinderGeometry(0.11, 0.11, 0.72, 12), frameLugMat);
  frameBridgeLug.position.set(0, 3.88, 0);
  const frameTempleHint = new Mesh(new CylinderGeometry(0.08, 0.08, 1.45, 12), frameLugMat);
  frameTempleHint.rotation.z = Math.PI / 2;
  frameTempleHint.position.set(0.68, 3.68, -0.32);
  glassesGroup.add(glassesMesh, rimFront, rimBack, rimCenter, frameBridgeLug, frameTempleHint);
  group.add(glassesGroup);
  let lastGlassesSignature = '';

  const raysGroup = new Group();
  group.add(raysGroup);

  // Finite-distance object indicator (Scheme A): schematic position + distance label (no "//" slashes)
  const objectIndicatorGroup = new Group();
  const objPointCore = new Mesh(
    new SphereGeometry(0.32, 16, 16),
    new MeshBasicMaterial({ color: 0xfef08a, toneMapped: false }),
  );
  const objPointHalo = new Mesh(
    new TorusGeometry(0.62, 0.065, 10, 28),
    new MeshBasicMaterial({ color: 0xfde047, transparent: true, opacity: 0.9, toneMapped: false }),
  );
  let objectDistLabelSprite: Sprite | null = null;
  let lastObjectDistLabelText = '';
  objectIndicatorGroup.add(objPointCore, objPointHalo);
  objectIndicatorGroup.visible = false;
  group.add(objectIndicatorGroup);

  // Infinity object indicator: off-screen object cue positioned well inside left viewport margin
  const infinityIndicatorGroup = new Group();
  const infLabelSprite = createOpticsLabelSprite('远处物体（屏幕外）u = ∞', {
    borderHex: '#38bdf8',
    textHex: '#e0f2fe',
  });
  infLabelSprite.position.set(glassesX - 10.5, -2.5, 0);
  infinityIndicatorGroup.add(infLabelSprite);
  infinityIndicatorGroup.visible = false;
  group.add(infinityIndicatorGroup);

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
    if (!enabled) {
      prevIsSharpFocus = null;
      snapPulseProgress = 1;
      snapPulseMesh.visible = false;
      snapPulseMat.opacity = 0;
      return;
    }

    const safeEyeF =
      Number.isFinite(eyeFocalLengthCm) && eyeFocalLengthCm > 0 ? eyeFocalLengthCm : EYE_F_MAX_CM;
    const safeElong = Number.isFinite(axialElongationCm) ? axialElongationCm : 0;
    const safeGlassesF =
      Number.isFinite(glassesFocalCm) && Math.abs(glassesFocalCm) > 1e-4 ? glassesFocalCm : -20;

    // Stretch eyeball posterior wall anchored strictly at anterior limbus (x = 0.25)
    // so cornea-sclera junction stays 100% seamless while posterior pole sits at exact retinaVisX!
    const LIMBUS_X = 0.25;
    const baseLength = baseRadius * 2;
    const retinaCm = Math.max(1.5, EYE_EMMETROPIA_RETINA_CM + safeElong);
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
    // Position optic nerve cleanly at the posterior-inferior sclera wall aligned with the exact ellipsoid normal
    const nerveY = -1.75;
    const rxOuter = baseRadius * stretchX;
    const nerveRelX = rxOuter * Math.sqrt(Math.max(0, 1 - (nerveY / baseRadius) ** 2));
    const nerveWallX = anchorShiftX + rxOuter + nerveRelX;
    opticNerveGroup.position.set(nerveWallX, nerveY, 0);
    const normalX = nerveRelX / Math.max(1e-4, rxOuter * rxOuter);
    const normalY = nerveY / (baseRadius * baseRadius);
    opticNerveGroup.rotation.z = Math.atan2(normalY, normalX);

    // Update anatomy labels visibility and exact inner-wall retina label anchor
    labelsGroup.visible = showLabels;
    if (showLabels) {
      const exactRetinaX =
        anchorShiftX + baseRadius * stretchX * (1 + Math.sqrt(Math.max(0, 1 - (RETINA_ANCHOR_Y / baseRadius) ** 2))) - 0.08;
      retinaCallout.group.position.x = exactRetinaX - retinaInitialX;
      concaveCallout.group.visible = glassesEnabled && safeGlassesF < 0;
      convexCallout.group.visible = glassesEnabled && safeGlassesF > 0;
    }

    // Thicken crystalline lens via zero-GC axial scale (algebraically identical to rebuilding
    // LatheGeometry since profile X is linear in thicknessFactor, with inverse-transpose normals)
    const thicknessFactor = Math.max(0.45, Math.min(2.2, 1.0 + (EYE_F_MAX_CM - safeEyeF) * 1.85));
    if (Math.abs(thicknessFactor - lastCrystalFactor) > 0.008) {
      crystalMesh.scale.x = thicknessFactor;
      const ciliaryNodes = crystalMesh.userData.__ciliaryNodes as
        | Array<{ body: Mesh; signY: number; fibers: Mesh[] }>
        | undefined;
      if (ciliaryNodes) {
        const accomT = Math.max(0, Math.min(1, (thicknessFactor - 0.8) / 1.1));
        const lensEquatorY = 2.25;
        for (const node of ciliaryNodes) {
          // Ciliary body contracts symmetrically inward (toward optical axis) during near accommodation
          const bodyCenterY = 3.12 - accomT * 0.26;
          node.body.position.y = node.signY * bodyCenterY;
          node.body.scale.set(1.35 + accomT * 0.14, node.signY * (0.82 + accomT * 0.14), 0.72);
          const ciliaryInnerY = bodyCenterY - 0.22;
          const zonuleSpanY = Math.max(0.28, ciliaryInnerY - lensEquatorY);
          const zonuleMidY = lensEquatorY + zonuleSpanY * 0.5;
          for (const fMesh of node.fibers) {
            fMesh.scale.y = zonuleSpanY / 0.90;
            fMesh.position.y = node.signY * zonuleMidY;
          }
        }
      }
      lastCrystalFactor = thicknessFactor;
    }

    glassesGroup.visible = glassesEnabled;
    if (glassesEnabled) {
      const isConvex = safeGlassesF > 0;
      const powerStrength = Math.min(1.25, Math.max(0.35, 32 / Math.max(6, Math.abs(safeGlassesF))));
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

    // Evaluate exact ABCD physics (keep near-object floor consistent with glasses-plane ray trace d1Cm >= 2.0 cm)
    const effectiveObjectDistCm = Math.max(EYE_GLASSES_TO_H_CM + 2.0, objectDistCm);
    const evalRes = evaluateHumanEyeABCD({
      objectCoordXCm: objectAtInfinity ? Number.NEGATIVE_INFINITY : 20 - effectiveObjectDistCm,
      eyePrincipalPlaneXCm: 20,
      eyeFocalLengthCm: safeEyeF,
      axialElongationCm: safeElong,
      glassesFocalLengthCm: glassesEnabled ? safeGlassesF : null,
    });

    // Soft radial Gaussian retinal blur spot conformed cleanly just inside the posterior retina wall
    const blurVisR = Math.max(0.32, Math.min(2.8, evalRes.retinalBlurRadiusCm * VIS_SCALE * 1.45));
    focusSpot.position.set(retinaVisX - 0.14, 0, 0);
    focusSpot.scale.set(1, blurVisR, blurVisR);
    const focusSpotMat = focusSpot.material as MeshBasicMaterial;
    // Domain `evalRes.isSharpFocus` uses strict 1e-4 analytic tolerance; for slider-driven visual cue
    // (0.01 cm steps) treat |v - retina| <= 0.04 cm as visually focused on the retina (aligned with 0.28 vis marker gap).
    const isVisuallyOnRetina =
      evalRes.isSharpFocus ||
      (evalRes.vitreousImageDistCm !== null &&
        Number.isFinite(evalRes.vitreousImageDistCm) &&
        Math.abs(evalRes.vitreousImageDistCm - evalRes.retinaDistCm) <= 0.04);
    // CVD-safe pair: crisp sky-blue when sharply focused vs amber when defocused (paired with spot size & opacity)
    focusSpotMat.color.setHex(isVisuallyOnRetina ? 0x38bdf8 : 0xfbbf24);
    focusSpotMat.opacity = isVisuallyOnRetina ? 0.96 : Math.max(0.42, 0.76 - blurVisR * 0.12);
    const coreMat = focusCausticCore.material as MeshBasicMaterial;
    coreMat.opacity = isVisuallyOnRetina ? 0.92 : Math.max(0.12, 0.52 - blurVisR * 0.16);
    if (prevIsSharpFocus === false && isVisuallyOnRetina) {
      triggerSnapPulse(retinaVisX - 0.14, 0x38bdf8);
    }
    prevIsSharpFocus = isVisuallyOnRetina;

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
    // Extend infinity rays well past zoomed-out left viewport edge; for finite distance use Scheme A axis break
    const uNorm = Math.min(1, Math.max(0, (objectDistCm - 10) / 90));
    const xObjVis = glassesX - (11.5 + uNorm * 3.0);
    const xBreak = xObjVis + 3.8;
    const xStart = objectAtInfinity ? glassesX - 110 : xBreak;
    if (!objectAtInfinity) {
      objectIndicatorGroup.visible = true;
      infinityIndicatorGroup.visible = false;
      objPointCore.position.set(xObjVis, 0, 0);
      objPointHalo.position.set(xObjVis, 0, 0);
      const nextLabelText = `物距 u = ${Math.round(objectDistCm)} cm（折断示意）`;
      if (nextLabelText !== lastObjectDistLabelText) {
        if (objectDistLabelSprite) {
          objectIndicatorGroup.remove(objectDistLabelSprite);
          const mat = objectDistLabelSprite.material;
          mat.map?.dispose();
          mat.dispose();
        }
        objectDistLabelSprite = createOpticsLabelSprite(nextLabelText, {
          borderHex: '#facc15',
          textHex: '#fef08a',
        });
        objectIndicatorGroup.add(objectDistLabelSprite);
        lastObjectDistLabelText = nextLabelText;
      }
      if (objectDistLabelSprite) {
        objectDistLabelSprite.position.set(xObjVis + 2.4, -2.5, 0);
      }
    } else {
      objectIndicatorGroup.visible = false;
      infinityIndicatorGroup.visible = true;
    }
    const rawVPhys = evalRes.vitreousImageDistCm;
    const isParallelInside = rawVPhys === null || !Number.isFinite(rawVPhys);
    const trueFocusVisX = isParallelInside ? Number.POSITIVE_INFINITY : rawVPhys * VIS_SCALE;
    const isDegenerateFocus = !isParallelInside && Math.abs(trueFocusVisX) < 1e-3;
    const isVirtualInside = !isParallelInside && !isDegenerateFocus && rawVPhys < 0;
    const displayFocusVisX = !isParallelInside
      ? Math.max(-22, Math.min(retinaVisX + 7.5, trueFocusVisX))
      : retinaVisX + 20;

    // Show crisp focal-point convergence marker whenever a real focus lies clearly in front of or behind the retina
    // and stays within the rendered ray-extension clip range (retinaVisX + 7.5).
    if (
      !isVisuallyOnRetina &&
      !isParallelInside &&
      !isDegenerateFocus &&
      !isVirtualInside &&
      trueFocusVisX <= retinaVisX + 7.5 &&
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

    // Choose incident ray heights so all 5 rays stay inside the anatomical pupil aperture (1.18 vis)
    // across the full slider range (±6..±100 cm glasses & 10..∞ cm object distance) without jumping
    // on the left when toggling glasses.
    const rayYs = [-0.9, -0.45, 0, 0.45, 0.9];
    // Physically consistent uniform ray color from object -> glasses -> eye -> retina
    const rayHex = 0xfde047;
    const d1Cm = effectiveObjectDistCm - EYE_GLASSES_TO_H_CM;
    const P_g = glassesEnabled && Math.abs(safeGlassesF) > 1e-3 ? 1 / safeGlassesF : 0;
    const invD1 = objectAtInfinity ? 0 : 1 / d1Cm;

    // Forward ray tracing with FIXED incident rays at the glasses plane (yAtGlasses = y0):
    // putting on or removing glasses NEVER shifts the incoming rays on the left!
    const IRIS_X = 0.25;
    const PUPIL_INNER_R_VIS = 1.18;
    for (const yAtGlasses of rayYs) {
      const mIn = (yAtGlasses * invD1) / VIS_SCALE;
      const yStart = objectAtInfinity ? yAtGlasses : yAtGlasses - mIn * (glassesX - xStart);

      const mAfterG = glassesEnabled ? mIn - (yAtGlasses * P_g) / VIS_SCALE : mIn;
      const yH = yAtGlasses + mAfterG * (0 - glassesX);
      const yAtIris = yAtGlasses + mAfterG * (IRIS_X - glassesX);

      const pStart = new Vector3(xStart, yStart, 0);
      const pGlass = new Vector3(glassesX, yAtGlasses, 0);
      const pLens = new Vector3(0, yH, 0);

      if (!objectAtInfinity) {
        addDashedSeg(new Vector3(xObjVis, 0, 0), pStart, rayHex);
      }

      if (Math.abs(yAtIris) > PUPIL_INNER_R_VIS) {
        // Ray hits opaque iris outside the pupil aperture: stop cleanly at the anterior iris surface
        const pIris = new Vector3(IRIS_X, yAtIris, 0);
        if (glassesEnabled) {
          addSeg(pStart, pGlass, rayHex, 0.082);
          addSeg(pGlass, pIris, rayHex, 0.082);
        } else {
          addSeg(pStart, pIris, rayHex, 0.082);
        }
        continue;
      }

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
      const inst = obj as { isInstancedMesh?: boolean; dispose?: () => void };
      if (inst.isInstancedMesh && typeof inst.dispose === 'function') {
        inst.dispose();
      }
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
  return { group, labelsGroup, update, stepSnapPulse, dispose };
}
