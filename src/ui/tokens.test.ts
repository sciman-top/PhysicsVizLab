import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { canvasFont, COLORS, FONT_STACK, rgb, rgba } from './tokens';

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
  });

  it('resolves tokens and raw hex through rgb()/rgba()', () => {
    expect(rgb('stageBg')).toEqual({ r: 0x07, g: 0x11, b: 0x1f });
    expect(rgba('electron', 0.5)).toBe(`rgba(${rgb('electron').r}, ${rgb('electron').g}, ${rgb('electron').b}, 0.5)`);
    expect(() => rgb('nope'.repeat(3))).toThrow(/Not a 6-digit hex colour/);
  });
});
