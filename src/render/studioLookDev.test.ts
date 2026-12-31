import { describe, expect, it } from 'vitest';
import {
  BoxGeometry,
  DataTexture,
  DirectionalLight,
  Group,
  Mesh,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  NoColorSpace,
  RGBAFormat,
  SRGBColorSpace,
  type Texture,
} from 'three';
import {
  configureStudioKeyShadow,
  createLabMicroSurfaceMaps,
  createLabStudioTabletop,
  createPedagogicalVectorMaterial,
  createPreIntegratedSkinLut,
  createSoftShadowFloor,
  createThreePhysicalMaterial,
  enhanceRealisticNailMaterial,
  enhanceRealisticSkinMaterial,
  tunePhysicalLabMaterials,
} from './studioLookDev';

describe('studioLookDev material calibration (ADR-050 & ADR-053)', () => {
  it('separates metallic, opaque dielectric, and transmissive optical materials idempotently without mutating albedo', () => {
    const root = new Group();
    const metalMat = new MeshStandardMaterial({
      color: 0xd4af37,
      metalness: 0.88,
      roughness: 0.05, // too mirror-like before clamping
    });
    const ceramicMat = new MeshStandardMaterial({
      color: 0xe4e8ee,
      metalness: 0.05,
      roughness: 0.32,
    });
    const lensMat = new MeshPhysicalMaterial({
      color: 0xeef8ff,
      metalness: 0.0,
      roughness: 0.04,
      ior: 1.517,
      transmission: 0.94,
      thickness: 0.018,
    });

    const m1 = new Mesh(new BoxGeometry(1, 1, 1), metalMat);
    const m2 = new Mesh(new BoxGeometry(1, 1, 1), ceramicMat);
    const m3 = new Mesh(new BoxGeometry(1, 1, 1), metalMat); // shared material
    const m4 = new Mesh(new BoxGeometry(1, 1, 1), lensMat);
    root.add(m1, m2, m3, m4);

    const first = tunePhysicalLabMaterials(root);
    expect(first).toEqual({ total: 3, metallic: 1, dielectric: 1, transmissive: 1 });
    expect(metalMat.envMapIntensity).toBeCloseTo(1.28, 5);
    expect(metalMat.roughness).toBeCloseTo(0.14, 5);
    expect(ceramicMat.envMapIntensity).toBeCloseTo(0.78, 5);
    expect(ceramicMat.roughness).toBeCloseTo(0.32, 5);
    // Optical glass must stay crystal-clear (0.04), NOT clamped to opaque dielectric 0.22
    expect(lensMat.envMapIntensity).toBeCloseTo(1.15, 5);
    expect(lensMat.roughness).toBeCloseTo(0.04, 5);
    expect(metalMat.color.getHex()).toBe(0xd4af37);
    expect(ceramicMat.color.getHex()).toBe(0xe4e8ee);
    expect(lensMat.color.getHex()).toBe(0xeef8ff);

    // Calling again is idempotent
    const second = tunePhysicalLabMaterials(root);
    expect(second).toEqual(first);
    expect(metalMat.roughness).toBeCloseTo(0.14, 5);
    expect(lensMat.roughness).toBeCloseTo(0.04, 5);

    m1.geometry.dispose();
    m2.geometry.dispose();
    m3.geometry.dispose();
    m4.geometry.dispose();
    metalMat.dispose();
    ceramicMat.dispose();
    lensMat.dispose();
  });

  it('constructs calibrated Three.js MeshPhysicalMaterial directly from physicalMaterials.json SSOT', () => {
    const brass = createThreePhysicalMaterial('brass');
    const glass = createThreePhysicalMaterial('optical-glass');
    const flint = createThreePhysicalMaterial('flint-glass');
    expect(brass.metalness).toBeCloseTo(0.92, 4);
    expect(brass.roughness).toBeCloseTo(0.24, 4);
    expect(brass.anisotropy).toBeCloseTo(0.48, 4);
    expect(brass.dispersion).toBe(0);
    expect(glass.transmission).toBeCloseTo(0.94, 4);
    expect(glass.ior).toBeCloseTo(1.517, 4);
    expect(glass.dispersion).toBeCloseTo(0.31, 4);
    expect(flint.ior).toBeCloseTo(1.785, 4);
    expect(flint.dispersion).toBeCloseTo(0.78, 4);
    brass.dispose();
    glass.dispose();
    flint.dispose();
  });

  it('configures tabletop studio key light shadows and hidden-by-default shadow receiver floor', () => {
    const key = new DirectionalLight(0xffffff, 1.5);
    configureStudioKeyShadow(key, { halfExtent: 4.5, mapSize: 1024 });
    expect(key.shadow.mapSize.x).toBe(1024);
    expect(key.shadow.camera.left).toBe(-4.5);
    expect(key.shadow.camera.right).toBe(4.5);

    const floor = createSoftShadowFloor({ radius: 8, y: -1.5, z: 0.4, opacity: 0.34 });
    expect(floor.mesh.visible).toBe(false);
    expect(floor.mesh.receiveShadow).toBe(true);
    expect(floor.mesh.position.y).toBeCloseTo(-1.5, 5);
    expect(floor.mesh.position.z).toBeCloseTo(0.4, 5);
    floor.dispose();
  });

  it('generates deterministic, blotch-free procedural micro-surface PBR maps without DOM', () => {
    const a = createLabMicroSurfaceMaps({ size: 64, repeat: 2, seed: 424219 });
    const b = createLabMicroSurfaceMaps({ size: 64, repeat: 2, seed: 424219 });
    const roughA = a.enamelRoughness.image.data as Uint8Array;
    const roughB = b.enamelRoughness.image.data as Uint8Array;
    expect(roughA.length).toBe(64 * 64 * 4);
    expect(Array.from(roughA.slice(0, 32))).toEqual(Array.from(roughB.slice(0, 32)));
    // Enamel roughness stays tightly bounded in satin-gloss range (58..82) to prevent blotchy patches
    for (let i = 0; i < roughA.length; i += 4) {
      expect(roughA[i]).toBeGreaterThanOrEqual(58);
      expect(roughA[i]).toBeLessThanOrEqual(82);
    }
    expect(a.enamelBump.repeat.x).toBe(2);
    expect(a.brushedRoughness.repeat.y).toBe(2);
    expect((a.castIronBump.image.data as Uint8Array).length).toBe(64 * 64 * 4);
    expect((a.turnedMetalRoughness.image.data as Uint8Array).length).toBe(64 * 64 * 4);
    a.dispose();
    b.dispose();
  });

  it('constructs grounded studio tabletop and PBR-blended pedagogical vector materials', () => {
    const tabletop = createLabStudioTabletop({ width: 12, depth: 8, y: -1.5, style: 'phenolic-bench' });
    expect(tabletop.mesh.receiveShadow).toBe(true);
    expect(tabletop.mesh.material).toBeInstanceOf(MeshPhysicalMaterial);
    expect((tabletop.mesh.material as MeshPhysicalMaterial).specularIntensity).toBeCloseTo(0.22, 4);
    expect(tabletop.mesh.position.y).toBeCloseTo(-1.5, 5);
    expect(tabletop.mesh.renderOrder).toBe(-10);
    tabletop.dispose();

    const vecMat = createPedagogicalVectorMaterial({ color: 0xfacc15, emissiveIntensity: 0.36 });
    expect(vecMat.clearcoat).toBeCloseTo(0.65, 4);
    expect(vecMat.emissiveIntensity).toBeCloseTo(0.36, 4);
    expect(vecMat.transparent).toBe(false);
    vecMat.dispose();
  });

  it('builds an energy-conserving Pre-Integrated Skin SSS LUT with warm hemoglobin shadow-terminator wrap (ADR-075)', () => {
    const size = 64;
    const lut = createPreIntegratedSkinLut(size);
    const data = lut.image.data as Uint8Array;
    expect(data.length).toBe(size * size * 4);
    expect(lut.colorSpace).toBe(NoColorSpace);

    for (let iy = 0; iy < size; iy += 1) {
      let prevR = 0;
      for (let ix = 0; ix < size; ix += 1) {
        const idx = (iy * size + ix) * 4;
        const r = data[idx] ?? 0;
        const g = data[idx + 1] ?? 0;
        const b = data[idx + 2] ?? 0;
        // Strict energy conservation: never exceeds 255, monotonic along cosTheta
        expect(r).toBeLessThanOrEqual(255);
        expect(g).toBeLessThanOrEqual(255);
        expect(b).toBeLessThanOrEqual(255);
        expect(r).toBeGreaterThanOrEqual(prevR);
        prevR = r;
      }
      // At shadow terminator (cosTheta ~ 0, ix = size / 2), red dermal scatter wraps deeper than green & blue
      const midIdx = (iy * size + (size >> 1)) * 4;
      expect(data[midIdx] ?? 0).toBeGreaterThan(data[midIdx + 1] ?? 0);
      expect(data[midIdx + 1] ?? 0).toBeGreaterThan(data[midIdx + 2] ?? 0);
      // At full frontal incidence (cosTheta = +1, ix = size - 1), converges without AgX over-exposure
      // (wider red scatter sigma at high curvature physically distributes part of frontal red laterally)
      const frontIdx = (iy * size + (size - 1)) * 4;
      expect(data[frontIdx] ?? 0).toBeGreaterThanOrEqual(175);
      expect(data[frontIdx] ?? 0).toBeLessThanOrEqual(255);
    }
    // Low-curvature skin (iy = 0) approaches pure Lambertian 1.0 (~252..255) at frontal incidence
    expect(data[(size - 1) * 4] ?? 0).toBeGreaterThanOrEqual(250);
    lut.dispose();
  });

  it('enhances glTF skin & keratin nail materials in single-pass iGPU-safe mode (transmission === 0) with clean SSS map extraction', () => {
    const lut = createPreIntegratedSkinLut(32);
    const sssCarrier = new DataTexture(new Uint8Array(4 * 4 * 4), 4, 4, RGBAFormat);
    sssCarrier.colorSpace = SRGBColorSpace;
    const extracted = new Set<Texture>();

    const skinMat = new MeshPhysicalMaterial({
      sheen: 0.24,
      sheenColorMap: sssCarrier,
    });
    enhanceRealisticSkinMaterial(skinMat, lut, extracted);

    // Extracted sheenColorMap is converted to linear NoColorSpace, detached from sheen, and tracked for disposal
    expect(extracted.has(sssCarrier)).toBe(true);
    expect(sssCarrier.colorSpace).toBe(NoColorSpace);
    expect(skinMat.sheenColorMap).toBeNull();
    // Classroom 4K iGPU invariant: NEVER enable transmissionRenderTarget on opaque skin
    expect(skinMat.transmission).toBe(0);
    expect(skinMat.ior).toBeCloseTo(1.41, 4);
    expect(skinMat.customProgramCacheKey()).toBe('pvl-human-skin-preint-sss-v5-1');

    const nailMat = new MeshPhysicalMaterial();
    enhanceRealisticNailMaterial(nailMat);
    expect(nailMat.transmission).toBe(0);
    expect(nailMat.ior).toBeCloseTo(1.50, 4);
    expect(nailMat.clearcoat).toBeCloseTo(0.82, 4);
    expect(nailMat.clearcoatRoughness).toBeCloseTo(0.085, 4);
    expect(nailMat.customProgramCacheKey()).toBe('pvl-human-nail-keratin-v2');

    skinMat.dispose();
    nailMat.dispose();
    sssCarrier.dispose();
    lut.dispose();
  });
});
