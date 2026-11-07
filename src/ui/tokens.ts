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
 * film — and every family in it is self-hosted (see `src/ui/fonts.ts`), because
 * `context.font` silently falls back to whatever the host machine has and a
 * delivered frame must be reproducible on another machine.
 *
 * The generic fallbacks stay last as a last-resort safety net; a frame that
 * reaches them is a defect the keyframe gate should catch as inconsistent
 * typography, not a valid delivery.
 */
export const FONT_STACK = `"Inter Variable", "Noto Sans SC Variable", "Microsoft YaHei", sans-serif`;

/** `ctx.font` shorthand builder — the only legal way to set a canvas font. */
export function canvasFont(size: number, weight = 400, style: 'normal' | 'italic' = 'normal'): string {
  return `${style === 'italic' ? 'italic ' : ''}${weight} ${size}px ${FONT_STACK}`;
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
  activePathEmissive: '#e11d48',
  /** Wire that is not carrying the measured path. */
  wireIdle: '#1e242d',
  /** Metal conductor body. */
  metalBody: '#c9d2de',
  metalHighlight: '#f8fafc',
  metalShadow: '#1e293b',
  brass: '#d4af37',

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
  poleSouth: '#1e3a8a',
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
