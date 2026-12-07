#!/usr/bin/env node
/**
 * Reproducible offline screenshot + .docx pipeline for the electricity trio review:
 *   docs/reviews/electricity-animations-review.md
 *     -> docs/初中物理电学三款交互动画特点与教学评介.docx
 *
 * Captures 2x screenshots directly from built offline single-file HTMLs under
 * `deliverables/PhysicsVizLab合集/电学/` with all external HTTP(S) aborted,
 * caches intermediate frames under gitignored `.tools/docs-review/electricity/`,
 * and invokes `tools/docs/build-review-docx.py`.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium } from '@playwright/test';

const ROOT = resolve(fileURLToPath(new URL('../..', import.meta.url)));
const WORK_DIR = resolve(ROOT, '.tools/docs-review/electricity');
const SHOTS_DIR = join(WORK_DIR, 'shots');
const VERIFY_DIR = join(WORK_DIR, 'verify');

const RHEOSTAT_HTML = resolve(ROOT, 'deliverables/PhysicsVizLab合集/电学/滑动变阻器.html');
const JOULE_HTML = resolve(ROOT, 'deliverables/PhysicsVizLab合集/电学/焦耳定律.html');
const MOTOR_HTML = resolve(ROOT, 'deliverables/PhysicsVizLab合集/电学/直流电动机.html');

const MD_SOURCE = resolve(ROOT, 'docs/reviews/electricity-animations-review.md');
const FIGS_SPEC = resolve(ROOT, 'tools/docs/electricity-figs.json');
const DOCX_BUILDER = resolve(ROOT, 'tools/docs/build-review-docx.py');
const OUT_DOCX = resolve(ROOT, 'docs/初中物理电学三款交互动画特点与教学评介.docx');

function toFileUrl(filePath, query = '') {
  const base = pathToFileURL(filePath).href;
  return query ? `${base}?${query}` : base;
}

async function captureShots() {
  for (const artifact of [RHEOSTAT_HTML, JOULE_HTML, MOTOR_HTML]) {
    if (!existsSync(artifact)) {
      throw new Error(`Missing deliverable: ${artifact}. Run "corepack pnpm build:deliverables" first.`);
    }
  }
  mkdirSync(SHOTS_DIR, { recursive: true });

  const browser = await chromium.launch({
    headless: true,
    args: ['--use-gl=angle', '--enable-webgl', '--ignore-gpu-blocklist'],
  });
  const context = await browser.newContext({
    viewport: { width: 1600, height: 900 },
    deviceScaleFactor: 2,
  });
  const externalUrls = [];
  await context.route('http://**', (r) => { externalUrls.push(r.request().url()); return r.abort(); });
  await context.route('https://**', (r) => { externalUrls.push(r.request().url()); return r.abort(); });

  try {
    // 1. 滑动变阻器
    {
      const page = await context.newPage();
      await page.goto(toFileUrl(RHEOSTAT_HTML, 'mode=analysis&conn=AD&p=0.65&xray=true'), { waitUntil: 'load' });
      await page.waitForSelector('[data-testid="rheostat-v3-canvas"]', { timeout: 20_000 });
      await page.waitForTimeout(700);
      await page.getByRole('button', { name: /显示有效电阻/ }).click();
      await page.waitForTimeout(400);
      await page.screenshot({ path: join(SHOTS_DIR, 'rheostat_analysis_xray.png') });

      await page.getByRole('button', { name: '四种接法' }).click();
      await page.waitForTimeout(300);
      const quadRange = page.locator('footer input[type="range"]').first();
      await quadRange.fill('72');
      await quadRange.dispatchEvent('input');
      await quadRange.dispatchEvent('change');
      await page.waitForTimeout(400);
      await page.screenshot({ path: join(SHOTS_DIR, 'rheostat_quad.png') });
      await page.close();
    }

    // 2. 焦耳定律
    for (const [query, filename] of [
      ['I=1.0&R=2&tracer=true&speed=1', 'joule_low.png'],
      ['I=3.0&R=8&tracer=true&speed=1', 'joule_high.png'],
    ]) {
      const page = await context.newPage();
      await page.goto(toFileUrl(JOULE_HTML, query), { waitUntil: 'load' });
      await page.waitForSelector('canvas', { timeout: 20_000 });
      await page.waitForTimeout(1700);
      await page.getByRole('button', { name: '暂停' }).click();
      await page.waitForTimeout(200);
      await page.screenshot({ path: join(SHOTS_DIR, filename) });
      await page.close();
    }

    // 3. 直流电动机
    for (const [query, steps, filename] of [
      ['mode=commutator&B=true&I=true&F=true&xray=true', 2, 'motor_vectors_xray.png'],
      ['mode=basic&B=true&I=true&F=true&xray=true', 10, 'motor_basic_150_xray.png'],
      ['mode=commutator&B=true&I=true&F=true&xray=true', 10, 'motor_comm_150_xray.png'],
    ]) {
      const page = await context.newPage();
      await page.goto(toFileUrl(MOTOR_HTML, query), { waitUntil: 'load' });
      await page.waitForSelector('canvas', { timeout: 20_000 });
      await page.waitForTimeout(900);
      const stepBtn = page.getByRole('button', { name: '步进' });
      for (let i = 0; i < steps; i += 1) {
        await stepBtn.click();
        await page.waitForTimeout(90);
      }
      await page.waitForTimeout(450);
      await page.screenshot({ path: join(SHOTS_DIR, filename) });
      await page.close();
    }
  } finally {
    await browser.close();
  }

  if (externalUrls.length > 0) {
    throw new Error(`Unexpected external requests during offline capture: ${externalUrls.join(', ')}`);
  }
  console.log(`[capture-electricity-review] 7 offline shots captured -> ${SHOTS_DIR}`);
}

async function main() {
  const skipCapture = process.argv.includes('--skip-capture');
  if (!skipCapture) {
    await captureShots();
  }
  const py = spawnSync(
    'python',
    [
      DOCX_BUILDER,
      '--md', MD_SOURCE,
      '--out', OUT_DOCX,
      '--resource-path', WORK_DIR,
      '--figs-spec', FIGS_SPEC,
      '--shots-dir', SHOTS_DIR,
      '--header', '直击初中电学三类“看不见”——三款离线交互物理动画特点与教学评介',
      '--verify-pdf', VERIFY_DIR,
    ],
    { stdio: 'inherit', cwd: ROOT },
  );
  if (py.status !== 0) {
    process.exit(py.status ?? 1);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
