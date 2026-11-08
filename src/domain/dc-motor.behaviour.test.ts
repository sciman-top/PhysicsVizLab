import { describe, expect, it } from 'vitest';
import { evaluateMotor, type MotorOptions } from './dc-motor';

/**
 * Regression guards for the teaching claims the motor shot makes on screen.
 *
 * `dc-motor.test.ts` already covers direction, determinism and the commutated
 * run. These cases cover the *other* claims the workbench offers — "反转磁极 /
 * 反转电源 / 无换向器" — each of which is a sentence the viewer can check.
 */

const SAMPLE_STEP = 1 / 60;
const SHOT_SECONDS = 12;

/**
 * Net signed rotation, integrated from `theta` samples.
 *
 * `theta` is normalised to (-pi, pi], so end-minus-start measures a phase
 * difference, not rotation: 4 revolutions and 0.4 revolutions can share the same
 * delta. This is the only honest way to ask "did it turn".
 */
function netRotation(options: MotorOptions, seconds = SHOT_SECONDS): number {
  let total = 0;
  let previous = evaluateMotor({ ...options, timeSeconds: 0 }).theta;
  for (let t = SAMPLE_STEP; t <= seconds + 1e-9; t += SAMPLE_STEP) {
    const theta = evaluateMotor({ ...options, timeSeconds: t }).theta;
    let delta = theta - previous;
    while (delta > Math.PI) delta -= 2 * Math.PI;
    while (delta < -Math.PI) delta += 2 * Math.PI;
    total += delta;
    previous = theta;
  }
  return total;
}

describe('dc motor honours the workbench controls', () => {
  it('reverses the direction of rotation when the supply is reversed', () => {
    const forward = netRotation({ mode: 'commutator' });
    const reversed = netRotation({ mode: 'commutator', reversePower: true });
    expect(Math.sign(forward)).toBe(-Math.sign(reversed));
    // A model that stalls whenever the drive reverses would still pass a bare
    // sign check, so the reversed run must also cover real distance.
    expect(Math.abs(reversed)).toBeGreaterThan(Math.abs(forward) * 0.5);
  });

  it('reverses the direction of rotation when the poles are reversed', () => {
    const forward = netRotation({ mode: 'commutator' });
    const reversed = netRotation({ mode: 'commutator', reverseMagnetic: true });
    expect(Math.sign(forward)).toBe(-Math.sign(reversed));
    expect(Math.abs(reversed)).toBeGreaterThan(Math.abs(forward) * 0.5);
  });

  it('does not revolve like a commutated machine without a commutator', () => {
    // Without commutation the coil is driven one way only, so the machine cannot
    // sustain rotation: docs/03's claim is "无换向器会在某一姿态停转".
    const basic = Math.abs(netRotation({ mode: 'basic' }));
    const commutated = Math.abs(netRotation({ mode: 'commutator' }));
    expect(basic).toBeLessThan(commutated / 4);
  });

  /**
   * The claim is "停转" (come to rest), not merely "turns less".
   *
   * The previous test above passed while the rotor oscillated forever without
   * ever stopping: measured 2026-11-08 with the old friction constant, basic mode
   * crossed ω = 0 five times in 12 s and was still at −1.28 rad/s on the last
   * frame. A slow wobble is not a stopped rotor, and the shot exists to show the
   * difference between "keeps turning" and "stalls in one position".
   */
  it('comes to rest and stays there without a commutator', () => {
    // It must actually be turning first, or "stopped" is vacuous.
    const early = evaluateMotor({ timeSeconds: 1.5, mode: 'basic' });
    expect(Math.abs(early.omega)).toBeGreaterThan(0.2);

    // ...and then be at rest, still at rest, and remain at rest for the rest of
    // the shot: a single frozen sample could be a zero crossing.
    // Measured: last motion at 6.25 s, then perfectly still (θ pinned to 0.01848)
    // through the end of the 12 s shot.
    for (const t of [7, 8, 10, 12]) {
      const at = evaluateMotor({ timeSeconds: t, mode: 'basic' });
      expect(Math.abs(at.omega), `basic mode ω at t=${t}`).toBeLessThan(0.01);
    }
    const restTheta = evaluateMotor({ timeSeconds: 8, mode: 'basic' }).theta;
    for (const t of [10, 12]) {
      expect(evaluateMotor({ timeSeconds: t, mode: 'basic' }).theta, `basic θ at t=${t}`).toBeCloseTo(restTheta, 6);
    }

    // And the commutated machine must *not* be at rest, or the contrast the shot
    // draws would be between two stopped rotors.
    const commutated = evaluateMotor({ timeSeconds: 12, mode: 'commutator' });
    expect(Math.abs(commutated.omega)).toBeGreaterThan(1);
  });

  it('changes direction only on request in manual-swap mode', () => {
    const untouched = evaluateMotor({ timeSeconds: 3, mode: 'manual_swap' });
    const swapped = evaluateMotor({ timeSeconds: 3, mode: 'manual_swap', manualSwap: true });
    expect(Math.sign(untouched.currentDirection)).toBe(-Math.sign(swapped.currentDirection));
  });
});
