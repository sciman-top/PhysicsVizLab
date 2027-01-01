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

import { canvasFont } from '../../design/tokens';
import {
  AdditiveBlending,
  BoxGeometry,
  CanvasTexture,
  CylinderGeometry,
  DoubleSide,
  EdgesGeometry,
  ExtrudeGeometry,
  FrontSide,
  Group,
  InstancedMesh,
  Line,
  LineBasicMaterial,
  LineSegments,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  PointLight,
  RingGeometry,
  Shape,
  Sprite,
  SpriteMaterial,
  LinearFilter,
  SRGBColorSpace,
  SphereGeometry,
  TorusGeometry,
  type Object3D,
  type Texture,
} from 'three';
import {
  buildChamferedRailGeometry,
  createCurvedCandleWickGroup,
  prepareCandleTopCapMeshes,
  syncParaffinWaxMaterial,
  type CandleTopCapMeshEntry,
} from './opticsPbrSurfaceMaps';
import convexBenchGlbUrl from '../../../assets/models/convex-lens/convex-lens-bench.glb?url';
import {
  BENCH_MAX_X_CM,
  BENCH_MIN_X_CM,
  CANDLE_FLAME_HEIGHT_CM,
  CANDLE_FLAME_MAX_RADIUS_CM,
  DEFAULT_LENS_RADIUS_CM,
  F_LED_CHIPS,
  HALF_CARD_HALF_WIDTH_CM,
  ONE_OCCLUDER_SPEC,
  SCREEN_SIZE_CM,
} from '../../domain/optics/presets';
import { EYE_EMMETROPIA_RETINA_CM } from '../../domain/optics/humanEyeEngine';
import { computeAttachedOccluderVisualXCm } from '../../domain/optics/occlusionModel';
import type { OcclusionClippedRay } from '../../domain/optics/principalRayOcclusion';
import type { PointSourceFanRay3D } from '../../domain/optics/thinLens3d';
import { createBenchRaysController, type BenchRaysController } from './benchRaysBuilder';
import {
  createSpatialSilhouetteController,
  type SpatialSilhouetteController,
} from './spatialSilhouetteBuilder';
import { getOneCharPolygon2D } from './occluderGlsl';
import { createAnatomicalEyeballParts } from './humanEyeRig';
import {
  buildBiconvexGlassGeometry,
  computeBiconvexThicknessScale,
  createFLedLampAssembly,
  createLensBarrelMaterial,
  createOpticalAxisLine,
  createOpticalGlassMaterial,
  createOpticalPlaqueMesh,
  createOpticsLabelSprite,
  createRoundedRectShape,
  createSharedFocalMarker,
  HALF_CARD_HEIGHT_CM,
} from './sharedOpticsPrimitives';
import { ATTRIBUTION_AUTHOR } from '../../design/attribution';
import { disposeObject } from '../ThreeSceneHost';
import { createLabMicroSurfaceMaps } from '../studioLookDev';
import { QUALITY_PROFILES, type QualityTier } from '../qualityGovernor';
import {
  applyBenchMicroSurfaceMaps,
  createGroundGlassEdgeMesh,
  createOpticalLabTabletop,
  createParaffinWaxMaterial,
  createVolumetricCandleFlame,
  enhanceOpticalLensGlassMaterial,
  loadOpticalBenchPrecisionGlb,
  type PrecisionBenchGlbParts,
} from './opticsVisualPolish';

export const BENCH_RAIL_TOP_Y = -10.5;
export const BENCH_LENGTH_CM = BENCH_MAX_X_CM - BENCH_MIN_X_CM; // 100 cm
export const BENCH_CENTER_X_CM = 0.5 * (BENCH_MIN_X_CM + BENCH_MAX_X_CM); // 0 cm
const RULER_PAD_CM = 3.0;
const RULER_TOTAL_LENGTH_CM = BENCH_LENGTH_CM + RULER_PAD_CM * 2;
const RULER_FACE_HEIGHT_CM = 2.6;

export type BenchRulerMode = 'centered' | 'zero-to-100';

/**
 * Generates an undistorted, matte-black anodized aluminum ruler texture with crisp white
 * laser-etched markings (faithful to `references/凸透镜/光具座.webp`).
 * Supports both centered (`-50 ~ +50 cm`, default) and absolute (`0 ~ 100 cm`) scales.
 */
export function createBenchRulerTexture(
  widthPx: 2048 | 4096 = 4096,
  rulerMode: BenchRulerMode = 'centered',
): CanvasTexture {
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

      ctx.strokeStyle = isZero ? '#38bdf8' : isMajor10 ? '#f8fafc' : isMid5 ? '#e2e8f0' : '#cbd5e1';
      ctx.lineWidth = isZero ? 5.5 : isMajor10 ? 4.2 : isMid5 ? 3.0 : 2.2;
      const tickH = isZero ? 100 : isMajor10 ? 92 : isMid5 ? 74 : 52;
      ctx.beginPath(); ctx.moveTo(xPx, 4); ctx.lineTo(xPx, 4 + tickH); ctx.stroke();
      if (cm < BENCH_MAX_X_CM) {
        const halfX = xPx + pxPerCm * 0.5;
        ctx.strokeStyle = 'rgba(148, 163, 184, 0.52)'; ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.moveTo(halfX, 4); ctx.lineTo(halfX, 34); ctx.stroke();
      }

      if (isMajor10) {
        ctx.save();
        ctx.translate(xPx, 104);
        ctx.scale(xScaleComp, 1);
        ctx.font = canvasFont(108, 700);
        ctx.fillStyle = isZero ? '#38bdf8' : '#f8fafc';
        const label =
          rulerMode === 'zero-to-100'
            ? String(cm + 50)
            : isZero
              ? '0'
              : `${cm > 0 ? '+' : ''}${cm}`;
        ctx.fillText(label, 0, 0);
        ctx.restore();
      }
    }

    ctx.save();
    ctx.translate(widthPx - 14, 144);
    ctx.scale(xScaleComp, 1);
    ctx.textAlign = 'right';
    ctx.font = canvasFont(56, 700);
    ctx.fillStyle = '#cbd5e1';
    ctx.fillText('cm', 0, 0);
    ctx.restore();

    // Subtle laser-etched maker markings flanking the central 0 cm datum (clear of ticks & F/2F badges)
    const drawEtchedMark = (cmPos: number, label: string) => {
      const mx = (cmPos - BENCH_MIN_X_CM + RULER_PAD_CM) * pxPerCm;
      ctx.save();
      ctx.translate(mx, 146);
      ctx.scale(xScaleComp, 1);
      ctx.font = canvasFont(42, 600);
      ctx.fillStyle = 'rgba(186, 206, 232, 0.72)';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillText(label, 0, 0);
      ctx.restore();
    };
    drawEtchedMark(-5.0, ATTRIBUTION_AUTHOR.displayName);
    drawEtchedMark(5.0, ATTRIBUTION_AUTHOR.wechatOfficialAccount);
  }

  const tex = new CanvasTexture(canvas);
  tex.colorSpace = SRGBColorSpace;
  tex.anisotropy = 16;
  tex.needsUpdate = true;
  return tex;
}

export interface OpticalBenchRig {
  readonly root: Group;
  /** Always-on-bottom focal beacons (rendered BEFORE Pass-1 scene for all non-3D-solid modes). */
  readonly focalUnderlayGroup: Group;
  /** Always-on-top focal beacons (rendered AFTER Pass-2 3D solid image in Mode B). */
  readonly focalOverlayGroup: Group;
  readonly focalBeacons: ReadonlyArray<Group>;
  readonly rulerMesh: Mesh;
  readonly setRulerMode: (mode: BenchRulerMode) => void;
  readonly focalMarkers: {
    readonly f1: Group;
    readonly f2: Group;
    readonly twoF1: Group;
    readonly twoF2: Group;
  };
  readonly lensAssembly: {
    readonly group: Group;
    readonly glassMesh: Mesh;
    readonly groundEdgeMesh: Mesh;
    readonly rimMesh: Mesh;
    readonly bossMesh: Mesh;
    readonly precisionMountGroup: Group;
    readonly eyeLensGroup: Group;
    readonly stemMesh: Mesh;
    readonly dragHitbox: Mesh;
  };
  readonly sourceAssembly: {
    readonly group: Group;
    readonly carriageGroup: Group;
    readonly stemMesh: Mesh;
    readonly fLedGroup: Group;
    readonly candleGroup: Group;
    readonly candleSaucerMesh: Mesh;
    readonly candleSaucerGlbGroup: Group;
    readonly candleWaxMesh: Mesh;
    readonly candleTopCapGroup: Group;
    readonly candleWickMesh: Object3D;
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
    readonly oneShapeLabel: Sprite;
    readonly dragHitbox: Mesh;
  };
  readonly virtualImageGroup: Group;
  readonly spatialImage: {
    readonly group: Group;
    readonly fLedGroup: Group;
    readonly candleGroup: Group;
    readonly pointBulbGroup: Group;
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
  readonly spatialSilhouette: SpatialSilhouetteController;
  readonly imagePointMarker: Group;
  readonly candleProbeDragTarget: Group;
  readonly reversibilityGhostGroup: Group;
  updateSplitDistLabels: (params: {
    visible: boolean;
    paneKey: 'upper' | 'lower';
    uXCm: number;
    vXCm: number;
    uText: string;
    vText: string;
    vFocused: boolean;
  }) => void;
  readonly raysGroup: Group;
  readonly coneGroup: Group;
  readonly blindZoneGroup: Group;
  readonly principalAxisLine: Line;
  updateCandleProbeMarkers: (params: {
    visible: boolean;
    objectXCm: number;
    flameBottomYCm: number;
    flameTopYCm: number;
    probeYCm: number;
    imagePoint: {
      x: number;
      y: number;
      flameBottomYCm: number;
      flameTopYCm: number;
      isVirtual: boolean;
    } | null;
  }) => void;
  updateLensGeometry: (focalLengthCm: number, lensRadiusCm: number) => void;
  updateEyeLensModel: (enabled: boolean, retinaDistCm: number, lensOffsetYCm: number) => void;
  updateFocalMarkers: (
    focalLengthCm: number,
    lensXCm?: number,
    lensOffsetYCm?: number,
    imageSideScale?: number,
    visible?: boolean,
  ) => void;
  setFocalBeaconsDepthTest: (depthTest: boolean) => void;
  setFocalBeaconsOverlayMode: (isOverlay: boolean) => void;
  setCandlePhase: (timeSec: number, swayStrength?: number) => void;
  setCandleDragTilt: (tiltXCm: number) => void;
  setCarriageKnobSpin: (positions: { lensXCm: number; sourceXCm: number; occluderXCm: number }) => void;
  updateCandleWaxHeight: (waxHeightCm: number) => void;
  setCandleLightEnabled: (enabled: boolean) => void;
  setSourceLocalLight: (kind: 'f-led' | 'candle' | 'point-bulb' | 'uniform-disk' | 'none', yCm?: number) => void;
  triggerSnapPulse: (worldXCm: number, worldYCm: number, colorHex?: number) => void;
  stepSnapPulse: (dtSec: number) => boolean;
  setCarriageShadowPositions: (positions: ReadonlyArray<{ x: number; visible: boolean }>) => void;
  setScreenTexture: (tex: Texture) => void;
  setQualityTier: (tier: QualityTier) => void;
  getPrecisionLensMountTemplate: () => Object3D | null;
  updatePrincipalRays: (
    rays: readonly OcclusionClippedRay[],
    screenXCm: number,
    isFrosted: boolean,
    visible: boolean,
    screenOffsetYCm?: number,
    reverseRays?: boolean,
    lensOffsetYCm?: number,
    lensRadiusCm?: number,
    animProgress?: number,
    imageDistanceCm?: number | null,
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
    occluderCardSizeCm?: number;
    visible: boolean;
    reverseRays?: boolean;
    animProgress?: number;
    showVirtualExtensions?: boolean;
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
    occluderCardSizeCm?: number;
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
    occluderCardSizeCm?: number,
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
    occluderCardSizeCm?: number,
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
    occluderCardSizeCm?: number,
  ) => void;
  updateOcclusionBlindZone: BenchRaysController['updateOcclusionBlindZone'];
  dispose: () => void;
}

/**
 * Precision single-rail anodized-aluminum saddle carriage straddling the centered mono-rail,
 * with role-colored accent stripe, luminous red vernier index pointer flush with the ruler directly
 * beneath the optical axis (zero parallax), brass stem, and anodized knurled locking knob.
 */
function createSingleRailSaddleCarriage(accentHex: number): Group {
  const g = new Group();
  const fallbackBody = new Group();
  fallbackBody.name = 'Carriage_FallbackBody';
  g.add(fallbackBody);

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
  fallbackBody.add(bridge);

  // Sleek anodized role accent band inset cleanly on the front face of the beveled saddle
  const accentBand = new Mesh(new BoxGeometry(2.96, 0.20, 0.08), accentMat);
  accentBand.position.set(0, BENCH_RAIL_TOP_Y + 0.76, 1.21);
  g.add(accentBand);

  // Compact front vernier pointer lip reaching straight down to the vertical ruler at z = +0.78
  const pointerLip = new Mesh(new BoxGeometry(0.92, 0.72, 0.42), titaniumAlumMat);
  pointerLip.position.set(0, BENCH_RAIL_TOP_Y - 0.14, 0.96);
  fallbackBody.add(pointerLip);

  const redIndex = new Mesh(new BoxGeometry(0.18, 0.72, 0.14), redIndexMat);
  redIndex.position.set(0, BENCH_RAIL_TOP_Y - 0.14, 1.24);
  g.add(redIndex);

  // Center cylindrical post boss + fallback collar ring (hidden cleanly once GLB brass collar attaches — zero Z-fighting!)
  const postBoss = new Mesh(new CylinderGeometry(0.72, 0.8, 1.9, 28), titaniumAlumMat);
  postBoss.position.set(0, BENCH_RAIL_TOP_Y + 1.85, 0);
  fallbackBody.add(postBoss);

  const collarRing = new Mesh(new CylinderGeometry(0.76, 0.76, 0.3, 28), accentMat);
  collarRing.position.set(0, BENCH_RAIL_TOP_Y + 2.66, 0);
  fallbackBody.add(collarRing);

  // Side-mounted brass threaded shaft + dark knurled locking knob
  const brassScrew = new Mesh(new CylinderGeometry(0.18, 0.18, 1.15, 16), brassMat);
  brassScrew.rotation.z = Math.PI / 2;
  brassScrew.position.set(1.15, BENCH_RAIL_TOP_Y + 2.1, 0);
  fallbackBody.add(brassScrew);

  const blackKnob = new Mesh(new CylinderGeometry(0.6, 0.6, 0.8, 24), knurledDarkMat);
  blackKnob.rotation.z = Math.PI / 2;
  blackKnob.position.set(1.92, BENCH_RAIL_TOP_Y + 2.1, 0);
  fallbackBody.add(blackKnob);

  return g;
}

export function buildOpticalBenchRig(
  screenFrontTexture: Texture,
  rulerWidthPx: 2048 | 4096 = 4096,
  onBenchAssetReady?: (parts?: PrecisionBenchGlbParts) => void,
): OpticalBenchRig {
  const root = new Group();
  const focalUnderlayGroup = new Group();
  const focalOverlayGroup = new Group();
  const microMaps = createLabMicroSurfaceMaps({ size: 256, repeat: 2 });

  // 0. Matte Obsidian Optical Lab Tabletop with M6 Breadboard Micro-Grid & Dynamic Contact Shadows
  const tabletopHandle = createOpticalLabTabletop(BENCH_CENTER_X_CM, BENCH_RAIL_TOP_Y, microMaps);
  root.add(tabletopHandle.group);

  // Integral anodized optical-table maker nameplate flush on breadboard front-center (clear of F/2F badges)
  const benchTablePlaque = createOpticalPlaqueMesh(13.6, 1.7, () => {
    onBenchAssetReady?.();
  });
  benchTablePlaque.position.set(0, BENCH_RAIL_TOP_Y - 4.12, 4.85);
  benchTablePlaque.rotation.x = -Math.PI * 0.32;
  root.add(benchTablePlaque);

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
    color: 0x222c3c,
    metalness: 0.48,
    roughness: 0.38,
  });

  // CNC-chamfered extruded anodized single-rail core beam centered directly under the optical axis (z = 0)
  const monoRailBeam = new Mesh(
    buildChamferedRailGeometry(RULER_TOTAL_LENGTH_CM + 2.2, RULER_FACE_HEIGHT_CM + 0.36, 1.48, 0.14),
    blackAnodizedMat,
  );
  monoRailBeam.position.set(BENCH_CENTER_X_CM, BENCH_RAIL_TOP_Y - 1.38, 0);
  root.add(monoRailBeam);

  // Brushed satin-aluminum upper guide shoulder with 45-degree specular catchlight bevels
  const railShoulder = new Mesh(
    buildChamferedRailGeometry(RULER_TOTAL_LENGTH_CM + 2.2, 0.26, 1.62, 0.065),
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

  // Compact gunmetal end pedestals outside the padded ruler (upgraded seamlessly by Blender GLB when loaded)
  const fallbackPedestalsGroup = new Group();
  const endLeftX = BENCH_MIN_X_CM - RULER_PAD_CM - 1.4;
  const endRightX = BENCH_MAX_X_CM + RULER_PAD_CM + 1.4;
  for (const endX of [endLeftX, endRightX]) {
    const endBlock = new Mesh(new BoxGeometry(2.5, 3.2, 2.4), gunmetalEndMat);
    endBlock.position.set(endX, BENCH_RAIL_TOP_Y - 1.15, 0);
    fallbackPedestalsGroup.add(endBlock);

    const endCap = new Mesh(new BoxGeometry(2.58, 0.34, 2.52), satinSilverMat);
    endCap.position.set(endX, BENCH_RAIL_TOP_Y + 0.56, 0);
    fallbackPedestalsGroup.add(endCap);

    const legLeft = new Mesh(new BoxGeometry(2.1, 3.4, 1.1), gunmetalEndMat);
    legLeft.position.set(endX, BENCH_RAIL_TOP_Y - 3.05, -1.65);
    legLeft.rotation.x = -0.24;
    const legRight = new Mesh(new BoxGeometry(2.1, 3.4, 1.1), gunmetalEndMat);
    legRight.position.set(endX, BENCH_RAIL_TOP_Y - 3.05, 1.65);
    legRight.rotation.x = 0.24;
    fallbackPedestalsGroup.add(legLeft, legRight);
  }
  root.add(fallbackPedestalsGroup);
  const precisionPedestalsGroup = new Group();
  root.add(precisionPedestalsGroup);

  // Vertical obsidian-navy front ruler directly on the mono-rail face (z = +0.76 cm, right beneath the optical axis!)
  const rulerTexCentered = createBenchRulerTexture(rulerWidthPx, 'centered');
  let rulerTexZeroTo100: CanvasTexture | null = null;
  let currentRulerMode: BenchRulerMode = 'centered';
  const rulerMat = new MeshStandardMaterial({
    map: rulerTexCentered,
    metalness: 0.24,
    roughness: 0.32,
  });
  const rulerMesh = new Mesh(
    new PlaneGeometry(RULER_TOTAL_LENGTH_CM, RULER_FACE_HEIGHT_CM),
    rulerMat,
  );
  rulerMesh.position.set(BENCH_CENTER_X_CM, BENCH_RAIL_TOP_Y - 1.38, 0.76);
  root.add(rulerMesh);

  const setRulerMode = (mode: BenchRulerMode) => {
    if (mode === currentRulerMode) return;
    currentRulerMode = mode;
    if (mode === 'zero-to-100') {
      if (!rulerTexZeroTo100) {
        rulerTexZeroTo100 = createBenchRulerTexture(rulerWidthPx, 'zero-to-100');
      }
      rulerMat.map = rulerTexZeroTo100;
    } else {
      rulerMat.map = rulerTexCentered;
    }
    rulerMat.needsUpdate = true;
  };

  // Crisp dashed optical axis reference line (shared primitive)
  const principalAxisLine = createOpticalAxisLine(BENCH_MIN_X_CM, BENCH_MAX_X_CM);
  root.add(principalAxisLine);

  // High-contrast focal beacons (shared primitive; parented to focalUnderlayGroup or focalOverlayGroup by mode)
  const focalBeacons: Group[] = [];
  const makeFocalMarker = (kind: 'F' | '2F'): Group => {
    const { group: grp, axisBeacon } = createSharedFocalMarker({
      kind,
      stemBottomY: BENCH_RAIL_TOP_Y - 0.05,
      badgeY: BENCH_RAIL_TOP_Y - 3.2,
      badgeZ: 0.82,
      badgeSize: [3.4, 1.65],
      alwaysOnTop: true,
    });
    focalUnderlayGroup.add(axisBeacon);
    focalBeacons.push(axisBeacon);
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
  const glassMesh = new Mesh(buildBiconvexGlassGeometry(10, DEFAULT_LENS_RADIUS_CM), glassMat);
  lensGroup.add(glassMesh);

  const groundEdgeMesh = createGroundGlassEdgeMesh(DEFAULT_LENS_RADIUS_CM);
  lensGroup.add(groundEdgeMesh);

  const lensBarrelMat = createLensBarrelMaterial();
  // Fallback optical barrel (automatically hidden when Blender CNC lens mount GLB attaches)
  const rimMesh = new Mesh(new TorusGeometry(DEFAULT_LENS_RADIUS_CM + 0.15, 0.34, 20, 64), lensBarrelMat);
  rimMesh.rotation.y = Math.PI / 2;
  lensGroup.add(rimMesh);

  const lensBoss = new Mesh(new BoxGeometry(0.85, 0.9, 0.85), lensBarrelMat);
  lensBoss.position.set(0, -(DEFAULT_LENS_RADIUS_CM + 0.55), 0);
  lensGroup.add(lensBoss);

  const precisionMountGroup = new Group();
  precisionMountGroup.scale.set(1, DEFAULT_LENS_RADIUS_CM / 4.0, DEFAULT_LENS_RADIUS_CM / 4.0);
  precisionMountGroup.visible = false;
  lensGroup.add(precisionMountGroup);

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
    new BoxGeometry(2.4, DEFAULT_LENS_RADIUS_CM * 2 + 4.0, DEFAULT_LENS_RADIUS_CM * 2 + 1.5),
    new MeshBasicMaterial({ visible: false }),
  );
  lensDragHitbox.userData.dragTarget = 'lens';
  lensGroup.add(lensDragHitbox);

  root.add(lensGroup);

  // 3. Source Assembly (moves along x = -u, amber-gold carriage)
  const sourceGroup = new Group();
  const sourceCarriage = createSingleRailSaddleCarriage(0xf59e0b);
  sourceGroup.add(sourceCarriage);

  // Stem height dynamically scaled in ConvexLensCanvas so it ALWAYS terminates cleanly under the lamp housing (zero clipping!)
  const sourceStem = new Mesh(new CylinderGeometry(0.28, 0.28, 1.0, 20), chromeRodMat);
  sourceStem.scale.set(1, 6.2, 1);
  sourceStem.position.set(0, BENCH_RAIL_TOP_Y + 2.8 + 3.1, 0);
  sourceGroup.add(sourceStem);

  // 3a. Precision Anodized Graphite F-LED Housing with Brushed-Silver Front Bezel & Vivid Crimson SMD "F"
  const fLedGroup = createFLedLampAssembly();
  sourceGroup.add(fLedGroup);

  // 3b. Realistic Wax Candle (turned brass saucer + subsurface paraffin wax + sculpted melt pool + volumetric GLSL flame)
  const candleGroup = new Group();
  const brassSaucer = new Mesh(
    new CylinderGeometry(1.5, 1.2, 0.35, 28),
    new MeshStandardMaterial({ color: 0xd4a359, metalness: 0.85, roughness: 0.25 }),
  );
  brassSaucer.position.set(0, -4.35, 0);
  candleGroup.add(brassSaucer);

  const candleSaucerGlbGroup = new Group();
  candleSaucerGlbGroup.visible = false;
  candleGroup.add(candleSaucerGlbGroup);

  const candleWaxMesh = new Mesh(
    new CylinderGeometry(0.66, 0.72, 1, 28),
    createParaffinWaxMaterial(),
  );
  candleGroup.add(candleWaxMesh);

  const candleTopCapGroup = new Group();
  candleTopCapGroup.visible = false;
  candleGroup.add(candleTopCapGroup);

  // Gently curved charred braided cotton wick + glowing red-orange carbon ember tip
  const candleWickMesh = createCurvedCandleWickGroup();
  candleGroup.add(candleWickMesh);

  const liveCandleFlame = createVolumetricCandleFlame(
    CANDLE_FLAME_HEIGHT_CM,
    CANDLE_FLAME_MAX_RADIUS_CM,
    { includeLight: true, renderOrderBase: 2 },
  );
  const candleFlameGroup = liveCandleFlame.group;
  candleGroup.add(candleFlameGroup);
  candleGroup.visible = false;
  sourceGroup.add(candleGroup);

  // 3c. Floating Point Light Source (glowing core + warm halo, no stand/base so it moves freely in 2D)
  const pointBulbGroup = new Group();

  // Glowing warm-white point source core centered strictly at (0, 0, 0)
  // Refined 3-layer proportions shared 1:1 with spatial image, screen projection, and through-lens view
  const filamentCore = new Mesh(
    new SphereGeometry(0.26, 20, 16),
    new MeshBasicMaterial({ color: 0xfffbeb, toneMapped: false }),
  );
  filamentCore.renderOrder = 1;
  pointBulbGroup.add(filamentCore);

  const filamentHalo = new Mesh(
    new SphereGeometry(0.54, 20, 16),
    new MeshBasicMaterial({
      color: 0xffd166,
      transparent: true,
      opacity: 0.46,
      depthWrite: false,
      blending: AdditiveBlending,
      toneMapped: false,
    }),
  );
  filamentHalo.renderOrder = 2;
  pointBulbGroup.add(filamentHalo);

  const outerAura = new Mesh(
    new SphereGeometry(0.86, 20, 16),
    new MeshBasicMaterial({
      color: 0xfbbf24,
      transparent: true,
      opacity: 0.16,
      depthWrite: false,
      blending: AdditiveBlending,
      toneMapped: false,
    }),
  );
  outerAura.renderOrder = 2;
  pointBulbGroup.add(outerAura);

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

  // Calibrated softbox diffuser face: radial bright-center studio falloff + toneMapped=false so AgX never dulls it to grey
  let softboxDiffuserTex: CanvasTexture | null = null;
  if (typeof document !== 'undefined') {
    const sc = document.createElement('canvas');
    sc.width = 128;
    sc.height = 128;
    const sctx = sc.getContext('2d');
    if (sctx) {
      const sg = sctx.createRadialGradient(64, 64, 6, 64, 64, 64);
      sg.addColorStop(0.0, '#ffffff');
      sg.addColorStop(0.72, '#f4f8ff');
      sg.addColorStop(0.92, '#dbe6f7');
      sg.addColorStop(1.0, '#b9cae2');
      sctx.fillStyle = sg;
      sctx.fillRect(0, 0, 128, 128);
    }
    softboxDiffuserTex = new CanvasTexture(sc);
    softboxDiffuserTex.colorSpace = SRGBColorSpace;
    softboxDiffuserTex.needsUpdate = true;
  }
  const uniformDiskFace = new Mesh(
    new CylinderGeometry(6.0, 6.0, 0.12, 48),
    new MeshBasicMaterial({
      color: 0xffffff,
      ...(softboxDiffuserTex ? { map: softboxDiffuserTex } : {}),
      toneMapped: false,
    }),
  );
  uniformDiskFace.rotation.z = Math.PI / 2;
  uniformDiskFace.position.set(0.02, 0, 0);
  uniformDiskGroup.add(uniformDiskFace);
  uniformDiskGroup.visible = false;
  sourceGroup.add(uniformDiskGroup);

  // Single reusable zero-shadow local bounce PointLight for non-candle light sources (F-LED crimson,
  // point-bulb warm tungsten, uniform-disk cool daylight) so nearby chrome rails & lens barrel catch authentic darkroom bounce.
  const sourceBounceLight = new PointLight(0xff2a32, 0, 24, 1.8);
  sourceBounceLight.position.set(1.2, 1.2, 0);
  sourceBounceLight.castShadow = false;
  sourceGroup.add(sourceBounceLight);

  const sourceDragHitbox = new Mesh(
    new BoxGeometry(3.8, 14, 6.5),
    new MeshBasicMaterial({ visible: false }),
  );
  sourceDragHitbox.position.set(0, -1, 0);
  sourceDragHitbox.userData.dragTarget = 'source';
  sourceGroup.add(sourceDragHitbox);
  root.add(sourceGroup);

  // 4. Precision Anodized-Bezel White Matte Screen / Frosted Glass Screen (emerald carriage)
  const screenGroup = new Group();
  const screenCarriage = createSingleRailSaddleCarriage(0x10b981);
  screenGroup.add(screenCarriage);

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

  const screenClampGlbGroup = new Group();
  screenClampGlbGroup.position.set(0, -SCREEN_SIZE_CM * 0.5 - 0.1, 0);
  screenClampGlbGroup.visible = false;
  screenFrameGroup.add(screenClampGlbGroup);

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
  frontFace.renderOrder = 3;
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
  rearFace.renderOrder = 4;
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
    new BoxGeometry(3.6, 15.5, 12.5),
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
    color: 0x242c38,
    roughness: 0.78,
    metalness: 0.15,
    side: DoubleSide,
  });

  // Tall opaque black card with slim light-slate border on ALL FOUR edges for crisp contrast on dark studio backdrop.
  // Bottom edge sits at local y = 0 so setting halfCardGroup.position.y controls occlusion continuously.
  // Placed cleanly in front of the biconvex lens bulge (dynamically adjusted in updateLensGeometry) so it NEVER clips the glass!
  const halfCardGroup = new Group();
  const cardW = HALF_CARD_HALF_WIDTH_CM * 2;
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
  const plateW = ONE_OCCLUDER_SPEC.plateHalfWidthCm * 2;
  const plateH = ONE_OCCLUDER_SPEC.plateHalfHeightCm * 2;
  const holeR = ONE_OCCLUDER_SPEC.holeRadiusCm;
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

  // Crisp pointed-top "1" silhouette inside the circular window, derived 1:1 from ONE_OCCLUDER_SPEC.
  // Note: rotateY(+PI/2) maps 2D shape +X -> world -Z, so shape.x = -z.
  const oneCharShape = new Shape();
  const onePoly = getOneCharPolygon2D();
  onePoly.forEach((pt, idx) => {
    const sx = -pt.z;
    if (idx === 0) oneCharShape.moveTo(sx, pt.y);
    else oneCharShape.lineTo(sx, pt.y);
  });
  oneCharShape.closePath();
  const oneCharGeo = new ExtrudeGeometry(oneCharShape, { depth: 0.24, bevelEnabled: false });
  oneCharGeo.translate(0, 0, -0.12);
  oneCharGeo.rotateY(Math.PI / 2);
  const oneCharMat = new MeshStandardMaterial({
    color: 0x18202c,
    roughness: 0.85,
    metalness: 0.08,
    side: DoubleSide,
  });
  const oneCharMesh = new Mesh(oneCharGeo, oneCharMat);
  const oneCharEdges = new LineSegments(
    new EdgesGeometry(oneCharGeo, 25),
    new LineBasicMaterial({ color: 0xe2e8f0, transparent: true, opacity: 0.88 }),
  );
  const holeRim = new Mesh(new TorusGeometry(holeR, 0.045, 8, 48), cardBorderMat);
  holeRim.rotation.y = Math.PI / 2;

  oneShapeGroup.add(plateMesh, oneCharMesh, oneCharEdges, holeRim, pTop, pBot, pL, pR);
  oneShapeGroup.visible = false;
  occluderGroup.add(oneShapeGroup);

  const oneShapeLabel = createOpticsLabelSprite('等效发光点', {
    borderHex: 'rgba(251, 191, 36, 0.88)',
    textHex: '#fef3c7',
    scale: [8.4, 2.1],
    fontSizePx: 62,
  });
  oneShapeLabel.visible = false;
  root.add(oneShapeLabel);

  const occDragHitbox = new Mesh(
    new BoxGeometry(1.1, 9.4, 9.2),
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
    side: DoubleSide,
    toneMapped: false,
  });
  const vChipInst = new InstancedMesh(vChipGeo, vChipMat, F_LED_CHIPS.length);
  const vChipMat4 = new Matrix4();
  for (let i = 0; i < F_LED_CHIPS.length; i++) {
    const c = F_LED_CHIPS[i]!;
    vChipMat4.makeTranslation(0, c.y, c.z);
    vChipInst.setMatrixAt(i, vChipMat4);
  }
  vChipInst.instanceMatrix.needsUpdate = true;
  vChipInst.renderOrder = 6;
  imgFLedGroup.add(vChipInst);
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

  const spatialCandleFlame = createVolumetricCandleFlame(
    CANDLE_FLAME_HEIGHT_CM,
    CANDLE_FLAME_MAX_RADIUS_CM,
    { includeLight: false, renderOrderBase: 11 },
  );
  const imgCandleFlameGroup = spatialCandleFlame.group;
  imgCandleGroup.add(imgCandleFlameGroup);
  imgCandleGroup.visible = false;
  virtualImageGroup.add(imgCandleGroup);

  // Spatial image for point-bulb source (identical 3-layer warm-white core + golden halo + soft aura as object)
  const imgPointBulbGroup = new Group();
  const imgPointCoreMat = new MeshBasicMaterial({
    color: 0xfffbeb,
    transparent: true,
    opacity: 0.96,
    depthWrite: false,
    toneMapped: false,
  });
  const imgPointHaloMat = new MeshBasicMaterial({
    color: 0xffd166,
    transparent: true,
    opacity: 0.44,
    depthWrite: false,
    blending: AdditiveBlending,
    toneMapped: false,
  });
  const imgPointOuterAuraMat = new MeshBasicMaterial({
    color: 0xfbbf24,
    transparent: true,
    opacity: 0.16,
    depthWrite: false,
    blending: AdditiveBlending,
    toneMapped: false,
  });
  const imgPointCore = new Mesh(new SphereGeometry(0.26, 18, 18), imgPointCoreMat);
  imgPointCore.renderOrder = 12;
  const imgPointHalo = new Mesh(new SphereGeometry(0.54, 18, 18), imgPointHaloMat);
  imgPointHalo.renderOrder = 11;
  const imgPointOuterAura = new Mesh(new SphereGeometry(0.86, 18, 18), imgPointOuterAuraMat);
  imgPointOuterAura.renderOrder = 11;
  imgPointBulbGroup.add(imgPointCore, imgPointHalo, imgPointOuterAura);
  imgPointBulbGroup.visible = false;
  virtualImageGroup.add(imgPointBulbGroup);

  let spatialIsVirtual = false;
  // Lens-plane occluder dim factor (1 = full aperture). Multiplies the opacities of whichever style is current, so
  // the overlay dims exactly like the screen texture under it when an occluder removes aperture in the lens plane.
  let spatialOcclusionDim = 1;
  const setSpatialImageOpacity = (opacity: number) => {
    const d = spatialOcclusionDim;
    vChipMat.opacity = opacity * d;
    imgWaxMat.opacity = opacity * 0.65 * d;
    imgWickMat.opacity = opacity * 0.5 * d;
    imgPointCoreMat.opacity = Math.min(1.0, opacity * 1.0) * d;
    imgPointHaloMat.opacity = Math.min(0.65, opacity * 0.46) * d;
    imgPointOuterAuraMat.opacity = Math.min(0.32, opacity * 0.16) * d;
    spatialCandleFlame.setOpacity(Math.min(1.0, opacity * 1.05) * d);
  };
  const applySpatialStyleOpacity = () => {
    const d = spatialOcclusionDim;
    if (spatialIsVirtual) {
      vChipMat.side = FrontSide;
      vChipMat.opacity = 0.42 * d;
      spatialCandleFlame.setOpacity(0.44 * d);
      imgWaxMat.opacity = 0.0;
      imgWickMat.opacity = 0.0;
      imgPointCoreMat.opacity = 0.48 * d;
      imgPointHaloMat.opacity = 0.28 * d;
      imgPointOuterAuraMat.opacity = 0.12 * d;
    } else {
      vChipMat.side = DoubleSide;
      vChipMat.opacity = 0.96 * d;
      spatialCandleFlame.setOpacity(0.96 * d);
      imgWaxMat.opacity = 0.56 * d;
      imgWickMat.opacity = 0.45 * d;
      imgPointCoreMat.opacity = 0.96 * d;
      imgPointHaloMat.opacity = 0.44 * d;
      imgPointOuterAuraMat.opacity = 0.16 * d;
    }
  };
  const setSpatialImageVirtualStyle = (isVirtual: boolean) => {
    spatialIsVirtual = isVirtual;
    // Keep exact same hue as the real object/image — only reduce opacity for virtual images
    // (no color shift to gray/cyan and no outline strokes).
    vChipMat.color.setHex(0xff2228);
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

  // 6c. Candle flame & conjugate image vertical centerlines + luminous/image point markers
  const candleProbeGroup = new Group();
  candleProbeGroup.visible = false;
  const probeCenterlineMat = new MeshBasicMaterial({
    color: 0xfef08a,
    transparent: true,
    opacity: 0.72,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
  });
  const probeCenterlineMesh = new Mesh(new CylinderGeometry(0.035, 0.035, 1.0, 8), probeCenterlineMat);
  probeCenterlineMesh.renderOrder = 25;
  const probeTickGeo = new BoxGeometry(0.04, 0.05, 0.42);
  const probeTopTick = new Mesh(probeTickGeo, probeCenterlineMat);
  const probeBotTick = new Mesh(probeTickGeo, probeCenterlineMat);
  probeTopTick.renderOrder = 25;
  probeBotTick.renderOrder = 25;

  const probeImgCenterlineMat = new MeshBasicMaterial({
    color: 0x86efac,
    transparent: true,
    opacity: 0.72,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
  });
  const probeImgCenterlineGroup = new Group();
  const probeImgCenterlineMesh = new Mesh(new CylinderGeometry(0.035, 0.035, 1.0, 8), probeImgCenterlineMat);
  probeImgCenterlineMesh.renderOrder = 25;
  const probeImgTopTick = new Mesh(probeTickGeo, probeImgCenterlineMat);
  const probeImgBotTick = new Mesh(probeTickGeo, probeImgCenterlineMat);
  probeImgTopTick.renderOrder = 25;
  probeImgBotTick.renderOrder = 25;
  probeImgCenterlineGroup.add(probeImgCenterlineMesh, probeImgTopTick, probeImgBotTick);
  candleProbeGroup.add(probeCenterlineMesh, probeTopTick, probeBotTick, probeImgCenterlineGroup);

  const buildProbePointBeacon = (ringHex: number, coreHex: number, outlineHex: number) => {
    const g = new Group();
    const outlineMat = new MeshBasicMaterial({
      color: outlineHex,
      transparent: true,
      opacity: 0.9,
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
    });
    const ringMat = new MeshBasicMaterial({
      color: ringHex,
      transparent: true,
      opacity: 0.98,
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
    });
    const coreMat = new MeshBasicMaterial({
      color: coreHex,
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
    });
    const backing = new Mesh(new TorusGeometry(0.42, 0.11, 10, 28), outlineMat);
    backing.renderOrder = 26;
    const ring = new Mesh(new TorusGeometry(0.42, 0.068, 10, 28), ringMat);
    ring.renderOrder = 27;
    const core = new Mesh(new SphereGeometry(0.20, 16, 16), coreMat);
    core.renderOrder = 28;
    g.add(backing, ring, core);
    return { group: g, outlineMat, ringMat, coreMat };
  };

  const probeObjBeacon = buildProbePointBeacon(0xfacc15, 0xfffbeb, 0x451a03);
  const probeImgBeacon = buildProbePointBeacon(0x4ade80, 0xf0fdf4, 0x052e16);
  // Dedicated drag target group (beacon + beacon-centered generous sphere + flame-height hitbox)
  // so dragging the luminous point — even at the very bottom of the flame near the wick/wax top —
  // reliably grabs only the probe instead of the candle body.
  const candleProbeDragTarget = new Group();
  const probeDragHitbox = new Mesh(
    new BoxGeometry(3.0, 1.0, 3.0),
    new MeshBasicMaterial({ visible: false }),
  );
  probeDragHitbox.userData.dragTarget = 'candle-probe';
  const probeBeaconHitSphere = new Mesh(
    new SphereGeometry(1.55, 12, 12),
    new MeshBasicMaterial({ visible: false }),
  );
  probeBeaconHitSphere.userData.dragTarget = 'candle-probe';
  probeObjBeacon.group.add(probeBeaconHitSphere);
  candleProbeDragTarget.add(probeObjBeacon.group, probeDragHitbox);
  candleProbeGroup.add(candleProbeDragTarget, probeImgBeacon.group);
  root.add(candleProbeGroup);

  const updateCandleProbeMarkers = (params: {
    visible: boolean;
    objectXCm: number;
    flameBottomYCm: number;
    flameTopYCm: number;
    probeYCm: number;
    imagePoint: {
      x: number;
      y: number;
      flameBottomYCm: number;
      flameTopYCm: number;
      isVirtual: boolean;
    } | null;
  }) => {
    candleProbeGroup.visible = params.visible;
    if (!params.visible) return;
    const flameH = Math.max(0.2, params.flameTopYCm - params.flameBottomYCm);
    const midY = 0.5 * (params.flameBottomYCm + params.flameTopYCm);
    probeCenterlineMesh.scale.set(1, flameH, 1);
    probeCenterlineMesh.position.set(params.objectXCm, midY, 0);
    probeTopTick.position.set(params.objectXCm, params.flameTopYCm, 0);
    probeBotTick.position.set(params.objectXCm, params.flameBottomYCm, 0);
    probeObjBeacon.group.position.set(params.objectXCm, params.probeYCm, 0);
    const hitboxBottom = params.flameBottomYCm - 1.15;
    const hitboxTop = params.flameTopYCm + 0.85;
    probeDragHitbox.scale.set(1, Math.max(1.2, hitboxTop - hitboxBottom), 1);
    probeDragHitbox.position.set(params.objectXCm, 0.5 * (hitboxBottom + hitboxTop), 0);

    if (params.imagePoint) {
      const imgSpan = Math.max(0.2, Math.abs(params.imagePoint.flameTopYCm - params.imagePoint.flameBottomYCm));
      const imgMidY = 0.5 * (params.imagePoint.flameBottomYCm + params.imagePoint.flameTopYCm);
      probeImgCenterlineGroup.visible = true;
      probeImgCenterlineMesh.scale.set(1, imgSpan, 1);
      probeImgCenterlineMesh.position.set(params.imagePoint.x, imgMidY, 0);
      probeImgTopTick.position.set(params.imagePoint.x, params.imagePoint.flameTopYCm, 0);
      probeImgBotTick.position.set(params.imagePoint.x, params.imagePoint.flameBottomYCm, 0);

      probeImgBeacon.group.visible = true;
      probeImgBeacon.group.position.set(params.imagePoint.x, params.imagePoint.y, 0);
      if (params.imagePoint.isVirtual) {
        probeImgCenterlineMat.color.setHex(0x7dd3fc);
        probeImgBeacon.ringMat.color.setHex(0x38bdf8);
        probeImgBeacon.coreMat.color.setHex(0xe0f2fe);
        probeImgBeacon.outlineMat.color.setHex(0x082f49);
      } else {
        probeImgCenterlineMat.color.setHex(0x86efac);
        probeImgBeacon.ringMat.color.setHex(0x4ade80);
        probeImgBeacon.coreMat.color.setHex(0xf0fdf4);
        probeImgBeacon.outlineMat.color.setHex(0x052e16);
      }
    } else {
      probeImgCenterlineGroup.visible = false;
      probeImgBeacon.group.visible = false;
    }
  };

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

  // 7b. Split-view object/image distance badges positioned above each span (zero GC via cached canvas key)
  const makeDynamicBadge = () => {
    const canvas = document.createElement('canvas');
    canvas.width = 640;
    canvas.height = 150;
    const ctx = canvas.getContext('2d')!;
    const tex = new CanvasTexture(canvas);
    tex.colorSpace = SRGBColorSpace;
    tex.minFilter = LinearFilter;
    tex.magFilter = LinearFilter;
    const mat = new SpriteMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false });
    const sprite = new Sprite(mat);
    sprite.scale.set(17.8, 4.18, 1);
    sprite.renderOrder = 25;
    sprite.visible = false;
    root.add(sprite);
    let lastKey = '';
    return {
      sprite,
      update: (text: string, borderHex: string, textHex: string, xCm: number, yCm: number, visible: boolean) => {
        sprite.visible = visible;
        if (!visible) return;
        sprite.position.set(xCm, yCm, 0);
        const key = `${text}|${borderHex}|${textHex}`;
        if (key === lastKey) return;
        lastKey = key;
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        const padX = 14;
        const padY = 14;
        const w = canvas.width - padX * 2;
        const h = canvas.height - padY * 2;
        const r = 20;
        ctx.fillStyle = 'rgba(15, 23, 42, 0.88)';
        ctx.strokeStyle = borderHex;
        ctx.lineWidth = 6;
        ctx.beginPath();
        ctx.moveTo(padX + r, padY);
        ctx.lineTo(padX + w - r, padY);
        ctx.quadraticCurveTo(padX + w, padY, padX + w, padY + r);
        ctx.lineTo(padX + w, padY + h - r);
        ctx.quadraticCurveTo(padX + w, padY + h, padX + w - r, padY + h);
        ctx.lineTo(padX + r, padY + h);
        ctx.quadraticCurveTo(padX, padY + h, padX, padY + h - r);
        ctx.lineTo(padX, padY + r);
        ctx.quadraticCurveTo(padX, padY, padX + r, padY);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = textHex;
        ctx.font = '700 66px "Noto Sans SC", "Microsoft YaHei", system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(text, canvas.width * 0.5, canvas.height * 0.52);
        tex.needsUpdate = true;
      },
    };
  };
  const splitBadges = {
    upper: { u: makeDynamicBadge(), v: makeDynamicBadge() },
    lower: { u: makeDynamicBadge(), v: makeDynamicBadge() },
  };
  const updateSplitDistLabels: OpticalBenchRig['updateSplitDistLabels'] = ({
    visible,
    paneKey,
    uXCm,
    vXCm,
    uText,
    vText,
    vFocused,
  }) => {
    const active = splitBadges[paneKey];
    const other = splitBadges[paneKey === 'upper' ? 'lower' : 'upper'];
    other.u.sprite.visible = false;
    other.v.sprite.visible = false;
    if (!visible) {
      active.u.sprite.visible = false;
      active.v.sprite.visible = false;
      return;
    }
    const yCm = 10.3;
    active.u.update(uText, 'rgba(251, 191, 36, 0.9)', '#fef3c7', uXCm, yCm, true);
    active.v.update(
      vText,
      vFocused ? 'rgba(74, 222, 128, 0.92)' : 'rgba(56, 189, 248, 0.88)',
      vFocused ? '#dcfce7' : '#bae6fd',
      vXCm,
      yCm,
      true,
    );
  };

  // 8. Dynamic Ray & Cone Groups
  const raysGroup = new Group();
  const coneGroup = new Group();
  const blindZoneGroup = new Group();
  const spatialSilhouette = createSpatialSilhouetteController(BENCH_RAIL_TOP_Y + 0.64);
  root.add(raysGroup, coneGroup, blindZoneGroup, spatialSilhouette.group);

  // Apply brushed-metal & satin-enamel micro-surface maps across all bench hardware
  applyBenchMicroSurfaceMaps(root, microMaps);

  // Track candle top-cap local Y coordinates so UV V-coordinates stay seamlessly synced with waxHeightCm
  let candleTopCapMeshData: CandleTopCapMeshEntry[] = [];
  let candleWaxCapMat: MeshPhysicalMaterial | null = null;
  let candleLightActive = true;
  let lastCandleBreath = 1.0;
  let lastCandleCapWaxH = 3.8;

  const updateCandleWaxHeight = (waxHeightCm: number) => {
    const safeH = Math.max(0.8, Number.isFinite(waxHeightCm) ? waxHeightCm : 3.8);
    syncParaffinWaxMaterial(
      candleWaxMesh.material as MeshPhysicalMaterial,
      candleLightActive ? lastCandleBreath : 0,
      safeH,
    );
    if (Math.abs(safeH - lastCandleCapWaxH) < 0.02) return;
    lastCandleCapWaxH = safeH;
    for (const item of candleTopCapMeshData) {
      const uvAttrCap = item.geo.getAttribute('uv');
      if (!uvAttrCap) continue;
      for (let i = 0; i < item.localYs.length; i++) {
        const v = Math.max(0, Math.min(1, 1.0 + item.localYs[i]! / safeH));
        uvAttrCap.setXY(i, item.localUs[i]!, v);
      }
      uvAttrCap.needsUpdate = true;
    }
  };

  // Tactile visual snap pulse ring (flashes briefly around F / 2F / sharp-focus lock-in points)
  const snapPulseMat = new MeshBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0,
    side: DoubleSide,
    depthTest: false,
    depthWrite: false,
    blending: AdditiveBlending,
    toneMapped: false,
  });
  const snapPulseMesh = new Mesh(new RingGeometry(0.45, 0.72, 32), snapPulseMat);
  snapPulseMesh.visible = false;
  snapPulseMesh.renderOrder = 22;
  snapPulseMesh.userData.isSnapPulse = true;
  focalOverlayGroup.add(snapPulseMesh);
  let snapPulseProgress = 1;

  const triggerSnapPulse = (worldXCm: number, worldYCm: number, colorHex = 0x38bdf8) => {
    snapPulseMesh.position.set(worldXCm, worldYCm, 0);
    snapPulseMat.color.setHex(colorHex);
    snapPulseProgress = 0;
    snapPulseMesh.visible = true;
    snapPulseMesh.scale.setScalar(0.85);
    snapPulseMat.opacity = 0.92;
  };

  const stepSnapPulse = (dtSec: number): boolean => {
    if (snapPulseProgress >= 1) return false;
    snapPulseProgress = Math.min(1, snapPulseProgress + dtSec / 0.34);
    const ease = 1 - Math.pow(1 - snapPulseProgress, 3);
    snapPulseMesh.scale.setScalar(0.85 + ease * 1.95);
    snapPulseMat.opacity = (1 - ease) * 0.88;
    if (snapPulseProgress >= 1) {
      snapPulseMesh.visible = false;
      snapPulseMat.opacity = 0;
      return false;
    }
    return true;
  };
  // with CNC-beveled, 24-flute knurled Blender 4.5 parametric GLB components (`convex-lens-bench.glb`)
  let precisionGlbParts: PrecisionBenchGlbParts | null = null;
  let rigDisposed = false;
  let eyeModelActive = false;

  const setBenchShadowCasting = (enabled: boolean) => {
    for (const grp of [
      monoRailBeam,
      centerRod,
      fallbackPedestalsGroup,
      precisionPedestalsGroup,
      lensCarriage,
      sourceCarriage,
      screenCarriage,
      occCarriage,
      precisionMountGroup,
      rimMesh,
      lensBoss,
      fLedGroup,
      candleGroup,
      screenFrameGroup,
      halfCardGroup,
      oneShapeGroup,
    ]) {
      grp.traverse((obj) => {
        if (obj instanceof Mesh) {
          const mat = Array.isArray(obj.material) ? obj.material[0] : obj.material;
          const isTranslucent = Boolean(mat && 'transparent' in mat && mat.transparent);
          obj.castShadow = enabled && !isTranslucent;
        }
      });
    }
  };

  const carriageKnobMeshes: Partial<Record<'lens' | 'source' | 'occluder', Mesh>> = {};
  if (typeof window !== 'undefined') {
    loadOpticalBenchPrecisionGlb(
      convexBenchGlbUrl,
      (parts) => {
        if (rigDisposed) {
          parts.dispose();
          return;
        }
        precisionGlbParts = parts;

        if (parts.endPedestalLeft && parts.endPedestalRight) {
          const pedL = parts.endPedestalLeft.clone(true);
          pedL.position.set(endLeftX, BENCH_RAIL_TOP_Y, 0);
          const pedR = parts.endPedestalRight.clone(true);
          pedR.position.set(endRightX, BENCH_RAIL_TOP_Y, 0);
          precisionPedestalsGroup.add(pedL, pedR);
          fallbackPedestalsGroup.visible = false;
        }

        if (parts.carriageBaseTemplate) {
          const carriageEntries: Array<[Group, 'lens' | 'source' | 'screen' | 'occluder']> = [
            [lensCarriage, 'lens'],
            [sourceCarriage, 'source'],
            [screenCarriage, 'screen'],
            [occCarriage, 'occluder'],
          ];
          let sharedCenteredKnobGeo: Mesh['geometry'] | null = null;
          for (const [carriage, key] of carriageEntries) {
            const fb = carriage.getObjectByName('Carriage_FallbackBody');
            if (fb) fb.visible = false;
            const inst = parts.carriageBaseTemplate.clone(true);
            inst.position.set(0, BENCH_RAIL_TOP_Y, 0);
            // The 16 cm screen sits at y = -8.18 (clamp bottom -8.825), which is lower than the
            // standard carriage post boss top (-7.80). Hide the tall post & side knob on the screen
            // carriage so the screen clamp rests cleanly atop a dedicated short stem from the bridge (-9.55).
            if (key === 'screen') {
              const hideNames = new Set([
                'Carriage_PostBoss',
                'Carriage_PostCollar',
                'Carriage_BrassSpindle',
                'Carriage_BrassNut',
                'Carriage_KnurledKnob',
                'Carriage_KnobCap',
              ]);
              inst.traverse((obj) => {
                if (hideNames.has(obj.name)) obj.visible = false;
              });
            } else {
              // Carriage_KnurledKnob is already centered around its own local origin in the quantized
              // GLB (with node translation [1.96, 2.10, 0] and scale [0.64, 0.64, 0.64]). Never call
              // BufferGeometry.translate() on normalized Int16 attributes (which wraps modulo 65536
              // and tears the knob mesh); only normalize position if a non-centered fallback arrives.
              const knobObj = inst.getObjectByName('Carriage_KnurledKnob');
              if (knobObj instanceof Mesh) {
                const posAttr = knobObj.geometry.getAttribute('position');
                const alreadyCentered =
                  knobObj.position.lengthSq() > 0.25 ||
                  Boolean(posAttr && 'normalized' in posAttr && posAttr.normalized);
                if (!alreadyCentered) {
                  if (!sharedCenteredKnobGeo) {
                    const centered = knobObj.geometry.clone();
                    centered.translate(-1.96, -2.10, 0);
                    sharedCenteredKnobGeo = centered;
                  }
                  knobObj.geometry = sharedCenteredKnobGeo;
                  knobObj.position.set(1.96, 2.10, 0);
                }
                carriageKnobMeshes[key] = knobObj;
              }
            }
            carriage.add(inst);
          }
        }

        if (parts.lensMountTemplate) {
          const mountInst = parts.lensMountTemplate.clone(true);
          precisionMountGroup.add(mountInst);
          precisionMountGroup.visible = !eyeModelActive;
          rimMesh.visible = false;
          lensBoss.visible = false;
        }

        if (parts.candleSaucerTemplate) {
          candleSaucerGlbGroup.add(parts.candleSaucerTemplate.clone(true));
          candleSaucerGlbGroup.visible = true;
          brassSaucer.visible = false;
        }

        if (parts.candleTopCapTemplate) {
          const capInst = parts.candleTopCapTemplate.clone(true);
          const prepared = prepareCandleTopCapMeshes(
            capInst,
            candleWaxMesh.material as MeshPhysicalMaterial,
            lastCandleCapWaxH,
          );
          candleTopCapMeshData = prepared.entries;
          candleWaxCapMat = prepared.aoCapMat;
          capInst.scale.set(1.018, 1.0, 1.018);
          candleTopCapGroup.add(capInst);
          candleTopCapGroup.visible = true;
        }

        if (parts.screenClampTemplate) {
          screenClampGlbGroup.add(parts.screenClampTemplate.clone(true));
          screenClampGlbGroup.visible = true;
          whiteClamp.visible = false;
        }

        applyBenchMicroSurfaceMaps(root, microMaps);
        onBenchAssetReady?.(parts);
      },
      () => {
        // Keep clean procedural fallback silently if GLB is unavailable (e.g., headless unit tests)
      },
    );
  }

  let lastLensRadiusCm = DEFAULT_LENS_RADIUS_CM;
  const updateLensGeometry = (focalLengthCm: number, lensRadiusCm: number) => {
    const safeF = Number.isFinite(focalLengthCm) && focalLengthCm > 0 ? focalLengthCm : 10;
    const safeR =
      Number.isFinite(lensRadiusCm) && lensRadiusCm > 0.2 ? lensRadiusCm : DEFAULT_LENS_RADIUS_CM;
    // Zero-GC axial scaling of cached base LatheGeometry when lens radius is unchanged
    if (Math.abs(safeR - lastLensRadiusCm) > 1e-4) {
      lastLensRadiusCm = safeR;
      glassMesh.geometry.dispose();
      glassMesh.geometry = buildBiconvexGlassGeometry(10, safeR);
      groundEdgeMesh.geometry.dispose();
      const nextEdge = new TorusGeometry(Math.max(0.5, safeR - 0.06), 0.11, 12, 64);
      nextEdge.rotateY(Math.PI / 2);
      groundEdgeMesh.geometry = nextEdge;
      rimMesh.geometry.dispose();
      rimMesh.geometry = new TorusGeometry(safeR + 0.15, 0.34, 20, 64);
      lensBoss.position.y = -(safeR + 0.55);
      const mountScale = safeR / 4.0;
      precisionMountGroup.scale.set(1, mountScale, mountScale);
    }
    glassMesh.scale.set(computeBiconvexThicknessScale(safeF, safeR, 10), 1, 1);
    // Keep half-lens occluder card strictly in front of the lens surface (zero glass penetration at any f!)
    halfCardGroup.position.x = computeAttachedOccluderVisualXCm(safeR, safeF);
  };

  const updateEyeLensModel = (enabled: boolean, retinaDistCm: number, lensOffsetYCm: number) => {
    eyeModelActive = enabled;
    eyeLensGroup.visible = enabled;
    glassMesh.visible = !enabled;
    groundEdgeMesh.visible = !enabled;
    const hasGlbMount = precisionMountGroup.children.length > 0;
    precisionMountGroup.visible = !enabled && hasGlbMount;
    rimMesh.visible = !enabled && !hasGlbMount;
    lensBoss.visible = !enabled && !hasGlbMount;
    lensCarriage.visible = !enabled;
    stemMesh.visible = !enabled;
    // Shrink optical axis dashed stroke thickness in eye close-up so it never obscures the retinal image
    principalAxisLine.scale.set(1, enabled ? 0.22 : 1, enabled ? 0.22 : 1);
    if (!enabled) return;
    const safeOffsetY = Number.isFinite(lensOffsetYCm) ? lensOffsetYCm : 0;
    const safeRetina = Number.isFinite(retinaDistCm) ? retinaDistCm : EYE_EMMETROPIA_RETINA_CM;
    eyeLensGroup.position.set(0, safeOffsetY, 0);
    const clampedRetina = Math.max(1.3, Math.min(4.2, safeRetina));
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
    const rxOuter = modeBEyeParts.baseRadius * stretchX;
    const nerveRelX = rxOuter * Math.sqrt(Math.max(0, 1 - (nerveY / modeBEyeParts.baseRadius) ** 2));
    const nerveWallX = anchorShiftX + rxOuter + nerveRelX;
    modeBEyeParts.opticNerveGroup.position.set(nerveWallX, nerveY, 0);
    // Align optic nerve stalk smoothly with the ellipsoidal outer sclera normal (zero inner-wall clipping!)
    const normalX = nerveRelX / Math.max(1e-4, rxOuter * rxOuter);
    const normalY = nerveY / (modeBEyeParts.baseRadius * modeBEyeParts.baseRadius);
    modeBEyeParts.opticNerveGroup.rotation.z = Math.atan2(normalY, normalX);
  };

  const updateFocalMarkers = (
    focalLengthCm: number,
    lensXCm = 0,
    lensOffsetYCm = 0,
    imageSideScale = 1,
    visible = true,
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
    // retinal 3D real image inside the eyeball (keep the ruler F / 2F badges below for distance reference!).
    const showAxisBeacons = visible && focalLengthCm > 2.2;
    const dotScale = Math.min(1.0, Math.max(0.22, focalLengthCm / 9.0));
    const badgeScale = Math.min(1.0, Math.max(0.46, (focalLengthCm * 0.85) / 3.4));
    // Only stagger 2F downward when badgeScale hits its 0.46 floor (f < 1.8 cm) and F/2F would horizontally collide;
    // keep cleanly above the tabletop top surface (y = -14.9).
    const staggerTwoF = focalLengthCm < 1.8 ? -0.36 : 0;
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
    for (const beacon of focalBeacons) {
      beacon.traverse((obj) => {
        const m = (obj as Mesh).material as MeshBasicMaterial | undefined;
        if (m && m.depthTest !== depthTest) {
          m.depthTest = depthTest;
        }
      });
    }
  };

  let currentOverlayMode: boolean | null = null;
  const setFocalBeaconsOverlayMode = (isOverlay: boolean) => {
    if (currentOverlayMode === isOverlay) return;
    currentOverlayMode = isOverlay;
    const targetParent = isOverlay ? focalOverlayGroup : focalUnderlayGroup;
    const roBase = isOverlay ? 30 : -20;
    for (const beacon of focalBeacons) {
      if (beacon.parent !== targetParent) {
        targetParent.add(beacon);
      }
      // Child order in createSharedFocalMarker: [darkBacking, darkCoreBacking, axisRing, coreDot]
      // Always depthTest=false in both underlay (before main scene) and overlay (after Mode B 3D image)
      // so F/2F beacons sit cleanly at the very bottom or very top with zero z-fighting/clipping.
      beacon.children.forEach((child, idx) => {
        child.renderOrder = idx <= 1 ? roBase : roBase + idx - 1;
        const m = (child as Mesh).material as MeshBasicMaterial | undefined;
        if (m && m.depthTest !== false) {
          m.depthTest = false;
        }
      });
    }
  };

  const setCandlePhase = (timeSec: number, swayStrength = 1.0) => {
    lastCandleBreath = liveCandleFlame.setPhase(timeSec, swayStrength);
    spatialCandleFlame.setPhase(timeSec, swayStrength);
    const glow = candleLightActive ? lastCandleBreath : 0;
    syncParaffinWaxMaterial(candleWaxMesh.material as MeshPhysicalMaterial, glow);
    if (candleWaxCapMat) candleWaxCapMat.emissiveIntensity = 0.84 * glow;
  };

  const setCandleDragTilt = (tiltXCm: number) => {
    liveCandleFlame.setDragTilt(tiltXCm);
    spatialCandleFlame.setDragTilt(tiltXCm * 0.85);
  };

  const setCarriageKnobSpin = (positions: { lensXCm: number; sourceXCm: number; occluderXCm: number }) => {
    if (carriageKnobMeshes.lens && Number.isFinite(positions.lensXCm)) {
      carriageKnobMeshes.lens.rotation.x = positions.lensXCm * 0.42;
    }
    if (carriageKnobMeshes.source && Number.isFinite(positions.sourceXCm)) {
      carriageKnobMeshes.source.rotation.x = positions.sourceXCm * 0.42;
    }
    if (carriageKnobMeshes.occluder && Number.isFinite(positions.occluderXCm)) {
      carriageKnobMeshes.occluder.rotation.x = positions.occluderXCm * 0.42;
    }
  };

  const setCandleLightEnabled = (enabled: boolean) => {
    candleLightActive = enabled;
    liveCandleFlame.setLightEnabled(enabled);
    const glow = enabled ? lastCandleBreath : 0;
    syncParaffinWaxMaterial(candleWaxMesh.material as MeshPhysicalMaterial, glow);
    if (candleWaxCapMat) candleWaxCapMat.emissiveIntensity = 0.84 * glow;
  };

  const setSourceLocalLight = (
    kind: 'f-led' | 'candle' | 'point-bulb' | 'uniform-disk' | 'none',
    yCm = 0,
  ) => {
    if (kind === 'f-led') {
      sourceBounceLight.color.setHex(0xff2a32);
      sourceBounceLight.intensity = 1.8;
      sourceBounceLight.distance = 18;
      sourceBounceLight.position.set(2.2, 1.8 + yCm, 0);
    } else if (kind === 'point-bulb') {
      sourceBounceLight.color.setHex(0xffd678);
      sourceBounceLight.intensity = 11.0;
      sourceBounceLight.distance = 24;
      sourceBounceLight.position.set(0.4, yCm, 0);
    } else if (kind === 'uniform-disk') {
      sourceBounceLight.color.setHex(0xdceeff);
      sourceBounceLight.intensity = 12.0;
      sourceBounceLight.distance = 28;
      sourceBounceLight.position.set(1.2, yCm, 0);
    } else {
      sourceBounceLight.intensity = 0;
    }
  };

  const setCarriageShadowPositions = (positions: ReadonlyArray<{ x: number; visible: boolean }>) => {
    tabletopHandle.setCarriageShadowPositions(positions);
  };

  const setScreenTexture = (tex: Texture) => {
    const fm = frontFace.material as MeshBasicMaterial;
    const rm = rearFace.material as MeshBasicMaterial;
    if (fm.map !== tex) {
      const defineChanged = (fm.map === null) !== (tex === null);
      fm.map = tex;
      if (defineChanged) fm.needsUpdate = true;
    }
    if (rm.map !== tex) {
      const defineChanged = (rm.map === null) !== (tex === null);
      rm.map = tex;
      if (defineChanged) rm.needsUpdate = true;
    }
  };

  const setQualityTier = (tier: QualityTier) => {
    if (glassMat instanceof MeshPhysicalMaterial) {
      enhanceOpticalLensGlassMaterial(glassMat, tier);
    }
    setBenchShadowCasting(QUALITY_PROFILES[tier].onDemandShadows);
    tabletopHandle.setContactShadowsVisible(QUALITY_PROFILES[tier].contactShadow);
    tabletopHandle.setHighTierPolish(tier === 'high');
  };

  const dispose = () => {
    rigDisposed = true;
    // Detach externally owned screenFrontTexture so disposeObject never double-disposes screenRt.texture
    (frontFace.material as MeshBasicMaterial).map = null;
    (rearFace.material as MeshBasicMaterial).map = null;
    rulerMat.map = null;
    rulerTexCentered.dispose();
    rulerTexZeroTo100?.dispose();
    disposeRays();
    spatialSilhouette.dispose();
    tabletopHandle.group.removeFromParent();
    tabletopHandle.dispose();
    liveCandleFlame.group.removeFromParent();
    liveCandleFlame.dispose();
    spatialCandleFlame.group.removeFromParent();
    spatialCandleFlame.dispose();
    if (candleWaxCapMat) {
      candleWaxCapMat.aoMap = null;
      candleWaxCapMat = null;
    }
    precisionGlbParts?.dispose();
    microMaps.dispose();
    disposeObject(root);
    disposeObject(focalUnderlayGroup);
    disposeObject(focalOverlayGroup);
  };

  return {
    root,
    focalUnderlayGroup,
    focalOverlayGroup,
    focalBeacons,
    rulerMesh,
    setRulerMode,
    focalMarkers,
    lensAssembly: {
      group: lensGroup,
      glassMesh,
      groundEdgeMesh,
      rimMesh,
      bossMesh: lensBoss,
      precisionMountGroup,
      eyeLensGroup,
      stemMesh,
      dragHitbox: lensDragHitbox,
    },
    sourceAssembly: {
      group: sourceGroup,
      carriageGroup: sourceCarriage,
      stemMesh: sourceStem,
      fLedGroup,
      candleGroup,
      candleSaucerMesh: brassSaucer,
      candleSaucerGlbGroup,
      candleWaxMesh,
      candleTopCapGroup,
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
      oneShapeLabel,
      dragHitbox: occDragHitbox,
    },
    virtualImageGroup,
    spatialImage: {
      group: virtualImageGroup,
      fLedGroup: imgFLedGroup,
      candleGroup: imgCandleGroup,
      pointBulbGroup: imgPointBulbGroup,
      candleSaucerMesh: imgCandleSaucer,
      candleWaxMesh: imgCandleWax,
      candleWickMesh: imgCandleWick,
      candleFlameGroup: imgCandleFlameGroup,
      setOpacity: setSpatialImageOpacity,
      setVirtualStyle: setSpatialImageVirtualStyle,
      setOcclusionDim: setSpatialOcclusionDim,
      isVirtualStyle: isSpatialImageVirtualStyle,
    },
    spatialSilhouette,
    imagePointMarker,
    candleProbeDragTarget,
    reversibilityGhostGroup,
    updateSplitDistLabels,
    raysGroup,
    coneGroup,
    blindZoneGroup,
    principalAxisLine,
    updateCandleProbeMarkers,
    updateLensGeometry,
    updateEyeLensModel,
    updateFocalMarkers,
    setFocalBeaconsDepthTest,
    setFocalBeaconsOverlayMode,
    setCandlePhase,
    setCandleDragTilt,
    setCarriageKnobSpin,
    updateCandleWaxHeight,
    setCandleLightEnabled,
    setSourceLocalLight,
    triggerSnapPulse,
    stepSnapPulse,
    setCarriageShadowPositions,
    setScreenTexture,
    setQualityTier,
    getPrecisionLensMountTemplate: () => precisionGlbParts?.lensMountTemplate ?? null,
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
