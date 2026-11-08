import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { calculateRheostat, getSliderContactHelixU, STANDARD_RHEOSTAT_PHYSICAL_CONFIG } from './rheostat';
import type { RheostatConnection } from './rheostat';

type StaticCase = {
  caseId: string;
  connection: string;
  sliderP: number;
  rMaxOhm: number;
  expectedResistanceOhm: number;
  expectedActiveSegment: string;
  rightwardEffect: string;
};
type InvalidCase = {
  caseId: string;
  connection: string;
  sliderP?: number;
  rMaxOhm?: number;
  expectedError: string;
  reason: string;
};
type SequenceCase = {
  caseId: string;
  description: string;
  steps: { connection: string; sliderP: number; expectedResistanceOhm: number; expectedActiveSegment: string }[];
};
type GoldenFile = {
  note: string;
  pConvention: string;
  toleranceOhm: number;
  cases: StaticCase[];
  invalidCases: InvalidCase[];
  sequences: SequenceCase[];
};

const golden: GoldenFile = JSON.parse(
  readFileSync(new URL('../../examples/rheostat_golden_cases.json', import.meta.url), 'utf-8'),
);

describe('golden cases file integrity', () => {
  it('has unique caseIds and meets the G4 commitment (42 static + 12 invalid + 4 sequences)', () => {
    const ids = [
      ...golden.cases.map((c) => c.caseId),
      ...golden.invalidCases.map((c) => c.caseId),
      ...golden.sequences.map((c) => c.caseId),
    ];
    expect(new Set(ids).size).toBe(ids.length);
    expect(golden.cases.length).toBeGreaterThanOrEqual(42);
    expect(golden.invalidCases.length).toBeGreaterThanOrEqual(12);
    expect(golden.sequences.length).toBeGreaterThanOrEqual(4);
    expect(golden.toleranceOhm).toBeGreaterThan(0);
  });
});

describe('calculateRheostat — golden static truth table', () => {
  it.each(golden.cases.map((c) => [c.caseId, c] as const))('%s', (_id, c) => {
    const result = calculateRheostat(c.connection as RheostatConnection, c.sliderP, c.rMaxOhm);
    expect(Math.abs(result.effectiveResistanceOhm - c.expectedResistanceOhm)).toBeLessThanOrEqual(golden.toleranceOhm);
    expect(result.activeSegment).toBe(c.expectedActiveSegment);
    expect(result.rightwardEffect).toBe(c.rightwardEffect);
  });
});

describe('calculateRheostat — golden invalid inputs', () => {
  it.each(golden.invalidCases.map((c) => [c.caseId, c] as const))('%s', (_id, c) => {
    let threw = false;
    try {
      calculateRheostat(c.connection as RheostatConnection, c.sliderP as number, c.rMaxOhm as number);
    } catch (err) {
      threw = true;
      expect((err as Error).name, c.reason).toBe(c.expectedError);
    }
    expect(threw, `${c.caseId}: ${c.reason}`).toBe(true);
  });
});

describe('calculateRheostat — golden switching sequences', () => {
  it.each(golden.sequences.map((c) => [c.caseId, c] as const))('%s', (_id, c) => {
    for (const s of c.steps) {
      const result = calculateRheostat(s.connection as RheostatConnection, s.sliderP, 20);
      expect(Math.abs(result.effectiveResistanceOhm - s.expectedResistanceOhm)).toBeLessThanOrEqual(golden.toleranceOhm);
      expect(result.activeSegment).toBe(s.expectedActiveSegment);
    }
  });
});

describe('getSliderContactHelixU — analytical front scratch contact phase', () => {
  const { wireTurns, effectiveRadius, yScratch } = STANDARD_RHEOSTAT_PHYSICAL_CONFIG;

  it('stays strictly bounded within [0.005, 0.995] across the entire range', () => {
    for (let p = 0; p <= 1.0; p += 0.02) {
      const u = getSliderContactHelixU(p, wireTurns, effectiveRadius, yScratch);
      expect(u).toBeGreaterThanOrEqual(0.005);
      expect(u).toBeLessThanOrEqual(0.995);
    }
  });

  it('is monotonically non-decreasing as sliderP moves from 0 to 1', () => {
    let prevU = -1;
    for (let p = 0; p <= 1.0; p += 0.01) {
      const u = getSliderContactHelixU(p, wireTurns, effectiveRadius, yScratch);
      expect(u).toBeGreaterThanOrEqual(prevU);
      prevU = u;
    }
  });

  it('always aligns exactly with the front-side scratch track (y ≈ yScratch, z > 0)', () => {
    for (let p = 0.05; p <= 0.95; p += 0.05) {
      const u = getSliderContactHelixU(p, wireTurns, effectiveRadius, yScratch);
      const phi = u * wireTurns * Math.PI * 2;
      // In our standard cylinder orientation: y = -cos(phi) * R_eff
      const y = -Math.cos(phi) * effectiveRadius;
      const z = Math.sin(phi) * effectiveRadius;
      expect(Math.abs(y - yScratch)).toBeLessThan(1e-4);
      expect(z).toBeGreaterThan(0); // must be on front side facing viewer
    }
  });

  it('clamps out-of-range sliderP without NaN', () => {
    expect(getSliderContactHelixU(-0.5, wireTurns)).toBe(getSliderContactHelixU(0, wireTurns));
    expect(getSliderContactHelixU(1.5, wireTurns)).toBe(getSliderContactHelixU(1, wireTurns));
    expect(Number.isFinite(getSliderContactHelixU(NaN, wireTurns))).toBe(true);
  });

  it('throws RangeError when wire turns is non-positive or non-finite', () => {
    expect(() => getSliderContactHelixU(0.5, 0)).toThrow(RangeError);
    expect(() => getSliderContactHelixU(0.5, -10)).toThrow(RangeError);
    expect(() => getSliderContactHelixU(0.5, Infinity)).toThrow(RangeError);
  });
});
