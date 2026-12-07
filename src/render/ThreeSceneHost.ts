import {
  AgXToneMapping,
  PCFSoftShadowMap,
  SRGBColorSpace,
  WebGLRenderer,
  type Camera,
  type Mesh,
  type Object3D,
  type Vector3,
} from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const TEXTURE_SLOTS = [
  'map',
  'alphaMap',
  'aoMap',
  'bumpMap',
  'displacementMap',
  'emissiveMap',
  'envMap',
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
    const mesh = child as Mesh;
    if (mesh.geometry) mesh.geometry.dispose();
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
};

/**
 * Shared Three.js WebGL2 renderer factory (P1-3).
 *
 * Enforces identical AgX tone mapping, sRGB output color space, soft shadow map
 * type, and high-performance GPU preference across every 3D lesson.
 */
export function createStudioRenderer(options: StudioRendererOptions = {}): WebGLRenderer {
  const renderer = new WebGLRenderer({
    ...(options.canvas ? { canvas: options.canvas } : {}),
    antialias: true,
    alpha: options.alpha ?? false,
    powerPreference: 'high-performance',
  });
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.toneMapping = AgXToneMapping;
  renderer.toneMappingExposure = options.toneMappingExposure ?? 1.06;
  renderer.shadowMap.enabled = options.shadowMapEnabled ?? false;
  renderer.shadowMap.type = PCFSoftShadowMap;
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
  if (options.rotateSpeed !== undefined) controls.rotateSpeed = options.rotateSpeed;
  if (options.enablePan !== undefined) controls.enablePan = options.enablePan;
  if (options.minDistance !== undefined) controls.minDistance = options.minDistance;
  if (options.maxDistance !== undefined) controls.maxDistance = options.maxDistance;
  if (options.minPolarAngle !== undefined) controls.minPolarAngle = options.minPolarAngle;
  if (options.maxPolarAngle !== undefined) controls.maxPolarAngle = options.maxPolarAngle;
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
 * Centralizing loader construction keeps WebP/Meshopt/quantization handling in
 * a single module for all 3D lessons.
 */
export function createStudioGltfLoader(): GLTFLoader {
  return new GLTFLoader();
}
