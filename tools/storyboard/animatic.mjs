#!/usr/bin/env node
// Render or verify a low-resolution motion preview for each shot.
//
// Keyframes catch composition defects. Animatics catch timing, jitter, drift,
// camera instability and transitions. `--check` always rebuilds the animatic
// from the current dist so an obsolete approval cannot pass.
import { spawn } from 'node:child_process';
import { mkdirSync, readdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from '@playwright/test';
import {
  ROOT,
  SHOTS_FILE,
  SAMPLE_ENDPOINT_POLICY,
  acquireProductionLock,
  applySceneParams,
  captureStage,
  loadShotPlan,
  loadStoryboard,
  openRenderScene,
  rendererFingerprint,
  sampleNormalizedProgress,
  setNormalizedProgress,
  sha256,
  startStaticServer,
} from './runtime.mjs';

const argv = process.argv.slice(2);
const flagValue = (name, fallback) => {
  const index = argv.indexOf(name);
  return index >= 0 && argv[index + 1] ? argv[index + 1] : fallback;
};
const hasFlag = (name) => argv.includes(name);
const FLAGS_WITH_VALUE = new Set(['--fps', '--width', '--height']);
const positional = argv.filter((value, index) => {
  if (value.startsWith('--')) return false;
  return !FLAGS_WITH_VALUE.has(argv[index - 1]);
});

const plan = loadShotPlan();
const checkOnly = hasFlag('--check');
const animaticProfile = plan.profiles.animatic;
const fps = Number(flagValue('--fps', String(animaticProfile.fps)));
const width = Number(flagValue('--width', String(animaticProfile.width)));
const height = Number(flagValue('--height', String(animaticProfile.height)));
const scenes = positional.length > 0 ? positional : Object.keys(plan.scenes);
const approvalsFile = join(ROOT, 'storyboard', 'animatics.json');
const outputRoot = join(ROOT, 'storyboard', 'animatics');
const workRoot = join(ROOT, '.tools', 'animatics');
const evidenceRoot = join(ROOT, 'evidence', 'storyboard');
acquireProductionLock('storyboard-animatic');

if (!Number.isFinite(fps) || fps <= 0) throw new Error(`Invalid --fps: ${fps}`);
if (Math.abs(width / height - 16 / 9) > 0.02) throw new Error(`${width}×${height} is not 16:9`);
if (width !== animaticProfile.width || height !== animaticProfile.height || fps !== animaticProfile.fps) {
  throw new Error(
    `Animatic render is locked to storyboard profiles.animatic ${animaticProfile.width}×${animaticProfile.height}@${animaticProfile.fps}fps`,
  );
}
for (const scene of scenes) {
  if (!plan.scenes[scene]) throw new Error(`Unknown scene "${scene}"`);
}

let keyframeGate = 'not-run';
if (checkOnly) {
  const gate = await run(process.execPath, [
    join(ROOT, 'tools', 'storyboard', 'render-keyframes.mjs'),
    ...scenes,
    '--check',
  ]);
  keyframeGate = 'passed';
  if (gate.stderr) process.stderr.write(gate.stderr);
}

function run(command, args) {
  return new Promise((resolveRun, reject) => {
    const child = spawn(command, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => { stdout += chunk; });
    child.stderr.on('data', (chunk) => { stderr += chunk; });
    child.on('error', reject);
    child.on('exit', (code) => {
      if (code === 0) resolveRun({ stdout, stderr });
      else reject(new Error(`${command} exited ${code}: ${stderr || stdout}`));
    });
  });
}

function readApprovals() {
  return JSON.parse(readFileSync(approvalsFile, 'utf8'));
}

async function renderAnimatic(browser, baseUrl, scene) {
  const sceneSpec = plan.scenes[scene];
  const { board, file } = loadStoryboard(plan, scene);
  const shotPlanSha256 = sha256(SHOTS_FILE);
  const storyboardSha256 = sha256(file);
  const frameCount = Math.max(2, Math.round(sceneSpec.durationSeconds * fps));
  const frameDir = join(workRoot, scene, 'frames');
  mkdirSync(frameDir, { recursive: true });
  for (const name of readdirSync(frameDir)) {
    if (name.endsWith('.png')) unlinkSync(join(frameDir, name));
  }

  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 });
  try {
    await openRenderScene(page, baseUrl, scene, width, height);
    await applySceneParams(page, scene, sceneSpec.setup);
    for (let index = 0; index < frameCount; index += 1) {
      const progress = sampleNormalizedProgress(index, frameCount, plan.sampling.endpointPolicy);
      await setNormalizedProgress(page, scene, progress, sceneSpec.durationSeconds, sceneSpec.shots);
      await captureStage(page, join(frameDir, `frame_${String(index).padStart(4, '0')}.png`), width, height);
    }
  } finally {
    await page.close();
  }

  const frameFiles = readdirSync(frameDir)
    .filter((name) => name.endsWith('.png'))
    .sort()
    .map((name) => join(frameDir, name));
  const uniqueFrameCount = new Set(frameFiles.map((file) => sha256(file))).size;
  const frameHashes = frameFiles.map((file) => sha256(file));
  let maxConsecutiveDuplicateFrames = 1;
  let consecutive = 1;
  for (let index = 1; index < frameHashes.length; index += 1) {
    if (frameHashes[index] === frameHashes[index - 1]) consecutive += 1;
    else consecutive = 1;
    maxConsecutiveDuplicateFrames = Math.max(maxConsecutiveDuplicateFrames, consecutive);
  }
  const uniqueFrameRatio = uniqueFrameCount / frameFiles.length;
  if (sceneSpec.motion.expected && uniqueFrameCount < sceneSpec.motion.minUniqueFrames) {
    throw new Error(
      `${scene}: expected at least ${sceneSpec.motion.minUniqueFrames} unique animatic frames, found ${uniqueFrameCount}`,
    );
  }
  if (sceneSpec.motion.expected && uniqueFrameRatio < sceneSpec.motion.minUniqueFrameRatio) {
    throw new Error(`${scene}: unique frame ratio ${uniqueFrameRatio.toFixed(3)} is below ${sceneSpec.motion.minUniqueFrameRatio}`);
  }
  if (sceneSpec.motion.expected && maxConsecutiveDuplicateFrames > sceneSpec.motion.maxConsecutiveDuplicateFrames) {
    throw new Error(`${scene}: max consecutive duplicate frames ${maxConsecutiveDuplicateFrames} exceeds ${sceneSpec.motion.maxConsecutiveDuplicateFrames}`);
  }

  mkdirSync(outputRoot, { recursive: true });
  const output = join(outputRoot, `${scene}-animatic.mp4`);
  await run(process.env.FFMPEG_PATH || 'ffmpeg', [
    '-hide_banner',
    '-loglevel',
    'error',
    '-y',
    '-framerate',
    String(fps),
    '-i',
    join(frameDir, 'frame_%04d.png'),
    '-c:v',
    animaticProfile.codec,
    '-pix_fmt',
    animaticProfile.pixelFormat,
    '-crf',
    String(animaticProfile.crf),
    ...(animaticProfile.faststart ? ['-movflags', '+faststart'] : []),
    output,
  ]);

  const approvals = readApprovals();
  const record = approvals.scenes[scene];
  const currentHash = sha256(output);
  const status = record?.rejected
    ? 'rejected'
    : record?.approved
      ? record.approvedSha256 === currentHash
        && record.shotPlanSha256 === shotPlanSha256
        && record.storyboardSha256 === storyboardSha256
        ? 'approved' : 'stale-approval'
      : 'pending';
  return {
    scene,
    output: output.slice(ROOT.length + 1).replaceAll('\\', '/'),
    width,
    height,
    fps,
    frameCount,
    uniqueFrameCount,
    uniqueFrameRatio: Number(uniqueFrameRatio.toFixed(4)),
    maxConsecutiveDuplicateFrames,
    durationSeconds: Number((frameCount / fps).toFixed(3)),
    sampling: {
      endpointPolicy: plan.sampling.endpointPolicy,
      formula: plan.sampling.endpointPolicy === SAMPLE_ENDPOINT_POLICY
        ? 'index / (frameCount - 1)'
        : 'index / frameCount',
    },
    keyframeReferences: board.frames.map((frame) => ({
      id: frame.id,
      kind: frame.kind,
      role: frame.anchor ? 'timeline-anchor' : 'static-risk-reference',
      anchor: frame.anchor ?? null,
      approvedSha256: frame.approvedSha256 ?? null,
    })),
    shotPlanSha256,
    storyboardSha256,
    sceneManifestSha256: sha256(join(ROOT, 'scenes', 'electricity', scene, 'scene.json')),
    sha256: currentHash,
    approvedSha256: record?.approvedSha256 ?? null,
    status,
    approvedBy: record?.approved?.by ?? null,
    approvedAt: record?.approved?.at ?? null,
    rejectedReason: record?.rejected?.reason ?? null,
  };
}

const server = await startStaticServer();
const browser = await chromium.launch({ headless: true });
const renderer = rendererFingerprint(browser);
const results = [];
try {
  const baseUrl = `http://127.0.0.1:${server.address().port}/`;
  for (const scene of scenes) results.push(await renderAnimatic(browser, baseUrl, scene));
} finally {
  await browser.close();
  server.close();
}

mkdirSync(evidenceRoot, { recursive: true });
const reportPath = join(evidenceRoot, checkOnly ? 'animatic-gate.json' : 'animatic-render.json');
writeFileSync(reportPath, `${JSON.stringify({
  generatedAt: new Date().toISOString(),
  mode: checkOnly ? 'current-render-check' : 'current-render',
  keyframeGate,
  shotPlanSha256: sha256(SHOTS_FILE),
  renderer,
  profile: { ...animaticProfile, width, height, fps },
  results,
}, null, 2)}\n`);

const blocking = results.filter((item) => item.status !== 'approved');
for (const item of results) {
  console.log(`[ANIMATIC] ${item.scene}: ${item.frameCount} frames @ ${item.fps}fps = ${item.durationSeconds}s · ${item.status}`);
  console.log(`[ANIMATIC] ${item.output}`);
}
console.log(`[ANIMATIC] report: ${reportPath.slice(ROOT.length + 1)}`);
if (checkOnly && blocking.length > 0) {
  console.error(`[ANIMATIC] ${blocking.length} animatic(s) are not approved. Final media is blocked.`);
  process.exit(1);
}
