#!/usr/bin/env node
/**
 * Spec-compliant glTF/GLB optimizer (ADR-056 / ADR-059).
 *
 * Auto-discovers all 3D GLB assets declared in `scenes/<topic>/<slug>/scene.json`
 * via `discoverScenes()`.
 *
 * Applies:
 *   1. `dedup()` + `weld()` + `prune()` (lossless geometry/accessor cleanup)
 *   2. `quantize()` (`KHR_mesh_quantization`, natively decoded by Three.js with zero WASM)
 *   3. Embedded PNG -> WebP transcoding (`EXT_texture_webp`, lossless for ORM/metallic-roughness
 *      maps, q=90 for albedo maps) via Python Pillow
 *   4. When `--write` modifies a GLB (or `--sync-manifest` is passed), automatically syncs
 *      `sizeBytes` and `sha256` in the owning `scene.json` so asset integrity never drifts.
 *
 * Usage:
 *   node tools/models/optimize-glb.mjs <path.glb> [--write]
 *   node tools/models/optimize-glb.mjs --all [--write] [--sync-manifest]
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { basename, join, relative, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTTextureWebP } from '@gltf-transform/extensions';
import { dedup, inspect, prune, quantize, weld } from '@gltf-transform/functions';
import { discoverScenes } from '../media/discover-scenes.mjs';

const ROOT = resolve(fileURLToPath(new URL('../..', import.meta.url)));

function discoverDefaultGlbTargets() {
  const scenes = discoverScenes();
  const ownersByAbs = new Map();
  const uniquePaths = [];
  for (const scene of scenes) {
    for (const asset of scene.assets ?? []) {
      if (!asset.uri || !asset.uri.toLowerCase().endsWith('.glb')) continue;
      const abs = resolve(ROOT, asset.uri);
      let owners = ownersByAbs.get(abs);
      if (!owners) {
        owners = [];
        ownersByAbs.set(abs, owners);
        uniquePaths.push(abs);
      }
      owners.push({ relUri: asset.uri, manifestRelPath: scene.manifestRelPath });
    }
  }
  return { uniquePaths, ownersByAbs };
}

const { uniquePaths: DISCOVERED_PATHS, ownersByAbs: OWNERS_BY_ABS } = discoverDefaultGlbTargets();

const args = process.argv.slice(2);
const shouldWrite = args.includes('--write');
const syncManifest = args.includes('--sync-manifest') || shouldWrite;
const optimizeAll = args.includes('--all');
const positional = args.filter((a) => !a.startsWith('-'));

const targets = optimizeAll
  ? DISCOVERED_PATHS
  : positional.length > 0
    ? positional.map((p) => resolve(ROOT, p))
    : DISCOVERED_PATHS.length > 0
      ? [DISCOVERED_PATHS[0]]
      : [];

function formatStamp(date = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`;
}

let cachedPythonRunner = null;

function resolvePythonRunner() {
  if (cachedPythonRunner) return cachedPythonRunner;
  const projectDir = resolve(ROOT, 'tools/models');
  try {
    execFileSync('uv', ['run', '--project', projectDir, 'python', '-c', 'import PIL'], {
      stdio: 'ignore',
    });
    cachedPythonRunner = { cmd: 'uv', prefix: ['run', '--project', projectDir, 'python'] };
    return cachedPythonRunner;
  } catch {
    const candidates = process.platform === 'win32' ? ['python', 'python3'] : ['python3', 'python'];
    for (const cmd of candidates) {
      try {
        execFileSync(cmd, ['-c', 'import PIL'], { stdio: 'ignore' });
        console.warn(`[optimize-glb] WARNING: uv-locked Pillow environment unavailable; falling back to system ${cmd}.`);
        cachedPythonRunner = { cmd, prefix: [] };
        return cachedPythonRunner;
      } catch {
        // Try next candidate
      }
    }
    throw new Error('[optimize-glb] No Python interpreter with Pillow (PIL) found. Run `uv sync --project tools/models` first.');
  }
}

function encodeImageToWebp(imageBytes, lossless) {
  const py = [
    'import io, sys',
    'from PIL import Image',
    'raw = sys.stdin.buffer.read()',
    'img = Image.open(io.BytesIO(raw))',
    'out = io.BytesIO()',
    lossless
      ? 'img.save(out, format="WEBP", lossless=True, method=6)'
      : 'img.save(out, format="WEBP", quality=90, method=6)',
    'sys.stdout.buffer.write(out.getvalue())',
  ].join('; ');
  const runner = resolvePythonRunner();
  const out = execFileSync(runner.cmd, [...runner.prefix, '-c', py], {
    input: Buffer.from(imageBytes),
    maxBuffer: 32 * 1024 * 1024,
  });
  return new Uint8Array(out.buffer, out.byteOffset, out.byteLength);
}

function isDataChannelTexture(doc, texture) {
  for (const mat of doc.getRoot().listMaterials()) {
    if (
      mat.getMetallicRoughnessTexture() === texture
      || mat.getOcclusionTexture() === texture
      || mat.getNormalTexture() === texture
    ) {
      return true;
    }
  }
  return /orm|rough|metal|normal/i.test(texture.getName());
}

async function syncOwningSceneManifest(targetPath, finalBytes, finalSha) {
  const owners = OWNERS_BY_ABS.get(targetPath);
  if (!owners || owners.length === 0) return;
  for (const meta of owners) {
    const manifestAbs = resolve(ROOT, meta.manifestRelPath);
    const raw = readFileSync(manifestAbs, 'utf-8');
    const parsed = JSON.parse(raw);
    let changed = false;
    for (const asset of parsed.assets ?? []) {
      if (asset.uri === meta.relUri) {
        if (asset.sizeBytes !== finalBytes.byteLength || asset.sha256 !== finalSha) {
          asset.sizeBytes = finalBytes.byteLength;
          asset.sha256 = finalSha;
          changed = true;
        }
      }
    }
    if (changed) {
      await writeBinaryAtomic(manifestAbs, Buffer.from(`${JSON.stringify(parsed, null, 2)}\n`, 'utf-8'));
      console.log(`[optimize-glb] Synced manifest -> ${meta.manifestRelPath} (sizeBytes=${finalBytes.byteLength}, sha256=${finalSha.slice(0, 16)}…)`);
    }
  }
}

async function writeBinaryAtomic(targetPath, bytes) {
  const tmpPath = `${targetPath}.tmp`;
  writeFileSync(tmpPath, bytes);
  for (let attempt = 0; attempt < 5; attempt += 1) {
    try {
      renameSync(tmpPath, targetPath);
      return;
    } catch (err) {
      if (attempt === 4) {
        rmSync(tmpPath, { force: true });
        throw err;
      }
      await sleep(120 * (attempt + 1));
    }
  }
}

async function optimizeTarget(targetPath) {
  const beforeBytes = new Uint8Array(readFileSync(targetPath));
  const beforeSha = createHash('sha256').update(beforeBytes).digest('hex');

  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
  const doc = await io.readBinary(beforeBytes);
  const beforeInfo = inspect(doc);
  const beforeTris = beforeInfo.meshes.properties.reduce((s, m) => s + (m.glPrimitives ?? 0), 0);
  const beforeVerts = beforeInfo.meshes.properties.reduce((s, m) => s + (m.vertices ?? 0), 0);

  await doc.transform(
    dedup(),
    weld(),
    quantize(),
    prune({ keepLeaves: true, keepSolidTextures: true, keepAttributes: true }),
  );

  let webpConverted = 0;
  let hasWebp = false;
  for (const texture of doc.getRoot().listTextures()) {
    const mime = texture.getMimeType();
    const image = texture.getImage();
    if (!image) continue;
    if (mime === 'image/webp') {
      hasWebp = true;
      continue;
    }
    if (mime !== 'image/png') continue;
    const lossless = isDataChannelTexture(doc, texture);
    const webp = encodeImageToWebp(image, lossless);
    if (webp.byteLength < image.byteLength) {
      texture.setImage(webp);
      texture.setMimeType('image/webp');
      webpConverted += 1;
      hasWebp = true;
    }
  }
  if (hasWebp) {
    doc.createExtension(EXTTextureWebP).setRequired(true);
  }

  const afterBytes = await io.writeBinary(doc);
  const afterSha = createHash('sha256').update(afterBytes).digest('hex');
  const afterInfo = inspect(doc);
  const afterTris = afterInfo.meshes.properties.reduce((s, m) => s + (m.glPrimitives ?? 0), 0);
  const afterVerts = afterInfo.meshes.properties.reduce((s, m) => s + (m.vertices ?? 0), 0);

  const savedBytes = beforeBytes.byteLength - afterBytes.byteLength;
  const savedPct = ((savedBytes / Math.max(1, beforeBytes.byteLength)) * 100).toFixed(1);

  console.log(`[optimize-glb] Target : ${relative(ROOT, targetPath).replaceAll('\\', '/')}`);
  console.log(
    `[optimize-glb] Size   : ${(beforeBytes.byteLength / 1024).toFixed(1)} KiB -> ${(afterBytes.byteLength / 1024).toFixed(1)} KiB `
    + `(saved ${(savedBytes / 1024).toFixed(1)} KiB / ${savedPct}% | webp=${webpConverted})`,
  );
  console.log(`[optimize-glb] Verts  : ${beforeVerts} -> ${afterVerts} | Triangles: ${beforeTris} -> ${afterTris}`);
  console.log(`[optimize-glb] SHA256 : ${beforeSha.slice(0, 16)}… -> ${afterSha.slice(0, 16)}…`);

  if (shouldWrite) {
    let finalBytes = beforeBytes;
    let finalSha = beforeSha;
    if (savedBytes > 0) {
      const backupDir = join(ROOT, '_external', 'versions', 'models');
      mkdirSync(backupDir, { recursive: true });
      const backupPath = join(backupDir, `${basename(targetPath, '.glb')}-${formatStamp()}.glb`);
      writeFileSync(backupPath, beforeBytes);
      await writeBinaryAtomic(targetPath, afterBytes);
      finalBytes = afterBytes;
      finalSha = afterSha;
      console.log(`[optimize-glb] Archived previous GLB -> ${relative(ROOT, backupPath).replaceAll('\\', '/')}`);
    } else {
      console.log('[optimize-glb] Already optimal; no file modification needed.');
    }
    if (syncManifest) {
      await syncOwningSceneManifest(targetPath, finalBytes, finalSha);
    }
  } else if (syncManifest) {
    await syncOwningSceneManifest(targetPath, beforeBytes, beforeSha);
  }
}

for (const targetPath of targets) {
  await optimizeTarget(targetPath);
}

if (!shouldWrite) {
  console.log('[optimize-glb] Dry-run complete. Pass `--write` to apply optimization.');
}
