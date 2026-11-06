import { test, expect } from '@playwright/test';

test('baseline scene is visible and interactive', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('/');
  await expect(page.getByRole('heading', { name: '物理可视化实验室' })).toBeVisible();
  await expect(page.getByTestId('runtime-status')).toHaveText('2D baseline · READY');
  await page.getByRole('slider', { name: '滑片位置' }).fill('0.75');
  await expect(page.getByText('15.00 Ω')).toBeVisible();
  expect(errors).toEqual([]);
  await page.screenshot({ path: 'evidence/T00-baseline.png', fullPage: true });
});
