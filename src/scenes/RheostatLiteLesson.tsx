import { RheostatLiteCanvas } from '../render/RheostatLiteCanvas';
import { RheostatLessonCore } from './RheostatLessonCore';

/**
 * Lightweight rheostat scene entry — imports zero Three.js or GLB modules so
 * Vite/Rolldown tree-shakes the entire 3D engine out of `--lite` offline builds.
 */
export function RheostatLiteLesson() {
  return <RheostatLessonCore VisualStage={RheostatLiteCanvas} isLite />;
}
