import { describe, expect, it, vi } from 'vitest';
import { drawArrowHeadOnSegment, drawHudCard, drawRulerScale } from './index';

function createMockCtx() {
  const calls: string[] = [];
  const ctx = {
    save: vi.fn(() => calls.push('save')),
    restore: vi.fn(() => calls.push('restore')),
    translate: vi.fn(),
    rotate: vi.fn(),
    beginPath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    closePath: vi.fn(),
    fill: vi.fn(() => calls.push('fill')),
    stroke: vi.fn(() => calls.push('stroke')),
    roundRect: vi.fn(),
    fillText: vi.fn(),
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    font: '',
    textAlign: 'left',
    textBaseline: 'alphabetic',
  } as unknown as CanvasRenderingContext2D;
  return { ctx, calls };
}

describe('primitives2d — shared Canvas2D physics drawing primitives', () => {
  it('draws balanced save/restore directional arrowheads along arbitrary segments', () => {
    const { ctx, calls } = createMockCtx();
    drawArrowHeadOnSegment(ctx, 10, 20, 110, 20, { color: '#fbbf24', fraction: 0.5, size: 10 });
    expect(calls).toEqual(['save', 'fill', 'restore']);
    expect(ctx.translate).toHaveBeenCalledWith(60, 20);
    expect(ctx.rotate).toHaveBeenCalledWith(0);
  });

  it('draws major, mid, and minor ruler ticks with formatted major labels', () => {
    const { ctx } = createMockCtx();
    drawRulerScale(ctx, {
      minValue: -10,
      maxValue: 10,
      step: 1,
      majorStep: 10,
      midStep: 5,
      y: 100,
      valueToX: (v) => 200 + v * 10,
    });
    // 21 ticks from -10 to +10 inclusive; 3 major labels (-10, 0, +10)
    expect(ctx.stroke).toHaveBeenCalledTimes(21);
    expect(ctx.fillText).toHaveBeenCalledTimes(3);
  });

  it('draws HUD cards with rounded geometry and fill+stroke', () => {
    const { ctx, calls } = createMockCtx();
    drawHudCard(ctx, { x: 12, y: 16, width: 320, height: 84, radius: 12 });
    expect(calls).toEqual(['save', 'fill', 'stroke', 'restore']);
    expect(ctx.roundRect).toHaveBeenCalledWith(12, 16, 320, 84, 12);
  });
});
