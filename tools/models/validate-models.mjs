#!/usr/bin/env node
/**
 * Unified data-driven 3D GLB validator (ADR-056 / P1-4).
 *
 * Auto-discovers every 3D scene from `scenes/<topic>/<slug>/scene.json` and
 * validates each declared GLB against:
 *   1. Exact `sizeBytes` and `sha256` declared in `scene.json`
 *   2. Khronos `gltf-validator` (0 errors, 0 warnings)
 *   3. `asset.copyright` tokens from `src/design/attribution.json`
 *   4. All `stableNodeNames` & `attributionMaterials` declared in `modelSpec`
 *
 * Usage:
 *   corepack pnpm validate:models
 */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import validator from 'gltf-validator';
import { discoverScenes } from '../media/discover-scenes.mjs';

const ROOT = resolve(fileURLToPath(new URL('../..', import.meta.url)));
const ATTRIBUTION = JSON.parse(readFileSync(resolve(ROOT, 'src/design/attribution.json'), 'utf-8'));

function parseGlbJson(buf) {
  if (buf.readUInt32LE(0) !== 0x46546c67) {
    throw new Error('Not a valid binary GLB header');
  }
  const chunkLen = buf.readUInt32LE(12);
  const chunkType = buf.readUInt32LE(16);
  if (chunkType !== 0x4e4f534a) {
    throw new Error('First GLB chunk is not JSON');
  }
  return JSON.parse(buf.subarray(20, 20 + chunkLen).toString('utf-8'));
}

function collectStableNames(stableNodeNames) {
  const names = [];
  if (!stableNodeNames || typeof stableNodeNames !== 'object') return names;
  for (const val of Object.values(stableNodeNames)) {
    if (typeof val === 'string') names.push(val);
    else if (Array.isArray(val)) {
      for (const item of val) {
        if (typeof item === 'string') names.push(item);
      }
    }
  }
  return [...new Set(names)];
}

const scenes = discoverScenes(ROOT);
let validatedCount = 0;

for (const scene of scenes) {
  const glbAssets = scene.assets.filter((a) => a.type === 'model/gltf-binary');
  if (glbAssets.length === 0) continue;

  const sceneSpecPath = scene.modelSpec ? resolve(ROOT, scene.modelSpec) : null;
  const sceneSpecStem = sceneSpecPath
    ? sceneSpecPath.replace(/\.source\.json$/i, '')
    : null;

  for (const asset of glbAssets) {
    const absPath = resolve(ROOT, asset.uri);
    if (!existsSync(absPath)) {
      throw new Error(`[validate:models] ${scene.slug}: missing GLB ${asset.uri}`);
    }
    const siblingSpecPath = absPath.replace(/\.glb$/i, '.source.json');
    let spec = null;
    if (existsSync(siblingSpecPath)) {
      spec = JSON.parse(readFileSync(siblingSpecPath, 'utf-8'));
    } else if (
      sceneSpecPath &&
      existsSync(sceneSpecPath) &&
      (glbAssets.length === 1 || absPath.replace(/\.glb$/i, '') === sceneSpecStem)
    ) {
      spec = JSON.parse(readFileSync(sceneSpecPath, 'utf-8'));
    }
    const buf = readFileSync(absPath);
    const sha256 = createHash('sha256').update(buf).digest('hex');

    if (typeof asset.sizeBytes !== 'number' || !Number.isInteger(asset.sizeBytes) || asset.sizeBytes <= 0) {
      throw new Error(
        `[validate:models] ${scene.slug}: ${asset.uri} must declare a positive integer sizeBytes in scene.json`,
      );
    }
    if (buf.byteLength !== asset.sizeBytes) {
      throw new Error(
        `[validate:models] ${scene.slug}: ${asset.uri} sizeBytes=${buf.byteLength} !== declared ${asset.sizeBytes}`,
      );
    }
    if (typeof asset.sha256 !== 'string' || !/^[a-f0-9]{64}$/i.test(asset.sha256)) {
      throw new Error(
        `[validate:models] ${scene.slug}: ${asset.uri} must declare a valid 64-hex sha256 in scene.json`,
      );
    }
    if (sha256 !== asset.sha256) {
      throw new Error(
        `[validate:models] ${scene.slug}: ${asset.uri} sha256=${sha256} !== declared ${asset.sha256}`,
      );
    }

    const report = await validator.validateBytes(new Uint8Array(buf));
    if (report.issues.numErrors > 0 || report.issues.numWarnings > 0) {
      const details = report.issues.messages
        .filter((m) => m.severity <= 1)
        .map((m) => `${m.code}: ${m.message}`)
        .join('; ');
      throw new Error(
        `[validate:models] ${scene.slug}: gltf-validator failed (errors=${report.issues.numErrors}, warnings=${report.issues.numWarnings}): ${details}`,
      );
    }

    const gltf = parseGlbJson(buf);
    const copyright = String(gltf.asset?.copyright ?? '');
    for (const token of ATTRIBUTION.licenses.requiredAssetCopyrightTokens) {
      if (!copyright.includes(token)) {
        throw new Error(
          `[validate:models] ${scene.slug}: ${asset.uri} asset.copyright missing token "${token}" (got "${copyright}")`,
        );
      }
    }

    const nodeNames = new Set((gltf.nodes ?? []).map((n) => n.name).filter(Boolean));
    const materialNames = new Set((gltf.materials ?? []).map((m) => m.name).filter(Boolean));

    if (spec) {
      const missingNodes = collectStableNames(spec.stableNodeNames).filter((name) => !nodeNames.has(name));
      if (missingNodes.length > 0) {
        throw new Error(`[validate:models] ${scene.slug}: missing stable GLB nodes: ${missingNodes.join(', ')}`);
      }
      const missingMats = (spec.attributionMaterials ?? []).filter((name) => !materialNames.has(name));
      if (missingMats.length > 0) {
        throw new Error(`[validate:models] ${scene.slug}: missing attribution materials: ${missingMats.join(', ')}`);
      }
    }

    validatedCount += 1;
    console.log(
      `[validate:models] PASS ${scene.slug} · ${asset.uri} · ${(buf.byteLength / 1024).toFixed(1)} KiB · `
      + `nodes=${nodeNames.size} · materials=${materialNames.size} · gltf-validator 0 err / 0 warn`,
    );
  }
}

if (validatedCount === 0) {
  throw new Error('[validate:models] No 3D GLB assets found in any scene.json');
}
console.log(`[validate:models] ALL ${validatedCount} 3D model(s) verified.`);
