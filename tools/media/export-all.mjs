#!/usr/bin/env node
// Export delivered media from the 16:9 stage.
//
// The command is deliberately fail-closed:
//   current keyframes render -> every frame approved -> current animatics render
//   -> every animatic approved -> encoded media.
//
// A previous approval is never accepted without rebuilding the current frames.
// Every failure after the gates — encode, probe, promote — also writes the
// BLOCKED release marker: a crashed export must never leave a stale
// "RELEASED" marker or an unexplained silence behind.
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
import {
  ROOT,
  SAMPLE_ENDPOINT_POLICY,
  acquireProductionLock,
  SHOTS_FILE,
  applySceneParams,
  captureStage,
  loadShotPlan,
  measurePictureBand,
  openRenderScene,
  sampleNormalizedProgress,
  setNormalizedProgress,
  sha256,
} from '../storyboard/runtime.mjs';
import { parseArgv } from '../storyboard/lib/cli.mjs';
import { assertColourTags, COLOUR_MATRIX, COLOUR_RANGE, colourArgs, deterministicEncodeArgs } from '../storyboard/lib/colour.mjs';
import { assertMotionExpectations, frameStats } from '../storyboard/lib/frame-stats.mjs';
import { assertPictureBandMotion, identicalRunLengths, pictureBandHashes } from '../storyboard/lib/motion.mjs';
import { probeVideo, run } from '../storyboard/lib/subprocess.mjs';
import { withCaptureBrowser } from '../storyboard/lib/capture.mjs';

const { positional, flagValue } = parseArgv(process.argv.slice(2), { flagsWithValue: ['--fps', '--width', '--height'] });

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

async function toolVersion(command) {
  const result = await run(command, ['-version'], { timeoutMs: 60_000 });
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

function assertMediaProbe(label, { stream, format }, expected) {
  const checks = [
    [stream.width, expected.width, 'width'],
    [stream.height, expected.height, 'height'],
  ];
  for (const [actual, wanted, name] of checks) {
    if (Number(actual) !== Number(wanted)) throw new Error(`${label}: ${name}=${actual}, expected ${wanted}`);
  }
  // Which rate to trust depends on the container.
  //
  // MP4 carries an exact `avg_frame_rate` and that is the honest number to check.
  // GIF does not: it stores per-frame delays in centiseconds, so a 12 fps file is
  // written as 8 cs per frame and ffprobe reports `avg_frame_rate = 25/2` (12.5)
  // while `r_frame_rate` remains the intended `12/1`. Measured 2026-11-08 on this
  // repository's own gif profile: 60 frames, 5.000 s, `r_frame_rate=12/1`,
  // `avg_frame_rate=25/2`.
  //
  // Asserting `avg_frame_rate === 12` therefore made the GIF branch **structurally
  // unable to pass**, so `export:media` could never produce a RELEASED marker no
  // matter how many approvals existed. The frame count and duration checks below
  // are the ones that actually bound GIF timing; this one only needs to confirm
  // the declared rate reached the file.
  const fpsField = expected.fpsField ?? 'avg_frame_rate';
  const actualFps = rateNumber(stream[fpsField] || stream.r_frame_rate);
  if (!Number.isFinite(actualFps) || Math.abs(actualFps - expected.fps) > 0.01) {
    throw new Error(`${label}: ${fpsField}=${stream[fpsField]}, expected ${expected.fps}`);
  }
  const frameCount = Number(stream.nb_read_frames ?? stream.nb_frames);
  if (!Number.isFinite(frameCount) || frameCount !== expected.frames) {
    throw new Error(`${label}: frames=${frameCount}, expected ${expected.frames}`);
  }
  const duration = Number(format?.duration);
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
  // stdio: 'inherit' streams the sub-gate's live report; its exit code is the verdict.
  try {
    await run(process.execPath, [join(ROOT, 'tools', 'storyboard', script), ...targetScenes, '--check'], {
      cwd: ROOT,
      stdio: 'inherit',
      timeoutMs: 30 * 60_000,
    });
  } catch (error) {
    throw new Error(`${label} gate failed: ${error instanceof Error ? error.message : String(error)}`, { cause: error });
  }
}

function writeBlockedReport(error) {
  const message = error instanceof Error ? error.message : String(error);
  mkdirSync(evidenceRoot, { recursive: true });
  writeFileSync(join(evidenceRoot, 'media-export.json'), `${JSON.stringify({
    generatedAt: new Date().toISOString(),
    releaseStatus: 'BLOCKED',
    capture: 'canonical stage-frame (16:9), never whole page',
    error: message,
    gates: ['current keyframes approved', 'current animatics approved'],
    note: 'Media encoding did not complete. Existing deliverable files are not a new release.',
  }, null, 2)}\n`);
  mkdirSync(outputRoot, { recursive: true });
  writeFileSync(releaseMarker, `${JSON.stringify({
    status: 'BLOCKED',
    generatedAt: new Date().toISOString(),
    reason: message,
    note: 'Existing media files are candidates only and are not a current release.',
  }, null, 2)}\n`);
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
  let band;
  try {
    await openRenderScene(page, baseUrl, scene, width, height);
    await applySceneParams(page, scene, sceneSpec.setup);
    band = await measurePictureBand(page);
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
    // Same conversion+tag contract as the animatics (docs/07, ADR-034): one
    // matrix for every encoded file, so the review copy and the delivered copy
    // of a scene cannot disagree about colour.
    '-vf',
    `scale=in_range=full:in_color_matrix=${COLOUR_MATRIX}:out_range=${COLOUR_RANGE}:out_color_matrix=${COLOUR_MATRIX},format=${mediaProfile.pixelFormat}`,
    '-c:v', mediaProfile.codec,
    '-pix_fmt', mediaProfile.pixelFormat,
    '-crf', String(mediaProfile.crf),
    ...colourArgs(),
    // Pinned threading + bitexact, or the approval SHA256 stops being a
    // function of the picture (see deterministicEncodeArgs).
    ...deterministicEncodeArgs(),
    ...(mediaProfile.faststart ? ['-movflags', '+faststart'] : []),
    video,
  ], { timeoutMs: 10 * 60_000 });
  await run(process.env.FFMPEG_PATH || 'ffmpeg', [
    '-hide_banner', '-loglevel', 'error', '-y',
    '-framerate', String(fps),
    '-i', join(frameDir, 'frame_%04d.png'),
    '-vf', `fps=${gifProfile.fps},scale=${gifProfile.width}:${gifProfile.height}:flags=lanczos,split[a][b];[a]palettegen=max_colors=${gifProfile.maxColors}[p];[b][p]paletteuse=dither=${gifProfile.dither}:bayer_scale=${gifProfile.bayerScale}`,
    '-loop', '0',
    // The GIF is a review copy, not part of the approval SHA chain — but the
    // same byte-for-byte reproducibility claim applies (docs/05 G7), so pin
    // threading and metadata exactly like the MP4.
    ...deterministicEncodeArgs(),
    gif,
  ], { timeoutMs: 10 * 60_000 });

  const mp4Probe = await probeVideo(video, {
    entries: 'format=duration:stream=codec_type,width,height,r_frame_rate,avg_frame_rate,codec_name,pix_fmt,nb_frames,nb_read_frames,color_space,color_primaries,color_transfer,color_range',
    countFrames: true,
    timeoutMs: 2 * 60_000,
  });
  const colour = assertColourTags(`${scene} MP4`, mp4Probe.stream);
  const gifProbeData = await probeVideo(gif, {
    entries: 'format=duration:stream=codec_type,width,height,r_frame_rate,avg_frame_rate,codec_name,pix_fmt,nb_frames,nb_read_frames',
    countFrames: true,
    timeoutMs: 2 * 60_000,
  });
  assertMediaProbe(`${scene} MP4`, mp4Probe, {
    width,
    height,
    fps,
    frames: frameCount,
    durationSeconds: sceneSpec.durationSeconds,
    codec: ffprobeCodecName(mediaProfile.codec),
    pixFmt: mediaProfile.pixelFormat,
  });
  assertMediaProbe(`${scene} GIF`, gifProbeData, {
    width: gifProfile.width,
    height: gifProfile.height,
    fps: gifProfile.fps,
    // See `assertMediaProbe`: GIF stores centisecond frame delays, so only
    // `r_frame_rate` reflects the declared rate.
    fpsField: 'r_frame_rate',
    frames: Math.max(2, Math.round(sceneSpec.durationSeconds * gifProfile.fps)),
    durationSeconds: sceneSpec.durationSeconds,
    codec: 'gif',
  });
  // Seeking to the same instant twice must produce the same pixels. This is the
  // in-pipeline determinism check: if the capture path is time-dependent (a
  // stray rAF, an animation that never settles, a font that loads late), the
  // repeat differs from the frame it repeats.
  //
  // It used to be *recorded* and never asserted, so the receipt said
  // `repetitiveMidFrameIdentical: true` on good runs and would have said
  // `false` on a broken one without failing anything.
  const repetitiveMidFrameIdentical = sha256(middleFrame) === sha256(repeatPath);
  if (!repetitiveMidFrameIdentical) {
    throw new Error(
      `${scene}: re-seeking to the same instant produced different pixels (`
      + `${sha256(middleFrame).slice(0, 12)}… vs ${sha256(repeatPath).slice(0, 12)}…). `
      + 'The capture path is not a pure function of the teaching instant.',
    );
  }
  const frameHashes = rendered.map((name) => sha256(join(frameDir, name)));
  const stats = frameStats(frameHashes);
  assertMotionExpectations(`${scene} media`, sceneSpec, stats);
  const { uniqueFrameCount, uniqueFrameRatio, maxConsecutiveDuplicateFrames } = stats;

  // Same picture-band pass as the animatic gate: the caption strip changes on
  // every frame, so the full-frame counters above cannot prove the picture moved
  // (docs/05 G5, ADR-034).
  const bandHashes = await pictureBandHashes(frameDir, { cropHeightPx: band.heightPx, fps });
  const bandStats = {
    uniqueFrameCount: new Set(bandHashes).size,
    ...identicalRunLengths(bandHashes),
  };
  bandStats.uniqueFrameRatio = bandStats.uniqueFrameCount / bandHashes.length;
  assertPictureBandMotion(`${scene} media`, sceneSpec.motion, bandStats);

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
    durationOnFilmSeconds: Number((frameCount / fps).toFixed(3)),
    sampling: {
      endpointPolicy: plan.sampling.endpointPolicy,
      formula: plan.sampling.endpointPolicy === SAMPLE_ENDPOINT_POLICY
        ? 'index / (frameCount - 1)'
        : 'index / frameCount',
    },
    repetitiveMidFrameIdentical,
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
    ffprobe: mp4Probe.format ? { streams: [mp4Probe.stream], format: mp4Probe.format } : { streams: [mp4Probe.stream] },
  colour,
    gifFfprobe: { streams: [gifProbeData.stream], ...(gifProbeData.format ? { format: gifProbeData.format } : {}) },
    gifProfile,
  };
}

// The media chain is fail-closed: current keyframes must be approved, then
// current animatics must be approved, before anything is encoded.
try {
  await runGate('keyframes', 'render-keyframes.mjs', scenes);
  await runGate('animatics', 'animatic.mjs', scenes);
} catch (error) {
  writeBlockedReport(error);
  throw error;
}

try {
  rmSync(stagingRoot, { recursive: true, force: true });
  mkdirSync(stagingRoot, { recursive: true });
  const ffmpegVersion = await toolVersion(process.env.FFMPEG_PATH || 'ffmpeg');
  const ffprobeVersion = await toolVersion(process.env.FFPROBE_PATH || 'ffprobe');
  const { results, renderer } = await withCaptureBrowser(async ({ browser, baseUrl, renderer }) => {
    const out = [];
    for (const scene of scenes) out.push(await exportScene(browser, baseUrl, scene));
    return { results: out, renderer };
  });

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
} catch (error) {
  // A crash after the gates must not leave a stale RELEASED marker or an
  // unexplained silence: record the BLOCKED verdict, then rethrow.
  writeBlockedReport(error);
  throw error;
}
