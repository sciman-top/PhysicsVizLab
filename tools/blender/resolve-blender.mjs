import { existsSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const REPO_ROOT = resolve(fileURLToPath(new URL('../..', import.meta.url)));

/**
 * Shared Blender 4.5 LTS binary resolver across all local Blender tooling (ADR-059).
 * Resolution order: `BLENDER_BIN` env -> repo-local `.tools/blender/` portable -> PATH `blender`.
 */
export function resolveBlenderBinary(root = REPO_ROOT) {
  if (process.env.BLENDER_BIN && existsSync(process.env.BLENDER_BIN)) {
    return process.env.BLENDER_BIN;
  }

  const portableRoot = join(root, '.tools', 'blender');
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
