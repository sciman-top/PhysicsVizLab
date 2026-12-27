/**
 * Pure physics & 3D geometry kernel for "通电螺线管与安培定则" (Solenoid & Ampère's Right-Hand Rule).
 *
 * Zero DOM / React / Three.js / design dependencies (enforced by eslint no-restricted-imports).
 *
 * Coordinate contract (Three.js Y-up):
 *   +X = right (solenoid axis)
 *   +Y = up
 *   +Z = front (toward viewer)
 *
 * Four canonical textbook cases (aligned with 20.2电生磁 PDF p.20):
 *   Case 1: Winding A + left-in  -> front current DOWN  -> Left S, Right N (+X)
 *   Case 2: Winding B + left-in  -> front current UP    -> Left N, Right S (-X)
 *   Case 3: Winding A + right-in -> front current UP    -> Left N, Right S (-X)
 *   Case 4: Winding B + right-in -> front current DOWN  -> Left S, Right N (+X)
 *
 * Magnetic poles are NEVER hardcoded: they are computed directly from the 3D wire
 * geometry via magnetic dipole moment m = (1/2) * integral(r x I dl) and Biot-Savart B(r).
 */

export type WindingType = 'A' | 'B';
export type CurrentDirection = 'left-to-right' | 'right-to-left';
export type SolenoidCaseId = 1 | 2 | 3 | 4;
export type HandGripMode = 'default' | 'alternate';
export type CoreMode = 'hollow' | 'iron' | 'iron-xray';

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface SolenoidSpec {
  readonly frontStrands: number;
  readonly totalTurns: number;
  readonly coreRadius: number;
  readonly ironCoreRadius: number;
  readonly wireRadius: number;
  readonly coilRadius: number;
  readonly pitch: number;
  readonly coilHalfLength: number;
  readonly coreHalfLength: number;
  readonly ironCoreHalfLength: number;
  readonly leadBottomY: number;
  readonly ironCoreFieldMultiplier: number;
}

/**
 * Single-source solenoid dimensions shared with Blender GLB (`solenoid-ampere.source.json`).
 * 7 front-facing strands (6.5 full helical turns), pitch ≈ 2.09 × wireDiameter (~1 wire-width gap)
 * so the solenoid looks authentic while remaining visually transparent when hollow or X-rayed.
 */
export const SOLENOID_SPEC: Readonly<SolenoidSpec> = {
  frontStrands: 7,
  totalTurns: 6.5,
  coreRadius: 0.42,
  ironCoreRadius: 0.368,
  wireRadius: 0.066,
  coilRadius: 0.502, // coreRadius + wireRadius + 0.016 positive clearance
  pitch: 0.285,
  coilHalfLength: 0.92625, // (6.5 * 0.285) / 2
  coreHalfLength: 1.34,
  ironCoreHalfLength: 1.39, // Matches Blender IronCore_Assembly (CORE_HALF_LEN + 0.05)
  leadBottomY: -0.98,
  ironCoreFieldMultiplier: 2.6,
};

export interface SolenoidCaseConfig {
  id: SolenoidCaseId;
  winding: WindingType;
  currentDir: CurrentDirection;
  label: string;
}

export const SOLENOID_CASES: Readonly<Record<SolenoidCaseId, SolenoidCaseConfig>> = {
  1: { id: 1, winding: 'A', currentDir: 'left-to-right', label: '情况 1（绕法 A · 左正右负）' },
  2: { id: 2, winding: 'B', currentDir: 'left-to-right', label: '情况 2（绕法 B · 左正右负）' },
  3: { id: 3, winding: 'A', currentDir: 'right-to-left', label: '情况 3（绕法 A · 左负右正）' },
  4: { id: 4, winding: 'B', currentDir: 'right-to-left', label: '情况 4（绕法 B · 左负右正）' },
};

export function caseIdFromParams(winding: WindingType, currentDir: CurrentDirection): SolenoidCaseId {
  if (winding === 'A') return currentDir === 'left-to-right' ? 1 : 3;
  return currentDir === 'left-to-right' ? 2 : 4;
}

export interface SolenoidPhysicsState {
  caseId: SolenoidCaseId;
  winding: WindingType;
  currentDir: CurrentDirection;
  /** Magnetic dipole moment vector computed from 3D wire geometry: m = 1/2 * sum(r x I dl) */
  magneticMoment: Vec3;
  /** +1 if N pole is on the right (+X), -1 if N pole is on the left (-X) */
  northSignX: 1 | -1;
  leftPole: 'N' | 'S';
  rightPole: 'N' | 'S';
  /** Direction of conventional current on the viewer-facing (+Z) front strands */
  frontCurrentDirection: 'up' | 'down';
  /** Polarity of left and right lead terminals */
  leftTerminal: '+' | '-';
  rightTerminal: '+' | '-';
}

export interface RightHandPose {
  /** Which end the thumb points toward (+1 = right/+X, -1 = left/-X) */
  thumbSignX: 1 | -1;
  /** Natural entry side of the wrist/arm in world Y */
  armSide: 'below' | 'above';
  /** Whether the viewer sees the fingertips/front fingers or the back of the palm */
  viewerSees: 'fingertips' | 'palm-back';
  /**
   * Axial rotation angle (radians) around the solenoid X axis relative to canonical
   * right-hand GLB pose (canonical = thumb +X, palm on -Z, wrist entering from -Y/below,
   * fingertips curving DOWN on +Z front).
   */
  axialRollRad: number;
  /** Yaw around Y axis (0 for thumb +X, PI for thumb -X) */
  yawYRad: number;
}

export interface WirePointSample {
  position: Vec3;
  tangent: Vec3;
  /** Helical phase angle in radians (undefined on vertical leads / free taut tail) */
  theta?: number;
  segment: 'left-lead' | 'helix' | 'right-lead' | 'free-tail';
}

export interface WindingAnimationFrame {
  winding: WindingType;
  progress01: number;
  completedTurns: number;
  /** Ordered C1-continuous polyline from fixed left lead through wound helix to taut hand tip */
  points: WirePointSample[];
  /** Position where the guiding hand pinches the wire free end */
  handTipPosition: Vec3;
  /** Unit tangent along the taut free segment at the pinch point */
  handTipTangent: Vec3;
  /** Outward radial normal at the current release point on the cylinder */
  releaseNormal: Vec3;
  /** True once full winding is finished */
  finished: boolean;
}

export interface SolenoidFieldLineSample {
  position: Vec3;
  direction: Vec3;
  magnitude: number;
  strength01: number;
  insideCore: boolean;
}

export interface SolenoidFieldLineCurve {
  id: string;
  points: SolenoidFieldLineSample[];
  closed: boolean;
  /** True for outer enhancement curves that become prominent when iron core is inserted */
  ironEnhancedOnly: boolean;
}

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

function vecSub(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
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

/**
 * Evaluate exact 3D point and unit tangent on the solenoid helix for angle theta in [0, thetaMax].
 *   Winding A: z = -R * cos(theta), y = R * sin(theta) -> enters BACK going UP, crosses TOP to FRONT going DOWN.
 *   Winding B: z = +R * cos(theta), y = R * sin(theta) -> enters FRONT going UP, crosses TOP to BACK going DOWN.
 */
export function evaluateHelixPoint(
  winding: WindingType,
  theta: number,
  spec: SolenoidSpec = SOLENOID_SPEC,
): { position: Vec3; tangent: Vec3; normal: Vec3 } {
  const zSign = winding === 'A' ? -1 : 1;
  const thetaMax = spec.totalTurns * Math.PI * 2; // 13 * PI for 6.5 turns
  const frac = theta / thetaMax;
  const x = -spec.coilHalfLength + frac * (spec.coilHalfLength * 2);
  const y = spec.coilRadius * Math.sin(theta);
  const z = zSign * spec.coilRadius * Math.cos(theta);

  const dxDtheta = (spec.coilHalfLength * 2) / thetaMax;
  const dyDtheta = spec.coilRadius * Math.cos(theta);
  const dzDtheta = -zSign * spec.coilRadius * Math.sin(theta);

  const tangent = vecNormalize({ x: dxDtheta, y: dyDtheta, z: dzDtheta });
  const normal = vecNormalize({ x: 0, y, z });
  return { position: { x, y, z }, tangent, normal };
}

/**
 * Sample the complete finished solenoid wire (left vertical lead + 6.5 helical turns + right vertical lead).
 * Ordered from left lead bottom to right lead bottom.
 */
export function sampleCompleteWire(
  winding: WindingType,
  samplesPerTurn = 32,
  spec: SolenoidSpec = SOLENOID_SPEC,
): WirePointSample[] {
  const thetaMax = spec.totalTurns * Math.PI * 2;
  const zSign = winding === 'A' ? -1 : 1;
  const pts: WirePointSample[] = [];

  // Left vertical lead: rises from leadBottomY to y = 0 at x = -coilHalfLength, z = zSign * R
  const leftLeadSegs = 10;
  for (let i = 0; i < leftLeadSegs; i++) {
    const t = i / leftLeadSegs;
    const y = spec.leadBottomY + t * (0 - spec.leadBottomY);
    pts.push({
      position: { x: -spec.coilHalfLength, y, z: zSign * spec.coilRadius },
      tangent: { x: 0, y: 1, z: 0 },
      segment: 'left-lead',
    });
  }

  // Helical winding
  const helixSteps = Math.max(24, Math.round(spec.totalTurns * samplesPerTurn));
  for (let i = 0; i <= helixSteps; i++) {
    const theta = (i / helixSteps) * thetaMax;
    const h = evaluateHelixPoint(winding, theta, spec);
    pts.push({
      position: h.position,
      tangent: h.tangent,
      theta,
      segment: 'helix',
    });
  }

  // Right vertical lead: descends from y = 0 to leadBottomY at x = +coilHalfLength, z = -zSign * R
  const rightLeadSegs = 10;
  for (let i = 1; i <= rightLeadSegs; i++) {
    const t = i / rightLeadSegs;
    const y = 0 + t * (spec.leadBottomY - 0);
    pts.push({
      position: { x: spec.coilHalfLength, y, z: -zSign * spec.coilRadius },
      tangent: { x: 0, y: -1, z: 0 },
      segment: 'right-lead',
    });
  }

  return pts;
}

/**
 * Sample the continuous wire during manual/stepped winding animation for progress01 in [0, 1].
 *
 * Geometry guarantee: the taut free wire leaves the cylinder along the exact helix tangent
 * vector T(thetaCur), so radial distance r(s) = sqrt(R^2 + (s * T_perp)^2) >= R > coreRadius
 * for all s >= 0 (mathematically impossible to penetrate the cylindrical bobbin).
 */
export function sampleWindingAnimationFrame(
  winding: WindingType,
  rawProgress01: number,
  samplesPerTurn = 28,
  spec: SolenoidSpec = SOLENOID_SPEC,
): WindingAnimationFrame {
  const progress01 = Math.max(0, Math.min(1, rawProgress01));
  const thetaMax = spec.totalTurns * Math.PI * 2;
  const zSign = winding === 'A' ? -1 : 1;
  const thetaCur = progress01 * thetaMax;
  const finished = progress01 >= 0.999;

  if (finished) {
    const complete = sampleCompleteWire(winding, samplesPerTurn, spec);
    const last = complete[complete.length - 1]!;
    return {
      winding,
      progress01: 1,
      completedTurns: spec.totalTurns,
      points: complete,
      handTipPosition: last.position,
      handTipTangent: { x: 0, y: -1, z: 0 },
      releaseNormal: { x: 0, y: 0, z: -zSign },
      finished: true,
    };
  }

  const pts: WirePointSample[] = [];

  // Fixed left lead
  const leftLeadSegs = 8;
  for (let i = 0; i < leftLeadSegs; i++) {
    const t = i / leftLeadSegs;
    pts.push({
      position: {
        x: -spec.coilHalfLength,
        y: spec.leadBottomY + t * (0 - spec.leadBottomY),
        z: zSign * spec.coilRadius,
      },
      tangent: { x: 0, y: 1, z: 0 },
      segment: 'left-lead',
    });
  }

  // Wound helical portion [0, thetaCur] (avoid duplicate vertex at thetaCur == 0 so CatmullRom never pinches!)
  if (thetaCur > 1e-4) {
    const woundSteps = Math.max(1, Math.ceil((thetaCur / (Math.PI * 2)) * samplesPerTurn));
    for (let i = 0; i <= woundSteps; i++) {
      const theta = (i / woundSteps) * thetaCur;
      const h = evaluateHelixPoint(winding, theta, spec);
      pts.push({
        position: h.position,
        tangent: h.tangent,
        theta,
        segment: 'helix',
      });
    }
  } else {
    const h0 = evaluateHelixPoint(winding, 0, spec);
    pts.push({
      position: h0.position,
      tangent: { x: 0, y: 1, z: 0 },
      theta: 0,
      segment: 'helix',
    });
  }

  // Release point & tangent-aligned taut free segment held by guiding hand
  const release = evaluateHelixPoint(winding, thetaCur, spec);
  // At progress=0, extend straight up along +Y (collinear with left lead) so wire has zero kink/twist
  const releaseTangent =
    progress01 < 0.002 ? { x: 0, y: 1, z: 0 } : release.tangent;

  // Remaining lead length tapers smoothly from 1.25 down to |leadBottomY| = 0.98 at finish
  const freeLen = 1.22 * (1 - progress01) + Math.abs(spec.leadBottomY) * progress01;
  const tailSegs = 8;
  for (let i = 1; i <= tailSegs; i++) {
    const s = (i / tailSegs) * freeLen;
    pts.push({
      position: vecAdd(release.position, vecScale(releaseTangent, s)),
      tangent: releaseTangent,
      segment: 'free-tail',
    });
  }

  const handTipPosition = pts[pts.length - 1]!.position;

  return {
    winding,
    progress01,
    completedTurns: thetaCur / (Math.PI * 2),
    points: pts,
    handTipPosition,
    handTipTangent: releaseTangent,
    releaseNormal: release.normal,
    finished: false,
  };
}

/**
 * Compute solenoid axial magnetic moment, N/S poles, and front-strand current direction directly
 * from the 3D helical wire geometry using the origin-invariant axial signed-area integral:
 *   m_x = (1/2) * sum(((r_mid - r_axis) x (I * dl)) . x_hat)
 * where r_axis = (r_mid.x, 0, 0) lies on the solenoid symmetry axis.
 * Because (r_mid - r_axis) is purely radial in the Y-Z plane, the axial component m_x
 * equals sum_turns (I * signed_turn_area) and is strictly invariant under any 3D origin shift.
 */
export function computeSolenoidPhysicsState(
  winding: WindingType,
  currentDir: CurrentDirection,
  spec: SolenoidSpec = SOLENOID_SPEC,
): SolenoidPhysicsState {
  const dirSign = currentDir === 'left-to-right' ? 1 : -1;
  const wire = sampleCompleteWire(winding, 32, spec);

  // Integrate origin-invariant axial magnetic moment over the helical turns
  // by closing the return path along the symmetry axis (equivalent to r_rel = r_mid - r_axis).
  const helixPts = wire.filter((p) => p.segment === 'helix');
  let mx = 0;
  let my = 0;
  let mz = 0;
  for (let i = 0; i < helixPts.length - 1; i++) {
    const p0 = helixPts[i]!.position;
    const p1 = helixPts[i + 1]!.position;
    const rMid = vecScale(vecAdd(p0, p1), 0.5);
    const rRel: Vec3 = { x: 0, y: rMid.y, z: rMid.z };
    const dl = vecScale(vecSub(p1, p0), dirSign);
    const c = vecCross(rRel, dl);
    mx += 0.5 * c.x;
    my += 0.5 * c.y;
    mz += 0.5 * c.z;
  }

  const northSignX: 1 | -1 = mx >= 0 ? 1 : -1;
  const leftPole: 'N' | 'S' = northSignX === -1 ? 'N' : 'S';
  const rightPole: 'N' | 'S' = northSignX === 1 ? 'N' : 'S';

  // Sample actual tangent of a central front-facing (+Z) wire point to verify front current direction
  let frontDySum = 0;
  for (const pt of helixPts) {
    if (pt.position.z > spec.coilRadius * 0.85) {
      frontDySum += pt.tangent.y * dirSign;
    }
  }
  const frontCurrentDirection: 'up' | 'down' = frontDySum >= 0 ? 'up' : 'down';

  return {
    caseId: caseIdFromParams(winding, currentDir),
    winding,
    currentDir,
    magneticMoment: { x: mx, y: my, z: mz },
    northSignX,
    leftPole,
    rightPole,
    frontCurrentDirection,
    leftTerminal: currentDir === 'left-to-right' ? '+' : '-',
    rightTerminal: currentDir === 'left-to-right' ? '-' : '+',
  };
}

/**
 * Compute the anatomically valid 3D pose of the REAL right hand (never mirrored).
 *
 * Canonical Blender GLB right hand:
 *   - Thumb extends along +X
 *   - Palm rests on -Z (back of solenoid), wrist enters from -Y (below)
 *   - Four fingers wrap over +Y (top) and curl DOWN (-Y) across the +Z front face
 *   -> matches northSignX = +1 (Right = N, front current DOWN), default fingertip-front view!
 *
 * When northSignX = -1 (Left = N, front current UP):
 *   - Rotate the SAME right hand by PI around Z (or PI around Y + PI around X):
 *     Specifically: yawY = PI maps (+X -> -X, +Y -> +Y, +Z -> -Z), then axialRoll = PI
 *     maps (-X -> -X, +Y -> -Y, -Z -> +Z)!
 *     Check:
 *       thumb (+X) -> (-X) [LEFT = N] ✓
 *       palm (-Z) -> (+Z -> -Z) [palm still on BACK -Z] ✓
 *       wrist (-Y) -> (+Y) [arm enters from ABOVE!] ✓
 *       front fingers (-Y on +Z) -> (+Y on +Z) [fingertips curl UP on FRONT!] ✓
 *
 * Switching gripMode to 'alternate' adds PI to axialRollRad (180 deg around solenoid X axis),
 * smoothly flipping between 'below' and 'above' while keeping thumb aligned with N and
 * all four fingers aligned with the coil current!
 */
export function computeRightHandPose(
  northSignX: 1 | -1,
  gripMode: HandGripMode = 'default',
): RightHandPose {
  const isAlternate = gripMode === 'alternate';
  if (northSignX === 1) {
    // Thumb RIGHT (+X): default = arm from below (fingertips front), alternate = arm from above (palm back)
    return {
      thumbSignX: 1,
      armSide: isAlternate ? 'above' : 'below',
      viewerSees: isAlternate ? 'palm-back' : 'fingertips',
      yawYRad: 0,
      axialRollRad: isAlternate ? Math.PI : 0,
    };
  }
  // Thumb LEFT (-X): default = arm from above (fingertips front), alternate = arm from below (palm back)
  return {
    thumbSignX: -1,
    armSide: isAlternate ? 'below' : 'above',
    viewerSees: isAlternate ? 'palm-back' : 'fingertips',
    yawYRad: Math.PI,
    axialRollRad: isAlternate ? 0 : Math.PI,
  };
}

/**
 * Verify in 3D that a point on the canonical right-hand four-finger curl aligns with the
 * solenoid's actual front-face current direction after applying (yawYRad, axialRollRad).
 * Returns the dot product with the expected front-face current unit vector (+1 = exact match).
 */
export function verifyRightHandFingerAlignment(
  physics: SolenoidPhysicsState,
  gripMode: HandGripMode,
): number {
  const pose = computeRightHandPose(physics.northSignX, gripMode);
  // In canonical pose, at any point around the X axis, right-hand finger curl follows
  // the right-hand rule around +X: tangent = (0, -z, y) / R.
  // Applying yawYRad around Y maps X -> cos(yaw)*X, so the curl axis is (cos(yaw), 0, 0).
  // Axial roll around X preserves the curl sense around X!
  const curlAxisX = Math.cos(pose.yawYRad); // +1 or -1
  // At front face (0, 0, +1), curl tangent = curlAxis x r = (curlAxisX, 0, 0) x (0, 0, 1) = (0, -curlAxisX, 0)
  const fingerFrontY = -curlAxisX;
  const expectedFrontY = physics.frontCurrentDirection === 'up' ? 1 : -1;
  return fingerFrontY * expectedFrontY;
}

function accumulateCoaxialRingsField(
  pos: Vec3,
  halfLength: number,
  radius: number,
  nRings: number,
  nSegs: number,
  surfaceCurrentWeight: number,
  loopSense: number,
  eps2: number,
): Vec3 {
  let bx = 0;
  let by = 0;
  let bz = 0;
  const dAlpha = (Math.PI * 2) / nSegs;
  // Each ring carries surfaceCurrentWeight * (2 * halfLength / nRings) so coil and iron core
  // share consistent axial current-density scaling regardless of ring count.
  const ringWeight = surfaceCurrentWeight * ((halfLength * 2) / nRings);

  for (let ri = 0; ri < nRings; ri++) {
    const frac = (ri + 0.5) / nRings;
    const rx = -halfLength + frac * (halfLength * 2);
    const dx = pos.x - rx;

    for (let si = 0; si < nSegs; si++) {
      const a = (si + 0.5) * dAlpha;
      const sinA = Math.sin(a);
      const cosA = Math.cos(a);
      const ry = radius * sinA;
      const rz = radius * cosA;

      const dy = pos.y - ry;
      const dz = pos.z - rz;
      const r2 = dx * dx + dy * dy + dz * dz + eps2;
      const invR3 = 1 / (r2 * Math.sqrt(r2));

      // dl = (0, R*cosA, -R*sinA) * dAlpha * loopSense
      const dly = radius * cosA * dAlpha * loopSense;
      const dlz = -radius * sinA * dAlpha * loopSense;

      // dl x r = (dly*dz - dlz*dy, dlz*dx, -dly*dx)
      bx += (dly * dz - dlz * dy) * invR3;
      by += dlz * dx * invR3;
      bz += -dly * dx * invR3;
    }
  }

  return { x: bx * ringWeight, y: by * ringWeight, z: bz * ringWeight };
}

/**
 * Evaluate divergence-free 3D Biot-Savart magnetic field B(r) of the solenoid using
 * axisymmetric coaxial equivalent current rings (ignoring finite-pitch ripple and the
 * weak azimuthal field B_phi from axial drift).
 *
 * `currentScale` is the drive-current scale and enters LINEARLY (Biot-Savart is linear in I),
 * with or without the iron core: the first-order bound magnetization current is proportional
 * to the same coil current, so doubling I doubles B everywhere. It must never be overloaded
 * with the iron enhancement factor, which comes only from `spec.ironCoreFieldMultiplier`.
 *
 * When `withIronCore` is true, superimposes a coaxial bound magnetization surface current
 * spanning the full soft-iron core length [-ironCoreHalfLength, +ironCoreHalfLength] at radius
 * `ironCoreRadius`, modeling flux concentration through the protruding iron ends while
 * strictly preserving div(B) = 0 and pole polarity.
 */
export function evaluateSolenoidMagneticField(
  pos: Vec3,
  northSignX: 1 | -1,
  currentScale = 1.0,
  spec: SolenoidSpec = SOLENOID_SPEC,
  withIronCore = false,
): Vec3 {
  // Current loop sense: for northSignX = +1, dl circulates around +X by right-hand rule:
  // ring point (x0, R*sin(a), R*cos(a)), tangent d/da = (0, R*cos(a), -R*sin(a)) -> check:
  // at a=0 (0,0,R), dl=(0, +R, 0) -> r x dl = (0,0,R)x(0,R,0) = (-R^2,0,0) = -X.
  // So multiply dl by (-northSignX) to get B_inside along +northSignX!
  const loopSense = -northSignX;
  const eps2 = 0.016; // softening radius squared to avoid wire-core singularity
  const baseNorm = 0.54; // keeps output magnitude comparable to previous dimensionless scale

  const bCoil = accumulateCoaxialRingsField(
    pos,
    spec.coilHalfLength,
    spec.coilRadius,
    22,
    20,
    1.0,
    loopSense,
    eps2,
  );
  if (!withIronCore) {
    return vecScale(bCoil, baseNorm * currentScale);
  }

  // Soft-iron core: coil current (weight 1.0) + magnetized bound surface current along full iron core
  const ironBoundWeight = Math.max(0, spec.ironCoreFieldMultiplier - 1.0);
  const bIron = accumulateCoaxialRingsField(
    pos,
    spec.ironCoreHalfLength,
    spec.ironCoreRadius,
    28,
    20,
    ironBoundWeight,
    loopSense,
    eps2,
  );
  return vecScale(vecAdd(bCoil, bIron), baseNorm * currentScale);
}

/**
 * Trace strictly symmetric, divergence-free closed 3D magnetic field lines of the solenoid
 * via Biot-Savart + RK4 integration in the meridian plane (z = 0), then revolve symmetrically
 * around the solenoid X axis.
 *
 * Guarantees:
 *   - 100% left-right mirror symmetry (x <-> -x) and rotational symmetry around X
 *   - Every non-axial loop is strictly closed (inside S -> N, outside N -> S)
 *   - Arc-length-proportional resampling so flowing pulses & arrowheads advance evenly while
 *     the high-curvature pole-face region keeps a fine tangent fidelity
 */
export function generateSolenoidFieldLines(
  northSignX: 1 | -1,
  currentScale = 1.0,
  spec: SolenoidSpec = SOLENOID_SPEC,
  withIronCore = false,
): SolenoidFieldLineCurve[] {
  const curves: SolenoidFieldLineCurve[] = [];
  const stepSize = 0.045;
  const maxHalfSteps = 1100;

  const evalUnitB = (p: Vec3) => {
    const b = evaluateSolenoidMagneticField(p, northSignX, currentScale, spec, withIronCore);
    const mag = vecLen(b);
    return { dir: mag > 1e-10 ? vecScale(b, 1 / mag) : { x: northSignX, y: 0, z: 0 }, mag };
  };

  // Trace one closed meridian loop in the XY plane (z = 0) passing through (0, rSeed, 0)
  // by integrating forward (+B) to the outer equatorial symmetry plane (x = 0), resampling
  // uniformly by arc length, and mirroring across x = 0 for exact machine-precision symmetry.
  const traceMeridianLoop = (rSeed: number): Vec3[] | null => {
    const pts: Vec3[] = [{ x: 0, y: rSeed, z: 0 }];
    let cur: Vec3 = { x: 0, y: rSeed, z: 0 };
    let leftBore = false;
    let closedAtEquator = false;

    for (let step = 0; step < maxHalfSteps; step++) {
      const k1 = evalUnitB(cur).dir;
      const k2 = evalUnitB(vecAdd(cur, vecScale(k1, stepSize * 0.5))).dir;
      const k3 = evalUnitB(vecAdd(cur, vecScale(k2, stepSize * 0.5))).dir;
      const k4 = evalUnitB(vecAdd(cur, vecScale(k3, stepSize))).dir;
      const avg = vecNormalize({
        x: (k1.x + 2 * k2.x + 2 * k3.x + k4.x) / 6,
        y: (k1.y + 2 * k2.y + 2 * k3.y + k4.y) / 6,
        z: (k1.z + 2 * k2.z + 2 * k3.z + k4.z) / 6,
      });
      const next: Vec3 = {
        x: cur.x + avg.x * stepSize,
        y: cur.y + avg.y * stepSize,
        z: 0,
      };

      if (next.y > spec.coilRadius * 1.15) {
        leftBore = true;
      }
      // Detect exact crossing of the outer equatorial symmetry plane (x = 0)
      if (leftBore && step > 10 && cur.x * next.x <= 0 && next.y > spec.coilRadius) {
        const t = Math.abs(cur.x) / Math.max(1e-9, Math.abs(cur.x) + Math.abs(next.x));
        pts.push({ x: 0, y: cur.y + (next.y - cur.y) * t, z: 0 });
        closedAtEquator = true;
        break;
      }
      if (Math.hypot(next.x, next.y) > 12.0) {
        break;
      }
      pts.push(next);
      cur = next;
    }

    if (pts.length < 8 || !closedAtEquator) return null;

    const cum: number[] = [0];
    let total = 0;
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1]!;
      const b = pts[i]!;
      total += Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
      cum.push(total);
    }
    if (total < 1e-8) return null;
    // Resample half-loop (including both endpoints on x = 0) into evenly-spaced points whose
    // count grows with arc length (~0.025 spacing near the pole faces, capped so far-reaching
    // outer arcs stay cheap). A fixed 43-point budget bent the polyline up to ~10-15 deg away
    // from B where the line curls around the coil end.
    const halfSamples = Math.max(48, Math.min(240, Math.ceil(total / 0.025)));
    const halfUniform: Vec3[] = [];
    let seg = 0;
    for (let k = 0; k < halfSamples; k++) {
      const dist = (total * k) / (halfSamples - 1);
      while (seg < cum.length - 2 && cum[seg + 1]! < dist) seg++;
      const d0 = cum[seg]!;
      const d1 = cum[seg + 1]!;
      const f = d1 > d0 ? (dist - d0) / (d1 - d0) : 0;
      const p0 = pts[seg]!;
      const p1 = pts[seg + 1]!;
      halfUniform.push({
        x: p0.x + (p1.x - p0.x) * f,
        y: p0.y + (p1.y - p0.y) * f,
        z: 0,
      });
    }

    // Ordered continuously along +B:
    //   interior (0, rSeed) -> N pole -> outer (0, R_outer) -> S pole -> back to (0, rSeed)
    const fullLoop: Vec3[] = [...halfUniform];
    for (let i = halfUniform.length - 2; i >= 1; i--) {
      const p = halfUniform[i]!;
      fullLoop.push({ x: -p.x, y: p.y, z: 0 });
    }
    return fullLoop;
  };

  // Classroom-framed radial seeds chosen so inner loops stay well inside the 16:9 viewport
  // while filling the bore cleanly (not strictly equal-flux, as r -> 0 loops extend far off-screen);
  // when the iron core is inserted, seeds concentrate inside ironCoreRadius (< 0.368) so field lines
  // visibly channel through the iron core to its protruding ends.
  const shells: Array<{ rSeed: number; azimuths: number[]; ironOnly: boolean }> = withIronCore
    ? [
        { rSeed: 0.20, azimuths: [0, Math.PI / 2, Math.PI, (3 * Math.PI) / 2], ironOnly: false },
        { rSeed: 0.25, azimuths: [0, Math.PI / 2, Math.PI, (3 * Math.PI) / 2], ironOnly: false },
        { rSeed: 0.29, azimuths: [0, Math.PI / 2, Math.PI, (3 * Math.PI) / 2], ironOnly: false },
        { rSeed: 0.33, azimuths: [0, Math.PI / 2, Math.PI, (3 * Math.PI) / 2], ironOnly: false },
        {
          rSeed: 0.22,
          azimuths: [Math.PI / 4, (3 * Math.PI) / 4, (5 * Math.PI) / 4, (7 * Math.PI) / 4],
          ironOnly: true,
        },
        {
          rSeed: 0.27,
          azimuths: [Math.PI / 4, (3 * Math.PI) / 4, (5 * Math.PI) / 4, (7 * Math.PI) / 4],
          ironOnly: true,
        },
      ]
    : [
        { rSeed: 0.22, azimuths: [0, Math.PI / 2, Math.PI, (3 * Math.PI) / 2], ironOnly: false },
        { rSeed: 0.28, azimuths: [0, Math.PI / 2, Math.PI, (3 * Math.PI) / 2], ironOnly: false },
        { rSeed: 0.34, azimuths: [0, Math.PI / 2, Math.PI, (3 * Math.PI) / 2], ironOnly: false },
        { rSeed: 0.39, azimuths: [0, Math.PI / 2, Math.PI, (3 * Math.PI) / 2], ironOnly: false },
        {
          rSeed: 0.25,
          azimuths: [Math.PI / 4, (3 * Math.PI) / 4, (5 * Math.PI) / 4, (7 * Math.PI) / 4],
          ironOnly: true,
        },
        {
          rSeed: 0.31,
          azimuths: [Math.PI / 4, (3 * Math.PI) / 4, (5 * Math.PI) / 4, (7 * Math.PI) / 4],
          ironOnly: true,
        },
      ];

  // Central axial field line along the solenoid symmetry axis (r = 0, strictly S -> N)
  const axialPts: SolenoidFieldLineSample[] = [];
  const axialHalf = withIronCore ? 2.75 : 2.45;
  const axialSteps = 48;
  const activeCoreHalfLength = withIronCore ? spec.ironCoreHalfLength : spec.coreHalfLength;
  for (let i = 0; i <= axialSteps; i++) {
    const frac = i / axialSteps;
    const x = northSignX * (-axialHalf + frac * axialHalf * 2);
    const pos: Vec3 = { x, y: 0, z: 0 };
    const { dir, mag } = evalUnitB(pos);
    axialPts.push({
      position: pos,
      direction: dir,
      magnitude: mag,
      strength01: Math.max(0.28, Math.min(1, Math.log1p(mag * 1.6) / 2.6)),
      insideCore: Math.abs(x) <= activeCoreHalfLength,
    });
  }
  curves.push({
    id: 'solenoid-line-axis',
    points: axialPts,
    closed: false,
    ironEnhancedOnly: false,
  });

  let idx = 0;
  for (const shell of shells) {
    const baseLoop = traceMeridianLoop(shell.rSeed);
    if (!baseLoop) continue;

    // Axisymmetry: solve B once per meridian-plane point and rotate it analytically for every
    // azimuth copy. Re-integrating the ring sum at each rotated point cost 4x more and, because
    // the discrete 20-segment ring is only symmetric under 18 deg steps, leaked a ~1% ripple
    // into the 45 deg copies; the rotated meridian solution is exactly axisymmetric.
    const baseSamples = baseLoop.map((bp) => {
      const { dir, mag } = evalUnitB(bp);
      return { bp, dir, mag };
    });

    for (const phi of shell.azimuths) {
      idx += 1;
      const cosP = Math.cos(phi);
      const sinP = Math.sin(phi);
      const samples: SolenoidFieldLineSample[] = [];
      for (const { bp, dir, mag } of baseSamples) {
        const pos: Vec3 = {
          x: bp.x,
          y: bp.y * cosP,
          z: bp.y * sinP,
        };
        // Meridian-plane B has bz = 0 by symmetry; rotating around X carries its y-component into (y, z).
        const rotatedDir: Vec3 = { x: dir.x, y: dir.y * cosP, z: dir.y * sinP };
        const insideCore =
          Math.abs(pos.x) <= activeCoreHalfLength &&
          Math.hypot(pos.y, pos.z) <= spec.coilRadius * 1.04;
        const strength01 = Math.max(0.22, Math.min(1, Math.log1p(mag * 1.6) / 2.6));
        samples.push({ position: pos, direction: rotatedDir, magnitude: mag, strength01, insideCore });
      }
      curves.push({
        id: `solenoid-line-${idx}`,
        points: samples,
        closed: true,
        ironEnhancedOnly: shell.ironOnly,
      });
    }
  }

  return curves;
}
