import { SCENE_IDS as VIRTUAL_SCENE_IDS, SCENE_LABELS as VIRTUAL_SCENE_LABELS, SCENE_MANIFESTS as VIRTUAL_SCENE_MANIFESTS } from 'virtual:pvl-scenes';

/**
 * Runtime scene manifest accessors backed by `virtual:pvl-scenes` (P1-4).
 *
 * `scenes/<topic>/<slug>/scene.json` is the single source of truth; adding a
 * new lesson no longer requires manually editing this file.
 */
export type ManifestInput = {
  id: string;
  label: string;
  unit: string;
  min?: number;
  max?: number;
  step?: number;
  default: string | number;
  enum?: Array<string | number>;
};

export type SceneCatalogMeta = {
  order?: number;
  topic: string;
  topicLabel: string;
  label?: string;
  chapter: string;
  summary: string;
  tags: string[];
  renderEngine: '2d' | '2.5d' | '3d';
  immersive?: boolean;
  entry?: string;
  exportName?: string;
};

export type SceneManifest = {
  schemaVersion: string;
  id: string;
  title: string;
  grade: string;
  representation: Array<'REALISTIC' | 'EXPLANATORY' | 'SCHEMATIC' | 'COMPARATIVE'>;
  scienceLevel: string;
  inputs: ManifestInput[];
  assumptions: string[];
  nonInferences: string[];
  clockMapping: { teachingClock: string; physicsClock: string; mapping?: string };
  assets: Array<{
    id: string;
    uri: string;
    type: string;
    sha256?: string;
    sizeBytes?: number;
  }>;
  modelSpec?: string;
  pedagogicalQuestions?: string[];
  references?: string[];
  license?: string;
  randomSeed?: number;
  version?: string;
  catalog?: SceneCatalogMeta;
};

export type SceneId = string;

export const SCENE_IDS: readonly SceneId[] = VIRTUAL_SCENE_IDS;
export const SCENE_MANIFESTS: Readonly<Record<string, SceneManifest>> = VIRTUAL_SCENE_MANIFESTS;
export const SCENE_LABELS: Readonly<Record<string, string>> = VIRTUAL_SCENE_LABELS;

function requireManifest(slug: string): SceneManifest {
  const found = SCENE_MANIFESTS[slug];
  if (!found) throw new Error(`Missing required scene manifest for "${slug}"`);
  return found;
}

export const rheostatManifest = requireManifest('rheostat');
export const jouleManifest = requireManifest('joule');
export const dcMotorManifest = requireManifest('dc-motor');
export const convexLensManifest = requireManifest('convex-lens');
