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

  it('locks horseshoe magnet pole end faces to painted N-red / S-blue materials (never bare steel)', () => {
    const buf = readFileSync(join(ROOT, 'assets', 'models', 'magnetic-field', 'magnetic-field.glb'));
    // GLB header (12 bytes) + JSON chunk header (8 bytes): length at offset 12, type 0x4E4F534A at offset 16
    expect(buf.readUInt32LE(0)).toBe(0x46546c67); // 'glTF'
    const jsonLen = buf.readUInt32LE(12);
    expect(buf.readUInt32LE(16)).toBe(0x4e4f534a); // 'JSON'
    const gltf = JSON.parse(buf.subarray(20, 20 + jsonLen).toString('utf-8')) as {
      nodes?: Array<{ name?: string; mesh?: number }>;
      meshes?: Array<{ primitives?: Array<{ material?: number }> }>;
      materials?: Array<{ name?: string }>;
    };

    const materialNamesForNode = (nodeName: string): string[] => {
      const node = gltf.nodes?.find((n) => n.name === nodeName);
      expect(node, `missing GLB node ${nodeName}`).toBeDefined();
      const mesh = node?.mesh !== undefined ? gltf.meshes?.[node.mesh] : undefined;
      expect(mesh, `missing mesh for GLB node ${nodeName}`).toBeDefined();
      return (mesh?.primitives ?? []).map((p) =>
        p.material !== undefined ? (gltf.materials?.[p.material]?.name ?? '') : '',
      );
    };

    expect(materialNamesForNode('Horseshoe_PoleFace_N')).toEqual(['Magnet_North_Mat']);
    expect(materialNamesForNode('Horseshoe_PoleFace_S')).toEqual(['Magnet_South_Mat']);
  });
});
