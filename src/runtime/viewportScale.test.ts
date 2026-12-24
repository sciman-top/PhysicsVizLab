import { describe, expect, it } from 'vitest';
import {
  STAGE_LOGICAL_HEIGHT,
  STAGE_LOGICAL_WIDTH,
  clientToLogicalPoint,
  computeUniformStageScale,
  getEffectiveCanvasScale,
} from './viewportScale';

describe('viewportScale', () => {
  it('computes exact uniform scale across 16:9, 16:10, 4:3, ultrawide, and 4K viewports', () => {
    expect(computeUniformStageScale(STAGE_LOGICAL_WIDTH, STAGE_LOGICAL_HEIGHT)).toBeCloseTo(1, 6);
    expect(computeUniformStageScale(1280, 720)).toBeCloseTo(1280 / 1920, 6);
    // 4:3 projector: width-limited (letterboxed top/bottom)
    expect(computeUniformStageScale(1024, 768)).toBeCloseTo(1024 / 1920, 6);
    // 16:10 display: width-limited
    expect(computeUniformStageScale(1920, 1200)).toBeCloseTo(1, 6);
    // 21:9 ultrawide: height-limited (pillarboxed left/right)
    expect(computeUniformStageScale(2560, 1080)).toBeCloseTo(1, 6);
    // 4K at 150% DPI (2560×1440 CSS px)
    expect(computeUniformStageScale(2560, 1440)).toBeCloseTo(2560 / 1920, 6);
  });

  it('maps scaled pointer coordinates back into logical canvas coordinates', () => {
    const fakeEl = {
      clientWidth: 1600,
      clientHeight: 900,
      getBoundingClientRect: () => ({
        left: 100,
        top: 50,
        width: 800,
        height: 450,
      }),
    } as unknown as HTMLElement;

    expect(getEffectiveCanvasScale(fakeEl)).toBeCloseTo(0.5, 6);
    const pt = clientToLogicalPoint(fakeEl, 500, 275);
    expect(pt.x).toBeCloseTo(800, 6);
    expect(pt.y).toBeCloseTo(450, 6);
  });
});
