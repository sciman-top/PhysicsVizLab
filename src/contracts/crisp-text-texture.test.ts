import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CanvasTexture, LinearFilter, SRGBColorSpace } from 'three';
import { configureCrispTextTexture } from '../render/optics/sharedOpticsPrimitives';

const RENDER_DIR = join(process.cwd(), 'src/render');

/**
 * Large surface/background textures that intentionally keep mipmaps enabled
 * to avoid distant moire shimmering (4096x256 bench ruler, 1024x576 backdrop).
 */
const MIPMAP_EXEMPT_FILES = new Set([
  'optics/opticalBenchBuilder.ts',
  'studioLookDev.ts',
]);

function collectTsFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) {
      out.push(...collectTsFiles(full));
    } else if (/\.(ts|tsx)$/u.test(entry) && !/\.test\.(ts|tsx)$/u.test(entry)) {
      out.push(full);
    }
  }
  return out;
}

describe('crisp 3D text CanvasTexture contract', () => {
  it('configureCrispTextTexture enforces LinearFilter, no mipmaps, and optional anisotropy', () => {
    const tex = new CanvasTexture(null as unknown as HTMLCanvasElement);
    configureCrispTextTexture(tex);
    expect(tex.colorSpace).toBe(SRGBColorSpace);
    expect(tex.minFilter).toBe(LinearFilter);
    expect(tex.magFilter).toBe(LinearFilter);
    expect(tex.generateMipmaps).toBe(false);

    configureCrispTextTexture(tex, true);
    expect(tex.anisotropy).toBe(8);
    tex.dispose();
  });

  it('every 3D text CanvasTexture under src/render/ disables mipmaps or uses configureCrispTextTexture', () => {
    const offenders: string[] = [];
    for (const file of collectTsFiles(RENDER_DIR)) {
      const rel = relative(RENDER_DIR, file).replace(/\\/g, '/');
      if (MIPMAP_EXEMPT_FILES.has(rel)) continue;
      const src = readFileSync(file, 'utf8');
      if (!src.includes('fillText(') || !src.includes('new CanvasTexture(')) continue;
      const hasCrispConfig =
        src.includes('configureCrispTextTexture(') ||
        (src.includes('generateMipmaps = false') && src.includes('LinearFilter'));
      if (!hasCrispConfig) {
        offenders.push(rel);
      }
    }
    expect(offenders).toEqual([]);
  });
});
