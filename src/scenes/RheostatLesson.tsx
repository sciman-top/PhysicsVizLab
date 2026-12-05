import { HelixCanvas } from '../render/HelixCanvas';
import { RheostatLessonCore } from './RheostatLessonCore';
import { RheostatV3Lesson } from './rheostat-v3/RheostatV3Lesson';

function isRenderOnlyRequest(): boolean {
  if (typeof window === 'undefined') return false;
  const params = new URLSearchParams(window.location.search);
  return params.get('render') === '1' || params.get('mode') === 'render';
}

const IS_OFFLINE_BUILD = typeof __PVL_OFFLINE__ !== 'undefined' && __PVL_OFFLINE__ === true;

/**
 * Rheostat entry (ADR-042 / T12 S3):
 * - `?render=1` / `?mode=render` stays on `RheostatLessonCore + HelixCanvas` so
 *   existing 21-frame approved media pipeline hashes remain untouched.
 * - Interactive web & standalone offline HTML render the native in-repo V3
 *   high-fidelity 6-mode / 8-step lesson backed by `src/domain/rheostat.ts` and
 *   the continuous-rod industrial GLB (replacing the legacy iframe embed).
 */
export function RheostatLesson() {
  if (!IS_OFFLINE_BUILD && isRenderOnlyRequest()) {
    return <RheostatLessonCore VisualStage={HelixCanvas} isLite={false} />;
  }
  return <RheostatV3Lesson />;
}
