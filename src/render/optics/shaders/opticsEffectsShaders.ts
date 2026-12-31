/**
 * Dedicated GLSL3 shader source modules for optical laboratory visual effects:
 *   - Volumetric blackbody candle flame (`FLAME_VERTEX_SHADER` / `FLAME_FRAGMENT_SHADER`)
 *   - Center-hot luminous optical ray beams (`RAY_BEAM_VERTEX` / `RAY_BEAM_FRAGMENT`)
 *   - Single-pass volumetric Tyndall light-beam cone (`VOLUMETRIC_BEAM_VERTEX` / `VOLUMETRIC_BEAM_FRAGMENT`)
 *
 * Kept separate from Three.js scene/geometry assembly in `opticsVisualPolish.ts` so every
 * shader is cleanly covered by `shaderStaticContract.test.ts` (pure GLSL3, no smoothstep UB).
 */

import { buildOccluderGlslSnippet, SPATIAL_APERTURE_OCCLUSION_GLSL } from '../occluderGlsl';

export const FLAME_VERTEX_SHADER = /* glsl */ `
#include <clipping_planes_pars_vertex>

uniform float uTime;
uniform float uHeight;
uniform float uSwayAmp;
uniform float uLeanX;

out vec2 vUv;
out vec3 vNormalView;
out vec3 vViewDirView;
out float vNormY;
out float vPvlWorldY;
out float vPvlWorldZ;

void main() {
  vUv = uv;
  float h = clamp(position.y / max(0.001, uHeight), 0.0, 1.0);
  vNormY = h;

  // Traveling buoyancy convection wave: base anchored at wick (h^2), tip sways smoothly with lag
  float phase1 = uTime * 3.1 - h * 2.4;
  float phase2 = uTime * 7.3 - h * 4.1;
  float phase3 = uTime * 12.7 - h * 5.8;
  float swayZ = (sin(phase1) * 0.58 + sin(phase2) * 0.28 + sin(phase3) * 0.14) * uSwayAmp * h * h;
  float swayX = (cos(phase1 * 0.85 + 0.7) * 0.45 + sin(phase2 * 0.9) * 0.22) * uSwayAmp * 0.55 * h * h;
  float stretchY = 1.0 + (sin(uTime * 4.6) * 0.025 + sin(uTime * 9.8) * 0.014) * uSwayAmp * 8.0;

  vec3 pos = position;
  pos.y *= stretchY;
  pos.z += swayZ;
  pos.x += swayX + uLeanX * h * h;

  // Use Three.js inverse-transpose normalMatrix in view space so non-uniform spatial flattening
  // (e.g. inverted real image flattened onto an opaque screen) never skews normals or creates a central crease.
  vec4 pvlWorldPos = modelMatrix * vec4(pos, 1.0);
  vPvlWorldY = pvlWorldPos.y;
  vPvlWorldZ = pvlWorldPos.z;
  vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);
  // Inverse-transpose correction for aerodynamic drag shear dx/dy = 2 * uLeanX * h / uHeight
  float shearSlope = (2.0 * uLeanX * h) / max(0.001, uHeight);
  vec3 shearedNormal = normalize(vec3(normal.x, normal.y - normal.x * shearSlope, normal.z));
  vNormalView = normalize(normalMatrix * shearedNormal);
  vViewDirView = normalize(-mvPosition.xyz);
  #include <clipping_planes_vertex>
  gl_Position = projectionMatrix * mvPosition;
}
`;

export const FLAME_FRAGMENT_SHADER = /* glsl */ `
precision highp float;

#include <clipping_planes_pars_fragment>

uniform float uTime;
uniform float uOpacity;
uniform float uIsHalo;
${SPATIAL_APERTURE_OCCLUSION_GLSL}

in vec2 vUv;
in vec3 vNormalView;
in vec3 vViewDirView;
in float vNormY;
in float vPvlWorldY;
in float vPvlWorldZ;
out vec4 fragColor;

void main() {
  #include <clipping_planes_fragment>
  float occVis = pvlSpatialApertureVisibility(vPvlWorldY, vPvlWorldZ);
  if (occVis <= 0.001) discard;
  float ndotv = abs(dot(normalize(vNormalView), normalize(vViewDirView)));
  float h = clamp(vNormY, 0.0, 1.0);

  // Subtle high-frequency turbulence modulation in upper flame mantle
  float shimmer = 0.5 + 0.5 * sin(h * 11.0 - uTime * 11.5 + vUv.x * 6.28318);

  if (uIsHalo > 0.5) {
    // Soft outer thermal aura enveloping the candle flame
    float radial = pow(max(clamp(ndotv, 0.0, 1.0), 1e-5), 2.4);
    float vertical = smoothstep(0.02, 0.28, h) * (1.0 - smoothstep(0.50, 1.0, h));
    vec3 auraCol = mix(vec3(1.0, 0.34, 0.03), vec3(1.0, 0.72, 0.20), radial);
    float alpha = radial * vertical * (0.36 + 0.07 * shimmer) * uOpacity * occVis;
    fragColor = vec4(auraCol, clamp(alpha, 0.0, 0.48));
    return;
  }

  // Physically ordered blackbody candle combustion zones:
  // 1. Thin cobalt-blue base collar ONLY along the outer lower rim (never muddying the center)
  float rimFactor = 1.0 - smoothstep(0.12, 0.85, ndotv);
  float dBlue = (h - 0.065) / 0.075;
  float blueZone = exp(-(dBlue * dBlue)) * (0.45 + 0.55 * rimFactor);
  // 2. Dark translucent inner vapor cone just above the wick (shows semi-hollow flame heart)
  float dVapor = (h - 0.19) / 0.13;
  float innerVapor = exp(-(dVapor * dVapor)) * smoothstep(0.32, 0.92, ndotv);
  // 3. Incandescent yellow-white luminous soot mantle (middle & upper body)
  float hotCore = smoothstep(0.20, 0.48, h) * (1.0 - smoothstep(0.70, 0.98, h)) * pow(max(ndotv, 1e-5), 0.75);
  // 4. Warm amber-orange outer mantle & feathery flame tip
  vec3 outerAmber = vec3(1.0, 0.42, 0.04);
  vec3 midGold = vec3(1.0, 0.80, 0.24);
  vec3 whiteHot = vec3(1.0, 0.97, 0.82);
  vec3 vaporCore = vec3(0.42, 0.16, 0.03);
  vec3 cobaltBlue = vec3(0.18, 0.58, 1.0);

  vec3 col = mix(outerAmber, midGold, smoothstep(0.12, 0.65, ndotv) * (1.0 - 0.25 * h));
  col = mix(col, whiteHot, clamp(hotCore * 0.92, 0.0, 1.0));
  col = mix(col, vaporCore, clamp(innerVapor * 0.72, 0.0, 0.75));
  col = mix(col, cobaltBlue, clamp(blueZone * 0.90, 0.0, 0.90));
  // Subtle glowing red-orange ember at the wick tip (h ~ 0.03..0.09)
  float dEmber = (h - 0.045) / 0.038;
  float wickEmber = exp(-(dEmber * dEmber)) * smoothstep(0.55, 0.96, ndotv);
  col = mix(col, vec3(1.0, 0.28, 0.04), clamp(wickEmber * 0.55, 0.0, 0.55));
  col += vec3(0.12, 0.06, 0.01) * shimmer * smoothstep(0.40, 0.95, h);

  // Soft atmospheric edge & tip feathering so the flame never looks like a solid plastic droplet
  float edgeFeather = pow(max(smoothstep(0.02, 0.64, ndotv), 1e-5), 1.15);
  float baseFade = smoothstep(0.0, 0.05, h);
  float tipFade = 1.0 - smoothstep(0.74, 1.0, h);
  float hollowAlpha = 1.0 - innerVapor * 0.42;
  float alpha = clamp(edgeFeather * baseFade * (0.22 + 0.78 * tipFade) * hollowAlpha * uOpacity * occVis, 0.0, 0.95);

  fragColor = vec4(col, alpha);
}
`;

export const RAY_BEAM_VERTEX = /* glsl */ `
out vec3 vNormalWorld;
out vec3 vViewDirWorld;

void main() {
  #ifdef USE_INSTANCING
    mat4 instWorld = modelMatrix * instanceMatrix;
    vec4 worldPos = instWorld * vec4(position, 1.0);
    vNormalWorld = normalize(mat3(instWorld) * normal);
  #else
    vec4 worldPos = modelMatrix * vec4(position, 1.0);
    vNormalWorld = normalize(mat3(modelMatrix) * normal);
  #endif
  vViewDirWorld = normalize(cameraPosition - worldPos.xyz);
  gl_Position = projectionMatrix * viewMatrix * worldPos;
}
`;

export const RAY_BEAM_FRAGMENT = /* glsl */ `
precision highp float;

uniform vec3 uColor;
uniform float uOpacity;
uniform float uCoreBoost;

in vec3 vNormalWorld;
in vec3 vViewDirWorld;
out vec4 fragColor;

void main() {
  float ndotv = clamp(abs(dot(normalize(vNormalWorld), normalize(vViewDirWorld))), 0.0, 1.0);
  // Cinema-darkroom incandescent optical core fading smoothly into vivid saturated outer halo
  float core = pow(max(ndotv, 1e-5), 2.15) * uCoreBoost;
  float halo = smoothstep(0.05, 0.44, ndotv);
  vec3 col = mix(uColor, vec3(1.0, 0.99, 0.95), clamp(core, 0.0, 0.76));
  col += uColor * (0.14 * pow(max(ndotv, 1e-5), 0.9));
  float alpha = halo * uOpacity;
  fragColor = vec4(col, alpha);
}
`;

export const VOLUMETRIC_BEAM_VERTEX = /* glsl */ `
out vec3 vLocalPos;
out vec3 vNormalWorld;
out vec3 vViewDirWorld;
out vec3 vWorldPos;

void main() {
  vLocalPos = position;
  vec4 worldPos = modelMatrix * vec4(position, 1.0);
  vWorldPos = worldPos.xyz;
  vNormalWorld = normalize(mat3(modelMatrix) * normal);
  vViewDirWorld = normalize(cameraPosition - worldPos.xyz);
  gl_Position = projectionMatrix * viewMatrix * worldPos;
}
`;

export const VOLUMETRIC_BEAM_FRAGMENT = /* glsl */ `
precision highp float;

uniform vec3 uColor;
uniform float uOpacity;
uniform float uFresnelPow;
uniform float uBenchTopClipY;
uniform float uFrontOnly;

// Unified optical & 3D occlusion uniforms (lens-local coordinates)
uniform int uBeamKind;          // 0 = collimated, 1 = point, 2 = extended-disk
uniform float uFocalLength;
uniform float uObjectDistance;
uniform float uSourceY;
uniform float uSourceRadius;
uniform float uLensRadius;
uniform float uLensOffsetY;
uniform int uOccluderMode;      // 0 = none, 1 = half-card, 2 = one-shape
uniform float uOccluderX;       // effective optical plane X (0 when attached half-card)
uniform float uOccluderVisualX; // visual front-face X (<= 0 for attached half-card)
uniform float uOccluderOffsetY;
uniform float uOccluderCardSize;

in vec3 vLocalPos;
in vec3 vNormalWorld;
in vec3 vViewDirWorld;
in vec3 vWorldPos;

out vec4 fragColor;

${buildOccluderGlslSnippet()}

float computeBeamOcclusionTrans(vec3 p) {
  if (uOccluderMode == 0) return 1.0;

  bool isAttachedCard = (uOccluderMode == 1 && abs(uOccluderX) <= 0.05);
  float occStartX = isAttachedCard ? uOccluderVisualX : uOccluderX;
  if (p.x <= occStartX + 0.01) return 1.0;

  float safeF = max(0.1, uFocalLength);
  float safeU = max(0.1, uObjectDistance);
  if (uBeamKind != 0 && uOccluderX < -safeU - 0.01) return 1.0;
  const float AA = 0.06;

  // 0. Collimated parallel beam
  if (uBeamKind == 0) {
    if (p.x <= 0.01) {
      return occluderTransmittance(p.y, p.z, AA);
    }
    float M = 1.0 - p.x / safeF;
    if (abs(M) < 0.002) {
      if (uOccluderX > 0.01 && abs(uOccluderX - safeF) < 0.05) {
        return occluderTransmittance(uLensOffsetY, 0.0, AA);
      }
      return 1.0;
    }
    float etaLocal = (p.y - uLensOffsetY) / M;
    float zeta = p.z / M;
    if (uOccluderX <= 0.01) {
      return occluderTransmittance(uLensOffsetY + etaLocal, zeta, AA);
    }
    if (uOccluderX < p.x - 0.01) {
      float mOcc = 1.0 - uOccluderX / safeF;
      return occluderTransmittance(uLensOffsetY + mOcc * etaLocal, mOcc * zeta, AA);
    }
    return 1.0;
  }

  // 1. Point / candle / F-LED beam from (-u, uSourceY, 0)
  if (uBeamKind == 1) {
    if (p.x <= 0.01) {
      float tOcc = (occStartX + safeU) / max(0.05, p.x + safeU);
      float yOcc = uSourceY + tOcc * (p.y - uSourceY);
      float zOcc = tOcc * p.z;
      return occluderTransmittance(yOcc, zOcc, AA);
    }
    float A = 1.0 + p.x * (1.0 / safeU - 1.0 / safeF);
    float B = p.x * (-uSourceY / safeU + uLensOffsetY / safeF);
    if (abs(A) < 0.002) {
      if (uOccluderX > 0.01 && uOccluderX < p.x + 0.05) {
        return occluderTransmittance(B, 0.0, AA);
      }
      return 1.0;
    }
    float eta = (p.y - B) / A;
    float zeta = p.z / A;
    if (uOccluderX <= 0.01) {
      float tOcc = clamp((uOccluderX + safeU) / safeU, 0.0, 1.0);
      return occluderTransmittance(uSourceY + tOcc * (eta - uSourceY), tOcc * zeta, AA);
    }
    if (uOccluderX < p.x - 0.01) {
      float Aocc = 1.0 + uOccluderX * (1.0 / safeU - 1.0 / safeF);
      float Bocc = uOccluderX * (-uSourceY / safeU + uLensOffsetY / safeF);
      return occluderTransmittance(Aocc * eta + Bocc, Aocc * zeta, AA);
    }
    return 1.0;
  }

  // 2. Extended uniform backlight disk: pure analytical C-infinity smooth disk-vs-card occlusion
  if (uOccluderMode == 1) {
    float halfW = 0.5 * uOccluderCardSize;
    float hy = 0.5 * uOccluderCardSize;
    float cardCenterY = uLensOffsetY + uOccluderOffsetY + hy;
    if (p.x <= 0.01) {
      float tOcc = clamp((occStartX + safeU) / max(0.05, p.x + safeU), 0.0, 1.0);
      float yc = uSourceY + tOcc * (p.y - uSourceY);
      float zc = tOcc * p.z;
      float rProj = max(0.12, (1.0 - tOcc) * uSourceRadius);
      vec2 dBox = abs(vec2(zc, yc - cardCenterY)) - vec2(halfW, hy);
      float sdCard = length(max(dBox, 0.0)) + min(max(dBox.x, dBox.y), 0.0);
      return smoothstep(-rProj, rProj, sdCard);
    }
    if (uOccluderX > 0.01 && uOccluderX < p.x - 0.01) {
      float tR = uOccluderX / p.x;
      float yc = uLensOffsetY + tR * (p.y - uLensOffsetY);
      float zc = tR * p.z;
      float rProj = max(0.18, (1.0 - tR) * uLensRadius);
      vec2 dBox = abs(vec2(zc, yc - cardCenterY)) - vec2(halfW, hy);
      float sdCard = length(max(dBox, 0.0)) + min(max(dBox.x, dBox.y), 0.0);
      return smoothstep(-rProj, rProj, sdCard);
    }
    float xOccOpt = uOccluderX;
    float kOcc = 1.0 + xOccOpt * (1.0 / safeF - 1.0 / max(0.05, p.x));
    float yc = uLensOffsetY + xOccOpt * (p.y - uLensOffsetY) / max(0.05, p.x);
    float zc = xOccOpt * p.z / max(0.05, p.x);
    float fracU = clamp(abs(xOccOpt) / safeU, 0.0, 1.0);
    float maxFieldR = fracU * uSourceRadius + (1.0 - fracU) * uLensRadius;
    float rEff = max(0.22, min(abs(kOcc) * uLensRadius, maxFieldR));
    vec2 dBox = abs(vec2(zc, yc - cardCenterY)) - vec2(halfW, hy);
    float sdCard = length(max(dBox, 0.0)) + min(max(dBox.x, dBox.y), 0.0);
    return smoothstep(-rEff, rEff, sdCard);
  }

  return 1.0;
}

// Lightweight hashless 3D interference dust field (~65% cheaper ALU than 2x 8-tap lattice noise on iGPUs)
float tyndallDustField(vec3 p) {
  float w1 = sin(p.x * 0.58 + cos(p.y * 0.74 + p.z * 0.61));
  float w2 = cos(p.y * 1.18 - sin(p.z * 0.96 - p.x * 0.83));
  float w3 = sin(p.z * 1.65 + p.x * 1.12 - p.y * 0.88);
  return 0.5 + 0.5 * (w1 * 0.48 + w2 * 0.34 + w3 * 0.18);
}

void main() {
  if (vWorldPos.y < uBenchTopClipY) discard;
  vec3 viewDir = normalize(vViewDirWorld);
  vec3 norm = normalize(vNormalWorld);
  float rawDot = dot(norm, viewDir);
  if (uFrontOnly > 0.5 && rawDot <= 0.0) discard;
  float occTrans = computeBeamOcclusionTrans(vLocalPos);
  if (occTrans <= 0.002) discard;
  float ndotv = clamp(abs(rawDot), 0.0, 1.0);
  float soft = pow(max(ndotv, 1e-5), uFresnelPow);
  // Subtle single-pass darkroom Tyndall air-dust micro-scattering (zero extra pass)
  float dust = tyndallDustField(vWorldPos);
  float airMod = 0.88 + 0.24 * dust;
  vec3 col = mix(uColor, vec3(1.0, 0.98, 0.92), soft * 0.28);
  fragColor = vec4(col, soft * uOpacity * occTrans * airMod);
}
`;
