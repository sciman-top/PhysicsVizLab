#!/usr/bin/env node
/**
 * Unified portable-Blender 3D model & lab-library build runner (ADR-059).
 *
 * Auto-discovers 3D model build scripts from `scenes/<topic>/<slug>/scene.json`
 * (`modelSpec` -> `generator` field, falling back to `tools/blender/build_<slug>*.py`).
 *
 * Usage:
 *   node tools/blender/run-model.mjs --scene rheostat [--optimize]
 *   node tools/blender/run-model.mjs --all [--optimize]
 *   node tools/blender/run-model.mjs --lab-library
 *   node tools/blender/run-model.mjs --lab-library-preview
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { discoverScenes } from '../media/discover-scenes.mjs';
import { REPO_ROOT, resolveBlenderBinary } from './resolve-blender.mjs';

function discoverModelBuildScripts() {
  const map = {};
  for (const scene of discoverScenes(REPO_ROOT)) {
    if (!scene.modelSpec) continue;
    const specPath = join(REPO_ROOT, scene.modelSpec);
    let scriptRel = null;
    if (existsSync(specPath)) {
      try {
        const spec = JSON.parse(readFileSync(specPath, 'utf-8'));
        const declared = typeof spec.generator === 'string' && spec.generator.trim()
          ? spec.generator.trim()
          : typeof spec.source === 'string' && spec.source.trim().endsWith('.py')
            ? spec.source.trim()
            : null;
        if (declared) {
          scriptRel = declared.replaceAll('\\', '/');
        }
      } catch {
        // Fall through to naming convention lookup
      }
    }
    if (!scriptRel) {
      const underscore = scene.slug.replaceAll('-', '_');
      const candidates = [
        `tools/blender/build_${underscore}_v3.py`,
        `tools/blender/build_${underscore}.py`,
        `tools/blender/build_${underscore}_bench.py`,
      ];
      scriptRel = candidates.find((c) => existsSync(join(REPO_ROOT, c))) ?? null;
    }
    if (scriptRel) {
      map[scene.slug] = scriptRel;
    }
  }
  return map;
}

const MODEL_BUILD_SCRIPTS = discoverModelBuildScripts();

const argv = process.argv.slice(2);
const blenderBin = resolveBlenderBinary();

function runBlenderScript(label, relScript) {
  const absScript = join(REPO_ROOT, relScript);
  if (!existsSync(absScript)) {
    console.error(`[${label}] Missing Blender script: ${relScript}`);
    process.exit(1);
  }
  console.log(`[${label}] ${blenderBin} -b --factory-startup --python ${relScript}`);
  const res = spawnSync(blenderBin, ['-b', '--factory-startup', '--python', absScript], {
    cwd: REPO_ROOT,
    stdio: 'inherit',
  });
  if (res.error) {
    console.error(`[${label}] Failed to launch Blender (${blenderBin}): ${res.error.message}`);
    process.exit(1);
  }
  if ((res.status ?? 1) !== 0) {
    process.exit(res.status ?? 1);
  }
}

if (argv.includes('--lab-library')) {
  runBlenderScript('build:lab-library', 'tools/blender/build_lab_asset_library.py');
  process.exit(0);
}

if (argv.includes('--lab-library-preview')) {
  runBlenderScript('lookdev:lab-library', 'tools/blender/render_lab_library_preview.py');
  process.exit(0);
}

const runAll = argv.includes('--all');
const runOptimize = argv.includes('--optimize');
const sceneIdx = argv.indexOf('--scene');
const requestedScene = sceneIdx >= 0 ? argv[sceneIdx + 1] : '';

if (sceneIdx >= 0 && (!requestedScene || requestedScene.startsWith('--'))) {
  console.error(
    `[build:models] Missing model slug after --scene. Supported: ${Object.keys(MODEL_BUILD_SCRIPTS).join(', ')}`,
  );
  process.exit(1);
}

const targets = runAll
  ? Object.keys(MODEL_BUILD_SCRIPTS)
  : requestedScene
    ? [requestedScene]
    : Object.keys(MODEL_BUILD_SCRIPTS);

for (const slug of targets) {
  const relScript = MODEL_BUILD_SCRIPTS[slug];
  if (!relScript) {
    console.error(`[build:models] Unknown 3D model "${slug}". Supported: ${Object.keys(MODEL_BUILD_SCRIPTS).join(', ')}`);
    process.exit(1);
  }
  runBlenderScript(`build:models:${slug}`, relScript);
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
