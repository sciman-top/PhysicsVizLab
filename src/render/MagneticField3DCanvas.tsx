import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AdditiveBlending,
  AmbientLight,
  BackSide,
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  CapsuleGeometry,
  CatmullRomCurve3,
  Color,
  ConeGeometry,
  CylinderGeometry,
  DirectionalLight,
  EdgesGeometry,
  Group,
  InstancedMesh,
  LinearFilter,
  LineBasicMaterial,
  LineSegments,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  PerspectiveCamera,
  Plane,
  Points,
  Quaternion,
  Scene,
  ShaderMaterial,
  SphereGeometry,
  SRGBColorSpace,
  TubeGeometry,
  Vector2,
  Vector3,
  type Object3D,
  type WebGLRenderer,
} from 'three';
import {
  BAR_MAGNET_SPEC,
  EARTH_SPEC,
  HORSESHOE_MAGNET_SPEC,
  evaluateHorizontalMagneticField,
  evaluateProbeMagneticField,
  generateSceneFieldLines,
  geoLatLonToUnitVec,
  type FieldLineCurve,
  type MagneticSceneId,
  type WmmDipoleState,
} from '../domain/magneticField';
import { evaluateWmm2025Geodetic, findWmm2025DipPoles } from '../domain/wmm2025';
import {
  bindPageVisibilityPause,
  computeCappedPixelRatio,
  createQualityGovernor,
  type QualityMode,
  type QualityTier,
} from './qualityGovernor';
import {
  bindWebGLContextRecovery,
  createStudioGltfLoader,
  createStudioOrbitControls,
  createStudioRenderer,
  disposeObject,
  loadStudioGltf,
  refreshProceduralTextures,
} from './ThreeSceneHost';
import {
  createThreePointerDragController,
  type ThreePointerDragController,
} from './threePointerDrag';
import {
  createLabMicroSurfaceMaps,
  createStudioBackdropTexture,
  createTeachingStudioEnv,
  tunePhysicalLabMaterials,
  upgradeStudioEnvironment,
  type StudioEnvHandle,
} from './studioLookDev';
import { createSafeFrameLoop } from './frameScheduler';
import { createCameraMotionRig } from './cameraMotionRig';
import { prefersReducedMotion } from '../runtime/reducedMotion';
import { createEarthTexturePack, type EarthTexturePack } from './magneticEarthTextures';
import magneticFieldGlbUrl from '../../assets/models/magnetic-field/magnetic-field.glb?url';

export interface MagneticFieldOverlayLabel {
  id: string;
  text: string;
  subtext?: string;
  world: [number, number, number];
  dx: number;
  dy: number;
  tone: 'geo' | 'mag-s' | 'mag-n' | 'china' | 'city';
}

export type MagneticCameraCommandType = 'reset' | 'china' | 'section2d' | 'top' | 'bottom';

export interface MagneticFieldCanvasProps {
  sceneId: MagneticSceneId;
  translucent: boolean;
  section2d: boolean;
  showCompass: boolean;
  compassMode?: '3d' | 'horizontal';
  showFieldLines?: boolean;
  showDirectionPulses?: boolean;
  showEarthLabels: boolean;
  playing: boolean;
  qualityMode: QualityMode;
  earthDipole: WmmDipoleState;
  cameraCommand: { id: number; type: MagneticCameraCommandType } | null;
  recordingActive: boolean;
  onRecordingProgress?: (progress01: number) => void;
  onRecordingFinished?: (result: { ok: boolean; mimeType?: string; message: string }) => void;
  onQualityTierChange?: (tier: QualityTier) => void;
  onRenderStatusChange?: (status: { ready: boolean; error?: string }) => void;
}

const DEFAULT_CAMERA: Record<MagneticSceneId, { pos: [number, number, number]; target: [number, number, number] }> = {
  bar: { pos: [1.65, 2.15, 7.15], target: [0, -0.06, 0] },
  horseshoe: { pos: [-1.65, 1.9, 6.7], target: [0, -0.06, 0] },
  // East Asia / China default framing (aligned with chinaCameraPosition)
  earth: { pos: [-0.18, 2.35, -5.35], target: [0, 0, 0] },
};

function computeCameraPreset(
  sceneId: MagneticSceneId,
  type: MagneticCameraCommandType,
): { pos: Vector3; target: Vector3 } {
  if (type === 'china') {
    return { pos: chinaCameraPosition(), target: new Vector3(0, 0, 0) };
  }
  if (type === 'section2d') {
    const dist = sceneId === 'earth' ? 5.8 : 6.9;
    return { pos: new Vector3(0, 0, dist), target: new Vector3(0, 0, 0) };
  }
  if (type === 'top') {
    // Slight horizontal offset keeps polar angle inside [0.03, PI - 0.03] for gimbal-free OrbitControls
    if (sceneId === 'earth') {
      return { pos: new Vector3(0, 5.2, -0.32), target: new Vector3(0, 0, 0) };
    }
    const y = sceneId === 'bar' ? 7.2 : 6.7;
    return { pos: new Vector3(0, y, 0.36), target: new Vector3(0, 0, 0) };
  }
  if (type === 'bottom') {
    if (sceneId === 'earth') {
      return { pos: new Vector3(0, -5.2, -0.32), target: new Vector3(0, 0, 0) };
    }
    const y = sceneId === 'bar' ? -7.2 : -6.7;
    return { pos: new Vector3(0, y, 0.36), target: new Vector3(0, 0, 0) };
  }
  if (sceneId === 'earth') {
    return { pos: chinaCameraPosition(), target: new Vector3(0, 0, 0) };
  }
  const def = DEFAULT_CAMERA[sceneId];
  return { pos: new Vector3(...def.pos), target: new Vector3(...def.target) };
}

const DEFAULT_EARTH_CHINA_PROBE = (() => {
  // Centered over Central China (31.5°N, 111.5°E, cleanly spaced between Beijing & Guangzhou) at surface ring radius 1.12
  // so opening the horizontal compass immediately demonstrates East Asia's westward declination without touching city pins.
  const u = geoLatLonToUnitVec(31.5, 111.5);
  const r = 1.12;
  return [u.x * r, u.y * r, u.z * r] as [number, number, number];
})();

const DEFAULT_PROBE_POS: Record<MagneticSceneId, [number, number, number]> = {
  bar: [0.0, 1.45, 0.0],
  horseshoe: [-0.72, 0.0, 0.0],
  earth: DEFAULT_EARTH_CHINA_PROBE,
};

function chinaCameraPosition(radius = 5.15): Vector3 {
  // Low-elevation view (16°N, 114.8°E) keeps Earth's geographic axis upright & balanced
  // between North & South poles while centering China (Guangzhou 23.1°N / Beijing 39.9°N).
  const dir = geoLatLonToUnitVec(16.0, 114.8);
  return new Vector3(dir.x * radius, dir.y * radius, dir.z * radius);
}

// Custom glowing energy-pulse particle shader (replaces rigid arrows with smooth luminous pulses)
function createPulseParticleMaterial(): ShaderMaterial {
  return new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    uniforms: {
      uPixelRatio: { value: 1.0 },
    },
    vertexShader: `
      attribute float aSize;
      attribute float aAlpha;
      attribute vec3 aColor;
      varying float vAlpha;
      varying vec3 vColor;
      uniform float uPixelRatio;
      void main() {
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        float camDist = -mvPosition.z;
        float nearFade = smoothstep(1.0, 2.2, camDist);
        vAlpha = aAlpha * nearFade;
        vColor = aColor;
        gl_PointSize = aSize * uPixelRatio * (240.0 / max(1.5, camDist));
        gl_Position = projectionMatrix * mvPosition;
      }
    `,
    fragmentShader: `
      varying float vAlpha;
      varying vec3 vColor;
      void main() {
        vec2 uv = gl_PointCoord - vec2(0.5);
        float d = length(uv) * 2.0;
        if (d > 1.0) discard;
        float core = exp(-d * d * 5.2);
        float halo = pow(1.0 - d, 2.2) * 0.65;
        vec3 col = mix(vColor, vec3(1.0), core * 0.65);
        gl_FragColor = vec4(col, (core + halo) * vAlpha);
      }
    `,
  });
}

// Field-line 3D tube material with smooth camera near-distance fade so no tube skimming
// close to the lens ever perspective-blows up into a thick foreground ribbon.
function createFieldTubeMaterial(opacity: number): ShaderMaterial {
  return new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    uniforms: {
      uOpacity: { value: opacity },
      uNearFadeStart: { value: 1.25 },
      uNearFadeEnd: { value: 2.55 },
    },
    vertexShader: `
      attribute vec3 color;
      varying vec3 vColor;
      varying float vNearFade;
      uniform float uNearFadeStart;
      uniform float uNearFadeEnd;
      void main() {
        vColor = color;
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        float camDist = -mvPos.z;
        vNearFade = smoothstep(uNearFadeStart, uNearFadeEnd, camDist);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: `
      uniform float uOpacity;
      varying vec3 vColor;
      varying float vNearFade;
      void main() {
        float a = uOpacity * vNearFade;
        if (a <= 0.002) discard;
        gl_FragColor = vec4(vColor, a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}

// Sun-weighted Rayleigh Fresnel atmospheric rim glow for Earth orbital realism
function createEarthAtmosphereMaterial(): ShaderMaterial {
  return new ShaderMaterial({
    side: BackSide,
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    uniforms: {
      uColor: { value: new Color('#5ab2ff') },
      uIntensity: { value: 0.88 },
      uSunDir: { value: new Vector3(-6.2, 3.2, -4.2).normalize() },
    },
    vertexShader: `
      varying vec3 vNormal;
      varying vec3 vWorldNormal;
      varying vec3 vViewPos;
      void main() {
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vViewPos = -mvPos.xyz;
        vNormal = normalize(normalMatrix * normal);
        vWorldNormal = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: `
      uniform vec3 uColor;
      uniform float uIntensity;
      uniform vec3 uSunDir;
      varying vec3 vNormal;
      varying vec3 vWorldNormal;
      varying vec3 vViewPos;
      void main() {
        vec3 viewDir = normalize(vViewPos);
        // BackSide normal faces away from camera near edge -> pow gives soft outer rim halo
        float fresnel = pow(max(0.0, 0.72 - dot(-vNormal, viewDir)), 3.2);
        // Weight scattering toward sunlit hemisphere while keeping subtle dark-limb definition
        float sunWeight = smoothstep(-0.38, 0.55, dot(normalize(vWorldNormal), normalize(uSunDir)));
        float limb = mix(0.24, 1.0, sunWeight);
        vec3 scatterCol = mix(vec3(0.18, 0.45, 0.92), uColor, sunWeight);
        gl_FragColor = vec4(scatterCol, fresnel * uIntensity * limb);
      }
    `,
  });
}

// 2D Cross-section glass plate + 3D InstancedMesh PBR metallic iron filings (1 draw call)
function createSectionIronFilingsAssembly(): {
  group: Group;
  updateForScene: (sceneId: MagneticSceneId, earthDipole: WmmDipoleState) => void;
  dispose: () => void;
} {
  const group = new Group();
  group.name = 'Section2D_Glass_And_Filings';
  group.visible = false;

  const plateW = 7.8;
  const plateH = 4.6;
  const plateThickness = 0.024;
  const plateGeo = new BoxGeometry(plateW, plateH, plateThickness);
  const plateMat = new MeshPhysicalMaterial({
    color: '#bae6fd',
    transparent: true,
    opacity: 0.075,
    roughness: 0.14,
    metalness: 0.0,
    reflectivity: 0.65,
    clearcoat: 0.6,
    clearcoatRoughness: 0.12,
    envMapIntensity: 0.85,
    depthWrite: false,
  });
  const plateMesh = new Mesh(plateGeo, plateMat);
  plateMesh.name = 'Section2D_GlassPlate';
  group.add(plateMesh);

  const edgeGeo = new EdgesGeometry(plateGeo);
  const edgeMat = new LineBasicMaterial({
    color: '#7dd3fc',
    transparent: true,
    opacity: 0.34,
    depthWrite: false,
  });
  const edgeLines = new LineSegments(edgeGeo, edgeMat);
  edgeLines.name = 'Section2D_GlassRim';
  group.add(edgeLines);

  const filingCount = 2600;
  const filingGeo = new CapsuleGeometry(0.0085, 0.052, 3, 6);
  const filingMat = new MeshStandardMaterial({
    color: '#7b8794',
    metalness: 0.92,
    roughness: 0.32,
    envMapIntensity: 1.48,
  });
  const filings = new InstancedMesh(filingGeo, filingMat, filingCount);
  filings.name = 'Section2D_IronFilings';
  filings.instanceMatrix.setUsage(35044); // StaticDrawUsage
  group.add(filings);

  const dummy = new Group();
  const upAxis = new Vector3(0, 1, 0);
  const dirVec = new Vector3();
  const qTmp = new Quaternion();

  const isInsideMagnetFootprint = (sceneId: MagneticSceneId, x: number, y: number): boolean => {
    if (sceneId === 'bar') {
      return (
        Math.abs(x) < BAR_MAGNET_SPEC.halfLength + 0.09
        && Math.abs(y) < BAR_MAGNET_SPEC.halfHeight + 0.09
      );
    }
    if (sceneId === 'horseshoe') {
      const tipX = HORSESHOE_MAGNET_SPEC.tipX - 0.09;
      const bendX = HORSESHOE_MAGNET_SPEC.bendCenterX;
      const armY = HORSESHOE_MAGNET_SPEC.armY;
      const halfT = HORSESHOE_MAGNET_SPEC.halfThickness + 0.09;
      if (x >= tipX && x <= bendX) {
        if (Math.abs(y - armY) < halfT || Math.abs(y + armY) < halfT) return true;
      }
      if (x >= bendX) {
        const r = Math.hypot(x - bendX, y);
        if (r > armY - halfT && r < armY + halfT) return true;
      }
    }
    return false;
  };

  const updateForScene = (sceneId: MagneticSceneId, earthDipole: WmmDipoleState) => {
    if (sceneId === 'earth') {
      filings.count = 0;
      return;
    }
    let seed = sceneId === 'bar' ? 419283 : 982137;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };

    let placed = 0;
    let attempts = 0;
    const maxAttempts = filingCount * 5;
    while (placed < filingCount && attempts < maxAttempts) {
      attempts += 1;
      const x = (rand() - 0.5) * (plateW - 0.36);
      const y = (rand() - 0.5) * (plateH - 0.32);
      if (isInsideMagnetFootprint(sceneId, x, y)) continue;

      const b = evaluateProbeMagneticField(sceneId, { x, y, z: 0 }, earthDipole);
      const mag = Math.hypot(b.x, b.y, b.z);
      if (mag < 1e-6) continue;

      // Natural physical clustering: denser filings where |B| is stronger near poles
      const strengthProb = Math.min(1.0, 0.24 + 0.76 * Math.min(1, Math.log1p(mag * 4.0) / 2.2));
      if (rand() > strengthProb) continue;

      // Add subtle physical grain jitter so filings look organic rather than rigid CAD ticks
      const jitterAng = (rand() - 0.5) * 0.14;
      const bx = b.x / mag;
      const by = b.y / mag;
      const cosJ = Math.cos(jitterAng);
      const sinJ = Math.sin(jitterAng);
      const tx = bx * cosJ - by * sinJ;
      const ty = bx * sinJ + by * cosJ;
      // Slight out-of-plane tilt near strong poles (mimics filings standing up slightly)
      const tz = (rand() - 0.5) * 0.18 * Math.min(1, mag * 0.6);

      dirVec.set(tx, ty, tz).normalize();
      qTmp.setFromUnitVectors(upAxis, dirVec);

      const sideSign = placed % 2 === 0 ? 1 : -1;
      const zOff = sideSign * (plateThickness * 0.5 + 0.008 + rand() * 0.006);
      dummy.position.set(x, y, zOff);
      dummy.quaternion.copy(qTmp);
      const lenScale = 0.72 + rand() * 0.62;
      const radScale = 0.80 + rand() * 0.45;
      dummy.scale.set(radScale, lenScale, radScale);
      dummy.updateMatrix();
      filings.setMatrixAt(placed, dummy.matrix);
      placed += 1;
    }
    filings.count = placed;
    filings.instanceMatrix.needsUpdate = true;
  };

  return {
    group,
    updateForScene,
    dispose: () => {
      plateGeo.dispose();
      plateMat.dispose();
      edgeGeo.dispose();
      edgeMat.dispose();
      filingGeo.dispose();
      filingMat.dispose();
    },
  };
}

// Build starry deep-space background points for Earth scene
function createStarfield(): Points {
  const count = 900;
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const sizes = new Float32Array(count);
  const alphas = new Float32Array(count);

  let seed = 133791;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  for (let i = 0; i < count; i += 1) {
    const u = rand();
    const v = rand();
    const theta = u * Math.PI * 2;
    const phi = Math.acos(2 * v - 1);
    const r = 18 + rand() * 16;
    positions[i * 3] = r * Math.sin(phi) * Math.cos(theta);
    positions[i * 3 + 1] = r * Math.cos(phi);
    positions[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);

    const tint = rand();
    colors[i * 3] = tint > 0.7 ? 0.82 : 0.94;
    colors[i * 3 + 1] = tint > 0.7 ? 0.92 : 0.96;
    colors[i * 3 + 2] = 1.0;
    sizes[i] = 0.08 + rand() * 0.14;
    alphas[i] = 0.25 + rand() * 0.55;
  }

  const geo = new BufferGeometry();
  geo.setAttribute('position', new BufferAttribute(positions, 3));
  geo.setAttribute('aColor', new BufferAttribute(colors, 3));
  geo.setAttribute('aSize', new BufferAttribute(sizes, 1));
  geo.setAttribute('aAlpha', new BufferAttribute(alphas, 1));

  const mat = createPulseParticleMaterial();
  const pts = new Points(geo, mat);
  pts.name = 'Earth_Starfield';
  return pts;
}

interface FieldVisualHandle {
  group: Group;
  curves: FieldLineCurve[];
  pulsePoints: Points;
  pulseMat: ShaderMaterial;
  pulsePositions: Float32Array;
  pulseAlphas: Float32Array;
  pulseColors: Float32Array;
  pulseSizes: Float32Array;
  pulseCurveIdx: Int32Array;
  pulsePhase: Float32Array;
  pulseSpeed: Float32Array;
  pulseTailStep: Float32Array;
  tailCount: number;
  lineMeshes: Array<{ obj: Object3D; inSection: boolean; insideOnly: boolean }>;
  dispose: () => void;
}

function mergeColoredTubeGeometries(geometries: BufferGeometry[]): BufferGeometry | null {
  if (geometries.length === 0) return null;
  let totalVerts = 0;
  let totalIndices = 0;
  for (const geo of geometries) {
    const pos = geo.getAttribute('position') as BufferAttribute | undefined;
    if (!pos) continue;
    totalVerts += pos.count;
    totalIndices += geo.index ? geo.index.count : pos.count;
  }
  if (totalVerts === 0) return null;

  const positions = new Float32Array(totalVerts * 3);
  const colors = new Float32Array(totalVerts * 3);
  const useUint32 = totalVerts > 65535;
  const indices = useUint32 ? new Uint32Array(totalIndices) : new Uint16Array(totalIndices);

  let vOffset = 0;
  let iOffset = 0;
  for (const geo of geometries) {
    const pos = geo.getAttribute('position') as BufferAttribute | undefined;
    const col = geo.getAttribute('color') as BufferAttribute | undefined;
    if (!pos || !col) {
      geo.dispose();
      continue;
    }
    positions.set(pos.array as Float32Array, vOffset * 3);
    colors.set(col.array as Float32Array, vOffset * 3);
    if (geo.index) {
      const idxArr = geo.index.array;
      for (let i = 0; i < idxArr.length; i += 1) {
        indices[iOffset + i] = idxArr[i]! + vOffset;
      }
      iOffset += idxArr.length;
    } else {
      for (let i = 0; i < pos.count; i += 1) {
        indices[iOffset + i] = vOffset + i;
      }
      iOffset += pos.count;
    }
    vOffset += pos.count;
    geo.dispose();
  }

  const merged = new BufferGeometry();
  merged.setAttribute('position', new BufferAttribute(positions, 3));
  merged.setAttribute('color', new BufferAttribute(colors, 3));
  merged.setIndex(new BufferAttribute(indices, 1));
  return merged;
}

function buildLineSegmentsBatch(
  segments: Array<{ positions: Float32Array; colors: Float32Array }>,
): BufferGeometry | null {
  if (segments.length === 0) return null;
  let totalPairs = 0;
  for (const seg of segments) {
    const ptCount = seg.positions.length / 3;
    if (ptCount >= 2) totalPairs += ptCount - 1;
  }
  if (totalPairs === 0) return null;

  const positions = new Float32Array(totalPairs * 2 * 3);
  const colors = new Float32Array(totalPairs * 2 * 3);
  let out = 0;
  for (const seg of segments) {
    const ptCount = seg.positions.length / 3;
    for (let i = 0; i < ptCount - 1; i += 1) {
      const a = i * 3;
      const b = (i + 1) * 3;
      positions[out] = seg.positions[a]!;
      positions[out + 1] = seg.positions[a + 1]!;
      positions[out + 2] = seg.positions[a + 2]!;
      colors[out] = seg.colors[a]!;
      colors[out + 1] = seg.colors[a + 1]!;
      colors[out + 2] = seg.colors[a + 2]!;
      out += 3;
      positions[out] = seg.positions[b]!;
      positions[out + 1] = seg.positions[b + 1]!;
      positions[out + 2] = seg.positions[b + 2]!;
      colors[out] = seg.colors[b]!;
      colors[out + 1] = seg.colors[b + 1]!;
      colors[out + 2] = seg.colors[b + 2]!;
      out += 3;
    }
  }
  const geo = new BufferGeometry();
  geo.setAttribute('position', new BufferAttribute(positions, 3));
  geo.setAttribute('color', new BufferAttribute(colors, 3));
  return geo;
}

function buildFieldVisuals(
  sceneId: MagneticSceneId,
  curves: FieldLineCurve[],
  isHighQuality: boolean,
): FieldVisualHandle {
  const group = new Group();
  group.name = `FieldLines_${sceneId}`;
  const lineMeshes: Array<{ obj: Object3D; inSection: boolean; insideOnly: boolean }> = [];

  const extPoleColor = sceneId === 'earth' ? new Color('#7dd3fc') : new Color('#4fc3f7');
  const extFarColor = sceneId === 'earth' ? new Color('#1e3a8a') : new Color('#1e40af');
  const intColor = new Color('#fbbf24');

  // Batch static tubes & line segments into <= 6 draw calls (section vs non-section, external vs internal)
  const extTubeSectionGeos: BufferGeometry[] = [];
  const extTubeOtherGeos: BufferGeometry[] = [];
  const extLineSectionSegs: Array<{ positions: Float32Array; colors: Float32Array }> = [];
  const extLineOtherSegs: Array<{ positions: Float32Array; colors: Float32Array }> = [];
  const intLineSectionSegs: Array<{ positions: Float32Array; colors: Float32Array }> = [];
  const intLineOtherSegs: Array<{ positions: Float32Array; colors: Float32Array }> = [];

  for (const curve of curves) {
    if (curve.points.length < 3) continue;

    // Split curve into external segments & internal segments so translucent mode reveals S->N interior cleanly
    let segStart = 0;
    while (segStart < curve.points.length - 1) {
      const inside = curve.points[segStart]!.insideBody;
      let segEnd = segStart + 1;
      while (segEnd < curve.points.length && curve.points[segEnd]!.insideBody === inside) {
        segEnd += 1;
      }
      const slice = curve.points.slice(segStart, Math.min(curve.points.length, segEnd + 1));
      if (slice.length >= 2) {
        const pts3 = slice.map((s) => new Vector3(s.position.x, s.position.y, s.position.z));
        // Unify ALL external field lines to the same subtle 3D TubeGeometry thickness (no thick/thin mixing)
        const useTube = !inside;

        if (useTube && pts3.length >= 4) {
          const spline = new CatmullRomCurve3(pts3);
          const radialSegs = isHighQuality ? 6 : 5;
          const tubeSegs = Math.min(72, pts3.length * 2);
          const tubeRadius = sceneId === 'earth' ? 0.0080 : 0.0112;
          const tubeGeo = new TubeGeometry(spline, tubeSegs, tubeRadius, radialSegs, false);
          const posAttr = tubeGeo.getAttribute('position') as BufferAttribute;
          const colArr = new Float32Array(posAttr.count * 3);
          const cTmp = new Color();
          for (let v = 0; v < posAttr.count; v += 1) {
            const ringIdx = Math.min(tubeSegs, Math.floor(v / (radialSegs + 1)));
            const u = ringIdx / Math.max(1, tubeSegs);
            const sIdx = Math.min(slice.length - 1, Math.round(u * (slice.length - 1)));
            const str = slice[sIdx]!.strength01;
            let bright = 0.44 + 0.56 * Math.pow(str, 0.72);
            // Smoothly fade open bar-magnet axial lines near the viewport cutoff boundary
            // so finite-domain clipping never looks like a physical field-line endpoint.
            if (!curve.closed && sceneId !== 'earth') {
              const isStartOpen = segStart === 0;
              const isEndOpen = segEnd >= curve.points.length - 1;
              const fadeIn = isStartOpen ? Math.min(1, u / 0.22) : 1;
              const fadeOut = isEndOpen ? Math.min(1, (1 - u) / 0.22) : 1;
              bright *= Math.pow(Math.min(fadeIn, fadeOut), 1.4);
            }
            cTmp.lerpColors(extFarColor, extPoleColor, str).multiplyScalar(bright);
            colArr[v * 3] = cTmp.r;
            colArr[v * 3 + 1] = cTmp.g;
            colArr[v * 3 + 2] = cTmp.b;
          }
          tubeGeo.setAttribute('color', new BufferAttribute(colArr, 3));
          if (curve.inSectionPlane) extTubeSectionGeos.push(tubeGeo);
          else extTubeOtherGeos.push(tubeGeo);
        } else {
          const posArr = new Float32Array(slice.length * 3);
          const colArr = new Float32Array(slice.length * 3);
          const cTmp = new Color();
          for (let i = 0; i < slice.length; i += 1) {
            const s = slice[i]!;
            posArr[i * 3] = s.position.x;
            posArr[i * 3 + 1] = s.position.y;
            posArr[i * 3 + 2] = s.position.z;

            if (inside) {
              cTmp.copy(intColor).multiplyScalar(0.92);
            } else {
              // Bright near poles, gentle falloff at far lobes for crisp depth hierarchy
              let bright = 0.22 + 0.78 * Math.pow(s.strength01, 0.75);
              if (!curve.closed && sceneId !== 'earth') {
                const u = i / Math.max(1, slice.length - 1);
                const isStartOpen = segStart === 0;
                const isEndOpen = segEnd >= curve.points.length - 1;
                const fadeIn = isStartOpen ? Math.min(1, u / 0.22) : 1;
                const fadeOut = isEndOpen ? Math.min(1, (1 - u) / 0.22) : 1;
                bright *= Math.pow(Math.min(fadeIn, fadeOut), 1.4);
              }
              cTmp.lerpColors(extFarColor, extPoleColor, s.strength01).multiplyScalar(bright);
            }
            colArr[i * 3] = cTmp.r;
            colArr[i * 3 + 1] = cTmp.g;
            colArr[i * 3 + 2] = cTmp.b;
          }
          const seg = { positions: posArr, colors: colArr };
          if (inside) {
            if (curve.inSectionPlane) intLineSectionSegs.push(seg);
            else intLineOtherSegs.push(seg);
          } else if (curve.inSectionPlane) {
            extLineSectionSegs.push(seg);
          } else {
            extLineOtherSegs.push(seg);
          }
        }
      }
      segStart = segEnd;
    }
  }

  const addTubeBatch = (geos: BufferGeometry[], inSection: boolean) => {
    const merged = mergeColoredTubeGeometries(geos);
    if (!merged) return;
    const mat = createFieldTubeMaterial(sceneId === 'earth' ? 0.78 : 0.86);
    const mesh = new Mesh(merged, mat);
    group.add(mesh);
    lineMeshes.push({ obj: mesh, inSection, insideOnly: false });
  };

  const addLineBatch = (
    segs: Array<{ positions: Float32Array; colors: Float32Array }>,
    inSection: boolean,
    insideOnly: boolean,
  ) => {
    const merged = buildLineSegmentsBatch(segs);
    if (!merged) return;
    const mat = new LineBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: insideOnly ? 0.88 : (sceneId === 'earth' ? 0.44 : 0.46),
      blending: AdditiveBlending,
      depthWrite: false,
    });
    const lines = new LineSegments(merged, mat);
    lines.visible = !insideOnly;
    group.add(lines);
    lineMeshes.push({ obj: lines, inSection, insideOnly });
  };

  addTubeBatch(extTubeSectionGeos, true);
  addTubeBatch(extTubeOtherGeos, false);
  addLineBatch(extLineSectionSegs, true, false);
  addLineBatch(extLineOtherSegs, false, false);
  addLineBatch(intLineSectionSegs, true, true);
  addLineBatch(intLineOtherSegs, false, true);

  // Luminous comet-tail energy pulses flowing N -> S along every field line
  const pulsesPerCurve = isHighQuality ? 4 : 3;
  const tailCount = 4; // 1 bright head + 3 fading trailing beads for clear directionality
  const totalPulses = curves.length * pulsesPerCurve;
  const totalVerts = totalPulses * tailCount;
  const pulsePositions = new Float32Array(totalVerts * 3);
  const pulseColors = new Float32Array(totalVerts * 3);
  const pulseSizes = new Float32Array(totalVerts);
  const pulseAlphas = new Float32Array(totalVerts);
  const pulseCurveIdx = new Int32Array(totalPulses);
  const pulsePhase = new Float32Array(totalPulses);
  const pulseSpeed = new Float32Array(totalPulses);
  const pulseTailStep = new Float32Array(totalPulses);

  // Advance pulses at uniform physical arc-length speed so long outer loops do not race
  // faster than compact polar loops (avoids "weak field moves faster" visual inversion).
  const targetWorldSpeed = sceneId === 'earth' ? 1.25 : 1.55;
  const targetTailArcLen = sceneId === 'earth' ? 0.13 : 0.16;

  let pIdx = 0;
  for (let cIdx = 0; cIdx < curves.length; cIdx += 1) {
    const pts = curves[cIdx]!.points;
    let arcLen = 0;
    for (let j = 1; j < pts.length; j += 1) {
      const a = pts[j - 1]!.position;
      const b = pts[j]!.position;
      arcLen += Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
    }
    const safeLen = Math.max(1.2, arcLen);
    const phaseRate = targetWorldSpeed / safeLen;
    const tailStep = Math.min(0.036, targetTailArcLen / safeLen);

    for (let k = 0; k < pulsesPerCurve; k += 1) {
      pulseCurveIdx[pIdx] = cIdx;
      pulsePhase[pIdx] = (k / pulsesPerCurve + (cIdx * 0.137)) % 1;
      pulseSpeed[pIdx] = phaseRate;
      pulseTailStep[pIdx] = tailStep;
      pIdx += 1;
    }
  }

  const pulseGeo = new BufferGeometry();
  pulseGeo.setAttribute('position', new BufferAttribute(pulsePositions, 3));
  pulseGeo.setAttribute('aColor', new BufferAttribute(pulseColors, 3));
  pulseGeo.setAttribute('aSize', new BufferAttribute(pulseSizes, 1));
  pulseGeo.setAttribute('aAlpha', new BufferAttribute(pulseAlphas, 1));

  const pulseMat = createPulseParticleMaterial();
  const pulsePoints = new Points(pulseGeo, pulseMat);
  pulsePoints.frustumCulled = false;
  group.add(pulsePoints);

  return {
    group,
    curves,
    pulsePoints,
    pulseMat,
    pulsePositions,
    pulseAlphas,
    pulseColors,
    pulseSizes,
    pulseCurveIdx,
    pulsePhase,
    pulseSpeed,
    pulseTailStep,
    tailCount,
    lineMeshes,
    dispose: () => {
      disposeObject(group);
    },
  };
}

function updatePulses(
  handle: FieldVisualHandle,
  dt: number,
  playing: boolean,
  translucent: boolean,
  section2d: boolean,
  sceneId: MagneticSceneId,
): void {
  const {
    curves,
    pulsePositions,
    pulseAlphas,
    pulseColors,
    pulseSizes,
    pulseCurveIdx,
    pulsePhase,
    pulseSpeed,
    pulseTailStep,
    tailCount,
    pulsePoints,
  } = handle;

  const baseSize = sceneId === 'earth' ? 0.25 : 0.27;
  const count = pulseCurveIdx.length;
  for (let i = 0; i < count; i += 1) {
    const curve = curves[pulseCurveIdx[i]!]!;
    if (playing) {
      pulsePhase[i] = (pulsePhase[i]! + pulseSpeed[i]! * dt) % 1;
    }
    const maxIdx = curve.points.length - 1;
    const headPhase = pulsePhase[i]!;
    const tailStep = pulseTailStep[i]!;

    for (let t = 0; t < tailCount; t += 1) {
      const vIdx = i * tailCount + t;
      const tailPhase = (headPhase - t * tailStep + 1) % 1;
      const fIdx = tailPhase * maxIdx;
      const i0 = Math.min(maxIdx, Math.floor(fIdx));
      const i1 = Math.min(maxIdx, i0 + 1);
      const frac = fIdx - i0;
      const s0 = curve.points[i0]!;
      const s1 = curve.points[i1]!;

      pulsePositions[vIdx * 3] = s0.position.x + (s1.position.x - s0.position.x) * frac;
      pulsePositions[vIdx * 3 + 1] = s0.position.y + (s1.position.y - s0.position.y) * frac;
      pulsePositions[vIdx * 3 + 2] = s0.position.z + (s1.position.z - s0.position.z) * frac;

      const tailFalloff = Math.pow(1 - t / tailCount, 1.55);
      pulseSizes[vIdx] = baseSize * (0.48 + 0.52 * tailFalloff);

      const inside = s0.insideBody;
      const hiddenBySection = section2d && !curve.inSectionPlane;
      const hiddenByOpaque = inside && !translucent;

      if (hiddenBySection || hiddenByOpaque) {
        pulseAlphas[vIdx] = 0;
      } else if (inside) {
        pulseAlphas[vIdx] = 0.90 * tailFalloff;
        pulseColors[vIdx * 3] = 1.0;
        pulseColors[vIdx * 3 + 1] = 0.78;
        pulseColors[vIdx * 3 + 2] = 0.28;
      } else {
        const strength = s0.strength01;
        const endFade = curve.closed ? 1.0 : Math.sin(tailPhase * Math.PI);
        pulseAlphas[vIdx] = (0.34 + 0.66 * strength) * Math.min(1, endFade * 2.2) * tailFalloff;
        if (sceneId === 'earth') {
          pulseColors[vIdx * 3] = 0.42 + 0.48 * strength;
          pulseColors[vIdx * 3 + 1] = 0.86 + 0.14 * strength;
          pulseColors[vIdx * 3 + 2] = 1.0;
        } else {
          pulseColors[vIdx * 3] = 0.30 + 0.68 * strength;
          pulseColors[vIdx * 3 + 1] = 0.82 + 0.18 * strength;
          pulseColors[vIdx * 3 + 2] = 1.0;
        }
      }
    }
  }

  (pulsePoints.geometry.getAttribute('position') as BufferAttribute).needsUpdate = true;
  (pulsePoints.geometry.getAttribute('aAlpha') as BufferAttribute).needsUpdate = true;
  (pulsePoints.geometry.getAttribute('aColor') as BufferAttribute).needsUpdate = true;
  (pulsePoints.geometry.getAttribute('aSize') as BufferAttribute).needsUpdate = true;
}

export function MagneticField3DCanvas(props: MagneticFieldCanvasProps) {
  const {
    sceneId,
    translucent,
    section2d,
    showCompass,
    compassMode = '3d',
    showFieldLines = false,
    showDirectionPulses = true,
    showEarthLabels,
    playing,
    qualityMode,
    earthDipole,
    cameraCommand,
    recordingActive,
    onRecordingProgress,
    onRecordingFinished,
    onQualityTierChange,
    onRenderStatusChange,
  } = props;

  const containerRef = useRef<HTMLDivElement | null>(null);
  const [contextLost, setContextLost] = useState(false);

  // Cache Earth overlay label definitions & WMM2025 pole/declination math outside rAF (zero per-frame React re-renders)
  const earthLabelItems = useMemo<MagneticFieldOverlayLabel[]>(() => {
    const showCities = sceneId === 'earth' && showCompass && compassMode === 'horizontal';
    if (sceneId !== 'earth' || (!showEarthLabels && !showCities)) return [];
    const dipPoles = findWmm2025DipPoles(earthDipole.decimalYear);
    const fmtDec = (lat: number, lon: number) => {
      const dec = evaluateWmm2025Geodetic(lat, lon, 0, earthDipole.decimalYear).declinationDeg;
      return `${Math.abs(dec).toFixed(1)}°${dec < 0 ? 'W' : 'E'}`;
    };
    const items: MagneticFieldOverlayLabel[] = [];
    if (showEarthLabels) {
      items.push(
        { id: 'geo-n', text: '地理北极', world: [0, 1.12, 0], tone: 'geo', dx: -68, dy: 0 },
        { id: 'geo-s', text: '地理南极', world: [0, -1.12, 0], tone: 'geo', dx: -68, dy: 0 },
      );
      if (showFieldLines) {
        items.push(
          {
            id: 'mag-s',
            text: '地磁 S 极',
            subtext: `${dipPoles.northDipLatDeg.toFixed(1)}°N`,
            world: [
              dipPoles.northDipUnit.x * 1.38,
              dipPoles.northDipUnit.y * 1.38,
              dipPoles.northDipUnit.z * 1.38,
            ],
            tone: 'mag-s',
            dx: 92,
            dy: 10,
          },
          {
            id: 'mag-n',
            text: '地磁 N 极',
            subtext: `${Math.abs(dipPoles.southDipLatDeg).toFixed(1)}°S`,
            world: [
              dipPoles.southDipUnit.x * 1.38,
              dipPoles.southDipUnit.y * 1.38,
              dipPoles.southDipUnit.z * 1.38,
            ],
            tone: 'mag-n',
            dx: 94,
            dy: -8,
          },
        );
      }
      if (!showCities) {
        const chinaVec = geoLatLonToUnitVec(35, 104);
        const gzDec = fmtDec(23.1, 113.3);
        const bjDec = fmtDec(39.9, 116.4);
        items.push({
          id: 'china',
          text: `中国（广州 ${gzDec} / 北京 ${bjDec}）`,
          world: [chinaVec.x * 1.06, chinaVec.y * 1.06, chinaVec.z * 1.06],
          tone: 'china',
          dx: 0,
          dy: 0,
        });
      }
    }
    if (showCities) {
      const cities = [
        { id: 'beijing', name: '北京', lat: 39.9, lon: 116.4, dx: 78, dy: -6 },
        { id: 'guangzhou', name: '广州', lat: 23.1, lon: 113.3, dx: 80, dy: 8 },
      ] as const;
      for (const c of cities) {
        const u = geoLatLonToUnitVec(c.lat, c.lon);
        items.push({
          id: `city-${c.id}`,
          text: `${c.name} ${fmtDec(c.lat, c.lon)}`,
          world: [u.x * 1.022, u.y * 1.022, u.z * 1.022],
          tone: 'city',
          dx: c.dx,
          dy: c.dy,
        });
      }
    }
    return items;
  }, [sceneId, showEarthLabels, showFieldLines, showCompass, compassMode, earthDipole.decimalYear]);

  const earthLabelItemsRef = useRef<MagneticFieldOverlayLabel[]>(earthLabelItems);
  const labelDomRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const requestRenderRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    earthLabelItemsRef.current = earthLabelItems;
    requestRenderRef.current?.();
  }, [earthLabelItems]);

  // Mutable state ref for rAF loop (zero React re-renders per frame; synced in useEffect for React 19 hooks lint)
  const stateRef = useRef({
    sceneId,
    translucent,
    section2d,
    showCompass,
    compassMode,
    showFieldLines,
    showDirectionPulses,
    showEarthLabels,
    playing,
    earthDipole,
    recordingActive,
  });

  const callbacksRef = useRef({
    onRecordingProgress,
    onRecordingFinished,
    onQualityTierChange,
    onRenderStatusChange,
  });

  const initialQualityModeRef = useRef(qualityMode);

  useEffect(() => {
    stateRef.current = {
      sceneId,
      translucent,
      section2d,
      showCompass,
      compassMode,
      showFieldLines,
      showDirectionPulses,
      showEarthLabels,
      playing,
      earthDipole,
      recordingActive,
    };
    requestRenderRef.current?.();
  }, [sceneId, translucent, section2d, showCompass, compassMode, showFieldLines, showDirectionPulses, showEarthLabels, playing, earthDipole, recordingActive]);

  useEffect(() => {
    callbacksRef.current = {
      onRecordingProgress,
      onRecordingFinished,
      onQualityTierChange,
      onRenderStatusChange,
    };
  }, [onRecordingProgress, onRecordingFinished, onQualityTierChange, onRenderStatusChange]);

  const governorRef = useRef<ReturnType<typeof createQualityGovernor> | null>(null);
  const applyQualityRef = useRef<((tier: QualityTier) => void) | null>(null);
  const cameraGoalRef = useRef<{ pos: Vector3; target: Vector3 } | null>(null);
  const lastCameraCmdIdRef = useRef<number | null>(null);
  const rebuildFieldRef = useRef<(() => void) | null>(null);
  const startStopRecordingRef = useRef<((active: boolean) => void) | null>(null);
  const probeResetRef = useRef<((nextScene: MagneticSceneId) => void) | null>(null);

  // React to qualityMode changes
  useEffect(() => {
    if (governorRef.current) {
      const nextTier = governorRef.current.setMode(qualityMode);
      applyQualityRef.current?.(nextTier);
      callbacksRef.current.onQualityTierChange?.(nextTier);
    }
  }, [qualityMode]);

  // React to sceneId or earthDipole changes
  useEffect(() => {
    rebuildFieldRef.current?.();
    probeResetRef.current?.(sceneId);
    cameraGoalRef.current = computeCameraPreset(sceneId, 'reset');
    requestRenderRef.current?.();
  }, [sceneId, earthDipole]);

  // React to section2d toggle -> align camera dead-straight onto front XY plane (x=0, y=0)
  useEffect(() => {
    if (section2d && sceneId !== 'earth') {
      cameraGoalRef.current = computeCameraPreset(sceneId, 'section2d');
      requestRenderRef.current?.();
    }
  }, [section2d, sceneId]);

  // React to explicit camera commands (reset / China view / section2d / top / bottom)
  useEffect(() => {
    if (!cameraCommand || cameraCommand.id === lastCameraCmdIdRef.current) return;
    lastCameraCmdIdRef.current = cameraCommand.id;
    cameraGoalRef.current = computeCameraPreset(stateRef.current.sceneId, cameraCommand.type);
    requestRenderRef.current?.();
  }, [cameraCommand]);

  // React to recordingActive toggle
  useEffect(() => {
    startStopRecordingRef.current?.(recordingActive);
    requestRenderRef.current?.();
  }, [recordingActive]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const scene = new Scene();
    const camera = new PerspectiveCamera(38, 16 / 9, 0.1, 100);
    camera.position.set(...DEFAULT_CAMERA[stateRef.current.sceneId].pos);

    let renderer: WebGLRenderer;
    try {
      renderer = createStudioRenderer({ toneMappingExposure: 1.02, shadowMapEnabled: false });
    } catch (err) {
      callbacksRef.current.onRenderStatusChange?.({
        ready: false,
        error: err instanceof Error ? err.message : 'WebGL 初始化失败',
      });
      return;
    }

    const canvas = renderer.domElement;
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.style.display = 'block';
    canvas.style.userSelect = 'none';
    canvas.style.touchAction = 'none';
    container.appendChild(canvas);

    let disposed = false;
    let contextLostFlag = false;
    let envEpoch = 0;
    let studioEnv: StudioEnvHandle = createTeachingStudioEnv(renderer);
    scene.environment = studioEnv.texture;
    const backdrop = createStudioBackdropTexture({ theme: 'navy' });
    scene.background = backdrop.texture;

    const upgradeEnvAsync = () => {
      const epoch = ++envEpoch;
      const startEnv = studioEnv;
      void upgradeStudioEnvironment(
        renderer,
        scene,
        startEnv,
        () => disposed || contextLostFlag || epoch !== envEpoch,
        { disposePrevious: false },
      ).then((res) => {
        if (disposed || contextLostFlag || epoch !== envEpoch) {
          if (res.handle !== startEnv && res.handle !== studioEnv) {
            res.handle.dispose();
          }
          return;
        }
        if (res.handle !== studioEnv) {
          const prev = studioEnv;
          studioEnv = res.handle;
          prev.dispose();
        }
        scene.environment = studioEnv.texture;
        canvas.dataset.studioEnv = res.source;
        requestRenderRef.current?.();
      });
    };
    upgradeEnvAsync();

    const unbindContext = bindWebGLContextRecovery(canvas, {
      onLost: () => {
        contextLostFlag = true;
        startStopRecordingRef.current?.(false);
        setContextLost(true);
      },
      onRestored: () => {
        if (disposed) return;
        contextLostFlag = false;
        studioEnv.dispose();
        studioEnv = createTeachingStudioEnv(renderer);
        scene.environment = studioEnv.texture;
        upgradeEnvAsync();
        refreshProceduralTextures([scene]);
        if (renderer.shadowMap.enabled) renderer.shadowMap.needsUpdate = true;
        setContextLost(false);
        requestRenderRef.current?.();
      },
    });

    // Turntable OrbitControls locks world +Y up (zero roll/tumbling) while opening polar angle
    // to [0.03, PI - 0.03] (~1.7°..178.3°) so top/bottom & North/South poles stay effortless to inspect.
    const controls = createStudioOrbitControls(camera, canvas, {
      target: DEFAULT_CAMERA[stateRef.current.sceneId].target,
      dampingFactor: 0.085,
      rotateSpeed: 0.78,
      enablePan: false,
      minDistance: 2.6,
      maxDistance: 12.5,
      minPolarAngle: 0.03,
      maxPolarAngle: Math.PI - 0.03,
    });
    controls.zoomSpeed = 1.1;

    const ambient = new AmbientLight(0xcbdfff, 0.15);
    scene.add(ambient);

    const keyLight = new DirectionalLight(0xfff3dc, 3.35);
    keyLight.position.set(4.8, 6.2, 4.4);
    scene.add(keyLight);

    const rimLight = new DirectionalLight(0x7dd3fc, 2.45);
    rimLight.position.set(-5.8, 3.8, -4.6);
    scene.add(rimLight);

    const fillLight = new DirectionalLight(0x60a5fa, 0.24);
    fillLight.position.set(-3.2, -3.8, 3.6);
    scene.add(fillLight);

    // 2D Cross-section glass sheet + 3D InstancedMesh metallic iron filings
    const sectionAssembly = createSectionIronFilingsAssembly();
    scene.add(sectionAssembly.group);

    // -----------------------------------------------------------------------
    // Earth Group (Real NASA 2K satellite albedo + topography normal + ocean roughness + clouds)
    // Clean orbital look without artificial thick blue halo; includes internal equivalent bar magnet for X-ray mode
    // -----------------------------------------------------------------------
    const earthGroup = new Group();
    earthGroup.name = 'Earth_Assembly';
    earthGroup.visible = stateRef.current.sceneId === 'earth';
    scene.add(earthGroup);

    const earthSurfaceMat = new MeshPhysicalMaterial({
      roughness: 1.0,
      metalness: 0.0,
      normalScale: new Vector2(1.22, 1.22),
      specularIntensity: 0.24,
      envMapIntensity: 0.26,
    });
    const earthTextures: EarthTexturePack = createEarthTexturePack((roughTex) => {
      if (disposed) return;
      earthSurfaceMat.roughnessMap = roughTex;
      earthSurfaceMat.needsUpdate = true;
      requestRenderRef.current?.();
    });
    earthSurfaceMat.map = earthTextures.albedo;
    earthSurfaceMat.normalMap = earthTextures.normal;
    earthSurfaceMat.roughnessMap = earthTextures.roughness;

    const earthSurface = new Mesh(
      new SphereGeometry(EARTH_SPEC.radius, 64, 48),
      earthSurfaceMat,
    );
    earthSurface.name = 'Earth_Surface';
    earthGroup.add(earthSurface);

    const earthCloudsMat = new MeshStandardMaterial({
      map: earthTextures.clouds,
      transparent: true,
      opacity: 0.42,
      roughness: 0.90,
      metalness: 0.0,
      depthWrite: false,
    });
    const earthClouds = new Mesh(
      new SphereGeometry(EARTH_SPEC.radius * 1.012, 48, 36),
      earthCloudsMat,
    );
    earthClouds.name = 'Earth_Clouds';
    earthGroup.add(earthClouds);

    const earthAtmosphereMat = createEarthAtmosphereMaterial();
    const earthAtmosphere = new Mesh(
      new SphereGeometry(EARTH_SPEC.radius * 1.045, 48, 36),
      earthAtmosphereMat,
    );
    earthAtmosphere.name = 'Earth_Atmosphere_Rim';
    earthGroup.add(earthAtmosphere);

    // Internal Equivalent Bar Magnet inside Earth core (revealed when "地球透视" is toggled ON)
    // Blue S half points toward Geographic North (+Y local), Red N half points toward Geographic South (-Y local)
    // with crisp high-contrast S / N pole markings on all four vertical faces.
    const makeCorePoleTexture = (bgHex: string, letter: 'N' | 'S'): CanvasTexture => {
      const c = document.createElement('canvas');
      c.width = 128;
      c.height = 256;
      const ctx = c.getContext('2d');
      if (ctx) {
        ctx.fillStyle = bgHex;
        ctx.fillRect(0, 0, c.width, c.height);
        ctx.fillStyle = '#f8fafc';
        ctx.font = 'bold 92px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(letter, c.width / 2, c.height / 2);
      }
      const tex = new CanvasTexture(c);
      tex.colorSpace = SRGBColorSpace;
      tex.minFilter = LinearFilter;
      tex.magFilter = LinearFilter;
      tex.generateMipmaps = false;
      tex.anisotropy = 16;
      tex.needsUpdate = true;
      return tex;
    };

    const earthCoreMagnet = new Group();
    earthCoreMagnet.name = 'Earth_Core_Magnet';
    earthCoreMagnet.visible = false;
    const coreW = EARTH_SPEC.coreMagnetHalfWidth * 2;
    const coreHalfL = EARTH_SPEC.coreMagnetHalfLength;
    const coreHalfGeo = new BoxGeometry(coreW, coreHalfL, coreW);
    const coreSLabelMat = new MeshStandardMaterial({
      map: makeCorePoleTexture('#2554b0', 'S'),
      roughness: 0.36,
      metalness: 0.12,
      transparent: true,
      opacity: 0.84,
    });
    const coreSPlainMat = new MeshStandardMaterial({
      color: '#2554b0',
      roughness: 0.36,
      metalness: 0.12,
      transparent: true,
      opacity: 0.84,
    });
    const coreSouthHalf = new Mesh(coreHalfGeo, [
      coreSLabelMat, coreSLabelMat, coreSPlainMat, coreSPlainMat, coreSLabelMat, coreSLabelMat,
    ]);
    coreSouthHalf.position.y = coreHalfL * 0.5;

    const coreNLabelMat = new MeshStandardMaterial({
      map: makeCorePoleTexture('#c83232', 'N'),
      roughness: 0.36,
      metalness: 0.12,
      transparent: true,
      opacity: 0.84,
    });
    const coreNPlainMat = new MeshStandardMaterial({
      color: '#c83232',
      roughness: 0.36,
      metalness: 0.12,
      transparent: true,
      opacity: 0.84,
    });
    const coreNorthHalf = new Mesh(coreHalfGeo, [
      coreNLabelMat, coreNLabelMat, coreNPlainMat, coreNPlainMat, coreNLabelMat, coreNLabelMat,
    ]);
    coreNorthHalf.position.y = -coreHalfL * 0.5;
    earthCoreMagnet.add(coreSouthHalf, coreNorthHalf);
    earthGroup.add(earthCoreMagnet);

    // Geographic N-S rotation axis: thick 3D dashed warm-gold cylinder segments
    // Clearly legible from the back row of a classroom, contrasting cleanly against red/blue/cyan!
    const geoAxisGroup = new Group();
    geoAxisGroup.name = 'Earth_GeoAxis_Dashed';
    const geoDashGeo = new CylinderGeometry(0.013, 0.013, 0.095, 10);
    const geoDashMat = new MeshStandardMaterial({
      color: '#fbbf24',
      emissive: '#d97706',
      emissiveIntensity: 0.55,
      roughness: 0.35,
    });
    for (let y = -1.48; y <= 1.49; y += 0.165) {
      const dash = new Mesh(geoDashGeo, geoDashMat);
      dash.position.y = y;
      geoAxisGroup.add(dash);
    }
    earthGroup.add(geoAxisGroup);

    // Real WMM2025 Magnetic Dip Pole markers (independent S & N shafts since real dip poles are NOT antipodal):
    //   Blue (#3b82f6): Real North Magnetic Dip Pole (physical 地磁 S 极, Siberian side ~85.8°N, 140°E)
    //   Red  (#ef4444): Real South Magnetic Dip Pole (physical 地磁 N 极, ~63.9°S, 135°E)
    const magSAxisGroup = new Group();
    magSAxisGroup.name = 'Earth_MagS_DipAxis';
    const magNAxisGroup = new Group();
    magNAxisGroup.name = 'Earth_MagN_DipAxis';
    const shaftGeo = new CylinderGeometry(0.015, 0.015, 1.38, 12);
    const tipGeo = new ConeGeometry(0.046, 0.135, 16);

    const magSMat = new MeshStandardMaterial({
      color: '#3b82f6',
      emissive: '#1d4ed8',
      emissiveIntensity: 0.45,
      roughness: 0.3,
    });
    const magNMat = new MeshStandardMaterial({
      color: '#ef4444',
      emissive: '#b91c1c',
      emissiveIntensity: 0.45,
      roughness: 0.3,
    });

    const magSShaft = new Mesh(shaftGeo, magSMat);
    magSShaft.position.y = 0.69;
    // Blue S-pole arrow points INWARD toward Earth along the real North Magnetic Dip Pole
    const magSTip = new Mesh(tipGeo, magSMat);
    magSTip.position.y = 1.15;
    magSTip.rotation.z = Math.PI;
    magSAxisGroup.add(magSShaft, magSTip);

    const magNShaft = new Mesh(shaftGeo, magNMat);
    magNShaft.position.y = -0.69;
    // Red N-pole arrow points OUTWARD from Earth along the real South Magnetic Dip Pole
    const magNTip = new Mesh(tipGeo, magNMat);
    magNTip.position.y = -1.16;
    magNTip.rotation.z = Math.PI;
    magNAxisGroup.add(magNShaft, magNTip);

    earthGroup.add(magSAxisGroup, magNAxisGroup);

    // City surface markers (Beijing & Guangzhou) shown only during Earth horizontal compass mode
    const cityMarkersGroup = new Group();
    cityMarkersGroup.name = 'Earth_City_Markers';
    const cityCoreGeo = new SphereGeometry(0.015, 16, 12);
    const cityCoreMat = new MeshBasicMaterial({ color: '#fde047' });
    const cityHaloGeo = new SphereGeometry(0.025, 16, 12);
    const cityHaloMat = new MeshBasicMaterial({
      color: '#ef4444',
      transparent: true,
      opacity: 0.85,
    });
    const CITY_MARKERS = [
      { id: 'beijing', name: '北京', lat: 39.9, lon: 116.4 },
      { id: 'guangzhou', name: '广州', lat: 23.1, lon: 113.3 },
    ] as const;
    for (const c of CITY_MARKERS) {
      const u = geoLatLonToUnitVec(c.lat, c.lon);
      const pin = new Group();
      pin.position.set(u.x * 1.018, u.y * 1.018, u.z * 1.018);
      pin.add(new Mesh(cityHaloGeo, cityHaloMat), new Mesh(cityCoreGeo, cityCoreMat));
      cityMarkersGroup.add(pin);
    }
    cityMarkersGroup.visible = false;
    earthGroup.add(cityMarkersGroup);

    const starfield = createStarfield();
    starfield.visible = stateRef.current.sceneId === 'earth';
    scene.add(starfield);

    const yUp = new Vector3(0, 1, 0);
    const yDown = new Vector3(0, -1, 0);
    const syncEarthAxisGeometry = (dipole: WmmDipoleState) => {
      const dipPoles = findWmm2025DipPoles(dipole.decimalYear);
      const nDip = new Vector3(dipPoles.northDipUnit.x, dipPoles.northDipUnit.y, dipPoles.northDipUnit.z).normalize();
      const sDip = new Vector3(dipPoles.southDipUnit.x, dipPoles.southDipUnit.y, dipPoles.southDipUnit.z).normalize();
      magSAxisGroup.quaternion.setFromUnitVectors(yUp, nDip);
      magNAxisGroup.quaternion.setFromUnitVectors(yDown, sDip);
      // Align internal equivalent bar magnet along the real South->North dip-pole chord (blue S -> north dip, red N -> south dip)
      const chordDir = nDip.clone().sub(sDip).normalize();
      earthCoreMagnet.quaternion.setFromUnitVectors(yUp, chordDir);
      earthCoreMagnet.position.copy(nDip.clone().add(sDip).multiplyScalar(EARTH_SPEC.coreOffsetScale));
    };
    syncEarthAxisGeometry(stateRef.current.earthDipole);

    // -----------------------------------------------------------------------
    // Load Blender 4.5 GLB (Bar, Horseshoe, 3D Compass Probe)
    // -----------------------------------------------------------------------
    let glbRoot: Group | null = null;
    let barAssembly: Object3D | null = null;
    let hsAssembly: Object3D | null = null;
    let compassAssembly: Object3D | null = null;
    const magnetMaterials: MeshStandardMaterial[] = [];

    // Probe anchor & invisible raycast handle sphere for effortless Seewo touch drag
    const probeAnchor = new Group();
    probeAnchor.name = 'CompassProbe_Anchor';
    probeAnchor.position.set(...DEFAULT_PROBE_POS[stateRef.current.sceneId]);
    probeAnchor.scale.setScalar(stateRef.current.sceneId === 'earth' ? 0.34 : 1.0);
    scene.add(probeAnchor);

    const probeHitSphere = new Mesh(
      new SphereGeometry(0.56, 12, 10),
      new MeshBasicMaterial({ visible: false }),
    );
    probeAnchor.add(probeHitSphere);

    // Clean, compact symmetric 3D dashed gold true-north / true-south reference line
    // Placed strictly BELOW the compass needle & brass ring (y = -0.055), trimmed tightly around the ring
    // (south end at z = -0.471, north arrowhead tip at z = +0.566) matching user's red mark bounds.
    const trueNorthLine = new Group();
    trueNorthLine.name = 'Compass_TrueNorth_Ref';
    const trueNorthMat = new MeshStandardMaterial({
      color: '#fde047',
      emissive: '#d97706',
      emissiveIntensity: 0.68,
      roughness: 0.3,
      metalness: 0.1,
    });
    const trueNorthDashGeo = new CylinderGeometry(0.010, 0.010, 0.062, 8);
    trueNorthDashGeo.rotateX(Math.PI / 2);
    // 9 symmetric dashes centered at z = 0 (range -0.44 .. +0.44)
    for (let i = -4; i <= 4; i += 1) {
      const dash = new Mesh(trueNorthDashGeo, trueNorthMat);
      dash.position.set(0, -0.055, i * 0.11);
      trueNorthLine.add(dash);
    }
    // Crisp small arrowhead tightly outside the North rim (+Z)
    const trueNorthTipGeo = new ConeGeometry(0.026, 0.072, 12);
    trueNorthTipGeo.rotateX(Math.PI / 2);
    const trueNorthTip = new Mesh(trueNorthTipGeo, trueNorthMat);
    trueNorthTip.position.set(0, -0.055, 0.53);
    trueNorthLine.add(trueNorthTip);
    trueNorthLine.visible = false;
    scene.add(trueNorthLine);

    const microMaps = createLabMicroSurfaceMaps();
    const loader = createStudioGltfLoader();
    loadStudioGltf(
      loader,
      magneticFieldGlbUrl,
      (gltf) => {
        if (disposed) {
          disposeObject(gltf.scene);
          return;
        }
        glbRoot = gltf.scene;
        tunePhysicalLabMaterials(glbRoot);

        barAssembly = glbRoot.getObjectByName('BarMagnet_Assembly') ?? null;
        hsAssembly = glbRoot.getObjectByName('HorseshoeMagnet_Assembly') ?? null;
        compassAssembly = glbRoot.getObjectByName('CompassProbe_Assembly') ?? null;

        const upgradedMatCache = new Map<MeshStandardMaterial, MeshPhysicalMaterial>();
        const upgradeMaterial = (oldMat: MeshStandardMaterial): MeshPhysicalMaterial | null => {
          const cached = upgradedMatCache.get(oldMat);
          if (cached) return cached;

          let next: MeshPhysicalMaterial | null = null;
          if (oldMat.name === 'Magnet_North_Mat') {
            // Authentic micro-textured Alnico industrial enamel (avoids glossy plastic car-paint look)
            next = new MeshPhysicalMaterial({
              name: oldMat.name,
              color: '#a81d25',
              metalness: 0.08,
              roughness: 0.92,
              roughnessMap: microMaps.enamelRoughness,
              bumpMap: microMaps.enamelBump,
              bumpScale: 0.0042,
              ...(oldMat.aoMap ? { aoMap: oldMat.aoMap, aoMapIntensity: 0.85 } : {}),
              clearcoat: 0.24,
              clearcoatRoughness: 0.28,
              reflectivity: 0.55,
              envMapIntensity: 0.92,
            });
            magnetMaterials.push(next);
          } else if (oldMat.name === 'Magnet_South_Mat') {
            next = new MeshPhysicalMaterial({
              name: oldMat.name,
              color: '#18479e',
              metalness: 0.08,
              roughness: 0.92,
              roughnessMap: microMaps.enamelRoughness,
              bumpMap: microMaps.enamelBump,
              bumpScale: 0.0042,
              ...(oldMat.aoMap ? { aoMap: oldMat.aoMap, aoMapIntensity: 0.85 } : {}),
              clearcoat: 0.24,
              clearcoatRoughness: 0.28,
              reflectivity: 0.55,
              envMapIntensity: 0.92,
            });
            magnetMaterials.push(next);
          } else if (oldMat.name === 'Magnet_Steel_Mat') {
            // Brushed stainless plaque bezel, rivets & compass jewel cap with anisotropic sheen
            next = new MeshPhysicalMaterial({
              name: oldMat.name,
              color: '#d4dce6',
              metalness: 0.96,
              roughness: 0.72,
              roughnessMap: microMaps.brushedRoughness,
              bumpMap: microMaps.brushedBump,
              bumpScale: 0.0085,
              ...(oldMat.aoMap ? { aoMap: oldMat.aoMap, aoMapIntensity: 0.78 } : {}),
              anisotropy: 0.48,
              clearcoat: 0.08,
              clearcoatRoughness: 0.26,
              envMapIntensity: 1.38,
            });
            magnetMaterials.push(next);
          } else if (oldMat.name === 'Compass_Brass_Mat') {
            next = new MeshPhysicalMaterial({
              name: oldMat.name,
              color: '#deb650',
              metalness: 0.95,
              roughness: 0.62,
              roughnessMap: microMaps.brushedRoughness,
              bumpMap: microMaps.brushedBump,
              bumpScale: 0.0038,
              anisotropy: 0.35,
              clearcoat: 0.18,
              clearcoatRoughness: 0.22,
              envMapIntensity: 1.42,
            });
          } else if (oldMat.name === 'Magnet_Letter_Mat') {
            next = new MeshPhysicalMaterial({
              name: oldMat.name,
              color: '#f2f5fa',
              metalness: 0.04,
              roughness: 0.34,
              clearcoat: 0.32,
              clearcoatRoughness: 0.24,
              envMapIntensity: 0.96,
            });
          }

          if (next) {
            upgradedMatCache.set(oldMat, next);
          }
          return next;
        };

        glbRoot.traverse((obj) => {
          if (obj instanceof Mesh) {
            if (Array.isArray(obj.material)) {
              obj.material = obj.material.map((m) =>
                m instanceof MeshStandardMaterial ? (upgradeMaterial(m) ?? m) : m,
              );
            } else if (obj.material instanceof MeshStandardMaterial) {
              const upgraded = upgradeMaterial(obj.material);
              if (upgraded) obj.material = upgraded;
            }
          }
        });

        for (const oldMat of upgradedMatCache.keys()) {
          oldMat.dispose();
        }

        // Reparent compass probe into probeAnchor so dragging moves it cleanly,
        // and clone its materials so X-ray translucency only affects magnets/Earth, never the compass needle.
        if (compassAssembly) {
          compassAssembly.traverse((child) => {
            if (child instanceof Mesh) {
              if (Array.isArray(child.material)) {
                child.material = child.material.map((m) => m.clone());
              } else if (child.material) {
                child.material = child.material.clone();
              }
            }
          });
          probeAnchor.add(compassAssembly);
        }
        scene.add(glbRoot);
        callbacksRef.current.onRenderStatusChange?.({ ready: true });
        requestRenderRef.current?.();
      },
      (err) => {
        callbacksRef.current.onRenderStatusChange?.({
          ready: false,
          error: err instanceof Error ? err.message : 'GLB 加载失败',
        });
      },
    );

    // -----------------------------------------------------------------------
    // Field lines visual manager
    // -----------------------------------------------------------------------
    let fieldVisual: FieldVisualHandle | null = null;
    const initQMode = initialQualityModeRef.current;
    let activeTier: QualityTier = initQMode === 'auto' ? 'balanced' : initQMode;

    const rebuildFieldLines = () => {
      if (fieldVisual) {
        scene.remove(fieldVisual.group);
        fieldVisual.dispose();
        fieldVisual = null;
      }
      const { sceneId: sid, earthDipole: dip } = stateRef.current;
      const curves = generateSceneFieldLines(sid, dip);
      fieldVisual = buildFieldVisuals(sid, curves, activeTier === 'high');
      fieldVisual.pulseMat.uniforms.uPixelRatio!.value = renderer.getPixelRatio();
      scene.add(fieldVisual.group);
      sectionAssembly.updateForScene(sid, dip);
      syncEarthAxisGeometry(dip);
    };
    rebuildFieldRef.current = rebuildFieldLines;
    probeResetRef.current = (nextScene) => {
      probeAnchor.position.set(...DEFAULT_PROBE_POS[nextScene]);
      probeAnchor.scale.setScalar(nextScene === 'earth' ? 0.34 : 1.0);
      probeAngVel.set(0, 0, 0);
    };

    // -----------------------------------------------------------------------
    // Quality Governor + Responsive Sizing
    // -----------------------------------------------------------------------
    const applyQuality = (tier: QualityTier) => {
      activeTier = tier;
      const rect = container.getBoundingClientRect();
      const width = Math.max(1, Math.round(rect.width));
      const height = Math.max(1, Math.round(rect.height));
      const dpr = computeCappedPixelRatio(height, window.devicePixelRatio || 1, tier);
      renderer.setPixelRatio(dpr);
      renderer.setSize(width, height, false);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();

      const profile = governor.getProfile();
      scene.environmentIntensity = profile.envIntensityScale;
      renderer.shadowMap.enabled = false;
      keyLight.castShadow = false;
      if (fieldVisual) {
        fieldVisual.pulseMat.uniforms.uPixelRatio!.value = dpr;
      }
    };

    const governor = createQualityGovernor({
      initialMode: initQMode,
      onTierChange: (tier) => {
        applyQuality(tier);
        callbacksRef.current.onQualityTierChange?.(tier);
      },
    });
    governorRef.current = governor;
    applyQualityRef.current = applyQuality;
    applyQuality(governor.getTier());
    rebuildFieldLines();

    const onViewportResize = () => {
      applyQuality(governor.getTier());
      requestRenderRef.current?.();
    };
    const resizeObserver = new ResizeObserver(onViewportResize);
    resizeObserver.observe(container);
    window.addEventListener('resize', onViewportResize);

    // -----------------------------------------------------------------------
    // 3D Compass Probe Pointer Dragging (Mouse + Seewo Touch)
    // -----------------------------------------------------------------------
    const dragPlane = new Plane();
    const dragHit = new Vector3();
    // Unit invisible sphere scaled per compass mode so probe never clips into Earth
    // (1.12 for horizontal tangent compass, 1.36 for 3D inclination compass)
    const earthDragSphere = new Mesh(
      new SphereGeometry(1.0, 24, 16),
      new MeshBasicMaterial({ visible: false }),
    );
    earthDragSphere.scale.setScalar(1.12);
    earthDragSphere.name = 'Earth_Drag_Sphere';
    scene.add(earthDragSphere);
    let dragController: ThreePointerDragController | null = null;
    let orbitDragging = false;
    const cameraRig = createCameraMotionRig(
      [camera.position.x, camera.position.y, camera.position.z],
      [controls.target.x, controls.target.y, controls.target.z],
      camera.fov,
    );
    const probeAngVel = new Vector3();
    const probeDeltaQuat = new Quaternion();
    const probeInvQuat = new Quaternion();
    const probeAxis = new Vector3();
    const probeStepQuat = new Quaternion();

    const onControlStart = () => {
      orbitDragging = true;
      cameraGoalRef.current = null;
      cameraRig.cancel();
      requestRenderRef.current?.();
    };
    const onControlChange = () => {
      requestRenderRef.current?.();
    };
    const onControlEnd = () => {
      orbitDragging = false;
      requestRenderRef.current?.();
    };
    controls.addEventListener('start', onControlStart);
    controls.addEventListener('change', onControlChange);
    controls.addEventListener('end', onControlEnd);

    // Enforce non-penetration clearance when magnets are opaque (translucent OFF)
    // so the compass ring & needle tips stay outside solid magnet bodies.
    const enforceSolidMagnetClearance = (sid: MagneticSceneId, pos: Vector3, section2d: boolean) => {
      if (sid === 'bar') {
        const pad = 0.42;
        const hx = BAR_MAGNET_SPEC.halfLength + pad;
        const hy = BAR_MAGNET_SPEC.halfHeight + pad;
        const hz = BAR_MAGNET_SPEC.halfDepth + pad;
        if (Math.abs(pos.x) < hx && Math.abs(pos.y) < hy && (section2d || Math.abs(pos.z) < hz)) {
          const dx = hx - Math.abs(pos.x);
          const dy = hy - Math.abs(pos.y);
          const dz = section2d ? Infinity : hz - Math.abs(pos.z);
          if (dy <= dx && dy <= dz) {
            pos.y = (pos.y >= 0 ? 1 : -1) * hy;
          } else if (dx <= dz) {
            pos.x = (pos.x >= 0 ? 1 : -1) * hx;
          } else {
            pos.z = (pos.z >= 0 ? 1 : -1) * hz;
          }
        }
      } else if (sid === 'horseshoe') {
        const pad = 0.36;
        const { tipX, bendCenterX, armY, halfThickness, halfDepth } = HORSESHOE_MAGNET_SPEC;
        const hz = halfDepth + pad;
        if (!section2d && Math.abs(pos.z) >= hz) return;
        const dz = section2d ? Infinity : hz - Math.abs(pos.z);
        if (pos.x >= tipX - pad && pos.x <= bendCenterX) {
          const armCenterY = pos.y >= 0 ? armY : -armY;
          const absDy = Math.abs(pos.y - armCenterY);
          const hy = halfThickness + pad;
          if (absDy < hy) {
            const dyOut = hy - absDy;
            const dxLeft = pos.x - (tipX - pad);
            if (dyOut <= dxLeft && dyOut <= dz) {
              pos.y = armCenterY + (pos.y >= armCenterY ? 1 : -1) * hy;
            } else if (dxLeft <= dz) {
              pos.x = tipX - pad;
            } else {
              pos.z = (pos.z >= 0 ? 1 : -1) * hz;
            }
          }
        } else if (pos.x > bendCenterX) {
          const vx = pos.x - bendCenterX;
          const vy = pos.y;
          const dr = Math.max(1e-4, Math.hypot(vx, vy));
          const innerR = Math.max(0.08, armY - halfThickness - pad);
          const outerR = armY + halfThickness + pad;
          if (dr > innerR && dr < outerR) {
            const dIn = dr - innerR;
            const dOut = outerR - dr;
            if (dz <= dIn && dz <= dOut) {
              pos.z = (pos.z >= 0 ? 1 : -1) * hz;
            } else {
              const targetR = dOut <= dIn ? outerR : innerR;
              pos.x = bendCenterX + (vx / dr) * targetR;
              pos.y = (vy / dr) * targetR;
            }
          }
        }
      }
    };

    dragController = createThreePointerDragController(canvas, camera, controls, {
      dragCursor: null,
      hoverCursor: null,
      onPick: (raycaster, ev) => {
        if (!stateRef.current.showCompass) return false;
        const isEarth = stateRef.current.sceneId === 'earth';
        const isTouch = ev.pointerType === 'touch' || ev.pointerType === 'pen';
        const hitScale = (isEarth ? 1.45 : 1.0) * (isTouch ? 1.3 : 1.0);
        if (hitScale !== 1.0) {
          probeHitSphere.scale.setScalar(hitScale);
          probeHitSphere.updateMatrixWorld();
        }
        const hits = raycaster.intersectObject(probeHitSphere, false);
        if (hitScale !== 1.0) {
          probeHitSphere.scale.setScalar(1.0);
          probeHitSphere.updateMatrixWorld();
        }
        if (hits.length === 0) return false;
        if (isEarth) {
          earthDragSphere.scale.setScalar(0.98);
          earthDragSphere.updateMatrixWorld();
          const earthHits = raycaster.intersectObject(earthDragSphere, false);
          if (earthHits.length > 0 && earthHits[0]!.distance < hits[0]!.distance - 0.12) {
            return false;
          }
        }
        const camDir = new Vector3();
        camera.getWorldDirection(camDir);
        if (stateRef.current.section2d && !isEarth) {
          dragPlane.setFromNormalAndCoplanarPoint(new Vector3(0, 0, 1), new Vector3(0, 0, 0));
        } else if (isEarth) {
          // Always anchor Earth drag plane through center (0,0,0), never trapped behind the back hemisphere
          dragPlane.setFromNormalAndCoplanarPoint(camDir.negate(), new Vector3(0, 0, 0));
        } else {
          dragPlane.setFromNormalAndCoplanarPoint(camDir.negate(), probeAnchor.position);
        }
        requestRenderRef.current?.();
        return true;
      },
      onMiss: () => {
        // Cancel any pending preset camera fly-to so dragging never snaps back to the old view
        cameraGoalRef.current = null;
      },
      onMove: (raycaster) => {
        if (stateRef.current.sceneId === 'earth') {
          const minEarthR = stateRef.current.compassMode === 'horizontal' ? 1.12 : 1.36;
          earthDragSphere.scale.setScalar(minEarthR);
          earthDragSphere.updateMatrixWorld();
          const sphereHits = raycaster.intersectObject(earthDragSphere, false);
          if (sphereHits.length > 0 && sphereHits[0]) {
            // Frontmost intersection on Earth shell -> always drags cleanly across the visible front side
            probeAnchor.position.copy(sphereHits[0].point);
            requestRenderRef.current?.();
            return;
          }
        }

        if (raycaster.ray.intersectPlane(dragPlane, dragHit)) {
          // Clamp probe within comfortable stage radius
          const maxR = stateRef.current.sceneId === 'earth' ? 4.2 : 4.6;
          if (dragHit.length() > maxR) dragHit.setLength(maxR);
          // Keep probe safely outside Earth surface & clouds without clipping even at 90° dip
          const minEarthR = stateRef.current.compassMode === 'horizontal' ? 1.12 : 1.36;
          if (stateRef.current.sceneId === 'earth' && dragHit.length() < minEarthR) {
            dragHit.setLength(minEarthR);
          }
          const effectiveSection2d = stateRef.current.section2d && stateRef.current.sceneId !== 'earth';
          if (effectiveSection2d) dragHit.z = 0;
          // When magnet is opaque (translucent OFF), keep full probe ring outside solid body;
          // when X-ray (translucent ON) is enabled, allow probing internal S -> N field freely.
          if (!stateRef.current.translucent && stateRef.current.sceneId !== 'earth') {
            enforceSolidMagnetClearance(stateRef.current.sceneId, dragHit, effectiveSection2d);
          }
          probeAnchor.position.copy(dragHit);
          requestRenderRef.current?.();
        }
      },
      onEnd: () => {
        requestRenderRef.current?.();
      },
    });

    const onDoubleClick = () => {
      if (orbitRecordState?.active) return;
      cameraGoalRef.current = computeCameraPreset(stateRef.current.sceneId, 'reset');
      requestRenderRef.current?.();
    };

    canvas.addEventListener('dblclick', onDoubleClick);

    // -----------------------------------------------------------------------
    // Built-in 360° Smooth Orbit Recording (High-Profile MP4 / VP9 preferred)
    // -----------------------------------------------------------------------
    type RecordingSession = {
      gen: number;
      recorder: MediaRecorder;
      stream: MediaStream;
      chunks: BlobPart[];
      cancelled: boolean;
    };
    let recordingGen = 0;
    let activeSession: RecordingSession | null = null;
    let savedPixelRatio: number | null = null;
    let orbitRecordState: {
      active: boolean;
      elapsed: number;
      durationSec: number;
      startAngle: number;
      radius: number;
      height: number;
      target: Vector3;
    } | null = null;

    const restoreRecordingQuality = () => {
      if (savedPixelRatio !== null) {
        renderer.setPixelRatio(savedPixelRatio);
        const rect = container.getBoundingClientRect();
        const width = Math.max(1, Math.round(rect.width));
        const height = Math.max(1, Math.round(rect.height));
        renderer.setSize(width, height, false);
        savedPixelRatio = null;
      }
    };

    const stopRecording = (cancelled = false, keepQuality = false) => {
      if (orbitRecordState) orbitRecordState.active = false;
      orbitRecordState = null;
      const session = activeSession;
      activeSession = null;
      if (session) {
        if (cancelled) {
          session.cancelled = true;
          session.chunks.length = 0;
        }
        if (session.recorder.state !== 'inactive') {
          session.recorder.stop();
        }
      }
      if (!keepQuality) {
        restoreRecordingQuality();
      }
    };

    const startRecording = () => {
      const gen = ++recordingGen;
      if (activeSession && activeSession.recorder.state !== 'inactive') {
        stopRecording(true, true);
      }
      if (typeof MediaRecorder === 'undefined' || typeof canvas.captureStream !== 'function') {
        restoreRecordingQuality();
        callbacksRef.current.onRecordingFinished?.({
          ok: false,
          message: '当前浏览器不支持 Canvas 录屏，请使用本仓命令行渲染脚本导出高清 MP4',
        });
        return;
      }

      // Prefer High/Main H.264 (B-frames + CABAC) or VP9 over legacy Baseline avc1.42E01E for crisp thin field lines
      const candidates = [
        'video/mp4;codecs=avc1.64002A',
        'video/mp4;codecs=avc1.4D402A',
        'video/webm;codecs=vp9',
        'video/mp4',
        'video/webm;codecs=vp8',
        'video/webm',
      ];
      const mimeType = candidates.find((m) => MediaRecorder.isTypeSupported(m)) ?? '';
      const isEfficientCodec = mimeType.includes('6400') || mimeType.includes('4D40') || mimeType.includes('vp9');
      // Chromium MediaRecorder aggressively under-allocates real-time bitrate on moving thin lines;
      // request a high ceiling so the encoder retains crispness on bright field arcs & fine text.
      const targetBitrate = isEfficientCodec ? 24_000_000 : 28_000_000;

      let stream: MediaStream | null = null;
      try {
        // Temporarily boost internal render resolution toward 1080p during capture (restored automatically on stop)
        const rect = container.getBoundingClientRect();
        const width = Math.max(1, Math.round(rect.width));
        const height = Math.max(1, Math.round(rect.height));
        if (savedPixelRatio === null) savedPixelRatio = renderer.getPixelRatio();
        const boostRatio = Math.min(2.0, Math.max(savedPixelRatio, 1920 / width));
        renderer.setPixelRatio(boostRatio);
        renderer.setSize(width, height, false);
        renderer.render(scene, camera);

        stream = canvas.captureStream(30);
        const rec = mimeType
          ? new MediaRecorder(stream, { mimeType, videoBitsPerSecond: targetBitrate })
          : new MediaRecorder(stream, { videoBitsPerSecond: targetBitrate });
        const session: RecordingSession = {
          gen,
          recorder: rec,
          stream,
          chunks: [],
          cancelled: false,
        };
        activeSession = session;

        rec.ondataavailable = (e) => {
          if (!session.cancelled && e.data && e.data.size > 0) session.chunks.push(e.data);
        };
        rec.onstop = () => {
          session.stream.getTracks().forEach((t) => t.stop());
          // Stale session from an earlier start->cancel->start cycle must never touch the active session or UI.
          if (disposed || session.gen !== recordingGen) return;
          if (activeSession === session) {
            activeSession = null;
            restoreRecordingQuality();
          }
          if (session.cancelled || session.chunks.length === 0) {
            callbacksRef.current.onRecordingFinished?.({ ok: false, message: '已取消录制' });
            return;
          }
          const finalMime = rec.mimeType || mimeType || 'video/webm';
          const ext = finalMime.includes('mp4') ? 'mp4' : 'webm';
          const blob = new Blob(session.chunks, { type: finalMime });
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = `磁场演示-${stateRef.current.sceneId}-360deg-HD.${ext}`;
          document.body.appendChild(a);
          a.click();
          document.body.removeChild(a);
          setTimeout(() => URL.revokeObjectURL(url), 4000);
          callbacksRef.current.onRecordingFinished?.({
            ok: true,
            mimeType: finalMime,
            message: `已导出高清 360° 环绕视频（.${ext.toUpperCase()}）`,
          });
        };

        const offset = camera.position.clone().sub(controls.target);
        orbitRecordState = {
          active: true,
          elapsed: 0,
          durationSec: 8.0,
          startAngle: Math.atan2(offset.x, offset.z),
          radius: Math.max(3.2, Math.hypot(offset.x, offset.z)),
          height: offset.y,
          target: controls.target.clone(),
        };
        rec.start(250);
        // Wake the on-demand render loop even when paused so orbit capture advances immediately.
        requestRenderRef.current?.();
      } catch (err) {
        stream?.getTracks().forEach((t) => t.stop());
        orbitRecordState = null;
        activeSession = null;
        restoreRecordingQuality();
        callbacksRef.current.onRecordingFinished?.({
          ok: false,
          message: err instanceof Error ? err.message : '启动录屏失败',
        });
      }
    };

    startStopRecordingRef.current = (active) => {
      if (active) startRecording();
      else stopRecording(true);
    };

    // -----------------------------------------------------------------------
    // Main rAF Loop
    // -----------------------------------------------------------------------
    const zUnit = new Vector3(0, 0, 1);
    const bVec = new Vector3();
    const localUp = new Vector3();
    const localRight = new Vector3();
    const localNorth = new Vector3();
    const basisMat = new Matrix4();
    const targetQuat = new Quaternion();
    const projTmp = new Vector3();
    let lastTime: number | null = null;

    // Directly update cached Earth label DOM nodes via GPU-composited translate3d (zero React re-renders, zero per-frame WMM2025 math)
    const updateEarthLabelPositions = () => {
      const items = earthLabelItemsRef.current;
      if (items.length === 0) return;
      const w = container.clientWidth || 1;
      const h = container.clientHeight || 1;
      for (const item of items) {
        const el = labelDomRefs.current.get(item.id);
        if (!el) continue;
        projTmp.set(item.world[0], item.world[1], item.world[2]).project(camera);
        const visible = projTmp.z < 1 && projTmp.x > -1.05 && projTmp.x < 1.05 && projTmp.y > -1.05 && projTmp.y < 1.05;
        if (!visible) {
          el.style.display = 'none';
        } else {
          const sx = (projTmp.x * 0.5 + 0.5) * w + item.dx;
          const sy = (-projTmp.y * 0.5 + 0.5) * h + item.dy;
          el.style.display = 'block';
          el.style.transform = `translate3d(${sx.toFixed(1)}px, ${sy.toFixed(1)}px, 0) translate(-50%, -50%)`;
        }
      }
    };

    let pageHidden = typeof document !== 'undefined' ? document.hidden : false;
    const frameLoop = createSafeFrameLoop((now) => {
      if (disposed || pageHidden || contextLostFlag) {
        lastTime = null;
        return false;
      }
      const rawDt = lastTime !== null && now > lastTime ? (now - lastTime) / 1000 : 1 / 60;
      const dt = Math.min(0.05, Math.max(0.001, rawDt));
      lastTime = now;
      const frameStart = performance.now();

      const st = stateRef.current;
      const effectiveSection2d = st.section2d && st.sceneId !== 'earth';

      // 1. Visibility & translucent state sync
      if (barAssembly) barAssembly.visible = st.sceneId === 'bar';
      if (hsAssembly) hsAssembly.visible = st.sceneId === 'horseshoe';
      earthGroup.visible = st.sceneId === 'earth';
      starfield.visible = st.sceneId === 'earth';
      sectionAssembly.group.visible = effectiveSection2d;

      const profile = governor.getProfile();

      // Sync magnet & Earth translucency (shows internal S->N closed loops & Earth core equivalent magnet)
      for (const m of magnetMaterials) {
        const wantTransparent = st.translucent && st.sceneId !== 'earth';
        if (m.transparent !== wantTransparent) {
          m.transparent = wantTransparent;
          m.opacity = wantTransparent ? 0.28 : 1.0;
          m.depthWrite = !wantTransparent;
          m.needsUpdate = true;
        }
      }

      const earthXray = st.translucent && st.sceneId === 'earth';
      if (earthSurfaceMat.transparent !== earthXray) {
        earthSurfaceMat.transparent = earthXray;
        earthSurfaceMat.opacity = earthXray ? 0.30 : 1.0;
        earthSurfaceMat.depthWrite = !earthXray;
        earthSurfaceMat.needsUpdate = true;
      }
      earthCloudsMat.opacity = earthXray ? 0.10 : 0.42;
      earthAtmosphereMat.uniforms.uIntensity!.value = earthXray ? 0.24 : 0.88;
      earthCoreMagnet.visible = earthXray;

      // Orient key light: orbital day-night terminator for Earth; sculptural 3-point studio lighting for lab magnets
      if (st.sceneId === 'earth') {
        keyLight.position.set(-6.2, 3.2, -4.2);
        keyLight.intensity = 3.85;
        rimLight.position.set(5.2, 2.4, 4.8);
        rimLight.intensity = 1.15;
        ambient.intensity = 0.10;
        fillLight.intensity = 0.08;
        scene.environmentIntensity = profile.envIntensityScale * 0.42;
      } else {
        keyLight.position.set(4.8, 6.2, 4.4);
        keyLight.intensity = 3.35;
        rimLight.position.set(-5.8, 3.8, -4.6);
        rimLight.intensity = 2.45;
        ambient.intensity = 0.15;
        fillLight.intensity = 0.24;
        scene.environmentIntensity = profile.envIntensityScale * 1.12;
      }

      // 2. Field line visibility & luminous pulse update (shared toggle across all scenes; hides Earth pole shafts too)
      const fieldVisible = st.showFieldLines;
      magSAxisGroup.visible = st.sceneId === 'earth' && st.showFieldLines;
      magNAxisGroup.visible = st.sceneId === 'earth' && st.showFieldLines;
      if (fieldVisual) {
        fieldVisual.group.visible = fieldVisible;
        if (fieldVisible) {
          for (const item of fieldVisual.lineMeshes) {
            const sectionOk = !effectiveSection2d || item.inSection;
            const insideOk = !item.insideOnly || st.translucent;
            item.obj.visible = sectionOk && insideOk;
          }
          fieldVisual.pulsePoints.visible = st.showDirectionPulses;
          if (st.showDirectionPulses) {
            updatePulses(fieldVisual, dt, st.playing, st.translucent, effectiveSection2d, st.sceneId);
          }
        }
      }

      // 3. Earth subtle cloud drift
      if (st.sceneId === 'earth' && st.playing) {
        earthClouds.rotation.y += dt * 0.028;
      }

      // 4. 3D / Horizontal Compass Probe live magnetic field alignment
      probeAnchor.visible = st.showCompass;
      const showTrueNorthRef = st.showCompass && st.sceneId === 'earth' && st.compassMode === 'horizontal';
      trueNorthLine.visible = showTrueNorthRef;
      cityMarkersGroup.visible = showTrueNorthRef;
      let probeSettling = false;
      if (st.showCompass) {
        const isHorizEarth = st.sceneId === 'earth' && st.compassMode === 'horizontal';
        const rawPos = probeAnchor.position;
        let rawLen = rawPos.length();
        // Prevent clipping into Earth surface/clouds (horizontal ring sits tangent at >=1.12,
        // 3D needle needs >=1.36 clearance so even a 90° downward dip never enters the globe).
        if (st.sceneId === 'earth' && rawLen > 1e-6) {
          const minEarthR = isHorizEarth ? 1.12 : 1.36;
          if (rawLen < minEarthR) {
            rawPos.setLength(minEarthR);
            rawLen = minEarthR;
          }
        } else if (!st.translucent && st.sceneId !== 'earth') {
          // Also enforce clearance when switching back from translucent X-ray to opaque magnet
          enforceSolidMagnetClearance(st.sceneId, rawPos, effectiveSection2d);
          rawLen = rawPos.length();
        }
        // In Earth horizontal compass mode, evaluate surface WMM2025 (r = 1.00001) so declination matches
        // ground city readings; in 3D free-needle mode, always evaluate the true field at rawPos so the needle
        // aligns seamlessly with the 3D field line passing through its position with zero shell jump.
        const useEarthSurfaceEval = isHorizEarth && rawLen > 1e-6;
        const probePos = useEarthSurfaceEval
          ? {
              x: (rawPos.x / rawLen) * 1.00001,
              y: (rawPos.y / rawLen) * 1.00001,
              z: (rawPos.z / rawLen) * 1.00001,
            }
          : { x: rawPos.x, y: rawPos.y, z: rawPos.z };
        const b = isHorizEarth
          ? evaluateHorizontalMagneticField(st.sceneId, probePos, st.earthDipole)
          : evaluateProbeMagneticField(st.sceneId, probePos, st.earthDipole);
        bVec.set(b.x, b.y, b.z);
        if (bVec.lengthSq() > 1e-10) {
          bVec.normalize();
          if (isHorizEarth && rawLen > 1e-6) {
            // Align brass gimbal ring flat onto local Earth tangent plane (Y = outward radial normal, Z = B_h)
            localUp.copy(rawPos).normalize();
            localRight.crossVectors(localUp, bVec).normalize();
            bVec.crossVectors(localRight, localUp).normalize();
            basisMat.makeBasis(localRight, localUp, bVec);
            targetQuat.setFromRotationMatrix(basisMat);

            // Place gold true-north reference line in the same tangent plane pointing to Geographic North
            localNorth.copy(yUp).addScaledVector(localUp, -yUp.dot(localUp));
            if (localNorth.lengthSq() > 1e-6) {
              localNorth.normalize();
              localRight.crossVectors(localUp, localNorth).normalize();
              basisMat.makeBasis(localRight, localUp, localNorth);
              trueNorthLine.position.copy(rawPos);
              trueNorthLine.scale.copy(probeAnchor.scale);
              trueNorthLine.quaternion.setFromRotationMatrix(basisMat);
            } else {
              trueNorthLine.visible = false;
            }
          } else {
            targetQuat.setFromUnitVectors(zUnit, bVec);
          }
          // Physically-motivated underdamped magnetic dipole oscillation (omega0 = 14.5 rad/s, zeta = 0.44):
          // swings briskly toward local B and settles with 1-2 realistic compass micro-oscillations.
          const subSteps = 2;
          const subDt = Math.min(0.05, Math.max(0.001, dt)) / subSteps;
          const omega0 = 14.5;
          const zeta = 0.44;
          let remainingAngle = 0;
          for (let s = 0; s < subSteps; s += 1) {
            probeInvQuat.copy(probeAnchor.quaternion).invert();
            probeDeltaQuat.copy(targetQuat).multiply(probeInvQuat);
            if (probeDeltaQuat.w < 0) {
              probeDeltaQuat.set(
                -probeDeltaQuat.x,
                -probeDeltaQuat.y,
                -probeDeltaQuat.z,
                -probeDeltaQuat.w,
              );
            }
            const sinHalf = Math.hypot(probeDeltaQuat.x, probeDeltaQuat.y, probeDeltaQuat.z);
            remainingAngle = 2 * Math.atan2(sinHalf, Math.min(1, Math.max(-1, probeDeltaQuat.w)));
            if (sinHalf > 1e-5) {
              probeAxis.set(
                probeDeltaQuat.x / sinHalf,
                probeDeltaQuat.y / sinHalf,
                probeDeltaQuat.z / sinHalf,
              );
              const torqueScale = omega0 * omega0 * remainingAngle;
              probeAngVel.x += (probeAxis.x * torqueScale - 2 * zeta * omega0 * probeAngVel.x) * subDt;
              probeAngVel.y += (probeAxis.y * torqueScale - 2 * zeta * omega0 * probeAngVel.y) * subDt;
              probeAngVel.z += (probeAxis.z * torqueScale - 2 * zeta * omega0 * probeAngVel.z) * subDt;
            } else {
              probeAngVel.multiplyScalar(Math.max(0, 1 - 2 * zeta * omega0 * subDt));
            }
            const speed = probeAngVel.length();
            if (speed > 1e-5) {
              probeAxis.copy(probeAngVel).divideScalar(speed);
              probeStepQuat.setFromAxisAngle(probeAxis, Math.min(speed * subDt, 0.8));
              probeAnchor.quaternion.premultiply(probeStepQuat).normalize();
            }
          }
          if (remainingAngle < 0.003 && probeAngVel.length() < 0.025) {
            probeAnchor.quaternion.copy(targetQuat);
            probeAngVel.set(0, 0, 0);
          } else {
            probeSettling = true;
          }
        }
      }

      // 5. Camera 360° recording orbit OR critically-damped preset fly-to OR turntable OrbitControls
      let dampingMoved = false;
      if (cameraGoalRef.current) {
        const g = cameraGoalRef.current;
        cameraGoalRef.current = null;
        if (!orbitRecordState?.active) {
          cameraRig.setGoal(
            [camera.position.x, camera.position.y, camera.position.z],
            [controls.target.x, controls.target.y, controls.target.z],
            camera.fov,
            [g.pos.x, g.pos.y, g.pos.z],
            [g.target.x, g.target.y, g.target.z],
            camera.fov,
            prefersReducedMotion(),
          );
          if (!cameraRig.isActive()) {
            camera.position.copy(g.pos);
            controls.target.copy(g.target);
          }
        }
      }
      if (orbitRecordState?.active) {
        cameraRig.cancel();
        orbitRecordState.elapsed += dt;
        const p = Math.min(1, orbitRecordState.elapsed / orbitRecordState.durationSec);
        const angle = orbitRecordState.startAngle + p * Math.PI * 2;
        camera.up.copy(yUp);
        camera.position.set(
          orbitRecordState.target.x + Math.sin(angle) * orbitRecordState.radius,
          orbitRecordState.target.y + orbitRecordState.height,
          orbitRecordState.target.z + Math.cos(angle) * orbitRecordState.radius,
        );
        camera.lookAt(orbitRecordState.target);
        callbacksRef.current.onRecordingProgress?.(p);
        if (p >= 1) {
          stopRecording(false);
        }
      } else if (cameraRig.isActive()) {
        const nextCam = cameraRig.step(dt);
        camera.position.set(nextCam.pos[0], nextCam.pos[1], nextCam.pos[2]);
        controls.target.set(nextCam.target[0], nextCam.target[1], nextCam.target[2]);
        camera.up.copy(yUp);
        dampingMoved = controls.update();
      } else {
        dampingMoved = controls.update();
      }

      renderer.render(scene, camera);
      updateEarthLabelPositions();

      const hasContinuousAnim =
        st.playing && ((st.showFieldLines && st.showDirectionPulses) || st.sceneId === 'earth');
      const keepRunning =
        Boolean(orbitRecordState?.active)
        || cameraRig.isActive()
        || cameraGoalRef.current !== null
        || Boolean(dragController?.isDragging())
        || orbitDragging
        || dampingMoved
        || probeSettling
        || hasContinuousAnim;

      if (keepRunning) {
        governor.recordFrameDuration(performance.now() - frameStart);
      } else {
        lastTime = null;
      }
      return keepRunning;
    });

    const requestRender = () => {
      if (!disposed && !pageHidden && !contextLostFlag) frameLoop.requestFrame();
    };
    requestRenderRef.current = requestRender;

    const unbindVisibility = bindPageVisibilityPause(
      () => {
        pageHidden = true;
        lastTime = null;
      },
      () => {
        pageHidden = false;
        lastTime = null;
        requestRender();
      },
    );
    const win = window as unknown as {
      __PVL_SET_ORBIT_ANGLE__?: ((progress01: number) => void) | undefined;
    };
    let exportOrbitBase: { startAngle: number; radius: number; height: number; target: Vector3 } | null = null;
    win.__PVL_SET_ORBIT_ANGLE__ = (progress01: number) => {
      if (!exportOrbitBase) {
        const offset = camera.position.clone().sub(controls.target);
        exportOrbitBase = {
          startAngle: Math.atan2(offset.x, offset.z),
          radius: Math.max(3.2, Math.hypot(offset.x, offset.z)),
          height: offset.y,
          target: controls.target.clone(),
        };
      }
      cameraGoalRef.current = null;
      const angle = exportOrbitBase.startAngle + progress01 * Math.PI * 2;
      camera.up.copy(yUp);
      camera.position.set(
        exportOrbitBase.target.x + Math.sin(angle) * exportOrbitBase.radius,
        exportOrbitBase.target.y + exportOrbitBase.height,
        exportOrbitBase.target.z + Math.cos(angle) * exportOrbitBase.radius,
      );
      camera.lookAt(exportOrbitBase.target);
      renderer.render(scene, camera);
    };

    frameLoop.requestFrame();

    return () => {
      disposed = true;
      requestRenderRef.current = null;
      delete win.__PVL_SET_ORBIT_ANGLE__;
      stopRecording(true);
      frameLoop.dispose();
      unbindVisibility();
      resizeObserver.disconnect();
      window.removeEventListener('resize', onViewportResize);
      controls.removeEventListener('start', onControlStart);
      controls.removeEventListener('change', onControlChange);
      controls.removeEventListener('end', onControlEnd);
      dragController?.dispose();
      canvas.removeEventListener('dblclick', onDoubleClick);
      unbindContext();
      controls.dispose();
      fieldVisual?.dispose();
      earthTextures.dispose();
      microMaps.dispose();
      disposeObject(earthGroup);
      disposeObject(earthDragSphere);
      disposeObject(trueNorthLine);
      disposeObject(starfield);
      sectionAssembly.dispose();
      disposeObject(probeAnchor);
      if (glbRoot) disposeObject(glbRoot);
      backdrop.dispose();
      studioEnv.dispose();
      renderer.dispose();
      if (canvas.parentElement === container) {
        container.removeChild(canvas);
      }
    };
  }, []);

  return (
    <div
      ref={containerRef}
      style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', overflow: 'hidden', minHeight: 0 }}
    >
      {contextLost && (
        <div
          role="alert"
          style={{
            position: 'absolute',
            inset: 0,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            background: 'rgba(8, 17, 30, 0.88)',
            color: '#f8fafc',
            fontSize: 16,
            zIndex: 20,
          }}
        >
          WebGL 渲染上下文已暂时中断，正在恢复…
        </div>
      )}

      {earthLabelItems.map((lbl) => (
        <div
          key={lbl.id}
          ref={(el) => {
            if (el) labelDomRefs.current.set(lbl.id, el);
            else labelDomRefs.current.delete(lbl.id);
          }}
          style={{
            position: 'absolute',
            left: 0,
            top: 0,
            display: 'none',
            willChange: 'transform',
            pointerEvents: 'none',
            padding: lbl.tone === 'city' ? '5px 13px' : '6px 15px',
            borderRadius: 999,
            fontSize: lbl.tone === 'city' ? 20 : 21,
            fontWeight: lbl.tone === 'mag-s' || lbl.tone === 'mag-n' ? 800 : 700,
            whiteSpace: 'nowrap',
            border:
              lbl.tone === 'mag-s'
                ? '2px solid rgba(147, 197, 253, 0.96)'
                : lbl.tone === 'mag-n'
                  ? '2px solid rgba(252, 165, 165, 0.96)'
                  : lbl.tone === 'geo'
                    ? '1.5px solid rgba(251, 191, 36, 0.7)'
                    : lbl.tone === 'city'
                      ? '1.5px solid rgba(250, 204, 21, 0.85)'
                      : '1.5px solid var(--pvl-pill-border)',
            background:
              lbl.tone === 'mag-s'
                ? 'rgba(37, 99, 235, 0.95)'
                : lbl.tone === 'mag-n'
                  ? 'rgba(185, 28, 28, 0.95)'
                  : 'var(--pvl-pill-bg)',
            color:
              lbl.tone === 'mag-s' || lbl.tone === 'mag-n'
                ? '#ffffff'
                : lbl.tone === 'geo' || lbl.tone === 'city'
                  ? 'var(--pvl-pill-accent)'
                  : 'var(--pvl-pill-text)',
            zIndex: 6,
          }}
        >
          <span>{lbl.text}</span>
          {lbl.subtext && (
            <span style={{ marginLeft: 6, opacity: 0.9, fontSize: '0.84em', fontWeight: 600 }}>
              ({lbl.subtext})
            </span>
          )}
        </div>
      ))}
    </div>
  );
}
