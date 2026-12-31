import { describe, expect, it } from 'vitest';
import {
  ClampToEdgeWrapping,
  LinearFilter,
  LinearMipmapLinearFilter,
  LinearSRGBColorSpace,
  RGBAFormat,
} from 'three';
import {
  DEFAULT_OCCLUDER_CARD_SIZE_CM,
  ONE_OCCLUDER_SPEC,
  SOURCE_TEXTURE_MAX_LOD,
  SOURCE_TEXTURE_RESOLUTION,
  SOURCE_TEXTURE_WORLD_WIDTH_CM,
} from '../../domain/optics/presets';
import { buildOccluderGlslSnippet, getOneCharPolygon2D } from './occluderGlsl';
import { createVolumetricBeamMaterial } from './opticsVisualPolish';
import {
  apertureExposureResponse,
  buildLinearSourceTexture,
  computeGpuSourceLod,
  createScreenApertureMaterial,
  updateCandleSourceTexture,
} from './screenApertureShader';

describe('screenApertureShader — display-calibrated exposure response (TEX-02)', () => {
  it('TEX-02a: apertureExposureResponse is strictly bounded in [0, 1), monotone, and visibly dims at both u=2f (1->0.5) and u>2f (2.42->1.21)', () => {
    expect(apertureExposureResponse(0)).toBe(0);
    const atOne = apertureExposureResponse(1);
    const atHalf = apertureExposureResponse(0.5);
    expect(atOne).toBeGreaterThan(0.65);
    expect(atOne).toBeLessThan(0.76);
    // Relative half-aperture ratio at u = 2f stays near ~0.55 so half-lens dimming reads unmistakably on screen.
    expect(atHalf / atOne).toBeGreaterThan(0.45);
    expect(atHalf / atOne).toBeLessThan(0.60);
    // Reduced real image (u = 45 cm, f = 10 cm -> v = 12.86 cm -> E = 2.42 vs half-covered 1.21) must NOT saturate to 1.0.
    const at242 = apertureExposureResponse(2.42);
    const at121 = apertureExposureResponse(1.21);
    expect(at242).toBeLessThan(1.0);
    expect(at242 - at121).toBeGreaterThan(0.12);
    expect(apertureExposureResponse(-1)).toBe(0);
    expect(apertureExposureResponse(Number.NaN)).toBe(0);
    let prev = -1;
    for (let e = 0; e <= 5; e += 0.02) {
      const v = apertureExposureResponse(e);
      expect(v).toBeGreaterThanOrEqual(prev - 1e-12);
      expect(v).toBeLessThan(1.0);
      prev = v;
    }
  });

  it('TEX-02b: the GLSL carries the bounded exposure curve and finite half-card predicate', () => {
    const mat = createScreenApertureMaterial(buildLinearSourceTexture('f-led'));
    const glsl = mat.fragmentShader;
    expect(mat.uniforms.uOccluderCardSize?.value).toBe(DEFAULT_OCCLUDER_CARD_SIZE_CM);
    expect(glsl).toContain('return 0.22 * (t / (t + 0.45)) + 0.78 * (tp / (tp + 0.42));');
    expect(glsl).toContain(
      'abs(z) <= halfW && yRel >= uOccluderOffsetY && yRel <= uOccluderOffsetY + uOccluderCardSize',
    );
    expect(glsl).toContain('float vis = apertureExposureResponse(irrad);');
    expect(glsl).toContain('float flameVis = apertureExposureResponse(max(0.0, rawLum));');
    expect(glsl).not.toContain('exp(-1.85 * irrad)');
    expect(glsl).not.toContain('exp(-2.15 * max(0.0, rawLum))');
  });
});

describe('screenApertureShader — Section 6: Linear Mipmap texture & LOD contract (TEX-01)', () => {
  it('TEX-01a: linear Mipmap texture enforces LinearSRGBColorSpace, LinearMipmapLinearFilter, ClampToEdgeWrapping and 2.0 cm OCC-05 guard margin', () => {
    const tex = buildLinearSourceTexture('f-led', -0.8, 1.6, 0);
    expect(tex.format).toBe(RGBAFormat);
    expect(tex.colorSpace).toBe(LinearSRGBColorSpace);
    expect(tex.magFilter).toBe(LinearFilter);
    expect(tex.minFilter).toBe(LinearMipmapLinearFilter);
    expect(tex.wrapS).toBe(ClampToEdgeWrapping);
    expect(tex.wrapT).toBe(ClampToEdgeWrapping);
    expect(tex.generateMipmaps).toBe(true);
    expect(tex.image.width).toBe(SOURCE_TEXTURE_RESOLUTION);
    expect(tex.image.height).toBe(SOURCE_TEXTURE_RESOLUTION);

    // Guard border check: texture covers [-12, +12] cm; outer 2.0 cm perimeter must be strictly zero
    const data = tex.image.data as Uint8Array;
    const res = SOURCE_TEXTURE_RESOLUTION;
    const borderPx = Math.floor((2.0 / SOURCE_TEXTURE_WORLD_WIDTH_CM) * res) - 1;
    for (let x = 0; x < res; x++) {
      for (const y of [0, borderPx, res - 1 - borderPx, res - 1]) {
        const idx = (y * res + x) * 4;
        expect(data[idx]).toBe(0);
        expect(data[idx + 1]).toBe(0);
        expect(data[idx + 2]).toBe(0);
      }
    }

    // Center F-LED area must carry non-zero linear emission
    let litPixels = 0;
    for (let i = 0; i < data.length; i += 4) {
      if (data[i]! > 0 || data[i + 1]! > 0 || data[i + 2]! > 0) litPixels++;
    }
    expect(litPixels).toBeGreaterThan(200);
    tex.dispose();
  });

  it('TEX-01b: LOD calculation returns 0 at exact conjugate focus (K = 0), rises monotonically with defocus, and clamps to maxLod', () => {
    // Exact real-image focus: f = 10, u = 20, v = 20 -> K = 1 + 20/20 - 20/10 = 0
    expect(computeGpuSourceLod(20, 10, 20, 4, 96)).toBe(0);

    // Moderate defocus: x_s = 30 -> K = 1 + 20/30 - 2 = -1/3
    const lodModerate = computeGpuSourceLod(20, 10, 30, 4, 96);
    expect(lodModerate).toBeGreaterThan(0);
    expect(lodModerate).toBeLessThan(SOURCE_TEXTURE_MAX_LOD);

    // Larger defocus: u = 50, x_s = 50 -> |K| = 3
    const lodStrong = computeGpuSourceLod(50, 10, 50, 4, 48);
    expect(lodStrong).toBeGreaterThan(lodModerate);
    expect(lodStrong).toBeLessThanOrEqual(SOURCE_TEXTURE_MAX_LOD);

    // Extreme defocus clamps cleanly at SOURCE_TEXTURE_MAX_LOD (6.0)
    const lodMax = computeGpuSourceLod(500, 10, 500, 12, 16);
    expect(lodMax).toBe(SOURCE_TEXTURE_MAX_LOD);
  });

  it('TEX-01c: shader material uses explicit textureLod(), ascending smoothstep edges, and strict [0, 1] UV out-of-bounds zero guard', () => {
    const tex = buildLinearSourceTexture('candle', -0.8, 1.6, 0.25);
    const mat = createScreenApertureMaterial(tex);
    expect(mat.fragmentShader).toContain('textureLod(uSourceTex, uv, uLod)');
    expect(mat.fragmentShader).toContain('uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0');
    expect(mat.fragmentShader).toContain('return vec3(0.0);');
    // Guard against inverted GLSL smoothstep(edge0 > edge1) UB
    expect(mat.fragmentShader).toContain('1.0 - smoothstep(innerR * innerR, R * R, r2)');
    expect(mat.fragmentShader).not.toContain('smoothstep(R * R, (R - 0.12)');
    // Guard against F-LED hard saturation clipping that masked Preset A 50% half-lens dimming
    expect(mat.fragmentShader).not.toContain('smoothstep(0.08, 0.72, redHit)');
    // Exposure response is the display-calibrated curve; TEX-02b pins its coefficients in both branches.
    expect(mat.fragmentShader).not.toContain('exp(-1.85 * irrad)');
    expect(mat.fragmentShader).toContain('float vis = apertureExposureResponse(irrad);');
    // Guard against pow(0.0, 2.6) UB on D3D11/ANGLE and mix() extrapolation past 1.0
    expect(mat.fragmentShader).toContain('if (t <= 1e-6) return 0.0;');
    expect(mat.fragmentShader).toContain('clamp(vis, 0.0, 1.0)');
    expect(mat.fragmentShader).toContain('clamp(flameVis, 0.0, 1.0)');
    // Guard collimated focal smooth handoff + bounded exposure compression (eliminates ±0.08 cm hard pop & flat-white clamp)
    expect(mat.fragmentShader).toContain('float focusBlend = 1.0 - smoothstep(0.06, 0.36, dfFocus);');
    expect(mat.fragmentShader).toContain('float visBeam = clamp(apertureExposureResponse(totalIrrad * 1.15), 0.0, 1.0);');
    // Guard resolution-adaptive gl_FragCoord IGN paper grain (no hardcoded 512.0 grid blockiness)
    expect(mat.fragmentShader).toContain('dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))');
    expect(mat.fragmentShader).not.toContain('floor(vUv * 512.0)');
    // Guard synchronized candle inertial tilt uniform
    expect(mat.uniforms.uCandleTilt?.value).toBe(0);
    // Guard precomputed Fibonacci disk uniform table + per-pixel blue-noise rotation (zero per-tap trig inside GPU fragment loop)
    expect(mat.fragmentShader).toContain('uniform vec2 uDiskSamples[144];');
    expect(mat.fragmentShader).toContain('vec2 samplePt = (diskRot * uDiskSamples[i]) * diskScale;');
    const samples = mat.uniforms.uDiskSamples?.value as Array<{ x: number; y: number }>;
    expect(samples).toHaveLength(144);
    expect(Number.isFinite(samples[143]!.x)).toBe(true);
    expect(Number.isFinite(samples[143]!.y)).toBe(true);
    mat.dispose();
    tex.dispose();
  });

  it('TEX-01d: computeGpuSourceLod safely returns 0 for NaN, Infinity, zero, or non-positive focal/screen distances', () => {
    expect(computeGpuSourceLod(Number.NaN, 10, 20, 4, 96)).toBe(0);
    expect(computeGpuSourceLod(20, Number.NaN, 20, 4, 96)).toBe(0);
    expect(computeGpuSourceLod(20, 10, Number.NaN, 4, 96)).toBe(0);
    expect(computeGpuSourceLod(20, 10, 20, Number.POSITIVE_INFINITY, 96)).toBe(0);
    expect(computeGpuSourceLod(20, 0, 20, 4, 96)).toBe(0);
    expect(computeGpuSourceLod(20, -10, 20, 4, 96)).toBe(0);
    expect(computeGpuSourceLod(20, 10, 0, 4, 96)).toBe(0);
    expect(computeGpuSourceLod(20, 10, -5, 4, 96)).toBe(0);
    expect(computeGpuSourceLod(20, 10, 20, 0, 96)).toBe(0);
  });

  it('TEX-01e: updateCandleSourceTexture mutates the existing backing buffer in place and matches fresh builds bit-for-bit', () => {
    const tex = buildLinearSourceTexture('candle', 0, 1.8, 0.1);
    const backingRef = tex.image.data;

    // Shift both flicker phase and flame height (simulating candle burn-down) to prove old bbox is fully cleared
    updateCandleSourceTexture(tex, 1.45, -2.4, 1.8);
    expect(tex.image.data).toBe(backingRef);

    const fresh = buildLinearSourceTexture('candle', -2.4, 1.8, 1.45);
    expect(Array.from(tex.image.data as Uint8Array)).toEqual(Array.from(fresh.image.data as Uint8Array));

    tex.dispose();
    fresh.dispose();
  });

  it('TEX-02c: screen shader and volumetric beam shader share the exact same ONE_OCCLUDER_SPEC GLSL snippet with smooth screen-plane AA', () => {
    const snippet = buildOccluderGlslSnippet();
    const poly = getOneCharPolygon2D();
    expect(poly).toHaveLength(6);
    expect(poly[0]!.z).toBeCloseTo(-ONE_OCCLUDER_SPEC.stemHalfWidthCm, 6);
    expect(poly[4]!.z).toBeCloseTo(ONE_OCCLUDER_SPEC.serifTipZCm, 6);
    expect(poly[4]!.y).toBeCloseTo(ONE_OCCLUDER_SPEC.serifTipYCm, 6);
    expect(poly[5]!.y).toBeCloseTo(ONE_OCCLUDER_SPEC.stemTopYCm, 6);

    const tex = buildLinearSourceTexture('f-led');
    const screenMat = createScreenApertureMaterial(tex);
    const beamMat = createVolumetricBeamMaterial(0xfff3d6, 0.25);

    expect(screenMat.fragmentShader).toContain(snippet);
    expect(beamMat.fragmentShader).toContain(snippet);
    // Smooth AA on screen-plane occlusion (eliminates hard 0.05 cm jump)
    expect(screenMat.fragmentShader).toContain('abs(uOccluderX - safeScreenX) <= 0.01');
    expect(screenMat.fragmentShader).toContain('screenPlaneTrans = occluderTransmittance(y_s, z_s, 0.045);');
    expect(screenMat.fragmentShader).not.toContain('abs(uOccluderX - safeScreenX) <= 0.05');

    screenMat.dispose();
    beamMat.dispose();
    tex.dispose();
  });
});
