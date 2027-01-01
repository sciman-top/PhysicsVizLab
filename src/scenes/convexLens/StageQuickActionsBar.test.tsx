import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { StageQuickActionsBar } from './StageQuickActionsBar';

const renderBar = (over: Partial<Parameters<typeof StageQuickActionsBar>[0]> = {}) =>
  renderToString(
    <StageQuickActionsBar
      labMode="mode-a"
      modeBViewMode="3d"
      modeBFocalLengthCm={10}
      eyeSubMode="view-lens"
      eyeViewGlassesEnabled={false}
      showCandleProbeToggle={false}
      candleProbeEnabled={false}
      showFrostedRearBtn={false}
      onToggleCandleProbe={() => {}}
      onFocusModeBEye={() => {}}
      onResetView={() => {}}
      onResetAll={() => {}}
      onFocusFrostedRear={() => {}}
      {...over}
    />,
  );

describe('StageQuickActionsBar — rejected studio view guard (ADR-085)', () => {
  it('SQAB-01: never renders the rejected "立体视角" button in Mode A/B/C', () => {
    expect(renderBar({ labMode: 'mode-a' })).not.toContain('立体视角');
    expect(renderBar({ labMode: 'mode-b' })).not.toContain('立体视角');
    expect(renderBar({ labMode: 'mode-c' })).not.toContain('立体视角');
  });

  it('SQAB-02: keeps "立体视角" and dead studio camera preset out of convex-lens source files', () => {
    const files = [
      'src/scenes/convexLens/StageQuickActionsBar.tsx',
      'src/scenes/ConvexLensLesson.tsx',
      'src/render/optics/modeATypes.ts',
      'src/render/ConvexLensCanvas.tsx',
      'src/render/optics/ModeBCanvas.tsx',
    ];
    for (const rel of files) {
      const content = readFileSync(resolve(process.cwd(), rel), 'utf8');
      expect(content, `${rel} must not re-introduce 立体视角`).not.toContain('立体视角');
      expect(content, `${rel} must not re-introduce onFocusStudioView`).not.toContain(
        'onFocusStudioView',
      );
      expect(content, `${rel} must not re-introduce 'studio' preset`).not.toContain("'studio'");
    }
  });
});
