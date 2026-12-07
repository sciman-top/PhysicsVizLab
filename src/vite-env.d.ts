/// <reference types="vite/client" />

declare const __PVL_ONLY_SCENE__: string | null;
declare const __PVL_OFFLINE__: boolean;

declare module 'virtual:pvl-scenes' {
  import type { ComponentType, LazyExoticComponent } from 'react';
  import type { SceneCatalogMeta, SceneManifest } from './scenes/manifest';

  export const SCENE_IDS: readonly string[];
  export const SCENE_MANIFESTS: Record<string, SceneManifest>;
  export const SCENE_LABELS: Record<string, string>;

  export type VirtualRegisteredScene = {
    id: string;
    label: string;
    title: string;
    grade: string;
    catalog: SceneCatalogMeta;
    immersive: boolean;
    Component: LazyExoticComponent<ComponentType>;
  };

  export function buildSceneRegistry(onlyScene: string | null): VirtualRegisteredScene[];
}
