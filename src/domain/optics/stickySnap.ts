/**
 * Stateful hysteresis + smooth-release snapping helper for interactive 3D/2D dragging.
 *
 * Eliminates the "threshold jump / flicker" of naive single-threshold snapping:
 *   1. Enter snap only inside a tight `enterRadius`.
 *   2. Hold the snapped value steadily across a wider `exitRadius` (hysteresis)
 *      so micro-jitter never causes back-and-forth jumping across optical boundaries.
 *   3. Blend continuously from `target` back to `raw` over `[exitRadius, blendRadius]`
 *      using a monotone smoothstep curve, preventing any sudden step jump on release.
 *
 * Pure domain module: zero DOM / Canvas / React / Three.js dependencies.
 */

export interface StickySnapConfig {
  readonly enterRadius: number;
  readonly exitRadius: number;
  readonly blendRadius: number;
}

export interface StickySnapper {
  /** Reset lock state (call on pointerdown / drag start). */
  reset(): void;
  /** Pre-lock onto an exact target if the apparatus already rests on one at drag start. */
  prime(currentVal: number, targets: readonly number[]): void;
  /** Evaluate next snapped value for raw pointer coordinate against current candidate targets. */
  step(raw: number, targets: readonly number[]): number;
}

export function createStickySnapper(config: StickySnapConfig): StickySnapper {
  const { enterRadius, exitRadius, blendRadius } = config;
  if (
    !Number.isFinite(enterRadius) ||
    !Number.isFinite(exitRadius) ||
    !Number.isFinite(blendRadius) ||
    !(enterRadius > 0) ||
    !(exitRadius >= enterRadius) ||
    !(blendRadius >= exitRadius)
  ) {
    throw new RangeError(
      'StickySnapConfig requires 0 < enterRadius <= exitRadius <= blendRadius',
    );
  }

  let lockedTarget: number | null = null;

  const findNearest = (val: number, targets: readonly number[], maxDist: number): number | null => {
    let best: number | null = null;
    let bestDist = maxDist;
    for (const t of targets) {
      if (!Number.isFinite(t)) continue;
      const d = Math.abs(val - t);
      if (d <= bestDist) {
        bestDist = d;
        best = t;
      }
    }
    return best;
  };

  return {
    reset() {
      lockedTarget = null;
    },

    prime(currentVal: number, targets: readonly number[]) {
      lockedTarget = Number.isFinite(currentVal)
        ? findNearest(currentVal, targets, 1e-4)
        : null;
    },

    step(raw: number, targets: readonly number[]): number {
      if (!Number.isFinite(raw)) return raw;

      if (lockedTarget !== null) {
        // Verify lockedTarget is still an active target (e.g. f changed or mode switched)
        const stillValid = targets.some(
          (t) => Number.isFinite(t) && Math.abs(t - lockedTarget!) < 1e-6,
        );
        if (!stillValid) {
          lockedTarget = null;
        } else {
          const dist = Math.abs(raw - lockedTarget);
          if (dist <= exitRadius) {
            return lockedTarget;
          }
          if (dist < blendRadius) {
            const nextHit = findNearest(raw, targets, enterRadius);
            if (
              nextHit !== null &&
              Math.abs(nextHit - lockedTarget) > 1e-6 &&
              Math.abs(raw - nextHit) < dist
            ) {
              lockedTarget = nextHit;
              return nextHit;
            }
            const u = (dist - exitRadius) / (blendRadius - exitRadius);
            const s = u * u * (3 - 2 * u);
            return lockedTarget + (raw - lockedTarget) * s;
          }
          lockedTarget = null;
        }
      }

      const hit = findNearest(raw, targets, enterRadius);
      if (hit !== null) {
        lockedTarget = hit;
        return hit;
      }
      return raw;
    },
  };
}
