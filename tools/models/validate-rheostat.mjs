#!/usr/bin/env node
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import validator from 'gltf-validator';
import { NodeIO } from '@gltf-transform/core';
import { inspect } from '@gltf-transform/functions';
import { parseArgv } from '../storyboard/lib/cli.mjs';

const ROOT = resolve(fileURLToPath(new URL('../..', import.meta.url)));
const { flagValue } = parseArgv(process.argv.slice(2), {
  flagsWithValue: ['--source', '--glb', '--out'],
});

const SOURCE = resolve(ROOT, flagValue('--source', 'assets/models/rheostat.source.json'));
const source = JSON.parse(readFileSync(SOURCE, 'utf8'));
const INPUT = resolve(ROOT, flagValue('--glb', source.glb ?? 'assets/models/rheostat.glb'));
const OUTPUT = resolve(ROOT, flagValue('--out', 'evidence/T02/gltf-validation.json'));
const bytes = readFileSync(INPUT);
const sha256 = createHash('sha256').update(bytes).digest('hex');

function readGlbJson(buffer) {
  if (buffer.toString('ascii', 0, 4) !== 'glTF') throw new Error(`${INPUT} has no glTF magic header`);
  if (buffer.readUInt32LE(4) !== 2) throw new Error(`${INPUT} is not glTF version 2`);
  let offset = 12;
  while (offset + 8 <= buffer.length) {
    const chunkLength = buffer.readUInt32LE(offset);
    const chunkType = buffer.readUInt32LE(offset + 4);
    const chunk = buffer.subarray(offset + 8, offset + 8 + chunkLength);
    if (chunkType === 0x4e4f534a) return JSON.parse(chunk.toString('utf8').replace(/\0+$/g, ''));
    offset += 8 + chunkLength;
  }
  throw new Error(`${INPUT} has no JSON chunk`);
}

function transformPoint(m, x, y, z) {
  return [
    m[0] * x + m[4] * y + m[8] * z + m[12],
    m[1] * x + m[5] * y + m[9] * z + m[13],
    m[2] * x + m[6] * y + m[10] * z + m[14],
  ];
}

function computeNodeWorldBounds(node) {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  let vertexCount = 0;

  const visit = (current) => {
    const mesh = current.getMesh();
    if (mesh) {
      const worldMatrix = current.getWorldMatrix();
      for (const primitive of mesh.listPrimitives()) {
        const position = primitive.getAttribute('POSITION');
        if (!position) continue;
        const count = position.getCount();
        vertexCount += count;
        const p = [0, 0, 0];
        for (let i = 0; i < count; i += 1) {
          position.getElement(i, p);
          const [wx, wy, wz] = transformPoint(worldMatrix, p[0], p[1], p[2]);
          if (wx < min[0]) min[0] = wx;
          if (wy < min[1]) min[1] = wy;
          if (wz < min[2]) min[2] = wz;
          if (wx > max[0]) max[0] = wx;
          if (wy > max[1]) max[1] = wy;
          if (wz > max[2]) max[2] = wz;
        }
      }
    }
    for (const child of current.listChildren()) visit(child);
  };

  visit(node);
  if (vertexCount === 0) return null;
  const round3 = (v) => Number(v.toFixed(4));
  return {
    vertices: vertexCount,
    min: min.map(round3),
    max: max.map(round3),
    size: [round3(max[0] - min[0]), round3(max[1] - min[1]), round3(max[2] - min[2])],
    center: [
      round3((min[0] + max[0]) / 2),
      round3((min[1] + max[1]) / 2),
      round3((min[2] + max[2]) / 2),
    ],
  };
}

const glbJson = readGlbJson(bytes);
const glbNodeNames = new Set((glbJson.nodes ?? []).map((node) => node.name).filter(Boolean));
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
  uri: relative(ROOT, INPUT).replaceAll('\\', '/'),
  format: 'glb',
  maxIssues: 0,
  writeTimestamp: false,
});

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

// Geometric invariant audit (ADR-043): inspect real world-space bounding boxes
// of every declared stable node so scale / axis / height drift is caught at
// asset validation time instead of waiting for manual screenshot inspection.
const nodesByName = new Map(document.getRoot().listNodes().map((node) => [node.getName(), node]));
const nodeBounds = {};
const geometryFailures = [];
for (const name of requiredNodeNames) {
  const node = nodesByName.get(name);
  if (!node) continue;
  const bounds = computeNodeWorldBounds(node);
  nodeBounds[name] = bounds;
  if (!bounds || bounds.size.every((dim) => dim <= 1e-5)) {
    geometryFailures.push(`stable node "${name}" has empty or degenerate geometry`);
  }
}

const wireBounds = nodeBounds[source.stableNodeNames.wire];
if (wireBounds && typeof source.length === 'number') {
  // ResistanceWire_Continuous spans the full coil length plus terminal leads to A/B.
  if (wireBounds.size[0] < source.length - 0.05 || wireBounds.size[0] > source.length * 1.4) {
    geometryFailures.push(`wire axial span ${wireBounds.size[0]} is incompatible with source.length=${source.length}`);
  }
}
if (wireBounds && typeof source.wireRadius === 'number') {
  const actualRadius = wireBounds.size[2] / 2;
  if (Math.abs(actualRadius - source.wireRadius) > 0.15) {
    geometryFailures.push(`wire radius ${actualRadius.toFixed(3)} drifts from source.wireRadius=${source.wireRadius}`);
  }
}
const ceramicBounds = nodeBounds[source.stableNodeNames.ceramic];
if (ceramicBounds && typeof source.length === 'number') {
  if (Math.abs(ceramicBounds.size[0] - source.length) > 0.1) {
    geometryFailures.push(`ceramic axial length ${ceramicBounds.size[0]} drifts from source.length=${source.length}`);
  }
}
if (ceramicBounds && typeof source.ceramicRadius === 'number') {
  const actualRadius = Math.max(ceramicBounds.size[1], ceramicBounds.size[2]) / 2;
  if (Math.abs(actualRadius - source.ceramicRadius) > 0.15) {
    geometryFailures.push(`ceramic radius ${actualRadius.toFixed(3)} drifts from source.ceramicRadius=${source.ceramicRadius}`);
  }
}
const sliderBounds = nodeBounds[source.stableNodeNames.slider];
if (sliderBounds && typeof source.wireRadius === 'number') {
  // Slider contact tongue bottom must sit near the top of the winding (y ≈ wireRadius).
  if (Math.abs(sliderBounds.min[1] - source.wireRadius) > 0.25) {
    geometryFailures.push(`slider contact bottom y=${sliderBounds.min[1]} drifts from wireRadius=${source.wireRadius}`);
  }
}
if (typeof source.rodHeight === 'number') {
  for (const rodName of rodNodes) {
    const rodBounds = nodeBounds[rodName];
    if (rodBounds && Math.abs(rodBounds.center[1] - source.rodHeight) > 0.25) {
      geometryFailures.push(`${rodName} y-center ${rodBounds.center[1]} drifts from source.rodHeight=${source.rodHeight}`);
    }
  }
}

const result = {
  validatorVersion: validator.version,
  file: relative(ROOT, INPUT).replaceAll('\\', '/'),
  sourceContract: relative(ROOT, SOURCE).replaceAll('\\', '/'),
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
  geometryAudit: {
    passed: geometryFailures.length === 0,
    failures: geometryFailures,
    nodeBounds,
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
console.log(
  `[GLTF] geometryAudit: ${geometryFailures.length === 0 ? 'PASSED' : `FAILED (${geometryFailures.length})`} (${Object.keys(nodeBounds).length} stable nodes measured)`,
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
if (geometryFailures.length > 0) {
  for (const failure of geometryFailures) {
    console.error(`[GLTF][GEOMETRY] ${failure}`);
  }
  process.exit(1);
}
