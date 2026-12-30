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

import { stepCriticallyDampedSpring, type SpringState } from '../../domain/optics/spring';
export {
  createCameraMotionRig,
  type CameraMotionRig,
  type Vec3Tuple,
} from '../cameraMotionRig';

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
