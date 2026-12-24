import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CLASSROOM_BADGE } from '../design/tokens';

const ROOT = resolve(process.cwd());

describe('classroom back-row badge contract', () => {
  it('enforces back-row legible minimum size and font size for 3D-projected badges', () => {
    expect(CLASSROOM_BADGE.size).toBeGreaterThanOrEqual(48);
    expect(CLASSROOM_BADGE.fontSize).toBeGreaterThanOrEqual(28);
    expect(CLASSROOM_BADGE.borderWidth).toBeGreaterThanOrEqual(2);
    expect(CLASSROOM_BADGE.anchorGapPx).toBeGreaterThanOrEqual(4);
    expect(CLASSROOM_BADGE.anchorGapPx).toBeLessThanOrEqual(12);
  });

  it('uses CLASSROOM_BADGE as the single source in SolenoidAmpere3DCanvas without per-badge shrinking', () => {
    const src = readFileSync(
      resolve(ROOT, 'src/render/SolenoidAmpere3DCanvas.tsx'),
      'utf8',
    );
    expect(src).toContain("import { CLASSROOM_BADGE } from '../design/tokens'");
    expect(src).toContain('fontSize: CLASSROOM_BADGE.fontSize');
    expect(src).toContain('minWidth: CLASSROOM_BADGE.size');
    expect(src).toContain('height: CLASSROOM_BADGE.size');
    expect(src).toContain('CLASSROOM_BADGE.anchorGapPx');
  });
});
