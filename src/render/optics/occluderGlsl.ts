/**
 * Single-source GLSL occlusion predicates & anti-aliased SDF transmittance derived strictly
 * from `ONE_OCCLUDER_SPEC` in `domain/optics/presets.ts`.
 *
 * Shared by:
 *   - `screenApertureShader.ts` (WebGL2 backward aperture integration on the optical bench screen)
 *   - `opticsVisualPolish.ts` (3D volumetric Tyndall light-beam shader occlusion)
 *
 * Eliminates all hardcoded "1"-screen polygon vertices across shaders so CPU, GPU screen,
 * GPU volumetric beams, and 3D hardware meshes remain bit-for-bit aligned with `ONE_OCCLUDER_SPEC`.
 */

import { ONE_OCCLUDER_SPEC } from '../../domain/optics/presets';

export interface OneCharVertex2D {
  readonly z: number;
  readonly y: number;
}

/**
 * Computes the exact 6-vertex closed polygon of the pointed-top "1" inside the circular window
 * in `(z, y)` bench-local coordinates directly from `ONE_OCCLUDER_SPEC`.
 */
export function getOneCharPolygon2D(): readonly OneCharVertex2D[] {
  const s = ONE_OCCLUDER_SPEC;
  const spanZ = s.serifTipZCm + s.stemHalfWidthCm;
  const tAtStemRight = (2 * s.stemHalfWidthCm) / spanZ;
  const yUpperAtStemRight = s.stemTopYCm + tAtStemRight * (s.serifTipYCm - s.stemTopYCm);
  const ySerifJoin = yUpperAtStemRight - s.serifThicknessCm;
  return [
    { z: -s.stemHalfWidthCm, y: s.stemBottomYCm },
    { z: s.stemHalfWidthCm, y: s.stemBottomYCm },
    { z: s.stemHalfWidthCm, y: ySerifJoin },
    { z: s.serifTipZCm, y: s.serifTipYCm - s.serifThicknessCm },
    { z: s.serifTipZCm, y: s.serifTipYCm },
    { z: -s.stemHalfWidthCm, y: s.stemTopYCm },
  ];
}

/**
 * Generates shared GLSL functions:
 *   - `bool isOccluded(float y, float z)`
 *   - `float sdOneCharPoly(vec2 p)`
 *   - `float occluderTransmittance(float y, float z, float aa)`
 *
 * Requires uniforms in the host shader:
 *   - `int uOccluderMode`
 *   - `float uLensOffsetY`
 *   - `float uOccluderOffsetY`
 *   - `float uOccluderCardSize`
 */
export function buildOccluderGlslSnippet(): string {
  const s = ONE_OCCLUDER_SPEC;
  const poly = getOneCharPolygon2D();
  const spanZ = s.serifTipZCm + s.stemHalfWidthCm;
  const slopeY = s.serifTipYCm - s.stemTopYCm;
  const holeR2 = s.holeRadiusCm * s.holeRadiusCm;

  const polyConstEntries = poly
    .map((v) => `  vec2(${v.z.toFixed(4)}, ${v.y.toFixed(4)})`)
    .join(',\n');
  const oneMinZ = Math.min(...poly.map((v) => v.z));
  const oneMaxZ = Math.max(...poly.map((v) => v.z));
  const oneMinY = Math.min(...poly.map((v) => v.y));
  const oneMaxY = Math.max(...poly.map((v) => v.y));

  return /* glsl */ `
bool isOccluded(float y, float z) {
  if (uOccluderMode == 0) return false;
  if (uOccluderMode == 1) {
    // Adjustable square black occluder card (uOccluderCardSize x uOccluderCardSize)
    float yRel = y - uLensOffsetY;
    float halfW = 0.5 * uOccluderCardSize;
    return abs(z) <= halfW && yRel >= uOccluderOffsetY && yRel <= uOccluderOffsetY + uOccluderCardSize;
  }
  // Mode 2: classroom black rectangular "1"-shaped perforated screen (derived 1:1 from ONE_OCCLUDER_SPEC)
  float yLocal = y - uOccluderOffsetY;
  if (abs(z) <= ${s.plateHalfWidthCm.toFixed(4)} && abs(yLocal) <= ${s.plateHalfHeightCm.toFixed(4)}) {
    if (z * z + yLocal * yLocal > ${holeR2.toFixed(6)}) return true;
  }
  if (z >= ${(-s.stemHalfWidthCm).toFixed(4)} && z <= ${s.serifTipZCm.toFixed(4)}) {
    float t = (z + ${s.stemHalfWidthCm.toFixed(4)}) / ${spanZ.toFixed(4)};
    float yUpper = ${s.stemTopYCm.toFixed(4)} + t * (${slopeY.toFixed(4)});
    float yLower = z <= ${s.stemHalfWidthCm.toFixed(4)} ? ${s.stemBottomYCm.toFixed(4)} : yUpper - ${s.serifThicknessCm.toFixed(4)};
    if (yLocal >= yLower && yLocal <= yUpper) return true;
  }
  return false;
}

const vec2 ONE_CHAR_POLY[6] = vec2[6](
${polyConstEntries}
);

float sdOneCharPoly(vec2 p) {
  float d = dot(p - ONE_CHAR_POLY[0], p - ONE_CHAR_POLY[0]);
  float s = 1.0;
  for (int i = 0; i < 6; i++) {
    int j = (i == 0) ? 5 : (i - 1);
    vec2 vi = ONE_CHAR_POLY[i];
    vec2 vj = ONE_CHAR_POLY[j];
    vec2 e = vj - vi;
    vec2 w = p - vi;
    vec2 b = w - e * clamp(dot(w, e) / dot(e, e), 0.0, 1.0);
    d = min(d, dot(b, b));
    bvec3 c = bvec3(p.y >= vi.y, p.y < vj.y, e.x * w.y > e.y * w.x);
    if (all(c) || all(not(c))) s *= -1.0;
  }
  return s * sqrt(d);
}

// Smooth anti-aliased transmittance in [0, 1] matching isOccluded 1:1 without jagged pixel edges
float occluderTransmittance(float y, float z, float aa) {
  if (uOccluderMode == 0) return 1.0;
  if (uOccluderMode == 1) {
    float yRel = y - uLensOffsetY;
    float halfW = 0.5 * uOccluderCardSize;
    float hy = 0.5 * uOccluderCardSize;
    vec2 dBox = abs(vec2(z, yRel - (uOccluderOffsetY + hy))) - vec2(halfW, hy);
    float sdCard = length(max(dBox, 0.0)) + min(max(dBox.x, dBox.y), 0.0);
    return smoothstep(-aa, aa, sdCard);
  }
  float yLocal = y - uOccluderOffsetY;
  vec2 dPlateBox = abs(vec2(z, yLocal)) - vec2(${s.plateHalfWidthCm.toFixed(4)}, ${s.plateHalfHeightCm.toFixed(4)});
  float dPlate = length(max(dPlateBox, 0.0)) + min(max(dPlateBox.x, dPlateBox.y), 0.0);
  float dHole = length(vec2(z, yLocal)) - ${s.holeRadiusCm.toFixed(4)};
  float sdOuter = max(dPlate, -dHole);
  if (sdOuter <= -aa) return 0.0;
  // Tight AABB early-out around the "1" stroke avoids running the 6-edge polygon SDF on empty aperture pixels
  if (
    z < ${(oneMinZ).toFixed(4)} - aa ||
    z > ${(oneMaxZ).toFixed(4)} + aa ||
    yLocal < ${(oneMinY).toFixed(4)} - aa ||
    yLocal > ${(oneMaxY).toFixed(4)} + aa
  ) {
    return smoothstep(-aa, aa, sdOuter);
  }
  float sdOne = sdOneCharPoly(vec2(z, yLocal));
  float sdTotal = min(sdOuter, sdOne);
  return smoothstep(-aa, aa, sdTotal);
}
`;
}

/**
 * Builds the shared GLSL snippet for physically continuous umbra + penumbra aperture visibility
 * on 3D spatial images for BOTH Mode 1 (square card) and Mode 2 ("1"-shaped perforated screen),
 * covering incident-side (-u <= x_occ <= 0), lens-plane (x_occ = 0), and real-image-side (0 < x_occ <= v).
 *
 * Host shader must supply:
 *   - `uniform vec4 uPvlSpatialOccA;` // (mode: 0/1/2, invMagOrOne, lensOffsetY, tOcc)
 *   - `uniform vec4 uPvlSpatialOccB;` // Mode 1: (yMin, yMax, halfW, rBeam); Mode 2: (occOffsetY, 0, 0, rBeam)
 */
export function buildSpatialApertureOcclusionGlsl(): string {
  const s = ONE_OCCLUDER_SPEC;
  const poly = getOneCharPolygon2D();
  const polyConstEntries = poly
    .map((v) => `  vec2(${v.z.toFixed(4)}, ${v.y.toFixed(4)})`)
    .join(',\n');
  const oneMinZ = Math.min(...poly.map((v) => v.z));
  const oneMaxZ = Math.max(...poly.map((v) => v.z));
  const oneMinY = Math.min(...poly.map((v) => v.y));
  const oneMaxY = Math.max(...poly.map((v) => v.y));

  return /* glsl */ `
uniform vec4 uPvlSpatialOccA;
uniform vec4 uPvlSpatialOccB;

const vec2 PVL_SPATIAL_ONE_POLY[6] = vec2[6](
${polyConstEntries}
);

float pvlSpatialSdOneChar(vec2 p) {
  float d = dot(p - PVL_SPATIAL_ONE_POLY[0], p - PVL_SPATIAL_ONE_POLY[0]);
  float sg = 1.0;
  for (int i = 0; i < 6; i++) {
    int j = (i == 0) ? 5 : (i - 1);
    vec2 vi = PVL_SPATIAL_ONE_POLY[i];
    vec2 vj = PVL_SPATIAL_ONE_POLY[j];
    vec2 e = vj - vi;
    vec2 w = p - vi;
    vec2 b = w - e * clamp(dot(w, e) / dot(e, e), 0.0, 1.0);
    d = min(d, dot(b, b));
    bvec3 c = bvec3(p.y >= vi.y, p.y < vj.y, e.x * w.y > e.y * w.x);
    if (all(c) || all(not(c))) sg *= -1.0;
  }
  return sg * sqrt(d);
}

float pvlSpatialOneScreenTrans(float y, float z, float occOffsetY, float aa) {
  float yLocal = y - occOffsetY;
  vec2 dPlateBox = abs(vec2(z, yLocal)) - vec2(${s.plateHalfWidthCm.toFixed(4)}, ${s.plateHalfHeightCm.toFixed(4)});
  float dPlate = length(max(dPlateBox, 0.0)) + min(max(dPlateBox.x, dPlateBox.y), 0.0);
  float dHole = length(vec2(z, yLocal)) - ${s.holeRadiusCm.toFixed(4)};
  float sdOuter = max(dPlate, -dHole);
  if (sdOuter <= -aa) return 0.0;
  if (
    z < ${oneMinZ.toFixed(4)} - aa ||
    z > ${oneMaxZ.toFixed(4)} + aa ||
    yLocal < ${oneMinY.toFixed(4)} - aa ||
    yLocal > ${oneMaxY.toFixed(4)} + aa
  ) {
    return smoothstep(-aa, aa, sdOuter);
  }
  float sdOne = pvlSpatialSdOneChar(vec2(z, yLocal));
  return smoothstep(-aa, aa, min(sdOuter, sdOne));
}

float pvlSpatialApertureVisibility(float worldY, float worldZ) {
  float mode = uPvlSpatialOccA.x;
  if (mode < 0.5) return 1.0;
  float invMagOrOne = uPvlSpatialOccA.y;
  float lensY = uPvlSpatialOccA.z;
  float tOcc = uPvlSpatialOccA.w;
  float r = uPvlSpatialOccB.w;

  float yBase = lensY + (worldY - lensY) * invMagOrOne;
  float zSign = (mode >= 1.5 && uPvlSpatialOccB.z < 0.0) ? -1.0 : 1.0;
  float zBase = worldZ * invMagOrOne * zSign;
  float yc = (1.0 - tOcc) * yBase + tOcc * lensY;
  float zc = (1.0 - tOcc) * zBase;

  float openFrac = 1.0;
  if (mode < 1.5) {
    // Mode 1: square occluder card (exact 8-strip horizontal chord integration)
    float yMin = uPvlSpatialOccB.x;
    float yMax = uPvlSpatialOccB.y;
    float halfW = uPvlSpatialOccB.z;
    if (r < 0.0005) {
      float dyBox = max(yMin - yc, yc - yMax);
      float dzBox = abs(zc) - halfW;
      openFrac = smoothstep(-0.04, 0.04, max(dyBox, dzBox));
    } else {
      float ny = clamp(yc, yMin, yMax);
      float nz = clamp(zc, -halfW, halfW);
      float d2 = (yc - ny) * (yc - ny) + (zc - nz) * (zc - nz);
      float r2 = r * r;
      if (d2 >= r2) {
        openFrac = 1.0;
      } else if (yc - r >= yMin && yc + r <= yMax && zc - r >= -halfW && zc + r <= halfW) {
        openFrac = 0.0;
      } else {
        float yLo = max(yc - r, yMin);
        float yHi = min(yc + r, yMax);
        float dy = (yHi - yLo) * 0.125;
        float area = 0.0;
        for (int i = 0; i < 8; i++) {
          float yk = yLo + (float(i) + 0.5) * dy;
          float d = yk - yc;
          float h = sqrt(max(0.0, r2 - d * d));
          float zLo = max(zc - h, -halfW);
          float zHi = min(zc + h, halfW);
          area += max(0.0, zHi - zLo) * dy;
        }
        openFrac = clamp(1.0 - area / (3.14159265359 * r2), 0.0, 1.0);
      }
    }
  } else {
    // Mode 2: classroom black "1"-shaped perforated screen (25-tap Vogel disk aperture integration)
    float occOffsetY = uPvlSpatialOccB.x;
    if (r < 0.0005) {
      openFrac = pvlSpatialOneScreenTrans(yc, zc, occOffsetY, 0.045);
    } else {
      float acc = 0.0;
      float aa = max(0.04, r * 0.08);
      for (int i = 0; i < 25; i++) {
        float fi = float(i);
        float rad = r * sqrt((fi + 0.5) * 0.04);
        float ang = fi * 2.39996322973;
        acc += pvlSpatialOneScreenTrans(yc + rad * sin(ang), zc + rad * cos(ang), occOffsetY, aa);
      }
      openFrac = clamp(acc * 0.04, 0.0, 1.0);
    }
  }
  if (openFrac <= 0.0001) return 0.0;
  // Perceptual gamma curve (exact 0 in umbra, 1 unoccluded, clearly legible soft penumbra in darkroom)
  return clamp(pow(openFrac, 0.6), 0.0, 1.0);
}
`;
}

export const SPATIAL_APERTURE_OCCLUSION_GLSL = buildSpatialApertureOcclusionGlsl();
