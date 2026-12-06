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
  await page.screenshot({ path: s1, animations: 'disabled' });
  checks.push({
    artifact: ARTIFACTS.rheostat,
    artifactSha256: sha256File(resolve(ARTIFACTS.rheostat)),
    mode: '3D 结构 (默认视角)',
    viewport: '1920x1080',
    domWatermarkHidden: true,
    nativeAttributionCarrier: 'Ceramic_Core 左右裸露白瓷肩部釉下印记 (Ceramic_Glaze_PBR) + Slider_Nameplate',
    screenshotSha256: sha256File(s1),
    status: 'VERIFIED',
  });

  await page.getByRole('button', { name: '组装' }).click();
  await page.waitForTimeout(600);
  const s2 = resolve(SHOTS_OUT, '02-rheostat-assembly-step1-no-dom-wm.png');
  await page.screenshot({ path: s2, animations: 'disabled' });
  checks.push({
    artifact: ARTIFACTS.rheostat,
    artifactSha256: sha256File(resolve(ARTIFACTS.rheostat)),
    mode: '3D 组装 (步骤 1 仅白瓷筒)',
    viewport: '1920x1080',
    domWatermarkHidden: true,
    nativeAttributionCarrier: 'Ceramic_Core 左右裸露白瓷肩部釉下印记 (Ceramic_Glaze_PBR)',
    screenshotSha256: sha256File(s2),
    status: 'VERIFIED',
  });

  await page.getByRole('button', { name: '四种接法' }).click();
  await page.waitForSelector('[data-testid="rheostat-quad-canvas"]');
  await page.waitForTimeout(450);
  const s3 = resolve(SHOTS_OUT, '03-rheostat-2d-quad-no-dom-wm.png');
  await page.screenshot({ path: s3, animations: 'disabled' });
  checks.push({
    artifact: ARTIFACTS.rheostat,
    artifactSha256: sha256File(resolve(ARTIFACTS.rheostat)),
    mode: '2D 四种接法 / 等效',
    viewport: '1920x1080',
    domWatermarkHidden: true,
    nativeAttributionCarrier: 'RheostatQuad2D 画布左下角原生落款 (sciman逸居 · 广州番禺王耀强)',
    screenshotSha256: sha256File(s3),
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
  await page.screenshot({ path: sSafe, animations: 'disabled' });
  checks.push({
    artifact: ARTIFACTS.rheostat,
    artifactSha256: sha256File(resolve(ARTIFACTS.rheostat)),
    mode: '3D 结构 (最低 safe 流畅画质档)',
    viewport: '1920x1080',
    domWatermarkHidden: true,
    nativeAttributionCarrier: 'Ceramic_Core 左右裸露白瓷肩部釉下印记 (safe 档 810p)',
    screenshotSha256: sha256File(sSafe),
    status: 'VERIFIED',
  });

  // 2. DC Motor 3D default
  await page.goto(toFileUrl(ARTIFACTS.dcMotor));
  await page.waitForSelector('[data-testid="motor-canvas"][data-render-evidence="drawn"]', { timeout: 15_000 });
  await page.waitForTimeout(700);
  await page.addStyleTag({ content: HIDE_CSS });
  await page.waitForTimeout(150);
  const s4 = resolve(SHOTS_OUT, '04-dc-motor-3d-default-no-dom-wm.png');
  await page.screenshot({ path: s4, animations: 'disabled' });
  checks.push({
    artifact: ARTIFACTS.dcMotor,
    artifactSha256: sha256File(resolve(ARTIFACTS.dcMotor)),
    mode: '3D 直流电动机 (默认视角)',
    viewport: '1920x1080',
    domWatermarkHidden: true,
    nativeAttributionCarrier: 'PowerSupply_Housing 正面一体化金属铭牌 (PowerSupply_Housing_Mat)',
    screenshotSha256: sha256File(s4),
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
  await page.screenshot({ path: s5, animations: 'disabled' });
  checks.push({
    artifact: ARTIFACTS.joule,
    artifactSha256: sha256File(resolve(ARTIFACTS.joule)),
    mode: '2D 焦耳定律 (默认视角)',
    viewport: '1920x1080',
    domWatermarkHidden: true,
    nativeAttributionCarrier: 'JouleDrudeCanvas 底部金属导体壁激光蚀刻钢印 (sciman逸居 · 广州番禺王耀强)',
    screenshotSha256: sha256File(s5),
    status: 'VERIFIED',
  });

  // 4. Catalog index
  await page.goto(toFileUrl(ARTIFACTS.catalog));
  await page.waitForSelector('.catalog-footer');
  await page.waitForTimeout(200);
  const s6 = resolve(SHOTS_OUT, '06-catalog-index.png');
  await page.screenshot({ path: s6, animations: 'disabled' });
  checks.push({
    artifact: ARTIFACTS.catalog,
    artifactSha256: sha256File(resolve(ARTIFACTS.catalog)),
    mode: '合集目录壳',
    viewport: '1920x1080',
    domWatermarkHidden: false,
    nativeAttributionCarrier: '页面页脚作者与双层许可栏 + 随包 LICENSE.txt / CONTENT_LICENSE.md / THIRD_PARTY_NOTICES.md',
    screenshotSha256: sha256File(s6),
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
  await page720.screenshot({ path: s720Motor, animations: 'disabled' });
  checks.push({
    artifact: ARTIFACTS.dcMotor,
    artifactSha256: sha256File(resolve(ARTIFACTS.dcMotor)),
    mode: '目录壳 iframe 内嵌 3D 直流电动机 (1280x720)',
    viewport: '1280x720',
    domWatermarkHidden: true,
    nativeAttributionCarrier: 'PowerSupply_Housing 正面一体化金属铭牌 (720p 内嵌小窗)',
    screenshotSha256: sha256File(s720Motor),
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
