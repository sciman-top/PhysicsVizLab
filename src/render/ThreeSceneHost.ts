import {
  AgXToneMapping,
  CanvasTexture,
  DataTexture,
  PCFShadowMap,
  Plane,
  SRGBColorSpace,
  Vector3,
  WebGLRenderer,
  type Camera,
  type Material,
  type Mesh,
  type Object3D,
  type Scene,
  type Texture,
} from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { gunzipSync } from 'three/addons/libs/fflate.module.js';
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { getSceneDirector } from '../runtime/sceneDirector';

export const PVL_GZIP_ASSET_PREFIX = 'pvl-gz-asset:';
export const PVL_BASE64_ASSET_PREFIX = 'pvl-b64-asset:';

/**
 * Resolve an offline out-of-script base64 image payload (`pvl-b64-asset:<id>`)
 * back into a `data:<mime>;base64,...` URI while leaving normal URLs untouched.
 * Prevents already-compressed WebP textures from undergoing double base64+gzip
 * inflation inside the compressed offline JS bundle.
 */
export function resolveOfflineImageUrl(url: string): string {
  if (!url.startsWith(PVL_BASE64_ASSET_PREFIX)) return url;
  const elementId = url.slice(PVL_BASE64_ASSET_PREFIX.length);
  const el = typeof document !== 'undefined' ? document.getElementById(elementId) : null;
  const payload = el?.textContent?.replace(/\s+/g, '') ?? '';
  if (!payload) return url;
  const mime = el?.dataset.mime || 'image/webp';
  return `data:${mime};base64,${payload}`;
}

// Intentionally omits `envMap` so disposing a mesh never destroys a shared scene PMREM environment texture.
export const TEXTURE_SLOTS = [
  'map',
  'alphaMap',
  'aoMap',
  'bumpMap',
  'displacementMap',
  'emissiveMap',
  'lightMap',
  'metalnessMap',
  'normalMap',
  'roughnessMap',
  'clearcoatMap',
  'clearcoatRoughnessMap',
  'clearcoatNormalMap',
  'transmissionMap',
  'thicknessMap',
  'sheenColorMap',
  'sheenRoughnessMap',
  'iridescenceMap',
  'iridescenceThicknessMap',
  'anisotropyMap',
  'specularMap',
  'specularIntensityMap',
  'specularColorMap',
] as const;

export function disposeMaterial(material: unknown, seenTextures?: Set<unknown>): void {
  const mat = material as { dispose?: () => void } & Record<string, unknown>;
  mat.dispose?.();
  for (const slot of TEXTURE_SLOTS) {
    const texture = mat[slot] as { dispose?: () => void } | undefined;
    if (!texture) continue;
    if (seenTextures) {
      if (seenTextures.has(texture)) continue;
      seenTextures.add(texture);
    }
    texture.dispose?.();
  }
}

export function disposeObject(object: Object3D): void {
  const seenGeometries = new Set<unknown>();
  const seenMaterials = new Set<unknown>();
  const seenTextures = new Set<unknown>();
  object.traverse((child) => {
    const inst = child as { isInstancedMesh?: boolean; dispose?: () => void };
    if (inst.isInstancedMesh && typeof inst.dispose === 'function') {
      inst.dispose();
    }
    const mesh = child as Mesh;
    if (!(child as { isSprite?: boolean }).isSprite && mesh.geometry && !seenGeometries.has(mesh.geometry)) {
      seenGeometries.add(mesh.geometry);
      mesh.geometry.dispose();
    }
    const material = mesh.material;
    const disposeUniqueMat = (item: unknown) => {
      if (!item || seenMaterials.has(item)) return;
      seenMaterials.add(item);
      disposeMaterial(item, seenTextures);
    };
    if (Array.isArray(material)) material.forEach(disposeUniqueMat);
    else if (material) disposeUniqueMat(material);
  });
}

/**
 * Marks procedural `CanvasTexture` / `DataTexture` instances across one or more scenes
 * (including backgrounds and ShaderMaterial uniforms) for re-upload after a WebGL
 * context restoration so baked backdrops, plaques, and LUTs never return black.
 */
export function refreshProceduralTextures(roots: Iterable<Scene>): void {
  const refreshed = new Set<Texture>();
  const touchTex = (tex: unknown) => {
    if ((tex instanceof CanvasTexture || tex instanceof DataTexture) && !refreshed.has(tex)) {
      tex.needsUpdate = true;
      refreshed.add(tex);
    }
  };
  const touchMat = (mat: Material | null | undefined) => {
    if (!mat) return;
    const rec = mat as unknown as Record<string, unknown>;
    for (const slot of TEXTURE_SLOTS) {
      touchTex(rec[slot]);
    }
    const uniforms = (mat as { uniforms?: Record<string, { value?: unknown }> }).uniforms;
    if (uniforms) {
      for (const u of Object.values(uniforms)) {
        touchTex(u?.value);
      }
    }
  };
  for (const root of roots) {
    touchTex(root.background);
    root.traverse((obj: Object3D) => {
      const mat = (obj as { material?: Material | Material[] }).material;
      if (Array.isArray(mat)) {
        for (const m of mat) touchMat(m);
      } else {
        touchMat(mat);
      }
    });
  }
}

export type StudioRendererOptions = {
  canvas?: HTMLCanvasElement;
  alpha?: boolean;
  toneMappingExposure?: number;
  shadowMapEnabled?: boolean;
  /** When false, Three.js only re-renders shadow maps when `renderer.shadowMap.needsUpdate = true`. */
  shadowAutoUpdate?: boolean;
  stencil?: boolean;
};

/**
 * Shared Three.js WebGL2 renderer factory (P1-3).
 *
 * Enforces identical AgX tone mapping, sRGB output color space, soft shadow map
 * type (`PCFShadowMap` per Three.js r187), and high-performance GPU preference
 * across every 3D lesson.
 */
export function createStudioRenderer(options: StudioRendererOptions = {}): WebGLRenderer {
  const renderer = new WebGLRenderer({
    ...(options.canvas ? { canvas: options.canvas } : {}),
    antialias: true,
    alpha: options.alpha ?? false,
    ...(options.stencil !== undefined ? { stencil: options.stencil } : {}),
    powerPreference: 'high-performance',
  });
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.toneMapping = AgXToneMapping;
  renderer.toneMappingExposure = options.toneMappingExposure ?? 1.06;
  renderer.shadowMap.enabled = options.shadowMapEnabled ?? false;
  renderer.shadowMap.type = PCFShadowMap;
  if (options.shadowAutoUpdate !== undefined) {
    renderer.shadowMap.autoUpdate = options.shadowAutoUpdate;
    if (!options.shadowAutoUpdate && renderer.shadowMap.enabled) {
      renderer.shadowMap.needsUpdate = true;
    }
  }
  return renderer;
}

export type StudioOrbitOptions = {
  target?: Vector3 | readonly [number, number, number];
  dampingFactor?: number;
  rotateSpeed?: number;
  enablePan?: boolean;
  minDistance?: number;
  maxDistance?: number;
  minPolarAngle?: number;
  maxPolarAngle?: number;
};

export function createStudioOrbitControls(
  camera: Camera,
  domElement: HTMLElement,
  options: StudioOrbitOptions = {},
): OrbitControls {
  const controls = new OrbitControls(camera, domElement);
  controls.enableDamping = true;
  controls.dampingFactor = options.dampingFactor ?? 0.085;
  // Safe classroom turntable defaults: lock world +Y up (zero roll), prevent right-click/two-finger pan-away,
  // and keep a ~2.3° polar dead-zone so top/bottom inspection stays smooth without gimbal flip.
  controls.rotateSpeed = options.rotateSpeed ?? 0.8;
  controls.enablePan = options.enablePan ?? false;
  controls.minPolarAngle = options.minPolarAngle ?? 0.04;
  controls.maxPolarAngle = options.maxPolarAngle ?? Math.PI - 0.04;
  if (options.minDistance !== undefined) controls.minDistance = options.minDistance;
  if (options.maxDistance !== undefined) controls.maxDistance = options.maxDistance;
  if (options.target) {
    if (Array.isArray(options.target)) {
      controls.target.set(options.target[0], options.target[1], options.target[2]);
    } else {
      controls.target.copy(options.target as Vector3);
    }
  }
  controls.update();

  const round3 = (n: number) => Number(n.toFixed(3));
  const unregisterRig = getSceneDirector().registerCameraRig({
    getPose: () => ({
      pos: [round3(camera.position.x), round3(camera.position.y), round3(camera.position.z)],
      target: [round3(controls.target.x), round3(controls.target.y), round3(controls.target.z)],
    }),
    setPose: (pos, target, smooth = false) => {
      controls.dispatchEvent({ type: 'start' });
      const prevDamping = controls.enableDamping;
      if (!smooth) controls.enableDamping = false;
      camera.position.set(pos[0], pos[1], pos[2]);
      controls.target.set(target[0], target[1], target[2]);
      controls.update();
      controls.enableDamping = prevDamping;
      controls.dispatchEvent({ type: 'change' });
      controls.dispatchEvent({ type: 'end' });
    },
  });
  const originalDispose = controls.dispose.bind(controls);
  controls.dispose = () => {
    unregisterRig();
    originalDispose();
  };

  return controls;
}

/**
 * Shared GLTFLoader factory (P1-3 / P1-5).
 *
 * Centralizing loader construction keeps WebP/quantization handling in
 * a single module for all 3D lessons.
 */
export function createStudioGltfLoader(): GLTFLoader {
  return new GLTFLoader();
}

/**
 * Decode a base64-encoded gzip payload into a raw ArrayBuffer.
 * Prefers the browser's native `DecompressionStream('gzip')` and transparently falls back
 * to pure-JS `fflate.gunzipSync` (bundled with Three.js, zero WASM) on legacy classroom browsers.
 */
export async function decodeGzipBase64ToArrayBuffer(base64: string): Promise<ArrayBuffer> {
  const cleaned = base64.replace(/\s+/g, '');
  const binary = atob(cleaned);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  if (typeof DecompressionStream !== 'undefined') {
    try {
      const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
      return await new Response(stream).arrayBuffer();
    } catch {
      // Fall back to pure-JS gunzip below if native stream fails
    }
  }
  const inflated = gunzipSync(bytes);
  return inflated.buffer.slice(inflated.byteOffset, inflated.byteOffset + inflated.byteLength);
}

/**
 * Unified GLB loader supporting both normal URLs (`dist/` / `pnpm dev`) and
 * out-of-script gzip-compressed payloads (`pvl-gz-asset:<elementId>`) injected
 * by `build-offline-html.mjs` to eliminate synchronous JS parsing of megabyte
 * base64 strings while cutting standalone HTML weight (ADR-059).
 */
export function loadStudioGltf(
  loader: GLTFLoader,
  url: string,
  onLoad: (gltf: GLTF) => void,
  onError?: (err: unknown) => void,
): void {
  if (!url.startsWith(PVL_GZIP_ASSET_PREFIX)) {
    loader.load(url, onLoad, undefined, onError);
    return;
  }
  const elementId = url.slice(PVL_GZIP_ASSET_PREFIX.length);
  const el = typeof document !== 'undefined' ? document.getElementById(elementId) : null;
  const payload = el?.textContent?.trim() ?? '';
  if (!payload) {
    onError?.(new Error(`Missing offline gzip GLB payload element #${elementId}`));
    return;
  }
  decodeGzipBase64ToArrayBuffer(payload)
    .then((buffer) => {
      loader.parse(buffer, '', onLoad, (parseErr) => onError?.(parseErr));
    })
    .catch((err) => onError?.(err));
}

export type WebGLContextRecoveryHandlers = {
  onLost?: () => void;
  onRestored?: () => void;
};

/**
 * Shared WebGL context-loss / restoration lifecycle helper (ADR-059).
 * Prevents silent black canvases on integrated classroom GPUs and exposes
 * deterministic `data-context-lost` state for UI fallback banners.
 */
export function bindWebGLContextRecovery(
  canvas: HTMLCanvasElement,
  handlers: WebGLContextRecoveryHandlers = {},
): () => void {
  const onContextLost = (event: Event) => {
    event.preventDefault();
    canvas.dataset.contextLost = '1';
    handlers.onLost?.();
  };
  const onContextRestored = () => {
    delete canvas.dataset.contextLost;
    handlers.onRestored?.();
  };
  canvas.addEventListener('webglcontextlost', onContextLost);
  canvas.addEventListener('webglcontextrestored', onContextRestored);
  return () => {
    canvas.removeEventListener('webglcontextlost', onContextLost);
    canvas.removeEventListener('webglcontextrestored', onContextRestored);
  };
}

/**
 * Computes a view-adaptive drag plane for 3D bench/slider manipulation so rays
 * never become parallel to the plane under top-down or end-on camera angles.
 */
export function computeAdaptiveDragPlane(
  camera: Camera,
  anchorPoint: Vector3,
  outPlane: Plane,
  options: { anchorZZeroForFrontView?: boolean; tmpCamDir?: Vector3 } = {},
): Plane {
  const camDir = options.tmpCamDir ?? new Vector3();
  camera.getWorldDirection(camDir);
  if (Math.abs(camDir.y) >= 0.72) {
    return outPlane.setFromNormalAndCoplanarPoint(new Vector3(0, 1, 0), anchorPoint);
  }
  if (Math.abs(camDir.z) >= 0.25) {
    if (options.anchorZZeroForFrontView) {
      return outPlane.set(new Vector3(0, 0, 1), 0);
    }
    const horizNormal = new Vector3(camDir.x, 0, camDir.z);
    if (horizNormal.lengthSq() < 1e-4) horizNormal.set(0, 0, 1);
    else horizNormal.normalize();
    return outPlane.setFromNormalAndCoplanarPoint(horizNormal, anchorPoint);
  }
  const horizNormal = new Vector3(camDir.x, 0, camDir.z);
  if (horizNormal.lengthSq() < 1e-4) {
    return outPlane.setFromNormalAndCoplanarPoint(camDir.clone().negate(), anchorPoint);
  }
  horizNormal.normalize();
  return outPlane.setFromNormalAndCoplanarPoint(horizNormal, anchorPoint);
}
