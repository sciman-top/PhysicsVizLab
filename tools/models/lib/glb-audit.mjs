/**
 * Shared 3D GLB structural, UV, SHA-256 & Khronos glTF Validator audit base (ADR-053).
 *
 * Consumed by per-model validators (`validate-dc-motor.mjs`, `validate-rheostat-v3.mjs`,
 * and future 3D scene validators) to keep geometry/UV/validator plumbing in one place.
 */

import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { relative } from 'node:path';
import validator from 'gltf-validator';
import { NodeIO } from '@gltf-transform/core';
import { inspect } from '@gltf-transform/functions';

export function sha256Hex(buffer) {
  return createHash('sha256').update(buffer).digest('hex');
}

export function transformPoint(m, x, y, z) {
  return [
    m[0] * x + m[4] * y + m[8] * z + m[12],
    m[1] * x + m[5] * y + m[9] * z + m[13],
    m[2] * x + m[6] * y + m[10] * z + m[14],
  ];
}

export function collectWorldGeometry(rootNode) {
  const vertices = [];
  const triangles = [];
  const visit = (node) => {
    const mesh = node.getMesh();
    if (mesh) {
      const m = node.getWorldMatrix();
      for (const prim of mesh.listPrimitives()) {
        const pos = prim.getAttribute('POSITION');
        if (!pos) continue;
        const baseIndex = vertices.length;
        const p = [0, 0, 0];
        for (let i = 0; i < pos.getCount(); i += 1) {
          pos.getElement(i, p);
          vertices.push(transformPoint(m, p[0], p[1], p[2]));
        }
        const indices = prim.getIndices();
        if (indices) {
          for (let i = 0; i + 2 < indices.getCount(); i += 3) {
            triangles.push([
              baseIndex + indices.getScalar(i),
              baseIndex + indices.getScalar(i + 1),
              baseIndex + indices.getScalar(i + 2),
            ]);
          }
        }
      }
    }
    for (const child of node.listChildren()) visit(child);
  };
  visit(rootNode);
  return { vertices, triangles };
}

export function computeAxisBounds(vertices) {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (const [x, y, z] of vertices) {
    if (x < min[0]) min[0] = x;
    if (y < min[1]) min[1] = y;
    if (z < min[2]) min[2] = z;
    if (x > max[0]) max[0] = x;
    if (y > max[1]) max[1] = y;
    if (z > max[2]) max[2] = z;
  }
  const r4 = (v) => Number(v.toFixed(4));
  return {
    min: min.map(r4),
    max: max.map(r4),
    size: [r4(max[0] - min[0]), r4(max[1] - min[1]), r4(max[2] - min[2])],
  };
}

export function countUvPrimitives(doc) {
  let total = 0;
  let withUv = 0;
  for (const mesh of doc.getRoot().listMeshes()) {
    for (const prim of mesh.listPrimitives()) {
      total += 1;
      if (prim.getAttribute('TEXCOORD_0')) withUv += 1;
    }
  }
  return { total, withUv, allHaveUv: total > 0 && total === withUv };
}

export async function loadAndValidateGlb({ rootDir, glbPath, validatorOptions = {} }) {
  const bytes = readFileSync(glbPath);
  const sha256 = sha256Hex(bytes);
  const report = await validator.validateBytes(new Uint8Array(bytes), {
    uri: relative(rootDir, glbPath).replaceAll('\\', '/'),
    ...validatorOptions,
  });

  const doc = await new NodeIO().readBinary(new Uint8Array(bytes));
  const inspected = inspect(doc);
  const sumMeshStat = (field) =>
    inspected.meshes.properties.reduce((t, item) => t + (item[field] ?? 0), 0);
  const assetStats = {
    scenes: inspected.scenes.properties.length,
    meshes: inspected.meshes.properties.length,
    primitives: sumMeshStat('meshPrimitives'),
    triangles: sumMeshStat('glPrimitives'),
    vertices: sumMeshStat('vertices'),
    materials: inspected.materials.properties.length,
    textures: inspected.textures.properties.length,
  };

  const nodeMap = new Map();
  for (const node of doc.getRoot().listNodes()) {
    if (node.getName()) nodeMap.set(node.getName(), node);
  }

  return {
    bytes,
    sha256,
    report,
    validatorVersion: validator.version,
    doc,
    inspected,
    assetStats,
    nodeMap,
    uvStats: countUvPrimitives(doc),
  };
}
