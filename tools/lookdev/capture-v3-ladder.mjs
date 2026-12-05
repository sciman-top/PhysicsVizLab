#!/usr/bin/env node
/**
 * S2 Single-Variable Look-Dev Ladder Capture & Performance Bench (ADR-042 / T12).
 *
 * Captures 1920x1080 real Chromium WebGL2 screenshots for:
 *   - Visual references: current collection HTML (`deliverables/PhysicsVizLab合集/电学/滑动变阻器.html`)
 *     and legacy split-rod GLB (`assets/models/rheostat.glb`).
 *   - Single-variable ladder: A1 geometry -> A2 material ownership -> B1 studio IBL ->
 *     B2 ground plane vs contact shadow -> C tone-mapping 4 arms (exp=1.0) + repo ref (ACES 1.08).
 *   - Slider contact close-ups (left/mid/right) + continuous drag verification.
 *   - D1 pixelCap / D2 ondemand / D3 context-loss recovery / D4 native GTAOPass bench.
 *   - Self-contained Contact Sheet PNGs rendered by the same Chromium instance.
 *
 * Outputs exclusively to `evidence/T12/` without touching formal assets or approvals.
 */
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const ROOT = resolve(fileURLToPath(new URL('../..', import.meta.url)));
const DIST_DIR = resolve(ROOT, 'dist');
const OUT_DIR = resolve(ROOT, 'evidence/T12');
const FRAMES_DIR = resolve(OUT_DIR, 'frames');
const COLLECTION_BASELINE = resolve(ROOT, 'deliverables/PhysicsVizLab合集/电学/滑动变阻器.html');

mkdirSync(FRAMES_DIR, { recursive: true });

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.glb': 'model/gltf-binary',
  '.woff2': 'font/woff2',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.json': 'application/json; charset=utf-8',
};

function startDistServer() {
  return new Promise((resolveServer) => {
    const server = createServer((req, res) => {
      const urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
      const rel = urlPath === '/' ? 'index.html' : urlPath.replace(/^\/+/, '');
      const full = resolve(DIST_DIR, rel);
      if (!full.startsWith(DIST_DIR) || !existsSync(full) || statSync(full).isDirectory()) {
        res.writeHead(404);
        res.end('Not Found');
        return;
      }
      res.writeHead(200, { 'Content-Type': MIME[extname(full)] || 'application/octet-stream' });
      res.end(readFileSync(full));
    });
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolveServer({ server, baseUrl: `http://127.0.0.1:${addr.port}` });
    });
  });
}

function sha256File(filePath) {
  return createHash('sha256').update(readFileSync(filePath)).digest('hex');
}

async function captureLookDevShot(page, baseUrl, query, filename) {
  const errors = [];
  const onErr = (err) => errors.push(`pageerror: ${err.message}`);
  const onConsole = (msg) => {
    if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`);
  };
  page.on('pageerror', onErr);
  page.on('console', onConsole);
  try {
    const url = `${baseUrl}/?lookdev=rheostat-v3&${query}`;
    await page.goto(url, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => Boolean(window.__pvl_lookdev && (window.__pvl_lookdev.ready || window.__pvl_lookdev.error)), {
      timeout: 30_000,
    });
    const stats = await page.evaluate(() => window.__pvl_lookdev.getStats());
    if (stats.error) throw new Error(`Look-dev error on ${filename}: ${stats.error}`);
    await page.waitForTimeout(150);
    const outPath = join(FRAMES_DIR, filename);
    await page.screenshot({ path: outPath, animations: 'disabled' });
    return {
      file: `evidence/T12/frames/${filename}`,
      query,
      sha256: sha256File(outPath),
      stats,
      errors,
    };
  } finally {
    page.off('pageerror', onErr);
    page.off('console', onConsole);
  }
}

async function renderContactSheet(page, title, subtitle, cards, outFilename) {
  const cols = 3;
  const cardW = 600;
  const imgH = 338;
  const labelH = 52;
  const pad = 20;
  const headerH = 92;
  const rows = Math.ceil(cards.length / cols);
  const width = pad + cols * (cardW + pad);
  const height = headerH + pad + rows * (imgH + labelH + pad);

  const cardHtml = cards.map((card) => {
    const b64 = readFileSync(join(FRAMES_DIR, card.filename)).toString('base64');
    return `
      <div style="width:${cardW}px;background:#0f1d33;border:1px solid #2b4263;border-radius:10px;overflow:hidden;">
        <img src="data:image/png;base64,${b64}" style="display:block;width:${cardW}px;height:${imgH}px;object-fit:cover;" />
        <div style="padding:8px 12px;height:${labelH}px;box-sizing:border-box;">
          <div style="font-size:15px;font-weight:700;color:#f1f5f9;">${card.title}</div>
          <div style="font-size:12px;color:#94a3b8;margin-top:2px;">${card.note}</div>
        </div>
      </div>`;
  }).join('\n');

  const html = `<!doctype html>
  <html lang="zh-CN"><head><meta charset="utf-8" /></head>
  <body style="margin:0;background:#060d18;color:#e2e8f0;font-family:'Microsoft YaHei',system-ui,sans-serif;width:${width}px;height:${height}px;">
    <div style="padding:18px ${pad}px 0;height:${headerH}px;box-sizing:border-box;">
      <div style="font-size:26px;font-weight:800;color:#f8fafc;">${title}</div>
      <div style="font-size:14px;color:#94a3b8;margin-top:6px;">${subtitle}</div>
    </div>
    <div style="display:grid;grid-template-columns:repeat(${cols},${cardW}px);gap:${pad}px;padding:${pad}px;">
      ${cardHtml}
    </div>
  </body></html>`;

  await page.setViewportSize({ width, height });
  await page.setContent(html, { waitUntil: 'load' });
  const outPath = join(OUT_DIR, outFilename);
  await page.screenshot({ path: outPath });
  await page.setViewportSize({ width: 1920, height: 1080 });
  return { file: `evidence/T12/${outFilename}`, sha256: sha256File(outPath), width, height };
}

async function main() {
  const { server, baseUrl } = await startDistServer();
  const browser = await chromium.launch({
    headless: true,
    args: ['--use-gl=angle', '--enable-webgl', '--ignore-gpu-blocklist'],
  });
  const context = await browser.newContext({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
  const page = await context.newPage();

  try {
    const shots = {};

    // 0. Visual reference: current collection baseline HTML (not same pipeline)
    {
      await page.goto(`file:///${COLLECTION_BASELINE.replace(/\\/g, '/')}`, { waitUntil: 'load' });
      await page.waitForTimeout(800);
      const outPath = join(FRAMES_DIR, 'ref-current-collection.png');
      await page.screenshot({ path: outPath, animations: 'disabled' });
      shots.refCurrentCollection = {
        file: 'evidence/T12/frames/ref-current-collection.png',
        source: 'deliverables/PhysicsVizLab合集/电学/滑动变阻器.html',
        sourceSha256: sha256File(COLLECTION_BASELINE),
        sha256: sha256File(outPath),
      };
      console.log('[S2] captured ref-current-collection.png');
    }

    // 1. Legacy split-rod GLB references
    shots.refLegacyOblique = await captureLookDevShot(
      page, baseUrl, 'model=legacy&mat=override&ao=0&ibl=0&ground=none&tm=aces&exp=1.08&shot=oblique&p=0.5&conn=A+C',
      'ref-legacy-glb-oblique.png',
    );
    shots.refLegacyCloseup = await captureLookDevShot(
      page, baseUrl, 'model=legacy&mat=override&ao=0&ibl=0&ground=none&tm=aces&exp=1.08&shot=closeup&p=0.5&conn=A+C',
      'ref-legacy-glb-closeup.png',
    );

    // 2. Single-variable ladder (Oblique)
    const ladderSpecs = [
      ['A1_geometry', 'model=v3&mat=override&ao=0&ibl=0&ground=none&tm=aces&exp=1.0&shot=oblique&p=0.5&conn=A+C', 'A1-geometry.png'],
      ['A2_material', 'model=v3&mat=glb&ao=1&ibl=0&ground=none&tm=aces&exp=1.0&shot=oblique&p=0.5&conn=A+C', 'A2-material-ownership.png'],
      ['B1_ibl', 'model=v3&mat=glb&ao=1&ibl=1&ground=none&tm=aces&exp=1.0&shot=oblique&p=0.5&conn=A+C', 'B1-studio-ibl.png'],
      ['B2_plane_noshadow', 'model=v3&mat=glb&ao=1&ibl=1&ground=plane&tm=aces&exp=1.0&shot=oblique&p=0.5&conn=A+C', 'B2-ground-noshadow.png'],
      ['B2_plane_shadow', 'model=v3&mat=glb&ao=1&ibl=1&ground=shadow&tm=aces&exp=1.0&shot=oblique&p=0.5&conn=A+C', 'B2-ground-shadow.png'],
      ['C1_tm_none', 'model=v3&mat=glb&ao=1&ibl=1&ground=shadow&tm=none&exp=1.0&shot=oblique&p=0.5&conn=A+C', 'C1-tm-none.png'],
      ['C2_tm_aces', 'model=v3&mat=glb&ao=1&ibl=1&ground=shadow&tm=aces&exp=1.0&shot=oblique&p=0.5&conn=A+C', 'C2-tm-aces.png'],
      ['C3_tm_neutral', 'model=v3&mat=glb&ao=1&ibl=1&ground=shadow&tm=neutral&exp=1.0&shot=oblique&p=0.5&conn=A+C', 'C3-tm-neutral.png'],
      ['C4_tm_agx', 'model=v3&mat=glb&ao=1&ibl=1&ground=shadow&tm=agx&exp=1.0&shot=oblique&p=0.5&conn=A+C', 'C4-tm-agx.png'],
      ['C_ref_aces_108', 'model=v3&mat=glb&ao=1&ibl=1&ground=shadow&tm=aces&exp=1.08&shot=oblique&p=0.5&conn=A+C', 'C-ref-aces-108.png'],
      ['D4_gtao', 'model=v3&mat=glb&ao=1&ibl=1&ground=shadow&tm=agx&exp=1.0&gtao=1&shot=oblique&p=0.5&conn=A+C', 'D4-gtao-oblique.png'],
    ];
    for (const [key, query, file] of ladderSpecs) {
      shots[key] = await captureLookDevShot(page, baseUrl, query, file);
      console.log(`[S2] captured ${file} (calls=${shots[key].stats.drawCalls}, tris=${shots[key].stats.triangles})`);
    }

    // 3. Contact close-ups (left / mid / right) + continuous drag verification
    shots.closeupLeft = await captureLookDevShot(
      page, baseUrl, 'model=v3&mat=glb&ao=1&ibl=1&ground=shadow&tm=agx&exp=1.0&shot=closeup&p=0.08&conn=A+C',
      'closeup-left-p008.png',
    );
    shots.closeupMid = await captureLookDevShot(
      page, baseUrl, 'model=v3&mat=glb&ao=1&ibl=1&ground=shadow&tm=agx&exp=1.0&shot=closeup&p=0.5&conn=A+C',
      'closeup-mid-p050.png',
    );
    shots.closeupRight = await captureLookDevShot(
      page, baseUrl, 'model=v3&mat=glb&ao=1&ibl=1&ground=shadow&tm=agx&exp=1.0&shot=closeup&p=0.92&conn=A+C',
      'closeup-right-p092.png',
    );

    // Continuous drag sequence on the active closeup page
    const dragSamples = [];
    for (const pStep of [0.05, 0.18, 0.32, 0.50, 0.68, 0.82, 0.95]) {
      const sample = await page.evaluate((p) => {
        window.__pvl_lookdev.setSliderP(p);
        const st = window.__pvl_lookdev.getStats();
        return { p, sliderX: st.sliderX, effectiveResistanceOhm: st.effectiveResistanceOhm };
      }, pStep);
      dragSamples.push(sample);
    }
    const dragMonotonic = dragSamples.every(
      (s, i) => i === 0 || (s.sliderX >= dragSamples[i - 1].sliderX && s.effectiveResistanceOhm >= dragSamples[i - 1].effectiveResistanceOhm),
    );
    console.log(`[S2] continuous drag verified (${dragSamples.length} points, monotonic=${dragMonotonic})`);

    // 4. D1-D4 Performance & Recovery single-variable tests
    const perfNote = 'Dynamic continuous-drag sampling: 3 runs x 4.0s per arm (real WebGL2 Chromium on local workstation; not classroom machine certification).';
    const runArmBench = async (label, query) => {
      await page.goto(`${baseUrl}/?lookdev=rheostat-v3&${query}`, { waitUntil: 'domcontentloaded' });
      await page.waitForFunction(() => Boolean(window.__pvl_lookdev?.ready), { timeout: 30_000 });
      const runs = [];
      for (let i = 0; i < 3; i += 1) {
        runs.push(await page.evaluate(() => window.__pvl_lookdev.runDynamicPerfBench(4.0)));
      }
      const medianOf = (arr) => [...arr].sort((a, b) => a - b)[Math.floor(arr.length / 2)];
      const summary = {
        label,
        query,
        runs,
        medianP50Ms: medianOf(runs.map((r) => r.p50Ms)),
        medianP95Ms: medianOf(runs.map((r) => r.p95Ms)),
        medianP99Ms: medianOf(runs.map((r) => r.p99Ms)),
        medianAvgFps: medianOf(runs.map((r) => r.avgFps)),
        drawingBuffer: runs[0].drawingBuffer,
        drawCalls: runs[0].drawCalls,
        triangles: runs[0].triangles,
      };
      console.log(`[S2][PERF] ${label}: P50=${summary.medianP50Ms}ms P95=${summary.medianP95Ms}ms P99=${summary.medianP99Ms}ms FPS=${summary.medianAvgFps} buf=${summary.drawingBuffer.width}x${summary.drawingBuffer.height}`);
      return summary;
    };

    const perf = {
      note: perfNote,
      D1_native: await runArmBench('D1a_native_1080p', 'model=v3&mat=glb&ao=1&ibl=1&ground=shadow&tm=agx&exp=1.0&pixelCap=0&ondemand=1'),
      D1_cap720: await runArmBench('D1b_pixelCap_720p', 'model=v3&mat=glb&ao=1&ibl=1&ground=shadow&tm=agx&exp=1.0&pixelCap=720&ondemand=1'),
      D2_continuous_raf: await runArmBench('D2_continuous_raf', 'model=v3&mat=glb&ao=1&ibl=1&ground=shadow&tm=agx&exp=1.0&pixelCap=0&ondemand=0'),
      D4_gtao_native: await runArmBench('D4_native_GTAOPass', 'model=v3&mat=glb&ao=1&ibl=1&ground=shadow&tm=agx&exp=1.0&pixelCap=0&ondemand=1&gtao=1'),
    };

    // D3 Context loss & recovery test
    await page.goto(`${baseUrl}/?lookdev=rheostat-v3&model=v3&mat=glb&ao=1&ibl=1&ground=shadow&tm=agx&exp=1.0`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => Boolean(window.__pvl_lookdev?.ready), { timeout: 30_000 });
    const d3ContextLoss = await page.evaluate(() => window.__pvl_lookdev.simulateContextLoss());
    console.log(`[S2][D3] context loss recovery: lost=${d3ContextLoss.lost}, restored=${d3ContextLoss.restored}`);

    // 5. Render self-contained Contact Sheets
    const ladderSheet = await renderContactSheet(
      page,
      'T12 S2 · 单变量画质阶梯对照（结构斜视图 1920×1080）',
      '参照帧（现合集原版 / 旧断杆GLB）+ A1几何 → A2材质所有权 → B1棚拍IBL → B2地面接触阴影 → C色调映射四臂(exp=1.0)+现行参考(ACES 1.08) → D4原生GTAO',
      [
        { filename: 'ref-current-collection.png', title: '参照1 · 现合集原版 HTML', note: '无色调映射直出（独立参照，非同管线）' },
        { filename: 'ref-legacy-glb-oblique.png', title: '参照2 · 仓库旧断杆 GLB', note: '旧 0.68 断口 + 运行时材质覆写 + ACES 1.08' },
        { filename: 'A1-geometry.png', title: 'A1 · 几何（仅换 V3 整杆）', note: '连续整杆 + 旧运行时材质覆写 + 禁 AO' },
        { filename: 'A2-material-ownership.png', title: 'A2 · 材质所有权还给 GLB', note: '同 GLB 解除覆写，启用原生 PBR + 烘焙贴图' },
        { filename: 'B1-studio-ibl.png', title: 'B1 · 棚拍柔光箱 IBL', note: '单独引入 Three RoomEnvironment PMREM' },
        { filename: 'B2-ground-noshadow.png', title: 'B2a · 地面接收面（无阴影）', note: '同接收面对照基线' },
        { filename: 'B2-ground-shadow.png', title: 'B2b · 地面接触软阴影', note: '同接收面开启 PCFSoftShadowMap 接触阴影' },
        { filename: 'C1-tm-none.png', title: 'C1 · NoToneMapping (exp 1.0)', note: '四臂对照：无色调映射直出' },
        { filename: 'C2-tm-aces.png', title: 'C2 · ACESFilmic (exp 1.0)', note: '四臂对照：ACESFilmic' },
        { filename: 'C3-tm-neutral.png', title: 'C3 · Khronos PBR Neutral (exp 1.0)', note: '四臂对照：Neutral（高光/色准保真）' },
        { filename: 'C4-tm-agx.png', title: 'C4 · AgX (exp 1.0)', note: '四臂对照：AgX（暗调棚拍高光过渡）' },
        { filename: 'C-ref-aces-108.png', title: 'C-Ref · 现行 ACES + exp 1.08', note: '仓库现行曝光参考臂（不与四臂混比）' },
        { filename: 'D4-gtao-oblique.png', title: 'D4 · 原生 GTAOPass (高配可选)', note: '零新依赖 Three 0.187 GTAOPass 效果对照' },
      ],
      'S2-contact-sheet-ladder.png',
    );

    const closeupSheet = await renderContactSheet(
      page,
      'T12 S2 · 滑片接触特写对照（旧断杆 vs V3 连续整杆 左/中/右）',
      '重点核查：整根连续镀铬导电杆穿过中空套筒零穿模、弹性触爪贴合线圈顶部、有效红段与阻值读数同步',
      [
        { filename: 'ref-legacy-glb-closeup.png', title: '参照 · 旧断杆 GLB 特写 (p=0.50)', note: '可见中间 0.68 断口与简化块状滑片' },
        { filename: 'closeup-left-p008.png', title: 'V3 特写 · 左端 (p=0.08)', note: '整杆连续、中空套筒零穿模、短红段 AP' },
        { filename: 'closeup-mid-p050.png', title: 'V3 特写 · 中点 (p=0.50)', note: '套筒骑跨整杆中段（原断口区）零穿模' },
        { filename: 'closeup-right-p092.png', title: 'V3 特写 · 右端 (p=0.92)', note: '触爪贴合右端匝位、长红段 AP' },
      ],
      'S2-contact-sheet-closeup.png',
    );

    const report = {
      generatedAt: new Date().toISOString(),
      stage: 'T12-S2-LOOKDEV-REVIEW-GATE',
      baselineCollectionHtml: {
        path: 'deliverables/PhysicsVizLab合集/电学/滑动变阻器.html',
        sha256: shots.refCurrentCollection.sourceSha256,
      },
      contactSheets: { ladder: ladderSheet, closeup: closeupSheet },
      shots,
      continuousDrag: { monotonic: dragMonotonic, samples: dragSamples },
      performance: perf,
      contextLossRecovery: d3ContextLoss,
    };
    writeFileSync(join(OUT_DIR, 's2-ladder-report.json'), JSON.stringify(report, null, 2) + '\n', 'utf8');
    console.log(`[S2] DONE! Contact sheets & report written to evidence/T12/`);
  } finally {
    await browser.close();
    server.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
