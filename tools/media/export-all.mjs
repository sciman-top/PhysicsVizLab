#!/usr/bin/env node
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream, existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const ROOT = resolve(fileURLToPath(new URL('../..', import.meta.url)));
const DIST = join(ROOT, 'dist');
const WORK_ROOT = join(ROOT, '.tools', 'media');
const OUT_ROOT = join(ROOT, 'deliverables', 'electricity');
const EVIDENCE = join(ROOT, 'evidence', 'T07');
const FPS = 30;
const FRAME_COUNT = 60;

if (!existsSync(join(DIST, 'index.html'))) {
  console.error('dist/index.html is missing; run pnpm build first.');
  process.exit(1);
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.glb': 'model/gltf-binary',
  '.json': 'application/json',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
};

function startStaticServer() {
  const server = http.createServer((request, response) => {
    const urlPath = decodeURIComponent(new URL(request.url, 'http://local').pathname);
    let filePath = join(DIST, urlPath === '/' ? 'index.html' : urlPath.slice(1));
    if (!existsSync(filePath) || statSync(filePath).isDirectory()) filePath = join(DIST, 'index.html');
    response.writeHead(200, { 'Content-Type': MIME[extname(filePath)] ?? 'application/octet-stream' });
    createReadStream(filePath).pipe(response);
  });
  return new Promise((resolveServer, reject) => {
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => resolveServer(server));
  });
}

function run(command, args, options = {}) {
  return new Promise((resolveRun, reject) => {
    const child = spawn(command, args, { stdio: options.stdio ?? ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    if (child.stdout) child.stdout.on('data', (chunk) => { stdout += chunk; });
    if (child.stderr) child.stderr.on('data', (chunk) => { stderr += chunk; });
    child.on('error', reject);
    child.on('exit', (code) => {
      if (code === 0) resolveRun({ stdout, stderr });
      else reject(new Error(`${command} exited ${code}: ${stderr || stdout}`));
    });
  });
}

function sha256(filePath) {
  return createHash('sha256').update(readFileSync(filePath)).digest('hex');
}

async function waitForStableFrame(page) {
  await page.evaluate(() => new Promise((resolveFrame) => requestAnimationFrame(() => requestAnimationFrame(resolveFrame))));
}

async function selectScene(page, scene) {
  if (scene === 'rheostat') {
    await page.getByTestId('webgl-panel').waitFor();
    await page.waitForFunction(() => document.querySelector('[data-testid="webgl-panel"]')?.getAttribute('data-render-evidence') === 'drawn');
    await page.getByLabel('路径追踪进度').fill('0.5');
  } else if (scene === 'joule') {
    await page.getByRole('button', { name: '焦耳热' }).click();
    await page.getByRole('heading', { name: '电流热效应：时间如何影响热量？' }).waitFor();
  } else {
    await page.getByRole('button', { name: '直流电动机' }).click();
    await page.getByRole('heading', { name: '直流电动机：电流在磁场中受到力' }).waitFor();
  }
}

async function setProgress(page, scene, value) {
  if (scene === 'rheostat') await page.getByLabel('路径追踪进度').fill(String(Number(value.toFixed(3))));
  else if (scene === 'joule') await page.getByRole('slider', { name: '教学时间' }).fill(String(Number((value * 12).toFixed(1))));
  else await page.getByRole('slider', { name: '电动机教学时间' }).fill(String(Number((value * 12).toFixed(2))));
}

async function exportScene(browser, baseUrl, scene) {
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
  await page.goto(baseUrl, { waitUntil: 'networkidle' });
  await selectScene(page, scene);
  const sceneRoot = join(WORK_ROOT, scene);
  const frames = join(sceneRoot, 'frames');
  const output = join(OUT_ROOT, scene);
  mkdirSync(frames, { recursive: true });
  mkdirSync(output, { recursive: true });
  for (let index = 0; index < FRAME_COUNT; index += 1) {
    await setProgress(page, scene, index / (FRAME_COUNT - 1));
    await waitForStableFrame(page);
    await page.screenshot({ path: join(frames, `frame_${String(index).padStart(4, '0')}.png`) });
  }

  const repeatA = join(sceneRoot, 'repeat-frame-a.png');
  const repeatB = join(sceneRoot, 'repeat-frame-b.png');
  await setProgress(page, scene, 0.5);
  await waitForStableFrame(page);
  await page.screenshot({ path: repeatA });
  await setProgress(page, scene, 0.9);
  await setProgress(page, scene, 0.5);
  await waitForStableFrame(page);
  await page.screenshot({ path: repeatB });
  await page.close();

  const video = join(output, `${scene}-timeline.mp4`);
  const gif = join(output, `${scene}-timeline.gif`);
  const ffmpeg = process.env.FFMPEG_PATH || 'ffmpeg';
  await run(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-y', '-framerate', String(FPS), '-i', join(frames, 'frame_%04d.png'), '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '18', '-movflags', '+faststart', video]);
  await run(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-y', '-framerate', String(FPS), '-i', join(frames, 'frame_%04d.png'), '-vf', 'fps=15,scale=960:-1:flags=lanczos', '-loop', '0', gif]);
  const probe = await run(process.env.FFPROBE_PATH || 'ffprobe', ['-v', 'error', '-show_entries', 'format=duration:stream=width,height,r_frame_rate,codec_name,pix_fmt', '-of', 'json', video]);
  const frameFiles = readdirSync(frames).filter((name) => name.endsWith('.png')).sort();
  const frameSetSha256 = createHash('sha256').update(frameFiles.map((name) => `${name}:${sha256(join(frames, name))}`).join('\n')).digest('hex');
  return {
    scene,
    resolution: '1920x1080 capture viewport',
    fps: FPS,
    requestedFrames: FRAME_COUNT,
    capturedFrames: frameFiles.length,
    durationSeconds: FRAME_COUNT / FPS,
    repetitiveMidFrameIdentical: sha256(repeatA) === sha256(repeatB),
    video: `deliverables/electricity/${scene}/${scene}-timeline.mp4`,
    videoBytes: statSync(video).size,
    videoSha256: sha256(video),
    gif: `deliverables/electricity/${scene}/${scene}-timeline.gif`,
    gifBytes: statSync(gif).size,
    gifSha256: sha256(gif),
    frameSetSha256,
    ffprobe: JSON.parse(probe.stdout),
  };
}

const server = await startStaticServer();
const baseUrl = `http://127.0.0.1:${server.address().port}/`;
const browser = await chromium.launch({ channel: 'msedge', headless: true });
const results = [];
try {
  for (const scene of ['rheostat', 'joule', 'dc-motor']) results.push(await exportScene(browser, baseUrl, scene));
} finally {
  await browser.close();
  server.close();
}

mkdirSync(EVIDENCE, { recursive: true });
const report = {
  generatedAt: new Date().toISOString(),
  mode: 'deterministic-frame-export',
  scenes: results,
  encoder: 'ffmpeg/libx264; GIF palette-free baseline',
  runtimeBoundary: 'FFmpeg is a制作链 tool and is not bundled in the classroom player.',
};
writeFileSync(join(EVIDENCE, 'media-export.json'), JSON.stringify(report, null, 2) + '\n');
writeFileSync(join(EVIDENCE, 'frame-hashes.json'), JSON.stringify(results.map(({ scene, frameSetSha256, repetitiveMidFrameIdentical }) => ({ scene, frameSetSha256, repetitiveMidFrameIdentical })), null, 2) + '\n');
console.log(JSON.stringify(report, null, 2));
if (results.some((result) => result.capturedFrames !== FRAME_COUNT || !result.repetitiveMidFrameIdentical)) process.exit(2);
