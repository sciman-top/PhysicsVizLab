#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { REPO_ROOT, resolveBlenderBinary } from './resolve-blender.mjs';

const blenderBin = resolveBlenderBinary();
const scriptPath = join(REPO_ROOT, 'tools', 'blender', 'render_lab_library_preview.py');
const res = spawnSync(blenderBin, ['-b', '--factory-startup', '--python', scriptPath], {
  cwd: REPO_ROOT,
  stdio: 'inherit',
});

if (res.error) {
  console.error(`[lookdev:lab-library] Failed to launch Blender (${blenderBin}): ${res.error.message}`);
  process.exit(1);
}
process.exit(res.status ?? 1);
