import { test, expect, type Page } from '@playwright/test';

/**
 * Unified single-track multi-scene web E2E baseline (ADR-056 / P1-6).
 *
 * Verifies every auto-discovered physics lesson in the built `dist/` app with
 * all external network requests aborted (zero-CDN invariant).
 */
async function guard(page: Page) {
  const errors: string[] = [];
  const external: string[] = [];
  page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(`console.error: ${message.text()}`);
  });
  await page.route('**/*', (route) => {
    const { hostname } = new URL(route.request().url());
    if (hostname !== '127.0.0.1' && hostname !== 'localhost') {
      external.push(route.request().url());
      return route.abort();
    }
    return route.continue();
  });
  return {
    assertClean: () => {
      expect(external).toEqual([]);
      expect(errors).toEqual([]);
    },
  };
}

test('3D rheostat loads by default with all six modes and zero external requests', async ({ page }) => {
  const g = await guard(page);
  await page.goto('/');

  await expect(page.getByTestId('rheostat-v3-lesson')).toBeVisible();
  for (const label of ['结构', '组装', '电流路径', '电阻变化', '等效', '四种接法']) {
    await expect(page.getByRole('button', { name: label })).toBeVisible();
  }
  await expect(page.getByTestId('rheostat-v3-canvas')).toBeVisible();

  await page.getByRole('button', { name: '组装' }).click();
  await expect(page.getByText(/步骤 1/)).toBeVisible();
  g.assertClean();
});

test('Joule Drude 2D lesson updates P = I^2 R interactively', async ({ page }) => {
  const g = await guard(page);
  await page.goto('/');
  await page.getByRole('button', { name: '焦耳定律' }).click();

  await expect(page.getByTestId('joule-boundary-hint')).toBeVisible();
  const power = page.getByLabel('电热功率');
  await page.getByRole('slider', { name: '电流' }).fill('2');
  await page.getByRole('slider', { name: '电阻' }).fill('5');
  await expect(power).toContainText('20.0');

  await page.getByRole('slider', { name: '电流' }).fill('3');
  await expect(power).toContainText('45.0');
  g.assertClean();
});

test('3D DC motor lesson switches commutation modes and B/I/F layers cleanly', async ({ page }) => {
  const g = await guard(page);
  await page.goto('/');
  await page.getByRole('button', { name: '直流电动机' }).click();

  await expect(page.getByTestId('motor-phase-hint')).toBeVisible();
  await expect(page.locator('canvas').first()).toBeVisible();

  await page.getByRole('button', { name: '运行' }).click();
  await expect(page.getByRole('button', { name: '暂停' })).toBeVisible();
  await page.getByRole('button', { name: '暂停' }).click();

  await page.getByRole('button', { name: '无换向器', exact: true }).click();
  await page.getByRole('button', { name: '换接演示', exact: true }).click();
  await page.getByRole('button', { name: '有换向器', exact: true }).click();

  await page.getByLabel('反转磁极').check();
  await page.getByLabel('反转电源').check();
  g.assertClean();
});

test('Convex lens 2D lesson renders optical bench, presets, and boundary hint', async ({ page }) => {
  const g = await guard(page);
  await page.goto('/');
  await page.getByRole('button', { name: '凸透镜成像' }).click();

  await expect(page.getByTestId('convex-lens-boundary-hint')).toBeVisible();
  await expect(page.locator('canvas').first()).toBeVisible();
  await page.getByRole('button', { name: /放大镜/ }).click();
  g.assertClean();
});

test('catalog modal (Ctrl+K) searches scenes and watermark toggle persists across reloads', async ({ page }) => {
  const g = await guard(page);
  await page.goto('/');

  await page.getByRole('button', { name: '目录' }).click();
  await expect(page.getByRole('dialog', { name: '动画目录与快速检索' })).toBeVisible();
  await page.getByLabel('搜索动画').fill('光学');
  await expect(page.locator('.catalog-card')).toHaveCount(1);
  await page.locator('.catalog-card').first().click();
  await expect(page.getByTestId('convex-lens-boundary-hint')).toBeVisible();

  const watermark = page.getByTestId('watermark');
  await expect(watermark).toBeVisible();
  await expect(watermark).toContainText('广州番禺王耀强');
  await expect(watermark).toContainText('公众号:sciman逸居');
  await expect(watermark).toContainText('初中物理教研”Q群:323728546');

  const toggle = page.getByRole('checkbox', { name: '水印', exact: true });
  await toggle.uncheck();
  await expect(watermark).toBeHidden();

  await page.reload();
  await expect(page.getByTestId('watermark')).toBeHidden();
  await page.getByRole('checkbox', { name: '水印', exact: true }).check();
  await expect(page.getByTestId('watermark')).toBeVisible();
  g.assertClean();
});

test('URL query presets deep-link directly to target physics states and experiment recorder captures rows', async ({ page }) => {
  const g = await guard(page);

  await page.goto('/?scene=joule&I=3&R=4');
  await expect(page.getByLabel('电热功率')).toContainText('36.0');

  await page.getByTestId('record-data-btn').click();
  // Non-blocking capture: modal stays closed so teachers can log multiple points smoothly
  await expect(page.getByTestId('experiment-data-modal')).toHaveCount(0);
  await page.getByRole('slider', { name: '电流' }).fill('4');
  await page.getByTestId('record-data-btn').click();
  await page.getByTestId('toggle-data-table-btn').click();
  const modal = page.getByTestId('experiment-data-modal');
  await expect(modal).toBeVisible();
  await expect(modal.locator('tbody tr')).toHaveCount(2);
  await expect(modal).toContainText('36.0');
  await expect(modal).toContainText('64.0');
  await modal.getByRole('button', { name: '再记一组' }).click();
  await expect(modal.locator('tbody tr')).toHaveCount(3);
  await modal.getByRole('button', { name: '关闭' }).click();

  await page.goto('/?scene=rheostat&mode=path&conn=BC&p=0.25');
  await expect(page.getByTestId('rheostat-v3-lesson')).toHaveAttribute('data-v3-mode', 'path');

  await page.goto('/?scene=convex-lens&f=10&u=6');
  await expect(page.getByTestId('convex-lens-boundary-hint')).toBeVisible();
  await expect(page.getByRole('slider', { name: '物距' })).toHaveValue('6');

  g.assertClean();
});
