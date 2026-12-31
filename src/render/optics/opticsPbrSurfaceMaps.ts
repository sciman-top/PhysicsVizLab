/**
 * Photorealistic PBR micro-surface maps, backlit paraffin-wax SSS material,
 * tangent-gated metallic anisotropy calibration, and CNC-chamfered hardware
 * geometry helpers for the Convex Lens 3D Laboratory.
 */

import {
  CanvasTexture,
  CatmullRomCurve3,
  ClampToEdgeWrapping,
  Color,
  CylinderGeometry,
  ExtrudeGeometry,
  Float32BufferAttribute,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  NoColorSpace,
  RepeatWrapping,
  Shape,
  SphereGeometry,
  SRGBColorSpace,
  TubeGeometry,
  Vector3,
  type Object3D,
  type Texture,
} from 'three';
import { getPhysicalMaterial, PHYSICAL_MATERIAL_GUARDRAILS } from '../../design/materials';
import type { LabMicroSurfaceMaps } from '../studioLookDev';

/**
 * Generates matched tangent-space OpenGL (+Y) normal & roughness maps for the M6 optical
 * breadboard lattice so every countersunk tapped hole catches directional specular highlights
 * from studio rim lighting and warm candlelight.
 */
export function createOpticalTabletopMicroMaps(): {
  normalMap: CanvasTexture;
  roughnessMap: CanvasTexture;
} | null {
  if (typeof document === 'undefined') return null;
  const w = 1024;
  const h = 512;

  const nCanvas = document.createElement('canvas');
  nCanvas.width = w;
  nCanvas.height = h;
  const nCtx = nCanvas.getContext('2d');

  const rCanvas = document.createElement('canvas');
  rCanvas.width = w;
  rCanvas.height = h;
  const rCtx = rCanvas.getContext('2d');
  if (!nCtx || !rCtx) return null;

  const nImg = nCtx.createImageData(w, h);
  const nData = nImg.data;
  for (let i = 0; i < w * h; i++) {
    const o = i * 4;
    nData[o] = 128;
    nData[o + 1] = 128;
    nData[o + 2] = 255;
    nData[o + 3] = 255;
  }

  rCtx.fillStyle = 'rgb(144, 144, 144)';
  rCtx.fillRect(0, 0, w, h);

  let seed = 0x73c91a45;
  const nextRand = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let i = 0; i < 650; i++) {
    const rx = nextRand() * w;
    const ry = nextRand() * h;
    const rw = 24 + nextRand() * 96;
    const v = 132 + Math.floor(nextRand() * 26);
    rCtx.fillStyle = `rgba(${v},${v},${v},0.32)`;
    rCtx.fillRect(rx, ry, rw, 1);
  }

  // Analytic conical countersunk M6 hole normal gradient (-dh/dx, -dh/dy, 1) — zero quadrant arc seams
  const stepX = 28;
  const stepY = 28;
  const rInner = 2.0;
  const rOuter = 4.2;
  const rSpan = rOuter - rInner;
  const pad = 5;
  for (let py = 72; py < h - 56; py += stepY) {
    const dy = (py - h * 0.5) / (h * 0.42);
    for (let px = 48; px < w - 48; px += stepX) {
      const dx = (px - w * 0.5) / (w * 0.44);
      const radialFade = Math.max(0, 1 - (dx * dx * 0.86 + dy * dy * 1.18));
      if (radialFade <= 0.05) continue;

      const x0 = Math.max(0, px - pad);
      const x1 = Math.min(w - 1, px + pad);
      const y0 = Math.max(0, py - pad);
      const y1 = Math.min(h - 1, py + pad);
      for (let iy = y0; iy <= y1; iy++) {
        const oy = iy - py;
        for (let ix = x0; ix <= x1; ix++) {
          const ox = ix - px;
          const r = Math.hypot(ox, oy);
          if (r <= rInner || r >= rOuter) continue;
          // Smooth beveled countersink slope profile peaking at mid-chamfer
          const t = (r - rInner) / rSpan;
          const slope = Math.sin(t * Math.PI) * 0.72 * radialFade;
          // OpenGL tangent-space (+Y up -> invert canvas dy): chamfer tilts inward toward hole center
          const nx = -(ox / r) * slope;
          const ny = (oy / r) * slope;
          const nz = Math.sqrt(Math.max(0.05, 1 - nx * nx - ny * ny));
          const o = (iy * w + ix) * 4;
          nData[o] = Math.max(0, Math.min(255, Math.round(nx * 127.5 + 128)));
          nData[o + 1] = Math.max(0, Math.min(255, Math.round(ny * 127.5 + 128)));
          nData[o + 2] = Math.max(0, Math.min(255, Math.round(nz * 127.5 + 128)));
        }
      }

      rCtx.strokeStyle = `rgba(86, 86, 86, ${(0.82 * radialFade).toFixed(3)})`;
      rCtx.lineWidth = 1.5;
      rCtx.beginPath();
      rCtx.arc(px, py, 3.1, 0, Math.PI * 2);
      rCtx.stroke();

      rCtx.fillStyle = `rgba(235, 235, 235, ${(0.95 * radialFade).toFixed(3)})`;
      rCtx.beginPath();
      rCtx.arc(px, py, 2.1, 0, Math.PI * 2);
      rCtx.fill();
    }
  }
  nCtx.putImageData(nImg, 0, 0);

  const normalMap = new CanvasTexture(nCanvas);
  normalMap.colorSpace = NoColorSpace;
  normalMap.anisotropy = 8;
  normalMap.needsUpdate = true;

  const roughnessMap = new CanvasTexture(rCanvas);
  roughnessMap.colorSpace = NoColorSpace;
  roughnessMap.anisotropy = 8;
  roughnessMap.needsUpdate = true;

  return { normalMap, roughnessMap };
}

/**
 * Calibrates paraffin wax cylinder material with warm single-pass backlit subsurface scattering
 * (inspired by Three.js SubsurfaceScatteringShader + `physicalMaterials.json` `paraffin-wax`)
 * and hand-poured micro-grain bump/roughness without triggering an extra transmission render pass.
 */
export function createParaffinWaxMaterial(): MeshPhysicalMaterial {
  const waxSpec = getPhysicalMaterial('paraffin-wax');

  let waxAlbedoTex: CanvasTexture | null = null;
  let waxEmissiveTex: CanvasTexture | null = null;
  let waxBumpTex: CanvasTexture | null = null;
  let waxRoughnessTex: CanvasTexture | null = null;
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
      [0.0, '#fff7e4'],
      [0.14, '#ffe6be'],
      [0.36, '#f8eedc'],
      [0.72, '#f0e5d1'],
      [1.0, '#e8dcc6'],
    ]);
    waxEmissiveTex = makeGradTex([
      [0.0, '#ffc966'],
      [0.10, '#ff9432'],
      [0.26, '#c95216'],
      [0.44, '#4c1a07'],
      [0.62, '#140803'],
      [1.0, '#040201'],
    ]);

    const size = 256;
    const bCan = document.createElement('canvas');
    bCan.width = size;
    bCan.height = size;
    const bCtx = bCan.getContext('2d');
    const rCan = document.createElement('canvas');
    rCan.width = size;
    rCan.height = size;
    const rCtx = rCan.getContext('2d');
    if (bCtx && rCtx) {
      const bImg = bCtx.createImageData(size, size);
      const rImg = rCtx.createImageData(size, size);
      for (let y = 0; y < size; y++) {
        const v = y / size;
        const meltWet = Math.max(0, 1 - v / 0.24);
        const pourWave = Math.sin(v * Math.PI * 14) * 0.45 + Math.sin(v * Math.PI * 31 + 1.2) * 0.25;
        for (let x = 0; x < size; x++) {
          const u = x / size;
          const ang = u * Math.PI * 2;
          const drip = Math.sin(ang * 3 + 0.5) * Math.exp(-v * 4.5) * 0.6;
          const micro =
            Math.sin(ang * 11 + v * 23) * 0.35 +
            Math.cos(ang * 19 - v * 37) * 0.25 +
            pourWave * 0.4;
          const bVal = Math.max(0, Math.min(255, Math.round(128 + (micro + drip) * 28)));
          const rBase = 0.44 - meltWet * 0.22 + micro * 0.05;
          const rVal = Math.max(48, Math.min(210, Math.round(rBase * 255)));
          const idx = (y * size + x) * 4;
          bImg.data[idx] = bVal;
          bImg.data[idx + 1] = bVal;
          bImg.data[idx + 2] = bVal;
          bImg.data[idx + 3] = 255;
          rImg.data[idx] = rVal;
          rImg.data[idx + 1] = rVal;
          rImg.data[idx + 2] = rVal;
          rImg.data[idx + 3] = 255;
        }
      }
      bCtx.putImageData(bImg, 0, 0);
      rCtx.putImageData(rImg, 0, 0);
      waxBumpTex = new CanvasTexture(bCan);
      waxBumpTex.colorSpace = NoColorSpace;
      waxBumpTex.wrapS = RepeatWrapping;
      waxBumpTex.wrapT = ClampToEdgeWrapping;
      waxBumpTex.needsUpdate = true;

      waxRoughnessTex = new CanvasTexture(rCan);
      waxRoughnessTex.colorSpace = NoColorSpace;
      waxRoughnessTex.wrapS = RepeatWrapping;
      waxRoughnessTex.wrapT = ClampToEdgeWrapping;
      waxRoughnessTex.needsUpdate = true;
    }
  }

  const waxMat = new MeshPhysicalMaterial({
    color: waxAlbedoTex ? 0xffffff : new Color(waxSpec.baseColor),
    ...(waxAlbedoTex ? { map: waxAlbedoTex } : {}),
    ...(waxEmissiveTex
      ? {
          emissive: new Color(0xffb454),
          emissiveMap: waxEmissiveTex,
          emissiveIntensity: 0.84,
        }
      : {}),
    ...(waxBumpTex ? { bumpMap: waxBumpTex, bumpScale: 0.012 } : {}),
    ...(waxRoughnessTex ? { roughnessMap: waxRoughnessTex } : {}),
    roughness: waxRoughnessTex ? 1.0 : 0.38,
    metalness: 0.0,
    ior: waxSpec.ior,
    clearcoat: 0.32,
    clearcoatRoughness: 0.22,
    sheen: 0.52,
    sheenColor: new Color(0xffe4b5),
    sheenRoughness: 0.40,
    envMapIntensity: PHYSICAL_MATERIAL_GUARDRAILS.dielectricEnvMapIntensity,
  });

  const waxUniforms = {
    uPvlWaxGlow: { value: 1.0 },
    uPvlWaxHeightCm: { value: 3.8 },
  };
  waxMat.userData.pvlWaxUniforms = waxUniforms;
  waxMat.customProgramCacheKey = () => 'pvl-paraffin-wax-sss-v2';
  waxMat.onBeforeCompile = (shader) => {
    shader.uniforms.uPvlWaxGlow = waxUniforms.uPvlWaxGlow;
    shader.uniforms.uPvlWaxHeightCm = waxUniforms.uPvlWaxHeightCm;
    shader.fragmentShader =
      `uniform float uPvlWaxGlow;\nuniform float uPvlWaxHeightCm;\n` +
      shader.fragmentShader.replace(
        '#include <lights_fragment_end>',
        `#include <lights_fragment_end>
      {
        #ifdef USE_MAP
          float pvlWaxTop = clamp(vMapUv.y, 0.0, 1.0);
        #else
          float pvlWaxTop = 0.5;
        #endif
        float pvlDepthCm = (1.0 - pvlWaxTop) * max(0.8, uPvlWaxHeightCm);
        float pvlScatterDepth = exp(-pvlDepthCm * 1.15);
        float pvlNdotV = clamp(abs(dot(normalize(normal), normalize(vViewPosition))), 0.0, 1.0);
        float pvlRimTrans = pow(1.0 - pvlNdotV, 1.65);
        vec3 pvlWarmScatter = mix(vec3(0.96, 0.32, 0.04), vec3(1.0, 0.70, 0.24), pvlScatterDepth);
        reflectedLight.directDiffuse += pvlWarmScatter * pvlScatterDepth * (0.28 + 0.54 * pvlRimTrans) * uPvlWaxGlow;
      }`,
      );
  };

  return waxMat;
}

/** Updates dynamic flame-breathing & physical wax-height uniforms on a paraffin wax SSS material. */
export function syncParaffinWaxMaterial(
  mat: MeshPhysicalMaterial | null | undefined,
  glowIntensity: number,
  waxHeightCm?: number,
): void {
  if (!mat) return;
  const clampedGlow = Math.max(0, glowIntensity);
  if ('emissiveIntensity' in mat) {
    mat.emissiveIntensity = 0.84 * clampedGlow;
  }
  const u = mat.userData.pvlWaxUniforms as
    | { uPvlWaxGlow: { value: number }; uPvlWaxHeightCm: { value: number } }
    | undefined;
  if (u) {
    u.uPvlWaxGlow.value = clampedGlow;
    if (waxHeightCm !== undefined && Number.isFinite(waxHeightCm)) {
      u.uPvlWaxHeightCm.value = Math.max(0.8, waxHeightCm);
    }
  }
}

/**
 * Clones a paraffin wax SSS material with a GLB-baked Cycles `aoMap` while sharing
 * the parent's `pvlWaxUniforms` object so breathing glow & wax height stay in lockstep.
 */
function cloneParaffinWaxWithAo(
  baseMat: MeshPhysicalMaterial,
  aoMap: Texture,
): MeshPhysicalMaterial {
  const capMat = baseMat.clone();
  capMat.aoMap = aoMap;
  capMat.aoMapIntensity = 0.72;
  const sharedUniforms = baseMat.userData.pvlWaxUniforms;
  capMat.userData.pvlWaxUniforms = sharedUniforms;
  capMat.customProgramCacheKey = baseMat.customProgramCacheKey;
  capMat.onBeforeCompile = baseMat.onBeforeCompile;
  return capMat;
}

export interface CandleTopCapMeshEntry {
  readonly geo: Mesh['geometry'];
  readonly localYs: Float32Array;
  readonly localUs: Float32Array;
}

/**
 * Remaps quantized GLB candle-cap UVs onto height-aligned cylinder V-coordinates
 * while preserving the GLB's Cycles-baked `aoMap` via `cloneParaffinWaxWithAo`.
 */
export function prepareCandleTopCapMeshes(
  capInst: Object3D,
  sharedWaxMat: MeshPhysicalMaterial,
  refWaxHeightCm: number,
): {
  entries: CandleTopCapMeshEntry[];
  aoCapMat: MeshPhysicalMaterial | null;
} {
  capInst.updateMatrixWorld(true);
  const invCapMatrix = new Matrix4().copy(capInst.matrixWorld).invert();
  const toCapSpace = new Matrix4();
  const localPt = new Vector3();
  const entries: CandleTopCapMeshEntry[] = [];
  let aoCapMat: MeshPhysicalMaterial | null = null;
  capInst.traverse((obj) => {
    if (!(obj instanceof Mesh)) return;
    const geo = obj.geometry.clone();
    const posAttr = geo.getAttribute('position');
    if (posAttr) {
      toCapSpace.multiplyMatrices(invCapMatrix, obj.matrixWorld);
      const uvArray = new Float32Array(posAttr.count * 2);
      const localYs = new Float32Array(posAttr.count);
      const localUs = new Float32Array(posAttr.count);
      for (let i = 0; i < posAttr.count; i++) {
        localPt.fromBufferAttribute(posAttr, i).applyMatrix4(toCapSpace);
        const u = (Math.atan2(localPt.z, localPt.x) / (Math.PI * 2) + 1) % 1;
        const v = Math.max(0, Math.min(1, 1.0 + localPt.y / refWaxHeightCm));
        localYs[i] = localPt.y;
        localUs[i] = u;
        uvArray[i * 2] = u;
        uvArray[i * 2 + 1] = v;
      }
      geo.setAttribute('uv', new Float32BufferAttribute(uvArray, 2));
      entries.push({ geo, localYs, localUs });
    }
    obj.geometry = geo;
    const origMat = Array.isArray(obj.material) ? obj.material[0] : obj.material;
    const origAo = origMat && 'aoMap' in origMat ? (origMat as MeshStandardMaterial).aoMap : null;
    if (origAo) {
      aoCapMat ??= cloneParaffinWaxWithAo(sharedWaxMat, origAo);
      obj.material = aoCapMat;
    } else {
      obj.material = sharedWaxMat;
    }
  });
  return { entries, aoCapMat };
}

/**
 * Applies multi-class PBR micro-surface calibration (sand-cast iron, lathe-turned brass,
 * satin brushed aluminum, baked enamel) and tangent-gated `anisotropy` to bench hardware.
 */
export function applyBenchMicroSurfaceMaps(root: Object3D, microMaps: LabMicroSurfaceMaps): void {
  const matHasTangent = new Map<MeshStandardMaterial, boolean>();
  root.traverse((obj) => {
    if (!(obj instanceof Mesh)) return;
    const hasTangent = Boolean(obj.geometry?.hasAttribute('tangent'));
    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
    for (const mat of mats) {
      if (!(mat instanceof MeshStandardMaterial)) continue;
      const prev = matHasTangent.get(mat);
      matHasTangent.set(mat, prev === undefined ? hasTangent : prev && hasTangent);
    }
  });

  for (const [mat, allMeshesHaveTangent] of matHasTangent) {
    if (mat.transparent || mat.map) continue;
    if (
      'transmission' in mat &&
      typeof (mat as MeshPhysicalMaterial).transmission === 'number' &&
      (mat as MeshPhysicalMaterial).transmission > 0
    ) {
      continue;
    }

    let dirty = false;
    const nameLower = (mat.name || '').toLowerCase();
    if (mat.metalness >= 0.55) {
      const isCastIron = nameLower.includes('cast') || nameLower.includes('gunmetal') || mat.roughness >= 0.44;
      const isBrass =
        nameLower.includes('brass') ||
        (mat.color.r > 0.55 && mat.color.g > 0.42 && mat.color.b < 0.32);
      const isMirrorChrome = !isCastIron && !isBrass && mat.roughness <= 0.12;

      if (isCastIron) {
        if (!mat.normalMap && mat.bumpMap !== microMaps.castIronBump) {
          mat.bumpMap = microMaps.castIronBump;
          mat.bumpScale = 0.011;
          dirty = true;
        }
        if (!mat.roughnessMap) {
          mat.roughnessMap = microMaps.castIronRoughness;
          mat.roughness = 1.0;
          dirty = true;
        }
      } else if (isBrass) {
        if (!mat.normalMap && mat.bumpMap !== microMaps.turnedMetalBump) {
          mat.bumpMap = microMaps.turnedMetalBump;
          mat.bumpScale = 0.0045;
          dirty = true;
        }
        if (!mat.roughnessMap) {
          mat.roughnessMap = microMaps.turnedMetalRoughness;
          mat.roughness = 1.0;
          dirty = true;
        }
        if (allMeshesHaveTangent && mat instanceof MeshPhysicalMaterial && mat.anisotropy < 0.36) {
          mat.anisotropy = 0.36;
          dirty = true;
        }
      } else if (!isMirrorChrome) {
        if (!mat.normalMap && mat.bumpMap !== microMaps.brushedBump) {
          mat.bumpMap = microMaps.brushedBump;
          mat.bumpScale = 0.005;
          dirty = true;
        }
        if (!mat.roughnessMap) {
          mat.roughnessMap = microMaps.brushedRoughness;
          mat.roughness = 1.0;
          dirty = true;
        }
        if (allMeshesHaveTangent && mat instanceof MeshPhysicalMaterial && mat.anisotropy < 0.42) {
          mat.anisotropy = 0.42;
          dirty = true;
        }
      }
      const nextEnv = Math.max(mat.envMapIntensity, PHYSICAL_MATERIAL_GUARDRAILS.metallicEnvMapIntensity);
      if (nextEnv !== mat.envMapIntensity) {
        mat.envMapIntensity = nextEnv;
      }
    } else if (mat.roughness < 0.42) {
      if (!mat.normalMap && mat.bumpMap !== microMaps.enamelBump) {
        mat.bumpMap = microMaps.enamelBump;
        mat.bumpScale = 0.006;
        dirty = true;
      }
      if (!mat.roughnessMap) {
        mat.roughnessMap = microMaps.enamelRoughness;
        mat.roughness = 1.0;
        dirty = true;
      }
      const nextEnv = Math.max(mat.envMapIntensity, PHYSICAL_MATERIAL_GUARDRAILS.dielectricEnvMapIntensity);
      if (nextEnv !== mat.envMapIntensity) {
        mat.envMapIntensity = nextEnv;
      }
    }
    if (dirty) mat.needsUpdate = true;
  }
}

/** Builds a CNC-chamfered optical mono-rail beam extruded along the X axis with normalized micro-surface UVs. */
export function buildChamferedRailGeometry(
  length: number,
  height: number,
  depth: number,
  bevel: number,
): ExtrudeGeometry {
  const hw = depth * 0.5;
  const hh = height * 0.5;
  const b = Math.min(bevel, hw * 0.4, hh * 0.4);
  const s = new Shape();
  s.moveTo(-hw + b, -hh);
  s.lineTo(hw - b, -hh);
  s.lineTo(hw, -hh + b);
  s.lineTo(hw, hh - b);
  s.lineTo(hw - b, hh);
  s.lineTo(-hw + b, hh);
  s.lineTo(-hw, hh - b);
  s.lineTo(-hw, -hh + b);
  s.closePath();
  const g = new ExtrudeGeometry(s, { depth: length, bevelEnabled: false });
  g.translate(0, 0, -length * 0.5);
  g.rotateY(Math.PI / 2);
  // Normalize ExtrudeGeometry raw cm UVs (~104 cm rail length) into ~12 cm tile period to avoid grazing moire
  const uv = g.getAttribute('uv');
  if (uv) {
    const uvScale = 1 / 12;
    for (let i = 0; i < uv.count; i++) {
      uv.setXY(i, uv.getX(i) * uvScale, uv.getY(i) * uvScale);
    }
    uv.needsUpdate = true;
  }
  return g;
}

/** Gently curved braided cotton candle wick with glowing red-orange carbon ember tip. */
export function createCurvedCandleWickGroup(): Group {
  const wickGroup = new Group();
  const wickCurve = new CatmullRomCurve3([
    new Vector3(0, -0.17, 0),
    new Vector3(0.015, -0.02, 0.018),
    new Vector3(0.048, 0.15, 0.036),
  ]);
  const wickStem = new Mesh(
    new TubeGeometry(wickCurve, 10, 0.038, 8, false),
    new MeshStandardMaterial({ color: 0x161412, roughness: 0.94, metalness: 0.02 }),
  );
  const wickEmber = new Mesh(
    new SphereGeometry(0.048, 10, 8),
    new MeshStandardMaterial({
      color: 0x26120c,
      emissive: 0xff3b08,
      emissiveIntensity: 1.85,
      roughness: 0.72,
      toneMapped: false,
    }),
  );
  wickEmber.position.set(0.052, 0.162, 0.038);
  wickGroup.add(wickStem, wickEmber);
  return wickGroup;
}

/** Chamfered satin-aluminum optical bezel frame + 4 instanced corner micro-screws for F-LED housing. */
export function createFLedFrontBezelDetails(
  createRoundedRect: (w: number, h: number, r: number) => Shape,
  yOffset: number,
): Group {
  const details = new Group();
  const frontBezelMat = new MeshStandardMaterial({
    color: 0x94a3b8,
    roughness: 0.28,
    metalness: 0.78,
  });
  const bezelOuter = createRoundedRect(3.86, 5.86, 0.26);
  bezelOuter.holes.push(createRoundedRect(3.56, 5.56, 0.16));
  const bezelGeo = new ExtrudeGeometry(bezelOuter, {
    depth: 0.06,
    bevelEnabled: true,
    bevelThickness: 0.025,
    bevelSize: 0.025,
    bevelSegments: 2,
  });
  bezelGeo.rotateY(Math.PI / 2);
  const bezelMesh = new Mesh(bezelGeo, frontBezelMat);
  bezelMesh.position.set(-0.05, 1.75 + yOffset, 0);
  details.add(bezelMesh);

  const screwGeo = new CylinderGeometry(0.075, 0.075, 0.06, 12);
  screwGeo.rotateZ(Math.PI / 2);
  const screwInst = new InstancedMesh(screwGeo, frontBezelMat, 4);
  const screwMat4 = new Matrix4();
  const screwOffsets: Array<[number, number]> = [
    [-2.58, -1.62],
    [2.58, -1.62],
    [-2.58, 1.62],
    [2.58, 1.62],
  ];
  for (let i = 0; i < screwOffsets.length; i++) {
    const [sy, sz] = screwOffsets[i]!;
    screwMat4.makeTranslation(0.03, 1.75 + yOffset + sy, sz);
    screwInst.setMatrixAt(i, screwMat4);
  }
  screwInst.instanceMatrix.needsUpdate = true;
  details.add(screwInst);
  return details;
}

/**
 * Compact wax candle with brass saucer, warm translucent wax body, charred wick + glowing ember.
 * Flame base sits at local y = flameBaseY; callers may omit static flame to mount GLSL3 volumetric flame.
 */
export function createCompactCandleBase(options: {
  flameBaseY: number;
  waxHeight: number;
}): Group {
  const { flameBaseY, waxHeight } = options;
  const g = new Group();
  const saucer = new Mesh(
    new CylinderGeometry(1.05, 0.85, 0.24, 24),
    new MeshStandardMaterial({ color: 0xd4a44a, metalness: 0.82, roughness: 0.28 }),
  );
  saucer.position.set(0, flameBaseY - waxHeight - 0.12, 0);
  const waxMat = createParaffinWaxMaterial();
  syncParaffinWaxMaterial(waxMat, 1.0, waxHeight);
  const wax = new Mesh(new CylinderGeometry(0.46, 0.52, waxHeight, 24), waxMat);
  wax.position.set(0, flameBaseY - waxHeight * 0.5, 0);
  wax.userData.pvlWaxMat = waxMat;
  const wickGroup = createCurvedCandleWickGroup();
  wickGroup.position.set(0, flameBaseY + 0.02, 0);
  g.add(saucer, wax, wickGroup);
  g.userData.pvlWaxMat = waxMat;
  return g;
}
