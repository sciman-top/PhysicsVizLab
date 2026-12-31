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

import { canvasFont } from '../../design/tokens';
import {
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  ConeGeometry,
  DoubleSide,
  Group,
  LessEqualDepth,
  LinearFilter,
  LinearMipmapLinearFilter,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  SphereGeometry,
  SRGBColorSpace,
  Vector3,
  type Material,
} from 'three';
import { EYE_N_VITREOUS } from '../../domain/optics/humanEyeEngine';
import { SPHERE_RADIUS_CM } from '../../domain/optics/presets';
import {
  adaptiveFocalClipEps,
  clipMappedTriangleToAABB,
  clipMeshAgainstFocalPlane,
  createFocalClipPool,
  mapPointAndNormalThinLens3DInto,
  mapPointThinLens3D,
  MODE_B_IMAGE_BOUND_CM,
  type FocalClipPool,
} from '../../domain/optics/thinLens3d';
import { disposeObject } from '../ThreeSceneHost';

export type ModeBObjectKind = 'cube' | 'sphere' | 'cone';

/**
 * Generates a crisp classic black-and-white soccer ball equirectangular texture
 * using the exact 12 icosahedron vertices (pentagon centers) on the unit sphere.
 */
let cachedSoccerCanvas: HTMLCanvasElement | null = null;

function createSoccerBallTexture(): CanvasTexture {
  if (cachedSoccerCanvas) {
    const tex = new CanvasTexture(cachedSoccerCanvas);
    tex.colorSpace = SRGBColorSpace;
    tex.anisotropy = 16;
    tex.needsUpdate = true;
    return tex;
  }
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
      let maxIdx = 0;
      for (let k = 0; k < verts.length; k++) {
        const v = verts[k]!;
        const d = nx * v[0] + ny * v[1] + nz * v[2];
        if (d > maxDot) {
          secondDot = maxDot;
          maxDot = d;
          maxIdx = k;
        } else if (d > secondDot) {
          secondDot = d;
        }
      }

      const idx = (py * w + px) * 4;
      const isBlackPent = maxDot > pentThreshold;
      const isHexSeam = Math.abs(maxDot - secondDot) < seamBand || Math.abs(maxDot - pentThreshold) < 0.005;

      if (isBlackPent) {
        // Color top (+Y) pentagons warm crimson and bottom (-Y) pentagons sky blue
        // so retinal 180-degree inversion vs brain upright restoration is immediately unmistakable.
        const vy = verts[maxIdx]![1];
        if (vy > 0.7) {
          data[idx] = 220;
          data[idx + 1] = 56;
          data[idx + 2] = 38;
        } else if (vy < -0.7) {
          data[idx] = 14;
          data[idx + 1] = 132;
          data[idx + 2] = 199;
        } else {
          data[idx] = 24;
          data[idx + 1] = 30;
          data[idx + 2] = 40;
        }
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
  cachedSoccerCanvas = canvas;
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
  const w = 768;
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

  // BoxGeometry face order: +X (right/toward lens), -X (left), +Y (top), -Y (bottom), +Z (front), -Z (back)
  const faces = [
    { bg: '#dc2626', deep: '#991b1b', border: '#fecaca', text: '#ffffff', stroke: 'rgba(15,23,42,0.85)', label: '近' },
    { bg: '#2563eb', deep: '#1e3a8a', border: '#bfdbfe', text: '#ffffff', stroke: 'rgba(15,23,42,0.85)', label: '远' },
    { bg: '#eab308', deep: '#a16207', border: '#fef08a', text: '#0f172a', stroke: 'rgba(255,255,255,0.45)', label: '上' },
    { bg: '#10b981', deep: '#065f46', border: '#a7f3d0', text: '#0f172a', stroke: 'rgba(255,255,255,0.4)', label: '下' },
    { bg: '#f97316', deep: '#9a3412', border: '#fed7aa', text: '#0f172a', stroke: 'rgba(255,255,255,0.4)', label: '前' },
    { bg: '#7c3aed', deep: '#4c1d95', border: '#ddd6fe', text: '#ffffff', stroke: 'rgba(15,23,42,0.85)', label: '后' },
  ];

  const cellW = 256;
  const cellH = 256;
  faces.forEach((f, i) => {
    const col = i % 3;
    const row = Math.floor(i / 3);
    const x0 = col * cellW;
    const y0 = row * cellH;
    const grad = ctx.createRadialGradient(
      x0 + cellW * 0.42,
      y0 + cellH * 0.38,
      14,
      x0 + cellW * 0.5,
      y0 + cellH * 0.5,
      cellW * 0.72,
    );
    grad.addColorStop(0, f.bg);
    grad.addColorStop(1, f.deep);
    ctx.fillStyle = grad;
    ctx.fillRect(x0, y0, cellW, cellH);

    // Subtle machined chamfer frame highlight + inner dark recess line
    ctx.strokeStyle = f.border;
    ctx.lineWidth = 10;
    ctx.strokeRect(x0 + 10, y0 + 10, cellW - 20, cellH - 20);
    ctx.strokeStyle = 'rgba(2, 6, 23, 0.28)';
    ctx.lineWidth = 3;
    ctx.strokeRect(x0 + 20, y0 + 20, cellW - 40, cellH - 40);

    ctx.font = canvasFont(112, 800);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = f.stroke;
    ctx.lineWidth = 10;
    ctx.strokeText(f.label, x0 + cellW * 0.5, y0 + cellH * 0.52);
    ctx.fillStyle = f.text;
    ctx.fillText(f.label, x0 + cellW * 0.5, y0 + cellH * 0.52);
  });

  const tex = new CanvasTexture(canvas);
  tex.colorSpace = SRGBColorSpace;
  tex.minFilter = LinearFilter;
  tex.magFilter = LinearFilter;
  tex.generateMipmaps = false;
  tex.anisotropy = 8;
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
  const size = 512;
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
  grad.addColorStop(0, '#7dd3fc');
  grad.addColorStop(0.28, '#38bdf8');
  grad.addColorStop(0.72, '#1d4ed8');
  grad.addColorStop(1, '#1e3a8a');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  // Subtle lathe-turned satin aluminum horizontal brush sheen
  for (let y = 0; y < size; y += 3) {
    const alpha = 0.03 + 0.03 * Math.sin(y * 0.45);
    ctx.fillStyle = `rgba(255, 255, 255, ${alpha.toFixed(3)})`;
    ctx.fillRect(0, y, size, 1);
  }
  ctx.strokeStyle = 'rgba(224, 242, 254, 0.42)';
  ctx.lineWidth = 3;
  for (let i = 0; i <= size; i += 64) {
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
  tex.minFilter = LinearMipmapLinearFilter;
  tex.magFilter = LinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = 8;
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
  /**
   * Writes the world-space center of the active closed 3D real image (sphere / cube / cone)
   * into `out` and returns `true`; returns `false` when no closed real image exists.
   */
  getRealImageWorldCenter: (out: Vector3) => boolean;
  update: (
    enabled: boolean,
    kind: ModeBObjectKind,
    focalLengthCm: number,
    objectDistanceCm: number,
    lensXCm: number,
    lensOffsetYCm: number,
  ) => void;
  /** Render the 3D real image as a translucent auxiliary guide (e.g. when rays would focus behind an opaque retina). */
  setRealImageAuxiliaryGhost: (ghost: boolean) => void;
  /**
   * Temporarily render the auxiliary ghost real image at full opacity (e.g. inside the retina inset window)
   * by toggling only `opacity` and `depthWrite` without flipping `transparent` or setting `needsUpdate = true`.
   */
  setRealImageRetinaOpaqueOverride: (override: boolean) => void;
  dispose: () => void;
}

export function createModeB3DRig(): ModeB3DRig {
  const objectGroup = new Group();
  const imageGroup = new Group();

  const soccerTex = createSoccerBallTexture();
  const cubeTex = createSixFaceCubeAtlas();
  const coneTex = createConeTexture();

  // Shared depth-only pre-pass material for 3D virtual images: writes front-most Z depth with
  // colorWrite=false before the translucent virtual pass (depthFunc=LessEqualDepth), completely
  // eliminating internal back-face bleed-through on multi-part 3D solid & 6-face cube virtual images!
  const virtDepthPrepassMat = new MeshBasicMaterial({
    colorWrite: false,
    depthWrite: true,
    side: DoubleSide,
  });

  // Physically faithful: each object and its real/virtual image share the EXACT same texture & colors!
  const makePair = (tex: CanvasTexture, opts?: { matte?: boolean }) => {
    const matte = opts?.matte ?? false;
    return {
      obj: new MeshStandardMaterial({
        map: tex,
        roughness: matte ? 0.88 : 0.36,
        metalness: matte ? 0.0 : 0.1,
        envMapIntensity: matte ? 0.18 : 1.0,
        side: DoubleSide,
      }),
      real: new MeshStandardMaterial({
        map: tex,
        roughness: matte ? 0.92 : 0.36,
        metalness: matte ? 0.0 : 0.1,
        envMapIntensity: matte ? 0.12 : 1.0,
        depthFunc: LessEqualDepth,
        side: DoubleSide,
      }),
      virt: new MeshStandardMaterial({
        map: tex,
        roughness: matte ? 0.86 : 0.3,
        metalness: matte ? 0.0 : 0.08,
        envMapIntensity: matte ? 0.15 : 1.0,
        transparent: true,
        opacity: 0.56,
        depthWrite: false,
        depthFunc: LessEqualDepth,
        side: DoubleSide,
      }),
    };
  };
  // Soccer ball uses matte finish to prevent strong glare/reflection in the retina close-up
  const sphereMats = makePair(soccerTex, { matte: true });
  const cubeMats = makePair(cubeTex);
  const coneMats = makePair(coneTex);

  // High-subdivision geometries for smooth projective curvature
  const CUBE_HALF_SPAN_CM = 2.8;
  const CONE_HALF_LENGTH_CM = 3.0;
  const cubeGeo = new BoxGeometry(CUBE_HALF_SPAN_CM * 2, CUBE_HALF_SPAN_CM * 2, CUBE_HALF_SPAN_CM * 2, 16, 16, 16);
  remapBoxUvsToSixFaceAtlas(cubeGeo);
  const sphereGeo = new SphereGeometry(SPHERE_RADIUS_CM, 44, 32);
  const coneGeo = new ConeGeometry(3.0, CONE_HALF_LENGTH_CM * 2, 36, 16);
  coneGeo.rotateZ(-Math.PI / 2); // cone tip points toward +X (toward lens)

  const objectMeshes: Record<'cube' | 'sphere' | 'cone', Mesh> = {
    cube: new Mesh(cubeGeo, cubeMats.obj),
    sphere: new Mesh(sphereGeo, sphereMats.obj),
    cone: new Mesh(coneGeo, coneMats.obj),
  };
  objectGroup.add(objectMeshes.cube, objectMeshes.sphere, objectMeshes.cone);

  const caches: Record<ModeBObjectKind, SourceMeshCache> = {
    cube: extractSourceCache(cubeGeo),
    sphere: extractSourceCache(sphereGeo),
    cone: extractSourceCache(coneGeo),
  };

  const realImageWorldCenter = new Vector3();
  let hasClosedRealImage = false;
  let isRealGhost = false;
  let retinaOpaqueOverride = false;

  const GHOST_REAL_OPACITY = 0.32;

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
    realPrepassMesh.visible = realMesh.visible && isRealGhost && !retinaOpaqueOverride;
    if (needsRecompile) {
      mat.needsUpdate = true;
    }
  };

  const maxTris = Math.max(
    caches.cube.triCount,
    caches.sphere.triCount,
    caches.cone.triCount,
  );
  const pool: FocalClipPool = createFocalClipPool(maxTris);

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

  const realPrepassMesh: Mesh<BufferGeometry, Material> = new Mesh(realGeo, virtDepthPrepassMat);
  const realMesh: Mesh<BufferGeometry, Material> = new Mesh(realGeo, sphereMats.real);
  const virtPrepassMesh: Mesh<BufferGeometry, Material> = new Mesh(virtGeo, virtDepthPrepassMat);
  const virtMesh: Mesh<BufferGeometry, Material> = new Mesh(virtGeo, sphereMats.virt);
  // Mandatory per v2.3.1: transformed projective meshes disable stale frustum culling
  realPrepassMesh.frustumCulled = false;
  realPrepassMesh.renderOrder = 1;
  realPrepassMesh.visible = false;
  realMesh.frustumCulled = false;
  realMesh.renderOrder = 2;
  virtPrepassMesh.frustumCulled = false;
  virtPrepassMesh.renderOrder = 3;
  virtMesh.frustumCulled = false;
  virtMesh.renderOrder = 4;
  imageGroup.add(realPrepassMesh, realMesh, virtPrepassMesh, virtMesh);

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
  const objCenterMarker = makeCenterMarker(0x38bdf8, 0x082f49); // sky blue (CVD-safe) = object geometric center
  objectGroup.add(objCenterMarker);
  const imgCenterMarker = makeCenterMarker(0xf97316, 0x431407); // vivid orange (CVD-safe pair) = image geometric center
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
        const o = v * 8;
        if (
          !mapPointAndNormalThinLens3DInto(
            srcPos[s]!,
            srcPos[s + 1]!,
            srcPos[s + 2]!,
            srcNorm[s]!,
            srcNorm[s + 1]!,
            srcNorm[s + 2]!,
            focalLengthCm,
            lensOffsetYCm,
            clipEps,
            nPrime,
            polyA,
            o,
          )
        ) {
          valid = false;
          break;
        }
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

  const update = (
    enabled: boolean,
    kind: ModeBObjectKind,
    focalLengthCm: number,
    objectDistanceCm: number,
    lensXCm: number,
    lensOffsetYCm: number,
  ) => {
    objectGroup.visible = enabled;
    imageGroup.visible = enabled;
    if (!enabled) return;

    objectMeshes.cube.visible = kind === 'cube';
    objectMeshes.sphere.visible = kind === 'sphere';
    objectMeshes.cone.visible = kind === 'cone';

    realMesh.visible = true;
    realPrepassMesh.visible = isRealGhost && !retinaOpaqueOverride;
    virtPrepassMesh.visible = true;
    virtMesh.visible = true;

    // Keep 3D object & conjugate image strictly locked to lensXCm so dragging the lens never desyncs hitboxes or image!
    objectGroup.position.set(lensXCm - objectDistanceCm, 0, 0);
    imageGroup.position.set(lensXCm, 0, 0);

    const showCenterMarkers = kind === 'sphere' || kind === 'cube';
    objCenterMarker.visible = showCenterMarkers;

    const activeKind: ModeBObjectKind = kind;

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

    const cache = caches[activeKind];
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

    // Position the image marker & closed real-image world center:
    // - For sphere: exact geometric center of the conjugate ellipsoid/sphere = midpoint of front & back poles
    //   (for State 2 strict sphere, u = f + sqrt(f^2+r^2) = 20.44 cm, geometric center is ALSO at +20.44 cm != 2F!)
    // - For cube / cone: exact conjugate image of the geometric center (-u, 0, 0).
    hasClosedRealImage = false;
    const halfSpan =
      activeKind === 'sphere' ? SPHERE_RADIUS_CM : activeKind === 'cube' ? CUBE_HALF_SPAN_CM : CONE_HALF_LENGTH_CM;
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
      if (isClosedReal && Number.isFinite(cx) && Number.isFinite(cy) && Math.abs(cx) <= MODE_B_IMAGE_BOUND_CM) {
        realImageWorldCenter.set(lensXCm + cx, cy, 0);
        hasClosedRealImage = true;
      }
      if (showCenterMarkers) {
        const scale = Math.min(1.0, Math.max(0.28, focalLengthCm / 8.0));
        // Hide pink image-center dot at eye focal lengths (f <= 2.2 cm) so it never occludes the tiny retinal 3D image!
        imgCenterMarker.visible = focalLengthCm > 2.2 && Math.abs(cx) <= MODE_B_IMAGE_BOUND_CM;
        imgCenterMarker.position.set(cx, cy, 0);
        imgCenterMarker.scale.setScalar(scale);
        objCenterMarker.scale.setScalar(Math.min(1.0, Math.max(0.55, focalLengthCm / 8.0)));
      } else {
        imgCenterMarker.visible = false;
      }
    } else {
      imgCenterMarker.visible = false;
      if (showCenterMarkers) {
        objCenterMarker.scale.setScalar(Math.min(1.0, Math.max(0.55, focalLengthCm / 8.0)));
      }
    }
  };

  const allRealMats: readonly MeshStandardMaterial[] = [sphereMats.real, cubeMats.real, coneMats.real];

  const setRealImageAuxiliaryGhost = (ghost: boolean) => {
    if (ghost === isRealGhost) return;
    isRealGhost = ghost;
    if (!ghost) {
      retinaOpaqueOverride = false;
    }
    for (const mat of allRealMats) {
      applyStandardRealMatVisualState(mat, true);
    }
  };

  const setRealImageRetinaOpaqueOverride = (override: boolean) => {
    if (!isRealGhost) return;
    if (override === retinaOpaqueOverride) return;
    retinaOpaqueOverride = override;
    for (const mat of allRealMats) {
      applyStandardRealMatVisualState(mat, false);
    }
  };

  const dispose = () => {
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
    disposeObject(objCenterMarker);
    disposeObject(imgCenterMarker);
  };

  objectGroup.visible = false;
  imageGroup.visible = false;

  return {
    objectGroup,
    imageGroup,
    objCenterMarker,
    imgCenterMarker,
    getRealImageWorldCenter: (out: Vector3) => {
      if (!hasClosedRealImage) return false;
      out.copy(realImageWorldCenter);
      return true;
    },
    update,
    setRealImageAuxiliaryGhost,
    setRealImageRetinaOpaqueOverride,
    dispose,
  };
}
