import { useEffect, useRef } from 'react';
import { getSceneDirector, type SceneDirectorController } from './sceneDirector';

export function buildSceneDirectorProxy(
  latestRef: { readonly current: SceneDirectorController },
  capabilities: {
    readonly hasGetUrlQuery?: boolean;
    readonly hasTogglePlay: boolean;
    readonly hasStepClock: boolean;
    readonly hasGetCameraPose?: boolean;
    readonly hasSetCameraPose: boolean;
  },
): SceneDirectorController {
  return {
    getState: () => latestRef.current.getState(),
    applyState: (patch) => latestRef.current.applyState(patch),
    reset: () => latestRef.current.reset(),
    setNormalizedProgress: (progress) => latestRef.current.setNormalizedProgress(progress),
    getReadyStatus: () => latestRef.current.getReadyStatus(),
    ...(capabilities.hasGetUrlQuery
      ? { getUrlQuery: () => latestRef.current.getUrlQuery?.() ?? '' }
      : {}),
    ...(capabilities.hasTogglePlay ? { togglePlay: () => latestRef.current.togglePlay?.() } : {}),
    ...(capabilities.hasStepClock
      ? { stepClock: (deltaSeconds) => latestRef.current.stepClock?.(deltaSeconds) }
      : {}),
    ...(capabilities.hasGetCameraPose
      ? { getCameraPose: () => latestRef.current.getCameraPose?.() ?? null }
      : {}),
    ...(capabilities.hasSetCameraPose
      ? {
          setCameraPose: (pos, target, smooth) =>
            latestRef.current.setCameraPose?.(pos, target, smooth),
        }
      : {}),
  };
}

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

  const hasGetUrlQuery = typeof controller.getUrlQuery === 'function';
  const hasTogglePlay = typeof controller.togglePlay === 'function';
  const hasStepClock = typeof controller.stepClock === 'function';
  const hasGetCameraPose = typeof controller.getCameraPose === 'function';
  const hasSetCameraPose = typeof controller.setCameraPose === 'function';

  useEffect(() => {
    const director = getSceneDirector();
    const proxy = buildSceneDirectorProxy(latestRef, {
      hasGetUrlQuery,
      hasTogglePlay,
      hasStepClock,
      hasGetCameraPose,
      hasSetCameraPose,
    });
    director.register(sceneId, proxy);
    return () => {
      director.unregister(sceneId, proxy);
    };
  }, [sceneId, hasGetUrlQuery, hasTogglePlay, hasStepClock, hasGetCameraPose, hasSetCameraPose]);
}
