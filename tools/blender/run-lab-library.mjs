#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(fileURLToPath(new URL('../..', import.meta.url)));

function resolveBlenderBinary() {
  if (process.env.BLENDER_BIN && existsSync(process.env.BLENDER_BIN)) {
    return process.env.BLENDER_BIN;
  }

  const portableRoot = join(ROOT, '.tools', 'blender');
  if (existsSync(portableRoot)) {
    const queue = [portableRoot];
    while (queue.length > 0) {
      const dir = queue.shift();
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const full = join(dir, entry.name);
        if (entry.isDirectory()) {
          queue.push(full);
        } else if (entry.name.toLowerCase() === 'blender.exe' || entry.name === 'blender') {
          return full;
        }
      }
    }
  }

  return 'blender';
}

const blenderBin = resolveBlenderBinary();
const scriptPath = join(ROOT, 'tools', 'blender', 'build_lab_asset_library.py');

console.log(`[lab-library] Running ${blenderBin} -b --factory-startup --python ${scriptPath}`);
const res = spawnSync(blenderBin, ['-b', '--factory-startup', '--python', scriptPath], {
  cwd: ROOT,
  stdio: 'inherit',
});

if (res.error) {
  console.error(`[lab-library] Failed to launch Blender (${blenderBin}): ${res.error.message}`);
  process.exit(1);
}
process.exit(res.status ?? 1);
