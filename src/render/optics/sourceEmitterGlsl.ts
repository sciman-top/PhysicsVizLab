/**
 * Single-source GLSL analytic luminous emitter primitives derived strictly from
 * `src/domain/optics/presets.ts`.
 *
 * Shared by:
 *   - `screenApertureShader.ts` (WebGL2 backward aperture integration on the optical bench screen)
 *   - `analyticLensAperturePass.ts` (WebGL2 backward pupil integration on the convex lens aperture)
 *
 * Eliminates duplicated F-LED chip coordinates, candle teardrop blackbody profiles, and 3-layer
 * point-bulb radii across GPU shaders so screen projections and through-lens views stay 1:1 aligned.
 */

import {
  F_LED_CHIP_HALF_SIDE_CM,
  POINT_BULB_AURA_RADIUS_CM,
  POINT_BULB_CORE_RADIUS_CM,
  POINT_BULB_HALO_RADIUS_CM,
} from '../../domain/optics/presets';

/**
 * Generates shared GLSL ES 3.00 emitter evaluation helpers:
 *   - `vec2 pvlEvalUniformDisk(float yRel, float zRel, float radius, float softW)` -> `(edge, radialNorm)`
 *   - `vec3 pvlEvalPointBulb(float yRel, float zRel, float tapSpacing)` -> `(coreFlux, halo, aura)`
 *   - `vec4 pvlEvalCandleFlame(float localY, float zWorld, float flameH, float maxR, float swayZ, float tapSpacing, out float centerProfile, out float mask)` -> `(srgbCol, t)`
 *   - `float pvlEvalFLedChipMask(float yObj, float zObj, float aa)` -> `chipHit` in `[0, 1]`
 */
export function buildSourceEmitterGlslSnippet(): string {
  const halfSide = F_LED_CHIP_HALF_SIDE_CM.toFixed(4);
  const bulbCoreR = POINT_BULB_CORE_RADIUS_CM.toFixed(4);
  const bulbHaloR2 = (POINT_BULB_HALO_RADIUS_CM * POINT_BULB_HALO_RADIUS_CM).toFixed(6);
  const bulbAuraR2 = (POINT_BULB_AURA_RADIUS_CM * POINT_BULB_AURA_RADIUS_CM).toFixed(6);

  return /* glsl */ `
vec2 pvlEvalUniformDisk(float yRel, float zRel, float radius, float softW) {
  float r2 = yRel * yRel + zRel * zRel;
  float R = max(0.05, radius);
  float innerR = max(0.0, R - softW);
  float edge = 1.0 - smoothstep(innerR * innerR, R * R, r2);
  float radialNorm = sqrt(r2) / R;
  return vec2(edge, radialNorm);
}

// Unified 3-layer point-bulb matching 3D object appearance (core + golden halo + warm aura at focus;
// collapses to flux-conserving uniform defocus disk when defocused)
vec3 pvlEvalPointBulb(float yRel, float zRel, float tapSpacing) {
  float r2 = yRel * yRel + zRel * zRel;
  float baseR = ${bulbCoreR};
  float effR = max(baseR, tapSpacing * 1.15);
  float innerR2 = (effR > baseR + 1e-3) ? 0.0 : 0.012;
  float core = 1.0 - smoothstep(innerR2, effR * effR, r2);
  float flux = (baseR * baseR) / (effR * effR);
  float focusFade = 1.0 - smoothstep(0.18, 0.62, tapSpacing);
  float halo = (1.0 - smoothstep(0.05, ${bulbHaloR2}, r2)) * focusFade;
  float aura = (1.0 - smoothstep(0.13, ${bulbAuraR2}, r2)) * focusFade;
  return vec3(core * flux, halo, aura);
}

// Zero-transcendental analytic blackbody teardrop candle flame aligned with 3D candle flame mesh
vec4 pvlEvalCandleFlame(
  float localY,
  float zWorld,
  float flameH,
  float maxR,
  float swayZ,
  float tiltX,
  float tapSpacing,
  float padY,
  float softW,
  out float centerProfile,
  out float mask
) {
  centerProfile = 0.0;
  mask = 0.0;
  // Inertial backward lean along X slightly foreshortens projected flame height and adds trailing aerodynamic flutter
  float tiltSq = min(1.0, tiltX * tiltX);
  float effFlameH = max(0.2, flameH * (1.0 - 0.14 * tiltSq));
  float effMaxR = maxR * (1.0 + 0.08 * tiltSq);
  float effSwayZ = swayZ + tiltX * 0.12;
  if (localY < -padY || localY > effFlameH + padY) return vec4(0.0);
  if (abs(zWorld) > effMaxR + softW + abs(effSwayZ)) return vec4(0.0);

  float t = clamp(localY / effFlameH, 0.0, 1.0);
  float zRel = zWorld - effSwayZ * t * t;
  float oneMinusT = 1.0 - t;
  float halfW = max(0.008, effMaxR * 2.72 * sqrt(t) * oneMinusT * (1.0 - 0.25 * t));
  float effW = halfW + softW;
  float az = abs(zRel);
  if (az >= effW) return vec4(0.0);

  float edgeZ = 1.0 - smoothstep(max(0.0, halfW - softW * 0.55), effW, az);
  float edgeY = smoothstep(-padY, max(0.04, padY * 0.6), localY) *
                (1.0 - smoothstep(effFlameH - max(0.06, padY * 0.8), effFlameH + padY, localY));
  mask = edgeZ * edgeY;
  if (mask <= 0.0005) return vec4(0.0);

  float uFrac = clamp(az / max(0.01, halfW), 0.0, 1.0);
  centerProfile = sqrt(max(0.0, 1.0 - uFrac * uFrac));

  float dBlue = (t - 0.065) * 9.5;
  float blueZone = max(0.0, 1.0 - dBlue * dBlue);
  blueZone = blueZone * blueZone * (0.45 + 0.55 * uFrac);
  float dVapor = (t - 0.19) * 6.0;
  float innerVapor = max(0.0, 1.0 - dVapor * dVapor);
  innerVapor = innerVapor * innerVapor * (1.0 - smoothstep(0.08, 0.68, uFrac));
  float hotCore = smoothstep(0.18, 0.46, t) * (1.0 - smoothstep(0.72, 0.98, t)) * sqrt(centerProfile);

  vec3 outerAmber = vec3(1.0, 0.44, 0.05);
  vec3 midGold = vec3(1.0, 0.82, 0.28);
  vec3 whiteHot = vec3(1.0, 0.98, 0.86);
  vec3 vaporCore = vec3(0.38, 0.16, 0.04);
  vec3 cobaltBlue = vec3(0.20, 0.60, 1.0);

  vec3 col = mix(outerAmber, midGold, smoothstep(0.10, 0.68, centerProfile) * (1.0 - 0.22 * t));
  col = mix(col, whiteHot, clamp(hotCore * 0.95, 0.0, 1.0));
  col = mix(col, vaporCore, clamp(innerVapor * 0.62, 0.0, 0.65));
  col = mix(col, cobaltBlue, clamp(blueZone * 0.88, 0.0, 0.88));
  return vec4(col, t);
}

// O(1) analytic 23-chip SMD crimson F-LED derived from presets.ts F_LED_CHIPS layout
float pvlEvalFLedChipMask(float yObj, float zObj, float aa) {
  float halfSide = ${halfSide};
  float lim = halfSide + aa;
  float chipHit = 0.0;
  if (yObj >= 0.20 - lim && yObj <= 3.35 + lim && zObj >= -1.08 - lim && zObj <= 0.90 + lim) {
    // 1. Vertical stem: 10 chips at z = 0.90, y = 0.20 + i * 0.35 (i = 0..9)
    float dzStem = abs(zObj - 0.90);
    if (dzStem < lim) {
      float iy = clamp(floor((yObj - 0.20) / 0.35 + 0.5), 0.0, 9.0);
      float dBox = max(dzStem, abs(yObj - (0.20 + iy * 0.35)));
      chipHit = max(chipHit, 1.0 - smoothstep(halfSide - aa * 0.38, lim, dBox));
    }
    // 2. Top horizontal bar: 7 chips at y = 3.35, z = 0.58 - i * 0.28 (i = 0..5) and -1.08 (i = 6)
    float dyTop = abs(yObj - 3.35);
    if (dyTop < lim && zObj <= 0.58 + lim) {
      float chipZ = (zObj < -0.95) ? -1.08 : (0.58 - clamp(floor((0.58 - zObj) / 0.28 + 0.5), 0.0, 5.0) * 0.28);
      float dBox = max(dyTop, abs(zObj - chipZ));
      chipHit = max(chipHit, 1.0 - smoothstep(halfSide - aa * 0.38, lim, dBox));
    }
    // 3. Middle horizontal bar: 6 chips at y = 1.95, z = 0.58 - i * 0.28 (i = 0..5)
    float dyMid = abs(yObj - 1.95);
    if (dyMid < lim && zObj >= -0.82 - lim && zObj <= 0.58 + lim) {
      float iz = clamp(floor((0.58 - zObj) / 0.28 + 0.5), 0.0, 5.0);
      float dBox = max(dyMid, abs(zObj - (0.58 - iz * 0.28)));
      chipHit = max(chipHit, 1.0 - smoothstep(halfSide - aa * 0.38, lim, dBox));
    }
  }
  return chipHit;
}
`;
}
