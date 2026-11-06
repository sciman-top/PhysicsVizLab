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
const WORK = join(ROOT, '.tools', 'media', 'rheostat');
const FRAMES = join(WORK, 'frames');
const DELIVERABLE_DIR = join(ROOT, 'deliverables', 'electricity', 'rheostat');
const VIDEO = join(DELIVERABLE_DIR, 'rheostat-path.mp4');
const GIF = join(DELIVERABLE_DIR, 'rheostat-path.gif');
const FPS = 30;
const FRAME_COUNT = 60;

if (!existsSync(join(DIST, 'index.html'))) {
  console.error('dist/index.html is missing; run pnpm build first.');
  process.exit(1);
}
mkdirSync(FRAMES, { recursive: true });
mkdirSync(DELIVERABLE_DIR, { recursive: true });

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.glb': 'model/gltf-binary',
  '.json': 'application/json',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
};
const server = http.createServer((request, response) => {
  const urlPath = decodeURIComponent(new URL(request.url, 'http://local').pathname);
  let filePath = join(DIST, urlPath === '/' ? 'index.html' : urlPath.slice(1));
  if (!existsSync(filePath) || statSync(filePath).isDirectory()) filePath = join(DIST, 'index.html');
  response.writeHead(200, { 'Content-Type': MIME[extname(filePath)] ?? 'application/octet-stream' });
  createReadStream(filePath).pipe(response);
});
await new Promise((accept, reject) => {
  server.on('error', reject);
  server.listen(0, '127.0.0.1', accept);
});
const baseUrl = `http://127.0.0.1:${server.address().port}/`;

const browser = await chromium.launch({ channel: 'msedge', headless: true });
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
await page.goto(baseUrl, { waitUntil: 'networkidle' });
await page.waitForFunction(() => {
  const element = document.querySelector('[data-testid="webgl-panel"]');
  return element?.getAttribute('data-model-loaded') === 'true'
    && element?.getAttribute('data-render-evidence') === 'drawn';
}, undefined, { timeout: 30_000 });
await page.getByRole('slider', { name: '滑片位置' }).fill('0.72');
await page.getByLabel('追踪标记').selectOption('point');
for (let index = 0; index < FRAME_COUNT; index += 1) {
  const progress = index / (FRAME_COUNT - 1);
  const progressValue = Number(progress.toFixed(3));
  await page.getByLabel('路径追踪进度').fill(String(progressValue));
  await page.waitForFunction((expected) => {
    const element = document.querySelector('[data-testid="webgl-panel"]');
    return element?.getAttribute('data-path-progress') === expected;
  }, progressValue.toFixed(3));
  await page.evaluate(() => new Promise((accept) => requestAnimationFrame(() => requestAnimationFrame(accept))));
  await page.screenshot({ path: join(FRAMES, `frame_${String(index).padStart(4, '0')}.png`) });
}

const repeatA = join(WORK, 'repeat-frame-a.png');
const repeatB = join(WORK, 'repeat-frame-b.png');
await page.getByLabel('路径追踪进度').fill('0.5');
await page.waitForFunction(() => document.querySelector('[data-testid="webgl-panel"]')?.getAttribute('data-path-progress') === '0.500');
await page.evaluate(() => new Promise((accept) => requestAnimationFrame(() => requestAnimationFrame(accept))));
await page.screenshot({ path: repeatA });
await page.getByLabel('路径追踪进度').fill('0.9');
await page.waitForFunction(() => document.querySelector('[data-testid="webgl-panel"]')?.getAttribute('data-path-progress') === '0.900');
await page.getByLabel('路径追踪进度').fill('0.5');
await page.waitForFunction(() => document.querySelector('[data-testid="webgl-panel"]')?.getAttribute('data-path-progress') === '0.500');
await page.evaluate(() => new Promise((accept) => requestAnimationFrame(() => requestAnimationFrame(accept))));
await page.screenshot({ path: repeatB });
await browser.close();
server.close();

const hashFile = (path) => createHash('sha256').update(readFileSync(path)).digest('hex');
const frameFiles = readdirSync(FRAMES).filter((name) => name.endsWith('.png')).sort();
if (frameFiles.length !== FRAME_COUNT) throw new Error(`Expected ${FRAME_COUNT} frames, got ${frameFiles.length}`);
const deterministic = hashFile(repeatA) === hashFile(repeatB);
const frameHashes = frameFiles.map((name) => ({ name, sha256: hashFile(join(FRAMES, name)) }));
const frameSetSha256 = createHash('sha256').update(frameHashes.map((frame) => frame.sha256).join('\n')).digest('hex');

const ffmpeg = process.env.FFMPEG_PATH || 'ffmpeg';
await new Promise((accept, reject) => {
  const child = spawn(ffmpeg, [
    '-hide_banner', '-loglevel', 'error', '-y',
    '-framerate', String(FPS),
    '-i', join(FRAMES, 'frame_%04d.png'),
    '-c:v', 'libx264',
    '-vf', 'scale=1920:1080',
    '-pix_fmt', 'yuv420p',
    '-crf', '18',
    '-movflags', '+faststart',
    VIDEO,
  ], { stdio: 'inherit' });
  child.on('error', reject);
  child.on('exit', (code) => code === 0 ? accept() : reject(new Error(`ffmpeg exited ${code}`)));
});
await new Promise((accept, reject) => {
  const child = spawn(ffmpeg, [
    '-hide_banner', '-loglevel', 'error', '-y',
    '-framerate', String(FPS),
    '-i', join(FRAMES, 'frame_%04d.png'),
    '-vf', 'fps=15,scale=960:-1:flags=lanczos',
    '-loop', '0',
    GIF,
  ], { stdio: 'inherit' });
  child.on('error', reject);
  child.on('exit', (code) => code === 0 ? accept() : reject(new Error(`ffmpeg GIF exited ${code}`)));
});

const report = {
  source: 'scenes/electricity/rheostat/scene.json',
  mode: 'deterministic-frame-export',
  resolution: '1920x1080',
  fps: FPS,
  requestedFrames: FRAME_COUNT,
  capturedFrames: frameFiles.length,
  frameSetSha256,
  durationSeconds: FRAME_COUNT / FPS,
  repetitiveMidFrameIdentical: deterministic,
  video: 'deliverables/electricity/rheostat/rheostat-path.mp4',
  videoBytes: statSync(VIDEO).size,
  videoSha256: hashFile(VIDEO),
  gif: 'deliverables/electricity/rheostat/rheostat-path.gif',
  gifBytes: statSync(GIF).size,
  gifSha256: hashFile(GIF),
  encoder: 'ffmpeg/libx264',
};
mkdirSync(join(ROOT, 'evidence', 'T07'), { recursive: true });
writeFileSync(join(ROOT, 'evidence', 'T07', 'media-export.json'), JSON.stringify(report, null, 2) + '\n');
writeFileSync(join(ROOT, 'evidence', 'T07', 'frame-hashes.json'), JSON.stringify(frameHashes, null, 2) + '\n');
console.log(JSON.stringify(report, null, 2));
if (!deterministic) process.exit(2);
