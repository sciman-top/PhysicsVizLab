import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { Group, InstancedMesh, Mesh, MeshPhysicalMaterial, ShaderMaterial } from 'three';
import { createAnalyticLensAperturePass } from './analyticLensAperturePass';
import { createBenchRaysController } from './benchRaysBuilder';
import { LAYER_VIRTUAL_IMAGE } from './offscreenPasses';
import { createSpatialSilhouetteController } from './spatialSilhouetteBuilder';
import {
  OPTICS_LABEL_DEFAULT_FONT_PX,
  OPTICS_LABEL_DEFAULT_SCALE_H,
  OPTICS_LABEL_MIN_FONT_PX,
  OPTICS_LABEL_MIN_SCALE_H,
} from './sharedOpticsPrimitives';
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

    // Collimated beam + attached half-card: optical plane and visual front face stay unified at the glass-front position
    ctrl.updateCollimatedBeam(5.0, 0, 10, 25, true, 1, 0, 0, 6.0);
    expect(beamMat.uniforms.uBeamKind?.value).toBe(0);
    expect(beamMat.uniforms.uOccluderMode?.value).toBe(1);
    expect(Number(beamMat.uniforms.uOccluderVisualX?.value)).toBeLessThan(-0.7);
    expect(beamMat.uniforms.uOccluderX?.value).toBeCloseTo(Number(beamMat.uniforms.uOccluderVisualX?.value), 6);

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

    // Extended-disk refracted umbra overlay renders alongside blind zone cleanly
    ctrl.updateOcclusionBlindZone({
      occluderMode: 1,
      occluderXCm: -15,
      occluderOffsetYCm: -1.5,
      occluderCardSizeCm: 3.0,
      lensRadiusCm: 5.0,
      lensOffsetYCm: 0,
      xLeftCm: -25,
      visible: true,
      showUmbra: true,
      umbraSourceKind: 'extended-disk',
      objectDistanceCm: 25,
      sourceYCm: 0,
      sourceRadiusCm: 6.0,
      focalLengthCm: 10,
      screenXCm: 30,
    });
    const combinedMeshes = blindZoneGroup.children.filter(
      (c): c is Mesh => c instanceof Mesh && !(c instanceof InstancedMesh),
    );
    expect(combinedMeshes.length).toBeGreaterThanOrEqual(2);
    expect(blindZoneGroup.visible).toBe(true);

    ctrl.dispose();
  });

  it('enforces back-row classroom legibility floor on all 3D optics label sprites', () => {
    expect(OPTICS_LABEL_MIN_FONT_PX).toBeGreaterThanOrEqual(54);
    expect(OPTICS_LABEL_DEFAULT_FONT_PX).toBeGreaterThanOrEqual(OPTICS_LABEL_MIN_FONT_PX);
    expect(OPTICS_LABEL_MIN_SCALE_H).toBeGreaterThanOrEqual(1.85);
    expect(OPTICS_LABEL_DEFAULT_SCALE_H).toBeGreaterThanOrEqual(OPTICS_LABEL_MIN_SCALE_H);

    // Guard against future regressions introducing undersized fontSizePx or scale height in benchRaysBuilder.ts & spatialSilhouetteBuilder.ts
    for (const fileName of ['benchRaysBuilder.ts', 'spatialSilhouetteBuilder.ts']) {
      const src = readFileSync(resolve(__dirname, fileName), 'utf8');
      const fontMatches = [...src.matchAll(/fontSizePx\s*:\s*(\d+)/g)];
      for (const m of fontMatches) {
        expect(Number(m[1])).toBeGreaterThanOrEqual(OPTICS_LABEL_MIN_FONT_PX);
      }
      const scaleMatches = [...src.matchAll(/scale\s*:\s*\[\s*[\d.]+\s*,\s*([\d.]+)\s*\]/g)];
      for (const m of scaleMatches) {
        expect(Number(m[1])).toBeGreaterThanOrEqual(OPTICS_LABEL_MIN_SCALE_H);
      }
    }
  });

  it('renders 3D spatial silhouette real & virtual images for both square card (mode 1) and 1-shape screen (mode 2)', () => {
    const ctrl = createSpatialSilhouetteController(-9.5);
    expect(ctrl.group.visible).toBe(false);
    expect(ctrl.isVirtualVisible()).toBe(false);

    // 1. Mode 1 real silhouette: u_occ = 15, f = 10 -> v_occ = +30, m_occ = -2 (inverted, layer 0)
    ctrl.update({
      visible: true,
      occluderMode: 1,
      occluderXCm: -15,
      occluderOffsetYCm: 0,
      occluderCardSizeCm: 4,
      focalLengthCm: 10,
      lensXCm: 0,
      lensOffsetYCm: 0,
      objectDistanceCm: 25,
      collimatedParallel: false,
      screenXCm: 45,
      screenRemoved: false,
    });
    expect(ctrl.group.visible).toBe(true);
    expect(ctrl.isVirtualVisible()).toBe(false);
    const cardGroup = ctrl.meshGroup.getObjectByName('SpatialSilhouette_Card')!;
    expect(cardGroup.visible).toBe(true);
    expect(cardGroup.position.x).toBeCloseTo(30, 3);
    expect(cardGroup.scale.y).toBeCloseTo(-8, 3);
    expect(cardGroup.layers.mask).toBe(1); // layer 0
    const cardBounds = ctrl.getActiveWorldBounds();
    expect(cardBounds).not.toBeNull();
    expect(cardBounds!.worldXCm).toBeCloseTo(30, 3);

    // 2. Mode 2 virtual silhouette: u_occ = 6, f = 10 -> v_occ = -15, m_occ = +2.5 (upright magnified, LAYER_VIRTUAL_IMAGE)
    ctrl.update({
      visible: true,
      occluderMode: 2,
      occluderXCm: -6,
      occluderOffsetYCm: 0,
      occluderCardSizeCm: 4,
      focalLengthCm: 10,
      lensXCm: 0,
      lensOffsetYCm: 0,
      objectDistanceCm: 25,
      collimatedParallel: false,
      sourceKind: 'candle',
      screenRemoved: true,
    });
    expect(ctrl.group.visible).toBe(true);
    expect(ctrl.isVirtualVisible()).toBe(true);
    const oneGroup = ctrl.meshGroup.getObjectByName('SpatialSilhouette_OneShape')!;
    expect(oneGroup.visible).toBe(true);
    expect(oneGroup.position.x).toBeCloseTo(-15, 3);
    expect(oneGroup.scale.y).toBeCloseTo(2.5, 3);
    expect(oneGroup.layers.mask).toBe(1 << LAYER_VIRTUAL_IMAGE);
    expect(ctrl.getActiveWorldBounds()?.worldXCm).toBeCloseTo(-15, 3);

    // Visual-fidelity & real-vs-virtual distinction guards:
    //   - No cyan wireframe outline over the "1" stroke (4 clean children: backlight, char, solidRing, dashedRing)
    //   - Perimeter rings are true 3D Mesh ribbons (immune to WebGL 1 px LineDashedMaterial limits)
    //   - All silhouette materials disable AgX tone-mapping so candle/backlight hues never turn muddy brown
    //   - "1" stroke vertices stay strictly flush within holeRadiusCm (2.65 cm) with zero rim protrusion
    //   - Virtual silhouette is genuinely airy/translucent (<= 0.35 light, <= 0.50 char) with dashed 3D ring
    expect(oneGroup.children.length).toBe(4);
    const oneSolidRing = oneGroup.getObjectByName('SpatialSilhouette_OneSolidRing')!;
    const oneDashedRing = oneGroup.getObjectByName('SpatialSilhouette_OneDashedRing')!;
    expect(oneSolidRing).toBeInstanceOf(Mesh);
    expect(oneDashedRing).toBeInstanceOf(Mesh);
    expect(oneSolidRing.visible).toBe(false);
    expect(oneDashedRing.visible).toBe(true);
    const oneCharMesh = oneGroup.getObjectByName('SpatialSilhouette_OneChar') as Mesh;
    const oneBacklightMesh = oneGroup.getObjectByName('SpatialSilhouette_OneBacklight') as Mesh;
    const charMat = oneCharMesh.material as { toneMapped: boolean; opacity: number };
    const lightMat = oneBacklightMesh.material as { toneMapped: boolean; opacity: number };
    expect(charMat.toneMapped).toBe(false);
    expect(lightMat.toneMapped).toBe(false);
    // Raised slightly for classroom projector back-row legibility while staying clearly more translucent than real (0.88).
    expect(lightMat.opacity).toBeLessThanOrEqual(0.45);
    expect(charMat.opacity).toBeLessThanOrEqual(0.5);
    const charPos = oneCharMesh.geometry.getAttribute('position');
    let maxCharR = 0;
    for (let i = 0; i < charPos.count; i++) {
      maxCharR = Math.max(maxCharR, Math.hypot(charPos.getY(i), charPos.getZ(i)));
    }
    expect(maxCharR).toBeLessThanOrEqual(2.65 + 1e-3);

    // Verify real Mode 2 silhouette flips to solid 3D ring + vivid higher-opacity projection
    ctrl.update({
      visible: true,
      occluderMode: 2,
      occluderXCm: -15,
      occluderOffsetYCm: 0,
      occluderCardSizeCm: 4,
      focalLengthCm: 10,
      lensXCm: 0,
      lensOffsetYCm: 0,
      objectDistanceCm: 25,
      collimatedParallel: false,
      sourceKind: 'candle',
      screenRemoved: true,
    });
    expect(ctrl.isVirtualVisible()).toBe(false);
    expect(oneSolidRing.visible).toBe(true);
    expect(oneDashedRing.visible).toBe(false);
    expect(lightMat.opacity).toBeGreaterThanOrEqual(0.75);
    expect(charMat.opacity).toBeGreaterThanOrEqual(0.9);

    // 2b. Point-bulb source suppresses localized aerial silhouette (point-bulb forms sharp shadows at every plane)
    ctrl.update({
      visible: true,
      occluderMode: 1,
      occluderXCm: -15,
      occluderOffsetYCm: 0,
      occluderCardSizeCm: 4,
      focalLengthCm: 10,
      lensXCm: 0,
      lensOffsetYCm: 0,
      objectDistanceCm: 25,
      collimatedParallel: false,
      sourceKind: 'point-bulb',
      screenRemoved: true,
    });
    expect(ctrl.group.visible).toBe(false);
    expect(ctrl.getActiveWorldBounds()).toBeNull();

    // 3. Real silhouette intercepted by an opaque screen placed in front of v_occ -> hidden cleanly
    ctrl.update({
      visible: true,
      occluderMode: 2,
      occluderXCm: -15,
      occluderOffsetYCm: 0,
      occluderCardSizeCm: 4,
      focalLengthCm: 10,
      lensXCm: 0,
      lensOffsetYCm: 0,
      objectDistanceCm: 25,
      collimatedParallel: false,
      screenXCm: 18, // v_occ = 30 > 18 + 0.35 -> rays intercepted by screen
      screenRemoved: false,
    });
    expect(ctrl.group.visible).toBe(false);

    // 4. Singularity at focal plane u_occ = f -> hidden cleanly
    ctrl.update({
      visible: true,
      occluderMode: 2,
      occluderXCm: -10,
      occluderOffsetYCm: 0,
      occluderCardSizeCm: 4,
      focalLengthCm: 10,
      lensXCm: 0,
      lensOffsetYCm: 0,
      objectDistanceCm: 25,
      collimatedParallel: false,
    });
    expect(ctrl.group.visible).toBe(false);
    expect(ctrl.isVirtualVisible()).toBe(false);

    ctrl.dispose();
  });

  it('keeps analyticLensAperturePass GLSL3 fragment shader free of GLSL1 gl_FragColor chunks and fake dark-glass occluders', () => {
    const pass = createAnalyticLensAperturePass('balanced');
    const mat = pass.apertureMesh.material as ShaderMaterial;
    expect(mat.glslVersion).toBe('300 es');
    expect(mat.fragmentShader).toContain('out vec4 fragColor;');
    expect(mat.fragmentShader).toContain('linearToOutputTexel(');
    // Regression guard: #include <colorspace_fragment> expands to GLSL1 gl_FragColor and breaks WebGL2 GLSL3 link
    expect(mat.fragmentShader).not.toContain('colorspace_fragment');
    expect(mat.fragmentShader).not.toContain('gl_FragColor');
    // Regression guard: unlit black occluders must never darken empty background glass without backlighting
    expect(mat.fragmentShader).not.toContain('occSilhouetteSum');
    expect(mat.fragmentShader).not.toContain('cardDarkCol');
    // Collimated parallel beam focal spot must check aperture & occluder transmittance cleanly
    expect(mat.fragmentShader).toContain('focalBeamPass');
    // Shared sourceEmitterGlsl helpers must be injected (single source of truth with screenApertureShader)
    expect(mat.fragmentShader).toContain('pvlEvalPointBulb(');
    expect(mat.fragmentShader).toContain('pvlEvalCandleFlame(');
    expect(mat.fragmentShader).toContain('pvlEvalFLedChipMask(');
    expect(mat.uniforms.uDiskRadius).toBeDefined();
    pass.dispose();
  });
});
