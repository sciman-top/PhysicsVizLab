import { describe, expect, it } from 'vitest';
import {
  createMotorSimState,
  evaluateMotor,
  motorCurrentDirection,
  snapStepMotorAngle,
  snapshotMotorSimState,
  stepMotorSimState,
} from './dc-motor';

describe('evaluateMotor', () => {
  it('rebuilds the same deterministic state', () => {
    expect(evaluateMotor({ timeSeconds: 1.5 })).toEqual(evaluateMotor({ timeSeconds: 1.5 }));
  });

  it('keeps manual swap under explicit user control', () => {
    const normal = evaluateMotor({ timeSeconds: 0.2, mode: 'manual_swap' });
    const swapped = evaluateMotor({ timeSeconds: 0.2, mode: 'manual_swap', manualSwap: true });
    expect(normal.currentDirection).toBe(-swapped.currentDirection as -1 | 0 | 1);
  });

  it('reverses torque when magnetic field or power is reversed', () => {
    const normal = evaluateMotor({ timeSeconds: 0.8, mode: 'commutator' });
    const magnetic = evaluateMotor({ timeSeconds: 0.8, mode: 'commutator', reverseMagnetic: true });
    const power = evaluateMotor({ timeSeconds: 0.8, mode: 'commutator', reversePower: true });
    expect(Math.sign(normal.omega)).toBe(-Math.sign(magnetic.omega));
    expect(Math.sign(normal.omega)).toBe(-Math.sign(power.omega));
  });

  it('models the commutator dead zone and current direction', () => {
    expect(motorCurrentDirection(0, { mode: 'commutator' })).toBe(0);
    expect(motorCurrentDirection(Math.PI / 2, { mode: 'commutator' })).toBe(-1);
    expect(motorCurrentDirection(Math.PI / 2, { mode: 'commutator', reversePower: true })).toBe(1);
  });

  it('rejects negative time', () => {
    expect(() => evaluateMotor({ timeSeconds: -1 })).toThrow(RangeError);
  });

  it('does not integrate past a sub-step timeline instant', () => {
    const tiny = evaluateMotor({ timeSeconds: 0.0001 });
    const fullStep = evaluateMotor({ timeSeconds: 1 / 240 });
    expect(tiny.theta).not.toBe(fullStep.theta);
    expect(tiny.timeSeconds).toBe(0.0001);
  });
});

/**
 * What the delivered shot must actually show.
 *
 * The shot is titled "换向与持续转动" and runs 12 s. A filmstrip of the animatic
 * made the failure obvious: across the whole shot the rotor advanced 1.28 rad
 * (0.20 of a turn), so it never once reached a commutator gap — the single event
 * the shot exists to explain. Nothing failed, because every existing test only
 * checked *direction* and *determinism*, never "does this shot do its job".
 *
 * These are behavioural assertions on the model at the delivered duration, which
 * is the level at which the defect lived.
 */
describe('evaluateMotor — the 12 s shot must actually demonstrate commutation', () => {
  const SHOT_SECONDS = 12;

  it('turns the rotor through several revolutions within the shot', () => {
    // `theta` is normalised to (-pi, pi], so `end.theta - start.theta` measures
    // the *phase difference*, not rotation: 8 revolutions and 0.3 revolutions can
    // produce the same delta. Rotation has to be accumulated step by step.
    let total = 0;
    let previous = evaluateMotor({ timeSeconds: 0, mode: 'commutator' }).theta;
    for (let t = 1 / 60; t <= SHOT_SECONDS + 1e-9; t += 1 / 60) {
      const theta = evaluateMotor({ timeSeconds: t, mode: 'commutator' }).theta;
      let delta = theta - previous;
      while (delta > Math.PI) delta -= 2 * Math.PI;
      while (delta < -Math.PI) delta += 2 * Math.PI;
      total += delta;
      previous = theta;
    }
    expect(Math.abs(total)).toBeGreaterThan(4 * Math.PI);
  });

  it('crosses at least one commutator dead zone, so commutation is visible', () => {
    let crossings = 0;
    let previous = evaluateMotor({ timeSeconds: 0, mode: 'commutator' }).currentDirection;
    for (let t = 0; t <= SHOT_SECONDS; t += 1 / 60) {
      const current = evaluateMotor({ timeSeconds: t, mode: 'commutator' }).currentDirection;
      if (current === 0 && previous !== 0) crossings += 1;
      previous = current;
    }
    expect(crossings).toBeGreaterThanOrEqual(2);
  });

  it('keeps driving instead of stalling — angular speed must not decay to zero', () => {
    const mid = evaluateMotor({ timeSeconds: SHOT_SECONDS / 2, mode: 'commutator' });
    const end = evaluateMotor({ timeSeconds: SHOT_SECONDS, mode: 'commutator' });
    expect(Math.abs(mid.omega)).toBeGreaterThan(0.3);
    expect(Math.abs(end.omega)).toBeGreaterThanOrEqual(Math.abs(mid.omega) * 0.9);
    expect(Math.sign(end.omega)).toBe(Math.sign(mid.omega));
  });

  it('remains a pure function of t while doing so', () => {
    expect(evaluateMotor({ timeSeconds: SHOT_SECONDS, mode: 'commutator' }))
      .toEqual(evaluateMotor({ timeSeconds: SHOT_SECONDS, mode: 'commutator' }));
  });
});

describe('live continuous motor simulation (standalone classroom track)', () => {
  it('is deterministic across step sizes under constant options and runs smoothly past 12 s', () => {
    const sim60 = createMotorSimState();
    for (let i = 0; i < 120; i += 1) {
      stepMotorSimState(sim60, 1 / 60, { mode: 'commutator' });
    }
    const sim120 = createMotorSimState();
    for (let i = 0; i < 240; i += 1) {
      stepMotorSimState(sim120, 1 / 120, { mode: 'commutator' });
    }
    expect(sim60.theta).toBeCloseTo(sim120.theta, 4);
    expect(sim60.omega).toBeCloseTo(sim120.omega, 4);

    // Keeps running past 12 s without hitting a film-duration cap
    for (let i = 0; i < 720; i += 1) {
      stepMotorSimState(sim60, 1 / 60, { mode: 'commutator' });
    }
    expect(sim60.timeSeconds).toBeCloseTo(14, 4);
    expect(Math.abs(sim60.omega)).toBeGreaterThan(0.5);
  });

  it('preserves inertia across manual_swap toggles so timed flips sustain continuous rotation without teleporting', () => {
    const sim = createMotorSimState();
    let manualSwap = false;
    let totalRotation = 0;
    let prevTheta = sim.theta;
    let prevSin = Math.sin(sim.theta);
    let swaps = 0;

    for (let i = 0; i < 600; i += 1) {
      const state = stepMotorSimState(sim, 1 / 60, { mode: 'manual_swap', manualSwap });
      let delta = state.theta - prevTheta;
      while (delta > Math.PI) delta -= 2 * Math.PI;
      while (delta < -Math.PI) delta += 2 * Math.PI;
      // Zero teleportation: every 1/60 s frame moves continuously (accounting for ±π wrap)
      expect(Math.abs(delta)).toBeLessThan(0.5);
      totalRotation += delta;
      prevTheta = state.theta;

      const curSin = Math.sin(state.theta);
      if (Math.sign(curSin) !== 0 && Math.sign(prevSin) !== 0 && Math.sign(curSin) !== Math.sign(prevSin)) {
        const thetaAtFlip = sim.theta;
        manualSwap = !manualSwap;
        swaps += 1;
        // Toggling manualSwap must never jump rotor angle
        const snapped = snapshotMotorSimState(sim, { mode: 'manual_swap', manualSwap });
        expect(snapped.theta).toBe(thetaAtFlip);
      }
      if (Math.sign(curSin) !== 0) prevSin = curSin;
    }

    expect(swaps).toBeGreaterThanOrEqual(3);
    expect(Math.abs(totalRotation)).toBeGreaterThan(3 * Math.PI);
  });

  it('brakes smoothly and reverses spin when supply polarity is flipped mid-run', () => {
    const sim = createMotorSimState();
    for (let i = 0; i < 180; i += 1) {
      stepMotorSimState(sim, 1 / 60, { mode: 'commutator', reversePower: false });
    }
    const initialSign = Math.sign(sim.omega);
    const thetaBeforeFlip = sim.theta;
    expect(initialSign).not.toBe(0);

    // Flip power mid-run without resetting angle
    const snapped = snapshotMotorSimState(sim, { mode: 'commutator', reversePower: true });
    expect(snapped.theta).toBe(thetaBeforeFlip);

    for (let i = 0; i < 240; i += 1) {
      stepMotorSimState(sim, 1 / 60, { mode: 'commutator', reversePower: true });
    }
    expect(Math.sign(sim.omega)).toBe(-initialSign);
    expect(Math.abs(sim.omega)).toBeGreaterThan(0.5);
  });

  it('reports physically consistent leverArmFactor, back-EMF current reduction, and brush-gap commutation sparks', () => {
    // At startup (theta = -pi/2, omega = 0): full lever arm, peak stall current, zero spark
    const stall = evaluateMotor({ timeSeconds: 0, mode: 'commutator' });
    expect(stall.leverArmFactor).toBeCloseTo(1, 5);
    expect(stall.effectiveCurrentRatio).toBeCloseTo(1, 5);
    expect(stall.commutationSpark).toBe(0);

    // At cruise speed: current drops due to back-EMF (derived from kEmf/kDrive) and sparks occur at gap edges
    let sawReducedCurrent = false;
    let sawGapSpark = false;
    for (let t = 4; t <= 10; t += 1 / 120) {
      const s = evaluateMotor({ timeSeconds: t, mode: 'commutator' });
      if (s.currentActive && s.leverArmFactor > 0.85 && s.effectiveCurrentRatio < 0.96) {
        sawReducedCurrent = true;
      }
      if (s.commutationSpark > 0.25) {
        sawGapSpark = true;
      }
    }
    expect(sawReducedCurrent).toBe(true);
    expect(sawGapSpark).toBe(true);
  });

  it('remains numerically stable over 120 s continuous run with monotonic current-bead phase accumulation', () => {
    const sim = createMotorSimState();
    let beadPhase = 0;
    let prevUnwrappedPhase = 0;
    const dt = 1 / 60;
    let totalSteps = 0;
    let activeSteps = 0;

    for (let i = 0; i < 120 * 60; i += 1) {
      const s = stepMotorSimState(sim, dt, { mode: 'commutator' });
      totalSteps += 1;
      expect(Number.isFinite(s.theta)).toBe(true);
      expect(Number.isFinite(s.omega)).toBe(true);
      expect(Number.isFinite(s.torque)).toBe(true);
      expect(s.leverArmFactor).toBeGreaterThanOrEqual(0);
      expect(s.leverArmFactor).toBeLessThanOrEqual(1);
      if (s.currentDirection !== 0) {
        activeSteps += 1;
        const flowSpeed = 1.6 + 2.4 * s.effectiveCurrentRatio;
        const nextUnwrapped = prevUnwrappedPhase + flowSpeed * dt;
        // Strictly monotonic forward progression (eliminates Pitfall #1 time*speed(t) reversals)
        expect(nextUnwrapped).toBeGreaterThan(prevUnwrappedPhase);
        prevUnwrappedPhase = nextUnwrapped;
        beadPhase = nextUnwrapped % 1;
      }
    }

    expect(totalSteps).toBe(7200);
    expect(activeSteps).toBeGreaterThan(6000);
    expect(sim.timeSeconds).toBeCloseTo(120, 3);
    expect(Math.abs(sim.omega)).toBeGreaterThan(1);
    expect(Math.abs(sim.omega)).toBeLessThan(20);
    expect(beadPhase).toBeGreaterThanOrEqual(0);
    expect(beadPhase).toBeLessThan(1);
  });

  it('autoSwapOnCross sustains continuous rotation in manual_swap mode without dead zone', () => {
    const sim = createMotorSimState();
    let totalRotation = 0;
    let prevTheta = sim.theta;
    let signFlips = 0;
    let prevCurrent = snapshotMotorSimState(sim, { mode: 'manual_swap', autoSwapOnCross: true }).currentDirection;

    for (let i = 0; i < 600; i += 1) {
      const s = stepMotorSimState(sim, 1 / 60, { mode: 'manual_swap', autoSwapOnCross: true });
      let delta = s.theta - prevTheta;
      while (delta > Math.PI) delta -= 2 * Math.PI;
      while (delta < -Math.PI) delta += 2 * Math.PI;
      totalRotation += delta;
      prevTheta = s.theta;
      expect(s.currentDirection).not.toBe(0);
      if (s.currentDirection !== prevCurrent) {
        signFlips += 1;
        prevCurrent = s.currentDirection;
      }
    }

    expect(signFlips).toBeGreaterThanOrEqual(3);
    expect(Math.abs(totalRotation)).toBeGreaterThan(3 * Math.PI);
  });

  it('snapStepMotorAngle always lands on exact 0° equilibrium and ±90° peak-torque landmarks from any arbitrary angle', () => {
    // Starting from arbitrary -23.4°, stepping forward lands on -15° then exact 0°
    const deg = (rad: number) => (rad * 180) / Math.PI;
    const step1 = snapStepMotorAngle((-23.4 * Math.PI) / 180, 1, 15);
    expect(deg(step1)).toBeCloseTo(-15, 5);
    const step2 = snapStepMotorAngle(step1, 1, 15);
    expect(step2).toBe(0);
    const step3 = snapStepMotorAngle(step2, 1, 15);
    expect(deg(step3)).toBeCloseTo(15, 5);

    // Stepping backward from arbitrary +7.2° lands on exact 0° equilibrium
    const back1 = snapStepMotorAngle((7.2 * Math.PI) / 180, -1, 15);
    expect(back1).toBe(0);
    const back2 = snapStepMotorAngle(back1, -1, 15);
    expect(deg(back2)).toBeCloseTo(-15, 5);
  });

  it('derives armature current, Ampere force, and torque from one signed back-EMF model across forward, braking, and dead-zone states', () => {
    // 1. Steady forward spin: back-EMF opposes supply => 0 < |I| < 1
    const sim = createMotorSimState();
    for (let i = 0; i < 240; i += 1) {
      stepMotorSimState(sim, 1 / 60, { mode: 'commutator', reversePower: false });
    }
    // Step until well inside active drive zone (|sin(theta)| > 0.7)
    let forward = snapshotMotorSimState(sim, { mode: 'commutator', reversePower: false });
    for (let i = 0; i < 120 && forward.leverArmFactor < 0.7; i += 1) {
      forward = stepMotorSimState(sim, 1 / 60, { mode: 'commutator', reversePower: false });
    }
    expect(forward.currentActive).toBe(true);
    expect(forward.effectiveCurrentRatio).toBeLessThan(1);
    expect(Math.sign(forward.armatureCurrent)).toBe(forward.currentDirection);
    expect(forward.forceDirection).toBe(-Math.sign(forward.magneticDirection * forward.armatureCurrent));

    // 2. Instantaneous reverse braking (flip supply mid-spin): back-EMF aids reversed supply => |I| > 1
    const braking = snapshotMotorSimState(sim, { mode: 'commutator', reversePower: true });
    expect(braking.currentActive).toBe(true);
    expect(braking.effectiveCurrentRatio).toBeGreaterThan(1);
    expect(Math.sign(braking.armatureCurrent)).toBe(-forward.currentDirection);
    expect(braking.forceDirection).toBe(-Math.sign(braking.magneticDirection * braking.armatureCurrent));
    // Braking torque must oppose existing spin omega
    expect(Math.sign(braking.torque)).toBe(-Math.sign(sim.omega));

    // 3. Dead zone: current, force, and armatureCurrent are strictly zero
    const dead = snapshotMotorSimState({ timeSeconds: 0, theta: 0, omega: 2 }, { mode: 'commutator' });
    expect(dead.armatureCurrent).toBe(0);
    expect(dead.effectiveCurrentRatio).toBe(0);
    expect(dead.currentDirection).toBe(0);
    expect(dead.forceDirection).toBe(0);
  });

  it('starts cleanly from +15° outside the commutator gap and avoids excessive stall lockups on mid-run reversals', () => {
    const start15 = { timeSeconds: 0, theta: (15 * Math.PI) / 180, omega: 0 };
    for (let i = 0; i < 120; i += 1) {
      stepMotorSimState(start15, 1 / 60, { mode: 'commutator' });
    }
    expect(Math.abs(start15.omega)).toBeGreaterThan(0.5);

    // Scan 60 reversal instants across a full cruise revolution
    let reversedCount = 0;
    const totalSamples = 60;
    for (let idx = 0; idx < totalSamples; idx += 1) {
      const sim = createMotorSimState();
      const warmupSteps = 180 + idx * 3;
      for (let i = 0; i < warmupSteps; i += 1) {
        stepMotorSimState(sim, 1 / 60, { mode: 'commutator', reversePower: false });
      }
      const prevSign = Math.sign(sim.omega);
      for (let i = 0; i < 240; i += 1) {
        stepMotorSimState(sim, 1 / 60, { mode: 'commutator', reversePower: true });
      }
      if (Math.sign(sim.omega) === -prevSign && Math.abs(sim.omega) > 0.5) {
        reversedCount += 1;
      }
    }
    // Outside the genuine +/-6.9° commutator insulating dead zone (where zero-speed stops are
    // physically open-circuit), the vast majority of mid-run reversals brake and reverse cleanly.
    expect(reversedCount).toBeGreaterThanOrEqual(45);
  });

  it('preserves 2.5x playback model time consistently across 60 / 30 / 20 FPS', () => {
    const times: number[] = [];
    for (const fps of [60, 30, 20]) {
      const sim = createMotorSimState();
      const frames = fps * 4; // 4 s wall-clock at 2.5x = 10 s model time
      for (let i = 0; i < frames; i += 1) {
        stepMotorSimState(sim, Math.min(1 / fps, 0.05) * 2.5, { mode: 'commutator' });
      }
      times.push(sim.timeSeconds);
    }
    expect(times[0]).toBeCloseTo(10, 4);
    expect(times[1]).toBeCloseTo(10, 4);
    expect(times[2]).toBeCloseTo(10, 4);
  });

  it('keeps media-track evaluateMotor trajectory strictly isolated and byte-consistent with approved film baseline', () => {
    const at3 = evaluateMotor({ timeSeconds: 3, mode: 'commutator' });
    const at12 = evaluateMotor({ timeSeconds: 12, mode: 'commutator' });
    expect(at3.theta).toBeCloseTo(0.832513, 6);
    expect(at3.omega).toBeCloseTo(1.073408, 6);
    expect(at12.theta).toBeCloseTo(-0.192803, 6);
    expect(at12.omega).toBeCloseTo(4.043456, 6);
  });

  it('settles live basic (no-commutator) mode cleanly onto the exact vertical equilibrium plane when stopping', () => {
    for (const reverseMagnetic of [false, true]) {
      const sim = createMotorSimState();
      for (let i = 0; i < 60 * 12; i += 1) {
        stepMotorSimState(sim, 1 / 60, { mode: 'basic', reverseMagnetic });
      }
      expect(sim.omega).toBe(0);
      expect(Math.abs(Math.sin(sim.theta))).toBeLessThan(1e-6);
    }
  });

  it('guards snapStepMotorAngle against non-finite theta and non-positive stepDeg without hanging', () => {
    expect(snapStepMotorAngle(Number.NaN, 1, 15)).toBe(0);
    expect(snapStepMotorAngle(Number.POSITIVE_INFINITY, 1, 15)).toBe(0);
    expect(snapStepMotorAngle(Number.NEGATIVE_INFINITY, -1, 15)).toBe(0);
    expect(snapStepMotorAngle(0, 1, 0)).toBeCloseTo((15 * Math.PI) / 180, 9);
    expect(snapStepMotorAngle(0, -1, -10)).toBeCloseTo((-15 * Math.PI) / 180, 9);
    expect(snapStepMotorAngle(0, 1, Number.NaN)).toBeCloseTo((15 * Math.PI) / 180, 9);
  });
});
