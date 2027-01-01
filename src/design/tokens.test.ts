import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  canvasFont,
  canvasMathFont,
  COLORS,
  divergingFieldRgb,
  drudeIonPalette,
  FONT_STACK,
  heatIonRgb,
  MATH_FONT_STACK,
  OKABE_ITO_VECTORS,
  rgb,
  rgba,
  UI_CLASSROOM,
} from './tokens';

/**
 * tokens.ts claims to be the single source for colours and type in the film.
 * That claim is only true if it is checked: the stage background is mirrored in
 * `src/styles.css` as `--bg`, and a drifted copy would put a visible seam
 * between the DOM shell and the WebGL clear colour.
 */
function readStylesCss(): string {
  return readFileSync(fileURLToPath(new URL('../styles.css', import.meta.url)), 'utf-8');
}

describe('design tokens', () => {
  it('mirrors the stage background in styles.css and catalog shell as --bg', () => {
    const css = readStylesCss();
    const match = css.match(/--bg:\s*(#[0-9a-fA-F]{6})\s*;/);
    expect(match, 'styles.css must declare --bg as a 6-digit hex').not.toBeNull();
    expect(match?.[1]?.toLowerCase()).toBe(COLORS.stageBg);

    const catalogPack = readFileSync(
      fileURLToPath(new URL('../../tools/media/build-catalog-pack.mjs', import.meta.url)),
      'utf-8',
    );
    const catalogMatch = catalogPack.match(/--bg:\s*(#[0-9a-fA-F]{6})\s*;/);
    expect(catalogMatch, 'build-catalog-pack.mjs must declare --bg as a 6-digit hex').not.toBeNull();
    expect(catalogMatch?.[1]?.toLowerCase()).toBe(COLORS.stageBg);
    expect(catalogPack).toContain('data-theme="classroom-light"');
  });

  it('meets WCAG AA+ contrast for classroom back-row UI text and south pole on dark stage', () => {
    const linear = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
    const lum = (hex: string) => {
      const { r, g, b } = rgb(hex);
      return 0.2126 * linear(r / 255) + 0.7152 * linear(g / 255) + 0.0722 * linear(b / 255);
    };
    const contrast = (a: string, b: string) => {
      const [l1, l2] = [lum(a), lum(b)].sort((x, y) => y - x);
      return (l1! + 0.05) / (l2! + 0.05);
    };

    expect(contrast(UI_CLASSROOM.textPrimary, COLORS.stageBg)).toBeGreaterThanOrEqual(12);
    expect(contrast(UI_CLASSROOM.textSecondary, COLORS.stageBg)).toBeGreaterThanOrEqual(10);
    expect(contrast(UI_CLASSROOM.disabledText, COLORS.stageBg)).toBeGreaterThanOrEqual(7);
    expect(contrast(COLORS.poleSouth, COLORS.stageBg)).toBeGreaterThanOrEqual(3.0);
  });

  it('keeps every colour a distinct 6-digit hex literal', () => {
    const values = Object.entries(COLORS);
    for (const [name, value] of values) {
      expect(value, name).toMatch(/^#[0-9a-fA-F]{6}$/);
    }
    const unique = new Set(values.map(([, value]) => value.toLowerCase()));
    expect(unique.size).toBe(values.length);
  });

  it('builds ctx.font from the self-hosted stack only', () => {
    expect(canvasFont(30)).toBe(`400 30px ${FONT_STACK}`);
    expect(canvasFont(30, 700, 'italic')).toBe(`italic 700 30px ${FONT_STACK}`);
    // Both families in the stack are self-hosted subsets (fonts:check enforces
    // coverage); the generic fallbacks must stay last as a safety net.
    expect(FONT_STACK).toContain('Inter Variable');
    expect(FONT_STACK).toContain('Noto Sans SC Variable');
    expect(FONT_STACK.endsWith('sans-serif')).toBe(true);
    expect(canvasMathFont(24)).toBe(`italic 700 24px ${MATH_FONT_STACK}`);
    expect(canvasMathFont(24, 600, 'normal')).toBe(`600 24px ${MATH_FONT_STACK}`);
    expect(MATH_FONT_STACK.endsWith('serif')).toBe(true);
  });

  it('resolves tokens and raw hex through rgb()/rgba()', () => {
    expect(rgb('stageBg')).toEqual({ r: 0x07, g: 0x11, b: 0x1f });
    expect(rgba('electron', 0.5)).toBe(`rgba(${rgb('electron').r}, ${rgb('electron').g}, ${rgb('electron').b}, 0.5)`);
    expect(() => rgb('nope'.repeat(3))).toThrow(/Not a 6-digit hex colour/);
  });
});

describe('heatIonRgb (OKLab heat ramp)', () => {
  // Independent perceptual-lightness proxy: W3C relative luminance. The ramp
  // interpolates in OKLab where lightness is linear, so this proxy must be
  // non-decreasing — that IS the G8 "hotter means brighter" contract.
  const linear = (channel: number) => (channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4);
  const relativeLuminance = ({ r, g, b }: { r: number; g: number; b: number }) =>
    0.2126 * linear(r / 255) + 0.7152 * linear(g / 255) + 0.0722 * linear(b / 255);

  it('reproduces the declared ionCold/ionHot endpoints exactly', () => {
    expect(heatIonRgb(0)).toEqual(rgb(COLORS.ionCold));
    expect(heatIonRgb(1)).toEqual(rgb(COLORS.ionHot));
  });

  it('clamps out-of-range levels and rejects non-finite ones', () => {
    expect(heatIonRgb(-5)).toEqual(heatIonRgb(0));
    expect(heatIonRgb(7)).toEqual(heatIonRgb(1));
    expect(() => heatIonRgb(Number.NaN)).toThrow(RangeError);
    expect(() => heatIonRgb(Number.POSITIVE_INFINITY)).toThrow(RangeError);
  });

  it('is monotonic in relative luminance across the whole ramp', () => {
    let previous = relativeLuminance(heatIonRgb(0));
    for (let step = 1; step <= 40; step += 1) {
      const current = relativeLuminance(heatIonRgb(step / 40));
      expect(current, `step ${step}/40`).toBeGreaterThanOrEqual(previous - 1e-9);
      previous = current;
    }
  });

  it('never dips below the cold endpoint between blue and orange', () => {
    for (let step = 0; step <= 20; step += 1) {
      expect(relativeLuminance(heatIonRgb(step / 20))).toBeGreaterThanOrEqual(
        relativeLuminance(heatIonRgb(0)) - 1e-9,
      );
    }
  });
});

describe('drudeIonPalette (standalone high-saturation thermal ramp)', () => {
  it('transitions from cool cobalt blue to vivid blazing red without muddy grey midtones', () => {
    const cold = drudeIonPalette(0);
    const hot = drudeIonPalette(1);
    expect(cold.core.b).toBeGreaterThan(cold.core.r * 2);
    expect(hot.core.r).toBeGreaterThan(240);
    expect(hot.core.g).toBeLessThan(60);
    expect(hot.core.b).toBeLessThan(60);
    expect(hot.highlight.r).toBeGreaterThan(245);
    expect(hot.highlight.g).toBeGreaterThan(230);
  });

  it('clamps out-of-range levels and rejects non-finite values', () => {
    expect(drudeIonPalette(-1)).toEqual(drudeIonPalette(0));
    expect(drudeIonPalette(3)).toEqual(drudeIonPalette(1));
    expect(() => drudeIonPalette(Number.NaN)).toThrow(RangeError);
  });
});

describe('scientific CVD-safe palettes (Fabio Crameri vik + Okabe-Ito)', () => {
  const linear = (channel: number) => (channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4);
  const relativeLuminance = ({ r, g, b }: { r: number; g: number; b: number }) =>
    0.2126 * linear(r / 255) + 0.7152 * linear(g / 255) + 0.0722 * linear(b / 255);

  it('keeps Okabe-Ito vector palette distinct 6-digit hex literals', () => {
    const entries = Object.entries(OKABE_ITO_VECTORS);
    expect(entries.length).toBe(7);
    for (const [name, hex] of entries) {
      expect(hex, name).toMatch(/^#[0-9a-f]{6}$/);
    }
    expect(new Set(entries.map(([, hex]) => hex)).size).toBe(entries.length);
  });

  it('peaks luminance cleanly at neutral zero and descends monotonically on both signed wings', () => {
    const neg = divergingFieldRgb(-1);
    const zero = divergingFieldRgb(0);
    const pos = divergingFieldRgb(1);

    expect(neg.b).toBeGreaterThan(neg.r * 2);
    expect(pos.r).toBeGreaterThan(pos.b * 2);
    expect(Math.abs(zero.r - zero.b)).toBeLessThanOrEqual(12);

    // Negative wing (-1 -> 0): luminance monotonically increases toward neutral zero
    let prevNeg = relativeLuminance(divergingFieldRgb(-1));
    for (let step = 1; step <= 20; step += 1) {
      const curr = relativeLuminance(divergingFieldRgb(-1 + step / 20));
      expect(curr, `neg step ${step}/20`).toBeGreaterThanOrEqual(prevNeg - 1e-9);
      prevNeg = curr;
    }

    // Positive wing (0 -> +1): luminance monotonically decreases away from neutral zero
    let prevPos = relativeLuminance(divergingFieldRgb(0));
    for (let step = 1; step <= 20; step += 1) {
      const curr = relativeLuminance(divergingFieldRgb(step / 20));
      expect(curr, `pos step ${step}/20`).toBeLessThanOrEqual(prevPos + 1e-9);
      prevPos = curr;
    }
  });

  it('clamps out-of-range signed inputs and rejects non-finite values', () => {
    expect(divergingFieldRgb(-4)).toEqual(divergingFieldRgb(-1));
    expect(divergingFieldRgb(9)).toEqual(divergingFieldRgb(1));
    expect(() => divergingFieldRgb(Number.NaN)).toThrow(RangeError);
    expect(() => divergingFieldRgb(Number.NEGATIVE_INFINITY)).toThrow(RangeError);
  });
});
