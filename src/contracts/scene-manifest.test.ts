import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import Ajv2020 from 'ajv/dist/2020.js';
import { describe, expect, it } from 'vitest';
import { parseConvexLensUrlParams } from '../domain/optics/presets';
import { DEFAULT_RHEOSTAT_MAX_OHM } from '../domain/rheostat';
import { SCENE_IDS, SCENE_MANIFESTS } from '../scenes/manifest';

const ROOT = resolve(fileURLToPath(new URL('../..', import.meta.url)));
const schema = JSON.parse(readFileSync(join(ROOT, 'schemas', 'scene.schema.json'), 'utf-8'));

describe('scene manifests and cross-layer contracts', () => {
  it('auto-discovers all shipped manifests and validates every scene.json against scene.schema.json', () => {
    const ajv = new Ajv2020({ allErrors: true, strict: false });
    const validate = ajv.compile(schema);
    expect(SCENE_IDS.length).toBeGreaterThanOrEqual(7);
    const rheostatRMax = SCENE_MANIFESTS.rheostat?.inputs.find((i) => i.id === 'nominalResistance')?.default;
    expect(rheostatRMax).toBe(DEFAULT_RHEOSTAT_MAX_OHM);

    const convexDefaults = parseConvexLensUrlParams(new URLSearchParams());
    const convexManifestInput = (id: string) =>
      SCENE_MANIFESTS['convex-lens']?.inputs.find((i) => i.id === id)?.default;
    expect(convexManifestInput('focalLengthCm')).toBe(convexDefaults.focalLengthCm);
    expect(convexManifestInput('objectDistanceCm')).toBe(convexDefaults.objectDistanceCm);
    expect(convexManifestInput('screenDistanceCm')).toBe(convexDefaults.screenDistanceCm);
    expect(convexManifestInput('sourceKind')).toBe(convexDefaults.sourceKind);
    expect(convexManifestInput('screenMaterial')).toBe(convexDefaults.screenMaterial);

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
    // Procedural parametric 3D optical scenes (e.g. continuously variable spherical curvature |R| in Snell thick-lens tracing)
    // synthesize exact mathematical surfaces at runtime and intentionally ship no static Blender GLB shell.
    const PROCEDURAL_3D_SCENES = new Set(['thick-lens-aberrations']);
    let checkedAssets = 0;
    for (const slug of SCENE_IDS) {
      const manifest = SCENE_MANIFESTS[slug];
      if (!manifest) continue;
      if (manifest.catalog?.renderEngine === '3d' && !PROCEDURAL_3D_SCENES.has(slug)) {
        const glbAssets = manifest.assets.filter((a) => a.type === 'model/gltf-binary');
        expect(
          glbAssets.length,
          `3D scene "${slug}" must declare at least one Blender-built model/gltf-binary asset in scene.json`,
        ).toBeGreaterThanOrEqual(1);
        expect(
          manifest.modelSpec,
          `3D scene "${slug}" must declare a modelSpec (*.source.json) contract in scene.json`,
        ).toBeTruthy();
        if (manifest.modelSpec) {
          expect(
            existsSync(join(ROOT, manifest.modelSpec)),
            `3D scene "${slug}" modelSpec file missing on disk: ${manifest.modelSpec}`,
          ).toBe(true);
        }
      }
      for (const asset of manifest.assets) {
        const bytes = readFileSync(join(ROOT, asset.uri));
        expect(bytes.byteLength, `${slug}:${asset.uri} sizeBytes`).toBe(asset.sizeBytes);
        expect(createHash('sha256').update(bytes).digest('hex'), `${slug}:${asset.uri} sha256`).toBe(asset.sha256);
        checkedAssets += 1;
      }
    }
    expect(checkedAssets).toBeGreaterThanOrEqual(5);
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

  it('locks solenoid-ampere right hand to separate skin mesh + independent 3D volumetric keratin nail mesh', () => {
    const buf = readFileSync(join(ROOT, 'assets', 'models', 'solenoid-ampere', 'solenoid-ampere.glb'));
    expect(buf.readUInt32LE(0)).toBe(0x46546c67);
    const jsonLen = buf.readUInt32LE(12);
    expect(buf.readUInt32LE(16)).toBe(0x4e4f534a);
    const gltf = JSON.parse(buf.subarray(20, 20 + jsonLen).toString('utf-8')) as {
      nodes?: Array<{ name?: string; mesh?: number }>;
      meshes?: Array<{ primitives?: Array<{ material?: number }> }>;
      materials?: Array<{ name?: string; extensions?: Record<string, unknown> }>;
    };

    const materialForNode = (nodeName: string) => {
      const node = gltf.nodes?.find((n) => n.name === nodeName);
      expect(node, `missing GLB node ${nodeName}`).toBeDefined();
      const mesh = node?.mesh !== undefined ? gltf.meshes?.[node.mesh] : undefined;
      expect(mesh, `missing mesh for GLB node ${nodeName}`).toBeDefined();
      return (mesh?.primitives ?? []).map((p) =>
        p.material !== undefined ? gltf.materials?.[p.material] : undefined,
      );
    };

    const skinMats = materialForNode('RightHand_Anatomical_Mesh');
    expect(skinMats.map((m) => m?.name)).toEqual(['RightHand_Skin_Mat']);
    expect(skinMats[0]?.extensions).toHaveProperty('KHR_materials_sheen');

    const nailMats = materialForNode('RightHand_Nails_Mesh');
    expect(nailMats.map((m) => m?.name)).toEqual(['RightHand_Nail_Mat']);
    expect(nailMats[0]?.extensions).toHaveProperty('KHR_materials_clearcoat');
  });

  it('isolates baked static AO (TEXCOORD_1) from moving/unbaked parts in dc-motor & rheostat GLBs', () => {
    const inspectGlb = (relPath: string) => {
      const buf = readFileSync(join(ROOT, relPath));
      expect(buf.readUInt32LE(0)).toBe(0x46546c67);
      const jsonLen = buf.readUInt32LE(12);
      expect(buf.readUInt32LE(16)).toBe(0x4e4f534a);
      return JSON.parse(buf.subarray(20, 20 + jsonLen).toString('utf-8')) as {
        meshes?: Array<{
          name?: string;
          primitives?: Array<{ material?: number; attributes?: Record<string, number> }>;
        }>;
        materials?: Array<{
          name?: string;
          occlusionTexture?: { index: number; texCoord?: number };
        }>;
      };
    };

    const checkMesh = (
      gltf: ReturnType<typeof inspectGlb>,
      meshName: string,
      expectBakedAoOnTc1: boolean,
    ) => {
      const mesh = gltf.meshes?.find((m) => m.name === meshName);
      expect(mesh, `missing mesh ${meshName}`).toBeDefined();
      for (const prim of mesh?.primitives ?? []) {
        const mat = prim.material !== undefined ? gltf.materials?.[prim.material] : undefined;
        if (expectBakedAoOnTc1) {
          expect(mat?.occlusionTexture?.texCoord, `${meshName} should bind AO on TEXCOORD_1`).toBe(1);
          expect(prim.attributes, `${meshName} should have TEXCOORD_1`).toHaveProperty('TEXCOORD_1');
        } else {
          expect(mat?.occlusionTexture, `${meshName} must not sample static AO atlas`).toBeUndefined();
        }
      }
    };

    const motor = inspectGlb('assets/models/dc-motor/dc-motor.glb');
    checkMesh(motor, 'Magnet_Left', true);
    checkMesh(motor, 'Commutator_Insulator', false);

    const rheostat = inspectGlb('assets/models/rheostat/rheostat.glb');
    checkMesh(rheostat, 'Bracket_Collar_Left', true);
    checkMesh(rheostat, 'Slider_Rod_Collar', false);
  });
});
