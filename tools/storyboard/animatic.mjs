#!/usr/bin/env node
// Render or verify a low-resolution motion preview for each shot.
//
// Keyframes catch composition defects. Animatics catch timing, jitter, drift,
// camera instability and transitions. `--check` always rebuilds the animatic
// from the current dist so an obsolete approval cannot pass.
import { mkdirSync, readdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  ROOT,
  SHOTS_FILE,
  SAMPLE_ENDPOINT_POLICY,
  acquireProductionLock,
  applySceneParams,
  captureStage,
  loadShotPlan,
  loadStoryboard,
  measurePictureBand,
  openRenderScene,
  resolveAnchors,
  sampleNormalizedProgress,
  setNormalizedProgress,
  sha256,
} from './runtime.mjs';
import { parseArgv } from './lib/cli.mjs';
import { approvalStatus } from './lib/approval-state.mjs';
import { assertMotionExpectations, frameStats } from './lib/frame-stats.mjs';
import { assertPictureBandMotion, identicalRunLengths, pictureBandHashes } from './lib/motion.mjs';
import { run } from './lib/subprocess.mjs';
import { probeVideo } from './lib/subprocess.mjs';
import { assertColourTags, COLOUR_MATRIX, COLOUR_RANGE, colourArgs, deterministicEncodeArgs } from './lib/colour.mjs';
import { withCaptureBrowser } from './lib/capture.mjs';

const { positional, hasFlag, flagValue } = parseArgv(process.argv.slice(2), { flagsWithValue: ['--fps', '--width', '--height'] });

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
  // stdio: 'inherit' streams the sub-gate's live report; its own exit code is
  // the verdict.
  await run(process.execPath, [
    join(ROOT, 'tools', 'storyboard', 'render-keyframes.mjs'),
    ...scenes,
    '--check',
  ], { stdio: 'inherit' });
  keyframeGate = 'passed';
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
  let band;
  try {
    await openRenderScene(page, baseUrl, scene, width, height);
    await applySceneParams(page, scene, sceneSpec.setup);
    band = await measurePictureBand(page);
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
  if (frameFiles.length !== frameCount) {
    throw new Error(`${scene}: expected ${frameCount} animatic frames, found ${frameFiles.length}`);
  }
  const stats = frameStats(frameFiles.map((file) => sha256(file)));
  assertMotionExpectations(`${scene} animatic`, sceneSpec, stats);
  const { uniqueFrameCount, uniqueFrameRatio, maxConsecutiveDuplicateFrames } = stats;

  // The full-frame counters above are kept for continuity with earlier
  // receipts, but they cannot detect a still picture: the caption prints live
  // numbers, so the hash changes anyway. The picture-band pass is the one that
  // can actually fail.
  const bandHashes = await pictureBandHashes(frameDir, { cropHeightPx: band.heightPx, fps });
  const bandStats = {
    uniqueFrameCount: new Set(bandHashes).size,
    ...identicalRunLengths(bandHashes),
  };
  bandStats.uniqueFrameRatio = bandStats.uniqueFrameCount / bandHashes.length;
  assertPictureBandMotion(`${scene} animatic`, sceneSpec.motion, bandStats);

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
    // PNG input is full-range RGB; without this the encoder guesses the YUV
    // matrix from the frame size and the file ships carrying no tags at all
    // (docs/07, ADR-034). The filter and the tags come from one constant.
    '-vf',
    `scale=in_range=full:in_color_matrix=${COLOUR_MATRIX}:out_range=${COLOUR_RANGE}:out_color_matrix=${COLOUR_MATRIX},format=${animaticProfile.pixelFormat}`,
    '-c:v',
    animaticProfile.codec,
    '-pix_fmt',
    animaticProfile.pixelFormat,
    '-crf',
    String(animaticProfile.crf),
    ...colourArgs(),
    // Pinned threading + bitexact, or the approval SHA256 stops being a
    // function of the picture (see deterministicEncodeArgs).
    ...deterministicEncodeArgs(),
    ...(animaticProfile.faststart ? ['-movflags', '+faststart'] : []),
    output,
  ], { timeoutMs: 10 * 60_000 });

  const record = readApprovals().scenes[scene];
  const currentHash = sha256(output);
  // Fail closed if the tags did not land: an untagged file is the defect this
  // commit is fixing, and "unknown" previously read as a value (ADR-034).
  const { stream: probeStream } = await probeVideo(output, {
    entries: 'stream=codec_type,width,height,color_space,color_primaries,color_transfer,color_range',
  });
  const colour = assertColourTags(`${scene} animatic`, probeStream);
  const status = approvalStatus({
    record,
    actualSha256: currentHash,
    recordedBindings: {
      shotPlanSha256: record?.shotPlanSha256,
      storyboardSha256: record?.storyboardSha256,
    },
    currentBindings: { shotPlanSha256, storyboardSha256 },
  });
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
    pictureBand: {
      cropHeightPx: band.heightPx,
      measuredFrom: band.source,
      uniqueFrameCount: bandStats.uniqueFrameCount,
      uniqueFrameRatio: Number(bandStats.uniqueFrameRatio.toFixed(4)),
      identicalRuns: bandStats.identicalRuns,
      identicalFrames: bandStats.identicalFrames,
      longestIdenticalRun: bandStats.longestIdenticalRun,
      firstEqualsLast: bandStats.firstEqualsLast,
    },
    durationSeconds: Number((frameCount / fps).toFixed(3)),
    colour,
    sampling: {
      endpointPolicy: plan.sampling.endpointPolicy,
      formula: plan.sampling.endpointPolicy === SAMPLE_ENDPOINT_POLICY
        ? 'index / (frameCount - 1)'
        : 'index / frameCount',
    },
    // The role must come from the shot plan's `anchors` declaration, not from
    // whether the frame happens to carry an `anchor` block.
    //
    // Those are different questions, and the receipts used to answer them
    // differently: `storyboard:render` read `shots.json.anchors` (and reported
    // rheo-05/06/07 as unanchored) while this file read `frame.anchor` (and
    // reported them, plus rheo-08, as `timeline-anchor`). Two receipts about the
    // same board disagreed on which frames are in the film. A frame can carry an
    // anchor block for a shot the plan does not anchor; that is exactly the
    // review-only case ADR-033 introduced, so the plan is the authority.
    keyframeReferences: (() => {
      const anchoredIds = new Set((sceneSpec.anchors ?? []).map((entry) => entry.frameId));
      const resolvedIds = new Set(resolveAnchors(plan, scene, board).resolved.map((entry) => entry.frameId));
      return board.frames.map((frame) => {
        const declared = anchoredIds.has(frame.id);
        return {
          id: frame.id,
          kind: frame.kind,
          role: declared ? 'timeline-anchor' : 'static-risk-reference',
          // A frame may carry an anchor block without the plan declaring it.
          declaredInShotPlan: declared,
          resolvable: resolvedIds.has(frame.id),
          anchor: frame.anchor ?? null,
          approvedSha256: frame.approvedSha256 ?? null,
        };
      });
    })(),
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

const { results, renderer } = await withCaptureBrowser(async ({ browser, baseUrl, renderer }) => {
  const out = [];
  for (const scene of scenes) out.push(await renderAnimatic(browser, baseUrl, scene));
  return { results: out, renderer };
});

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
