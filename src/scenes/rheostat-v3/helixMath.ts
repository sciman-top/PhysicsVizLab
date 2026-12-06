import {
  CubicBezierCurve3,
  Curve,
  Group,
  Mesh,
  MeshPhysicalMaterial,
  TubeGeometry,
  Vector3,
} from 'three';
import v3Spec from '../../../assets/models/candidates/rheostat-v3/rheostat-v3.source.json';

export type TerminalId = 'A' | 'B' | 'C' | 'D';

const RED_TUBULAR_SEGS = 792;
const RED_RADIAL_SEGS = 8;
const RED_INDICES_PER_SEG = RED_RADIAL_SEGS * 6;

// True Euclidean arc length along the OUTER wire contact surface (wireRadius + wireThickness)
// so runner foot speed matches V_RESISTOR_SPEED with 0% radial slip!
export const FULL_HELIX_ARC_LEN = Math.hypot(
  v3Spec.length,
  2 * Math.PI * (v3Spec.wireRadius + v3Spec.wireThickness) * v3Spec.turns,
);

const AB_TERM_X = v3Spec.length / 2 + 0.14;

const TERMINAL_BRIDGE_A = new CubicBezierCurve3(
  new Vector3(-AB_TERM_X, -1.18, 1.48),
  new Vector3(-AB_TERM_X, -1.12, 1.02),
  new Vector3(-(v3Spec.length / 2 + 0.06), -1.26, 0.44),
  new Vector3(-v3Spec.length / 2, -(v3Spec.wireRadius + v3Spec.wireThickness), 0),
);

const TERMINAL_BRIDGE_B = new CubicBezierCurve3(
  new Vector3(AB_TERM_X, -1.18, 1.48),
  new Vector3(AB_TERM_X, -1.12, 1.02),
  new Vector3(v3Spec.length / 2 + 0.06, -1.26, 0.44),
  new Vector3(v3Spec.length / 2, -(v3Spec.wireRadius + v3Spec.wireThickness), 0),
);

export const TERMINAL_BRIDGE_LEN = TERMINAL_BRIDGE_A.getLength();

/**
 * Smooth continuous surface bridge between lower binding post A/B external lead
 * entry and the coil bottom start/end (u = 0 / u = 1), eliminating spatial jump.
 */
export function sampleTerminalBridge(
  side: 'A' | 'B',
  u: number,
  toCoil: boolean,
): { pos: Vector3; fwd: Vector3; up: Vector3 } {
  const curve = side === 'A' ? TERMINAL_BRIDGE_A : TERMINAL_BRIDGE_B;
  const t = toCoil ? u : 1 - u;
  const pos = curve.getPoint(t);
  const tang = curve.getTangent(t).normalize();
  const fwd = toCoil ? tang : tang.clone().negate();
  // Smoothly blend upward normal from lead surface (+Y) to coil bottom outward normal (-Y)
  const up = new Vector3(0, 1 - 2 * t, Math.sin(t * Math.PI) * 0.65);
  up.addScaledVector(fwd, -up.dot(fwd));
  if (up.lengthSq() < 1e-4) up.set(0, 0, 1);
  else up.normalize();
  return { pos, fwd, up };
}

/**
 * Front-upward helix matching the original teaching animation & V3 Blender GLB:
 *   phi = u * turns * 2π
 *   x = -L/2 + L*u
 *   y = -R * cos(phi)
 *   z = +R * sin(phi)
 * At front midline (phi = k*2π + π/2): y = 0, z = +R, dy/dphi = +R > 0 (climbs UPWARD).
 */
export function v3HelixSample(u: number, dirSign: 1 | -1): { pos: Vector3; fwd: Vector3; up: Vector3 } {
  const L = v3Spec.length;
  const R = v3Spec.wireRadius;
  const omega = v3Spec.turns * Math.PI * 2;
  const phi = u * omega;
  const cosP = Math.cos(phi);
  const sinP = Math.sin(phi);

  const pos = new Vector3(-L / 2 + L * u, -cosP * R, sinP * R);
  const up = new Vector3(0, -cosP, sinP).normalize();
  const fwd = new Vector3(dirSign * L, dirSign * R * sinP * omega, dirSign * R * cosP * omega).normalize();
  return { pos, fwd, up };
}

/**
 * Continuous slider contact parameter u in [0, 1], keeping 3D slider position,
 * highlighted active resistance segment, path transfer, and resistance readout
 * strictly synchronized across the entire [0, 1] travel (continuous-tuning
 * teaching approximation).
 */
export function v3ContinuousContactU(p: number): number {
  return Math.max(0, Math.min(1, p));
}

/** Exact front-midline parameter for a given discrete turn index (used for winding checks). */
export function v3FrontMidlineU(turnIndex: number): number {
  const k = Math.max(0, Math.min(v3Spec.turns - 1, Math.round(turnIndex)));
  return (k + 0.25) / v3Spec.turns;
}

class FullV3HelixCurve extends Curve<Vector3> {
  constructor() {
    super();
  }
  override getPoint(t: number, target = new Vector3()): Vector3 {
    const { pos } = v3HelixSample(t, 1);
    return target.copy(pos);
  }
}

class TerminalArcCurve extends Curve<Vector3> {
  private readonly side: 'A' | 'B';
  constructor(side: 'A' | 'B') {
    super();
    this.side = side;
  }
  override getPoint(t: number, target = new Vector3()): Vector3 {
    const halfL = v3Spec.length / 2;
    const R = v3Spec.wireRadius;
    if (this.side === 'A') {
      const ang = (1 - t) * (Math.PI * 0.24);
      const x = -AB_TERM_X + 0.14 * t;
      const r = R + (1 - t) * 0.18;
      return target.set(x, -r * Math.cos(ang), r * Math.sin(ang));
    }
    const ang = t * (Math.PI * 0.24);
    const x = halfL + 0.14 * t;
    const r = R + t * 0.18;
    return target.set(x, -r * Math.cos(ang), r * Math.sin(ang));
  }
}

export type RedCoilBundle = {
  root: Group;
  helix: Mesh;
  leadA: Mesh;
  leadB: Mesh;
};

/**
 * Single pre-built full-coil red TubeGeometry + continuous A/B terminal arc leads
 * controlled via O(1) geometry.setDrawRange() for zero-lag progressive highlight.
 */
export function createFullV3RedCoil(): RedCoilBundle {
  const root = new Group();
  root.name = 'ActiveWireBundle_V3';

  // Enamel-coated crimson active-wire material with clearcoat specular ribbon;
  // radius +0.023 cleanly envelops the GLB midline Contact_Scratch_Track pads
  // so no dark blotches break up the active resistance coil highlight.
  const mat = new MeshPhysicalMaterial({
    color: 0xff2244,
    emissive: 0xd11132,
    emissiveIntensity: 0.88,
    roughness: 0.24,
    metalness: 0.14,
    clearcoat: 0.48,
    clearcoatRoughness: 0.18,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });

  const radius = v3Spec.wireThickness + 0.023;
  const helix = new Mesh(
    new TubeGeometry(new FullV3HelixCurve(), RED_TUBULAR_SEGS, radius, RED_RADIAL_SEGS, false),
    mat,
  );
  helix.name = 'ActiveWireSegment_V3';
  helix.visible = false;

  const leadA = new Mesh(new TubeGeometry(new TerminalArcCurve('A'), 20, radius * 0.94, 10, false), mat);
  leadA.name = 'ActiveWireLeadA_V3';
  leadA.visible = false;

  const leadB = new Mesh(new TubeGeometry(new TerminalArcCurve('B'), 20, radius * 0.94, 10, false), mat);
  leadB.name = 'ActiveWireLeadB_V3';
  leadB.visible = false;

  root.add(helix, leadA, leadB);
  return { root, helix, leadA, leadB };
}

export function applyRedCoilRange(bundle: RedCoilBundle, range: [number, number] | null): void {
  if (!range) {
    bundle.helix.visible = false;
    bundle.leadA.visible = false;
    bundle.leadB.visible = false;
    return;
  }
  const u0 = Math.max(0, Math.min(1, Math.min(range[0], range[1])));
  const u1 = Math.max(0, Math.min(1, Math.max(range[0], range[1])));
  if (u1 - u0 <= 1e-4) {
    bundle.helix.visible = false;
    bundle.leadA.visible = false;
    bundle.leadB.visible = false;
    return;
  }
  const startSeg = Math.max(0, Math.floor(u0 * RED_TUBULAR_SEGS));
  const endSeg = Math.min(RED_TUBULAR_SEGS, Math.ceil(u1 * RED_TUBULAR_SEGS));
  bundle.helix.geometry.setDrawRange(
    startSeg * RED_INDICES_PER_SEG,
    Math.max(0, endSeg - startSeg) * RED_INDICES_PER_SEG,
  );
  bundle.helix.visible = true;
  bundle.leadA.visible = u0 <= 0.005;
  bundle.leadB.visible = u1 >= 0.995;
}
