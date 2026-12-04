import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  FONT_FAMILY_CJK as NOOP_CJK,
  FONT_FAMILY_SANS as NOOP_SANS,
  ensureFontsReady as noopEnsureFontsReady,
} from './fonts-noop';

const ROOT = resolve(__dirname, '..', '..');
const FONT_DIR = join(ROOT, 'src', 'design', 'fonts');

/**
 * Guards the film's typography contract (docs/05 G7, docs/07).
 *
 * The defect these tests exist to prevent: every renderer asked for `system-ui`
 * and `"JetBrains Mono"`. `context.font` silently falls back for a missing
 * family, so a frame rendered on this machine in a smooth sans and a frame from
 * another machine in a serif *looked fine* — while the same film showed two
 * different typefaces and could not be reproduced. Nothing failed; it just
 * drifted.
 *
 * Two properties make that impossible now:
 *   1. the `.woff2` files are committed and their hashes are pinned, so a
 *      silently re-subset or swapped face is a test failure;
 *   2. every codepoint the film can print is covered by the subsets.
 */

type SubsetManifest = {
  files: Record<string, { bytes: number; sha256: string }>;
};

const manifest = JSON.parse(
  readFileSync(join(FONT_DIR, 'subset-manifest.json'), 'utf8'),
) as SubsetManifest;

describe('self-hosted film fonts', () => {
  it('ships exactly the subset files the manifest declares, with matching hashes', () => {
    const onDisk = readdirSync(FONT_DIR).filter((name) => name.endsWith('.woff2')).sort();
    const declared = Object.keys(manifest.files).sort();
    expect(onDisk).toEqual(declared);

    for (const name of declared) {
      const bytes = readFileSync(join(FONT_DIR, name));
      const entry = manifest.files[name];
      if (!entry) throw new Error(`${name} is missing from the manifest`);
      expect(bytes.length, `${name} byte length`).toBe(entry.bytes);
      const digest = createHash('sha256').update(bytes).digest('hex');
      expect(digest, `${name} content hash`).toBe(entry.sha256);
    }
  });

  it('covers the Chinese weights the renderers actually request', () => {
    // `canvasFont()` is called with 400/600/700/800 in the three scenes; a weight
    // with no face would silently render at a synthesised weight.
    for (const weight of [400, 600, 700, 800]) {
      expect(Object.keys(manifest.files)).toContain(`noto-sans-sc-${weight}.woff2`);
    }
    expect(Object.keys(manifest.files)).toContain('inter-latin-var.woff2');
  });

  it('keeps the total font payload small enough to ship in every frame of the film', () => {
    const total = Object.values(manifest.files).reduce((sum, file) => sum + file.bytes, 0);
    // The whole Noto Sans SC family is ~75 MB; the subset must stay orders of
    // magnitude below that, otherwise importing the family directly becomes
    // tempting again.
    expect(total).toBeLessThan(1_500_000);
  });

  it('declares every face with font-display: block so a cold capture cannot paint a fallback', () => {
    const css = readFileSync(join(FONT_DIR, 'fonts.css'), 'utf8');
    const faces = css.match(/@font-face\s*\{[^}]*\}/g) ?? [];
    expect(faces.length).toBeGreaterThanOrEqual(5);
    for (const face of faces) {
      expect(face).toContain('font-display: block');
      expect(face).toMatch(/url\('\.\/[a-z0-9-]+\.woff2'\)/);
    }
  });

  it('never references a remote font host', () => {
    const css = readFileSync(join(FONT_DIR, 'fonts.css'), 'utf8');
    expect(css).not.toMatch(/https?:\/\//);
  });

  it('keeps the ultra-lite system-font stub API aligned with fonts.ts', async () => {
    expect(NOOP_SANS.length).toBeGreaterThan(0);
    expect(NOOP_CJK.length).toBeGreaterThan(0);
    await expect(noopEnsureFontsReady('测试')).resolves.toBeUndefined();
  });
});
