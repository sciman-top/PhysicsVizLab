import { describe, expect, it } from 'vitest';
import {
  PHYSICAL_MATERIAL_GUARDRAILS,
  PHYSICAL_MATERIAL_IDS,
  PHYSICAL_MATERIALS,
  getPhysicalMaterial,
} from './materials';

function parseHexSrgb(hex: string): [number, number, number] {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
  if (!m) throw new Error(`Invalid 6-digit hex color: ${hex}`);
  return [
    parseInt(m[1]!, 16) / 255,
    parseInt(m[2]!, 16) / 255,
    parseInt(m[3]!, 16) / 255,
  ];
}

describe('physicalMaterials registry (Khronos glTF 2.0 + physicallybased.info)', () => {
  it('contains all core junior-high physics lab materials with valid PBR bounds', () => {
    expect(PHYSICAL_MATERIAL_IDS.length).toBeGreaterThanOrEqual(12);
    for (const id of PHYSICAL_MATERIAL_IDS) {
      const spec = getPhysicalMaterial(id);
      expect(spec).toBe(PHYSICAL_MATERIALS[id]);
      expect(spec.label.length).toBeGreaterThan(0);
      expect(spec.metallic).toBeGreaterThanOrEqual(0);
      expect(spec.metallic).toBeLessThanOrEqual(1);
      expect(spec.roughness).toBeGreaterThan(0);
      expect(spec.roughness).toBeLessThanOrEqual(1);
      expect(spec.ior).toBeGreaterThanOrEqual(1.0);
      expect(spec.ior).toBeLessThanOrEqual(3.0);
      expect(spec.coatWeight).toBeGreaterThanOrEqual(0);
      expect(spec.coatWeight).toBeLessThanOrEqual(1);
      expect(spec.transmission).toBeGreaterThanOrEqual(0);
      expect(spec.transmission).toBeLessThanOrEqual(1);
      expect(spec.dispersion).toBeGreaterThanOrEqual(0);
      expect(spec.dispersion).toBeLessThanOrEqual(2.0);
      expect(spec.subsurfaceWeight).toBeGreaterThanOrEqual(0);
      expect(spec.subsurfaceWeight).toBeLessThanOrEqual(1);

      const [r, g, b] = parseHexSrgb(spec.baseColor);
      if (spec.category === 'dielectric') {
        // Khronos guideline: opaque dielectric diffuse albedo must not clip to pure white.
        const maxCh = Math.max(r, g, b);
        expect(maxCh).toBeLessThanOrEqual(
          PHYSICAL_MATERIAL_GUARDRAILS.opaqueDielectricMaxSrgbChannel + 1e-3,
        );
        expect(spec.metallic).toBeLessThan(PHYSICAL_MATERIAL_GUARDRAILS.metallicThreshold);
        expect(spec.dispersion).toBe(0);
      } else if (spec.category === 'metal') {
        expect(spec.metallic).toBeGreaterThanOrEqual(
          PHYSICAL_MATERIAL_GUARDRAILS.metallicThreshold,
        );
        expect(spec.roughness).toBeGreaterThanOrEqual(
          PHYSICAL_MATERIAL_GUARDRAILS.metallicRoughnessMin,
        );
        expect(spec.roughness).toBeLessThanOrEqual(
          PHYSICAL_MATERIAL_GUARDRAILS.metallicRoughnessMax,
        );
        expect(spec.dispersion).toBe(0);
        expect(spec.subsurfaceWeight).toBe(0);
      } else {
        // Transmissive optical materials must declare physical transmission, thickness > 0, and Abbe dispersion.
        expect(spec.transmission).toBeGreaterThan(0.5);
        expect(spec.thicknessMeters).toBeGreaterThan(0);
        expect(spec.dispersion).toBeGreaterThan(0);
      }
    }
  });

  it('preserves real-world optical IOR, dispersion, and OpenPBR subsurface constants', () => {
    expect(getPhysicalMaterial('optical-glass').ior).toBeCloseTo(1.517, 3);
    expect(getPhysicalMaterial('optical-glass').dispersion).toBeCloseTo(0.31, 2);
    expect(getPhysicalMaterial('flint-glass').ior).toBeCloseTo(1.785, 3);
    expect(getPhysicalMaterial('flint-glass').dispersion).toBeGreaterThan(
      getPhysicalMaterial('optical-glass').dispersion * 2,
    );
    expect(getPhysicalMaterial('water').ior).toBeCloseTo(1.333, 3);
    expect(getPhysicalMaterial('paraffin-wax').subsurfaceWeight).toBeGreaterThan(0.5);
  });
});
