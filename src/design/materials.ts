/**
 * Physically-based material registry shared between Three.js (`src/render/`)
 * and Blender 4.x+ (`tools/blender/pbr_materials.py`).
 *
 * Leaf-layer rule (`eslint.config.js`): `src/design/` only imports sibling
 * data/modules inside `src/design/`.
 */

import rawRegistry from './physicalMaterials.json' with { type: 'json' };

export type PhysicalMaterialCategory = 'metal' | 'dielectric' | 'transmissive';

export type PhysicalMaterialSpec = {
  readonly label: string;
  readonly category: PhysicalMaterialCategory;
  readonly baseColor: string;
  readonly metallic: number;
  readonly roughness: number;
  readonly ior: number;
  readonly coatWeight: number;
  readonly coatRoughness: number;
  readonly transmission: number;
  readonly thicknessMeters: number;
  /** Khronos KHR_materials_dispersion factor (`20 / AbbeNumber`), 0 for opaque materials. */
  readonly dispersion: number;
  /** OpenPBR subsurface scattering weight in [0, 1] (e.g. paraffin wax, ice). */
  readonly subsurfaceWeight: number;
  readonly sourceNote: string;
};

export type PhysicalMaterialGuardrails = {
  readonly metallicThreshold: number;
  readonly metallicEnvMapIntensity: number;
  readonly metallicRoughnessMin: number;
  readonly metallicRoughnessMax: number;
  readonly dielectricEnvMapIntensity: number;
  readonly dielectricRoughnessMin: number;
  readonly transmissiveEnvMapIntensity: number;
  readonly transmissiveRoughnessMin: number;
  readonly opaqueDielectricMaxSrgbChannel: number;
};

export type PhysicalMaterialId = keyof typeof rawRegistry.materials;

export const PHYSICAL_MATERIAL_GUARDRAILS: PhysicalMaterialGuardrails = rawRegistry.guardrails;

export const PHYSICAL_MATERIALS: Readonly<Record<PhysicalMaterialId, PhysicalMaterialSpec>> =
  rawRegistry.materials as Readonly<Record<PhysicalMaterialId, PhysicalMaterialSpec>>;

export const PHYSICAL_MATERIAL_IDS = Object.keys(
  rawRegistry.materials,
) as readonly PhysicalMaterialId[];

export function getPhysicalMaterial(id: PhysicalMaterialId): PhysicalMaterialSpec {
  return PHYSICAL_MATERIALS[id];
}
