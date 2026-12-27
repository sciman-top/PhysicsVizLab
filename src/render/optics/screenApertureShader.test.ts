import { describe, expect, it } from 'vitest';
import {
  ClampToEdgeWrapping,
  LinearFilter,
  LinearMipmapLinearFilter,
  LinearSRGBColorSpace,
  RGBAFormat,
} from 'three';
import {
  SOURCE_TEXTURE_MAX_LOD,
  SOURCE_TEXTURE_RESOLUTION,
  SOURCE_TEXTURE_WORLD_WIDTH_CM,
} from '../../domain/optics/presets';
import {
  apertureExposureResponse,
  buildLinearSourceTexture,
  computeGpuSourceLod,
  createScreenApertureMaterial,
} from './screenApertureShader';

describe('screenApertureShader — display-calibrated exposure response (TEX-02)', () => {
  it('TEX-02a: apertureExposureResponse is monotone, fixed at (0, 0) and (1, 1), and halves visibly at E = 0.5', () => {
    expect(apertureExposureResponse(0)).toBe(0);
    expect(apertureExposureResponse(1)).toBeCloseTo(1, 12);
    // 0.45·0.5 + 0.55·0.5^2.6 ≈ 0.316: after the AgX display transform this is ≈ 0.55 of the display-linear
    // luminance of E = 1 (measured), against ≈ 0.94 for the former saturating curve.
    expect(apertureExposureResponse(0.5)).toBeGreaterThan(0.3);
    expect(apertureExposureResponse(0.5)).toBeLessThan(0.33);
    expect(apertureExposureResponse(-1)).toBe(0);
    expect(apertureExposureResponse(Number.NaN)).toBe(0);
    let prev = -1;
    for (let e = 0; e <= 3; e += 0.01) {
      const v = apertureExposureResponse(e);
      expect(v).toBeGreaterThanOrEqual(prev - 1e-12);
      prev = v;
    }
  });

  it('TEX-02b: the GLSL carries the same coefficients for the F-LED and candle branches and no longer the old curve', () => {
    const glsl = createScreenApertureMaterial(buildLinearSourceTexture('f-led')).fragmentShader;
    expect(glsl).toContain('return 0.45 * t + 0.55 * pow(t, 2.6);');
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
    mat.dispose();
    tex.dispose();
  });
});
