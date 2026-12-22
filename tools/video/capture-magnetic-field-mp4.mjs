#!/usr/bin/env node
/**
 * Deterministic Playwright + FFmpeg HD/2K/4K exporter for the Magnetic Field 3D lesson.
 * Uses open-source FFmpeg encoders (`libx264` default, optional `libx265` / `libsvtav1`).
 * Tuned for classroom viewing distance (3–8m): dark-gradient protection (`aq-mode=3`),
 * `-preset slow` + `-crf 21` (small file size, crisp thin field lines), BT.709 yuv420p +faststart.
 *
 * Usage:
 *   node tools/video/capture-magnetic-field-mp4.mjs --scene bar --res 1080p --codec h264
 *   node tools/video/capture-magnetic-field-mp4.mjs --scene horseshoe --res 2k --codec hevc
 *   node tools/video/capture-magnetic-field-mp4.mjs --scene earth --res 4k --codec av1
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { chromium } from '@playwright/test';

const argv = process.argv.slice(2);
const readArg = (flag, fallback) => {
  const idx = argv.indexOf(flag);
  return idx >= 0 && argv[idx + 1] ? argv[idx + 1] : fallback;
};

const RES_PRESETS = {
  '1080p': { width: 1920, height: 1080, level: '4.1', h264Crf: 21, hevcCrf: 24, av1Crf: 30 },
  '2k': { width: 2560, height: 1440, level: '5.1', h264Crf: 21, hevcCrf: 24, av1Crf: 30 },
  '4k': { width: 3840, height: 2160, level: '5.1', h264Crf: 22, hevcCrf: 25, av1Crf: 31 },
};

const scene = readArg('--scene', 'bar');
const resKey = readArg('--res', '1080p').toLowerCase();
const codec = readArg('--codec', 'h264').toLowerCase();
const resPreset = RES_PRESETS[resKey] ?? RES_PRESETS['1080p'];
const fps = Number(readArg('--fps', '30'));
const seconds = Number(readArg('--seconds', '16'));
const defaultCrf = codec === 'av1' ? resPreset.av1Crf : codec === 'hevc' ? resPreset.hevcCrf : resPreset.h264Crf;
const crf = Number(readArg('--crf', String(defaultCrf)));
const preset = readArg('--preset', codec === 'av1' ? '5' : 'slow');
const outPath = resolve(readArg('--out', `_external/videos/magnetic-field-${scene}-${resKey}-${codec}.mp4`));
const htmlPath = resolve('deliverables/PhysicsVizLab合集/电学/磁场与磁感线.html');

if (!existsSync(htmlPath)) {
  console.error(`[capture-magnetic-field-mp4] Missing ${htmlPath}. Run \`corepack pnpm build:deliverables\` first.`);
  process.exit(1);
}

mkdirSync(dirname(outPath), { recursive: true });

const totalFrames = Math.max(1, Math.round(fps * seconds));
const fileUrl = `file:///${htmlPath.replace(/\\/g, '/')}?scene=${encodeURIComponent(scene)}#embed=1`;

const browser = await chromium.launch({
  headless: true,
  args: ['--use-gl=angle', '--enable-webgl', '--ignore-gpu-blocklist'],
});

const codecArgs =
  codec === 'hevc'
    ? [
      '-c:v', 'libx265',
      '-tag:v', 'hvc1',
      '-preset', preset,
      '-crf', String(crf),
      '-x265-params', 'aq-mode=3:deblock=-1,-1',
    ]
    : codec === 'av1'
      ? [
        '-c:v', 'libsvtav1',
        '-preset', preset,
        '-crf', String(crf),
        '-svtav1-params', 'tune=0:enable-overlays=1',
      ]
      : [
        '-c:v', 'libx264',
        '-profile:v', 'high',
        '-level', resPreset.level,
        '-preset', preset,
        '-crf', String(crf),
        '-aq-mode', '3',
        '-aq-strength', '0.85',
        '-deblock', '-1,-1',
      ];

const ffArgs = [
  '-y',
  '-f', 'image2pipe',
  '-vcodec', 'png',
  '-framerate', String(fps),
  '-i', 'pipe:0',
  '-vf', 'scale=out_color_matrix=bt709:out_range=tv,format=yuv420p',
  ...codecArgs,
  '-pix_fmt', 'yuv420p',
  '-colorspace', 'bt709',
  '-color_primaries', 'bt709',
  '-color_trc', 'bt709',
  '-color_range', 'tv',
  '-movflags', '+faststart',
  outPath,
];

const ff = spawn('ffmpeg', ffArgs, { stdio: ['pipe', 'ignore', 'pipe'] });
let stderr = '';
ff.stderr.on('data', (d) => { stderr += d.toString(); });

try {
  const ctx = await browser.newContext({
    viewport: { width: resPreset.width, height: resPreset.height },
    deviceScaleFactor: 1,
  });
  const page = await ctx.newPage();
  await page.goto(fileUrl, { waitUntil: 'load' });
  await page.locator('canvas').first().waitFor({ state: 'visible', timeout: 25_000 });
  await page.waitForTimeout(1200);

  // Hide bottom control bar for clean PPT video capture
  await page.addStyleTag({ content: '.lesson-control-bar, .standalone-bar { display: none !important; }' });
  await page.waitForTimeout(300);

  const hasOrbitHook = await page.evaluate(() => typeof window.__PVL_SET_ORBIT_ANGLE__ === 'function');
  if (!hasOrbitHook) {
    throw new Error('Missing __PVL_SET_ORBIT_ANGLE__ hook. Run `corepack pnpm build:deliverables` first.');
  }

  console.log(`[capture-magnetic-field-mp4] Capturing exact 360° (${totalFrames} frames, ${seconds}s @ ${fps}fps, ${resKey} ${codec}) for scene=${scene}...`);

  for (let f = 0; f < totalFrames; f += 1) {
    // Exact uniform 1-revolution orbit (0 -> 360°), zero TrackballControls inertia drift
    const progress = f / totalFrames;
    await page.evaluate((p) => {
      window.__PVL_SET_ORBIT_ANGLE__?.(p);
    }, progress);

    const png = await page.screenshot({ type: 'png' });
    if (!ff.stdin.write(png)) {
      await new Promise((r) => ff.stdin.once('drain', r));
    }
  }

  ff.stdin.end();
  await new Promise((resolveDone, rejectDone) => {
    ff.on('close', (code) => {
      if (code === 0) resolveDone();
      else rejectDone(new Error(`ffmpeg exited ${code}:\n${stderr.slice(-600)}`));
    });
  });

  console.log(`[capture-magnetic-field-mp4] DONE -> ${outPath}`);
  await ctx.close();
} finally {
  await browser.close();
}
