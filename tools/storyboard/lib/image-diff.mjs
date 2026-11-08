import { join } from 'node:path';
import { createRequire } from 'node:module';
import { run } from './subprocess.mjs';

const require = createRequire(import.meta.url);

/** Resolved lazily: `odiff-bin/binary.js` picks the platform package at runtime. */
let binaryPath = null;
function odiffBinary() {
  if (binaryPath === null) {
    const { findBinary } = require('odiff-bin/binary.js');
    binaryPath = findBinary();
  }
  return binaryPath;
}

/**
 * Per-frame visual difference numbers for the keyframe review board.
 *
 * Why this exists: the approval gate binds a SHA256, which answers "did this PNG
 * change" but not "how much of it changed, and where". After a re-shoot the
 * reviewer has 19 new hashes and no way to tell a full re-render from a caption
 * fix. Measured on the 2026-11-08 board: `rheo-01` vs `rheo-02` differ by 19860
 * px (0.96 %); ignoring the caption band, 16196 px (0.78 %). A fifth of the
 * "change" between two contact frames was the caption strip.
 *
 * This calls the `odiff` binary directly instead of `odiff-bin`'s `compare()`:
 * that wrapper takes the diff output path as a *positional* argument (passing
 * `undefined` fails with "Failed to save diff output") and expects
 * `ignoreRegions` as `{x1,y1,x2,y2}` objects; driving the CLI keeps one obvious
 * argument mapping and lets us use `--parsable-stdout`.
 *
 * What this is NOT: evidence, and never part of the approval hash chain. Same
 * status as the filmstrip (docs/05 FS0). It points a reviewer at the pixels that
 * moved; it cannot bless a frame. odiff is a *different* decoder from the one
 * that produced the PNGs, so a "match" here is not proof of identity either —
 * the SHA256 remains the identity check.
 */

/**
 * Compare two PNGs and return a machine-readable difference summary.
 *
 * `ignoreRegions` uses odiff's `x1:y1-x2:y2,...` CLI syntax and exists because
 * the caption strip legitimately changes every frame: without it every pair
 * reports a difference and the number carries no signal.
 */
export async function diffPngs(basePath, nextPath, {
  diffPath,
  threshold = 0.1,
  // Default OFF, deliberately: `--antialiasing` makes odiff skip pixels it
  // classifies as AA fringes, which changes the count for the same pair
  // (measured: 19860 px with it off, 15590 with it on). Frame text and the
  // winding edge are nothing but AA fringes, so turning it on would silently
  // stop counting the two things a re-shoot moves most. Callers that want the
  // "how much really changed structurally" reading opt in.
  antialiasing = false,
  ignoreRegions = [],
} = {}) {
  const args = [
    basePath,
    nextPath,
    ...(diffPath ? [diffPath] : []),
    '--parsable-stdout',
    '--threshold', String(threshold),
    ...(antialiasing ? ['--antialiasing'] : []),
    ...(ignoreRegions.length > 0 ? ['--ignore', ignoreRegions.join(',')] : []),
  ];

  // `run()` rejects on any non-zero exit, and odiff exits 22 when pixels
  // differ — that is a measurement, not a failure. The counts therefore arrive
  // in the rejection text, and exit 0 prints nothing at all.
  let output;
  let exitCode = 0;
  try {
    output = (await run(odiffBinary(), args, { timeoutMs: 2 * 60_000 })).stdout;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const exited = /exited (\d+)/.exec(message);
    exitCode = exited ? Number(exited[1]) : -1;
    // 0 = match, 22 = pixels differ; anything else (21 layout, 1 bad argument)
    // is a real error and must not be swallowed as "0 pixels changed".
    if (exitCode !== 22) throw error;
    output = message;
  }

  const counts = /(\d+);(\d+(?:\.\d+)?)/.exec(output);
  if (exitCode === 0 || !counts) {
    if (exitCode !== 0) {
      throw new Error(`diffPngs: could not parse odiff output: ${output.slice(-300)}`);
    }
    return { match: true, diffPixels: 0, diffPercentage: 0, ...(diffPath ? { diffImage: diffPath } : {}) };
  }
  return {
    match: false,
    diffPixels: Number.parseInt(counts[1], 10),
    diffPercentage: Number.parseFloat(counts[2]),
    ...(diffPath ? { diffImage: diffPath } : {}),
  };
}

/**
 * Turn a measured picture-band height into odiff's ignore syntax.
 *
 * The caption band is the strip *below* the picture, so ignoring it means
 * `0:<bandHeight>-<width>:<frameHeight>`.
 */
export function captionIgnoreRegion(bandHeightPx, width, height) {
  if (![bandHeightPx, width, height].every((value) => Number.isFinite(value) && value > 0)) {
    throw new Error('captionIgnoreRegion needs positive bandHeightPx, width and height');
  }
  if (bandHeightPx >= height) return [];
  return [`0:${Math.round(bandHeightPx)}-${Math.round(width)}:${Math.round(height)}`];
}

/**
 * Compare every keyframe against the previous one on the same board.
 *
 * Adjacent-on-the-board (not first-vs-each) because board order is already the
 * shot's narrative order: it answers "how big is the step between consecutive
 * reviewed states", which is what a re-shoot changes.
 */
export async function diffBoard(frames, { diffDir, ignoreRegions = [], threshold = 0.1 } = {}) {
  const pairs = [];
  for (let index = 1; index < frames.length; index += 1) {
    const previous = frames[index - 1];
    const current = frames[index];
    pairs.push({
      from: previous.id,
      to: current.id,
      ...(await diffPngs(previous.path, current.path, {
        ...(diffDir ? { diffPath: join(diffDir, `${previous.id}--${current.id}.png`) } : {}),
        threshold,
        ignoreRegions,
      })),
    });
  }
  return pairs;
}
