import { describe, expect, it } from 'vitest';
import { evaluateJoule } from './joule';

describe('evaluateJoule', () => {
  it('rebuilds the same state for the same time and seed', () => {
    expect(evaluateJoule(3, 42)).toEqual(evaluateJoule(3, 42));
    expect(evaluateJoule(3, 42).heatFactor).toBeCloseTo(0.09);
  });
  it('clamps the teaching timeline at its duration', () => {
    expect(evaluateJoule(99, 1).timeSeconds).toBe(12);
    expect(evaluateJoule(99, 1).intensity).toBe(1);
  });
  it('rejects invalid time', () => {
    expect(() => evaluateJoule(-1)).toThrow(RangeError);
  });
});
