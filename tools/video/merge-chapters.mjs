#!/usr/bin/env node
/**
 * PhysicsVizLab — Multi-Chapter Explainer Video Merger (Lossless Video + Chapter Markers + QA)
 *
 * Merges ordered chapter MP4s into a single full-collection MP4 while preserving all
 * original chapter files intact, embedding FFMETADATA chapter jump markers, and running
 * `tools/video/check-audio.py` automatically.
 *
 * Usage:
 *   node tools/video/merge-chapters.mjs \
 *     --out deliverables/教学视频/凸透镜成像/凸透镜成像_完整合集_1080p.mp4 \
 *     --title "凸透镜成像（完整合集）" \
 *     deliverables/教学视频/凸透镜成像/凸透镜成像_第1章_*.mp4 ...
 *
 * Options:
 *   --out <path>       Output merged MP4 path (required)
 *   --title <text>     MP4 metadata title (optional, defaults to output basename)
 *   --chapters <csv>   Optional comma-separated chapter titles (defaults to cleaned filenames)
 *   --no-qa            Skip automatic check-audio.py verification
 *   --dry-run          Inspect streams, print chapter table, and exit without writing
 */

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function parseArgs(argv) {
  const opts = {
    out: null,
    title: null,
    chapters: null,
    noQa: false,
    dryRun: false,
    inputs: [],
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--out') {
      opts.out = argv[++i];
    } else if (arg === '--title') {
      opts.title = argv[++i];
    } else if (arg === '--chapters') {
      opts.chapters = argv[++i].split(',').map((s) => s.trim()).filter(Boolean);
    } else if (arg === '--no-qa') {
      opts.noQa = true;
    } else if (arg === '--dry-run') {
      opts.dryRun = true;
    } else if (arg === '-h' || arg === '--help') {
      console.log(
        'Usage: node tools/video/merge-chapters.mjs --out <merged.mp4> [--title <text>] [--chapters "c1,c2"] [--no-qa] [--dry-run] <part1.mp4> <part2.mp4> ...',
      );
      process.exit(0);
    } else {
      opts.inputs.push(arg);
    }
  }
  return opts;
}

function escapeFfmetadata(text) {
  return String(text).replace(/[=;#\\\n]/g, (ch) => (ch === '\n' ? ' ' : `\\${ch}`));
}

function deriveChapterTitle(filePath) {
  const base = path.basename(filePath, path.extname(filePath));
  const cleaned = base.replace(/_1080p$/i, '').replace(/_4k$/i, '');
  const parts = cleaned.split('_');
  if (parts.length >= 3) {
    return parts.slice(1).join(' ');
  }
  return cleaned.replace(/_/g, ' ');
}

function probeFile(filePath) {
  const out = execFileSync(
    'ffprobe',
    [
      '-v', 'error',
      '-show_entries', 'stream=codec_type,codec_name,width,height,r_frame_rate,pix_fmt,sample_rate,channels',
      '-show_entries', 'format=duration',
      '-of', 'json',
      filePath,
    ],
    { encoding: 'utf8' },
  );
  const data = JSON.parse(out);
  const vStream = (data.streams || []).find((s) => s.codec_type === 'video');
  const aStream = (data.streams || []).find((s) => s.codec_type === 'audio');
  if (!vStream || !aStream) {
    throw new Error(`Missing video or audio stream in ${filePath}`);
  }
  return {
    durationSec: Number(data.format?.duration || 0),
    videoSig: `${vStream.codec_name}|${vStream.width}x${vStream.height}|${vStream.pix_fmt}|${vStream.r_frame_rate}`,
    audioSig: `${aStream.codec_name}|${aStream.sample_rate}|${aStream.channels}`,
  };
}

function resolvePythonBin() {
  const winVenv = path.join(__dirname, '.venv', 'Scripts', 'python.exe');
  if (fs.existsSync(winVenv)) return winVenv;
  const posixVenv = path.join(__dirname, '.venv', 'bin', 'python');
  if (fs.existsSync(posixVenv)) return posixVenv;
  return 'python';
}

function renameWithRetry(src, dst, retries = 6) {
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    try {
      if (fs.existsSync(dst)) fs.unlinkSync(dst);
      fs.renameSync(src, dst);
      return;
    } catch (err) {
      if (attempt === retries || (err?.code !== 'EPERM' && err?.code !== 'EBUSY')) {
        throw err;
      }
      const waitUntil = Date.now() + 250 * (attempt + 1);
      while (Date.now() < waitUntil) {
        // brief synchronous backoff for Windows file-indexer / AV locks
      }
    }
  }
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (!opts.out || opts.inputs.length < 2) {
    console.error('Error: provide --out <merged.mp4> and at least 2 input MP4 files.');
    process.exit(1);
  }

  const resolvedOut = path.resolve(opts.out);
  const resolvedInputs = opts.inputs.map((p) => path.resolve(p));
  for (const p of resolvedInputs) {
    if (!fs.existsSync(p)) {
      console.error(`Error: input file not found: ${p}`);
      process.exit(1);
    }
    if (p.toLowerCase() === resolvedOut.toLowerCase()) {
      console.error(`Error: --out must not overwrite an input chapter file: ${p}`);
      process.exit(1);
    }
  }

  const probes = resolvedInputs.map((p) => ({ path: p, ...probeFile(p) }));
  const refVideoSig = probes[0].videoSig;
  for (const pr of probes.slice(1)) {
    if (pr.videoSig !== refVideoSig) {
      console.error(
        `Error: video stream mismatch for lossless concat:\n  expected: ${refVideoSig}\n  got:      ${pr.videoSig} (${path.basename(pr.path)})`,
      );
      process.exit(1);
    }
  }

  const metaTitle = opts.title || path.basename(resolvedOut, path.extname(resolvedOut));
  const concatLines = [];
  const metaLines = [';FFMETADATA1', `title=${escapeFfmetadata(metaTitle)}`];
  let cursorMs = 0;

  console.log(`[MERGE] ${probes.length} chapters -> ${resolvedOut} (${refVideoSig})`);
  probes.forEach((pr, idx) => {
    const escapedPath = pr.path.replace(/'/g, "'\\''");
    concatLines.push(`file '${escapedPath}'`);
    const durMs = Math.round(pr.durationSec * 1000);
    const endMs = cursorMs + durMs;
    const chTitle = opts.chapters?.[idx] || deriveChapterTitle(pr.path);
    metaLines.push('[CHAPTER]', 'TIMEBASE=1/1000', `START=${cursorMs}`, `END=${endMs}`, `title=${escapeFfmetadata(chTitle)}`);
    console.log(`  [${idx + 1}] ${(cursorMs / 1000).toFixed(1)}s -> ${(endMs / 1000).toFixed(1)}s | ${chTitle}`);
    cursorMs = endMs;
  });

  if (opts.dryRun) {
    console.log(`[DRY-RUN] Total duration: ${(cursorMs / 1000).toFixed(2)}s. No files written.`);
    return;
  }

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pvl-merge-'));
  const concatFile = path.join(tmpDir, 'concat.txt');
  const metaFile = path.join(tmpDir, 'chapters.ffmeta');
  const tmpOut = `${resolvedOut}.tmp.mp4`;

  try {
    fs.mkdirSync(path.dirname(resolvedOut), { recursive: true });
    fs.writeFileSync(concatFile, `${concatLines.join('\n')}\n`, 'utf8');
    fs.writeFileSync(metaFile, `${metaLines.join('\n')}\n`, 'utf8');

    execFileSync(
      'ffmpeg',
      [
        '-y',
        '-f', 'concat',
        '-safe', '0',
        '-i', concatFile,
        '-i', metaFile,
        '-map', '0:v:0',
        '-map', '0:a:0',
        '-map_metadata', '1',
        '-c:v', 'copy',
        '-c:a', 'aac',
        '-b:a', '192k',
        '-ar', '48000',
        '-ac', '2',
        '-movflags', '+faststart',
        tmpOut,
      ],
      { stdio: 'inherit' },
    );

    renameWithRetry(tmpOut, resolvedOut);
    const sizeMb = (fs.statSync(resolvedOut).size / (1024 * 1024)).toFixed(2);
    console.log(`[OK] Merged ${resolvedOut} (${sizeMb} MB, ${(cursorMs / 1000).toFixed(2)}s)`);

    if (!opts.noQa) {
      const qaScript = path.join(__dirname, 'check-audio.py');
      if (fs.existsSync(qaScript)) {
        execFileSync(resolvePythonBin(), [qaScript, resolvedOut], { stdio: 'inherit' });
      }
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
    if (fs.existsSync(tmpOut)) {
      try { fs.unlinkSync(tmpOut); } catch { /* ignore */ }
    }
  }
}

main();
