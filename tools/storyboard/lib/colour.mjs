import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const ATTRIBUTION = JSON.parse(
  readFileSync(fileURLToPath(new URL('../../../src/design/attribution.json', import.meta.url)), 'utf-8'),
);

/**
 * Colour conversion arguments shared by every FFmpeg encode in the pipeline.
 *
 * Why this exists: the delivered animatics carried no colour metadata at all
 * (`color_space`/`primaries`/`transfer`/`range` all reported `unknown`), so a
 * player had to guess the YUV matrix from the frame size. Measured on this
 * repository's own 640×360 animatic (2026-11-08): decoding the same file as
 * BT.601 versus BT.709 differs by 4.8 % of pixels above 4/255, up to 15/255 —
 * visible as a green/red cast shift on the near-black stage background.
 *
 * The subtle part is that **tagging alone makes it worse**. Measured against the
 * source PNG, an untagged encode is 1.723 mean-absolute-difference; adding
 * `-colorspace bt709` *without* converting is 2.182, because the tag then lies
 * about a matrix the encoder never used. So the conversion in the filter chain
 * and the stream tags have to be produced from the same constant, which is what
 * `colourArgs()` returns.
 *
 * Deliberately not parameterised per profile: one matrix for the whole pipeline
 * means an animatic and the final media of the same scene cannot disagree.
 */

/** BT.709 / limited ("tv") range — the matrix an HD delivery is expected to use. */
export const COLOUR_MATRIX = 'bt709';
export const COLOUR_PRIMARIES = 'bt709';
export const COLOUR_TRANSFER = 'bt709';
export const COLOUR_RANGE = 'tv';

/**
 * Filter fragment that converts RGB PNG input to the declared matrix.
 *
 * Appended to a `scale` filter (which is also where the resize happens, so the
 * conversion is free — no second swscale pass).
 */
export function scaleColourSuffix() {
  return [
    'in_range=full',
    `in_color_matrix=${COLOUR_MATRIX}`,
    `out_range=${COLOUR_RANGE}`,
    `out_color_matrix=${COLOUR_MATRIX}`,
  ].join(':');
}

/** Stream-level tags. Must be applied together with `scaleColourSuffix()`. */
export function colourArgs() {
  return [
    '-colorspace', COLOUR_MATRIX,
    '-color_primaries', COLOUR_PRIMARIES,
    '-color_trc', COLOUR_TRANSFER,
    '-color_range', COLOUR_RANGE,
  ];
}

/**
 * Assert that an encoded file actually carries the tags, then record them.
 *
 * Fail-closed on purpose: the previous pipeline recorded whatever ffprobe said,
 * and "unknown" looked like a value rather than a defect.
 */
export function assertColourTags(label, stream) {
  const expected = {
    color_space: COLOUR_MATRIX,
    color_primaries: COLOUR_PRIMARIES,
    color_transfer: COLOUR_TRANSFER,
    color_range: COLOUR_RANGE,
  };
  const mismatched = Object.entries(expected)
    .filter(([key, value]) => stream?.[key] !== value)
    .map(([key, value]) => `${key}=${stream?.[key] ?? 'missing'} (expected ${value})`);
  if (mismatched.length > 0) {
    throw new Error(`${label}: colour tags are not declared — ${mismatched.join(', ')}`);
  }
  return expected;
}

/**
 * Encoder flags that make the output bytes a function of the input pixels.
 *
 * docs/05 G7 promises that the same seed, parameters and instants rebuild the
 * same media, and the approval chain binds an MP4 by SHA256. Neither holds if
 * the encoder is free to choose its own threading or to stamp muxing metadata.
 *
 * Measured 2026-11-08 on this repository's own PNG sequence, encoding the same
 * 60 frames three ways: `-threads` auto produced 292775 B (254AF50B…),
 * `-threads 1` produced 273933 B (8FF8150E…), `-threads 4` produced 275178 B
 * (33B060E7…). Three different files, same picture — because x264's lookahead is
 * thread-count dependent. `-fflags +bitexact` additionally strips the encoder
 * version string and the muxing timestamp.
 *
 * Pinned to one thread: the pipeline is a batch renderer, so a slower encode is
 * a fair price for an approval hash that still means something. If throughput
 * becomes the constraint, the fix is to parallelise across *scenes* (each with
 * its own deterministic encode), not to let one encode vary.
 */
export function deterministicEncodeArgs() {
  return [
    '-threads', '1',
    '-fflags', '+bitexact',
    '-flags:v', '+bitexact',
    '-flags:a', '+bitexact',
  ];
}

/**
 * Deterministic static container metadata arguments for exported MP4 deliverables.
 *
 * Uses constant values from `src/design/attribution.json` (never timestamps or
 * tool versions), so container-level authorship & CC BY-NC-SA 4.0 licensing
 * travel with every exported video while preserving byte-for-byte determinism.
 */
export function deterministicMetadataArgs(title) {
  const args = [];
  if (title) {
    args.push('-metadata', `title=${title}`);
  }
  args.push(
    '-metadata', `artist=${ATTRIBUTION.mediaMetadata.artist}`,
    '-metadata', `copyright=${ATTRIBUTION.mediaMetadata.copyright}`,
    '-metadata', `comment=${ATTRIBUTION.mediaMetadata.comment}`,
  );
  return args;
}

