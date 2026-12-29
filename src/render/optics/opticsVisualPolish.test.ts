import { describe, expect, it } from 'vitest';
import { Group, InstancedMesh, Mesh, MeshPhysicalMaterial, ShaderMaterial } from 'three';
import { createBenchRaysController } from './benchRaysBuilder';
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

  it('places occlusion blind-zone polygon coplanar with optical axis and drives 3D shader beam occlusion from unified uniforms', () => {
    const raysGroup = new Group();
    const coneGroup = new Group();
    const blindZoneGroup = new Group();
    const ctrl = createBenchRaysController(raysGroup, coneGroup, blindZoneGroup);

    ctrl.updateOcclusionBlindZone({
      occluderMode: 1,
      occluderXCm: -15,
      occluderOffsetYCm: 0,
      lensRadiusCm: 6.0,
      lensOffsetYCm: 0,
      visible: true,
    });
    const polyMeshes = blindZoneGroup.children.filter(
      (c): c is Mesh => c instanceof Mesh && !(c instanceof InstancedMesh),
    );
    expect(polyMeshes.length).toBe(1);
    const polyMesh = polyMeshes[0]!;
    expect(polyMesh.renderOrder).toBeLessThan(0);
    const pos = polyMesh.geometry.getAttribute('position');
    let hasPositiveZUmbra = false;
    let hasNegativeZUmbra = false;
    for (let i = 0; i < pos.count; i++) {
      if (pos.getZ(i) > 0.5) hasPositiveZUmbra = true;
      if (pos.getZ(i) < -0.5) hasNegativeZUmbra = true;
    }
    expect(hasPositiveZUmbra).toBe(true);
    expect(hasNegativeZUmbra).toBe(true);

    // Extended disk + detached half-card: single shared GLSL3 volumetric material with 3D SDF occlusion
    ctrl.updateLightCone(35, 0, 6.0, 0, 10, 30, true, 1, -15, 0, 6.0, 5.0);
    expect(coneGroup.children.length).toBeGreaterThanOrEqual(2);
    const coneMeshes = coneGroup.children.filter((c): c is Mesh => c instanceof Mesh);
    const coneMats = coneMeshes.map((m) => m.material as ShaderMaterial);
    const uniqueMats = new Set(coneMats);
    expect(uniqueMats.size).toBe(1);
    const beamMat = coneMats[0]!;
    expect(beamMat.fragmentShader).toContain('occluderTransmittance(');
    expect(beamMat.fragmentShader).toContain('sdOneCharPoly(');
    expect(beamMat.uniforms.uBeamKind?.value).toBe(2);
    expect(beamMat.uniforms.uOccluderMode?.value).toBe(1);
    expect(beamMat.uniforms.uOccluderX?.value).toBeCloseTo(-15, 4);
    expect(beamMat.uniforms.uOccluderVisualX?.value).toBeCloseTo(-15, 4);
    expect(beamMat.uniforms.uOccluderCardSize?.value).toBeCloseTo(5.0, 4);
    // Smooth pure-radial unit normals (nx = 0, ny^2 + nz^2 = 1) with zero flat cut-cap discontinuities
    for (const cm of coneMeshes) {
      const nAttr = cm.geometry.getAttribute('normal');
      let hasPositiveZ = false;
      for (let i = 0; i < nAttr.count; i++) {
        const ny = nAttr.getY(i);
        const nz = nAttr.getZ(i);
        expect(Math.hypot(ny, nz)).toBeCloseTo(1, 4);
        if (nz > 0.5) hasPositiveZ = true;
      }
      expect(hasPositiveZ).toBe(true);
    }

    // Collimated beam + attached half-card: optical plane = 0 while visual front face stays in front of glass
    ctrl.updateCollimatedBeam(5.0, 0, 10, 25, true, 1, 0, 0, 6.0);
    expect(beamMat.uniforms.uBeamKind?.value).toBe(0);
    expect(beamMat.uniforms.uOccluderMode?.value).toBe(1);
    expect(beamMat.uniforms.uOccluderX?.value).toBe(0);
    expect(Number(beamMat.uniforms.uOccluderVisualX?.value)).toBeLessThan(-0.7);

    // Small card (< 2*R): umbra must terminate cleanly at finite apex xApex = 2*R*xOcc / (2*R - cardSize)
    ctrl.updateOcclusionBlindZone({
      occluderMode: 1,
      occluderXCm: -8,
      occluderOffsetYCm: -2.5,
      occluderCardSizeCm: 5.0,
      lensRadiusCm: 5.0,
      lensOffsetYCm: 0,
      visible: true,
    });
    const smallPoly = blindZoneGroup.children.find(
      (c): c is Mesh => c instanceof Mesh && !(c instanceof InstancedMesh),
    )!;
    const smallPos = smallPoly.geometry.getAttribute('position');
    expect(smallPos.count).toBe(6); // Exact 3D pyramid umbra (3 front + 3 back vertices), zero X-bowtie extension
    const expectedApexX = (10 * -8) / (10 - 5); // -16 cm
    let minX = Number.POSITIVE_INFINITY;
    for (let i = 0; i < smallPos.count; i++) {
      minX = Math.min(minX, smallPos.getX(i));
    }
    expect(minX).toBeCloseTo(expectedApexX, 3);

    // Wide diverging cone far past focus: Z-half-width stays strictly inside 16 cm screen width (|z| <= 7.85 cm)
    ctrl.updateLightCone(25, 0, 5.0, 0, 10, 40, true, 1, -10, -2.5, 6.0, 5.0);
    for (const child of coneGroup.children) {
      if (!(child instanceof Mesh)) continue;
      const pAttr = child.geometry.getAttribute('position');
      for (let i = 0; i < pAttr.count; i++) {
        expect(Math.abs(pAttr.getZ(i))).toBeLessThanOrEqual(7.85 + 1e-4);
      }
    }

    ctrl.dispose();
  });
});
