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
  DEFAULT_LENS_RADIUS_CM,
  DEFAULT_OCCLUDER_CARD_SIZE_CM,
  F_LED_CHIP_HALF_SIDE_CM,
  F_LED_CHIPS,
  SCREEN_HALF_SIZE_CM,
  SOURCE_TEXTURE_MAX_LOD,
  SOURCE_TEXTURE_RESOLUTION,
  SOURCE_TEXTURE_WORLD_WIDTH_CM,
} from '../../domain/optics/presets';
import { buildOccluderGlslSnippet } from './occluderGlsl';
import { buildSourceEmitterGlslSnippet } from './sourceEmitterGlsl';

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
uniform int uSourceKind;        // 0 = f-led, 1 = candle, 2 = uniform-disk, 3 = point-bulb
uniform float uSourceRadius;
uniform float uSourceOffsetY;
uniform float uCandleSwayZ;
uniform float uCandleTilt;
uniform float uCandleBottomY;
uniform int uCollimated;        // 1 = Preset B3 external parallel beam
uniform int uOccluderMode;      // 0 = none, 1 = half-lens-top, 2 = one-shape
uniform float uOccluderX;
uniform float uOccluderOffsetY; // Mode 1: cut-edge Y relative to lens center; Mode 2: "1"-screen vertical offset Y
uniform float uOccluderCardSize;// Mode 1: adjustable square card side length (cm)
uniform int uSamples;
uniform vec2 uDiskSamples[144];
uniform float uLod;
uniform int uIsFrosted;
uniform int uIsBlackScreen;
uniform vec2 uScreenHalfSize;
uniform float uTexWorldWidth;

const float PI = 3.14159265359;
${buildOccluderGlslSnippet()}
${buildSourceEmitterGlslSnippet()}

// Strictly bounded [0, 1) monotone exposure response calibrated against the renderer's AgX display transform
// (TS twin: apertureExposureResponse). Keeps ~50% half-lens dimming clearly visible BOTH at u = 2f (E = 1 -> 0.5)
// AND at reduced real images u > 2f (e.g. u = 45 cm, E = 2.42 -> 1.21) without clamping saturation or mix() overshoot.
float apertureExposureResponse(float e) {
  float t = max(0.0, e);
  if (t <= 1e-6) return 0.0;
  float tp = pow(t, 2.2);
  return 0.22 * (t / (t + 0.45)) + 0.78 * (tp / (tp + 0.42));
}

vec3 sampleSource(float yObj, float zObj, float tapSpacing) {
  if (uSourceKind == 2) {
    // Analytic uniform disk backlight with tap-spacing-aware anti-aliased edge (shared pvlEvalUniformDisk)
    float softW = max(0.12, tapSpacing * 0.85);
    vec2 disk = pvlEvalUniformDisk(yObj, zObj, uSourceRadius, softW);
    return vec3(0.96, 0.98, 1.0) * disk.x;
  }
  if (uSourceKind == 3) {
    // Analytic point-bulb matching 3D object & through-lens appearance (shared pvlEvalPointBulb)
    vec3 bulb = pvlEvalPointBulb(yObj, zObj, tapSpacing);
    vec3 coreRgb = vec3(1.0, 0.985, 0.92) * bulb.x * 2.4;
    vec3 haloRgb = vec3(1.0, 0.82, 0.40) * (bulb.y * 0.52) + vec3(0.98, 0.75, 0.14) * (bulb.z * 0.20);
    return coreRgb + haloRgb;
  }
  if (uSourceKind == 1) {
    // Analytic blackbody teardrop candle flame (shared pvlEvalCandleFlame)
    float flameH = ${CANDLE_FLAME_HEIGHT_CM.toFixed(2)};
    float maxR = ${CANDLE_FLAME_MAX_RADIUS_CM.toFixed(3)};
    float padY = max(0.06, tapSpacing * 0.85);
    float softW = max(0.045, tapSpacing * 0.85);
    float centerProfile;
    float mask;
    vec4 flame = pvlEvalCandleFlame(
      yObj - uCandleBottomY,
      zObj,
      flameH,
      maxR,
      uCandleSwayZ,
      uCandleTilt,
      tapSpacing,
      padY,
      softW,
      centerProfile,
      mask
    );
    if (mask <= 0.0005) return vec3(0.0);
    float t = flame.w;
    float radiance = (0.72 + 0.95 * centerProfile) * (0.38 + 0.62 * (1.0 - smoothstep(0.76, 1.0, t)));
    return flame.rgb * radiance * mask;
  }
  // Map world (zObj, yObj) in [-W/2, +W/2] -> UV [0, 1]
  vec2 uv = vec2(zObj, yObj) / uTexWorldWidth + 0.5;
  if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) {
    return vec3(0.0);
  }
  vec3 texCol = textureLod(uSourceTex, uv, uLod).rgb;
  if (uSourceKind == 0 && uLod < 1.2) {
    float aa = max(0.016, tapSpacing * 0.55);
    float chipHit = pvlEvalFLedChipMask(yObj, zObj, aa);
    vec3 analyticLed = vec3(1.0, 0.01, 0.006) * chipHit;
    float lodBlend = smoothstep(0.55, 1.2, uLod);
    return mix(analyticLed, texCol, lodBlend);
  }
  return texCol;
}

void main() {
  // Screen local coordinates (cm): z along horizontal u, y along vertical v
  float z_s = (vUv.x - 0.5) * 2.0 * uScreenHalfSize.x;
  float y_s = uScreenOffsetY + (vUv.y - 0.5) * 2.0 * uScreenHalfSize.y;
  float safeF = max(0.1, uFocalLength);
  float safeScreenX = max(0.1, uScreenX);

  // Preset B3: External collimated parallel backlight analytic path with smooth focal handoff & soft HDR tone-mapping
  if (uCollimated == 1) {
    float M = 1.0 - safeScreenX / safeF;
    float dfFocus = abs(safeScreenX - safeF);
    vec3 darkBg = (uIsFrosted == 1)
      ? vec3(0.14, 0.17, 0.21)
      : (uIsBlackScreen == 1 ? vec3(0.010, 0.013, 0.020) : vec3(0.62, 0.65, 0.69));

    // Continuous smoothstep handoff near focal plane (eliminates ±0.08 cm hard pop when sliding screen across F)
    float focusBlend = 1.0 - smoothstep(0.06, 0.36, dfFocus);
    float spotIrrad = 0.0;
    if (focusBlend > 0.001 || abs(M) < 1e-3) {
      int openCount = 0;
      int nF = clamp(uSamples, 64, 144);
      float diskScaleF = uLensRadius * inversesqrt(float(nF));
      bool occBehindScreen = (uOccluderMode != 0 && uOccluderX > safeScreenX + 0.001);
      float occScale = (uOccluderMode != 0 && uOccluderX > 0.001 && !occBehindScreen)
        ? max(0.0, 1.0 - uOccluderX / safeF)
        : 1.0;
      for (int i = 0; i < 144; i++) {
        if (i >= nF) break;
        vec2 samplePt = uDiskSamples[i] * diskScaleF;
        if (occBehindScreen || !isOccluded(uLensOffsetY + occScale * samplePt.x, occScale * samplePt.y)) {
          openCount++;
        }
      }
      float openFrac = float(openCount) / float(nF);
      float dFocus = length(vec2(y_s - uLensOffsetY, z_s));
      float sigma2 = 0.042 + dfFocus * dfFocus * 0.65;
      spotIrrad = (exp(-dFocus * dFocus / sigma2) * 3.8 + exp(-dFocus * dFocus / (sigma2 * 6.5)) * 0.32) * openFrac;
    }

    float diskIrrad = 0.0;
    if (focusBlend < 0.999 && abs(M) >= 1e-3) {
      float etaLocal = (y_s - uLensOffsetY) / M;
      float zeta = z_s / M;
      float rDisk2 = etaLocal * etaLocal + zeta * zeta;
      float aaDisk = max(0.04, 0.08 / max(0.05, abs(M)));
      float rInner = max(0.0, uLensRadius - aaDisk);
      float insideDisk = 1.0 - smoothstep(rInner * rInner, (uLensRadius + aaDisk) * (uLensRadius + aaDisk), rDisk2);
      if (insideDisk > 0.001) {
        float eta = uLensOffsetY + etaLocal;
        float trans = 1.0;
        if (uOccluderMode != 0) {
          float aa = 0.045;
          if (uOccluderX <= 0.001) {
            trans = occluderTransmittance(eta, zeta, aa);
          } else if (uOccluderX < safeScreenX + 0.001) {
            float mOcc = 1.0 - uOccluderX / safeF;
            trans = occluderTransmittance(uLensOffsetY + mOcc * etaLocal, mOcc * zeta, aa);
          }
        }
        diskIrrad = insideDisk * trans * clamp(0.85 / max(0.14, M * M), 0.0, 2.8);
      }
    }

    float totalIrrad = mix(diskIrrad, spotIrrad, abs(M) < 1e-3 ? 1.0 : focusBlend);
    float visBeam = clamp(apertureExposureResponse(totalIrrad * 1.15), 0.0, 1.0);
    vec3 beamTint = mix(vec3(0.86, 0.93, 1.0), vec3(1.0, 0.995, 0.98), smoothstep(0.55, 1.8, totalIrrad));
    vec3 outCol = mix(darkBg, beamTint, visBeam) + vec3(0.10, 0.11, 0.12) * smoothstep(1.2, 3.4, totalIrrad);
    float alpha = (uIsFrosted == 1) ? clamp(0.40 + visBeam * 0.58, 0.40, 0.98) : 1.0;
    fragColor = vec4(clamp(outCol, 0.0, 1.0), alpha);
    return;
  }

  // Special case: occluder directly on screen plane (x_o == x_s) -> smooth anti-aliased 1:1 blocking (no 0.05 cm hard jump)
  float screenPlaneTrans = 1.0;
  if (uOccluderMode != 0 && abs(uOccluderX - safeScreenX) <= 0.01) {
    screenPlaneTrans = occluderTransmittance(y_s, z_s, 0.045);
    if (screenPlaneTrans <= 0.001) {
      vec3 shadowWhite = (uSourceKind == 2) ? vec3(0.28, 0.31, 0.35) : vec3(0.62, 0.65, 0.69);
      vec3 shadowFrosted = (uSourceKind == 2) ? vec3(0.12, 0.15, 0.19) : vec3(0.14, 0.17, 0.21);
      vec3 shadowCol = (uIsFrosted == 1) ? shadowFrosted : (uIsBlackScreen == 1 ? vec3(0.010, 0.013, 0.020) : shadowWhite);
      fragColor = vec4(shadowCol, (uIsFrosted == 1) ? 0.40 : 1.0);
      return;
    }
  }

  vec3 accum = vec3(0.0);
  float refX2 = (2.0 * safeF) * (2.0 * safeF);
  int clampedSamples = clamp(uSamples, 1, 144);
  float invN = 1.0 / float(clampedSamples);
  float diskScale = uLensRadius * sqrt(invN);

  // Per-pixel Interleaved Gradient Noise (IGN) blue-noise rotation + equal-area radial jitter:
  // eliminates both angular spiral banding AND concentric radial Moire rings on defocused spots.
  float ign = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  float ignR = fract(52.9829189 * fract(dot(gl_FragCoord.xy + vec2(17.0, 31.0), vec2(0.06711056, 0.00583715))));
  float rotAng = ign * 6.28318530718;
  float rc = cos(rotAng);
  float rs = sin(rotAng);
  mat2 diskRot = mat2(rc, -rs, rs, rc);
  float safeU = max(0.1, uObjectDistance);
  float projK = abs(1.0 + safeU / safeScreenX - safeU / safeF);
  float tapSpacing = projK * uLensRadius * sqrt(PI * invN);

  for (int i = 0; i < 144; i++) {
    if (i >= clampedSamples) break;
    float fi = float(i);
    float rJitter = min(1.35, sqrt((fi + ignR) / (fi + 0.5)));
    vec2 samplePt = (diskRot * uDiskSamples[i]) * diskScale;
    samplePt *= rJitter;
    float eta = uLensOffsetY + samplePt.x;
    float zeta = samplePt.y;

    float trans = screenPlaneTrans;

    // 1. Right-side occluder (0 < x_o < x_s)
    if (uOccluderMode != 0 && uOccluderX > 0.01 && uOccluderX < safeScreenX - 0.01) {
      float tR = uOccluderX / safeScreenX;
      float yOcc = eta + tR * (y_s - eta);
      float zOcc = zeta + tR * (z_s - zeta);
      trans = occluderTransmittance(yOcc, zOcc, 0.045);
      if (trans <= 0.001) continue;
    }

    // 2. Lens-plane occluder (x_o == 0)
    if (uOccluderMode != 0 && abs(uOccluderX) <= 0.01) {
      trans = occluderTransmittance(eta, zeta, 0.045);
      if (trans <= 0.001) continue;
    }

    // 3. Singularity-free backward thin-lens refraction
    float mLeftY = (y_s - eta) / safeScreenX + (eta - uLensOffsetY) / safeF;
    float mLeftZ = (z_s - zeta) / safeScreenX + zeta / safeF;

    // 4. Left-side occluder (-u <= x_o < 0)
    if (uOccluderMode != 0 && uOccluderX < -0.01 && uOccluderX >= -uObjectDistance - 0.01) {
      float yOcc = eta + mLeftY * uOccluderX;
      float zOcc = zeta + mLeftZ * uOccluderX;
      trans = occluderTransmittance(yOcc, zOcc, 0.045);
      if (trans <= 0.001) continue;
    }

    // 5. Evaluate source plane at x = -u
    float yObj = (eta - mLeftY * uObjectDistance) - uSourceOffsetY;
    float zObj = zeta - mLeftZ * uObjectDistance;
    vec3 src = sampleSource(yObj, zObj, tapSpacing);

    if (src.r + src.g + src.b > 0.0001) {
      float dy = eta - y_s;
      float dz = zeta - z_s;
      float d2 = max(1e-4, safeScreenX * safeScreenX + dy * dy + dz * dz);
      float w = (safeScreenX * safeScreenX / (d2 * d2)) * refX2 * trans;
      accum += src * w;
    }
  }

  float areaScale = (uLensRadius / ${DEFAULT_LENS_RADIUS_CM.toFixed(1)}) * (uLensRadius / ${DEFAULT_LENS_RADIUS_CM.toFixed(1)});
  vec3 finalColor = accum * invN * areaScale;
  float rawLum = max(finalColor.r, max(finalColor.g, finalColor.b));

  // Real-world optical darkroom physics vs classroom high-contrast black backdrop:
  // A white matte screen has high neutral albedo (~0.9); a black matte demonstration screen lowers
  // unlit background luminance dramatically so crimson F-LED and candle images pop from the back row.
  vec3 baseWhite = (uSourceKind == 2) ? vec3(0.28, 0.31, 0.35) : vec3(0.62, 0.65, 0.69);
  vec3 baseBlack = vec3(0.010, 0.013, 0.020);
  vec3 baseFrosted = (uSourceKind == 2) ? vec3(0.12, 0.15, 0.19) : vec3(0.14, 0.17, 0.21);
  vec3 screenBase = (uIsFrosted == 1) ? baseFrosted : (uIsBlackScreen == 1 ? baseBlack : baseWhite);

  vec3 composed;
  float frostedLum = rawLum;
  if (uSourceKind == 0) {
    // Bounded monotone exposure response for crimson SMD F-LED: preserves ~50% half-lens dimming across both
    // u = 2f and reduced real images (u > 2f, E > 1) without saturation clipping or white-screen color shift.
    float irrad = max(0.0, finalColor.r);
    float vis = apertureExposureResponse(irrad);
    float visMix = clamp(vis, 0.0, 1.0);
    vec3 pureLedColor = vec3(1.0, 0.012, 0.008);
    vec3 hotCore = vec3(0.14, 0.008, 0.006) * smoothstep(0.85, 2.4, irrad);
    if (uIsBlackScreen == 0 || uIsFrosted == 1) {
      // On white matte and translucent frosted screens, attenuate green/blue faster than red so the projected
      // F-LED stays vivid crimson instead of washing out to desaturated pink while keeping exposure monotone.
      float rem = max(0.0, 1.0 - visMix);
      float gbAtten = rem <= 1e-6 ? 0.0 : pow(rem, 2.2);
      composed = vec3(
        mix(screenBase.r, pureLedColor.r, visMix),
        screenBase.g * gbAtten + pureLedColor.g * visMix,
        screenBase.b * gbAtten + pureLedColor.b * visMix
      ) + hotCore;
    } else {
      composed = mix(screenBase, pureLedColor, visMix) + hotCore;
    }
    frostedLum = visMix;
  } else if (uSourceKind == 1) {
    // Bounded monotone warm flame tone-mapping matching 3D candle colors
    float flameVis = apertureExposureResponse(max(0.0, rawLum));
    float flameMix = clamp(flameVis, 0.0, 1.0);
    vec3 flameNorm = finalColor / max(0.0005, rawLum);
    // Preserve cobalt-blue wick combustion core while gently warming the incandescent yellow-orange mantle
    float blueCoreKeep = smoothstep(0.05, 0.35, flameNorm.b - flameNorm.r * 0.65);
    vec3 flameTint = mix(vec3(1.12, 0.96, 0.76), vec3(1.0, 1.0, 1.0), blueCoreKeep);
    vec3 flameColor = flameNorm * flameTint;
    vec3 hotCore = vec3(0.16, 0.12, 0.07) * smoothstep(0.80, 2.4, rawLum);
    composed = (uIsBlackScreen == 0 && uIsFrosted == 0)
      ? screenBase * (1.0 - 0.30 * flameMix) + flameColor * flameMix + hotCore
      : mix(screenBase, flameColor, flameMix) + hotCore;
    frostedLum = flameMix;
  } else if (uSourceKind == 3) {
    // Point-bulb warm filament projection: preserves warm-white core -> golden halo gradient at focus, uniform disk when defocused
    float bulbVis = apertureExposureResponse(max(0.0, rawLum));
    float bulbMix = clamp(bulbVis, 0.0, 1.0);
    vec3 bulbNorm = finalColor / max(0.0005, rawLum);
    vec3 bulbCol = mix(vec3(1.0, 0.94, 0.74), bulbNorm * vec3(1.03, 1.0, 0.95), 0.86);
    vec3 hotCore = vec3(0.20, 0.17, 0.10) * smoothstep(0.75, 2.2, rawLum);
    composed = mix(screenBase, bulbCol, bulbMix) + hotCore;
    frostedLum = bulbMix;
  } else {
    // Wide uniform white backlight: crisp bright white illumination vs clear dark shadow
    vec3 lit = finalColor * 1.05;
    composed = screenBase + lit * vec3(0.86, 0.90, 0.95);
    frostedLum = max(lit.r, max(lit.g, lit.b));
  }
  // Resolution-adaptive physical paper / frosted-glass micro-grain (uses gl_FragCoord.xy so every RT tier stays razor-fine)
  // plus gentle forward-scatter glow on frosted glass; unlit black screen stays pure noise-free dark.
  vec2 centeredUv = vUv - vec2(0.5);
  float edgeVignette = (uSourceKind == 2) ? 1.0 : (1.0 - dot(centeredUv, centeredUv) * 0.05);
  float grain = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5;
  float litMask = (uIsBlackScreen == 1 && uIsFrosted == 0) ? smoothstep(0.02, 0.12, max(composed.r, max(composed.g, composed.b))) : 1.0;
  float grainAmp = ((uIsFrosted == 1) ? 0.016 : 0.009) * litMask;
  if (uIsFrosted == 1) {
    // Subtle translucent frosted-glass subsurface bloom sheen
    composed += composed * (0.08 * smoothstep(0.15, 0.85, frostedLum));
  }
  composed = clamp(composed * edgeVignette + grain * grainAmp, 0.0, 1.0);
  float outAlpha = (uIsFrosted == 1) ? clamp(0.38 + frostedLum * 0.60, 0.38, 0.98) : 1.0;
  fragColor = vec4(composed, outAlpha);
}
`;

interface CandleDirtyBounds {
  rowMin: number;
  rowMax: number;
  colMin: number;
  colMax: number;
}

function paintCandleFlameIntoBuffer(
  data: Uint8Array,
  res: number,
  halfW: number,
  flameBottomYCm: number,
  flameHeightCm: number,
  flickerPhase: number,
): CandleDirtyBounds {
  const safeBottomY = Number.isFinite(flameBottomYCm) ? flameBottomYCm : 0;
  const safeHeight = Number.isFinite(flameHeightCm) ? Math.max(0.1, flameHeightCm) : CANDLE_FLAME_HEIGHT_CM;
  const safePhase = Number.isFinite(flickerPhase) ? flickerPhase : 0;
  const swayZ = Math.sin(safePhase) * 0.06;
  const worldSpan = 2 * halfW;

  const rowMin = Math.max(0, Math.floor(((safeBottomY - 0.12) / worldSpan + 0.5) * res) - 1);
  const rowMax = Math.min(res - 1, Math.ceil(((safeBottomY + safeHeight + 0.2) / worldSpan + 0.5) * res) + 1);
  const maxAbsZ = Math.abs(swayZ) + (CANDLE_FLAME_MAX_RADIUS_CM + 0.04) * 1.5 + 0.06;
  const colMin = Math.max(0, Math.floor((-maxAbsZ / worldSpan + 0.5) * res) - 1);
  const colMax = Math.min(res - 1, Math.ceil((maxAbsZ / worldSpan + 0.5) * res) + 1);

  for (let row = rowMin; row <= rowMax; row++) {
    const yCm = ((row + 0.5) / res - 0.5) * worldSpan;
    const localY = yCm - safeBottomY;
    if (localY < -0.08 || localY > safeHeight + 0.15) continue;
    const t = Math.max(0, Math.min(1, localY / safeHeight));
    const centerZ = swayZ * t * t;
    const halfWidth = CANDLE_FLAME_MAX_RADIUS_CM * Math.sin(Math.PI * Math.pow(t, 0.7)) + 0.04;
    const maxDz = halfWidth * 1.5;
    const invHalfW = 1 / Math.max(0.05, halfWidth);
    const vertical = Math.sin(Math.PI * Math.pow(t, 0.55));
    const blueT = Math.exp(-Math.pow(t / 0.18, 2)) * 0.55;
    const gFactor = 0.58 + 0.38 * (1 - t);

    for (let col = colMin; col <= colMax; col++) {
      const zCm = ((col + 0.5) / res - 0.5) * worldSpan;
      const dz = Math.abs(zCm - centerZ);
      if (dz >= maxDz) continue;
      const u = dz * invHalfW;
      const radial = Math.exp(-u * u * 1.6);
      const core = radial * vertical;
      const blueBase = blueT * radial;
      const r = Math.min(1, core * 1.25 + blueBase * 0.25);
      const g = Math.min(1, core * gFactor + blueBase * 0.45);
      const b = Math.min(1, core * 0.22 + blueBase * 1.0);
      const idx = (row * res + col) * 4;
      data[idx] = Math.min(255, Math.round(r * 255));
      data[idx + 1] = Math.min(255, Math.round(g * 255));
      data[idx + 2] = Math.min(255, Math.round(b * 255));
      data[idx + 3] = 255;
    }
  }
  return { rowMin, rowMax, colMin, colMax };
}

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
  let candleBounds: CandleDirtyBounds | null = null;

  if (kind === 'f-led') {
    for (let row = 0; row < res; row++) {
      const yCm = ((row + 0.5) / res - 0.5) * 2 * halfW;
      for (let col = 0; col < res; col++) {
        const zCm = ((col + 0.5) / res - 0.5) * 2 * halfW;
        let r = 0;
        let g = 0;
        let b = 0;
        for (let c = 0; c < F_LED_CHIPS.length; c++) {
          const chip = F_LED_CHIPS[c]!;
          const dy = Math.abs(yCm - chip.y);
          const dz = Math.abs(zCm - chip.z);
          // Flat square SMD LED die matching the 3D F-LED physical stroke width from presets.ts 1:1
          const halfSide = F_LED_CHIP_HALF_SIDE_CM;
          const dBox = Math.max(dy, dz);
          if (dBox < halfSide * 1.08) {
            const core = dBox <= halfSide * 0.90 ? 1.0 : Math.max(0, 1 - (dBox - halfSide * 0.90) / (halfSide * 0.18));
            r += 1.0 * core;
            g += 0.01 * core;
            b += 0.006 * core;
          }
        }
        const idx = (row * res + col) * 4;
        data[idx] = Math.min(255, Math.round(Math.min(1, r) * 255));
        data[idx + 1] = Math.min(255, Math.round(Math.min(1, g) * 255));
        data[idx + 2] = Math.min(255, Math.round(Math.min(1, b) * 255));
        data[idx + 3] = 255;
      }
    }
  } else {
    for (let i = 3; i < data.length; i += 4) {
      data[i] = 255;
    }
    candleBounds = paintCandleFlameIntoBuffer(data, res, halfW, flameBottomYCm, flameHeightCm, flickerPhase);
  }

  const tex = new DataTexture(data, res, res, RGBAFormat, UnsignedByteType);
  tex.colorSpace = LinearSRGBColorSpace;
  tex.magFilter = LinearFilter;
  tex.minFilter = LinearMipmapLinearFilter;
  tex.wrapS = ClampToEdgeWrapping;
  tex.wrapT = ClampToEdgeWrapping;
  tex.generateMipmaps = true;
  if (candleBounds) {
    tex.userData.__candleDirtyBounds = candleBounds;
  }
  tex.needsUpdate = true;
  return tex;
}

/**
 * Updates an existing candle DataTexture in place (zero typed-array allocation, zero GPU texture
 * recreation): clears only the previous flame bounding box, repaints the new flame, and flags
 * `tex.needsUpdate = true`.
 */
export function updateCandleSourceTexture(
  tex: DataTexture,
  flickerPhase: number,
  flameBottomYCm = 0,
  flameHeightCm = CANDLE_FLAME_HEIGHT_CM,
): void {
  const img = tex.image as { data?: Uint8Array; width?: number } | undefined;
  const data = img?.data;
  const res = img?.width ?? SOURCE_TEXTURE_RESOLUTION;
  if (!data || data.length < res * res * 4) return;

  const prev = tex.userData.__candleDirtyBounds as CandleDirtyBounds | undefined;
  if (prev) {
    const r0 = Math.max(0, prev.rowMin);
    const r1 = Math.min(res - 1, prev.rowMax);
    const c0 = Math.max(0, prev.colMin);
    const c1 = Math.min(res - 1, prev.colMax);
    for (let row = r0; row <= r1; row++) {
      let idx = (row * res + c0) * 4;
      for (let col = c0; col <= c1; col++) {
        data[idx] = 0;
        data[idx + 1] = 0;
        data[idx + 2] = 0;
        data[idx + 3] = 255;
        idx += 4;
      }
    }
  } else {
    for (let idx = 0; idx < data.length; idx += 4) {
      data[idx] = 0;
      data[idx + 1] = 0;
      data[idx + 2] = 0;
      data[idx + 3] = 255;
    }
  }

  const halfW = SOURCE_TEXTURE_WORLD_WIDTH_CM * 0.5;
  tex.userData.__candleDirtyBounds = paintCandleFlameIntoBuffer(
    data,
    res,
    halfW,
    flameBottomYCm,
    flameHeightCm,
    flickerPhase,
  );
  tex.needsUpdate = true;
}

const MAX_APERTURE_SAMPLES = 144;
const GOLDEN_ANGLE_RAD = 2.399963229728653;

/**
 * Precomputed unnormalized Fibonacci spiral disk offsets:
 *   sample[i] = sqrt(i + 0.5) * (cos(i * GOLDEN_ANGLE), sin(i * GOLDEN_ANGLE))
 * Scaling by `uLensRadius * sqrt(1 / N)` outside the fragment loop eliminates 100% of
 * per-tap sqrt/cos/sin evaluations inside the 48-144 sample GPU loop while remaining
 * bit-for-bit algebraically equivalent for every sample count N <= 144.
 */
const PRECOMPUTED_FIBONACCI_DISK: Vector2[] = Array.from(
  { length: MAX_APERTURE_SAMPLES },
  (_, i) => {
    const r = Math.sqrt(i + 0.5);
    const ang = i * GOLDEN_ANGLE_RAD;
    return new Vector2(r * Math.cos(ang), r * Math.sin(ang));
  },
);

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
      uCandleSwayZ: { value: 0 },
      uCandleTilt: { value: 0 },
      uCandleBottomY: { value: 0 },
      uCollimated: { value: 0 },
      uOccluderMode: { value: 0 },
      uOccluderX: { value: -15 },
      uOccluderOffsetY: { value: 0 },
      uOccluderCardSize: { value: DEFAULT_OCCLUDER_CARD_SIZE_CM },
      uSamples: { value: 96 },
      uDiskSamples: { value: PRECOMPUTED_FIBONACCI_DISK },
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
  if (t <= 1e-6) return 0;
  const tp = Math.pow(t, 2.2);
  return 0.22 * (t / (t + 0.45)) + 0.78 * (tp / (tp + 0.42));
}

export function computeGpuSourceLod(
  uCm: number,
  fCm: number,
  screenXCm: number,
  lensRadiusCm: number,
  sampleCount: number,
): number {
  if (
    !Number.isFinite(uCm) ||
    !Number.isFinite(fCm) ||
    !Number.isFinite(screenXCm) ||
    !Number.isFinite(lensRadiusCm) ||
    !Number.isFinite(sampleCount) ||
    screenXCm <= 1e-4 ||
    fCm <= 1e-4 ||
    lensRadiusCm <= 0
  ) {
    return 0;
  }
  const K = 1 + uCm / screenXCm - uCm / fCm;
  if (!Number.isFinite(K) || Math.abs(K) < 1e-5) return 0;
  const deltaD = Math.abs(K) * lensRadiusCm * Math.sqrt(Math.PI / Math.max(1, sampleCount));
  const texels = (deltaD * SOURCE_TEXTURE_RESOLUTION) / SOURCE_TEXTURE_WORLD_WIDTH_CM;
  if (!Number.isFinite(texels) || texels <= 1) return 0;
  return Math.min(SOURCE_TEXTURE_MAX_LOD, Math.max(0, Math.log2(texels)));
}
