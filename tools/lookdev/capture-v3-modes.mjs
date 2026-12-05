#!/usr/bin/env node
/**
 * Capture all 6 modes of the built standalone V3 offline deliverable
 * (`deliverables/PhysicsVizLab合集/电学/滑动变阻器.html`) via file:// with all
 * external HTTP(S) requests aborted, and render a self-contained Contact Sheet
 * at `evidence/T12/S3-v3-six-modes-review.png`.
 */
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const ROOT = resolve(fileURLToPath(new URL('../..', import.meta.url)));
const ARTIFACT = resolve(ROOT, 'deliverables/PhysicsVizLab合集/电学/滑动变阻器.html');
const OUT_DIR = resolve(ROOT, 'evidence/T12');
const MODES_DIR = resolve(OUT_DIR, 'modes');
mkdirSync(MODES_DIR, { recursive: true });

function sha256(path) {
  return createHash('sha256').update(readFileSync(path)).digest('hex');
}

async function main() {
  const browser = await chromium.launch({
    headless: true,
    args: ['--use-gl=angle', '--enable-webgl', '--ignore-gpu-blocklist'],
  });
  const context = await browser.newContext({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
  const page = await context.newPage();
  const errors = [];
  const external = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`console.error: ${m.text()}`); });
  await page.route('http://**', (r) => { external.push(r.request().url()); return r.abort(); });
  await page.route('https://**', (r) => { external.push(r.request().url()); return r.abort(); });

  try {
    await page.goto(`file:///${ARTIFACT.replace(/\\/g, '/')}`, { waitUntil: 'load' });
    await page.waitForSelector('[data-testid="rheostat-v3-canvas"]', { timeout: 20_000 });
    await page.waitForTimeout(600);

    const shot = async (name) => {
      const p = join(MODES_DIR, name);
      await page.screenshot({ path: p, animations: 'disabled' });
      console.log(`[V3-MODES] captured ${name}`);
      return p;
    };

    // Mode 1: Structure
    await shot('mode1-structure.png');

    // Mode 2: Assembly (advance to step 7 — rod inserted through hollow collar)
    await page.getByRole('button', { name: '组装' }).click();
    for (let i = 0; i < 6; i += 1) {
      await page.getByRole('button', { name: '下一步 ▶' }).click();
    }
    await page.waitForTimeout(300);
    await shot('mode2-assembly.png');

    // Mode 3: Path (play briefly so runner climbs front of coil with cyan leads & progressive red highlight)
    await page.getByRole('button', { name: '电流路径' }).click();
    await page.getByRole('button', { name: '▶ 播放' }).click();
    await page.waitForTimeout(1450);
    await page.getByRole('button', { name: '❚❚ 暂停' }).click();
    await page.waitForTimeout(200);
    await shot('mode3-path.png');

    // Mode 4: Analysis (enable red active coil + big resistance badge)
    await page.getByRole('button', { name: '电阻变化' }).click();
    await page.getByRole('button', { name: /显示有效电阻及阻值/ }).click();
    await page.waitForTimeout(300);
    await shot('mode4-analysis.png');

    // Mode 5: Equiv
    await page.getByRole('button', { name: '等效' }).click();
    await page.waitForTimeout(300);
    await shot('mode5-equiv.png');

    // Mode 6: Four Connections
    await page.getByRole('button', { name: '四种接法' }).click();
    await page.waitForTimeout(300);
    await shot('mode6-quad.png');

    // Render 2x3 Contact Sheet
    const cards = [
      { file: 'mode1-structure.png', title: '模式 1 · 结构（8 标注 + 5 部件聚焦）' },
      { file: 'mode2-assembly.png', title: '模式 2 · 8 步组装（步骤 7 穿入整杆）' },
      { file: 'mode3-path.png', title: '模式 3 · 电流路径（22 匝螺旋 + 外接导线 + 贴面跑姿）' },
      { file: 'mode4-analysis.png', title: '模式 4 · 电阻变化（纯净红段 + 大字号阻值牌）' },
      { file: 'mode5-equiv.png', title: '模式 5 · 等效四格（AD / CA / BC / DB）' },
      { file: 'mode6-quad.png', title: '模式 6 · 四种接法（AD / BC / AB / CD + 电路）' },
    ];
    const cardW = 600;
    const imgH = 338;
    const labelH = 40;
    const pad = 20;
    const headerH = 82;
    const width = pad + 3 * (cardW + pad);
    const height = headerH + pad + 2 * (imgH + labelH + pad);

    const cardHtml = cards.map((c) => {
      const b64 = readFileSync(join(MODES_DIR, c.file)).toString('base64');
      return `<div style="width:${cardW}px;background:#0f1d33;border:1px solid #2b4263;border-radius:10px;overflow:hidden;">
        <img src="data:image/png;base64,${b64}" style="display:block;width:${cardW}px;height:${imgH}px;object-fit:cover;" />
        <div style="padding:9px 12px;height:${labelH}px;box-sizing:border-box;font-size:15px;font-weight:700;color:#f1f5f9;">${c.title}</div>
      </div>`;
    }).join('\n');

    await page.setViewportSize({ width, height });
    await page.setContent(`<!doctype html><html lang="zh-CN"><head><meta charset="utf-8" /></head>
      <body style="margin:0;background:#060d18;color:#e2e8f0;font-family:'Microsoft YaHei',system-ui,sans-serif;width:${width}px;height:${height}px;">
        <div style="padding:16px ${pad}px 0;height:${headerH}px;box-sizing:border-box;">
          <div style="font-size:25px;font-weight:800;color:#f8fafc;">T12 S3 · V3 滑动变阻器独立离线版（file:// 零外网 6 模式实测）</div>
          <div style="font-size:13.5px;color:#94a3b8;margin-top:6px;">文件：deliverables/PhysicsVizLab合集/电学/滑动变阻器.html · SHA-256: ${sha256(ARTIFACT).slice(0, 16)}… · 外部请求: ${external.length} · 错误: ${errors.length}</div>
        </div>
        <div style="display:grid;grid-template-columns:repeat(3,${cardW}px);gap:${pad}px;padding:${pad}px;">${cardHtml}</div>
      </body></html>`, { waitUntil: 'load' });
    const sheetPath = join(OUT_DIR, 'S3-v3-six-modes-review.png');
    await page.screenshot({ path: sheetPath });

    writeFileSync(join(OUT_DIR, 's3-six-modes-receipt.json'), JSON.stringify({
      generatedAt: new Date().toISOString(),
      artifact: 'deliverables/PhysicsVizLab合集/电学/滑动变阻器.html',
      artifactSha256: sha256(ARTIFACT),
      contactSheet: 'evidence/T12/S3-v3-six-modes-review.png',
      contactSheetSha256: sha256(sheetPath),
      externalRequests: external,
      errors,
    }, null, 2) + '\n', 'utf8');

    if (external.length > 0 || errors.length > 0) {
      throw new Error(`Offline check failed: external=${external.length}, errors=${errors.join('; ')}`);
    }
    console.log('[V3-MODES] DONE! Contact sheet written to evidence/T12/S3-v3-six-modes-review.png');
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
