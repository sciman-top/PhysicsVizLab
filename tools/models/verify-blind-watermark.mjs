#!/usr/bin/env node
/**
 * Standalone zero-dependency blind forensic watermark verifier & extractor.
 *
 * Usage:
 *   corepack pnpm verify:watermark                  # verify all committed 3D nameplate PNGs
 *   corepack pnpm verify:watermark -- <image.png>   # extract forensic payload from a specific PNG
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  extractBlindWatermarkFromPng,
  FORENSIC_PAYLOAD,
} from './lib/blind-watermark.mjs';

const DEFAULT_TARGETS = [
  'assets/nameplates/rheostat-v3-ceramic-albedo.png',
  'assets/nameplates/rheostat-v3-nameplate.png',
  'assets/nameplates/dc-motor-power-front.png',
  'assets/nameplates/joule-wall-stamp.png',
  'assets/nameplates/quad-center-plaque.png',
];

const cliArgs = process.argv.slice(2).filter((arg) => arg !== '--');
const targets = cliArgs.length > 0 ? cliArgs : DEFAULT_TARGETS;

let failed = 0;
for (const target of targets) {
  const abs = resolve(target);
  const result = extractBlindWatermarkFromPng(readFileSync(abs));
  const ok = Boolean(result.valid && result.payload === FORENSIC_PAYLOAD);
  const tag = ok ? 'PASS' : 'FAIL';
  console.log(
    `[WATERMARK][${tag}] ${target} · valid=${result.valid} · payload=${result.payload ?? 'none'} `
    + `· crc=${result.crcActual ?? 'n/a'} · conf=${result.confidence ?? 0} · copies=${result.copiesPerBit ?? 0} · seed=${result.seedMode ?? 'default'}`,
  );
  if (!ok) failed += 1;
}

if (failed > 0) {
  console.error(`[WATERMARK] ${failed}/${targets.length} file(s) failed forensic watermark verification.`);
  process.exit(1);
}
