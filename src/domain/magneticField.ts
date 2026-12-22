/**
 * Pure physics kernel for junior-high 3D magnetic field visualization:
 *   1. Bar magnet (equivalent closed solenoid rings -> divergence-free B outside N->S and inside S->N)
 *   2. Horseshoe magnet (U-shaped bent solenoid -> unified Biot-Savart inside & outside)
 *   3. Earth geomagnetic field (full 12th-degree NOAA WMM2025 spherical harmonics + secular variation)
 *
 * Zero DOM / React / Three.js / design dependencies (enforced by eslint no-restricted-imports).
 */

import { evaluateWmm2025VectorThree, findWmm2025DipPoles, WMM2025_EPOCH } from './wmm2025';

export type MagneticSceneId = 'bar' | 'horseshoe' | 'earth';

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface WmmGaussCoeffs {
  epoch: number;
  /** g_1^0 (nT) at epoch */
  g10: number;
  /** g_1^1 (nT) at epoch */
  g11: number;
  /** h_1^1 (nT) at epoch */
  h11: number;
  /** dg_1^0 / dt (nT/yr) */
  dg10: number;
  /** dg_1^1 / dt (nT/yr) */
  dg11: number;
  /** dh_1^1 / dt (nT/yr) */
  dh11: number;
}

export interface WmmDipoleState {
  decimalYear: number;
  /** Dipole axis tilt angle relative to geographic North Pole (degrees, ~9.2 deg) */
  tiltDeg: number;
  /** Geomagnetic North Pole (physical Magnetic S pole) latitude (deg, +N) */
  northPoleLatDeg: number;
  /** Geomagnetic North Pole (physical Magnetic S pole) longitude (deg, +E / -W) */
  northPoleLonDeg: number;
  /** Geomagnetic South Pole (physical Magnetic N pole) latitude (deg, -S) */
  southPoleLatDeg: number;
  /** Geomagnetic South Pole (physical Magnetic N pole) longitude (deg, +E / -W) */
  southPoleLonDeg: number;
  /** Unit vector pointing from Earth center toward Geomagnetic North Pole (physical Magnetic S pole) */
  northAxisUnit: Vec3;
  /** Unit dipole moment vector m_hat (points from physical S pole to physical N pole, i.e., southward) */
  dipoleMomentUnit: Vec3;
  /** Effective dipole field intensity B0 at equator (nT) */
  b0nT: number;
}

export interface FieldLineSample {
  position: Vec3;
  /** Normalized field direction at sample */
  direction: Vec3;
  /** Raw dimensionless field magnitude |B| */
  magnitude: number;
  /** Normalized strength [0..1] for glow/opacity shading */
  strength01: number;
  /** Whether this sample lies inside the solid magnet body */
  insideBody: boolean;
}

export interface FieldLineCurve {
  id: string;
  scene: MagneticSceneId;
  /** Ordered along B direction (N -> S outside, S -> N inside) */
  points: FieldLineSample[];
  closed: boolean;
  /** True when the curve lies in the canonical 2D cross-section plane (z = 0) */
  inSectionPlane: boolean;
}

/**
 * Official NOAA NCEI / BGS WMM2025 1st-order Gauss coefficients (Epoch 2025.0, valid 2025-2030).
 */
export const WMM2025_DEFAULT: Readonly<WmmGaussCoeffs> = {
  epoch: 2025.0,
  g10: -29351.8,
  g11: -1410.8,
  h11: 4545.4,
  dg10: 12.0,
  dg11: 9.7,
  dh11: -21.5,
};

/**
 * Single-source geometric dimensions shared with Blender GLB (`magnetic-field.source.json`).
 * Coordinate system: Three.js Y-up (X=right, Y=up, Z=front).
 */
export const BAR_MAGNET_SPEC = {
  halfLength: 1.6,
  halfHeight: 0.34,
  halfDepth: 0.34,
  /** N pole is at -X (red), S pole is at +X (blue) */
  northSignX: -1,
} as const;

export const HORSESHOE_MAGNET_SPEC = {
  /** Straight arms run from x = tipX (-1.25) to x = bendCenterX (+0.32) */
  tipX: -1.25,
  bendCenterX: 0.32,
  /** Spine radius of semicircular bend (top arm at +armY, bottom arm at -armY) */
  armY: 0.72,
  /** Cross-section half-thickness in XY plane */
  halfThickness: 0.24,
  /** Cross-section half-depth along Z */
  halfDepth: 0.28,
} as const;

export const EARTH_SPEC = {
  radius: 1.0,
  /** Internal teaching-analogy bar magnet half-length along dip-pole chord (shared with 3D mesh) */
  coreMagnetHalfLength: 0.46,
  /** Internal teaching-analogy bar magnet half-width (X & Z cross-section) */
  coreMagnetHalfWidth: 0.11,
  /** Offset factor along (northDip + southDip) for non-antipodal dip-pole chord center */
  coreOffsetScale: 0.14,
} as const;

function vecLen(v: Vec3): number {
  return Math.hypot(v.x, v.y, v.z);
}

function vecNormalize(v: Vec3): Vec3 {
  const len = vecLen(v);
  if (len <= 1e-12) return { x: 1, y: 0, z: 0 };
  return { x: v.x / len, y: v.y / len, z: v.z / len };
}

function vecAdd(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x + b.x, y: a.y + b.y, z: a.z + b.z };
}

function vecScale(v: Vec3, s: number): Vec3 {
  return { x: v.x * s, y: v.y * s, z: v.z * s };
}

function vecCross(a: Vec3, b: Vec3): Vec3 {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  };
}

function vecDot(a: Vec3, b: Vec3): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

/**
 * Convert geographic latitude (deg, +N) & longitude (deg, +E / -W) to Three.js SphereGeometry unit vector.
 * Matches Three.js `SphereGeometry` equirectangular UV mapping:
 *   lon =   0° -> +X
 *   lon = +90°E -> -Z
 *   lon = 180° -> -X
 *   lon = -90°W -> +Z
 *   lat = +90°N -> +Y
 */
export function geoLatLonToUnitVec(latDeg: number, lonDeg: number): Vec3 {
  const lat = (latDeg * Math.PI) / 180;
  const lon = (lonDeg * Math.PI) / 180;
  const cosLat = Math.cos(lat);
  return {
    x: cosLat * Math.cos(lon),
    y: Math.sin(lat),
    z: -cosLat * Math.sin(lon),
  };
}

export function dateToDecimalYear(date: Date): number {
  const year = date.getUTCFullYear();
  const startOfYear = Date.UTC(year, 0, 1, 0, 0, 0);
  const startOfNext = Date.UTC(year + 1, 0, 1, 0, 0, 0);
  return year + (date.getTime() - startOfYear) / (startOfNext - startOfYear);
}

/**
 * Compute real-time geomagnetic 1st-order dipole state from WMM Gauss coefficients and date.
 */
export function computeWmmDipoleState(
  date: Date = new Date(),
  coeffs: WmmGaussCoeffs = WMM2025_DEFAULT,
): WmmDipoleState {
  const decimalYear = dateToDecimalYear(date);
  // Clamp secular extrapolation to [-5, +10] years around epoch to stay physically bounded
  const dt = Math.max(-5, Math.min(10, decimalYear - coeffs.epoch));
  const g10 = coeffs.g10 + coeffs.dg10 * dt;
  const g11 = coeffs.g11 + coeffs.dg11 * dt;
  const h11 = coeffs.h11 + coeffs.dh11 * dt;

  const b0nT = Math.hypot(g10, g11, h11);
  const safeB0 = Math.max(1, b0nT);
  const cosColat = Math.max(-1, Math.min(1, Math.abs(g10) / safeB0));
  const tiltDeg = (Math.acos(cosColat) * 180) / Math.PI;
  const northPoleLatDeg = 90 - tiltDeg;

  // Geomagnetic North Pole (physical Magnetic S pole, in northern hemisphere when g10 < 0):
  // Vector toward geomagnetic north pole is (-g11, -h11, -g10) in geographic (X_0E, Y_90E, Z_N).
  const sign = g10 <= 0 ? -1 : 1;
  let northPoleLonDeg = (Math.atan2(sign * h11, sign * g11) * 180) / Math.PI;
  if (northPoleLonDeg > 180) northPoleLonDeg -= 360;
  if (northPoleLonDeg <= -180) northPoleLonDeg += 360;

  const southPoleLatDeg = -northPoleLatDeg;
  let southPoleLonDeg = northPoleLonDeg + 180;
  if (southPoleLonDeg > 180) southPoleLonDeg -= 360;

  const northAxisUnit = geoLatLonToUnitVec(northPoleLatDeg, northPoleLonDeg);
  // Physical magnetic dipole moment points from Magnetic S (near geo North) -> Magnetic N (near geo South)
  const dipoleMomentUnit = vecScale(northAxisUnit, -1);

  return {
    decimalYear,
    tiltDeg,
    northPoleLatDeg,
    northPoleLonDeg,
    southPoleLatDeg,
    southPoleLonDeg,
    northAxisUnit,
    dipoleMomentUnit,
    b0nT,
  };
}

/**
 * Parse standard NOAA WMM.COF text to extract epoch and 1st-order Gauss coefficients.
 * Returns null if invalid or missing degree-1 terms.
 */
export function parseWmmCoffText(rawText: string): WmmGaussCoeffs | null {
  const lines = rawText.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (lines.length < 3) return null;

  const headerTokens = lines[0]!.split(/\s+/);
  const epoch = Number(headerTokens[0]);
  if (!Number.isFinite(epoch) || epoch < 1990 || epoch > 2100) return null;

  let g10: number | null = null;
  let dg10: number | null = null;
  let g11: number | null = null;
  let h11: number | null = null;
  let dg11: number | null = null;
  let dh11: number | null = null;

  for (let i = 1; i < lines.length; i += 1) {
    const parts = lines[i]!.split(/\s+/);
    if (parts.length < 6) continue;
    const n = Number(parts[0]);
    const m = Number(parts[1]);
    if (n === 1 && m === 0) {
      g10 = Number(parts[2]);
      dg10 = Number(parts[4]);
    } else if (n === 1 && m === 1) {
      g11 = Number(parts[2]);
      h11 = Number(parts[3]);
      dg11 = Number(parts[4]);
      dh11 = Number(parts[5]);
    }
  }

  if (
    g10 === null || dg10 === null || g11 === null || h11 === null || dg11 === null || dh11 === null
    || ![g10, dg10, g11, h11, dg11, dh11].every(Number.isFinite)
  ) {
    return null;
  }
  return { epoch, g10, g11, h11, dg10, dg11, dh11 };
}

// ---------------------------------------------------------------------------
// Biot-Savart Ring Stack Solvers (Bar & Horseshoe) — divergence-free everywhere
// ---------------------------------------------------------------------------

interface CurrentSegment {
  mid: Vec3;
  dl: Vec3;
}

function buildRectRingSegments(
  center: Vec3,
  axisNormal: Vec3,
  halfWidthInPlane: number,
  halfDepthZ: number,
  weight = 1,
): CurrentSegment[] {
  // Rectangular closed loop aligned with magnet XY-plane normal & Z depth
  // Right-hand rule: u = (-ny, nx, 0), v = (0, 0, 1) => u x v = (nx, ny, 0) = n
  const n = vecNormalize(axisNormal);
  const u: Vec3 = { x: -n.y, y: n.x, z: 0 };
  const v: Vec3 = { x: 0, y: 0, z: 1 };
  const corners: Vec3[] = [
    vecAdd(center, vecAdd(vecScale(u, halfWidthInPlane), vecScale(v, -halfDepthZ))),
    vecAdd(center, vecAdd(vecScale(u, halfWidthInPlane), vecScale(v, halfDepthZ))),
    vecAdd(center, vecAdd(vecScale(u, -halfWidthInPlane), vecScale(v, halfDepthZ))),
    vecAdd(center, vecAdd(vecScale(u, -halfWidthInPlane), vecScale(v, -halfDepthZ))),
  ];
  const out: CurrentSegment[] = [];
  const sub = 4;
  for (let c = 0; c < 4; c += 1) {
    const a = corners[c]!;
    const b = corners[(c + 1) % 4]!;
    for (let s = 0; s < sub; s += 1) {
      const f0 = s / sub;
      const f1 = (s + 1) / sub;
      const p0: Vec3 = {
        x: a.x + (b.x - a.x) * f0,
        y: a.y + (b.y - a.y) * f0,
        z: a.z + (b.z - a.z) * f0,
      };
      const p1: Vec3 = {
        x: a.x + (b.x - a.x) * f1,
        y: a.y + (b.y - a.y) * f1,
        z: a.z + (b.z - a.z) * f1,
      };
      out.push({
        mid: vecScale(vecAdd(p0, p1), 0.5),
        dl: vecScale({ x: p1.x - p0.x, y: p1.y - p0.y, z: p1.z - p0.z }, weight),
      });
    }
  }
  return out;
}

const BAR_SEGMENTS: readonly CurrentSegment[] = (() => {
  const segs: CurrentSegment[] = [];
  const ringCount = 36;
  const xStart = -BAR_MAGNET_SPEC.halfLength + 0.04;
  const xEnd = BAR_MAGNET_SPEC.halfLength - 0.04;
  // Rectangular bound-current loops tightly matching the 0.34 x 0.34 bar cross-section
  // (clearance 0.025 avoids surface singularities while eliminating corner field-reversal artifacts)
  const halfH = BAR_MAGNET_SPEC.halfHeight - 0.025;
  const halfD = BAR_MAGNET_SPEC.halfDepth - 0.025;
  // Magnetic moment points along -X (S at +X -> N at -X)
  const axis: Vec3 = { x: -1, y: 0, z: 0 };
  for (let i = 0; i < ringCount; i += 1) {
    const t = i / (ringCount - 1);
    const x = xStart + (xEnd - xStart) * t;
    segs.push(...buildRectRingSegments({ x, y: 0, z: 0 }, axis, halfH, halfD, 1 / ringCount));
  }
  return segs;
})();

const HORSESHOE_SEGMENTS: readonly CurrentSegment[] = (() => {
  const segs: CurrentSegment[] = [];
  const { tipX, bendCenterX, armY } = HORSESHOE_MAGNET_SPEC;
  const armLen = bendCenterX - tipX;
  // Compact rectangular bound-current loops kept strictly inside 0.24 x 0.28 cross-section
  // (clearance >= 0.08 > softening radius 0.05) so zero artificial current leaks into the air gap!
  const halfW = 0.16;
  const halfD = 0.19;

  // Spine flows continuously from S (bottom arm, y = -armY) -> right U-bend -> N (top arm, y = +armY).
  // Progressive ferromagnetic flux accumulation along the straight arms (ramps from 0.28 at open tip
  // to 1.0 at the U-bend) models flux crossing the air gap across the pole faces while remaining
  // 100% closed bound-current loops inside the solid magnet (strictly div(B) = 0, curl(B) = 0 in air).
  const armRings = 40;
  const armDs = armLen / armRings;
  const armWeight = (tFromTip: number) => 0.28 + 0.72 * Math.pow(tFromTip, 0.85);

  for (let i = 0; i < armRings; i += 1) {
    const t = (i + 0.5) / armRings;
    const x = tipX + armLen * t;
    segs.push(...buildRectRingSegments({ x, y: -armY, z: 0 }, { x: 1, y: 0, z: 0 }, halfW, halfD, armDs * armWeight(t)));
  }
  const bendRings = 56;
  const bendDs = (Math.PI * armY) / bendRings;
  for (let i = 0; i < bendRings; i += 1) {
    const t = (i + 0.5) / bendRings;
    const phi = -Math.PI / 2 + Math.PI * t;
    const cx = bendCenterX + armY * Math.cos(phi);
    const cy = armY * Math.sin(phi);
    const tangent: Vec3 = { x: -Math.sin(phi), y: Math.cos(phi), z: 0 };
    segs.push(...buildRectRingSegments({ x: cx, y: cy, z: 0 }, tangent, halfW, halfD, bendDs));
  }
  for (let i = 0; i < armRings; i += 1) {
    const t = (i + 0.5) / armRings; // t=0 at bend, t=1 at tip
    const x = bendCenterX - armLen * t;
    segs.push(...buildRectRingSegments({ x, y: armY, z: 0 }, { x: -1, y: 0, z: 0 }, halfW, halfD, armDs * armWeight(1 - t)));
  }
  // Normalize weight by total spine length
  const invTotal = 1 / (armLen * 2 + Math.PI * armY);
  return segs.map((s) => ({ mid: s.mid, dl: vecScale(s.dl, invTotal) }));
})();

function evaluateBiotSavart(pos: Vec3, segments: readonly CurrentSegment[], softeningSq: number): Vec3 {
  let bx = 0;
  let by = 0;
  let bz = 0;
  for (let i = 0; i < segments.length; i += 1) {
    const seg = segments[i]!;
    const rx = pos.x - seg.mid.x;
    const ry = pos.y - seg.mid.y;
    const rz = pos.z - seg.mid.z;
    const r2 = rx * rx + ry * ry + rz * rz + softeningSq;
    const invR3 = 1 / (r2 * Math.sqrt(r2));
    // dl x r
    bx += (seg.dl.y * rz - seg.dl.z * ry) * invR3;
    by += (seg.dl.z * rx - seg.dl.x * rz) * invR3;
    bz += (seg.dl.x * ry - seg.dl.y * rx) * invR3;
  }
  return { x: bx, y: by, z: bz };
}

/**
 * Evaluate Earth's magnetic field B(r) in Three.js coordinates:
 *   - Outside/on Earth (r >= 1.0): full 12th-degree NOAA WMM2025 spherical harmonic potential field (nT),
 *     naturally divergence-free and curl-free with exact regional declination (e.g. Beijing ~7.5°W).
 *   - Inside Earth core (r < 1.0): smooth internal closure vector aligned with the real WMM2025 dip-pole chord
 *     (from North Magnetic Dip Pole / physical S -> South Magnetic Dip Pole / physical N).
 */
function evaluateEarthField(pos: Vec3, earthDipole: WmmDipoleState): Vec3 {
  const r = vecLen(pos);
  // Use small epsilon tolerance so unit-length surface probes never flip into core field on IEEE-754 rounding
  if (r >= EARTH_SPEC.radius - 1e-6) {
    return evaluateWmm2025VectorThree(pos, earthDipole.decimalYear ?? WMM2025_EPOCH);
  }
  const dipPoles = findWmm2025DipPoles(earthDipole.decimalYear ?? WMM2025_EPOCH);
  const coreDir = vecNormalize({
    x: dipPoles.southDipUnit.x - dipPoles.northDipUnit.x,
    y: dipPoles.southDipUnit.y - dipPoles.northDipUnit.y,
    z: dipPoles.southDipUnit.z - dipPoles.northDipUnit.z,
  });
  return vecScale(coreDir, Math.max(30000, earthDipole.b0nT * 1.5));
}

export function isInsideMagnetBody(scene: MagneticSceneId, pos: Vec3): boolean {
  if (scene === 'bar') {
    return (
      Math.abs(pos.x) <= BAR_MAGNET_SPEC.halfLength
      && Math.abs(pos.y) <= BAR_MAGNET_SPEC.halfHeight
      && Math.abs(pos.z) <= BAR_MAGNET_SPEC.halfDepth
    );
  }
  if (scene === 'horseshoe') {
    const { tipX, bendCenterX, armY, halfThickness, halfDepth } = HORSESHOE_MAGNET_SPEC;
    if (Math.abs(pos.z) > halfDepth) return false;
    // Straight arms
    if (pos.x >= tipX && pos.x <= bendCenterX) {
      if (Math.abs(pos.y - armY) <= halfThickness) return true;
      if (Math.abs(pos.y + armY) <= halfThickness) return true;
    }
    // Semicircular bend
    if (pos.x >= bendCenterX) {
      const dr = Math.hypot(pos.x - bendCenterX, pos.y);
      if (Math.abs(dr - armY) <= halfThickness) return true;
    }
    return false;
  }
  return vecLen(pos) <= EARTH_SPEC.radius;
}

/**
 * Unified magnetic field evaluator B(r) shared by field-line generation AND the 3D compass probe.
 * Both bar and horseshoe magnets use a single continuous Biot-Savart bound-current ring stack
 * inside AND outside the body, eliminating surface discontinuities and ensuring div(B) = 0.
 */
export function evaluateMagneticField(
  scene: MagneticSceneId,
  pos: Vec3,
  earthDipole?: WmmDipoleState,
): Vec3 {
  if (scene === 'bar') {
    return evaluateBiotSavart(pos, BAR_SEGMENTS, 0.012);
  }
  if (scene === 'horseshoe') {
    return evaluateBiotSavart(pos, HORSESHOE_SEGMENTS, 0.0025);
  }
  const dipole = earthDipole ?? computeWmmDipoleState();
  return evaluateEarthField(pos, dipole);
}

/**
 * Map a probe position that lies inside the solid magnet body safely inside the bound-current
 * core envelope so numerical discretization near the magnet shell never produces an artificial
 * reversed return field (ideal uniform magnetization has surface bound current strictly on the
 * outer boundary, so internal B points S -> N right up to the inner wall).
 */
export function projectProbeToSafeCore(scene: MagneticSceneId, pos: Vec3): Vec3 {
  if (!isInsideMagnetBody(scene, pos)) return pos;
  if (scene === 'bar') {
    const maxX = BAR_MAGNET_SPEC.halfLength - 0.14;
    const maxH = BAR_MAGNET_SPEC.halfHeight - 0.08;
    const maxD = BAR_MAGNET_SPEC.halfDepth - 0.08;
    return {
      x: Math.max(-maxX, Math.min(maxX, pos.x)),
      y: Math.max(-maxH, Math.min(maxH, pos.y)),
      z: Math.max(-maxD, Math.min(maxD, pos.z)),
    };
  }
  if (scene === 'horseshoe') {
    const { tipX, bendCenterX, armY } = HORSESHOE_MAGNET_SPEC;
    const maxW = 0.11;
    const maxD = 0.13;
    const clampedZ = Math.max(-maxD, Math.min(maxD, pos.z));
    if (pos.x <= bendCenterX) {
      const armCenterY = pos.y >= 0 ? armY : -armY;
      const clampedX = Math.max(tipX + 0.08, pos.x);
      const clampedY = armCenterY + Math.max(-maxW, Math.min(maxW, pos.y - armCenterY));
      return { x: clampedX, y: clampedY, z: clampedZ };
    }
    const vx = pos.x - bendCenterX;
    const vy = pos.y;
    const dr = Math.max(1e-4, Math.hypot(vx, vy));
    const clampedR = armY + Math.max(-maxW, Math.min(maxW, dr - armY));
    return {
      x: bendCenterX + (vx / dr) * clampedR,
      y: (vy / dr) * clampedR,
      z: clampedZ,
    };
  }
  return pos;
}

/**
 * Evaluate magnetic field at a compass probe location.
 * Uses the exact same solver B(r) as field lines; when inside a solid bar/horseshoe body in X-ray
 * mode, projects points in the thin numerical shell margin into the bound-current core envelope.
 */
export function evaluateProbeMagneticField(
  scene: MagneticSceneId,
  pos: Vec3,
  earthDipole?: WmmDipoleState,
): Vec3 {
  const evalPos = projectProbeToSafeCore(scene, pos);
  return evaluateMagneticField(scene, evalPos, earthDipole);
}

/**
 * Project the local magnetic field B onto the horizontal tangent plane at `pos` on/above Earth.
 * Used by the horizontal compass mode to show magnetic declination separately from 3D inclination.
 */
export function evaluateHorizontalMagneticField(
  scene: MagneticSceneId,
  pos: Vec3,
  earthDipole?: WmmDipoleState,
): Vec3 {
  const b = evaluateMagneticField(scene, pos, earthDipole);
  if (scene !== 'earth') return b;
  const rLen = vecLen(pos);
  if (rLen < 1e-6) return b;
  const up = vecScale(pos, 1 / rLen);
  const bRadial = vecDot(b, up);
  return {
    x: b.x - up.x * bRadial,
    y: b.y - up.y * bRadial,
    z: b.z - up.z * bRadial,
  };
}

/**
 * Resample a polyline to uniform arc-length spacing so pulse markers advance evenly
 * instead of speeding up near the magnetic equator on theta-sampled dipole curves.
 */
function resampleByArcLength(points: Vec3[], targetCount: number): Vec3[] {
  if (points.length < 2 || targetCount < 2) return points;
  const cumLen: number[] = [0];
  let total = 0;
  for (let i = 1; i < points.length; i += 1) {
    const a = points[i - 1]!;
    const b = points[i]!;
    total += vecLen({ x: b.x - a.x, y: b.y - a.y, z: b.z - a.z });
    cumLen.push(total);
  }
  if (total < 1e-9) return points;

  const out: Vec3[] = [];
  let seg = 0;
  for (let k = 0; k < targetCount; k += 1) {
    const dist = (total * k) / (targetCount - 1);
    while (seg < cumLen.length - 2 && cumLen[seg + 1]! < dist) {
      seg += 1;
    }
    const d0 = cumLen[seg]!;
    const d1 = cumLen[seg + 1]!;
    const frac = d1 > d0 ? (dist - d0) / (d1 - d0) : 0;
    const p0 = points[seg]!;
    const p1 = points[seg + 1]!;
    out.push({
      x: p0.x + (p1.x - p0.x) * frac,
      y: p0.y + (p1.y - p0.y) * frac,
      z: p0.z + (p1.z - p0.z) * frac,
    });
  }
  return out;
}

// ---------------------------------------------------------------------------
// RK4 Streamline Tracer & Scene Field-Line Generators
// ---------------------------------------------------------------------------

function traceStreamlineDirection(
  scene: MagneticSceneId,
  seed: Vec3,
  sign: 1 | -1,
  stepSize: number,
  maxSteps: number,
  maxRadius: number,
  earthDipole?: WmmDipoleState,
): Vec3[] {
  const pts: Vec3[] = [];
  let cur = { ...seed };

  const dirAt = (p: Vec3): Vec3 | null => {
    const b = evaluateMagneticField(scene, p, earthDipole);
    const mag = vecLen(b);
    if (mag < 1e-6) return null;
    return vecScale(b, sign / mag);
  };

  for (let i = 0; i < maxSteps; i += 1) {
    const k1 = dirAt(cur);
    if (!k1) break;
    const p2 = vecAdd(cur, vecScale(k1, stepSize * 0.5));
    const k2 = dirAt(p2);
    if (!k2) break;
    const p3 = vecAdd(cur, vecScale(k2, stepSize * 0.5));
    const k3 = dirAt(p3);
    if (!k3) break;
    const p4 = vecAdd(cur, vecScale(k3, stepSize));
    const k4 = dirAt(p4);
    if (!k4) break;

    const next: Vec3 = {
      x: cur.x + (stepSize / 6) * (k1.x + 2 * k2.x + 2 * k3.x + k4.x),
      y: cur.y + (stepSize / 6) * (k1.y + 2 * k2.y + 2 * k3.y + k4.y),
      z: cur.z + (stepSize / 6) * (k1.z + 2 * k2.z + 2 * k3.z + k4.z),
    };

    if (vecLen(next) > maxRadius) break;
    pts.push(next);
    cur = next;

    // Close loop detection once we've moved away from seed
    if (i > 18 && vecLen({ x: cur.x - seed.x, y: cur.y - seed.y, z: cur.z - seed.z }) < stepSize * 1.4) {
      break;
    }
  }
  return pts;
}

function finalizeCurve(
  id: string,
  scene: MagneticSceneId,
  rawPoints: Vec3[],
  closed: boolean,
  inSectionPlane: boolean,
  refMaxMag: number,
  earthDipole?: WmmDipoleState,
): FieldLineCurve {
  const samples: FieldLineSample[] = rawPoints.map((position) => {
    const b = evaluateMagneticField(scene, position, earthDipole);
    const rawMag = vecLen(b);
    const direction = vecNormalize(b);
    // Earth WMM2025 returns nanoteslas (~30,000-60,000 nT near surface); scale for consistent visual shading
    const magnitude = scene === 'earth' ? rawMag / 30000 : rawMag;
    // Log-compressed strength [0..1] so poles glow bright and far lobes fade smoothly
    const strength01 = Math.max(0, Math.min(1, Math.log1p(magnitude * 12) / Math.log1p(refMaxMag * 12)));
    return {
      position,
      direction,
      magnitude,
      strength01,
      insideBody: isInsideMagnetBody(scene, position),
    };
  });
  return { id, scene, points: samples, closed, inSectionPlane };
}

function traceClosedLoopFromSeed(
  id: string,
  scene: MagneticSceneId,
  seed: Vec3,
  stepSize: number,
  maxSteps: number,
  maxRadius: number,
  inSectionPlane: boolean,
  refMaxMag: number,
  earthDipole?: WmmDipoleState,
): FieldLineCurve {
  const fwd = traceStreamlineDirection(scene, seed, 1, stepSize, maxSteps, maxRadius, earthDipole);
  const lastFwd = fwd[fwd.length - 1];
  const closedFwd =
    fwd.length > 20
    && lastFwd !== undefined
    && vecLen({ x: lastFwd.x - seed.x, y: lastFwd.y - seed.y, z: lastFwd.z - seed.z }) < stepSize * 1.8;

  if (closedFwd) {
    return finalizeCurve(id, scene, [seed, ...fwd, seed], true, inSectionPlane, refMaxMag, earthDipole);
  }

  const bwd = traceStreamlineDirection(scene, seed, -1, stepSize, Math.floor(maxSteps * 0.65), maxRadius, earthDipole);
  bwd.reverse();
  const combined = [...bwd, seed, ...fwd];
  return finalizeCurve(id, scene, combined, false, inSectionPlane, refMaxMag, earthDipole);
}

/**
 * Generate clean, physically accurate 3D magnetic field lines for the requested scene.
 * Curves in `z = 0` plane are tagged `inSectionPlane = true` for the 2D iron-filings cross-section view.
 */
export function generateSceneFieldLines(
  scene: MagneticSceneId,
  earthDipole?: WmmDipoleState,
): FieldLineCurve[] {
  const curves: FieldLineCurve[] = [];

  if (scene === 'bar') {
    // Seed inside the equatorial plane (x = 0) at concentric radii & azimuths
    // Azimuth 0 and PI lie in the z = 0 section plane (for 2D cross-section view)
    const radialRings = [0.06, 0.14, 0.21, 0.26];
    const azimuthCount = 8; // 0, 45, 90, 135, 180, 225, 270, 315 deg
    let idx = 0;

    for (let rIdx = 0; rIdx < radialRings.length; rIdx += 1) {
      const r = radialRings[rIdx]!;
      const azCount = rIdx === 0 ? 4 : azimuthCount;
      for (let aIdx = 0; aIdx < azCount; aIdx += 1) {
        const phi = (aIdx * Math.PI * 2) / azCount;
        // phi = 0 (+Y) and phi = PI (-Y) are in z = 0 plane
        const y = r * Math.cos(phi);
        const z = r * Math.sin(phi);
        const inSection = Math.abs(z) < 1e-4;
        curves.push(
          traceClosedLoopFromSeed(
            `bar-${idx++}`,
            'bar',
            { x: 0, y, z },
            0.06,
            420,
            7.2,
            inSection,
            1.4,
          ),
        );
      }
    }
    return curves;
  }

  if (scene === 'horseshoe') {
    // Unified Biot-Savart RK4 streamlines: naturally continuous across magnet boundary
    // (N -> S across the air gap and outer lobes, closing S -> bend -> N inside the U-core)
    let idx = 0;

    // 1. Air-gap field lines (uniform parallel core + gentle edge curvature near bend/tips)
    // With compact rectangular bound-current loops inside the solid body and small softening,
    // every air-gap streamline cleanly enters both N/S arms and closes through the U-bend.
    const gapXs = [-1.14, -0.88, -0.62, -0.36, -0.10];
    const gapZs = [0, -0.15, 0.15];
    const traceCleanHs = (seed: Vec3, inSectionPlane: boolean, stepSize: number, maxSteps: number, maxRadius: number) => {
      const curve = traceClosedLoopFromSeed(
        `hs-${idx++}`,
        'horseshoe',
        seed,
        stepSize,
        maxSteps,
        maxRadius,
        inSectionPlane,
        1.6,
      );
      if (curve.points.length < 8) return;
      let hasTop = false;
      let hasBot = false;
      let hasBend = false;
      let hasOutside = false;
      for (const p of curve.points) {
        if (p.insideBody) {
          if (p.position.x >= HORSESHOE_MAGNET_SPEC.bendCenterX) hasBend = true;
          else if (p.position.y > 0) hasTop = true;
          else hasBot = true;
        } else {
          hasOutside = true;
        }
      }
      // Every physical field line of a horseshoe magnet must span N arm, S arm, U-bend, and exterior air
      if (hasTop && hasBot && hasBend && hasOutside) {
        curves.push(curve);
      }
    };
    for (const z of gapZs) {
      const inSec = Math.abs(z) < 1e-4;
      for (const x of gapXs) {
        traceCleanHs({ x, y: 0, z }, inSec, 0.036, 560, 6.2);
      }
    }

    // 2. Left outer sweeping arches (around the open mouth, both section plane & 3D side wings)
    for (const x of [-1.45, -1.78, -2.18, -2.62]) {
      traceCleanHs({ x, y: 0, z: 0 }, true, 0.042, 580, 6.8);
      traceCleanHs({ x: x + 0.14, y: 0, z: 0.36 }, false, 0.042, 580, 6.8);
      traceCleanHs({ x: x + 0.14, y: 0, z: -0.36 }, false, 0.042, 580, 6.8);
    }

    // 3. Front & Back 3D arching lobes flanking both magnet arms (closes cleanly N -> S -> U-bend)
    for (const x of [-1.10, -0.72, -0.34]) {
      for (const z of [-0.38, 0.38]) {
        traceCleanHs({ x, y: 0, z }, false, 0.042, 580, 6.8);
      }
    }
    // Wider 3D front/back outer envelope loops so side views show full 3D field volume
    for (const x of [-0.92, -0.46]) {
      for (const z of [-0.66, 0.66]) {
        traceCleanHs({ x, y: 0, z }, false, 0.044, 620, 6.8);
      }
    }

    // 4. Outer top (above N arm) & bottom (below S arm) radiating/converging arcs matching textbook
    // horseshoe diagrams: each seed above N traces outward/upward into space and backward through
    // N -> U-bend -> S -> outward/downward below S, smoothly fading at the viewport cutoff radius.
    for (const x of [-1.15, -0.85, -0.55, -0.25, 0.05]) {
      traceCleanHs({ x, y: 1.04, z: 0 }, true, 0.045, 520, 5.2);
    }
    // 3D upper/lower side wings flanking the top & bottom outer faces
    for (const x of [-0.95, -0.45]) {
      for (const z of [-0.22, 0.22]) {
        traceCleanHs({ x, y: 1.04, z }, false, 0.045, 520, 5.2);
      }
    }
    return curves;
  }

  // Earth geomagnetic field: RK4-traced directly through the FULL 12th-degree WMM2025
  // spherical harmonic field (100% same solver as the 3D / horizontal compass probe!).
  const dipole = earthDipole ?? computeWmmDipoleState();
  const dipPoles = findWmm2025DipPoles(dipole.decimalYear);
  const north = dipole.northAxisUnit;
  const ref: Vec3 = Math.abs(north.x) < 0.9 ? { x: 1, y: 0, z: 0 } : { x: 0, y: 0, z: 1 };
  const basisU = vecNormalize(vecCross(ref, north));
  const basisV = vecCross(north, basisU);

  // Real dip-pole chord & offset center shared with `earthCoreMagnet` in X-ray view
  const chordDir = vecNormalize({
    x: dipPoles.northDipUnit.x - dipPoles.southDipUnit.x,
    y: dipPoles.northDipUnit.y - dipPoles.southDipUnit.y,
    z: dipPoles.northDipUnit.z - dipPoles.southDipUnit.z,
  });
  const coreCenter: Vec3 = {
    x: (dipPoles.northDipUnit.x + dipPoles.southDipUnit.x) * EARTH_SPEC.coreOffsetScale,
    y: (dipPoles.northDipUnit.y + dipPoles.southDipUnit.y) * EARTH_SPEC.coreOffsetScale,
    z: (dipPoles.northDipUnit.z + dipPoles.southDipUnit.z) * EARTH_SPEC.coreOffsetScale,
  };
  const evalHermite = (p0: Vec3, m0: Vec3, p1: Vec3, m1: Vec3, steps: number, includeEnd: boolean): Vec3[] => {
    const pts: Vec3[] = [];
    for (let k = 0; k < (includeEnd ? steps + 1 : steps); k += 1) {
      const t = k / steps;
      const t2 = t * t;
      const t3 = t2 * t;
      const h00 = 2 * t3 - 3 * t2 + 1;
      const h10 = t3 - 2 * t2 + t;
      const h01 = -2 * t3 + 3 * t2;
      const h11 = t3 - t2;
      pts.push({
        x: h00 * p0.x + h10 * m0.x + h01 * p1.x + h11 * m1.x,
        y: h00 * p0.y + h10 * m0.y + h01 * p1.y + h11 * m1.y,
        z: h00 * p0.z + h10 * m0.z + h01 * p1.z + h11 * m1.z,
      });
    }
    return pts;
  };

  // Keep outer WMM2025 East-Asia eccentric lobe safely away from default camera (r=5.15)
  // so no 3D tube ever skims the near plane and blows up into a thick foreground ribbon.
  const lShells = [1.80, 2.35, 2.95];
  const lonCount = 12;
  const rSeed = EARTH_SPEC.radius * 1.002;
  let idx = 0;

  const traceEarthArcFromSurface = (seed: Vec3, stepSize: number, maxSteps: number): Vec3[] => {
    const pts: Vec3[] = [seed];
    let cur = { ...seed };
    const dirAt = (p: Vec3): Vec3 | null => {
      const b = evaluateWmm2025VectorThree(p, dipole.decimalYear);
      const mag = vecLen(b);
      if (mag < 1e-3) return null;
      return vecScale(b, 1 / mag);
    };
    for (let s = 0; s < maxSteps; s += 1) {
      const k1 = dirAt(cur);
      if (!k1) break;
      const k2 = dirAt(vecAdd(cur, vecScale(k1, stepSize * 0.5)));
      if (!k2) break;
      const k3 = dirAt(vecAdd(cur, vecScale(k2, stepSize * 0.5)));
      if (!k3) break;
      const k4 = dirAt(vecAdd(cur, vecScale(k3, stepSize)));
      if (!k4) break;
      const next: Vec3 = {
        x: cur.x + (stepSize / 6) * (k1.x + 2 * k2.x + 2 * k3.x + k4.x),
        y: cur.y + (stepSize / 6) * (k1.y + 2 * k2.y + 2 * k3.y + k4.y),
        z: cur.z + (stepSize / 6) * (k1.z + 2 * k2.z + 2 * k3.z + k4.z),
      };
      const nr = vecLen(next);
      if (nr > 8.5) break;
      if (s > 6 && nr <= EARTH_SPEC.radius) {
        // Linearly interpolate exact intersection with Earth surface sphere (prevents 30-42° last-step kink!)
        const cr = vecLen(cur);
        const frac = cr > nr ? (cr - EARTH_SPEC.radius) / (cr - nr) : 1;
        const hit: Vec3 = {
          x: cur.x + (next.x - cur.x) * frac,
          y: cur.y + (next.y - cur.y) * frac,
          z: cur.z + (next.z - cur.z) * frac,
        };
        const hr = vecLen(hit);
        pts.push(hr > 1e-6 ? vecScale(hit, EARTH_SPEC.radius / hr) : next);
        break;
      }
      pts.push(next);
      cur = next;
    }
    return pts;
  };

  for (const L of lShells) {
    // Seed southern-hemisphere footprints matching dipole L-shell latitudes,
    // then integrate strictly along the full 12th-degree WMM2025 field vector!
    const sinThetaMin = Math.sqrt(Math.min(0.95, EARTH_SPEC.radius / L));
    const thetaStart = Math.PI - Math.asin(sinThetaMin);
    const stepSize = L > 3.5 ? 0.085 : 0.068;
    const maxSteps = L > 3.5 ? 240 : 180;

    for (let li = 0; li < lonCount; li += 1) {
      const phi = (li * Math.PI * 2) / lonCount;
      const radialDir = vecAdd(vecScale(basisU, Math.cos(phi)), vecScale(basisV, Math.sin(phi)));
      const seed = vecAdd(
        vecScale(north, rSeed * Math.cos(thetaStart)),
        vecScale(radialDir, rSeed * Math.sin(thetaStart)),
      );
      const rawPoints = traceEarthArcFromSurface(seed, stepSize, maxSteps);
      if (rawPoints.length < 12) continue;

      const inSection = li === 0 || li === lonCount / 2;
      const resampledExt = resampleByArcLength(rawPoints, 96);
      curves.push(
        finalizeCurve(`earth-${idx++}`, 'earth', resampledExt, false, inSection, 2.0, dipole),
      );

      // Connect the exact traced north & south surface footprints through the real dip-pole core
      // magnet axis using C1-continuous Hermite splines matched to the exterior WMM2025 tangents.
      if (inSection || li % 3 === 0) {
        const pSouthFoot = resampledExt[0]!;
        const pNorthFoot = resampledExt[resampledExt.length - 1]!;
        const tIn = vecNormalize(evaluateWmm2025VectorThree(pNorthFoot, dipole.decimalYear));
        const tOut = vecNormalize(evaluateWmm2025VectorThree(pSouthFoot, dipole.decimalYear));
        const coreDown = vecScale(chordDir, -1);
        // Project radialDir orthogonal to chordDir for clean bundle separation inside core magnet end faces
        const perp = vecNormalize({
          x: radialDir.x - chordDir.x * vecDot(radialDir, chordDir),
          y: radialDir.y - chordDir.y * vecDot(radialDir, chordDir),
          z: radialDir.z - chordDir.z * vecDot(radialDir, chordDir),
        });
        const coreHalfL = EARTH_SPEC.coreMagnetHalfLength;
        const bundleR = EARTH_SPEC.coreMagnetHalfWidth * 0.48;
        const coreOffset = vecScale(perp, bundleR);
        // Anchor internal closure strictly at the S top end-face (+coreHalfL) and N bottom end-face (-coreHalfL)
        const pCoreTop = vecAdd(vecAdd(coreCenter, vecScale(chordDir, coreHalfL)), coreOffset);
        const pCoreBot = vecAdd(vecAdd(coreCenter, vecScale(chordDir, -coreHalfL)), coreOffset);
        // Short axial lead-in/lead-out points just outside the two pole faces guarantee every curve
        // enters/exits cleanly through the S/N end caps rather than piercing the magnet side walls.
        const leadDist = 0.05;
        const pLeadTop = vecAdd(pCoreTop, vecScale(chordDir, leadDist));
        const pLeadBot = vecAdd(pCoreBot, vecScale(chordDir, -leadDist));

        const d1 = vecLen({ x: pLeadTop.x - pNorthFoot.x, y: pLeadTop.y - pNorthFoot.y, z: pLeadTop.z - pNorthFoot.z });
        const d2 = vecLen({ x: pCoreBot.x - pCoreTop.x, y: pCoreBot.y - pCoreTop.y, z: pCoreBot.z - pCoreTop.z });
        const d3 = vecLen({ x: pSouthFoot.x - pLeadBot.x, y: pSouthFoot.y - pLeadBot.y, z: pSouthFoot.z - pLeadBot.z });

        const intRaw: Vec3[] = [
          ...evalHermite(pNorthFoot, vecScale(tIn, d1 * 0.85), pLeadTop, vecScale(coreDown, d1 * 0.55), 14, false),
          ...evalHermite(pLeadTop, vecScale(coreDown, leadDist), pCoreTop, vecScale(coreDown, leadDist), 3, false),
          ...evalHermite(pCoreTop, vecScale(coreDown, d2), pCoreBot, vecScale(coreDown, d2), 12, false),
          ...evalHermite(pCoreBot, vecScale(coreDown, leadDist), pLeadBot, vecScale(coreDown, leadDist), 3, false),
          ...evalHermite(pLeadBot, vecScale(coreDown, d3 * 0.55), pSouthFoot, vecScale(tOut, d3 * 0.85), 14, true),
        ];
        const intResampled = resampleByArcLength(intRaw, 44);
        const intSamples: FieldLineSample[] = intResampled.map((position, k) => {
          const prev = intResampled[Math.max(0, k - 1)]!;
          const next = intResampled[Math.min(intResampled.length - 1, k + 1)]!;
          const direction = vecNormalize({ x: next.x - prev.x, y: next.y - prev.y, z: next.z - prev.z });
          return {
            position,
            direction,
            magnitude: 2.0,
            strength01: 0.9,
            insideBody: true,
          };
        });
        curves.push({
          id: `earth-int-${idx++}`,
          scene: 'earth',
          points: intSamples,
          closed: false,
          inSectionPlane: inSection,
        });
      }
    }
  }

  return curves;
}
