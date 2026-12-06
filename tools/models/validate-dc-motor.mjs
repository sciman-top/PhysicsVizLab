#!/usr/bin/env node
/**
 * Dedicated 3D DC Motor GLB structural, clearance, UV & glTF verifier.
 *
 * Verifies:
 *   1. Khronos glTF Validator: 0 errors.
 *   2. All declared `stableNodeNames` exist in the exported GLB.
 *   3. Air-gap clearance: coil outer radius < magnet inner concave radius (zero clipping).
 *   4. Insulating bushing clearance: steel shaft < insulator inner < insulator outer < commutator inner.
 *   5. Brush sliding contact alignment: Carbon_Brush_{Left,Right} inner X matches commOuterRadius + gap.
 *   6. 100% of mesh primitives carry `TEXCOORD_0` UV channels.
 */
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import validator from 'gltf-validator';
import { NodeIO } from '@gltf-transform/core';
import { inspect } from '@gltf-transform/functions';

const ROOT = resolve(fileURLToPath(new URL('../..', import.meta.url)));
const SOURCE_PATH = resolve(ROOT, 'assets/models/candidates/dc-motor-3d/dc-motor.source.json');
const OUTPUT_PATH = resolve(ROOT, 'evidence/dc-motor-3d/model-validation.json');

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
  const visit = (node) => {
    const mesh = node.getMesh();
    if (mesh) {
      const m = node.getWorldMatrix();
      for (const prim of mesh.listPrimitives()) {
        const pos = prim.getAttribute('POSITION');
        if (!pos) continue;
        const p = [0, 0, 0];
        for (let i = 0; i < pos.getCount(); i += 1) {
          pos.getElement(i, p);
          vertices.push(transformPoint(m, p[0], p[1], p[2]));
        }
      }
    }
    for (const child of node.listChildren()) visit(child);
  };
  visit(rootNode);
  return vertices;
}

function radialXYBounds(vertices) {
  let minR = Infinity;
  let maxR = 0;
  for (const [x, y] of vertices) {
    const r = Math.hypot(x, y);
    if (r < minR) minR = r;
    if (r > maxR) maxR = r;
  }
  return { minR: Number(minR.toFixed(4)), maxR: Number(maxR.toFixed(4)) };
}

function axisBounds(vertices) {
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
  return {
    min: min.map((v) => Number(v.toFixed(4))),
    max: max.map((v) => Number(v.toFixed(4))),
  };
}

const report = await validator.validateBytes(new Uint8Array(glbBytes), {
  uri: relative(ROOT, GLB_PATH).replace(/\\/g, '/'),
});

const io = new NodeIO();
const doc = await io.readBinary(new Uint8Array(glbBytes));
const stats = inspect(doc);

const nodeMap = new Map();
for (const node of doc.getRoot().listNodes()) {
  if (node.getName()) nodeMap.set(node.getName(), node);
}

const failures = [];
if (report.issues.numErrors > 0) {
  failures.push(`gltf-validator reported ${report.issues.numErrors} errors`);
}

// 1. Stable node check
const requiredNodes = Object.values(source.stableNodeNames);
const missingNodes = requiredNodes.filter((name) => !nodeMap.has(name));
if (missingNodes.length > 0) {
  failures.push(`missing stable nodes: ${missingNodes.join(', ')}`);
}

// 2. 100% UV check
let totalPrims = 0;
let uvPrims = 0;
for (const mesh of doc.getRoot().listMeshes()) {
  for (const prim of mesh.listPrimitives()) {
    totalPrims += 1;
    if (prim.getAttribute('TEXCOORD_0')) uvPrims += 1;
  }
}
if (uvPrims !== totalPrims) {
  failures.push(`TEXCOORD_0 coverage ${uvPrims}/${totalPrims} (< 100%)`);
}

// 3. Clearance checks
const coilVerts = [
  ...collectWorldVertices(nodeMap.get(source.stableNodeNames.coilRed)),
  ...collectWorldVertices(nodeMap.get(source.stableNodeNames.coilBlue)),
];
const magLeftVerts = collectWorldVertices(nodeMap.get(source.stableNodeNames.magnetLeft));
const magRightVerts = collectWorldVertices(nodeMap.get(source.stableNodeNames.magnetRight));
const shaftVerts = collectWorldVertices(nodeMap.get(source.stableNodeNames.shaft));
const insVerts = collectWorldVertices(nodeMap.get(source.stableNodeNames.commutatorInsulator));
const commVerts = [
  ...collectWorldVertices(nodeMap.get(source.stableNodeNames.commutatorRed)),
  ...collectWorldVertices(nodeMap.get(source.stableNodeNames.commutatorBlue)),
];
const brushLeftVerts = collectWorldVertices(nodeMap.get(source.stableNodeNames.brushLeft));
const brushRightVerts = collectWorldVertices(nodeMap.get(source.stableNodeNames.brushRight));

const coilR = radialXYBounds(coilVerts);
const magMinR = Math.min(radialXYBounds(magLeftVerts).minR, radialXYBounds(magRightVerts).minR);
const airGap = Number((magMinR - coilR.maxR).toFixed(4));
if (airGap < 0.12) {
  failures.push(`insufficient coil-to-magnet air gap: ${airGap} (< 0.12)`);
}

const shaftR = radialXYBounds(shaftVerts);
const insR = radialXYBounds(insVerts);
const commR = radialXYBounds(commVerts);
if (insR.minR <= shaftR.maxR) {
  failures.push(`insulator inner radius (${insR.minR}) interpenetrates shaft (${shaftR.maxR})`);
}
if (commR.minR <= insR.maxR - 0.002) {
  failures.push(`commutator inner radius (${commR.minR}) interpenetrates insulator (${insR.maxR})`);
}

const brushLeftBounds = axisBounds(brushLeftVerts);
const brushRightBounds = axisBounds(brushRightVerts);
const leftGap = Number((-brushLeftBounds.max[0] - commR.maxR).toFixed(4));
const rightGap = Number((brushRightBounds.min[0] - commR.maxR).toFixed(4));
if (leftGap < -0.005 || leftGap > 0.03) {
  failures.push(`left brush clearance out of tolerance: ${leftGap}`);
}
if (rightGap < -0.005 || rightGap > 0.03) {
  failures.push(`right brush clearance out of tolerance: ${rightGap}`);
}

// 4. Author copyright & bound primary-node attribution texture audit (ADR-051)
// Verifies actual primitive material binding on `PowerSupply_Housing` AND
// byte-exact SHA-256 match against `assets/nameplates/dc-motor-power-front.png`,
// preventing unreferenced/idle materials from passing validation.
const assetCopyright = doc.getRoot().getAsset().copyright ?? '';
const requiredCopyrightTokens = ['王耀强', 'sciman逸居', 'CC BY-NC-SA 4.0'];
const missingCopyrightTokens = requiredCopyrightTokens.filter((t) => !assetCopyright.includes(t));
const expectedNodeBindings = [
  {
    nodeName: source.stableNodeNames.powerHousing ?? 'PowerSupply_Housing',
    materialName: 'PowerSupply_Housing_Mat',
    sourcePng: 'assets/nameplates/dc-motor-power-front.png',
  },
];
const bindingAudit = expectedNodeBindings.map(({ nodeName, materialName, sourcePng }) => {
  const node = nodeMap.get(nodeName);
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
  status: failures.length === 0 ? 'PASSED' : 'FAILED',
  glb: source.glb,
  glbBytes: glbBytes.length,
  glbSha256,
  sourceSha256,
  gltfValidator: {
    errors: report.issues.numErrors,
    warnings: report.issues.numWarnings,
  },
  assetStats: {
    meshes: stats.meshes.properties.length,
    primitives: totalPrims,
    uvPrimitives: uvPrims,
    materials: stats.materials.properties.length,
    textures: stats.textures.properties.length,
  },
  clearances: {
    coilMaxRadius: coilR.maxR,
    magnetMinRadius: magMinR,
    airGap,
    shaftMaxRadius: shaftR.maxR,
    insulatorRadius: insR,
    commutatorRadius: commR,
    brushLeftGap: leftGap,
    brushRightGap: rightGap,
  },
  attributionAudit,
  failures,
};

mkdirSync(dirname(OUTPUT_PATH), { recursive: true });
writeFileSync(OUTPUT_PATH, `${JSON.stringify(receipt, null, 2)}\n`, 'utf8');

console.log(
  `[VALIDATE_DC_MOTOR] ${receipt.status} · ${(glbBytes.length / 1024).toFixed(1)} KiB · `
  + `errors=${report.issues.numErrors} · UV=${uvPrims}/${totalPrims} · `
  + `airGap=${airGap} · brushGap=(${leftGap}, ${rightGap}) · attribution=${attributionAudit.passed}`,
);
if (failures.length > 0) {
  for (const f of failures) console.error(`  - ${f}`);
  process.exit(1);
}
