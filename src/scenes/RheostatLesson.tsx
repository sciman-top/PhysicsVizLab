import { HelixCanvas } from '../render/HelixCanvas';
import { RheostatLessonCore } from './RheostatLessonCore';

export function RheostatLesson() {
  return <RheostatLessonCore VisualStage={HelixCanvas} isLite={false} />;
}
