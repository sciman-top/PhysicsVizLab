/**
 * Physically-based material registry shared between Three.js (`src/render/`)
 * and Blender 4.x+ (`tools/blender/pbr_materials.py`).
 *
 * Leaf-layer rule (`eslint.config.js`): `src/design/` only imports sibling
 * data/modules inside `src/design/`.
 */

import rawRegistry from './physicalMaterials.json' with { type: 'json' };

export type PhysicalMaterialCategory = 'metal' | 'dielectric' | 'transmissive';

/** glTF texture color-space wiring: Base Color is sRGB, data channels are Non-Color. */
export type PhysicalTextureColorSpace = 'sRGB' | 'Non-Color';

export type PhysicalTextureSpec = {
  /** Repo-relative file path (mutually exclusive with `procedural`). */
  readonly path?: string;
  /** Procedural generator id resolved Blender-side (`PROCEDURAL_TEXTURES` in pbr_materials.py). */
  readonly procedural?: string;
  readonly colorSpace: PhysicalTextureColorSpace;
  /** Blender image datablock name (GLB texture names follow the loaded file stem). */
  readonly blenderImageName: string;
  /** Wire the ORM red channel to glTF occlusion; default false — matches the legacy carrier wiring. */
  readonly linkOcclusion?: boolean;
};

export type PhysicalMaterialTextures = {
  readonly baseColor?: PhysicalTextureSpec;
  readonly metallicRoughness?: PhysicalTextureSpec;
};

export type PhysicalMaterialSpec = {
  readonly label: string;
  readonly category: PhysicalMaterialCategory;
  readonly baseColor: string;
  readonly metallic: number;
  readonly roughness: number;
  readonly ior: number;
  /** Optional PBR brushed/turned metal anisotropy strength in [0, 1] (KHR_materials_anisotropy). */
  readonly anisotropy?: number;
  /** Optional PBR anisotropy tangent rotation angle in radians. */
  readonly anisotropyRotation?: number;
  readonly coatWeight: number;
  readonly coatRoughness: number;
  readonly transmission: number;
  readonly thicknessMeters: number;
  /** Khronos KHR_materials_dispersion factor (`20 / AbbeNumber`), 0 for opaque materials. */
  readonly dispersion: number;
  /** OpenPBR subsurface scattering weight in [0, 1] (e.g. paraffin wax, ice). */
  readonly subsurfaceWeight: number;
  /**
   * Bit-exact linear-space base color `[r, g, b, a]` overriding the `baseColor` hex
   * conversion. Required for GLB texture carriers whose exported factors must stay
   * byte-identical to the legacy hand-wired materials; `baseColor` is then a display
   * approximation. (A plain `number[]` because JSON imports cannot prove tuple width;
   * the Blender loader enforces exactly 4 channels.)
   */
  readonly baseColorLinear?: readonly number[];
  /** glTF doubleSided; apparatus texture carriers keep the legacy double-sided wiring. */
  readonly doubleSided?: boolean;
  /** Opt-in flag allowing a GLB texture carrier to wire clearcoat scalars in Blender. */
  readonly allowCarrierCoat?: boolean;
  /**
   * Texture node wiring (ADR-064 follow-up). When present, the Blender builder links
   * image nodes (albedo -> Base Color; ORM -> Separate Color G->Roughness, B->Metallic)
   * and skips the scalar-only IOR/coat/volume wiring, matching the legacy carriers.
   */
  readonly textures?: PhysicalMaterialTextures;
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
