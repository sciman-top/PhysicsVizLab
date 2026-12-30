/**
 * Photographic Studio LookDev, Volumetric Optics Shaders & Precision Asset Loader
 * for the Convex Lens 3D Laboratory.
 *
 * Single-pass, classroom 4K-iGPU friendly enhancements (zero heavy full-screen EffectComposer):
 *   1. Matte obsidian optical-lab tabletop with subtle M6 breadboard markings & radial edge fade
 *   2. Dynamic volumetric GLSL candle flame (blackbody temperature zones + traveling buoyancy wave)
 *      + single-pass warm paraffin wax subsurface top-glow + local warm candlelight PointLight
 *   3. Center-hot Fresnel optical ray-beam ShaderMaterial (laser/beam brilliance without Bloom pass)
 *   4. Optical crown/flint glass calibration (N-BK7 dispersion + subtle MgF2 AR iridescence + ground edge)
 *   5. High-resolution deterministic anatomical eyeball textures (radial iris stroma, retinal vessels & fovea)
 *   6. Blender 4.5 parametric optical-bench GLB precision hardware loader & attachment helpers
 */

import {
  AdditiveBlending,
  CanvasTexture,
  ClampToEdgeWrapping,
  Color,
  DoubleSide,
  FrontSide,
  GLSL3,
  Group,
  LatheGeometry,
  Mesh,
  MeshBasicMaterial,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  NoColorSpace,
  PlaneGeometry,
  PointLight,
  RepeatWrapping,
  ShaderMaterial,
  SRGBColorSpace,
  TorusGeometry,
  Vector2,
  Vector4,
  type Object3D,
} from 'three';
import { getPhysicalMaterial, PHYSICAL_MATERIAL_GUARDRAILS } from '../../design/materials';
import { DEFAULT_LENS_RADIUS_CM, DEFAULT_OCCLUDER_CARD_SIZE_CM } from '../../domain/optics/presets';
import { disposeObject, loadStudioGltf, createStudioGltfLoader } from '../ThreeSceneHost';
import type { LabMicroSurfaceMaps } from '../studioLookDev';
import { buildOccluderGlslSnippet, SPATIAL_APERTURE_OCCLUSION_GLSL } from './occluderGlsl';

// ---------------------------------------------------------------------------
// 1. Matte Obsidian Optical Lab Tabletop + Carriage Contact Shadow Pool
// ---------------------------------------------------------------------------

export interface OpticalTabletopHandle {
  readonly group: Group;
  readonly tableMesh: Mesh;
  readonly setCarriageShadowPositions: (positions: ReadonlyArray<{ x: number; visible: boolean }>) => void;
  readonly setContactShadowsVisible: (visible: boolean) => void;
  dispose: () => void;
}

/**
 * Generates a 1024x512 dark matte laboratory breadboard/phenolic tabletop texture
 * with subtle M6 optical-table mounting grid near the rail and radial cyclorama fade
 * so the bench never displays a harsh grey-slab horizon line.
 */
function createOpticalTabletopTexture(): CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const w = 1024;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  // Base deep obsidian-charcoal phenolic optical tabletop (calibrated against AgX key light
  // so subtle studio & candlelight reflections anchor the apparatus without washing into flat grey)
  const baseGrad = ctx.createLinearGradient(0, 0, 0, h);
  baseGrad.addColorStop(0, '#04060b');
  baseGrad.addColorStop(0.42, '#0a101b');
  baseGrad.addColorStop(0.68, '#080d16');
  baseGrad.addColorStop(1, '#04060a');
  ctx.fillStyle = baseGrad;
  ctx.fillRect(0, 0, w, h);

  // Subtle deterministic brushed laboratory matte grain
  let seed = 0x51a7c3d1;
  const nextRand = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  ctx.fillStyle = 'rgba(186, 204, 232, 0.030)';
  for (let i = 0; i < 900; i++) {
    const rx = nextRand() * w;
    const ry = nextRand() * h;
    const rw = 16 + nextRand() * 72;
    ctx.fillRect(rx, ry, rw, 1);
  }

  // Crisp optical breadboard M6 tapped-hole lattice centered under the bench (Thorlabs-inspired chamfer rims)
  const stepX = 28;
  const stepY = 28;
  for (let py = 72; py < h - 56; py += stepY) {
    const dy = (py - h * 0.5) / (h * 0.42);
    for (let px = 48; px < w - 48; px += stepX) {
      const dx = (px - w * 0.5) / (w * 0.44);
      const radialFade = Math.max(0, 1 - (dx * dx * 0.86 + dy * dy * 1.18));
      if (radialFade <= 0.05) continue;
      ctx.fillStyle = `rgba(1, 2, 4, ${(0.92 * radialFade).toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(px, py, 2.55, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = `rgba(196, 214, 240, ${(0.28 * radialFade).toFixed(3)})`;
      ctx.lineWidth = 0.95;
      ctx.beginPath();
      ctx.arc(px, py - 0.5, 2.75, Math.PI * 1.05, Math.PI * 1.95);
      ctx.stroke();
    }
  }

  // Restrained central overhead studio light pool so bench grounds apparatus with depth
  const pool = ctx.createRadialGradient(w * 0.5, h * 0.5, 16, w * 0.5, h * 0.5, w * 0.44);
  pool.addColorStop(0, 'rgba(98, 124, 164, 0.14)');
  pool.addColorStop(0.5, 'rgba(42, 58, 86, 0.06)');
  pool.addColorStop(1, 'rgba(4, 6, 10, 0)');
  ctx.fillStyle = pool;
  ctx.fillRect(0, 0, w, h);

  const tex = new CanvasTexture(canvas);
  tex.colorSpace = SRGBColorSpace;
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Smooth elliptical alpha mask so the optical tabletop melts seamlessly into the dark
 * studio cyclorama along its rear and side edges with zero harsh horizon cutoff line.
 */
function createTabletopAlphaMask(): CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const w = 512;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, w, h);
  ctx.save();
  ctx.translate(w * 0.5, h * 0.56);
  ctx.scale(1.0, 0.52);
  const g = ctx.createRadialGradient(0, 0, w * 0.16, 0, 0, w * 0.48);
  g.addColorStop(0.0, '#ffffff');
  g.addColorStop(0.52, '#f0f0f0');
  g.addColorStop(0.78, '#666666');
  g.addColorStop(1.0, '#000000');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(0, 0, w * 0.48, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  const tex = new CanvasTexture(canvas);
  tex.colorSpace = NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createSoftShadowBlobTexture(): CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const g = ctx.createRadialGradient(size * 0.5, size * 0.5, size * 0.06, size * 0.5, size * 0.5, size * 0.5);
  g.addColorStop(0, 'rgba(1, 3, 8, 0.72)');
  g.addColorStop(0.45, 'rgba(1, 3, 8, 0.34)');
  g.addColorStop(1, 'rgba(1, 3, 8, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new CanvasTexture(canvas);
  tex.colorSpace = SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export function createOpticalLabTabletop(
  benchCenterX: number,
  railTopY: number,
  microMaps?: LabMicroSurfaceMaps,
): OpticalTabletopHandle {
  const group = new Group();
  group.name = 'OpticalLab_Tabletop';
  const surfaceY = railTopY - 4.4;

  const tabletopTex = createOpticalTabletopTexture();
  const alphaMask = createTabletopAlphaMask();
  const tableMat = new MeshPhysicalMaterial({
    color: tabletopTex ? 0xffffff : 0x0a0f18,
    ...(tabletopTex ? { map: tabletopTex } : {}),
    ...(alphaMask ? { alphaMap: alphaMask, transparent: true, depthWrite: false } : {}),
    // Deep anodized obsidian optical breadboard: restrained specularIntensity eliminates the grazing-angle
    // warm-grey rim-light washout under side-2d elevation while preserving crisp M6 hole rims & candlelight sheen.
    roughness: 0.54,
    metalness: 0.14,
    specularIntensity: 0.22,
    envMapIntensity: 0.26,
    ...(microMaps
      ? {
          bumpMap: microMaps.enamelBump,
          bumpScale: 0.016,
        }
      : {}),
  });

  const tableGeo = new PlaneGeometry(220, 108);
  const tableMesh = new Mesh(tableGeo, tableMat);
  tableMesh.name = 'OpticalLab_TableSurface';
  tableMesh.rotation.x = -Math.PI / 2;
  tableMesh.position.set(benchCenterX, surfaceY, 2.0);
  tableMesh.receiveShadow = true;
  // Render tabletop strictly before all transparent optical elements (spatial F/candle images,
  // rays, cones, shadows) so oblique camera angles never sort the wide tabletop plane in front of images.
  tableMesh.renderOrder = -10;
  group.add(tableMesh);

  // Subtle baked linear shadow strip directly under the optical bench rail & pedestals
  const blobTex = createSoftShadowBlobTexture();
  const railShadowMat = new MeshBasicMaterial({
    ...(blobTex ? { map: blobTex } : { color: 0x020408 }),
    transparent: true,
    opacity: 0.88,
    depthWrite: false,
  });
  const railShadow = new Mesh(new PlaneGeometry(128, 12.5), railShadowMat);
  railShadow.rotation.x = -Math.PI / 2;
  railShadow.position.set(benchCenterX, surfaceY + 0.025, 0.15);
  railShadow.renderOrder = -9;
  group.add(railShadow);

  // Dynamic contact shadow pools following each moving carriage (zero shadow-map cost on balanced/safe tiers)
  const carriageBlobs: Mesh[] = [];
  const carriageShadowGeo = new PlaneGeometry(10.5, 9.0);
  const carriageShadowMat = new MeshBasicMaterial({
    ...(blobTex ? { map: blobTex } : { color: 0x020408 }),
    transparent: true,
    opacity: 0.42,
    depthWrite: false,
  });
  for (let i = 0; i < 4; i++) {
    const blob = new Mesh(carriageShadowGeo, carriageShadowMat);
    blob.rotation.x = -Math.PI / 2;
    blob.position.set(0, surfaceY + 0.04, 0.25);
    blob.visible = false;
    blob.renderOrder = -8;
    group.add(blob);
    carriageBlobs.push(blob);
  }

  let contactShadowsEnabled = true;
  let lastCarriagePositions: ReadonlyArray<{ x: number; visible: boolean }> = [];

  const applyCarriageShadowPositions = () => {
    railShadow.visible = contactShadowsEnabled;
    for (let i = 0; i < carriageBlobs.length; i++) {
      const blob = carriageBlobs[i]!;
      const item = lastCarriagePositions[i];
      if (contactShadowsEnabled && item && item.visible && Number.isFinite(item.x)) {
        blob.visible = true;
        blob.position.x = item.x;
      } else {
        blob.visible = false;
      }
    }
  };

  const setCarriageShadowPositions = (positions: ReadonlyArray<{ x: number; visible: boolean }>) => {
    lastCarriagePositions = positions;
    applyCarriageShadowPositions();
  };

  const setContactShadowsVisible = (visible: boolean) => {
    if (contactShadowsEnabled === visible) return;
    contactShadowsEnabled = visible;
    applyCarriageShadowPositions();
  };

  return {
    group,
    tableMesh,
    setCarriageShadowPositions,
    setContactShadowsVisible,
    dispose: () => {
      disposeObject(group);
    },
  };
}

// ---------------------------------------------------------------------------
// 2. Volumetric GLSL Candle Flame + Single-Pass Paraffin Wax SSS + Warm Light
// ---------------------------------------------------------------------------

export interface VolumetricCandleFlameHandle {
  readonly group: Group;
  readonly light: PointLight;
  /** Advance organic flame buoyancy sway & subtle warm candlelight breathing; returns current breath factor. */
  setPhase: (timeSec: number, swayStrength?: number) => number;
  /** Apply carriage-velocity inertial tilt (cm offset at flame tip along rail X axis). */
  setDragTilt: (tiltXCm: number) => void;
  setOpacity: (opacity: number) => void;
  setLightEnabled: (enabled: boolean) => void;
  dispose: () => void;
}

const FLAME_VERTEX_SHADER = /* glsl */ `
#include <clipping_planes_pars_vertex>

uniform float uTime;
uniform float uHeight;
uniform float uSwayAmp;
uniform float uLeanX;

varying vec2 vUv;
varying vec3 vNormalView;
varying vec3 vViewDirView;
varying float vNormY;
varying float vPvlWorldY;
varying float vPvlWorldZ;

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
  vNormalView = normalize(normalMatrix * normal);
  vViewDirView = normalize(-mvPosition.xyz);
  #include <clipping_planes_vertex>
  gl_Position = projectionMatrix * mvPosition;
}
`;

const FLAME_FRAGMENT_SHADER = /* glsl */ `
precision highp float;

#include <clipping_planes_pars_fragment>

uniform float uTime;
uniform float uOpacity;
uniform float uIsHalo;
${SPATIAL_APERTURE_OCCLUSION_GLSL}

varying vec2 vUv;
varying vec3 vNormalView;
varying vec3 vViewDirView;
varying float vNormY;
varying float vPvlWorldY;
varying float vPvlWorldZ;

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
    float radial = pow(clamp(ndotv, 0.0, 1.0), 2.4);
    float vertical = smoothstep(0.02, 0.28, h) * (1.0 - smoothstep(0.50, 1.0, h));
    vec3 auraCol = mix(vec3(1.0, 0.34, 0.03), vec3(1.0, 0.72, 0.20), radial);
    float alpha = radial * vertical * (0.36 + 0.07 * shimmer) * uOpacity * occVis;
    gl_FragColor = vec4(auraCol, clamp(alpha, 0.0, 0.48));
    return;
  }

  // Physically ordered blackbody candle combustion zones:
  // 1. Thin cobalt-blue base collar ONLY along the outer lower rim (never muddying the center)
  float rimFactor = smoothstep(0.85, 0.12, ndotv);
  float dBlue = (h - 0.065) / 0.075;
  float blueZone = exp(-(dBlue * dBlue)) * (0.45 + 0.55 * rimFactor);
  // 2. Dark translucent inner vapor cone just above the wick (shows semi-hollow flame heart)
  float dVapor = (h - 0.19) / 0.13;
  float innerVapor = exp(-(dVapor * dVapor)) * smoothstep(0.32, 0.92, ndotv);
  // 3. Incandescent yellow-white luminous soot mantle (middle & upper body)
  float hotCore = smoothstep(0.20, 0.48, h) * (1.0 - smoothstep(0.70, 0.98, h)) * pow(ndotv, 0.75);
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
  col += vec3(0.12, 0.06, 0.01) * shimmer * smoothstep(0.40, 0.95, h);

  // Soft atmospheric edge & tip feathering so the flame never looks like a solid plastic droplet
  float edgeFeather = pow(smoothstep(0.02, 0.64, ndotv), 1.15);
  float baseFade = smoothstep(0.0, 0.05, h);
  float tipFade = 1.0 - smoothstep(0.74, 1.0, h);
  float hollowAlpha = 1.0 - innerVapor * 0.42;
  float alpha = clamp(edgeFeather * baseFade * (0.22 + 0.78 * tipFade) * hollowAlpha * uOpacity * occVis, 0.0, 0.95);

  gl_FragColor = vec4(col, alpha);
}
`;

function buildTeardropFlameGeometry(height: number, maxRadius: number): LatheGeometry {
  const pts: Vector2[] = [];
  const segs = 28;
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const y = t * height;
    const r = Math.max(0.002, maxRadius * Math.sin(Math.PI * Math.pow(t, 0.62)) * (1 - 0.46 * t));
    pts.push(new Vector2(r, y));
  }
  // Keep LatheGeometry's native analytically welded seam normals across phi = 0 / 2*PI
  // (calling computeVertexNormals() afterwards splits the seam into a visible meridian crease).
  return new LatheGeometry(pts, 32);
}

export function createVolumetricCandleFlame(
  heightCm: number,
  maxRadiusCm: number,
  options?: { includeLight?: boolean; renderOrderBase?: number },
): VolumetricCandleFlameHandle {
  const ro = options?.renderOrderBase ?? 2;
  const group = new Group();
  group.name = 'VolumetricCandleFlame';

  const coreMat = new ShaderMaterial({
    vertexShader: FLAME_VERTEX_SHADER,
    fragmentShader: FLAME_FRAGMENT_SHADER,
    transparent: true,
    depthWrite: false,
    side: FrontSide,
    toneMapped: false,
    clipping: true,
    uniforms: {
      uTime: { value: 0 },
      uHeight: { value: heightCm },
      uSwayAmp: { value: 0.14 },
      uLeanX: { value: 0.0 },
      uOpacity: { value: 1.0 },
      uIsHalo: { value: 0.0 },
      uPvlSpatialOccA: { value: new Vector4(0, 1, 0, 1) },
      uPvlSpatialOccB: { value: new Vector4(0, 0, 0, 0) },
    },
  });

  const haloMat = new ShaderMaterial({
    vertexShader: FLAME_VERTEX_SHADER,
    fragmentShader: FLAME_FRAGMENT_SHADER,
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    side: FrontSide,
    toneMapped: false,
    clipping: true,
    uniforms: {
      uTime: { value: 0 },
      uHeight: { value: heightCm * 1.18 },
      uSwayAmp: { value: 0.16 },
      uLeanX: { value: 0.0 },
      uOpacity: { value: 1.0 },
      uIsHalo: { value: 1.0 },
      uPvlSpatialOccA: { value: new Vector4(0, 1, 0, 1) },
      uPvlSpatialOccB: { value: new Vector4(0, 0, 0, 0) },
    },
  });

  const coreMesh = new Mesh(buildTeardropFlameGeometry(heightCm, maxRadiusCm), coreMat);
  coreMesh.position.set(0, 0.02, 0);
  coreMesh.renderOrder = ro + 1;

  const haloMesh = new Mesh(buildTeardropFlameGeometry(heightCm * 1.18, maxRadiusCm * 1.62), haloMat);
  haloMesh.position.set(0, -0.08, 0);
  haloMesh.renderOrder = ro;

  group.add(haloMesh, coreMesh);

  // Local short-range warm candlelight illuminating brass saucer, molten wax cup & nearby chrome rod (zero shadow map cost)
  const light = new PointLight(0xffb454, options?.includeLight === false ? 0 : 12.5, 22, 1.8);
  light.position.set(0, heightCm * 0.45, 0);
  light.castShadow = false;
  if (options?.includeLight !== false) {
    group.add(light);
  }

  let lightEnabled = options?.includeLight !== false;
  let baseOpacity = 1.0;

  const setPhase = (timeSec: number, swayStrength = 1.0): number => {
    const t = Number.isFinite(timeSec) ? timeSec : 0;
    const s = Math.max(0, Math.min(1.5, swayStrength));
    coreMat.uniforms.uTime!.value = t;
    haloMat.uniforms.uTime!.value = t;
    coreMat.uniforms.uSwayAmp!.value = 0.14 * s;
    haloMat.uniforms.uSwayAmp!.value = 0.16 * s;
    const breath =
      s > 1e-4 ? 1.0 + 0.065 * Math.sin(t * 5.2) + 0.035 * Math.sin(t * 11.9) : 1.0;
    if (lightEnabled) {
      light.intensity = 12.5 * breath * baseOpacity;
    }
    return breath;
  };

  const setDragTilt = (tiltXCm: number) => {
    const clamped = Number.isFinite(tiltXCm) ? Math.max(-0.85, Math.min(0.85, tiltXCm)) : 0;
    coreMat.uniforms.uLeanX!.value = clamped;
    haloMat.uniforms.uLeanX!.value = clamped * 1.08;
  };

  const setOpacity = (opacity: number) => {
    baseOpacity = Math.max(0, Math.min(1, Number.isFinite(opacity) ? opacity : 1));
    coreMat.uniforms.uOpacity!.value = baseOpacity;
    haloMat.uniforms.uOpacity!.value = baseOpacity;
    if (lightEnabled) {
      light.intensity = 12.5 * baseOpacity;
    }
  };

  const setLightEnabled = (enabled: boolean) => {
    lightEnabled = enabled;
    light.intensity = enabled ? 12.5 * baseOpacity : 0;
  };

  return {
    group,
    light,
    setPhase,
    setDragTilt,
    setOpacity,
    setLightEnabled,
    dispose: () => {
      disposeObject(group);
    },
  };
}

/**
 * Computes the deterministic horizontal candle flame sway offset (cm) at a given wall-clock time,
 * matching the vertex shader's buoyancy wave so the GPU screen-aperture shader sways in lockstep
 * without CPU texture repainting!
 */
export function computeCandleFlameSwayCm(timeSec: number): number {
  if (!Number.isFinite(timeSec)) return 0;
  const p1 = timeSec * 3.1 - 1.4;
  const p2 = timeSec * 7.3 - 2.4;
  const p3 = timeSec * 12.7 - 3.4;
  return (Math.sin(p1) * 0.58 + Math.sin(p2) * 0.28 + Math.sin(p3) * 0.14) * 0.075;
}

/**
 * Calibrates paraffin wax cylinder material with warm single-pass subsurface top-translucency
 * (inspired by `physicalMaterials.json` `paraffin-wax`: subsurfaceWeight 0.65, IOR 1.44)
 * without triggering a costly extra transmission render pass.
 */
export function createParaffinWaxMaterial(): MeshPhysicalMaterial {
  const waxSpec = getPhysicalMaterial('paraffin-wax');

  let waxAlbedoTex: CanvasTexture | null = null;
  let waxEmissiveTex: CanvasTexture | null = null;
  if (typeof document !== 'undefined') {
    const makeGradTex = (stops: Array<[number, string]>): CanvasTexture => {
      const c = document.createElement('canvas');
      c.width = 16;
      c.height = 128;
      const ctx = c.getContext('2d');
      if (ctx) {
        const g = ctx.createLinearGradient(0, 0, 0, 128);
        for (const [pos, col] of stops) g.addColorStop(pos, col);
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, 16, 128);
      }
      const tex = new CanvasTexture(c);
      tex.colorSpace = SRGBColorSpace;
      tex.needsUpdate = true;
      return tex;
    };

    waxAlbedoTex = makeGradTex([
      [0.0, '#fff9eb'],
      [0.14, '#ffecd0'],
      [0.36, '#f9f1e2'],
      [0.72, '#f2e8d7'],
      [1.0, '#ebe0cc'],
    ]);
    // Warm subsurface scattered candlelight penetrating the upper ~36% of translucent paraffin wax
    waxEmissiveTex = makeGradTex([
      [0.0, '#ffc15c'],
      [0.09, '#fb8c2c'],
      [0.24, '#bf4e16'],
      [0.40, '#441807'],
      [0.56, '#120703'],
      [1.0, '#050201'],
    ]);
  }

  return new MeshPhysicalMaterial({
    color: waxAlbedoTex ? 0xffffff : new Color(waxSpec.baseColor),
    ...(waxAlbedoTex ? { map: waxAlbedoTex } : {}),
    ...(waxEmissiveTex
      ? {
          emissive: new Color(0xffb454),
          emissiveMap: waxEmissiveTex,
          emissiveIntensity: 0.92,
        }
      : {}),
    roughness: 0.38,
    metalness: 0.0,
    ior: waxSpec.ior,
    clearcoat: 0.28,
    clearcoatRoughness: 0.24,
    sheen: 0.48,
    sheenColor: new Color(0xffe8c4),
    sheenRoughness: 0.42,
    envMapIntensity: PHYSICAL_MATERIAL_GUARDRAILS.dielectricEnvMapIntensity,
  });
}

// ---------------------------------------------------------------------------
// 3. Center-Hot Luminous Optical Ray Material (Single-Pass, Zero Bloom Pass)
// ---------------------------------------------------------------------------

const RAY_BEAM_VERTEX = /* glsl */ `
varying vec3 vNormalWorld;
varying vec3 vViewDirWorld;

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

const RAY_BEAM_FRAGMENT = /* glsl */ `
precision highp float;

uniform vec3 uColor;
uniform float uOpacity;
uniform float uCoreBoost;

varying vec3 vNormalWorld;
varying vec3 vViewDirWorld;

void main() {
  float ndotv = clamp(abs(dot(normalize(vNormalWorld), normalize(vViewDirWorld))), 0.0, 1.0);
  // Incandescent center axis fading smoothly into vivid saturated outer halo
  float core = pow(ndotv, 1.9) * uCoreBoost;
  vec3 col = mix(uColor, vec3(1.0, 0.99, 0.96), clamp(core, 0.0, 0.68));
  float alpha = smoothstep(0.08, 0.42, ndotv) * uOpacity;
  gl_FragColor = vec4(col, alpha);
}
`;

/**
 * Single-pass luminous optical beam shader supporting both regular Mesh and InstancedMesh.
 * Renders a crisp white-hot core surrounded by rich saturated color so rays glow like real
 * optical laser paths on darkroom classroom displays without expensive post-processing Bloom.
 */
export function createLuminousRayMaterial(
  colorHex: number,
  opacity = 1.0,
  coreBoost = 0.56,
): ShaderMaterial {
  return new ShaderMaterial({
    vertexShader: RAY_BEAM_VERTEX,
    fragmentShader: RAY_BEAM_FRAGMENT,
    transparent: true,
    depthWrite: false,
    toneMapped: false,
    uniforms: {
      uColor: { value: new Color(colorHex) },
      uOpacity: { value: opacity },
      uCoreBoost: { value: coreBoost },
    },
  });
}

/**
 * Single-pass volumetric Tyndall light-beam shader (GLSL3) with unified 3D analytical occlusion.
 *
 * Uses the exact same `occluderTransmittance(y, z, aa)` SDF derived from `ONE_OCCLUDER_SPEC` as the
 * WebGL2 optical bench screen shader (`screenApertureShader.ts`). Instead of fragile 2D CPU cone-mesh
 * slicing and cut-cap geometry, each fragment maps its 3D lens-local position `(x, y, z)` back to
 * `uOccluderX` via the thin-lens equations so small square cards, off-center "1"-screens, right-side
 * shadows, and collimated beams cast exact 3D shadow channels through the volumetric beam.
 */
const VOLUMETRIC_BEAM_VERTEX = /* glsl */ `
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

const VOLUMETRIC_BEAM_FRAGMENT = /* glsl */ `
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
      // Incident segment (occStartX < p.x <= 0): test strictly at the physical/visual card front face
      // occStartX so oblique beams never pierce through an attached half-card before reaching x = 0.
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
  // for uOccluderMode == 1 (zero discrete sampling spikes, zero grain, exact umbra + penumbra).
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
    // Left-of-lens or attached half-card (uOccluderX <= 0.01) evaluated analytically on the right side (p.x > 0):
    // Rays from lens point (eta, zeta) to p hit the occluder plane at (yCenter + kOcc * (eta - yL), zCenter + kOcc * zeta)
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

void main() {
  if (vWorldPos.y < uBenchTopClipY) discard;
  vec3 viewDir = normalize(vViewDirWorld);
  vec3 norm = normalize(vNormalWorld);
  float rawDot = dot(norm, viewDir);
  if (uFrontOnly > 0.5 && rawDot <= 0.0) discard;
  float occTrans = computeBeamOcclusionTrans(vLocalPos);
  if (occTrans <= 0.002) discard;
  float ndotv = clamp(abs(rawDot), 0.0, 1.0);
  float soft = pow(ndotv, uFresnelPow);
  vec3 col = mix(uColor, vec3(1.0, 0.98, 0.92), soft * 0.24);
  fragColor = vec4(col, soft * uOpacity * occTrans);
}
`;

export interface VolumetricBeamOcclusionUniforms {
  readonly beamKind: 0 | 1 | 2;
  readonly focalLengthCm: number;
  readonly objectDistanceCm: number;
  readonly sourceYCm: number;
  readonly sourceRadiusCm: number;
  readonly lensRadiusCm: number;
  readonly lensOffsetYCm: number;
  readonly occluderMode: number;
  readonly occluderXCm: number;
  readonly occluderVisualXCm: number;
  readonly occluderOffsetYCm: number;
  readonly occluderCardSizeCm: number;
}

export function createVolumetricBeamMaterial(
  colorHex: number,
  opacity: number,
  options?: {
    fresnelPow?: number;
    benchTopClipY?: number;
    frontOnly?: boolean;
  },
): ShaderMaterial {
  return new ShaderMaterial({
    glslVersion: GLSL3,
    vertexShader: VOLUMETRIC_BEAM_VERTEX,
    fragmentShader: VOLUMETRIC_BEAM_FRAGMENT,
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
    blending: AdditiveBlending,
    toneMapped: false,
    uniforms: {
      uColor: { value: new Color(colorHex) },
      uOpacity: { value: opacity },
      uFresnelPow: { value: options?.fresnelPow ?? 1.45 },
      uBenchTopClipY: { value: options?.benchTopClipY ?? -10.25 },
      uFrontOnly: { value: options?.frontOnly ? 1.0 : 0.0 },
      uBeamKind: { value: 1 },
      uFocalLength: { value: 10 },
      uObjectDistance: { value: 25 },
      uSourceY: { value: 0 },
      uSourceRadius: { value: 0 },
      uLensRadius: { value: DEFAULT_LENS_RADIUS_CM },
      uLensOffsetY: { value: 0 },
      uOccluderMode: { value: 0 },
      uOccluderX: { value: 0 },
      uOccluderVisualX: { value: 0 },
      uOccluderOffsetY: { value: 0 },
      uOccluderCardSize: { value: DEFAULT_OCCLUDER_CARD_SIZE_CM },
    },
  });
}

export function syncVolumetricBeamMaterial(
  mat: ShaderMaterial,
  params: VolumetricBeamOcclusionUniforms,
  opacity?: number,
): void {
  if (opacity !== undefined) {
    mat.uniforms.uOpacity!.value = opacity;
  }
  mat.uniforms.uBeamKind!.value = params.beamKind;
  mat.uniforms.uFocalLength!.value = params.focalLengthCm;
  mat.uniforms.uObjectDistance!.value = params.objectDistanceCm;
  mat.uniforms.uSourceY!.value = params.sourceYCm;
  mat.uniforms.uSourceRadius!.value = params.sourceRadiusCm;
  mat.uniforms.uLensRadius!.value = params.lensRadiusCm;
  mat.uniforms.uLensOffsetY!.value = params.lensOffsetYCm;
  mat.uniforms.uOccluderMode!.value = params.occluderMode;
  mat.uniforms.uOccluderX!.value = params.occluderXCm;
  mat.uniforms.uOccluderVisualX!.value = params.occluderVisualXCm;
  mat.uniforms.uOccluderOffsetY!.value = params.occluderOffsetYCm;
  mat.uniforms.uOccluderCardSize!.value = params.occluderCardSizeCm;
}

// ---------------------------------------------------------------------------
// 4. Precision Crown Glass Calibration (Dispersion + MgF2 AR Coating + Ground Edge)
// ---------------------------------------------------------------------------

/**
 * Enhances a Three.js MeshPhysicalMaterial optical glass lens with physically calibrated
 * SCHOTT N-BK7 parameters from `src/design/physicalMaterials.json` (IOR 1.517, Abbe dispersion 0.31)
 * plus narrow-band magnesium-fluoride anti-reflective coating iridescence (emerald-violet camera lens sheen).
 */
export function enhanceOpticalLensGlassMaterial(
  mat: MeshPhysicalMaterial,
  qualityTier: 'high' | 'balanced' | 'safe' = 'balanced',
): void {
  const glassSpec = getPhysicalMaterial('optical-glass');
  mat.ior = glassSpec.ior;
  mat.roughness = glassSpec.roughness;
  mat.clearcoat = 1.0;
  mat.clearcoatRoughness = glassSpec.coatRoughness;
  mat.thickness = Math.max(mat.thickness || 0, 1.5);
  mat.attenuationColor.setHex(0xd8f3ff);
  mat.attenuationDistance = 7.0;
  mat.envMapIntensity = Math.max(PHYSICAL_MATERIAL_GUARDRAILS.transmissiveEnvMapIntensity, 1.55);
  // Narrow-band MgF2 anti-reflective coating (115-165 nm catches diagnostic emerald/cyan-violet reflection
  // at grazing studio angles just like coated camera & laboratory objective lenses).
  mat.iridescence = qualityTier === 'safe' ? 0.0 : 0.48;
  mat.iridescenceIOR = 1.38;
  const iridMat = mat as MeshPhysicalMaterial & {
    iridescenceThicknessMinimum?: number;
    iridescenceThicknessMaximum?: number;
  };
  iridMat.iridescenceThicknessMinimum = 115;
  iridMat.iridescenceThicknessMaximum = 165;
  // Real Abbe chromatic dispersion on high/balanced tiers (Three.js r187 native)
  mat.dispersion = qualityTier === 'high' ? glassSpec.dispersion : qualityTier === 'balanced' ? 0.22 : 0.0;
}

/**
 * Builds a subtle frosted ground-glass rim cylinder ring hugging the perimeter of a biconvex lens
 * (tucked cleanly inside the anodized lens barrel with zero protruding edge overlap).
 */
export function createGroundGlassEdgeMesh(radiusCm: number, halfEdgeCm = 0.14): Mesh {
  const tubeR = Math.max(0.07, Math.min(0.14, halfEdgeCm * 0.78));
  const geo = new TorusGeometry(Math.max(0.5, radiusCm - 0.06), tubeR, 12, 64);
  geo.rotateY(Math.PI / 2);
  const mat = new MeshPhysicalMaterial({
    color: 0xe0f2fe,
    emissive: new Color(0x38bdf8),
    emissiveIntensity: 0.16,
    roughness: 0.36,
    metalness: 0.04,
    transparent: true,
    opacity: 0.62,
    clearcoat: 0.55,
    clearcoatRoughness: 0.18,
    depthWrite: false,
  });
  const mesh = new Mesh(geo, mat);
  mesh.name = 'Lens_GroundGlassEdge';
  return mesh;
}

// ---------------------------------------------------------------------------
// 5. High-Resolution Deterministic Anatomical Eyeball Textures (Mode B & C)
// ---------------------------------------------------------------------------

export interface AnatomicalEyeTextures {
  readonly irisMap: CanvasTexture | null;
  readonly retinaMap: CanvasTexture | null;
  readonly scleraMap: CanvasTexture | null;
  dispose: () => void;
}

export function createAnatomicalEyeTextures(): AnatomicalEyeTextures {
  if (typeof document === 'undefined') {
    return { irisMap: null, retinaMap: null, scleraMap: null, dispose: () => {} };
  }

  // 1. Radial iris stroma texture (512x512, maps cleanly onto RingGeometry UV [0..1] around center (0.5,0.5))
  const irisCanvas = document.createElement('canvas');
  irisCanvas.width = 512;
  irisCanvas.height = 512;
  const ictx = irisCanvas.getContext('2d');
  if (ictx) {
    const cx = 256;
    const cy = 256;
    const baseGrad = ictx.createRadialGradient(cx, cy, 85, cx, cy, 256);
    baseGrad.addColorStop(0.0, '#14263d');
    baseGrad.addColorStop(0.18, '#9a6b32'); // golden-amber peripupillary collarette
    baseGrad.addColorStop(0.36, '#2e5c82'); // steel-blue stroma
    baseGrad.addColorStop(0.80, '#1c3e5e');
    baseGrad.addColorStop(0.94, '#0f2033'); // dark limbal ring
    baseGrad.addColorStop(1.0, '#0a1522');
    ictx.fillStyle = baseGrad;
    ictx.fillRect(0, 0, 512, 512);

    // Deterministic radial iris crypt fibers
    let seed = 0x3a91e5b7;
    const rand = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    for (let i = 0; i < 240; i++) {
      const ang = (i / 240) * Math.PI * 2 + (rand() - 0.5) * 0.02;
      const r0 = 96 + rand() * 32;
      const r1 = 200 + rand() * 44;
      const light = rand() > 0.42;
      ictx.strokeStyle = light
        ? `rgba(176, 214, 242, ${(0.09 + rand() * 0.16).toFixed(3)})`
        : `rgba(12, 26, 46, ${(0.16 + rand() * 0.22).toFixed(3)})`;
      ictx.lineWidth = 1.0 + rand() * 2.2;
      ictx.beginPath();
      ictx.moveTo(cx + Math.cos(ang) * r0, cy + Math.sin(ang) * r0);
      const midAng = ang + (rand() - 0.5) * 0.06;
      ictx.quadraticCurveTo(
        cx + Math.cos(midAng) * ((r0 + r1) * 0.5),
        cy + Math.sin(midAng) * ((r0 + r1) * 0.5),
        cx + Math.cos(ang) * r1,
        cy + Math.sin(ang) * r1,
      );
      ictx.stroke();
    }
  }
  const irisMap = new CanvasTexture(irisCanvas);
  irisMap.colorSpace = SRGBColorSpace;
  irisMap.anisotropy = 8;
  irisMap.needsUpdate = true;

  // 2. Retinal vascular fundus texture (512x512, mapped onto LatheGeometry spherical UVs).
  //    Coordinate mapping for `buildEyeballShellGeo` + CanvasTexture(flipY = true):
  //      - uv.y = 0 (posterior pole / optical-axis macula-fovea) -> canvasY = 512 (BOTTOM)
  //      - uv.y = 1 (anterior ora serrata / behind ciliary body)  -> canvasY = 0   (TOP)
  //      - uv.x = 0 (inferior cutaway rim, where optic nerve exits at y = -1.75) -> canvasX = 0
  //      - uv.x = 0.5 (deep medial posterior wall, z = -R)                       -> canvasX = 256
  //      - uv.x = 1.0 (superior cutaway rim, y = +R, z = 0)                      -> canvasX = 512
  const retCanvas = document.createElement('canvas');
  retCanvas.width = 512;
  retCanvas.height = 512;
  const rctx = retCanvas.getContext('2d');
  if (rctx) {
    // Rich warm-coral posterior pole fading to deeper maroon toward the anterior ora serrata
    const rGrad = rctx.createLinearGradient(0, 0, 0, 512);
    rGrad.addColorStop(0.0, '#3a140f'); // anterior ora serrata (behind ciliary body)
    rGrad.addColorStop(0.45, '#531d16'); // mid-equatorial fundus
    rGrad.addColorStop(0.82, '#69271c'); // posterior pole
    rGrad.addColorStop(1.0, '#782e20'); // macula / fovea pole
    rctx.fillStyle = rGrad;
    rctx.fillRect(0, 0, 512, 512);

    // Subtle anatomical luteal macula halo around the posterior optical-axis pole (canvasY near 512).
    // Note: the central fovea itself is an avascular zone (FAZ) — vessels arch around it!
    const maculaBand = rctx.createLinearGradient(0, 442, 0, 512);
    maculaBand.addColorStop(0.0, 'rgba(235, 168, 86, 0.0)');
    maculaBand.addColorStop(0.58, 'rgba(220, 140, 68, 0.16)');
    maculaBand.addColorStop(0.88, 'rgba(248, 186, 98, 0.30)');
    maculaBand.addColorStop(1.0, 'rgba(252, 202, 118, 0.36)');
    rctx.fillStyle = maculaBand;
    rctx.fillRect(0, 442, 512, 70);

    // Optic disc (blind spot) sits at the inferior-posterior optic-nerve exit (u ~ 0.04, v ~ 0.115 -> y ~ 453)
    const discX = 22;
    const discY = 453;
    const discGlow = rctx.createRadialGradient(discX, discY, 4, discX, discY, 40);
    discGlow.addColorStop(0.0, 'rgba(246, 214, 152, 0.52)');
    discGlow.addColorStop(0.45, 'rgba(218, 148, 96, 0.24)');
    discGlow.addColorStop(1.0, 'rgba(110, 40, 28, 0.0)');
    rctx.fillStyle = discGlow;
    rctx.fillRect(0, 400, 96, 108);

    // Retinal central arterioles & venules radiating from the optic disc, arching gracefully around
    // the avascular fovea (canvasY > 482) toward the posterior wall & equator, and fading out before
    // the anterior hemisphere (never appearing behind the crystalline lens / ciliary body!).
    const drawArcuateVessel = (
      pts: ReadonlyArray<readonly [number, number]>,
      width: number,
      isVein: boolean,
    ) => {
      if (pts.length < 2) return;
      rctx.save();
      rctx.lineCap = 'round';
      rctx.lineJoin = 'round';
      for (let i = 0; i < pts.length - 1; i++) {
        const [x0, y0] = pts[i]!;
        const [x1, y1] = pts[i + 1]!;
        const frac = i / Math.max(1, pts.length - 1);
        const alpha = (isVein ? 0.34 : 0.44) * (1 - frac * 0.65);
        rctx.strokeStyle = isVein
          ? `rgba(128, 22, 28, ${alpha.toFixed(3)})`
          : `rgba(196, 48, 38, ${alpha.toFixed(3)})`;
        rctx.lineWidth = Math.max(0.9, width * (1 - frac * 0.62));
        rctx.beginPath();
        rctx.moveTo(x0, y0);
        rctx.lineTo(x1, y1);
        rctx.stroke();
      }
      rctx.restore();
    };

    const drawBranch = (
      x0: number,
      y0: number,
      angle: number,
      len: number,
      width: number,
      depth: number,
      isVein: boolean,
    ) => {
      if (depth <= 0 || len < 14 || y0 < 235) return;
      const x1 = x0 + Math.cos(angle) * len;
      // Keep vessels strictly away from the central avascular fovea (y > 480) and anterior lens (y < 215)
      const y1 = Math.max(215, Math.min(476, y0 + Math.sin(angle) * len));
      const cx1 = (x0 + x1) * 0.5 + Math.sin(angle) * len * 0.14;
      const cy1 = (y0 + y1) * 0.5 - Math.cos(angle) * len * 0.14;
      const alpha = (isVein ? 0.24 : 0.32) * (depth / 3);
      rctx.strokeStyle = isVein
        ? `rgba(128, 22, 28, ${alpha.toFixed(3)})`
        : `rgba(192, 46, 36, ${alpha.toFixed(3)})`;
      rctx.lineWidth = Math.max(0.8, width);
      rctx.lineCap = 'round';
      rctx.beginPath();
      rctx.moveTo(x0, y0);
      rctx.quadraticCurveTo(cx1, cy1, x1, y1);
      rctx.stroke();
      drawBranch(x1, y1, angle + 0.38, len * 0.66, width * 0.65, depth - 1, isVein);
      drawBranch(x1, y1, angle - 0.32, len * 0.64, width * 0.65, depth - 1, isVein);
    };

    // Major superior & posterior vascular arcades originating from optic disc (22, 453)
    const arcades: Array<{ pts: ReadonlyArray<readonly [number, number]>; w: number; vein: boolean }> = [
      // Superior temporal/nasal main arcade sweeping across posterior wall above the macula
      { pts: [[22, 453], [88, 434], [176, 404], [276, 378], [368, 364], [442, 370]], w: 3.1, vein: false },
      { pts: [[22, 455], [96, 440], [190, 414], [292, 392], [384, 384], [454, 396]], w: 3.4, vein: true },
      // Mid-posterior arcade arching gently above the avascular fovea
      { pts: [[22, 452], [86, 458], [164, 456], [246, 446], [326, 436], [398, 440]], w: 2.5, vein: false },
      { pts: [[22, 456], [92, 464], [178, 464], [262, 456], [344, 448], [412, 454]], w: 2.6, vein: true },
      // Inferior-equatorial branch sweeping toward mid-posterior periphery
      { pts: [[22, 450], [64, 402], [116, 352], [174, 314], [234, 290]], w: 2.4, vein: false },
      { pts: [[22, 448], [52, 394], [94, 340], [142, 298], [188, 272]], w: 2.6, vein: true },
      // Upper rim arcade
      { pts: [[22, 451], [114, 412], [220, 356], [322, 316], [408, 294]], w: 2.1, vein: false },
    ];
    for (const arc of arcades) {
      drawArcuateVessel(arc.pts, arc.w, arc.vein);
      // Secondary capillary twigs branching off the mid-arcades toward the posterior equator
      const mid = arc.pts[2];
      const far = arc.pts[3];
      if (mid) drawBranch(mid[0], mid[1], -0.92, 44, arc.w * 0.58, 2, arc.vein);
      if (far) drawBranch(far[0], far[1], -0.58, 38, arc.w * 0.52, 2, arc.vein);
    }
  }
  const retinaMap = new CanvasTexture(retCanvas);
  retinaMap.colorSpace = SRGBColorSpace;
  retinaMap.wrapS = ClampToEdgeWrapping;
  retinaMap.wrapT = ClampToEdgeWrapping;
  retinaMap.anisotropy = 8;
  retinaMap.needsUpdate = true;

  // 3. Organic sclera texture (256x256, warm porcelain ivory posterior fading slightly cooler near anterior limbus)
  //    canvasY = 0 -> anterior limbus (uv.y = 1), canvasY = 256 -> posterior pole (uv.y = 0)
  const scCanvas = document.createElement('canvas');
  scCanvas.width = 256;
  scCanvas.height = 256;
  const sctx = scCanvas.getContext('2d');
  if (sctx) {
    const sGrad = sctx.createLinearGradient(0, 0, 0, 256);
    sGrad.addColorStop(0.0, '#e2e6ec'); // anterior limbus porcelain tint
    sGrad.addColorStop(0.35, '#ece8e2');
    sGrad.addColorStop(1.0, '#e8e2db'); // posterior sclera
    sctx.fillStyle = sGrad;
    sctx.fillRect(0, 0, 256, 256);

    sctx.strokeStyle = 'rgba(185, 86, 86, 0.09)';
    sctx.lineWidth = 0.9;
    for (let i = 0; i < 14; i++) {
      const x = (i / 14) * 256;
      sctx.beginPath();
      sctx.moveTo(x, 256);
      sctx.bezierCurveTo(x + 10, 212, x - 12, 174, x + 6, 134 + (i % 4) * 12);
      sctx.stroke();
    }
  }
  const scleraMap = new CanvasTexture(scCanvas);
  scleraMap.colorSpace = SRGBColorSpace;
  scleraMap.wrapS = RepeatWrapping;
  scleraMap.wrapT = ClampToEdgeWrapping;
  scleraMap.needsUpdate = true;

  return {
    irisMap,
    retinaMap,
    scleraMap,
    dispose: () => {
      irisMap.dispose();
      retinaMap.dispose();
      scleraMap.dispose();
    },
  };
}

// ---------------------------------------------------------------------------
// 6. Micro-Surface PBR Calibration & Blender Precision Bench GLB Loader
// ---------------------------------------------------------------------------

/**
 * Applies subtle deterministic satin-metal and baked-enamel micro-surface bump calibration
 * to optical-bench materials without mutating transparent, emissive, or GLB-ORM-baked materials.
 *
 * Intentionally avoids `anisotropy` (which requires vertex tangents and produces NaN speckles +
 * transmissive mipmap black blocks on non-tangent GLB meshes) and avoids high-contrast striped
 * roughness maps on curved lathed cylinders.
 */
export function applyBenchMicroSurfaceMaps(root: Object3D, microMaps: LabMicroSurfaceMaps): void {
  const seen = new Set<MeshStandardMaterial>();
  root.traverse((obj) => {
    if (!(obj instanceof Mesh)) return;
    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
    for (const mat of mats) {
      if (!(mat instanceof MeshStandardMaterial) || seen.has(mat)) continue;
      seen.add(mat);
      if (mat.transparent || mat.map) continue;
      if ('transmission' in mat && typeof (mat as MeshPhysicalMaterial).transmission === 'number' && (mat as MeshPhysicalMaterial).transmission > 0) {
        continue;
      }
      if (mat.metalness >= 0.55) {
        if (!mat.normalMap) {
          mat.bumpMap = microMaps.brushedBump;
          mat.bumpScale = 0.0045;
        }
        mat.envMapIntensity = Math.max(mat.envMapIntensity, PHYSICAL_MATERIAL_GUARDRAILS.metallicEnvMapIntensity);
      } else if (mat.roughness < 0.75) {
        if (!mat.normalMap) {
          mat.bumpMap = microMaps.enamelBump;
          mat.bumpScale = 0.006;
        }
        mat.envMapIntensity = Math.max(mat.envMapIntensity, PHYSICAL_MATERIAL_GUARDRAILS.dielectricEnvMapIntensity);
      }
      mat.needsUpdate = true;
    }
  });
}

export interface PrecisionBenchGlbParts {
  readonly endPedestalLeft: Object3D | null;
  readonly endPedestalRight: Object3D | null;
  readonly carriageBaseTemplate: Object3D | null;
  readonly lensMountTemplate: Object3D | null;
  readonly candleTopCapTemplate: Object3D | null;
  readonly candleSaucerTemplate: Object3D | null;
  readonly screenClampTemplate: Object3D | null;
  readonly rawRoot: Group;
  dispose: () => void;
}

/**
 * Asynchronously loads the Blender 4.5 parametric optical-bench precision hardware GLB
 * (supporting both dev/dist URLs and offline `pvl-gz-asset:` payloads).
 */
export function loadOpticalBenchPrecisionGlb(
  glbUrl: string,
  onReady: (parts: PrecisionBenchGlbParts) => void,
  onError?: (err: unknown) => void,
): void {
  const loader = createStudioGltfLoader();
  loadStudioGltf(
    loader,
    glbUrl,
    (gltf) => {
      const rawRoot = gltf.scene;
      // Ensure shadows & PBR calibration across all Blender-exported hardware meshes
      rawRoot.traverse((obj) => {
        if (obj instanceof Mesh) {
          obj.castShadow = true;
          obj.receiveShadow = true;
          const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
          for (const m of mats) {
            if (m instanceof MeshStandardMaterial) {
              m.envMapIntensity =
                m.metalness >= 0.5
                  ? PHYSICAL_MATERIAL_GUARDRAILS.metallicEnvMapIntensity
                  : PHYSICAL_MATERIAL_GUARDRAILS.dielectricEnvMapIntensity;
              if (m.roughnessMap) m.roughnessMap.colorSpace = NoColorSpace;
              if (m.normalMap) m.normalMap.colorSpace = NoColorSpace;
              if (m.aoMap) m.aoMap.colorSpace = NoColorSpace;
              m.needsUpdate = true;
            }
          }
        }
      });

      const parts: PrecisionBenchGlbParts = {
        endPedestalLeft: rawRoot.getObjectByName('Bench_EndPedestal_L') ?? null,
        endPedestalRight: rawRoot.getObjectByName('Bench_EndPedestal_R') ?? null,
        carriageBaseTemplate: rawRoot.getObjectByName('Bench_Carriage_Template') ?? null,
        lensMountTemplate: rawRoot.getObjectByName('Bench_LensMount_Template') ?? null,
        candleTopCapTemplate: rawRoot.getObjectByName('Bench_CandleTopCap_Template') ?? null,
        candleSaucerTemplate: rawRoot.getObjectByName('Bench_CandleSaucer_Template') ?? null,
        screenClampTemplate: rawRoot.getObjectByName('Bench_ScreenClamp_Template') ?? null,
        rawRoot,
        dispose: () => {
          disposeObject(rawRoot);
        },
      };
      onReady(parts);
    },
    (err) => {
      onError?.(err);
    },
  );
}
