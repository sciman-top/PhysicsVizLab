#!/usr/bin/env node
// Export delivered media from the 16:9 stage.
//
// The command is deliberately fail-closed:
//   current keyframes render -> every frame approved -> current animatics render
//   -> every animatic approved -> encoded media.
//
// A previous approval is never accepted without rebuilding the current frames.
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { chromium } from '@playwright/test';
import {
  ROOT,
  SAMPLE_ENDPOINT_POLICY,
  acquireProductionLock,
  SHOTS_FILE,
  applySceneParams,
  captureStage,
  loadShotPlan,
  openRenderScene,
  rendererFingerprint,
  sampleNormalizedProgress,
  setNormalizedProgress,
  sha256,
  startStaticServer,
} from '../storyboard/runtime.mjs';

const argv = process.argv.slice(2);
const flagValue = (name, fallback) => {
  const index = argv.indexOf(name);
  return index >= 0 && argv[index + 1] ? argv[index + 1] : fallback;
};
const FLAGS_WITH_VALUE = new Set(['--fps', '--width', '--height']);
const positional = argv.filter((value, index) => {
  if (value.startsWith('--')) return false;
  return !FLAGS_WITH_VALUE.has(argv[index - 1]);
});

const plan = loadShotPlan();
const mediaProfile = plan.profiles.media;
const gifProfile = plan.profiles.gif;
const fps = Number(flagValue('--fps', String(mediaProfile.fps)));
const width = Number(flagValue('--width', String(mediaProfile.width)));
const height = Number(flagValue('--height', String(mediaProfile.height)));
const scenes = positional.length > 0 ? positional : Object.keys(plan.scenes);
const workRoot = join(ROOT, '.tools', 'media');
const stagingRoot = join(workRoot, 'release-staging');
const outputRoot = join(ROOT, 'deliverables', 'electricity');
const evidenceRoot = join(ROOT, 'evidence', 'T07');
const releaseMarker = join(outputRoot, 'release.json');
acquireProductionLock('media-export');

if (positional.length > 0) {
  throw new Error('Formal media export requires all storyboard scenes; run scene-specific storyboard renders for previews, not release export.');
}

if (!Number.isFinite(fps) || fps <= 0) throw new Error(`Invalid --fps: ${fps}`);
if (Math.abs(width / height - 16 / 9) > 0.02) throw new Error(`${width}×${height} is not 16:9`);
if (width !== mediaProfile.width || height !== mediaProfile.height || fps !== mediaProfile.fps) {
  throw new Error(
    `Formal media export is locked to storyboard profiles.media ${mediaProfile.width}×${mediaProfile.height}@${mediaProfile.fps}fps`,
  );
}
for (const scene of scenes) {
  if (!plan.scenes[scene]) throw new Error(`Unknown scene "${scene}"`);
}

function run(command, args, options = {}) {
  return new Promise((resolveRun, reject) => {
    const child = spawn(command, args, { stdio: options.stdio ?? ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    child.stdout?.on('data', (chunk) => { stdout += chunk; });
    child.stderr?.on('data', (chunk) => { stderr += chunk; });
    child.on('error', reject);
    child.on('exit', (code) => {
      if (code === 0) resolveRun({ stdout, stderr });
      else reject(new Error(`${command} exited ${code}: ${stderr || stdout}`));
    });
  });
}

async function toolVersion(command) {
  const result = await run(command, ['-version']);
  return result.stdout.split(/\r?\n/)[0].trim();
}

function rateNumber(value) {
  const [numerator, denominator] = String(value ?? '').split('/').map(Number);
  return Number.isFinite(numerator) && Number.isFinite(denominator) && denominator !== 0
    ? numerator / denominator
    : Number(value);
}

const FFMPEG_CODEC_NAMES = {
  libx264: 'h264',
  libx265: 'hevc',
  libvpx: 'vp8',
  'libvpx-vp9': 'vp9',
};

function ffprobeCodecName(codec) {
  const name = FFMPEG_CODEC_NAMES[codec];
  if (!name) throw new Error(`No ffprobe codec mapping is declared for FFmpeg encoder "${codec}"`);
  return name;
}

function assertMediaProbe(label, probe, expected) {
  const stream = probe.streams?.find((entry) => entry.codec_type === 'video') ?? probe.streams?.[0];
  if (!stream) throw new Error(`${label}: ffprobe found no video stream`);
  const checks = [
    [stream.width, expected.width, 'width'],
    [stream.height, expected.height, 'height'],
  ];
  for (const [actual, wanted, name] of checks) {
    if (Number(actual) !== Number(wanted)) throw new Error(`${label}: ${name}=${actual}, expected ${wanted}`);
  }
  const actualFps = rateNumber(stream.avg_frame_rate || stream.r_frame_rate);
  if (!Number.isFinite(actualFps) || Math.abs(actualFps - expected.fps) > 0.01) {
    throw new Error(`${label}: fps=${stream.avg_frame_rate || stream.r_frame_rate}, expected ${expected.fps}`);
  }
  const frameCount = Number(stream.nb_read_frames ?? stream.nb_frames);
  if (!Number.isFinite(frameCount) || frameCount !== expected.frames) {
    throw new Error(`${label}: frames=${frameCount}, expected ${expected.frames}`);
  }
  const duration = Number(probe.format?.duration);
  if (!Number.isFinite(duration) || Math.abs(duration - expected.durationSeconds) > (1 / expected.fps) + 0.01) {
    throw new Error(`${label}: duration=${duration}, expected ${expected.durationSeconds}`);
  }
  if (expected.codec && stream.codec_name !== expected.codec) {
    throw new Error(`${label}: codec=${stream.codec_name}, expected ${expected.codec}`);
  }
  if (expected.pixFmt && stream.pix_fmt !== expected.pixFmt) {
    throw new Error(`${label}: pix_fmt=${stream.pix_fmt}, expected ${expected.pixFmt}`);
  }
}

function promoteFile(stagedPath, targetPath) {
  mkdirSync(join(targetPath, '..'), { recursive: true });
  const temporaryPath = `${targetPath}.next`;
  copyFileSync(stagedPath, temporaryPath);
  if (existsSync(targetPath)) rmSync(targetPath, { force: true });
  renameSync(temporaryPath, targetPath);
}

async function runGate(label, script, targetScenes) {
  const child = spawn(process.execPath, [join(ROOT, 'tools', 'storyboard', script), ...targetScenes, '--check'], {
    cwd: ROOT,
    stdio: 'inherit',
  });
  const exitCode = await new Promise((resolveExit, reject) => {
    child.on('error', reject);
    child.on('exit', resolveExit);
  });
  if (exitCode !== 0) {
    throw new Error(`${label} gate failed with exit ${exitCode}; media was not exported`);
  }
}

async function exportScene(browser, baseUrl, scene) {
  const sceneSpec = plan.scenes[scene];
  const frameCount = Math.max(2, Math.round(sceneSpec.durationSeconds * fps));
  const sceneRoot = join(workRoot, scene);
  const frameDir = join(sceneRoot, 'frames');
  const outputDir = join(stagingRoot, scene);
  mkdirSync(frameDir, { recursive: true });
  mkdirSync(outputDir, { recursive: true });
  for (const name of readdirSync(frameDir)) {
    if (name.endsWith('.png')) unlinkSync(join(frameDir, name));
  }

  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 });
  try {
    await openRenderScene(page, baseUrl, scene, width, height);
    await applySceneParams(page, scene, sceneSpec.setup);
    for (let index = 0; index < frameCount; index += 1) {
      const progress = sampleNormalizedProgress(index, frameCount, plan.sampling.endpointPolicy);
      // Use the shared seek helper. This loop used to inline its own 4-decimal
      // conversion, which bypassed the step-aware rounding in runtime.mjs and
      // failed with "Malformed value" on frame 1 (1/149 = 0.0067 is not a
      // multiple of the rheostat slider's 0.001 step).
      await setNormalizedProgress(page, scene, progress, sceneSpec.durationSeconds, sceneSpec.shots);
      await captureStage(page, join(frameDir, `frame_${String(index).padStart(4, '0')}.png`), width, height);
    }

    const repeatPath = join(sceneRoot, 'repeat-frame.png');
    const middleIndex = Math.floor((frameCount - 1) / 2);
    const middleProgress = sampleNormalizedProgress(middleIndex, frameCount, plan.sampling.endpointPolicy);
    await setNormalizedProgress(page, scene, 0.9, sceneSpec.durationSeconds, sceneSpec.shots);
    await setNormalizedProgress(page, scene, middleProgress, sceneSpec.durationSeconds, sceneSpec.shots);
    await captureStage(page, repeatPath, width, height);
  } finally {
    await page.close();
  }

  const rendered = readdirSync(frameDir).filter((name) => name.endsWith('.png')).sort();
  if (rendered.length !== frameCount) throw new Error(`${scene}: expected ${frameCount} frames, found ${rendered.length}`);
  const middleFrame = join(frameDir, `frame_${String(Math.floor((frameCount - 1) / 2)).padStart(4, '0')}.png`);
  const repeatPath = join(sceneRoot, 'repeat-frame.png');
  const video = join(outputDir, `${scene}-timeline.mp4`);
  const gif = join(outputDir, `${scene}-timeline.gif`);
  await run(process.env.FFMPEG_PATH || 'ffmpeg', [
    '-hide_banner', '-loglevel', 'error', '-y',
    '-framerate', String(fps),
    '-i', join(frameDir, 'frame_%04d.png'),
    '-c:v', mediaProfile.codec,
    '-pix_fmt', mediaProfile.pixelFormat,
    '-crf', String(mediaProfile.crf),
    ...(mediaProfile.faststart ? ['-movflags', '+faststart'] : []),
    video,
  ]);
  await run(process.env.FFMPEG_PATH || 'ffmpeg', [
    '-hide_banner', '-loglevel', 'error', '-y',
    '-framerate', String(fps),
    '-i', join(frameDir, 'frame_%04d.png'),
    '-vf', `fps=${gifProfile.fps},scale=${gifProfile.width}:${gifProfile.height}:flags=lanczos,split[a][b];[a]palettegen=max_colors=${gifProfile.maxColors}[p];[b][p]paletteuse=dither=${gifProfile.dither}:bayer_scale=${gifProfile.bayerScale}`,
    '-loop', '0',
    gif,
  ]);
  const probe = await run(process.env.FFPROBE_PATH || 'ffprobe', [
    '-v', 'error',
    '-count_frames',
    '-select_streams', 'v:0',
    '-show_entries', 'format=duration:stream=codec_type,width,height,r_frame_rate,avg_frame_rate,codec_name,pix_fmt,nb_frames,nb_read_frames',
    '-of', 'json',
    video,
  ]);
  const gifProbe = await run(process.env.FFPROBE_PATH || 'ffprobe', [
    '-v', 'error',
    '-count_frames',
    '-select_streams', 'v:0',
    '-show_entries', 'format=duration:stream=codec_type,width,height,r_frame_rate,avg_frame_rate,codec_name,pix_fmt,nb_frames,nb_read_frames',
    '-of', 'json',
    gif,
  ]);
  const ffprobe = JSON.parse(probe.stdout);
  const gifFfprobe = JSON.parse(gifProbe.stdout);
  assertMediaProbe(`${scene} MP4`, ffprobe, {
    width,
    height,
    fps,
    frames: frameCount,
    durationSeconds: sceneSpec.durationSeconds,
    codec: ffprobeCodecName(mediaProfile.codec),
    pixFmt: mediaProfile.pixelFormat,
  });
  assertMediaProbe(`${scene} GIF`, gifFfprobe, {
    width: gifProfile.width,
    height: gifProfile.height,
    fps: gifProfile.fps,
    frames: Math.max(2, Math.round(sceneSpec.durationSeconds * gifProfile.fps)),
    durationSeconds: sceneSpec.durationSeconds,
    codec: 'gif',
  });
  const frameHashes = rendered.map((name) => sha256(join(frameDir, name)));
  const uniqueFrameCount = new Set(frameHashes).size;
  let maxConsecutiveDuplicateFrames = 1;
  let consecutive = 1;
  for (let index = 1; index < frameHashes.length; index += 1) {
    if (frameHashes[index] === frameHashes[index - 1]) consecutive += 1;
    else consecutive = 1;
    maxConsecutiveDuplicateFrames = Math.max(maxConsecutiveDuplicateFrames, consecutive);
  }
  const uniqueFrameRatio = uniqueFrameCount / frameHashes.length;
  if (sceneSpec.motion.expected && uniqueFrameCount < sceneSpec.motion.minUniqueFrames) {
    throw new Error(
      `${scene}: expected at least ${sceneSpec.motion.minUniqueFrames} unique media frames, found ${uniqueFrameCount}`,
    );
  }
  if (sceneSpec.motion.expected && uniqueFrameRatio < sceneSpec.motion.minUniqueFrameRatio) {
    throw new Error(`${scene}: unique frame ratio ${uniqueFrameRatio.toFixed(3)} is below ${sceneSpec.motion.minUniqueFrameRatio}`);
  }
  if (sceneSpec.motion.expected && maxConsecutiveDuplicateFrames > sceneSpec.motion.maxConsecutiveDuplicateFrames) {
    throw new Error(`${scene}: max consecutive duplicate frames ${maxConsecutiveDuplicateFrames} exceeds ${sceneSpec.motion.maxConsecutiveDuplicateFrames}`);
  }

  return {
    scene,
    durationSeconds: sceneSpec.durationSeconds,
    resolution: `${width}x${height}`,
    fps,
    requestedFrames: frameCount,
    capturedFrames: rendered.length,
    uniqueFrameCount,
    uniqueFrameRatio: Number(uniqueFrameRatio.toFixed(4)),
    maxConsecutiveDuplicateFrames,
    durationOnFilmSeconds: Number((frameCount / fps).toFixed(3)),
    sampling: {
      endpointPolicy: plan.sampling.endpointPolicy,
      formula: plan.sampling.endpointPolicy === SAMPLE_ENDPOINT_POLICY
        ? 'index / (frameCount - 1)'
        : 'index / frameCount',
    },
    repetitiveMidFrameIdentical: sha256(middleFrame) === sha256(repeatPath),
    stagedVideo: video,
    stagedGif: gif,
    video: `deliverables/electricity/${scene}/${scene}-timeline.mp4`,
    videoBytes: statSync(video).size,
    videoSha256: sha256(video),
    gif: `deliverables/electricity/${scene}/${scene}-timeline.gif`,
    gifBytes: statSync(gif).size,
    gifSha256: sha256(gif),
    frameSetSha256: createHash('sha256')
      .update(rendered.map((name, index) => `${name}:${frameHashes[index]}`).join('\n'))
      .digest('hex'),
    ffprobe,
    gifFfprobe,
    gifProfile,
  };
}

// The media chain is fail-closed: current keyframes must be approved, then
// current animatics must be approved, before anything is encoded.
try {
  await runGate('keyframes', 'render-keyframes.mjs', scenes);
  await runGate('animatics', 'animatic.mjs', scenes);
} catch (error) {
  mkdirSync(evidenceRoot, { recursive: true });
  writeFileSync(join(evidenceRoot, 'media-export.json'), `${JSON.stringify({
    generatedAt: new Date().toISOString(),
    releaseStatus: 'BLOCKED',
    capture: 'canonical stage-frame (16:9), never whole page',
    error: error instanceof Error ? error.message : String(error),
    gates: ['current keyframes approved', 'current animatics approved'],
    note: 'Media encoding did not start. Existing deliverable files are not a new release.',
  }, null, 2)}\n`);
  mkdirSync(outputRoot, { recursive: true });
  writeFileSync(releaseMarker, `${JSON.stringify({
    status: 'BLOCKED',
    generatedAt: new Date().toISOString(),
    reason: error instanceof Error ? error.message : String(error),
    note: 'Existing media files are candidates only and are not a current release.',
  }, null, 2)}\n`);
  throw error;
}

rmSync(stagingRoot, { recursive: true, force: true });
mkdirSync(stagingRoot, { recursive: true });
const ffmpegVersion = await toolVersion(process.env.FFMPEG_PATH || 'ffmpeg');
const ffprobeVersion = await toolVersion(process.env.FFPROBE_PATH || 'ffprobe');
const server = await startStaticServer();
const browser = await chromium.launch({ headless: true });
const renderer = rendererFingerprint(browser);
const results = [];
try {
  const baseUrl = `http://127.0.0.1:${server.address().port}/`;
  for (const scene of scenes) results.push(await exportScene(browser, baseUrl, scene));
} finally {
  await browser.close();
  server.close();
}

for (const item of results) {
  promoteFile(item.stagedVideo, join(outputRoot, item.scene, `${item.scene}-timeline.mp4`));
  promoteFile(item.stagedGif, join(outputRoot, item.scene, `${item.scene}-timeline.gif`));
  delete item.stagedVideo;
  delete item.stagedGif;
}
rmSync(stagingRoot, { recursive: true, force: true });

mkdirSync(evidenceRoot, { recursive: true });
const report = {
  generatedAt: new Date().toISOString(),
  capture: 'canonical stage-frame (16:9), never whole page',
  releaseStatus: 'gated',
  gates: ['current keyframes approved', 'current animatics approved'],
  profiles: { stage: plan.stage, media: mediaProfile, gif: gifProfile },
  shotPlanSha256: sha256(SHOTS_FILE),
  renderer,
  tools: { ffmpeg: ffmpegVersion, ffprobe: ffprobeVersion },
  gateReceipts: {
    keyframes: {
      path: 'evidence/storyboard/keyframe-gate.json',
      sha256: sha256(join(ROOT, 'evidence', 'storyboard', 'keyframe-gate.json')),
    },
    animatics: {
      path: 'evidence/storyboard/animatic-gate.json',
      sha256: sha256(join(ROOT, 'evidence', 'storyboard', 'animatic-gate.json')),
    },
  },
  fps,
  resolution: `${width}x${height}`,
  scenes: results,
  encoder: {
    media: {
      codec: mediaProfile.codec,
      pixelFormat: mediaProfile.pixelFormat,
      crf: mediaProfile.crf,
      faststart: mediaProfile.faststart,
    },
    gif: {
      fps: gifProfile.fps,
      maxColors: gifProfile.maxColors,
      dither: gifProfile.dither,
      bayerScale: gifProfile.bayerScale,
    },
  },
  runtimeBoundary: 'FFmpeg belongs to the production chain and is not bundled in runtime.',
};
writeFileSync(join(evidenceRoot, 'media-export.json'), `${JSON.stringify(report, null, 2)}\n`);
writeFileSync(releaseMarker, `${JSON.stringify({
  status: 'RELEASED',
  generatedAt: report.generatedAt,
  shotPlanSha256: report.shotPlanSha256,
  gateReceipts: report.gateReceipts,
  scenes: results.map((item) => ({
    scene: item.scene,
    mp4: item.video,
    mp4Sha256: item.videoSha256,
    gif: item.gif,
    gifSha256: item.gifSha256,
  })),
}, null, 2)}\n`);
for (const item of results) {
  console.log(`[EXPORT] ${item.scene}: ${item.capturedFrames} frames @ ${item.fps}fps = ${item.durationOnFilmSeconds}s (${item.resolution})`);
  console.log(`[EXPORT] ${item.video} · ${item.videoSha256}`);
}
console.log('[EXPORT] report: evidence/T07/media-export.json');
