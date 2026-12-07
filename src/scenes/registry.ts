import type { ComponentType, LazyExoticComponent } from 'react';
import { buildSceneRegistry } from 'virtual:pvl-scenes';
import type { SceneCatalogMeta, SceneId } from './manifest';

export type RegisteredScene = {
  id: SceneId;
  label: string;
  title: string;
  grade: string;
  catalog: SceneCatalogMeta;
  /** Whether the scene fills the full viewport below the unified topbar. */
  immersive: boolean;
  Component: LazyExoticComponent<ComponentType>;
};

export const ONLY_SCENE_BUILD: SceneId | null = typeof __PVL_ONLY_SCENE__ !== 'undefined' && __PVL_ONLY_SCENE__
  ? (__PVL_ONLY_SCENE__ as SceneId)
  : null;

/**
 * Compile-time tree-shakeable scene registry auto-discovered from
 * `scenes/<topic>/<slug>/scene.json` via `virtual:pvl-scenes` (ADR-056 / P1-4).
 */
export const SCENE_REGISTRY: readonly RegisteredScene[] = buildSceneRegistry(ONLY_SCENE_BUILD);

export const AVAILABLE_SCENE_IDS: readonly SceneId[] = SCENE_REGISTRY.map((entry) => entry.id);

export const DEFAULT_SCENE_ID: SceneId = AVAILABLE_SCENE_IDS[0] ?? 'rheostat';

export function getRegisteredScene(id: SceneId): RegisteredScene {
  const found = SCENE_REGISTRY.find((entry) => entry.id === id) ?? SCENE_REGISTRY[0];
  if (!found) throw new Error(`Scene registry is empty; cannot resolve "${id}"`);
  return found;
}
