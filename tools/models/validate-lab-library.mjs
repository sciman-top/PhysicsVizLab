#!/usr/bin/env node
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  PHYSICAL_MATERIAL_IDS,
  PHYSICAL_MATERIALS,
  getPhysicalMaterial,
} from '../../src/design/materials.ts';

const ROOT = resolve(fileURLToPath(new URL('../..', import.meta.url)));
const LIB_DIR = join(ROOT, 'assets', 'library');
const BLEND_PATH = join(LIB_DIR, 'lab_kit.blend');
const CATS_PATH = join(LIB_DIR, 'blender_assets.cats.txt');
const SOURCE_PATH = join(LIB_DIR, 'lab_kit.source.json');
const ATTRIBUTION = JSON.parse(readFileSync(join(ROOT, 'src', 'design', 'attribution.json'), 'utf-8'));

const NUMERIC_MATERIAL_FIELDS = [
  'metallic',
  'roughness',
  'ior',
  'coatWeight',
  'coatRoughness',
  'transmission',
  'thicknessMeters',
  'dispersion',
  'subsurfaceWeight',
];

const REQUIRED_COLLECTIONS = [
  'PVL_Studio_SoftboxRig',
  'PVL_Apparatus_BindingPost',
  'PVL_Apparatus_ConvexLens',
  'PVL_Apparatus_UniversalBase',
  'PVL_Apparatus_MeterBody',
  'PVL_Apparatus_KnifeSwitch',
  'PVL_Apparatus_BatteryHolder',
  'PVL_Apparatus_OpticalRail',
  'PVL_Rig_VectorArrow',
  'PVL_Rig_HelicalSpring',
  'PVL_Rig_CatenaryLead',
];

const REQUIRED_RIG_COLLECTIONS = new Set([
  'PVL_Rig_VectorArrow',
  'PVL_Rig_HelicalSpring',
  'PVL_Rig_CatenaryLead',
]);

const errors = [];

for (const file of [BLEND_PATH, CATS_PATH, SOURCE_PATH]) {
  if (!existsSync(file)) {
    errors.push(`Missing required lab library artifact: ${file}`);
  }
}

if (errors.length === 0) {
  const source = JSON.parse(readFileSync(SOURCE_PATH, 'utf-8'));
  const catsText = readFileSync(CATS_PATH, 'utf-8');
  const actualSha = createHash('sha256').update(readFileSync(BLEND_PATH)).digest('hex');

  if (source.blendSha256 !== actualSha) {
    errors.push(
      `SHA-256 mismatch for lab_kit.blend: manifest=${source.blendSha256}, actual=${actualSha}`,
    );
  }

  // Attribution & dual-license contract audit (ADR-051 / ADR-053)
  if (source.license !== ATTRIBUTION.licenses.content.name) {
    errors.push(`lab_kit.source.json license="${source.license}" does not match "${ATTRIBUTION.licenses.content.name}"`);
  }
  const copyrightText = String(source.copyright ?? '');
  const missingCopyrightTokens = ATTRIBUTION.licenses.requiredAssetCopyrightTokens.filter(
    (token) => !copyrightText.includes(token),
  );
  if (missingCopyrightTokens.length > 0) {
    errors.push(`lab_kit.source.json copyright missing required token(s): ${missingCopyrightTokens.join(', ')}`);
  }
  const authorText = String(source.author ?? '');
  if (!authorText.includes(ATTRIBUTION.author.legalName) || !authorText.includes(ATTRIBUTION.author.brandName)) {
    errors.push(`lab_kit.source.json author="${authorText}" must identify ${ATTRIBUTION.author.metaAuthor}`);
  }

  for (const [catName, catMeta] of Object.entries(source.catalogs ?? {})) {
    const expectedLine = `${catMeta.uuid}:${catMeta.path}:${catName}`;
    if (!catsText.includes(expectedLine)) {
      errors.push(`Catalog file missing entry: ${expectedLine}`);
    }
  }

  const byId = new Map((source.materials ?? []).map((m) => [m.id, m]));
  for (const id of PHYSICAL_MATERIAL_IDS) {
    const expected = getPhysicalMaterial(id);
    if (expected.textures) {
      // ADR-064 follow-up: texture-carrier materials (ceramic AO, cast-iron MR,
      // nameplates) are apparatus-specific and live only in the scene GLBs under
      // assets/models/** — they are intentionally not part of the shared lab kit,
      // so there is no lab_kit.blend material to drift against.
      continue;
    }
    const actual = byId.get(id);
    if (!actual) {
      errors.push(
        `Material "${id}" missing from lab_kit.source.json (registry has ${Object.keys(PHYSICAL_MATERIALS).length})`,
      );
      continue;
    }
    if (actual.category !== expected.category) {
      errors.push(`Material "${id}" category drift: blend=${actual.category}, registry=${expected.category}`);
    }
    if (actual.baseColor !== expected.baseColor) {
      errors.push(`Material "${id}" baseColor drift: blend=${actual.baseColor}, registry=${expected.baseColor}`);
    }
    for (const field of NUMERIC_MATERIAL_FIELDS) {
      if (typeof actual[field] !== 'number' || Math.abs(actual[field] - expected[field]) > 1e-4) {
        errors.push(
          `Material "${id}" ${field} drift: blend=${actual[field]}, registry=${expected[field]}`,
        );
      }
    }
    const expectedBackface = expected.transmission <= 0;
    if (actual.backfaceCulling !== expectedBackface) {
      errors.push(
        `Material "${id}" backfaceCulling mismatch: blend=${actual.backfaceCulling}, expected=${expectedBackface}`,
      );
    }
  }

  const colByName = new Map((source.collections ?? []).map((c) => [c.name, c]));
  for (const colName of REQUIRED_COLLECTIONS) {
    const col = colByName.get(colName);
    if (!col) {
      errors.push(`Missing required asset collection: ${colName}`);
      continue;
    }
    if (!col.hasUv) {
      errors.push(`Asset collection ${colName} failed 100% UV requirement`);
    }
    if (col.smoothNgons !== 0) {
      errors.push(`Asset collection ${colName} has ${col.smoothNgons} smooth n-gon end-caps`);
    }
    if (col.meshCount < 1) {
      errors.push(`Asset collection ${colName} has no mesh geometry`);
    }
    if (REQUIRED_RIG_COLLECTIONS.has(colName) && (!Number.isInteger(col.rigModifiers) || col.rigModifiers < 1)) {
      errors.push(`Parametric rig collection ${colName} must expose >= 1 Geometry Nodes modifier`);
    }
    if (colName !== 'PVL_Studio_SoftboxRig' && Math.abs(col.minZ) > 0.002) {
      errors.push(`Apparatus asset ${colName} is not grounded at z=0 (minZ=${col.minZ})`);
    }
  }

  if (errors.length === 0) {
    console.log(
      `[validate:lab-library] PASS — ${source.materials.length} PBR materials & ` +
        `${source.collections.length} metric asset collections verified (Blender ${source.blenderVersion}).`,
    );
  }
}

if (errors.length > 0) {
  console.error('[validate:lab-library] FAIL:');
  for (const err of errors) console.error(`  - ${err}`);
  process.exit(1);
}
