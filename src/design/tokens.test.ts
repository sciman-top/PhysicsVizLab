import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { canvasFont, canvasMathFont, COLORS, drudeIonPalette, FONT_STACK, heatIonRgb, MATH_FONT_STACK, rgb, rgba } from './tokens';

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
  it('mirrors the stage background in styles.css as --bg', () => {
    const css = readStylesCss();
    const match = css.match(/--bg:\s*(#[0-9a-fA-F]{6})\s*;/);
    expect(match, 'styles.css must declare --bg as a 6-digit hex').not.toBeNull();
    expect(match?.[1]?.toLowerCase()).toBe(COLORS.stageBg);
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
