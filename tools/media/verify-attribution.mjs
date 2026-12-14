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
import { chromium } from '@playwright/test';
import { COLLECTION_DIR, discoverScenes } from './discover-scenes.mjs';

const SHOTS_OUT = resolve('_external/attribution-shots');
const RECEIPT_PATH = resolve('evidence/attribution/offline-attribution-verification.json');
const BUILD_MANIFEST_REL = join(COLLECTION_DIR, '许可与校验', 'BUILD_SHA256.json').replaceAll('\\', '/');
const CATALOG_REL = join(COLLECTION_DIR, 'index.html').replaceAll('\\', '/');
const HIDE_CSS = '.watermark, aside[aria-label="课程水印"] { display: none !important; }';

const SCENES = discoverScenes();
const ARTIFACTS = {
  catalog: CATALOG_REL,
  ...Object.fromEntries(
    SCENES.map((scene) => [
      scene.slug,
      join(COLLECTION_DIR, scene.topicLabel, `${scene.label}.html`).replaceAll('\\', '/'),
    ]),
  ),
};

const sha256File = (absPath) => createHash('sha256').update(readFileSync(absPath)).digest('hex');
const toFileUrl = (relPath) => `file:///${resolve(relPath).replace(/\\/g, '/')}`;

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
    await page.addStyleTag({ content: HIDE_CSS });
    await page.waitForTimeout(200);
    await assertDomWatermarkHidden(page, scene.slug);

    const canvasInfo = await page.evaluate(() => {
      const c = document.querySelector('canvas');
      if (!c) return null;
      const rect = c.getBoundingClientRect();
      return { width: c.width, height: c.height, cssWidth: Math.round(rect.width), cssHeight: Math.round(rect.height) };
    });
    if (!canvasInfo || canvasInfo.width === 0 || canvasInfo.height === 0) {
      throw new Error(`[${scene.slug}] Canvas failed to initialize with non-zero dimensions`);
    }

    const shotPath = join(SHOTS_OUT, `${scene.slug}-1080p-hidden-dom.png`);
    await page.screenshot({ path: shotPath });
    const shotMeta = assertPngScreenshot(shotPath, 1920, 1080);

    if (guard.external.length > 0 || guard.errors.length > 0) {
      throw new Error(`[${scene.slug}] Offline guard failed: external=${guard.external.length}, errors=${guard.errors.join(' | ')}`);
    }

    checks.push({
      id: `${scene.slug}-standalone-1080p`,
      artifact: rel,
      renderEngine: scene.renderEngine,
      domWatermarkHidden: true,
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
    gitCommit: buildManifest.gitCommit ?? null,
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
