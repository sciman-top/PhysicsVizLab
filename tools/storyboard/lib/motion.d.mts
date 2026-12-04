/**
 * Types for the picture-band motion gate (`tools/storyboard/lib/motion.mjs`).
 *
 * Declared beside the module for the same reason as `runtime.d.mts`: `tools/` is
 * plain ESM outside the TypeScript project (`tsconfig.app.json` includes only
 * `src`), and `src/contracts/motion-gate.test.ts` imports the real implementation
 * rather than a copy — so the gate and its test cannot drift.
 */

export type PictureBandStats = {
  uniqueFrameCount: number;
  uniqueFrameRatio: number;
  identicalRuns: number;
  identicalFrames: number;
  longestIdenticalRun: number;
  firstEqualsLast: boolean;
};

export type PictureBandThresholds = {
  minUniqueFrames?: number;
  minUniqueFrameRatio?: number;
  maxIdenticalRun?: number;
};

export type SceneMotion = {
  expected: boolean;
  /** Only consulted when `expected` is true; a deliberately still shot omits them. */
  minUniqueFrames?: number;
  minUniqueFrameRatio?: number;
  maxConsecutiveDuplicateFrames?: number;
  pictureBand?: PictureBandThresholds;
  pictureBandRationale?: string;
};

export function pictureBandHashes(
  frameDir: string,
  options: { cropHeightPx: number; fps: number; ffmpegPath?: string; timeoutMs?: number },
): Promise<string[]>;

export function identicalRunLengths(
  hashes: readonly string[],
): Omit<PictureBandStats, 'uniqueFrameCount' | 'uniqueFrameRatio'>;

export function assertPictureBandMotion(
  label: string,
  motion: SceneMotion,
  stats: PictureBandStats,
  rateContext?: { fps?: number; baselineFps?: number },
): void;
