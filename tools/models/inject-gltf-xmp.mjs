#!/usr/bin/env node
/**
 * Inject Khronos `KHR_xmp_json_ld` attribution metadata into PhysicsVizLab 3D classroom GLB assets (ADR-054).
 *
 * Usage:
 *   corepack pnpm models:xmp                       # inject standard KHR_xmp_json_ld into all classroom 3D GLBs
 *   corepack pnpm models:xmp -- <path.glb> <title> # inject into a specific GLB
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { injectGltfXmpMetadata, inspectGltfXmpMetadata } from './lib/gltf-xmp.mjs';

const DEFAULT_TARGETS = [
  {
    glb: 'assets/models/candidates/rheostat-v3/rheostat-v3.glb',
    title: 'PhysicsVizLab — 滑动变阻器 3D 教学模型 (V3)',
    description: 'Junior-high physics sliding rheostat 3D parametric apparatus with dual-channel PBR ceramic glaze and maker stamps.',
  },
  {
    glb: 'assets/models/candidates/dc-motor-3d/dc-motor.glb',
    title: 'PhysicsVizLab — 直流电动机 3D 教学模型',
    description: 'Junior-high physics DC motor 3D parametric apparatus with commutator, carbon brushes, and integrated power-supply nameplate.',
  },
];

const args = process.argv.slice(2).filter((arg) => arg !== '--');
const targets = args.length >= 1
  ? [{ glb: args[0], title: args[1] ?? 'PhysicsVizLab 3D Teaching Apparatus', description: '' }]
  : DEFAULT_TARGETS;

for (const target of targets) {
  const abs = resolve(target.glb);
  const raw = readFileSync(abs);
  const patched = injectGltfXmpMetadata(raw, { title: target.title, description: target.description });
  const audit = inspectGltfXmpMetadata(patched);
  if (!audit.passed) {
    console.error(`[GLTF-XMP][FAIL] ${target.glb}: missing ${audit.missing.join(', ')}`);
    process.exit(1);
  }
  writeFileSync(abs, patched);
  console.log(
    `[GLTF-XMP][OK] ${target.glb} (${(patched.length / 1024).toFixed(1)} KiB) · `
    + `spdx=${audit.spdxLicense} · creator=${audit.creators.join(', ')}`,
  );
}
