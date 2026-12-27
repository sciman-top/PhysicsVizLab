/**
 * Phase 4B: Exact 3D Spherical Thick-Lens & 6-Aberration Interactive Rig.
 *
 * Uses `src/domain/optics/snellThickLens.ts` as single source of truth:
 * - Real spherical sag + validated edge thickness (>= 0.25 cm) 3D glass mesh
 * - Real 3D vector Snell ray tracing across F (486 nm), d (588 nm), C (656 nm) wavelengths
 * - All 6 Seidel/chromatic aberration teaching presets:
 *   spherical, chromatic, coma, astigmatism, field-curvature, distortion
 */

import {
  DoubleSide,
  Group,
  LatheGeometry,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  RingGeometry,
  SphereGeometry,
  Vector2,
  Vector3,
} from 'three';
import {
  BENCHMARK_BICONVEX_NBK7,
  BENCHMARK_BICONVEX_NSF11,
  BENCHMARK_PLANOCONVEX_COMA_NBK7,
  MIN_EDGE_THICKNESS_CM,
  OPTICAL_MATERIALS,
  WAVELENGTH_C_UM,
  WAVELENGTH_D_UM,
  WAVELENGTH_F_UM,
  computeMaterialDispersion,
  rayAxisInterceptX,
  rayYAtX,
  solveCollimatedChiefRayDistortion,
  solveObliqueAstigmatismAndField,
  solveThickLensParaxial,
  surfaceSagCm,
  traceRayThroughThickLens,
  validateThickLensGeometry,
  type OpticalMaterialId,
  type Ray3D,
  type ThickLensSpec,
} from '../../domain/optics/snellThickLens';
import {
  createOpticalAxis,
  createOpticalGlassMaterial,
  createRayBatchBuilder,
} from './sharedOpticsPrimitives';

export type AberrationPresetId =
  | 'spherical'
  | 'chromatic'
  | 'coma'
  | 'astigmatism'
  | 'field-curvature'
  | 'distortion';

export interface ThickLensRigState {
  aberrationPreset: AberrationPresetId;
  materialId: OpticalMaterialId;
  /** Curvature radius magnitude |R| for biconvex lens (cm, 6..24); ignored in coma planoconvex preset */
  curvatureRadiusCm: number;
  /** Front (-1) or rear (+1) aperture stop position for distortion demo */
  stopSide: 'front' | 'rear';
}

export interface ThickLensTelemetry {
  readonly spec: ThickLensSpec;
  readonly nd: number;
  readonly abbeVd: number;
  readonly fEffCm: number;
  readonly bflCm: number;
  readonly globalFocusXCm: number;
  readonly edgeThicknessCm: number;
  readonly metricLabel: string;
  readonly metricValue: string;
  readonly materialStatus: 'VERIFIED' | 'PARTIAL';
}

export interface ThickLens3DRig {
  readonly root: Group;
  update: (state: ThickLensRigState) => void;
  dispose: () => void;
}

/** Builds a geometrically valid ThickLensSpec for the current UI state (zero self-intersection). */
export function buildActiveThickLensSpec(state: ThickLensRigState): ThickLensSpec {
  if (state.aberrationPreset === 'coma') {
    return {
      ...BENCHMARK_PLANOCONVEX_COMA_NBK7,
      materialId: state.materialId,
    };
  }
  const R = Math.max(6.0, Math.min(24.0, state.curvatureRadiusCm));
  const rEff = Math.min(3.8, 0.82 * R);
  const s1 = surfaceSagCm(R, rEff);
  const s2 = surfaceSagCm(-R, rEff);
  // Keep a realistic slim lens edge (0.30 cm >= MIN_EDGE_THICKNESS_CM = 0.25 cm) so the
  // biconvex silhouette stays clearly "thick center, thin edge" at every curvature radius |R|.
  const targetEdgeThicknessCm = Math.max(MIN_EDGE_THICKNESS_CM + 0.05, 0.30);
  const centerThicknessCm = Number((s1 + s2 + targetEdgeThicknessCm).toFixed(3));
  return {
    R1: R,
    R2: -R,
    centerThicknessCm,
    effectiveApertureRadiusCm: rEff,
    materialId: state.materialId,
  };
}

function comaClearHalfApertureCm(spec: ThickLensSpec): number {
  const n = OPTICAL_MATERIALS[spec.materialId].refractiveIndexAt(WAVELENGTH_D_UM);
  // Keep oblique coma marginal rays strictly inside the rear-surface TIR limit for all glasses (incl. N-SF11 n=1.785)
  return Math.min(spec.effectiveApertureRadiusCm - 0.15, Number((3.4 / n).toFixed(2)));
}

function distortionStopXCm(spec: ThickLensSpec, stopSide: 'front' | 'rear', fEff: number): number {
  const minClear = spec.centerThicknessCm * 0.5 + 0.85;
  const mag = Math.max(minClear, Math.min(3.6, fEff * 0.35));
  return stopSide === 'front' ? -mag : mag;
}

/** Computes exact physical telemetry for HUD display from `snellThickLens.ts`. */
export function computeThickLensTelemetry(state: ThickLensRigState): ThickLensTelemetry {
  const spec = buildActiveThickLensSpec(state);
  const disp = computeMaterialDispersion(spec.materialId);
  const parax = solveThickLensParaxial(spec, WAVELENGTH_D_UM);
  const geom = validateThickLensGeometry(spec);
  const matInfo = OPTICAL_MATERIALS[spec.materialId];

  let metricLabel = '球差 Δx_LSA';
  let metricValue = '—';

  if (state.aberrationPreset === 'spherical') {
    const hMarg = Math.min(3.4, spec.effectiveApertureRadiusCm - 0.15);
    const tr = traceRayThroughThickLens(
      { ox: -22, oy: hMarg, oz: 0, dx: 1, dy: 0, dz: 0 },
      spec,
      WAVELENGTH_D_UM,
    );
    if (tr.exitRay) {
      const xMarg = rayAxisInterceptX(tr.exitRay);
      metricLabel = '纵向球差 Δx';
      metricValue = `${(xMarg - parax.globalBackFocusXCm).toFixed(2)} cm`;
    }
  } else if (state.aberrationPreset === 'chromatic') {
    const pF = solveThickLensParaxial(spec, WAVELENGTH_F_UM);
    const pC = solveThickLensParaxial(spec, WAVELENGTH_C_UM);
    metricLabel = '轴向色差 (C-F)';
    metricValue = `${(pC.globalBackFocusXCm - pF.globalBackFocusXCm).toFixed(2)} cm`;
  } else if (state.aberrationPreset === 'coma') {
    const angle = (12 * Math.PI) / 180;
    const dx = Math.cos(angle);
    const dy = Math.sin(angle);
    const xFocus = parax.globalBackFocusXCm;
    const yMax = comaClearHalfApertureCm(spec);
    const traceAt = (y0: number) => {
      const t = traceRayThroughThickLens({ ox: -18, oy: y0 - 18 * Math.tan(angle), oz: 0, dx, dy, dz: 0 }, spec);
      return t.exitRay ? rayYAtX(t.exitRay, xFocus) : null;
    };
    const yc = traceAt(0);
    const yu = traceAt(yMax);
    const yl = traceAt(-yMax);
    if (yc !== null && yu !== null && yl !== null) {
      const coma = 0.5 * (yu + yl) - yc;
      metricLabel = '切向彗差 Δy';
      metricValue = `${coma >= 0 ? '+' : ''}${coma.toFixed(2)} cm`;
    }
  } else if (state.aberrationPreset === 'astigmatism') {
    const astig = solveObliqueAstigmatismAndField(spec, 18, WAVELENGTH_D_UM);
    metricLabel = '18° 像散差 Δx(S-T)';
    metricValue = astig ? `${astig.astigmaticDiffCm >= 0 ? '+' : ''}${astig.astigmaticDiffCm.toFixed(2)} cm` : '—';
  } else if (state.aberrationPreset === 'field-curvature') {
    const fc20 = solveObliqueAstigmatismAndField(spec, 20, WAVELENGTH_D_UM);
    metricLabel = '20° 子午场曲 Δx_T';
    metricValue = fc20
      ? `${(fc20.tangential.x - parax.globalBackFocusXCm).toFixed(2)} cm`
      : '—';
  } else {
    const xStop = distortionStopXCm(spec, state.stopSide, parax.effectiveFocalLengthCm);
    const dist = solveCollimatedChiefRayDistortion(spec, 16, xStop, WAVELENGTH_D_UM);
    metricLabel = state.stopSide === 'front' ? '前置桶形畸变' : '后置枕形畸变';
    metricValue = dist
      ? `${dist.distortionPct >= 0 ? '+' : ''}${dist.distortionPct.toFixed(2)}%`
      : '—';
  }

  return {
    spec,
    nd: disp.nd,
    abbeVd: disp.abbeVd,
    fEffCm: parax.effectiveFocalLengthCm,
    bflCm: parax.backFocalLengthCm,
    globalFocusXCm: parax.globalBackFocusXCm,
    edgeThicknessCm: geom.edgeThicknessCm,
    metricLabel,
    metricValue,
    materialStatus: matInfo.status,
  };
}

function buildExactThickLensGeometry(spec: ThickLensSpec): LatheGeometry {
  const segs = 28;
  const rEff = spec.effectiveApertureRadiusCm;
  const v1 = -spec.centerThicknessCm * 0.5;
  const v2 = spec.centerThicknessCm * 0.5;
  const pts: Vector2[] = [];

  // Front surface (from center r=0 to edge r=rEff)
  for (let i = 0; i <= segs; i++) {
    const r = (i / segs) * rEff;
    const sag1 = Number.isFinite(spec.R1) ? surfaceSagCm(spec.R1, r) * Math.sign(spec.R1) : 0;
    const x = v1 + sag1;
    pts.push(new Vector2(r, x));
  }
  // Rear surface (from edge r=rEff back to center r=0)
  for (let i = segs; i >= 0; i--) {
    const r = (i / segs) * rEff;
    const sag2 = Number.isFinite(spec.R2) ? surfaceSagCm(spec.R2, r) * Math.sign(spec.R2) : 0;
    const x = v2 + sag2;
    pts.push(new Vector2(r, x));
  }

  const geo = new LatheGeometry(pts, 64);
  geo.rotateZ(-Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}

const MATERIAL_GLASS_TINT: Record<OpticalMaterialId, { color: number; atten: number; ior: number }> = {
  'N-BK7': { color: 0xeff8ff, atten: 0xbae6fd, ior: 1.517 },
  'N-SF11': { color: 0xfefce8, atten: 0xfde68a, ior: 1.785 },
  PMMA: { color: 0xf0fdf4, atten: 0x86efac, ior: 1.491 },
  WATER_20C: { color: 0xe0f2fe, atten: 0x38bdf8, ior: 1.333 },
};

/** Radius (cm) of the tangential / sagittal field curves: thicker than the 0.032 cm field rays they summarise. */
const FIELD_CURVE_RADIUS_CM = 0.075;
/** Radius (cm) of the astigmatic-gap line and the ideal-image-height ticks. */
const MARKER_STROKE_RADIUS_CM = 0.06;

export function createThickLens3DRig(): ThickLens3DRig {
  const root = new Group();
  root.visible = false;

  // Use transparentLite glass so internal Snell rays never get double-imaged by transmissionRenderTarget
  const glassMat = createOpticalGlassMaterial({ transparentLite: true });
  glassMat.opacity = 0.34;
  glassMat.attenuationDistance = 12;

  let lastSpecSignature = '';
  const lensMesh = new Mesh(buildExactThickLensGeometry(BENCHMARK_BICONVEX_NBK7), glassMat);
  lensMesh.renderOrder = 10;
  root.add(lensMesh);

  // Shared optical axis reference (extended dynamically for long-focal materials like WATER_20C)
  let axisEndX = 36;
  const axis = createOpticalAxis(-30, axisEndX);
  root.add(axis.line);

  // Paraxial focus glowing bead
  const focusBead = new Mesh(
    new SphereGeometry(0.24, 16, 16),
    new MeshBasicMaterial({ color: 0x38bdf8 }),
  );
  root.add(focusBead);

  // Aperture stop ring (visible in distortion mode)
  const stopRing = new Mesh(
    new RingGeometry(1.15, 4.4, 48),
    new MeshStandardMaterial({
      color: 0x1e293b,
      metalness: 0.6,
      roughness: 0.4,
      side: DoubleSide,
    }),
  );
  stopRing.rotation.y = Math.PI / 2;
  stopRing.visible = false;
  root.add(stopRing);

  const dynamicGroup = new Group();
  root.add(dynamicGroup);
  const rayBatch = createRayBatchBuilder(dynamicGroup);
  const clearDynamic = () => rayBatch.clear();
  const addTube = (a: Vector3, b: Vector3, hex: number, radius = 0.05) =>
    rayBatch.addTube(a, b, hex, radius);

  const traceAndDrawRay = (
    ray: Ray3D,
    spec: ThickLensSpec,
    wavelengthUm: number,
    colorHex: number,
    endX: number,
    radius = 0.052,
    incidentColorHex?: number,
    drawIncident = true,
  ) => {
    const nGlass = OPTICAL_MATERIALS[spec.materialId].refractiveIndexAt(wavelengthUm);
    const tr = traceRayThroughThickLens(ray, spec, wavelengthUm);
    if (!tr.hit || tr.tir || !tr.exitRay) return null;
    if (!Number.isFinite(tr.exitRay.dx) || tr.exitRay.dx <= 1e-3) return null;

    // Exact 3D intersection on the spherical front surface (zero planar approximation!)
    const pStart = new Vector3(ray.ox, ray.oy, ray.oz);
    const pIn = tr.entryPoint
      ? new Vector3(tr.entryPoint.x, tr.entryPoint.y, tr.entryPoint.z)
      : new Vector3(
          -spec.centerThicknessCm * 0.5,
          ray.oy + ((-spec.centerThicknessCm * 0.5 - ray.ox) / Math.max(1e-5, ray.dx)) * ray.dy,
          ray.oz + ((-spec.centerThicknessCm * 0.5 - ray.ox) / Math.max(1e-5, ray.dx)) * ray.dz,
        );
    const pOut = new Vector3(tr.exitRay.ox, tr.exitRay.oy, tr.exitRay.oz);
    if (endX <= pOut.x + 1e-4) return null;
    const tEnd = (endX - pOut.x) / tr.exitRay.dx;
    if (!Number.isFinite(tEnd) || tEnd <= 0 || tEnd > 200) return null;
    const pEnd = new Vector3(
      endX,
      pOut.y + tEnd * tr.exitRay.dy,
      pOut.z + tEnd * tr.exitRay.dz,
    );

    if (drawIncident) {
      addTube(pStart, pIn, incidentColorHex ?? colorHex, radius);
    }
    addTube(pIn, pOut, colorHex, radius * (nGlass > 1.6 ? 0.9 : 0.85));
    addTube(pOut, pEnd, colorHex, radius);
    return tr.exitRay;
  };

  const update = (state: ThickLensRigState) => {
    clearDynamic();
    const spec = buildActiveThickLensSpec(state);
    const tint = MATERIAL_GLASS_TINT[spec.materialId];
    glassMat.color.setHex(tint.color);
    glassMat.attenuationColor.setHex(tint.atten);
    glassMat.ior = tint.ior;
    glassMat.thickness = spec.centerThicknessCm;

    const specSig = `${spec.R1}_${spec.R2}_${spec.centerThicknessCm}_${spec.effectiveApertureRadiusCm}`;
    if (specSig !== lastSpecSignature) {
      lensMesh.geometry.dispose();
      lensMesh.geometry = buildExactThickLensGeometry(spec);
      lastSpecSignature = specSig;
    }

    const parax = solveThickLensParaxial(spec, WAVELENGTH_D_UM);
    const xF = parax.globalBackFocusXCm;
    focusBead.position.set(xF, 0, 0);

    // Dynamically extend ray termination & optical axis for long-focal materials (e.g. WATER_20C at R=24 -> xF≈36.4 cm)
    const endX = Math.min(54, Math.max(34, xF + 7));
    const neededAxisEndX = Math.ceil(endX + 2);
    if (neededAxisEndX !== axisEndX) {
      axisEndX = neededAxisEndX;
      axis.setExtent(-30, axisEndX);
    }
    stopRing.visible = state.aberrationPreset === 'distortion';

    if (state.aberrationPreset === 'spherical') {
      const heights = [-3.4, -2.7, -1.9, -1.0, -0.35, 0.35, 1.0, 1.9, 2.7, 3.4];
      let xMargFocus: number | null = null;
      for (const h of heights) {
        if (Math.abs(h) >= spec.effectiveApertureRadiusCm - 0.1) continue;
        const isMarginal = Math.abs(h) > 2.2;
        const col = isMarginal ? 0xf97316 : 0xfbbf24;
        const exitRay = traceAndDrawRay(
          { ox: -22, oy: h, oz: 0, dx: 1, dy: 0, dz: 0 },
          spec,
          WAVELENGTH_D_UM,
          col,
          endX,
        );
        if (exitRay && h > 3.0) {
          xMargFocus = rayAxisInterceptX(exitRay);
        }
      }
      if (xMargFocus !== null) {
        const margBead = new Mesh(
          new SphereGeometry(0.22, 14, 14),
          new MeshBasicMaterial({ color: 0xf97316 }),
        );
        margBead.position.set(xMargFocus, 0, 0);
        dynamicGroup.add(margBead);
      }
    } else if (state.aberrationPreset === 'chromatic') {
      const bands: Array<{ wl: number; hex: number }> = [
        { wl: WAVELENGTH_F_UM, hex: 0x38bdf8 }, // Blue F line
        { wl: WAVELENGTH_D_UM, hex: 0xfacc15 }, // Yellow d line
        { wl: WAVELENGTH_C_UM, hex: 0xf43f5e }, // Red C line
      ];
      const heights = [-3.2, -2.1, -1.1, 1.1, 2.1, 3.2];
      // Physically accurate: draw each composite WHITE incident ray ONCE (zero 3x Z-fighting),
      // while dispersion into F/d/C starts strictly at the front glass interface!
      for (let bi = 0; bi < bands.length; bi++) {
        const b = bands[bi]!;
        for (const h of heights) {
          if (Math.abs(h) >= spec.effectiveApertureRadiusCm - 0.1) continue;
          traceAndDrawRay(
            { ox: -22, oy: h, oz: 0, dx: 1, dy: 0, dz: 0 },
            spec,
            b.wl,
            b.hex,
            endX,
            0.044,
            0xf8fafc,
            bi === 0,
          );
        }
      }
      // Show separated F-blue and C-red focus beads
      const pF = solveThickLensParaxial(spec, WAVELENGTH_F_UM);
      const pC = solveThickLensParaxial(spec, WAVELENGTH_C_UM);
      const bF = new Mesh(new SphereGeometry(0.22, 12, 12), new MeshBasicMaterial({ color: 0x38bdf8 }));
      bF.position.set(pF.globalBackFocusXCm, 0, 0);
      const bC = new Mesh(new SphereGeometry(0.22, 12, 12), new MeshBasicMaterial({ color: 0xf43f5e }));
      bC.position.set(pC.globalBackFocusXCm, 0, 0);
      dynamicGroup.add(bF, bC);
    } else if (state.aberrationPreset === 'coma') {
      const angle = (12 * Math.PI) / 180;
      const dx = Math.cos(angle);
      const dy = Math.sin(angle);
      const yMax = comaClearHalfApertureCm(spec);
      const yOffsets = [-yMax, -0.68 * yMax, -0.35 * yMax, 0, 0.35 * yMax, 0.68 * yMax, yMax];
      let yChief: number | null = null;
      let yUpper: number | null = null;
      let yLower: number | null = null;
      for (const yHit of yOffsets) {
        const col = Math.abs(yHit) < 0.05 ? 0x38bdf8 : yHit > 0 ? 0xfb7185 : 0xfbbf24;
        const exitRay = traceAndDrawRay(
          { ox: -18, oy: yHit - 18 * Math.tan(angle), oz: 0, dx, dy, dz: 0 },
          spec,
          WAVELENGTH_D_UM,
          col,
          endX,
        );
        if (exitRay) {
          const yAtF = rayYAtX(exitRay, xF);
          if (Math.abs(yHit) < 0.05) yChief = yAtF;
          else if (Math.abs(yHit - yMax) < 1e-4) yUpper = yAtF;
          else if (Math.abs(yHit + yMax) < 1e-4) yLower = yAtF;
        }
      }
      // Dashed paraxial focal plane + chief-ray vs marginal-midpoint markers to make tangential coma Δy unmistakable
      rayBatch.addDashed(new Vector3(xF, -2.5, 0), new Vector3(xF, 5.5, 0), 0x94a3b8, {
        dashSize: 0.45,
        gapSize: 0.35,
        opacity: 1,
      });
      if (yChief !== null) {
        const chiefDot = new Mesh(new SphereGeometry(0.18, 12, 12), new MeshBasicMaterial({ color: 0x38bdf8 }));
        chiefDot.position.set(xF, yChief, 0);
        dynamicGroup.add(chiefDot);
      }
      if (yUpper !== null && yLower !== null) {
        const yMid = 0.5 * (yUpper + yLower);
        const comaDot = new Mesh(new SphereGeometry(0.18, 12, 12), new MeshBasicMaterial({ color: 0xfb7185 }));
        comaDot.position.set(xF, yMid, 0);
        dynamicGroup.add(comaDot);
      }
    } else if (state.aberrationPreset === 'astigmatism') {
      const angle = (18 * Math.PI) / 180;
      const dx = Math.cos(angle);
      const dy = Math.sin(angle);
      // Meridional fan (z = 0, cyan)
      for (const yHit of [-2.4, -1.2, 0, 1.2, 2.4]) {
        traceAndDrawRay(
          { ox: -18, oy: yHit - 18 * Math.tan(angle), oz: 0, dx, dy, dz: 0 },
          spec,
          WAVELENGTH_D_UM,
          0x38bdf8,
          endX,
          0.048,
        );
      }
      // Sagittal fan (z != 0, magenta)
      for (const zHit of [-2.4, -1.4, 1.4, 2.4]) {
        traceAndDrawRay(
          { ox: -18, oy: -18 * Math.tan(angle), oz: zHit, dx, dy, dz: 0 },
          spec,
          WAVELENGTH_D_UM,
          0xe879f9,
          endX,
          0.048,
        );
      }
      // Exact Snell-traced orthogonal Tangential (F_T, cyan) and Sagittal (F_S, magenta) focal-line markers
      const astig = solveObliqueAstigmatismAndField(spec, 18, WAVELENGTH_D_UM);
      if (astig) {
        const ftPos = new Vector3(astig.tangential.x, astig.tangential.y, 0);
        const fsPos = new Vector3(astig.sagittal.x, astig.sagittal.y, 0);
        const ftDot = new Mesh(new SphereGeometry(0.22, 14, 14), new MeshBasicMaterial({ color: 0x38bdf8 }));
        ftDot.position.copy(ftPos);
        const fsDot = new Mesh(new SphereGeometry(0.22, 14, 14), new MeshBasicMaterial({ color: 0xe879f9 }));
        fsDot.position.copy(fsPos);
        // Tangential focal line extends along Z (perpendicular to XY meridional plane); sagittal extends in XY plane
        addTube(new Vector3(ftPos.x, ftPos.y, -1.1), new Vector3(ftPos.x, ftPos.y, 1.1), 0x38bdf8, 0.06);
        addTube(new Vector3(fsPos.x, fsPos.y - 0.9, 0), new Vector3(fsPos.x, fsPos.y + 0.9, 0), 0xe879f9, 0.06);
        addTube(ftPos, fsPos, 0xfef08a, MARKER_STROKE_RADIUS_CM);
        dynamicGroup.add(ftDot, fsDot);
      }
    } else if (state.aberrationPreset === 'field-curvature') {
      const tPts: Vector3[] = [];
      const sPts: Vector3[] = [];
      const pPts: Vector3[] = [];
      const nGlass = parax.n;
      const fEff = parax.effectiveFocalLengthCm;
      const anglesDeg = [-20, -15, -10, -5, 0, 5, 10, 15, 20];
      for (const deg of anglesDeg) {
        const res = solveObliqueAstigmatismAndField(spec, deg, WAVELENGTH_D_UM);
        if (deg % 10 === 0) {
          const rad = (deg * Math.PI) / 180;
          const dx = Math.cos(rad);
          const dy = Math.sin(rad);
          for (const dyRay of [-0.45, 0.45]) {
            traceAndDrawRay(
              { ox: -18, oy: dyRay - 18 * Math.tan(rad), oz: 0, dx, dy, dz: 0 },
              spec,
              WAVELENGTH_D_UM,
              0x34d399,
              xF + 2.5,
              0.032,
            );
          }
        }
        if (res) {
          const ptT = new Vector3(res.tangential.x, res.tangential.y, 0);
          const ptS = new Vector3(res.sagittal.x, res.sagittal.y, 0);
          tPts.push(ptT);
          sPts.push(ptS);
          const yRef = res.sagittal.y;
          // Exact theoretical Petzval surface curvature 1/R_P = -1/(n * f_eff)
          const xPetzval = xF - (yRef * yRef) / (2 * nGlass * fEff);
          pPts.push(new Vector3(xPetzval, yRef, 0));

          const dotT = new Mesh(new SphereGeometry(0.15, 10, 10), new MeshBasicMaterial({ color: 0xfbbf24 }));
          dotT.position.copy(ptT);
          const dotS = new Mesh(new SphereGeometry(0.13, 10, 10), new MeshBasicMaterial({ color: 0xe879f9 }));
          dotS.position.copy(ptS);
          dynamicGroup.add(dotT, dotS);
        }
      }
      // Amber = Tangential (T) field surface
      for (let i = 1; i < tPts.length; i++) addTube(tPts[i - 1]!, tPts[i]!, 0xfbbf24, FIELD_CURVE_RADIUS_CM);
      // Magenta = Sagittal (S) field surface
      for (let i = 1; i < sPts.length; i++) addTube(sPts[i - 1]!, sPts[i]!, 0xe879f9, FIELD_CURVE_RADIUS_CM);
      // Cyan dashed = Theoretical Petzval (P) surface (satisfies x_T < x_S < x_P < x_F2!)
      rayBatch.addDashedPolyline(pPts, 0x38bdf8, { dashSize: 0.35, gapSize: 0.25, opacity: 1 });
      // Flat paraxial reference plane line
      rayBatch.addDashed(new Vector3(xF, -6.5, 0), new Vector3(xF, 6.5, 0), 0x94a3b8, {
        dashSize: 0.5,
        gapSize: 0.4,
        opacity: 1,
      });
    } else if (state.aberrationPreset === 'distortion') {
      const fEff = parax.effectiveFocalLengthCm;
      const xStop = distortionStopXCm(spec, state.stopSide, fEff);
      stopRing.position.set(xStop, 0, 0);
      const rayColor = state.stopSide === 'front' ? 0x38bdf8 : 0xf472b6;
      const fieldAngles = [-16, -8, 0, 8, 16];
      let maxAbsY = 4.5;

      for (const deg of fieldAngles) {
        const res = solveCollimatedChiefRayDistortion(spec, deg, xStop, WAVELENGTH_D_UM);
        if (!res) continue;
        traceAndDrawRay(res.incidentRay, spec, WAVELENGTH_D_UM, rayColor, xF + 2.5, 0.05);
        maxAbsY = Math.max(maxAbsY, Math.abs(res.yActualCm) + 1.0, Math.abs(res.yIdealCm) + 1.0);
        const hitDot = new Mesh(
          new SphereGeometry(0.18, 12, 12),
          new MeshBasicMaterial({ color: rayColor }),
        );
        hitDot.position.set(xF, res.yActualCm, 0);
        dynamicGroup.add(hitDot);

        if (Math.abs(deg) > 1) {
          // Exact paraxial ideal image height tick y_ideal = f_eff * tan(theta)
          addTube(
            new Vector3(xF - 0.42, res.yIdealCm, 0),
            new Vector3(xF + 0.42, res.yIdealCm, 0),
            0xfef08a,
            MARKER_STROKE_RADIUS_CM,
          );
        }
      }
      // Exact paraxial focal plane reference line at x = xF (zero clamping at any |R| or material!)
      rayBatch.addDashed(new Vector3(xF, -maxAbsY, 0), new Vector3(xF, maxAbsY, 0), 0x94a3b8, {
        dashSize: 0.5,
        gapSize: 0.4,
        opacity: 1,
      });
    }
  };

  const dispose = () => {
    rayBatch.dispose();
    lensMesh.geometry.dispose();
    glassMat.dispose();
    axis.dispose();
    focusBead.geometry.dispose();
    (focusBead.material as MeshBasicMaterial).dispose();
    stopRing.geometry.dispose();
    (stopRing.material as MeshStandardMaterial).dispose();
  };

  // Initialize with N-BK7 spherical preset (also keeps N-SF11 export referenced)
  void BENCHMARK_BICONVEX_NSF11;
  update({
    aberrationPreset: 'spherical',
    materialId: 'N-BK7',
    curvatureRadiusCm: 10,
    stopSide: 'front',
  });

  return { root, update, dispose };
}
