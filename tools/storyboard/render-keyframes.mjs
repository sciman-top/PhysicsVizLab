#!/usr/bin/env node
// Render production keyframes from the canonical 16:9 stage.
//
// `--check` always renders the current build before checking approvals. A check
// against yesterday's PNG is not a gate: it cannot notice that source, camera,
// labels or assets changed after the approval.
import { mkdirSync, readdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from '@playwright/test';
import {
  ROOT,
  SHOTS_FILE,
  acquireProductionLock,
  applySceneParams,
  captureStage,
  evaluateFrameAssertions,
  readStageMetrics,
  resolveMetric,
  loadShotPlan,
  loadStoryboard,
  openRenderScene,
  rendererFingerprint,
  sha256,
  storyboardFrameContractSha256,
  startStaticServer,
} from './runtime.mjs';

const args = process.argv.slice(2);
const checkOnly = args.includes('--check');
const explicit = args.filter((value) => !value.startsWith('--'));
const shotPlan = loadShotPlan();
const SCENES = explicit.length > 0 ? explicit : Object.keys(shotPlan.scenes);
for (const scene of SCENES) {
  if (!shotPlan.scenes[scene]) throw new Error(`Unknown scene "${scene}"`);
}

const STORYBOARD_DIR = join(ROOT, 'storyboard');
const OUT_ROOT = join(STORYBOARD_DIR, 'renders');
const CONTACT_ROOT = join(STORYBOARD_DIR, 'contact-sheets');
const EVIDENCE = join(ROOT, 'evidence', 'storyboard');
acquireProductionLock('storyboard-keyframes');

function frameStatus(frame) {
  if (frame.rejected) return 'rejected';
  if (!frame.approved) return 'pending';
  if (!frame.approvedSha256 || !frame.approved.shotPlanSha256 || !frame.approved.contractSha256) return 'approved-without-binding';
  return 'approved';
}

async function assertAppliedParams(page, scene, params) {
  const assertNear = (actualText, expected, tolerance, label) => {
    const actual = Number(actualText);
    if (!Number.isFinite(actual) || Math.abs(actual - expected) > tolerance) {
      throw new Error(`${scene}/${label}: expected ${expected}, rendered ${actualText}`);
    }
  };

  if (scene === 'rheostat') {
    if (params.connection !== undefined) {
      if (await page.getByLabel('接线端子').inputValue() !== params.connection) {
        throw new Error(`${scene}/connection was not applied`);
      }
    }
    if (params.sliderP !== undefined) {
      assertNear(await page.getByRole('slider', { name: '滑片位置' }).inputValue(), params.sliderP, 0.001, 'sliderP');
    }
    if (params.pathProgress !== undefined) {
      assertNear(await page.getByLabel('路径追踪进度').inputValue(), params.pathProgress, 0.001, 'pathProgress');
    }
    if (params.powered !== undefined) {
      const checked = await page.getByLabel('显示“接通教学电源”后的电流').isChecked();
      if (checked !== params.powered) throw new Error(`${scene}/powered: expected ${params.powered}, rendered ${checked}`);
    }
  } else if (scene === 'joule') {
    if (params.t !== undefined) {
      assertNear(await page.getByRole('slider', { name: '教学时间' }).inputValue(), params.t, 0.05, 't');
    }
    // Read the state the *renderer* committed, not a re-derivation of the
    // physics: the programme's I/R come from the domain model, and duplicating
    // that formula in the capture tool is exactly the "two implementations of
    // one law" defect docs/02 forbids. What the gate must prove is that the
    // requested instant really reached the frame.
    const joule = await page.getByTestId('joule-canvas').evaluate((canvas) => ({
      currentA: Number(canvas.dataset.currentA),
      resistanceOhm: Number(canvas.dataset.resistanceOhm),
      energyJ: Number(canvas.dataset.energyJ),
      timeSeconds: Number(canvas.dataset.timeSeconds),
    }));
    if (!Number.isFinite(joule.currentA) || joule.currentA <= 0) {
      throw new Error(`${scene}: canvas reports no finite current (${joule.currentA})`);
    }
    if (!Number.isFinite(joule.resistanceOhm) || joule.resistanceOhm <= 0) {
      throw new Error(`${scene}: canvas reports no finite resistance (${joule.resistanceOhm})`);
    }
    assertNear(joule.timeSeconds, Number(Math.min(params.t ?? 0, 12)), 0.06, 'canvas timeSeconds');
    if ((params.t ?? 0) === 0 && Math.abs(joule.energyJ) > 1e-6) {
      throw new Error(`${scene}: canvas reports ${joule.energyJ} J at t = 0`);
    }
    if ((params.t ?? 0) > 0 && !(joule.energyJ > 0)) {
      throw new Error(`${scene}: canvas reports no accumulated heat at t = ${params.t}`);
    }
    if (params.currentA !== undefined) {
      assertNear(await page.getByRole('slider', { name: '电流' }).inputValue(), params.currentA, 0.05, 'currentA');
    }
    if (params.resistanceOhm !== undefined) {
      assertNear(await page.getByRole('slider', { name: '电阻' }).inputValue(), params.resistanceOhm, 0.05, 'resistanceOhm');
    }
  } else {
    const motor = page.getByTestId('motor-canvas');
    if (params.mode !== undefined) {
      if (await motor.getAttribute('data-mode') !== params.mode) throw new Error(`${scene}/mode was not applied`);
    }
    if (params.timeSeconds !== undefined) {
      assertNear(await motor.getAttribute('data-time-seconds'), params.timeSeconds, 0.05, 'timeSeconds');
    }
    for (const [key, label] of [['showB', '显示 B'], ['showI', '显示 I'], ['showF', '显示 F'], ['reverseMagnetic', '反转磁极'], ['reversePower', '反转电源']] ) {
      if (params[key] !== undefined) {
        const checked = await page.getByLabel(label).isChecked();
        if (checked !== params[key]) throw new Error(`${scene}/${key}: expected ${params[key]}, rendered ${checked}`);
      }
    }
    if (params.manualSwap !== undefined && params.mode === 'manual_swap') {
      const pressed = await page.getByRole('button', { name: /换接：/ }).getAttribute('aria-pressed');
      if ((pressed === 'true') !== params.manualSwap) throw new Error(`${scene}/manualSwap was not applied`);
    }
  }
}

function escapeXml(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

function writeContactSheet(scene, report) {
  mkdirSync(CONTACT_ROOT, { recursive: true });
  const columns = 3;
  const cardWidth = 500;
  const imageWidth = 464;
  const imageHeight = 261;
  const cardHeight = 365;
  const gap = 22;
  const headerHeight = 116;
  const rows = Math.ceil(report.frames.length / columns);
  const width = columns * cardWidth + (columns + 1) * gap;
  const height = headerHeight + rows * cardHeight + (rows + 1) * gap;
  const cards = report.frames.map((frame, index) => {
    const col = index % columns;
    const row = Math.floor(index / columns);
    const x = gap + col * (cardWidth + gap);
    const y = headerHeight + gap + row * (cardHeight + gap);
    const imageY = y + 54;
    const reason = frame.reason.length > 82 ? `${frame.reason.slice(0, 79)}…` : frame.reason;
    return `
      <g>
        <rect x="${x}" y="${y}" width="${cardWidth}" height="${cardHeight}" rx="16" fill="#101d2e" stroke="#29425e"/>
        <text x="${x + 18}" y="${y + 23}" fill="#eef4fb" font-size="17" font-weight="700">${escapeXml(frame.id)}</text>
        <text x="${x + 18}" y="${y + 44}" fill="#7ee8c5" font-size="13">${escapeXml(frame.kind)} · ${escapeXml(frame.status)} · ${shotPlan.stage.width}×${shotPlan.stage.height}</text>
        <image x="${x + 18}" y="${imageY}" width="${imageWidth}" height="${imageHeight}" preserveAspectRatio="xMidYMid meet" href="../renders/${scene}/${frame.id}.png"/>
        <text x="${x + 18}" y="${imageY + imageHeight + 28}" fill="#adc0d5" font-size="13">${escapeXml(reason)}</text>
      </g>`;
  }).join('');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
  <rect width="100%" height="100%" fill="#07111f"/>
  <text x="${gap}" y="42" fill="#eef4fb" font-size="28" font-weight="800">${escapeXml(report.title)} · 关键帧联系表</text>
  <text x="${gap}" y="72" fill="#adc0d5" font-size="15">${escapeXml(report.designIntent)}</text>
  <text x="${gap}" y="96" fill="#7ee8c5" font-size="14">${report.summary.approved}/${report.summary.total} approved · ${report.summary.pending} pending · ${report.summary.rejected} rejected · ${report.summary.stale} stale · safe area ${shotPlan.stage.safeAreaPercent}% (manual review)</text>
  ${cards}
</svg>
`;
  const output = join(CONTACT_ROOT, `${scene}.svg`);
  writeFileSync(output, svg);
  return output.slice(ROOT.length + 1).replaceAll('\\', '/');
}

async function renderScene(browser, baseUrl, scene) {
  const { file, board } = loadStoryboard(shotPlan, scene);
  const sceneSpec = shotPlan.scenes[scene];
  const { width, height } = shotPlan.stage;
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 });
  const sceneOut = join(OUT_ROOT, scene);
  mkdirSync(sceneOut, { recursive: true });
  for (const name of readdirSync(sceneOut)) {
    if (name.endsWith('.png')) unlinkSync(join(sceneOut, name));
  }
  const results = [];

  try {
    await openRenderScene(page, baseUrl, scene, width, height);
    for (const frame of board.frames) {
      // Every keyframe starts from the declared shot setup. Without this
      // reset, omitted fields (for example motor visibility/reverse flags)
      // leak from the previous frame and make the PNG depend on board order.
      await applySceneParams(page, scene, sceneSpec.setup);
      await applySceneParams(page, scene, frame.params);
      await assertAppliedParams(page, scene, { ...sceneSpec.setup, ...frame.params });
      const imagePath = join(sceneOut, `${frame.id}.png`);
      await captureStage(page, imagePath, width, height);

      // Machine-checkable expectations, when the frame declares them. `expect`
      // stays prose for the reviewer; `assert` is what the gate can actually
      // fail on, so a frame that quietly stopped showing what it promises is
      // caught here instead of at human review.
      let assertions = { evaluated: [], failures: [] };
      if (frame.assert?.length) {
        const metrics = await readStageMetrics(page);
        assertions = evaluateFrameAssertions(frame, (metric) => resolveMetric(metrics, metric));
        for (const item of assertions.evaluated) {
          const mark = item.ok ? 'ok  ' : 'FAIL';
          console.log(`    [${mark}] ${item.metric} ${item.op} ${item.value} (actual ${String(item.actual)})`);
        }
        if (assertions.failures.length > 0) {
          throw new Error(
            `${scene}/${frame.id}: ${assertions.failures.length} declared assertion(s) failed:\n  ` +
            assertions.failures.join('\n  '),
          );
        }
      }
      const hash = sha256(imagePath);
      const contractHash = storyboardFrameContractSha256(shotPlan, scene, frame, board);
      const declaredStatus = frameStatus(frame);
      const status = declaredStatus === 'approved'
        && (frame.approvedSha256 !== hash
          || frame.approved.shotPlanSha256 !== sha256(SHOTS_FILE)
          || frame.approved.contractSha256 !== contractHash)
        ? 'stale-approval'
        : declaredStatus;
      results.push({
        id: frame.id,
        kind: frame.kind,
        reason: frame.reason,
        params: frame.params,
        expect: frame.expect,
        image: imagePath.slice(ROOT.length + 1).replaceAll('\\', '/'),
        sha256: hash,
        sceneManifestSha256: sha256(join(ROOT, 'scenes', 'electricity', scene, 'scene.json')),
        contractSha256: contractHash,
        width,
        height,
        aspect: Math.round((width / height) * 1000) / 1000,
        status,
        approvedBy: frame.approved?.by ?? null,
        approvedAt: frame.approved?.at ?? null,
        rejectedReason: frame.rejected?.reason ?? null,
      });
    }
  } finally {
    await page.close();
  }

  const report = {
    scene,
    title: board.title,
    designIntent: board.designIntent,
    storyboard: file.slice(ROOT.length + 1).replaceAll('\\', '/'),
    frames: results,
    summary: {
      total: results.length,
      approved: results.filter((item) => item.status === 'approved').length,
      pending: results.filter((item) => item.status === 'pending').length,
      rejected: results.filter((item) => item.status === 'rejected').length,
      stale: results.filter((item) => item.status === 'stale-approval').length,
    },
  };
  report.contactSheet = writeContactSheet(scene, report);
  return report;
}

const server = await startStaticServer();
const baseUrl = `http://127.0.0.1:${server.address().port}/`;
// Production review must not depend on a particular host-installed browser.
// Playwright's managed Chromium is the reproducible renderer; multi-browser
// checks remain a separate regression surface in `pnpm test:e2e`.
const browser = await chromium.launch({ headless: true });
const renderer = rendererFingerprint(browser);
const reports = [];
try {
  for (const scene of SCENES) reports.push(await renderScene(browser, baseUrl, scene));
} finally {
  await browser.close();
  server.close();
}

mkdirSync(EVIDENCE, { recursive: true });
const reportPath = join(EVIDENCE, checkOnly ? 'keyframe-gate.json' : 'keyframe-render.json');
writeFileSync(reportPath, `${JSON.stringify({
  generatedAt: new Date().toISOString(),
  mode: checkOnly ? 'current-render-check' : 'current-render',
  stage: shotPlan.stage,
  shotPlanSha256: sha256(SHOTS_FILE),
  renderer,
  reports,
}, null, 2)}\n`);

for (const report of reports) {
  const { summary } = report;
  console.log(`[STORYBOARD] ${report.scene}: ${summary.approved}/${summary.total} approved`
    + (summary.pending ? `, ${summary.pending} pending` : '')
    + (summary.rejected ? `, ${summary.rejected} rejected` : '')
    + (summary.stale ? `, ${summary.stale} stale` : ''));
  console.log(`[STORYBOARD] contact sheet: ${report.contactSheet}`);
  for (const frame of report.frames) {
    if (frame.status !== 'approved') console.log(`  - ${frame.id} [${frame.kind}] ${frame.status}`);
  }
}
console.log(`[STORYBOARD] report: ${reportPath.slice(ROOT.length + 1)}`);

const blocking = reports.flatMap((report) => report.frames.filter((frame) => frame.status !== 'approved'));
if (checkOnly && blocking.length > 0) {
  console.error(`[STORYBOARD] ${blocking.length} current frame(s) are not approved. Final media is blocked.`);
  process.exit(1);
}
