import { describe, expect, it } from 'vitest';
import {
  JOULE_DURATION_SECONDS,
  JOULE_PHASES,
  evaluateJoule,
  jouleDriftDistance,
  jouleEnergy,
  jouleTotalEnergy,
} from './joule';

describe('evaluateJoule — determinism and validation', () => {
  it('rebuilds the same state for the same time and seed', () => {
    expect(evaluateJoule(3, { seed: 42 })).toEqual(evaluateJoule(3, { seed: 42 }));
  });

  it('clamps the teaching timeline at its duration', () => {
    expect(evaluateJoule(99).timeSeconds).toBe(JOULE_DURATION_SECONDS);
  });

  it('rejects invalid time', () => {
    expect(() => evaluateJoule(-1)).toThrow(RangeError);
  });

  it('rejects a non-positive duration', () => {
    expect(() => evaluateJoule(1, { durationSeconds: 0 })).toThrow(RangeError);
  });
});

describe('joule programme — the three phases change one factor each', () => {
  it('declares phases that tile the whole timeline with no gap or overlap', () => {
    const first = JOULE_PHASES[0];
    const last = JOULE_PHASES[JOULE_PHASES.length - 1];
    expect(first?.startSeconds).toBe(0);
    expect(last?.endSeconds).toBe(JOULE_DURATION_SECONDS);
    for (let index = 1; index < JOULE_PHASES.length; index += 1) {
      const current = JOULE_PHASES[index];
      const previous = JOULE_PHASES[index - 1];
      expect(current?.startSeconds).toBe(previous?.endSeconds);
    }
  });

  it('changes exactly one factor at each boundary', () => {
    for (let index = 1; index < JOULE_PHASES.length; index += 1) {
      const previous = JOULE_PHASES[index - 1];
      const next = JOULE_PHASES[index];
      if (!previous || !next) throw new Error(`phase ${index} is missing`);
      const changed = [previous.currentA !== next.currentA, previous.resistanceOhm !== next.resistanceOhm];
      expect(changed.filter(Boolean)).toHaveLength(1);
    }
  });

  it('reports the instantaneous current and resistance per phase', () => {
    expect(evaluateJoule(1).currentA).toBe(1);
    expect(evaluateJoule(5).currentA).toBe(2);
    expect(evaluateJoule(9).currentA).toBe(2);
    expect(evaluateJoule(1).resistanceOhm).toBe(2);
    expect(evaluateJoule(5).resistanceOhm).toBe(2);
    expect(evaluateJoule(9).resistanceOhm).toBe(4);
  });

  it('reports heating power as I²R for the active phase', () => {
    expect(evaluateJoule(1).powerW).toBeCloseTo(2);
    expect(evaluateJoule(5).powerW).toBeCloseTo(8);
    expect(evaluateJoule(9).powerW).toBeCloseTo(16);
  });
});

describe('joule programme — Q is the integral of I²R', () => {
  it('matches the hand-computed total (2 W×4 s + 8 W×4 s + 16 W×4 s)', () => {
    expect(jouleTotalEnergy(JOULE_PHASES)).toBeCloseTo(8 + 32 + 64);
    expect(evaluateJoule(JOULE_DURATION_SECONDS).energyJ).toBeCloseTo(104);
  });

  it('keeps energy continuous across every phase boundary', () => {
    for (const phase of JOULE_PHASES.slice(1)) {
      const before = jouleEnergy(JOULE_PHASES, phase.startSeconds - 1e-9);
      const after = jouleEnergy(JOULE_PHASES, phase.startSeconds + 1e-9);
      expect(Math.abs(after - before)).toBeLessThan(1e-6);
    }
  });

  it('is monotonic non-decreasing in time', () => {
    let previous = -1;
    for (let t = 0; t <= JOULE_DURATION_SECONDS; t += 0.1) {
      const value = evaluateJoule(t).energyJ;
      expect(value).toBeGreaterThanOrEqual(previous);
      previous = value;
    }
  });

  it('sums the per-phase contributions reported to the renderer', () => {
    const state = evaluateJoule(10);
    const summed = state.phases.reduce((total, phase) => total + phase.energyJ, 0);
    expect(summed).toBeCloseTo(state.energyJ);
    // Only the last phase is still accumulating at t = 10 s. Naming them is
    // clearer than indexing, and survives a reordering of the programme.
    const [first, second, third] = state.phases;
    expect(first?.energyJ).toBeCloseTo(8);
    expect(second?.energyJ).toBeCloseTo(32);
    expect(third?.energyJ).toBeCloseTo(2 * 2 * 4 * 2);
  });

  it('makes the phase slope ratios exactly 4× then 2×, which is I² and R', () => {
    const slopes = JOULE_PHASES.map((phase) => phase.currentA ** 2 * phase.resistanceOhm);
    const [first, second, third] = slopes;
    expect(first).toBeDefined();
    expect(first! > 0).toBe(true);
    expect(second! / first!).toBeCloseTo(4);
    expect(third! / second!).toBeCloseTo(2);
  });

  it('reports elbows whose cumulative heat, not per-phase energy, feeds the Q–t trace', () => {
    // The Q–t trace plots `cumulativeFullJ` at each phase boundary. Plotting a
    // phase's own `fullEnergyJ` there draws 8 → 32 → 64 J (slopes 2 → 6 → 8 W),
    // contradicting both the printed slope ratios and the live marker, which
    // already uses the cumulative `energyJ` ( JouleCanvas regression 2026-11-11).
    const state = evaluateJoule(JOULE_DURATION_SECONDS);
    const elbows = state.phases.map((phase) => phase.cumulativeFullJ);
    expect(elbows).toHaveLength(JOULE_PHASES.length);
    expect(elbows[0]).toBeCloseTo(8);
    expect(elbows[1]).toBeCloseTo(8 + 32);
    expect(elbows[2]).toBeCloseTo(104);

    // Slope between consecutive elbows is that phase's own I²R — the claim the
    // caption "斜率 = I²R" makes about the picture.
    const [, second, third] = state.phases;
    expect((elbows[1]! - elbows[0]!) / (second!.endSeconds - second!.startSeconds)).toBeCloseTo(second!.powerW);
    expect((elbows[2]! - elbows[1]!) / (third!.endSeconds - third!.startSeconds)).toBeCloseTo(third!.powerW);

    // The final elbow coincides with the live marker, so the curve never
    // disconnects from the number it annotates.
    expect(elbows[2]).toBeCloseTo(state.energyJ);
    expect(state.phases.at(-1)!.cumulativeFullJ).toBeCloseTo(jouleTotalEnergy(JOULE_PHASES));
  });
});

describe('joule programme — visual carriers follow the physics', () => {
  it('keeps ion vibration (heatLevel) monotonic with Q', () => {
    expect(evaluateJoule(0).heatLevel).toBe(0);
    expect(evaluateJoule(6).heatLevel).toBeGreaterThan(evaluateJoule(3).heatLevel);
    expect(evaluateJoule(12).heatLevel).toBeLessThan(1);
  });

  it('never encodes a lower Q as a hotter picture, across programmes', () => {
    // Regression: colour and vibration used the per-programme `heatFactor`, so
    // the 108 J comparison frame rendered cooler than the 104 J film frame.
    const endOfFilm = evaluateJoule(12);
    const comparison = evaluateJoule(6, { constantCurrentA: 3, constantResistanceOhm: 2 });
    expect(comparison.energyJ).toBeGreaterThan(endOfFilm.energyJ);
    expect(comparison.heatLevel).toBeGreaterThan(endOfFilm.heatLevel);
  });

  it('keeps heatLevel proportional to joules so the encoding is monotonic in Q', () => {
    const half = evaluateJoule(4, { constantCurrentA: 1, constantResistanceOhm: 2 });
    const whole = evaluateJoule(8, { constantCurrentA: 1, constantResistanceOhm: 2 });
    expect(whole.energyJ / half.energyJ).toBeCloseTo(2);
    expect(whole.heatLevel / half.heatLevel).toBeCloseTo(2);
  });

  it('keeps electron drift speed proportional to the instantaneous current', () => {
    expect(evaluateJoule(1).driftRate).toBe(1);
    expect(evaluateJoule(5).driftRate).toBe(2);
    // Resistance changes do not change drift speed: v_d depends on I, not R.
    expect(evaluateJoule(9).driftRate).toBe(2);
  });

  it('accumulates drift distance as ∫I dt, not as I·t', () => {
    // 1 A for 4 s + 2 A for 2 s.
    expect(jouleDriftDistance(JOULE_PHASES, 6)).toBeCloseTo(4 + 4);
    expect(evaluateJoule(6).driftDistance).toBeCloseTo(8);
  });

  it('never reports NaN or negative energy for any sampled instant', () => {
    for (let t = 0; t <= JOULE_DURATION_SECONDS; t += 0.25) {
      const state = evaluateJoule(t);
      expect(Number.isFinite(state.energyJ)).toBe(true);
      expect(state.energyJ).toBeGreaterThanOrEqual(0);
      expect(Number.isFinite(state.driftDistance)).toBe(true);
    }
  });
});

describe('joule programme — constant-input override for parameter keyframes', () => {
  it('uses Q = I²Rt for a held current and resistance', () => {
    const state = evaluateJoule(4, { constantCurrentA: 1, constantResistanceOhm: 2 });
    expect(state.energyJ).toBeCloseTo(8);
    expect(state.currentA).toBe(1);
  });

  it('scales Q with I² when only the current changes', () => {
    const base = evaluateJoule(6, { constantCurrentA: 1, constantResistanceOhm: 2 }).energyJ;
    const tripled = evaluateJoule(6, { constantCurrentA: 3, constantResistanceOhm: 2 }).energyJ;
    expect(tripled / base).toBeCloseTo(9);
  });

  it('scales Q linearly when only the resistance changes', () => {
    const base = evaluateJoule(6, { constantCurrentA: 1, constantResistanceOhm: 2 }).energyJ;
    const doubled = evaluateJoule(6, { constantCurrentA: 1, constantResistanceOhm: 4 }).energyJ;
    expect(doubled / base).toBeCloseTo(2);
  });
});
