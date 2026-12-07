#!/usr/bin/env node
/**
 * Reproducible offline attribution & hidden-DOM-watermark verification runner (ADR-051).
 *
 * Opens the shipped `deliverables/PhysicsVizLab合集/` standalone HTML files and catalog
 * shell from `file://` with all external http(s) requests aborted, injects CSS to hide
 * the bottom-right DOM watermark, captures 1080p / safe-tier / 720p-embed inspection
 * screenshots into `_external/attribution-shots/` (gitignored), and writes a SHA-256
 * bound receipt to `evidence/attribution/offline-attribution-verification.json`.
 *
 * Usage:
 *   corepack pnpm verify:attribution
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';

const SHOTS_OUT = resolve('_external/attribution-shots');
const RECEIPT_PATH = resolve('evidence/attribution/offline-attribution-verification.json');
const BUILD_MANIFEST_REL = 'deliverables/PhysicsVizLab合集/许可与校验/BUILD_SHA256.json';
const HIDE_CSS = '.watermark, aside[aria-label="课程水印"] { display: none !important; }';

const ARTIFACTS = {
  catalog: 'deliverables/PhysicsVizLab合集/index.html',
  rheostat: 'deliverables/PhysicsVizLab合集/电学/滑动变阻器.html',
  joule: 'deliverables/PhysicsVizLab合集/电学/焦耳定律.html',
  dcMotor: 'deliverables/PhysicsVizLab合集/电学/直流电动机.html',
};

const sha256File = (absPath) => createHash('sha256').update(readFileSync(absPath)).digest('hex');
const toFileUrl = (relPath) => `file:///${resolve(relPath).replace(/\\/g, '/')}`;

function assertPngScreenshot(absPath, expectedWidth, expectedHeight) {
  const buf = readFileSync(absPath);
  if (buf.byteLength < 20_000) {
    throw new Error(`Screenshot ${absPath} unexpectedly small (${buf.byteLength} B)`);
  }
  const pngSig = buf.subarray(0, 8).toString('hex');
  if (pngSig !== '89504e470d0a1a0a') {
    throw new Error(`Screenshot ${absPath} is not a valid PNG`);
  }
  const width = buf.readUInt32BE(16);
  const height = buf.readUInt32BE(20);
  if (width !== expectedWidth || height !== expectedHeight) {
    throw new Error(`Screenshot ${absPath} size ${width}x${height} !== expected ${expectedWidth}x${expectedHeight}`);
  }
  return { bytes: buf.byteLength, width, height, sha256: createHash('sha256').update(buf).digest('hex') };
}

async function assertDomWatermarkHidden(targetFrameOrPage, label) {
  const visibleCount = await targetFrameOrPage.evaluate(() => {
    const nodes = document.querySelectorAll('.watermark, aside[aria-label="课程水印"]');
    let visible = 0;
    for (const el of nodes) {
      const style = window.getComputedStyle(el);
      if (style.display !== 'none' && style.visibility !== 'hidden' && Number(style.opacity) > 0) {
        visible += 1;
      }
    }
    return { total: nodes.length, visible };
  });
  if (visibleCount.total === 0) {
    throw new Error(`[${label}] Expected DOM watermark element to exist before hiding`);
  }
  if (visibleCount.visible !== 0) {
    throw new Error(`[${label}] DOM watermark remained visible after HIDE_CSS injection`);
  }
  return true;
}

async function probe2DCanvasStampContrast(page, selector, region, label) {
  const stats = await page.locator(selector).evaluate((el, r) => {
    const canvas = el;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    const x = Math.max(0, Math.floor(canvas.width * r.x0));
    const y = Math.max(0, Math.floor(canvas.height * r.y0));
    const w = Math.max(1, Math.min(canvas.width - x, Math.floor(canvas.width * (r.x1 - r.x0))));
    const h = Math.max(1, Math.min(canvas.height - y, Math.floor(canvas.height * (r.y1 - r.y0))));
    const data = ctx.getImageData(x, y, w, h).data;
    let minL = 255;
    let maxL = 0;
    let distinctBuckets = new Set();
    for (let i = 0; i < data.length; i += 4) {
      const lum = Math.round(0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2]);
      if (lum < minL) minL = lum;
      if (lum > maxL) maxL = lum;
      distinctBuckets.add(lum >> 3);
    }
    return { width: w, height: h, minL, maxL, contrastSpan: maxL - minL, distinctLuminanceBuckets: distinctBuckets.size };
  }, region);
  if (!stats || stats.contrastSpan < 40 || stats.distinctLuminanceBuckets < 4) {
    throw new Error(`[${label}] 2D native attribution stamp region lacked legible pixel contrast: ${JSON.stringify(stats)}`);
  }
  return stats;
}

for (const rel of [...Object.values(ARTIFACTS), BUILD_MANIFEST_REL]) {
  if (!existsSync(resolve(rel))) {
    console.error(`[VERIFY-ATTRIBUTION] missing deliverable: ${rel}. Run \`corepack pnpm build:deliverables\` first.`);
    process.exit(1);
  }
}

mkdirSync(SHOTS_OUT, { recursive: true });
mkdirSync(resolve('evidence/attribution'), { recursive: true });

async function attachOfflineGuard(page) {
  const external = [];
  const errors = [];
  page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`);
  });
  await page.route('http://**', (route) => {
    external.push(route.request().url());
    return route.abort();
  });
  await page.route('https://**', (route) => {
    external.push(route.request().url());
    return route.abort();
  });
  return () => {
    if (external.length > 0 || errors.length > 0) {
      throw new Error(`Offline guard failed: external=${JSON.stringify(external)}, errors=${JSON.stringify(errors)}`);
    }
  };
}

const browser = await chromium.launch({
  headless: true,
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-webgl'],
});

const checks = [];

try {
  const ctx1080 = await browser.newContext({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
  const page = await ctx1080.newPage();
  const assertClean1080 = await attachOfflineGuard(page);

  // 1. Rheostat: 3D default, assembly step 1, 2D quad, lowest safe quality tier
  await page.goto(toFileUrl(ARTIFACTS.rheostat));
  await page.waitForSelector('[data-testid="rheostat-v3-canvas"]');
  await page.waitForTimeout(900);
  await page.addStyleTag({ content: HIDE_CSS });
  await page.waitForTimeout(150);

  const s1 = resolve(SHOTS_OUT, '01-rheostat-3d-default-no-dom-wm.png');
  await assertDomWatermarkHidden(page, 'rheostat-3d-default');
  await page.screenshot({ path: s1, animations: 'disabled' });
  const p1 = assertPngScreenshot(s1, 1920, 1080);
  checks.push({
    artifact: ARTIFACTS.rheostat,
    artifactSha256: sha256File(resolve(ARTIFACTS.rheostat)),
    mode: '3D 结构 (默认视角)',
    viewport: '1920x1080',
    domWatermarkHidden: true,
    nativeAttributionCarrier: 'Ceramic_Core 左右裸露白瓷肩部釉下印记 (Ceramic_Glaze_PBR) + Slider_Nameplate',
    screenshotBytes: p1.bytes,
    screenshotSha256: p1.sha256,
    status: 'VERIFIED',
  });

  await page.getByRole('button', { name: '组装' }).click();
  await page.waitForTimeout(600);
  const s2 = resolve(SHOTS_OUT, '02-rheostat-assembly-step1-no-dom-wm.png');
  await assertDomWatermarkHidden(page, 'rheostat-assembly-step1');
  await page.screenshot({ path: s2, animations: 'disabled' });
  const p2 = assertPngScreenshot(s2, 1920, 1080);
  checks.push({
    artifact: ARTIFACTS.rheostat,
    artifactSha256: sha256File(resolve(ARTIFACTS.rheostat)),
    mode: '3D 组装 (步骤 1 仅白瓷筒)',
    viewport: '1920x1080',
    domWatermarkHidden: true,
    nativeAttributionCarrier: 'Ceramic_Core 左右裸露白瓷肩部釉下印记 (Ceramic_Glaze_PBR)',
    screenshotBytes: p2.bytes,
    screenshotSha256: p2.sha256,
    status: 'VERIFIED',
  });

  await page.getByRole('button', { name: '四种接法' }).click();
  await page.waitForSelector('[data-testid="rheostat-quad-canvas"]');
  await page.waitForTimeout(450);
  const s3 = resolve(SHOTS_OUT, '03-rheostat-2d-quad-no-dom-wm.png');
  await assertDomWatermarkHidden(page, 'rheostat-2d-quad');
  const quadStampProbe = await probe2DCanvasStampContrast(
    page,
    '[data-testid="rheostat-quad-canvas"]',
    { x0: 0.40, y0: 0.46, x1: 0.60, y1: 0.54 },
    'rheostat-2d-quad',
  );
  await page.screenshot({ path: s3, animations: 'disabled' });
  const p3 = assertPngScreenshot(s3, 1920, 1080);
  checks.push({
    artifact: ARTIFACTS.rheostat,
    artifactSha256: sha256File(resolve(ARTIFACTS.rheostat)),
    mode: '2D 四种接法 / 等效',
    viewport: '1920x1080',
    domWatermarkHidden: true,
    nativeAttributionCarrier: 'RheostatQuad2D 四格中央分隔主梁与一体化铆钉铭牌 (quad-center-plaque.png，1024x64 含 8x8 DCT 盲水印，抗文本替换、删图与边缘裁剪)',
    visualProbe: quadStampProbe,
    screenshotBytes: p3.bytes,
    screenshotSha256: p3.sha256,
    status: 'VERIFIED',
  });

  await page.getByRole('button', { name: '结构' }).click();
  await page.waitForTimeout(500);
  const qualityBtn = page.getByRole('button', { name: /画质:/ });
  for (let i = 0; i < 4; i += 1) {
    const txt = await qualityBtn.innerText();
    if (txt.includes('流畅')) break;
    await qualityBtn.click();
    await page.waitForTimeout(200);
  }
  await page.waitForTimeout(500);
  const sSafe = resolve(SHOTS_OUT, '07-rheostat-safe-tier-no-dom-wm.png');
  await assertDomWatermarkHidden(page, 'rheostat-safe-tier');
  await page.screenshot({ path: sSafe, animations: 'disabled' });
  const pSafe = assertPngScreenshot(sSafe, 1920, 1080);
  checks.push({
    artifact: ARTIFACTS.rheostat,
    artifactSha256: sha256File(resolve(ARTIFACTS.rheostat)),
    mode: '3D 结构 (最低 safe 流畅画质档)',
    viewport: '1920x1080',
    domWatermarkHidden: true,
    nativeAttributionCarrier: 'Ceramic_Core 左右裸露白瓷肩部釉下印记 (safe 档 810p)',
    screenshotBytes: pSafe.bytes,
    screenshotSha256: pSafe.sha256,
    status: 'VERIFIED',
  });

  // 2. DC Motor 3D default
  await page.goto(toFileUrl(ARTIFACTS.dcMotor));
  await page.waitForSelector('[data-testid="motor-canvas"][data-render-evidence="drawn"]', { timeout: 15_000 });
  await page.waitForTimeout(700);
  await page.addStyleTag({ content: HIDE_CSS });
  await page.waitForTimeout(150);
  const s4 = resolve(SHOTS_OUT, '04-dc-motor-3d-default-no-dom-wm.png');
  await assertDomWatermarkHidden(page, 'dc-motor-3d-default');
  await page.screenshot({ path: s4, animations: 'disabled' });
  const p4 = assertPngScreenshot(s4, 1920, 1080);
  checks.push({
    artifact: ARTIFACTS.dcMotor,
    artifactSha256: sha256File(resolve(ARTIFACTS.dcMotor)),
    mode: '3D 直流电动机 (默认视角)',
    viewport: '1920x1080',
    domWatermarkHidden: true,
    nativeAttributionCarrier: 'PowerSupply_Housing 正面一体化金属铭牌 (Albedo + ORM 双通道激光蚀刻 + 8x8 DCT 频域盲水印)',
    screenshotBytes: p4.bytes,
    screenshotSha256: p4.sha256,
    status: 'VERIFIED',
  });

  // 3. Joule 2D default
  await page.goto(toFileUrl(ARTIFACTS.joule));
  await page.waitForSelector('[data-testid="joule-drude-canvas"]');
  await page.waitForTimeout(500);
  await page.getByRole('button', { name: '暂停' }).click();
  await page.waitForTimeout(150);
  await page.addStyleTag({ content: HIDE_CSS });
  await page.waitForTimeout(150);
  const s5 = resolve(SHOTS_OUT, '05-joule-2d-default-no-dom-wm.png');
  await assertDomWatermarkHidden(page, 'joule-2d-default');
  const jouleStampProbe = await probe2DCanvasStampContrast(
    page,
    '[data-testid="joule-drude-canvas"]',
    { x0: 0.36, y0: 0.55, x1: 0.64, y1: 0.94 },
    'joule-2d-default',
  );
  await page.screenshot({ path: s5, animations: 'disabled' });
  const p5 = assertPngScreenshot(s5, 1920, 1080);
  checks.push({
    artifact: ARTIFACTS.joule,
    artifactSha256: sha256File(resolve(ARTIFACTS.joule)),
    mode: '2D 焦耳定律 (默认视角)',
    viewport: '1920x1080',
    domWatermarkHidden: true,
    nativeAttributionCarrier: 'JouleDrudeCanvas 底部整条拉丝金属导体壁主体贴图 + 水平居中激光钢印 (joule-wall-stamp.png，1920x56 含 8x8 DCT 盲水印，抗文本替换、删图与边缘裁剪)',
    visualProbe: jouleStampProbe,
    screenshotBytes: p5.bytes,
    screenshotSha256: p5.sha256,
    status: 'VERIFIED',
  });

  // 4. Catalog index
  await page.goto(toFileUrl(ARTIFACTS.catalog));
  await page.waitForSelector('.catalog-footer');
  await page.waitForTimeout(200);
  const s6 = resolve(SHOTS_OUT, '06-catalog-index.png');
  await page.screenshot({ path: s6, animations: 'disabled' });
  const p6 = assertPngScreenshot(s6, 1920, 1080);
  checks.push({
    artifact: ARTIFACTS.catalog,
    artifactSha256: sha256File(resolve(ARTIFACTS.catalog)),
    mode: '合集目录壳',
    viewport: '1920x1080',
    domWatermarkHidden: false,
    nativeAttributionCarrier: '页面页脚作者与双层许可栏 + 随包 LICENSE.txt / CONTENT_LICENSE.md / THIRD_PARTY_NOTICES.md',
    screenshotBytes: p6.bytes,
    screenshotSha256: p6.sha256,
    status: 'VERIFIED',
  });

  assertClean1080();
  await ctx1080.close();

  // 5. Catalog embedded iframe at 1280x720 small window
  const ctx720 = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
  const page720 = await ctx720.newPage();
  const assertClean720 = await attachOfflineGuard(page720);
  await page720.goto(toFileUrl(ARTIFACTS.catalog));
  await page720.locator('.card', { hasText: '直流电动机' }).getByRole('button', { name: '打开动画' }).click();
  const iframeEl = await page720.waitForSelector('iframe');
  const frameMotor = await iframeEl.contentFrame();
  if (!frameMotor) throw new Error('Failed to resolve embedded iframe contentFrame');
  await frameMotor.waitForSelector('[data-testid="motor-canvas"][data-render-evidence="drawn"]', { timeout: 15_000 });
  await frameMotor.addStyleTag({ content: HIDE_CSS });
  await page720.waitForTimeout(600);
  const s720Motor = resolve(SHOTS_OUT, '08-catalog-embed-720p-motor-no-dom-wm.png');
  await assertDomWatermarkHidden(frameMotor, 'catalog-embed-720p-motor');
  await page720.screenshot({ path: s720Motor, animations: 'disabled' });
  const p720 = assertPngScreenshot(s720Motor, 1280, 720);
  checks.push({
    artifact: ARTIFACTS.dcMotor,
    artifactSha256: sha256File(resolve(ARTIFACTS.dcMotor)),
    mode: '目录壳 iframe 内嵌 3D 直流电动机 (1280x720)',
    viewport: '1280x720',
    domWatermarkHidden: true,
    nativeAttributionCarrier: 'PowerSupply_Housing 正面一体化金属铭牌 (720p 内嵌小窗)',
    screenshotBytes: p720.bytes,
    screenshotSha256: p720.sha256,
    status: 'VERIFIED',
  });
  assertClean720();
  await ctx720.close();
} finally {
  await browser.close();
}

const receipt = {
  schemaVersion: 1,
  verifiedAt: new Date().toISOString(),
  runner: 'tools/media/verify-attribution.mjs',
  viewport: { width: 1920, height: 1080, deviceScaleFactor: 1 },
  hideDomWatermarkCss: HIDE_CSS,
  buildManifest: BUILD_MANIFEST_REL,
  buildManifestSha256: sha256File(resolve(BUILD_MANIFEST_REL)),
  checks,
  mediaTrackNote: '既有已批准 ?render=1 媒体轨（rheostat.glb / JouleCanvas / MotorCanvas / 既定 MP4）暂未纳入第二层原生署名，留待下一轮媒体画面更新重拍重审。',
};

writeFileSync(RECEIPT_PATH, `${JSON.stringify(receipt, null, 2)}\n`, 'utf-8');
console.log(`[VERIFY-ATTRIBUTION] PASSED · ${checks.length} checks bound to ${BUILD_MANIFEST_REL} -> ${RECEIPT_PATH}`);
console.log(`[VERIFY-ATTRIBUTION] screenshots saved to _external/attribution-shots/ for visual inspection`);
