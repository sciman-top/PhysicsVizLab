/**
 * Shared Critically-Damped 3D Camera Glide Controller for PhysicsVizLab.
 *
 * Strictly obeys PhysicsVizLab motion discipline (`visual-ladder-and-motion.md`):
 *   - Camera preset/reset switches glide without overshoot via `createSecondOrderVec3`
 *     (`dynamics.ts`, t3ssel8r f = 2.15 Hz, zeta = 1.0, r = 0)
 *   - Aborts immediately when the user grabs OrbitControls manually
 *   - Supports optional FOV critically-damped interpolation
 *   - Snaps immediately when `immediate === true` (e.g. `prefersReducedMotion()`)
 */

import {
  createSecondOrderVec3,
  resetSecondOrderVec3,
  stepSecondOrderVec3,
  type SecondOrderVec3State,
} from '../domain/dynamics';
import { stepCriticallyDampedSpring, type SpringState } from '../domain/optics/spring';

export type Vec3Tuple = readonly [number, number, number];

export interface CameraMotionRig {
  readonly isActive: () => boolean;
  /** Command a smooth critically-damped glide (or immediate snap when `immediate === true`). */
  setGoal: (
    fromPos: Vec3Tuple,
    fromTarget: Vec3Tuple,
    fromFov: number,
    toPos: Vec3Tuple,
    toTarget: Vec3Tuple,
    toFov: number,
    immediate?: boolean,
  ) => void;
  /** Cancel any in-flight glide immediately (e.g., when user grabs OrbitControls). */
  cancel: () => void;
  /** Advance one frame; returns current pose & whether further animation frames are needed. */
  step: (dtSec: number) => {
    pos: Vec3Tuple;
    target: Vec3Tuple;
    fov: number;
    active: boolean;
  };
}

/**
 * Critically damped second-order camera glide controller (f = 2.15 Hz, zeta = 1.0, r = 0):
 * settles smoothly within ~0.45 s with zero overshoot and crisp stop threshold.
 */
export function createCameraMotionRig(
  initialPos: Vec3Tuple,
  initialTarget: Vec3Tuple,
  initialFov = 35,
): CameraMotionRig {
  const posDyn: SecondOrderVec3State = createSecondOrderVec3(
    { f: 2.15, zeta: 1.0, r: 0 },
    initialPos[0],
    initialPos[1],
    initialPos[2],
  );
  const targetDyn: SecondOrderVec3State = createSecondOrderVec3(
    { f: 2.15, zeta: 1.0, r: 0 },
    initialTarget[0],
    initialTarget[1],
    initialTarget[2],
  );
  let fovSpring: SpringState = { value: initialFov, velocity: 0 };

  let goalPos: [number, number, number] = [initialPos[0], initialPos[1], initialPos[2]];
  let goalTarget: [number, number, number] = [initialTarget[0], initialTarget[1], initialTarget[2]];
  let goalFov = initialFov;
  let active = false;

  const setGoal: CameraMotionRig['setGoal'] = (
    fromPos,
    fromTarget,
    fromFov,
    toPos,
    toTarget,
    toFov,
    immediate = false,
  ) => {
    goalPos = [toPos[0], toPos[1], toPos[2]];
    goalTarget = [toTarget[0], toTarget[1], toTarget[2]];
    goalFov = toFov;

    const posDelta = Math.hypot(toPos[0] - fromPos[0], toPos[1] - fromPos[1], toPos[2] - fromPos[2]);
    const tgtDelta = Math.hypot(
      toTarget[0] - fromTarget[0],
      toTarget[1] - fromTarget[1],
      toTarget[2] - fromTarget[2],
    );
    const fovDelta = Math.abs(toFov - fromFov);

    if (immediate || (posDelta < 0.02 && tgtDelta < 0.02 && fovDelta < 0.05)) {
      resetSecondOrderVec3(posDyn, toPos[0], toPos[1], toPos[2]);
      resetSecondOrderVec3(targetDyn, toTarget[0], toTarget[1], toTarget[2]);
      fovSpring = { value: toFov, velocity: 0 };
      active = false;
      return;
    }

    resetSecondOrderVec3(posDyn, fromPos[0], fromPos[1], fromPos[2]);
    resetSecondOrderVec3(targetDyn, fromTarget[0], fromTarget[1], fromTarget[2]);
    fovSpring = { value: fromFov, velocity: 0 };
    active = true;
  };

  const cancel = () => {
    active = false;
  };

  const step: CameraMotionRig['step'] = (dtSec) => {
    if (!active) {
      return {
        pos: [posDyn.y[0], posDyn.y[1], posDyn.y[2]],
        target: [targetDyn.y[0], targetDyn.y[1], targetDyn.y[2]],
        fov: fovSpring.value,
        active: false,
      };
    }

    const dt = Math.min(Math.max(Number.isFinite(dtSec) ? dtSec : 1 / 60, 1 / 240), 0.05);
    const nextPos = stepSecondOrderVec3(posDyn, dt, goalPos[0], goalPos[1], goalPos[2]);
    const nextTarget = stepSecondOrderVec3(targetDyn, dt, goalTarget[0], goalTarget[1], goalTarget[2]);
    fovSpring = stepCriticallyDampedSpring(fovSpring, goalFov, 13.5, dt);

    const remPos = Math.hypot(
      goalPos[0] - nextPos[0],
      goalPos[1] - nextPos[1],
      goalPos[2] - nextPos[2],
    );
    const remTgt = Math.hypot(
      goalTarget[0] - nextTarget[0],
      goalTarget[1] - nextTarget[1],
      goalTarget[2] - nextTarget[2],
    );
    const remVel = Math.hypot(posDyn.yd[0], posDyn.yd[1], posDyn.yd[2]);
    const remFov = Math.abs(goalFov - fovSpring.value);

    if (remPos < 0.025 && remTgt < 0.02 && remVel < 0.08 && remFov < 0.04) {
      resetSecondOrderVec3(posDyn, goalPos[0], goalPos[1], goalPos[2]);
      resetSecondOrderVec3(targetDyn, goalTarget[0], goalTarget[1], goalTarget[2]);
      fovSpring = { value: goalFov, velocity: 0 };
      active = false;
    }

    return {
      pos: [posDyn.y[0], posDyn.y[1], posDyn.y[2]],
      target: [targetDyn.y[0], targetDyn.y[1], targetDyn.y[2]],
      fov: fovSpring.value,
      active,
    };
  };

  return {
    isActive: () => active,
    setGoal,
    cancel,
    step,
  };
}
