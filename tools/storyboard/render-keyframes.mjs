#!/usr/bin/env node
// Render production keyframes from the canonical 16:9 stage.
//
// `--check` always renders the current build before checking approvals. A check
// against yesterday's PNG is not a gate: it cannot notice that source, camera,
// labels or assets changed after the approval.
import { mkdirSync, readFileSync, readdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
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
  measurePictureBand,
  openRenderScene,
  pngSize,
  compareStillToFilm,
  normalizeCaptureState,
  resolveAnchors,
  setNormalizedProgress,
  sha256,
  storyboardFrameContractSha256,
} from './runtime.mjs';
import { approvalStatus } from './lib/approval-state.mjs';
import { withCaptureBrowser } from './lib/capture.mjs';
import { captionIgnoreRegion, diffBoard } from './lib/image-diff.mjs';
import { JOULE_DURATION_SECONDS } from '../../src/domain/joule.ts';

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
const DIFF_ROOT = join(STORYBOARD_DIR, 'diffs');
const EVIDENCE = join(ROOT, 'evidence', 'storyboard');
acquireProductionLock('storyboard-keyframes');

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
    assertNear(joule.timeSeconds, Number(Math.min(params.t ?? 0, JOULE_DURATION_SECONDS)), 0.06, 'canvas timeSeconds');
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

/**
 * Estimate the rendered width of a string in a CJK-capable sans face.
 *
 * Why this is needed: the card caption used to be truncated by *character count*
 * (`length > 82 ? slice(0, 79)`), which silently assumed every character is one
 * Latin glyph wide. Measured on the real board, an 82-character Chinese reason
 * renders ~840 px wide inside a 464 px card column, so eight of the eight
 * rheostat captions and both header lines ran off the canvas (worst case +294 px
 * past its card). Nothing failed, because an `<text>` element happily paints
 * outside its `<rect>`.
 *
 * CJK and full-width punctuation are counted at 1 em; Latin, digits and spaces
 * at ~0.55 em. That is an approximation, but it is measured against the faces
 * this board actually uses (Inter + Noto Sans SC) and it errs wide, which is the
 * safe direction for a wrapping calculation.
 */
function estimateTextWidth(text, fontSize) {
  let width = 0;
  for (const char of text) {
    const code = char.codePointAt(0) ?? 0;
    if (code >= 0x2e80) width += fontSize; // CJK, full-width forms
    else if (char === ' ') width += fontSize * 0.28;
    else width += fontSize * 0.55;
  }
  return width;
}

/**
 * Wrap text to a pixel width, returning at most `maxLines` lines.
 *
 * Breaks between any two characters (correct for Chinese, which has no spaces)
 * and on spaces when the run is Latin. The last line is ellipsised if the text
 * did not fit, so a caption can never be silently cut in the middle of a glyph
 * without any indication that it was shortened.
 */
function wrapToWidth(text, fontSize, maxWidth, maxLines) {
  const lines = [];
  let current = '';
  for (const char of text) {
    const candidate = current + char;
    if (estimateTextWidth(candidate, fontSize) <= maxWidth) {
      current = candidate;
      continue;
    }
    lines.push(current);
    current = char;
    if (lines.length === maxLines) break;
  }
  if (lines.length < maxLines && current) lines.push(current);
  const consumed = lines.join('').length;
  if (consumed < text.length) {
    const last = lines.length - 1;
    lines[last] = `${lines[last].replace(/[\s，。；：、]$/u, '')}…`;
  }
  return lines.slice(0, maxLines);
}

function writeContactSheet(scene, report) {
  mkdirSync(CONTACT_ROOT, { recursive: true });
  const columns = 3;
  const cardWidth = 500;
  const cardPadding = 18;
  const imageWidth = 464;
  const imageHeight = 261;
  const gap = 22;
  const contentWidth = cardWidth - cardPadding * 2; // 464 px of usable text width
  const reasonFontSize = 13;
  const reasonLineHeight = 17;
  const reasonMaxLines = 3;
  // The caption block sits under the image; the card grows to fit it instead of
  // assuming a fixed height, so a wrapped caption cannot collide with the next
  // row.
  const cardHeight = 54 + imageHeight + 10 + reasonMaxLines * reasonLineHeight + cardPadding;
  const rows = Math.ceil(report.frames.length / columns);
  const width = columns * cardWidth + (columns + 1) * gap;

  // The header is author-written Chinese. It used to be laid out on the
  // assumption that a title fits on one line and the design intent on another;
  // measured, they ran 83 px and 190 px past the canvas edge. Wrap first, then
  // derive the reserved header height from the number of lines actually used —
  // the earlier version hardcoded 116 px and threw when the text wrapped.
  const headerWidth = width - gap * 2;
  const titleLine = wrapToWidth(`${report.title} · 关键帧联系表`, 28, headerWidth, 1)[0];
  const intentLines = wrapToWidth(report.designIntent, 15, headerWidth, 2);
  const summaryText = `${report.summary.approved}/${report.summary.total} approved · ${report.summary.pending} pending · ${report.summary.rejected} rejected · ${report.summary.stale} stale · safe area ${shotPlan.stage.safeAreaPercent}% (manual review)`;
  const titleBaseline = 42;
  const intentBaseline = titleBaseline + 30;
  const intentLineHeight = 20;
  const summaryBaseline = intentBaseline + intentLines.length * intentLineHeight + 4;
  const headerHeight = summaryBaseline + gap;

  const height = headerHeight + rows * cardHeight + (rows + 1) * gap;

  const cards = report.frames.map((frame, index) => {
    const col = index % columns;
    const row = Math.floor(index / columns);
    const x = gap + col * (cardWidth + gap);
    const y = headerHeight + gap + row * (cardHeight + gap);
    const imageY = y + 54;
    const reasonLines = wrapToWidth(frame.reason, reasonFontSize, contentWidth, reasonMaxLines)
      .map((line, lineIndex) =>
        `<text x="${x + cardPadding}" y="${imageY + imageHeight + 26 + lineIndex * reasonLineHeight}" fill="#adc0d5" font-size="${reasonFontSize}">${escapeXml(line)}</text>`)
      .join('');
    return `
      <g>
        <rect x="${x}" y="${y}" width="${cardWidth}" height="${cardHeight}" rx="16" fill="#101d2e" stroke="#29425e"/>
        <text x="${x + cardPadding}" y="${y + 23}" fill="#eef4fb" font-size="17" font-weight="700">${escapeXml(frame.id)}</text>
        <text x="${x + cardPadding}" y="${y + 44}" fill="#7ee8c5" font-size="13">${escapeXml(frame.kind)} · ${escapeXml(frame.status)} · ${shotPlan.stage.width}×${shotPlan.stage.height}</text>
        <image x="${x + cardPadding}" y="${imageY}" width="${imageWidth}" height="${imageHeight}" preserveAspectRatio="xMidYMid meet" href="../renders/${scene}/${frame.id}.png"/>
        ${reasonLines}
      </g>`;
  }).join('');

  const intentSvg = intentLines
    .map((line, index) => `<text x="${gap}" y="${intentBaseline + index * intentLineHeight}" fill="#adc0d5" font-size="15">${escapeXml(line)}</text>`)
    .join('');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
  <rect width="100%" height="100%" fill="#07111f"/>
  <text x="${gap}" y="${titleBaseline}" fill="#eef4fb" font-size="28" font-weight="800">${escapeXml(titleLine)}</text>
  ${intentSvg}
  <text x="${gap}" y="${summaryBaseline}" fill="#7ee8c5" font-size="14">${escapeXml(summaryText)}</text>
  ${cards}
</svg>
`;
  const output = join(CONTACT_ROOT, `${scene}.svg`);
  writeFileSync(output, svg);
  return output.slice(ROOT.length + 1).replaceAll('\\', '/');
}

/**
 * Render the contact sheet to a self-contained PNG.
 *
 * The SVG cannot stand alone: its `<image href>` values are relative to
 * `storyboard/`, so moving or sharing the file silently drops every thumbnail
 * (verified: copying it to a temp dir makes 8/8 image requests fail, with no
 * error shown — the sheet just renders as empty cards). Inlining the PNGs as
 * base64 would fix that but takes the SVG from 6 KB to ~13.5 MB, which defeats
 * keeping it in the repository.
 *
 * So: SVG stays small, editable and diffable; the PNG is what gets shared. Both
 * come from the same browser — the sheet is laid out by Chromium, the same
 * engine that painted the frames, so a sheet cannot disagree with its contents.
 */
async function writeContactSheetPng(browser, scene) {
  const svgPath = join(CONTACT_ROOT, `${scene}.svg`);
  const pngPath = join(CONTACT_ROOT, `${scene}.png`);
  const svgSource = readFileSync(svgPath, 'utf8');
  const width = Number(/width="(\d+)"/.exec(svgSource)?.[1]);
  const height = Number(/height="(\d+)"/.exec(svgSource)?.[1]);
  if (!Number.isFinite(width) || !Number.isFinite(height)) {
    throw new Error(`contact sheet ${scene}: could not read canvas size from the SVG`);
  }

  const sheetPage = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 });
  const failures = [];
  sheetPage.on('requestfailed', (request) => failures.push(request.url()));
  try {
    // `file://` so relative hrefs resolve against the SVG's own directory, which
    // is exactly the layout the repository uses.
    await sheetPage.goto(pathToFileURL(svgPath).href, { waitUntil: 'load' });
    if (failures.length > 0) {
      throw new Error(
        `contact sheet ${scene}: ${failures.length} reference(s) failed to load from the SVG ` +
        `(first: ${failures[0]}); the sheet would render as empty cards`,
      );
    }
    await sheetPage.locator('svg').screenshot({ path: pngPath, animations: 'disabled', scale: 'css' });
  } finally {
    await sheetPage.close();
  }
  const size = pngSize(pngPath);
  if (size.width !== width || size.height !== height) {
    throw new Error(`contact sheet ${scene}: PNG is ${size.width}×${size.height}, expected ${width}×${height}`);
  }
  return pngPath.slice(ROOT.length + 1).replaceAll('\\', '/');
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
  const stillMetricsByFrame = new Map();
  const filmFrameMatches = new Map();
  // Resolved before rendering so the film-track comparison below can iterate it.
  const anchorInfo = resolveAnchors(shotPlan, scene, board);
  let captionBandHeight;

  try {
    await openRenderScene(page, baseUrl, scene, width, height);
    captionBandHeight = (await measurePictureBand(page)).heightPx;
    for (const frame of board.frames) {
      // Every keyframe starts from the declared shot setup. Without this
      // reset, omitted fields (for example motor visibility/reverse flags)
      // leak from the previous frame and make the PNG depend on board order.
      await applySceneParams(page, scene, sceneSpec.setup);
      await applySceneParams(page, scene, frame.params);
      await assertAppliedParams(page, scene, { ...sceneSpec.setup, ...frame.params });
      const imagePath = join(sceneOut, `${frame.id}.png`);
      await captureStage(page, imagePath, width, height);

      // The state this PNG actually shows, read from the scene's own published
      // snapshot. Captured for *every* frame, not only those declaring
      // assertions, because anchor coverage needs to compare it with the film.
      const { metrics: stillMetrics, conflicts: stillConflicts } = await readStageMetrics(page, scene);
      // A metric published by two nodes with different values means an assert
      // would silently read whichever node was visited last. That is a
      // contract defect in the stage, not a frame defect, so it fails loudly.
      if (stillConflicts.length > 0) {
        throw new Error(
          `${scene}/${frame.id}: stage publishes conflicting metric values:\n  ${stillConflicts.join('\n  ')}`,
        );
      }
      stillMetricsByFrame.set(frame.id, stillMetrics);

      // Machine-checkable expectations, when the frame declares them. `expect`
      // stays prose for the reviewer; `assert` is what the gate can actually
      // fail on, so a frame that quietly stopped showing what it promises is
      // caught here instead of at human review.
      let assertions = { evaluated: [], failures: [] };
      if (frame.assert?.length) {
        assertions = evaluateFrameAssertions(frame, (metric) => resolveMetric(stillMetrics, metric));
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
      // The frame was just re-rendered from the current build, so the only
      // non-approved outcomes left are the record's own: rejected, pending,
      // an approval missing its pins, or approval of an older bytes/contract.
      const status = approvalStatus({
        record: frame,
        actualSha256: hash,
        recordedBindings: {
          shotPlanSha256: frame.approved?.shotPlanSha256,
          contractSha256: frame.approved?.contractSha256,
        },
        currentBindings: { shotPlanSha256: sha256(SHOTS_FILE), contractSha256: contractHash },
      });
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

    // Answer the only question a reviewer actually asks of an anchor: *does the
    // film show this picture?* Drive the film's own track to each anchored
    // instant and compare the state the scene publishes there against the state
    // this keyframe published when it was captured.
    //
    // Both sides are `publishStageMetrics` snapshots, so nothing here re-derives
    // the physics. Before this existed the gate compared the anchor's declared
    // `setupOverride` with the shot setup — a statement about the *contract*, not
    // about the picture — which reported the rheostat risk frames as "in film"
    // while the film ran a single slider position for all 5 s.
    for (const entry of anchorInfo.resolved) {
      const still = stillMetricsByFrame.get(entry.frameId);
      if (!still) throw new Error(`${scene}/${entry.frameId}: rendered frame published no state to compare`);
      await applySceneParams(page, scene, sceneSpec.setup);
      await setNormalizedProgress(page, scene, entry.at, sceneSpec.durationSeconds, sceneSpec.shots, {
        quantizeToLegacyStep: true,
        sceneSpec,
      });
      await normalizeCaptureState(page);
      const { metrics: filmMetrics } = await readStageMetrics(page, scene);
      filmFrameMatches.set(entry.frameId, compareStillToFilm(scene, still, filmMetrics));
    }
  } finally {
    await page.close();
  }

  const outsideFilm = anchorInfo.resolved
    .filter((entry) => !filmFrameMatches.get(entry.frameId).inFilm)
    .map((entry) => entry.frameId);

  // Visual-diff numbers between consecutive reviewed states. Review aid only:
  // it tells the reviewer how big each step is and which pixels moved, and it
  // never feeds the approval hash (docs/05 FS0, ADR-034).
  // The output directory must exist *before* odiff runs: it fails the whole
  // comparison with "Failed to save diff output" instead of skipping the image.
  mkdirSync(join(DIFF_ROOT, scene), { recursive: true });
  const diffPairs = await diffBoard(
    results.map((frame) => ({ id: frame.id, path: join(OUT_ROOT, scene, `${frame.id}.png`) })),
    {
      diffDir: join(DIFF_ROOT, scene),
      ignoreRegions: captionIgnoreRegion(captionBandHeight, width, height),
    },
  );

  const report = {
    scene,
    title: board.title,
    designIntent: board.designIntent,
    storyboard: file.slice(ROOT.length + 1).replaceAll('\\', '/'),
    frames: results,
    pictureBand: {
      heightPx: captionBandHeight,
      note: 'Reviews the picture only. Consecutive-frame diffs below ignore the strip under this line (docs/05 FS0, ADR-034).',
    },
    visualDiffs: {
      role: 'review-aid-only',
      notEvidence: 'odiff is a different decoder than the one that produced these PNGs; a "match" here is not proof of identity. SHA256 remains the identity check.',
      settings: { threshold: 0.1, antialiasing: false, ignoredBelowY: captionBandHeight },
      pairs: diffPairs,
    },
    anchorCoverage: {
      shotId: anchorInfo.shotId,
      animaticFrames: anchorInfo.animaticFrames,
      anchored: anchorInfo.resolved.map((entry) => {
        const match = filmFrameMatches.get(entry.frameId);
        return {
          frameId: entry.frameId,
          kind: entry.kind,
          at: entry.at,
          frameIndex: entry.frameIndex,
          status: results.find((item) => item.id === entry.frameId)?.status ?? 'missing',
          inFilm: match.inFilm,
          filmStateDifferences: match.differences,
          comparisonMetricsMissing: match.missing,
          setupOverrideKeys: entry.overrideKeys,
        };
      }),
      unanchored: anchorInfo.unanchored,
      outsideFilm,
    },
    summary: {
      total: results.length,
      approved: results.filter((item) => item.status === 'approved').length,
      pending: results.filter((item) => item.status === 'pending').length,
      rejected: results.filter((item) => item.status === 'rejected').length,
      stale: results.filter((item) => item.status === 'stale-approval').length,
    },
  };
  report.contactSheet = writeContactSheet(scene, report);
  // The SVG references the keyframe PNGs by relative path so it stays small
  // (6 KB) and diffable. That also means it is only viewable from inside
  // `storyboard/`: measured, copying it elsewhere makes all 8 <image> hrefs fail
  // to load. Reviewers share these sheets, so also emit a self-contained PNG
  // rendered by the same browser that produced the frames.
  report.contactSheetPng = await writeContactSheetPng(browser, scene);
  return report;
}

const { reports, renderer } = await withCaptureBrowser(async ({ browser, baseUrl, renderer }) => {
  const out = [];
  for (const scene of SCENES) out.push(await renderScene(browser, baseUrl, scene));
  return { reports: out, renderer };
});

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
  const coverage = report.anchorCoverage;
  const shown = coverage.anchored.filter((entry) => entry.inFilm).map((entry) => entry.frameId);
  console.log(`[STORYBOARD] anchors: ${shown.length}/${report.summary.total} frame(s) actually shown by the "${coverage.shotId}" film`
    + (coverage.unanchored.length ? `; review-only: ${coverage.unanchored.join(', ')}` : '')
    + (coverage.outsideFilm.length ? `; NOT in the film (rendered state differs): ${coverage.outsideFilm.join(', ')}` : ''));
  for (const entry of coverage.anchored) {
    if (entry.inFilm) continue;
    const why = entry.filmStateDifferences.length
      ? entry.filmStateDifferences.map((diff) => `${diff.key} still=${JSON.stringify(diff.still)} film=${JSON.stringify(diff.film)}`).join(', ')
      : `stage publishes none of: ${entry.comparisonMetricsMissing.join(', ')}`;
    console.log(`    ! ${entry.frameId} at ${entry.at}: ${why}`);
  }
  for (const frame of report.frames) {
    if (frame.status !== 'approved') console.log(`  - ${frame.id} [${frame.kind}] ${frame.status}`);
  }
}
console.log(`[STORYBOARD] report: ${reportPath.slice(ROOT.length + 1)}`);

const blocking = reports.flatMap((report) => report.frames.filter((frame) => frame.status !== 'approved'));

// An anchored frame whose rendered state differs from the film's state at that
// instant must not be approvable as part of the release.
//
// `anchors` is the only machine-checkable statement that a design reached the
// film (docs/02, ADR-033). Printing `still=… film=…` and then exiting 0 made that
// statement decorative: measuring 2026-11-08, all five rheostat anchors were
// NOT in the film and `--check` still passed, so the whole board could be
// approved for pictures the 5 s shot never shows.
//
// Review frames are unaffected — they are simply not anchored. What is refused
// is anchoring a frame and then not matching it.
const misplacedAnchors = reports.flatMap((report) => report.anchorCoverage.anchored
  .filter((entry) => !entry.inFilm)
  .map((entry) => `${report.scene}/${entry.frameId} @ ${entry.at}`));

if (checkOnly && (blocking.length > 0 || misplacedAnchors.length > 0)) {
  if (blocking.length > 0) {
    console.error(`[STORYBOARD] ${blocking.length} current frame(s) are not approved. Final media is blocked.`);
  }
  if (misplacedAnchors.length > 0) {
    console.error(
      `[STORYBOARD] ${misplacedAnchors.length} anchored frame(s) are not what the film shows: `
      + `${misplacedAnchors.join(', ')}. Either align the shot setup or drop the anchor and keep the `
      + 'frame as a review-only state.',
    );
  }
  process.exit(1);
}
