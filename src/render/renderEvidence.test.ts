import { describe, expect, it } from 'vitest';
import { CANVAS_CLEAR_COLOR, evaluatePixelEvidence } from './renderEvidence';

const clear = [CANVAS_CLEAR_COLOR.r, CANVAS_CLEAR_COLOR.g, CANVAS_CLEAR_COLOR.b, 255];

function samples(...colors: number[][]): number[] {
  return colors.flat();
}

describe('evaluatePixelEvidence', () => {
  it('rejects a canvas that only ran gl.clear (the old rule called this "drawn")', () => {
    const blank = samples(...Array.from({ length: 36 }, () => clear));
    // Regression guard: the previous predicate was `r + g + b > 24`, and the
    // clear colour alone sums to 55, so every blank sample passed.
    expect(CANVAS_CLEAR_COLOR.r + CANVAS_CLEAR_COLOR.g + CANVAS_CLEAR_COLOR.b).toBeGreaterThan(24);
    const evidence = evaluatePixelEvidence(blank);
    expect(evidence.verdict).toBe('blank');
    expect(evidence.drawnSamples).toBe(0);
  });

  it('accepts a canvas with lit model pixels', () => {
    const model = [138, 137, 140, 255];
    const mixed = samples(...Array.from({ length: 32 }, () => clear), model, model, model, model);
    const evidence = evaluatePixelEvidence(mixed);
    expect(evidence.verdict).toBe('drawn');
    expect(evidence.drawnSamples).toBe(4);
    expect(evidence.sampleCount).toBe(36);
    expect(evidence.coverage).toBeCloseTo(0.111, 3);
  });

  it('treats fog and floor near the clear colour as background', () => {
    const fog = [18, 26, 41, 255];
    const floor = [19, 33, 50, 255];
    const evidence = evaluatePixelEvidence(samples(fog, floor, fog, fog));
    expect(evidence.verdict).toBe('blank');
  });

  it('requires the minimum sample count, not a single bright pixel', () => {
    const model = [200, 200, 200, 255];
    expect(evaluatePixelEvidence(samples(clear, clear, clear, model)).verdict).toBe('blank');
    expect(evaluatePixelEvidence(samples(model, model, clear, clear)).verdict).toBe('blank');
    expect(evaluatePixelEvidence(samples(model, model, model, model)).verdict).toBe('drawn');
  });

  it('rejects malformed buffers', () => {
    expect(() => evaluatePixelEvidence([1, 2, 3])).toThrow(RangeError);
  });

  it('allows a zero threshold when a caller needs exact clear-colour matching', () => {
    const nearClear = [CANVAS_CLEAR_COLOR.r + 1, CANVAS_CLEAR_COLOR.g, CANVAS_CLEAR_COLOR.b, 255];
    expect(evaluatePixelEvidence(samples(nearClear, nearClear, nearClear, nearClear), { channelDistance: 0 }).verdict).toBe('drawn');
  });
});
