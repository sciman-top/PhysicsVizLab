import { describe, expect, it } from 'vitest';
import { evaluateJoule } from './joule';

describe('evaluateJoule', () => {
  it('rebuilds the same state for the same time and seed', () => {
    expect(evaluateJoule(3, 42)).toEqual(evaluateJoule(3, 42));
    expect(evaluateJoule(3, 42).energyJ).toBeCloseTo(6);
    expect(evaluateJoule(3, 42).heatFactor).toBeCloseTo(0.25);
  });
  it('clamps the teaching timeline at its duration', () => {
    expect(evaluateJoule(99, 1).timeSeconds).toBe(12);
    expect(evaluateJoule(99, 1).energyJ).toBeCloseTo(24);
  });
  it('rejects invalid time', () => {
    expect(() => evaluateJoule(-1)).toThrow(RangeError);
  });
  it('uses Q = I squared R t for the quantitative model', () => {
    const state = evaluateJoule(4, 42, 12, 2, 5);
    expect(state.energyJ).toBeCloseTo(80);
    expect(state.heatFactor).toBeCloseTo(1 / 3);
  });
});
