import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CLASSROOM_BADGE, CLASSROOM_TYPE_SCALE } from '../design/tokens';

const ROOT = resolve(process.cwd());

describe('classroom back-row badge & legibility contract', () => {
  it('enforces back-row legible minimum size and font size for 3D-projected badges', () => {
    expect(CLASSROOM_BADGE.size).toBeGreaterThanOrEqual(48);
    expect(CLASSROOM_BADGE.fontSize).toBeGreaterThanOrEqual(28);
    expect(CLASSROOM_BADGE.borderWidth).toBeGreaterThanOrEqual(2);
    expect(CLASSROOM_BADGE.anchorGapPx).toBeGreaterThanOrEqual(4);
    expect(CLASSROOM_BADGE.anchorGapPx).toBeLessThanOrEqual(12);
  });

  it('enforces three-tier classroom typography and touch target floors', () => {
    expect(CLASSROOM_TYPE_SCALE.stageReadoutTitlePx).toBeGreaterThanOrEqual(19);
    expect(CLASSROOM_TYPE_SCALE.stageReadoutBodyPx).toBeGreaterThanOrEqual(18);
    expect(CLASSROOM_TYPE_SCALE.stageReadoutSubPx).toBeGreaterThanOrEqual(16);
    expect(CLASSROOM_TYPE_SCALE.stageHintPx).toBeGreaterThanOrEqual(17);
    expect(CLASSROOM_TYPE_SCALE.controlBarFontPx).toBeGreaterThanOrEqual(16);
    expect(CLASSROOM_TYPE_SCALE.controlTouchHeightPx).toBeGreaterThanOrEqual(40);
    expect(CLASSROOM_TYPE_SCALE.canvasSymbolMinPx).toBeGreaterThanOrEqual(14);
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

  it('forbids inline low-opacity dimming overrides on disabled classroom controls', () => {
    const files = [
      'src/scenes/SolenoidAmpereLesson.tsx',
      'src/scenes/MagneticFieldLesson.tsx',
      'src/scenes/RheostatLesson.tsx',
    ];
    for (const rel of files) {
      const src = readFileSync(resolve(ROOT, rel), 'utf8');
      expect(src, `${rel} should use single-layer CSS disabled tokens instead of low opacity`).not.toMatch(
        /opacity:\s*(?:stage === 'winding' \?\s*)?0\.(?:35|45|48)\b/,
      );
    }
  });

  it('wires theme toggle into all merged standalone topbars and keeps optics dropups theme-aware', () => {
    const mergedBarFiles = [
      'src/ui/StandaloneTopbarContext.tsx',
      'src/scenes/convexLens/ConvexLensTopNav.tsx',
      'src/scenes/RheostatLesson.tsx',
      'src/scenes/SolenoidAmpereLesson.tsx',
      'src/scenes/ThickLensAberrationsLesson.tsx',
    ];
    for (const rel of mergedBarFiles) {
      const src = readFileSync(resolve(ROOT, rel), 'utf8');
      expect(src, `${rel} must forward or render toggleTheme`).toContain('toggleTheme');
    }

    const dropupSrc = readFileSync(resolve(ROOT, 'src/scenes/convexLens/ModeASourceMoreDropup.tsx'), 'utf8');
    expect(dropupSrc).not.toContain("color: '#e2e8f0'");
    expect(dropupSrc).not.toContain("background: 'rgba(15, 23, 42, 0.85)'");

    const eyePanelsSrc = readFileSync(resolve(ROOT, 'src/scenes/convexLens/EyeViewingPanels.tsx'), 'utf8');
    expect(eyePanelsSrc).not.toContain("color: '#fed7aa'");
    expect(eyePanelsSrc).not.toContain("color: '#e2e8f0'");
    expect(eyePanelsSrc).not.toContain("color: '#94a3b8'");
  });
});
