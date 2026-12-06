#!/usr/bin/env node
/**
 * Safe lossless glTF/GLB asset optimizer & triangle/texture budget auditor (ADR-050).
 *
 * Uses repository-installed `@gltf-transform/core` + `@gltf-transform/functions`
 * without adding new dependencies or non-core extensions, preserving 100%
 * Khronos glTF Validator (0 errors) and stable node name contracts.
 *
 * Safety invariants:
 *   - Refuses to touch the protected formal baseline `assets/models/rheostat.glb`.
 *   - Archives a timestamped copy of the original GLB into `_external/versions/models/`
 *     before writing when `--write` is passed.
 */
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { NodeIO } from '@gltf-transform/core';
import { dedup, inspect, prune, weld } from '@gltf-transform/functions';

const ROOT = resolve(fileURLToPath(new URL('../..', import.meta.url)));
const DEFAULT_TARGET = resolve(ROOT, 'assets/models/candidates/rheostat-v3/rheostat-v3.glb');
const PROTECTED_FORMAL = resolve(ROOT, 'assets/models/rheostat.glb');

const args = process.argv.slice(2);
const shouldWrite = args.includes('--write');
const targetArg = args.find((a) => !a.startsWith('-'));
const targetPath = targetArg ? resolve(ROOT, targetArg) : DEFAULT_TARGET;

if (targetPath === PROTECTED_FORMAL) {
  console.error('[optimize-glb] REFUSED: assets/models/rheostat.glb is a protected formal baseline.');
  process.exit(1);
}

function formatStamp(date = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`;
}

const beforeBytes = new Uint8Array(readFileSync(targetPath));
const beforeSha = createHash('sha256').update(beforeBytes).digest('hex');

const io = new NodeIO();
const doc = await io.readBinary(beforeBytes);
const beforeInfo = inspect(doc);
const beforeTris = beforeInfo.meshes.properties.reduce((s, m) => s + (m.glPrimitives ?? 0), 0);
const beforeVerts = beforeInfo.meshes.properties.reduce((s, m) => s + (m.vertices ?? 0), 0);

const docDedup = await io.readBinary(beforeBytes);
await docDedup.transform(
  dedup(),
  prune({ keepLeaves: true, keepSolidTextures: true, keepAttributes: true }),
);
const dedupBytes = await io.writeBinary(docDedup);

const docWeld = await io.readBinary(beforeBytes);
await docWeld.transform(
  dedup(),
  weld(),
  prune({ keepLeaves: true, keepSolidTextures: true, keepAttributes: true }),
);
const weldBytes = await io.writeBinary(docWeld);

const afterDoc = weldBytes.byteLength < dedupBytes.byteLength ? docWeld : docDedup;
const afterBytes = weldBytes.byteLength < dedupBytes.byteLength ? weldBytes : dedupBytes;
const afterSha = createHash('sha256').update(afterBytes).digest('hex');
const afterInfo = inspect(afterDoc);
const afterTris = afterInfo.meshes.properties.reduce((s, m) => s + (m.glPrimitives ?? 0), 0);
const afterVerts = afterInfo.meshes.properties.reduce((s, m) => s + (m.vertices ?? 0), 0);

const savedBytes = beforeBytes.byteLength - afterBytes.byteLength;
const savedPct = ((savedBytes / Math.max(1, beforeBytes.byteLength)) * 100).toFixed(1);

console.log(`[optimize-glb] Target : ${relative(ROOT, targetPath).replaceAll('\\', '/')}`);
console.log(
  `[optimize-glb] Size   : ${(beforeBytes.byteLength / 1024).toFixed(1)} KiB -> ${(afterBytes.byteLength / 1024).toFixed(1)} KiB `
  + `(saved ${(savedBytes / 1024).toFixed(1)} KiB / ${savedPct}%)`,
);
console.log(`[optimize-glb] Verts  : ${beforeVerts} -> ${afterVerts} | Triangles: ${beforeTris} -> ${afterTris}`);
console.log(`[optimize-glb] SHA256 : ${beforeSha.slice(0, 16)}… -> ${afterSha.slice(0, 16)}…`);

const topMeshes = [...afterInfo.meshes.properties]
  .sort((a, b) => (b.size ?? 0) - (a.size ?? 0))
  .slice(0, 6);
console.log('[optimize-glb] Top mesh payload budgets:');
for (const m of topMeshes) {
  console.log(
    `  - ${m.name || '(unnamed)'}: ${((m.size ?? 0) / 1024).toFixed(1)} KiB `
    + `(${m.vertices ?? 0} verts, ${m.glPrimitives ?? 0} tris)`,
  );
}

if (shouldWrite) {
  if (savedBytes > 0) {
    const backupDir = join(ROOT, '_external', 'versions', 'models');
    mkdirSync(backupDir, { recursive: true });
    const backupPath = join(backupDir, `${basename(targetPath, '.glb')}-${formatStamp()}.glb`);
    writeFileSync(backupPath, beforeBytes);
    writeFileSync(targetPath, afterBytes);
    console.log(`[optimize-glb] Archived previous GLB -> ${relative(ROOT, backupPath).replaceAll('\\', '/')}`);
    console.log('[optimize-glb] Wrote optimized GLB. Run `corepack pnpm validate:model:v3` to re-certify.');
  } else {
    console.log('[optimize-glb] Already optimal; no file modification needed.');
  }
} else {
  console.log('[optimize-glb] Dry-run complete. Pass `--write` to apply optimization.');
}
