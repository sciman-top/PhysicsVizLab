import {
  AgXToneMapping,
  PCFShadowMap,
  Plane,
  SRGBColorSpace,
  Vector3,
  WebGLRenderer,
  type Camera,
  type Mesh,
  type Object3D,
} from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { gunzipSync } from 'three/addons/libs/fflate.module.js';
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js';

export const PVL_GZIP_ASSET_PREFIX = 'pvl-gz-asset:';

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

export function disposeMaterial(material: unknown): void {
  const mat = material as { dispose?: () => void } & Record<string, unknown>;
  mat.dispose?.();
  for (const slot of TEXTURE_SLOTS) {
    const texture = mat[slot] as { dispose?: () => void } | undefined;
    texture?.dispose?.();
  }
}

export function disposeObject(object: Object3D): void {
  object.traverse((child) => {
    const inst = child as { isInstancedMesh?: boolean; dispose?: () => void };
    if (inst.isInstancedMesh && typeof inst.dispose === 'function') {
      inst.dispose();
    }
    const mesh = child as Mesh;
    if (!(child as { isSprite?: boolean }).isSprite && mesh.geometry) mesh.geometry.dispose();
    const material = mesh.material;
    if (Array.isArray(material)) material.forEach((item) => disposeMaterial(item));
    else if (material) disposeMaterial(material);
  });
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
