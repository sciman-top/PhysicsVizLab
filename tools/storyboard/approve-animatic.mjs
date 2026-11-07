#!/usr/bin/env node
// Record human approval of a current animatic, bound to its SHA256.
import { spawn } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT, SHOTS_FILE, assertJsonSchema, loadShotPlan, loadStoryboard, sha256 } from './runtime.mjs';

const [action, scene, ...rest] = process.argv.slice(2);
const flag = (name) => {
  const index = rest.indexOf(name);
  return index >= 0 && rest[index + 1] ? rest[index + 1] : null;
};
const plan = loadShotPlan();
const approvalsFile = join(ROOT, 'storyboard', 'animatics.json');
const approvalsSchemaFile = join(ROOT, 'storyboard', 'animatics.schema.json');
const renderReportFile = join(ROOT, 'evidence', 'storyboard', 'animatic-render.json');

function usage(message) {
  if (message) console.error(`error: ${message}`);
  console.error(`Usage:
  approve-animatic.mjs approve <scene> --by "name" [--note "…"]
  approve-animatic.mjs reject  <scene> --by "name" --reason "…"
  approve-animatic.mjs revoke  <scene>
  approve-animatic.mjs list`);
  process.exit(1);
}

if (!existsSync(approvalsFile)) usage('storyboard/animatics.json is missing');
const approvals = JSON.parse(readFileSync(approvalsFile, 'utf8'));
assertJsonSchema(approvals, approvalsSchemaFile, 'storyboard/animatics.json');

if (action === 'list') {
  for (const sceneId of Object.keys(plan.scenes)) {
    const record = approvals.scenes[sceneId];
    const output = join(ROOT, 'storyboard', 'animatics', `${sceneId}-animatic.mp4`);
    const status = record?.rejected
      ? 'rejected'
      : !record?.approved
        ? 'pending'
        : !record.approvedSha256 || !record.shotPlanSha256 || !record.storyboardSha256
          ? 'approved-without-binding'
          : !existsSync(output)
            ? 'missing-render'
            : sha256(output) !== record.approvedSha256
              || record.shotPlanSha256 !== sha256(SHOTS_FILE)
              || record.storyboardSha256 !== sha256(loadStoryboard(plan, sceneId).file)
              ? 'stale-approval'
              : 'approved';
    console.log(`${sceneId.padEnd(12)} ${status}`);
  }
  process.exit(0);
}

if (!scene || !plan.scenes[scene]) usage('a valid scene is required');
const output = join(ROOT, 'storyboard', 'animatics', `${scene}-animatic.mp4`);

if (action === 'approve') {
  const by = flag('--by');
  if (!by) usage('--by is required');
  if (!existsSync(output)) usage(`render storyboard/animatics/${scene}-animatic.mp4 first`);
  const keyframeGate = spawn(
    process.execPath,
    [join(ROOT, 'tools', 'storyboard', 'render-keyframes.mjs'), scene, '--check'],
    { cwd: ROOT, stdio: 'inherit' },
  );
  const gateExit = await new Promise((resolveExit, reject) => {
    keyframeGate.on('error', reject);
    keyframeGate.on('exit', resolveExit);
  });
  if (gateExit !== 0) {
    console.error('[ANIMATIC] approval refused: current keyframes for this scene are not approved.');
    process.exit(1);
  }
  if (!existsSync(renderReportFile)) usage('no current animatic render receipt; run pnpm storyboard:animatic before approving');
  const renderReport = JSON.parse(readFileSync(renderReportFile, 'utf8'));
  const rendered = renderReport.results?.find((entry) => entry.scene === scene);
  const storyboard = loadStoryboard(plan, scene);
  if (!rendered
    || rendered.sha256 !== sha256(output)
    || rendered.shotPlanSha256 !== sha256(SHOTS_FILE)
    || rendered.storyboardSha256 !== sha256(storyboard.file)) {
    usage(`animatic ${scene} is not bound to the current render receipt; rerun pnpm storyboard:animatic`);
  }
  approvals.scenes[scene] = {
    approved: {
      by,
      at: new Date().toISOString(),
      ...(flag('--note') ? { note: flag('--note') } : {}),
    },
    approvedSha256: sha256(output),
    shotPlanSha256: sha256(SHOTS_FILE),
    storyboardSha256: sha256(storyboard.file),
  };
  console.log(`[ANIMATIC] approved ${scene} by ${by}`);
} else if (action === 'reject') {
  const by = flag('--by');
  const reason = flag('--reason');
  if (!by) usage('--by is required');
  if (!reason) usage('--reason is required');
  approvals.scenes[scene] = {
    rejected: { by, at: new Date().toISOString(), reason },
  };
  console.log(`[ANIMATIC] rejected ${scene}: ${reason}`);
} else if (action === 'revoke') {
  delete approvals.scenes[scene];
  console.log(`[ANIMATIC] revoked ${scene}`);
} else {
  usage(`unknown action "${action}"`);
}

writeFileSync(approvalsFile, `${JSON.stringify(approvals, null, 2)}\n`);
