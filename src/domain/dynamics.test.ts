import { describe, expect, it } from 'vitest';
import {
  consumeFixedTimestep,
  createFixedTimestepAccumulator,
  createSecondOrderVec3,
  lerpAngle,
  resetSecondOrderVec3,
  scaleFrameDelta,
  smoothstep,
  stepFirstOrderRelaxation,
  stepRK4Pair,
  stepSecondOrderVec3,
  stepThermalRelaxation,
} from './dynamics';

describe('dynamics — RK4 ODE integrator', () => {
  it('conserves harmonic oscillator energy far more accurately than explicit Euler over 20 periods', () => {
    const omega = 3.0;
    const state = { a: 1.0, b: 0.0 }; // x = 1, v = 0 -> E = 0.5 * omega^2 * x^2 + 0.5 * v^2 = 4.5
    const initialEnergy = 0.5 * omega * omega * state.a * state.a + 0.5 * state.b * state.b;
    const period = (Math.PI * 2) / omega;
    const dt = 1 / 120;
    const steps = Math.round((20 * period) / dt);

    for (let i = 0; i < steps; i += 1) {
      stepRK4Pair(state, dt, (x, v, out) => {
        out[0] = v;
        out[1] = -omega * omega * x;
      });
    }

    const finalEnergy = 0.5 * omega * omega * state.a * state.a + 0.5 * state.b * state.b;
    expect(Math.abs(finalEnergy - initialEnergy)).toBeLessThan(1e-4);
    expect(state.a).toBeCloseTo(1.0, 2);
  });
});

describe('dynamics — first-order & thermal relaxation', () => {
  it('reaches exact 1 - 1/e (~63.2%) after one time constant regardless of substep count', () => {
    const single = stepFirstOrderRelaxation(0, 1, 0.1, 0.1);
    let sub = 0;
    for (let i = 0; i < 10; i += 1) {
      sub = stepFirstOrderRelaxation(sub, 1, 0.1, 0.01);
    }
    expect(single).toBeCloseTo(1 - Math.exp(-1), 6);
    expect(sub).toBeCloseTo(single, 6);
  });

  it('uses separate rise/fall constants and agrees with the exponential analytic solution', () => {
    const heated = stepThermalRelaxation(0, 1, 0.075, 0.145, 0.08);
    const cooled = stepThermalRelaxation(1, 0, 0.075, 0.145, 0.08);
    expect(heated).toBeCloseTo(1 - Math.exp(-0.08 / 0.075), 12);
    expect(cooled).toBeCloseTo(Math.exp(-0.08 / 0.145), 12);
    expect(heated).toBeGreaterThan(1 - cooled);
  });
});

describe('dynamics — t3ssel8r second-order spring-damper', () => {
  it('converges critically damped without overshoot and stays stable under large dt', () => {
    const tracker = createSecondOrderVec3({ f: 2.5, zeta: 1.0, r: 0 }, 0, 0, 0);
    let maxVal = 0;
    for (let i = 0; i < 120; i += 1) {
      const [x] = stepSecondOrderVec3(tracker, 1 / 60, 10, 0, 0);
      maxVal = Math.max(maxVal, x);
      expect(Number.isFinite(x)).toBe(true);
    }
    expect(tracker.y[0]).toBeCloseTo(10, 2);
    expect(maxVal).toBeLessThanOrEqual(10.05);

    // Stability check under large frame hiccup
    const spike = stepSecondOrderVec3(tracker, 0.09, 20, -5, 4);
    expect(Number.isFinite(spike[0])).toBe(true);
    expect(Number.isFinite(spike[1])).toBe(true);
    expect(Number.isFinite(spike[2])).toBe(true);

    resetSecondOrderVec3(tracker, 1, 2, 3);
    expect(tracker.y).toEqual([1, 2, 3]);
    expect(tracker.yd).toEqual([0, 0, 0]);
  });

  it('exhibits physical overshoot when underdamped (zeta < 1)', () => {
    const spring = createSecondOrderVec3({ f: 3.0, zeta: 0.35, r: 0 }, 0, 0, 0);
    let peak = 0;
    for (let i = 0; i < 90; i += 1) {
      const [x] = stepSecondOrderVec3(spring, 1 / 60, 1, 0, 0);
      if (x > peak) peak = x;
    }
    expect(peak).toBeGreaterThan(1.15);
    expect(spring.y[0]).toBeCloseTo(1, 1);
  });
});

describe('dynamics — fixed-timestep accumulator & angular interpolation', () => {
  it('consumes exact fixed slices, caps spiral-of-death spikes, and returns alpha in [0, 1)', () => {
    const acc = createFixedTimestepAccumulator(1 / 120, 0.05);
    let steps = 0;
    const alpha1 = consumeFixedTimestep(acc, 0.0125, () => {
      steps += 1;
    });
    expect(steps).toBe(1);
    expect(alpha1).toBeCloseTo(0.5, 4);

    // Huge 1.0 s frame hiccup must be clamped to maxFrameDt = 0.05 s (6 slices, not 120)
    steps = 0;
    const alpha2 = consumeFixedTimestep(acc, 1.0, () => {
      steps += 1;
    });
    expect(steps).toBeLessThanOrEqual(7);
    expect(alpha2).toBeGreaterThanOrEqual(0);
    expect(alpha2).toBeLessThan(1);
  });

  it('interpolates angles cleanly across the ±π wrap boundary', () => {
    const mid = lerpAngle(Math.PI - 0.1, -Math.PI + 0.1, 0.5);
    expect(Math.abs(Math.abs(mid) - Math.PI)).toBeLessThan(1e-6);
  });

  it('computes C1 smoothstep boundaries cleanly', () => {
    expect(smoothstep(0, 1, -0.5)).toBe(0);
    expect(smoothstep(0, 1, 0.5)).toBe(0.5);
    expect(smoothstep(0, 1, 1.5)).toBe(1);
  });

  it('preserves high playback multiplier across 60 / 30 / 20 FPS while capping abnormal stalls', () => {
    const speed = 2.5;
    const duration = 10;
    for (const fps of [60, 30, 20]) {
      const acc = createFixedTimestepAccumulator(1 / 120, 0.25);
      let advanced = 0;
      const frames = fps * duration;
      for (let i = 0; i < frames; i += 1) {
        const scaled = scaleFrameDelta(1 / fps, speed, 0.05);
        consumeFixedTimestep(acc, scaled, (dt) => {
          advanced += dt;
        });
      }
      expect(advanced + acc.accumulator).toBeCloseTo(duration * speed, 2);
    }

    // Abnormal 2.0 s stall is capped at maxRealFrameDt * speed = 0.05 * 2.5 = 0.125 s
    expect(scaleFrameDelta(2.0, 2.5, 0.05)).toBeCloseTo(0.125, 6);
  });
});
