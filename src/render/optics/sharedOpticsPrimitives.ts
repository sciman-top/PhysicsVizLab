/**
 * Shared 3D Optics Primitives — Single Source of Truth for all convex-lens modes
 * (Mode A optical bench, Mode B 3D conjugate imaging, Mode C human eye & eye-viewing-lens).
 *
 * Centralizes apparatus geometry & visual tokens that MUST remain visually identical across modes:
 *   - F / 2F focal beacons (dual-ring + dark contrast outline + luminous core + vertical hairline + rail badge)
 *   - Physical biconvex / biconcave lens LatheGeometry builders & optical glass/barrel materials
 *   - Precision F-LED lamp housing & 23-chip glowing "F" image array
 *   - Thin-cylinder reference strokes for every teaching line (THREE.Line is locked to 1 px on Windows/ANGLE)
 *   - Unified 3D floating annotation label sprites & dashed optical axis line
 */

import convexBenchPlaqueUrl from '../../../assets/nameplates/convex-lens-bench-plaque.png';
import {
  BoxGeometry,
  BufferGeometry,
  CanvasTexture,
  Color,
  ConeGeometry,
  CylinderGeometry,
  DoubleSide,
  ExtrudeGeometry,
  Group,
  InstancedMesh,
  LatheGeometry,
  Line,
  LineDashedMaterial,
  LinearFilter,
  Material,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  Object3D,
  PlaneGeometry,
  Quaternion,
  ShaderMaterial,
  Shape,
  SphereGeometry,
  Sprite,
  SpriteMaterial,
  SRGBColorSpace,
  TorusGeometry,
  Vector2,
  Vector3,
} from 'three';
import { canvasFont } from '../../design/tokens';
import { F_LED_CENTER_Y_CM, F_LED_CHIPS } from '../../domain/optics/presets';
import {
  createLuminousRayMaterial,
  enhanceOpticalLensGlassMaterial,
} from './opticsVisualPolish';

/** Unified 3D magnification scale for the reduced-eye anatomical shell across Mode B & Mode C. */
export const EYE_VIS_SCALE = 5.2;

/** Shared vertical height (cm) of the half-lens opaque card in Mode A bench & blind-zone rays. */
export { HALF_CARD_HEIGHT_CM } from '../../domain/optics/presets';

function computeBiconcaveProfileParams(
  powerStrength: number,
  radius = 3.6,
): { safeRadius: number; centerHalf: number; edgeRise: number } {
  const safeRadius = Number.isFinite(radius) && radius > 0 ? Math.max(0.2, radius) : 3.6;
  const safeStrength = Number.isFinite(powerStrength) ? Math.max(0.35, Math.min(1.6, powerStrength)) : 1.0;
  const centerHalf = 0.09 * Math.max(0.75, safeRadius / 1.75);
  const edgeRise = 0.42 * (safeRadius / 1.75) * safeStrength;
  return { safeRadius, centerHalf, edgeRise };
}

/** Exact biconcave lens edge half-thickness (cm) matching buildBiconcaveLensGeometry(). */
export function computeBiconcaveEdgeHalfThicknessCm(powerStrength: number, radius = 3.6): number {
  const { centerHalf, edgeRise } = computeBiconcaveProfileParams(powerStrength, radius);
  return centerHalf + edgeRise;
}

// ---------------------------------------------------------------------------
// 1. Rounded rectangle helper
// ---------------------------------------------------------------------------

export function createRoundedRectShape(width: number, height: number, radius: number): Shape {
  const s = new Shape();
  const hw = width * 0.5;
  const hh = height * 0.5;
  const r = Math.min(radius, hw, hh);
  s.moveTo(-hw + r, -hh);
  s.lineTo(hw - r, -hh);
  s.quadraticCurveTo(hw, -hh, hw, -hh + r);
  s.lineTo(hw, hh - r);
  s.quadraticCurveTo(hw, hh, hw - r, hh);
  s.lineTo(-hw + r, hh);
  s.quadraticCurveTo(-hw, hh, -hw, hh - r);
  s.lineTo(-hw, -hh + r);
  s.quadraticCurveTo(-hw, -hh, -hw + r, -hh);
  return s;
}

// ---------------------------------------------------------------------------
// 2. Shared F-LED Lamp Housing & 23-chip Glowing "F" Array
// ---------------------------------------------------------------------------

/**
 * Precision 3D F-LED lamp housing (anodized graphite body + matte-black optical baffle
 * + 23 coplanar crimson SMD LEDs). Used by Mode A (`opticalBenchBuilder`) and Mode C
 * secondary-imaging (`eyeViewingLensRig`) so the glowing "F" source is identical.
 */
export function createFLedLampAssembly(options?: {
  centeredOnAxis?: boolean;
  scale?: number;
  facePlusZ?: boolean;
}): Group {
  const centeredOnAxis = options?.centeredOnAxis ?? false;
  const scale = options?.scale ?? 1.0;
  const facePlusZ = options?.facePlusZ ?? false;

  const fLedGroup = new Group();
  const housingMat = new MeshStandardMaterial({
    color: 0x1e293b,
    roughness: 0.62,
    metalness: 0.18,
  });
  const baffleMat = new MeshStandardMaterial({
    color: 0x090d14,
    roughness: 0.85,
    metalness: 0.1,
  });

  const yOffset = centeredOnAxis ? -F_LED_CENTER_Y_CM : 0;

  const boxShape = createRoundedRectShape(4.4, 6.4, 0.55);
  const boxGeo = new ExtrudeGeometry(boxShape, {
    depth: 1.05,
    bevelEnabled: true,
    bevelThickness: 0.14,
    bevelSize: 0.12,
    bevelSegments: 4,
  });
  boxGeo.rotateY(Math.PI / 2); // face +X
  const lampBox = new Mesh(boxGeo, housingMat);
  lampBox.position.set(-1.22, 1.75 + yOffset, 0);
  fLedGroup.add(lampBox);

  // Matte-black recessed optical front plate so the crimson red "F" LEDs pop with razor clarity
  const frontBaffle = new Mesh(new BoxGeometry(0.08, 5.6, 3.6), baffleMat);
  frontBaffle.position.set(-0.04, 1.75 + yOffset, 0);
  fLedGroup.add(frontBaffle);

  // 23 Protruding vivid crimson-red LED cuboids merged into a single InstancedMesh (1 draw call vs 23!)
  const smdDieGeo = new BoxGeometry(0.46, 0.34, 0.34);
  const smdDieMat = new MeshStandardMaterial({
    color: 0xff2228,
    emissive: 0xff1118,
    emissiveIntensity: 1.12,
    roughness: 0.24,
    metalness: 0.04,
    toneMapped: false,
  });
  const smdInst = new InstancedMesh(smdDieGeo, smdDieMat, F_LED_CHIPS.length);
  const smdMat4 = new Matrix4();
  for (let i = 0; i < F_LED_CHIPS.length; i++) {
    const c = F_LED_CHIPS[i]!;
    smdMat4.makeTranslation(0.23, c.y + yOffset, c.z);
    smdInst.setMatrixAt(i, smdMat4);
  }
  smdInst.instanceMatrix.needsUpdate = true;
  fLedGroup.add(smdInst);

  // Subtle machined brushed-silver front aperture bezel framing the matte baffle
  const bezelMat = new MeshStandardMaterial({
    color: 0x94a3b8,
    roughness: 0.28,
    metalness: 0.82,
  });
  const bezelT = 0.08;
  const bezelTop = new Mesh(new BoxGeometry(0.12, bezelT, 3.76), bezelMat);
  bezelTop.position.set(0.01, 1.75 + yOffset + 2.84, 0);
  const bezelBot = new Mesh(new BoxGeometry(0.12, bezelT, 3.76), bezelMat);
  bezelBot.position.set(0.01, 1.75 + yOffset - 2.84, 0);
  const bezelL = new Mesh(new BoxGeometry(0.12, 5.76, bezelT), bezelMat);
  bezelL.position.set(0.01, 1.75 + yOffset, -1.84);
  const bezelR = new Mesh(new BoxGeometry(0.12, 5.76, bezelT), bezelMat);
  bezelR.position.set(0.01, 1.75 + yOffset, 1.84);
  fLedGroup.add(bezelTop, bezelBot, bezelL, bezelR);

  if (facePlusZ) {
    fLedGroup.rotation.y = -Math.PI / 2;
  }
  if (scale !== 1.0) {
    fLedGroup.scale.setScalar(scale);
  }
  return fLedGroup;
}

/** 23-chip glowing "F" array plus the runtime opacity control its caller needs. */
export interface FLedImageArray {
  readonly group: Group;
  readonly mat: MeshBasicMaterial;
  /**
   * Sets the opacity and keeps `depthWrite` on the creation-time rule (true while opacity >= 0.95).
   * `opacity` is a shader uniform and `transparent` stays true, so neither the shader nor the render list
   * changes and no `needsUpdate` is needed. (Flipping `mat.transparent` at runtime does change the shader
   * define and the render list, so that path needs `mat.needsUpdate = true`.)
   */
  setOpacity: (opacity: number) => void;
}

/**
 * Crisp 23-chip glowing "F" array centered at origin (half-height = 1.575 cm before scaling),
 * facing +Z in the X-Y plane so primary images S' and retinal secondary images S'' render razor-sharp.
 *
 * The material starts `transparent: true` so a plain runtime write such as `mat.opacity = 0.45` takes
 * effect: with `transparent: false` three defines `OPAQUE` and forces alpha to 1 in the shader, which
 * silently ignored such writes. The default look is unchanged (depthWrite follows the >= 0.95 rule).
 */
export function createFLedImageArray(colorHex: number, opacity = 0.92): FLedImageArray {
  const g = new Group();
  const mat = new MeshBasicMaterial({
    color: colorHex,
    transparent: true,
    opacity,
    side: DoubleSide,
    depthWrite: opacity >= 0.95,
    toneMapped: false,
  });
  const setOpacity = (value: number) => {
    mat.opacity = value;
    mat.depthWrite = value >= 0.95;
  };
  const chipGeo = new BoxGeometry(0.32, 0.32, 0.48);
  const inst = new InstancedMesh(chipGeo, mat, F_LED_CHIPS.length);
  const mtx = new Matrix4();
  for (let i = 0; i < F_LED_CHIPS.length; i++) {
    const c = F_LED_CHIPS[i]!;
    mtx.makeTranslation(-c.z, c.y - F_LED_CENTER_Y_CM, 0);
    inst.setMatrixAt(i, mtx);
  }
  inst.instanceMatrix.needsUpdate = true;
  g.add(inst);
  return { group: g, mat, setOpacity };
}

// ---------------------------------------------------------------------------
// 2b. Thin-Cylinder Reference Strokes (THREE.Line is locked to 1 px on Windows/ANGLE)
// ---------------------------------------------------------------------------

/** Radius (cm) of the dashed optical axis: thinner than the ray tubes (0.048–0.135). */
const AXIS_STROKE_RADIUS_CM = 0.05;
/** Default radius (cm) of dashed ray extensions and reference planes. */
const DASHED_STROKE_RADIUS_CM = 0.06;
/** A trailing dash shorter than this (cm) is dropped instead of ending the stroke with a stray dot. */
const MIN_DASH_LENGTH_CM = 0.12;
/** Upper bound on emitted dash segments per stroke to prevent OOM on extreme extents or tiny dash sizes. */
const MAX_DASH_SEGMENTS = 256;

/** Length axis of every unit-cylinder stroke. */
const UP_Y = new Vector3(0, 1, 0);

/** Dash options once defaults are resolved (all lengths in cm). */
interface DashedStrokeSpec {
  readonly dashSize: number;
  readonly gapSize: number;
  readonly radius: number;
}

/** Unit-Y cylinder (8 radial segments) shared by every segment of a stroke; scaled per placement. */
function createUnitStrokeGeometry(): CylinderGeometry {
  return new CylinderGeometry(1, 1, 1, 8, 1);
}

/**
 * Lays dashes along a polyline by arc length the way `LineDashedMaterial` did: the first dash starts at
 * the first point, the pattern repeats every dashSize + gapSize, and a trailing dash is clipped at the end.
 * A dash that crosses a vertex is emitted as one piece per edge. Endpoints passed to `emit` are only
 * valid during the call.
 */
function forEachDash(
  points: readonly Vector3[],
  dashSize: number,
  gapSize: number,
  emit: (a: Vector3, b: Vector3) => void,
): void {
  // Also rejects NaN and non-positive periods, which would otherwise never terminate.
  if (points.length < 2 || !(dashSize > 1e-3) || !(gapSize >= 0)) return;
  const lastEdge = points.length - 2;
  const edgeLengths: number[] = [];
  let total = 0;
  for (let i = 0; i <= lastEdge; i++) {
    edgeLengths.push(points[i]!.distanceTo(points[i + 1]!));
    total += edgeLengths[i]!;
  }
  if (!Number.isFinite(total) || total <= 1e-6) return;
  const rawPeriod = dashSize + gapSize;
  if (!(rawPeriod > 1e-3)) return;
  const estimatedDashes = Math.ceil(total / rawPeriod);
  const strideScale = estimatedDashes > MAX_DASH_SEGMENTS ? estimatedDashes / MAX_DASH_SEGMENTS : 1;
  const effDashSize = dashSize * strideScale;
  const period = rawPeriod * strideScale;
  const minDash = Math.min(MIN_DASH_LENGTH_CM, effDashSize);
  let edge = 0;
  let edgeStartArc = 0;
  let emitted = 0;
  const pointOnEdge = (arc: number, out: Vector3): void => {
    const edgeLength = edgeLengths[edge]!;
    const t = edgeLength > 1e-9 ? Math.min(1, Math.max(0, (arc - edgeStartArc) / edgeLength)) : 0;
    out.lerpVectors(points[edge]!, points[edge + 1]!, t);
  };
  const start = new Vector3();
  const end = new Vector3();
  for (let k = 0; k * period <= total - minDash && emitted < MAX_DASH_SEGMENTS; k++) {
    let arc = k * period;
    const arcEnd = Math.min(arc + effDashSize, total);
    // One straight piece per edge the dash crosses, so corners are not cut and lengths stay arc-true.
    while (arc < arcEnd && emitted < MAX_DASH_SEGMENTS) {
      while (edge < lastEdge && arc >= edgeStartArc + edgeLengths[edge]!) {
        edgeStartArc += edgeLengths[edge]!;
        edge++;
      }
      const pieceEnd = Math.min(arcEnd, edgeStartArc + edgeLengths[edge]!);
      if (!(pieceEnd > arc)) break;
      pointOnEdge(arc, start);
      pointOnEdge(pieceEnd, end);
      emit(start, end);
      emitted += 1;
      arc = pieceEnd;
    }
  }
}

/**
 * Stretches a unit-Y cylinder mesh between two endpoints: position = midpoint, scale = (radius, length,
 * radius), quaternion rotates +Y onto the segment direction. Returns false for zero-length or non-finite
 * segments. An exactly opposite direction (the F / 2F stem hangs straight down) is handled by
 * `setFromUnitVectors` itself, which leaves UP_Y untouched.
 */
function placeStrokeSegment(mesh: Mesh, a: Vector3, b: Vector3, radius: number, scratchDir: Vector3): boolean {
  scratchDir.subVectors(b, a);
  const length = scratchDir.length();
  if (!Number.isFinite(length) || length < 1e-4) return false;
  mesh.position.addVectors(a, b).multiplyScalar(0.5);
  mesh.scale.set(radius, length, radius);
  mesh.quaternion.setFromUnitVectors(UP_Y, scratchDir.divideScalar(length));
  return true;
}

const SCRATCH_POS = new Vector3();
const SCRATCH_SCALE = new Vector3();
const SCRATCH_QUAT = new Quaternion();
const SCRATCH_MAT4 = new Matrix4();

/**
 * Appends one dashed stroke to `parent` as a single GPU-instanced `InstancedMesh` (1 draw call per
 * stroke regardless of dash count), dramatically cutting draw-call overhead on classroom iGPUs.
 * `geometry` and `material` remain owned by the caller. Returns the number of dash instances added.
 */
function appendDashedStroke(
  parent: Object3D,
  geometry: BufferGeometry,
  material: Material,
  points: readonly Vector3[],
  spec: DashedStrokeSpec,
  scratchDir: Vector3,
): number {
  const segStarts: number[] = [];
  const segEnds: number[] = [];
  forEachDash(points, spec.dashSize, spec.gapSize, (a, b) => {
    scratchDir.subVectors(b, a);
    const len = scratchDir.length();
    if (!Number.isFinite(len) || len < 1e-4) return;
    segStarts.push(a.x, a.y, a.z);
    segEnds.push(b.x, b.y, b.z);
  });
  const count = segStarts.length / 3;
  if (count === 0) return 0;

  const inst = new InstancedMesh(geometry, material, count);
  inst.frustumCulled = false;
  for (let i = 0; i < count; i++) {
    const o = i * 3;
    const ax = segStarts[o]!;
    const ay = segStarts[o + 1]!;
    const az = segStarts[o + 2]!;
    const bx = segEnds[o]!;
    const by = segEnds[o + 1]!;
    const bz = segEnds[o + 2]!;
    scratchDir.set(bx - ax, by - ay, bz - az);
    const len = scratchDir.length();
    SCRATCH_POS.set((ax + bx) * 0.5, (ay + by) * 0.5, (az + bz) * 0.5);
    SCRATCH_SCALE.set(spec.radius, len, spec.radius);
    SCRATCH_QUAT.setFromUnitVectors(UP_Y, scratchDir.divideScalar(len));
    SCRATCH_MAT4.compose(SCRATCH_POS, SCRATCH_QUAT, SCRATCH_SCALE);
    inst.setMatrixAt(i, SCRATCH_MAT4);
  }
  inst.instanceMatrix.needsUpdate = true;
  parent.add(inst);
  return count;
}

/** Standalone dashed stroke owned by one caller (label leaders and similar callouts). */
export interface DashedStroke {
  readonly group: Group;
  dispose: () => void;
}

/**
 * One standalone dashed stroke drawn as thin cylinders, laid out like the former `LineDashedMaterial`. The stroke
 * owns its geometry and material: callers that release by traversal reach both through the child meshes, callers
 * with an explicit teardown call `dispose()` instead (never both in a way that matters; three is idempotent here).
 */
export function createDashedStroke(
  points: readonly Vector3[],
  options: { colorHex: number; opacity?: number; dashSize: number; gapSize: number; radius?: number },
): DashedStroke {
  const group = new Group();
  const geometry = createUnitStrokeGeometry();
  const opacity = options.opacity ?? 1;
  const material = new MeshBasicMaterial({ color: options.colorHex, transparent: opacity < 1, opacity, toneMapped: false });
  appendDashedStroke(group, geometry, material, points, {
    dashSize: options.dashSize,
    gapSize: options.gapSize,
    radius: options.radius ?? DASHED_STROKE_RADIUS_CM,
  }, new Vector3());
  const dispose = () => {
    for (const child of group.children) {
      if (child instanceof InstancedMesh) child.dispose();
    }
    group.clear();
    geometry.dispose();
    material.dispose();
  };
  return { group, dispose };
}

// ---------------------------------------------------------------------------
// 3. Shared F / 2F Focal Beacons & Rail Badges (identical across Mode A/B/C)
// ---------------------------------------------------------------------------

export interface FocalMarkerStyle {
  readonly label: 'F' | '2F';
  readonly bgHex: string;
  readonly fgHex: string;
  readonly ringHex: number;
  readonly coreHex: number;
  readonly outlineHex: number;
  readonly isTwoF: boolean;
}

/** Canonical textbook F (electric cyan) & 2F (vivid warm orange-gold) visual tokens. */
export const FOCAL_MARKER_STYLES: Record<'F' | '2F', FocalMarkerStyle> = {
  F: {
    label: 'F',
    bgHex: '#0369a1',
    fgHex: '#bae6fd',
    ringHex: 0x22d3ee,
    coreHex: 0xe0f2fe,
    outlineHex: 0x082f49,
    isTwoF: false,
  },
  '2F': {
    label: '2F',
    bgHex: '#c2410c',
    fgHex: '#fed7aa',
    ringHex: 0xf97316,
    coreHex: 0xfef08a,
    outlineHex: 0x431407,
    isTwoF: true,
  },
};

/**
 * Apply crisp text-texture sampling settings to a CanvasTexture:
 * disables mipmap generation (prevents GPU from sampling blurry low-res mips
 * when 3D sprites/plaques occupy small screen-space heights).
 * Pass `useAnisotropy = true` only for tilted 3D mesh textures (not screen-aligned Sprites).
 */
export function configureCrispTextTexture(tex: CanvasTexture, useAnisotropy = false): CanvasTexture {
  tex.colorSpace = SRGBColorSpace;
  tex.minFilter = LinearFilter;
  tex.magFilter = LinearFilter;
  tex.generateMipmaps = false;
  if (useAnisotropy) {
    tex.anisotropy = 8;
  }
  tex.needsUpdate = true;
  return tex;
}

export function createRailClipBadgeTexture(text: string, bgHex: string, fgHex: string): CanvasTexture {
  const dpr = 2;
  const logicalW = 180;
  const logicalH = 88;
  const c = document.createElement('canvas');
  c.width = logicalW * dpr;
  c.height = logicalH * dpr;
  const ctx = c.getContext('2d');
  if (ctx) {
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, logicalW, logicalH);

    const r = 18;
    const topY = 18;
    const botY = 83;
    const leftX = 5;
    const rightX = 175;
    const midX = 90;
    const arrowHalfW = 13;
    const arrowTipY = 3;

    ctx.beginPath();
    ctx.moveTo(leftX + r, topY);
    ctx.lineTo(midX - arrowHalfW, topY);
    ctx.lineTo(midX, arrowTipY);
    ctx.lineTo(midX + arrowHalfW, topY);
    ctx.lineTo(rightX - r, topY);
    ctx.quadraticCurveTo(rightX, topY, rightX, topY + r);
    ctx.lineTo(rightX, botY - r);
    ctx.quadraticCurveTo(rightX, botY, rightX - r, botY);
    ctx.lineTo(leftX + r, botY);
    ctx.quadraticCurveTo(leftX, botY, leftX, botY - r);
    ctx.lineTo(leftX, topY + r);
    ctx.quadraticCurveTo(leftX, topY, leftX + r, topY);
    ctx.closePath();

    ctx.fillStyle = bgHex;
    ctx.fill();
    ctx.strokeStyle = fgHex;
    ctx.lineWidth = 5;
    ctx.lineJoin = 'round';
    ctx.stroke();

    ctx.fillStyle = '#ffffff';
    ctx.font = canvasFont(46, 800);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, midX, (topY + botY) * 0.5 + 2);
  }
  return configureCrispTextTexture(new CanvasTexture(c), true);
}

export interface SharedFocalMarkerOptions {
  readonly kind: 'F' | '2F';
  /** Bottom Y coordinate where the vertical hairline terminates (e.g. rail top Y). */
  readonly stemBottomY: number;
  /** Y coordinate of the F/2F pill badge below the rail. */
  readonly badgeY: number;
  /** Z coordinate of the badge plane (e.g. 0.82 on optical bench, 0.25 on compact rail). */
  readonly badgeZ?: number;
  /** Badge plane size [width, height] in cm. Defaults to [3.4, 1.65]. */
  readonly badgeSize?: [number, number];
  /** Scale multiplier for the axis beacon ring & core dot (default 1.0). */
  readonly beaconScale?: number;
  /** Whether the axis beacon disables depthTest (for overlay pass). Defaults to false. */
  readonly alwaysOnTop?: boolean;
}

export interface SharedFocalMarkerResult {
  readonly group: Group;
  readonly axisBeacon: Group;
}

/**
 * Builds the canonical F / 2F focal marker used across ALL optical modes:
 *   - High-contrast dual-ring beacon with dark outline halo + vivid ring + luminous core bead
 *   - Vertical dashed hairline down to the rail
 *   - Rounded high-contrast "F" / "2F" pill badge
 */
export function createSharedFocalMarker(options: SharedFocalMarkerOptions): SharedFocalMarkerResult {
  const style = FOCAL_MARKER_STYLES[options.kind];
  const beaconScale = options.beaconScale ?? 1.0;
  const isOverlay = options.alwaysOnTop ?? false;
  const depthTest = !isOverlay;
  const roBase = isOverlay ? 30 : -6;
  const badgeSize = options.badgeSize ?? [3.4, 1.65];
  const badgeZ = options.badgeZ ?? 0.82;

  const grp = new Group();
  const axisBeacon = new Group();
  axisBeacon.name = 'axisBeacon';

  // Dark contrast outline ring so F / 2F pops sharply against any background
  const darkBacking = new Mesh(
    new TorusGeometry(0.46 * beaconScale, 0.125 * beaconScale, 10, 32),
    new MeshBasicMaterial({
      color: style.outlineHex,
      depthTest,
      depthWrite: false,
      transparent: true,
      opacity: 0.92,
      toneMapped: false,
    }),
  );
  darkBacking.renderOrder = roBase;
  axisBeacon.add(darkBacking);

  const darkCoreBacking = new Mesh(
    new SphereGeometry(0.27 * beaconScale, 16, 16),
    new MeshBasicMaterial({
      color: style.outlineHex,
      depthTest,
      depthWrite: false,
      transparent: true,
      opacity: 0.88,
      toneMapped: false,
    }),
  );
  darkCoreBacking.renderOrder = roBase;
  axisBeacon.add(darkCoreBacking);

  // Vivid colored outer ring
  const axisRing = new Mesh(
    new TorusGeometry(0.46 * beaconScale, 0.072 * beaconScale, 10, 32),
    new MeshBasicMaterial({
      color: style.ringHex,
      depthTest,
      depthWrite: false,
      transparent: true,
      opacity: 0.98,
      toneMapped: false,
    }),
  );
  axisRing.renderOrder = roBase + 1;
  axisBeacon.add(axisRing);

  // Bright luminous center bead
  const coreDot = new Mesh(
    new SphereGeometry(0.21 * beaconScale, 16, 16),
    new MeshBasicMaterial({
      color: style.coreHex,
      depthTest,
      depthWrite: false,
      transparent: true,
      opacity: 1.0,
      toneMapped: false,
    }),
  );
  coreDot.renderOrder = roBase + 2;
  axisBeacon.add(coreDot);

  grp.userData.axisBeacon = axisBeacon;

  const badgeMat = new MeshBasicMaterial({
    map: createRailClipBadgeTexture(style.label, style.bgHex, style.fgHex),
    transparent: true,
  });
  const badge = new Mesh(new PlaneGeometry(badgeSize[0], badgeSize[1]), badgeMat);
  badge.name = 'rulerBadge';
  badge.userData.isTwoF = style.isTwoF;
  badge.position.set(0, options.badgeY, badgeZ);
  grp.add(badge);

  return { group: grp, axisBeacon };
}

// ---------------------------------------------------------------------------
// 4. Shared Lens Geometry & Material Builders
// ---------------------------------------------------------------------------

/**
 * Shared biconvex crown-glass lens geometry (revolution axis rotated to +X).
 * Profile runs monotonically from -x to +x (left face r = 0 -> R, right face r = R -> 0)
 * so LatheGeometry's analytic outward normals face strictly outward under FrontSide materials.
 * Used by opticalBenchBuilder (main lens) and eyeViewingLensRig (main convex lens).
 */
export function buildBiconvexGlassGeometry(focalLengthCm: number, radiusCm: number): LatheGeometry {
  const safeF = Number.isFinite(focalLengthCm) && focalLengthCm > 0 ? Math.max(0.5, focalLengthCm) : 10;
  const safeR = Number.isFinite(radiusCm) && radiusCm > 0 ? Math.max(0.1, radiusCm) : 4.0;
  const sag = Math.min(safeR * 0.42, Math.max(0.32, (safeR * safeR) / (1.85 * safeF)));
  const halfEdge = 0.16;
  const halfCenter = halfEdge + sag;
  const pts: Vector2[] = [];
  const segs = 22;
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const r = t * safeR;
    const x = -(halfCenter - sag * t * t);
    pts.push(new Vector2(r, x));
  }
  for (let i = segs; i >= 0; i--) {
    const t = i / segs;
    const r = t * safeR;
    const x = halfCenter - sag * t * t;
    pts.push(new Vector2(r, x));
  }
  const geo = new LatheGeometry(pts, 64);
  geo.rotateZ(-Math.PI / 2);
  return geo;
}

/**
 * Shared biconcave corrective glasses lens geometry (revolution axis rotated to +X).
 * Profile runs monotonically from -x to +x so FrontSide normals face strictly outward.
 * Used by both `humanEyeRig` and `eyeViewingLensRig`.
 */
export function buildBiconcaveLensGeometry(radius: number, powerStrength = 1.0): LatheGeometry {
  const { safeRadius, centerHalf, edgeRise } = computeBiconcaveProfileParams(powerStrength, radius);
  const pts: Vector2[] = [];
  const segs = 18;
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const r = t * safeRadius;
    const x = -(centerHalf + edgeRise * t * t);
    pts.push(new Vector2(r, x));
  }
  for (let i = segs; i >= 0; i--) {
    const t = i / segs;
    const r = t * safeRadius;
    const x = centerHalf + edgeRise * t * t;
    pts.push(new Vector2(r, x));
  }
  const geo = new LatheGeometry(pts, 44);
  geo.rotateZ(-Math.PI / 2);
  return geo;
}

/**
 * Shared biconvex corrective glasses lens geometry (revolution axis rotated to +X).
 * Profile runs monotonically from -x to +x so FrontSide normals face strictly outward.
 * Used by both `humanEyeRig` and `eyeViewingLensRig`.
 */
export function buildBiconvexGlassesGeometry(radius: number, powerStrength = 1.0): LatheGeometry {
  const safeRadius = Number.isFinite(radius) && radius > 0 ? Math.max(0.2, radius) : 3.6;
  const safeStrength = Number.isFinite(powerStrength) ? Math.max(0.35, Math.min(1.6, powerStrength)) : 1.0;
  const edgeHalf = 0.08 * Math.max(0.75, safeRadius / 1.75);
  const centerBulge = 0.36 * (safeRadius / 1.75) * safeStrength;
  const pts: Vector2[] = [];
  const segs = 18;
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const r = t * safeRadius;
    const x = -(edgeHalf + centerBulge * (1 - t * t));
    pts.push(new Vector2(r, x));
  }
  for (let i = segs; i >= 0; i--) {
    const t = i / segs;
    const r = t * safeRadius;
    const x = edgeHalf + centerBulge * (1 - t * t);
    pts.push(new Vector2(r, x));
  }
  const geo = new LatheGeometry(pts, 44);
  geo.rotateZ(-Math.PI / 2);
  return geo;
}

/** Shared precision optical glass material matching the main bench convex lens. */
export function createOpticalGlassMaterial(options?: { transparentLite?: boolean }): MeshPhysicalMaterial {
  if (options?.transparentLite) {
    return new MeshPhysicalMaterial({
      color: 0xdbeafe,
      transparent: true,
      opacity: 0.36,
      metalness: 0.04,
      roughness: 0.07,
      clearcoat: 1.0,
      clearcoatRoughness: 0.05,
      depthWrite: false,
    });
  }
  const mat = new MeshPhysicalMaterial({
    color: new Color(0xe0f2fe),
    // Use alpha-blended coated optical glass (transmission = 0) instead of Three.js's opaque
    // transmission pass, which skips all transparent meshes (volumetric candle flame, light cones,
    // and spatial silhouettes) behind the lens.
    transmission: 0,
    transparent: true,
    opacity: 0.24,
    depthWrite: false,
    ior: 1.517,
    thickness: 2.2,
    roughness: 0.04,
    metalness: 0,
    reflectivity: 0.96,
    clearcoat: 1.0,
    clearcoatRoughness: 0.025,
    sheen: 0.34,
    sheenColor: new Color(0x93c5fd),
    sheenRoughness: 0.20,
    attenuationColor: new Color(0xbae6fd),
    attenuationDistance: 9.0,
  });
  enhanceOpticalLensGlassMaterial(mat, 'balanced');
  return mat;
}

/** Shared matte-dark anodized titanium lens barrel material. */
export function createLensBarrelMaterial(): MeshStandardMaterial {
  return new MeshStandardMaterial({
    color: 0x161a20,
    metalness: 0.55,
    roughness: 0.26,
  });
}

// ---------------------------------------------------------------------------
// 5. Shared Dashed Optical Axis & 3D Floating Label Sprites
// ---------------------------------------------------------------------------

/** Dashed optical axis stroke; see `createOpticalAxis` for why it is wrapped in a `Line`. */
export interface OpticalAxisStroke {
  readonly line: Line;
  /** Re-lays the dashes between xMin and xMax on the same geometry and material (no GPU churn). */
  setExtent: (xMin: number, xMax: number) => void;
  dispose: () => void;
}

/**
 * Dashed optical axis drawn as thin cylinders (THREE.Line is locked to 1 px on Windows/ANGLE).
 *
 * `line` is only a `Line`-typed container: its material is invisible, which keeps the container itself out
 * of the render list while its children (the dash meshes) are traversed as usual. That preserves the
 * `principalAxisLine: Line` contract of `opticalBenchBuilder` / `offscreenPasses`, which toggle and offset
 * the axis as one object. The stroke owns its geometry and material, so callers that instead release by
 * traversal (`disposeObject`, the eye rigs) reach both through the child meshes.
 */
export function createOpticalAxis(xMin: number, xMax: number): OpticalAxisStroke {
  const containerMat = new LineDashedMaterial({ visible: false });
  const line = new Line(new BufferGeometry(), containerMat);
  const geometry = createUnitStrokeGeometry();
  const material = new MeshBasicMaterial({ color: 0xe2e8f0, transparent: true, opacity: 0.8, toneMapped: false });
  const scratchDir = new Vector3();
  const spec: DashedStrokeSpec = { dashSize: 1.5, gapSize: 1.0, radius: AXIS_STROKE_RADIUS_CM };

  const clearAxisInstances = () => {
    for (const child of line.children) {
      if (child instanceof InstancedMesh) child.dispose();
    }
    line.clear();
  };

  const setExtent = (x0: number, x1: number) => {
    clearAxisInstances();
    appendDashedStroke(line, geometry, material, [new Vector3(x0, 0, 0), new Vector3(x1, 0, 0)], spec, scratchDir);
  };
  const dispose = () => {
    clearAxisInstances();
    line.geometry.dispose();
    containerMat.dispose();
    geometry.dispose();
    material.dispose();
  };

  setExtent(xMin, xMax);
  return { line, setExtent, dispose };
}

/** Convenience wrapper for consumers that only need the `Line`-typed container. */
export function createOpticalAxisLine(xMin: number, xMax: number): Line {
  const containerMat = new LineDashedMaterial({ visible: false });
  const line = new Line(new BufferGeometry(), containerMat);
  const geometry = createUnitStrokeGeometry();
  const material = new MeshBasicMaterial({ color: 0xe2e8f0, transparent: true, opacity: 0.8, toneMapped: false });
  const added = appendDashedStroke(
    line,
    geometry,
    material,
    [new Vector3(xMin, 0, 0), new Vector3(xMax, 0, 0)],
    { dashSize: 1.5, gapSize: 1.0, radius: AXIS_STROKE_RADIUS_CM },
    new Vector3(),
  );
  if (added === 0) {
    geometry.dispose();
    material.dispose();
  }
  return line;
}

/**
 * Back-row classroom legibility floor for 3D optical-bench sprite labels (hard-clamped inside `createOpticsLabelSprite`
 * so no caller can accidentally regress into tiny unreadable annotations).
 */
export const OPTICS_LABEL_MIN_FONT_PX = 54;
export const OPTICS_LABEL_DEFAULT_FONT_PX = 58;
export const OPTICS_LABEL_MIN_SCALE_H = 1.85;
export const OPTICS_LABEL_DEFAULT_SCALE_H = 2.05;

export function createOpticsLabelSprite(
  text: string,
  options?: {
    borderHex?: string;
    textHex?: string;
    scale?: [number, number];
    fontSizePx?: number;
    dashedBorder?: boolean;
  },
): Sprite {
  const dpr = 1.5;
  const baseH = 128;
  const borderHex = options?.borderHex ?? 'rgba(125, 211, 252, 0.88)';
  const textHex = options?.textHex ?? '#f8fafc';
  const dashedBorder = options?.dashedBorder === true;
  const requestedH = options?.scale ? options.scale[1] : OPTICS_LABEL_DEFAULT_SCALE_H;
  const scaleH = Math.max(OPTICS_LABEL_MIN_SCALE_H, requestedH);
  const fontSizePx = Math.max(OPTICS_LABEL_MIN_FONT_PX, options?.fontSizePx ?? OPTICS_LABEL_DEFAULT_FONT_PX);
  const fontSpec = canvasFont(fontSizePx, 700);

  const canvas = document.createElement('canvas');
  canvas.height = baseH * dpr;
  const measureCtx = canvas.getContext('2d');
  let measuredW = text.length * fontSizePx;
  if (measureCtx) {
    measureCtx.font = fontSpec;
    measuredW = measureCtx.measureText(text).width;
  }
  const W = Math.max(240, Math.ceil(measuredW + 88));
  const H = baseH;
  canvas.width = W * dpr;
  canvas.height = H * dpr;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, W, H);
    const r = 28;
    ctx.beginPath();
    ctx.moveTo(12 + r, 14);
    ctx.lineTo(W - 12 - r, 14);
    ctx.quadraticCurveTo(W - 12, 14, W - 12, 14 + r);
    ctx.lineTo(W - 12, H - 14 - r);
    ctx.quadraticCurveTo(W - 12, H - 14, W - 12 - r, H - 14);
    ctx.lineTo(12 + r, H - 14);
    ctx.quadraticCurveTo(12, H - 14, 12, H - 14 - r);
    ctx.lineTo(12, 14 + r);
    ctx.quadraticCurveTo(12, 14, 12 + r, 14);
    ctx.closePath();
    ctx.fillStyle = dashedBorder ? 'rgba(10, 14, 22, 0.84)' : 'rgba(10, 14, 22, 0.94)';
    ctx.fill();
    ctx.strokeStyle = borderHex;
    ctx.lineWidth = 6;
    if (dashedBorder) {
      ctx.setLineDash([16, 10]);
    }
    ctx.stroke();
    if (dashedBorder) {
      ctx.setLineDash([]);
    }

    ctx.fillStyle = textHex;
    ctx.font = fontSpec;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, W * 0.5, H * 0.52);
  }

  const tex = configureCrispTextTexture(new CanvasTexture(canvas));
  const sprite = new Sprite(
    new SpriteMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false, toneMapped: false }),
  );
  sprite.scale.set(scaleH * (W / H), scaleH, 1);
  sprite.renderOrder = 40;
  return sprite;
}

export interface OpticsColorLegendItem {
  readonly swatchHex: string;
  readonly textHex: string;
  readonly text: string;
  readonly dashed?: boolean;
}

/**
 * Shared crisp 3D multi-swatch legend pill sprite (2x supersampled + LinearFilter + no mipmaps).
 */
export function createOpticsColorLegendSprite(
  items: readonly OpticsColorLegendItem[],
  borderHex = 'rgba(148, 163, 184, 0.72)',
): Sprite {
  const dpr = 1.5;
  const baseH = 128;
  const fontSizePx = 46;
  const fontSpec = canvasFont(fontSizePx, 700);
  const swatchW = 36;
  const swatchGap = 14;
  const itemGap = 38;
  const padX = 44;

  const canvas = document.createElement('canvas');
  canvas.height = baseH * dpr;
  const measureCtx = canvas.getContext('2d');
  const widths = items.map((it) => (measureCtx ? measureCtx.measureText(it.text).width : it.text.length * 42));
  if (measureCtx) {
    measureCtx.font = fontSpec;
    items.forEach((it, i) => {
      widths[i] = measureCtx.measureText(it.text).width;
    });
  }
  const contentW =
    widths.reduce((acc, w) => acc + swatchW + swatchGap + w, 0) +
    Math.max(0, items.length - 1) * itemGap;
  const logicalW = Math.max(320, Math.ceil(contentW + padX * 2));
  const logicalH = baseH;
  canvas.width = logicalW * dpr;
  canvas.height = logicalH * dpr;

  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.scale(dpr, dpr);
    const w = logicalW;
    const h = logicalH;
    const r = 28;
    ctx.fillStyle = 'rgba(10, 15, 28, 0.90)';
    ctx.strokeStyle = borderHex;
    ctx.lineWidth = 6;
    ctx.beginPath();
    const x0 = 6;
    const y0 = 6;
    const rw = w - 12;
    const rh = h - 12;
    ctx.moveTo(x0 + r, y0);
    ctx.lineTo(x0 + rw - r, y0);
    ctx.quadraticCurveTo(x0 + rw, y0, x0 + rw, y0 + r);
    ctx.lineTo(x0 + rw, y0 + rh - r);
    ctx.quadraticCurveTo(x0 + rw, y0 + rh, x0 + rw - r, y0 + rh);
    ctx.lineTo(x0 + r, y0 + rh);
    ctx.quadraticCurveTo(x0, y0 + rh, x0, y0 + rh - r);
    ctx.lineTo(x0, y0 + r);
    ctx.quadraticCurveTo(x0, y0, x0 + r, y0);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.font = fontSpec;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    let cursorX = (w - contentW) * 0.5;
    const cy = h * 0.52;
    items.forEach((it, i) => {
      if (it.dashed) {
        ctx.strokeStyle = it.swatchHex;
        ctx.lineWidth = 10;
        ctx.setLineDash([12, 8]);
        ctx.beginPath();
        ctx.moveTo(cursorX, cy);
        ctx.lineTo(cursorX + swatchW, cy);
        ctx.stroke();
        ctx.setLineDash([]);
      } else {
        ctx.fillStyle = it.swatchHex;
        ctx.beginPath();
        ctx.arc(cursorX + swatchW * 0.5, cy, 13, 0, Math.PI * 2);
        ctx.fill();
      }
      cursorX += swatchW + swatchGap;
      ctx.fillStyle = it.textHex;
      ctx.fillText(it.text, cursorX, cy);
      cursorX += widths[i]! + itemGap;
    });
  }

  const tex = configureCrispTextTexture(new CanvasTexture(canvas));
  const mat = new SpriteMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false, toneMapped: false });
  const sprite = new Sprite(mat);
  const scaleH = 1.68;
  sprite.scale.set(scaleH * (logicalW / logicalH), scaleH, 1);
  sprite.renderOrder = 35;
  return sprite;
}

// ---------------------------------------------------------------------------
// 6. Shared 3D Ray Batch Builder (tubes, dashed extensions & GPU disposal)
// ---------------------------------------------------------------------------

/** Options of a dashed thin-cylinder stroke (lengths in cm). */
export interface DashedStrokeOptions {
  readonly dashSize?: number;
  readonly gapSize?: number;
  readonly opacity?: number;
  /** Cylinder radius (default 0.06). */
  readonly radius?: number;
}

export interface RayBatchBuilder {
  clear: () => void;
  dispose: () => void;
  addTube: (a: Vector3, b: Vector3, hex: number, radius?: number, opacity?: number) => void;
  addArrowCone: (
    a: Vector3,
    b: Vector3,
    hex: number,
    options?: { t?: number; radius?: number; length?: number; opacity?: number },
  ) => void;
  /** Dashed thin-cylinder stroke from a to b (THREE.Line is locked to 1 px on Windows/ANGLE). */
  addDashed: (a: Vector3, b: Vector3, hex: number, options?: DashedStrokeOptions) => void;
  /** Same, with the dash pattern continued by arc length across the vertices of a polyline. */
  addDashedPolyline: (points: readonly Vector3[], hex: number, options?: DashedStrokeOptions) => void;
}

function isFiniteVec3(v: Vector3): boolean {
  return Number.isFinite(v.x) && Number.isFinite(v.y) && Number.isFinite(v.z);
}

const MAX_RAY_MAT_CACHE_SIZE = 128;

/**
 * Unified 3D ray tube & dashed extension builder shared by all optical rigs
 * (`opticalBenchBuilder`, `eyeViewingLensRig`, `humanEyeRig`, `thickLensRig`).
 * Reuses unit Cylinder/Cone geometries and cached materials across frames to avoid GPU buffer churn.
 * Children that callers add to the group on their own must own their geometry and material per update.
 */
export function createRayBatchBuilder(targetGroup: Group): RayBatchBuilder {
  const unitCylinderGeo = createUnitStrokeGeometry();
  const unitConeGeo = new ConeGeometry(1, 1, 12, 1);
  const basicMatCache = new Map<string, MeshBasicMaterial>();
  const luminousMatCache = new Map<string, ShaderMaterial>();
  const dashedMatCache = new Map<string, MeshBasicMaterial>();
  /** Every material owned by the caches above; `clear()` never releases them as child materials. */
  const cachedMats = new Set<Material>();
  /**
   * Caller-owned materials of the children removed by the previous `clear()`. They are released by the
   * next `clear()` / `dispose()`, i.e. exactly one generation late. Reason: three destroys a shader
   * program the moment its last material is disposed (`WebGLPrograms.releaseProgram`), and callers such as
   * `benchRaysBuilder` rebuild their DoubleSide transparent materials on every update, so releasing on
   * removal would drop the refcount to zero and force a recompile each frame. One generation later the
   * replacement materials already hold the same program. Only `material.dispose()` is called: textures and
   * render targets are not touched.
   */
  let pendingRelease: Material[] = [];
  const scratchDir = new Vector3();

  const getBasicMat = (hex: number, opacity: number): MeshBasicMaterial => {
    const key = `${hex}_${Math.round(opacity * 1000)}`;
    let mat = basicMatCache.get(key);
    if (!mat) {
      mat = new MeshBasicMaterial({
        color: hex,
        transparent: opacity < 1,
        opacity,
        depthWrite: opacity >= 0.95,
        toneMapped: false,
      });
      if (basicMatCache.size < MAX_RAY_MAT_CACHE_SIZE) {
        basicMatCache.set(key, mat);
        cachedMats.add(mat);
      }
    }
    return mat;
  };

  const getLuminousMat = (hex: number, opacity: number): ShaderMaterial => {
    const key = `lum_${hex}_${Math.round(opacity * 1000)}`;
    let mat = luminousMatCache.get(key);
    if (!mat) {
      mat = createLuminousRayMaterial(hex, opacity, 0.52);
      if (luminousMatCache.size < MAX_RAY_MAT_CACHE_SIZE) {
        luminousMatCache.set(key, mat);
        cachedMats.add(mat);
      }
    }
    return mat;
  };

  // Keep depthWrite=false on translucent dashed extensions so they never clip light cones or spatial images behind them.
  const getDashedMat = (hex: number, opacity: number): MeshBasicMaterial => {
    const key = `${hex}_${Math.round(opacity * 1000)}`;
    let mat = dashedMatCache.get(key);
    if (!mat) {
      mat = new MeshBasicMaterial({
        color: hex,
        transparent: opacity < 1,
        opacity,
        depthWrite: opacity >= 0.98,
        toneMapped: false,
      });
      if (dashedMatCache.size < MAX_RAY_MAT_CACHE_SIZE) {
        dashedMatCache.set(key, mat);
        cachedMats.add(mat);
      }
    }
    return mat;
  };

  const releasePending = () => {
    for (const mat of pendingRelease) mat.dispose();
    pendingRelease = [];
  };

  const clear = () => {
    releasePending();
    const released = new Set<Material>();
    for (const child of targetGroup.children) {
      child.traverse((node) => {
        if (node instanceof InstancedMesh) {
          node.dispose();
        }
        const mesh = node as Mesh;
        const geo = mesh.geometry;
        if (!(node as { isSprite?: boolean }).isSprite && geo && geo !== unitCylinderGeo && geo !== unitConeGeo) {
          geo.dispose();
        }
        const raw = mesh.material;
        const mats = Array.isArray(raw) ? raw : raw ? [raw] : [];
        for (const mat of mats) {
          if (!cachedMats.has(mat)) released.add(mat);
        }
      });
    }
    targetGroup.clear();
    if (
      basicMatCache.size >= MAX_RAY_MAT_CACHE_SIZE ||
      luminousMatCache.size >= MAX_RAY_MAT_CACHE_SIZE ||
      dashedMatCache.size >= MAX_RAY_MAT_CACHE_SIZE
    ) {
      cachedMats.forEach((mat) => released.add(mat));
      basicMatCache.clear();
      luminousMatCache.clear();
      dashedMatCache.clear();
      cachedMats.clear();
    }
    pendingRelease = [...released];
  };

  const dispose = () => {
    clear();
    // `clear()` just parked the last children's materials as the pending generation. Release that generation
    // now, while the caches are still intact (so cached materials stay skipped), then the caches themselves,
    // so every geometry and material is released exactly once.
    releasePending();
    unitCylinderGeo.dispose();
    unitConeGeo.dispose();
    cachedMats.forEach((m) => m.dispose());
    basicMatCache.clear();
    luminousMatCache.clear();
    dashedMatCache.clear();
    cachedMats.clear();
  };

  const addTube = (a: Vector3, b: Vector3, hex: number, radius = 0.052, opacity = 1.0) => {
    if (!Number.isFinite(radius) || radius <= 0) return;
    const mesh = new Mesh(unitCylinderGeo, getLuminousMat(hex, opacity));
    if (placeStrokeSegment(mesh, a, b, radius, scratchDir)) targetGroup.add(mesh);
  };

  const addArrowCone = (
    a: Vector3,
    b: Vector3,
    hex: number,
    options?: { t?: number; radius?: number; length?: number; opacity?: number },
  ) => {
    if (!isFiniteVec3(a) || !isFiniteVec3(b)) return;
    scratchDir.subVectors(b, a);
    const len = scratchDir.length();
    const arrowLen = options?.length ?? 0.85;
    if (!Number.isFinite(len) || len < Math.max(1.8, arrowLen * 2.2)) return;
    const t = options?.t ?? 0.52;
    const radius = options?.radius ?? 0.34;
    const opacity = options?.opacity ?? 1.0;
    const cone = new Mesh(unitConeGeo, getBasicMat(hex, opacity));
    cone.position.lerpVectors(a, b, t);
    cone.scale.set(radius, arrowLen, radius);
    cone.quaternion.setFromUnitVectors(UP_Y, scratchDir.divideScalar(len));
    targetGroup.add(cone);
  };

  const addDashedPolyline = (points: readonly Vector3[], hex: number, options?: DashedStrokeOptions) => {
    appendDashedStroke(
      targetGroup,
      unitCylinderGeo,
      getDashedMat(hex, options?.opacity ?? 0.72),
      points,
      {
        dashSize: options?.dashSize ?? 0.5,
        gapSize: options?.gapSize ?? 0.32,
        radius: options?.radius ?? DASHED_STROKE_RADIUS_CM,
      },
      scratchDir,
    );
  };

  const addDashed = (a: Vector3, b: Vector3, hex: number, options?: DashedStrokeOptions) =>
    addDashedPolyline([a, b], hex, options);

  return { clear, dispose, addTube, addArrowCone, addDashed, addDashedPolyline };
}

// ---------------------------------------------------------------------------
// 7. Shared Compact Single-Rail & Anodized Saddle Mount (consistent bench look)
// ---------------------------------------------------------------------------

/**
 * Compact anodized single-rail matching Mode A/B's obsidian-aluminum + satin shoulder + chrome rod
 * design language, for secondary-imaging scenes without full tabletop pedestals.
 */
export function createCompactBenchRail(xMin: number, xMax: number, railTopY: number): Group {
  const g = new Group();
  const length = xMax - xMin;
  const centerX = 0.5 * (xMin + xMax);

  const blackAnodizedMat = new MeshStandardMaterial({
    color: 0x151c28,
    metalness: 0.48,
    roughness: 0.38,
  });
  const satinSilverMat = new MeshStandardMaterial({
    color: 0xd8e2ee,
    metalness: 0.78,
    roughness: 0.24,
  });
  const chromeRodMat = new MeshStandardMaterial({
    color: 0xf1f5f9,
    metalness: 0.96,
    roughness: 0.08,
  });

  const beam = new Mesh(new BoxGeometry(length, 0.9, 1.05), blackAnodizedMat);
  beam.position.set(centerX, railTopY - 0.48, 0);
  g.add(beam);

  const shoulder = new Mesh(new BoxGeometry(length, 0.16, 1.16), satinSilverMat);
  shoulder.position.set(centerX, railTopY - 0.02, 0);
  g.add(shoulder);

  const rod = new Mesh(new CylinderGeometry(0.24, 0.24, length + 0.4, 20), chromeRodMat);
  rod.rotation.z = Math.PI / 2;
  rod.position.set(centerX, railTopY + 0.14, 0);
  g.add(rod);

  return g;
}

/** Compact anodized aluminum saddle carriage with role accent stripe riding on a compact bench rail. */
export function createCompactSaddleMount(accentHex: number, railTopY: number): Group {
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

  const bridge = new Mesh(new BoxGeometry(2.0, 0.72, 1.48), titaniumAlumMat);
  bridge.position.set(0, railTopY + 0.22, 0);
  g.add(bridge);

  const accentBand = new Mesh(new BoxGeometry(2.04, 0.18, 0.12), accentMat);
  accentBand.position.set(0, railTopY + 0.48, 0.72);
  g.add(accentBand);

  const postBoss = new Mesh(new CylinderGeometry(0.42, 0.48, 0.75, 20), titaniumAlumMat);
  postBoss.position.set(0, railTopY + 0.92, 0);
  g.add(postBoss);

  return g;
}

// ---------------------------------------------------------------------------
// 8. Shared Realistic Wax Candle & Layered Teardrop Flame Primitives
// ---------------------------------------------------------------------------

/** Tapered teardrop flame LatheGeometry spanning y in [0, height]. */
export function buildTeardropFlameGeo(height: number, maxRadius: number): LatheGeometry {
  const pts: Vector2[] = [];
  const segs = 20;
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const y = t * height;
    const r = Math.max(0.001, maxRadius * Math.sin(Math.PI * Math.pow(t, 0.72)) * (1 - 0.35 * t));
    pts.push(new Vector2(r, y));
  }
  const geo = new LatheGeometry(pts, 24);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Shared 3-layer teardrop candle flame (orange outer halo + warm yellow core + blue combustion base).
 * Base sits at local y = 0; tip reaches exact local y = height.
 */
export function createCandleFlameMeshGroup(options?: {
  height?: number;
  maxRadius?: number;
  opacity?: number;
  renderOrderBase?: number;
  tintHex?: number;
}): { group: Group; outerMat: MeshBasicMaterial; innerMat: MeshBasicMaterial; blueMat: MeshBasicMaterial } {
  const height = options?.height ?? 1.8;
  const maxRadius = options?.maxRadius ?? 0.46;
  const opacity = options?.opacity ?? 1.0;
  const ro = options?.renderOrderBase ?? 1;
  const tint = options?.tintHex;

  const group = new Group();
  const outerMat = new MeshBasicMaterial({
    color: tint ?? 0xff6b00,
    transparent: true,
    opacity: 0.9 * opacity,
    depthWrite: false,
  });
  const outer = new Mesh(buildTeardropFlameGeo(height, maxRadius), outerMat);
  outer.position.set(0, 0, 0);
  outer.renderOrder = ro;

  const innerMat = new MeshBasicMaterial({
    color: tint ?? 0xfff6c2,
    transparent: true,
    opacity: 0.98 * opacity,
    depthWrite: false,
  });
  const inner = new Mesh(buildTeardropFlameGeo(height * 0.62, maxRadius * 0.56), innerMat);
  inner.position.set(0, height * 0.08, 0);
  inner.renderOrder = ro + 1;

  const blueMat = new MeshBasicMaterial({
    color: tint ?? 0x38bdf8,
    transparent: true,
    opacity: 0.78 * opacity,
    depthWrite: false,
  });
  const blue = new Mesh(buildTeardropFlameGeo(height * 0.24, maxRadius * 0.53), blueMat);
  blue.position.set(0, 0, 0);
  blue.renderOrder = ro + 2;

  group.add(outer, inner, blue);
  return { group, outerMat, innerMat, blueMat };
}

/**
 * Compact wax candle with brass saucer, ivory body, charred wick, and 3-layer flame.
 * Flame base sits at local y = flameBaseY and flame tip reaches exact local y = flameBaseY + flameHeight.
 */
export function createCompactCandleAssembly(options: {
  flameBaseY: number;
  flameHeight: number;
  waxHeight: number;
  flameMaxRadius?: number;
}): Group {
  const { flameBaseY, flameHeight, waxHeight, flameMaxRadius = 0.46 } = options;
  const g = new Group();

  const saucer = new Mesh(
    new CylinderGeometry(1.05, 0.85, 0.24, 24),
    new MeshStandardMaterial({ color: 0xd4a44a, metalness: 0.78, roughness: 0.28 }),
  );
  saucer.position.set(0, flameBaseY - waxHeight - 0.12, 0);

  const wax = new Mesh(
    new CylinderGeometry(0.46, 0.52, waxHeight, 24),
    new MeshStandardMaterial({ color: 0xf7efe4, roughness: 0.44, metalness: 0.0 }),
  );
  wax.position.set(0, flameBaseY - waxHeight * 0.5, 0);

  const wick = new Mesh(
    new CylinderGeometry(0.036, 0.036, 0.22, 10),
    new MeshStandardMaterial({ color: 0x111827, roughness: 0.95 }),
  );
  wick.position.set(0, flameBaseY + 0.06, 0);

  const flame = createCandleFlameMeshGroup({
    height: flameHeight,
    maxRadius: flameMaxRadius,
    renderOrderBase: 2,
  });
  flame.group.position.set(0, flameBaseY, 0);

  g.add(saucer, wax, wick, flame.group);
  return g;
}

// ---------------------------------------------------------------------------
// 9. Shared Optical Bench Engraved Author Attribution Plaque (2D & 3D SSOT)
// ---------------------------------------------------------------------------

let cachedConvexPlaqueImg: HTMLImageElement | null = null;

/** Shared cached loader for `assets/nameplates/convex-lens-bench-plaque.png`. */
export function getConvexBenchPlaqueImage(onReady?: () => void): HTMLImageElement | null {
  if (typeof Image === 'undefined') return null;
  if (!cachedConvexPlaqueImg) {
    const img = new Image();
    img.src = convexBenchPlaqueUrl;
    cachedConvexPlaqueImg = img;
  }
  if (!cachedConvexPlaqueImg.complete && onReady) {
    cachedConvexPlaqueImg.addEventListener('load', onReady, { once: true });
  }
  return cachedConvexPlaqueImg;
}

/**
 * Builds an anodized brushed-aluminum maker plaque mesh (`assets/nameplates/convex-lens-bench-plaque.png`)
 * for 3D optical benches and compact rails.
 */
export function createOpticalPlaqueMesh(
  widthCm: number,
  heightCm: number,
  onReady?: () => void,
): Mesh {
  let tex: CanvasTexture | null = null;
  if (typeof document !== 'undefined') {
    const canvas = document.createElement('canvas');
    canvas.width = 1024;
    canvas.height = 128;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.fillStyle = '#0f1726';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }
    tex = new CanvasTexture(canvas);
    tex.colorSpace = SRGBColorSpace;
    tex.anisotropy = 8;
    let disposed = false;
    const origDispose = tex.dispose.bind(tex);
    tex.dispose = () => {
      disposed = true;
      origDispose();
    };

    const paintFromImage = (img: HTMLImageElement, notify: boolean) => {
      if (disposed) return;
      if (ctx && img.naturalWidth > 0) {
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        if (tex) tex.needsUpdate = true;
        if (notify) onReady?.();
      }
    };
    const img = getConvexBenchPlaqueImage(() => {
      if (img) paintFromImage(img, true);
    });
    if (img && img.complete && img.naturalWidth > 0) {
      paintFromImage(img, false);
    }
  }

  const mat = new MeshStandardMaterial({
    color: 0xffffff,
    ...(tex ? { map: tex } : {}),
    metalness: 0.35,
    roughness: 0.38,
  });
  const mesh = new Mesh(new PlaneGeometry(widthCm, heightCm), mat);
  mesh.name = 'OpticalBench_AttributionPlaque';
  return mesh;
}
