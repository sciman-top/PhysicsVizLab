#!/usr/bin/env node
/**
 * Dedicated V3 candidate GLB structural, clearance, UV and texture verifier (ADR-042 / T12 S1).
 *
 * Unlike `tools/models/validate-rheostat.mjs` (which protects the formal T02
 * asset and accepts the legacy split-rod geometry), this verifier proves:
 *   1. Khronos glTF Validator: 0 errors.
 *   2. Single continuous conducting rod (`Upper_Rod`): no `Upper_Rod_Right`,
 *      full axial span >= source.rodSpan, and triangle coverage across the entire
 *      slider travel range (including the legacy [-0.34, +0.34] gap).
 *   3. Hollow slider collar & zero rod interpenetration: every world-space
 *      vertex of every mesh under `Slider_Assembly` satisfies
 *      radialDist(axis y=rodHeight, z=0) >= rodRadius + 0.01.
 *   4. Contact alignment: `Slider_Contact` bottom sits tangent to the coil top.
 *   5. UV (`TEXCOORD_0`) present on 100% of primitives AND real PBR textures
 *      (`baseColorTexture` + `metallicRoughnessTexture`) bound by materials.
 *
 * Writes receipt bound to candidate paths & SHA-256 to `evidence/T12/v3-model-validation.json`.
 */
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import validator from 'gltf-validator';
import { NodeIO } from '@gltf-transform/core';
import { inspect } from '@gltf-transform/functions';

const ROOT = resolve(fileURLToPath(new URL('../..', import.meta.url)));
const SOURCE_PATH = resolve(ROOT, 'assets/models/candidates/rheostat-v3/rheostat-v3.source.json');
const OUTPUT_PATH = resolve(ROOT, 'evidence/T12/v3-model-validation.json');

const sourceBytes = readFileSync(SOURCE_PATH);
const sourceSha256 = createHash('sha256').update(sourceBytes).digest('hex');
const source = JSON.parse(sourceBytes.toString('utf8'));
const GLB_PATH = resolve(ROOT, source.glb);
const glbBytes = readFileSync(GLB_PATH);
const glbSha256 = createHash('sha256').update(glbBytes).digest('hex');

function transformPoint(m, x, y, z) {
  return [
    m[0] * x + m[4] * y + m[8] * z + m[12],
    m[1] * x + m[5] * y + m[9] * z + m[13],
    m[2] * x + m[6] * y + m[10] * z + m[14],
  ];
}

function collectWorldVertices(rootNode) {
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

function boundsOf(vertices) {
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

const report = await validator.validateBytes(new Uint8Array(glbBytes), {
  uri: relative(ROOT, GLB_PATH).replaceAll('\\', '/'),
  format: 'glb',
  maxIssues: 0,
  writeTimestamp: false,
});

const doc = await new NodeIO().readBinary(new Uint8Array(glbBytes));
const inspected = inspect(doc);
const sumMeshStat = (field) => inspected.meshes.properties.reduce((t, item) => t + (item[field] ?? 0), 0);
const assetStats = {
  scenes: inspected.scenes.properties.length,
  meshes: inspected.meshes.properties.length,
  primitives: sumMeshStat('meshPrimitives'),
  triangles: sumMeshStat('glPrimitives'),
  vertices: sumMeshStat('vertices'),
  materials: inspected.materials.properties.length,
  textures: inspected.textures.properties.length,
};

const nodesByName = new Map(doc.getRoot().listNodes().map((n) => [n.getName(), n]));
const failures = [];

// 1. glTF format
if (report.issues.numErrors > 0) {
  failures.push(`gltf-validator reported ${report.issues.numErrors} error(s)`);
}

// 2. Stable node contract
const requiredNodes = [
  source.stableNodeNames.wire,
  source.stableNodeNames.slider,
  source.stableNodeNames.sliderCollar,
  source.stableNodeNames.sliderContact,
  ...(source.stableNodeNames.sliderNameplate ? [source.stableNodeNames.sliderNameplate] : []),
  source.stableNodeNames.ceramic,
  source.stableNodeNames.rod,
  ...source.stableNodeNames.brackets,
  ...source.stableNodeNames.endRings,
  ...source.stableNodeNames.terminals,
];
const missingNodes = requiredNodes.filter((n) => !nodesByName.has(n));
if (missingNodes.length > 0) {
  failures.push(`missing required V3 stable nodes: ${missingNodes.join(', ')}`);
}
if (nodesByName.has('Upper_Rod_Right')) {
  failures.push('legacy split-rod node Upper_Rod_Right must not exist in V3 candidate');
}

// 3. Single continuous rod audit
const rodNode = nodesByName.get(source.stableNodeNames.rod);
let continuousRodAudit = { passed: false };
if (rodNode) {
  const { vertices, triangles } = collectWorldVertices(rodNode);
  const b = boundsOf(vertices);
  const slices = 31;
  const uncoveredSlices = [];
  for (let i = 0; i < slices; i += 1) {
    const xProbe = -source.length / 2 + (source.length * i) / (slices - 1);
    let covered = false;
    for (const [a, bIdx, c] of triangles) {
      const xs = [vertices[a][0], vertices[bIdx][0], vertices[c][0]];
      if (Math.min(...xs) <= xProbe + 1e-4 && Math.max(...xs) >= xProbe - 1e-4) {
        covered = true;
        break;
      }
    }
    if (!covered) uncoveredSlices.push(Number(xProbe.toFixed(3)));
  }
  const spanOk = b.size[0] >= source.rodSpan - 0.05;
  const rodPassed = spanOk && uncoveredSlices.length === 0;
  continuousRodAudit = {
    passed: rodPassed,
    bounds: b,
    expectedMinSpan: source.rodSpan - 0.05,
    probedSlices: slices,
    uncoveredSlices,
    legacyGapCovered: !uncoveredSlices.some((x) => Math.abs(x) <= 0.34),
  };
  if (!rodPassed) {
    failures.push(`continuous rod check failed (span=${b.size[0]}, uncoveredSlices=${uncoveredSlices.length})`);
  }
}

// 4. Hollow slider collar & zero rod interpenetration audit
const sliderNode = nodesByName.get(source.stableNodeNames.slider);
let sliderClearanceAudit = { passed: false };
if (sliderNode) {
  const { vertices } = collectWorldVertices(sliderNode);
  let minRadial = Infinity;
  let closestVertex = null;
  for (const v of vertices) {
    const dy = v[1] - source.rodHeight;
    const dz = v[2];
    const r = Math.hypot(dy, dz);
    if (r < minRadial) {
      minRadial = r;
      closestVertex = v.map((n) => Number(n.toFixed(4)));
    }
  }
  const clearance = minRadial - source.rodRadius;
  const clearanceOk = clearance >= 0.01;
  sliderClearanceAudit = {
    passed: clearanceOk,
    checkedVertices: vertices.length,
    rodAxisY: source.rodHeight,
    rodRadius: source.rodRadius,
    minRadialDistanceToRodAxis: Number(minRadial.toFixed(4)),
    radialClearance: Number(clearance.toFixed(4)),
    minRequiredClearance: 0.01,
    closestVertex,
  };
  if (!clearanceOk) {
    failures.push(`slider interpenetrates or violates rod clearance (clearance=${clearance.toFixed(4)})`);
  }
}

// 5. Contact alignment audit (front midline scratch track: Three.js z ≈ wireRadius + wireThickness, y ≈ 0)
const contactNode = nodesByName.get(source.stableNodeNames.sliderContact);
let contactAlignmentAudit = { passed: false };
if (contactNode) {
  const { vertices } = collectWorldVertices(contactNode);
  const b = boundsOf(vertices);
  const coilOuterZ = source.wireRadius + source.wireThickness;
  const centerY = (b.min[1] + b.max[1]) / 2;
  const deltaZ = b.min[2] - coilOuterZ;
  const alignOk = Math.abs(deltaZ) <= 0.045 && Math.abs(centerY) <= 0.05;
  contactAlignmentAudit = {
    passed: alignOk,
    contactMode: source.contactMode ?? 'front-midline-scratch-track',
    contactInnerZ: b.min[2],
    coilOuterZ: Number(coilOuterZ.toFixed(4)),
    deltaZ: Number(deltaZ.toFixed(4)),
    contactCenterY: Number(centerY.toFixed(4)),
    toleranceZ: 0.045,
  };
  if (!alignOk) {
    failures.push(`slider front contact z=${b.min[2]} / y=${centerY.toFixed(3)} drifts from midline coil outer z=${coilOuterZ.toFixed(4)}`);
  }
}

// 6. UV (TEXCOORD_0) and real PBR texture usage audit
let totalPrimitives = 0;
let primitivesWithUv = 0;
for (const mesh of doc.getRoot().listMeshes()) {
  for (const prim of mesh.listPrimitives()) {
    totalPrimitives += 1;
    if (prim.getAttribute('TEXCOORD_0')) primitivesWithUv += 1;
  }
}
const texturedMaterials = [];
for (const mat of doc.getRoot().listMaterials()) {
  const slots = [];
  if (mat.getBaseColorTexture()) slots.push('baseColorTexture');
  if (mat.getMetallicRoughnessTexture()) slots.push('metallicRoughnessTexture');
  if (mat.getNormalTexture()) slots.push('normalTexture');
  if (mat.getOcclusionTexture()) slots.push('occlusionTexture');
  if (slots.length > 0) texturedMaterials.push({ name: mat.getName(), slots });
}
const hasBaseColorTex = texturedMaterials.some((m) => m.slots.includes('baseColorTexture'));
const hasMrTex = texturedMaterials.some((m) => m.slots.includes('metallicRoughnessTexture'));
const uvTexOk = totalPrimitives > 0
  && primitivesWithUv === totalPrimitives
  && assetStats.textures >= 2
  && hasBaseColorTex
  && hasMrTex;
const uvAndTextureAudit = {
  passed: uvTexOk,
  totalPrimitives,
  primitivesWithUv,
  textureCount: assetStats.textures,
  texturedMaterials,
};
if (!uvTexOk) {
  failures.push(
    `UV/texture audit failed (uv=${primitivesWithUv}/${totalPrimitives}, textures=${assetStats.textures}, baseColor=${hasBaseColorTex}, mr=${hasMrTex})`,
  );
}

// 7. Author copyright & bound primary-node attribution texture audit (ADR-051)
// Verifies actual primitive material bindings on required stable nodes AND
// byte-exact SHA-256 match against committed source PNGs in `assets/nameplates/`,
// so unreferenced/idle materials or swapped blank textures cannot pass.
const assetCopyright = doc.getRoot().getAsset().copyright ?? '';
const requiredCopyrightTokens = ['王耀强', 'sciman逸居', 'CC BY-NC-SA 4.0'];
const missingCopyrightTokens = requiredCopyrightTokens.filter((t) => !assetCopyright.includes(t));
const expectedNodeBindings = [
  {
    nodeName: source.stableNodeNames.ceramic,
    materialName: 'Ceramic_Glaze_PBR',
    sourcePng: 'assets/nameplates/rheostat-v3-ceramic-albedo.png',
  },
  {
    nodeName: source.stableNodeNames.sliderNameplate ?? 'Slider_Nameplate',
    materialName: 'Nameplate_Aluminum',
    sourcePng: 'assets/nameplates/rheostat-v3-nameplate.png',
  },
];
const bindingAudit = expectedNodeBindings.map(({ nodeName, materialName, sourcePng }) => {
  const node = nodesByName.get(nodeName);
  const mesh = node?.getMesh() ?? null;
  const prims = mesh ? mesh.listPrimitives() : [];
  const boundMat = prims.map((p) => p.getMaterial()).find((m) => m?.getName() === materialName) ?? null;
  const tex = boundMat?.getBaseColorTexture() ?? null;
  const embeddedBytes = tex?.getImage() ?? null;
  const embeddedSha256 = embeddedBytes ? createHash('sha256').update(embeddedBytes).digest('hex') : null;
  const expectedSha256 = createHash('sha256').update(readFileSync(resolve(ROOT, sourcePng))).digest('hex');
  const shaMatch = Boolean(embeddedSha256 && embeddedSha256 === expectedSha256);
  return {
    nodeName,
    materialName,
    sourcePng,
    nodePresent: Boolean(node),
    boundOnPrimitive: Boolean(boundMat),
    imageBytes: embeddedBytes?.byteLength ?? 0,
    embeddedSha256,
    expectedSha256,
    shaMatch,
  };
});
const failedBindings = bindingAudit.filter((b) => !b.nodePresent || !b.boundOnPrimitive || !b.shaMatch);
const attributionOk = missingCopyrightTokens.length === 0 && failedBindings.length === 0;
const attributionAudit = {
  passed: attributionOk,
  assetCopyright,
  missingCopyrightTokens,
  bindings: bindingAudit,
};
if (!attributionOk) {
  failures.push(
    `author attribution audit failed (missingCopyright=${missingCopyrightTokens.join(',') || 'none'}, badBindings=${failedBindings.map((b) => `${b.nodeName}->${b.materialName}`).join(',') || 'none'})`,
  );
}

const receipt = {
  generatedAt: new Date().toISOString(),
  validatorVersion: validator.version,
  candidate: true,
  file: relative(ROOT, GLB_PATH).replaceAll('\\', '/'),
  glbSha256,
  sizeBytes: glbBytes.byteLength,
  sourceContract: relative(ROOT, SOURCE_PATH).replaceAll('\\', '/'),
  sourceSha256,
  passed: failures.length === 0,
  failures,
  gltfIssues: report.issues,
  assetStats,
  semanticContract: {
    requiredNodes,
    missingNodes,
    splitRodAbsent: !nodesByName.has('Upper_Rod_Right'),
  },
  continuousRodAudit,
  sliderClearanceAudit,
  contactAlignmentAudit,
  uvAndTextureAudit,
  attributionAudit,
};

mkdirSync(dirname(OUTPUT_PATH), { recursive: true });
writeFileSync(OUTPUT_PATH, JSON.stringify(receipt, null, 2) + '\n', 'utf8');

console.log(`[V3-MODEL] file=${receipt.file} (${(receipt.sizeBytes / 1024).toFixed(1)} KiB) sha256=${glbSha256.slice(0, 16)}…`);
console.log(`[V3-MODEL] gltf-validator: errors=${report.issues.numErrors} warnings=${report.issues.numWarnings} infos=${report.issues.numInfos}`);
console.log(`[V3-MODEL] continuousRod=${continuousRodAudit.passed} | sliderClearance=${sliderClearanceAudit.passed} (gap=${sliderClearanceAudit.radialClearance}) | contact=${contactAlignmentAudit.passed} | uvTex=${uvAndTextureAudit.passed} (${primitivesWithUv}/${totalPrimitives} prims, ${assetStats.textures} textures) | attribution=${attributionAudit.passed}`);
if (failures.length > 0) {
  for (const f of failures) console.error(`[V3-MODEL][FAIL] ${f}`);
  process.exit(1);
}
