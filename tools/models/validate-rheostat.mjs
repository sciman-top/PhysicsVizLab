#!/usr/bin/env node
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import validator from 'gltf-validator';
// GLB 资源统计来自 gltf-transform（MIT）：validator 只证明格式合法，
// 资源构成（网格/材质/纹理/顶点数）是资产台账与"画面几何必须来自资产"
// 不变量的背景证据，validator 本身不输出。
import { NodeIO } from '@gltf-transform/core';
import { inspect } from '@gltf-transform/functions';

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
// `rod` may be a single node or a declared list. The GLB ships the rod as two
// stubs so it cannot pass through the slider carriage; the manifest and this
// gate must require exactly the nodes the builder writes, otherwise a rebuild
// that drops one stub still validates.
const rodNodes = source.stableNodeNames.rodNodes ?? [source.stableNodeNames.rod];
const requiredNodeNames = [
  source.stableNodeNames.wire,
  source.stableNodeNames.slider,
  source.stableNodeNames.ceramic,
  ...rodNodes,
  ...source.stableNodeNames.terminals,
];
const missingStableNodes = requiredNodeNames.filter((name) => !glbNodeNames.has(name));

const report = await validator.validateBytes(new Uint8Array(bytes), {
  uri: 'rheostat.glb',
  format: 'glb',
  maxIssues: 0,
  writeTimestamp: false,
});

// 资源构成统计：inspect 的数值与 validator 的 0-error 相互独立，二者合并
// 才同时回答"格式是否合法"与"包里到底装了什么"。@gltf-transform 4.x 的
// inspect 只给逐项统计，聚合值在这里自算。
const document = await new NodeIO().readBinary(new Uint8Array(bytes));
const gltfReport = inspect(document);
const sumMeshStat = (field) => gltfReport.meshes.properties.reduce((total, item) => total + (item[field] ?? 0), 0);
const assetStats = {
  scenes: gltfReport.scenes.properties.length,
  meshes: gltfReport.meshes.properties.length,
  primitives: sumMeshStat('meshPrimitives'),
  glPrimitives: sumMeshStat('glPrimitives'),
  vertices: sumMeshStat('vertices'),
  materials: gltfReport.materials.properties.length,
  textures: gltfReport.textures.properties.length,
};

const result = {
  validatorVersion: validator.version,
  file: 'assets/models/rheostat.glb',
  sizeBytes: bytes.byteLength,
  sha256,
  issues: report.issues,
  info: report.info,
  assetStats,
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
console.log(
  `[GLTF] assets: meshes=${assetStats.meshes} primitives=${assetStats.primitives} vertices=${assetStats.vertices} materials=${assetStats.materials} textures=${assetStats.textures}`,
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
