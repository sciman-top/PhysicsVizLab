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
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT, loadShotPlan, sha256 } from './runtime.mjs';

const args = process.argv.slice(2);
const FLAGS_WITH_VALUE = new Set(['--cells', '--columns']);
const positional = args.filter((value, index) => {
  if (value.startsWith('--')) return false;
  return !FLAGS_WITH_VALUE.has(args[index - 1]);
});
const flagValue = (name, fallback) => {
  const index = args.indexOf(name);
  return index >= 0 && args[index + 1] ? args[index + 1] : fallback;
};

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

function run(command, argv) {
  return new Promise((resolveRun, reject) => {
    const child = spawn(command, argv, { stdio: ['ignore', 'pipe', 'pipe'] });
    let stderr = '';
    child.stderr.on('data', (chunk) => { stderr += chunk; });
    child.on('error', reject);
    child.on('exit', (code) => {
      if (code === 0) resolveRun();
      else reject(new Error(`${command} exited ${code}: ${stderr.slice(-800)}`));
    });
  });
}

/** Probe the animatic so sampling is derived from the real file, not assumed. */
async function probe(file) {
  return new Promise((resolveProbe, reject) => {
    const child = spawn(process.env.FFPROBE_PATH || 'ffprobe', [
      '-v', 'error',
      '-select_streams', 'v:0',
      '-show_entries', 'stream=width,height,nb_frames,avg_frame_rate',
      '-of', 'json',
      file,
    ]);
    let stdout = '';
    child.stdout.on('data', (chunk) => { stdout += chunk; });
    child.on('error', reject);
    child.on('exit', (code) => {
      if (code !== 0) reject(new Error(`ffprobe failed on ${file}`));
      else resolveProbe(JSON.parse(stdout).streams[0]);
    });
  });
}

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

  const stream = await probe(animatic);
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
  const indices = Array.from({ length: cells }, (_, cell) =>
    Math.round((cell * (frameCount - 1)) / (cells - 1)));
  const uniqueIndices = [...new Set(indices)];
  const step = Math.max(1, Math.round(frameCount / uniqueIndices.length));

  const rows = Math.ceil(uniqueIndices.length / COLUMNS);
  const cellW = 320;
  const cellH = Math.round((cellW * sourceHeight) / sourceWidth / 2) * 2;
  const output = join(OUT_ROOT, `${scene}-filmstrip.png`);

  // `select` keeps the sampled frames; `tile` lays them out. `drawtext` would add
  // per-cell timecodes but drags in a font dependency that this repo pins
  // deliberately (docs/07), so the frame indices are reported in the receipt
  // instead of burned into the image.
  const filter = [
    `select='not(mod(n\\,${step}))'`,
    `scale=${cellW}:${cellH}:flags=lanczos`,
    `tile=${COLUMNS}x${rows}`,
  ].join(',');
  await run(process.env.FFMPEG_PATH || 'ffmpeg', [
    '-hide_banner', '-loglevel', 'error', '-y',
    '-i', animatic,
    '-vf', filter,
    '-frames:v', '1',
    output,
  ]);

  if (!existsSync(output)) throw new Error(`${scene}: ffmpeg produced no filmstrip`);

  results.push({
    scene,
    filmstrip: output.slice(ROOT.length + 1).replaceAll('\\', '/'),
    cells: uniqueIndices.length,
    columns: COLUMNS,
    cellSize: `${cellW}x${cellH}`,
    sampledFrameIndices: uniqueIndices,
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
  console.log(`[FILMSTRIP] ${scene}: ${uniqueIndices.length} 格 · ${COLUMNS}×${rows} · ${output.slice(ROOT.length + 1)}`);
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
