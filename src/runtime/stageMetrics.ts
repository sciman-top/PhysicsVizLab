/**
 * Publish the scene state a machine gate may assert on.
 *
 * `docs/05` requires machine-checkable expectations, and `storyboard:render`
 * reads them from the *stage*. Reading them only from `data-*` attributes made
 * the subject of an assertion whatever React had committed to the DOM at that
 * instant: a caption that React hydrates and replaces was observed between the
 * two steps, so its attributes were momentarily absent and a perfectly correct
 * frame failed with "not published by the stage".
 *
 * The fix is to publish a plain snapshot, keyed by scene, from the scene's own
 * render path — one commit, one complete object, no partial DOM state. Keying
 * matters: switching scenes (or remounting a scene's sub-stage) must not leave a
 * previous scene's numbers behind for the gate to read.
 */
export type StageMetrics = Record<string, number | string | boolean>;

const GLOBAL_KEY = '__physicsvizlab_metrics';

type MetricsRegistry = Record<string, StageMetrics>;

type MetricHost = { [GLOBAL_KEY]?: MetricsRegistry } & typeof globalThis;

function registry(): MetricsRegistry {
  const host = window as unknown as MetricHost;
  host[GLOBAL_KEY] ??= {};
  return host[GLOBAL_KEY];
}

export function publishStageMetrics(scene: string, metrics: StageMetrics): void {
  if (typeof window === 'undefined') return;
  const all = registry();
  // Fixed precision. Floats are published as rounded strings so (a) the value a
  // gate reads equals the value the scene displays and (b) a disagreement with
  // the canvas's own `data-*` rounding is a real conflict, not float noise.
  // The capture tools coerce numeric-looking strings back to numbers.
  all[scene] = Object.fromEntries(
    Object.entries(metrics).map(([key, value]) => [key, typeof value === 'number' ? round(value) : value]),
  );
}

function round(value: number): number | string {
  if (!Number.isFinite(value)) return String(value);
  if (Number.isInteger(value)) return value;
  // 4 decimals covers path progress and resistance; 6 covers radians/torque.
  return Number(value.toFixed(6));
}

/** Drop a scene's snapshot; called when its stage unmounts. */
export function clearStageMetrics(scene: string): void {
  if (typeof window === 'undefined') return;
  delete registry()[scene];
}

export function readAllStageMetrics(): MetricsRegistry {
  if (typeof window === 'undefined') return {};
  return registry();
}
