/**
 * WebGL2 (GLSL ES 3.00) Backward Aperture Integration shader + linear Mipmap
 * source texture generator for the 16×16 cm optical bench screen.
 *
 * Strictly implements v2.3.1 Section 4.2 contracts:
 * - LinearSRGBColorSpace + LinearMipmapLinearFilter + textureLod() anti-aliasing
 * - Exact geometric form-factor weight: x_s² / (x_s² + (eta-y_s)² + (zeta-z_s)²)² * (2f)²
 *   (cosθ_lens * cosθ_screen / d² — matches the CPU reference in apertureIntegration.ts)
 * - Unified handling of F-LED (23 chips), dynamic candle flame, and wide uniform disk backlight
 * - Decoupled occlusion modes: none, half-lens card (Preset A), "1"-shaped screen (B1/B2),
 *   and collimated parallel backlight (Preset B3, M = 1 - x_s/f + focal area flux)
 */

import {
  ClampToEdgeWrapping,
  DataTexture,
  GLSL3,
  LinearFilter,
  LinearMipmapLinearFilter,
  LinearSRGBColorSpace,
  RGBAFormat,
  ShaderMaterial,
  UnsignedByteType,
  Vector2,
} from 'three';
import {
  CANDLE_FLAME_HEIGHT_CM,
  CANDLE_FLAME_MAX_RADIUS_CM,
  F_LED_CHIPS,
  SCREEN_HALF_SIZE_CM,
  SOURCE_TEXTURE_MAX_LOD,
  SOURCE_TEXTURE_RESOLUTION,
  SOURCE_TEXTURE_WORLD_WIDTH_CM,
} from '../../domain/optics/presets';

export type GpuOccluderMode = 0 | 1 | 2; // 0 = none, 1 = half-lens-top, 2 = one-shape

const VERTEX_SHADER = /* glsl */ `
out vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

const FRAGMENT_SHADER = /* glsl */ `
precision highp float;

in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uSourceTex;
uniform float uFocalLength;
uniform float uObjectDistance;
uniform float uScreenX;
uniform float uScreenOffsetY;
uniform float uLensRadius;
uniform float uLensOffsetY;
uniform int uSourceKind;        // 0 = f-led, 1 = candle, 2 = uniform-disk
uniform float uSourceRadius;
uniform float uSourceOffsetY;
uniform int uCollimated;        // 1 = Preset B3 external parallel beam
uniform int uOccluderMode;      // 0 = none, 1 = half-lens-top, 2 = one-shape
uniform float uOccluderX;
uniform float uOccluderOffsetY; // Mode 1: cut-edge Y relative to lens center; Mode 2: "1"-screen vertical offset Y
uniform int uSamples;
uniform float uLod;
uniform int uIsFrosted;
uniform int uIsBlackScreen;
uniform vec2 uScreenHalfSize;
uniform float uTexWorldWidth;

const float GOLDEN_ANGLE = 2.399963229728653;
const float PI = 3.14159265359;

bool isOccluded(float y, float z) {
  if (uOccluderMode == 0) return false;
  if (uOccluderMode == 1) {
    return (y - uLensOffsetY) >= uOccluderOffsetY;
  }
  // Mode 2: classroom black rectangular "1"-shaped perforated screen (matches ONE_OCCLUDER_SPEC 1:1)
  float yLocal = y - uOccluderOffsetY;
  // Outside the 2.65 cm circular window (within the 8.4 x 9.2 cm black plate) is opaque
  if (abs(z) <= 4.2 && abs(yLocal) <= 4.6) {
    if (z * z + yLocal * yLocal > 2.65 * 2.65) return true;
  }
  // Vertical stem of "1" cleanly anchored to bottom of circular window up to flat top y = 2.02
  if (abs(z) <= 0.23 && yLocal >= -2.7 && yLocal <= 2.02) {
    return true;
  }
  // Top-left diagonal serif hook of "1" from (z = +0.23, y = 2.02) down to tip (z = +0.98, y = 1.12)
  if (z >= 0.23 && z <= 0.98) {
    float t = (z - 0.23) / 0.75;
    float yUpper = 2.02 - t * 0.90;
    float yLower = yUpper - 0.34;
    if (yLocal >= yLower && yLocal <= yUpper) return true;
  }
  return false;
}

// Monotone, non-saturating exposure response calibrated against the renderer's AgX display transform
// (measured 2026-12-27 on the real pipeline; TS twin: apertureExposureResponse). The former 1 - exp(-1.85·E)
// curve already sat at the in-focus irradiance (E ≈ 1.0–1.4), so covering half the lens still showed 97% of the
// display luminance; this curve maps E 1 -> 0.5 to ≈ 0.55 of the display-linear luminance and stays monotone.
float apertureExposureResponse(float e) {
  float t = max(0.0, e);
  return 0.45 * t + 0.55 * pow(t, 2.6);
}

vec3 sampleSource(float yObj, float zObj) {
  if (uSourceKind == 2) {
    // Analytic uniform disk backlight (zero texture border clipping; strictly ascending smoothstep edges)
    float r2 = yObj * yObj + zObj * zObj;
    float R = max(0.05, uSourceRadius);
    float innerR = max(0.0, R - 0.12);
    float edge = 1.0 - smoothstep(innerR * innerR, R * R, r2);
    return vec3(0.96, 0.98, 1.0) * edge;
  }
  // Map world (zObj, yObj) in [-W/2, +W/2] -> UV [0, 1]
  vec2 uv = vec2(zObj, yObj) / uTexWorldWidth + 0.5;
  if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) {
    return vec3(0.0);
  }
  return textureLod(uSourceTex, uv, uLod).rgb;
}

void main() {
  // Screen local coordinates (cm): z along horizontal u, y along vertical v
  float z_s = (vUv.x - 0.5) * 2.0 * uScreenHalfSize.x;
  float y_s = uScreenOffsetY + (vUv.y - 0.5) * 2.0 * uScreenHalfSize.y;
  float safeF = max(0.1, uFocalLength);
  float safeScreenX = max(0.1, uScreenX);

  // Preset B3: External collimated parallel backlight analytic fast path
  if (uCollimated == 1) {
    float M = 1.0 - safeScreenX / safeF;
    if (abs(safeScreenX - safeF) <= 0.08) {
      // Pure-geometric focal point flux weighted by open aperture fraction (honoring occluder X position)
      int openCount = 0;
      int nF = clamp(uSamples, 64, 144);
      bool occBehindScreen = (uOccluderMode != 0 && uOccluderX > safeF + 0.001);
      float occScale = (uOccluderMode != 0 && uOccluderX > 0.001 && !occBehindScreen)
        ? max(0.0, 1.0 - uOccluderX / safeF)
        : 1.0;
      for (int i = 0; i < 144; i++) {
        if (i >= nF) break;
        float fi = float(i);
        float r = sqrt((fi + 0.5) / float(nF)) * uLensRadius;
        float ang = fi * GOLDEN_ANGLE;
        float etaLocal = r * cos(ang);
        float zeta = r * sin(ang);
        if (occBehindScreen || !isOccluded(uLensOffsetY + occScale * etaLocal, occScale * zeta)) {
          openCount++;
        }
      }
      float openFrac = float(openCount) / float(nF);
      float dFocus = length(vec2(y_s - uLensOffsetY, z_s));
      float spot = exp(-dFocus * dFocus / 0.045) * openFrac * 4.5;
      vec3 bg = (uIsFrosted == 1) ? vec3(0.18, 0.23, 0.30) : vec3(0.20, 0.23, 0.28);
      vec3 col = bg + vec3(0.96, 0.99, 1.0) * spot;
      float alpha = (uIsFrosted == 1) ? clamp(0.46 + spot * 0.48, 0.46, 0.96) : 1.0;
      fragColor = vec4(col, alpha);
      return;
    }

    float etaLocal = (y_s - uLensOffsetY) / M;
    float zeta = z_s / M;
    if (etaLocal * etaLocal + zeta * zeta > uLensRadius * uLensRadius) {
      vec3 darkBg = (uIsFrosted == 1) ? vec3(0.18, 0.23, 0.30) : (uIsBlackScreen == 1 ? vec3(0.012, 0.016, 0.024) : vec3(0.20, 0.23, 0.28));
      fragColor = vec4(darkBg, (uIsFrosted == 1) ? 0.46 : 1.0);
      return;
    }
    float eta = uLensOffsetY + etaLocal;
    bool blocked = false;
    if (uOccluderMode != 0) {
      if (uOccluderX <= 0.001) {
        blocked = isOccluded(eta, zeta);
      } else if (uOccluderX < safeScreenX + 0.001) {
        float mOcc = 1.0 - uOccluderX / safeF;
        blocked = isOccluded(uLensOffsetY + mOcc * etaLocal, mOcc * zeta);
      }
    }
    float inten = blocked ? 0.0 : clamp(0.85 / max(0.18, M * M), 0.0, 2.2);
    vec3 darkBg = (uIsFrosted == 1) ? vec3(0.18, 0.23, 0.30) : (uIsBlackScreen == 1 ? vec3(0.012, 0.016, 0.024) : vec3(0.20, 0.23, 0.28));
    vec3 outCol = darkBg + vec3(0.88, 0.94, 1.0) * inten;
    float alpha = (uIsFrosted == 1) ? clamp(0.46 + inten * 0.48, 0.46, 0.96) : 1.0;
    fragColor = vec4(outCol, alpha);
    return;
  }

  // Special case: occluder directly on screen plane (x_o == x_s) -> 1:1 blocking
  if (uOccluderMode != 0 && abs(uOccluderX - safeScreenX) <= 0.05) {
    if (isOccluded(y_s, z_s)) {
      vec3 shadowCol = (uIsFrosted == 1) ? vec3(0.16, 0.21, 0.27) : (uIsBlackScreen == 1 ? vec3(0.010, 0.013, 0.020) : vec3(0.18, 0.21, 0.26));
      fragColor = vec4(shadowCol, (uIsFrosted == 1) ? 0.46 : 1.0);
      return;
    }
  }

  vec3 accum = vec3(0.0);
  float refX2 = (2.0 * safeF) * (2.0 * safeF);
  int clampedSamples = clamp(uSamples, 1, 144);
  float invN = 1.0 / float(clampedSamples);

  for (int i = 0; i < 144; i++) {
    if (i >= clampedSamples) break;
    float fi = float(i);
    float r = sqrt((fi + 0.5) * invN) * uLensRadius;
    float ang = fi * GOLDEN_ANGLE;
    float eta = uLensOffsetY + r * cos(ang);
    float zeta = r * sin(ang);

    // 1. Right-side occluder (0 < x_o < x_s)
    if (uOccluderMode != 0 && uOccluderX > 0.01 && uOccluderX < safeScreenX - 0.01) {
      float tR = uOccluderX / safeScreenX;
      float yOcc = eta + tR * (y_s - eta);
      float zOcc = zeta + tR * (z_s - zeta);
      if (isOccluded(yOcc, zOcc)) continue;
    }

    // 2. Lens-plane occluder (x_o == 0)
    if (uOccluderMode != 0 && abs(uOccluderX) <= 0.01) {
      if (isOccluded(eta, zeta)) continue;
    }

    // 3. Singularity-free backward thin-lens refraction
    float mLeftY = (y_s - eta) / safeScreenX + (eta - uLensOffsetY) / safeF;
    float mLeftZ = (z_s - zeta) / safeScreenX + zeta / safeF;

    // 4. Left-side occluder (-u <= x_o < 0)
    if (uOccluderMode != 0 && uOccluderX < -0.01 && uOccluderX >= -uObjectDistance - 0.01) {
      float yOcc = eta + mLeftY * uOccluderX;
      float zOcc = zeta + mLeftZ * uOccluderX;
      if (isOccluded(yOcc, zOcc)) continue;
    }

    // 5. Evaluate source plane at x = -u
    float yObj = (eta - mLeftY * uObjectDistance) - uSourceOffsetY;
    float zObj = zeta - mLeftZ * uObjectDistance;
    vec3 src = sampleSource(yObj, zObj);

    if (src.r + src.g + src.b > 0.0001) {
      float dy = eta - y_s;
      float dz = zeta - z_s;
      float d2 = max(1e-4, safeScreenX * safeScreenX + dy * dy + dz * dz);
      float w = (safeScreenX * safeScreenX / (d2 * d2)) * refX2;
      accum += src * w;
    }
  }

  vec3 finalColor = accum * invN;
  float rawLum = max(finalColor.r, max(finalColor.g, finalColor.b));

  // Real-world optical darkroom physics vs classroom high-contrast black backdrop:
  // A white matte screen has high neutral albedo (~0.9); a black matte demonstration screen lowers
  // unlit background luminance dramatically so crimson F-LED and candle images pop from the back row.
  vec3 baseWhite = (uSourceKind == 2) ? vec3(0.18, 0.21, 0.26) : vec3(0.32, 0.35, 0.40);
  vec3 baseBlack = vec3(0.012, 0.016, 0.024);
  vec3 baseFrosted = (uSourceKind == 2) ? vec3(0.16, 0.23, 0.30) : vec3(0.24, 0.32, 0.40);
  vec3 screenBase = (uIsFrosted == 1) ? baseFrosted : (uIsBlackScreen == 1 ? baseBlack : baseWhite);

  vec3 composed;
  float frostedLum = rawLum;
  if (uSourceKind == 0) {
    // Monotonic non-saturating exposure response for crimson SMD F-LED, calibrated against the AgX display
    // transform (apertureExposureResponse): keeps the ~50% half-lens dimming and the inverse-square magnification
    // dimming visible instead of saturating at the in-focus irradiance.
    float irrad = max(0.0, finalColor.r);
    float vis = apertureExposureResponse(irrad);
    vec3 pureLedColor = vec3(0.96, 0.022, 0.018);
    vec3 hotCore = vec3(0.16, 0.014, 0.010) * smoothstep(0.85, 2.0, irrad);
    composed = mix(screenBase, pureLedColor, vis) + hotCore;
    frostedLum = vis;
  } else if (uSourceKind == 1) {
    // Monotonic non-saturating warm flame tone-mapping matching 3D candle colors
    float flameVis = apertureExposureResponse(max(0.0, rawLum));
    vec3 flameNorm = finalColor / max(0.0005, rawLum);
    vec3 hotCore = vec3(0.18, 0.14, 0.08) * smoothstep(0.80, 1.9, rawLum);
    composed = mix(screenBase, flameNorm * vec3(1.05, 0.92, 0.72), flameVis) + hotCore;
    frostedLum = flameVis;
  } else {
    // Wide uniform white backlight: crisp bright white illumination vs clear dark shadow
    vec3 lit = finalColor * 1.05;
    composed = screenBase + lit * vec3(0.86, 0.90, 0.95);
    frostedLum = max(lit.r, max(lit.g, lit.b));
  }
  composed = clamp(composed, 0.0, 1.0);
  float outAlpha = (uIsFrosted == 1) ? clamp(0.46 + frostedLum * 0.50, 0.46, 0.96) : 1.0;
  fragColor = vec4(composed, outAlpha);
}
`;

/**
 * Generates a linear 256×256 RGBA Mipmap texture for F-LED (23 chips) or candle flame.
 * Covers [-12, +12] cm in both Y and Z so wide objects never clip.
 */
export function buildLinearSourceTexture(
  kind: 'f-led' | 'candle',
  flameBottomYCm = 0,
  flameHeightCm = CANDLE_FLAME_HEIGHT_CM,
  flickerPhase = 0,
): DataTexture {
  const res = SOURCE_TEXTURE_RESOLUTION;
  const data = new Uint8Array(res * res * 4);
  const halfW = SOURCE_TEXTURE_WORLD_WIDTH_CM * 0.5;
  const swayZ = kind === 'candle' ? Math.sin(flickerPhase) * 0.06 : 0;

  for (let row = 0; row < res; row++) {
    const yCm = ((row + 0.5) / res - 0.5) * 2 * halfW;
    for (let col = 0; col < res; col++) {
      const zCm = ((col + 0.5) / res - 0.5) * 2 * halfW;
      let r = 0;
      let g = 0;
      let b = 0;

      if (kind === 'f-led') {
        for (let c = 0; c < F_LED_CHIPS.length; c++) {
          const chip = F_LED_CHIPS[c]!;
          const dy = Math.abs(yCm - chip.y);
          const dz = Math.abs(zCm - chip.z);
          // Flat square SMD LED die (Chebyshev box distance) matching the coplanar 3D SMD package 1:1
          const halfSide = chip.radiusCm * 0.92;
          const dBox = Math.max(dy, dz);
          if (dBox < halfSide * 1.22) {
            const core = dBox <= halfSide * 0.8 ? 1.0 : Math.max(0, 1 - (dBox - halfSide * 0.8) / (halfSide * 0.42));
            r += 1.0 * core;
            g += 0.02 * core;
            b += 0.01 * core;
          }
        }
      } else {
        const localY = yCm - flameBottomYCm;
        if (localY >= -0.08 && localY <= flameHeightCm + 0.15) {
          const t = Math.max(0, Math.min(1, localY / Math.max(0.1, flameHeightCm)));
          const centerZ = swayZ * t * t;
          const halfWidth = CANDLE_FLAME_MAX_RADIUS_CM * Math.sin(Math.PI * Math.pow(t, 0.7)) + 0.04;
          const dz = Math.abs(zCm - centerZ);
          if (dz < halfWidth * 1.5) {
            const radial = Math.exp(-Math.pow(dz / Math.max(0.05, halfWidth), 2) * 1.6);
            const vertical = Math.sin(Math.PI * Math.pow(t, 0.55));
            const core = radial * vertical;
            // Warm inner white-gold core + orange outer halo + subtle blue wick base
            const blueBase = Math.exp(-Math.pow(t / 0.18, 2)) * radial * 0.55;
            r = Math.min(1, core * 1.25 + blueBase * 0.25);
            g = Math.min(1, core * (0.58 + 0.38 * (1 - t)) + blueBase * 0.45);
            b = Math.min(1, core * 0.22 + blueBase * 1.0);
          }
        }
      }

      const idx = (row * res + col) * 4;
      data[idx] = Math.min(255, Math.round(Math.min(1, r) * 255));
      data[idx + 1] = Math.min(255, Math.round(Math.min(1, g) * 255));
      data[idx + 2] = Math.min(255, Math.round(Math.min(1, b) * 255));
      data[idx + 3] = 255;
    }
  }

  const tex = new DataTexture(data, res, res, RGBAFormat, UnsignedByteType);
  tex.colorSpace = LinearSRGBColorSpace;
  tex.magFilter = LinearFilter;
  tex.minFilter = LinearMipmapLinearFilter;
  tex.wrapS = ClampToEdgeWrapping;
  tex.wrapT = ClampToEdgeWrapping;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

export function createScreenApertureMaterial(sourceTex: DataTexture): ShaderMaterial {
  return new ShaderMaterial({
    glslVersion: GLSL3,
    vertexShader: VERTEX_SHADER,
    fragmentShader: FRAGMENT_SHADER,
    depthTest: false,
    depthWrite: false,
    uniforms: {
      uSourceTex: { value: sourceTex },
      uFocalLength: { value: 10 },
      uObjectDistance: { value: 25 },
      uScreenX: { value: 16.5 },
      uScreenOffsetY: { value: 0 },
      uLensRadius: { value: 4 },
      uLensOffsetY: { value: 0 },
      uSourceKind: { value: 0 },
      uSourceRadius: { value: 6 },
      uSourceOffsetY: { value: 0 },
      uCollimated: { value: 0 },
      uOccluderMode: { value: 0 },
      uOccluderX: { value: -15 },
      uOccluderOffsetY: { value: 0 },
      uSamples: { value: 96 },
      uLod: { value: 0 },
      uIsFrosted: { value: 0 },
      uIsBlackScreen: { value: 1 },
      uScreenHalfSize: { value: new Vector2(SCREEN_HALF_SIZE_CM, SCREEN_HALF_SIZE_CM) },
      uTexWorldWidth: { value: SOURCE_TEXTURE_WORLD_WIDTH_CM },
    },
  });
}

/**
 * TS twin of the GLSL `apertureExposureResponse`: display-calibrated exposure curve irradiance -> mix factor.
 * The spatial-image overlay uses it so that it dims with exactly the response of the screen texture under it.
 */
export function apertureExposureResponse(irradiance: number): number {
  const t = Number.isFinite(irradiance) ? Math.max(0, irradiance) : 0;
  return 0.45 * t + 0.55 * Math.pow(t, 2.6);
}

export function computeGpuSourceLod(
  uCm: number,
  fCm: number,
  screenXCm: number,
  lensRadiusCm: number,
  sampleCount: number,
): number {
  const K = 1 + uCm / screenXCm - uCm / fCm;
  if (Math.abs(K) < 1e-5) return 0;
  const deltaD = Math.abs(K) * lensRadiusCm * Math.sqrt(Math.PI / Math.max(1, sampleCount));
  const texels = (deltaD * SOURCE_TEXTURE_RESOLUTION) / SOURCE_TEXTURE_WORLD_WIDTH_CM;
  if (texels <= 1) return 0;
  return Math.min(SOURCE_TEXTURE_MAX_LOD, Math.max(0, Math.log2(texels)));
}
