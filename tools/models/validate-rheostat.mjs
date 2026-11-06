#!/usr/bin/env node
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import validator from 'gltf-validator';

const ROOT = resolve(fileURLToPath(new URL('../..', import.meta.url)));
const INPUT = resolve(ROOT, 'assets/models/rheostat.glb');
const OUTPUT = resolve(ROOT, 'evidence/T02/gltf-validation.json');
const bytes = readFileSync(INPUT);
const sha256 = createHash('sha256').update(bytes).digest('hex');

const report = await validator.validateBytes(new Uint8Array(bytes), {
  uri: 'rheostat.glb',
  format: 'glb',
  maxIssues: 0,
  writeTimestamp: false,
});

const result = {
  validatorVersion: validator.version,
  file: 'assets/models/rheostat.glb',
  sizeBytes: bytes.byteLength,
  sha256,
  issues: report.issues,
  info: report.info,
};
mkdirSync(dirname(OUTPUT), { recursive: true });
writeFileSync(OUTPUT, JSON.stringify(result, null, 2) + '\n');

console.log(
  `[GLTF] errors=${report.issues.numErrors} warnings=${report.issues.numWarnings} infos=${report.issues.numInfos} sha256=${sha256}`,
);
if (report.issues.numErrors > 0) {
  for (const message of report.issues.messages.filter((item) => item.severity === 0)) {
    console.error(`[GLTF][ERROR] ${message.code}: ${message.message} @ ${message.pointer}`);
  }
  process.exit(1);
}
