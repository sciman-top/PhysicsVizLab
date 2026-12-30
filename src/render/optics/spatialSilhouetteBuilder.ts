import {
  BoxGeometry,
  BufferGeometry,
  CanvasTexture,
  DoubleSide,
  ExtrudeGeometry,
  Float32BufferAttribute,
  Group,
  LinearFilter,
  Mesh,
  MeshBasicMaterial,
  Path,
  Plane,
  Shape,
  Sprite,
  SRGBColorSpace,
  Vector3,
} from 'three';
import {
  ONE_OCCLUDER_SPEC,
  type SourceKind,
} from '../../domain/optics/presets';
import { solveSilhouetteConjugate } from '../../domain/optics/opticalCapabilities';
import { getOneCharPolygon2D } from './occluderGlsl';
import { LAYER_VIRTUAL_IMAGE } from './offscreenPasses';
import { createOpticsLabelSprite } from './sharedOpticsPrimitives';

const SILHOUETTE_REAL_BORDER_HEX = 0xf1f5f9;
const SILHOUETTE_VIRTUAL_BORDER_HEX = 0x93c5fd;
const SILHOUETTE_BACKLIGHT_WHITE_HEX = 0xf8fbff;
const SILHOUETTE_BACKLIGHT_CANDLE_HEX = 0xffda80;
const SILHOUETTE_BACKLIGHT_FLED_HEX = 0xff4750;
const SILHOUETTE_CHAR_REAL_FILL_HEX = 0x04070e;
const SILHOUETTE_CHAR_VIRTUAL_FILL_HEX = 0x0c1424;
const SILHOUETTE_CARD_REAL_FILL_HEX = 0x050811;
const SILHOUETTE_CARD_VIRTUAL_FILL_HEX = 0x0c1424;

export interface SpatialSilhouetteUpdateParams {
  visible: boolean;
  occluderMode: number;
  occluderXCm: number;
  occluderOffsetYCm: number;
  occluderCardSizeCm: number;
  focalLengthCm: number;
  lensXCm: number;
  lensOffsetYCm: number;
  objectDistanceCm: number;
  collimatedParallel: boolean;
  screenXCm?: number;
  screenRemoved?: boolean;
  hasSourceVirtualVisible?: boolean;
  sourceKind?: SourceKind;
  xSign?: number;
}

export interface SpatialSilhouetteBounds {
  readonly worldXCm: number;
  readonly yMinCm: number;
  readonly yMaxCm: number;
  readonly zMinCm: number;
  readonly zMaxCm: number;
}

export interface SpatialSilhouetteController {
  readonly group: Group;
  readonly meshGroup: Group;
  readonly overlayGroup: Group;
  readonly update: (params: SpatialSilhouetteUpdateParams) => void;
  readonly isVirtualVisible: () => boolean;
  readonly getActiveWorldBounds: () => SpatialSilhouetteBounds | null;
  readonly dispose: () => void;
}

/**
 * Generates a subtle radial optical-beam falloff texture (bright center, gently softened rim)
 * multiplied with the active light source hue so aerial silhouettes look like optical light fields
 * rather than flat single-color paper cutouts.
 */
function createRadialOpticalSpotTexture(): CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const cx = size * 0.5;
    const grad = ctx.createRadialGradient(cx, cx, size * 0.04, cx, cx, size * 0.5);
    grad.addColorStop(0.0, 'rgba(255, 255, 255, 1.0)');
    grad.addColorStop(0.58, 'rgba(246, 249, 255, 0.96)');
    grad.addColorStop(0.84, 'rgba(222, 232, 246, 0.88)');
    grad.addColorStop(1.0, 'rgba(188, 204, 226, 0.76)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new CanvasTexture(canvas);
  tex.colorSpace = SRGBColorSpace;
  tex.minFilter = LinearFilter;
  tex.magFilter = LinearFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Builds a single-draw-call 3D mesh ring (continuous when `dashCount === 1` and `dutyCycle === 1`,
 * or crisp physical 3D arc dashes when `dashCount > 1`) in the YZ plane (`x = 0`).
 * Replaces WebGL `LineDashedMaterial` (locked to 1 px on Windows/ANGLE) so virtual dashed rings
 * remain unmistakably legible even from the back row of a classroom.
 */
function buildCircularRibbonRingGeometry(
  innerR: number,
  outerR: number,
  dashCount: number,
  dutyCycle: number,
  subSegsPerDash: number,
): BufferGeometry {
  const positions: number[] = [];
  const step = (Math.PI * 2) / dashCount;
  const arcSpan = step * dutyCycle;
  for (let d = 0; d < dashCount; d++) {
    const aStart = d * step;
    for (let s = 0; s < subSegsPerDash; s++) {
      const a0 = aStart + (s / subSegsPerDash) * arcSpan;
      const a1 = aStart + ((s + 1) / subSegsPerDash) * arcSpan;
      const s0 = Math.sin(a0);
      const c0 = Math.cos(a0);
      const s1 = Math.sin(a1);
      const c1 = Math.cos(a1);
      // Triangle 1: (in0, out0, out1)
      positions.push(
        0, innerR * s0, innerR * c0,
        0, outerR * s0, outerR * c0,
        0, outerR * s1, outerR * c1,
      );
      // Triangle 2: (in0, out1, in1)
      positions.push(
        0, innerR * s0, innerR * c0,
        0, outerR * s1, outerR * c1,
        0, innerR * s1, innerR * c1,
      );
    }
  }
  const geo = new BufferGeometry();
  geo.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds a single-draw-call 3D mesh rectangular border in unit YZ space (`y ∈ [0, 1], z ∈ [-0.5, 0.5]`),
 * supporting both crisp continuous frames (`dashesPerEdge = 1, duty = 1`) and bold dashed virtual frames
 * without WebGL 1 px line limitations.
 */
function buildRectRibbonBorderGeometry(
  thickness: number,
  dashesPerEdge: number,
  dutyCycle: number,
): BufferGeometry {
  const positions: number[] = [];
  const pushQuad = (y0: number, y1: number, z0: number, z1: number) => {
    positions.push(
      0, y0, z0, 0, y1, z0, 0, y1, z1,
      0, y0, z0, 0, y1, z1, 0, y0, z1,
    );
  };
  const halfT = thickness * 0.5;
  const step = 1 / dashesPerEdge;
  const span = step * dutyCycle;
  for (let i = 0; i < dashesPerEdge; i++) {
    const t0 = i * step + (dashesPerEdge > 1 ? step * (1 - dutyCycle) * 0.5 : 0);
    const t1 = Math.min(1, t0 + span);
    // Left vertical edge (z = -0.5) & Right vertical edge (z = +0.5)
    pushQuad(t0, t1, -0.5 - halfT, -0.5 + halfT);
    pushQuad(t0, t1, 0.5 - halfT, 0.5 + halfT);
    // Bottom horizontal edge (y = 0) & Top horizontal edge (y = 1)
    const z0 = -0.5 + t0;
    const z1 = -0.5 + t1;
    pushQuad(-halfT, halfT, z0, z1);
    pushQuad(1 - halfT, 1 + halfT, z0, z1);
  }
  const geo = new BufferGeometry();
  geo.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds a hollow rectangular frame around unit [0, 1] x [-0.5, 0.5] so the backlit glow
 * surrounds the dark square card silhouette without ever overlapping or tinting its black interior.
 */
function buildCardBacklightHaloGeometry(): ExtrudeGeometry {
  const pad = 0.028;
  const outer = new Shape();
  outer.moveTo(-0.5 - pad, -pad);
  outer.lineTo(0.5 + pad, -pad);
  outer.lineTo(0.5 + pad, 1 + pad);
  outer.lineTo(-0.5 - pad, 1 + pad);
  outer.closePath();

  const innerHole = new Path();
  innerHole.moveTo(-0.5, 0);
  innerHole.lineTo(-0.5, 1);
  innerHole.lineTo(0.5, 1);
  innerHole.lineTo(0.5, 0);
  innerHole.closePath();
  outer.holes.push(innerHole);

  const geo = new ExtrudeGeometry(outer, { depth: 0.04, bevelEnabled: false });
  geo.translate(0, 0, -0.02);
  geo.rotateY(-Math.PI / 2);
  return geo;
}

/**
 * Builds strictly complementary, non-overlapping 3D geometries for the circular "1"-shape silhouette:
 *   - `backlightDiskGeo`: circular aperture strictly minus the pointed-top "1" polygon, with radial UVs
 *     mapped to [0, 1] across `[-r, +r]` for authentic soft optical beam falloff.
 *   - `oneCharGeo`: pointed-top "1" clipped cleanly to the circular aperture arc `r = holeRadiusCm`
 *     (never pokes past the outer circular rim, faithful to the physical 1-shape screen & screen projection).
 *   - `solidRingGeo` / `dashedRingGeo`: true 3D ribbon rings (subtle thin solid rim for real; unmistakable
 *     26-dash ice-blue 3D arc ring for virtual) immune to WebGL 1 px line caps.
 */
function buildOneShapeSilhouetteGeometry(): {
  backlightDiskGeo: ExtrudeGeometry;
  oneCharGeo: ExtrudeGeometry;
  solidRingGeo: BufferGeometry;
  dashedRingGeo: BufferGeometry;
} {
  const s = ONE_OCCLUDER_SPEC;
  const r = s.holeRadiusCm;
  const w = s.stemHalfWidthCm;
  const yJoin = -Math.sqrt(Math.max(0, r * r - w * w));
  const thetaR = Math.atan2(yJoin, w);
  const thetaL = Math.atan2(yJoin, -w);

  // Poly indices from getOneCharPolygon2D():
  // [0] (-w, stemBottom), [1] (+w, stemBottom), [2] (+w, ySerifJoin),
  // [3] (serifTipZ, serifBottom), [4] (serifTipZ, serifTop), [5] (-w, stemTop)
  const poly = getOneCharPolygon2D();
  const vRightJoin = poly[2]!;
  const vSerifBot = poly[3]!;
  const vSerifTop = poly[4]!;
  const vApex = poly[5]!;

  // 1. Complementary illuminated aperture: outer circular arc (P_R -> CCW -> P_L) minus the "1" stroke
  const openShape = new Shape();
  openShape.moveTo(w, yJoin);
  openShape.absarc(0, 0, r, thetaR, thetaL + Math.PI * 2, false);
  openShape.lineTo(vApex.z, vApex.y);
  openShape.lineTo(vSerifTop.z, vSerifTop.y);
  openShape.lineTo(vSerifBot.z, vSerifBot.y);
  openShape.lineTo(vRightJoin.z, vRightJoin.y);
  openShape.closePath();

  const backlightDiskGeo = new ExtrudeGeometry(openShape, {
    depth: 0.044,
    bevelEnabled: false,
    curveSegments: 48,
  });
  backlightDiskGeo.translate(0, 0, -0.022);
  backlightDiskGeo.rotateY(-Math.PI / 2);

  // Normalize UVs strictly onto circular aperture disk [-r, +r] -> [0, 1] for radial optical falloff
  const posAttr = backlightDiskGeo.getAttribute('position');
  const uvArr = new Float32Array(posAttr.count * 2);
  const invDiam = 1 / (2 * r);
  for (let i = 0; i < posAttr.count; i++) {
    uvArr[i * 2] = 0.5 + posAttr.getZ(i) * invDiam;
    uvArr[i * 2 + 1] = 0.5 + posAttr.getY(i) * invDiam;
  }
  backlightDiskGeo.setAttribute('uv', new Float32BufferAttribute(uvArr, 2));

  // 2. Crisp pure-black "1" silhouette clipped cleanly to the circular aperture bottom arc
  const oneShape = new Shape();
  oneShape.moveTo(-w, yJoin);
  oneShape.absarc(0, 0, r, thetaL, thetaR, false);
  oneShape.lineTo(vRightJoin.z, vRightJoin.y);
  oneShape.lineTo(vSerifBot.z, vSerifBot.y);
  oneShape.lineTo(vSerifTop.z, vSerifTop.y);
  oneShape.lineTo(vApex.z, vApex.y);
  oneShape.closePath();

  const oneCharGeo = new ExtrudeGeometry(oneShape, {
    depth: 0.05,
    bevelEnabled: false,
    curveSegments: 12,
  });
  oneCharGeo.translate(0, 0, -0.025);
  oneCharGeo.rotateY(-Math.PI / 2);

  // 3. True 3D ribbon rings: subtle thin continuous rim for real, bold 26-segment dashed arc ring for virtual
  const solidRingGeo = buildCircularRibbonRingGeometry(r - 0.01, r + 0.045, 1, 1, 64);
  const dashedRingGeo = buildCircularRibbonRingGeometry(r - 0.015, r + 0.095, 26, 0.56, 3);

  return { backlightDiskGeo, oneCharGeo, solidRingGeo, dashedRingGeo };
}

/**
 * Builds and manages the 3D spatial silhouette image (剪影实像 / 剪影虚像) of the active occluder:
 *   - Mode 1 (square card): ultra-thin pure-black card silhouette with non-overlapping source-colored rim glow.
 *   - Mode 2 ("1"-shaped screen): circular aperture with strictly complementary radial-lit opening and
 *     crisp "1" silhouette clipped flush to the circular rim — zero cyan cartoon outlines, zero AgX muddiness.
 *
 * Visual distinction between Real and Virtual silhouettes matches the lesson's global real/virtual grammar:
 *   - Real silhouette (`u_occ > f`, layer 0): vivid screen-like opacity (`0.88` light / `0.96` shadow),
 *     subtle continuous neutral rim, solid-bordered `剪影实像` badge.
 *   - Virtual silhouette (`u_occ < f`, `LAYER_VIRTUAL_IMAGE`): airy translucent ghost opacity (`0.28–0.32`
 *     light / `0.46` shadow matching F-LED & candle virtual images), bold 3D dashed ice-blue perimeter ring
 *     (immune to WebGL 1 px line caps), dashed-bordered `剪影虚像` badge.
 */
export function createSpatialSilhouetteController(benchTopClipY: number): SpatialSilhouetteController {
  const group = new Group();
  group.name = 'SpatialSilhouette_Root';
  group.visible = false;

  const meshGroup = new Group();
  meshGroup.name = 'SpatialSilhouette_Meshes';
  group.add(meshGroup);

  const overlayGroup = new Group();
  overlayGroup.name = 'SpatialSilhouette_Overlay';
  group.add(overlayGroup);

  const clipPlane = new Plane(new Vector3(0, 1, 0), -benchTopClipY);
  const clipPlanes = [clipPlane];

  const radialSpotTex = createRadialOpticalSpotTexture();

  const backlightDiskMat = new MeshBasicMaterial({
    color: SILHOUETTE_BACKLIGHT_WHITE_HEX,
    ...(radialSpotTex ? { map: radialSpotTex } : {}),
    transparent: true,
    opacity: 0.88,
    side: DoubleSide,
    depthWrite: false,
    toneMapped: false,
    clippingPlanes: clipPlanes,
  });

  const oneCharFillMat = new MeshBasicMaterial({
    color: SILHOUETTE_CHAR_REAL_FILL_HEX,
    transparent: true,
    opacity: 0.96,
    side: DoubleSide,
    depthWrite: false,
    toneMapped: false,
    clippingPlanes: clipPlanes,
  });

  const cardBacklightHaloMat = new MeshBasicMaterial({
    color: SILHOUETTE_BACKLIGHT_WHITE_HEX,
    transparent: true,
    opacity: 0.26,
    side: DoubleSide,
    depthWrite: false,
    toneMapped: false,
    clippingPlanes: clipPlanes,
  });

  const cardFillMat = new MeshBasicMaterial({
    color: SILHOUETTE_CARD_REAL_FILL_HEX,
    transparent: true,
    opacity: 0.92,
    side: DoubleSide,
    depthWrite: false,
    toneMapped: false,
    clippingPlanes: clipPlanes,
  });

  const solidBorderMat = new MeshBasicMaterial({
    color: SILHOUETTE_REAL_BORDER_HEX,
    transparent: true,
    opacity: 0.62,
    side: DoubleSide,
    depthWrite: false,
    toneMapped: false,
    clippingPlanes: clipPlanes,
  });

  const dashedBorderMat = new MeshBasicMaterial({
    color: SILHOUETTE_VIRTUAL_BORDER_HEX,
    transparent: true,
    opacity: 0.92,
    side: DoubleSide,
    depthWrite: false,
    toneMapped: false,
    clippingPlanes: clipPlanes,
  });

  // --- Mode 1: Ultra-Thin Pure-Black Square Card Silhouette (unit y in [0, 1], z in [-0.5, 0.5]) ---
  const cardGroup = new Group();
  cardGroup.name = 'SpatialSilhouette_Card';
  const cardHaloGeo = buildCardBacklightHaloGeometry();
  const cardHaloMesh = new Mesh(cardHaloGeo, cardBacklightHaloMat);
  cardHaloMesh.renderOrder = 2;
  const cardBoxGeo = new BoxGeometry(0.05, 1, 1);
  cardBoxGeo.translate(0, 0.5, 0);
  const cardMesh = new Mesh(cardBoxGeo, cardFillMat);
  cardMesh.renderOrder = 3;
  const cardSolidBorderGeo = buildRectRibbonBorderGeometry(0.011, 1, 1);
  const cardSolidBorder = new Mesh(cardSolidBorderGeo, solidBorderMat);
  cardSolidBorder.name = 'SpatialSilhouette_CardSolidBorder';
  cardSolidBorder.renderOrder = 4;
  const cardDashedBorderGeo = buildRectRibbonBorderGeometry(0.022, 9, 0.56);
  const cardDashedBorder = new Mesh(cardDashedBorderGeo, dashedBorderMat);
  cardDashedBorder.name = 'SpatialSilhouette_CardDashedBorder';
  cardDashedBorder.renderOrder = 4;
  cardGroup.add(cardHaloMesh, cardMesh, cardSolidBorder, cardDashedBorder);
  meshGroup.add(cardGroup);

  // --- Mode 2: Circular Aperture with Complementary Radial-Lit Opening + Pure-Black "1" Silhouette ---
  const oneGroup = new Group();
  oneGroup.name = 'SpatialSilhouette_OneShape';
  const oneGeos = buildOneShapeSilhouetteGeometry();
  const oneBacklightMesh = new Mesh(oneGeos.backlightDiskGeo, backlightDiskMat);
  oneBacklightMesh.name = 'SpatialSilhouette_OneBacklight';
  oneBacklightMesh.renderOrder = 2;
  const oneCharMesh = new Mesh(oneGeos.oneCharGeo, oneCharFillMat);
  oneCharMesh.name = 'SpatialSilhouette_OneChar';
  oneCharMesh.renderOrder = 3;
  const oneSolidRing = new Mesh(oneGeos.solidRingGeo, solidBorderMat);
  oneSolidRing.name = 'SpatialSilhouette_OneSolidRing';
  oneSolidRing.renderOrder = 4;
  const oneDashedRing = new Mesh(oneGeos.dashedRingGeo, dashedBorderMat);
  oneDashedRing.name = 'SpatialSilhouette_OneDashedRing';
  oneDashedRing.renderOrder = 4;
  oneGroup.add(oneBacklightMesh, oneCharMesh, oneSolidRing, oneDashedRing);
  meshGroup.add(oneGroup);

  let realLabelSprite: Sprite | null = null;
  let virtualLabelSprite: Sprite | null = null;
  let currentVirtualVisible = false;
  let activeBounds: SpatialSilhouetteBounds | null = null;

  const ensureLabel = (kind: 'real' | 'virtual'): Sprite | null => {
    if (typeof document === 'undefined') return null;
    if (kind === 'real') {
      if (!realLabelSprite) {
        realLabelSprite = createOpticsLabelSprite('剪影实像', {
          borderHex: 'rgba(226, 232, 240, 0.90)',
          textHex: '#f8fafc',
          scale: [9.4, 2.35],
          fontSizePx: 62,
          dashedBorder: false,
        });
        overlayGroup.add(realLabelSprite);
      }
      return realLabelSprite;
    }
    if (!virtualLabelSprite) {
      virtualLabelSprite = createOpticsLabelSprite('剪影虚像', {
        borderHex: 'rgba(147, 197, 253, 0.94)',
        textHex: '#dbeafe',
        scale: [9.4, 2.35],
        fontSizePx: 62,
        dashedBorder: true,
      });
      overlayGroup.add(virtualLabelSprite);
    }
    return virtualLabelSprite;
  };

  const setMeshLayer = (layer: number) => {
    meshGroup.traverse((obj) => {
      obj.layers.set(layer);
    });
  };

  const update = (params: SpatialSilhouetteUpdateParams) => {
    currentVirtualVisible = false;
    activeBounds = null;
    if (realLabelSprite) realLabelSprite.visible = false;
    if (virtualLabelSprite) virtualLabelSprite.visible = false;

    const {
      visible,
      occluderMode,
      occluderXCm,
      occluderOffsetYCm,
      occluderCardSizeCm,
      focalLengthCm,
      lensXCm,
      lensOffsetYCm,
      objectDistanceCm,
      collimatedParallel,
      screenXCm,
      screenRemoved = false,
      hasSourceVirtualVisible = false,
      sourceKind = 'uniform-disk',
      xSign = 1,
    } = params;

    // Single source of truth for silhouette conjugation (excludes point-bulb, collimated, attached baffle, focal plane)
    if (!visible || (occluderMode !== 1 && occluderMode !== 2)) {
      group.visible = false;
      return;
    }

    const conj = solveSilhouetteConjugate({
      sourceKind,
      collimatedParallel,
      focalLengthCm,
      objectDistanceCm,
      lensXCm,
      lensOffsetYCm,
      occluderMode,
      occluderXCm,
      occluderOffsetYCm,
      occluderCardSizeCm,
    });
    if (!conj || !conj.withinSpatialRange) {
      group.visible = false;
      return;
    }

    const vOcc = conj.vOccCm;
    const mOcc = conj.mOcc;
    const isVirtual = conj.kind === 'virtual';

    // P1-1: If an opaque screen stands in front of a real silhouette image, rays are intercepted
    // before converging, so the aerial real silhouette behind the screen must not be shown.
    if (!isVirtual && !screenRemoved && screenXCm !== undefined && vOcc > screenXCm + 0.35) {
      group.visible = false;
      return;
    }

    currentVirtualVisible = isVirtual;
    group.visible = true;

    // Slight front offset when a real silhouette coincides with the physical screen so the rim stays crisp
    let drawLocalX = vOcc;
    if (!isVirtual && !screenRemoved && screenXCm !== undefined && Math.abs(vOcc - screenXCm) <= 0.35) {
      drawLocalX = screenXCm - 0.18;
    }
    const worldX = lensXCm + xSign * drawLocalX;

    // True un-tonemapped source light hue matching the physical backlight/emitter and screen projection:
    //   - uniform-disk: bright clean white diffuse backlight
    //   - candle: warm luminous golden glow (zero AgX muddy brown shift)
    //   - f-led: vivid crimson defocused glow
    const diskHex =
      sourceKind === 'f-led'
        ? SILHOUETTE_BACKLIGHT_FLED_HEX
        : sourceKind === 'candle'
          ? SILHOUETTE_BACKLIGHT_CANDLE_HEX
          : SILHOUETTE_BACKLIGHT_WHITE_HEX;
    const sourceDiskGain =
      sourceKind === 'uniform-disk' ? 1.0 : sourceKind === 'candle' ? 0.92 : 0.88;
    backlightDiskMat.color.setHex(diskHex);
    cardBacklightHaloMat.color.setHex(diskHex);

    // Real silhouette: crisp, vivid screen-like projection (`0.88` light, `0.96` pure black shadow).
    // Virtual silhouette: airy translucent ghost (`0.30` light, `0.46` translucent shadow) aligned with
    // F-LED & candle virtual-image opacity (`0.24–0.36`) so axis lines and rear objects shine through clearly.
    const baseDiskOpacity = isVirtual ? (hasSourceVirtualVisible ? 0.21 : 0.30) : 0.88;
    backlightDiskMat.opacity = baseDiskOpacity * sourceDiskGain;
    oneCharFillMat.color.setHex(isVirtual ? SILHOUETTE_CHAR_VIRTUAL_FILL_HEX : SILHOUETTE_CHAR_REAL_FILL_HEX);
    oneCharFillMat.opacity = isVirtual ? 0.46 : 0.96;
    cardFillMat.color.setHex(isVirtual ? SILHOUETTE_CARD_VIRTUAL_FILL_HEX : SILHOUETTE_CARD_REAL_FILL_HEX);
    cardFillMat.opacity = isVirtual ? 0.36 : 0.92;
    cardBacklightHaloMat.opacity = (isVirtual ? 0.14 : 0.26) * sourceDiskGain;
    setMeshLayer(isVirtual ? LAYER_VIRTUAL_IMAGE : 0);

    let topY: number;

    if (occluderMode === 1) {
      cardGroup.visible = true;
      oneGroup.visible = false;
      cardSolidBorder.visible = !isVirtual;
      cardDashedBorder.visible = isVirtual;
      cardGroup.position.set(worldX, lensOffsetYCm + mOcc * occluderOffsetYCm, 0);
      cardGroup.scale.set(1, mOcc * occluderCardSizeCm, xSign * mOcc * occluderCardSizeCm);
      const yA = lensOffsetYCm + mOcc * occluderOffsetYCm;
      const yB = lensOffsetYCm + mOcc * (occluderOffsetYCm + occluderCardSizeCm);
      const halfZ = 0.5 * Math.abs(mOcc) * occluderCardSizeCm;
      activeBounds = {
        worldXCm: worldX,
        yMinCm: Math.min(yA, yB),
        yMaxCm: Math.max(yA, yB),
        zMinCm: -halfZ,
        zMaxCm: halfZ,
      };
      topY = Math.max(yA, yB);
    } else {
      cardGroup.visible = false;
      oneGroup.visible = true;
      oneSolidRing.visible = !isVirtual;
      oneDashedRing.visible = isVirtual;
      oneGroup.position.set(worldX, lensOffsetYCm + mOcc * (occluderOffsetYCm - lensOffsetYCm), 0);
      oneGroup.scale.set(1, mOcc, xSign * mOcc);
      const yA = lensOffsetYCm + mOcc * (occluderOffsetYCm - ONE_OCCLUDER_SPEC.holeRadiusCm - lensOffsetYCm);
      const yB = lensOffsetYCm + mOcc * (occluderOffsetYCm + ONE_OCCLUDER_SPEC.holeRadiusCm - lensOffsetYCm);
      const halfZ = Math.abs(mOcc) * ONE_OCCLUDER_SPEC.holeRadiusCm;
      activeBounds = {
        worldXCm: worldX,
        yMinCm: Math.min(yA, yB),
        yMaxCm: Math.max(yA, yB),
        zMinCm: -halfZ,
        zMaxCm: halfZ,
      };
      topY = Math.max(yA, yB);
    }

    // Place back-row-legible label cleanly above the aperture/card top (no leader stem)
    const label = ensureLabel(isVirtual ? 'virtual' : 'real');
    const clampedTopY = Math.min(10.8, Math.max(benchTopClipY + 0.5, topY));
    const labelY = Math.min(12.6, Math.max(clampedTopY + 1.55, lensOffsetYCm + 4.2));
    if (label) {
      label.position.set(worldX, labelY, 0.36);
      label.visible = true;
    }
  };

  const dispose = () => {
    cardHaloGeo.dispose();
    cardBoxGeo.dispose();
    cardSolidBorderGeo.dispose();
    cardDashedBorderGeo.dispose();
    oneGeos.backlightDiskGeo.dispose();
    oneGeos.oneCharGeo.dispose();
    oneGeos.solidRingGeo.dispose();
    oneGeos.dashedRingGeo.dispose();
    radialSpotTex?.dispose();
    backlightDiskMat.dispose();
    oneCharFillMat.dispose();
    cardBacklightHaloMat.dispose();
    cardFillMat.dispose();
    solidBorderMat.dispose();
    dashedBorderMat.dispose();
    for (const spr of [realLabelSprite, virtualLabelSprite]) {
      if (!spr) continue;
      spr.material.map?.dispose();
      spr.material.dispose();
    }
    realLabelSprite = null;
    virtualLabelSprite = null;
  };

  return {
    group,
    meshGroup,
    overlayGroup,
    update,
    isVirtualVisible: () => currentVirtualVisible,
    getActiveWorldBounds: () => activeBounds,
    dispose,
  };
}
