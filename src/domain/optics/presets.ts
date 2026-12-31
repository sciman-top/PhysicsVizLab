/**
 * Single source of truth for convex-lens optical bench geometry, SMD F-LED layout,
 * "1"-shaped occluder geometry, standard teaching presets, occlusion presets,
 * and backwards-compatible URL parameter parsing.
 *
 * Pure domain module: zero DOM / Canvas / React / Three.js dependencies.
 */

export const BENCH_MIN_X_CM = -50;
export const BENCH_MAX_X_CM = 50;
/** Safe optical-bench carriage center limits (2 cm clearance from each end cap). */
export const BENCH_SAFE_MIN_X_CM = BENCH_MIN_X_CM + 2;
export const BENCH_SAFE_MAX_X_CM = BENCH_MAX_X_CM - 2;
/** Maximum |v| distance (cm) within which Mode A renders the 3D spatial image indicator. */
export const SPATIAL_IMAGE_MAX_DIST_CM = 65;
export const SCREEN_SIZE_CM = 16;
export const SCREEN_HALF_SIZE_CM = SCREEN_SIZE_CM / 2;

export const DEFAULT_FOCAL_LENGTH_CM = 10;
export const MIN_FOCAL_LENGTH_CM = 1.4;
export const MAX_FOCAL_LENGTH_CM = 25;
/**
 * Mode A optical-bench focal-length domain (slider grid). scene.json `inputs.focalLengthCm` declares the
 * wider cross-mode 1.4–25 cm range because the Mode B eyeball experience uses f <= 2.2 cm.
 */
export const BENCH_FOCAL_MIN_CM = 5;
export const BENCH_FOCAL_MAX_CM = 20;
export const BENCH_FOCAL_STEP_CM = 0.5;

export const DEFAULT_LENS_RADIUS_CM = 5.0;
/** Classroom finite black half-card dimensions (cm), shared by CPU/GPU/3D occlusion predicates. */
export const HALF_CARD_HEIGHT_CM = 10.2;
export const HALF_CARD_HALF_WIDTH_CM = HALF_CARD_HEIGHT_CM * 0.5;
/** Adjustable square occluder card size range (cm) for Mode A "挡板". */
export const MIN_OCCLUDER_CARD_SIZE_CM = 2.0;
export const MAX_OCCLUDER_CARD_SIZE_CM = 12.0;
export const DEFAULT_OCCLUDER_CARD_SIZE_CM = 10.2;
export const OCCLUDER_CARD_SIZE_STEP_CM = 0.2;
export const DEFAULT_OBJECT_DISTANCE_CM = 25;
export const MIN_OBJECT_DISTANCE_CM = 2.0;
export const MAX_OBJECT_DISTANCE_CM = 50.0;

export const DEFAULT_SCREEN_DISTANCE_CM = 16.5;
export const MIN_SCREEN_DISTANCE_CM = 6.0;
export const MAX_SCREEN_DISTANCE_CM = 55.0;

export const CANDLE_DEFAULT_WAX_HEIGHT_CM = 4.6;
export const CANDLE_FLAME_HEIGHT_CM = 4.4;
export const CANDLE_FLAME_MAX_RADIUS_CM = 0.72;
/** "center-axis" (三心共轴) base height: flame center sits on the optical axis (y = 0), flame spans [-2.2, +2.2] cm. */
export const CANDLE_CENTER_AXIS_BASE_Y_CM = -(CANDLE_DEFAULT_WAX_HEIGHT_CM + CANDLE_FLAME_HEIGHT_CM * 0.5);

/** Source Mipmap texture physical coverage width ([-12, +12] cm). */
export const SOURCE_TEXTURE_WORLD_WIDTH_CM = 24.0;
export const SOURCE_TEXTURE_RESOLUTION = 256;
export const SOURCE_TEXTURE_MAX_LOD = 6.0;

/** Mode B sphere physical constants (never silently scaled to fake states). */
export const SPHERE_RADIUS_CM = 3.0;
export const SPHERE_CLEARANCE_CM = 0.5;
export const SPHERE_MIN_U_CM = SPHERE_RADIUS_CM + SPHERE_CLEARANCE_CM;

/** Mode C 3D main convex lens radius (cm), shared by presets, humanEyeEngine, eyeViewingLensRig & EyeViewingPanels. */
export const EYE_VIEWING_MAIN_LENS_RADIUS_CM = 4.4;

/** Mode C eye-viewing geometric clearance constants (shared by state, 3D drag & presets). */
export const EYE_VIEWING_MIN_GLASSES_TO_EYE_CM = 1.4;

export function computeEyeViewingMinGlassesGapCm(
  lensFocalLengthCm: number,
  mainLensRadiusCm = EYE_VIEWING_MAIN_LENS_RADIUS_CM,
): number {
  const safeF = Math.max(3, Number.isFinite(lensFocalLengthCm) ? lensFocalLengthCm : 10);
  const mainHalfThick = Math.min(2.1, 0.14 + (mainLensRadiusCm * mainLensRadiusCm) / Math.max(4.5, 2 * safeF));
  return Number(Math.max(1.7, mainHalfThick + 0.72 + 0.15).toFixed(2));
}

export function computeEyeViewingMinEyeXCm(
  lensFocalLengthCm: number,
  glassesEnabled: boolean,
  mainLensRadiusCm = EYE_VIEWING_MAIN_LENS_RADIUS_CM,
): number {
  if (!glassesEnabled) return 3;
  const minGap = computeEyeViewingMinGlassesGapCm(lensFocalLengthCm, mainLensRadiusCm);
  return Number(Math.max(3.1, minGap + EYE_VIEWING_MIN_GLASSES_TO_EYE_CM).toFixed(2));
}

export type SourceKind = 'f-led' | 'candle' | 'point-bulb' | 'uniform-disk';
export type ScreenMaterialKind = 'black-matte' | 'white-matte' | 'frosted-glass';
export type RayDisplayLevel = 0 | 1 | 2 | 3 | 4 | 5;

export interface LedChipCoord {
  /** Vertical offset above optical axis (cm). */
  readonly y: number;
  /** Lateral offset perpendicular to optical axis (cm, +z faces front viewer). */
  readonly z: number;
  readonly radiusCm: number;
}

/**
 * 23 coplanar SMD LED chips arranged in a crisp asymmetric "F" pattern.
 * Viewed from the +Z/+X front-right classroom camera looking at the emitting +X face:
 *   - Left side of the board is +Z, right side is -Z.
 *   - Vertical stem sits at z = +0.90 cm, top & middle bars extend toward -Z (to -1.08 cm),
 *     so the letter reads as a properly oriented "F" (not mirrored).
 *   - Height spans [0.20, 3.35] cm (safely inside the 5.0 cm lens radius so the parallel ray hits glass).
 */
export const F_LED_CHIP_RADIUS_CM = 0.14;
/** Half side length of each square SMD F-LED chip (cm), matching GPU shader & 3D mesh. */
export const F_LED_CHIP_HALF_SIDE_CM = 0.165;
/** Vertical midpoint of the F-LED chip array (cm): (0.20 + 3.35) / 2. */
export const F_LED_CENTER_Y_CM = 1.775;
/** Vertical half-span of the F-LED chip array (cm): (3.35 - 0.20) / 2. */
export const F_LED_HALF_SPAN_CM = 1.575;
/** Unified 3-layer point-bulb visual radii (cm) shared by 3D object, screen shader, lens shader & CPU model. */
export const POINT_BULB_CORE_RADIUS_CM = 0.26;
export const POINT_BULB_HALO_RADIUS_CM = 0.54;
export const POINT_BULB_AURA_RADIUS_CM = 0.86;
export const F_LED_CHIPS: readonly LedChipCoord[] = [
  // Vertical stem (10 chips, z = +0.90, y = 0.20 .. 3.35 step 0.35)
  { y: 0.2, z: 0.9, radiusCm: F_LED_CHIP_RADIUS_CM },
  { y: 0.55, z: 0.9, radiusCm: F_LED_CHIP_RADIUS_CM },
  { y: 0.9, z: 0.9, radiusCm: F_LED_CHIP_RADIUS_CM },
  { y: 1.25, z: 0.9, radiusCm: F_LED_CHIP_RADIUS_CM },
  { y: 1.6, z: 0.9, radiusCm: F_LED_CHIP_RADIUS_CM },
  { y: 1.95, z: 0.9, radiusCm: F_LED_CHIP_RADIUS_CM },
  { y: 2.3, z: 0.9, radiusCm: F_LED_CHIP_RADIUS_CM },
  { y: 2.65, z: 0.9, radiusCm: F_LED_CHIP_RADIUS_CM },
  { y: 3.0, z: 0.9, radiusCm: F_LED_CHIP_RADIUS_CM },
  { y: 3.35, z: 0.9, radiusCm: F_LED_CHIP_RADIUS_CM },
  // Top horizontal bar (7 chips, y = 3.35, extending rightwards toward -Z)
  { y: 3.35, z: 0.58, radiusCm: F_LED_CHIP_RADIUS_CM },
  { y: 3.35, z: 0.3, radiusCm: F_LED_CHIP_RADIUS_CM },
  { y: 3.35, z: 0.02, radiusCm: F_LED_CHIP_RADIUS_CM },
  { y: 3.35, z: -0.26, radiusCm: F_LED_CHIP_RADIUS_CM },
  { y: 3.35, z: -0.54, radiusCm: F_LED_CHIP_RADIUS_CM },
  { y: 3.35, z: -0.82, radiusCm: F_LED_CHIP_RADIUS_CM },
  { y: 3.35, z: -1.08, radiusCm: F_LED_CHIP_RADIUS_CM },
  // Middle horizontal bar (6 chips, y = 1.95, extending rightwards toward -Z)
  { y: 1.95, z: 0.58, radiusCm: F_LED_CHIP_RADIUS_CM },
  { y: 1.95, z: 0.3, radiusCm: F_LED_CHIP_RADIUS_CM },
  { y: 1.95, z: 0.02, radiusCm: F_LED_CHIP_RADIUS_CM },
  { y: 1.95, z: -0.26, radiusCm: F_LED_CHIP_RADIUS_CM },
  { y: 1.95, z: -0.54, radiusCm: F_LED_CHIP_RADIUS_CM },
  { y: 1.95, z: -0.82, radiusCm: F_LED_CHIP_RADIUS_CM },
];

/**
 * Single source of truth for the classroom black "1"-shaped perforated occluder centered at (y = 0, z = 0).
 * Shared strictly by CPU `isPointOccluded` (`apertureIntegration.ts`), GPU `isOccluded` (`screenApertureShader.ts`),
 * and the 3D apparatus mesh (`opticalBenchBuilder.ts`):
 *   - 12.4 × 12.4 cm opaque black plate (exceeds the 10.0 cm lens diameter so collimated beams never leak around the outer frame)
 *     with a 2.65 cm circular window cutout
 *   - Pointed-top "1" anchored to the bottom of the circular window, with vertical stem
 *     z ∈ [-0.23, +0.23] peaking sharply at (z = -0.23, y = 2.12), and top-left diagonal serif
 *     sloping straight from the apex (-0.23, 2.12) down to (+0.98, 1.22).
 */
export const ONE_OCCLUDER_SPEC = {
  plateHalfWidthCm: 6.2,
  plateHalfHeightCm: 6.2,
  holeRadiusCm: 2.65,
  stemHalfWidthCm: 0.23,
  stemBottomYCm: -2.7,
  stemTopYCm: 2.12,
  serifStartZCm: 0.23,
  serifTipZCm: 0.98,
  serifTopYCm: 2.12,
  serifTipYCm: 1.22,
  serifThicknessCm: 0.34,
} as const;

export interface StandardRegimePreset {
  readonly id: 'u_gt_2f' | 'u_eq_2f' | 'f_lt_u_lt_2f' | 'u_eq_f' | 'u_lt_f';
  readonly label: string;
  readonly shortLabel: string;
  readonly focalLengthCm: number;
  readonly objectDistanceCm: number;
  readonly screenDistanceCm: number;
  readonly application: string;
}

export const STANDARD_REGIME_PRESETS: readonly StandardRegimePreset[] = [
  {
    id: 'u_gt_2f',
    label: 'u > 2f · 倒立缩小实像',
    shortLabel: 'u > 2f (照相机)',
    focalLengthCm: 10,
    objectDistanceCm: 30,
    screenDistanceCm: 15,
    application: '照相机',
  },
  {
    id: 'u_eq_2f',
    label: 'u = 2f · 倒立等大实像',
    shortLabel: 'u = 2f (测焦距)',
    focalLengthCm: 10,
    objectDistanceCm: 20,
    screenDistanceCm: 20,
    application: '测焦距',
  },
  {
    id: 'f_lt_u_lt_2f',
    label: 'f < u < 2f · 倒立放大实像',
    shortLabel: 'f < u < 2f (投影仪)',
    focalLengthCm: 10,
    objectDistanceCm: 15,
    screenDistanceCm: 30,
    application: '投影仪',
  },
  {
    id: 'u_eq_f',
    label: 'u = f · 不成像（平行光）',
    shortLabel: 'u = f (平行光)',
    focalLengthCm: 10,
    objectDistanceCm: 10,
    screenDistanceCm: 20,
    application: '探照灯',
  },
  {
    id: 'u_lt_f',
    label: 'u < f · 正立放大虚像',
    shortLabel: 'u < f (放大镜)',
    focalLengthCm: 10,
    objectDistanceCm: 6,
    screenDistanceCm: 20,
    application: '放大镜',
  },
];

export type OcclusionPresetId = 'A' | 'A2' | 'B1' | 'B2' | 'B3';

export interface OcclusionPreset {
  readonly id: OcclusionPresetId;
  readonly label: string;
  readonly description: string;
  readonly focalLengthCm: number;
  readonly sourceKind: SourceKind;
  readonly collimatedParallel: boolean;
  readonly objectDistanceCm: number;
  readonly sourceDiameterCm: number;
  readonly occluderKind: 'half-lens-top' | 'one-shape';
  /** Signed x coordinate of the occluder (cm): 0 = lens plane, <0 = left, >0 = right. */
  readonly occluderXCm: number;
  readonly screenDistanceCm: number;
}

/**
 * Five physically decoupled occlusion presets (v2.3.1):
 * - A: Half-lens opaque card at x = 0 (complete image, ~50% irradiance)
 * - A2: Half-lens opaque card between source and lens (partial blind-zone occlusion)
 * - B1: Left-side "1" occluder at 2f (-20 cm) with wide D=12 cm backlight at u=25 cm and initial screen at 30 cm (snap to 20 cm for sharp 1x inverted black shadow)
 * - B2: Right-side "1" occluder soft shadow (at x_o = f with wide D=12 cm backlight filling the 2R=10 cm lens,
 *   the lens-aperture penumbra blurs the glyph into a symmetric soft shadow)
 * - B3: External collimated parallel backlight (M = 1 - x_s/f, independent of u_occ)
 */
export const OCCLUSION_PRESETS: Readonly<Record<OcclusionPresetId, OcclusionPreset>> = {
  A: {
    id: 'A',
    label: 'A · 半遮挡透镜',
    description: '黑卡纸紧贴透镜遮住上半部：像依然完整；理想对称孔径、均匀照明下总通量约减半',
    focalLengthCm: 10,
    sourceKind: 'f-led',
    collimatedParallel: false,
    objectDistanceCm: 20,
    sourceDiameterCm: 4,
    occluderKind: 'half-lens-top',
    occluderXCm: 0,
    screenDistanceCm: 20,
  },
  A2: {
    id: 'A2',
    label: 'A2 · 残缺遮挡',
    description: '挡板移至物与透镜之间：落入灰暗盲区的物点光线被全挡，光屏呈现残缺的像',
    focalLengthCm: 10,
    sourceKind: 'f-led',
    collimatedParallel: false,
    objectDistanceCm: 20,
    sourceDiameterCm: 4,
    occluderKind: 'half-lens-top',
    occluderXCm: -11,
    screenDistanceCm: 20,
  },
  B1: {
    id: 'B1',
    label: 'B1 · 1字屏',
    description: '宽幅均匀背光在 u=25 cm，“1”字屏在 -20 cm（2f），黑光屏在 +30 cm（可点击对焦剪影至 20 cm 清晰实像）',
    focalLengthCm: 10,
    sourceKind: 'uniform-disk',
    collimatedParallel: false,
    objectDistanceCm: 25,
    sourceDiameterCm: 12,
    occluderKind: 'one-shape',
    occluderXCm: -20,
    screenDistanceCm: 30,
  },
  B2: {
    id: 'B2',
    label: 'B2 · 右侧软阴影',
    description: '“1”字屏置于透镜右侧：宽幅背光的半影把“1”字笔画糊开，光屏呈现板面的对称软阴影（锐利字形影见 B1）',
    focalLengthCm: 10,
    sourceKind: 'uniform-disk',
    collimatedParallel: false,
    objectDistanceCm: 20,
    sourceDiameterCm: 12,
    occluderKind: 'one-shape',
    occluderXCm: 10,
    screenDistanceCm: 30,
  },
  B3: {
    id: 'B3',
    label: 'B3 · 平行准直背景',
    description: '外部无穷远平行光照明：阴影倍率 M = 1 - x_s/f，在 x_s = f 处汇聚为焦点',
    focalLengthCm: 10,
    sourceKind: 'uniform-disk',
    collimatedParallel: true,
    objectDistanceCm: 40,
    sourceDiameterCm: 12,
    occluderKind: 'one-shape',
    occluderXCm: -10,
    screenDistanceCm: 20,
  },
};

export interface ConvexLensUrlConfig {
  readonly focalLengthCm: number;
  readonly objectDistanceCm: number;
  readonly screenDistanceCm: number;
  readonly rayDisplayLevel: RayDisplayLevel;
  readonly sourceKind: SourceKind;
  readonly screenMaterial: ScreenMaterialKind;
}

function clampNum(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

/**
 * Clamps onto the Mode A bench focal-length domain and snaps to the 0.5 cm slider grid.
 * URL entry always lands in Mode A, and a 0.1-stepped Mode B focal length must not leak an
 * off-grid value into Mode A (it would make `u = 2f` unreachable on the 0.5-stepped object slider).
 */
export function snapBenchFocalLengthCm(focalLengthCm: number): number {
  if (!Number.isFinite(focalLengthCm)) return DEFAULT_FOCAL_LENGTH_CM;
  const clamped = clampNum(focalLengthCm, BENCH_FOCAL_MIN_CM, BENCH_FOCAL_MAX_CM);
  return Number((Math.round(clamped / BENCH_FOCAL_STEP_CM) * BENCH_FOCAL_STEP_CM).toFixed(2));
}

function parseFiniteParam(params: URLSearchParams, key: string): number | null {
  const raw = params.get(key);
  if (raw === null || raw.trim() === '') return null;
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? parsed : null;
}

function parseBoolParam(params: URLSearchParams, key: string): boolean | null {
  const raw = params.get(key);
  if (raw === null) return null;
  const norm = raw.trim().toLowerCase();
  if (norm === '1' || norm === 'true' || norm === 'on') return true;
  if (norm === '0' || norm === 'false' || norm === 'off') return false;
  return null;
}

/**
 * Parse both legacy 2D URL params (`f`, `u`, `v`, `rays`, `cone`) and new params.
 *
 * Historical contract (v2.3.1 Section 1.1):
 * - `v` initializes `screenDistanceCm` only; physical image distance is ALWAYS computed from `(f, u)`.
 * - When `f`, `u`, and `v` are all omitted/invalid, `screenDistanceCm` uses `DEFAULT_SCREEN_DISTANCE_CM` (16.5 cm,
 *   matching `scene.json` and the 0.5 cm slider grid).
 * - When `f` or `u` is explicitly supplied with `v` omitted and `u > f`, `screenDistanceCm` snaps to the exact
 *   conjugate image distance clamped to [6, 55] cm.
 * - `rays` & `cone` map deterministically into the 5-level `rayDisplayLevel`.
 */
export function parseConvexLensUrlParams(params: URLSearchParams): ConvexLensUrlConfig {
  const rawF = parseFiniteParam(params, 'f');
  const hasValidF = rawF !== null && rawF > 0;
  const focalLengthCm = hasValidF ? snapBenchFocalLengthCm(rawF) : DEFAULT_FOCAL_LENGTH_CM;

  const rawSource = params.get('source')?.trim() ?? null;
  const sourceKind: SourceKind =
    rawSource === 'candle' ||
    rawSource === 'point-bulb' ||
    rawSource === 'uniform-disk' ||
    rawSource === 'f-led'
      ? rawSource
      : 'candle';

  const rawU = parseFiniteParam(params, 'u');
  const hasValidU = rawU !== null && rawU > 0;
  const objectDistanceCm = hasValidU
    ? clampNum(rawU, MIN_OBJECT_DISTANCE_CM, MAX_OBJECT_DISTANCE_CM)
    : sourceKind === 'point-bulb'
      ? focalLengthCm
      : DEFAULT_OBJECT_DISTANCE_CM;

  const rawV = parseFiniteParam(params, 'v');
  let screenDistanceCm: number;
  if (rawV !== null && rawV > 0) {
    screenDistanceCm = clampNum(rawV, MIN_SCREEN_DISTANCE_CM, MAX_SCREEN_DISTANCE_CM);
  } else if (!hasValidF && !hasValidU) {
    screenDistanceCm = DEFAULT_SCREEN_DISTANCE_CM;
  } else if (objectDistanceCm > focalLengthCm + 1e-6) {
    const exactV = (objectDistanceCm * focalLengthCm) / (objectDistanceCm - focalLengthCm);
    screenDistanceCm = clampNum(exactV, MIN_SCREEN_DISTANCE_CM, MAX_SCREEN_DISTANCE_CM);
  } else {
    screenDistanceCm = DEFAULT_SCREEN_DISTANCE_CM;
  }

  const rawLevel = parseFiniteParam(params, 'rayLevel');
  let rayDisplayLevel: RayDisplayLevel;
  if (rawLevel !== null && Number.isInteger(rawLevel) && rawLevel >= 0 && rawLevel <= 5) {
    rayDisplayLevel = rawLevel as RayDisplayLevel;
  } else {
    const raysParam = parseBoolParam(params, 'rays');
    const coneParam = parseBoolParam(params, 'cone');
    if (raysParam === null && coneParam === null) {
      rayDisplayLevel = 1;
    } else {
      const raysOn = raysParam ?? true;
      const coneOn = coneParam ?? false;
      if (raysOn && coneOn) rayDisplayLevel = 4;
      else if (raysOn && !coneOn) rayDisplayLevel = 2;
      else if (!raysOn && coneOn) rayDisplayLevel = 3;
      else rayDisplayLevel = 0;
    }
  }

  const rawScreenMat = params.get('screen')?.trim() ?? null;
  const screenMaterial: ScreenMaterialKind =
    rawScreenMat === 'frosted-glass' || rawScreenMat === 'white-matte' || rawScreenMat === 'black-matte'
      ? rawScreenMat
      : 'black-matte';

  return {
    focalLengthCm,
    objectDistanceCm,
    screenDistanceCm,
    rayDisplayLevel,
    sourceKind,
    screenMaterial,
  };
}
