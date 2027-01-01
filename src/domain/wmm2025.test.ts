import { describe, expect, it } from 'vitest';
import {
  WMM2025_COEFFS,
  WMM2025_EPOCH,
  WMM2025_MAX_DEGREE,
  evaluateWmm2025Geodetic,
  evaluateWmm2025Spherical,
  evaluateWmm2025VectorThree,
  findWmm2025DipPoles,
} from './wmm2025';

describe('WMM2025 12th-degree geomagnetic model', () => {
  it('stores the complete degree-12 Gauss coefficient table (90 rows)', () => {
    const expectedRows = ((WMM2025_MAX_DEGREE + 1) * (WMM2025_MAX_DEGREE + 2)) / 2 - 1;
    expect(WMM2025_COEFFS).toHaveLength(expectedRows);
    // Dominant axial dipole g_1^0 is negative (~ -29351.8 nT), meaning Earth's geographic north holds a magnetic S pole.
    expect(WMM2025_COEFFS[0]![0]).toBe(1);
    expect(WMM2025_COEFFS[0]![1]).toBe(0);
    expect(WMM2025_COEFFS[0]![2]).toBeLessThan(-29000);
  });

  it('produces physically accurate geomagnetic elements for Guangzhou and the equator at epoch 2025.0', () => {
    const gz = evaluateWmm2025Geodetic(23.13, 113.26, 0, WMM2025_EPOCH);
    expect(gz.fTotalNT).toBeGreaterThan(42000);
    expect(gz.fTotalNT).toBeLessThan(48000);
    expect(gz.hHorizNT).toBeGreaterThan(35000);
    expect(gz.zDownNT).toBeGreaterThan(20000);
    expect(gz.inclinationDeg).toBeGreaterThan(25);
    expect(gz.inclinationDeg).toBeLessThan(40);
    expect(gz.declinationDeg).toBeGreaterThan(-6);
    expect(gz.declinationDeg).toBeLessThan(1);

    // At higher altitude, total field intensity strictly decreases.
    const gzHigh = evaluateWmm2025Geodetic(23.13, 113.26, 100, WMM2025_EPOCH);
    expect(gzHigh.fTotalNT).toBeLessThan(gz.fTotalNT);
  });

  it('satisfies exterior radial polarity and inverse-cube decay in spherical and Three.js coordinates', () => {
    const northPolar = evaluateWmm2025Spherical(1.0, 88, 0, WMM2025_EPOCH);
    const southPolar = evaluateWmm2025Spherical(1.0, -88, 0, WMM2025_EPOCH);
    // Field enters near geographic North (br < 0) and exits near geographic South (br > 0).
    expect(northPolar.br).toBeLessThan(-45000);
    expect(southPolar.br).toBeGreaterThan(45000);

    // At 2 Earth radii on the equator, field decays roughly as 1/r^3 (~1/8 of surface value).
    const eq1 = evaluateWmm2025VectorThree({ x: 1, y: 0, z: 0 }, WMM2025_EPOCH);
    const eq2 = evaluateWmm2025VectorThree({ x: 2, y: 0, z: 0 }, WMM2025_EPOCH);
    const mag1 = Math.hypot(eq1.x, eq1.y, eq1.z);
    const mag2 = Math.hypot(eq2.x, eq2.y, eq2.z);
    expect(eq1.y).toBeGreaterThan(20000);
    expect(mag1 / mag2).toBeGreaterThan(6.5);
    expect(mag1 / mag2).toBeLessThan(9.5);
  });

  it('locates non-antipodal North & South Magnetic Dip Poles and caches results per decimal year', () => {
    const poles2025 = findWmm2025DipPoles(2025.0);
    expect(poles2025.northDipLatDeg).toBeGreaterThan(84.5);
    expect(poles2025.northDipLatDeg).toBeLessThan(87.0);
    expect(poles2025.northDipLonDeg).toBeGreaterThan(130);
    expect(poles2025.northDipLonDeg).toBeLessThan(150);

    expect(poles2025.southDipLatDeg).toBeGreaterThan(-66.0);
    expect(poles2025.southDipLatDeg).toBeLessThan(-62.0);
    expect(poles2025.southDipLonDeg).toBeGreaterThan(128);
    expect(poles2025.southDipLonDeg).toBeLessThan(142);

    // Dip poles must have near-zero horizontal field H (|I| ~ 90 deg).
    const northAtPole = evaluateWmm2025Geodetic(poles2025.northDipLatDeg, poles2025.northDipLonDeg, 0, 2025.0);
    const southAtPole = evaluateWmm2025Geodetic(poles2025.southDipLatDeg, poles2025.southDipLonDeg, 0, 2025.0);
    expect(Math.abs(northAtPole.inclinationDeg)).toBeGreaterThan(89.5);
    expect(Math.abs(southAtPole.inclinationDeg)).toBeGreaterThan(89.5);

    // Secular drift between 2025.0 and 2028.0 shifts the North dip pole smoothly, while same year hits cache.
    const poles2025Cached = findWmm2025DipPoles(2025.0);
    expect(poles2025Cached).toBe(poles2025);
    const poles2028 = findWmm2025DipPoles(2028.0);
    const driftDeg = Math.hypot(
      poles2028.northDipLatDeg - poles2025.northDipLatDeg,
      poles2028.northDipLonDeg - poles2025.northDipLonDeg,
    );
    expect(driftDeg).toBeGreaterThan(0.1);
    expect(driftDeg).toBeLessThan(20);
  });
});
