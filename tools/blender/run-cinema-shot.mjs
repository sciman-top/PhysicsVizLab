#!/usr/bin/env node
/**
 * End-to-end deterministic physics cinema runner (ADR-050):
 *   1. Auto-discovers portable Blender in `.tools/blender/` (or BLENDER_PATH / PATH).
 *   2. Exports deterministic 24fps trajectory JSON from `src/domain/rheostat.ts`.
 *   3. Invokes Blender (`render_cinema_shot.py`) in EEVEE or CYCLES mode.
 *   4. Encodes classroom-ready 1080p H.264 MP4 via FFmpeg (skipped when `--frames` preview mode is used).
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(fileURLToPath(new URL('../..', import.meta.url)));

function parseFlag(args, name, fallback = '') {
  const idx = args.indexOf(name);
  return idx >= 0 && args[idx + 1] ? args[idx + 1] : fallback;
}

function findPortableBlender(dir) {
  if (!existsSync(dir)) return null;
  const stack = [dir];
  while (stack.length > 0) {
    const cur = stack.pop();
    for (const entry of readdirSync(cur, { withFileTypes: true })) {
      const full = join(cur, entry.name);
      if (entry.isFile() && entry.name.toLowerCase() === 'blender.exe') {
        return full;
      }
      if (entry.isDirectory()) {
        stack.push(full);
      }
    }
  }
  return null;
}

function resolveBlenderBinary() {
  if (process.env.BLENDER_PATH && existsSync(process.env.BLENDER_PATH)) {
    return process.env.BLENDER_PATH;
  }
  const portable = findPortableBlender(resolve(ROOT, '.tools/blender'));
  if (portable) return portable;
  return 'blender';
}

const args = process.argv.slice(2);
const engine = parseFlag(args, '--engine', 'EEVEE');
const samples = parseFlag(args, '--samples', '48');
const frames = parseFlag(args, '--frames', '');
const trajectoryRel = parseFlag(args, '--trajectory', '_external/cinema/rheostat-trajectory.json');
const framesDirRel = parseFlag(args, '--frames-dir', '_external/cinema/frames');
const outMp4Rel = parseFlag(args, '--out', '_external/cinema/rheostat-v3-cinema.mp4');

const blenderBin = resolveBlenderBinary();
const ffmpegBin = process.env.FFMPEG_PATH || 'ffmpeg';
const framesDir = resolve(ROOT, framesDirRel);
const outMp4 = resolve(ROOT, outMp4Rel);

console.log(`[cinema:render] Blender: ${blenderBin}`);
console.log(`[cinema:render] Engine : ${engine} | Samples: ${samples}${frames ? ` | Preview frames: ${frames}` : ' | Full sequence'}`);

// 1. Export deterministic trajectory from src/domain/rheostat.ts
execFileSync(
  process.execPath,
  [resolve(ROOT, 'tools/blender/export-physics-trajectory.mjs'), '--out', trajectoryRel],
  { cwd: ROOT, stdio: 'inherit' },
);

// 2. Clean target frame dir for full render so stale frames never mix in
if (!frames) {
  rmSync(framesDir, { recursive: true, force: true });
}
mkdirSync(framesDir, { recursive: true });

// 3. Run Blender headless render
const blenderArgs = [
  '-b',
  '-P',
  resolve(ROOT, 'tools/blender/render_cinema_shot.py'),
  '--',
  '--trajectory',
  trajectoryRel,
  '--out-dir',
  framesDirRel,
  '--engine',
  engine,
  '--samples',
  samples,
];
if (frames) {
  blenderArgs.push('--frames', frames);
}

const t0 = Date.now();
execFileSync(blenderBin, blenderArgs, { cwd: ROOT, stdio: 'inherit' });
const renderSec = ((Date.now() - t0) / 1000).toFixed(1);
console.log(`[cinema:render] Blender render finished in ${renderSec}s`);

// 4. Encode H.264 MP4 for full sequence
if (!frames) {
  execFileSync(
    ffmpegBin,
    [
      '-y',
      '-v',
      'error',
      '-framerate',
      '24',
      '-i',
      join(framesDir, 'frame_%04d.png'),
      '-c:v',
      'libx264',
      '-pix_fmt',
      'yuv420p',
      '-crf',
      '18',
      '-movflags',
      '+faststart',
      '-color_range',
      'tv',
      '-colorspace',
      'bt709',
      '-color_primaries',
      'bt709',
      '-color_trc',
      'bt709',
      outMp4,
    ],
    { cwd: ROOT, stdio: 'inherit' },
  );
  console.log(`[cinema:render] Encoded classroom-ready MP4 -> ${relative(ROOT, outMp4).replaceAll('\\', '/')}`);
}
