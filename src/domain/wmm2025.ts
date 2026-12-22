/**
 * Official NOAA NCEI / BGS World Magnetic Model 2025 (WMM2025, full degree/order 12).
 * Source: WMM2025COF.zip -> WMM.COF (Epoch 2025.0, released 2024-11-13, valid 2025.0-2030.0).
 * Pure math module — zero DOM / React / Three.js dependencies.
 */

import type { Vec3 } from './magneticField';

export const WMM2025_EPOCH = 2025.0;
export const WMM2025_VALID_END = 2030.0;
export const WMM2025_MAX_DEGREE = 12;
export const WMM2025_REF_RADIUS_KM = 6371.2;

// WGS84 ellipsoid constants (for exact geodetic <-> geocentric validation against NOAA test values)
const WGS84_A_KM = 6378.137;
const WGS84_F = 1 / 298.257223563;
const WGS84_E2 = WGS84_F * (2 - WGS84_F);

/** Each row: [n, m, g_nm (nT), h_nm (nT), dg_nm/dt (nT/yr), dh_nm/dt (nT/yr)] */
export const WMM2025_COEFFS: readonly (readonly [number, number, number, number, number, number])[] = [
  [1, 0, -29351.8, 0, 12, 0],
  [1, 1, -1410.8, 4545.4, 9.7, -21.5],
  [2, 0, -2556.6, 0, -11.6, 0],
  [2, 1, 2951.1, -3133.6, -5.2, -27.7],
  [2, 2, 1649.3, -815.1, -8, -12.1],
  [3, 0, 1361, 0, -1.3, 0],
  [3, 1, -2404.1, -56.6, -4.2, 4],
  [3, 2, 1243.8, 237.5, 0.4, -0.3],
  [3, 3, 453.6, -549.5, -15.6, -4.1],
  [4, 0, 895, 0, -1.6, 0],
  [4, 1, 799.5, 278.6, -2.4, -1.1],
  [4, 2, 55.7, -133.9, -6, 4.1],
  [4, 3, -281.1, 212, 5.6, 1.6],
  [4, 4, 12.1, -375.6, -7, -4.4],
  [5, 0, -233.2, 0, 0.6, 0],
  [5, 1, 368.9, 45.4, 1.4, -0.5],
  [5, 2, 187.2, 220.2, 0, 2.2],
  [5, 3, -138.7, -122.9, 0.6, 0.4],
  [5, 4, -142, 43, 2.2, 1.7],
  [5, 5, 20.9, 106.1, 0.9, 1.9],
  [6, 0, 64.4, 0, -0.2, 0],
  [6, 1, 63.8, -18.4, -0.4, 0.3],
  [6, 2, 76.9, 16.8, 0.9, -1.6],
  [6, 3, -115.7, 48.8, 1.2, -0.4],
  [6, 4, -40.9, -59.8, -0.9, 0.9],
  [6, 5, 14.9, 10.9, 0.3, 0.7],
  [6, 6, -60.7, 72.7, 0.9, 0.9],
  [7, 0, 79.5, 0, 0, 0],
  [7, 1, -77, -48.9, -0.1, 0.6],
  [7, 2, -8.8, -14.4, -0.1, 0.5],
  [7, 3, 59.3, -1, 0.5, -0.8],
  [7, 4, 15.8, 23.4, -0.1, 0],
  [7, 5, 2.5, -7.4, -0.8, -1],
  [7, 6, -11.1, -25.1, -0.8, 0.6],
  [7, 7, 14.2, -2.3, 0.8, -0.2],
  [8, 0, 23.2, 0, -0.1, 0],
  [8, 1, 10.8, 7.1, 0.2, -0.2],
  [8, 2, -17.5, -12.6, 0, 0.5],
  [8, 3, 2, 11.4, 0.5, -0.4],
  [8, 4, -21.7, -9.7, -0.1, 0.4],
  [8, 5, 16.9, 12.7, 0.3, -0.5],
  [8, 6, 15, 0.7, 0.2, -0.6],
  [8, 7, -16.8, -5.2, 0, 0.3],
  [8, 8, 0.9, 3.9, 0.2, 0.2],
  [9, 0, 4.6, 0, 0, 0],
  [9, 1, 7.8, -24.8, -0.1, -0.3],
  [9, 2, 3, 12.2, 0.1, 0.3],
  [9, 3, -0.2, 8.3, 0.3, -0.3],
  [9, 4, -2.5, -3.3, -0.3, 0.3],
  [9, 5, -13.1, -5.2, 0, 0.2],
  [9, 6, 2.4, 7.2, 0.3, -0.1],
  [9, 7, 8.6, -0.6, -0.1, -0.2],
  [9, 8, -8.7, 0.8, 0.1, 0.4],
  [9, 9, -12.9, 10, -0.1, 0.1],
  [10, 0, -1.3, 0, 0.1, 0],
  [10, 1, -6.4, 3.3, 0, 0],
  [10, 2, 0.2, 0, 0.1, 0],
  [10, 3, 2, 2.4, 0.1, -0.2],
  [10, 4, -1, 5.3, 0, 0.1],
  [10, 5, -0.6, -9.1, -0.3, -0.1],
  [10, 6, -0.9, 0.4, 0, 0.1],
  [10, 7, 1.5, -4.2, -0.1, 0],
  [10, 8, 0.9, -3.8, -0.1, -0.1],
  [10, 9, -2.7, 0.9, 0, 0.2],
  [10, 10, -3.9, -9.1, 0, 0],
  [11, 0, 2.9, 0, 0, 0],
  [11, 1, -1.5, 0, 0, 0],
  [11, 2, -2.5, 2.9, 0, 0.1],
  [11, 3, 2.4, -0.6, 0, 0],
  [11, 4, -0.6, 0.2, 0, 0.1],
  [11, 5, -0.1, 0.5, -0.1, 0],
  [11, 6, -0.6, -0.3, 0, 0],
  [11, 7, -0.1, -1.2, 0, 0.1],
  [11, 8, 1.1, -1.7, -0.1, 0],
  [11, 9, -1, -2.9, -0.1, 0],
  [11, 10, -0.2, -1.8, -0.1, 0],
  [11, 11, 2.6, -2.3, -0.1, 0],
  [12, 0, -2, 0, 0, 0],
  [12, 1, -0.2, -1.3, 0, 0],
  [12, 2, 0.3, 0.7, 0, 0],
  [12, 3, 1.2, 1, 0, -0.1],
  [12, 4, -1.3, -1.4, 0, 0.1],
  [12, 5, 0.6, 0, 0, 0],
  [12, 6, 0.6, 0.6, 0.1, 0],
  [12, 7, 0.5, -0.1, 0, 0],
  [12, 8, -0.1, 0.8, 0, 0],
  [12, 9, -0.4, 0.1, 0, 0],
  [12, 10, -0.2, -1, -0.1, 0],
  [12, 11, -1.3, 0.1, 0, 0],
  [12, 12, -0.7, 0.2, -0.1, -0.1],
];

const MAX_N = WMM2025_MAX_DEGREE;
const SCHMIDT_S: number[][] = Array.from({ length: MAX_N + 1 }, () => new Array<number>(MAX_N + 1).fill(0));
const K_NM: number[][] = Array.from({ length: MAX_N + 1 }, () => new Array<number>(MAX_N + 1).fill(0));

SCHMIDT_S[0]![0] = 1;
for (let n = 1; n <= MAX_N; n += 1) {
  SCHMIDT_S[n]![0] = (SCHMIDT_S[n - 1]![0]! * (2 * n - 1)) / n;
  for (let m = 1; m <= n; m += 1) {
    const delta = m === 1 ? 2 : 1;
    SCHMIDT_S[n]![m] = SCHMIDT_S[n]![m - 1]! * Math.sqrt(((n - m + 1) * delta) / (n + m));
  }
  for (let m = 0; m < n - 1; m += 1) {
    K_NM[n]![m] = ((n - 1) * (n - 1) - m * m) / ((2 * n - 1) * (2 * n - 3));
  }
}

export interface WmmSphericalField {
  /** Radial outward component (nT) */
  br: number;
  /** Southward colatitude component (nT) */
  bTheta: number;
  /** Eastward longitude component (nT) */
  bPhi: number;
}

export interface WmmGeodeticElements {
  declinationDeg: number;
  inclinationDeg: number;
  xNorthNT: number;
  yEastNT: number;
  zDownNT: number;
  hHorizNT: number;
  fTotalNT: number;
}

/**
 * Evaluate full 12th-degree WMM2025 magnetic field in geocentric spherical coordinates.
 * rEarthRadii: radius divided by WMM reference radius (6371.2 km). Valid for r >= 1.0 (exterior potential field).
 */
export function evaluateWmm2025Spherical(
  rEarthRadii: number,
  geocentricLatDeg: number,
  lonDeg: number,
  decimalYear = WMM2025_EPOCH,
): WmmSphericalField {
  const dt = Math.max(-5, Math.min(10, decimalYear - WMM2025_EPOCH));
  const latRad = (geocentricLatDeg * Math.PI) / 180;
  const lonRad = (lonDeg * Math.PI) / 180;

  const mu = Math.sin(latRad); // cos(colatitude)
  const sinTheta = Math.max(1e-8, Math.cos(latRad)); // sin(colatitude)

  const aOverR = 1 / Math.max(0.95, rEarthRadii);
  const ratioPow: number[] = new Array<number>(MAX_N + 3).fill(1);
  ratioPow[1] = aOverR;
  for (let i = 2; i <= MAX_N + 2; i += 1) {
    ratioPow[i] = ratioPow[i - 1]! * aOverR;
  }

  // Gaussian-normalized associated Legendre functions P[n][m] and dP/dtheta DP[n][m]
  const P: number[][] = Array.from({ length: MAX_N + 1 }, () => new Array<number>(MAX_N + 1).fill(0));
  const DP: number[][] = Array.from({ length: MAX_N + 1 }, () => new Array<number>(MAX_N + 1).fill(0));
  P[0]![0] = 1;
  DP[0]![0] = 0;

  for (let n = 1; n <= MAX_N; n += 1) {
    for (let m = 0; m <= n; m += 1) {
      if (m === n) {
        P[n]![m] = sinTheta * P[n - 1]![m - 1]!;
        DP[n]![m] = sinTheta * DP[n - 1]![m - 1]! + mu * P[n - 1]![m - 1]!;
      } else if (m === n - 1) {
        P[n]![m] = mu * P[n - 1]![m]!;
        DP[n]![m] = mu * DP[n - 1]![m]! - sinTheta * P[n - 1]![m]!;
      } else {
        const k = K_NM[n]![m]!;
        P[n]![m] = mu * P[n - 1]![m]! - k * P[n - 2]![m]!;
        DP[n]![m] = mu * DP[n - 1]![m]! - sinTheta * P[n - 1]![m]! - k * DP[n - 2]![m]!;
      }
    }
  }

  const cosM = new Array<number>(MAX_N + 1).fill(1);
  const sinM = new Array<number>(MAX_N + 1).fill(0);
  const cos1 = Math.cos(lonRad);
  const sin1 = Math.sin(lonRad);
  for (let m = 1; m <= MAX_N; m += 1) {
    cosM[m] = cosM[m - 1]! * cos1 - sinM[m - 1]! * sin1;
    sinM[m] = sinM[m - 1]! * cos1 + cosM[m - 1]! * sin1;
  }

  let br = 0;
  let bTheta = 0;
  let bPhiSum = 0;

  for (let i = 0; i < WMM2025_COEFFS.length; i += 1) {
    const row = WMM2025_COEFFS[i]!;
    const n = row[0];
    const m = row[1];
    const g = row[2] + row[4] * dt;
    const h = row[3] + row[5] * dt;
    const s = SCHMIDT_S[n]![m]!;
    const pnm = P[n]![m]! * s;
    const dpnm = DP[n]![m]! * s;
    const rp = ratioPow[n + 2]!;
    const cm = cosM[m]!;
    const sm = sinM[m]!;

    const ghCos = g * cm + h * sm;
    const ghSin = g * sm - h * cm;

    br += (n + 1) * rp * ghCos * pnm;
    bTheta -= rp * ghCos * dpnm;
    if (m > 0) {
      bPhiSum += rp * m * ghSin * pnm;
    }
  }

  return {
    br,
    bTheta,
    bPhi: bPhiSum / sinTheta,
  };
}

/**
 * Evaluate exact WMM2025 geomagnetic elements at a WGS84 geodetic location & altitude (km).
 * Matches NOAA WMM2025_TestValues.txt.
 */
export function evaluateWmm2025Geodetic(
  geodeticLatDeg: number,
  lonDeg: number,
  altitudeKm = 0,
  decimalYear = WMM2025_EPOCH,
): WmmGeodeticElements {
  const phi = (geodeticLatDeg * Math.PI) / 180;
  const sinPhi = Math.sin(phi);
  const cosPhi = Math.cos(phi);
  const rc = WGS84_A_KM / Math.sqrt(1 - WGS84_E2 * sinPhi * sinPhi);
  const xp = (rc + altitudeKm) * cosPhi;
  const zp = (rc * (1 - WGS84_E2) + altitudeKm) * sinPhi;
  const rKm = Math.hypot(xp, zp);
  const gcLatRad = Math.asin(zp / rKm);
  const gcLatDeg = (gcLatRad * 180) / Math.PI;

  const sph = evaluateWmm2025Spherical(rKm / WMM2025_REF_RADIUS_KM, gcLatDeg, lonDeg, decimalYear);
  const xPrime = -sph.bTheta;
  const yPrime = sph.bPhi;
  const zPrime = -sph.br;

  const psi = gcLatRad - phi;
  const cosPsi = Math.cos(psi);
  const sinPsi = Math.sin(psi);

  const xNorthNT = xPrime * cosPsi - zPrime * sinPsi;
  const yEastNT = yPrime;
  const zDownNT = xPrime * sinPsi + zPrime * cosPsi;
  const hHorizNT = Math.hypot(xNorthNT, yEastNT);
  const fTotalNT = Math.hypot(hHorizNT, zDownNT);
  const declinationDeg = (Math.atan2(yEastNT, xNorthNT) * 180) / Math.PI;
  const inclinationDeg = (Math.atan2(zDownNT, hHorizNT) * 180) / Math.PI;

  return { declinationDeg, inclinationDeg, xNorthNT, yEastNT, zDownNT, hHorizNT, fTotalNT };
}

/**
 * Evaluate full 12th-degree WMM2025 magnetic field directly in Three.js Y-up sphere coordinates
 * (matched to geoLatLonToUnitVec: 0E -> +X, 90E -> -Z, N -> +Y).
 */
export function evaluateWmm2025VectorThree(pos: Vec3, decimalYear = WMM2025_EPOCH): Vec3 {
  const r = Math.hypot(pos.x, pos.y, pos.z);
  const latRad = r > 1e-8 ? Math.asin(Math.max(-1, Math.min(1, pos.y / r))) : Math.PI / 2;
  const lonRad = Math.atan2(-pos.z, pos.x);
  const latDeg = (latRad * 180) / Math.PI;
  const lonDeg = (lonRad * 180) / Math.PI;

  const evalR = Math.max(1.0, r);
  const sph = evaluateWmm2025Spherical(evalR, latDeg, lonDeg, decimalYear);

  const sinLat = Math.sin(latRad);
  const cosLat = Math.cos(latRad);
  const sinLon = Math.sin(lonRad);
  const cosLon = Math.cos(lonRad);

  // Local orthonormal basis in Three.js Y-up coordinates:
  // rHat     = ( cosLat*cosLon, sinLat, -cosLat*sinLon)
  // northHat = (-sinLat*cosLon, cosLat,  sinLat*sinLon)  (= -thetaHat)
  // eastHat  = (-sinLon,        0,      -cosLon)         (= +phiHat)
  const bNorth = -sph.bTheta;
  const bEast = sph.bPhi;
  const bRad = sph.br;

  return {
    x: bRad * cosLat * cosLon + bNorth * (-sinLat * cosLon) + bEast * (-sinLon),
    y: bRad * sinLat + bNorth * cosLat,
    z: bRad * (-cosLat * sinLon) + bNorth * (sinLat * sinLon) + bEast * (-cosLon),
  };
}

export interface WmmDipPoles {
  decimalYear: number;
  /** Real North Magnetic Dip Pole (physical Magnetic S pole, ~85.76N, 139.30E in 2025.0) */
  northDipLatDeg: number;
  northDipLonDeg: number;
  northDipUnit: Vec3;
  /** Real South Magnetic Dip Pole (physical Magnetic N pole, ~63.7S, 134.9E in 2025.0) */
  southDipLatDeg: number;
  southDipLonDeg: number;
  southDipUnit: Vec3;
}

function latLonToThreeUnit(latDeg: number, lonDeg: number): Vec3 {
  const lat = (latDeg * Math.PI) / 180;
  const lon = (lonDeg * Math.PI) / 180;
  const cosLat = Math.cos(lat);
  return {
    x: cosLat * Math.cos(lon),
    y: Math.sin(lat),
    z: -cosLat * Math.sin(lon),
  };
}

function findDipPoleInBand(
  latMin: number,
  latMax: number,
  lonStart: number,
  lonEnd: number,
  decimalYear: number,
): { latDeg: number; lonDeg: number } {
  let bestLat = (latMin + latMax) * 0.5;
  let bestLon = (lonStart + lonEnd) * 0.5;
  let bestH = Infinity;

  // Coarse grid scan
  for (let lat = latMin; lat <= latMax; lat += 2) {
    for (let lon = lonStart; lon <= lonEnd; lon += 4) {
      const h = evaluateWmm2025Geodetic(lat, lon, 0, decimalYear).hHorizNT;
      if (h < bestH) {
        bestH = h;
        bestLat = lat;
        bestLon = lon;
      }
    }
  }

  // Progressive refinement down to ~0.02 deg (~2 km)
  for (const step of [1.0, 0.25, 0.06, 0.015]) {
    const cLat = bestLat;
    const cLon = bestLon;
    for (let dLat = -step * 3; dLat <= step * 3; dLat += step) {
      const lat = Math.max(-89.9, Math.min(89.9, cLat + dLat));
      for (let dLon = -step * 4; dLon <= step * 4; dLon += step) {
        let lon = cLon + dLon;
        if (lon > 180) lon -= 360;
        if (lon < -180) lon += 360;
        const h = evaluateWmm2025Geodetic(lat, lon, 0, decimalYear).hHorizNT;
        if (h < bestH) {
          bestH = h;
          bestLat = lat;
          bestLon = lon;
        }
      }
    }
  }
  return { latDeg: bestLat, lonDeg: bestLon };
}

const DIP_POLE_CACHE = new Map<string, WmmDipPoles>();

/**
 * Locate the real North & South Magnetic Dip Poles (where horizontal field H = 0, |I| = 90°)
 * directly from the full 12th-degree WMM2025 model. Note that the real poles are NOT antipodal.
 */
export function findWmm2025DipPoles(decimalYear = WMM2025_EPOCH): WmmDipPoles {
  const key = decimalYear.toFixed(2);
  const cached = DIP_POLE_CACHE.get(key);
  if (cached) return cached;

  const north = findDipPoleInBand(72, 89.5, -180, 180, decimalYear);
  const south = findDipPoleInBand(-80, -55, 100, 175, decimalYear);

  const result: WmmDipPoles = {
    decimalYear,
    northDipLatDeg: north.latDeg,
    northDipLonDeg: north.lonDeg,
    northDipUnit: latLonToThreeUnit(north.latDeg, north.lonDeg),
    southDipLatDeg: south.latDeg,
    southDipLonDeg: south.lonDeg,
    southDipUnit: latLonToThreeUnit(south.latDeg, south.lonDeg),
  };
  DIP_POLE_CACHE.set(key, result);
  return result;
}
