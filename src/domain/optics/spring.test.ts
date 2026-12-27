import { describe, expect, it } from 'vitest';
import {
  BENCH_FOCAL_MAX_CM,
  BENCH_FOCAL_MIN_CM,
  BENCH_FOCAL_STEP_CM,
  DEFAULT_SCREEN_DISTANCE_CM,
  parseConvexLensUrlParams,
  snapBenchFocalLengthCm,
} from './presets.ts';
import { MAX_SPRING_DT_SEC, stepCriticallyDampedSpring } from './spring.ts';
import { solveThinLensParaxial } from './thinLens3d.ts';

describe('spring & URL regression — Section 6 (SPR-01, URL-01)', () => {
  it('SPR-01: critically damped spring has zero overshoot from rest and survives huge dt = 2.0 s', () => {
    let state = { value: 0, velocity: 0 };
    const target = 20;
    const omega = 12;

    for (let i = 0; i < 120; i++) {
      state = stepCriticallyDampedSpring(state, target, omega, 1 / 60);
      expect(state.value).toBeLessThanOrEqual(target + 1e-9);
      expect(state.value).toBeGreaterThanOrEqual(0);
    }
    expect(state.value).toBeCloseTo(target, 3);

    // Huge dt (e.g. tab hidden for 2 seconds) must clamp safely without diverging or overshooting
    const jumped = stepCriticallyDampedSpring({ value: 0, velocity: 0 }, target, omega, 2.0);
    expect(Number.isFinite(jumped.value)).toBe(true);
    expect(Number.isFinite(jumped.velocity)).toBe(true);
    expect(jumped.value).toBeGreaterThan(0);
    expect(jumped.value).toBeLessThanOrEqual(target);

    // Non-finite target / dirty NaN state / extreme stiffness must self-heal without NaN/Infinity
    const badTarget = stepCriticallyDampedSpring({ value: 12, velocity: 3 }, Number.NaN, 12, 1 / 60);
    expect(badTarget).toEqual({ value: 12, velocity: 0 });
    const badState = stepCriticallyDampedSpring({ value: Number.NaN, velocity: Number.NaN }, 15, 12, 1 / 60);
    expect(Number.isFinite(badState.value)).toBe(true);
    expect(Number.isFinite(badState.velocity)).toBe(true);
    // [L-2] Non-finite state.value must also zero startVelocity so stale velocity doesn't kick off target
    const badValWithVel = stepCriticallyDampedSpring({ value: Number.NaN, velocity: 50 }, 15, 12, 1 / 60);
    expect(badValWithVel).toEqual({ value: 15, velocity: 0 });
    // [L-2] dtSec === +Infinity clamps to MAX_SPRING_DT_SEC instead of 0
    const infDt = stepCriticallyDampedSpring({ value: 0, velocity: 0 }, 20, 12, Number.POSITIVE_INFINITY);
    const maxDt = stepCriticallyDampedSpring({ value: 0, velocity: 0 }, 20, 12, MAX_SPRING_DT_SEC);
    expect(infDt).toEqual(maxDt);
    const extremeOmega = stepCriticallyDampedSpring({ value: 0, velocity: 0 }, 20, 1e200, 0.1);
    expect(extremeOmega).toEqual({ value: 20, velocity: 0 });
  });

  it('URL-01: legacy ?f=10&u=25&v=16.5&rays=1&cone=1 restores exact config while physical v remains 16.6667 cm', () => {
    const legacy = parseConvexLensUrlParams(
      new URLSearchParams('f=10&u=25&v=16.5&rays=1&cone=1'),
    );
    expect(legacy.focalLengthCm).toBe(10);
    expect(legacy.objectDistanceCm).toBe(25);
    expect(legacy.screenDistanceCm).toBe(16.5);
    expect(legacy.rayDisplayLevel).toBe(4);

    // Physical image distance is computed solely from (f, u)
    const phys = solveThinLensParaxial(legacy.focalLengthCm, legacy.objectDistanceCm);
    expect(phys.imageDistanceCm).toBeCloseTo(50 / 3, 4);

    // Empty URL params match DEFAULT_SCREEN_DISTANCE_CM (16.5 cm) consistently without 16.6667 drift
    const empty = parseConvexLensUrlParams(new URLSearchParams(''));
    expect(empty.focalLengthCm).toBe(10);
    expect(empty.objectDistanceCm).toBe(25);
    expect(empty.screenDistanceCm).toBe(DEFAULT_SCREEN_DISTANCE_CM);
    expect(empty.rayDisplayLevel).toBe(1);

    // When v is omitted and u > f, screenDistanceCm snaps to exact image distance
    const autoScreen = parseConvexLensUrlParams(new URLSearchParams('f=10&u=30&rays=1&cone=0'));
    expect(autoScreen.screenDistanceCm).toBeCloseTo(15, 6);
    expect(autoScreen.rayDisplayLevel).toBe(2);

    // Invalid parameters fall back safely without NaN to consistent DEFAULT_SCREEN_DISTANCE_CM
    const invalid = parseConvexLensUrlParams(
      new URLSearchParams('f=abc&u=-5&v=NaN&rays=maybe&cone=999'),
    );
    expect(invalid.focalLengthCm).toBe(10);
    expect(invalid.objectDistanceCm).toBe(25);
    expect(invalid.screenDistanceCm).toBe(DEFAULT_SCREEN_DISTANCE_CM);
    expect(invalid.rayDisplayLevel).toBe(1);
  });

  it('URL-02: focal length lands on the Mode A bench domain and 0.5 cm grid (no off-grid leak from URL or Mode B)', () => {
    // URL entry always opens Mode A: clamp onto scene.json `inputs.focalLengthCm` [5, 20] and snap to its 0.5 grid
    expect(parseConvexLensUrlParams(new URLSearchParams('f=25&u=30')).focalLengthCm).toBe(BENCH_FOCAL_MAX_CM);
    expect(parseConvexLensUrlParams(new URLSearchParams('f=1.4&u=10')).focalLengthCm).toBe(BENCH_FOCAL_MIN_CM);
    expect(parseConvexLensUrlParams(new URLSearchParams('f=10.3&u=30')).focalLengthCm).toBe(10.5);
    expect(parseConvexLensUrlParams(new URLSearchParams('f=0x10&u=0x14')).focalLengthCm).toBe(16);
    expect(parseConvexLensUrlParams(new URLSearchParams('f=abc')).focalLengthCm).toBe(10);

    // Mode B steps f by 0.1 cm; handing 7.3 back to Mode A must snap to 7.5 (exact, no float dust)
    expect(snapBenchFocalLengthCm(7.3)).toBe(7.5);
    expect(snapBenchFocalLengthCm(1.7)).toBe(BENCH_FOCAL_MIN_CM);
    expect(snapBenchFocalLengthCm(Number.NaN)).toBe(10);

    // Consequence: `u = 2f` is reachable on the 0.5-stepped object slider for every admissible f
    for (let f = BENCH_FOCAL_MIN_CM; f <= BENCH_FOCAL_MAX_CM + 1e-9; f += BENCH_FOCAL_STEP_CM) {
      expect(solveThinLensParaxial(f, 2 * f).regime).toBe('u_eq_2f');
    }
  });
});
