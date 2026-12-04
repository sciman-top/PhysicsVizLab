import { join } from 'node:path';
import { scaleRunLimitForFps } from './frame-stats.mjs';
import { run } from './subprocess.mjs';

/**
 * Motion statistics measured on the **picture band** rather than the whole frame.
 *
 * Why this exists: `frameStats()` hashes the captured PNGs, and those PNGs
 * include the caption strip. The caption carries live numbers ("路径 51 %",
 * "Q = 104.0 J"), so it changes on almost every frame and inflates the unique
 * frame ratio to 1.000 even when the picture itself is standing still.
 *
 * Measured on the three baseline animatics (2026-11-08, 640×360, 12 fps):
 *
 *   scene     full-frame unique   picture-band unique
 *   rheostat  60/60 = 1.000       49/60 = 0.817
 *   joule    144/144 = 1.000     144/144 = 1.000
 *   dc-motor 144/144 = 1.000     144/144 = 1.000
 *
 * `freezedetect` on the full frame reported two "freezes" on the rheostat
 * (0.5 s and 4.42 s) and none on the other two — the opposite of what the
 * picture actually does, because a small subject moving across a large dark
 * stage is a tiny mean-frame difference.
 *
 * The 11 identical rheostat frames are **not a defect**: they are frames where
 * the tracked explorer is behind the coil (helix z < 0), so nothing visible
 * changes. That is correct occlusion, and docs/05 G3 requires the path to pass
 * behind the winding without jumping. A gate that demanded 100 % unique picture
 * frames would therefore demand a *worse* render.
 *
 * Hence this module reports both numbers and lets the shot plan assert on the
 * band that actually carries the motion.
 */

/**
 * Hash every frame's picture band with FFmpeg and return one digest per frame.
 *
 * `cropHeightPx` is the measured height of the picture area inside the stage
 * (everything above the DOM caption strip). Passing the full height is legal and
 * means "this scene paints its own captions as part of the picture" — Joule and
 * the motor do exactly that, and for them the band equals the frame.
 */
export async function pictureBandHashes(frameDir, {
  cropHeightPx,
  fps,
  ffmpegPath = process.env.FFMPEG_PATH || 'ffmpeg',
  timeoutMs = 5 * 60_000,
} = {}) {
  if (!Number.isFinite(cropHeightPx) || cropHeightPx <= 0) {
    throw new Error(`pictureBandHashes needs a positive cropHeightPx, got ${cropHeightPx}`);
  }
  // Integer, even or not: PNG frames have no chroma subsampling, so an odd
  // crop height is fine here (the media encode is a separate, even-sized path).
  const height = Math.floor(cropHeightPx);
  const { stdout } = await run(ffmpegPath, [
    '-hide_banner', '-loglevel', 'error',
    '-framerate', String(fps),
    '-i', join(frameDir, 'frame_%04d.png'),
    '-vf', `crop=iw:${height}:0:0`,
    '-f', 'framemd5', '-',
  ], { timeoutMs });
  const hashes = [];
  for (const line of stdout.split(/\r?\n/)) {
    if (!line || line.startsWith('#')) continue;
    // Stream index, dts, pts, duration, size, hash
    hashes.push(line.split(',').pop().trim());
  }
  if (hashes.length === 0) {
    throw new Error(`pictureBandHashes found no frames under ${frameDir}`);
  }
  return hashes;
}

/**
 * Count how many picture frames are pixel-identical to their predecessor.
 *
 * Separate from `uniqueFrameRatio` on purpose: an occluded subject produces
 * *isolated* identical frames (run length 1), while a frozen renderer produces a
 * long run. Collapsing both into one ratio is what let a "0.817" look like a
 * failure when it was 11 separate single-frame occlusions.
 */
export function identicalRunLengths(hashes) {
  const runs = [];
  let run = 1;
  for (let index = 1; index < hashes.length; index += 1) {
    if (hashes[index] === hashes[index - 1]) run += 1;
    else {
      if (run > 1) runs.push(run);
      run = 1;
    }
  }
  if (run > 1) runs.push(run);
  return {
    identicalRuns: runs.length,
    identicalFrames: runs.reduce((total, length) => total + (length - 1), 0),
    longestIdenticalRun: runs.length === 0 ? 1 : Math.max(...runs),
    firstEqualsLast: hashes.length > 1 && hashes[0] === hashes[hashes.length - 1],
  };
}

/**
 * Assert that the picture band carries the motion the shot claims.
 *
 * The threshold is **per scene** (`motion.pictureBand`), not a global 0.9. The
 * reason is measured, not stylistic: the rheostat's tracked explorer walks a
 * 26-turn helix, so it passes behind the winding roughly every half turn and
 * becomes fully occluded. At those instants the picture is pixel-identical to
 * the previous hidden state — 11 of 60 frames, 0.817 unique. A blanket "≥90 %
 * unique pictures" would reject correct occlusion, which docs/05 G3 explicitly
 * requires ("路径过背面不跳跃"). Movement quality therefore asserts on
 * `maxIdenticalRun` (a *contiguous* freeze is a defect; an isolated repeated
 * occlusion state is not) plus a scene-declared ratio floor.
 */
export function assertPictureBandMotion(label, motion, stats, { fps, baselineFps } = {}) {
  if (!motion?.expected) return;
  const band = motion.pictureBand ?? {};
  const minFrames = band.minUniqueFrames ?? motion.minUniqueFrames ?? 2;
  const minRatio = band.minUniqueFrameRatio ?? motion.minUniqueFrameRatio ?? 0.9;
  const rawMaxRun = band.maxIdenticalRun ?? motion.maxConsecutiveDuplicateFrames ?? 1;
  const maxRun = scaleRunLimitForFps(rawMaxRun, fps, baselineFps);
  if (!Number.isFinite(minFrames) || !Number.isFinite(minRatio) || !Number.isFinite(maxRun)) {
    throw new Error(`${label}: motion.expected is true but the thresholds are missing or not finite`);
  }

  if (stats.uniqueFrameCount < minFrames) {
    throw new Error(
      `${label}: picture band has ${stats.uniqueFrameCount} unique frames, expected at least ${minFrames}`,
    );
  }
  if (stats.uniqueFrameRatio < minRatio) {
    throw new Error(
      `${label}: picture-band unique frame ratio ${stats.uniqueFrameRatio.toFixed(3)} is below ${minRatio}`,
    );
  }
  if (stats.longestIdenticalRun > maxRun) {
    throw new Error(
      `${label}: longest run of pixel-identical picture frames is ${stats.longestIdenticalRun}, ` +
      `above ${maxRun} — a contiguous freeze, not an isolated occlusion`,
    );
  }
  // A shot that claims motion must at least differ end-to-end; this is the check
  // the full-frame ratio could never make, because the caption changed anyway.
  if (stats.firstEqualsLast) {
    throw new Error(`${label}: picture band is identical at first and last frame, yet motion.expected is true`);
  }
}
