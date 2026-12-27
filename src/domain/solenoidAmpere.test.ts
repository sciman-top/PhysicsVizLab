import { describe, expect, it } from 'vitest';
import {
  SOLENOID_SPEC,
  caseIdFromParams,
  computeRightHandPose,
  computeSolenoidPhysicsState,
  evaluateSolenoidMagneticField,
  generateSolenoidFieldLines,
  sampleCompleteWire,
  sampleWindingAnimationFrame,
  verifyRightHandFingerAlignment,
  type CurrentDirection,
  type WindingType,
} from './solenoidAmpere';

describe('solenoidAmpere pure physics & geometry kernel', () => {
  it('computes exact N/S poles and front current direction for all 4 textbook cases from 3D geometry', () => {
    const c1 = computeSolenoidPhysicsState('A', 'left-to-right');
    const c2 = computeSolenoidPhysicsState('B', 'left-to-right');
    const c3 = computeSolenoidPhysicsState('A', 'right-to-left');
    const c4 = computeSolenoidPhysicsState('B', 'right-to-left');

    // Case 1 (top-left of PDF p.20): Winding A + left-in -> front DOWN -> Left S, Right N
    expect(c1.caseId).toBe(1);
    expect(c1.frontCurrentDirection).toBe('down');
    expect(c1.leftPole).toBe('S');
    expect(c1.rightPole).toBe('N');
    expect(c1.northSignX).toBe(1);

    // Case 2 (top-right): Winding B + left-in -> front UP -> Left N, Right S
    expect(c2.caseId).toBe(2);
    expect(c2.frontCurrentDirection).toBe('up');
    expect(c2.leftPole).toBe('N');
    expect(c2.rightPole).toBe('S');
    expect(c2.northSignX).toBe(-1);

    // Case 3 (bottom-left): Winding A + right-in -> front UP -> Left N, Right S
    expect(c3.caseId).toBe(3);
    expect(c3.frontCurrentDirection).toBe('up');
    expect(c3.leftPole).toBe('N');
    expect(c3.rightPole).toBe('S');
    expect(c3.northSignX).toBe(-1);

    // Case 4 (bottom-right): Winding B + right-in -> front DOWN -> Left S, Right N
    expect(c4.caseId).toBe(4);
    expect(c4.frontCurrentDirection).toBe('down');
    expect(c4.leftPole).toBe('S');
    expect(c4.rightPole).toBe('N');
    expect(c4.northSignX).toBe(1);

    // Symmetry invariants
    expect(c1.northSignX).toBe(-c2.northSignX); // changing winding flips poles
    expect(c1.northSignX).toBe(-c3.northSignX); // flipping current flips poles
    expect(c1.northSignX).toBe(c4.northSignX);  // flipping both restores poles
    expect(c2.northSignX).toBe(c3.northSignX);

    // Closed-loop / axis-referenced axial magnetic dipole moment equals N * pi * R^2
    const expectedMag = SOLENOID_SPEC.totalTurns * Math.PI * SOLENOID_SPEC.coilRadius ** 2;
    expect(Math.abs(c1.magneticMoment.x)).toBeCloseTo(expectedMag, 1);
    expect(c1.magneticMoment.x).toBeCloseTo(-c2.magneticMoment.x, 4);
  });

  it('produces genuinely distinct 3D helical geometries for Winding A and Winding B', () => {
    const wireA = sampleCompleteWire('A', 24);
    const wireB = sampleCompleteWire('B', 24);
    expect(wireA.length).toBe(wireB.length);

    // First helical point (theta = 0): A starts on BACK (-Z), B starts on FRONT (+Z)
    const firstHelixA = wireA.find((p) => p.segment === 'helix')!;
    const firstHelixB = wireB.find((p) => p.segment === 'helix')!;
    expect(firstHelixA.position.z).toBeCloseTo(-SOLENOID_SPEC.coilRadius, 4);
    expect(firstHelixB.position.z).toBeCloseTo(+SOLENOID_SPEC.coilRadius, 4);

    // Every helical point has strict positive clearance outside the cylindrical core
    for (const pt of [...wireA, ...wireB]) {
      if (pt.segment === 'helix') {
        const radialDist = Math.hypot(pt.position.y, pt.position.z);
        expect(radialDist - SOLENOID_SPEC.wireRadius).toBeGreaterThan(SOLENOID_SPEC.coreRadius);
      }
    }
  });

  it('guarantees continuous non-penetrating wire path across the entire winding animation [0..1]', () => {
    const windings: WindingType[] = ['A', 'B'];
    for (const w of windings) {
      for (const p of [0, 0.05, 0.15, 0.37, 0.62, 0.88, 1.0]) {
        const frame = sampleWindingAnimationFrame(w, p, 24);
        expect(frame.points.length).toBeGreaterThan(10);

        // No point on the helix or taut free tail may penetrate the cylindrical core
        for (const pt of frame.points) {
          if (pt.segment === 'helix' || pt.segment === 'free-tail') {
            const r = Math.hypot(pt.position.y, pt.position.z);
            expect(r).toBeGreaterThanOrEqual(SOLENOID_SPEC.coilRadius - 1e-4);
          }
        }
      }
    }
  });

  it('aligns real right-hand fingers with coil current in all 4 cases and both grip modes (below/above)', () => {
    const combos: Array<[WindingType, CurrentDirection]> = [
      ['A', 'left-to-right'],
      ['B', 'left-to-right'],
      ['A', 'right-to-left'],
      ['B', 'right-to-left'],
    ];

    for (const [w, dir] of combos) {
      const phys = computeSolenoidPhysicsState(w, dir);
      expect(verifyRightHandFingerAlignment(phys, 'default')).toBeCloseTo(1, 5);
      expect(verifyRightHandFingerAlignment(phys, 'alternate')).toBeCloseTo(1, 5);

      const defPose = computeRightHandPose(phys.northSignX, 'default');
      const altPose = computeRightHandPose(phys.northSignX, 'alternate');
      // Default pose: thumb right -> arm from below; thumb left -> arm from above
      expect(defPose.armSide).toBe(phys.northSignX === 1 ? 'below' : 'above');
      expect(defPose.viewerSees).toBe('fingertips');
      expect(altPose.armSide).not.toBe(defPose.armSide);
      expect(altPose.viewerSees).toBe('palm-back');
      expect(caseIdFromParams(w, dir)).toBe(phys.caseId);
    }
  });

  it('produces divergence-free magnetic field (inside S->N, outside N->S) and iron core preserves polarity', () => {
    for (const northSignX of [1, -1] as const) {
      // Inside solenoid center: B points along +northSignX (S -> N)
      const bInsideHollow = evaluateSolenoidMagneticField({ x: 0, y: 0, z: 0 }, northSignX, 1.0);
      const bInsideIron = evaluateSolenoidMagneticField(
        { x: 0, y: 0, z: 0 },
        northSignX,
        1.0,
        SOLENOID_SPEC,
        true,
      );
      expect(Math.sign(bInsideHollow.x)).toBe(northSignX);
      expect(Math.sign(bInsideIron.x)).toBe(northSignX);
      expect(Math.abs(bInsideIron.x)).toBeGreaterThan(Math.abs(bInsideHollow.x) * 2.0);

      // Finite-solenoid analytical ratio check: B_center / B_end ≈ 2 * sqrt(L^2 + R^2) / sqrt(L^2 + 4*R^2)
      const L = SOLENOID_SPEC.coilHalfLength * 2;
      const R = SOLENOID_SPEC.coilRadius;
      const expectedCenterToEndRatio = (2 * Math.sqrt(L * L + R * R)) / Math.sqrt(L * L + 4 * R * R);
      const bEndHollow = evaluateSolenoidMagneticField(
        { x: SOLENOID_SPEC.coilHalfLength, y: 0, z: 0 },
        northSignX,
        1.0,
      );
      const numericRatio = Math.abs(bInsideHollow.x) / Math.abs(bEndHollow.x);
      expect(numericRatio).toBeCloseTo(expectedCenterToEndRatio, 1);

      // Protruding iron-core magnetization check: field inside protruding iron segment (|x| = 1.15)
      // is strongly enhanced compared to hollow air-core, and field lines extend further axially
      const bProtrudingHollow = evaluateSolenoidMagneticField({ x: 1.15, y: 0, z: 0 }, northSignX, 1.0);
      const bProtrudingIron = evaluateSolenoidMagneticField(
        { x: 1.15, y: 0, z: 0 },
        northSignX,
        1.0,
        SOLENOID_SPEC,
        true,
      );
      expect(Math.sign(bProtrudingIron.x)).toBe(northSignX);
      expect(Math.abs(bProtrudingIron.x)).toBeGreaterThan(Math.abs(bProtrudingHollow.x) * 3.0);

      // Top exterior compass position (x = 0, y = 1.14): B points OPPOSITE to northSignX (N -> S)
      const bOutside = evaluateSolenoidMagneticField({ x: 0, y: 1.14, z: 0 }, northSignX, 1.0);
      const bOutsideIron = evaluateSolenoidMagneticField(
        { x: 0, y: 1.14, z: 0 },
        northSignX,
        1.0,
        SOLENOID_SPEC,
        true,
      );
      expect(Math.sign(bOutside.x)).toBe(-northSignX);
      expect(Math.sign(bOutsideIron.x)).toBe(-northSignX);

      // Beyond the N pole along the axis: B points outward along +northSignX
      const bBeyondN = evaluateSolenoidMagneticField(
        { x: northSignX * 1.95, y: 0, z: 0 },
        northSignX,
        1.0,
      );
      expect(Math.sign(bBeyondN.x)).toBe(northSignX);

      // Strictly symmetric, equal-flux closed field lines + central symmetry axis line (both hollow & iron)
      const hollowLines = generateSolenoidFieldLines(northSignX, 1.0, SOLENOID_SPEC, false);
      const ironLines = generateSolenoidFieldLines(
        northSignX,
        1.0,
        SOLENOID_SPEC,
        true,
      );
      expect(hollowLines.length).toBe(25);
      expect(ironLines.length).toBe(25);
      for (const lineSet of [hollowLines, ironLines]) {
        const closedLoops = lineSet.filter((l) => l.closed);
        expect(closedLoops.length).toBe(24);
        for (const l of lineSet) {
          const xs = l.points.map((p) => p.position.x);
          const minX = Math.min(...xs);
          const maxX = Math.max(...xs);
          // Exact left-right symmetry (x <-> -x)
          expect(Math.abs(maxX + minX)).toBeLessThan(0.06);
        }
      }

      // Flux-concentration check inside the protruding iron-core segment (x = 1.15, y = 0.25):
      // With iron core, field lines stay collimated axially toward the iron end (smaller |By/Bx| divergence)
      const bDivHollow = evaluateSolenoidMagneticField({ x: 1.15, y: 0.25, z: 0 }, northSignX, 1.0, SOLENOID_SPEC, false);
      const bDivIron = evaluateSolenoidMagneticField(
        { x: 1.15, y: 0.25, z: 0 },
        northSignX,
        1.0,
        SOLENOID_SPEC,
        true,
      );
      const divRatioHollow = Math.abs(bDivHollow.y) / Math.abs(bDivHollow.x);
      const divRatioIron = Math.abs(bDivIron.y) / Math.abs(bDivIron.x);
      expect(divRatioIron).toBeLessThan(divRatioHollow * 0.7);
    }
  });

  it('satisfies Maxwell div(B) = 0 and far-field 1/r^3 dipole scaling for both hollow and iron core', () => {
    const h = 1e-4;
    for (const withIronCore of [false, true]) {
      const scale = 1.0; // iron enhancement comes from spec.ironCoreFieldMultiplier inside the solver

      // Divergence-free check via central finite differences at generic off-symmetry points
      for (const p of [
        { x: 0.5, y: 0.25, z: 0.1 },
        { x: 0.93, y: 0.37, z: 0.05 },
        { x: 1.39, y: 0.32, z: -0.08 },
        { x: 2.0, y: 0.12, z: 0.04 },
      ]) {
        const dBx =
          (evaluateSolenoidMagneticField({ x: p.x + h, y: p.y, z: p.z }, 1, scale, SOLENOID_SPEC, withIronCore).x -
            evaluateSolenoidMagneticField({ x: p.x - h, y: p.y, z: p.z }, 1, scale, SOLENOID_SPEC, withIronCore).x) /
          (2 * h);
        const dBy =
          (evaluateSolenoidMagneticField({ x: p.x, y: p.y + h, z: p.z }, 1, scale, SOLENOID_SPEC, withIronCore).y -
            evaluateSolenoidMagneticField({ x: p.x, y: p.y - h, z: p.z }, 1, scale, SOLENOID_SPEC, withIronCore).y) /
          (2 * h);
        const dBz =
          (evaluateSolenoidMagneticField({ x: p.x, y: p.y, z: p.z + h }, 1, scale, SOLENOID_SPEC, withIronCore).z -
            evaluateSolenoidMagneticField({ x: p.x, y: p.y, z: p.z - h }, 1, scale, SOLENOID_SPEC, withIronCore).z) /
          (2 * h);
        const gradScale = Math.abs(dBx) + Math.abs(dBy) + Math.abs(dBz);
        expect(Math.abs(dBx + dBy + dBz) / gradScale).toBeLessThan(1e-6);
      }

      // Far-field point-dipole asymptotic laws: |B(2r)|/|B(r)| = 1/8 and |B_axis(r)|/|B_eq(r)| = 2
      const bAxis50 = evaluateSolenoidMagneticField({ x: 50, y: 0, z: 0 }, 1, scale, SOLENOID_SPEC, withIronCore);
      const bAxis100 = evaluateSolenoidMagneticField({ x: 100, y: 0, z: 0 }, 1, scale, SOLENOID_SPEC, withIronCore);
      const bEq50 = evaluateSolenoidMagneticField({ x: 0, y: 50, z: 0 }, 1, scale, SOLENOID_SPEC, withIronCore);
      expect(Math.abs(bAxis50.x) / Math.abs(bAxis100.x)).toBeCloseTo(8.0, 1);
      expect(Math.abs(bAxis50.x) / Math.abs(bEq50.x)).toBeCloseTo(2.0, 1);
    }

    // Iron-core bound surface current spans exact Blender 3D iron core length (1.39)
    expect(SOLENOID_SPEC.ironCoreHalfLength).toBeCloseTo(SOLENOID_SPEC.coreHalfLength + 0.05, 5);
  });

  it('scales B linearly with the drive current for hollow AND iron-core modes (currentScale is never the iron factor)', () => {
    const probes = [
      { x: 0, y: 0, z: 0 },
      { x: 0.7, y: 0.3, z: 0.1 },
      { x: 1.6, y: 0, z: 0 },
      { x: 0, y: 1.14, z: 0 },
    ];
    for (const withIronCore of [false, true]) {
      for (const p of probes) {
        const base = evaluateSolenoidMagneticField(p, 1, 1.0, SOLENOID_SPEC, withIronCore);
        const doubled = evaluateSolenoidMagneticField(p, 1, 2.0, SOLENOID_SPEC, withIronCore);
        const halved = evaluateSolenoidMagneticField(p, 1, 0.5, SOLENOID_SPEC, withIronCore);
        // Biot-Savart is linear in I and the first-order bound current follows the same I:
        // doubling the current must double B everywhere, iron core inserted or not.
        expect(doubled.x).toBeCloseTo(2 * base.x, 9);
        expect(doubled.y).toBeCloseTo(2 * base.y, 9);
        expect(doubled.z).toBeCloseTo(2 * base.z, 9);
        expect(halved.x).toBeCloseTo(0.5 * base.x, 9);
        expect(halved.y).toBeCloseTo(0.5 * base.y, 9);
        expect(halved.z).toBeCloseTo(0.5 * base.z, 9);
      }
      // The iron enhancement itself comes only from the spec multiplier, not from currentScale.
      const centerHollow = evaluateSolenoidMagneticField({ x: 0, y: 0, z: 0 }, 1, 1.0, SOLENOID_SPEC, false);
      const centerIron = evaluateSolenoidMagneticField({ x: 0, y: 0, z: 0 }, 1, 1.0, SOLENOID_SPEC, true);
      const ratio = Math.abs(centerIron.x) / Math.abs(centerHollow.x);
      expect(ratio).toBeGreaterThan(SOLENOID_SPEC.ironCoreFieldMultiplier - 0.1);
      expect(ratio).toBeLessThan(SOLENOID_SPEC.ironCoreFieldMultiplier + 0.2);
    }
  });

  it('keeps every field-line chord within 10 deg of B, never reversed, after arc-length resampling', () => {
    const sin10deg = Math.sin((10 * Math.PI) / 180);
    for (const withIronCore of [false, true]) {
      const curves = generateSolenoidFieldLines(1, 1.0, SOLENOID_SPEC, withIronCore);
      for (const c of curves) {
        const pts = c.points;
        for (let i = 0; i < pts.length - 1; i += 1) {
          const a = pts[i]!.position;
          const b = pts[i + 1]!.position;
          const tx = b.x - a.x;
          const ty = b.y - a.y;
          const tz = b.z - a.z;
          const len = Math.hypot(tx, ty, tz);
          if (len < 1e-9) continue;
          const bv = evaluateSolenoidMagneticField(a, 1, 1.0, SOLENOID_SPEC, withIronCore);
          const crossX = (bv.y * tz - bv.z * ty) / len;
          const crossY = (bv.z * tx - bv.x * tz) / len;
          const crossZ = (bv.x * ty - bv.y * tx) / len;
          // Tangent deviation eps = |B x t| / |B| stays below sin(10 deg) on every chord
          expect(Math.hypot(crossX, crossY, crossZ) / Math.hypot(bv.x, bv.y, bv.z)).toBeLessThan(sin10deg);
          // and every chord runs along +B (inside S -> N, outside N -> S), never reversed
          expect(bv.x * tx + bv.y * ty + bv.z * tz).toBeGreaterThan(0);
        }
      }
    }
  });
});
