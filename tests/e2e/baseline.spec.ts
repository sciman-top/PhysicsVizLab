import { test, expect, type Page } from '@playwright/test';

/** 收集页面致命错误与 console error；断言外网零请求（离线不变量，docs/05 G7）。 */
async function guard(page: Page) {
  const errors: string[] = [];
  const external: string[] = [];
  page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`);
  });
  await page.route('**/*', (route) => {
    const { hostname } = new URL(route.request().url());
    if (hostname !== '127.0.0.1' && hostname !== 'localhost') {
      external.push(route.request().url());
      return route.abort();
    }
    return route.continue();
  });
  return { errors, external, assertClean: () => { expect(external).toEqual([]); expect(errors).toEqual([]); } };
}

test('baseline scene is visible and interactive on the built artifact', async ({ page }) => {
  const g = await guard(page);
  await page.goto('/');
  await expect(page.getByRole('heading', { name: '物理可视化实验室' })).toBeVisible();
  await expect(page.getByTestId('runtime-status')).toHaveText('2D baseline · READY');
  await expect(page.getByTestId('webgl-panel')).toBeVisible();
  await expect(page.getByTestId('render-status')).toContainText('WebGL2');
  await page.getByRole('slider', { name: '滑片位置' }).fill('0.75');
  await expect(page.getByText('15.00 Ω')).toBeVisible();
  const canvas = page.getByTestId('webgl-panel');
  await canvas.dragTo(canvas, { targetPosition: { x: 460, y: 120 } });
  await page.getByRole('button', { name: '复位视角' }).click();
  await expect(page.getByText('15.00 Ω')).toBeVisible();
  g.assertClean();
  await page.screenshot({ path: 'evidence/T00-baseline.png', fullPage: true });
});

test('deterministic Joule scene is reachable from the same player', async ({ page }) => {
  const g = await guard(page);
  await page.goto('/');
  await page.getByLabel('场景').selectOption('joule');
  await expect(page.getByRole('heading', { name: '焦耳热确定性二维预览' })).toBeVisible();
  await page.getByRole('slider', { name: '教学时间' }).fill('6');
  await expect(page.getByText('6.0 s')).toHaveCount(2);
  g.assertClean();
});

test('built artifact issues zero external requests across load and reload (offline CDN invariant)', async ({ page }) => {
  // 口径说明：外网全阻断 + 本地服务可用（课堂部署形态）；setOffline 会连 127.0.0.1 一起切断，不可用。
  const g = await guard(page);
  await page.goto('/');
  await expect(page.getByRole('heading', { name: '物理可视化实验室' })).toBeVisible();
  await expect(page.getByTestId('runtime-status')).toHaveText('2D baseline · READY');
  await page.reload();
  await expect(page.getByRole('heading', { name: '物理可视化实验室' })).toBeVisible();
  g.assertClean();
});
