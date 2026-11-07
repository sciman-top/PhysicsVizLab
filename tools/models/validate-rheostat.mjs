#!/usr/bin/env node
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import validator from 'gltf-validator';

const ROOT = resolve(fileURLToPath(new URL('../..', import.meta.url)));
const INPUT = resolve(ROOT, 'assets/models/rheostat.glb');
const SOURCE = resolve(ROOT, 'assets/models/rheostat.source.json');
const OUTPUT = resolve(ROOT, 'evidence/T02/gltf-validation.json');
const bytes = readFileSync(INPUT);
const source = JSON.parse(readFileSync(SOURCE, 'utf8'));
const sha256 = createHash('sha256').update(bytes).digest('hex');

function readGlbJson(buffer) {
  if (buffer.toString('ascii', 0, 4) !== 'glTF') throw new Error('rheostat.glb has no glTF magic header');
  if (buffer.readUInt32LE(4) !== 2) throw new Error('rheostat.glb is not glTF version 2');
  let offset = 12;
  while (offset + 8 <= buffer.length) {
    const chunkLength = buffer.readUInt32LE(offset);
    const chunkType = buffer.readUInt32LE(offset + 4);
    const chunk = buffer.subarray(offset + 8, offset + 8 + chunkLength);
    if (chunkType === 0x4e4f534a) return JSON.parse(chunk.toString('utf8').replace(/\0+$/g, ''));
    offset += 8 + chunkLength;
  }
  throw new Error('rheostat.glb has no JSON chunk');
}

const glbJson = readGlbJson(bytes);
const glbNodeNames = new Set((glbJson.nodes ?? []).map((node) => node.name).filter(Boolean));
const requiredNodeNames = [
  source.stableNodeNames.wire,
  source.stableNodeNames.slider,
  source.stableNodeNames.ceramic,
  source.stableNodeNames.rod,
  ...source.stableNodeNames.terminals,
];
const missingStableNodes = requiredNodeNames.filter((name) => !glbNodeNames.has(name));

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
  semanticContract: {
    requiredStableNodeNames: requiredNodeNames,
    missingStableNodeNames: missingStableNodes,
    glbNodeCount: glbNodeNames.size,
  },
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
if (missingStableNodes.length > 0) {
  console.error(`[GLTF][ERROR] missing stable node(s): ${missingStableNodes.join(', ')}`);
  process.exit(1);
}
