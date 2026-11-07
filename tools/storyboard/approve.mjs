#!/usr/bin/env node
// Record or clear a human approval for a rendered storyboard keyframe.
//
// The approval stores the SHA256 of the exact PNG that was reviewed. Re-render
// after changing an asset, a camera or a label and the hash changes, so the
// approval goes stale automatically — a reviewer cannot silently bless a frame
// they never saw.
//
// Usage:
//   node tools/storyboard/approve.mjs approve <scene> <frameId> --by "name" [--note "…"]
//   node tools/storyboard/approve.mjs reject  <scene> <frameId> --by "name" --reason "…"
//   node tools/storyboard/approve.mjs revoke  <scene> <frameId>
//   node tools/storyboard/approve.mjs list    [scene]
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  SHOTS_FILE,
  loadShotPlan,
  loadStoryboard,
  pngSize,
  sha256,
  storyboardFrameContractSha256,
} from './runtime.mjs';

const ROOT = resolve(fileURLToPath(new URL('../..', import.meta.url)));
const STORYBOARD_DIR = join(ROOT, 'storyboard');
const RENDER_REPORT = join(ROOT, 'evidence', 'storyboard', 'keyframe-render.json');

const [action, scene, frameId, ...rest] = process.argv.slice(2);
const flag = (name) => {
  const index = rest.indexOf(name);
  return index >= 0 && rest[index + 1] ? rest[index + 1] : null;
};

function usage(message) {
  if (message) console.error(`error: ${message}`);
  console.error(`Usage:
  approve.mjs approve <scene> <frameId> --by "name" [--note "…"]
  approve.mjs reject  <scene> <frameId> --by "name" --reason "…"
  approve.mjs revoke  <scene> <frameId>
  approve.mjs list    [scene]`);
  process.exit(1);
}

const shotPlan = loadShotPlan();
const SCENES = Object.keys(shotPlan.scenes);

function readBoard(sceneId) {
  try {
    const loaded = loadStoryboard(shotPlan, sceneId);
    return loaded;
  } catch (error) {
    usage(error instanceof Error ? error.message : String(error));
  }
}

function writeBoard(file, board) {
  writeFileSync(file, `${JSON.stringify(board, null, 2)}\n`);
}

function findFrame(board, sceneId, id) {
  const frame = board.frames.find((entry) => entry.id === id);
  if (!frame) usage(`scene "${sceneId}" has no frame "${id}"`);
  return frame;
}

function renderedPath(sceneId, id) {
  return join(STORYBOARD_DIR, 'renders', sceneId, `${id}.png`);
}

function requireFreshRender(sceneId, frameId, imagePath, contractHash) {
  if (!existsSync(RENDER_REPORT)) {
    usage('no current keyframe render receipt; run pnpm storyboard:render before approving');
  }
  const receipt = JSON.parse(readFileSync(RENDER_REPORT, 'utf8'));
  const frame = receipt.reports?.find((report) => report.scene === sceneId)?.frames
    ?.find((entry) => entry.id === frameId);
  if (!frame
    || frame.sha256 !== sha256(imagePath)
    || frame.contractSha256 !== contractHash
    || receipt.shotPlanSha256 !== sha256(SHOTS_FILE)) {
    usage(`frame ${sceneId}/${frameId} is not bound to the current keyframe render receipt; rerun pnpm storyboard:render`);
  }
}

if (action === 'list') {
  const targets = scene ? [scene] : SCENES;
  for (const sceneId of targets) {
    const { board } = readBoard(sceneId);
    console.log(`\n${sceneId} — ${board.title}`);
    for (const frame of board.frames) {
      const imagePath = renderedPath(sceneId, frame.id);
      const rendered = existsSync(imagePath) ? 'rendered' : 'not-rendered';
      const status = frame.rejected
        ? 'rejected'
        : !frame.approved
          ? 'pending'
          : !frame.approvedSha256 || !frame.approved.shotPlanSha256 || !frame.approved.contractSha256
            ? 'approved-without-binding'
            : rendered !== 'rendered'
              ? 'missing-render'
              : sha256(imagePath) !== frame.approvedSha256
                || frame.approved.shotPlanSha256 !== sha256(SHOTS_FILE)
                || frame.approved.contractSha256 !== storyboardFrameContractSha256(shotPlan, sceneId, frame, board)
                ? 'stale-approval'
                : 'approved';
      console.log(`  ${frame.id.padEnd(28)} ${frame.kind.padEnd(14)} ${status.padEnd(9)} ${rendered}`);
    }
  }
  process.exit(0);
}

if (!scene || !frameId) usage('scene and frameId are required');

if (!SCENES.includes(scene)) usage(`unknown scene "${scene}"`);

const { file, board } = readBoard(scene);
const frame = findFrame(board, scene, frameId);

if (action === 'approve') {
  const by = flag('--by');
  if (!by) usage('--by is required: an approval without a reviewer is not an approval');
  const imagePath = renderedPath(scene, frameId);
  if (!existsSync(imagePath)) {
    usage(`frame "${frameId}" has not been rendered yet; run node tools/storyboard/render-keyframes.mjs ${scene}`);
  }
  const size = pngSize(imagePath);
  if (size.width !== shotPlan.stage.width || size.height !== shotPlan.stage.height) {
    usage(`frame is ${size.width}×${size.height}; expected ${shotPlan.stage.width}×${shotPlan.stage.height}`);
  }
  const contractHash = storyboardFrameContractSha256(shotPlan, scene, frame, board);
  requireFreshRender(scene, frameId, imagePath, contractHash);
  const sha = createHash('sha256').update(readFileSync(imagePath)).digest('hex');
  delete frame.rejected;
  frame.approved = {
    by,
    at: new Date().toISOString(),
    revision: (frame.approved?.revision ?? 0) + 1,
    ...(flag('--note') ? { note: flag('--note') } : {}),
    shotPlanSha256: sha256(SHOTS_FILE),
    contractSha256: contractHash,
  };
  frame.approvedSha256 = sha;
  writeBoard(file, board);
  console.log(`[STORYBOARD] approved ${scene}/${frameId} by ${by}`);
  console.log(`[STORYBOARD] bound to sha256 ${sha.slice(0, 16)}… (a changed frame invalidates this approval)`);
} else if (action === 'reject') {
  const by = flag('--by');
  const reason = flag('--reason');
  if (!by) usage('--by is required');
  if (!reason) usage('--reason is required: a rejection without a reason cannot be acted on');
  delete frame.approved;
  delete frame.approvedSha256;
  frame.rejected = { by, at: new Date().toISOString(), reason };
  writeBoard(file, board);
  console.log(`[STORYBOARD] rejected ${scene}/${frameId}: ${reason}`);
} else if (action === 'revoke') {
  delete frame.approved;
  delete frame.approvedSha256;
  delete frame.rejected;
  writeBoard(file, board);
  console.log(`[STORYBOARD] revoked ${scene}/${frameId}`);
} else {
  usage(`unknown action "${action}"`);
}
