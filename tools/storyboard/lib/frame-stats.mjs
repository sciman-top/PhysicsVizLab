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

/** docs/05 G5: quantised alarm for frozen or stuck shots, in addition to human review. */
export function assertMotionExpectations(label, sceneSpec, stats) {
  const motion = sceneSpec.motion;
  if (!motion?.expected) return;
  if (stats.uniqueFrameCount < motion.minUniqueFrames) {
    throw new Error(`${label}: expected at least ${motion.minUniqueFrames} unique frames, found ${stats.uniqueFrameCount}`);
  }
  if (stats.uniqueFrameRatio < motion.minUniqueFrameRatio) {
    throw new Error(`${label}: unique frame ratio ${stats.uniqueFrameRatio.toFixed(3)} is below ${motion.minUniqueFrameRatio}`);
  }
  if (stats.maxConsecutiveDuplicateFrames > motion.maxConsecutiveDuplicateFrames) {
    throw new Error(
      `${label}: max consecutive duplicate frames ${stats.maxConsecutiveDuplicateFrames} exceeds ${motion.maxConsecutiveDuplicateFrames}`,
    );
  }
}
