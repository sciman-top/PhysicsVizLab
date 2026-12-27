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
  CanvasTexture,
  CylinderGeometry,
  DoubleSide,
  ExtrudeGeometry,
  Group,
  LatheGeometry,
  Mesh,
  MeshBasicMaterial,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  Path,
  RingGeometry,
  Shape,
  SphereGeometry,
  Sprite,
  SpriteMaterial,
  SRGBColorSpace,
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
  solveCenterChiefIncidentY0Cm,
  solveCollimatedChiefRayDistortion,
  solveObliqueAstigmatismAndField,
  solveThickLensParaxial,
  solveThickLensPetzvalSurfaceX,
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
  createOpticsLabelSprite,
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
  // Moderate clear aperture suppresses extreme F/2.2 spherical-aberration contamination while
  // keeping tangential coma unmistakable and strictly TIR-free across all glasses (incl. N-SF11).
  return Math.min(spec.effectiveApertureRadiusCm - 0.15, Number((2.65 / n).toFixed(2)));
}

function chromaticMaxRayHeightCm(spec: ThickLensSpec): number {
  // Keep chromatic rays in the paraxial/mid-zone regime so spherical aberration never overwhelms
  // axial chromatic separation (x_C(h_max) > x_F_paraxial) and N-SF11 stays 100% TIR-free at all |R|.
  const rMag = Math.min(Math.abs(spec.R1), Math.abs(spec.R2));
  return Math.min(1.05, Math.min(spec.effectiveApertureRadiusCm - 0.25, Number((0.095 * rMag).toFixed(2))));
}

function astigmatismFanHalfWidthCm(spec: ThickLensSpec): number {
  // Narrow oblique pencil isolates pure astigmatism (F_T vs F_S) without large-aperture spherical/coma
  // pulling the drawn sagittal fan ahead of F_T or triggering TIR on N-SF11 at tight |R|.
  const rMag = Math.min(Math.abs(spec.R1), Math.abs(spec.R2));
  return Math.min(0.85, Math.min(spec.effectiveApertureRadiusCm - 0.25, Number((0.1 * rMag).toFixed(2))));
}

function distortionStopXCm(spec: ThickLensSpec, stopSide: 'front' | 'rear', fEff: number): number {
  const minClear = spec.centerThicknessCm * 0.5 + 0.85;
  const mag = Math.max(minClear, Math.min(3.6, fEff * 0.35));
  return stopSide === 'front' ? -mag : mag;
}

/**
 * Finds the highest non-TIR transmitted on-axis marginal ray for spherical aberration,
 * stepping down smoothly from `min(3.4, effectiveApertureRadiusCm - 0.15)` whenever the
 * nominal edge height hits total internal reflection (e.g. high-index N-SF11 at tight |R|).
 */
function findMaxTransmittedMarginalRay(
  spec: ThickLensSpec,
  wavelengthUm = WAVELENGTH_D_UM,
): { readonly h: number; readonly exitRay: Ray3D; readonly xFocus: number } | null {
  const hStart = Math.min(3.4, spec.effectiveApertureRadiusCm - 0.15);
  const hMin = 0.25;
  const step = 0.15;
  for (let h = hStart; h >= hMin - 1e-6; h -= step) {
    const tr = traceRayThroughThickLens(
      { ox: -22, oy: h, oz: 0, dx: 1, dy: 0, dz: 0 },
      spec,
      wavelengthUm,
    );
    if (tr.hit && !tr.tir && tr.exitRay && Number.isFinite(tr.exitRay.dx) && tr.exitRay.dx > 1e-3) {
      const xFocus = rayAxisInterceptX(tr.exitRay);
      if (Number.isFinite(xFocus)) {
        return { h, exitRay: tr.exitRay, xFocus };
      }
    }
  }
  return null;
}

/** Computes exact physical telemetry for HUD display from `snellThickLens.ts`. */
export function computeThickLensTelemetry(state: ThickLensRigState): ThickLensTelemetry {
  const spec = buildActiveThickLensSpec(state);
  const disp = computeMaterialDispersion(spec.materialId);
  const parax = solveThickLensParaxial(spec, WAVELENGTH_D_UM);
  const geom = validateThickLensGeometry(spec);
  const matInfo = OPTICAL_MATERIALS[spec.materialId];

  let metricLabel = '纵向球差 Δx';
  let metricValue = '—';

  if (state.aberrationPreset === 'spherical') {
    const marg = findMaxTransmittedMarginalRay(spec, WAVELENGTH_D_UM);
    if (marg) {
      metricLabel = '纵向球差 Δx';
      metricValue = `${(marg.xFocus - parax.globalBackFocusXCm).toFixed(2)} cm`;
    }
  } else if (state.aberrationPreset === 'chromatic') {
    const pF = solveThickLensParaxial(spec, WAVELENGTH_F_UM);
    const pC = solveThickLensParaxial(spec, WAVELENGTH_C_UM);
    metricLabel = '轴向色差 (红-蓝)';
    metricValue = `${(pC.globalBackFocusXCm - pF.globalBackFocusXCm).toFixed(2)} cm`;
  } else if (state.aberrationPreset === 'coma') {
    const angleDeg = 12;
    const angle = (angleDeg * Math.PI) / 180;
    const dx = Math.cos(angle);
    const dy = Math.sin(angle);
    const xFocus = parax.globalBackFocusXCm;
    const y0Chief = solveCenterChiefIncidentY0Cm(spec, angleDeg, WAVELENGTH_D_UM);
    const yMax = comaClearHalfApertureCm(spec);
    const traceAt = (yOffset: number) => {
      const t = traceRayThroughThickLens(
        { ox: -18, oy: y0Chief + yOffset - 18 * Math.tan(angle), oz: 0, dx, dy, dz: 0 },
        spec,
      );
      if (!t.exitRay) return null;
      const yVal = rayYAtX(t.exitRay, xFocus);
      return Number.isFinite(yVal) ? yVal : null;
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
    metricLabel = '20° 子午场曲 Δx(T)';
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

/**
 * Builds an exact frosted ground-glass outer cylinder band spanning `[xEdge1, xEdge2]` at `r = rEff`,
 * matching BOTH symmetric biconvex AND asymmetric plano-convex (`coma`) thick lenses with zero offset.
 */
function buildThickLensRimGeometry(spec: ThickLensSpec): CylinderGeometry {
  const rEff = spec.effectiveApertureRadiusCm;
  const v1 = -spec.centerThicknessCm * 0.5;
  const v2 = spec.centerThicknessCm * 0.5;
  const xEdge1 = v1 + (Number.isFinite(spec.R1) ? surfaceSagCm(spec.R1, rEff) * Math.sign(spec.R1) : 0);
  const xEdge2 = v2 + (Number.isFinite(spec.R2) ? surfaceSagCm(spec.R2, rEff) * Math.sign(spec.R2) : 0);
  const bandWidth = Math.max(0.10, Math.abs(xEdge2 - xEdge1));
  const xCenter = 0.5 * (xEdge1 + xEdge2);
  const geo = new CylinderGeometry(rEff + 0.015, rEff + 0.015, bandWidth, 64, 1, true);
  geo.rotateZ(Math.PI / 2);
  geo.translate(xCenter, 0, 0);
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

  // Use transparentLite glass with enhanced Fresnel clearcoat & perimeter ground-glass chamfer ring
  // so internal Snell rays stay crisp while thick N-BK7 / N-SF11 / PMMA glass reads with real volume!
  const glassMat = createOpticalGlassMaterial({ transparentLite: true });
  glassMat.opacity = 0.42;
  glassMat.clearcoat = 1.0;
  glassMat.clearcoatRoughness = 0.03;
  glassMat.iridescence = 0.28;
  glassMat.iridescenceIOR = 1.38;
  glassMat.attenuationDistance = 12;

  let lastSpecSignature = '';
  const lensMesh = new Mesh(buildExactThickLensGeometry(BENCHMARK_BICONVEX_NBK7), glassMat);
  lensMesh.renderOrder = 10;
  root.add(lensMesh);

  // Exact frosted ground-glass outer perimeter band matching both biconvex & plano-convex edges
  const lensRimMat = new MeshPhysicalMaterial({
    color: 0xcbe8ff,
    roughness: 0.42,
    metalness: 0.06,
    transparent: true,
    opacity: 0.62,
    clearcoat: 0.35,
    side: DoubleSide,
    depthWrite: false,
  });
  const lensRimMesh = new Mesh(buildThickLensRimGeometry(BENCHMARK_BICONVEX_NBK7), lensRimMat);
  lensRimMesh.renderOrder = 11;
  root.add(lensRimMesh);

  // Translucent paraxial focal-plane probe disc (makes spherical/chromatic/coma blur spots immediately tangible)
  const focalPlaneDisc = new Mesh(
    new RingGeometry(0.06, 2.2, 48),
    new MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.14,
      side: DoubleSide,
      depthWrite: false,
      toneMapped: false,
    }),
  );
  focalPlaneDisc.rotation.y = Math.PI / 2;
  focalPlaneDisc.renderOrder = 5;
  focalPlaneDisc.visible = false;
  root.add(focalPlaneDisc);

  const createColorLegendSprite = (
    items: Array<{ swatchHex: string; textHex: string; text: string; dashed?: boolean }>,
    borderHex = 'rgba(148, 163, 184, 0.72)',
  ): Sprite => {
    const baseH = 128;
    const fontSizePx = 46;
    const fontSpec = `700 ${fontSizePx}px "Noto Sans SC", "Microsoft YaHei", sans-serif`;
    const swatchW = 36;
    const swatchGap = 14;
    const itemGap = 38;
    const padX = 44;

    const canvas = document.createElement('canvas');
    canvas.height = baseH;
    const measureCtx = canvas.getContext('2d');
    const widths = items.map((it) => (measureCtx ? measureCtx.measureText(it.text).width : it.text.length * 42));
    if (measureCtx) {
      measureCtx.font = fontSpec;
      items.forEach((it, i) => {
        widths[i] = measureCtx.measureText(it.text).width;
      });
    }
    const contentW =
      widths.reduce((acc, w) => acc + swatchW + swatchGap + w, 0) +
      Math.max(0, items.length - 1) * itemGap;
    canvas.width = Math.max(320, Math.ceil(contentW + padX * 2));

    const ctx = canvas.getContext('2d');
    if (ctx) {
      const w = canvas.width;
      const h = canvas.height;
      const r = 28;
      ctx.fillStyle = 'rgba(10, 15, 28, 0.90)';
      ctx.strokeStyle = borderHex;
      ctx.lineWidth = 6;
      ctx.beginPath();
      const x0 = 6;
      const y0 = 6;
      const rw = w - 12;
      const rh = h - 12;
      ctx.moveTo(x0 + r, y0);
      ctx.lineTo(x0 + rw - r, y0);
      ctx.quadraticCurveTo(x0 + rw, y0, x0 + rw, y0 + r);
      ctx.lineTo(x0 + rw, y0 + rh - r);
      ctx.quadraticCurveTo(x0 + rw, y0 + rh, x0 + rw - r, y0 + rh);
      ctx.lineTo(x0 + r, y0 + rh);
      ctx.quadraticCurveTo(x0, y0 + rh, x0, y0 + rh - r);
      ctx.lineTo(x0, y0 + r);
      ctx.quadraticCurveTo(x0, y0, x0 + r, y0);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      ctx.font = fontSpec;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      let cursorX = (w - contentW) * 0.5;
      const cy = h * 0.52;
      items.forEach((it, i) => {
        if (it.dashed) {
          ctx.strokeStyle = it.swatchHex;
          ctx.lineWidth = 10;
          ctx.setLineDash([12, 8]);
          ctx.beginPath();
          ctx.moveTo(cursorX, cy);
          ctx.lineTo(cursorX + swatchW, cy);
          ctx.stroke();
          ctx.setLineDash([]);
        } else {
          ctx.fillStyle = it.swatchHex;
          ctx.beginPath();
          ctx.arc(cursorX + swatchW * 0.5, cy, 13, 0, Math.PI * 2);
          ctx.fill();
        }
        cursorX += swatchW + swatchGap;
        ctx.fillStyle = it.textHex;
        ctx.fillText(it.text, cursorX, cy);
        cursorX += widths[i]! + itemGap;
      });
    }

    const tex = new CanvasTexture(canvas);
    tex.colorSpace = SRGBColorSpace;
    tex.needsUpdate = true;
    const mat = new SpriteMaterial({ map: tex, transparent: true, depthTest: false, toneMapped: false });
    const sprite = new Sprite(mat);
    const scaleH = 1.68;
    sprite.scale.set(scaleH * (canvas.width / canvas.height), scaleH, 1);
    sprite.renderOrder = 35;
    return sprite;
  };

  // 3D contextual feature labels (paraxial focus, marginal focus, C/d/F lines, astigmatic foci, field curves, stop)
  const thickLabelsGroup = new Group();
  const thickLabelScale: [number, number] = [6.2, 1.55];
  const lblParaxF = createOpticsLabelSprite('近轴焦点 F', { borderHex: 'rgba(56, 189, 248, 0.85)', textHex: '#bae6fd', scale: thickLabelScale, fontSizePx: 54 });
  const lblMargF = createOpticsLabelSprite('边缘焦点', { borderHex: 'rgba(249, 115, 22, 0.85)', textHex: '#ffedd5', scale: thickLabelScale, fontSizePx: 54 });
  const lblStop = createOpticsLabelSprite('孔径光阑', { borderHex: 'rgba(148, 163, 184, 0.85)', textHex: '#e2e8f0', scale: thickLabelScale, fontSizePx: 54 });
  const lblChromatic = createColorLegendSprite(
    [
      { swatchHex: '#38bdf8', textHex: '#7dd3fc', text: '蓝光' },
      { swatchHex: '#facc15', textHex: '#fef08a', text: '黄光' },
      { swatchHex: '#ff5c77', textHex: '#fda4af', text: '红光' },
    ],
    'rgba(250, 204, 21, 0.72)',
  );
  const lblAstig = createColorLegendSprite(
    [
      { swatchHex: '#38bdf8', textHex: '#7dd3fc', text: '子午焦线 FT' },
      { swatchHex: '#e879f9', textHex: '#f0abfc', text: '弧矢焦线 FS' },
    ],
    'rgba(148, 163, 184, 0.72)',
  );
  const lblFieldCurv = createColorLegendSprite(
    [
      { swatchHex: '#fbbf24', textHex: '#fde68a', text: '子午 T' },
      { swatchHex: '#e879f9', textHex: '#f0abfc', text: '弧矢 S' },
      { swatchHex: '#38bdf8', textHex: '#7dd3fc', text: '匹兹伐 P', dashed: true },
    ],
    'rgba(148, 163, 184, 0.72)',
  );
  for (const l of [lblParaxF, lblMargF, lblStop, lblChromatic, lblAstig, lblFieldCurv]) {
    l.visible = false;
    thickLabelsGroup.add(l);
  }
  root.add(thickLabelsGroup);

  // Shared optical axis reference (extended dynamically for long-focal materials like WATER_20C)
  let axisEndX = 36;
  const axis = createOpticalAxis(-30, axisEndX);
  root.add(axis.line);

  // Paraxial focus glowing bead
  const focusBead = new Mesh(
    new SphereGeometry(0.24, 16, 16),
    new MeshBasicMaterial({ color: 0x38bdf8, toneMapped: false }),
  );
  root.add(focusBead);

  // Solid thin metallic aperture stop plate (0.18 cm thick with 0.35 cm central pinhole aperture)
  // so both front and rear stops visually represent a small chief-ray aperture stop rather than a wide washer.
  const stopShape = new Shape();
  stopShape.absarc(0, 0, 4.4, 0, Math.PI * 2, false);
  const stopHole = new Path();
  stopHole.absarc(0, 0, 0.35, 0, Math.PI * 2, true);
  stopShape.holes.push(stopHole);
  const stopGeo = new ExtrudeGeometry(stopShape, {
    depth: 0.18,
    bevelEnabled: false,
    curveSegments: 48,
  });
  stopGeo.translate(0, 0, -0.09);
  const stopRing = new Mesh(
    stopGeo,
    new MeshStandardMaterial({
      color: 0x334155,
      metalness: 0.55,
      roughness: 0.38,
      side: DoubleSide,
    }),
  );
  stopRing.rotation.y = Math.PI / 2;
  stopRing.visible = false;
  root.add(stopRing);

  const dynamicGroup = new Group();
  root.add(dynamicGroup);
  const rayBatch = createRayBatchBuilder(dynamicGroup);

  // Separate group for marker dots reusing a single shared unit SphereGeometry + cached materials
  // (kept outside `dynamicGroup` so `rayBatch.clear()` never disposes the shared sphere/materials).
  const markersGroup = new Group();
  root.add(markersGroup);
  const unitMarkerSphereGeo = new SphereGeometry(1, 14, 14);
  const markerMatCache = new Map<number, MeshBasicMaterial>();
  const getMarkerMat = (hex: number): MeshBasicMaterial => {
    let mat = markerMatCache.get(hex);
    if (!mat) {
      mat = new MeshBasicMaterial({ color: hex, toneMapped: false });
      markerMatCache.set(hex, mat);
    }
    return mat;
  };
  const addMarkerDot = (x: number, y: number, z: number, radius: number, hex: number) => {
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) return;
    const dot = new Mesh(unitMarkerSphereGeo, getMarkerMat(hex));
    dot.position.set(x, y, z);
    dot.scale.setScalar(radius);
    markersGroup.add(dot);
  };

  const clearDynamic = () => {
    rayBatch.clear();
    markersGroup.clear();
  };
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
      if (pStart.distanceTo(pIn) > 4.0) {
        rayBatch.addArrowCone(pStart, pIn, incidentColorHex ?? colorHex, {
          t: 0.45,
          radius: Math.max(0.11, radius * 2.6),
          length: Math.max(0.36, radius * 7.2),
        });
      }
    }
    addTube(pIn, pOut, colorHex, radius * (nGlass > 1.6 ? 0.9 : 0.85));
    addTube(pOut, pEnd, colorHex, radius);
    if (pOut.distanceTo(pEnd) > 5.0) {
      rayBatch.addArrowCone(pOut, pEnd, colorHex, {
        t: 0.72,
        radius: Math.max(0.11, radius * 2.5),
        length: Math.max(0.36, radius * 7.0),
      });
    }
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

    const quantizeMeshCm = (v: number) => (Number.isFinite(v) ? Math.round(v * 10) / 10 : v);
    const specSig = `${quantizeMeshCm(spec.R1)}_${quantizeMeshCm(spec.R2)}_${quantizeMeshCm(spec.centerThicknessCm)}_${quantizeMeshCm(spec.effectiveApertureRadiusCm)}`;
    if (specSig !== lastSpecSignature) {
      lensMesh.geometry.dispose();
      lensMesh.geometry = buildExactThickLensGeometry(spec);
      lensRimMesh.geometry.dispose();
      lensRimMesh.geometry = buildThickLensRimGeometry(spec);
      lastSpecSignature = specSig;
    }
    lensRimMat.color.setHex(tint.atten);

    const parax = solveThickLensParaxial(spec, WAVELENGTH_D_UM);
    const xF = parax.globalBackFocusXCm;
    focusBead.position.set(xF, 0, 0);
    focusBead.scale.setScalar(state.aberrationPreset === 'chromatic' ? 0.1 / 0.24 : 1);
    (focusBead.material as MeshBasicMaterial).color.setHex(
      state.aberrationPreset === 'chromatic' ? 0xfacc15 : 0x38bdf8,
    );

    // Keep translucent focal-plane probe disc hidden so it never draws a distracting blue oval behind the foci
    focalPlaneDisc.visible = false;
    lblParaxF.visible = state.aberrationPreset === 'spherical' || state.aberrationPreset === 'coma';
    lblParaxF.position.set(xF, 3.8, 0);
    lblMargF.visible = false;
    lblChromatic.visible = state.aberrationPreset === 'chromatic';
    lblChromatic.position.set(xF, 4.0, 0);
    lblAstig.visible = state.aberrationPreset === 'astigmatism';
    lblAstig.position.set(xF, 4.9, 0);
    lblFieldCurv.visible = state.aberrationPreset === 'field-curvature';
    lblFieldCurv.position.set(xF, 5.4, 0);
    lblStop.visible = state.aberrationPreset === 'distortion';
    if (state.aberrationPreset === 'distortion') {
      const stopX = distortionStopXCm(spec, state.stopSide, parax.effectiveFocalLengthCm);
      lblStop.position.set(stopX, 5.7, 0);
    }

    // Dynamically extend ray termination & optical axis for long-focal materials (e.g. WATER_20C at R=24 -> xF≈36.4 cm)
    const endX = Math.min(54, Math.max(34, xF + 7));
    const neededAxisEndX = Math.ceil(endX + 2);
    if (neededAxisEndX !== axisEndX) {
      axisEndX = neededAxisEndX;
      axis.setExtent(-30, axisEndX);
    }
    stopRing.visible = state.aberrationPreset === 'distortion';

    if (state.aberrationPreset === 'spherical') {
      const marg = findMaxTransmittedMarginalRay(spec, WAVELENGTH_D_UM);
      const hMax = marg ? marg.h : Math.min(3.4, spec.effectiveApertureRadiusCm - 0.15);
      // Uniformly distribute 5 symmetric pairs across the actual TIR-free clear aperture [0..hMax]
      // so high-index N-SF11 at tight |R| never drops outer rays or bunches adjacent rays together.
      const zoneFractions = [0.12, 0.32, 0.56, 0.78, 1.0];
      for (const frac of zoneFractions) {
        const h = Number((frac * hMax).toFixed(3));
        const col = frac > 0.65 ? 0xf97316 : 0xfbbf24;
        for (const sign of [-1, 1]) {
          traceAndDrawRay(
            { ox: -22, oy: sign * h, oz: 0, dx: 1, dy: 0, dz: 0 },
            spec,
            WAVELENGTH_D_UM,
            col,
            endX,
          );
        }
      }
      if (marg) {
        addMarkerDot(marg.xFocus, 0, 0, 0.22, 0xf97316);
        lblMargF.visible = true;
        lblMargF.position.set(marg.xFocus, -3.7, 0);
      }
    } else if (state.aberrationPreset === 'chromatic') {
      const bands: Array<{ wl: number; hex: number }> = [
        { wl: WAVELENGTH_F_UM, hex: 0x38bdf8 }, // Blue F line
        { wl: WAVELENGTH_D_UM, hex: 0xfacc15 }, // Yellow d line
        { wl: WAVELENGTH_C_UM, hex: 0xff5c77 }, // Red C line (lifted luminance for classroom legibility)
      ];
      const hMax = chromaticMaxRayHeightCm(spec);
      const heights = [-hMax, -0.68 * hMax, -0.36 * hMax, 0.36 * hMax, 0.68 * hMax, hMax].map((v) =>
        Number(v.toFixed(3)),
      );
      // Track per-height incident rays so each composite WHITE incident segment is drawn ONCE.
      const drawnIncidents = new Set<number>();
      for (const b of bands) {
        for (const h of heights) {
          const drawIncident = !drawnIncidents.has(h);
          const exitRay = traceAndDrawRay(
            { ox: -22, oy: h, oz: 0, dx: 1, dy: 0, dz: 0 },
            spec,
            b.wl,
            b.hex,
            endX,
            0.036,
            0xf8fafc,
            drawIncident,
          );
          if (exitRay && drawIncident) {
            drawnIncidents.add(h);
          }
        }
      }
      // Distinct, non-overlapping F-blue / d-yellow / C-red paraxial focus markers + subtle vertical ticks
      const pF = solveThickLensParaxial(spec, WAVELENGTH_F_UM);
      const pC = solveThickLensParaxial(spec, WAVELENGTH_C_UM);
      addMarkerDot(pF.globalBackFocusXCm, 0, 0, 0.1, 0x38bdf8);
      addMarkerDot(pC.globalBackFocusXCm, 0, 0, 0.1, 0xff5c77);
      addTube(new Vector3(pF.globalBackFocusXCm, -0.58, 0), new Vector3(pF.globalBackFocusXCm, 0.58, 0), 0x38bdf8, 0.026);
      addTube(new Vector3(xF, -0.44, 0), new Vector3(xF, 0.44, 0), 0xfacc15, 0.024);
      addTube(new Vector3(pC.globalBackFocusXCm, -0.58, 0), new Vector3(pC.globalBackFocusXCm, 0.58, 0), 0xff5c77, 0.026);
    } else if (state.aberrationPreset === 'coma') {
      const angleDeg = 12;
      const angle = (angleDeg * Math.PI) / 180;
      const dx = Math.cos(angle);
      const dy = Math.sin(angle);
      const y0Chief = solveCenterChiefIncidentY0Cm(spec, angleDeg, WAVELENGTH_D_UM);
      const yMax = comaClearHalfApertureCm(spec);
      const zoneFracs = [0.38, 0.7, 1.0];
      const yOffsets = [
        -yMax,
        -0.7 * yMax,
        -0.38 * yMax,
        0,
        0.38 * yMax,
        0.7 * yMax,
        yMax,
      ];
      let yChief: number | null = null;
      const exitByOffset = new Map<number, Ray3D>();
      for (const yOffset of yOffsets) {
        const col = Math.abs(yOffset) < 1e-4 ? 0x38bdf8 : yOffset > 0 ? 0xfb7185 : 0xfbbf24;
        const exitRay = traceAndDrawRay(
          { ox: -18, oy: y0Chief + yOffset - 18 * Math.tan(angle), oz: 0, dx, dy, dz: 0 },
          spec,
          WAVELENGTH_D_UM,
          col,
          endX,
        );
        if (exitRay) {
          exitByOffset.set(yOffset, exitRay);
          if (Math.abs(yOffset) < 1e-4) {
            const yAtF = rayYAtX(exitRay, xF);
            if (Number.isFinite(yAtF)) yChief = yAtF;
          }
        }
      }
      // Dashed paraxial focal plane
      rayBatch.addDashed(new Vector3(xF, -2.5, 0), new Vector3(xF, 5.5, 0), 0x94a3b8, {
        dashSize: 0.45,
        gapSize: 0.35,
        opacity: 1,
      });
      if (yChief !== null) {
        addMarkerDot(xF, yChief, 0, 0.16, 0x38bdf8);
      }
      // Mark real pairwise intersections of each symmetric (+h, -h) zone to visualize the comatic flare tail
      const zoneCrossPts: Vector3[] = [];
      for (const frac of zoneFracs) {
        const rU = exitByOffset.get(frac * yMax);
        const rL = exitByOffset.get(-frac * yMax);
        if (!rU || !rL) continue;
        const m1 = rU.dy / rU.dx;
        const m2 = rL.dy / rL.dx;
        if (Math.abs(m1 - m2) < 1e-6) continue;
        const cx = (rL.oy - rU.oy + m1 * rU.ox - m2 * rL.ox) / (m1 - m2);
        const cy = rU.oy + m1 * (cx - rU.ox);
        if (Number.isFinite(cx) && Number.isFinite(cy)) {
          zoneCrossPts.push(new Vector3(cx, cy, 0));
          addMarkerDot(cx, cy, 0, 0.11 + 0.03 * frac, 0xfb7185);
        }
      }
      for (let i = 1; i < zoneCrossPts.length; i++) {
        addTube(zoneCrossPts[i - 1]!, zoneCrossPts[i]!, 0xfb7185, 0.042);
      }
      // Show focal-plane tangential coma measure Δy = 0.5*(y_U + y_L) - y_chief as an explicit vertical gauge
      const outerU = exitByOffset.get(yMax);
      const outerL = exitByOffset.get(-yMax);
      if (yChief !== null && outerU && outerL) {
        const yU = rayYAtX(outerU, xF);
        const yL = rayYAtX(outerL, xF);
        if (Number.isFinite(yU) && Number.isFinite(yL)) {
          const yMid = 0.5 * (yU + yL);
          addTube(new Vector3(xF, yChief, 0), new Vector3(xF, yMid, 0), 0xfef08a, 0.045);
          addTube(new Vector3(xF - 0.35, yMid, 0), new Vector3(xF + 0.35, yMid, 0), 0xfb7185, 0.045);
          addMarkerDot(xF, yMid, 0, 0.1, 0xfb7185);
        }
      }
    } else if (state.aberrationPreset === 'astigmatism') {
      const angleDeg = 18;
      const angle = (angleDeg * Math.PI) / 180;
      const dx = Math.cos(angle);
      const dy = Math.sin(angle);
      const astig = solveObliqueAstigmatismAndField(spec, angleDeg, WAVELENGTH_D_UM);
      const y0Chief = astig ? astig.chiefIncidentY0Cm : solveCenterChiefIncidentY0Cm(spec, angleDeg, WAVELENGTH_D_UM);
      const hMax = astigmatismFanHalfWidthCm(spec);
      // Narrow meridional fan around exact center chief ray (z = 0, cyan)
      for (const yOff of [-hMax, -0.5 * hMax, 0, 0.5 * hMax, hMax]) {
        traceAndDrawRay(
          { ox: -18, oy: y0Chief + yOff - 18 * Math.tan(angle), oz: 0, dx, dy, dz: 0 },
          spec,
          WAVELENGTH_D_UM,
          0x38bdf8,
          endX,
          0.042,
        );
      }
      // Narrow sagittal fan around exact center chief ray (z != 0, magenta)
      for (const zOff of [-hMax, -0.55 * hMax, 0.55 * hMax, hMax]) {
        traceAndDrawRay(
          { ox: -18, oy: y0Chief - 18 * Math.tan(angle), oz: zOff, dx, dy, dz: 0 },
          spec,
          WAVELENGTH_D_UM,
          0xe879f9,
          endX,
          0.042,
        );
      }
      // Exact Snell-traced orthogonal Tangential (F_T, cyan) and Sagittal (F_S, magenta) focal-line markers
      if (astig) {
        const ftPos = new Vector3(astig.tangential.x, astig.tangential.y, 0);
        const fsPos = new Vector3(astig.sagittal.x, astig.sagittal.y, 0);
        addMarkerDot(ftPos.x, ftPos.y, 0, 0.18, 0x38bdf8);
        addMarkerDot(fsPos.x, fsPos.y, 0, 0.18, 0xe879f9);
        // Tangential focal line extends along Z (perpendicular to XY meridional plane and chief ray);
        // Sagittal focal line lies in XY meridional plane perpendicular to the exit chief ray (-dy, dx, 0).
        const perpX = -astig.chiefExitDir.dy;
        const perpY = astig.chiefExitDir.dx;
        const sagHalfLen = 1.0;
        addTube(new Vector3(ftPos.x, ftPos.y, -1.25), new Vector3(ftPos.x, ftPos.y, 1.25), 0x38bdf8, 0.06);
        addTube(
          new Vector3(fsPos.x - sagHalfLen * perpX, fsPos.y - sagHalfLen * perpY, 0),
          new Vector3(fsPos.x + sagHalfLen * perpX, fsPos.y + sagHalfLen * perpY, 0),
          0xe879f9,
          0.06,
        );
        addTube(ftPos, fsPos, 0xfef08a, MARKER_STROKE_RADIUS_CM);
      }
    } else if (state.aberrationPreset === 'field-curvature') {
      const tPts: Vector3[] = [];
      const sPts: Vector3[] = [];
      const pPts: Vector3[] = [];
      const anglesDeg = [-20, -15, -10, -5, 0, 5, 10, 15, 20];
      for (const deg of anglesDeg) {
        const res = solveObliqueAstigmatismAndField(spec, deg, WAVELENGTH_D_UM);
        if (deg % 10 === 0) {
          const rad = (deg * Math.PI) / 180;
          const dx = Math.cos(rad);
          const dy = Math.sin(rad);
          const y0Chief = res ? res.chiefIncidentY0Cm : solveCenterChiefIncidentY0Cm(spec, deg, WAVELENGTH_D_UM);
          for (const dyRay of [-0.4, 0.4]) {
            traceAndDrawRay(
              { ox: -18, oy: y0Chief + dyRay - 18 * Math.tan(rad), oz: 0, dx, dy, dz: 0 },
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
          // Exact thick-lens spherical Petzval surface: 1/R_P = -((n - 1) / n) * (1/R1 - 1/R2)
          const xPetzval = solveThickLensPetzvalSurfaceX(spec, yRef, WAVELENGTH_D_UM);
          pPts.push(new Vector3(xPetzval, yRef, 0));

          addMarkerDot(ptT.x, ptT.y, 0, 0.15, 0xfbbf24);
          addMarkerDot(ptS.x, ptS.y, 0, 0.13, 0xe879f9);
        }
      }
      // Amber = Tangential (T) field surface
      for (let i = 1; i < tPts.length; i++) addTube(tPts[i - 1]!, tPts[i]!, 0xfbbf24, FIELD_CURVE_RADIUS_CM);
      // Magenta = Sagittal (S) field surface
      for (let i = 1; i < sPts.length; i++) addTube(sPts[i - 1]!, sPts[i]!, 0xe879f9, FIELD_CURVE_RADIUS_CM);
      // Cyan dashed = Exact thick-lens Petzval (P) surface (satisfies x_T < x_S < x_P < x_F2)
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
        traceAndDrawRay(res.incidentRay, spec, WAVELENGTH_D_UM, rayColor, xF + 2.5, 0.048);
        maxAbsY = Math.max(maxAbsY, Math.abs(res.yActualCm) + 1.0, Math.abs(res.yIdealCm) + 1.0);
        // Smaller focus dot (0.12 cm) ensures front-stop barrel contraction relative to the yellow ideal tick stays clearly visible
        addMarkerDot(xF, res.yActualCm, 0, 0.12, rayColor);

        if (Math.abs(deg) > 1) {
          // Exact paraxial ideal image height tick y_ideal = f_eff * tan(theta)
          addTube(
            new Vector3(xF - 0.55, res.yIdealCm, 0),
            new Vector3(xF + 0.55, res.yIdealCm, 0),
            0xfef08a,
            0.042,
          );
          if (Math.abs(res.yActualCm - res.yIdealCm) > 0.02) {
            addTube(
              new Vector3(xF, res.yIdealCm, 0),
              new Vector3(xF, res.yActualCm, 0),
              0xfef08a,
              0.048,
            );
          }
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
    markersGroup.clear();
    unitMarkerSphereGeo.dispose();
    markerMatCache.forEach((m) => m.dispose());
    markerMatCache.clear();
    lensMesh.geometry.dispose();
    glassMat.dispose();
    lensRimMesh.geometry.dispose();
    lensRimMat.dispose();
    focalPlaneDisc.geometry.dispose();
    (focalPlaneDisc.material as MeshBasicMaterial).dispose();
    for (const child of thickLabelsGroup.children) {
      const spriteMat = (child as { material?: { map?: { dispose: () => void }; dispose?: () => void } }).material;
      spriteMat?.map?.dispose();
      spriteMat?.dispose?.();
    }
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
