import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import Ajv2020 from 'ajv/dist/2020.js';
import { describe, expect, it } from 'vitest';
import { DEFAULT_RHEOSTAT_MAX_OHM } from '../domain/rheostat';
import { SCENE_IDS, SCENE_MANIFESTS } from '../scenes/manifest';

const ROOT = resolve(fileURLToPath(new URL('../..', import.meta.url)));
const schema = JSON.parse(readFileSync(join(ROOT, 'schemas', 'scene.schema.json'), 'utf-8'));

describe('scene manifests and cross-layer contracts', () => {
  it('auto-discovers all shipped manifests and validates every scene.json against scene.schema.json', () => {
    const ajv = new Ajv2020({ allErrors: true, strict: false });
    const validate = ajv.compile(schema);
    expect(SCENE_IDS.length).toBeGreaterThanOrEqual(4);
    const rheostatRMax = SCENE_MANIFESTS.rheostat?.inputs.find((i) => i.id === 'nominalResistance')?.default;
    expect(rheostatRMax).toBe(DEFAULT_RHEOSTAT_MAX_OHM);

    for (const slug of SCENE_IDS) {
      const manifest = SCENE_MANIFESTS[slug];
      expect(manifest, `manifest missing for ${slug}`).toBeDefined();
      const valid = validate(manifest);
      expect(valid, `${slug} schema errors: ${JSON.stringify(validate.errors)}`).toBe(true);
      expect(manifest?.catalog?.topic).toBeTruthy();
      expect(manifest?.pedagogicalQuestions?.length).toBeGreaterThanOrEqual(3);
    }
  });

  it('binds every declared asset hash and byte length to the bytes actually shipped', () => {
    let checkedAssets = 0;
    for (const slug of SCENE_IDS) {
      const manifest = SCENE_MANIFESTS[slug];
      if (!manifest) continue;
      if (manifest.catalog?.renderEngine === '3d') {
        expect(manifest.assets.length, `3D scene "${slug}" must declare its GLB asset`).toBeGreaterThanOrEqual(1);
      }
      for (const asset of manifest.assets) {
        const bytes = readFileSync(join(ROOT, asset.uri));
        expect(bytes.byteLength, `${slug}:${asset.uri} sizeBytes`).toBe(asset.sizeBytes);
        expect(createHash('sha256').update(bytes).digest('hex'), `${slug}:${asset.uri} sha256`).toBe(asset.sha256);
        checkedAssets += 1;
      }
    }
    expect(checkedAssets).toBeGreaterThanOrEqual(2);
  });
});
