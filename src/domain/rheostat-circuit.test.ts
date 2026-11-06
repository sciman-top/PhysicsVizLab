import { describe, expect, it } from 'vitest';
import { DEFAULT_ROD_OHM, evaluateRheostatCircuit } from './rheostat-circuit';

describe('ideal rheostat terminal-pair circuit', () => {
  it('matches the AP and BP resistance model for the four slider-dependent pairs', () => {
    expect(evaluateRheostatCircuit('A+C', 0.25, 20).wireResistanceOhm).toBeCloseTo(5);
    expect(evaluateRheostatCircuit('A+D', 0.25, 20).wireResistanceOhm).toBeCloseTo(5);
    expect(evaluateRheostatCircuit('B+C', 0.25, 20).wireResistanceOhm).toBeCloseTo(15);
    expect(evaluateRheostatCircuit('B+D', 0.25, 20).wireResistanceOhm).toBeCloseTo(15);
  });

  it('keeps A+B independent of the slider and marks the full wire path', () => {
    const atStart = evaluateRheostatCircuit('A+B', 0, 20);
    const atEnd = evaluateRheostatCircuit('A+B', 1, 20);
    expect(atStart.activeWireSegment).toBe('AB');
    expect(atStart.wireResistanceOhm).toBeCloseTo(20);
    expect(atEnd).toEqual({ ...atStart, sliderP: 1 });
    expect(atStart.path).toEqual(['A', 'B']);
  });

  it('adds ideal rod loss and a finite current to the active wire path', () => {
    const state = evaluateRheostatCircuit('A+D', 0.5, 20);
    expect(state.totalResistanceOhm).toBeCloseTo(10 + DEFAULT_ROD_OHM);
    expect(state.currentA).toBeCloseTo(6 / (10 + DEFAULT_ROD_OHM));
    expect(state.path).toEqual(['A', 'P', 'D']);
  });

  it('treats C+D as a direct rod short rather than a normal teaching path', () => {
    const state = evaluateRheostatCircuit('C+D', 0.5, 20);
    expect(state.activeWireSegment).toBe('NONE');
    expect(state.wireResistanceOhm).toBe(0);
    expect(state.shortCircuit).toBe(true);
    expect(state.overCurrent).toBe(true);
    expect(state.currentA).toBeNull();
    expect(state.path).toEqual(['C', 'D']);
  });

  it('rejects invalid inputs and handles the ideal zero-resistance wire boundary explicitly', () => {
    expect(() => evaluateRheostatCircuit('A+C', -0.1, 20)).toThrow(RangeError);
    expect(() => evaluateRheostatCircuit('A+C', 0.5, -1)).toThrow(RangeError);
    expect(() => evaluateRheostatCircuit('A+C', 0.5, 20, -1)).toThrow(RangeError);
    expect(() => evaluateRheostatCircuit('A+C', 0.5, 20, 0.025, 6, 0)).toThrow(RangeError);
    expect(evaluateRheostatCircuit('A+C', 0, 0, 0).currentA).toBeNull();
  });

  it('marks current above the teaching nominal value as over-current', () => {
    const state = evaluateRheostatCircuit('B+C', 0.9, 20);
    expect(state.currentA).toBeCloseTo(6 / (2.025));
    expect(state.overCurrent).toBe(true);
  });
});
