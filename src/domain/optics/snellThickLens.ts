/**
 * Exact 3D Spherical Thick-Lens & Snell Ray-Tracing Engine (Phase 4B).
 *
 * Implements:
 * - Official SCHOTT N-BK7 & N-SF11 6-term Sellmeier dispersion (verified against SCHOTT datasheets)
 * - PMMA Sultanova et al. (2009) single-term Sellmeier dispersion (n_d = 1.490618, V_d = 53.18)
 * - Pure Water placeholder (exact IAPWS R9-97 coefficients pending official PDF verification)
 * - Mandatory edge-thickness geometry validation (d_edge >= 0.25 cm, zero self-intersection)
 * - Exact 3D vector Snell refraction with second-surface normal flip (c = -i·n >= 0) & TIR
 * - Verified benchmark solvers for all 6 aberrations (spherical, chromatic, coma, astigmatism,
 *   field curvature, and front/rear stop distortion).
 *
 * Pure domain module: zero DOM / Canvas / React / Three.js dependencies.
 */

export const WAVELENGTH_F_UM = 0.48613; // Hydrogen F line (486.13 nm)
export const WAVELENGTH_D_UM = 0.58756; // Helium d line (587.56 nm)
export const WAVELENGTH_C_UM = 0.65627; // Hydrogen C line (656.27 nm)

export type OpticalMaterialId = 'N-BK7' | 'N-SF11' | 'PMMA' | 'WATER_20C';

export interface OpticalMaterialSpec {
  readonly id: OpticalMaterialId;
  readonly name: string;
  readonly source: string;
  readonly status: 'VERIFIED' | 'PARTIAL';
  readonly refractiveIndexAt: (wavelengthUm: number) => number;
}

function sellmeier3(
  lambdaUm: number,
  B1: number,
  B2: number,
  B3: number,
  C1: number,
  C2: number,
  C3: number,
): number {
  if (!Number.isFinite(lambdaUm) || lambdaUm <= 0) {
    throw new RangeError('wavelengthUm must be positive and finite');
  }
  const l2 = lambdaUm * lambdaUm;
  const d1 = l2 - C1;
  const d2 = l2 - C2;
  const d3 = l2 - C3;
  if (Math.abs(d1) < 1e-12 || Math.abs(d2) < 1e-12 || Math.abs(d3) < 1e-12) {
    throw new RangeError('wavelengthUm lies on a Sellmeier absorption pole');
  }
  const n2 = 1 + (B1 * l2) / d1 + (B2 * l2) / d2 + (B3 * l2) / d3;
  if (!Number.isFinite(n2) || n2 <= 0) {
    throw new RangeError('wavelengthUm outside transparent dispersion domain');
  }
  return Math.sqrt(n2);
}

export const OPTICAL_MATERIALS: Readonly<Record<OpticalMaterialId, OpticalMaterialSpec>> = {
  'N-BK7': {
    id: 'N-BK7',
    name: 'SCHOTT N-BK7 冕牌玻璃',
    source: 'SCHOTT Optical Glass Data Sheet N-BK7 (20°C)',
    status: 'VERIFIED',
    refractiveIndexAt: (l) =>
      sellmeier3(l, 1.03961212, 0.231792344, 1.01046945, 0.00600069867, 0.0200179144, 103.560653),
  },
  'N-SF11': {
    id: 'N-SF11',
    name: 'SCHOTT N-SF11 重火石玻璃',
    source: 'SCHOTT Optical Glass Data Sheet N-SF11 (20°C)',
    status: 'VERIFIED',
    refractiveIndexAt: (l) =>
      sellmeier3(l, 1.73759695, 0.313747346, 1.89878101, 0.013188707, 0.0623068142, 155.23629),
  },
  PMMA: {
    id: 'PMMA',
    name: 'PMMA 光学有机玻璃',
    source: 'Sultanova, Kasarova & Nikolov (2009), Acta Phys. Pol. A 116, 585 (20°C)',
    status: 'VERIFIED',
    refractiveIndexAt: (l) => {
      if (!Number.isFinite(l) || l <= 0) {
        throw new RangeError('wavelengthUm must be positive and finite');
      }
      const l2 = l * l;
      const denom = l2 - 0.011313;
      if (Math.abs(denom) < 1e-12) {
        throw new RangeError('wavelengthUm lies on PMMA absorption pole');
      }
      const n2 = 1 + (1.1819 * l2) / denom;
      if (!Number.isFinite(n2) || n2 <= 0) {
        throw new RangeError('wavelengthUm outside PMMA transparent domain');
      }
      return Math.sqrt(n2);
    },
  },
  WATER_20C: {
    id: 'WATER_20C',
    name: '纯水（20°C 占位近似）',
    source: 'Placeholder Cauchy fit pending official IAPWS R9-97 PDF coefficient audit',
    status: 'PARTIAL',
    refractiveIndexAt: (l) => {
      if (!Number.isFinite(l) || l <= 0) {
        throw new RangeError('wavelengthUm must be positive and finite');
      }
      const n = 1.3242 + 0.003046 / (l * l);
      if (!Number.isFinite(n)) {
        throw new RangeError('wavelengthUm outside WATER_20C dispersion domain');
      }
      return n;
    },
  },
};

export function computeMaterialDispersion(id: OpticalMaterialId): {
  readonly nF: number;
  readonly nd: number;
  readonly nC: number;
  readonly abbeVd: number;
} {
  const mat = OPTICAL_MATERIALS[id];
  const nF = mat.refractiveIndexAt(WAVELENGTH_F_UM);
  const nd = mat.refractiveIndexAt(WAVELENGTH_D_UM);
  const nC = mat.refractiveIndexAt(WAVELENGTH_C_UM);
  const abbeVd = (nd - 1) / (nF - nC);
  return { nF, nd, nC, abbeVd };
}

export interface ThickLensSpec {
  /** Front surface radius R1 (cm, >0 convex to left, Infinity = flat). */
  readonly R1: number;
  /** Rear surface radius R2 (cm, <0 convex to right, Infinity = flat). */
  readonly R2: number;
  /** Center thickness d (cm). */
  readonly centerThicknessCm: number;
  /** Effective clear semi-aperture R_eff (cm). */
  readonly effectiveApertureRadiusCm: number;
  readonly materialId: OpticalMaterialId;
}

export const MIN_EDGE_THICKNESS_CM = 0.25;

/** Verified benchmark lenses (v2.3.1 Section 4.4 / THK-00). */
export const BENCHMARK_BICONVEX_NBK7: ThickLensSpec = {
  R1: 10.0,
  R2: -10.0,
  centerThicknessCm: 2.0,
  effectiveApertureRadiusCm: 3.8,
  materialId: 'N-BK7',
};

export const BENCHMARK_PLANOCONVEX_COMA_NBK7: ThickLensSpec = {
  R1: Number.POSITIVE_INFINITY,
  R2: -5.17,
  centerThicknessCm: 1.5,
  effectiveApertureRadiusCm: 3.2,
  materialId: 'N-BK7',
};

export const BENCHMARK_BICONVEX_NSF11: ThickLensSpec = {
  R1: 10.0,
  R2: -10.0,
  centerThicknessCm: 2.0,
  effectiveApertureRadiusCm: 3.8,
  materialId: 'N-SF11',
};

export function surfaceSagCm(radiusCm: number, apertureRadiusCm: number): number {
  if (Number.isNaN(radiusCm)) {
    throw new RangeError('radiusCm must not be NaN');
  }
  if (!Number.isFinite(radiusCm)) return 0; // +/- Infinity = planar surface
  const absR = Math.abs(radiusCm);
  if (absR <= 1e-12) {
    throw new RangeError('radiusCm must be non-zero');
  }
  if (!Number.isFinite(apertureRadiusCm) || apertureRadiusCm < 0 || apertureRadiusCm >= absR) {
    throw new RangeError('Aperture radius exceeds spherical surface radius');
  }
  // Numerically stable sag formula avoiding both catastrophic cancellation and R^2 overflow for huge |R|:
  // absR - sqrt(absR^2 - h^2) = (h * (h / absR)) / (1 + sqrt(1 - (h / absR)^2))
  const ratio = apertureRadiusCm / absR;
  return (apertureRadiusCm * ratio) / (1 + Math.sqrt(Math.max(0, 1 - ratio * ratio)));
}

export function validateThickLensGeometry(spec: ThickLensSpec): {
  readonly valid: boolean;
  readonly sag1Cm: number;
  readonly sag2Cm: number;
  readonly edgeThicknessCm: number;
} {
  const invalidResult = {
    valid: false,
    sag1Cm: Number.NaN,
    sag2Cm: Number.NaN,
    edgeThicknessCm: Number.NaN,
  };
  if (
    !Number.isFinite(spec.centerThicknessCm) ||
    spec.centerThicknessCm <= 0 ||
    !Number.isFinite(spec.effectiveApertureRadiusCm) ||
    spec.effectiveApertureRadiusCm <= 0 ||
    Number.isNaN(spec.R1) ||
    spec.R1 === 0 ||
    Number.isNaN(spec.R2) ||
    spec.R2 === 0
  ) {
    return invalidResult;
  }
  if (Number.isFinite(spec.R1) && spec.effectiveApertureRadiusCm >= Math.abs(spec.R1)) {
    return invalidResult;
  }
  if (Number.isFinite(spec.R2) && spec.effectiveApertureRadiusCm >= Math.abs(spec.R2)) {
    return invalidResult;
  }
  const s1 = surfaceSagCm(spec.R1, spec.effectiveApertureRadiusCm);
  const s2 = surfaceSagCm(spec.R2, spec.effectiveApertureRadiusCm);
  // General sign-aware edge thickness:
  // Front surface vertex at -d/2 moves by +sign(R1)*s1; rear surface at +d/2 moves by +sign(R2)*s2
  const sign1 = Number.isFinite(spec.R1) ? Math.sign(spec.R1) : 0;
  const sign2 = Number.isFinite(spec.R2) ? Math.sign(spec.R2) : 0;
  const edgeThicknessCm = spec.centerThicknessCm - sign1 * s1 + sign2 * s2;
  return {
    valid:
      Number.isFinite(edgeThicknessCm) &&
      spec.centerThicknessCm >= MIN_EDGE_THICKNESS_CM - 1e-9 &&
      edgeThicknessCm >= MIN_EDGE_THICKNESS_CM - 1e-9,
    sag1Cm: s1,
    sag2Cm: s2,
    edgeThicknessCm,
  };
}

export interface ThickLensParaxial {
  readonly n: number;
  readonly effectiveFocalLengthCm: number;
  readonly h1FromV1Cm: number;
  readonly h2FromV2Cm: number;
  readonly backFocalLengthCm: number;
  readonly globalBackFocusXCm: number;
}

/** Exact paraxial Lensmaker equation, principal planes, BFL, and global focus x_F2. */
export function solveThickLensParaxial(
  spec: ThickLensSpec,
  wavelengthUm = WAVELENGTH_D_UM,
): ThickLensParaxial {
  if (Number.isNaN(spec.R1) || Number.isNaN(spec.R2) || spec.R1 === 0 || spec.R2 === 0) {
    throw new RangeError('ThickLensSpec radii R1 and R2 must be non-zero and not NaN');
  }
  if (!Number.isFinite(spec.centerThicknessCm) || spec.centerThicknessCm < 0) {
    throw new RangeError('ThickLensSpec centerThicknessCm must be a finite non-negative number');
  }
  const n = OPTICAL_MATERIALS[spec.materialId].refractiveIndexAt(wavelengthUm);
  const c1 = Number.isFinite(spec.R1) ? 1 / spec.R1 : 0;
  const c2 = Number.isFinite(spec.R2) ? 1 / spec.R2 : 0;
  const d = spec.centerThicknessCm;
  const power = (n - 1) * (c1 - c2 + ((n - 1) * d * c1 * c2) / n);
  if (!Number.isFinite(power) || Math.abs(power) < 1e-12) {
    return {
      n,
      effectiveFocalLengthCm: Number.POSITIVE_INFINITY,
      h1FromV1Cm: 0,
      h2FromV2Cm: 0,
      backFocalLengthCm: Number.POSITIVE_INFINITY,
      globalBackFocusXCm: Number.POSITIVE_INFINITY,
    };
  }
  const fEff = 1 / power;
  const h1FromV1Cm = -(fEff * (n - 1) * d * c2) / n;
  const h2FromV2Cm = -(fEff * (n - 1) * d * c1) / n;
  const backFocalLengthCm = fEff + h2FromV2Cm;
  const globalBackFocusXCm = d * 0.5 + backFocalLengthCm;
  return {
    n,
    effectiveFocalLengthCm: fEff,
    h1FromV1Cm,
    h2FromV2Cm,
    backFocalLengthCm,
    globalBackFocusXCm,
  };
}

export interface Ray3D {
  readonly ox: number;
  readonly oy: number;
  readonly oz: number;
  readonly dx: number;
  readonly dy: number;
  readonly dz: number;
}

export interface TraceResult3D {
  readonly hit: boolean;
  readonly tir: boolean;
  /** Exact 3D intersection point on the first optical surface (front for +X rays). */
  readonly entryPoint?: { readonly x: number; readonly y: number; readonly z: number };
  readonly exitRay: Ray3D | null;
}

/** Exact 3D vector Snell refraction with automatic normal orientation (c = -i·n >= 0). */
export function refractVector3D(
  ix: number,
  iy: number,
  iz: number,
  nxRaw: number,
  nyRaw: number,
  nzRaw: number,
  n1: number,
  n2: number,
): { readonly dx: number; readonly dy: number; readonly dz: number } | null {
  if (!Number.isFinite(n1) || !Number.isFinite(n2) || n1 <= 0 || n2 <= 0) return null;
  const iLen = Math.hypot(ix, iy, iz);
  const nLen = Math.hypot(nxRaw, nyRaw, nzRaw);
  if (!Number.isFinite(iLen) || iLen <= 1e-12 || !Number.isFinite(nLen) || nLen <= 1e-12) {
    return null;
  }
  const ux = ix / iLen;
  const uy = iy / iLen;
  const uz = iz / iLen;
  let nx = nxRaw / nLen;
  let ny = nyRaw / nLen;
  let nz = nzRaw / nLen;
  let dot = ux * nx + uy * ny + uz * nz;
  if (dot > 0) {
    nx = -nx;
    ny = -ny;
    nz = -nz;
    dot = -dot;
  }
  const c = Math.min(1, Math.max(0, -dot));
  const eta = n1 / n2;
  const k = 1 - eta * eta * (1 - c * c);
  if (k < 0) return null; // Total internal reflection
  const factor = eta * c - Math.sqrt(k);
  const rx = eta * ux + factor * nx;
  const ry = eta * uy + factor * ny;
  const rz = eta * uz + factor * nz;
  const len = Math.hypot(rx, ry, rz);
  if (!Number.isFinite(len) || len <= 1e-12) return null;
  return { dx: rx / len, dy: ry / len, dz: rz / len };
}

function intersectOpticalSurface(
  ray: Ray3D,
  vertexX: number,
  radiusCm: number,
  apertureRadiusCm: number,
): { readonly t: number; readonly x: number; readonly y: number; readonly z: number; readonly nx: number; readonly ny: number; readonly nz: number } | null {
  if (Number.isNaN(radiusCm) || radiusCm === 0 || !Number.isFinite(apertureRadiusCm) || apertureRadiusCm <= 0) {
    return null;
  }
  const dLen = Math.hypot(ray.dx, ray.dy, ray.dz);
  if (!Number.isFinite(dLen) || dLen <= 1e-12) return null;
  const dx = ray.dx / dLen;
  const dy = ray.dy / dLen;
  const dz = ray.dz / dLen;

  if (!Number.isFinite(radiusCm)) {
    // Planar surface at x = vertexX
    if (Math.abs(dx) < 1e-12) return null;
    const t = (vertexX - ray.ox) / dx;
    if (!Number.isFinite(t) || t <= 1e-9) return null;
    const y = ray.oy + t * dy;
    const z = ray.oz + t * dz;
    if (y * y + z * z > apertureRadiusCm * apertureRadiusCm + 1e-6) return null;
    return { t, x: vertexX, y, z, nx: -1, ny: 0, nz: 0 };
  }

  // Vertex-local curvature formulation eliminates catastrophic cancellation for huge |R|:
  // Shift origin to vertex: x0 = ox - vertexX, y0 = oy, z0 = oz; curvature c = 1 / R.
  // Sphere equation: c*(x^2 + y^2 + z^2) - 2*x = 0
  // Substituting p(t) = p0 + t*d: A*t^2 + 2*B*t + C = 0
  //   A = c, B = c*(p0·d) - dx, C = c*(p0·p0) - 2*x0
  const curv = 1 / radiusCm;
  const x0 = ray.ox - vertexX;
  const y0 = ray.oy;
  const z0 = ray.oz;
  const p0DotD = x0 * dx + y0 * dy + z0 * dz;
  const p0Sq = x0 * x0 + y0 * y0 + z0 * z0;
  const B = curv * p0DotD - dx;
  const C = curv * p0Sq - 2 * x0;
  const disc = B * B - curv * C;
  if (disc < 0) return null;

  const sqrtD = Math.sqrt(disc);
  // Numerically stable Citardauq root pair
  const q = -(B + (B >= 0 ? sqrtD : -sqrtD));
  const rawCandidates: number[] = [];
  if (Math.abs(curv) > 1e-18 && Math.abs(q) > 1e-18) {
    rawCandidates.push(q / curv, C / q);
  } else if (Math.abs(B) > 1e-18) {
    rawCandidates.push(-C / (2 * B));
  }

  const absR = Math.abs(radiusCm);
  const maxCapSag = apertureRadiusCm < absR ? surfaceSagCm(radiusCm, apertureRadiusCm) : absR;

  // Choose the first physical intersection (minimal positive t) on the vertex hemisphere cap within clear aperture
  let best: { t: number; x: number; y: number; z: number; dxv: number } | null = null;
  let bestT = Number.POSITIVE_INFINITY;
  for (const t of rawCandidates) {
    if (!Number.isFinite(t) || t <= 1e-9) continue;
    const dxv = x0 + t * dx;
    const x = vertexX + dxv;
    const y = y0 + t * dy;
    const z = z0 + t * dz;
    // Reject ghost hits on the far back hemisphere using overflow- and cancellation-free curvature form
    if (curv * dxv >= 1) continue;
    if (Math.abs(dxv) > maxCapSag + 1e-4) continue;
    if (y * y + z * z > apertureRadiusCm * apertureRadiusCm + 1e-5) continue;
    if (t < bestT) {
      bestT = t;
      best = { t, x, y, z, dxv };
    }
  }
  if (!best) return null;

  // Vertex-local curvature normal (smoothly approaches (-1, 0, 0) as curv -> 0; refractVector3D auto-orients sign)
  const nxRaw = curv * best.dxv - 1;
  const nyRaw = curv * best.y;
  const nzRaw = curv * best.z;
  const nLen = Math.hypot(nxRaw, nyRaw, nzRaw);
  if (!Number.isFinite(nLen) || nLen <= 1e-12) return null;
  return {
    t: best.t,
    x: best.x,
    y: best.y,
    z: best.z,
    nx: nxRaw / nLen,
    ny: nyRaw / nLen,
    nz: nzRaw / nLen,
  };
}

function surfaceXAtRadiusCm(vertexX: number, radiusCm: number, radialCm: number): number | null {
  if (Number.isNaN(radiusCm) || radiusCm === 0 || !Number.isFinite(radialCm) || radialCm < 0) {
    return null;
  }
  if (!Number.isFinite(radiusCm)) return vertexX;
  const absR = Math.abs(radiusCm);
  if (radialCm >= absR) return null;
  return vertexX + Math.sign(radiusCm) * surfaceSagCm(radiusCm, radialCm);
}

function hasPositiveLocalLensThickness(
  v1X: number,
  R1: number,
  v2X: number,
  R2: number,
  radialCm: number,
): boolean {
  const x1 = surfaceXAtRadiusCm(v1X, R1, radialCm);
  const x2 = surfaceXAtRadiusCm(v2X, R2, radialCm);
  return x1 !== null && x2 !== null && x2 - x1 > 1e-9;
}

/** Traces a 3D ray through a thick spherical lens (supports both +X forward and -X reverse rays). */
export function traceRayThroughThickLens(
  ray: Ray3D,
  spec: ThickLensSpec,
  wavelengthUm = WAVELENGTH_D_UM,
): TraceResult3D {
  if (!Number.isFinite(spec.centerThicknessCm) || spec.centerThicknessCm <= 0) {
    throw new RangeError('ThickLensSpec centerThicknessCm must be a finite positive number');
  }
  const dLen = Math.hypot(ray.dx, ray.dy, ray.dz);
  if (!Number.isFinite(dLen) || dLen <= 1e-12) {
    return { hit: false, tir: false, exitRay: null };
  }
  const normRay: Ray3D = {
    ox: ray.ox,
    oy: ray.oy,
    oz: ray.oz,
    dx: ray.dx / dLen,
    dy: ray.dy / dLen,
    dz: ray.dz / dLen,
  };
  const nGlass = OPTICAL_MATERIALS[spec.materialId].refractiveIndexAt(wavelengthUm);
  const v1X = -spec.centerThicknessCm * 0.5;
  const v2X = spec.centerThicknessCm * 0.5;
  const forward = normRay.dx >= 0;

  const firstV = forward ? v1X : v2X;
  const firstR = forward ? spec.R1 : spec.R2;
  const secondV = forward ? v2X : v1X;
  const secondR = forward ? spec.R2 : spec.R1;

  const hit1 = intersectOpticalSurface(normRay, firstV, firstR, spec.effectiveApertureRadiusCm);
  if (!hit1) return { hit: false, tir: false, exitRay: null };

  // Reject hits in self-intersecting / negative-edge-thickness zones where the opposite surface
  // crosses ahead of the entry surface or local thickness is non-positive.
  const r1 = Math.hypot(hit1.y, hit1.z);
  if (!hasPositiveLocalLensThickness(v1X, spec.R1, v2X, spec.R2, r1)) {
    return { hit: false, tir: false, exitRay: null };
  }
  const directHit2 = intersectOpticalSurface(
    normRay,
    secondV,
    secondR,
    spec.effectiveApertureRadiusCm,
  );
  if (directHit2 !== null && directHit2.t <= hit1.t + 1e-9) {
    return { hit: false, tir: false, exitRay: null };
  }

  const entryPoint = { x: hit1.x, y: hit1.y, z: hit1.z };
  const dir1 = refractVector3D(normRay.dx, normRay.dy, normRay.dz, hit1.nx, hit1.ny, hit1.nz, 1.0, nGlass);
  if (!dir1) return { hit: true, tir: true, entryPoint, exitRay: null };

  const insideRay: Ray3D = {
    ox: hit1.x,
    oy: hit1.y,
    oz: hit1.z,
    dx: dir1.dx,
    dy: dir1.dy,
    dz: dir1.dz,
  };

  const hit2 = intersectOpticalSurface(insideRay, secondV, secondR, spec.effectiveApertureRadiusCm);
  if (!hit2) return { hit: false, tir: false, entryPoint, exitRay: null };

  const r2 = Math.hypot(hit2.y, hit2.z);
  const rMid = Math.hypot(0.5 * (hit1.y + hit2.y), 0.5 * (hit1.z + hit2.z));
  if (
    !hasPositiveLocalLensThickness(v1X, spec.R1, v2X, spec.R2, r2) ||
    !hasPositiveLocalLensThickness(v1X, spec.R1, v2X, spec.R2, rMid)
  ) {
    return { hit: false, tir: false, exitRay: null };
  }

  const dir2 = refractVector3D(insideRay.dx, insideRay.dy, insideRay.dz, hit2.nx, hit2.ny, hit2.nz, nGlass, 1.0);
  if (!dir2) return { hit: true, tir: true, entryPoint, exitRay: null };

  return {
    hit: true,
    tir: false,
    entryPoint,
    exitRay: {
      ox: hit2.x,
      oy: hit2.y,
      oz: hit2.z,
      dx: dir2.dx,
      dy: dir2.dy,
      dz: dir2.dz,
    },
  };
}

/** X-axis intercept of a meridional exit ray (z = 0). */
export function rayAxisInterceptX(ray: Ray3D): number {
  if (Math.abs(ray.dy) < 1e-12) return Number.POSITIVE_INFINITY;
  return ray.ox - (ray.oy * ray.dx) / ray.dy;
}

/** Y coordinate of a ray at plane x = targetX. */
export function rayYAtX(ray: Ray3D, targetX: number): number {
  if (Math.abs(ray.dx) < 1e-12) return Number.NaN;
  return ray.oy + ((targetX - ray.ox) / ray.dx) * ray.dy;
}

export interface ObliqueFieldFocusResult {
  readonly fieldAngleDeg: number;
  /** Tangential (meridional) focus F_T in XY plane. */
  readonly tangential: { readonly x: number; readonly y: number };
  /** Sagittal focus F_S in XY plane (where skew sagittal rays cross z = 0). */
  readonly sagittal: { readonly x: number; readonly y: number };
  /** Medial best-focus midpoint 0.5 * (F_T + F_S). */
  readonly medial: { readonly x: number; readonly y: number };
  /** Exact astigmatic difference Δx = x_S - x_T (cm). */
  readonly astigmaticDiffCm: number;
  /** Incident ray height offset y0 at x = 0 (air extension) so the refracted internal ray passes strictly through (0, 0, 0). */
  readonly chiefIncidentY0Cm: number;
  /** Unit direction (dx, dy) of the refracted chief ray exiting the lens in the XY meridional plane. */
  readonly chiefExitDir: { readonly dx: number; readonly dy: number };
}

/**
 * Exact thick-lens Petzval surface radius R_P (cm) in air:
 *   1 / R_P = -((n - 1) / n) * (1 / R1 - 1 / R2)
 * Unlike the thin-lens approximation -1 / (n * f_eff), this exact Petzval sum omits
 * the thick-lens Lensmaker coupling term and preserves the third-order 3:1 astigmatic law.
 */
export function solveThickLensPetzvalRadiusCm(
  spec: ThickLensSpec,
  wavelengthUm = WAVELENGTH_D_UM,
): number {
  if (Number.isNaN(spec.R1) || Number.isNaN(spec.R2) || spec.R1 === 0 || spec.R2 === 0) {
    throw new RangeError('ThickLensSpec radii R1 and R2 must be non-zero and not NaN');
  }
  if (!Number.isFinite(spec.centerThicknessCm) || spec.centerThicknessCm < 0) {
    throw new RangeError('ThickLensSpec centerThicknessCm must be a finite non-negative number');
  }
  const n = OPTICAL_MATERIALS[spec.materialId].refractiveIndexAt(wavelengthUm);
  const c1 = Number.isFinite(spec.R1) ? 1 / spec.R1 : 0;
  const c2 = Number.isFinite(spec.R2) ? 1 / spec.R2 : 0;
  const invRp = -((n - 1) / n) * (c1 - c2);
  if (!Number.isFinite(invRp) || Math.abs(invRp) < 1e-12) {
    return Number.POSITIVE_INFINITY;
  }
  return 1 / invRp;
}

/**
 * Exact axial coordinate x_P(y) of the spherical Petzval surface tangent to the paraxial
 * focal plane at (x_F2, 0), using the exact thick-lens Petzval radius R_P.
 */
export function solveThickLensPetzvalSurfaceX(
  spec: ThickLensSpec,
  yCm: number,
  wavelengthUm = WAVELENGTH_D_UM,
): number {
  const parax = solveThickLensParaxial(spec, wavelengthUm);
  const xF = parax.globalBackFocusXCm;
  if (!Number.isFinite(xF) || !Number.isFinite(yCm)) return xF;
  const rP = solveThickLensPetzvalRadiusCm(spec, wavelengthUm);
  if (!Number.isFinite(rP)) return xF;
  const absY = Math.abs(yCm);
  const absRp = Math.abs(rP);
  if (absY < absRp) {
    return xF + Math.sign(rP) * surfaceSagCm(absRp, absY);
  }
  // Smooth parabolic continuation if an extreme field height ever reaches |R_P|
  return xF + (yCm * yCm) / (2 * rP);
}

/**
 * Finds the incident ray height offset y0 (at air extension x = 0) such that an oblique
 * collimated ray at `fieldAngleDeg` passes strictly through the lens geometric center (0, 0, 0)
 * INSIDE the glass (the exact nodal/symmetric chief ray for an equiconvex thick lens).
 */
function trySolveCenterChiefIncidentY0Cm(
  spec: ThickLensSpec,
  fieldAngleDeg: number,
  wavelengthUm = WAVELENGTH_D_UM,
): number | null {
  if (
    !Number.isFinite(fieldAngleDeg) ||
    Math.abs(fieldAngleDeg) >= 85 ||
    !Number.isFinite(spec.centerThicknessCm) ||
    spec.centerThicknessCm <= 0 ||
    !Number.isFinite(spec.effectiveApertureRadiusCm) ||
    spec.effectiveApertureRadiusCm <= 0
  ) {
    return null;
  }
  if (Math.abs(fieldAngleDeg) < 1e-7) {
    return 0;
  }
  const rad = (fieldAngleDeg * Math.PI) / 180;
  const dx = Math.cos(rad);
  const dy = Math.sin(rad);
  const tanA = Math.tan(rad);
  const ox = -Math.max(18, spec.centerThicknessCm * 0.5 + 8);
  const nGlass = OPTICAL_MATERIALS[spec.materialId].refractiveIndexAt(wavelengthUm);
  const v1X = -spec.centerThicknessCm * 0.5;

  const evalInternalCenterY = (y0: number): number | null => {
    const ray: Ray3D = { ox, oy: y0 + ox * tanA, oz: 0, dx, dy, dz: 0 };
    const hit1 = intersectOpticalSurface(ray, v1X, spec.R1, spec.effectiveApertureRadiusCm);
    if (!hit1) return null;
    const dir1 = refractVector3D(dx, dy, 0, hit1.nx, hit1.ny, hit1.nz, 1.0, nGlass);
    if (!dir1 || Math.abs(dir1.dx) < 1e-8) return null;
    const yAtCenter = hit1.y + ((0 - hit1.x) / dir1.dx) * dir1.dy;
    return Number.isFinite(yAtCenter) ? yAtCenter : null;
  };

  const maxSearch = Math.min(
    spec.effectiveApertureRadiusCm * 0.92,
    Math.max(0.5, spec.centerThicknessCm * Math.abs(tanA) * 1.5 + 0.3),
  );
  const SAMPLES = 24;
  let lo: number | null = null;
  let hi: number | null = null;
  let fLo = 0;
  let prevY = -maxSearch;
  let prevF: number | null = null;
  for (let i = 0; i <= SAMPLES; i++) {
    const yCand = -maxSearch + (2 * maxSearch * i) / SAMPLES;
    const fCand = evalInternalCenterY(yCand);
    if (fCand !== null) {
      if (Math.abs(fCand) < 1e-10) return yCand;
      if (prevF !== null && prevF * fCand < 0) {
        lo = prevY;
        hi = yCand;
        fLo = prevF;
        break;
      }
      prevY = yCand;
      prevF = fCand;
    } else {
      prevF = null;
    }
  }
  if (lo === null || hi === null) return null;

  let loVal: number = lo;
  let hiVal: number = hi;
  for (let iter = 0; iter < 36 && Math.abs(hiVal - loVal) > 1e-10; iter++) {
    const mid = 0.5 * (loVal + hiVal);
    const fMid = evalInternalCenterY(mid);
    if (fMid === null) break;
    if (Math.abs(fMid) < 1e-10) return mid;
    if (fLo * fMid <= 0) {
      hiVal = mid;
    } else {
      loVal = mid;
      fLo = fMid;
    }
  }
  return 0.5 * (loVal + hiVal);
}

/**
 * Finds the incident ray height offset y0 (at air extension x = 0) such that an oblique
 * collimated ray at `fieldAngleDeg` passes strictly through the lens geometric center (0, 0, 0)
 * INSIDE the glass (the exact nodal/symmetric chief ray for an equiconvex thick lens).
 * Returns 0 if bracketing fails (preserving backwards compatibility for visual callers).
 */
export function solveCenterChiefIncidentY0Cm(
  spec: ThickLensSpec,
  fieldAngleDeg: number,
  wavelengthUm = WAVELENGTH_D_UM,
): number {
  return trySolveCenterChiefIncidentY0Cm(spec, fieldAngleDeg, wavelengthUm) ?? 0;
}

/**
 * Exact narrow-pencil 3D Snell solver for oblique collimated astigmatism and field curvature.
 * Computes true Tangential (T) and Sagittal (S) foci around the chief ray passing strictly
 * through the lens geometric center (0, 0, 0) inside the glass, free of large-aperture
 * spherical/coma contamination and entrance-pupil stop-shift bias.
 */
export function solveObliqueAstigmatismAndField(
  spec: ThickLensSpec,
  fieldAngleDeg: number,
  wavelengthUm = WAVELENGTH_D_UM,
): ObliqueFieldFocusResult | null {
  if (
    !Number.isFinite(fieldAngleDeg) ||
    Math.abs(fieldAngleDeg) >= 85 ||
    !Number.isFinite(spec.effectiveApertureRadiusCm) ||
    spec.effectiveApertureRadiusCm <= 0 ||
    !Number.isFinite(spec.centerThicknessCm) ||
    spec.centerThicknessCm <= 0
  ) {
    return null;
  }
  const rad = (fieldAngleDeg * Math.PI) / 180;
  const dx = Math.cos(rad);
  const dy = Math.sin(rad);
  const tanA = Math.tan(rad);
  const ox = -Math.max(18, spec.centerThicknessCm * 0.5 + 8);
  // Small differential pencil half-width (50 um) suppresses spherical-aberration contamination
  // by 100x while staying 10 orders of magnitude above IEEE-754 double cancellation.
  const eps = Math.min(0.005, spec.effectiveApertureRadiusCm * 0.002);
  const y0 = trySolveCenterChiefIncidentY0Cm(spec, fieldAngleDeg, wavelengthUm);
  if (y0 === null) return null;

  const chief = traceRayThroughThickLens(
    { ox, oy: y0 + ox * tanA, oz: 0, dx, dy, dz: 0 },
    spec,
    wavelengthUm,
  ).exitRay;
  const tPlus = traceRayThroughThickLens(
    { ox, oy: y0 + eps + ox * tanA, oz: 0, dx, dy, dz: 0 },
    spec,
    wavelengthUm,
  ).exitRay;
  const tMinus = traceRayThroughThickLens(
    { ox, oy: y0 - eps + ox * tanA, oz: 0, dx, dy, dz: 0 },
    spec,
    wavelengthUm,
  ).exitRay;
  const sPlus = traceRayThroughThickLens(
    { ox, oy: y0 + ox * tanA, oz: eps, dx, dy, dz: 0 },
    spec,
    wavelengthUm,
  ).exitRay;
  if (!chief || !tPlus || !tMinus || !sPlus) return null;
  if (Math.abs(tPlus.dx) < 1e-8 || Math.abs(tMinus.dx) < 1e-8 || Math.abs(sPlus.dx) < 1e-8) {
    return null;
  }

  const s1 = tPlus.dy / tPlus.dx;
  const s2 = tMinus.dy / tMinus.dx;
  if (Math.abs(s1 - s2) < 1e-8 || Math.abs(sPlus.dz) < 1e-8) return null;

  const xT = (tMinus.oy - tPlus.oy + s1 * tPlus.ox - s2 * tMinus.ox) / (s1 - s2);
  const yT = tPlus.oy + s1 * (xT - tPlus.ox);

  const xS = sPlus.ox - (sPlus.oz * sPlus.dx) / sPlus.dz;
  const yS = rayYAtX(sPlus, xS);
  if (!Number.isFinite(xT) || !Number.isFinite(yT) || !Number.isFinite(xS) || !Number.isFinite(yS)) {
    return null;
  }

  const cLen = Math.hypot(chief.dx, chief.dy);
  const chiefExitDir =
    Number.isFinite(cLen) && cLen > 1e-12
      ? { dx: chief.dx / cLen, dy: chief.dy / cLen }
      : { dx, dy };

  return {
    fieldAngleDeg,
    tangential: { x: xT, y: yT },
    sagittal: { x: xS, y: yS },
    medial: { x: 0.5 * (xT + xS), y: 0.5 * (yT + yS) },
    astigmaticDiffCm: xS - xT,
    chiefIncidentY0Cm: y0,
    chiefExitDir,
  };
}

export interface CollimatedDistortionRayResult {
  readonly fieldAngleDeg: number;
  readonly incidentRay: Ray3D;
  readonly exitRay: Ray3D;
  readonly yActualCm: number;
  readonly yIdealCm: number;
  /** Relative distortion (%) = (yActual - yIdeal) / yIdeal * 100 (<0 barrel, >0 pincushion). */
  readonly distortionPct: number;
}

/**
 * Exact 3D Snell chief-ray distortion solver for an infinite object (collimated beam at angle `fieldAngleDeg`)
 * imaged onto the exact paraxial focal plane x = x_F2 with an aperture stop at x = xStopCm:
 *   - Front stop (xStopCm < 0): incident chief ray aims directly through (xStopCm, 0) -> barrel (< 0%).
 *   - Rear stop (xStopCm > 0): bisects incident aperture height strictly within the clear lens aperture
 *     so the REFRACTED exit ray passes cleanly through (xStopCm, 0) -> pincushion (> 0%).
 */
export function solveCollimatedChiefRayDistortion(
  spec: ThickLensSpec,
  fieldAngleDeg: number,
  xStopCm: number,
  wavelengthUm = WAVELENGTH_D_UM,
): CollimatedDistortionRayResult | null {
  if (
    !Number.isFinite(fieldAngleDeg) ||
    Math.abs(fieldAngleDeg) >= 85 ||
    !Number.isFinite(xStopCm) ||
    !Number.isFinite(spec.centerThicknessCm) ||
    spec.centerThicknessCm <= 0 ||
    !Number.isFinite(spec.effectiveApertureRadiusCm) ||
    spec.effectiveApertureRadiusCm <= 0
  ) {
    return null;
  }
  // Reject unphysical aperture stops located inside the solid glass body
  if (Math.abs(xStopCm) < spec.centerThicknessCm * 0.5) {
    return null;
  }
  const parax = solveThickLensParaxial(spec, wavelengthUm);
  const xF = parax.globalBackFocusXCm;
  const fEff = parax.effectiveFocalLengthCm;
  if (!Number.isFinite(xF) || !Number.isFinite(fEff)) return null;
  const rad = (fieldAngleDeg * Math.PI) / 180;
  const dx = Math.cos(rad);
  const dy = Math.sin(rad);
  const tanA = Math.tan(rad);
  const ox = -Math.max(18, spec.centerThicknessCm * 0.5 + 8);

  let incidentRay: Ray3D;
  let exitRay: Ray3D | null;

  if (Math.abs(fieldAngleDeg) < 1e-6) {
    incidentRay = { ox, oy: 0, oz: 0, dx: 1, dy: 0, dz: 0 };
    exitRay = traceRayThroughThickLens(incidentRay, spec, wavelengthUm).exitRay;
  } else if (xStopCm <= 0) {
    // Front stop: collimated ray passes through (xStopCm, 0) at angle rad
    const oy = (ox - xStopCm) * tanA;
    incidentRay = { ox, oy, oz: 0, dx, dy, dz: 0 };
    exitRay = traceRayThroughThickLens(incidentRay, spec, wavelengthUm).exitRay;
  } else {
    // Rear stop: locate a valid sign-changing bracket covering front-surface lateral shift for oblique beams
    // Handles both xStopCm < xF (positive slope) and xStopCm > xF (negative slope)
    const frontShiftY = Math.abs(spec.centerThicknessCm * 0.5 * tanA);
    const maxY = spec.effectiveApertureRadiusCm * 0.98 + frontShiftY;
    const evalStopY = (yLens: number): number | null => {
      const cand: Ray3D = { ox, oy: yLens + ox * tanA, oz: 0, dx, dy, dz: 0 };
      const tr = traceRayThroughThickLens(cand, spec, wavelengthUm);
      if (!tr.exitRay || Math.abs(tr.exitRay.dx) < 1e-8) return null;
      const yAtStop = rayYAtX(tr.exitRay, xStopCm);
      return Number.isFinite(yAtStop) ? yAtStop : null;
    };

    const SAMPLES = 64;
    const brackets: Array<{ lo: number; hi: number; fLo: number; fHi: number }> = [];
    let prevY = -maxY;
    let prevF: number | null = null;
    for (let i = 0; i <= SAMPLES; i++) {
      const yCand = -maxY + (2 * maxY * i) / SAMPLES;
      const fCand = evalStopY(yCand);
      if (fCand !== null) {
        if (Math.abs(fCand) < 1e-7) {
          brackets.push({ lo: yCand, hi: yCand, fLo: fCand, fHi: fCand });
        } else if (prevF !== null && prevF * fCand < 0) {
          brackets.push({ lo: prevY, hi: yCand, fLo: prevF, fHi: fCand });
        }
        prevY = yCand;
        prevF = fCand;
      } else {
        prevF = null;
      }
    }
    if (brackets.length === 0) {
      return null;
    }
    // Always pick the paraxial/chief-ray root closest to the optical axis (guarantees exact +/- symmetry
    // even when extreme spherical aberration folds marginal rays back across the rear stop).
    brackets.sort((a, b) => Math.abs(0.5 * (a.lo + a.hi)) - Math.abs(0.5 * (b.lo + b.hi)));
    let { lo, hi, fLo, fHi } = brackets[0]!;

    for (let iter = 0; iter < 38 && Math.abs(hi - lo) > 1e-8; iter++) {
      const mid = 0.5 * (lo + hi);
      const fMid = evalStopY(mid);
      if (fMid === null) break;
      if (Math.abs(fMid) < 1e-8) {
        lo = mid;
        hi = mid;
        break;
      }
      if (fLo * fMid <= 0) {
        hi = mid;
        fHi = fMid;
      } else {
        lo = mid;
        fLo = fMid;
      }
    }
    void fHi;

    const yLens = 0.5 * (lo + hi);
    incidentRay = { ox, oy: yLens + ox * tanA, oz: 0, dx, dy, dz: 0 };
    exitRay = traceRayThroughThickLens(incidentRay, spec, wavelengthUm).exitRay;
    if (!exitRay) return null;
    const residual = Math.abs(rayYAtX(exitRay, xStopCm));
    if (!Number.isFinite(residual) || residual > 1e-2) {
      return null;
    }
  }

  if (!exitRay) return null;
  const yActualCm = rayYAtX(exitRay, xF);
  if (!Number.isFinite(yActualCm)) return null;
  const yIdealCm = fEff * tanA;
  const distortionPct =
    Math.abs(yIdealCm) > 1e-6 ? ((yActualCm - yIdealCm) / yIdealCm) * 100 : 0;

  return {
    fieldAngleDeg,
    incidentRay,
    exitRay,
    yActualCm,
    yIdealCm,
    distortionPct,
  };
}
