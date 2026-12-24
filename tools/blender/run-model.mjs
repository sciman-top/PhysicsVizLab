#!/usr/bin/env node
/**
 * Unified portable-Blender 3D model build & optimize runner (ADR-059).
 *
 * Usage:
 *   node tools/blender/run-model.mjs --scene rheostat [--optimize]
 *   node tools/blender/run-model.mjs --scene dc-motor [--optimize]
 *   node tools/blender/run-model.mjs --all [--optimize]
 */
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { REPO_ROOT, resolveBlenderBinary } from './resolve-blender.mjs';

const MODEL_BUILD_SCRIPTS = {
  rheostat: 'tools/blender/build_rheostat_v3.py',
  'dc-motor': 'tools/blender/build_dc_motor.py',
  'magnetic-field': 'tools/blender/build_magnetic_field.py',
  'solenoid-ampere': 'tools/blender/build_solenoid_ampere.py',
};

const argv = process.argv.slice(2);
const runAll = argv.includes('--all');
const runOptimize = argv.includes('--optimize');
const sceneIdx = argv.indexOf('--scene');
const requestedScene = sceneIdx >= 0 ? argv[sceneIdx + 1] : '';

const targets = runAll
  ? Object.keys(MODEL_BUILD_SCRIPTS)
  : requestedScene
    ? [requestedScene]
    : Object.keys(MODEL_BUILD_SCRIPTS);

const blenderBin = resolveBlenderBinary();

for (const slug of targets) {
  const relScript = MODEL_BUILD_SCRIPTS[slug];
  if (!relScript) {
    console.error(`[build:models] Unknown 3D model "${slug}". Supported: ${Object.keys(MODEL_BUILD_SCRIPTS).join(', ')}`);
    process.exit(1);
  }
  const absScript = join(REPO_ROOT, relScript);
  if (!existsSync(absScript)) {
    console.error(`[build:models] Missing Blender script: ${relScript}`);
    process.exit(1);
  }
  console.log(`[build:models] (${slug}) ${blenderBin} -b --factory-startup --python ${relScript}`);
  const res = spawnSync(blenderBin, ['-b', '--factory-startup', '--python', absScript], {
    cwd: REPO_ROOT,
    stdio: 'inherit',
  });
  if (res.error) {
    console.error(`[build:models] Failed to launch Blender (${blenderBin}): ${res.error.message}`);
    process.exit(1);
  }
  if ((res.status ?? 1) !== 0) {
    process.exit(res.status ?? 1);
  }
}

if (runOptimize) {
  const optArgs = ['tools/models/optimize-glb.mjs', '--all', '--write'];
  console.log(`[build:models] Running node ${optArgs.join(' ')}`);
  const optRes = spawnSync(process.execPath, optArgs, { cwd: REPO_ROOT, stdio: 'inherit' });
  if ((optRes.status ?? 1) !== 0) process.exit(optRes.status ?? 1);

  console.log('[build:models] Running node tools/models/validate-models.mjs');
  const valRes = spawnSync(process.execPath, ['tools/models/validate-models.mjs'], { cwd: REPO_ROOT, stdio: 'inherit' });
  if ((valRes.status ?? 1) !== 0) process.exit(valRes.status ?? 1);
}
