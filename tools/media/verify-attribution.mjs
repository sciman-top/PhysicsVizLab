#!/usr/bin/env node
/**
 * Data-driven offline attribution & zero-external-network verification runner (ADR-056 / P1-5).
 *
 * Auto-discovers every standalone lesson from `scenes/<topic>/<slug>/scene.json`
 * via `discoverScenes()`, opens the catalog shell and every standalone HTML from
 * `file://` with all http(s) requests aborted, verifies DOM watermark presence +
 * hidden-DOM rendering stability + non-blank canvas, captures inspection PNGs to
 * `_external/attribution-shots/`, and binds SHA-256 receipts to
 * `evidence/attribution/offline-attribution-verification.json`.
 *
 * Usage:
 *   corepack pnpm verify:attribution
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { gunzipSync, inflateSync } from 'node:zlib';
import { chromium } from '@playwright/test';
import { COLLECTION_DIR, discoverScenes } from './discover-scenes.mjs';

const SHOTS_OUT = resolve('_external/attribution-shots');
const RECEIPT_PATH = resolve('evidence/attribution/offline-attribution-verification.json');
const ATTRIBUTION = JSON.parse(readFileSync(resolve('src/design/attribution.json'), 'utf-8'));
const BUILD_MANIFEST_REL = join(COLLECTION_DIR, '许可与校验', 'BUILD_SHA256.json').replaceAll('\\', '/');
const CATALOG_REL = join(COLLECTION_DIR, 'index.html').replaceAll('\\', '/');
const HIDE_CSS = [
  '.watermark, aside[aria-label="课程水印"] { display: none !important; }',
  '[data-testid="watermark"] {',
  '  display: none !important;',
  '  visibility: hidden !important;',
  '  opacity: 0 !important;',
  '  scale: 0 !important;',
  '  translate: 9999px 0 !important;',
  '  rotate: 90deg !important;',
  '  transform: scale(0) translate(9999px, 9999px) !important;',
  '  width: 0 !important;',
  '  height: 0 !important;',
  '  max-width: 0 !important;',
  '  max-height: 0 !important;',
  '  overflow: hidden !important;',
  '  filter: opacity(0) !important;',
  '  mask-image: linear-gradient(transparent, transparent) !important;',
  '  clip-path: inset(100%) !important;',
  '  content-visibility: hidden !important;',
  '  z-index: -1 !important;',
  '}',
  '.stage-content { z-index: 2147483647 !important; }',
  'canvas { position: relative !important; z-index: 2147483647 !important; }',
].join('\n');

const SCENES = discoverScenes();
const ARTIFACTS = {
  catalog: CATALOG_REL,
  ...Object.fromEntries(
    SCENES.map((scene) => [
      scene.slug,
      join(COLLECTION_DIR, scene.topicLabel, scene.fileName).replaceAll('\\', '/'),
    ]),
  ),
};

const sha256File = (absPath) => createHash('sha256').update(readFileSync(absPath)).digest('hex');
const toFileUrl = (relPath) => pathToFileURL(resolve(relPath)).href;

function assertPngScreenshot(absPath, expectedWidth, expectedHeight) {
  const buf = readFileSync(absPath);
  if (buf.byteLength < 15_000) {
    throw new Error(`Screenshot ${absPath} unexpectedly small (${buf.byteLength} B)`);
  }
  if (buf.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a') {
    throw new Error(`Screenshot ${absPath} is not a valid PNG`);
  }
  const width = buf.readUInt32BE(16);
  const height = buf.readUInt32BE(20);
  if (width !== expectedWidth || height !== expectedHeight) {
    throw new Error(`Screenshot ${absPath} size ${width}x${height} !== expected ${expectedWidth}x${expectedHeight}`);
  }
  return { bytes: buf.byteLength, width, height, sha256: createHash('sha256').update(buf).digest('hex') };
}

/**
 * Decode an 8-bit PNG screenshot in pure Node and measure luminance contrast inside
 * the hidden DOM `.watermark` bounding box, proving the GPU/Canvas-baked fallback
 * imprint actually rendered onto the framebuffer (zero performance cost in production).
 */
function assertCornerImprintRendered(absPath, rect, label, minLumRange = 12, kind = 'Hidden-DOM watermark') {
  const buf = readFileSync(absPath);
  let colorType = 6;
  const idatParts = [];
  for (let off = 8; off + 8 <= buf.length; ) {
    const len = buf.readUInt32BE(off);
    const type = buf.subarray(off + 4, off + 8).toString('latin1');
    const body = buf.subarray(off + 8, off + 8 + len);
    if (type === 'IHDR') colorType = body[9];
    else if (type === 'IDAT') idatParts.push(body);
    off += len + 12;
    if (type === 'IEND') break;
  }
  const width = buf.readUInt32BE(16);
  const height = buf.readUInt32BE(20);
  const bpp = colorType === 6 ? 4 : colorType === 2 ? 3 : 0;
  if (bpp === 0) throw new Error(`[${label}] Unsupported PNG colorType=${colorType}`);
  const raw = inflateSync(Buffer.concat(idatParts));
  const stride = width * bpp;
  const prev = new Uint8Array(stride);
  const curr = new Uint8Array(stride);
  const x0 = Math.max(0, Math.floor(rect.x));
  const x1 = Math.min(width - 1, Math.ceil(rect.x + rect.width));
  const y0 = Math.max(0, Math.floor(rect.y));
  const y1 = Math.min(height - 1, Math.ceil(rect.y + rect.height));
  let minLum = 255;
  let maxLum = 0;

  for (let y = 0; y < height; y += 1) {
    const rowOff = y * (stride + 1);
    const filter = raw[rowOff];
    for (let i = 0; i < stride; i += 1) {
      const val = raw[rowOff + 1 + i];
      const a = i >= bpp ? curr[i - bpp] : 0;
      const b = prev[i];
      const c = i >= bpp ? prev[i - bpp] : 0;
      let recon = val;
      if (filter === 1) recon = (val + a) & 0xff;
      else if (filter === 2) recon = (val + b) & 0xff;
      else if (filter === 3) recon = (val + ((a + b) >> 1)) & 0xff;
      else if (filter === 4) {
        const p = a + b - c;
        const pa = Math.abs(p - a);
        const pb = Math.abs(p - b);
        const pc = Math.abs(p - c);
        recon = (val + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c)) & 0xff;
      }
      curr[i] = recon;
    }
    if (y >= y0 && y <= y1) {
      for (let x = x0; x <= x1; x += 1) {
        const px = x * bpp;
        const lum = Math.round(0.299 * curr[px] + 0.587 * curr[px + 1] + 0.114 * curr[px + 2]);
        if (lum < minLum) minLum = lum;
        if (lum > maxLum) maxLum = lum;
      }
    }
    prev.set(curr);
  }
  const lumRange = maxLum - minLum;
  if (lumRange < minLumRange) {
    throw new Error(
      `[${label}] ${kind} region (${x0}..${x1}, ${y0}..${y1}) contrast too low (lumRange=${lumRange} < ${minLumRange})`,
    );
  }
  return lumRange;
}

function assertOfflineBundleProtected(relPath, label) {
  const html = readFileSync(resolve(relPath), 'utf-8');
  const payloadMatches = [
    ...html.matchAll(
      /<script type="application\/octet-stream" id="pvl-gz-module-\d+" data-encoding="gzip-base64"[^>]*>\s*([A-Za-z0-9+/=\s]+?)\s*<\/script>/g,
    ),
  ];
  if (payloadMatches.length === 0) {
    throw new Error(`[${label}] Expected gzip-base64 module payload (pvl-gz-module-*) in standalone HTML`);
  }
  const jsSource = payloadMatches
    .map((m) => gunzipSync(Buffer.from(m[1].replace(/\s+/g, ''), 'base64')).toString('utf-8'))
    .join('\n');
  if (!jsSource.includes('Attribution integrity check failed')) {
    throw new Error(`[${label}] Standalone JS bundle missing compiled attribution integrity codec`);
  }
  const qqDigits = String(ATTRIBUTION.author.qqGroup ?? '').replace(/\D+/g, '');
  const forbiddenPlaintext = [
    `公众号:${ATTRIBUTION.author.wechatOfficialAccount}`,
    qqDigits,
  ].filter(Boolean);
  for (const token of forbiddenPlaintext) {
    if (jsSource.includes(token)) {
      throw new Error(
        `[${label}] Standalone JS bundle still contains plaintext watermark token "${token}"`,
      );
    }
  }
  return true;
}

async function assertClosedShadowWatermarkResistsTampering(page, label) {
  const result = await page.evaluate(async () => {
    const el = document.querySelector('[data-testid="watermark"]');
    if (!el) return { ok: false, reason: 'missing before tamper' };
    if (el.shadowRoot !== null) return { ok: false, reason: 'shadowRoot unexpectedly open' };
    // Simulate DevTools tampering: inline hide + text wipe + DOM deletion
    el.setAttribute('style', 'display:none!important;opacity:0!important');
    el.textContent = '';
    el.remove();
    await new Promise((r) => setTimeout(r, 40));
    const healed = document.querySelector('[data-testid="watermark"]');
    if (!healed) return { ok: false, reason: 'not restored after remove()' };
    const cs = window.getComputedStyle(healed);
    const rect = healed.getBoundingClientRect();
    return {
      ok:
        healed.shadowRoot === null
        && cs.display !== 'none'
        && cs.visibility !== 'hidden'
        && Number(cs.opacity) >= 0.99
        && rect.width >= 40
        && rect.height >= 20,
      reason: `display=${cs.display} vis=${cs.visibility} op=${cs.opacity} box=${Math.round(rect.width)}x${Math.round(rect.height)}`,
    };
  });
  if (!result.ok) {
    throw new Error(`[${label}] Closed Shadow DOM watermark tampering resistance failed: ${result.reason}`);
  }
  return true;
}

async function assertWatermarkSurvivesExternalHideCss(page, label) {
  const state = await page.evaluate(() => {
    const el = document.querySelector('[data-testid="watermark"]');
    const canvas = document.querySelector('canvas');
    if (!el) return { visible: false, reason: 'missing' };
    const cs = window.getComputedStyle(el);
    const rect = el.getBoundingClientRect();
    const afterCanvas = canvas
      ? Boolean(canvas.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING)
      : true;
    const inViewport =
      rect.left >= 0
      && rect.top >= 0
      && rect.right <= window.innerWidth + 1
      && rect.bottom <= window.innerHeight + 1;
    const scaleOk = cs.scale === 'none' || cs.scale === '1' || cs.scale === '';
    const filterOk = cs.filter === 'none' || cs.filter === '';
    const cvOk = cs.contentVisibility !== 'hidden';
    return {
      visible:
        cs.display !== 'none'
        && cs.visibility !== 'hidden'
        && Number(cs.opacity) >= 0.99
        && cs.zIndex === '2147483647'
        && scaleOk
        && filterOk
        && cvOk
        && inViewport
        && afterCanvas
        && rect.width >= 40
        && rect.height >= 20,
      reason:
        `display=${cs.display} vis=${cs.visibility} op=${cs.opacity} z=${cs.zIndex} `
        + `scale=${cs.scale} filter=${cs.filter} cv=${cs.contentVisibility} `
        + `inViewport=${inViewport} afterCanvas=${afterCanvas} `
        + `box=${Math.round(rect.width)}x${Math.round(rect.height)}`,
    };
  });
  if (!state.visible) {
    throw new Error(`[${label}] Closed Shadow DOM watermark was defeated by external HIDE_CSS: ${state.reason}`);
  }
  return true;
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
  return { external, errors };
}

const buildManifest = JSON.parse(readFileSync(resolve(BUILD_MANIFEST_REL), 'utf-8'));
const BROWSER_ARGS = process.env.CI
  ? ['--use-gl=angle', '--use-angle=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist']
  : ['--use-gl=angle', '--enable-webgl', '--ignore-gpu-blocklist'];

const launchBrowser = () => chromium.launch({ headless: true, args: BROWSER_ARGS });

const checks = [];

// 1. Verify every discovered standalone lesson at 1920x1080 offline with DOM watermark hidden
for (const scene of SCENES) {
  const rel = ARTIFACTS[scene.slug];
  const browser = await launchBrowser();
  try {
    const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
    const page = await ctx.newPage();
    const guard = await attachOfflineGuard(page);

    console.log(`[VERIFY-ATTRIBUTION] checking ${scene.slug} -> ${rel}`);
    assertOfflineBundleProtected(rel, scene.slug);
    await page.goto(toFileUrl(rel), { waitUntil: 'load' });
    await page.locator('canvas').first().waitFor({ state: 'visible', timeout: 25_000 });
    // 3D lessons upgrade their IBL to the CC0 studio HDRI asynchronously
    // (ADR-063); wait until the final environment source is recorded so the
    // screenshot is deterministic regardless of decode speed.
    await page
      .waitForFunction(() => Boolean(document.querySelector('canvas')?.dataset?.studioEnv), undefined, {
        timeout: 8_000,
      })
      .catch(() => {});
    await page.waitForTimeout(scene.renderEngine === '3d' ? 1200 : 500);
    await assertClosedShadowWatermarkResistsTampering(page, scene.slug);
    const wmRect = await page.getByTestId('watermark').boundingBox();
    if (!wmRect || wmRect.width < 40 || wmRect.height < 20) {
      throw new Error(`[${scene.slug}] Watermark bounding box missing or unexpectedly small`);
    }
    // Inject hostile external CSS covering display/opacity/scale/translate/width/filter/
    // content-visibility/z-index; W3C `:host { ... !important }` cascade inversion inside
    // the Closed Shadow DOM must defeat every rule completely.
    await page.addStyleTag({ content: HIDE_CSS });
    await page.waitForTimeout(150);
    await assertWatermarkSurvivesExternalHideCss(page, scene.slug);

    const canvasLocator = page.locator('canvas').first();
    const canvasBox = await canvasLocator.boundingBox();
    const canvasInfo = await page.evaluate(() => {
      const c = document.querySelector('canvas');
      if (!c) return null;
      const rect = c.getBoundingClientRect();
      return { width: c.width, height: c.height, cssWidth: Math.round(rect.width), cssHeight: Math.round(rect.height) };
    });
    if (!canvasInfo || !canvasBox || canvasInfo.width === 0 || canvasInfo.height === 0) {
      throw new Error(`[${scene.slug}] Canvas failed to initialize with non-zero dimensions`);
    }

    const shotPath = join(SHOTS_OUT, `${scene.slug}-1080p-protected.png`);
    await page.screenshot({ path: shotPath });
    const shotMeta = assertPngScreenshot(shotPath, 1920, 1080);
    // Pixel-level proof that the foreground Closed Shadow DOM pill rendered crisply
    // on top of the canvas despite hostile CSS (`scale:0`, `filter:opacity(0)`,
    // `canvas { z-index: 2147483647 }`, etc.).
    const protectedWatermarkLumRange = assertCornerImprintRendered(
      shotPath,
      wmRect,
      scene.slug,
      80,
      'Protected foreground watermark',
    );

    // Independently verify the GPU/Canvas-baked corner imprint underneath the Closed
    // Shadow DOM watermark by promoting the canvas container into the browser Top Layer
    // via `popover="manual"` (only Top Layer can sit above `z-index: 2147483647` without
    // weakening or mutating the watermark guard) and checking pixel luminance contrast.
    await page.evaluate(() => {
      const c = document.querySelector('canvas');
      const host = c?.parentElement;
      if (!c || !host || typeof host.showPopover !== 'function') {
        throw new Error('Top-layer Popover API unavailable; cannot independently verify underlying canvas imprint');
      }
      const rect = c.getBoundingClientRect();
      host.setAttribute('popover', 'manual');
      Object.assign(host.style, {
        position: 'fixed',
        inset: 'auto',
        left: `${rect.left}px`,
        top: `${rect.top}px`,
        width: `${rect.width}px`,
        height: `${rect.height}px`,
        margin: '0',
        padding: '0',
        border: '0',
        background: 'transparent',
        overflow: 'hidden',
      });
      host.showPopover();
    });
    await page.waitForTimeout(150);
    const canvasShotPath = join(SHOTS_OUT, `${scene.slug}-1080p-canvas-imprint.png`);
    await page.screenshot({ path: canvasShotPath });
    assertPngScreenshot(canvasShotPath, 1920, 1080);
    const cornerImprintLumRange = assertCornerImprintRendered(canvasShotPath, wmRect, scene.slug);

    if (guard.external.length > 0 || guard.errors.length > 0) {
      throw new Error(`[${scene.slug}] Offline guard failed: external=${guard.external.length}, errors=${guard.errors.join(' | ')}`);
    }

    checks.push({
      id: `${scene.slug}-standalone-1080p`,
      artifact: rel,
      renderEngine: scene.renderEngine,
      encodedModuleVerified: true,
      closedShadowDomVerified: true,
      domSelfHealed: true,
      survivedExternalHideCss: true,
      protectedWatermarkLumRange,
      cornerImprintLumRange,
      canvas: canvasInfo,
      externalRequests: 0,
      consoleErrors: 0,
      screenshot: shotMeta,
      status: 'VERIFIED',
    });
    await ctx.close();
  } finally {
    await browser.close();
  }
}

// 2. Verify catalog index.html opens first discovered lesson inside embedded iframe at 1280x720
{
  const browser = await launchBrowser();
  try {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
    const page = await ctx.newPage();
    const guard = await attachOfflineGuard(page);

    await page.goto(toFileUrl(CATALOG_REL), { waitUntil: 'load' });
    const firstScene = SCENES[0];
    await page.locator('.card', { hasText: firstScene.label }).getByRole('button', { name: '打开动画' }).click();
    const iframe = page.locator('iframe');
    await iframe.waitFor({ state: 'visible', timeout: 15_000 });
    const frame = page.frameLocator('iframe');
    await frame.locator('canvas').first().waitFor({ state: 'visible', timeout: 25_000 });
    await page.waitForTimeout(800);

    const shotPath = join(SHOTS_OUT, 'catalog-embed-720p.png');
    await page.screenshot({ path: shotPath });
    const shotMeta = assertPngScreenshot(shotPath, 1280, 720);

    if (guard.external.length > 0 || guard.errors.length > 0) {
      throw new Error(`[catalog-embed] Offline guard failed: external=${guard.external.length}, errors=${guard.errors.join(' | ')}`);
    }

    checks.push({
      id: 'catalog-iframe-embed-720p',
      artifact: CATALOG_REL,
      embeddedScene: firstScene.slug,
      externalRequests: 0,
      consoleErrors: 0,
      screenshot: shotMeta,
      status: 'VERIFIED',
    });
    await ctx.close();
  } finally {
    await browser.close();
  }
}

const receipt = {
  schemaVersion: '2.0',
  generatedAt: new Date().toISOString(),
  buildManifest: {
    path: BUILD_MANIFEST_REL,
    sha256: sha256File(resolve(BUILD_MANIFEST_REL)),
    builtAt: buildManifest.builtAt ?? null,
    gitCommit: buildManifest.gitHead ?? buildManifest.gitCommit ?? null,
    gitDirty: buildManifest.gitDirty ?? null,
  },
  artifacts: Object.fromEntries(
    Object.entries(ARTIFACTS).map(([key, rel]) => [
      key,
      { path: rel, sha256: sha256File(resolve(rel)) },
    ]),
  ),
  checks,
  status: 'VERIFIED',
};

writeFileSync(RECEIPT_PATH, `${JSON.stringify(receipt, null, 2)}\n`, 'utf-8');
console.log(
  `[VERIFY-ATTRIBUTION] PASSED · ${checks.length} checks (${SCENES.length} lessons + catalog) `
  + `bound to ${BUILD_MANIFEST_REL} -> ${RECEIPT_PATH}`,
);
