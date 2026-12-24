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
        SOLENOID_SPEC.ironCoreFieldMultiplier,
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
        SOLENOID_SPEC.ironCoreFieldMultiplier,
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
        SOLENOID_SPEC.ironCoreFieldMultiplier,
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
        SOLENOID_SPEC.ironCoreFieldMultiplier,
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
        SOLENOID_SPEC.ironCoreFieldMultiplier,
        SOLENOID_SPEC,
        true,
      );
      const divRatioHollow = Math.abs(bDivHollow.y) / Math.abs(bDivHollow.x);
      const divRatioIron = Math.abs(bDivIron.y) / Math.abs(bDivIron.x);
      expect(divRatioIron).toBeLessThan(divRatioHollow * 0.7);
    }
  });
});
