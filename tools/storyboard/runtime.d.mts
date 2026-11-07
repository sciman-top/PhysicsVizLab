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

export type ShotSpec = {
  durationSeconds: number;
  easing: string;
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
export function renderUrl(baseUrl: string, scene: string, width: number, height: number): string;
