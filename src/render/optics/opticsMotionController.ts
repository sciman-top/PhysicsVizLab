/**
 * Smooth Camera Glide & Critically-Damped Rail Motion Controllers for ConvexLensCanvas.
 *
 * Strictly obeys PhysicsVizLab motion discipline (`visual-ladder-and-motion.md`):
 *   - Direct pointer dragging stays 0-latency 1:1 (never lagged by springs)
 *   - Discrete preset switches / autofocus / reversibility jumps glide smoothly along the
 *     optical rail via the verified analytical critically damped spring (`spring.ts`)
 *   - Camera preset switches glide without overshoot via `createSecondOrderVec3` (`dynamics.ts`)
 *     and abort immediately when the user grabs OrbitControls manually
 *   - Automatically snaps immediately when `prefersReducedMotion()` is active
 */

import {
  createSecondOrderVec3,
  resetSecondOrderVec3,
  stepSecondOrderVec3,
  type SecondOrderVec3State,
} from '../../domain/dynamics';
import { stepCriticallyDampedSpring, type SpringState } from '../../domain/optics/spring';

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

export interface RailMotionSnapshot {
  readonly objectDistanceCm: number;
  readonly screenDistanceCm: number;
  readonly lensXCm: number;
  readonly occluderXCm: number;
  readonly focalLengthCm: number;
  readonly lensOffsetYCm?: number;
  readonly sourceOffsetYCm?: number;
  readonly screenOffsetYCm?: number;
  readonly occluderOffsetYCm?: number;
  readonly candleBaseYCm?: number;
  readonly waxHeightCm?: number;
}

export interface RailMotionSmoother {
  readonly isAnimating: () => boolean;
  /** Feed latest target optical coordinates; jumps > jumpThresholdCm glide smoothly unless immediate. */
  setTargets: (targets: RailMotionSnapshot, immediate?: boolean) => void;
  /** Snap immediately to current targets (used on drag start, mode switch, or reduced motion). */
  snapToTargets: (targets: RailMotionSnapshot) => void;
  /** Advance one frame via analytical critically-damped spring (`spring.ts`). */
  step: (dtSec: number) => RailMotionSnapshot;
  readonly getCurrent: () => RailMotionSnapshot;
}

type FullRailMotionKey =
  | 'objectDistanceCm'
  | 'screenDistanceCm'
  | 'lensXCm'
  | 'occluderXCm'
  | 'focalLengthCm'
  | 'lensOffsetYCm'
  | 'sourceOffsetYCm'
  | 'screenOffsetYCm'
  | 'occluderOffsetYCm'
  | 'candleBaseYCm'
  | 'waxHeightCm';

const RAIL_KEYS: ReadonlyArray<FullRailMotionKey> = [
  'objectDistanceCm',
  'screenDistanceCm',
  'lensXCm',
  'occluderXCm',
  'focalLengthCm',
  'lensOffsetYCm',
  'sourceOffsetYCm',
  'screenOffsetYCm',
  'occluderOffsetYCm',
  'candleBaseYCm',
  'waxHeightCm',
];

const VERTICAL_KEYS = new Set<FullRailMotionKey>([
  'lensOffsetYCm',
  'sourceOffsetYCm',
  'screenOffsetYCm',
  'occluderOffsetYCm',
  'candleBaseYCm',
  'waxHeightCm',
]);

/**
 * Critically damped rail & vertical-axis carriage smoother powered by `stepCriticallyDampedSpring`.
 * Distinguishes live dragging (tiny per-frame deltas -> instant 0-latency tracking)
 * from discrete button/preset/autofocus/coaxial-align jumps (tactile ~250 ms mechanical glide in X and Y).
 */
export function createRailMotionSmoother(
  initial: RailMotionSnapshot,
  options?: { omegaRadPerSec?: number; jumpThresholdCm?: number },
): RailMotionSmoother {
  const omega = options?.omegaRadPerSec ?? 16.5;
  const jumpThreshold = options?.jumpThresholdCm ?? 0.65;
  const verticalThreshold = Math.min(jumpThreshold, 0.35);

  const readField = (snap: RailMotionSnapshot, k: FullRailMotionKey, fallback: number): number => {
    const val = snap[k];
    return typeof val === 'number' && Number.isFinite(val) ? val : fallback;
  };

  const states: Record<FullRailMotionKey, SpringState> = {
    objectDistanceCm: { value: initial.objectDistanceCm, velocity: 0 },
    screenDistanceCm: { value: initial.screenDistanceCm, velocity: 0 },
    lensXCm: { value: initial.lensXCm, velocity: 0 },
    occluderXCm: { value: initial.occluderXCm, velocity: 0 },
    focalLengthCm: { value: initial.focalLengthCm, velocity: 0 },
    lensOffsetYCm: { value: readField(initial, 'lensOffsetYCm', 0), velocity: 0 },
    sourceOffsetYCm: { value: readField(initial, 'sourceOffsetYCm', 0), velocity: 0 },
    screenOffsetYCm: { value: readField(initial, 'screenOffsetYCm', 0), velocity: 0 },
    occluderOffsetYCm: { value: readField(initial, 'occluderOffsetYCm', 0), velocity: 0 },
    candleBaseYCm: { value: readField(initial, 'candleBaseYCm', -5.4), velocity: 0 },
    waxHeightCm: { value: readField(initial, 'waxHeightCm', 5.0), velocity: 0 },
  };
  const targets: Record<FullRailMotionKey, number> = {
    objectDistanceCm: states.objectDistanceCm.value,
    screenDistanceCm: states.screenDistanceCm.value,
    lensXCm: states.lensXCm.value,
    occluderXCm: states.occluderXCm.value,
    focalLengthCm: states.focalLengthCm.value,
    lensOffsetYCm: states.lensOffsetYCm.value,
    sourceOffsetYCm: states.sourceOffsetYCm.value,
    screenOffsetYCm: states.screenOffsetYCm.value,
    occluderOffsetYCm: states.occluderOffsetYCm.value,
    candleBaseYCm: states.candleBaseYCm.value,
    waxHeightCm: states.waxHeightCm.value,
  };
  let animating = false;

  const snapToTargets = (next: RailMotionSnapshot) => {
    for (const k of RAIL_KEYS) {
      const val = readField(next, k, targets[k]);
      targets[k] = val;
      states[k] = { value: val, velocity: 0 };
    }
    animating = false;
  };

  const setTargets = (next: RailMotionSnapshot, immediate = false) => {
    if (immediate) {
      snapToTargets(next);
      return;
    }
    let anyActive = false;
    for (const k of RAIL_KEYS) {
      const prevTarget = targets[k];
      const nextTarget = readField(next, k, prevTarget);
      targets[k] = nextTarget;
      const thresh = VERTICAL_KEYS.has(k) ? verticalThreshold : jumpThreshold;
      const targetJump = Math.abs(nextTarget - prevTarget);
      const curErr = Math.abs(nextTarget - states[k].value);
      if (targetJump <= thresh && curErr <= thresh && Math.abs(states[k].velocity) < 0.05) {
        // Direct drag or fine slider increment: 0-latency tracking
        states[k] = { value: nextTarget, velocity: 0 };
      } else if (curErr > 0.006) {
        anyActive = true;
      } else {
        states[k] = { value: nextTarget, velocity: 0 };
      }
    }
    animating = anyActive;
  };

  const getCurrent = (): RailMotionSnapshot => ({
    objectDistanceCm: states.objectDistanceCm.value,
    screenDistanceCm: states.screenDistanceCm.value,
    lensXCm: states.lensXCm.value,
    occluderXCm: states.occluderXCm.value,
    focalLengthCm: states.focalLengthCm.value,
    lensOffsetYCm: states.lensOffsetYCm.value,
    sourceOffsetYCm: states.sourceOffsetYCm.value,
    screenOffsetYCm: states.screenOffsetYCm.value,
    occluderOffsetYCm: states.occluderOffsetYCm.value,
    candleBaseYCm: states.candleBaseYCm.value,
    waxHeightCm: states.waxHeightCm.value,
  });

  const step = (dtSec: number): RailMotionSnapshot => {
    if (!animating) return getCurrent();
    const dt = Math.min(Math.max(Number.isFinite(dtSec) ? dtSec : 1 / 60, 1 / 240), 0.05);
    let stillMoving = false;
    for (const k of RAIL_KEYS) {
      const target = targets[k];
      const nextState = stepCriticallyDampedSpring(states[k], target, omega, dt);
      if (Math.abs(target - nextState.value) < 0.006 && Math.abs(nextState.velocity) < 0.035) {
        states[k] = { value: target, velocity: 0 };
      } else {
        states[k] = nextState;
        stillMoving = true;
      }
    }
    animating = stillMoving;
    return getCurrent();
  };

  return {
    isAnimating: () => animating,
    setTargets,
    snapToTargets,
    step,
    getCurrent,
  };
}

export interface OpticalParamDampener<K extends string> {
  readonly isAnimating: () => boolean;
  readonly setTargets: (next: Record<K, number>, immediate?: boolean) => void;
  readonly step: (dtSec: number) => Record<K, number>;
  readonly getCurrent: () => Record<K, number>;
}

/**
 * General critically-damped scalar ensemble for smooth eye accommodation, axial elongation,
 * glasses slide-in, and thick-lens curvature transitions.
 */
export function createOpticalParamDampener<K extends string>(
  initial: Record<K, number>,
  options?: { omegaRadPerSec?: number; epsilon?: number },
): OpticalParamDampener<K> {
  const omega = options?.omegaRadPerSec ?? 14.5;
  const eps = options?.epsilon ?? 0.004;
  const keys = Object.keys(initial) as K[];
  const states = {} as Record<K, SpringState>;
  const targets = {} as Record<K, number>;
  for (const k of keys) {
    states[k] = { value: initial[k], velocity: 0 };
    targets[k] = initial[k];
  }
  let animating = false;

  const getCurrent = (): Record<K, number> => {
    const out = {} as Record<K, number>;
    for (const k of keys) out[k] = states[k].value;
    return out;
  };

  const setTargets = (next: Record<K, number>, immediate = false) => {
    let any = false;
    for (const k of keys) {
      const t = Number.isFinite(next[k]) ? next[k] : targets[k];
      targets[k] = t;
      if (immediate || Math.abs(t - states[k].value) <= eps) {
        states[k] = { value: t, velocity: 0 };
      } else {
        any = true;
      }
    }
    animating = any;
  };

  const step = (dtSec: number): Record<K, number> => {
    if (!animating) return getCurrent();
    const dt = Math.min(Math.max(Number.isFinite(dtSec) ? dtSec : 1 / 60, 1 / 240), 0.05);
    let still = false;
    for (const k of keys) {
      const nextState = stepCriticallyDampedSpring(states[k], targets[k], omega, dt);
      if (Math.abs(targets[k] - nextState.value) <= eps && Math.abs(nextState.velocity) <= 0.025) {
        states[k] = { value: targets[k], velocity: 0 };
      } else {
        states[k] = nextState;
        still = true;
      }
    }
    animating = still;
    return getCurrent();
  };

  return {
    isAnimating: () => animating,
    setTargets,
    step,
    getCurrent,
  };
}

/**
 * Underdamped second-order inertial tilt spring for candle flame motion when sliding the candle carriage:
 * dragging left leans the flame tip gently right (+X) and stopping settles with an organic breath.
 */
export interface InertialTiltSpring {
  readonly step: (carriageXCm: number, dtSec: number, enabled: boolean) => number;
  readonly reset: (carriageXCm: number) => void;
  readonly isActive: () => boolean;
}

export function createCandleInertialTilt(initialXCm = -25): InertialTiltSpring {
  let prevX = initialXCm;
  let tilt = 0;
  let vel = 0;

  const reset = (x: number) => {
    prevX = Number.isFinite(x) ? x : prevX;
    tilt = 0;
    vel = 0;
  };

  const step = (carriageXCm: number, dtSec: number, enabled: boolean): number => {
    const x = Number.isFinite(carriageXCm) ? carriageXCm : prevX;
    const dt = Math.min(Math.max(Number.isFinite(dtSec) ? dtSec : 1 / 60, 1 / 240), 0.05);
    const carriageVel = (x - prevX) / dt;
    prevX = x;
    if (!enabled) {
      tilt = 0;
      vel = 0;
      return 0;
    }
    // Flame trails opposite to horizontal carriage velocity (buoyant gas lags behind wick acceleration)
    const targetTilt = Math.max(-0.68, Math.min(0.68, -carriageVel * 0.014));
    const omega = 13.5;
    const zeta = 0.62;
    const acc = omega * omega * (targetTilt - tilt) - 2 * zeta * omega * vel;
    vel += acc * dt;
    tilt += vel * dt;
    if (Math.abs(tilt) < 0.002 && Math.abs(vel) < 0.008 && Math.abs(targetTilt) < 0.002) {
      tilt = 0;
      vel = 0;
    }
    return tilt;
  };

  return {
    step,
    reset,
    isActive: () => Math.abs(tilt) > 0.002 || Math.abs(vel) > 0.008,
  };
}
