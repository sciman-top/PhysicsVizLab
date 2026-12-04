/**
 * Types for the production capture tool, imported by `src/domain/easing.test.ts`.
 *
 * The test imports the real tool to prove the animatic eases with the same
 * function the app uses. `tools/` is plain ESM and deliberately outside the
 * TypeScript project (`tsconfig.app.json` includes only `src`), so the boundary
 * is declared beside the module rather than by widening the include or masking
 * the import with `any`.
 */
import type { EasingName } from '../../src/domain/easing';

export type TrackKeyframe = {
  at: number;
  value: number;
  easing?: EasingName;
};

export type ShotSpec = {
  id?: string;
  durationSeconds: number;
  easing: string;
  setupOverride?: Record<string, unknown>;
  tracks?: Record<string, readonly TrackKeyframe[]>;
};

export function evaluateTrack(
  keyframes: readonly TrackKeyframe[],
  localProgress: number,
  easeFn?: (name: EasingName, value: number) => number,
): number;

export function evaluateTimelineAt(
  sceneSpec: { durationSeconds: number; setup?: Record<string, unknown>; shots?: readonly ShotSpec[] },
  value: number,
  easeFn?: (name: EasingName, value: number) => number,
): {
  shotId: string | null;
  shotIndex: number;
  localProgress: number;
  easedProgress: number;
  params: Record<string, unknown>;
  hasDynamicTracks: boolean;
};

/**
 * Map a normalised timeline position onto the shot that contains it, applying
 * that shot's declared easing. `easeFn` exists so a test can observe which
 * implementation ran; production callers omit it and get `src/domain/easing.ts`.
 */
export function easedShotProgress(
  value: number,
  durationSeconds: number,
  shots?: readonly ShotSpec[],
  easeFn?: (name: EasingName, value: number) => number,
): number;

export function sampleNormalizedProgress(index: number, frameCount: number, endpointPolicy?: string): number;

/** State a scene publishes through `publishStageMetrics`, keyed by metric name. */
export type StageMetrics = Record<string, unknown>;

export type StillToFilmDifference = { key: string; still: unknown; film: unknown };

export type StillToFilmComparison = {
  inFilm: boolean;
  differences: StillToFilmDifference[];
  /** Metrics the scene did not publish; a non-empty list fails closed. */
  missing: string[];
};

/**
 * Compare the state a rendered keyframe published with the state the film
 * publishes at the anchored instant. Declared here for the same reason as the
 * rest of this file: `tools/` is plain ESM outside the TypeScript project.
 */
export function compareStillToFilm(
  scene: string,
  stillMetrics: StageMetrics,
  filmMetrics: StageMetrics,
): StillToFilmComparison;

export type ResolvedAnchor = {
  scene: string;
  shotId: string;
  frameId: string;
  kind: string;
  at: number;
  frameIndex: number;
  animaticFrames: number;
  paramTime: number;
  tolerance: number;
  setup: Record<string, unknown>;
  overrideKeys: string[];
};

export type AnchorResolution = {
  scene: string;
  shotId: string;
  durationSeconds: number;
  animaticFrames: number;
  resolved: ResolvedAnchor[];
  unanchored: string[];
};

export function resolveAnchors(
  plan: unknown,
  scene: string,
  board: unknown,
): AnchorResolution;
