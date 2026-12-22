import {
  BackSide,
  BoxGeometry,
  CanvasTexture,
  CircleGeometry,
  Color,
  Mesh,
  MeshBasicMaterial,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  PMREMGenerator,
  Scene,
  ShadowMaterial,
  SRGBColorSpace,
  DataTexture,
  EquirectangularReflectionMapping,
  HalfFloatType,
  LinearFilter,
  RepeatWrapping,
  RGBAFormat,
  LinearSRGBColorSpace,
  type DirectionalLight,
  type TextureDataType,
  type Object3D,
  type Texture,
  type WebGLRenderer,
} from 'three';
import {
  getPhysicalMaterial,
  PHYSICAL_MATERIAL_GUARDRAILS,
  type PhysicalMaterialId,
} from '../design/materials';
import { HDRLoader } from 'three/examples/jsm/loaders/HDRLoader.js';
import studioHdrUrl from '../assets/studio-512.hdr?url';

export type StudioEnvHandle = {
  texture: Texture;
  dispose: () => void;
};

/**
 * Build a procedural tabletop product-photography softbox IBL environment
 * tailored for junior-high physics apparatus (metallic rods, brass terminals,
 * porcelain cylinders, glass lenses).
 *
 * Compared to Three.js's generic RoomEnvironment, this uses a clean overhead
 * key softbox, balanced left/right rim strips, and a dark non-reflective bench
 * floor so metallic cylinders catch crisp specular ribbons without clutter.
 */
export function createTeachingStudioEnv(renderer: WebGLRenderer): StudioEnvHandle {
  const pmrem = new PMREMGenerator(renderer);
  const studio = new Scene();
  studio.background = new Color(0x0b1628);

  const geometries: Array<BoxGeometry | PlaneGeometry> = [];
  const materials: MeshBasicMaterial[] = [];
  const textures: CanvasTexture[] = [];

  // Photographic feathered softbox falloff texture so reflections on brass,
  // chrome, porcelain, and glass roll off smoothly without hard rectangular seams.
  const createFeatheredSoftboxTexture = (): CanvasTexture | null => {
    if (typeof document === 'undefined') return null;
    const size = 128;
    const c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    const ctx = c.getContext('2d');
    if (!ctx) return null;
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, size, size);
    const g = ctx.createRadialGradient(size * 0.5, size * 0.5, size * 0.08, size * 0.5, size * 0.5, size * 0.5);
    g.addColorStop(0, 'rgba(255,255,255,1.0)');
    g.addColorStop(0.55, 'rgba(255,255,255,0.88)');
    g.addColorStop(0.82, 'rgba(255,255,255,0.34)');
    g.addColorStop(1, 'rgba(255,255,255,0.0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
    const tex = new CanvasTexture(c);
    tex.colorSpace = SRGBColorSpace;
    tex.needsUpdate = true;
    textures.push(tex);
    return tex;
  };
  const softboxTex = createFeatheredSoftboxTexture();

  const addPanel = (
    w: number,
    h: number,
    colorHex: number,
    intensity: number,
    pos: [number, number, number],
    rot: [number, number, number],
    feathered = true,
  ) => {
    const geo = new PlaneGeometry(w, h);
    const col = new Color(colorHex).multiplyScalar(intensity);
    const mat = new MeshBasicMaterial({
      color: col,
      ...(feathered && softboxTex ? { map: softboxTex, transparent: true } : {}),
    });
    const mesh = new Mesh(geo, mat);
    mesh.position.set(pos[0], pos[1], pos[2]);
    mesh.rotation.set(rot[0], rot[1], rot[2]);
    studio.add(mesh);
    geometries.push(geo);
    materials.push(mat);
  };

  // Enclosing dark studio cyclorama so reflections never clip to harsh black void
  const shellGeo = new BoxGeometry(28, 18, 28);
  const shellMat = new MeshBasicMaterial({ color: 0x0f1f38, side: BackSide });
  studio.add(new Mesh(shellGeo, shellMat));
  geometries.push(shellGeo);
  materials.push(shellMat);

  // 1. Overhead primary warm-white softbox ribbon (gives crisp highlight along rod & porcelain)
  addPanel(16, 4.8, 0xfff8ec, 3.35, [0, 7.6, 1.8], [Math.PI / 2, 0, 0]);
  // 2. Front-upper fill strip (illuminates front coil turns & 20Ω 2A nameplate)
  addPanel(12, 3.0, 0xeef6ff, 1.85, [0, 3.6, 10.5], [Math.PI * 0.14, Math.PI, 0]);
  // 2b. Subtle front-lower warm reflector card (brings out brass binding posts A/B & lower coil contour)
  addPanel(10, 2.2, 0xffedd5, 1.25, [0, -2.6, 9.8], [-Math.PI * 0.14, Math.PI, 0]);
  // 3. Left cool rim softbox (sculpts cast-iron brackets & brass terminal chamfers)
  addPanel(5.8, 8.2, 0xbae6fd, 2.05, [-11.5, 2.2, 2.5], [0, Math.PI / 2, 0]);
  // 4. Right warm-neutral key-side bounce
  addPanel(5.8, 8.2, 0xfef3c7, 1.75, [11.5, 2.6, 3.0], [0, -Math.PI / 2, 0]);
  // 5. Rear rim accent for silhouette separation on dark classroom screens
  addPanel(13, 3.4, 0x7dd3fc, 1.60, [0, 3.5, -11.2], [0, 0, 0]);
  // 6. Dark matte lab bench reflection floor (prevents unnatural bright under-reflections)
  addPanel(24, 24, 0x08101e, 1.0, [0, -7.8, 0], [-Math.PI / 2, 0, 0], false);

  const envTarget = pmrem.fromScene(studio, 0.035);

  for (const geo of geometries) geo.dispose();
  for (const mat of materials) mat.dispose();
  for (const tex of textures) tex.dispose();
  pmrem.dispose();

  return {
    texture: envTarget.texture,
    dispose: () => {
      envTarget.dispose();
    },
  };
}

/**
 * Create a zero-cost tabletop studio cyclorama gradient backdrop texture
 * (soft overhead spotlight pool + subtle photographic vignette + satin horizon),
 * replacing flat single-colour WebGL clears without extra geometry passes.
 */
/**
 * Upgrade an already-painted scene from the procedural softbox IBL to the CC0
 * studio HDRI as the reflection source (ADR-063: HDRI is IBL-only — the
 * programmatic backdrop, bench and contact shadows stay).
 *
 * Decoding is async (gzip payload / fetch), so callers paint the procedural
 * environment first and swap when this resolves; the returned source string is
 * also written to the canvas `data-studio-env` attribute by the canvases so
 * screenshot verification can wait for the final environment deterministically.
 * Any failure falls back to the already-painted procedural environment.
 */
export async function upgradeStudioEnvironment(
  renderer: WebGLRenderer,
  scene: Scene,
  previous: StudioEnvHandle,
): Promise<{ source: 'hdri-studio-512' | 'procedural-softbox'; handle: StudioEnvHandle }> {
  try {
    let buffer: ArrayBuffer;
    // Branch with a regex, not `startsWith`: rolldown const-folds startsWith
    // on lazily-initialized import bindings (it folded this check to false and
    // dead-code-eliminated the offline gzip branch), while a regexp execution
    // on the runtime value survives minification.
    const gzMatch = /^pvl-gz-asset:(.+)$/.exec(studioHdrUrl);
    if (gzMatch) {
      const el = typeof document !== 'undefined' ? document.getElementById(gzMatch[1]!) : null;
      const payload = el?.textContent?.trim() ?? '';
      if (!payload) throw new Error(`missing offline HDR payload ${studioHdrUrl}`);
      const bytes = Uint8Array.from(atob(payload), (ch) => ch.charCodeAt(0));
      const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
      buffer = await new Response(stream).arrayBuffer();
    } else {
      const res = await fetch(studioHdrUrl);
      if (!res.ok) throw new Error(`HDR fetch failed: ${res.status}`);
      buffer = await res.arrayBuffer();
    }
    if (renderer.getContext().isContextLost()) {
      return { source: 'procedural-softbox', handle: previous };
    }
    // HDRLoader.parse (like every DataTextureLoader) returns raw texData, not
    // a Texture — assemble the equirect DataTexture exactly as the loader's
    // load() path would.
    const texData = new HDRLoader().parse(buffer) as unknown as {
      data: Float32Array | Uint16Array;
      width: number;
      height: number;
      type?: TextureDataType;
      colorSpace?: typeof LinearSRGBColorSpace | typeof SRGBColorSpace;
    };
    const equirect = new DataTexture(texData.data, texData.width, texData.height, RGBAFormat, texData.type ?? HalfFloatType);
    equirect.mapping = EquirectangularReflectionMapping;
    equirect.colorSpace = texData.colorSpace ?? LinearSRGBColorSpace;
    equirect.minFilter = LinearFilter;
    equirect.magFilter = LinearFilter;
    equirect.wrapS = RepeatWrapping;
    equirect.wrapT = RepeatWrapping;
    equirect.generateMipmaps = false;
    equirect.flipY = true;
    equirect.needsUpdate = true;
    const pmrem = new PMREMGenerator(renderer);
    const renderTarget = pmrem.fromEquirectangular(equirect);
    equirect.dispose();
    pmrem.dispose();
    scene.environment = renderTarget.texture;
    previous.dispose();
    return {
      source: 'hdri-studio-512',
      handle: { texture: renderTarget.texture, dispose: () => renderTarget.dispose() },
    };
  } catch (err) {
    console.warn('[studioLookDev] HDRI environment upgrade failed, keeping procedural softbox', err);
    return { source: 'procedural-softbox', handle: previous };
  }
}

export function createStudioBackdropTexture(): StudioEnvHandle {
  const w = 512;
  const h = 288;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    // Deep photographic navy base with subtle vertical bench-to-sky studio gradient
    const baseGrad = ctx.createLinearGradient(0, 0, 0, h);
    baseGrad.addColorStop(0, '#07101e');
    baseGrad.addColorStop(0.54, '#0c1a30');
    baseGrad.addColorStop(0.70, '#0e203b');
    baseGrad.addColorStop(1, '#081222');
    ctx.fillStyle = baseGrad;
    ctx.fillRect(0, 0, w, h);

    // Soft central studio spotlight bloom behind the apparatus
    const spotGrad = ctx.createRadialGradient(w * 0.5, h * 0.48, 12, w * 0.5, h * 0.48, w * 0.52);
    spotGrad.addColorStop(0, 'rgba(56, 130, 210, 0.18)');
    spotGrad.addColorStop(0.45, 'rgba(30, 74, 130, 0.08)');
    spotGrad.addColorStop(1, 'rgba(5, 11, 22, 0)');
    ctx.fillStyle = spotGrad;
    ctx.fillRect(0, 0, w, h);

    // Subtle edge vignette to focus eye onto the physics apparatus
    const vigGrad = ctx.createRadialGradient(w * 0.5, h * 0.5, w * 0.28, w * 0.5, h * 0.5, w * 0.66);
    vigGrad.addColorStop(0, 'rgba(0, 0, 0, 0)');
    vigGrad.addColorStop(1, 'rgba(2, 6, 14, 0.48)');
    ctx.fillStyle = vigGrad;
    ctx.fillRect(0, 0, w, h);
  }

  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.needsUpdate = true;

  return {
    texture,
    dispose: () => {
      texture.dispose();
    },
  };
}

export type ContactShadowFootprint = 'dual-foot' | 'central-oval' | 'rail';

export type ContactShadowOptions = {
  /** World-space width along X. */
  width: number;
  /** World-space depth along Z. */
  depth: number;
  /** World-space Y height (placed just under apparatus feet). */
  y: number;
  /** Apparatus base footprint shape. Defaults to 'dual-foot' (e.g., rheostat brackets). */
  footprint?: ContactShadowFootprint;
  /** Normalized X offset (0..0.45) for symmetric left/right foot contact darkening. */
  footSpanRatio?: number;
  /** Overall opacity (0..1). Defaults to 0.72. */
  opacity?: number;
};

export type ContactShadowHandle = {
  mesh: Mesh;
  dispose: () => void;
};

/**
 * Create a zero-shadowMap-cost baked contact shadow + subtle matte bench
 * grounding halo (2 triangles + 1 procedural CanvasTexture).
 *
 * Eliminates the "floating in void" look on integrated classroom GPUs while
 * keeping renderer.shadowMap disabled.
 */
export function createLabBenchContactShadow(options: ContactShadowOptions): ContactShadowHandle {
  const texW = 512;
  const texH = 256;
  const canvas = document.createElement('canvas');
  canvas.width = texW;
  canvas.height = texH;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    ctx.clearRect(0, 0, texW, texH);

    // 1. Subtle satin lab-bench light pool + horizon sheen (grounds apparatus like real tabletop photography)
    ctx.save();
    ctx.translate(texW * 0.5, texH * 0.5);
    ctx.scale(1, 0.54);
    const benchGrad = ctx.createRadialGradient(0, 0, texW * 0.08, 0, 0, texW * 0.49);
    benchGrad.addColorStop(0, 'rgba(96, 165, 250, 0.16)');
    benchGrad.addColorStop(0.42, 'rgba(56, 130, 210, 0.09)');
    benchGrad.addColorStop(0.72, 'rgba(15, 31, 56, 0.04)');
    benchGrad.addColorStop(1, 'rgba(10, 21, 38, 0)');
    ctx.fillStyle = benchGrad;
    ctx.beginPath();
    ctx.arc(0, 0, texW * 0.49, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // 2. Central soft occlusion shadow beneath main porcelain body
    ctx.save();
    ctx.translate(texW * 0.5, texH * 0.5);
    ctx.scale(1, 0.42);
    const bodyGrad = ctx.createRadialGradient(0, 0, texW * 0.04, 0, 0, texW * 0.39);
    bodyGrad.addColorStop(0, 'rgba(1, 4, 12, 0.68)');
    bodyGrad.addColorStop(0.55, 'rgba(2, 6, 16, 0.34)');
    bodyGrad.addColorStop(1, 'rgba(2, 6, 16, 0)');
    ctx.fillStyle = bodyGrad;
    ctx.beginPath();
    ctx.arc(0, 0, texW * 0.39, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // 3. Footprint-specific contact darkening beneath apparatus base
    const footprint = options.footprint ?? 'dual-foot';
    if (footprint === 'dual-foot') {
      const footRatio = Math.max(0.1, Math.min(0.42, options.footSpanRatio ?? 0.31));
      for (const sign of [-1, 1]) {
        ctx.save();
        ctx.translate(texW * (0.5 + sign * footRatio), texH * 0.52);
        ctx.scale(0.68, 0.96);
        const footGrad = ctx.createRadialGradient(0, 0, 6, 0, 0, 78);
        footGrad.addColorStop(0, 'rgba(1, 3, 10, 0.90)');
        footGrad.addColorStop(0.44, 'rgba(2, 6, 16, 0.52)');
        footGrad.addColorStop(1, 'rgba(2, 6, 16, 0)');
        ctx.fillStyle = footGrad;
        ctx.beginPath();
        ctx.arc(0, 0, 78, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    } else if (footprint === 'central-oval') {
      ctx.save();
      ctx.translate(texW * 0.5, texH * 0.52);
      ctx.scale(1.15, 0.65);
      const baseGrad = ctx.createRadialGradient(0, 0, 14, 0, 0, 128);
      baseGrad.addColorStop(0, 'rgba(1, 3, 10, 0.88)');
      baseGrad.addColorStop(0.58, 'rgba(2, 6, 16, 0.46)');
      baseGrad.addColorStop(1, 'rgba(2, 6, 16, 0)');
      ctx.fillStyle = baseGrad;
      ctx.beginPath();
      ctx.arc(0, 0, 128, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    } else if (footprint === 'rail') {
      ctx.save();
      ctx.translate(texW * 0.5, texH * 0.52);
      ctx.scale(1.9, 0.36);
      const railGrad = ctx.createRadialGradient(0, 0, 10, 0, 0, 118);
      railGrad.addColorStop(0, 'rgba(1, 3, 10, 0.86)');
      railGrad.addColorStop(0.62, 'rgba(2, 6, 16, 0.42)');
      railGrad.addColorStop(1, 'rgba(2, 6, 16, 0)');
      ctx.fillStyle = railGrad;
      ctx.beginPath();
      ctx.arc(0, 0, 118, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.needsUpdate = true;

  const geometry = new PlaneGeometry(options.width, options.depth);
  const material = new MeshBasicMaterial({
    map: texture,
    transparent: true,
    opacity: options.opacity ?? 0.78,
    depthWrite: false,
  });

  const mesh = new Mesh(geometry, material);
  mesh.name = 'LabBench_ContactShadow';
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.set(0, options.y, 0.08);
  mesh.renderOrder = -1;

  return {
    mesh,
    dispose: () => {
      geometry.dispose();
      material.dispose();
      texture.dispose();
    },
  };
}

export type StudioKeyShadowOptions = {
  halfExtent?: number;
  near?: number;
  far?: number;
  bias?: number;
  normalBias?: number;
  radius?: number;
  mapSize?: number;
};

/**
 * Configure crisp, artifact-free tabletop PCFSoftShadowMap parameters on a studio
 * key DirectionalLight (activated dynamically only on `high` quality tier).
 */
export function configureStudioKeyShadow(
  light: DirectionalLight,
  options: StudioKeyShadowOptions = {},
): void {
  const half = options.halfExtent ?? 5.5;
  const mapSize = options.mapSize ?? 2048;
  light.shadow.mapSize.set(mapSize, mapSize);
  light.shadow.camera.near = options.near ?? 1;
  light.shadow.camera.far = options.far ?? 26;
  light.shadow.camera.left = -half;
  light.shadow.camera.right = half;
  light.shadow.camera.top = half;
  light.shadow.camera.bottom = -half;
  light.shadow.bias = options.bias ?? -0.00045;
  light.shadow.normalBias = options.normalBias ?? 0.02;
  light.shadow.radius = options.radius ?? 3.4;
}

export type SoftShadowFloorOptions = {
  radius: number;
  y: number;
  z?: number;
  opacity?: number;
};

/**
 * Create a transparent ShadowMaterial bench plane for real-time soft shadows on
 * `high` quality tier (starts hidden so `balanced`/`safe` tiers incur zero cost).
 */
export function createSoftShadowFloor(options: SoftShadowFloorOptions): ContactShadowHandle {
  const geometry = new CircleGeometry(options.radius, 48);
  const material = new ShadowMaterial({ opacity: options.opacity ?? 0.35 });
  const mesh = new Mesh(geometry, material);
  mesh.name = 'LabBench_ShadowFloor';
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.set(0, options.y, options.z ?? 0);
  mesh.receiveShadow = true;
  mesh.visible = false;

  return {
    mesh,
    dispose: () => {
      geometry.dispose();
      material.dispose();
    },
  };
}

export type MaterialTuneSummary = {
  total: number;
  metallic: number;
  dielectric: number;
  transmissive: number;
};

/**
 * Calibrate PBR material envMapIntensity & roughness guardrails for tabletop
 * physics apparatus without altering albedo, textures, or contract semantics.
 * Preserves low-roughness optical transmission on MeshPhysicalMaterial glass/water.
 * Idempotent across repeated calls.
 */
export function tunePhysicalLabMaterials(root: Object3D): MaterialTuneSummary {
  const seen = new Set<MeshStandardMaterial>();
  let metallic = 0;
  let dielectric = 0;
  let transmissive = 0;

  root.traverse((obj) => {
    if (!(obj instanceof Mesh)) return;
    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
    for (const mat of mats) {
      if (!(mat instanceof MeshStandardMaterial) || seen.has(mat)) continue;
      seen.add(mat);
      const transmission =
        'transmission' in mat && typeof mat.transmission === 'number' ? mat.transmission : 0;
      if (transmission > 0) {
        // Optical glass lenses & water preserve crisp low roughness for clear refraction
        mat.envMapIntensity = PHYSICAL_MATERIAL_GUARDRAILS.transmissiveEnvMapIntensity;
        mat.roughness = Math.max(
          PHYSICAL_MATERIAL_GUARDRAILS.transmissiveRoughnessMin,
          mat.roughness,
        );
        transmissive += 1;
      } else if (mat.metalness >= PHYSICAL_MATERIAL_GUARDRAILS.metallicThreshold) {
        // Metallic rods, brass terminals & slider contact catch crisp studio softbox ribbons
        mat.envMapIntensity = PHYSICAL_MATERIAL_GUARDRAILS.metallicEnvMapIntensity;
        mat.roughness = Math.max(
          PHYSICAL_MATERIAL_GUARDRAILS.metallicRoughnessMin,
          Math.min(PHYSICAL_MATERIAL_GUARDRAILS.metallicRoughnessMax, mat.roughness),
        );
        metallic += 1;
      } else {
        // Porcelain glaze, enameled wire & matte painted brackets keep balanced fresnel depth
        mat.envMapIntensity = PHYSICAL_MATERIAL_GUARDRAILS.dielectricEnvMapIntensity;
        mat.roughness = Math.max(
          PHYSICAL_MATERIAL_GUARDRAILS.dielectricRoughnessMin,
          mat.roughness,
        );
        dielectric += 1;
      }
      mat.needsUpdate = true;
    }
  });

  return {
    total: seen.size,
    metallic,
    dielectric,
    transmissive,
  };
}

/**
 * Construct a Three.js physically calibrated material directly from the cross-engine
 * `src/design/physicalMaterials.json` SSOT registry (ADR-053), matching Blender 4.5
 * `pbr_materials.py` across metals, coated dielectrics, and transmissive optics.
 */
export function createThreePhysicalMaterial(id: PhysicalMaterialId): MeshPhysicalMaterial {
  const spec = getPhysicalMaterial(id);
  const envMapIntensity = spec.category === 'transmissive'
    ? PHYSICAL_MATERIAL_GUARDRAILS.transmissiveEnvMapIntensity
    : spec.category === 'metal'
      ? PHYSICAL_MATERIAL_GUARDRAILS.metallicEnvMapIntensity
      : PHYSICAL_MATERIAL_GUARDRAILS.dielectricEnvMapIntensity;

  return new MeshPhysicalMaterial({
    name: `PVL_Three_${id}`,
    color: new Color(spec.baseColor),
    metalness: spec.metallic,
    roughness: spec.roughness,
    ior: spec.ior,
    clearcoat: spec.coatWeight,
    clearcoatRoughness: spec.coatRoughness,
    transmission: spec.transmission,
    thickness: spec.thicknessMeters,
    dispersion: spec.dispersion,
    envMapIntensity,
  });
}

export type LabMicroSurfaceMaps = {
  enamelBump: DataTexture;
  enamelRoughness: DataTexture;
  brushedBump: DataTexture;
  brushedRoughness: DataTexture;
  dispose: () => void;
};

/**
 * Generate deterministic, DOM-free procedural micro-surface PBR maps shared across
 * 3D laboratory apparatus:
 * - `enamelBump` / `enamelRoughness`: fine factory baked-enamel powder coat (low-frequency
 *   variation intentionally damped to prevent blotchy patches under clearcoat)
 * - `brushedBump` / `brushedRoughness`: fine anisotropic brushed machined steel / brass streaks
 */
export function createLabMicroSurfaceMaps(options?: {
  size?: number;
  repeat?: number;
  seed?: number;
}): LabMicroSurfaceMaps {
  const size = Math.max(32, Math.min(512, options?.size ?? 256));
  const repeat = options?.repeat ?? 2;
  let seed = (options?.seed ?? 424219) >>> 0;

  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  const hash2 = (ix: number, iy: number, seedOffset: number) => {
    const x = ((ix % size) + size) % size;
    const y = ((iy % size) + size) % size;
    let h = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seedOffset, 1442695041);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  };

  const smoothNoise = (x: number, y: number, period: number, seedOffset: number) => {
    const fx = (x / size) * period;
    const fy = (y / size) * period;
    const ix = Math.floor(fx);
    const iy = Math.floor(fy);
    const tx = fx - ix;
    const ty = fy - iy;
    const ux = tx * tx * (3 - 2 * tx);
    const uy = ty * ty * (3 - 2 * ty);
    const ix0 = ((ix % period) + period) % period;
    const iy0 = ((iy % period) + period) % period;
    const ix1 = (ix0 + 1) % period;
    const iy1 = (iy0 + 1) % period;
    const a = hash2(ix0, iy0, seedOffset);
    const b = hash2(ix1, iy0, seedOffset);
    const c = hash2(ix0, iy1, seedOffset);
    const d = hash2(ix1, iy1, seedOffset);
    return (a + (b - a) * ux) + ((c + (d - c) * ux) - (a + (b - a) * ux)) * uy;
  };

  const pixelCount = size * size * 4;
  const eBumpData = new Uint8Array(pixelCount);
  const eRoughData = new Uint8Array(pixelCount);
  const mBumpData = new Uint8Array(pixelCount);
  const mRoughData = new Uint8Array(pixelCount);

  // 1. Baked powder-coat enamel (subtle micro-grain, blotch-free under clearcoat)
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const idx = (y * size + x) * 4;
      const low = smoothNoise(x, y, 10, 11) - 0.5;
      const mid = smoothNoise(x, y, 36, 37) - 0.5;
      const fine = (smoothNoise(x, y, 88, 91) - 0.5) * 0.72 + (rand() - 0.5) * 0.28;
      const bVal = Math.max(0, Math.min(255, Math.round(128 + low * 9 + mid * 14 + fine * 12)));
      const rVal = Math.max(58, Math.min(82, Math.round(69 + low * 7 + mid * 8 + fine * 6)));
      eBumpData[idx] = bVal;
      eBumpData[idx + 1] = bVal;
      eBumpData[idx + 2] = bVal;
      eBumpData[idx + 3] = 255;
      eRoughData[idx] = rVal;
      eRoughData[idx + 1] = rVal;
      eRoughData[idx + 2] = rVal;
      eRoughData[idx + 3] = 255;
    }
  }

  // 2. Anisotropic brushed machined steel streaks
  for (let y = 0; y < size; y += 1) {
    const rowBump = Math.round(104 + rand() * 50);
    const rowRough = Math.round(36 + rand() * 42);
    for (let x = 0; x < size; x += 1) {
      const idx = (y * size + x) * 4;
      mBumpData[idx] = rowBump;
      mBumpData[idx + 1] = rowBump;
      mBumpData[idx + 2] = rowBump;
      mBumpData[idx + 3] = 255;
      mRoughData[idx] = rowRough;
      mRoughData[idx + 1] = rowRough;
      mRoughData[idx + 2] = rowRough;
      mRoughData[idx + 3] = 255;
    }
  }
  const streakCount = Math.round(size * 0.85);
  for (let s = 0; s < streakCount; s += 1) {
    const y = Math.floor(rand() * size);
    const x0 = Math.floor(rand() * size);
    const w = Math.max(8, Math.floor(size * (0.11 + rand() * 0.42)));
    const delta = rand() > 0.5 ? 24 : -24;
    for (let dx = 0; dx < w; dx += 1) {
      const x = (x0 + dx) % size;
      const idx = (y * size + x) * 4;
      const v = Math.max(0, Math.min(255, (mBumpData[idx] ?? 128) + delta));
      mBumpData[idx] = v;
      mBumpData[idx + 1] = v;
      mBumpData[idx + 2] = v;
    }
  }

  const makeTex = (data: Uint8Array) => {
    const tex = new DataTexture(data, size, size, RGBAFormat);
    tex.wrapS = RepeatWrapping;
    tex.wrapT = RepeatWrapping;
    tex.repeat.set(repeat, repeat);
    tex.minFilter = LinearFilter;
    tex.magFilter = LinearFilter;
    tex.needsUpdate = true;
    return tex;
  };

  const enamelBump = makeTex(eBumpData);
  const enamelRoughness = makeTex(eRoughData);
  const brushedBump = makeTex(mBumpData);
  const brushedRoughness = makeTex(mRoughData);

  return {
    enamelBump,
    enamelRoughness,
    brushedBump,
    brushedRoughness,
    dispose: () => {
      enamelBump.dispose();
      enamelRoughness.dispose();
      brushedBump.dispose();
      brushedRoughness.dispose();
    },
  };
}
