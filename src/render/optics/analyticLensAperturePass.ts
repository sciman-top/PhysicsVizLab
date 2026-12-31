/**
 * Unified First-Principles Backward Pupil-Integrated Thin-Lens Aperture Pass (`AnalyticLensAperturePass`).
 *
 * Replaces multi-pass conjugate raster cameras for Mode A (optical bench) and Mode C (eye-viewing-lens)
 * with a SINGLE-PASS WebGL2 GLSL ES 3.00 fragment shader directly on the circular lens aperture disk:
 *   - Uses `solveEyeAccommodationForLensView()` (`src/domain/optics/pupilRayTrace.ts`) as single source of truth.
 *   - Reuses `buildOccluderGlslSnippet()` (`occluderGlsl.ts`) and exact analytic source models aligned 1:1
 *     with `screenApertureShader.ts` (23-chip SMD F-LED, blackbody teardrop candle flame, 0.32 cm point bulb,
 *     uniform softbox backlight, and collimated parallel beam).
 *   - Traces 16–36 Fibonacci pupil taps with IGN blue-noise jitter per fragment:
 *       * Zero `WebGLRenderTarget` allocations and zero extra 3D scene re-renders.
 *       * Zero `FrontSide` backface-culling blackout at the real-image blind plane (`D == v`) — floods brightly.
 *       * Exact independent per-depth defocus for multi-depth scenes (e.g. backlight + 1-shape screen).
 *       * Exact collimated parallel-beam focal spot / Maxwellian full-lens glare at F.
 *       * Supports optional corrective second lens (Mode C glasses) for live dual-lens refraction.
 */

import {
  CircleGeometry,
  DoubleSide,
  GLSL3,
  Mesh,
  ShaderMaterial,
  Vector2,
  Vector3,
  Vector4,
  type PerspectiveCamera,
  type Texture,
  type WebGLRenderer,
} from 'three';
import { EYE_DEFAULT_PUPIL_RADIUS_CM } from '../../domain/optics/humanEyeEngine';
import {
  CANDLE_FLAME_HEIGHT_CM,
  CANDLE_FLAME_MAX_RADIUS_CM,
  DEFAULT_LENS_RADIUS_CM,
  DEFAULT_OCCLUDER_CARD_SIZE_CM,
  type SourceKind,
} from '../../domain/optics/presets';
import {
  COLLIMATED_HALF_ANGLE_RAD,
  PUPIL_GLASSES_RADIUS_CM,
  solveEyeAccommodationForLensView,
  type LensViewAccommodationSolution,
} from '../../domain/optics/pupilRayTrace';
import type { QualityTier } from '../qualityGovernor';
import { buildOccluderGlslSnippet } from './occluderGlsl';
import { buildSourceEmitterGlslSnippet } from './sourceEmitterGlsl';

const MAX_PUPIL_SAMPLES = 36;
const GOLDEN_ANGLE_RAD = 2.399963229728653;

const TIER_PUPIL_SAMPLES: Record<QualityTier, number> = {
  safe: 16,
  balanced: 24,
  high: 36,
};

const PRECOMPUTED_PUPIL_DISK: Vector2[] = Array.from({ length: MAX_PUPIL_SAMPLES }, (_, i) => {
  const r = Math.sqrt(i + 0.5);
  const ang = i * GOLDEN_ANGLE_RAD;
  return new Vector2(r * Math.cos(ang), r * Math.sin(ang));
});

const SOURCE_KIND_INDEX: Record<SourceKind, number> = {
  'f-led': 0,
  candle: 1,
  'uniform-disk': 2,
  'point-bulb': 3,
};

const VERTEX_SHADER = /* glsl */ `
out vec2 vDisk;
out vec3 vNormalView;
out vec3 vViewPos;

void main() {
  vDisk = position.xy;
  vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
  vViewPos = -mvPos.xyz;
  vNormalView = normalize(normalMatrix * normal);
  gl_Position = projectionMatrix * mvPos;
}
`;

const FRAGMENT_SHADER = /* glsl */ `
precision highp float;

in vec2 vDisk;
in vec3 vNormalView;
in vec3 vViewPos;

out vec4 fragColor;

uniform sampler2D uBackdropTex;
uniform float uHasBackdrop;
uniform vec4 uViewport;
uniform vec3 uLocalCam;          // Observer camera in optical-local frame (cx > 0, cy, cz)
uniform float uLensRadius;
uniform float uDiskRadius;
uniform float uLensOffsetY;
uniform float uFocalLength;
uniform float uObjectDistance;
uniform float uXSign;            // +1 standard, -1 mirrored split view
uniform float uInvAxialFocus;    // 1 / D_foc (0 = relaxed eye)
uniform float uPupilRadius;
uniform float uGlassesPower;     // 1 / f_g (0 = no glasses)
uniform float uGlassesX;         // optical-local X of glasses plane
uniform int uSourceKind;         // 0 = f-led, 1 = candle, 2 = uniform-disk, 3 = point-bulb
uniform float uSourceOffsetY;
uniform float uSourceRadius;
uniform float uSourceScale;      // 1.0 in Mode A, ~0.5714 in Mode C
uniform float uCandleBottomY;
uniform float uCandleFlameH;
uniform float uCandleMaxR;
uniform float uCandleSwayZ;
uniform float uCandleTilt;
uniform int uCollimated;
uniform int uOccluderMode;       // 0 = none, 1 = half-card, 2 = one-shape
uniform float uOccluderX;
uniform float uOccluderOffsetY;
uniform float uOccluderCardSize;
uniform int uSamples;
uniform vec2 uPupilSamples[36];
uniform float uGlassRimStrength;

const float PI = 3.14159265359;
const float GLASSES_R2 = ${(PUPIL_GLASSES_RADIUS_CM * PUPIL_GLASSES_RADIUS_CM).toFixed(4)};
const float COLLIMATED_HALF_ANG = ${COLLIMATED_HALF_ANGLE_RAD.toFixed(5)};

vec3 srgbToLinear(vec3 c) {
  vec3 safeC = max(c, vec3(0.0));
  return mix(vec3(0.0), pow(max(safeC, vec3(1e-5)), vec3(2.2)), step(vec3(1e-6), safeC));
}

${buildOccluderGlslSnippet()}
${buildSourceEmitterGlslSnippet()}

// Analytic luminous emitter evaluation sharing sourceEmitterGlsl.ts 1:1 with screenApertureShader.ts (LINEAR radiance + alpha)
vec4 sampleLuminousSource(float yWorld, float zWorld, float tapSpacing) {
  if (uSourceKind == 2) {
    // Wide uniform white softbox backlight
    float softW = max(0.08, tapSpacing * 0.9);
    vec2 disk = pvlEvalUniformDisk(yWorld - uSourceOffsetY, zWorld, uSourceRadius, softW);
    if (disk.x <= 0.0005) return vec4(0.0);
    vec3 softbox = srgbToLinear(mix(vec3(1.0, 1.0, 1.0), vec3(0.84, 0.90, 0.98), smoothstep(0.55, 1.0, disk.y)));
    return vec4(softbox * disk.x, disk.x);
  }
  if (uSourceKind == 3) {
    // Unified 3-layer point-bulb (shared pvlEvalPointBulb radii & flux conservation)
    vec3 bulb = pvlEvalPointBulb(yWorld - uSourceOffsetY, zWorld, tapSpacing);
    float coreLum = clamp(bulb.x * 1.85, 0.0, 1.0);
    float halo = bulb.y * 0.48;
    float aura = bulb.z * 0.18;
    float totalAlpha = clamp(coreLum + halo * 0.78 + aura * 0.45, 0.0, 1.0);
    if (totalAlpha <= 0.0005) return vec4(0.0);
    vec3 coreCol = srgbToLinear(vec3(1.0, 0.985, 0.92)) * coreLum * 1.55;
    vec3 haloCol = srgbToLinear(vec3(1.0, 0.82, 0.40)) * halo * 1.15
                 + srgbToLinear(vec3(0.98, 0.75, 0.14)) * aura * 0.85;
    return vec4(coreCol + haloCol, totalAlpha);
  }
  if (uSourceKind == 1) {
    // Analytic blackbody teardrop candle flame (shared pvlEvalCandleFlame)
    float flameH = max(0.2, uCandleFlameH);
    float maxR = max(0.08, uCandleMaxR);
    float padY = max(0.05, tapSpacing * 0.9);
    float softW = max(0.035, tapSpacing * 0.9);
    float centerProfile;
    float mask;
    vec4 flame = pvlEvalCandleFlame(
      yWorld - uCandleBottomY,
      zWorld,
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
    if (mask <= 0.0005) return vec4(0.0);
    float t = flame.w;
    float radiance = (0.80 + 0.95 * centerProfile) * (0.44 + 0.56 * (1.0 - smoothstep(0.76, 1.0, t)));
    float a = clamp(mask * (0.58 + 0.42 * centerProfile), 0.0, 0.98);
    return vec4(srgbToLinear(flame.rgb) * radiance * mask, a);
  }

  // uSourceKind == 0: 23-chip SMD crimson F-LED (supports arbitrary uniform sourceScale for Mode C)
  float invScale = 1.0 / max(0.05, uSourceScale);
  float yObj = (yWorld - uSourceOffsetY) * invScale;
  float zObj = zWorld * invScale;
  float aa = max(0.02, tapSpacing * invScale * 0.65);
  float chipHit = pvlEvalFLedChipMask(yObj, zObj, aa);
  if (chipHit <= 0.0005) return vec4(0.0);
  // Vivid crimson SMD LED in linear space (converts cleanly to deep lab red after linearToOutputTexel)
  vec3 ledCol = vec3(1.15, 0.009, 0.011);
  return vec4(ledCol * chipHit, chipHit);
}

void main() {
  float rNorm = length(vDisk);
  if (rNorm > 1.0) discard;

  // CircleGeometry rotated +PI/2 around Y maps local +X -> world -Z, local +Y -> world +Y.
  // Multiply world Z by uXSign to enter canonical optical-local frame.
  float eta0 = uLensOffsetY + vDisk.y * uDiskRadius;
  float zeta0 = (-vDisk.x * uDiskRadius) * uXSign;

  float cx = max(0.2, uLocalCam.x);
  float cy = uLocalCam.y;
  float cz = uLocalCam.z;
  float safeF = max(0.5, uFocalLength);
  float safeU = max(0.1, uObjectDistance);
  float lensR2 = uLensRadius * uLensRadius;

  float mY0 = (cy - eta0) / cx;
  float mZ0 = (cz - zeta0) / cx;
  float dGH = cx - uGlassesX;

  int nSamples = clamp(uSamples, 1, 36);
  float invN = 1.0 / float(nSamples);
  float pupilScale = uPupilRadius * sqrt(invN);

  // Per-pixel IGN blue-noise rotation + equal-area radial jitter eliminates bokeh ringing
  float ign = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  float ignR = fract(52.9829189 * fract(dot(gl_FragCoord.xy + vec2(17.0, 31.0), vec2(0.06711056, 0.00583715))));
  float rotAng = ign * 6.28318530718;
  float rc = cos(rotAng);
  float rs = sin(rotAng);
  mat2 diskRot = mat2(rc, -rs, rs, rc);

  // Exact analytic object-plane pupil footprint per tap (including glasses refraction when active)
  float dYG = 1.0 - dGH * uInvAxialFocus;
  float dMyRight = (abs(uGlassesPower) > 1e-6)
    ? (uInvAxialFocus + uGlassesPower * dYG)
    : uInvAxialFocus;
  float dEta = (abs(uGlassesPower) > 1e-6)
    ? (dYG - uGlassesX * dMyRight)
    : (1.0 - cx * uInvAxialFocus);
  float dMyLeft = dMyRight + dEta / safeF;
  float kSpread = abs(dEta - safeU * dMyLeft);
  float tapSpacing = kSpread * uPupilRadius * sqrt(PI * invN);
  float occSpread = (uOccluderMode != 0 && uOccluderX < -0.01)
    ? abs(dEta + uOccluderX * dMyLeft) * uPupilRadius * sqrt(PI * invN)
    : 0.0;
  float occAA = max(0.035, occSpread * 0.75);

  vec3 accumRgb = vec3(0.0);
  float accumAlpha = 0.0;

  for (int i = 0; i < 36; i++) {
    if (i >= nSamples) break;
    float fi = float(i);
    float rJitter = min(1.35, sqrt((fi + ignR) / (fi + 0.5)));
    vec2 pOff = (diskRot * uPupilSamples[i]) * (pupilScale * rJitter);
    float dyp = pOff.x;
    float dzp = pOff.y;

    float myAfterGlasses = mY0 + dyp * uInvAxialFocus;
    float mzAfterGlasses = mZ0 + dzp * uInvAxialFocus;
    float myRight = myAfterGlasses;
    float mzRight = mzAfterGlasses;
    float etaK;
    float zetaK;

    if (abs(uGlassesPower) > 1e-6) {
      float yG = cy + dyp - dGH * myRight;
      float zG = cz + dzp - dGH * mzRight;
      float dyG = yG - uLensOffsetY;
      if (dyG * dyG + zG * zG <= GLASSES_R2) {
        myRight = myRight + dyG * uGlassesPower;
        mzRight = mzRight + zG * uGlassesPower;
      }
      etaK = yG - uGlassesX * myRight;
      zetaK = zG - uGlassesX * mzRight;
    } else {
      etaK = eta0 + dyp * (1.0 - cx * uInvAxialFocus);
      zetaK = zeta0 + dzp * (1.0 - cx * uInvAxialFocus);
    }

    // 1. Main convex lens circular aperture clip
    float dyL = etaK - uLensOffsetY;
    if (dyL * dyL + zetaK * zetaK > lensR2) continue;

    // 2. Right-side occluder (0 < uOccluderX < cx)
    float trans = 1.0;
    if (uOccluderMode != 0 && uOccluderX > 0.01 && uOccluderX < cx - 0.01) {
      bool useEyeSideSegment = abs(uGlassesPower) > 1e-6 && uOccluderX > uGlassesX;
      float yOcc = useEyeSideSegment
        ? (cy + dyp - (cx - uOccluderX) * myAfterGlasses)
        : (etaK + uOccluderX * myRight);
      float zOcc = useEyeSideSegment
        ? (cz + dzp - (cx - uOccluderX) * mzAfterGlasses)
        : (zetaK + uOccluderX * mzRight);
      trans = occluderTransmittance(yOcc, zOcc, occAA);
      if (trans <= 0.001) continue;
    }

    // 3. Lens-plane occluder
    if (uOccluderMode != 0 && abs(uOccluderX) <= 0.01) {
      trans *= occluderTransmittance(etaK, zetaK, occAA);
      if (trans <= 0.001) continue;
    }

    // 4. Thin-lens backward refraction
    float myLeft = myRight + dyL / safeF;
    float mzLeft = mzRight + zetaK / safeF;

    // 5. Left-side occluder (-u <= uOccluderX < -0.01, or any uOccluderX < -0.01 for collimated)
    if (uOccluderMode != 0 && uOccluderX < -0.01 && (uCollimated == 1 || uOccluderX >= -safeU - 0.01)) {
      float yOcc = etaK + uOccluderX * myLeft;
      float zOcc = zetaK + uOccluderX * mzLeft;
      float leftTrans = occluderTransmittance(yOcc, zOcc, occAA);
      trans *= leftTrans;
      if (trans <= 0.001) continue;
    }

    // 6. Evaluate luminous source
    if (uCollimated == 1) {
      float ang = length(vec2(myLeft, mzLeft));
      float glow = 1.0 - smoothstep(COLLIMATED_HALF_ANG * 0.2, COLLIMATED_HALF_ANG * 1.25, ang);
      if (glow > 0.0005) {
        vec3 parallelCol = mix(vec3(0.68, 0.87, 1.0), vec3(1.0, 1.0, 1.0), glow);
        accumRgb += parallelCol * glow * trans * 1.45;
        accumAlpha += glow * trans;
      }
    } else {
      float yObj = etaK - safeU * myLeft;
      float zObj = zetaK - safeU * mzLeft;
      vec4 src = sampleLuminousSource(yObj, zObj, tapSpacing);
      accumRgb += src.rgb * trans;
      accumAlpha += src.a * trans;
    }
  }

  vec3 refractedRgb = accumRgb * invN;
  float alpha = clamp(accumAlpha * invN, 0.0, 1.0);

  // Collimated parallel beam: intense focused spot & ocular glare PSF at the focal point +F
  // ONLY when the eye sits inside the unobstructed exit cone (lens aperture AND occluder pass).
  if (uCollimated == 1 && abs(cx - safeF) > 0.35) {
    float dxF = cx - safeF;
    float etaF = uLensOffsetY - safeF * (cy - uLensOffsetY) / dxF;
    float zetaF = -safeF * cz / dxF;
    float rF = length(vec2(etaF - uLensOffsetY, zetaF));
    float aperturePass = 1.0 - smoothstep(uLensRadius - 0.12, uLensRadius + 0.06, rF);
    float focalBeamPass = aperturePass;
    if (focalBeamPass > 0.001 && uOccluderMode != 0) {
      if (uOccluderX <= 0.01) {
        // Incident collimated rays travel parallel to optical axis, so occluder hit equals (etaF, zetaF)
        focalBeamPass *= occluderTransmittance(etaF, zetaF, 0.06);
      } else if (uOccluderX < cx - 0.01) {
        float tOcc = uOccluderX / safeF;
        float yOccF = uLensOffsetY + (etaF - uLensOffsetY) * (1.0 - tOcc);
        float zOccF = zetaF * (1.0 - tOcc);
        focalBeamPass *= occluderTransmittance(yOccF, zOccF, 0.06);
      }
    }
    if (focalBeamPass > 0.001) {
      // Smooth handoff: near F (|cx - f| -> 0), pupil integration already fills the lens (Maxwellian view)
      float farFade = smoothstep(0.9, 3.8, abs(dxF));
      float dF = length(vec2(eta0 - etaF, zeta0 - zetaF));
      float distEyeToF = max(2.0, length(vec3(dxF, cy - uLensOffsetY, cz)));
      float angSep = dF / max(1.0, cx);
      // Vivid solar/collimator glare core + soft ocular diffraction halo clearly visible around +F marker
      float coreSpot = exp(-(dF * dF) / (0.36 * 0.36));
      float innerHalo = exp(-(angSep * angSep) / (0.022 * 0.022)) * 0.72;
      float outerGlare = exp(-(angSep * angSep) / (0.052 * 0.052)) * 0.24;
      float glareStrength = (coreSpot * 1.45 + innerHalo + outerGlare) * focalBeamPass * farFade;
      // Subtle intensity boost as eye approaches the focal point (higher irradiance in exit cone)
      float proxGain = clamp(24.0 / distEyeToF, 0.85, 1.45);
      vec3 glareCol = mix(vec3(0.62, 0.86, 1.0), vec3(1.0, 0.99, 0.96), clamp(coreSpot + innerHalo * 0.7, 0.0, 1.0));
      refractedRgb += glareCol * glareStrength * proxGain;
      alpha = clamp(max(alpha, clamp((coreSpot + innerHalo * 0.85 + outerGlare * 0.55) * focalBeamPass * farFade, 0.0, 1.0)), 0.0, 1.0);
    }
  }

  // Hue-preserving soft HDR compression so crimson F-LEDs & incandescent cores stay rich
  float maxCh = max(max(refractedRgb.r, refractedRgb.g), refractedRgb.b);
  if (maxCh > 1.0) {
    refractedRgb *= (1.0 + 0.14 * log(maxCh)) / maxCh;
  }

  // Clean studio backdrop behind empty refracted rays (unlit black occluders never paint fake silhouettes onto dark glass)
  vec3 bgCol = vec3(0.0028, 0.0046, 0.0095);
  if (uHasBackdrop > 0.5) {
    vec2 screenUv = (gl_FragCoord.xy - uViewport.xy) / max(uViewport.zw, vec2(1.0));
    bgCol = texture(uBackdropTex, clamp(screenUv, vec2(0.0), vec2(1.0))).rgb;
  }

  vec3 col = refractedRgb + bgCol * (1.0 - alpha);

  // Photorealistic crown-glass Fresnel rim, MgF2 anti-reflective coating iridescence
  // (emerald -> cyan-violet thin-film shift), dual curved studio softbox reflections, and ground-edge dark ring.
  vec3 N = normalize(vNormalView);
  if (!gl_FrontFacing) N = -N;
  vec3 V = normalize(vViewPos);
  float cosTheta = clamp(dot(N, V), 0.0, 1.0);
  float fresnel = pow(max(1.0 - cosTheta, 1e-5), 3.0);
  float rim = smoothstep(0.74, 1.0, rNorm);
  float edgeDarkRing = smoothstep(0.91, 1.0, rNorm) * 0.24;

  // Quarter-wave MgF2 thin-film interference tint (n ~ 1.38, d ~ 135 nm) + subtle N-BK7 perimeter chromatic bevel glint
  float filmPhase = (1.0 - cosTheta) * 3.2 + rNorm * 1.15;
  vec3 mgf2Tint = mix(vec3(0.32, 0.86, 0.68), vec3(0.56, 0.48, 0.98), 0.5 + 0.5 * sin(filmPhase * 2.1));
  vec3 glassTint = mix(vec3(0.51, 0.75, 1.0), mgf2Tint, 0.58);
  float bevelChroma = smoothstep(0.92, 0.995, rNorm) * (1.0 - smoothstep(0.995, 1.0, rNorm));
  vec3 chromaRim = vec3(
    0.55 + 0.45 * sin(vDisk.y * 2.4 + 0.4),
    0.72 + 0.28 * cos(vDisk.x * 2.2),
    0.85 + 0.15 * sin(vDisk.y * 2.4 + 2.5)
  ) * (bevelChroma * 0.16 * uGlassRimStrength);

  // Dual curved meniscus specular ribbons (primary overhead softbox + subtle secondary rear reflection)
  float diag = vDisk.x * 0.72 + vDisk.y * 0.69;
  float sheenPrimary = (1.0 - smoothstep(0.0, 0.30, abs(diag - 0.40))) * 0.036;
  float sheenSecondary = (1.0 - smoothstep(0.0, 0.22, abs(diag + 0.46))) * 0.016;
  float rimEnergy = (rim * 0.13 + fresnel * 0.11 + sheenPrimary + sheenSecondary) * uGlassRimStrength;

  col *= (1.0 - edgeDarkRing * uGlassRimStrength);
  col += glassTint * (rimEnergy * (1.0 - alpha * 0.62)) + chromaRim;

  // GLSL ES 3.00 output: call Three.js injected linearToOutputTexel directly
  fragColor = linearToOutputTexel(vec4(col, 1.0));
}
`;

export interface AnalyticLensApertureUpdateParams {
  readonly renderer: WebGLRenderer;
  readonly camera: PerspectiveCamera;
  readonly lensXCm: number;
  readonly lensOffsetYCm: number;
  readonly focalLengthCm: number;
  readonly lensRadiusCm?: number;
  readonly xSign?: 1 | -1;
  readonly sourceKind: SourceKind;
  readonly objectDistanceCm: number;
  readonly sourceOffsetYCm?: number;
  readonly sourceRadiusCm?: number;
  readonly sourceScale?: number;
  readonly candleBottomYCm?: number;
  readonly candleFlameHeightCm?: number;
  readonly candleMaxRadiusCm?: number;
  readonly candleSwayZ?: number;
  readonly candleTiltX?: number;
  readonly collimatedParallel?: boolean;
  readonly occluderMode?: 0 | 1 | 2;
  readonly occluderXCm?: number;
  readonly occluderOffsetYCm?: number;
  readonly occluderCardSizeCm?: number;
  readonly preferOccluderFocus?: boolean;
  readonly glassesEnabled?: boolean;
  readonly glassesXCm?: number;
  readonly glassesFocalCm?: number;
  readonly pupilRadiusCm?: number;
  readonly backdropTexture?: Texture;
}

export interface AnalyticLensAperturePass {
  readonly apertureMesh: Mesh;
  readonly update: (params: AnalyticLensApertureUpdateParams) => LensViewAccommodationSolution;
  readonly setQualityTier: (tier: QualityTier) => void;
  readonly dispose: () => void;
}

export function createAnalyticLensAperturePass(
  initialTier: QualityTier = 'balanced',
  fallbackBackdropTexture?: Texture,
): AnalyticLensAperturePass {
  const apertureGeo = new CircleGeometry(1.0, 64);
  const tmpViewport = new Vector4();

  const lensMat = new ShaderMaterial({
    glslVersion: GLSL3,
    side: DoubleSide,
    transparent: false,
    depthTest: true,
    depthWrite: true,
    toneMapped: false,
    vertexShader: VERTEX_SHADER,
    fragmentShader: FRAGMENT_SHADER,
    uniforms: {
      uBackdropTex: { value: fallbackBackdropTexture ?? null },
      uHasBackdrop: { value: fallbackBackdropTexture ? 1.0 : 0.0 },
      uViewport: { value: new Vector4(0, 0, 1280, 720) },
      uLocalCam: { value: new Vector3(30, 0, 0) },
      uLensRadius: { value: DEFAULT_LENS_RADIUS_CM },
      uDiskRadius: { value: DEFAULT_LENS_RADIUS_CM * 0.996 },
      uLensOffsetY: { value: 0 },
      uFocalLength: { value: 10 },
      uObjectDistance: { value: 25 },
      uXSign: { value: 1 },
      uInvAxialFocus: { value: 0 },
      uPupilRadius: { value: EYE_DEFAULT_PUPIL_RADIUS_CM },
      uGlassesPower: { value: 0 },
      uGlassesX: { value: 0 },
      uSourceKind: { value: 1 },
      uSourceOffsetY: { value: 0 },
      uSourceRadius: { value: 6 },
      uSourceScale: { value: 1 },
      uCandleBottomY: { value: -2.2 },
      uCandleFlameH: { value: CANDLE_FLAME_HEIGHT_CM },
      uCandleMaxR: { value: CANDLE_FLAME_MAX_RADIUS_CM },
      uCandleSwayZ: { value: 0 },
      uCandleTilt: { value: 0 },
      uCollimated: { value: 0 },
      uOccluderMode: { value: 0 },
      uOccluderX: { value: 0 },
      uOccluderOffsetY: { value: 0 },
      uOccluderCardSize: { value: DEFAULT_OCCLUDER_CARD_SIZE_CM },
      uSamples: { value: TIER_PUPIL_SAMPLES[initialTier] },
      uPupilSamples: { value: PRECOMPUTED_PUPIL_DISK },
      uGlassRimStrength: { value: 0.42 },
    },
  });

  const apertureMesh = new Mesh(apertureGeo, lensMat);
  apertureMesh.name = 'ThinLens_AnalyticRefractionAperture';
  apertureMesh.rotation.y = Math.PI / 2;
  apertureMesh.visible = false;
  apertureMesh.frustumCulled = false;

  const update: AnalyticLensAperturePass['update'] = (params) => {
    const lensRadiusCm = params.lensRadiusCm ?? DEFAULT_LENS_RADIUS_CM;
    const xSign = params.xSign ?? 1;

    const sol = solveEyeAccommodationForLensView({
      cameraPos: [params.camera.position.x, params.camera.position.y, params.camera.position.z],
      lensXCm: params.lensXCm,
      lensOffsetYCm: params.lensOffsetYCm,
      focalLengthCm: params.focalLengthCm,
      lensRadiusCm,
      xSign,
      sourceKind: params.sourceKind,
      objectDistanceCm: params.objectDistanceCm,
      collimatedParallel: params.collimatedParallel,
      occluderMode: params.occluderMode,
      occluderXCm: params.occluderXCm,
      preferOccluderFocus: params.preferOccluderFocus,
      glassesEnabled: params.glassesEnabled,
      glassesXCm: params.glassesXCm,
      glassesFocalCm: params.glassesFocalCm,
    });

    if (!sol.active) {
      apertureMesh.visible = false;
      return sol;
    }

    const diskRadiusCm = lensRadiusCm * 0.996;
    apertureMesh.position.set(params.lensXCm, params.lensOffsetYCm, 0);
    apertureMesh.scale.setScalar(diskRadiusCm);
    apertureMesh.visible = true;

    params.renderer.getViewport(tmpViewport);
    const dpr = params.renderer.getPixelRatio();
    const activeBackdrop = params.backdropTexture ?? fallbackBackdropTexture ?? null;

    lensMat.uniforms.uBackdropTex!.value = activeBackdrop;
    lensMat.uniforms.uHasBackdrop!.value = activeBackdrop ? 1.0 : 0.0;
    lensMat.uniforms.uViewport!.value.set(
      tmpViewport.x * dpr,
      tmpViewport.y * dpr,
      tmpViewport.z * dpr,
      tmpViewport.w * dpr,
    );
    lensMat.uniforms.uLocalCam!.value.set(
      sol.localCameraPos[0],
      sol.localCameraPos[1],
      sol.localCameraPos[2],
    );
    lensMat.uniforms.uLensRadius!.value = lensRadiusCm;
    lensMat.uniforms.uDiskRadius!.value = diskRadiusCm;
    lensMat.uniforms.uLensOffsetY!.value = params.lensOffsetYCm;
    lensMat.uniforms.uFocalLength!.value = params.focalLengthCm;
    lensMat.uniforms.uObjectDistance!.value = params.objectDistanceCm;
    lensMat.uniforms.uXSign!.value = xSign;
    lensMat.uniforms.uInvAxialFocus!.value = sol.invAxialFocusDist;
    lensMat.uniforms.uPupilRadius!.value = params.pupilRadiusCm ?? EYE_DEFAULT_PUPIL_RADIUS_CM;
    lensMat.uniforms.uGlassesPower!.value = sol.activeGlassesPowerInvCm;
    lensMat.uniforms.uGlassesX!.value = sol.activeGlassesXCm;
    lensMat.uniforms.uSourceKind!.value = SOURCE_KIND_INDEX[params.sourceKind];
    lensMat.uniforms.uSourceOffsetY!.value = params.sourceOffsetYCm ?? 0;
    lensMat.uniforms.uSourceRadius!.value = params.sourceRadiusCm ?? 6.0;
    lensMat.uniforms.uSourceScale!.value = params.sourceScale ?? 1.0;
    lensMat.uniforms.uCandleBottomY!.value = params.candleBottomYCm ?? -2.2;
    lensMat.uniforms.uCandleFlameH!.value = params.candleFlameHeightCm ?? CANDLE_FLAME_HEIGHT_CM;
    lensMat.uniforms.uCandleMaxR!.value = params.candleMaxRadiusCm ?? CANDLE_FLAME_MAX_RADIUS_CM;
    lensMat.uniforms.uCandleSwayZ!.value = params.candleSwayZ ?? 0;
    lensMat.uniforms.uCandleTilt!.value = params.candleTiltX ?? 0;
    lensMat.uniforms.uCollimated!.value = params.collimatedParallel ? 1 : 0;
    lensMat.uniforms.uOccluderMode!.value = params.occluderMode ?? 0;
    lensMat.uniforms.uOccluderX!.value = params.occluderXCm ?? 0;
    lensMat.uniforms.uOccluderOffsetY!.value = params.occluderOffsetYCm ?? 0;
    lensMat.uniforms.uOccluderCardSize!.value =
      params.occluderCardSizeCm ?? DEFAULT_OCCLUDER_CARD_SIZE_CM;

    return sol;
  };

  const setQualityTier: AnalyticLensAperturePass['setQualityTier'] = (tier) => {
    lensMat.uniforms.uSamples!.value = TIER_PUPIL_SAMPLES[tier];
  };

  const dispose: AnalyticLensAperturePass['dispose'] = () => {
    apertureMesh.removeFromParent();
    apertureGeo.dispose();
    lensMat.dispose();
  };

  return {
    apertureMesh,
    update,
    setQualityTier,
    dispose,
  };
}
