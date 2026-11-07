#!/usr/bin/env node
// Filmstrip: the whole shot on one image, sampled from the animatic.
//
// Why this exists
// ---------------
// The review loop had a gap that no amount of rendering speed could close.
// `storyboard:render` produces a handful of *risk* keyframes (8 / 5 / 6), and
// `storyboard:animatic` produces an MP4 you have to watch in real time. Between
// them there was no way to see "what does this shot look like at every moment"
// in one glance — so reviewing motion meant either scrubbing a video player or
// trusting the unique-frame counters.
//
// A filmstrip answers that in one image. Measured on this machine: 144 frames of
// the joule animatic into an 18-cell sheet takes 0.17 s, versus 25.5 s to render
// the animatic and 8.4 s to render 5 keyframes. It is by far the cheapest
// wide-coverage view in the pipeline.
//
// What it is NOT
// --------------
// A filmstrip is a *review aid*, never evidence. It is sampled from the animatic
// MP4 (H.264, 4:2:0, CRF 24), so its pixels are lossy and smaller than delivery.
// docs/05 is explicit that keyframes and media must come from the canonical
// `stage-frame`; nothing here may be approved or released. The contact sheet
// built by `render-keyframes.mjs` remains the approval artifact because it is
// stitched from full-resolution Stage PNGs.
//
// Usage:
//   node tools/storyboard/filmstrip.mjs            # all scenes
//   node tools/storyboard/filmstrip.mjs joule      # one scene
//   node tools/storyboard/filmstrip.mjs --cells 24 # denser grid
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgv } from './lib/cli.mjs';
import { probeVideo, run } from './lib/subprocess.mjs';
import { ROOT, loadShotPlan, sha256 } from './runtime.mjs';

const args = process.argv.slice(2);
const { positional, flagValue } = parseArgv(args, { flagsWithValue: ['--cells', '--columns'] });

const CELLS = Number(flagValue('--cells', '18'));
const COLUMNS = Number(flagValue('--columns', '6'));
if (!Number.isInteger(CELLS) || CELLS < 2 || CELLS > 120) {
  throw new Error(`--cells must be an integer in [2, 120], got ${CELLS}`);
}
if (!Number.isInteger(COLUMNS) || COLUMNS < 1 || COLUMNS > CELLS) {
  throw new Error(`--columns must be an integer in [1, cells], got ${COLUMNS}`);
}

const plan = loadShotPlan();
const scenes = positional.length > 0 ? positional : Object.keys(plan.scenes);
for (const scene of scenes) {
  if (!plan.scenes[scene]) throw new Error(`Unknown scene "${scene}"`);
}

const ANIMATIC_ROOT = join(ROOT, 'storyboard', 'animatics');
const OUT_ROOT = join(ROOT, 'storyboard', 'filmstrips');
const EVIDENCE = join(ROOT, 'evidence', 'storyboard');

mkdirSync(OUT_ROOT, { recursive: true });
const results = [];

for (const scene of scenes) {
  const animatic = join(ANIMATIC_ROOT, `${scene}-animatic.mp4`);
  if (!existsSync(animatic)) {
    throw new Error(
      `${scene}: animatic is missing (${animatic}). Run \`pnpm storyboard:animatic\` first — ` +
      'the filmstrip samples the animatic rather than re-rendering, so it always agrees with it.',
    );
  }

  const { stream } = await probeVideo(animatic);
  const frameCount = Number(stream.nb_frames);
  const sourceWidth = Number(stream.width);
  const sourceHeight = Number(stream.height);
  if (!Number.isInteger(frameCount) || frameCount < 2) {
    throw new Error(`${scene}: animatic reports ${stream.nb_frames} frames`);
  }

  const cells = Math.min(CELLS, frameCount);
  // Pick indices spread across the *closed* interval so the first and last frames
  // are always included. A filmstrip that omits the end state cannot answer
  // "does the shot finish where it should", which is half the review question.
  // With `cells <= frameCount` the round-to-nearest picks are strictly
  // increasing, so the list below is exactly what the receipt reports.
  const indices = [...new Set(Array.from({ length: cells }, (_, cell) =>
    Math.round((cell * (frameCount - 1)) / (cells - 1))))];

  const rows = Math.ceil(indices.length / COLUMNS);
  const cellW = 320;
  const cellH = Math.round((cellW * sourceHeight) / sourceWidth / 2) * 2;
  const output = join(OUT_ROOT, `${scene}-filmstrip.png`);

  // `select` keeps exactly the frames listed above, `tile` lays them out. The
  // filter list and the receipt indices are derived from the same array, so a
  // receipt can never describe frames the image does not show. (A `mod(n,step)`
  // select used to disagree with this list: the receipt claimed the last frame
  // was sampled when the filter never selected it.) `drawtext` would add
  // per-cell timecodes but drags in a font dependency that this repo pins
  // deliberately (docs/07), so the frame indices stay in the receipt.
  const select = indices.map((index) => `eq(n\\,${index})`).join('+');
  const filter = [
    `select='${select}'`,
    `scale=${cellW}:${cellH}:flags=lanczos`,
    `tile=${COLUMNS}x${rows}`,
  ].join(',');
  await run(process.env.FFMPEG_PATH || 'ffmpeg', [
    '-hide_banner', '-loglevel', 'error', '-y',
    '-i', animatic,
    '-vf', filter,
    '-frames:v', '1',
    output,
  ], { timeoutMs: 5 * 60_000 });

  if (!existsSync(output)) throw new Error(`${scene}: ffmpeg produced no filmstrip`);

  results.push({
    scene,
    filmstrip: output.slice(ROOT.length + 1).replaceAll('\\', '/'),
    cells: indices.length,
    columns: COLUMNS,
    grid: `${COLUMNS}x${rows}`,
    gridPaddingCells: COLUMNS * rows - indices.length,
    cellSize: `${cellW}x${cellH}`,
    sampledFrameIndices: indices,
    source: {
      animatic: animatic.slice(ROOT.length + 1).replaceAll('\\', '/'),
      frameCount,
      width: sourceWidth,
      height: sourceHeight,
      sha256: sha256(animatic),
    },
    sha256: sha256(output),
    role: 'review-aid-only',
    notEvidence: 'Sampled from the lossy animatic; never approve or release from a filmstrip (docs/05).',
  });
  console.log(`[FILMSTRIP] ${scene}: ${indices.length} 格 · ${COLUMNS}×${rows} · ${output.slice(ROOT.length + 1)}`);
}

mkdirSync(EVIDENCE, { recursive: true });
writeFileSync(
  join(EVIDENCE, 'filmstrip-render.json'),
  `${JSON.stringify({
    generatedAt: new Date().toISOString(),
    mode: 'review-aid',
    note: 'Overview of each shot sampled from its animatic. Lossy and smaller than delivery; not an approval artifact.',
    cellsRequested: CELLS,
    columns: COLUMNS,
    results,
  }, null, 2)}\n`,
);
console.log('[FILMSTRIP] report: evidence/storyboard/filmstrip-render.json');
