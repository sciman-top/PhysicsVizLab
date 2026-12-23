import { describe, expect, it } from 'vitest';
import { evaluateMagneticField, type MagneticSceneId, type Vec3 } from './magneticField';

/**
 * Magnitude-level independent references for the bar and horseshoe kernels.
 *
 * `magneticField.test.ts` asserts directions, divergence and symmetry, which
 * hold for any field scaling. This file checks the *size* of B against physics
 * the kernel does not implement: every localized steady current distribution
 * has the point-dipole far field
 *
 *   B(r) = (m / r^3) * (3 (mhat . rhat) rhat - mhat),     mu0 / 4pi = 1
 *
 * so |B| decays as 1/r^3, the axial magnitude is twice the equatorial one,
 * and the inclination follows tan(I) = 2 tan(latitude). Samples sit far
 * outside the magnets, so those checks do not depend on ring counts,
 * clearances or softening. Only the two dipole-moment pins are
 * model-specific regression anchors.
 */

const len = (a: Vec3): number => Math.hypot(a.x, a.y, a.z);
const dot = (a: Vec3, b: Vec3): number => a.x * b.x + a.y * b.y + a.z * b.z;

const DEG = Math.PI / 180;

/** N pole at -X, S pole at +X. */
const BAR_MOMENT: Vec3 = { x: -1, y: 0, z: 0 };
/** S pole on the bottom arm tip, N pole on the top arm tip. */
const HORSESHOE_MOMENT: Vec3 = { x: 0, y: 1, z: 0 };

/** [scene, unit moment direction (S -> N inside the magnet), unit vector transverse to it]. */
const SCENES: ReadonlyArray<readonly [MagneticSceneId, Vec3, Vec3]> = [
  ['bar', BAR_MOMENT, { x: 0, y: 1, z: 0 }],
  ['horseshoe', HORSESHOE_MOMENT, { x: 1, y: 0, z: 0 }],
];

function magnitudeAt(scene: MagneticSceneId, p: Vec3): number {
  return len(evaluateMagneticField(scene, p));
}

/** |B| on the moment axis at distance r (r > 0 is the N side). */
function axialMagnitude(scene: MagneticSceneId, mhat: Vec3, r: number): number {
  return magnitudeAt(scene, { x: mhat.x * r, y: mhat.y * r, z: mhat.z * r });
}

function equatorialMagnitude(scene: MagneticSceneId, trans: Vec3, r: number): number {
  return magnitudeAt(scene, { x: trans.x * r, y: trans.y * r, z: trans.z * r });
}

/** Dipole moment implied by the axial far field: B_axial = 2 m / r^3. */
function impliedMoment(scene: MagneticSceneId, mhat: Vec3, r: number): number {
  return (axialMagnitude(scene, mhat, r) * r ** 3) / 2;
}

/** Inclination of B at magnetic latitude latDeg (0 = equatorial plane, 90 = N pole). */
function inclinationDeg(scene: MagneticSceneId, mhat: Vec3, trans: Vec3, latDeg: number, r: number): number {
  const lat = latDeg * DEG;
  // Along the meridian: lat = 0 lies in the equatorial plane, lat = 90 on the N pole axis.
  const rhat = {
    x: trans.x * Math.cos(lat) + mhat.x * Math.sin(lat),
    y: trans.y * Math.cos(lat) + mhat.y * Math.sin(lat),
    z: trans.z * Math.cos(lat) + mhat.z * Math.sin(lat),
  };
  const b = evaluateMagneticField(scene, { x: rhat.x * r, y: rhat.y * r, z: rhat.z * r });
  const bRadial = dot(b, rhat);
  const bHorizontal = len({
    x: b.x - bRadial * rhat.x,
    y: b.y - bRadial * rhat.y,
    z: b.z - bRadial * rhat.z,
  });
  return Math.atan2(bRadial, bHorizontal) / DEG;
}

/** Worst relative departure of |B(2r)| / |B(r)| from the dipole value 1/8, axis vs equator. */
function inverseCubeDeviation(scene: MagneticSceneId, mhat: Vec3, trans: Vec3, r: number): number {
  const axial = Math.abs(axialMagnitude(scene, mhat, 2 * r) / axialMagnitude(scene, mhat, r) - 1 / 8) * 8;
  const equatorial = Math.abs(
    equatorialMagnitude(scene, trans, 2 * r) / equatorialMagnitude(scene, trans, r) - 1 / 8,
  ) * 8;
  return Math.max(axial, equatorial);
}

/** Relative departure of the equatorial/axial magnitude ratio from the dipole value 1/2. */
function axialRatioDeviation(scene: MagneticSceneId, mhat: Vec3, trans: Vec3, r: number): number {
  return Math.abs(equatorialMagnitude(scene, trans, r) / axialMagnitude(scene, mhat, r) - 0.5) * 2;
}

describe('magnetic field magnitude: point-dipole far field', () => {
  it.each(SCENES)('%s: |B| decays as 1/r^3 on the axis and on the equator', (scene, mhat, trans) => {
    // Measured 2026-12-24 at r = 160: bar 1.4e-4, horseshoe 6.8e-3.
    expect(inverseCubeDeviation(scene, mhat, trans, 160)).toBeLessThan(0.01);
    // The finite-size remainder must keep shrinking as the sample moves out
    // (bar ~ r^-2; horseshoe equator ~ r^-1 from its bent, ramp-weighted spine).
    expect(inverseCubeDeviation(scene, mhat, trans, 160)).toBeLessThan(
      0.7 * inverseCubeDeviation(scene, mhat, trans, 80),
    );
  });

  it.each(SCENES)('%s: axial magnitude is twice the equatorial magnitude', (scene, mhat, trans) => {
    // Measured 2026-12-24 at r = 320: bar 8e-5, horseshoe 6.8e-3.
    expect(axialRatioDeviation(scene, mhat, trans, 320)).toBeLessThan(0.01);
    expect(axialRatioDeviation(scene, mhat, trans, 320)).toBeLessThan(
      0.7 * axialRatioDeviation(scene, mhat, trans, 160),
    );
  });

  it.each(SCENES)('%s: inclination follows tan(I) = 2 tan(latitude)', (scene, mhat, trans) => {
    for (const latitude of [30, 45, 60]) {
      const expected = Math.atan(2 * Math.tan(latitude * DEG)) / DEG;
      // Measured 2026-12-24 at r = 640: bar < 1e-3 deg, horseshoe < 0.1 deg.
      expect(Math.abs(inclinationDeg(scene, mhat, trans, latitude, 640) - expected)).toBeLessThan(0.2);
    }
  });

  it('bar: far field implies the dipole moment of its bound-current rings (regression anchor)', () => {
    // Total Ampere-turns are normalised to 1, so m equals the ring area. The
    // rings sit 0.025 inside the 0.34 half-section: (2 * 0.315)^2 = 0.3969,
    // 14% below the ideal solid block (0.68^2 = 0.4624). Absolute B is a
    // teaching scale (scene.json nonInferences); the pin only catches
    // unintended renormalisation. Measured 2026-12-24: 0.39692.
    expect(Math.abs(impliedMoment('bar', BAR_MOMENT, 320) / 0.3969 - 1)).toBeLessThan(0.01);
  });

  it('horseshoe: far field implies the dipole moment of its U-bend alone (regression anchor)', () => {
    // The straight arms carry mirror-symmetric weights and opposite
    // magnetisation, so their moments cancel. The U-bend contributes its ring
    // area (0.32 * 0.38 = 0.1216) times the chord it spans (2 * 0.72 = 1.44)
    // times its share of the spine length (pi * 0.72 / (2 * 1.57 + pi * 0.72)
    // = 0.18512): 0.03242, pointing S -> N (+Y). Measured 2026-12-24: 0.03242.
    expect(Math.abs(impliedMoment('horseshoe', HORSESHOE_MOMENT, 320) / 0.03242 - 1)).toBeLessThan(0.01);
  });
});
