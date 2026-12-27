/**
 * Photographic PBR 3D optical-bench apparatus builder (Three.js 0.187.0).
 *
 * Modeled faithfully after the standard Chinese junior-high twin-rail chrome optical bench
 * (`references/凸透镜/光具座.webp`):
 *   - Twin polished chrome stainless-steel parallel guide rods + cast aluminum end pedestals
 *   - Slanted front matte-black laser-etched centimeter/millimeter ruler (4096×256, zero distortion)
 *   - Die-cast silver aluminum saddle carriages with red vernier index pointer, brass thumbscrew shaft,
 *     and knurled black locking knob
 *   - Cream-white rounded F-LED lamp box with vivid red 24-chip SMD "F" & red-black rocker switch
 *   - Matte-black precision optical lens mount + physical biconvex glass lens
 *   - Clean rimless rounded white matte screen (white clip clamp) & translucent frosted glass screen
 *
 * Units: 1 scene unit = 1 cm (matches `src/domain/optics/` directly).
 */

import {
  AdditiveBlending,
  BoxGeometry,
  CanvasTexture,
  CylinderGeometry,
  DoubleSide,
  ExtrudeGeometry,
  FrontSide,
  Group,
  LatheGeometry,
  Line,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  Shape,
  SRGBColorSpace,
  SphereGeometry,
  TorusGeometry,
  Vector2,
  type Texture,
} from 'three';
import {
  BENCH_MAX_X_CM,
  BENCH_MIN_X_CM,
  CANDLE_FLAME_HEIGHT_CM,
  CANDLE_FLAME_MAX_RADIUS_CM,
  F_LED_CHIPS,
  SCREEN_SIZE_CM,
} from '../../domain/optics/presets';
import { EYE_EMMETROPIA_RETINA_CM } from '../../domain/optics/humanEyeEngine';
import type { OcclusionClippedRay } from '../../domain/optics/principalRayOcclusion';
import type { PointSourceFanRay3D } from '../../domain/optics/thinLens3d';
import { createBenchRaysController } from './benchRaysBuilder';
import { createAnatomicalEyeballParts } from './humanEyeRig';
import {
  buildBiconvexGlassGeometry,
  createFLedLampAssembly,
  createLensBarrelMaterial,
  createOpticalAxisLine,
  createOpticalGlassMaterial,
  createRoundedRectShape,
  createSharedFocalMarker,
  HALF_CARD_HEIGHT_CM,
} from './sharedOpticsPrimitives';
import { disposeObject } from '../ThreeSceneHost';

export const BENCH_RAIL_TOP_Y = -10.5;
export const BENCH_LENGTH_CM = BENCH_MAX_X_CM - BENCH_MIN_X_CM; // 105 cm
export const BENCH_CENTER_X_CM = 0.5 * (BENCH_MIN_X_CM + BENCH_MAX_X_CM); // +2.5 cm
const RULER_PAD_CM = 3.0;
const RULER_TOTAL_LENGTH_CM = BENCH_LENGTH_CM + RULER_PAD_CM * 2;
const RULER_FACE_HEIGHT_CM = 2.6;

/**
 * Generates an undistorted, matte-black anodized aluminum ruler texture with crisp white
 * laser-etched markings (faithful to `references/凸透镜/光具座.webp`).
 */
export function createBenchRulerTexture(widthPx: 2048 | 4096 = 4096): CanvasTexture {
  const heightPx = 256;
  const canvas = document.createElement('canvas');
  canvas.width = widthPx;
  canvas.height = heightPx;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    // Deep obsidian-navy anodized aluminum ruler bar
    const grad = ctx.createLinearGradient(0, 0, 0, heightPx);
    grad.addColorStop(0, '#1e293b');
    grad.addColorStop(0.22, '#0f172a');
    grad.addColorStop(0.85, '#090e1a');
    grad.addColorStop(1, '#172033');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, widthPx, heightPx);

    // Crisp satin silver top highlight edge
    ctx.fillStyle = 'rgba(226, 232, 240, 0.28)';
    ctx.fillRect(0, 0, widthPx, 5);

    const pxPerCm = widthPx / RULER_TOTAL_LENGTH_CM;
    const physicalAspect = RULER_TOTAL_LENGTH_CM / RULER_FACE_HEIGHT_CM;
    const canvasAspect = widthPx / heightPx;
    const xScaleComp = canvasAspect / physicalAspect;

    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';

    for (let cm = BENCH_MIN_X_CM; cm <= BENCH_MAX_X_CM; cm++) {
      const xPx = (cm - BENCH_MIN_X_CM + RULER_PAD_CM) * pxPerCm;
      const isZero = cm === 0;
      const isMajor10 = cm % 10 === 0;
      const isMid5 = cm % 5 === 0;

      ctx.strokeStyle = isZero
        ? '#38bdf8'
        : isMajor10
          ? '#f8fafc'
          : isMid5
            ? '#cbd5e1'
            : '#94a3b8';
      ctx.lineWidth = isZero ? 4.5 : isMajor10 ? 3.2 : isMid5 ? 2 : 1.5;

      const tickH = isZero ? 94 : isMajor10 ? 80 : isMid5 ? 52 : 30;
      ctx.beginPath();
      ctx.moveTo(xPx, 8);
      ctx.lineTo(xPx, 8 + tickH);
      ctx.stroke();

      if (isMajor10) {
        ctx.save();
        ctx.translate(xPx, 100);
        ctx.scale(xScaleComp, 1);
        ctx.font = '700 108px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
        ctx.fillStyle = isZero ? '#38bdf8' : '#f8fafc';
        const label = isZero ? '0' : `${cm > 0 ? '+' : ''}${cm}`;
        ctx.fillText(label, 0, 0);
        ctx.restore();
      }
    }

    ctx.save();
    ctx.translate(widthPx - 78, 126);
    ctx.scale(xScaleComp, 1);
    ctx.font = '700 72px sans-serif';
    ctx.fillStyle = '#94a3b8';
    ctx.fillText('cm', 0, 0);
    ctx.restore();
  }

  const tex = new CanvasTexture(canvas);
  tex.colorSpace = SRGBColorSpace;
  tex.anisotropy = 16;
  tex.needsUpdate = true;
  return tex;
}

export interface OpticalBenchRig {
  readonly root: Group;
  /** Always-on-top focal beacons (rendered in final overlay pass so Pass-2 3D images never occlude F / 2F!). */
  readonly focalOverlayGroup: Group;
  readonly rulerMesh: Mesh;
  readonly focalMarkers: {
    readonly f1: Group;
    readonly f2: Group;
    readonly twoF1: Group;
    readonly twoF2: Group;
  };
  readonly lensAssembly: {
    readonly group: Group;
    readonly glassMesh: Mesh;
    readonly rimMesh: Mesh;
    readonly bossMesh: Mesh;
    readonly eyeLensGroup: Group;
    readonly stemMesh: Mesh;
    readonly dragHitbox: Mesh;
  };
  readonly sourceAssembly: {
    readonly group: Group;
    readonly stemMesh: Mesh;
    readonly fLedGroup: Group;
    readonly candleGroup: Group;
    readonly candleSaucerMesh: Mesh;
    readonly candleWaxMesh: Mesh;
    readonly candleWickMesh: Mesh;
    readonly candleFlameGroup: Group;
    readonly pointBulbGroup: Group;
    readonly uniformDiskGroup: Group;
    readonly uniformDiskFace: Mesh;
    readonly dragHitbox: Mesh;
  };
  readonly screenAssembly: {
    readonly group: Group;
    readonly stemMesh: Mesh;
    readonly frameGroup: Group;
    readonly frontFace: Mesh;
    readonly rearFace: Mesh;
    readonly backPlate: Mesh;
    readonly dragHitbox: Mesh;
  };
  readonly occluderAssembly: {
    readonly group: Group;
    readonly carriageGroup: Group;
    readonly stemMesh: Mesh;
    readonly halfCardGroup: Group;
    readonly oneShapeGroup: Group;
    readonly dragHitbox: Mesh;
  };
  readonly virtualImageGroup: Group;
  readonly spatialImage: {
    readonly group: Group;
    readonly fLedGroup: Group;
    readonly candleGroup: Group;
    readonly candleSaucerMesh: Mesh;
    readonly candleWaxMesh: Mesh;
    readonly candleWickMesh: Mesh;
    readonly candleFlameGroup: Group;
    readonly setOpacity: (opacity: number) => void;
    readonly setVirtualStyle: (isVirtual: boolean) => void;
    /** Multiplies the current style's opacities (1 = full aperture); see ConvexLensCanvas, lens-plane occluder. */
    readonly setOcclusionDim: (factor: number) => void;
    readonly isVirtualStyle: () => boolean;
  };
  readonly imagePointMarker: Group;
  readonly reversibilityGhostGroup: Group;
  readonly raysGroup: Group;
  readonly coneGroup: Group;
  readonly blindZoneGroup: Group;
  readonly principalAxisLine: Line;
  updateLensGeometry: (focalLengthCm: number, lensRadiusCm: number) => void;
  updateEyeLensModel: (enabled: boolean, retinaDistCm: number, lensOffsetYCm: number) => void;
  updateFocalMarkers: (
    focalLengthCm: number,
    lensXCm?: number,
    lensOffsetYCm?: number,
    imageSideScale?: number,
  ) => void;
  setFocalBeaconsDepthTest: (depthTest: boolean) => void;
  updatePrincipalRays: (
    rays: readonly OcclusionClippedRay[],
    screenXCm: number,
    isFrosted: boolean,
    visible: boolean,
    screenOffsetYCm?: number,
    reverseRays?: boolean,
  ) => void;
  updatePointSourceRays: (params: {
    rays: readonly PointSourceFanRay3D[];
    objectDistanceCm: number;
    sourceYCm: number;
    focalLengthCm: number;
    lensOffsetYCm: number;
    screenXCm: number;
    screenOffsetYCm: number;
    occluderMode: number;
    occluderXCm: number;
    occluderOffsetYCm: number;
    visible: boolean;
    reverseRays?: boolean;
  }) => void;
  updateExtendedDiskBoundaryRays: (params: {
    objectDistanceCm: number;
    sourceYCm: number;
    sourceRadiusCm: number;
    lensRadiusCm: number;
    lensOffsetYCm: number;
    focalLengthCm: number;
    screenXCm: number;
    occluderMode: number;
    occluderXCm: number;
    occluderOffsetYCm: number;
    visible: boolean;
    reverseRays?: boolean;
  }) => void;
  updateOccluderEdgeRays: (params: {
    objectDistanceCm: number;
    srcMinYCm: number;
    srcMaxYCm: number;
    occluderXCm: number;
    edgeYCm: number;
    lensRadiusCm: number;
    lensOffsetYCm: number;
    focalLengthCm: number;
    screenXCm: number;
    maxRays: number;
    visible: boolean;
  }) => void;
  updateCollimatedRays: (
    objectDistanceCm: number,
    lensRadiusCm: number,
    lensOffsetYCm: number,
    focalLengthCm: number,
    screenXCm: number,
    occluderMode: number,
    occluderXCm: number,
    occluderOffsetYCm: number,
    rayLevel: number,
  ) => void;
  updateCollimatedBeam: (
    lensRadiusCm: number,
    lensOffsetYCm: number,
    focalLengthCm: number,
    screenXCm: number,
    visible: boolean,
    occluderMode?: number,
    occluderXCm?: number,
    occluderOffsetYCm?: number,
  ) => void;
  updateLightCone: (
    objectDistanceCm: number,
    objectTipYCm: number,
    lensRadiusCm: number,
    lensOffsetYCm: number,
    focalLengthCm: number,
    screenXCm: number,
    visible: boolean,
    occluderMode?: number,
    occluderXCm?: number,
    occluderOffsetYCm?: number,
    sourceRadiusCm?: number,
  ) => void;
  updateOcclusionBlindZone: (params: {
    occluderMode: number;
    occluderXCm: number;
    occluderOffsetYCm: number;
    lensRadiusCm: number;
    lensOffsetYCm: number;
    visible: boolean;
  }) => void;
  dispose: () => void;
}

/**
 * Precision single-rail anodized-aluminum saddle carriage straddling the centered mono-rail,
 * with role-colored accent stripe, luminous red vernier index pointer flush with the ruler directly
 * beneath the optical axis (zero parallax), brass stem, and anodized knurled locking knob.
 */
function createSingleRailSaddleCarriage(accentHex: number): Group {
  const g = new Group();

  const titaniumAlumMat = new MeshStandardMaterial({
    color: 0xd8e2ee,
    metalness: 0.76,
    roughness: 0.24,
  });
  const accentMat = new MeshStandardMaterial({
    color: accentHex,
    metalness: 0.52,
    roughness: 0.28,
  });
  const brassMat = new MeshStandardMaterial({
    color: 0xe0b263,
    metalness: 0.88,
    roughness: 0.2,
  });
  const knurledDarkMat = new MeshStandardMaterial({
    color: 0x1a2230,
    metalness: 0.35,
    roughness: 0.5,
  });
  const redIndexMat = new MeshBasicMaterial({ color: 0xff3b30, toneMapped: false });

  // Compact CNC aluminum saddle riding directly on the centered single rail (z in [-1.15, +1.15])
  const bridge = new Mesh(new BoxGeometry(3.2, 1.15, 2.3), titaniumAlumMat);
  bridge.position.set(0, BENCH_RAIL_TOP_Y + 0.35, 0);
  g.add(bridge);

  // Sleek anodized role accent band along the front edge
  const accentBand = new Mesh(new BoxGeometry(3.24, 0.26, 0.16), accentMat);
  accentBand.position.set(0, BENCH_RAIL_TOP_Y + 0.78, 1.12);
  g.add(accentBand);

  // Compact front vernier pointer lip reaching straight down to the vertical ruler at z = +0.78
  const pointerLip = new Mesh(new BoxGeometry(0.92, 0.72, 0.42), titaniumAlumMat);
  pointerLip.position.set(0, BENCH_RAIL_TOP_Y - 0.14, 0.96);
  g.add(pointerLip);

  const redIndex = new Mesh(new BoxGeometry(0.18, 0.72, 0.14), redIndexMat);
  redIndex.position.set(0, BENCH_RAIL_TOP_Y - 0.14, 1.18);
  g.add(redIndex);

  // Center cylindrical post boss + role-colored collar ring
  const postBoss = new Mesh(new CylinderGeometry(0.72, 0.8, 1.9, 28), titaniumAlumMat);
  postBoss.position.set(0, BENCH_RAIL_TOP_Y + 1.85, 0);
  g.add(postBoss);

  const collarRing = new Mesh(new CylinderGeometry(0.78, 0.78, 0.32, 28), accentMat);
  collarRing.position.set(0, BENCH_RAIL_TOP_Y + 2.68, 0);
  g.add(collarRing);

  // Side-mounted brass threaded shaft + dark knurled locking knob
  const brassScrew = new Mesh(new CylinderGeometry(0.18, 0.18, 1.15, 16), brassMat);
  brassScrew.rotation.z = Math.PI / 2;
  brassScrew.position.set(1.15, BENCH_RAIL_TOP_Y + 2.1, 0);
  g.add(brassScrew);

  const blackKnob = new Mesh(new CylinderGeometry(0.6, 0.6, 0.8, 24), knurledDarkMat);
  blackKnob.rotation.z = Math.PI / 2;
  blackKnob.position.set(1.92, BENCH_RAIL_TOP_Y + 2.1, 0);
  g.add(blackKnob);

  return g;
}

export function buildOpticalBenchRig(
  screenFrontTexture: Texture,
  rulerWidthPx: 2048 | 4096 = 4096,
): OpticalBenchRig {
  const root = new Group();
  const focalOverlayGroup = new Group();

  // 0. Refined Matte Charcoal Optical Lab Tabletop (low albedo + low envMapIntensity resists studio key washout)
  const benchTableMat = new MeshStandardMaterial({
    color: 0x090b0f,
    roughness: 0.94,
    metalness: 0.0,
    envMapIntensity: 0.08,
  });
  const tableTop = new Mesh(new BoxGeometry(195, 1.4, 80), benchTableMat);
  tableTop.position.set(BENCH_CENTER_X_CM, BENCH_RAIL_TOP_Y - 5.1, 0);
  root.add(tableTop);

  // 1. Precision Single-Rail Anodized Optical Bench centered strictly under the optical axis (z = 0)
  //    so the vertical laser-etched ruler sits at z = +0.78 cm with near-zero perspective parallax!
  const chromeRodMat = new MeshStandardMaterial({
    color: 0xf1f5f9,
    metalness: 0.96,
    roughness: 0.08,
  });
  const gunmetalEndMat = new MeshStandardMaterial({
    color: 0x263244,
    metalness: 0.72,
    roughness: 0.28,
  });
  const satinSilverMat = new MeshStandardMaterial({
    color: 0xd8e2ee,
    metalness: 0.78,
    roughness: 0.24,
  });
  const blackAnodizedMat = new MeshStandardMaterial({
    color: 0x151c28,
    metalness: 0.48,
    roughness: 0.38,
  });

  // Extruded anodized single-rail core beam centered directly under the optical axis (z = 0)
  const monoRailBeam = new Mesh(
    new BoxGeometry(RULER_TOTAL_LENGTH_CM + 2.2, RULER_FACE_HEIGHT_CM + 0.36, 1.48),
    blackAnodizedMat,
  );
  monoRailBeam.position.set(BENCH_CENTER_X_CM, BENCH_RAIL_TOP_Y - 1.38, 0);
  root.add(monoRailBeam);

  // Brushed satin-aluminum upper guide shoulder
  const railShoulder = new Mesh(
    new BoxGeometry(RULER_TOTAL_LENGTH_CM + 2.2, 0.26, 1.62),
    satinSilverMat,
  );
  railShoulder.position.set(BENCH_CENTER_X_CM, BENCH_RAIL_TOP_Y - 0.04, 0);
  root.add(railShoulder);

  // Centered polished chrome top guide rod (z = 0)
  const centerRod = new Mesh(
    new CylinderGeometry(0.42, 0.42, RULER_TOTAL_LENGTH_CM + 2.4, 28),
    chromeRodMat,
  );
  centerRod.rotation.z = Math.PI / 2;
  centerRod.position.set(BENCH_CENTER_X_CM, BENCH_RAIL_TOP_Y + 0.22, 0);
  root.add(centerRod);

  // Compact gunmetal end pedestals outside the padded ruler (zero -50/+50 clipping)
  for (const endX of [BENCH_MIN_X_CM - RULER_PAD_CM - 1.4, BENCH_MAX_X_CM + RULER_PAD_CM + 1.4]) {
    const endBlock = new Mesh(new BoxGeometry(2.5, 3.2, 2.4), gunmetalEndMat);
    endBlock.position.set(endX, BENCH_RAIL_TOP_Y - 1.15, 0);
    root.add(endBlock);

    const endCap = new Mesh(new BoxGeometry(2.58, 0.34, 2.52), satinSilverMat);
    endCap.position.set(endX, BENCH_RAIL_TOP_Y + 0.56, 0);
    root.add(endCap);

    const legLeft = new Mesh(new BoxGeometry(2.1, 3.4, 1.1), gunmetalEndMat);
    legLeft.position.set(endX, BENCH_RAIL_TOP_Y - 3.05, -1.65);
    legLeft.rotation.x = -0.24;
    const legRight = new Mesh(new BoxGeometry(2.1, 3.4, 1.1), gunmetalEndMat);
    legRight.position.set(endX, BENCH_RAIL_TOP_Y - 3.05, 1.65);
    legRight.rotation.x = 0.24;
    root.add(legLeft, legRight);
  }

  // Vertical obsidian-navy front ruler directly on the mono-rail face (z = +0.76 cm, right beneath the optical axis!)
  const rulerTex = createBenchRulerTexture(rulerWidthPx);
  const rulerMesh = new Mesh(
    new PlaneGeometry(RULER_TOTAL_LENGTH_CM, RULER_FACE_HEIGHT_CM),
    new MeshStandardMaterial({
      map: rulerTex,
      metalness: 0.18,
      roughness: 0.36,
    }),
  );
  rulerMesh.position.set(BENCH_CENTER_X_CM, BENCH_RAIL_TOP_Y - 1.38, 0.76);
  root.add(rulerMesh);

  // Crisp dashed optical axis reference line (shared primitive)
  const principalAxisLine = createOpticalAxisLine(BENCH_MIN_X_CM, BENCH_MAX_X_CM);
  root.add(principalAxisLine);

  // High-contrast focal beacons (shared primitive, rendered in final overlay pass)
  const makeFocalMarker = (kind: 'F' | '2F'): Group => {
    const { group: grp, axisBeacon } = createSharedFocalMarker({
      kind,
      stemBottomY: BENCH_RAIL_TOP_Y - 0.05,
      badgeY: BENCH_RAIL_TOP_Y - 3.2,
      badgeZ: 0.82,
      badgeSize: [3.4, 1.65],
      alwaysOnTop: true,
    });
    focalOverlayGroup.add(axisBeacon);
    root.add(grp);
    return grp;
  };

  // High-contrast textbook F (electric cyan) & 2F (vivid warm orange-gold) markers with dark outline halos
  const focalMarkers = {
    f1: makeFocalMarker('F'),
    f2: makeFocalMarker('F'),
    twoF1: makeFocalMarker('2F'),
    twoF2: makeFocalMarker('2F'),
  };

  // 2. Convex Lens Assembly (x = 0, anodized dark-titanium precision barrel + sapphire-cyan carriage)
  const lensGroup = new Group();
  const lensCarriage = createSingleRailSaddleCarriage(0x0ea5e9);
  lensGroup.add(lensCarriage);

  const stemMesh = new Mesh(new CylinderGeometry(0.28, 0.28, 1.0, 20), chromeRodMat);
  stemMesh.scale.set(1, 3.2, 1);
  stemMesh.position.set(0, BENCH_RAIL_TOP_Y + 2.8 + 1.6, 0);
  lensGroup.add(stemMesh);

  const glassMat = createOpticalGlassMaterial();
  const glassMesh = new Mesh(buildBiconvexGlassGeometry(10, 4.0), glassMat);
  lensGroup.add(glassMesh);

  const lensBarrelMat = createLensBarrelMaterial();
  // Thick realistic optical barrel (just like 光具座.webp)
  const rimMesh = new Mesh(new TorusGeometry(4.15, 0.34, 20, 64), lensBarrelMat);
  rimMesh.rotation.y = Math.PI / 2;
  lensGroup.add(rimMesh);

  const lensBoss = new Mesh(new BoxGeometry(0.85, 0.9, 0.85), lensBarrelMat);
  lensBoss.position.set(0, -4.55, 0);
  lensGroup.add(lensBoss);

  // 2b. Compact Cutaway Human-Eye Lens Model (shown in Mode B when focalLengthCm <= 2.2 cm, e.g. 1.7 cm eye!)
  //     Reuses the SINGLE canonical `createAnatomicalEyeballParts` factory so Mode B and Mode C share
  //     the exact same sclera, choroid, retina, cornea, iris, ciliary body, zonules, and optic nerve!
  const eyeLensGroup = new Group();
  const modeBEyeScale = 1 / 5.2; // 1:1 physical cm scale (baseLength ≈ EYE_EMMETROPIA_RETINA_CM = 2.27 cm)
  const modeBEyeCrystalOffsetCm = 1.25 * modeBEyeScale; // ≈ 0.2404 cm: crystalline lens center to anterior base
  const modeBEyeParts = createAnatomicalEyeballParts(modeBEyeScale);
  // Shift slightly so the crystalline lens center (x = 1.25 * modeBEyeScale ≈ 0.24 cm) aligns strictly at x = 0
  modeBEyeParts.root.position.set(-modeBEyeCrystalOffsetCm, 0, 0);
  eyeLensGroup.add(modeBEyeParts.root);
  eyeLensGroup.visible = false;
  lensGroup.add(eyeLensGroup);

  const lensDragHitbox = new Mesh(
    new BoxGeometry(3.6, 12, 9.5),
    new MeshBasicMaterial({ visible: false }),
  );
  lensDragHitbox.userData.dragTarget = 'lens';
  lensGroup.add(lensDragHitbox);

  root.add(lensGroup);

  // 3. Source Assembly (moves along x = -u, amber-gold carriage)
  const sourceGroup = new Group();
  sourceGroup.add(createSingleRailSaddleCarriage(0xf59e0b));

  // Stem height dynamically scaled in ConvexLensCanvas so it ALWAYS terminates cleanly under the lamp housing (zero clipping!)
  const sourceStem = new Mesh(new CylinderGeometry(0.28, 0.28, 1.0, 20), chromeRodMat);
  sourceStem.scale.set(1, 6.2, 1);
  sourceStem.position.set(0, BENCH_RAIL_TOP_Y + 2.8 + 3.1, 0);
  sourceGroup.add(sourceStem);

  // 3a. Precision Anodized Graphite F-LED Housing with Brushed-Silver Front Bezel & Vivid Crimson SMD "F"
  const fLedGroup = createFLedLampAssembly();
  sourceGroup.add(fLedGroup);

  // Helper: realistic tapered teardrop flame LatheGeometry (y in [0, height])
  const buildTeardropFlameGeo = (height: number, maxRadius: number): LatheGeometry => {
    const pts: Vector2[] = [];
    const segs = 20;
    for (let i = 0; i <= segs; i++) {
      const t = i / segs;
      const y = t * height;
      // Full rounded base tapering smoothly to a crisp pointed flame tip
      const r = Math.max(0.001, maxRadius * Math.sin(Math.PI * Math.pow(t, 0.72)) * (1 - 0.35 * t));
      pts.push(new Vector2(r, y));
    }
    const geo = new LatheGeometry(pts, 24);
    geo.computeVertexNormals();
    return geo;
  };

  // 3b. Realistic Wax Candle (brass saucer + warm-top ivory wax + charred wick + layered teardrop flame)
  const candleGroup = new Group();
  const brassSaucer = new Mesh(
    new CylinderGeometry(1.5, 1.2, 0.35, 28),
    new MeshStandardMaterial({ color: 0xd4a359, metalness: 0.85, roughness: 0.25 }),
  );
  brassSaucer.position.set(0, -4.35, 0);
  candleGroup.add(brassSaucer);

  // Subtle top-lit warm wax gradient texture so the candle body looks softly illuminated near the flame
  const bodyWaxCanvas = document.createElement('canvas');
  bodyWaxCanvas.width = 16;
  bodyWaxCanvas.height = 128;
  const bwCtx = bodyWaxCanvas.getContext('2d');
  if (bwCtx) {
    const bwGrad = bwCtx.createLinearGradient(0, 0, 0, 128);
    bwGrad.addColorStop(0.0, '#fff7ed');
    bwGrad.addColorStop(0.16, '#fed7aa');
    bwGrad.addColorStop(0.45, '#f5efe6');
    bwGrad.addColorStop(1.0, '#e7e0d6');
    bwCtx.fillStyle = bwGrad;
    bwCtx.fillRect(0, 0, 16, 128);
  }
  const bodyWaxTex = new CanvasTexture(bodyWaxCanvas);
  bodyWaxTex.colorSpace = SRGBColorSpace;
  bodyWaxTex.needsUpdate = true;

  const candleWaxMesh = new Mesh(
    new CylinderGeometry(0.66, 0.72, 1, 28),
    new MeshStandardMaterial({
      map: bodyWaxTex,
      roughness: 0.42,
      metalness: 0.0,
    }),
  );
  candleGroup.add(candleWaxMesh);

  const candleWickMesh = new Mesh(
    new CylinderGeometry(0.042, 0.042, 0.34, 10),
    new MeshStandardMaterial({ color: 0x111827, roughness: 0.95 }),
  );
  candleGroup.add(candleWickMesh);

  const candleFlameGroup = new Group();
  const outerFlame = new Mesh(
    buildTeardropFlameGeo(CANDLE_FLAME_HEIGHT_CM, CANDLE_FLAME_MAX_RADIUS_CM),
    new MeshBasicMaterial({ color: 0xff6b00, transparent: true, opacity: 0.90, depthWrite: false }),
  );
  outerFlame.position.set(0, 0.02, 0);
  outerFlame.renderOrder = 1;
  const innerFlame = new Mesh(
    buildTeardropFlameGeo(CANDLE_FLAME_HEIGHT_CM * 0.62, CANDLE_FLAME_MAX_RADIUS_CM * 0.56),
    new MeshBasicMaterial({ color: 0xfff6c2, transparent: true, opacity: 0.98, depthWrite: false }),
  );
  innerFlame.position.set(0, 0.2, 0);
  innerFlame.renderOrder = 2;
  const blueBase = new Mesh(
    buildTeardropFlameGeo(CANDLE_FLAME_HEIGHT_CM * 0.24, CANDLE_FLAME_MAX_RADIUS_CM * 0.53),
    new MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.78, depthWrite: false }),
  );
  blueBase.position.set(0, 0.0, 0);
  blueBase.renderOrder = 3;
  candleFlameGroup.add(outerFlame, innerFlame, blueBase);
  candleGroup.add(candleFlameGroup);
  candleGroup.visible = false;
  sourceGroup.add(candleGroup);

  // 3c. Miniature Lab Point Light Bulb (filament strictly centered at y = 0 on the principal axis)
  const pointBulbGroup = new Group();
  const bulbGlassMat = new MeshStandardMaterial({
    color: 0xfffbeb,
    roughness: 0.08,
    metalness: 0.05,
    transparent: true,
    opacity: 0.34,
    depthWrite: false,
  });
  const bulbGlobe = new Mesh(new SphereGeometry(1.05, 28, 20), bulbGlassMat);
  bulbGlobe.renderOrder = 3;
  pointBulbGroup.add(bulbGlobe);

  const bulbNeck = new Mesh(new CylinderGeometry(0.62, 0.56, 0.52, 24), bulbGlassMat);
  bulbNeck.position.set(0, -1.04, 0);
  bulbNeck.renderOrder = 3;
  pointBulbGroup.add(bulbNeck);

  // Glowing warm-white tungsten filament core centered strictly at (0, 0, 0)
  const filamentCore = new Mesh(
    new SphereGeometry(0.27, 18, 14),
    new MeshBasicMaterial({ color: 0xfffbeb, toneMapped: false }),
  );
  filamentCore.renderOrder = 1;
  pointBulbGroup.add(filamentCore);

  const filamentHalo = new Mesh(
    new SphereGeometry(0.58, 18, 14),
    new MeshBasicMaterial({
      color: 0xffd166,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
      blending: AdditiveBlending,
      toneMapped: false,
    }),
  );
  filamentHalo.renderOrder = 2;
  pointBulbGroup.add(filamentHalo);

  // Thin internal lead wires supporting the filament
  const wireMat = new MeshStandardMaterial({ color: 0x94a3b8, metalness: 0.9, roughness: 0.2 });
  for (const dz of [-0.18, 0.18]) {
    const leadWire = new Mesh(new CylinderGeometry(0.032, 0.032, 1.15, 8), wireMat);
    leadWire.position.set(0, -0.58, dz);
    pointBulbGroup.add(leadWire);
  }

  // Brass E10 screw collar
  const brassSocketMat = new MeshStandardMaterial({ color: 0xd4a359, metalness: 0.86, roughness: 0.24 });
  const bulbCollar = new Mesh(new CylinderGeometry(0.60, 0.58, 0.68, 28), brassSocketMat);
  bulbCollar.position.set(0, -1.52, 0);
  pointBulbGroup.add(bulbCollar);

  // Matte-black lab bakelite lamp holder base with red/black binding posts
  const bakeliteBase = new Mesh(new CylinderGeometry(0.86, 0.94, 0.62, 28), blackAnodizedMat);
  bakeliteBase.position.set(0, -2.14, 0);
  pointBulbGroup.add(bakeliteBase);

  const postPos = new Mesh(
    new CylinderGeometry(0.14, 0.14, 0.36, 14),
    new MeshStandardMaterial({ color: 0xdc2626, roughness: 0.35 }),
  );
  postPos.rotation.x = Math.PI / 2;
  postPos.position.set(0, -2.12, 0.92);
  const postNeg = new Mesh(
    new CylinderGeometry(0.14, 0.14, 0.36, 14),
    new MeshStandardMaterial({ color: 0x1e293b, roughness: 0.4 }),
  );
  postNeg.rotation.x = Math.PI / 2;
  postNeg.position.set(0, -2.12, -0.92);
  pointBulbGroup.add(postPos, postNeg);

  pointBulbGroup.visible = false;
  sourceGroup.add(pointBulbGroup);

  // 3d. Wide Uniform Backlight Softbox (Preset B1 / B2 / B3)
  const uniformDiskGroup = new Group();
  const lampHousing = new Mesh(
    new CylinderGeometry(6.35, 6.1, 1.4, 48),
    blackAnodizedMat,
  );
  lampHousing.rotation.z = Math.PI / 2;
  lampHousing.position.set(-0.75, 0, 0);
  uniformDiskGroup.add(lampHousing);

  const uniformDiskFace = new Mesh(
    new CylinderGeometry(6.0, 6.0, 0.12, 48),
    new MeshBasicMaterial({ color: 0xf8fafc }),
  );
  uniformDiskFace.rotation.z = Math.PI / 2;
  uniformDiskFace.position.set(0.02, 0, 0);
  uniformDiskGroup.add(uniformDiskFace);
  uniformDiskGroup.visible = false;
  sourceGroup.add(uniformDiskGroup);

  const sourceDragHitbox = new Mesh(
    new BoxGeometry(4.5, 16, 8),
    new MeshBasicMaterial({ visible: false }),
  );
  sourceDragHitbox.position.set(0, -1, 0);
  sourceDragHitbox.userData.dragTarget = 'source';
  sourceGroup.add(sourceDragHitbox);
  root.add(sourceGroup);

  // 4. Precision Anodized-Bezel White Matte Screen / Frosted Glass Screen (emerald carriage)
  const screenGroup = new Group();
  screenGroup.add(createSingleRailSaddleCarriage(0x10b981));

  const screenStem = new Mesh(new CylinderGeometry(0.28, 0.28, 1.0, 20), chromeRodMat);
  screenStem.scale.set(1, 1.0, 1);
  screenStem.position.set(0, BENCH_RAIL_TOP_Y + 2.8 + 0.5, 0);
  screenGroup.add(screenStem);

  const screenFrameGroup = new Group();

  // Clean white plastic bottom clamp holding the rimless screen plate (like 光具座.webp)
  const whiteClamp = new Mesh(
    new BoxGeometry(0.85, 1.35, 1.6),
    new MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.38, metalness: 0.05 }),
  );
  whiteClamp.position.set(0, -SCREEN_SIZE_CM * 0.5 - 0.1, 0);
  screenFrameGroup.add(whiteClamp);

  // Thin crisp white/silver perimeter rim (only 0.18 cm thick so screen looks clean & rimless)
  const rimEdgeMat = new MeshStandardMaterial({
    color: 0xe2e8f0,
    roughness: 0.35,
    metalness: 0.15,
  });
  const halfS = SCREEN_SIZE_CM * 0.5;
  const edgeT = 0.18;
  const topEdge = new Mesh(new BoxGeometry(0.28, edgeT, SCREEN_SIZE_CM + edgeT * 2), rimEdgeMat);
  topEdge.position.set(0, halfS + edgeT * 0.5, 0);
  const botEdge = topEdge.clone();
  botEdge.position.set(0, -(halfS + edgeT * 0.5), 0);
  const leftEdge = new Mesh(new BoxGeometry(0.28, SCREEN_SIZE_CM, edgeT), rimEdgeMat);
  leftEdge.position.set(0, 0, -(halfS + edgeT * 0.5));
  const rightEdge = leftEdge.clone();
  rightEdge.position.set(0, 0, halfS + edgeT * 0.5);
  screenFrameGroup.add(topEdge, botEdge, leftEdge, rightEdge);

  // Front face (facing -X toward lens); opaque matte white mode keeps transparent=false, depthWrite=true
  const frontPlaneGeo = new PlaneGeometry(SCREEN_SIZE_CM, SCREEN_SIZE_CM);
  frontPlaneGeo.rotateY(-Math.PI / 2);
  const frontFace = new Mesh(
    frontPlaneGeo,
    new MeshBasicMaterial({
      map: screenFrontTexture,
      transparent: false,
      depthWrite: true,
      side: FrontSide,
      toneMapped: false,
    }),
  );
  frontFace.position.set(-0.08, 0, 0);
  screenFrameGroup.add(frontFace);

  // Rear face (facing +X): only visible in frosted-glass mode; horizontally mirrors UVs
  const rearPlaneGeo = new PlaneGeometry(SCREEN_SIZE_CM, SCREEN_SIZE_CM);
  rearPlaneGeo.rotateY(Math.PI / 2);
  const uvAttr = rearPlaneGeo.getAttribute('uv');
  for (let i = 0; i < uvAttr.count; i++) {
    uvAttr.setX(i, 1 - uvAttr.getX(i));
  }
  const rearFace = new Mesh(
    rearPlaneGeo,
    new MeshBasicMaterial({
      map: screenFrontTexture,
      transparent: true,
      depthWrite: false,
      side: FrontSide,
      toneMapped: false,
    }),
  );
  rearFace.position.set(0.08, 0, 0);
  rearFace.visible = false;
  screenFrameGroup.add(rearFace);

  // Clean white opaque backing plate (white matte mode only)
  const backPlateGeo = new PlaneGeometry(SCREEN_SIZE_CM, SCREEN_SIZE_CM);
  backPlateGeo.rotateY(Math.PI / 2);
  const backPlate = new Mesh(
    backPlateGeo,
    new MeshStandardMaterial({
      color: 0xe2e8f0,
      roughness: 0.45,
      metalness: 0.05,
    }),
  );
  backPlate.position.set(0.1, 0, 0);
  screenFrameGroup.add(backPlate);

  screenGroup.add(screenFrameGroup);

  const screenDragHitbox = new Mesh(
    new BoxGeometry(4.5, 18, 17),
    new MeshBasicMaterial({ visible: false }),
  );
  screenDragHitbox.userData.dragTarget = 'screen';
  screenGroup.add(screenDragHitbox);
  root.add(screenGroup);

  // 5. Occluder Assembly (half-lens black card or classroom "1"-shaped perforated plate)
  const occluderGroup = new Group();
  const occCarriage = createSingleRailSaddleCarriage(0xf97316);
  occluderGroup.add(occCarriage);
  const occStem = new Mesh(new CylinderGeometry(0.28, 0.28, 1.0, 18), chromeRodMat);
  occStem.scale.set(1, 3.5, 1);
  occStem.position.set(0, BENCH_RAIL_TOP_Y + 2.8 + 1.75, 0);
  occluderGroup.add(occStem);

  const blackCardMat = new MeshStandardMaterial({
    color: 0x161b22,
    roughness: 0.78,
    metalness: 0.15,
    side: DoubleSide,
  });

  // Tall opaque black card with slim light-slate border on ALL FOUR edges for crisp contrast on dark studio backdrop.
  // Bottom edge sits at local y = 0 so setting halfCardGroup.position.y controls occlusion continuously.
  // Placed cleanly in front of the biconvex lens bulge (dynamically adjusted in updateLensGeometry) so it NEVER clips the glass!
  const halfCardGroup = new Group();
  const cardW = 9.2;
  const cardH = HALF_CARD_HEIGHT_CM;
  const halfCardMesh = new Mesh(new BoxGeometry(0.18, cardH, cardW), blackCardMat);
  halfCardMesh.position.set(0, cardH * 0.5, 0);
  const cardBorderMat = new MeshStandardMaterial({
    color: 0x94a3b8,
    roughness: 0.35,
    metalness: 0.45,
  });
  const borderT = 0.1;
  const topBorder = new Mesh(new BoxGeometry(0.22, borderT, cardW + borderT * 2), cardBorderMat);
  topBorder.position.set(0, cardH, 0);
  const botBorder = new Mesh(new BoxGeometry(0.22, borderT, cardW + borderT * 2), cardBorderMat);
  botBorder.position.set(0, 0, 0);
  const leftBorder = new Mesh(new BoxGeometry(0.22, cardH, borderT), cardBorderMat);
  leftBorder.position.set(0, cardH * 0.5, -cardW * 0.5 - borderT * 0.5);
  const rightBorder = new Mesh(new BoxGeometry(0.22, cardH, borderT), cardBorderMat);
  rightBorder.position.set(0, cardH * 0.5, cardW * 0.5 + borderT * 0.5);
  halfCardGroup.add(halfCardMesh, topBorder, botBorder, leftBorder, rightBorder);
  halfCardGroup.position.x = -1.35;
  halfCardGroup.visible = false;
  occluderGroup.add(halfCardGroup);

  // Classroom physical "1"-shaped screen (faithful to reference photo: matte black rectangular plate
  // with circular window cutout + crisp upright serif "1" centered inside the window)
  const oneShapeGroup = new Group();
  const plateW = 8.4;
  const plateH = 9.2;
  const holeR = 2.65;
  const plateShape = createRoundedRectShape(plateW, plateH, 0.35);
  const holePath = new Shape();
  holePath.absarc(0, 0, holeR, 0, Math.PI * 2, true);
  plateShape.holes.push(holePath);
  const plateGeo = new ExtrudeGeometry(plateShape, { depth: 0.24, bevelEnabled: false });
  plateGeo.translate(0, 0, -0.12);
  plateGeo.rotateY(Math.PI / 2); // face along +X/-X (shape X -> -Z, shape Y -> +Y)
  const plateMesh = new Mesh(plateGeo, blackCardMat);

  // Subtle perimeter highlight trim around the black rectangular plate
  const pTop = new Mesh(new BoxGeometry(0.28, 0.08, plateW), cardBorderMat);
  pTop.position.set(0, plateH * 0.5, 0);
  const pBot = new Mesh(new BoxGeometry(0.28, 0.08, plateW), cardBorderMat);
  pBot.position.set(0, -plateH * 0.5, 0);
  const pL = new Mesh(new BoxGeometry(0.28, plateH, 0.08), cardBorderMat);
  pL.position.set(0, 0, -plateW * 0.5);
  const pR = new Mesh(new BoxGeometry(0.28, plateH, 0.08), cardBorderMat);
  pR.position.set(0, 0, plateW * 0.5);

  // Crisp classic "1" silhouette inside the circular window, matching ONE_OCCLUDER_SPEC 1:1.
  // Note: rotateY(+PI/2) maps 2D shape +X -> world -Z, so stem x in [-0.23, +0.23] -> z in [-0.23, +0.23],
  // and diagonal serif from (-0.23, +2.02) down-left to (-0.98, +1.12) -> z in [+0.23, +0.98].
  const oneCharShape = new Shape();
  oneCharShape.moveTo(-0.23, -holeR - 0.15);
  oneCharShape.lineTo(0.23, -holeR - 0.15);
  oneCharShape.lineTo(0.23, 2.02);
  oneCharShape.lineTo(-0.23, 2.02);
  oneCharShape.lineTo(-0.98, 1.12);
  oneCharShape.lineTo(-0.98, 0.78);
  oneCharShape.lineTo(-0.23, 1.68);
  oneCharShape.closePath();
  const oneCharGeo = new ExtrudeGeometry(oneCharShape, { depth: 0.24, bevelEnabled: false });
  oneCharGeo.translate(0, 0, -0.12);
  oneCharGeo.rotateY(Math.PI / 2);
  const oneCharMesh = new Mesh(oneCharGeo, blackCardMat);

  oneShapeGroup.add(plateMesh, oneCharMesh, pTop, pBot, pL, pR);
  oneShapeGroup.visible = false;
  occluderGroup.add(oneShapeGroup);

  const occDragHitbox = new Mesh(
    new BoxGeometry(4.0, 14, 9),
    new MeshBasicMaterial({ visible: false }),
  );
  occDragHitbox.userData.dragTarget = 'occluder';
  occluderGroup.add(occDragHitbox);
  occluderGroup.visible = false;
  root.add(occluderGroup);

  // 6. Spatial image indicator (supports BOTH real & virtual images for BOTH F-LED and Candle!)
  const virtualImageGroup = new Group();
  const imgFLedGroup = new Group();
  const vChipGeo = new BoxGeometry(0.46, 0.33, 0.33);
  const vChipMat = new MeshBasicMaterial({
    color: 0xff2228,
    transparent: true,
    opacity: 0.92,
    depthWrite: false,
    toneMapped: false,
  });
  for (const c of F_LED_CHIPS) {
    const m = new Mesh(vChipGeo, vChipMat);
    m.position.set(0, c.y, c.z);
    imgFLedGroup.add(m);
  }
  virtualImageGroup.add(imgFLedGroup);

  // Physically realistic spatial image of the candle:
  // Only the luminous flame is vivid & sharp; the top tip of the wax near the flame catches a soft warm glow
  // that quickly fades to dark (unlit lower wax & brass saucer do not emit light!).
  const imgCandleGroup = new Group();
  const imgSaucerMat = new MeshBasicMaterial({
    color: 0xd4a359,
    transparent: true,
    opacity: 0.0,
    depthWrite: false,
  });
  const imgCandleSaucer = new Mesh(new CylinderGeometry(1.5, 1.2, 0.35, 16), imgSaucerMat);
  imgCandleSaucer.visible = false;
  imgCandleGroup.add(imgCandleSaucer);

  const waxGradCanvas = document.createElement('canvas');
  waxGradCanvas.width = 16;
  waxGradCanvas.height = 128;
  const wCtx = waxGradCanvas.getContext('2d');
  if (wCtx) {
    const wGrad = wCtx.createLinearGradient(0, 0, 0, 128);
    // Top of cylinder (v = 1 -> canvas y = 0) is right beneath the flame: soft warm translucent glow fading rapidly to 0
    wGrad.addColorStop(0.0, 'rgba(255, 224, 166, 0.24)');
    wGrad.addColorStop(0.16, 'rgba(254, 215, 170, 0.09)');
    wGrad.addColorStop(0.38, 'rgba(254, 215, 170, 0.0)');
    wGrad.addColorStop(1.0, 'rgba(254, 215, 170, 0.0)');
    wCtx.fillStyle = wGrad;
    wCtx.fillRect(0, 0, 16, 128);
  }
  const waxGradTex = new CanvasTexture(waxGradCanvas);
  waxGradTex.colorSpace = SRGBColorSpace;
  waxGradTex.needsUpdate = true;

  const imgWaxMat = new MeshBasicMaterial({
    map: waxGradTex,
    transparent: true,
    opacity: 0.56,
    depthWrite: false,
  });
  const imgCandleWax = new Mesh(new CylinderGeometry(0.68, 0.74, 1, 24, 1, true), imgWaxMat);
  imgCandleGroup.add(imgCandleWax);

  const imgWickMat = new MeshBasicMaterial({
    color: 0x451a03,
    transparent: true,
    opacity: 0.45,
    depthWrite: false,
  });
  const imgCandleWick = new Mesh(new CylinderGeometry(0.045, 0.045, 0.32, 10), imgWickMat);
  imgCandleGroup.add(imgCandleWick);

  const imgCandleFlameGroup = new Group();
  const imgOuterFlameMat = new MeshBasicMaterial({
    color: 0xff6b00,
    transparent: true,
    opacity: 0.9,
    depthWrite: false,
    toneMapped: false,
  });
  const imgOuterFlame = new Mesh(
    buildTeardropFlameGeo(CANDLE_FLAME_HEIGHT_CM, CANDLE_FLAME_MAX_RADIUS_CM),
    imgOuterFlameMat,
  );
  imgOuterFlame.position.set(0, 0.02, 0);
  imgOuterFlame.renderOrder = 11;
  const imgInnerFlameMat = new MeshBasicMaterial({
    color: 0xfff6c2,
    transparent: true,
    opacity: 0.96,
    depthWrite: false,
    toneMapped: false,
  });
  const imgInnerFlame = new Mesh(
    buildTeardropFlameGeo(CANDLE_FLAME_HEIGHT_CM * 0.62, CANDLE_FLAME_MAX_RADIUS_CM * 0.56),
    imgInnerFlameMat,
  );
  imgInnerFlame.position.set(0, 0.2, 0);
  imgInnerFlame.renderOrder = 12;
  const imgBlueBaseMat = new MeshBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.78,
    depthWrite: false,
    toneMapped: false,
  });
  const imgBlueBase = new Mesh(
    buildTeardropFlameGeo(CANDLE_FLAME_HEIGHT_CM * 0.24, CANDLE_FLAME_MAX_RADIUS_CM * 0.53),
    imgBlueBaseMat,
  );
  imgBlueBase.position.set(0, 0.0, 0);
  imgBlueBase.renderOrder = 13;
  imgCandleFlameGroup.add(imgOuterFlame, imgInnerFlame, imgBlueBase);
  imgCandleGroup.add(imgCandleFlameGroup);
  imgCandleGroup.visible = false;
  virtualImageGroup.add(imgCandleGroup);

  let spatialIsVirtual = false;
  // Lens-plane occluder dim factor (1 = full aperture). Multiplies the opacities of whichever style is current, so
  // the overlay dims exactly like the screen texture under it when an occluder removes aperture in the lens plane.
  let spatialOcclusionDim = 1;
  const setSpatialImageOpacity = (opacity: number) => {
    const d = spatialOcclusionDim;
    vChipMat.opacity = opacity * d;
    imgWaxMat.opacity = opacity * 0.65 * d;
    imgWickMat.opacity = opacity * 0.5 * d;
    imgOuterFlameMat.opacity = Math.min(0.92, opacity * 1.15) * d;
    imgInnerFlameMat.opacity = Math.min(0.98, opacity * 1.3) * d;
    imgBlueBaseMat.opacity = opacity * 0.85 * d;
  };
  const applySpatialStyleOpacity = () => {
    const d = spatialOcclusionDim;
    if (spatialIsVirtual) {
      vChipMat.opacity = 0.58 * d;
      imgOuterFlameMat.opacity = 0.54 * d;
      imgInnerFlameMat.opacity = 0.62 * d;
      imgBlueBaseMat.opacity = 0.45 * d;
      imgWaxMat.opacity = 0.0;
      imgWickMat.opacity = 0.0;
    } else {
      vChipMat.opacity = 0.96 * d;
      imgOuterFlameMat.opacity = 0.92 * d;
      imgInnerFlameMat.opacity = 0.98 * d;
      imgBlueBaseMat.opacity = 0.82 * d;
      imgWaxMat.opacity = 0.56 * d;
      imgWickMat.opacity = 0.45 * d;
    }
  };
  const setSpatialImageVirtualStyle = (isVirtual: boolean) => {
    spatialIsVirtual = isVirtual;
    // Keep exact same hue as the real object/image — only reduce opacity for virtual images
    // (no color shift to gray/cyan and no outline strokes).
    vChipMat.color.setHex(0xff2228);
    imgOuterFlameMat.color.setHex(0xff6b00);
    imgInnerFlameMat.color.setHex(0xfff6c2);
    imgCandleWax.visible = !isVirtual;
    imgCandleWick.visible = !isVirtual;
    applySpatialStyleOpacity();
  };
  const setSpatialOcclusionDim = (factor: number) => {
    const next = Number.isFinite(factor) ? Math.max(0, Math.min(1, factor)) : 1;
    if (next === spatialOcclusionDim) return;
    spatialOcclusionDim = next;
    applySpatialStyleOpacity();
  };
  const isSpatialImageVirtualStyle = () => spatialIsVirtual;

  virtualImageGroup.visible = false;
  root.add(virtualImageGroup);

  // 6b. Subtle, tiny pinpoint image intersection marker (auto-hidden when screen is focused on real image!)
  const imagePointMarker = new Group();
  const imgDotCore = new Mesh(
    new SphereGeometry(0.11, 14, 14),
    new MeshBasicMaterial({ color: 0x4ade80, toneMapped: false }),
  );
  imagePointMarker.add(imgDotCore);
  imagePointMarker.visible = false;
  root.add(imagePointMarker);

  // 7. Sleek rail pointer for reversibility previous-position indicator
  const reversibilityGhostGroup = new Group();
  const revPointer = new Mesh(
    new CylinderGeometry(0.06, 0.42, 1.25, 16),
    new MeshStandardMaterial({
      color: 0xa78bfa,
      emissive: 0x7c3aed,
      emissiveIntensity: 0.45,
      roughness: 0.3,
    }),
  );
  revPointer.position.set(0, BENCH_RAIL_TOP_Y - 0.1, 1.05);
  reversibilityGhostGroup.add(revPointer);
  reversibilityGhostGroup.visible = false;
  root.add(reversibilityGhostGroup);

  // 8. Dynamic Ray & Cone Groups
  const raysGroup = new Group();
  const coneGroup = new Group();
  const blindZoneGroup = new Group();
  root.add(raysGroup, coneGroup, blindZoneGroup);

  const updateLensGeometry = (focalLengthCm: number, lensRadiusCm: number) => {
    glassMesh.geometry.dispose();
    glassMesh.geometry = buildBiconvexGlassGeometry(focalLengthCm, lensRadiusCm);
    rimMesh.geometry.dispose();
    rimMesh.geometry = new TorusGeometry(lensRadiusCm + 0.15, 0.34, 20, 64);
    lensBoss.position.y = -(lensRadiusCm + 0.55);
    // Keep half-lens occluder card strictly in front of the lens surface (zero glass penetration at any f!)
    const sag = Math.min(lensRadiusCm * 0.42, Math.max(0.32, (lensRadiusCm * lensRadiusCm) / (1.85 * focalLengthCm)));
    const halfCenter = 0.16 + sag;
    halfCardGroup.position.x = -(halfCenter + 0.28);
  };

  const updateEyeLensModel = (enabled: boolean, retinaDistCm: number, lensOffsetYCm: number) => {
    eyeLensGroup.visible = enabled;
    glassMesh.visible = !enabled;
    rimMesh.visible = !enabled;
    lensBoss.visible = !enabled;
    lensCarriage.visible = !enabled;
    stemMesh.visible = !enabled;
    if (!enabled) return;
    eyeLensGroup.position.set(0, lensOffsetYCm, 0);
    const clampedRetina = Math.max(1.3, Math.min(4.2, retinaDistCm));
    // Anchor posterior stretch strictly at anterior limbus (x = 0.25) so cornea-sclera stays seamless even at 1.9x stretch!
    const LIMBUS_X = 0.25;
    const targetVisLen =
      ((clampedRetina + modeBEyeCrystalOffsetCm) / EYE_EMMETROPIA_RETINA_CM) * modeBEyeParts.baseLength;
    const stretchX = Math.max(0.45, (targetVisLen - LIMBUS_X) / Math.max(0.5, modeBEyeParts.baseLength - LIMBUS_X));
    const anchorShiftX = LIMBUS_X * (1 - stretchX);
    modeBEyeParts.scleraShell.scale.set(stretchX, 1, 1);
    modeBEyeParts.scleraShell.position.set(anchorShiftX, 0, 0);
    modeBEyeParts.choroidShell.scale.set(stretchX, 1, 1);
    modeBEyeParts.choroidShell.position.set(anchorShiftX, 0, 0);
    modeBEyeParts.retinaShell.scale.set(stretchX, 1, 1);
    modeBEyeParts.retinaShell.position.set(anchorShiftX, 0, 0);
    modeBEyeParts.wallCutRing.scale.set(stretchX, 1, 1);
    modeBEyeParts.wallCutRing.position.set(anchorShiftX + modeBEyeParts.baseRadius * stretchX, 0, 0);
    const nerveY = -1.75;
    const nerveWallX =
      anchorShiftX + modeBEyeParts.baseRadius * stretchX * (1 + Math.sqrt(Math.max(0, 1 - (nerveY / modeBEyeParts.baseRadius) ** 2)));
    modeBEyeParts.opticNerveGroup.position.set(nerveWallX, nerveY, 0);
  };

  const updateFocalMarkers = (
    focalLengthCm: number,
    lensXCm = 0,
    lensOffsetYCm = 0,
    imageSideScale = 1,
  ) => {
    const xF1 = lensXCm - focalLengthCm;
    const xF2 = lensXCm + focalLengthCm * imageSideScale;
    const x2F1 = lensXCm - 2 * focalLengthCm;
    const x2F2 = lensXCm + 2 * focalLengthCm * imageSideScale;
    const entries: Array<[Group, number]> = [
      [focalMarkers.f1, xF1],
      [focalMarkers.f2, xF2],
      [focalMarkers.twoF1, x2F1],
      [focalMarkers.twoF2, x2F2],
    ];

    // At eye focal lengths (f <= 2.2 cm), hide the optical-axis F / 2F beacon rings so they NEVER cover the tiny
    // retinal 3D real image inside the eyeball (keep the ruler F / 2F badges & hairlines below for distance reference!).
    const showAxisBeacons = focalLengthCm > 2.2;
    const dotScale = Math.min(1.0, Math.max(0.22, focalLengthCm / 9.0));
    const badgeScale = Math.min(1.0, Math.max(0.46, (focalLengthCm * 0.85) / 3.4));
    // Keep staggered 2F badge cleanly above the tabletop top surface (y = -14.9)
    const staggerTwoF = focalLengthCm < 4.5 ? -0.36 : 0;
    for (const [marker, xPos] of entries) {
      const inRange = xPos >= BENCH_MIN_X_CM && xPos <= BENCH_MAX_X_CM;
      marker.position.set(xPos, 0, 0);
      marker.visible = inRange;
      const beacon = marker.userData.axisBeacon as Group | undefined;
      if (beacon) {
        beacon.position.set(xPos, lensOffsetYCm, 0);
        beacon.scale.setScalar(dotScale);
        beacon.userData.inRange = inRange && showAxisBeacons;
        beacon.visible = inRange && showAxisBeacons;
      }
      const badge = marker.getObjectByName('rulerBadge');
      if (badge) {
        badge.scale.setScalar(badgeScale);
        badge.position.y = BENCH_RAIL_TOP_Y - 3.2 + (badge.userData.isTwoF ? staggerTwoF : 0);
      }
    }
  };

  const {
    updatePrincipalRays,
    updatePointSourceRays,
    updateExtendedDiskBoundaryRays,
    updateOccluderEdgeRays,
    updateCollimatedRays,
    updateCollimatedBeam,
    updateLightCone,
    updateOcclusionBlindZone,
    dispose: disposeRays,
  } = createBenchRaysController(raysGroup, coneGroup, blindZoneGroup);

  updateFocalMarkers(10);

  const setFocalBeaconsDepthTest = (depthTest: boolean) => {
    focalOverlayGroup.traverse((obj) => {
      const m = (obj as Mesh).material as MeshBasicMaterial | undefined;
      if (m && m.depthTest !== depthTest) {
        m.depthTest = depthTest;
        m.needsUpdate = true;
      }
    });
  };

  const dispose = () => {
    // Detach externally owned screenFrontTexture so disposeObject never double-disposes screenRt.texture
    (frontFace.material as MeshBasicMaterial).map = null;
    (rearFace.material as MeshBasicMaterial).map = null;
    disposeRays();
    disposeObject(root);
    disposeObject(focalOverlayGroup);
  };

  return {
    root,
    focalOverlayGroup,
    rulerMesh,
    focalMarkers,
    lensAssembly: {
      group: lensGroup,
      glassMesh,
      rimMesh,
      bossMesh: lensBoss,
      eyeLensGroup,
      stemMesh,
      dragHitbox: lensDragHitbox,
    },
    sourceAssembly: {
      group: sourceGroup,
      stemMesh: sourceStem,
      fLedGroup,
      candleGroup,
      candleSaucerMesh: brassSaucer,
      candleWaxMesh,
      candleWickMesh,
      candleFlameGroup,
      pointBulbGroup,
      uniformDiskGroup,
      uniformDiskFace,
      dragHitbox: sourceDragHitbox,
    },
    screenAssembly: {
      group: screenGroup,
      stemMesh: screenStem,
      frameGroup: screenFrameGroup,
      frontFace,
      rearFace,
      backPlate,
      dragHitbox: screenDragHitbox,
    },
    occluderAssembly: {
      group: occluderGroup,
      carriageGroup: occCarriage,
      stemMesh: occStem,
      halfCardGroup,
      oneShapeGroup,
      dragHitbox: occDragHitbox,
    },
    virtualImageGroup,
    spatialImage: {
      group: virtualImageGroup,
      fLedGroup: imgFLedGroup,
      candleGroup: imgCandleGroup,
      candleSaucerMesh: imgCandleSaucer,
      candleWaxMesh: imgCandleWax,
      candleWickMesh: imgCandleWick,
      candleFlameGroup: imgCandleFlameGroup,
      setOpacity: setSpatialImageOpacity,
      setVirtualStyle: setSpatialImageVirtualStyle,
      setOcclusionDim: setSpatialOcclusionDim,
      isVirtualStyle: isSpatialImageVirtualStyle,
    },
    imagePointMarker,
    reversibilityGhostGroup,
    raysGroup,
    coneGroup,
    blindZoneGroup,
    principalAxisLine,
    updateLensGeometry,
    updateEyeLensModel,
    updateFocalMarkers,
    setFocalBeaconsDepthTest,
    updatePrincipalRays,
    updatePointSourceRays,
    updateExtendedDiskBoundaryRays,
    updateOccluderEdgeRays,
    updateCollimatedRays,
    updateCollimatedBeam,
    updateLightCone,
    updateOcclusionBlindZone,
    dispose,
  };
}
