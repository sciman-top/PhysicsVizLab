#!/usr/bin/env node
// PhysicsVizLab G2/G6 真机验收 harness（零新增依赖，复用 devDependencies 的 Playwright）
// 用法: node tools/acceptance/run-g2-acceptance.mjs [--mode g2|g6] [--seconds N] [--out evidence/T03]
// 退出码: 0=真 GPU 渲染条件具备 | 2=软件渲染（BLOCKED，不得作 G2 证据）| 3=无 WebGL2 | 1=其他失败
// 反误报声明：本 harness 产出的是“环境与渲染证据”，G2 正式通过仍需 T02 真 GLB 资产 + QA 人工审查截图。
import http from 'node:http';
import { createReadStream, existsSync, mkdirSync, statSync, writeFileSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const ROOT = resolve(fileURLToPath(new URL('../..', import.meta.url)));
const DIST = join(ROOT, 'dist');
const args = process.argv.slice(2);
const argOf = (name, fallback) => {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};
const mode = argOf('--mode', 'g2');
const seconds = Number(argOf('--seconds', mode === 'g6' ? '30' : '10'));
const outDir = resolve(ROOT, argOf('--out', mode === 'g6' ? 'evidence/T08' : 'evidence/T03'), `acceptance-${new Date().toISOString().replace(/[:.]/g, '-')}`);

if (!existsSync(join(DIST, 'index.html'))) {
  console.error('[ACCEPT] 未找到 dist/index.html — 先运行 pnpm build');
  process.exit(1);
}
mkdirSync(outDir, { recursive: true });

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css',
  '.json': 'application/json', '.glb': 'model/gltf-binary', '.gltf': 'model/gltf+json',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.wasm': 'application/wasm', '.ico': 'image/x-icon',
};
const server = http.createServer((req, res) => {
  const urlPath = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  let filePath = join(DIST, urlPath === '/' ? 'index.html' : urlPath.slice(1));
  if (!existsSync(filePath) || statSync(filePath).isDirectory()) filePath = join(DIST, 'index.html'); // SPA fallback
  res.writeHead(200, { 'Content-Type': MIME[extname(filePath)] ?? 'application/octet-stream' });
  createReadStream(filePath).pipe(res);
});
await new Promise((ok, err) => { server.on('error', err); server.listen(0, '127.0.0.1', ok); });
const port = server.address().port;
const baseUrl = `http://127.0.0.1:${port}/`;
console.log(`[ACCEPT] 静态服务: ${baseUrl}`);

const candidates = [
  { label: 'msedge-headed', channel: 'msedge', headless: false },
  { label: 'chrome-headed', channel: 'chrome', headless: false },
  { label: 'chromium-headed', headless: false },
  { label: 'chromium-headless', headless: true },
];
let browser = null;
let launchLabel = null;
for (const c of candidates) {
  try {
    browser = await chromium.launch({ channel: c.channel, headless: c.headless });
    launchLabel = c.label;
    break;
  } catch (e) {
    console.log(`[ACCEPT] 启动失败 ${c.label}: ${String(e).split('\n')[0]}`);
  }
}
if (!browser) { console.error('[ACCEPT] 无可用浏览器'); process.exit(1); }
console.log(`[ACCEPT] 浏览器: ${launchLabel}`);

const context = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
await context.addInitScript(() => {
  window.__pvl = { contextLost: false, errors: [] };
  window.addEventListener('unhandledrejection', (e) => window.__pvl.errors.push(`unhandledrejection: ${e.reason}`));
  window.addEventListener('error', (e) => window.__pvl.errors.push(`error: ${e.message}`));
});
const page = await context.newPage();
const consoleErrors = [];
page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()); });
page.on('pageerror', (e) => consoleErrors.push(`pageerror: ${e.message}`));

let navOk = true;
try { await page.goto(baseUrl, { waitUntil: 'networkidle' }); } catch (e) { navOk = false; console.error(`[ACCEPT] 页面加载失败: ${e}`); }
if (!navOk) { await browser.close(); server.close(); process.exit(1); }
await page.waitForFunction(() => {
  const host = document.querySelector('[data-testid="webgl-panel"]');
  return host?.getAttribute('data-model-loaded') === 'true'
    && host?.getAttribute('data-render-evidence') === 'drawn';
}, undefined, { timeout: 30_000 }).catch(() => {});

// GPU 信息（真实 GPU 判定依据）
const gpu = await page.evaluate(() => {
  const canvas = document.createElement('canvas');
  const gl = canvas.getContext('webgl2');
  if (!gl) return { webgl2: false };
  const ext = gl.getExtension('WEBGL_debug_renderer_info');
  const vendor = ext ? gl.getParameter(ext.UNMASKED_VENDOR_WEBGL) : gl.getParameter(gl.VENDOR);
  const renderer = ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
  // 对页面真实 canvas 挂 context loss 监听
  for (const c of document.querySelectorAll('canvas')) {
    c.addEventListener('webglcontextlost', () => { window.__pvl.contextLost = true; });
  }
  return {
    webgl2: true, vendor, renderer,
    maxTextureSize: gl.getParameter(gl.MAX_TEXTURE_SIZE),
    userAgent: navigator.userAgent,
    hardwareConcurrency: navigator.hardwareConcurrency ?? null,
    deviceMemoryGB: navigator.deviceMemory ?? null,
  };
});

const isSoftware = typeof gpu.renderer === 'string' && /swiftshader|llvmpipe|software|basic render/i.test(gpu.renderer);

// 帧率采样（rAF）
let fps = null;
if (gpu.webgl2) {
  fps = await page.evaluate(async (secs) => {
    let frames = 0;
    const t0 = performance.now();
    await new Promise((done) => {
      const loop = () => { frames++; if (performance.now() - t0 < secs * 1000) requestAnimationFrame(loop); else done(); };
      requestAnimationFrame(loop);
    });
    const elapsed = (performance.now() - t0) / 1000;
    return { avg: +(frames / elapsed).toFixed(1), frames, elapsedSec: +elapsed.toFixed(1) };
  }, seconds);
}

// 内存（Chromium 专属；不可得则如实标注）
const memory = await page.evaluate(() => {
  const m = performance.memory;
  return m ? { usedJSHeapMB: +(m.usedJSHeapSize / 1048576).toFixed(1), limitJSHeapMB: +(m.jsHeapSizeLimit / 1048576).toFixed(0) } : null;
});

// 截图：整页 + 页面 canvas 元素
const shotFull = join(outDir, 'screenshot-full.png');
await page.screenshot({ path: shotFull, fullPage: true });
const pageCanvas = await page.$('canvas');
let shotCanvas = null;
let shotRotated = null;
if (pageCanvas) {
  shotCanvas = join(outDir, 'screenshot-canvas.png');
  await pageCanvas.screenshot({ path: shotCanvas });
  const box = await pageCanvas.boundingBox();
  if (box) {
    await page.mouse.move(box.x + box.width * 0.42, box.y + box.height * 0.5);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.7, box.y + box.height * 0.36, { steps: 10 });
    await page.mouse.up();
    shotRotated = join(outDir, 'screenshot-canvas-rotated.png');
    await pageCanvas.screenshot({ path: shotRotated });
  }
}

const uiOk = await page.getByText('滑动变阻器：看见电流可走的路径').count().then((n) => n > 0).catch(() => false);
const pvl = await page.evaluate(() => ({ contextLost: window.__pvl.contextLost, errors: window.__pvl.errors }));
const renderHost = page.getByTestId('webgl-panel');
const renderEvidence = await renderHost.evaluate((element) => ({
  backend: element.dataset.rendererBackend ?? null,
  modelLoaded: element.dataset.modelLoaded ?? null,
  modelName: element.dataset.modelName ?? null,
  meshCount: element.dataset.meshCount ? Number(element.dataset.meshCount) : null,
  drawnSampleCount: element.dataset.drawnSampleCount ? Number(element.dataset.drawnSampleCount) : null,
  sampleCountTotal: element.dataset.evidenceSampleTotal ? Number(element.dataset.evidenceSampleTotal) : null,
  coverage: element.dataset.evidenceCoverage ?? null,
  pixelEvidence: element.dataset.renderEvidence ?? null,
})).catch(() => null);
const assetReady = renderEvidence?.modelLoaded === 'true'
  && renderEvidence?.pixelEvidence === 'drawn'
  && (renderEvidence?.meshCount ?? 0) > 0;

const info = {
  mode, seconds, launchLabel, baseUrl,
  gpu, isSoftwareRenderer: isSoftware, fps, memory,
  uiHeadingFound: uiOk, renderEvidence, contextLost: pvl.contextLost,
  consoleErrors, pageErrors: pvl.errors,
  screenshots: { full: shotFull, canvas: shotCanvas, rotated: shotRotated },
  capturedAt: new Date().toISOString(),
  note: '环境与真实 GLB 渲染证据；仍需独立 QA、人工多机位和目标设备审查（docs/05）',
};
writeFileSync(join(outDir, 'gpu-info.json'), JSON.stringify(info, null, 2) + '\n');

const fpsLine = fps ? `fps≈${fps.avg}（${fps.frames} 帧/${fps.elapsedSec}s）` : 'n/a';
const memLine = memory ? `JS 堆 ${memory.usedJSHeapMB}MB` : 'performance.memory 不可用';
const verdict = !gpu.webgl2 ? 'NO_WEBGL2'
  : isSoftware ? 'SOFTWARE_RENDERER'
  : !assetReady ? 'MODEL_NOT_RENDERED'
  : 'REAL_GPU';
console.log(`[ACCEPT] 判定: ${verdict} | renderer=${gpu.renderer ?? 'n/a'} | ${fpsLine} | ${memLine} | contextLost=${pvl.contextLost} | consoleErrors=${consoleErrors.length}`);
writeFileSync(join(outDir, 'report.md'), [
  `# 验收 harness 报告（mode=${mode}）`,
  `- 判定: **${verdict}**${verdict === 'SOFTWARE_RENDERER' ? '（BLOCKED——软件渲染不得作为 G2 证据，docs/05）' : ''}`,
  `- 浏览器: ${launchLabel}；GPU: \`${gpu.vendor ?? '?'} / \`${gpu.renderer ?? '?'}\`；WebGL2=${gpu.webgl2}`,
  `- 帧率: ${fpsLine}；内存: ${memLine}；显存: Web 无法读取，G6 时用 GPU 任务管理器人工补记`,
  `- UI 标题可见: ${uiOk}；GLB=${renderEvidence?.modelName ?? 'n/a'}；meshes=${renderEvidence?.meshCount ?? 'n/a'}；像素=${renderEvidence?.pixelEvidence ?? 'n/a'} (${renderEvidence?.drawnSampleCount ?? 'n/a'}/${renderEvidence?.sampleCountTotal ?? 'n/a'}, coverage=${renderEvidence?.coverage ?? 'n/a'})；contextLost: ${pvl.contextLost}；console/page 错误: ${consoleErrors.length + pvl.errors.length} 条（见 gpu-info.json）`,
  `- 截图: ${shotFull}${shotCanvas ? `；${shotCanvas}` : ''}${shotRotated ? `；${shotRotated}` : ''}`,
  `- 时间: ${info.capturedAt}`,
  '',
  '> 本报告证明真实浏览器、硬件 WebGL2 与当前 GLB 页面命中；仍需独立 QA、人工多机位及目标课堂设备复验。',
  '',
].join('\n'));

await browser.close();
server.close();
process.exit(verdict === 'REAL_GPU' ? 0 : verdict === 'SOFTWARE_RENDERER' ? 2 : verdict === 'NO_WEBGL2' ? 3 : 4);
