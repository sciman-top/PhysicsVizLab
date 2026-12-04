/**
 * Shared frame-sequence statistics and the motion gate they feed.
 *
 * `animatic.mjs` and `export-all.mjs` used to carry two line-identical copies
 * of the unique/ consecutive-duplicate counters; the numbers feed a fail-closed
 * gate (docs/05 G5), so they must be computed exactly one way.
 */
export function frameStats(frameHashes) {
  const uniqueFrameCount = new Set(frameHashes).size;
  let maxConsecutiveDuplicateFrames = 1;
  let consecutive = 1;
  for (let index = 1; index < frameHashes.length; index += 1) {
    if (frameHashes[index] === frameHashes[index - 1]) consecutive += 1;
    else consecutive = 1;
    maxConsecutiveDuplicateFrames = Math.max(maxConsecutiveDuplicateFrames, consecutive);
  }
  return {
    uniqueFrameCount,
    maxConsecutiveDuplicateFrames,
    uniqueFrameRatio: uniqueFrameCount / frameHashes.length,
  };
}

/**
 * Scale a contiguous-duplicate frame limit declared at `baselineFps` (typically
 * the 12 fps animatic profile) to a higher capture rate (e.g. 30 fps media) so
 * that the same physical occlusion duration (~65 ms behind the helix winding)
 * is measured with the same temporal tolerance instead of failing solely
 * because the sampling interval shrank from 83 ms to 33 ms.
 */
export function scaleRunLimitForFps(limit, fps, baselineFps) {
  if (!Number.isFinite(limit)) return limit;
  if (!Number.isFinite(fps) || !Number.isFinite(baselineFps) || baselineFps <= 0 || fps <= baselineFps) {
    return limit;
  }
  return Math.max(limit, Math.floor((limit * fps) / baselineFps));
}

/** docs/05 G5: quantised alarm for frozen or stuck shots, in addition to human review. */
export function assertMotionExpectations(label, sceneSpec, stats, { fps, baselineFps } = {}) {
  const motion = sceneSpec.motion;
  if (!motion?.expected) return;
  if (stats.uniqueFrameCount < motion.minUniqueFrames) {
    throw new Error(`${label}: expected at least ${motion.minUniqueFrames} unique frames, found ${stats.uniqueFrameCount}`);
  }
  if (stats.uniqueFrameRatio < motion.minUniqueFrameRatio) {
    throw new Error(`${label}: unique frame ratio ${stats.uniqueFrameRatio.toFixed(3)} is below ${motion.minUniqueFrameRatio}`);
  }
  const effectiveMaxDuplicates = scaleRunLimitForFps(motion.maxConsecutiveDuplicateFrames, fps, baselineFps);
  if (stats.maxConsecutiveDuplicateFrames > effectiveMaxDuplicates) {
    throw new Error(
      `${label}: max consecutive duplicate frames ${stats.maxConsecutiveDuplicateFrames} exceeds ${effectiveMaxDuplicates}`,
    );
  }
}
