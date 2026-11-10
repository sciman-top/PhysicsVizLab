import { test, expect, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';

/**
 * Offline single-file HTML gate (ADR-041).
 *
 * The artifact is *generated* (gitignored, rebuilt by one command), so the
 * gate builds it here rather than trusting a stale file on disk. What this
 * proves, beyond the build script's own self-checks:
 *   - the file actually runs from file:// (no server, no network),
 *   - the real GLB is drawn through the same Stage and evidence pipeline as
 *     the multi-file build (docs/05 G2 — a black screen is not "offline works"),
 *   - lazy scene code works without any fetch (inlineDynamicImports held),
 *   - the dual-core `renderer: webkit` metas are present in the served DOM.
 *
 * The request guard differs from baseline's `guard()`: on a file:// page the
 * document itself is not routable, so we abort every http(s) request instead
 * of every non-localhost request — the artifact must issue none at all.
 */
const ARTIFACT = resolve('deliverables/物理动画-离线单文件.html');

test.beforeAll(() => {
  execFileSync('node', ['tools/media/build-offline-html.mjs'], { stdio: 'inherit', timeout: 300_000 });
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

test('offline single-file HTML runs from file:// with zero network and a drawn GLB', async ({ page }) => {
  const g = await offlineGuard(page);
  await page.goto(`file:///${ARTIFACT.replace(/\\/g, '/')}`);

  const html = await page.content();
  expect(html).toContain('<meta name="renderer" content="webkit">');
  expect(html).toContain('<meta name="force-rendering" content="webkit">');

  // Same evidence pipeline as the multi-file build: real WebGL2 context, real
  // GLB loaded and actually drawn (docs/05 G2), not merely a cleared canvas.
  const host = page.getByTestId('webgl-panel');
  await expect(host).toHaveAttribute('data-renderer-backend', 'webgl2');
  await expect(host).toHaveAttribute('data-model-loaded', 'true');
  await expect(host).toHaveAttribute('data-model-name', 'Rheostat_GLB');
  await expect(host).toHaveAttribute('data-render-evidence', 'drawn');

  // Scene switching exercises the folded-in lazy chunks — if any dynamic
  // import still needed a fetch, this would fail with the route aborted.
  await page.getByRole('button', { name: '焦耳热' }).click();
  await expect(page.getByRole('heading', { name: '电流热效应：热量由什么决定？' })).toBeVisible();
  await page.getByRole('button', { name: '直流电动机' }).click();
  await expect(page.getByRole('heading', { name: /直流电动机/ })).toBeVisible();

  g.assertClean();
});
