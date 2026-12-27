import { describe, expect, it } from 'vitest';
import { MeshPhysicalMaterial } from 'three';
import {
  computeCandleFlameSwayCm,
  createGroundGlassEdgeMesh,
  createLuminousRayMaterial,
  createOpticalLabTabletop,
  createParaffinWaxMaterial,
  createVolumetricCandleFlame,
  enhanceOpticalLensGlassMaterial,
} from './opticsVisualPolish';

describe('opticsVisualPolish — volumetric shaders & calibrated PBR optics', () => {
  it('computes bounded, finite, smooth candle flame sway for GPU synchronization', () => {
    expect(computeCandleFlameSwayCm(Number.NaN)).toBe(0);
    let maxAbs = 0;
    for (let t = 0; t <= 10; t += 0.05) {
      const s = computeCandleFlameSwayCm(t);
      expect(Number.isFinite(s)).toBe(true);
      maxAbs = Math.max(maxAbs, Math.abs(s));
    }
    expect(maxAbs).toBeGreaterThan(0.03);
    expect(maxAbs).toBeLessThanOrEqual(0.08);
  });

  it('creates volumetric candle flame with controllable phase, opacity and local warm light', () => {
    const flame = createVolumetricCandleFlame(3.2, 0.56, { includeLight: true });
    flame.setPhase(1.25, 1.0);
    expect(flame.light.intensity).toBeGreaterThan(8);
    flame.setOpacity(0.5);
    expect(flame.light.intensity).toBeCloseTo(6.25, 1);
    flame.setLightEnabled(false);
    expect(flame.light.intensity).toBe(0);
    flame.dispose();
  });

  it('calibrates paraffin wax with zero extra transmission pass and optical crown glass with dispersion', () => {
    const wax = createParaffinWaxMaterial();
    expect(wax.transmission).toBe(0);
    expect(wax.ior).toBeCloseTo(1.44, 2);
    wax.dispose();

    const glass = new MeshPhysicalMaterial({ transmission: 0.84 });
    enhanceOpticalLensGlassMaterial(glass, 'high');
    expect(glass.ior).toBeCloseTo(1.517, 3);
    expect(glass.dispersion).toBeGreaterThan(0.25);
    expect(glass.iridescence).toBeGreaterThan(0.1);

    enhanceOpticalLensGlassMaterial(glass, 'safe');
    expect(glass.dispersion).toBe(0);
    expect(glass.iridescence).toBe(0);
    glass.dispose();
  });

  it('creates center-hot luminous ray shader and ground-glass perimeter ring cleanly', () => {
    const rayMat = createLuminousRayMaterial(0xffe600, 0.95);
    expect(rayMat.fragmentShader).toContain('uCoreBoost');
    expect(rayMat.vertexShader).toContain('USE_INSTANCING');
    rayMat.dispose();

    const edge = createGroundGlassEdgeMesh(4.0);
    expect(edge.name).toBe('Lens_GroundGlassEdge');
    edge.geometry.dispose();
    (edge.material as MeshPhysicalMaterial).dispose();
  });

  it('orders optical lab tabletop strictly behind transparent spatial images and rays', () => {
    const tabletop = createOpticalLabTabletop(0, -10.5);
    expect(tabletop.tableMesh.renderOrder).toBeLessThan(0);
    tabletop.dispose();
  });
});
