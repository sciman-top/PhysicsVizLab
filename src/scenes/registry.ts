import { lazy, type ComponentType, type LazyExoticComponent } from 'react';
import { SCENE_LABELS, type SceneId } from './manifest';

export type RegisteredScene = {
  id: SceneId;
  label: string;
  Component: LazyExoticComponent<ComponentType>;
};

export const IS_LITE_BUILD: boolean = typeof __PVL_LITE__ !== 'undefined' && __PVL_LITE__ === true;
export const ONLY_SCENE_BUILD: SceneId | null = typeof __PVL_ONLY_SCENE__ !== 'undefined' && __PVL_ONLY_SCENE__
  ? (__PVL_ONLY_SCENE__ as SceneId)
  : null;

/**
 * Compile-time tree-shakeable scene registry (ADR-043).
 *
 * `vite.offline.config.ts` defines `__PVL_LITE__` and `__PVL_ONLY_SCENE__` as
 * static literals so Rolldown eliminates unused scene imports (including the
 * entire `three` runtime and `rheostat.glb`) when building lite or single-scene
 * offline HTML deliverables.
 */
function buildRegistry(): RegisteredScene[] {
  const entries: RegisteredScene[] = [];

  if (ONLY_SCENE_BUILD === null || ONLY_SCENE_BUILD === 'rheostat') {
    const RheostatComponent = IS_LITE_BUILD
      ? lazy(() => import('./RheostatLiteLesson').then((m) => ({ default: m.RheostatLiteLesson })))
      : lazy(() => import('./RheostatLesson').then((m) => ({ default: m.RheostatLesson })));
    entries.push({
      id: 'rheostat',
      label: SCENE_LABELS.rheostat,
      Component: RheostatComponent,
    });
  }

  if (ONLY_SCENE_BUILD === null || ONLY_SCENE_BUILD === 'joule') {
    entries.push({
      id: 'joule',
      label: SCENE_LABELS.joule,
      Component: lazy(() => import('./JouleLesson').then((m) => ({ default: m.JouleLesson }))),
    });
  }

  if (ONLY_SCENE_BUILD === null || ONLY_SCENE_BUILD === 'dc-motor') {
    entries.push({
      id: 'dc-motor',
      label: SCENE_LABELS['dc-motor'],
      Component: lazy(() => import('./MotorLesson').then((m) => ({ default: m.MotorLesson }))),
    });
  }

  return entries;
}

export const SCENE_REGISTRY: readonly RegisteredScene[] = buildRegistry();

export const AVAILABLE_SCENE_IDS: readonly SceneId[] = SCENE_REGISTRY.map((entry) => entry.id);

export const DEFAULT_SCENE_ID: SceneId = AVAILABLE_SCENE_IDS[0] ?? 'rheostat';

export function getRegisteredScene(id: SceneId): RegisteredScene {
  const found = SCENE_REGISTRY.find((entry) => entry.id === id) ?? SCENE_REGISTRY[0];
  if (!found) throw new Error(`Scene registry is empty; cannot resolve "${id}"`);
  return found;
}
