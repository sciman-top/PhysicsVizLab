/**
 * Mode B: 3D Ideal Air Thin-Lens Conjugate Image Engine (strictly n' = 1).
 *
 * Uses the Phase 0 verified CPU Sutherland-Hodgman dual-plane focal clipper
 * (`createFocalClipPool` / `clipMeshAgainstFocalPlane`) + singularity-free
 * projective point & inverse-transpose normal mapping (`mapPointThinLens3D` /
 * `mapNormalThinLens3D`).
 *
 * Rendered in a dedicated `imageScene` overlay pass (Three.js 0.187.0 two-pass
 * transmission isolation) so the conjugate image mesh never enters the glass
 * lens's `transmissionRenderTarget` while preserving exact depth occlusion.
 */

import {
  AnimationAction,
  AnimationMixer,
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  ConeGeometry,
  DoubleSide,
  Group,
  LessEqualDepth,
  LinearFilter,
  LoopRepeat,
  Matrix3,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  SkinnedMesh,
  SphereGeometry,
  SRGBColorSpace,
  Vector3,
  type Material,
  type Texture,
} from 'three';
import nezhaGlbUrl from '../../../assets/models/convex-lens/nezha.glb?url';
import { EYE_N_VITREOUS } from '../../domain/optics/humanEyeEngine';
import { SPHERE_RADIUS_CM } from '../../domain/optics/presets';
import {
  adaptiveFocalClipEps,
  clipMappedTriangleToAABB,
  clipMeshAgainstFocalPlane,
  createFocalClipPool,
  mapNormalThinLens3D,
  mapPointThinLens3D,
  MODE_B_IMAGE_BOUND_CM,
  type FocalClipPool,
} from '../../domain/optics/thinLens3d';
import { createPreIntegratedSkinLut, enhanceRealisticSkinMaterial } from '../studioLookDev';
import { createStudioGltfLoader, disposeObject, loadStudioGltf } from '../ThreeSceneHost';

export type ModeBObjectKind = 'cube' | 'sphere' | 'cone' | 'nezha';
export type NezhaPoseId = 'stance' | 'thrust' | 'crane' | 'flourish';

/**
 * Generates a crisp classic black-and-white soccer ball equirectangular texture
 * using the exact 12 icosahedron vertices (pentagon centers) on the unit sphere.
 */
function createSoccerBallTexture(): CanvasTexture {
  const w = 1024;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    const tex = new CanvasTexture(canvas);
    tex.colorSpace = SRGBColorSpace;
    return tex;
  }
  const img = ctx.createImageData(w, h);
  const data = img.data;

  // 12 unit icosahedron vertices = exact centers of the 12 black pentagons on a classic soccer ball
  const phi = (1 + Math.sqrt(5)) / 2;
  const rawVerts: [number, number, number][] = [
    [-1, phi, 0], [1, phi, 0], [-1, -phi, 0], [1, -phi, 0],
    [0, -1, phi], [0, 1, phi], [0, -1, -phi], [0, 1, -phi],
    [phi, 0, -1], [phi, 0, 1], [-phi, 0, -1], [-phi, 0, 1],
  ];
  const verts = rawVerts.map(([x, y, z]) => {
    const l = Math.hypot(x, y, z);
    return [x / l, y / l, z / l] as const;
  });

  // cos(20.5 deg) ~= 0.9367 defines crisp pentagon radius on the unit sphere
  const pentThreshold = 0.935;
  const seamBand = 0.008;

  for (let py = 0; py < h; py++) {
    const theta = ((py + 0.5) / h) * Math.PI;
    const sinT = Math.sin(theta);
    const cosT = Math.cos(theta);
    for (let px = 0; px < w; px++) {
      const lon = ((px + 0.5) / w) * Math.PI * 2;
      const nx = sinT * Math.cos(lon);
      const ny = cosT;
      const nz = sinT * Math.sin(lon);

      let maxDot = -2;
      let secondDot = -2;
      for (let k = 0; k < verts.length; k++) {
        const v = verts[k]!;
        const d = nx * v[0] + ny * v[1] + nz * v[2];
        if (d > maxDot) {
          secondDot = maxDot;
          maxDot = d;
        } else if (d > secondDot) {
          secondDot = d;
        }
      }

      const idx = (py * w + px) * 4;
      const isBlackPent = maxDot > pentThreshold;
      const isHexSeam = Math.abs(maxDot - secondDot) < seamBand || Math.abs(maxDot - pentThreshold) < 0.005;

      if (isBlackPent) {
        data[idx] = 24;
        data[idx + 1] = 30;
        data[idx + 2] = 40;
      } else if (isHexSeam) {
        data[idx] = 148;
        data[idx + 1] = 163;
        data[idx + 2] = 184;
      } else {
        data[idx] = 244;
        data[idx + 1] = 247;
        data[idx + 2] = 250;
      }
      data[idx + 3] = 255;
    }
  }

  ctx.putImageData(img, 0, 0);
  const tex = new CanvasTexture(canvas);
  tex.colorSpace = SRGBColorSpace;
  tex.anisotropy = 16;
  tex.needsUpdate = true;
  return tex;
}

/**
 * 3×2 atlas texture giving the 6 faces of the cube distinct high-contrast teaching colors
 * so students immediately see front-back / up-down / left-right inversion in the real image!
 */
function createSixFaceCubeAtlas(): CanvasTexture {
  const w = 384;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    const tex = new CanvasTexture(canvas);
    tex.colorSpace = SRGBColorSpace;
    return tex;
  }

  // BoxGeometry face order: +X (right/toward lens), -X (left), +Y (top), -Y (bottom), +Z (front), -Z (back)
  const faces = [
    { bg: '#dc2626', border: '#fecaca', text: '#ffffff', stroke: 'rgba(15,23,42,0.85)', label: '近' }, // +X toward lens (Red)
    { bg: '#2563eb', border: '#bfdbfe', text: '#ffffff', stroke: 'rgba(15,23,42,0.85)', label: '远' }, // -X away from lens (Blue)
    { bg: '#eab308', border: '#fef08a', text: '#0f172a', stroke: 'rgba(255,255,255,0.45)', label: '上' }, // +Y top (Yellow)
    { bg: '#10b981', border: '#a7f3d0', text: '#0f172a', stroke: 'rgba(255,255,255,0.4)', label: '下' }, // -Y bottom (Emerald)
    { bg: '#f97316', border: '#fed7aa', text: '#0f172a', stroke: 'rgba(255,255,255,0.4)', label: '前' }, // +Z front (Orange)
    { bg: '#7c3aed', border: '#ddd6fe', text: '#ffffff', stroke: 'rgba(15,23,42,0.85)', label: '后' }, // -Z back (Violet)
  ];

  const cellW = 128;
  const cellH = 128;
  faces.forEach((f, i) => {
    const col = i % 3;
    const row = Math.floor(i / 3);
    const x0 = col * cellW;
    const y0 = row * cellH;
    ctx.fillStyle = f.bg;
    ctx.fillRect(x0, y0, cellW, cellH);
    ctx.strokeStyle = f.border;
    ctx.lineWidth = 6;
    ctx.strokeRect(x0 + 5, y0 + 5, cellW - 10, cellH - 10);
    ctx.font = '800 56px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = f.stroke;
    ctx.lineWidth = 5;
    ctx.strokeText(f.label, x0 + cellW * 0.5, y0 + cellH * 0.52);
    ctx.fillStyle = f.text;
    ctx.fillText(f.label, x0 + cellW * 0.5, y0 + cellH * 0.52);
  });

  const tex = new CanvasTexture(canvas);
  tex.colorSpace = SRGBColorSpace;
  tex.minFilter = LinearFilter;
  tex.magFilter = LinearFilter;
  tex.generateMipmaps = false;
  tex.anisotropy = 16;
  tex.needsUpdate = true;
  return tex;
}

/** Remaps BoxGeometry per-face UVs into the 3×2 six-color atlas cells. */
function remapBoxUvsToSixFaceAtlas(box: BoxGeometry): void {
  const uv = box.getAttribute('uv');
  const norm = box.getAttribute('normal');
  for (let i = 0; i < uv.count; i++) {
    const nx = norm.getX(i);
    const ny = norm.getY(i);
    const nz = norm.getZ(i);
    let faceIdx: number;
    if (nx > 0.5) faceIdx = 0;
    else if (nx < -0.5) faceIdx = 1;
    else if (ny > 0.5) faceIdx = 2;
    else if (ny < -0.5) faceIdx = 3;
    else if (nz > 0.5) faceIdx = 4;
    else faceIdx = 5;

    const col = faceIdx % 3;
    const row = Math.floor(faceIdx / 3);
    const uOrig = uv.getX(i);
    const vOrig = uv.getY(i);
    const uMapped = (col + 0.04 + uOrig * 0.92) / 3;
    const vFinal = row === 0 ? 0.52 + vOrig * 0.46 : 0.02 + vOrig * 0.46;
    uv.setXY(i, uMapped, vFinal);
  }
  uv.needsUpdate = true;
}

function createConeTexture(): CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    const tex = new CanvasTexture(canvas);
    tex.colorSpace = SRGBColorSpace;
    return tex;
  }
  const grad = ctx.createLinearGradient(0, 0, 0, size);
  grad.addColorStop(0, '#38bdf8');
  grad.addColorStop(1, '#1d4ed8');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  ctx.strokeStyle = 'rgba(255,255,255,0.35)';
  ctx.lineWidth = 3;
  for (let i = 0; i <= size; i += 32) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i, size);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, i);
    ctx.lineTo(size, i);
    ctx.stroke();
  }
  const tex = new CanvasTexture(canvas);
  tex.colorSpace = SRGBColorSpace;
  tex.minFilter = LinearFilter;
  tex.magFilter = LinearFilter;
  tex.generateMipmaps = false;
  tex.anisotropy = 16;
  tex.needsUpdate = true;
  return tex;
}

interface SourceMeshCache {
  readonly basePos: Float32Array;
  readonly baseNorm: Float32Array;
  readonly baseUv: Float32Array;
  readonly indices: Uint16Array | Uint32Array | null;
  readonly translatedPos: Float32Array;
  readonly triCount: number;
}

function extractSourceCache(geo: BufferGeometry): SourceMeshCache {
  const posAttr = geo.getAttribute('position');
  if (!posAttr || posAttr.count === 0) {
    return {
      basePos: new Float32Array(0),
      baseNorm: new Float32Array(0),
      baseUv: new Float32Array(0),
      indices: null,
      translatedPos: new Float32Array(0),
      triCount: 0,
    };
  }
  const normAttr = geo.getAttribute('normal');
  const uvAttr = geo.getAttribute('uv');
  const vCount = posAttr.count;
  const basePos = new Float32Array(vCount * 3);
  const baseNorm = new Float32Array(vCount * 3);
  const baseUv = new Float32Array(vCount * 2);

  // Safe per-vertex extraction (handles InterleavedBufferAttribute & glTF buffer views cleanly!)
  for (let i = 0; i < vCount; i++) {
    basePos[i * 3] = posAttr.getX(i);
    basePos[i * 3 + 1] = posAttr.getY(i);
    basePos[i * 3 + 2] = posAttr.getZ(i);
    if (normAttr) {
      baseNorm[i * 3] = normAttr.getX(i);
      baseNorm[i * 3 + 1] = normAttr.getY(i);
      baseNorm[i * 3 + 2] = normAttr.getZ(i);
    } else {
      baseNorm[i * 3] = 1;
    }
    if (uvAttr) {
      baseUv[i * 2] = uvAttr.getX(i);
      baseUv[i * 2 + 1] = uvAttr.getY(i);
    }
  }

  const idxAttr = geo.getIndex();
  let indices: Uint32Array | null = null;
  if (idxAttr) {
    indices = new Uint32Array(idxAttr.count);
    for (let i = 0; i < idxAttr.count; i++) {
      indices[i] = idxAttr.getX(i);
    }
  }
  const triCount = indices ? Math.floor(indices.length / 3) : Math.floor(vCount / 3);
  return {
    basePos,
    baseNorm,
    baseUv,
    indices,
    translatedPos: new Float32Array(basePos.length),
    triCount,
  };
}

export interface ModeB3DRig {
  /** Place inside `mainScene` (physical object on the left of the lens). */
  readonly objectGroup: Group;
  /** Place inside separate `imageScene` (Two-Pass Transmission Isolation). */
  readonly imageGroup: Group;
  readonly objCenterMarker: Group;
  readonly imgCenterMarker: Group;
  update: (
    enabled: boolean,
    kind: ModeBObjectKind,
    focalLengthCm: number,
    objectDistanceCm: number,
    lensXCm: number,
    lensOffsetYCm: number,
    nezhaPose?: NezhaPoseId,
    nezhaPlaying?: boolean,
  ) => void;
  /** Render the 3D real image as a translucent auxiliary guide (e.g. when rays would focus behind an opaque retina). */
  setRealImageAuxiliaryGhost: (ghost: boolean) => void;
  /**
   * Temporarily render the auxiliary ghost real image at full opacity (e.g. inside the retina inset window)
   * by toggling only `opacity` and `depthWrite` without flipping `transparent` or setting `needsUpdate = true`.
   */
  setRealImageRetinaOpaqueOverride: (override: boolean) => void;
  /** Advance Nezha martial-arts choreography when playing; returns true if animating. */
  tick: (dtSeconds: number) => boolean;
  dispose: () => void;
}

export function createModeB3DRig(onAssetReady?: () => void): ModeB3DRig {
  const objectGroup = new Group();
  const imageGroup = new Group();

  const soccerTex = createSoccerBallTexture();
  const cubeTex = createSixFaceCubeAtlas();
  const coneTex = createConeTexture();

  // Shared depth-only pre-pass material for 3D virtual images: writes front-most Z depth with
  // colorWrite=false before the translucent virtual pass (depthFunc=LessEqualDepth), completely
  // eliminating internal back-face bleed-through on multi-part Nezha & 6-face cube virtual images!
  const virtDepthPrepassMat = new MeshBasicMaterial({
    colorWrite: false,
    depthWrite: true,
    side: DoubleSide,
  });

  // Physically faithful: each object and its real/virtual image share the EXACT same texture & colors!
  const makePair = (tex: CanvasTexture) => ({
    obj: new MeshStandardMaterial({ map: tex, roughness: 0.36, metalness: 0.1, side: DoubleSide }),
    real: new MeshStandardMaterial({ map: tex, roughness: 0.36, metalness: 0.1, side: DoubleSide }),
    virt: new MeshStandardMaterial({
      map: tex,
      roughness: 0.3,
      metalness: 0.08,
      transparent: true,
      opacity: 0.56,
      depthWrite: false,
      depthFunc: LessEqualDepth,
      side: DoubleSide,
    }),
  });
  const sphereMats = makePair(soccerTex);
  const cubeMats = makePair(cubeTex);
  const coneMats = makePair(coneTex);

  // High-subdivision geometries for smooth projective curvature
  const cubeGeo = new BoxGeometry(5.6, 5.6, 5.6, 16, 16, 16);
  remapBoxUvsToSixFaceAtlas(cubeGeo);
  const sphereGeo = new SphereGeometry(SPHERE_RADIUS_CM, 44, 32);
  const coneGeo = new ConeGeometry(3.0, 6.0, 36, 16);
  coneGeo.rotateZ(-Math.PI / 2); // cone tip points toward +X (toward lens)

  const objectMeshes: Record<'cube' | 'sphere' | 'cone', Mesh> = {
    cube: new Mesh(cubeGeo, cubeMats.obj),
    sphere: new Mesh(sphereGeo, sphereMats.obj),
    cone: new Mesh(coneGeo, coneMats.obj),
  };
  objectGroup.add(objectMeshes.cube, objectMeshes.sphere, objectMeshes.cone);

  const caches: Partial<Record<ModeBObjectKind, SourceMeshCache>> = {
    cube: extractSourceCache(cubeGeo),
    sphere: extractSourceCache(sphereGeo),
    cone: extractSourceCache(coneGeo),
  };

  interface NezhaSkinnedPart {
    mesh: Mesh | SkinnedMesh;
    isSkinned: boolean;
    restPos: Float32Array;
    restNorm: Float32Array;
    cache: SourceMeshCache;
    pool: FocalClipPool;
    outRealPositions: Float32Array;
    outRealNormals: Float32Array;
    outRealUvs: Float32Array;
    outVirtPositions: Float32Array;
    outVirtNormals: Float32Array;
    outVirtUvs: Float32Array;
    realGeo: BufferGeometry;
    realPosAttr: BufferAttribute;
    realNormAttr: BufferAttribute;
    realUvAttr: BufferAttribute;
    realMesh: Mesh<BufferGeometry, Material>;
    realMat: Material;
    baseRealTransparent: boolean;
    baseRealOpacity: number;
    baseRealDepthWrite: boolean;
    virtGeo: BufferGeometry;
    virtPosAttr: BufferAttribute;
    virtNormAttr: BufferAttribute;
    virtUvAttr: BufferAttribute;
    virtMesh: Mesh<BufferGeometry, Material>;
    virtMat: Material;
  }

  let nezhaRoot: Group | null = null;
  let nezhaMixer: AnimationMixer | null = null;
  const nezhaActions: Partial<Record<NezhaPoseId, AnimationAction>> = {};
  const nezhaParts: NezhaSkinnedPart[] = [];
  const nezhaImageGroup = new Group();
  imageGroup.add(nezhaImageGroup);
  let nezhaReady = false;
  let currentNezhaPose: NezhaPoseId = 'stance';
  let currentNezhaPlaying = false;
  let nezhaPoseSampled = false;
  let animAccumSec = 0;
  let isRealGhost = false;
  let retinaOpaqueOverride = false;

  const GHOST_REAL_OPACITY = 0.42;

  const applyStandardRealMatVisualState = (mat: MeshStandardMaterial, needsRecompile: boolean) => {
    if (isRealGhost) {
      mat.transparent = true;
      mat.opacity = retinaOpaqueOverride ? 1.0 : GHOST_REAL_OPACITY;
      mat.depthWrite = retinaOpaqueOverride;
    } else {
      mat.transparent = false;
      mat.opacity = 1.0;
      mat.depthWrite = true;
    }
    if (needsRecompile) {
      mat.needsUpdate = true;
    }
  };

  const applyNezhaPartRealMatVisualState = (part: NezhaSkinnedPart, needsRecompile: boolean) => {
    if (isRealGhost) {
      part.realMat.transparent = true;
      part.realMat.opacity = retinaOpaqueOverride
        ? part.baseRealOpacity
        : Math.min(GHOST_REAL_OPACITY, part.baseRealOpacity);
      part.realMat.depthWrite = retinaOpaqueOverride ? part.baseRealDepthWrite : false;
    } else {
      part.realMat.transparent = part.baseRealTransparent;
      part.realMat.opacity = part.baseRealOpacity;
      part.realMat.depthWrite = part.baseRealDepthWrite;
    }
    if (needsRecompile) {
      part.realMat.needsUpdate = true;
    }
  };

  // Snapshot of latest Mode B optical params so tick() can refresh conjugate image smoothly
  let lastOptical = {
    enabled: false,
    kind: 'sphere' as ModeBObjectKind,
    focalLengthCm: 10,
    objectDistanceCm: 25,
    lensXCm: 0,
    lensOffsetYCm: 0,
  };

  const maxTris = Math.max(
    caches.cube!.triCount,
    caches.sphere!.triCount,
    caches.cone!.triCount,
  );
  const pool: FocalClipPool = createFocalClipPool(maxTris);

  const tmpPos = new Vector3();
  const tmpNorm = new Vector3();
  const tmpObjInv = new Matrix4();
  const tmpRelMat = new Matrix4();
  const tmpPostMat = new Matrix4();
  const tmpNormalMat = new Matrix3();
  const tmpBindNormalMat = new Matrix3();
  const tmpPostNormalMat = new Matrix3();

  /** Sample skinned vertex positions & normals into objectGroup local space (+90 deg Y facing +X lens). */
  const sampleAllNezhaParts = () => {
    if (!nezhaRoot || nezhaParts.length === 0) return;
    objectGroup.updateMatrixWorld(true);
    tmpObjInv.copy(objectGroup.matrixWorld).invert();
    for (const part of nezhaParts) {
      const count = Math.floor(part.restPos.length / 3);
      if (count <= 0) continue;
      const dstPos = part.cache.basePos;
      const dstNorm = part.cache.baseNorm;

      tmpRelMat.multiplyMatrices(tmpObjInv, part.mesh.matrixWorld);
      tmpNormalMat.getNormalMatrix(tmpRelMat);

      const sm = part.isSkinned ? (part.mesh as SkinnedMesh) : null;
      const skinIdxAttr = sm?.geometry?.getAttribute('skinIndex');
      const skinWgtAttr = sm?.geometry?.getAttribute('skinWeight');
      const canSkin = Boolean(
        sm &&
          sm.skeleton &&
          skinIdxAttr &&
          skinWgtAttr &&
          skinIdxAttr.count >= count &&
          skinWgtAttr.count >= count,
      );

      if (canSkin && sm && sm.skeleton && skinIdxAttr && skinWgtAttr) {
        sm.skeleton.update();
        const boneMats = sm.skeleton.boneMatrices;
        const boneMatLen = boneMats ? boneMats.length : 0;
        tmpBindNormalMat.getNormalMatrix(sm.bindMatrix);
        // boneMatrices already include bones[k].matrixWorld (which carries nezhaRoot.rotation.y = +PI/2).
        // Multiplying by tmpRelMat * bindMatrixInverse matches Three.js's GPU skinning pipeline
        // (modelMatrix * bindMatrixInverse * boneMatrix * bindMatrix) in objectGroup space without
        // double-rotating by +90 deg around Y (supports both AttachedBindMode and DetachedBindMode).
        tmpPostMat.multiplyMatrices(tmpRelMat, sm.bindMatrixInverse);
        tmpPostNormalMat.getNormalMatrix(tmpPostMat);

        for (let i = 0; i < count; i++) {
          const i3 = i * 3;
          tmpPos.set(part.restPos[i3]!, part.restPos[i3 + 1]!, part.restPos[i3 + 2]!);
          sm.applyBoneTransform(i, tmpPos);
          tmpPos.applyMatrix4(tmpRelMat);
          dstPos[i3] = tmpPos.x;
          dstPos[i3 + 1] = tmpPos.y;
          dstPos[i3 + 2] = tmpPos.z;

          // Linear-blend 3x3 normal skinning with bindMatrix, boneMatrices & post-transform bounds guards
          tmpNorm
            .set(part.restNorm[i3]!, part.restNorm[i3 + 1]!, part.restNorm[i3 + 2]!)
            .applyMatrix3(tmpBindNormalMat);
          const rnx = tmpNorm.x;
          const rny = tmpNorm.y;
          const rnz = tmpNorm.z;
          if (boneMats && boneMatLen >= 16) {
            let sx = 0;
            let sy = 0;
            let sz = 0;
            const i0 = skinIdxAttr.getX(i);
            const i1 = skinIdxAttr.getY(i);
            const i2 = skinIdxAttr.getZ(i);
            const i3b = skinIdxAttr.getW(i);
            const w0 = skinWgtAttr.getX(i);
            const w1 = skinWgtAttr.getY(i);
            const w2 = skinWgtAttr.getZ(i);
            const w3 = skinWgtAttr.getW(i);
            if (w0 > 0) {
              const o = i0 * 16;
              if (o >= 0 && o + 10 < boneMatLen) {
                sx += w0 * (boneMats[o]! * rnx + boneMats[o + 4]! * rny + boneMats[o + 8]! * rnz);
                sy += w0 * (boneMats[o + 1]! * rnx + boneMats[o + 5]! * rny + boneMats[o + 9]! * rnz);
                sz += w0 * (boneMats[o + 2]! * rnx + boneMats[o + 6]! * rny + boneMats[o + 10]! * rnz);
              }
            }
            if (w1 > 0) {
              const o = i1 * 16;
              if (o >= 0 && o + 10 < boneMatLen) {
                sx += w1 * (boneMats[o]! * rnx + boneMats[o + 4]! * rny + boneMats[o + 8]! * rnz);
                sy += w1 * (boneMats[o + 1]! * rnx + boneMats[o + 5]! * rny + boneMats[o + 9]! * rnz);
                sz += w1 * (boneMats[o + 2]! * rnx + boneMats[o + 6]! * rny + boneMats[o + 10]! * rnz);
              }
            }
            if (w2 > 0) {
              const o = i2 * 16;
              if (o >= 0 && o + 10 < boneMatLen) {
                sx += w2 * (boneMats[o]! * rnx + boneMats[o + 4]! * rny + boneMats[o + 8]! * rnz);
                sy += w2 * (boneMats[o + 1]! * rnx + boneMats[o + 5]! * rny + boneMats[o + 9]! * rnz);
                sz += w2 * (boneMats[o + 2]! * rnx + boneMats[o + 6]! * rny + boneMats[o + 10]! * rnz);
              }
            }
            if (w3 > 0) {
              const o = i3b * 16;
              if (o >= 0 && o + 10 < boneMatLen) {
                sx += w3 * (boneMats[o]! * rnx + boneMats[o + 4]! * rny + boneMats[o + 8]! * rnz);
                sy += w3 * (boneMats[o + 1]! * rnx + boneMats[o + 5]! * rny + boneMats[o + 9]! * rnz);
                sz += w3 * (boneMats[o + 2]! * rnx + boneMats[o + 6]! * rny + boneMats[o + 10]! * rnz);
              }
            }
            tmpNorm.set(sx, sy, sz).applyMatrix3(tmpPostNormalMat);
            const len = tmpNorm.length();
            if (Number.isFinite(len) && len > 1e-8) {
              dstNorm[i3] = tmpNorm.x / len;
              dstNorm[i3 + 1] = tmpNorm.y / len;
              dstNorm[i3 + 2] = tmpNorm.z / len;
            } else {
              tmpNorm
                .set(part.restNorm[i3]!, part.restNorm[i3 + 1]!, part.restNorm[i3 + 2]!)
                .applyMatrix3(tmpNormalMat)
                .normalize();
              dstNorm[i3] = tmpNorm.x;
              dstNorm[i3 + 1] = tmpNorm.y;
              dstNorm[i3 + 2] = tmpNorm.z;
            }
          } else {
            tmpNorm
              .set(part.restNorm[i3]!, part.restNorm[i3 + 1]!, part.restNorm[i3 + 2]!)
              .applyMatrix3(tmpNormalMat)
              .normalize();
            dstNorm[i3] = tmpNorm.x;
            dstNorm[i3 + 1] = tmpNorm.y;
            dstNorm[i3 + 2] = tmpNorm.z;
          }
        }
      } else {
        for (let i = 0; i < count; i++) {
          const i3 = i * 3;
          tmpPos.set(part.restPos[i3]!, part.restPos[i3 + 1]!, part.restPos[i3 + 2]!).applyMatrix4(tmpRelMat);
          dstPos[i3] = tmpPos.x;
          dstPos[i3 + 1] = tmpPos.y;
          dstPos[i3 + 2] = tmpPos.z;
          tmpNorm
            .set(part.restNorm[i3]!, part.restNorm[i3 + 1]!, part.restNorm[i3 + 2]!)
            .applyMatrix3(tmpNormalMat)
            .normalize();
          dstNorm[i3] = tmpNorm.x;
          dstNorm[i3 + 1] = tmpNorm.y;
          dstNorm[i3 + 2] = tmpNorm.z;
        }
      }
    }
    nezhaPoseSampled = true;
  };

  let activeNezhaAction: AnimationAction | null = null;
  const applyNezhaAction = (pose: NezhaPoseId) => {
    if (!nezhaMixer) return;
    const nextAct = nezhaActions[pose] ?? nezhaActions.stance;
    if (!nextAct) return;
    nextAct.setLoop(LoopRepeat, Infinity);
    nextAct.enabled = true;
    nextAct.setEffectiveTimeScale(1);
    nextAct.setEffectiveWeight(1);
    if (currentNezhaPlaying && activeNezhaAction && activeNezhaAction !== nextAct) {
      // Smooth 0.24s Three.js AnimationAction crossfade while playing martial-arts choreography
      nextAct.reset().play();
      activeNezhaAction.crossFadeTo(nextAct, 0.24, false);
    } else {
      nezhaMixer.stopAllAction();
      nextAct.reset().play();
      nezhaMixer.setTime(0);
    }
    activeNezhaAction = nextAct;
    sampleAllNezhaParts();
  };

  // Shared Pre-Integrated Skin SSS LUT reused from studioLookDev (identical industrial pipeline to solenoid-ampere)
  const skinLut = createPreIntegratedSkinLut(64);
  const extractedSssTextures = new Set<Texture>();

  // Lazy-load lightweight rigged Nezha GLB on first switch to kind === 'nezha'
  let disposed = false;
  let nezhaLoadTriggered = false;
  const ensureNezhaLoaded = () => {
    if (nezhaLoadTriggered || disposed) return;
    nezhaLoadTriggered = true;
    const gltfLoader = createStudioGltfLoader();
    loadStudioGltf(
      gltfLoader,
      nezhaGlbUrl,
      (gltf) => {
        if (disposed) {
          gltf.scene.traverse((child) => {
            const sm = child as SkinnedMesh;
            if (sm.isSkinnedMesh && sm.skeleton) sm.skeleton.dispose();
          });
          disposeObject(gltf.scene);
          return;
        }

        const root = new Group();
        // Rotate Nezha +90° around Y so he faces directly toward the convex lens (+X)!
        root.rotation.y = Math.PI / 2;
        root.add(gltf.scene);
        root.visible = false;
        objectGroup.add(root);
        nezhaRoot = root;

        const enhancedMaterials = new WeakSet<Material>();
        const savedSheenMaps = new WeakMap<Material, Texture | null>();
        const maybeApplySkinSss = (mat: Material, sourceMat?: Material) => {
          if (enhancedMaterials.has(mat)) return;
          if (
            (mat instanceof MeshPhysicalMaterial || mat instanceof MeshStandardMaterial)
            && (mat.name === 'Mat_Nezha_Body' || mat.name === 'Mat_Nezha_Hand_Skin')
          ) {
            if (mat instanceof MeshPhysicalMaterial && sourceMat && !mat.sheenColorMap) {
              const origSheen = savedSheenMaps.get(sourceMat);
              if (origSheen) mat.sheenColorMap = origSheen;
            }
            enhanceRealisticSkinMaterial(mat, skinLut, extractedSssTextures);
            enhancedMaterials.add(mat);
            // Preserve vibrant costume/hair contrast on the merged body atlas while keeping supple skin SSS
            if (mat.name === 'Mat_Nezha_Body') {
              mat.envMapIntensity = 0.72;
            }
          }
        };

        gltf.scene.traverse((child) => {
          if (!(child as Mesh).isMesh) return;
          const m = child as Mesh | SkinnedMesh;
          m.frustumCulled = false;
          const isSkinned = Boolean((m as SkinnedMesh).isSkinnedMesh);
          const cache = extractSourceCache(m.geometry);
          const restPos = new Float32Array(cache.basePos);
          const restNorm = new Float32Array(cache.baseNorm);

          const baseMat = Array.isArray(m.material) ? m.material[0] : m.material;
          if (!baseMat) return;
          if (baseMat instanceof MeshPhysicalMaterial && !savedSheenMaps.has(baseMat)) {
            savedSheenMaps.set(baseMat, baseMat.sheenColorMap ?? null);
          }
          const realMat = baseMat.clone();
          if ('side' in realMat) (realMat as MeshStandardMaterial).side = DoubleSide;

          const virtMat = baseMat.clone();
          if (virtMat instanceof MeshPhysicalMaterial) {
            virtMat.sheenColorMap = null;
          }
          if ('side' in virtMat) (virtMat as MeshStandardMaterial).side = DoubleSide;
          if ('transparent' in virtMat) {
            (virtMat as MeshStandardMaterial).transparent = true;
            (virtMat as MeshStandardMaterial).opacity = 0.54;
            (virtMat as MeshStandardMaterial).depthWrite = false;
            (virtMat as MeshStandardMaterial).depthFunc = LessEqualDepth;
          }

          // Apply shared studioLookDev Pre-Integrated Skin SSS to both physical object & real conjugate image
          maybeApplySkinSss(baseMat);
          maybeApplySkinSss(realMat, baseMat);

          const partPool = createFocalClipPool(Math.max(64, cache.triCount));
          const outRealPositions = new Float32Array(partPool.maxVertices * 3);
          const outRealNormals = new Float32Array(partPool.maxVertices * 3);
          const outRealUvs = new Float32Array(partPool.maxVertices * 2);
          const pRealGeo = new BufferGeometry();
          const pRealPos = new BufferAttribute(outRealPositions, 3);
          const pRealNorm = new BufferAttribute(outRealNormals, 3);
          const pRealUv = new BufferAttribute(outRealUvs, 2);
          pRealGeo.setAttribute('position', pRealPos);
          pRealGeo.setAttribute('normal', pRealNorm);
          pRealGeo.setAttribute('uv', pRealUv);
          pRealGeo.setDrawRange(0, 0);

          const outVirtPositions = new Float32Array(partPool.maxVertices * 3);
          const outVirtNormals = new Float32Array(partPool.maxVertices * 3);
          const outVirtUvs = new Float32Array(partPool.maxVertices * 2);
          const pVirtGeo = new BufferGeometry();
          const pVirtPos = new BufferAttribute(outVirtPositions, 3);
          const pVirtNorm = new BufferAttribute(outVirtNormals, 3);
          const pVirtUv = new BufferAttribute(outVirtUvs, 2);
          pVirtGeo.setAttribute('position', pVirtPos);
          pVirtGeo.setAttribute('normal', pVirtNorm);
          pVirtGeo.setAttribute('uv', pVirtUv);
          pVirtGeo.setDrawRange(0, 0);

          const pRealMesh = new Mesh<BufferGeometry, Material>(pRealGeo, realMat);
          const pVirtPrepass = new Mesh<BufferGeometry, Material>(pVirtGeo, virtDepthPrepassMat);
          const pVirtMesh = new Mesh<BufferGeometry, Material>(pVirtGeo, virtMat);
          pRealMesh.frustumCulled = false;
          pVirtPrepass.frustumCulled = false;
          pVirtPrepass.renderOrder = 3;
          pVirtMesh.frustumCulled = false;
          pVirtMesh.renderOrder = 4;
          nezhaImageGroup.add(pRealMesh, pVirtPrepass, pVirtMesh);

          nezhaParts.push({
            mesh: m,
            isSkinned,
            restPos,
            restNorm,
            cache,
            pool: partPool,
            outRealPositions,
            outRealNormals,
            outRealUvs,
            outVirtPositions,
            outVirtNormals,
            outVirtUvs,
            realGeo: pRealGeo,
            realPosAttr: pRealPos,
            realNormAttr: pRealNorm,
            realUvAttr: pRealUv,
            realMesh: pRealMesh,
            realMat,
            baseRealTransparent: realMat.transparent,
            baseRealOpacity: realMat.opacity,
            baseRealDepthWrite: realMat.depthWrite,
            virtGeo: pVirtGeo,
            virtPosAttr: pVirtPos,
            virtNormAttr: pVirtNorm,
            virtUvAttr: pVirtUv,
            virtMesh: pVirtMesh,
            virtMat,
          });
        });

        if (nezhaParts.length === 0) return;

        // Sync any auxiliary ghost / retina opaque override state set before async GLB load finished
        if (isRealGhost) {
          for (const part of nezhaParts) {
            applyNezhaPartRealMatVisualState(part, true);
          }
        }

        if (gltf.animations && gltf.animations.length > 0) {
          nezhaMixer = new AnimationMixer(gltf.scene);
          for (const clip of gltf.animations) {
            const name = clip.name.toLowerCase() as NezhaPoseId;
            if (name === 'stance' || name === 'thrust' || name === 'crane' || name === 'flourish') {
              nezhaActions[name] = nezhaMixer.clipAction(clip);
            }
          }
        }

        nezhaReady = true;
        applyNezhaAction(currentNezhaPose);
        onAssetReady?.();
      },
      () => {
        // Silently ignore if GLB unavailable; cube/sphere/cone remain fully operational
      },
    );
  };

  // Separate pre-allocated image output BufferGeometries (decoupled from focal-clip input buffers
  // so 6-plane AABB clipping can split boundary triangles smoothly without ever overwriting unread vertices)
  const outRealPositions = new Float32Array(pool.maxVertices * 3);
  const outRealNormals = new Float32Array(pool.maxVertices * 3);
  const outRealUvs = new Float32Array(pool.maxVertices * 2);
  const realGeo = new BufferGeometry();
  const realPosAttr = new BufferAttribute(outRealPositions, 3);
  const realNormAttr = new BufferAttribute(outRealNormals, 3);
  const realUvAttr = new BufferAttribute(outRealUvs, 2);
  realGeo.setAttribute('position', realPosAttr);
  realGeo.setAttribute('normal', realNormAttr);
  realGeo.setAttribute('uv', realUvAttr);
  realGeo.setDrawRange(0, 0);

  const outVirtPositions = new Float32Array(pool.maxVertices * 3);
  const outVirtNormals = new Float32Array(pool.maxVertices * 3);
  const outVirtUvs = new Float32Array(pool.maxVertices * 2);
  const virtGeo = new BufferGeometry();
  const virtPosAttr = new BufferAttribute(outVirtPositions, 3);
  const virtNormAttr = new BufferAttribute(outVirtNormals, 3);
  const virtUvAttr = new BufferAttribute(outVirtUvs, 2);
  virtGeo.setAttribute('position', virtPosAttr);
  virtGeo.setAttribute('normal', virtNormAttr);
  virtGeo.setAttribute('uv', virtUvAttr);
  virtGeo.setDrawRange(0, 0);

  const realMesh: Mesh<BufferGeometry, Material> = new Mesh(realGeo, sphereMats.real);
  const virtPrepassMesh: Mesh<BufferGeometry, Material> = new Mesh(virtGeo, virtDepthPrepassMat);
  const virtMesh: Mesh<BufferGeometry, Material> = new Mesh(virtGeo, sphereMats.virt);
  // Mandatory per v2.3.1: transformed projective meshes disable stale frustum culling
  realMesh.frustumCulled = false;
  virtPrepassMesh.frustumCulled = false;
  virtPrepassMesh.renderOrder = 3;
  virtMesh.frustumCulled = false;
  virtMesh.renderOrder = 4;
  imageGroup.add(realMesh, virtPrepassMesh, virtMesh);

  // High-contrast geometric center markers for sphere & cube (always visible via depthTest=false + dark outline)
  // so students can directly compare the true ball/cube center vs the vivid orange 2F focal marker!
  const makeCenterMarker = (hex: number, outlineHex: number) => {
    const g = new Group();
    const outline = new Mesh(
      new SphereGeometry(0.28, 16, 16),
      new MeshBasicMaterial({ color: outlineHex, depthTest: false, depthWrite: false, transparent: true, opacity: 0.9, toneMapped: false }),
    );
    outline.renderOrder = 25;
    const dot = new Mesh(
      new SphereGeometry(0.2, 16, 16),
      new MeshBasicMaterial({ color: hex, depthTest: false, depthWrite: false, transparent: true, opacity: 1.0, toneMapped: false }),
    );
    dot.renderOrder = 26;
    g.add(outline, dot);
    return g;
  };
  const objCenterMarker = makeCenterMarker(0x22c55e, 0x052e16); // vivid emerald green = object geometric center
  objectGroup.add(objCenterMarker);
  const imgCenterMarker = makeCenterMarker(0xec4899, 0x500724); // vivid magenta-pink = image geometric center
  imageGroup.add(imgCenterMarker);

  const transformClippedBuffer = (
    srcPos: Float32Array,
    srcNorm: Float32Array,
    srcUv: Float32Array,
    vertexCount: number,
    clipPool: FocalClipPool,
    outPos: Float32Array,
    outNorm: Float32Array,
    outUv: Float32Array,
    maxOutVertices: number,
    focalLengthCm: number,
    lensOffsetYCm: number,
    clipEps: number,
    nPrime: number,
  ): number => {
    let writeCursor = 0;
    const triCount = Math.floor(vertexCount / 3);
    const polyA = clipPool._polyA;
    for (let t = 0; t < triCount; t++) {
      const b0 = t * 9;
      const u0 = t * 6;
      let valid = true;
      for (let v = 0; v < 3; v++) {
        const s = b0 + v * 3;
        const p1 = { x: srcPos[s]!, y: srcPos[s + 1]!, z: srcPos[s + 2]! };
        const n1 = { x: srcNorm[s]!, y: srcNorm[s + 1]!, z: srcNorm[s + 2]! };
        const p2 = mapPointThinLens3D(p1, focalLengthCm, lensOffsetYCm, clipEps, nPrime);
        if (!Number.isFinite(p2.x) || !Number.isFinite(p2.y) || !Number.isFinite(p2.z)) {
          valid = false;
          break;
        }
        const n2 = mapNormalThinLens3D(p1, n1, focalLengthCm, lensOffsetYCm, clipEps, nPrime);
        const o = v * 8;
        polyA[o] = p2.x;
        polyA[o + 1] = p2.y;
        polyA[o + 2] = p2.z;
        polyA[o + 3] = n2.x;
        polyA[o + 4] = n2.y;
        polyA[o + 5] = n2.z;
        const us = u0 + v * 2;
        polyA[o + 6] = srcUv[us]!;
        polyA[o + 7] = srcUv[us + 1]!;
      }
      if (!valid) continue;
      writeCursor = clipMappedTriangleToAABB(
        clipPool,
        MODE_B_IMAGE_BOUND_CM,
        outPos,
        outNorm,
        outUv,
        writeCursor,
        maxOutVertices,
      );
    }
    return writeCursor;
  };

  const uploadActiveVertexRange = (
    posAttr: BufferAttribute,
    normAttr: BufferAttribute,
    uvAttr: BufferAttribute,
    vertexCount: number,
  ) => {
    if (vertexCount <= 0) return;
    for (const attr of [posAttr, normAttr, uvAttr]) {
      attr.clearUpdateRanges();
      attr.addUpdateRange(0, vertexCount * attr.itemSize);
      attr.needsUpdate = true;
    }
  };

  const updateNezhaConjugateImage = (
    focalLengthCm: number,
    objectDistanceCm: number,
    lensOffsetYCm: number,
  ) => {
    const eps = adaptiveFocalClipEps(focalLengthCm);
    const nPrime = focalLengthCm <= 2.2 ? EYE_N_VITREOUS : 1;
    for (const part of nezhaParts) {
      const src = part.cache.basePos;
      const dst = part.cache.translatedPos;
      for (let i = 0; i < src.length; i += 3) {
        dst[i] = src[i]! - objectDistanceCm;
        dst[i + 1] = src[i + 1]!;
        dst[i + 2] = src[i + 2]!;
      }

      const clipRes = clipMeshAgainstFocalPlane(
        dst,
        part.cache.baseNorm,
        part.cache.baseUv,
        part.cache.indices,
        focalLengthCm,
        part.pool,
        eps,
      );

      const finalRealCount = transformClippedBuffer(
        part.pool.realPositions,
        part.pool.realNormals,
        part.pool.realUvs,
        clipRes.realVertexCount,
        part.pool,
        part.outRealPositions,
        part.outRealNormals,
        part.outRealUvs,
        part.pool.maxVertices,
        focalLengthCm,
        lensOffsetYCm,
        eps,
        nPrime,
      );
      const finalVirtCount = transformClippedBuffer(
        part.pool.virtualPositions,
        part.pool.virtualNormals,
        part.pool.virtualUvs,
        clipRes.virtualVertexCount,
        part.pool,
        part.outVirtPositions,
        part.outVirtNormals,
        part.outVirtUvs,
        part.pool.maxVertices,
        focalLengthCm,
        lensOffsetYCm,
        eps,
        nPrime,
      );

      part.realGeo.setDrawRange(0, finalRealCount);
      uploadActiveVertexRange(part.realPosAttr, part.realNormAttr, part.realUvAttr, finalRealCount);

      part.virtGeo.setDrawRange(0, finalVirtCount);
      uploadActiveVertexRange(part.virtPosAttr, part.virtNormAttr, part.virtUvAttr, finalVirtCount);
    }
  };

  const update = (
    enabled: boolean,
    kind: ModeBObjectKind,
    focalLengthCm: number,
    objectDistanceCm: number,
    lensXCm: number,
    lensOffsetYCm: number,
    nezhaPose: NezhaPoseId = 'stance',
    nezhaPlaying = false,
  ) => {
    lastOptical = { enabled, kind, focalLengthCm, objectDistanceCm, lensXCm, lensOffsetYCm };
    currentNezhaPlaying = nezhaPlaying;

    objectGroup.visible = enabled;
    imageGroup.visible = enabled;
    if (!enabled) return;

    if (kind === 'nezha') {
      ensureNezhaLoaded();
    }

    const useNezha = kind === 'nezha' && nezhaReady;
    objectMeshes.cube.visible = kind === 'cube';
    objectMeshes.sphere.visible = kind === 'sphere' || (kind === 'nezha' && !nezhaReady);
    objectMeshes.cone.visible = kind === 'cone';
    if (nezhaRoot) nezhaRoot.visible = useNezha;

    realMesh.visible = !useNezha;
    virtPrepassMesh.visible = !useNezha;
    virtMesh.visible = !useNezha;
    nezhaImageGroup.visible = useNezha;

    // Keep 3D object & conjugate image strictly locked to lensXCm so dragging the lens never desyncs hitboxes or image!
    objectGroup.position.set(lensXCm - objectDistanceCm, 0, 0);
    imageGroup.position.set(lensXCm, 0, 0);

    const showCenterMarkers = kind === 'sphere' || kind === 'cube';
    objCenterMarker.visible = showCenterMarkers;

    if (useNezha) {
      if (nezhaPose !== currentNezhaPose || !nezhaPoseSampled) {
        currentNezhaPose = nezhaPose;
        applyNezhaAction(nezhaPose);
      }
      updateNezhaConjugateImage(focalLengthCm, objectDistanceCm, lensOffsetYCm);
      imgCenterMarker.visible = false;
      return;
    }

    const activeKind: Exclude<ModeBObjectKind, 'nezha'> =
      kind === 'cube' ? 'cube' : kind === 'cone' ? 'cone' : 'sphere';

    if (activeKind === 'cube') {
      realMesh.material = cubeMats.real;
      virtMesh.material = cubeMats.virt;
    } else if (activeKind === 'cone') {
      realMesh.material = coneMats.real;
      virtMesh.material = coneMats.virt;
    } else {
      realMesh.material = sphereMats.real;
      virtMesh.material = sphereMats.virt;
    }

    const cache = caches[activeKind]!;
    const src = cache.basePos;
    const dst = cache.translatedPos;
    for (let i = 0; i < src.length; i += 3) {
      dst[i] = src[i]! - objectDistanceCm;
      dst[i + 1] = src[i + 1]!;
      dst[i + 2] = src[i + 2]!;
    }

    const eps = adaptiveFocalClipEps(focalLengthCm);
    const nPrime = focalLengthCm <= 2.2 ? EYE_N_VITREOUS : 1;
    const clipRes = clipMeshAgainstFocalPlane(
      dst,
      cache.baseNorm,
      cache.baseUv,
      cache.indices,
      focalLengthCm,
      pool,
      eps,
    );

    const finalRealCount = transformClippedBuffer(
      pool.realPositions,
      pool.realNormals,
      pool.realUvs,
      clipRes.realVertexCount,
      pool,
      outRealPositions,
      outRealNormals,
      outRealUvs,
      pool.maxVertices,
      focalLengthCm,
      lensOffsetYCm,
      eps,
      nPrime,
    );
    const finalVirtCount = transformClippedBuffer(
      pool.virtualPositions,
      pool.virtualNormals,
      pool.virtualUvs,
      clipRes.virtualVertexCount,
      pool,
      outVirtPositions,
      outVirtNormals,
      outVirtUvs,
      pool.maxVertices,
      focalLengthCm,
      lensOffsetYCm,
      eps,
      nPrime,
    );

    realGeo.setDrawRange(0, finalRealCount);
    uploadActiveVertexRange(realPosAttr, realNormAttr, realUvAttr, finalRealCount);

    virtGeo.setDrawRange(0, finalVirtCount);
    uploadActiveVertexRange(virtPosAttr, virtNormAttr, virtUvAttr, finalVirtCount);

    // Position the image marker:
    // - For sphere: exact geometric center of the conjugate ellipsoid/sphere = midpoint of front & back poles
    //   (for State 2 strict sphere, u = f + sqrt(f^2+r^2) = 20.44 cm, geometric center is ALSO at +20.44 cm != 2F!)
    // - For cube: exact conjugate image of the cube's geometric center (-u, 0, 0), landing right on the center
    //   of the mapped front/back face label instead of drifting into empty frustum space!
    if (showCenterMarkers) {
      const halfSpan = kind === 'sphere' ? SPHERE_RADIUS_CM : 2.8;
      const isClosedReal = objectDistanceCm > focalLengthCm + halfSpan + 0.05;
      const isClosedVirt = objectDistanceCm < focalLengthCm - halfSpan - 0.05;
      if (isClosedReal || isClosedVirt) {
        let cx: number;
        let cy: number;
        if (kind === 'sphere') {
          const pFront = mapPointThinLens3D({ x: -objectDistanceCm + halfSpan, y: 0, z: 0 }, focalLengthCm, lensOffsetYCm, eps, nPrime);
          const pBack = mapPointThinLens3D({ x: -objectDistanceCm - halfSpan, y: 0, z: 0 }, focalLengthCm, lensOffsetYCm, eps, nPrime);
          cx = 0.5 * (pFront.x + pBack.x);
          cy = 0.5 * (pFront.y + pBack.y);
        } else {
          const pCenter = mapPointThinLens3D({ x: -objectDistanceCm, y: 0, z: 0 }, focalLengthCm, lensOffsetYCm, eps, nPrime);
          cx = pCenter.x;
          cy = pCenter.y;
        }
        const scale = Math.min(1.0, Math.max(0.28, focalLengthCm / 8.0));
        // Hide pink image-center dot at eye focal lengths (f <= 2.2 cm) so it never occludes the tiny retinal 3D image!
        imgCenterMarker.visible = focalLengthCm > 2.2 && Math.abs(cx) <= MODE_B_IMAGE_BOUND_CM;
        imgCenterMarker.position.set(cx, cy, 0);
        imgCenterMarker.scale.setScalar(scale);
      } else {
        imgCenterMarker.visible = false;
      }
      objCenterMarker.scale.setScalar(Math.min(1.0, Math.max(0.55, focalLengthCm / 8.0)));
    } else {
      imgCenterMarker.visible = false;
    }
  };

  const setRealImageAuxiliaryGhost = (ghost: boolean) => {
    if (ghost === isRealGhost) return;
    isRealGhost = ghost;
    if (!ghost) {
      retinaOpaqueOverride = false;
    }
    for (const mat of [sphereMats.real, cubeMats.real, coneMats.real]) {
      applyStandardRealMatVisualState(mat, true);
    }
    for (const part of nezhaParts) {
      applyNezhaPartRealMatVisualState(part, true);
    }
  };

  const setRealImageRetinaOpaqueOverride = (override: boolean) => {
    if (!isRealGhost) return;
    if (override === retinaOpaqueOverride) return;
    retinaOpaqueOverride = override;
    for (const mat of [sphereMats.real, cubeMats.real, coneMats.real]) {
      applyStandardRealMatVisualState(mat, false);
    }
    for (const part of nezhaParts) {
      applyNezhaPartRealMatVisualState(part, false);
    }
  };

  const tick = (dtSeconds: number): boolean => {
    if (!lastOptical.enabled || lastOptical.kind !== 'nezha' || !nezhaReady || !nezhaMixer || !currentNezhaPlaying) {
      return false;
    }
    const clampedDt = Math.min(0.05, Math.max(0, dtSeconds));
    nezhaMixer.update(clampedDt);
    // Synchronize conjugate-image skinning at 60 Hz (now lightweight after 16k Nezha decimation)
    animAccumSec += clampedDt;
    if (animAccumSec >= 1 / 60) {
      animAccumSec = 0;
      sampleAllNezhaParts();
      updateNezhaConjugateImage(
        lastOptical.focalLengthCm,
        lastOptical.objectDistanceCm,
        lastOptical.lensOffsetYCm,
      );
    }
    return true;
  };

  const dispose = () => {
    disposed = true;
    cubeGeo.dispose();
    sphereGeo.dispose();
    coneGeo.dispose();
    realGeo.dispose();
    virtGeo.dispose();
    sphereMats.obj.dispose();
    sphereMats.real.dispose();
    sphereMats.virt.dispose();
    cubeMats.obj.dispose();
    cubeMats.real.dispose();
    cubeMats.virt.dispose();
    coneMats.obj.dispose();
    coneMats.real.dispose();
    coneMats.virt.dispose();
    virtDepthPrepassMat.dispose();
    soccerTex.dispose();
    cubeTex.dispose();
    coneTex.dispose();
    skinLut.dispose();
    disposeObject(objCenterMarker);
    disposeObject(imgCenterMarker);
    extractedSssTextures.forEach((tex) => tex.dispose());
    extractedSssTextures.clear();
    if (nezhaMixer) {
      nezhaMixer.stopAllAction();
      nezhaMixer.uncacheRoot(nezhaMixer.getRoot());
      nezhaMixer = null;
    }
    const disposedTextures = new Set<Texture>();
    const disposedMats = new Set<Material>();
    const disposedGeos = new Set<BufferGeometry>();
    const disposeMatAndTextures = (m: Material) => {
      if (disposedMats.has(m)) return;
      disposedMats.add(m);
      const rec = m as unknown as Record<string, unknown>;
      for (const slot of [
        'map',
        'normalMap',
        'roughnessMap',
        'metalnessMap',
        'aoMap',
        'emissiveMap',
        'alphaMap',
        'bumpMap',
        'sheenColorMap',
        'sheenRoughnessMap',
        'clearcoatMap',
        'clearcoatRoughnessMap',
        'clearcoatNormalMap',
      ]) {
        const tex = rec[slot];
        if (tex && typeof (tex as Texture).dispose === 'function' && !disposedTextures.has(tex as Texture)) {
          disposedTextures.add(tex as Texture);
          (tex as Texture).dispose();
        }
      }
      m.dispose();
    };
    const disposedSkeletons = new Set<SkinnedMesh['skeleton']>();
    for (const part of nezhaParts) {
      if (part.isSkinned) {
        const sk = (part.mesh as SkinnedMesh).skeleton;
        if (sk && !disposedSkeletons.has(sk)) {
          disposedSkeletons.add(sk);
          sk.dispose();
        }
      }
      if (part.mesh.geometry && !disposedGeos.has(part.mesh.geometry)) {
        disposedGeos.add(part.mesh.geometry);
        part.mesh.geometry.dispose();
      }
      const mat = part.mesh.material;
      if (Array.isArray(mat)) mat.forEach(disposeMatAndTextures);
      else if (mat) disposeMatAndTextures(mat);
      part.realGeo.dispose();
      part.virtGeo.dispose();
      disposeMatAndTextures(part.realMat);
      disposeMatAndTextures(part.virtMat);
    }
    nezhaParts.length = 0;
    if (nezhaRoot) {
      nezhaRoot.traverse((child) => {
        const sm = child as SkinnedMesh;
        if (sm.isSkinnedMesh && sm.skeleton && !disposedSkeletons.has(sm.skeleton)) {
          disposedSkeletons.add(sm.skeleton);
          sm.skeleton.dispose();
        }
        const m = child as Mesh;
        if (m.geometry && !disposedGeos.has(m.geometry)) {
          disposedGeos.add(m.geometry);
          m.geometry.dispose();
        }
        const rawMat = m.material;
        if (Array.isArray(rawMat)) rawMat.forEach(disposeMatAndTextures);
        else if (rawMat) disposeMatAndTextures(rawMat);
      });
      nezhaRoot.clear();
      objectGroup.remove(nezhaRoot);
      nezhaRoot = null;
    }
  };

  objectGroup.visible = false;
  imageGroup.visible = false;

  return {
    objectGroup,
    imageGroup,
    objCenterMarker,
    imgCenterMarker,
    update,
    setRealImageAuxiliaryGhost,
    setRealImageRetinaOpaqueOverride,
    tick,
    dispose,
  };
}
