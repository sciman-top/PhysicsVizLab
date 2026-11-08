import { useEffect } from 'react';
import {
  clearStageMetrics,
  publishStageMetrics,
  type StageMetrics,
} from './stageMetrics';

/**
 * Publish a scene's assertable state after every commit.
 *
 * Kept as a hook so the effect ordering is React's, not the renderer's: the
 * snapshot is written after the DOM commit that the same render produced, so a
 * capture tool can never read a state that has not reached the stage yet.
 *
 * `metrics` must be produced by the scene from its own model state — never
 * re-derived here (docs/02: one implementation per law). The effect re-runs on
 * every commit because the values change with the teaching clock.
 */
export function useStageMetrics(scene: string, metrics: StageMetrics): void {
  useEffect(() => {
    publishStageMetrics(scene, metrics);
  });
  useEffect(() => () => clearStageMetrics(scene), [scene]);
}
