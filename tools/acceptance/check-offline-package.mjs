#!/usr/bin/env node
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';

const root = resolve(import.meta.dirname, '..', '..');
const url = process.argv[2];
if (!url) {
  console.error('Usage: node tools/acceptance/check-offline-package.mjs http://127.0.0.1:PORT/');
  process.exit(1);
}

const output = resolve(root, 'evidence/T08');
mkdirSync(output, { recursive: true });
const browser = await chromium.launch({ channel: 'msedge', headless: true });
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
const external = [];
const errors = [];
const failedRequests = [];
page.on('pageerror', (error) => errors.push(error.message));
page.on('console', (message) => {
  if (message.type() === 'error') errors.push(message.text());
});
page.on('requestfailed', (request) => {
  failedRequests.push(`${request.url()} :: ${request.failure()?.errorText ?? 'unknown'}`);
});
await page.route('**/*', (route) => {
  const hostname = new URL(route.request().url()).hostname;
  if (hostname !== '127.0.0.1' && hostname !== 'localhost') {
    external.push(route.request().url());
    return route.abort();
  }
  return route.continue();
});

await page.goto(url, { waitUntil: 'networkidle' });
const host = page.getByTestId('webgl-panel');
try {
  await host.waitFor({ timeout: 15_000 });
  await page.waitForFunction(() => {
    const element = document.querySelector('[data-testid="webgl-panel"]');
    return element?.getAttribute('data-model-loaded') === 'true'
      && element?.getAttribute('data-render-evidence') === 'drawn';
  }, undefined, { timeout: 30_000 });
} catch (error) {
  await page.screenshot({ path: resolve(output, 'offline-package-failure.png'), fullPage: true });
  console.error(JSON.stringify({ error: String(error), url: page.url(), errors, failedRequests }, null, 2));
  await browser.close();
  process.exit(1);
}
await page.getByRole('slider', { name: '滑片位置' }).fill('0.72');
const result = await host.evaluate((element) => ({
  backend: element.dataset.rendererBackend,
  modelLoaded: element.dataset.modelLoaded,
  modelName: element.dataset.modelName,
  meshCount: element.dataset.meshCount,
  pixelEvidence: element.dataset.renderEvidence,
}));
await page.getByRole('button', { name: /四格比较/ }).click();
await page.getByLabel('同步滑片位置').fill('0.72');
await page.screenshot({ path: resolve(output, 'offline-package.png'), fullPage: true });
await page.getByRole('button', { name: '直流电动机' }).click();
await page.getByTestId('motor-canvas').waitFor();
await page.getByRole('button', { name: '运行' }).click();
await page.getByRole('button', { name: '暂停' }).waitFor();
await page.getByRole('button', { name: '暂停' }).click();
await page.screenshot({ path: resolve(output, 'offline-package-motor.png'), fullPage: true });
await page.getByRole('button', { name: '焦耳热' }).click();
await page.getByRole('slider', { name: '电流' }).fill('2');
await page.getByRole('slider', { name: '电阻' }).fill('5');
await page.screenshot({ path: resolve(output, 'offline-package-joule.png'), fullPage: true });
await browser.close();

if (external.length || errors.length || result.backend !== 'webgl2'
  || result.modelLoaded !== 'true' || result.pixelEvidence !== 'drawn') {
  console.error(JSON.stringify({ result, external, errors }, null, 2));
  process.exit(1);
}
console.log(JSON.stringify({ result, external, errors }, null, 2));
