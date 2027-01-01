/**
 * Design tokens — the single source for colours and type in the film.
 *
 * Why this exists: before it, `#07111f` was written three times (CSS, the WebGL
 * clear colour, the Joule background), the vector colours `B/I/F` were literals
 * inside `MotorCanvas`, and the wire-diagram palette was 47 hex strings in
 * `WireDiagram`. The project contract says a colour must never be the only
 * carrier of meaning; that can only be *checked* if the palette is a named,
 * enumerable set instead of scattered literals.
 *
 * Rules:
 *   - Canvas renderers import from here; they must not write raw hex.
 *   - `src/styles.css` mirrors the stage background as `--bg` (so the DOM shell
 *     and the WebGL clear colour are one colour); `tokens.test.ts` fails if the
 *     two drift apart. Workbench-only DOM colours in `styles.css` are
 *     intentionally independent of the canvas palette.
 *   - Changing a token changes the film, so it invalidates keyframe approvals
 *     like any other source change.
 */

/**
 * Canvas font stack. One family everywhere, so the three scenes look like one
 * film — and every family in it is self-hosted (see `src/design/fonts.ts`), because
 * `context.font` silently falls back to whatever the host machine has and a
 * delivered frame must be reproducible on another machine.
 *
 * The generic fallbacks stay last as a last-resort safety net; a frame that
 * reaches them is a defect the keyframe gate should catch as inconsistent
 * typography, not a valid delivery.
 */
export const FONT_STACK = `"Inter Variable", "Noto Sans SC Variable", "Microsoft YaHei", "PingFang SC", sans-serif`;

/**
 * Mathematical serif stack for physics quantity symbols (GB/T 3100–3102 / ISO 80000):
 * scalar quantities in italic serif (I, R, U, P, Q, t), vector quantities in bold italic
 * (B, F, E), distinguishing serif italic `I` cleanly from sans-serif `|` / `l` / `1`.
 */
export const MATH_FONT_STACK = `"Times New Roman", "Cambria", "STIX Two Text", "Liberation Serif", Georgia, serif`;

/** `ctx.font` shorthand builder — the only legal way to set a canvas sans font. */
export function canvasFont(size: number, weight = 400, style: 'normal' | 'italic' = 'normal'): string {
  return `${style === 'italic' ? 'italic ' : ''}${weight} ${size}px ${FONT_STACK}`;
}

/** `ctx.font` builder for physics symbols/quantities in mathematical serif. */
export function canvasMathFont(size: number, weight = 700, style: 'italic' | 'normal' = 'italic'): string {
  return `${style === 'italic' ? 'italic ' : ''}${weight} ${size}px ${MATH_FONT_STACK}`;
}

export const COLORS = {
  /** Stage background / WebGL clear colour. */
  stageBg: '#07111f',
  /** Joule plot background (one step lighter so the conductor reads as a vessel). */
  joulePlotBg: '#07101c',
  /** Primary text on the stage. */
  textPrimary: '#e8eef8',
  /** Secondary text / captions. */
  textSecondary: '#9aabc4',
  /** Tertiary text / footnotes. */
  textTertiary: '#7d8fa6',
  /** Teacher watermark text. */
  watermarkText: '#efe6d8',

  /** Teaching path / effective resistance. Never heat, never electron speed. */
  activePath: '#ff2244',
  /** Wire that is not carrying the measured path. */
  /** Metal conductor body. */
  metalHighlight: '#f8fafc',
  metalShadow: '#1e293b',

  /** Magnetic field B. */
  vectorB: '#4ade80',
  /** Current I. */
  vectorI: '#facc15',
  /** Force F. */
  vectorF: '#c084fc',

  /** Electron drift marker (Joule). */
  electron: '#38bdf8',
  /** Ion core, cold state. */
  ionCold: '#3b5bd6',
  /** Ion core, hot state. */
  ionHot: '#f0623a',

  /** Motor coil halves. */
  coilRed: '#ff4444',
  coilBlue: '#3b82f6',
  /** Motor magnet poles. */
  poleNorth: '#dc2626',
  poleSouth: '#2859d6',
  /** Commutator segments. */
  commutatorRed: '#f97316',
  commutatorBlue: '#2563eb',

  /** Carbon brushes resting on the commutator. */
  brushFace: '#10b981',
  brushTop: '#34d399',
  brushEdge: '#064e3b',
  /** Soft-iron core inside the coil and the shaft it turns on. */
  ironCore: '#8b96a7',
  ironCoreTop: '#b3bcc9',
  ironCoreEdge: '#3b4553',
  shaft: '#6b7787',

  /** Feedback states. */
  success: '#7ee8c5',
  warning: '#fbbf24',
  danger: '#f87171',

  /** Drude interactive Joule simulation palette (ADR-045 standalone). */
  drudeBg: '#060b14',
  drudeElectron: '#22f3ff',
  drudeTracer: '#fde047',
  drudeSpark: '#fff7ed',
} as const;

export type ColorName = keyof typeof COLORS;

/** Numeric 0–255 RGB, for canvas gradient stops. */
export function rgb(color: ColorName | string): { r: number; g: number; b: number } {
  const hex = color in COLORS ? COLORS[color as ColorName] : color;
  if (!/^#[0-9a-fA-F]{6}$/.test(hex)) throw new Error(`Not a 6-digit hex colour: ${hex}`);
  return {
    r: parseInt(hex.slice(1, 3), 16),
    g: parseInt(hex.slice(3, 5), 16),
    b: parseInt(hex.slice(5, 7), 16),
  };
}

/** `rgba()` string from a token, for fills that need alpha. */
export function rgba(color: ColorName | string, alpha: number): string {
  const { r, g, b } = rgb(color);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/**
 * Joule ion colour for an absolute heat level in [0, 1].
 *
 * The endpoints are the declared `ionCold` / `ionHot` tokens. Interpolation
 * runs in OKLab — Björn Ottosson's public-domain perceptual space — not raw
 * sRGB: a straight RGB lerp between blue and orange sags in perceived
 * lightness, so a hotter ion could momentarily look *darker* than a cooler
 * one. In OKLab, lightness is linear in the mix, so "hotter is brighter"
 * holds at every pixel (docs/05 G8: the visual encoding must be monotonic in
 * the physical quantity it stands for).
 */
function srgbChannelToLinear(channel: number): number {
  const c = channel / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

function linearChannelToSrgb(channel: number): number {
  const c = channel <= 0.0031308 ? channel * 12.92 : 1.055 * channel ** (1 / 2.4) - 0.055;
  return Math.round(Math.min(1, Math.max(0, c)) * 255);
}

function srgbToOklab(rgb255: { r: number; g: number; b: number }): { L: number; a: number; b: number } {
  const r = srgbChannelToLinear(rgb255.r);
  const g = srgbChannelToLinear(rgb255.g);
  const b = srgbChannelToLinear(rgb255.b);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return {
    L: 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    a: 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    b: 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  };
}

function oklabToSrgb255(lab: { L: number; a: number; b: number }): { r: number; g: number; b: number } {
  const l = (lab.L + 0.3963377774 * lab.a + 0.2158037573 * lab.b) ** 3;
  const m = (lab.L - 0.1055613458 * lab.a - 0.0638541728 * lab.b) ** 3;
  const s = (lab.L - 0.0894841775 * lab.a - 1.291485548 * lab.b) ** 3;
  return {
    r: linearChannelToSrgb(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
    g: linearChannelToSrgb(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
    b: linearChannelToSrgb(-0.0041960865 * l - 0.7034186147 * m + 1.707614701 * s),
  };
}

const ION_COLD_LAB = srgbToOklab(rgb(COLORS.ionCold));
const ION_HOT_LAB = srgbToOklab(rgb(COLORS.ionHot));

export function heatIonRgb(level: number): { r: number; g: number; b: number } {
  if (!Number.isFinite(level)) throw new RangeError('heat level must be finite');
  const clamped = Math.min(1, Math.max(0, level));
  return oklabToSrgb255({
    L: ION_COLD_LAB.L + (ION_HOT_LAB.L - ION_COLD_LAB.L) * clamped,
    a: ION_COLD_LAB.a + (ION_HOT_LAB.a - ION_COLD_LAB.a) * clamped,
    b: ION_COLD_LAB.b + (ION_HOT_LAB.b - ION_COLD_LAB.b) * clamped,
  });
}

type Rgb255 = { r: number; g: number; b: number };
type Oklab = { L: number; a: number; b: number };

export type DrudeIonColors = {
  core: Rgb255;
  dark: Rgb255;
  highlight: Rgb255;
  glow: Rgb255;
};

type DrudeRampAnchor = {
  t: number;
  core: Oklab;
  dark: Oklab;
  highlight: Oklab;
  glow: Oklab;
};

const DRUDE_RAMP_ANCHORS: readonly DrudeRampAnchor[] = [
  {
    t: 0.0,
    core: srgbToOklab(rgb('#2563eb')),
    dark: srgbToOklab(rgb('#0f1d4a')),
    highlight: srgbToOklab(rgb('#bfdbfe')),
    glow: srgbToOklab(rgb('#3b82f6')),
  },
  {
    t: 0.30,
    core: srgbToOklab(rgb('#6d28d9')),
    dark: srgbToOklab(rgb('#2e1065')),
    highlight: srgbToOklab(rgb('#ddd6fe')),
    glow: srgbToOklab(rgb('#8b5cf6')),
  },
  {
    t: 0.55,
    core: srgbToOklab(rgb('#db2777')),
    dark: srgbToOklab(rgb('#500724')),
    highlight: srgbToOklab(rgb('#fbcfe8')),
    glow: srgbToOklab(rgb('#f43f5e')),
  },
  {
    t: 0.80,
    core: srgbToOklab(rgb('#ef233c')),
    dark: srgbToOklab(rgb('#7f0c1d')),
    highlight: srgbToOklab(rgb('#ffd6d6')),
    glow: srgbToOklab(rgb('#ff3b30')),
  },
  {
    t: 1.0,
    core: srgbToOklab(rgb('#ff2222')),
    dark: srgbToOklab(rgb('#7a0912')),
    highlight: srgbToOklab(rgb('#fff3c4')),
    glow: srgbToOklab(rgb('#ff4d1a')),
  },
];

function lerpOklab(a: Oklab, b: Oklab, u: number): Rgb255 {
  return oklabToSrgb255({
    L: a.L + (b.L - a.L) * u,
    a: a.a + (b.a - a.a) * u,
    b: a.b + (b.b - a.b) * u,
  });
}

/**
 * High-saturation 5-anchor thermal palette for the standalone Drude Joule
 * simulation: deep cobalt blue (cold) -> electric violet -> vivid magenta ->
 * bright crimson -> blazing red with warm gold highlight and deep crimson shade.
 */
export function drudeIonPalette(level: number): DrudeIonColors {
  if (!Number.isFinite(level)) throw new RangeError('heat level must be finite');
  const clamped = Math.min(1, Math.max(0, level));

  let left = DRUDE_RAMP_ANCHORS[0]!;
  let right = DRUDE_RAMP_ANCHORS[DRUDE_RAMP_ANCHORS.length - 1]!;
  for (let i = 0; i < DRUDE_RAMP_ANCHORS.length - 1; i += 1) {
    const a = DRUDE_RAMP_ANCHORS[i]!;
    const b = DRUDE_RAMP_ANCHORS[i + 1]!;
    if (clamped >= a.t && clamped <= b.t) {
      left = a;
      right = b;
      break;
    }
  }
  const span = right.t - left.t;
  const u = span > 0 ? (clamped - left.t) / span : 0;

  return {
    core: lerpOklab(left.core, right.core, u),
    dark: lerpOklab(left.dark, right.dark, u),
    highlight: lerpOklab(left.highlight, right.highlight, u),
    glow: lerpOklab(left.glow, right.glow, u),
  };
}

/**
 * Okabe-Ito (2008) color-vision-deficiency (CVD) safe categorical palette
 * for multi-vector physics overlays (forces, fields, velocities, currents).
 * Kept as a dedicated named set distinct from legacy scene tokens so approved
 * keyframes never shift while new lessons inherit CVD-safe vector semantics.
 */
export const OKABE_ITO_VECTORS = {
  blue: '#0072b2',
  skyBlue: '#56b4e9',
  bluishGreen: '#009e73',
  yellow: '#f0e442',
  orange: '#e69f00',
  vermilion: '#d55e00',
  reddishPurple: '#cc79a7',
} as const;

type DivergingAnchor = {
  readonly t: number;
  readonly lab: Oklab;
};

/**
 * Fabio Crameri `vik` diverging scientific colormap anchors (MIT / CC0 reference),
 * interpolated in OKLab for perceptual uniformity, CVD legibility, and symmetric
 * luminance peaking at neutral zero (`signedValue = 0`):
 *   -1.0 (negative potential / cold delta / S-pole bias) -> deep cobalt blue
 *    0.0 (neutral zero reference)                        -> warm off-white
 *   +1.0 (positive potential / hot delta / N-pole bias)  -> deep iron-oxide red
 */
const CRAMERI_VIK_ANCHORS: readonly DivergingAnchor[] = [
  { t: -1.0, lab: srgbToOklab(rgb('#001260')) },
  { t: -0.5, lab: srgbToOklab(rgb('#3c78b4')) },
  { t: 0.0, lab: srgbToOklab(rgb('#eae6e1')) },
  { t: 0.5, lab: srgbToOklab(rgb('#be6a3a')) },
  { t: 1.0, lab: srgbToOklab(rgb('#601200')) },
];

/**
 * Perceptually uniform diverging colormap (`Fabio Crameri vik` in OKLab) for
 * signed physical scalar fields in `[-1, 1]` (electric potential, charge density,
 * signed temperature delta, signed torque/force bias).
 */
export function divergingFieldRgb(signedValue: number): Rgb255 {
  if (!Number.isFinite(signedValue)) throw new RangeError('signed field value must be finite');
  const clamped = Math.min(1, Math.max(-1, signedValue));

  let left = CRAMERI_VIK_ANCHORS[0]!;
  let right = CRAMERI_VIK_ANCHORS[CRAMERI_VIK_ANCHORS.length - 1]!;
  for (let i = 0; i < CRAMERI_VIK_ANCHORS.length - 1; i += 1) {
    const a = CRAMERI_VIK_ANCHORS[i]!;
    const b = CRAMERI_VIK_ANCHORS[i + 1]!;
    if (clamped >= a.t && clamped <= b.t) {
      left = a;
      right = b;
      break;
    }
  }
  const span = right.t - left.t;
  const u = span > 0 ? (clamped - left.t) / span : 0;
  return lerpOklab(left.lab, right.lab, u);
}

/**
 * Single source of truth for classroom back-row legible 3D-projected badges (N/S/+/-).
 * Fixed logical pixels inside the 1920x1080 stage (ADR-076). Never shrink per-badge in a scene.
 */
export const CLASSROOM_BADGE = {
  size: 54,
  paddingX: 12,
  fontSize: 32,
  borderWidth: 3,
  /** Pixel gap below a 3D bottom-face anchor when using `translate(-50%, ${anchorGapPx}px)`. */
  anchorGapPx: 6,
} as const;

/**
 * Classroom back-row legible UI surface/border/disabled tokens (WCAG AA+ on dark stage).
 * Avoid multiplying muted grey text by low `opacity` — use explicit single-layer colours.
 */
export const UI_CLASSROOM = {
  tier1Accent: '#38bdf8',
  tier2Accent: '#facc15',
  textPrimary: '#eef4fb',
  textSecondary: '#cbd5e1',
  borderSubtle: 'rgba(148, 163, 184, 0.36)',
  borderStrong: 'rgba(148, 163, 184, 0.48)',
  disabledText: '#9fb0c6',
  disabledBg: 'rgba(15, 23, 42, 0.72)',
  disabledBorder: 'rgba(148, 163, 184, 0.46)',
} as const;

/**
 * Three-tier logical typography & touch-target floors inside the 1920x1080 classroom canvas:
 *   - Stage readouts / hints are read from the back row (7-9 m) even under 720p projection scaling.
 *   - Control bar labels are operated close-up on interactive whiteboards (touch height >= 40-44px).
 *   - 2D canvas labels must never drop below `canvasSymbolMin` so circuit/ruler symbols stay sharp.
 */
export const CLASSROOM_TYPE_SCALE = {
  stageReadoutTitlePx: 19,
  stageReadoutBodyPx: 18,
  stageReadoutSubPx: 16,
  stageHintPx: 17,
  controlBarFontPx: 16,
  controlTouchHeightPx: 40,
  canvasSymbolMinPx: 14,
} as const;
