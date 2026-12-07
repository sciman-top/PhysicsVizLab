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
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  collectWorldGeometry as collectWorldVertices,
  computeAxisBounds as boundsOf,
  loadAndValidateGlb,
  sha256Hex,
} from './lib/glb-audit.mjs';
import {
  extractBlindWatermarkFromPng,
  FORENSIC_PAYLOAD,
  inspectOrmEtchingChannel,
} from './lib/blind-watermark.mjs';
import { inspectGltfXmpMetadata } from './lib/gltf-xmp.mjs';

const ROOT = resolve(fileURLToPath(new URL('../..', import.meta.url)));
const SOURCE_PATH = resolve(ROOT, 'assets/models/candidates/rheostat-v3/rheostat-v3.source.json');
const OUTPUT_PATH = resolve(ROOT, 'evidence/T12/v3-model-validation.json');
const ATTRIBUTION = JSON.parse(readFileSync(resolve(ROOT, 'src/design/attribution.json'), 'utf8'));

const sourceBytes = readFileSync(SOURCE_PATH);
const sourceSha256 = sha256Hex(sourceBytes);
const source = JSON.parse(sourceBytes.toString('utf8'));
const GLB_PATH = resolve(ROOT, source.glb);

const {
  bytes: glbBytes,
  sha256: glbSha256,
  report,
  validatorVersion,
  doc,
  assetStats,
  nodeMap: nodesByName,
} = await loadAndValidateGlb({
  rootDir: ROOT,
  glbPath: GLB_PATH,
  validatorOptions: {
    format: 'glb',
    maxIssues: 0,
    writeTimestamp: false,
  },
});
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
const requiredCopyrightTokens = ATTRIBUTION.licenses.requiredAssetCopyrightTokens;
const missingCopyrightTokens = requiredCopyrightTokens.filter((t) => !assetCopyright.includes(t));
const expectedNodeBindings = [
  {
    nodeName: source.stableNodeNames.ceramic,
    materialName: 'Ceramic_Glaze_PBR',
    sourcePng: 'assets/nameplates/rheostat-v3-ceramic-albedo.png',
    ormRegion: { x0: 0.04, y0: 0.41, x1: 0.14, y1: 0.56, etchedRoughMin: 100, minRoughSpan: 55, minEtchedPixels: 200 },
  },
  {
    nodeName: source.stableNodeNames.sliderNameplate ?? 'Slider_Nameplate',
    materialName: 'Nameplate_Aluminum',
    sourcePng: 'assets/nameplates/rheostat-v3-nameplate.png',
    ormRegion: null,
  },
];
const bindingAudit = expectedNodeBindings.map(({ nodeName, materialName, sourcePng, ormRegion }) => {
  const node = nodesByName.get(nodeName);
  const mesh = node?.getMesh() ?? null;
  const prims = mesh ? mesh.listPrimitives() : [];
  const boundMat = prims.map((p) => p.getMaterial()).find((m) => m?.getName() === materialName) ?? null;
  const tex = boundMat?.getBaseColorTexture() ?? null;
  const embeddedBytes = tex?.getImage() ?? null;
  const embeddedSha256 = embeddedBytes ? sha256Hex(embeddedBytes) : null;
  const expectedSha256 = sha256Hex(readFileSync(resolve(ROOT, sourcePng)));
  const shaMatch = Boolean(embeddedSha256 && embeddedSha256 === expectedSha256);
  const blindWatermark = embeddedBytes ? extractBlindWatermarkFromPng(embeddedBytes) : { valid: false };
  const blindWatermarkOk = Boolean(blindWatermark.valid && blindWatermark.payload === FORENSIC_PAYLOAD);

  let ormAudit = null;
  let ormOk = true;
  if (ormRegion) {
    const mrTex = boundMat?.getMetallicRoughnessTexture() ?? null;
    const mrBytes = mrTex?.getImage() ?? null;
    ormAudit = mrBytes ? inspectOrmEtchingChannel(mrBytes, ormRegion) : { passed: false, reason: 'missing metallicRoughnessTexture' };
    ormOk = Boolean(ormAudit.passed);
  }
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
    blindWatermark: {
      passed: blindWatermarkOk,
      payload: blindWatermark.payload ?? null,
      confidence: blindWatermark.confidence ?? 0,
    },
    ...(ormAudit ? { ormDualChannel: ormAudit } : {}),
    ormOk,
  };
});
const xmpAudit = inspectGltfXmpMetadata(glbBytes);
const failedBindings = bindingAudit.filter(
  (b) => !b.nodePresent || !b.boundOnPrimitive || !b.shaMatch || !b.blindWatermark.passed || !b.ormOk,
);
const attributionOk = missingCopyrightTokens.length === 0 && failedBindings.length === 0 && xmpAudit.passed;
const attributionAudit = {
  passed: attributionOk,
  assetCopyright,
  missingCopyrightTokens,
  xmpJsonLd: xmpAudit,
  bindings: bindingAudit,
};
if (!attributionOk) {
  failures.push(
    `author attribution audit failed (missingCopyright=${missingCopyrightTokens.join(',') || 'none'}, xmpMissing=${xmpAudit.missing.join(',') || 'none'}, badBindings=${failedBindings.map((b) => `${b.nodeName}->${b.materialName}`).join(',') || 'none'})`,
  );
}

const receipt = {
  generatedAt: new Date().toISOString(),
  validatorVersion,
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
