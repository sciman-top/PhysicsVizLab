import { describe, expect, it } from 'vitest';
import { calculateRheostat, RHEOSTAT_CONNECTIONS } from './rheostat';
import {
  DEFAULT_CLASSROOM_BULB_OHM,
  DEFAULT_CLASSROOM_BULB_SUPPLY_V,
  DEFAULT_ROD_OHM,
  evaluateRheostatBulbCircuit,
  evaluateRheostatCircuit,
} from './rheostat-circuit';

describe('one topology source for the ideal and the powered model', () => {
  // Before this guard, `rheostat.ts` and `rheostat-circuit.ts` each derived the
  // terminal-pair topology independently. They agreed numerically, so no test
  // could fail while one of them was edited — which is exactly the drift
  // docs/02 forbids. The powered model must now be the ideal model plus losses.
  const positions = [0, 0.001, 0.25, 0.5, 0.75, 0.999, 1];

  it.each(RHEOSTAT_CONNECTIONS)('%s: powered wire resistance equals the ideal effective resistance', (connection) => {
    for (const sliderP of positions) {
      const ideal = calculateRheostat(connection, sliderP, 20);
      const powered = evaluateRheostatCircuit(connection, sliderP, 20);
      expect(powered.wireResistanceOhm).toBe(ideal.effectiveResistanceOhm);
      expect(powered.activeWireSegment).toBe(ideal.activeSegment);
    }
  });

  it.each(RHEOSTAT_CONNECTIONS)('%s: total resistance adds the rod only where the rod is in circuit', (connection) => {
    for (const sliderP of positions) {
      const ideal = calculateRheostat(connection, sliderP, 20);
      const powered = evaluateRheostatCircuit(connection, sliderP, 20);
      const expectsRod = connection !== 'A+B';
      const expected = ideal.effectiveResistanceOhm + (expectsRod ? DEFAULT_ROD_OHM : 0);
      expect(powered.totalResistanceOhm).toBeCloseTo(expected, 12);
    }
  });

  it('rejects a connection string that is not in the declared set', () => {
    expect(() => calculateRheostat('A+Z' as never, 0.5, 20)).toThrow(/Unsupported connection/);
    expect(() => evaluateRheostatCircuit('A+Z' as never, 0.5, 20)).toThrow(/Unsupported connection/);
  });
});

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

  it('does not add rod resistance to the A+B wire-only loop', () => {
    // A+B closes the loop across the resistor wire alone; the low-resistance
    // rod (C-D) is not in that circuit. Regression guard for the shipped bug
    // that reported Rmax + rodResistanceOhm = 20.025 ohm.
    const state = evaluateRheostatCircuit('A+B', 0.4, 20);
    expect(state.totalResistanceOhm).toBeCloseTo(20);
    expect(state.totalResistanceOhm).not.toBeCloseTo(20 + DEFAULT_ROD_OHM);
    expect(state.currentA).toBeCloseTo(6 / 20);
  });

  it('keeps C+D as the rod alone and never as wire plus rod', () => {
    const state = evaluateRheostatCircuit('C+D', 0.4, 20);
    expect(state.totalResistanceOhm).toBeCloseTo(DEFAULT_ROD_OHM);
    expect(state.wireResistanceOhm).toBe(0);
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

describe('classroom series bulb circuit (Ohm law + P = I²R + visible glow threshold)', () => {
  it('keeps real Ohm current flowing at large resistance (A+B = 20 Ω) while bulb stays visually unlit below glow threshold', () => {
    const ab = evaluateRheostatBulbCircuit('A+B', 0.5, 20);
    const expectedR = DEFAULT_CLASSROOM_BULB_OHM + 20;
    const expectedI = DEFAULT_CLASSROOM_BULB_SUPPLY_V / expectedR;
    expect(ab.totalResistanceOhm).toBeCloseTo(expectedR, 8);
    expect(ab.currentA).toBeCloseTo(expectedI, 8);
    expect(ab.bulbPowerW).toBeCloseTo(expectedI * expectedI * DEFAULT_CLASSROOM_BULB_OHM, 8);
    expect(ab.brightness).toBe(0);

    const highAd = evaluateRheostatBulbCircuit('A+D', 0.85, 20); // 17 Ω
    expect(highAd.currentA).toBeGreaterThan(0);
    expect(highAd.brightness).toBe(0);
  });

  it('produces maximum brightness when C+D shorts only the rheostat in series with the bulb', () => {
    const cd = evaluateRheostatBulbCircuit('C+D', 0.5, 20);
    expect(cd.wireResistanceOhm).toBe(0);
    expect(cd.brightness).toBeCloseTo(1.0, 8);
  });

  it('strictly decreases bulb power and brightness as A+D slider moves right (increasing R)', () => {
    const lowR = evaluateRheostatBulbCircuit('A+D', 0.1, 20);
    const midR = evaluateRheostatBulbCircuit('A+D', 0.5, 20);
    const highR = evaluateRheostatBulbCircuit('A+D', 0.9, 20);
    expect(lowR.currentA).toBeGreaterThan(midR.currentA);
    expect(midR.currentA).toBeGreaterThan(highR.currentA);
    expect(lowR.bulbPowerW).toBeGreaterThan(midR.bulbPowerW);
    expect(midR.bulbPowerW).toBeGreaterThan(highR.bulbPowerW);
    expect(lowR.brightness).toBeGreaterThan(midR.brightness);
    expect(midR.brightness).toBeGreaterThan(highR.brightness);
    expect(highR.brightness).toBe(0);
  });
});
