import { test, expect, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

/**
 * Offline single-file HTML gates (ADR-041 / ADR-043).
 *
 * Verifies all same-source offline deliverables from file:// with zero network:
 *   1. Full 3-scene offline HTML (with real WebGL2 GLB).
 *   2. Lightweight no-3D offline HTML (`--lite`: zero Three.js/GLB, bundled fonts).
 *   3. Ultra-light no-3D offline HTML (`--ultra-lite`: ~320 KiB, zero Three.js/GLB/WOFF2).
 *   4. Independent classroom shell & serializable state snapshot controls.
 */
const ARTIFACT_FULL = resolve('deliverables/物理动画-离线单文件.html');
const ARTIFACT_LITE = resolve('deliverables/物理动画-轻量无3D离线版.html');
const ARTIFACT_ULTRA_LITE = resolve('deliverables/物理动画-极简无3D离线版.html');

test.beforeAll(() => {
  execFileSync('node', ['tools/media/build-offline-html.mjs'], { stdio: 'inherit', timeout: 300_000 });
  execFileSync('node', ['tools/media/build-offline-html.mjs', '--lite'], { stdio: 'inherit', timeout: 300_000 });
  execFileSync('node', ['tools/media/build-offline-html.mjs', '--ultra-lite'], { stdio: 'inherit', timeout: 300_000 });
});

/** Collect page faults and abort/count every http(s) request (offline invariant). */
async function offlineGuard(page: Page) {
  const errors: string[] = [];
  const external: string[] = [];
  page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(`console.error: ${message.text()}`);
  });
  await page.route('http://**', (route) => {
    external.push(route.request().url());
    return route.abort();
  });
  await page.route('https://**', (route) => {
    external.push(route.request().url());
    return route.abort();
  });
  return {
    assertClean: () => {
      expect(external).toEqual([]);
      expect(errors).toEqual([]);
    },
  };
}

test('full offline single-file HTML runs from file:// with zero network and a drawn GLB', async ({ page }) => {
  const g = await offlineGuard(page);
  await page.goto(`file:///${ARTIFACT_FULL.replace(/\\/g, '/')}`);

  const html = await page.content();
  expect(html).toContain('<meta name="renderer" content="webkit">');
  expect(html).toContain('<meta name="force-rendering" content="webkit">');

  const host = page.getByTestId('webgl-panel');
  await expect(host).toHaveAttribute('data-renderer-backend', 'webgl2');
  await expect(host).toHaveAttribute('data-model-loaded', 'true');
  await expect(host).toHaveAttribute('data-model-name', 'Rheostat_GLB');
  await expect(host).toHaveAttribute('data-render-evidence', 'drawn');

  // Verify classroom presentation shell toggle & control drawer collapse (ADR-042/043).
  await page.getByRole('button', { name: '课堂模式' }).click();
  await expect(page.locator('main')).toHaveAttribute('data-shell-mode', 'classroom');
  await page.getByRole('button', { name: '收起控制' }).click();
  await expect(page.locator('main')).toHaveClass(/controls-collapsed/);
  await page.getByRole('button', { name: '返回工作台' }).click();
  await expect(page.locator('main')).toHaveAttribute('data-shell-mode', 'studio');

  // Verify serializable state snapshot export/import (docs/10).
  await page.getByRole('button', { name: '状态快照' }).click();
  const snapshotArea = page.getByLabel('场景状态 JSON');
  await expect(snapshotArea).toBeVisible();
  expect(await snapshotArea.inputValue()).toContain('"sceneId": "rheostat"');
  await page.getByRole('button', { name: '关闭' }).click();

  await page.getByRole('button', { name: '焦耳热' }).click();
  await expect(page.getByRole('heading', { name: '电流热效应：热量由什么决定？' })).toBeVisible();
  await page.getByRole('button', { name: '直流电动机' }).click();
  await expect(page.getByRole('heading', { name: /直流电动机/ })).toBeVisible();

  g.assertClean();
});

test('lightweight and ultra-light no-3D offline HTMLs run from file:// with zero Three.js/GLB', async ({ page }) => {
  const ultraRaw = readFileSync(ARTIFACT_ULTRA_LITE, 'utf8');
  expect(ultraRaw).not.toContain('WebGLRenderer');
  expect(ultraRaw).not.toContain('Rheostat_GLB');
  expect(ultraRaw).not.toContain('data:font/woff2');
  expect(Buffer.byteLength(ultraRaw, 'utf8')).toBeLessThan(450 * 1024);

  for (const artifactPath of [ARTIFACT_LITE, ARTIFACT_ULTRA_LITE]) {
    const g = await offlineGuard(page);
    await page.goto(`file:///${artifactPath.replace(/\\/g, '/')}`);

    await expect(page.locator('main')).toHaveAttribute('data-build-variant', 'lite-2d');
    const litePanel = page.getByTestId('rheostat-lite-panel');
    await expect(litePanel).toHaveAttribute('data-renderer-backend', 'canvas2d-lite');
    await expect(page.getByTestId('webgl-panel')).toHaveCount(0);

    // Same-source physics still works identically in lite mode.
    await page.getByRole('slider', { name: '滑片位置' }).fill('0.5');
    await expect(page.getByText('10.00 Ω', { exact: true })).toBeVisible();

    // All three scenes switch cleanly with zero network.
    await page.getByRole('button', { name: '焦耳热' }).click();
    await expect(page.getByRole('heading', { name: '电流热效应：热量由什么决定？' })).toBeVisible();
    await page.getByRole('button', { name: '直流电动机' }).click();
    await expect(page.getByRole('heading', { name: /直流电动机/ })).toBeVisible();

    g.assertClean();
  }
});
