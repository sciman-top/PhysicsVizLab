import { useEffect, useRef } from 'react';
import { getSceneDirector, type SceneDirectorController } from './sceneDirector';

/**
 * Register a mounted scene with the global Scene Director without causing
 * extra renders. The latest callbacks live in a ref so the registration itself
 * is stable across the scene's lifetime.
 */
export function useSceneDirector(sceneId: string, controller: SceneDirectorController): void {
  const latestRef = useRef(controller);

  useEffect(() => {
    latestRef.current = controller;
  });

  useEffect(() => {
    const director = getSceneDirector();
    const proxy: SceneDirectorController = {
      getState: () => latestRef.current.getState(),
      applyState: (patch) => latestRef.current.applyState(patch),
      reset: () => latestRef.current.reset(),
      setNormalizedProgress: (progress) => latestRef.current.setNormalizedProgress(progress),
      getReadyStatus: () => latestRef.current.getReadyStatus(),
      togglePlay: () => latestRef.current.togglePlay?.(),
      stepClock: (deltaSeconds) => latestRef.current.stepClock?.(deltaSeconds),
      setCameraPose: (pos, target, smooth) =>
        latestRef.current.setCameraPose?.(pos, target, smooth),
    };
    director.register(sceneId, proxy);
    return () => {
      director.unregister(sceneId, proxy);
    };
  }, [sceneId]);
}
