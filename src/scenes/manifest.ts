import rheostatScene from '../../scenes/electricity/rheostat/scene.json';
import jouleScene from '../../scenes/electricity/joule/scene.json';
import dcMotorScene from '../../scenes/electricity/dc-motor/scene.json';
import shotPlanData from '../../storyboard/shots.json';
import type { EasingName } from '../domain/easing';

/**
 * Scene manifests were previously a contract that only the tests read: the UI
 * hard-coded `Rmax = 20` in five places, so changing the manifest silently
 * diverged from what the classroom displayed. This module is the single place
 * where the shipped manifests are turned into runtime values.
 *
 * The schema (`schemas/scene.schema.json`) stays the source of truth for the
 * shape; `src/contracts/scene-manifest.test.ts` validates it.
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
  topic: string;
  topicLabel: string;
  label?: string;
  chapter: string;
  summary: string;
  tags: string[];
  renderEngine: '2d' | '2.5d' | '3d';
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
  pedagogicalQuestions?: string[];
  references?: string[];
  license?: string;
  randomSeed?: number;
  version?: string;
  catalog?: SceneCatalogMeta;
};

export const rheostatManifest = rheostatScene as SceneManifest;
export const jouleManifest = jouleScene as SceneManifest;
export const dcMotorManifest = dcMotorScene as SceneManifest;

export const SCENE_IDS = ['rheostat', 'joule', 'dc-motor'] as const;
export type SceneId = (typeof SCENE_IDS)[number];

export type ShotSpec = {
  label: string;
  title: string;
  manifestId: string;
  storyboard: string;
  durationSeconds: number;
  rationale: string;
  camera: string;
  motion: {
    expected: boolean;
    minUniqueFrames: number;
    minUniqueFrameRatio?: number;
    maxConsecutiveDuplicateFrames?: number;
    pictureBand?: { minUniqueFrameRatio: number; maxIdenticalRun: number };
    pictureBandRationale?: string;
  };
  setup: Record<string, unknown>;
  anchors?: Array<{ frameId: string; at: number; tolerance?: number }>;
  shots: Array<{
    id: string;
    label: string;
    durationSeconds: number;
    /** Shot-plan easing names are the domain's named easing set (docs/05 G3). */
    easing: EasingName;
  }>;
};

export const STAGE_SPEC = shotPlanData.stage;
export const SHOT_SPECS = shotPlanData.scenes as Record<SceneId, ShotSpec>;
export const SCENE_LABELS = Object.fromEntries(
  SCENE_IDS.map((sceneId) => [sceneId, SHOT_SPECS[sceneId].label]),
) as Record<SceneId, string>;

function inputOf(manifest: SceneManifest, id: string): ManifestInput {
  const found = manifest.inputs.find((entry) => entry.id === id);
  if (!found) throw new Error(`Scene ${manifest.id} declares no input "${id}"`);
  return found;
}

function numberInput(manifest: SceneManifest, id: string) {
  const input = inputOf(manifest, id);
  if (typeof input.default !== 'number') {
    throw new Error(`Input "${manifest.id}.${id}" must have a numeric default`);
  }
  return {
    id: input.id,
    label: input.label,
    min: input.min ?? 0,
    max: input.max ?? input.default,
    step: input.step ?? 1,
    default: input.default,
  };
}

/** Rheostat inputs as the UI needs them, read from `scene.json`. */
export const RHEOSTAT_INPUTS = {
  sliderPosition: numberInput(rheostatManifest, 'sliderPosition'),
  nominalResistance: numberInput(rheostatManifest, 'nominalResistance'),
  connection: (() => {
    const input = inputOf(rheostatManifest, 'connection');
    if (!input.enum) throw new Error('rheostat connection input must declare an enum');
    return {
      id: input.id,
      label: input.label,
      options: input.enum.map(String),
      default: String(input.default),
    };
  })(),
} as const;

export const JOULE_INPUTS = {
  timeSeconds: numberInput(jouleManifest, 'timeSeconds'),
  currentA: numberInput(jouleManifest, 'currentA'),
  resistanceOhm: numberInput(jouleManifest, 'resistanceOhm'),
} as const;

/** Timeline durations, read from `storyboard/shots.json` rather than literals. */
export const MOTOR_DURATION_SECONDS = SHOT_SPECS['dc-motor'].durationSeconds;
export const RHEOSTAT_DURATION_SECONDS = SHOT_SPECS.rheostat.durationSeconds;
