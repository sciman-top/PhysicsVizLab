#!/usr/bin/env node
// Controlled field acceptance for a freshly extracted offline release.
//
// Why a second script: `check-offline-package.mjs` proves that the package
// boots with no network and renders the model. That is G7's "first frame"
// requirement. It does not prove the classroom controls added in 0.3.2 work
// *inside the packaged artifact* — and a control that only works against `dist`
// is exactly the kind of gap that ships broken.
//
// Usage: node tools/acceptance/check-offline-controls.mjs http://127.0.0.1:PORT/
// Exit:  0 all classroom controls usable | 1 any check failed
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';

const root = resolve(import.meta.dirname, '..', '..');
const url = process.argv[2];
if (!url) {
  console.error('Usage: node tools/acceptance/check-offline-controls.mjs http://127.0.0.1:PORT/');
  process.exit(1);
}

const output = resolve(root, 'evidence/T08');
mkdirSync(output, { recursive: true });

const browser = await chromium.launch({ channel: 'msedge', headless: true });
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
const external = [];
const errors = [];
page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
page.on('console', (message) => { if (message.type() === 'error') errors.push(`console.error: ${message.text()}`); });
await page.route('**/*', (route) => {
  const hostname = new URL(route.request().url()).hostname;
  if (hostname !== '127.0.0.1' && hostname !== 'localhost') {
    external.push(route.request().url());
    return route.abort();
  }
  return route.continue();
});

const checks = [];
const record = (name, passed, detail) => checks.push({ name, passed, detail });
const run = async (name, body) => {
  try {
    const detail = await body();
    record(name, true, detail ?? null);
  } catch (error) {
    record(name, false, String(error).split('\n')[0]);
  }
};

const expect = (condition, message) => { if (!condition) throw new Error(message); };

await page.goto(url, { waitUntil: 'networkidle' });
await page.waitForFunction(() => document.querySelector('[data-testid="webgl-panel"]')?.getAttribute('data-model-loaded') === 'true', undefined, { timeout: 30_000 });

await run('全屏（PRD F07）', async () => {
  const supported = await page.evaluate(() => Boolean(document.fullscreenEnabled));
  if (!supported) return 'SKIPPED: document.fullscreenEnabled=false';
  await page.getByRole('button', { name: /全屏/ }).click();
  await page.waitForFunction(() => Boolean(document.fullscreenElement), undefined, { timeout: 5_000 });
  const entered = await page.evaluate(() => Boolean(document.fullscreenElement));
  await page.getByRole('button', { name: '退出全屏' }).click();
  await page.waitForFunction(() => !document.fullscreenElement, undefined, { timeout: 5_000 });
  await page.screenshot({ path: resolve(output, 'offline-fullscreen.png'), fullPage: true });
  return `entered=${entered}, exited=true`;
});

await run('水印三行（docs/01）', async () => {
  const text = await page.getByTestId('watermark').innerText();
  for (const line of ['广州番禺王耀强', '公众号:sciman逸居', '初中物理教研”Q群:323728546']) {
    expect(text.includes(line), `missing watermark line: ${line}`);
  }
  await page.getByRole('checkbox', { name: '水印', exact: true }).uncheck();
  await page.waitForFunction(() => !document.querySelector('[data-testid="watermark"]'), undefined, { timeout: 5_000 });
  await page.getByRole('checkbox', { name: '水印', exact: true }).check();
  return 'shows 3 lines, hides and restores';
});

await run('键盘可达（docs/04）', async () => {
  await page.getByRole('button', { name: '焦耳热' }).click();
  await page.getByRole('slider', { name: '教学时间' }).fill('4');
  await page.locator('body').click({ position: { x: 5, y: 5 } });
  await page.keyboard.press('ArrowRight');
  const advanced = await page.locator('.state-facts div').filter({ hasText: '时间' }).locator('dd').innerText();
  expect(advanced === '4.5 s', `ArrowRight expected 4.5 s, got ${advanced}`);
  await page.keyboard.press('Space');
  await page.getByRole('button', { name: '暂停' }).waitFor({ timeout: 5_000 });
  await page.keyboard.press('Space');
  return 'arrows step, space toggles play';
});

await run('教学时钟状态重建（F05）', async () => {
  await page.getByRole('slider', { name: '教学时间' }).fill('6');
  const energy = page.locator('.state-facts div').filter({ hasText: '焦耳热' }).locator('dd');
  const atSix = await energy.innerText();
  await page.getByRole('slider', { name: '教学时间' }).fill('11');
  await page.getByRole('slider', { name: '教学时间' }).fill('6');
  const again = await energy.innerText();
  expect(again === atSix, `state diverged: ${atSix} vs ${again}`);
  return `${atSix} rebuilt identically`;
});

await run('焦耳热 I/R 参数化（F02）', async () => {
  await page.getByRole('slider', { name: '教学时间' }).fill('10');
  await page.getByRole('slider', { name: '电阻' }).fill('4');
  const doubled = await page.locator('.state-facts div').filter({ hasText: '焦耳热' }).locator('dd').innerText();
  expect(doubled === '40.0 J', `R 2->4 at t=10 expected 40.0 J, got ${doubled}`);
  return 'Q doubles with R at fixed t';
});

await run('变阻器触点同步（G3）', async () => {
  await page.getByRole('button', { name: '滑动变阻器' }).click();
  // Switching scenes remounts HelixCanvas: the panel exists immediately but
  // data-render-evidence is only written after the GLB finishes loading. Wait on
  // the attribute itself, not on element presence, or this check races the load.
  await page.waitForFunction(
    () => document.querySelector('[data-testid="webgl-panel"]')?.getAttribute('data-model-loaded') === 'true',
    undefined,
    { timeout: 30_000 },
  );
  await page.waitForFunction(
    () => document.querySelector('[data-testid="webgl-panel"]')?.getAttribute('data-render-evidence') !== null,
    undefined,
    { timeout: 30_000 },
  );
  for (const p of ['0.25', '0.75']) {
    await page.getByRole('slider', { name: '滑片位置' }).fill(p);
    // The highlight end is snapped to a top-of-coil crossing, so the tracked
    // point's world Y must stay at +radius rather than the coil underside.
    const evidence = await page.getByTestId('webgl-panel').getAttribute('data-render-evidence');
    expect(evidence === 'drawn', `p=${p}: render evidence ${evidence}`);
    const coverage = await page.getByTestId('webgl-panel').getAttribute('data-evidence-coverage');
    expect(Number(coverage) > 0, `p=${p}: coverage ${coverage}`);
  }
  return 'p=0.25 and p=0.75 stay drawn with non-zero coverage';
});

await run('四格与迁移挑战', async () => {
  await page.getByRole('button', { name: /四格比较/ }).click();
  const cards = await page.locator('.compare-card').count();
  expect(cards === 4, `expected 4 compare cards, got ${cards}`);
  const footnote = await page.locator('.section-footnote').innerText();
  expect(footnote.includes('A+D') && footnote.includes('等效'), 'equivalence note missing');
  await page.getByRole('button', { name: /迁移挑战/ }).click();
  await page.getByRole('button', { name: '移到 B 端' }).click();
  await page.getByRole('button', { name: '检查答案' }).click();
  await page.getByText('判断正确').waitFor({ timeout: 5_000 });
  await page.screenshot({ path: resolve(output, 'offline-controls.png'), fullPage: true });
  return '4 panels + equivalence note + challenge';
});

await browser.close();

const failed = checks.filter((check) => !check.passed);
const report = {
  url,
  capturedAt: new Date().toISOString(),
  externalRequests: external,
  consoleErrors: errors,
  checks,
  verdict: failed.length === 0 && external.length === 0 && errors.length === 0 ? 'PASS' : 'FAIL',
};
writeFileSync(resolve(output, 'offline-controls.json'), JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify(report, null, 2));
process.exit(report.verdict === 'PASS' ? 0 : 1);
