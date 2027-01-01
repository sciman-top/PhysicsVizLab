import {
  BackSide,
  BoxGeometry,
  CanvasTexture,
  CircleGeometry,
  ClampToEdgeWrapping,
  Color,
  Mesh,
  MeshBasicMaterial,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  NoColorSpace,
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
import { AUTHOR_WATERMARK_LINES } from '../design/attribution';
import { HDRLoader } from 'three/examples/jsm/loaders/HDRLoader.js';
import studioHdrUrl from '../assets/studio-512.hdr?url';
import { decodeGzipBase64ToArrayBuffer } from './ThreeSceneHost';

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
  const shellMat = new MeshBasicMaterial({ color: 0x0a1426, side: BackSide });
  studio.add(new Mesh(shellGeo, shellMat));
  geometries.push(shellGeo);
  materials.push(shellMat);

  // 1. Overhead primary warm-white softbox ribbon (gives crisp highlight along rod & porcelain)
  addPanel(16, 4.4, 0xfff8ec, 3.65, [0, 7.6, 1.8], [Math.PI / 2, 0, 0]);
  // 1b. Crisp narrow high-intensity studio specular strip for CNC chamfers, brass spindles & optical glass rim
  addPanel(14, 1.15, 0xffffff, 4.45, [0, 7.2, 4.6], [Math.PI * 0.42, 0, 0]);
  // 2. Front-upper fill strip (illuminates front coil turns & 20Ω 2A nameplate)
  addPanel(12, 2.8, 0xeef6ff, 1.95, [0, 3.6, 10.5], [Math.PI * 0.14, Math.PI, 0]);
  // 2b. Subtle front-lower warm reflector card (brings out brass binding posts A/B & lower coil contour)
  addPanel(10, 2.2, 0xffedd5, 1.35, [0, -2.6, 9.8], [-Math.PI * 0.14, Math.PI, 0]);
  // 3. Left cool rim softbox (sculpts cast-iron brackets & brass terminal chamfers)
  addPanel(5.8, 8.2, 0xbae6fd, 2.35, [-11.5, 2.2, 2.5], [0, Math.PI / 2, 0]);
  // 4. Right warm-neutral key-side bounce
  addPanel(5.8, 8.2, 0xfef3c7, 1.95, [11.5, 2.6, 3.0], [0, -Math.PI / 2, 0]);
  // 5. Rear rim accent for silhouette separation on dark classroom screens
  addPanel(13, 3.0, 0x7dd3fc, 2.05, [0, 3.8, -11.2], [0, 0, 0]);
  // 6. Dark matte lab bench reflection floor (prevents unnatural bright under-reflections)
  addPanel(24, 24, 0x060c18, 1.0, [0, -7.8, 0], [-Math.PI / 2, 0, 0], false);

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
  shouldAbort?: () => boolean,
  options?: { disposePrevious?: boolean; calibratedIntensity?: number },
): Promise<{ source: 'hdri-studio-512' | 'procedural-softbox'; handle: StudioEnvHandle }> {
  try {
    if (shouldAbort?.() || !studioHdrUrl) {
      return { source: 'procedural-softbox', handle: previous };
    }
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
      buffer = await decodeGzipBase64ToArrayBuffer(payload);
    } else {
      const res = await fetch(studioHdrUrl);
      if (!res.ok) throw new Error(`HDR fetch failed: ${res.status}`);
      buffer = await res.arrayBuffer();
    }
    if (shouldAbort?.() || renderer.getContext().isContextLost()) {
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
    if (shouldAbort?.() || renderer.getContext().isContextLost()) {
      renderTarget.dispose();
      return { source: 'procedural-softbox', handle: previous };
    }
    if (options?.disposePrevious !== false) {
      scene.environment = renderTarget.texture;
      if (typeof options?.calibratedIntensity === 'number') {
        scene.environmentIntensity = options.calibratedIntensity;
      }
      previous.dispose();
    }
    return {
      source: 'hdri-studio-512',
      handle: { texture: renderTarget.texture, dispose: () => renderTarget.dispose() },
    };
  } catch (err) {
    console.warn('[studioLookDev] HDRI environment upgrade failed, keeping procedural softbox', err);
    return { source: 'procedural-softbox', handle: previous };
  }
}

export type StudioBackdropTheme = 'charcoal' | 'navy' | 'solenoid';

export type StudioBackdropOptions = {
  theme?: StudioBackdropTheme;
  cornerImprint?: boolean;
  width?: number;
  height?: number;
};

/**
 * Create a zero-cost tabletop studio cyclorama gradient backdrop texture
 * with an optional GPU-baked bottom-right attribution imprint (tucked 100%
 * behind the DOM `.watermark` pill so there is zero ghosting when visible
 * and full legibility if the DOM watermark is hidden or captured).
 */
export function createStudioBackdropTexture(options: StudioBackdropOptions = {}): StudioEnvHandle {
  const w = options.width ?? 1024;
  const h = options.height ?? 576;
  const theme = options.theme ?? 'charcoal';
  const cornerImprint = options.cornerImprint ?? true;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    if (theme === 'navy') {
      const baseGrad = ctx.createLinearGradient(0, 0, 0, h);
      baseGrad.addColorStop(0, '#07101e');
      baseGrad.addColorStop(0.54, '#0c1a30');
      baseGrad.addColorStop(0.70, '#0e203b');
      baseGrad.addColorStop(1, '#081222');
      ctx.fillStyle = baseGrad;
      ctx.fillRect(0, 0, w, h);

      const spotGrad = ctx.createRadialGradient(w * 0.5, h * 0.48, 24, w * 0.5, h * 0.48, w * 0.52);
      spotGrad.addColorStop(0, 'rgba(56, 130, 210, 0.18)');
      spotGrad.addColorStop(0.45, 'rgba(30, 74, 130, 0.08)');
      spotGrad.addColorStop(1, 'rgba(5, 11, 22, 0)');
      ctx.fillStyle = spotGrad;
      ctx.fillRect(0, 0, w, h);

      const vigGrad = ctx.createRadialGradient(w * 0.5, h * 0.5, w * 0.28, w * 0.5, h * 0.5, w * 0.66);
      vigGrad.addColorStop(0, 'rgba(0, 0, 0, 0)');
      vigGrad.addColorStop(1, 'rgba(2, 6, 14, 0.48)');
      ctx.fillStyle = vigGrad;
      ctx.fillRect(0, 0, w, h);
    } else if (theme === 'solenoid') {
      ctx.save();
      ctx.translate(w * 0.5, h * 0.42);
      ctx.scale(1.0, (h / w) * 1.35);
      const rad = ctx.createRadialGradient(0, 0, 0, 0, 0, w * 0.58);
      rad.addColorStop(0, '#13233d');
      rad.addColorStop(0.58, '#0b1526');
      rad.addColorStop(1, '#060c18');
      ctx.fillStyle = rad;
      ctx.fillRect(-w, -h, w * 2, h * 2);
      ctx.restore();
    } else {
      // Neutral low-saturation graphite-charcoal studio gradient (zero blue tint eating cyan rays / F markers)
      const baseGrad = ctx.createLinearGradient(0, 0, 0, h);
      baseGrad.addColorStop(0, '#080a0e');
      baseGrad.addColorStop(0.54, '#0f1218');
      baseGrad.addColorStop(0.70, '#12161e');
      baseGrad.addColorStop(1, '#090b10');
      ctx.fillStyle = baseGrad;
      ctx.fillRect(0, 0, w, h);

      // Subtle neutral central studio key-light falloff behind the apparatus
      const spotGrad = ctx.createRadialGradient(w * 0.5, h * 0.48, 24, w * 0.5, h * 0.48, w * 0.52);
      spotGrad.addColorStop(0, 'rgba(210, 218, 232, 0.09)');
      spotGrad.addColorStop(0.45, 'rgba(148, 160, 178, 0.035)');
      spotGrad.addColorStop(1, 'rgba(6, 8, 12, 0)');
      ctx.fillStyle = spotGrad;
      ctx.fillRect(0, 0, w, h);

      // Subtle edge vignette to focus eye onto the physics apparatus
      const vigGrad = ctx.createRadialGradient(w * 0.5, h * 0.5, w * 0.28, w * 0.5, h * 0.5, w * 0.66);
      vigGrad.addColorStop(0, 'rgba(0, 0, 0, 0)');
      vigGrad.addColorStop(1, 'rgba(2, 3, 5, 0.52)');
      ctx.fillStyle = vigGrad;
      ctx.fillRect(0, 0, w, h);
    }

    if (cornerImprint) {
      const scaleY = h / 576;
      // 1. Subtle ambient studio micro-imprint baked into the backdrop texture
      // (0 extra DrawCalls, invisible during normal classroom viewing, survives corner cropping)
      const brandStamp = `${AUTHOR_WATERMARK_LINES[0] ?? ''} · ${AUTHOR_WATERMARK_LINES[1] ?? ''}`;
      ctx.save();
      ctx.font = `600 ${(13 * scaleY).toFixed(2)}px "Noto Sans SC Variable", "Microsoft YaHei", "PingFang SC", sans-serif`;
      ctx.fillStyle = 'rgba(204, 222, 244, 0.036)';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      for (const [fx, fy] of [
        [0.24, 0.24],
        [0.74, 0.72],
      ] as const) {
        ctx.save();
        ctx.translate(w * fx, h * fy);
        ctx.rotate(-0.26);
        ctx.fillText(brandStamp, 0, 0);
        ctx.restore();
      }
      ctx.restore();

      // 2. Bottom-right corner imprint tucked behind the DOM `.watermark` pill
      const rightX = w - Math.round(24 * scaleY);
      ctx.save();
      ctx.font = `500 ${(8.5 * scaleY).toFixed(2)}px "Noto Sans SC Variable", "Microsoft YaHei", "PingFang SC", sans-serif`;
      ctx.fillStyle = 'rgba(196, 220, 248, 0.34)';
      ctx.textAlign = 'right';
      ctx.textBaseline = 'bottom';
      ctx.fillText(AUTHOR_WATERMARK_LINES[0] ?? '', rightX, h - Math.round(46 * scaleY));
      ctx.fillText(AUTHOR_WATERMARK_LINES[1] ?? '', rightX, h - Math.round(33 * scaleY));
      ctx.fillText(AUTHOR_WATERMARK_LINES[2] ?? '', rightX, h - Math.round(20 * scaleY));
      ctx.restore();
    }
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
    anisotropy: spec.anisotropy ?? 0,
    anisotropyRotation: spec.anisotropyRotation ?? 0,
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
  castIronBump: DataTexture;
  castIronRoughness: DataTexture;
  turnedMetalBump: DataTexture;
  turnedMetalRoughness: DataTexture;
  dispose: () => void;
};

/**
 * Generate deterministic, DOM-free procedural micro-surface PBR maps shared across
 * 3D laboratory apparatus:
 * - `enamelBump` / `enamelRoughness`: fine factory baked-enamel powder coat (low-frequency
 *   variation intentionally damped to prevent blotchy patches under clearcoat)
 * - `brushedBump` / `brushedRoughness`: fine anisotropic brushed machined steel / brass streaks
 * - `castIronBump` / `castIronRoughness`: fine sand-cast painted iron micro-pitting for brackets/bases
 * - `turnedMetalBump` / `turnedMetalRoughness`: fine lathe-turned micro-grooves for brass posts/commutators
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
  const cBumpData = new Uint8Array(pixelCount);
  const cRoughData = new Uint8Array(pixelCount);
  const tBumpData = new Uint8Array(pixelCount);
  const tRoughData = new Uint8Array(pixelCount);

  // 1. Baked powder-coat enamel + sand-cast iron micro-grain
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

      // 3. Sand-cast painted iron (higher-frequency crisp granular micro-relief, matte-satin 0.42..0.60)
      const castMid = smoothNoise(x, y, 42, 131) - 0.5;
      const castFine = smoothNoise(x, y, 112, 173) - 0.5;
      const grit = (rand() - 0.5) * 0.65;
      const cbVal = Math.max(0, Math.min(255, Math.round(128 + castMid * 26 + castFine * 34 + grit * 28)));
      const crVal = Math.max(108, Math.min(156, Math.round(132 + castMid * 18 + castFine * 16 + grit * 14)));
      cBumpData[idx] = cbVal;
      cBumpData[idx + 1] = cbVal;
      cBumpData[idx + 2] = cbVal;
      cBumpData[idx + 3] = 255;
      cRoughData[idx] = crVal;
      cRoughData[idx + 1] = crVal;
      cRoughData[idx + 2] = crVal;
      cRoughData[idx + 3] = 255;

      // 4. Lathe-turned brass/copper micro-grooves (tight horizontal machining rings)
      const ringWave = Math.sin((y / size) * Math.PI * 2 * 44) * 0.55 + Math.sin((y / size) * Math.PI * 2 * 88) * 0.25;
      const ringNoise = (smoothNoise(x, y, 24, 211) - 0.5) * 0.4;
      const tbVal = Math.max(0, Math.min(255, Math.round(128 + ringWave * 18 + ringNoise * 14)));
      const trVal = Math.max(44, Math.min(84, Math.round(62 + ringWave * 10 + ringNoise * 12)));
      tBumpData[idx] = tbVal;
      tBumpData[idx + 1] = tbVal;
      tBumpData[idx + 2] = tbVal;
      tBumpData[idx + 3] = 255;
      tRoughData[idx] = trVal;
      tRoughData[idx + 1] = trVal;
      tRoughData[idx + 2] = trVal;
      tRoughData[idx + 3] = 255;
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
  const castIronBump = makeTex(cBumpData);
  const castIronRoughness = makeTex(cRoughData);
  const turnedMetalBump = makeTex(tBumpData);
  const turnedMetalRoughness = makeTex(tRoughData);

  return {
    enamelBump,
    enamelRoughness,
    brushedBump,
    brushedRoughness,
    castIronBump,
    castIronRoughness,
    turnedMetalBump,
    turnedMetalRoughness,
    dispose: () => {
      enamelBump.dispose();
      enamelRoughness.dispose();
      brushedBump.dispose();
      brushedRoughness.dispose();
      castIronBump.dispose();
      castIronRoughness.dispose();
      turnedMetalBump.dispose();
      turnedMetalRoughness.dispose();
    },
  };
}

export type LabStudioTabletopStyle = 'phenolic-bench' | 'satin-slate';

export type LabStudioTabletopOptions = {
  /** World-space width along X. */
  width: number;
  /** World-space depth along Z. */
  depth: number;
  /** World-space Y height of the bench top surface (just below apparatus feet). */
  y: number;
  /** Optional world-space Z center offset. Defaults to 0. */
  z?: number;
  /** Surface aesthetic preset. Defaults to 'phenolic-bench'. */
  style?: LabStudioTabletopStyle;
  /** Optional shared micro-surface maps for subtle phenolic grain bump. */
  microMaps?: LabMicroSurfaceMaps;
};

export type LabStudioTabletopHandle = {
  mesh: Mesh;
  /** Adjusts tabletop micro-gloss & specular reflection depth for `high` vs `balanced`/`safe` tiers. */
  setHighTierPolish: (enabled: boolean) => void;
  dispose: () => void;
};

/**
 * Create a seamless matte-obsidian laboratory bench plane that melts radially
 * into the dark studio cyclorama with zero harsh horizon cutoff line.
 *
 * Designed for grounded tabletop physics apparatus (rheostat, DC motor, solenoid
 * terminals) so hardware sits on a tangible laboratory surface and catches soft
 * overhead key/rim bounce + real-time shadows on `high` quality tier.
 */
export function createLabStudioTabletop(options: LabStudioTabletopOptions): LabStudioTabletopHandle {
  const style = options.style ?? 'phenolic-bench';
  let colorTex: CanvasTexture | null = null;
  let alphaTex: CanvasTexture | null = null;

  if (typeof document !== 'undefined') {
    const w = 512;
    const h = 512;
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d');
    if (ctx) {
      const baseGrad = ctx.createLinearGradient(0, 0, 0, h);
      if (style === 'satin-slate') {
        baseGrad.addColorStop(0, '#09111f');
        baseGrad.addColorStop(0.5, '#111d32');
        baseGrad.addColorStop(1, '#08101c');
      } else {
        baseGrad.addColorStop(0, '#080c14');
        baseGrad.addColorStop(0.48, '#101724');
        baseGrad.addColorStop(1, '#070b12');
      }
      ctx.fillStyle = baseGrad;
      ctx.fillRect(0, 0, w, h);

      // Subtle deterministic brushed laboratory matte grain
      let seed = 0x3f9a1b47;
      const nextRand = () => {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        return seed / 4294967296;
      };
      ctx.fillStyle = 'rgba(186, 206, 236, 0.024)';
      for (let i = 0; i < 480; i += 1) {
        const rx = nextRand() * w;
        const ry = nextRand() * h;
        const rw = 12 + nextRand() * 54;
        ctx.fillRect(rx, ry, rw, 1);
      }

      // Subtle studio key-light pool beneath apparatus
      const pool = ctx.createRadialGradient(w * 0.5, h * 0.5, 14, w * 0.5, h * 0.5, w * 0.40);
      pool.addColorStop(0, style === 'satin-slate' ? 'rgba(72, 108, 162, 0.09)' : 'rgba(84, 112, 150, 0.08)');
      pool.addColorStop(0.50, 'rgba(32, 48, 74, 0.035)');
      pool.addColorStop(1, 'rgba(4, 8, 14, 0)');
      ctx.fillStyle = pool;
      ctx.fillRect(0, 0, w, h);

      colorTex = new CanvasTexture(c);
      colorTex.colorSpace = SRGBColorSpace;
      colorTex.needsUpdate = true;
    }

    const ac = document.createElement('canvas');
    ac.width = 256;
    ac.height = 256;
    const actx = ac.getContext('2d');
    if (actx) {
      actx.fillStyle = '#000000';
      actx.fillRect(0, 0, 256, 256);
      const ag = actx.createRadialGradient(128, 128, 28, 128, 128, 120);
      ag.addColorStop(0.0, '#ffffff');
      ag.addColorStop(0.45, '#d8d8d8');
      ag.addColorStop(0.74, '#444444');
      ag.addColorStop(1.0, '#000000');
      actx.fillStyle = ag;
      actx.beginPath();
      actx.arc(128, 128, 120, 0, Math.PI * 2);
      actx.fill();

      alphaTex = new CanvasTexture(ac);
      alphaTex.colorSpace = NoColorSpace;
      alphaTex.needsUpdate = true;
    }
  }

  const geometry = new PlaneGeometry(options.width, options.depth);
  // Use MeshPhysicalMaterial with damped dielectric specularIntensity (0.22) so
  // low-angle studio rim lighting never washes the dark phenolic bench into flat grey fog.
  const material = new MeshPhysicalMaterial({
    color: colorTex ? 0x242e3e : 0x0a101a,
    ...(colorTex ? { map: colorTex } : {}),
    ...(alphaTex ? { alphaMap: alphaTex, transparent: true, depthWrite: false } : {}),
    roughness: 0.72,
    metalness: 0.04,
    ior: 1.48,
    specularIntensity: 0.22,
    clearcoat: 0.08,
    clearcoatRoughness: 0.42,
    envMapIntensity: 0.16,
    ...(options.microMaps
      ? {
          bumpMap: options.microMaps.enamelBump,
          bumpScale: 0.008,
        }
      : {}),
  });

  const mesh = new Mesh(geometry, material);
  mesh.name = 'LabBench_StudioTabletop';
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.set(0, options.y, options.z ?? 0);
  mesh.receiveShadow = true;
  mesh.renderOrder = -10;

  return {
    mesh,
    setHighTierPolish: (enabled: boolean) => {
      material.clearcoat = enabled ? 0.18 : 0.08;
      material.clearcoatRoughness = enabled ? 0.30 : 0.42;
      material.envMapIntensity = enabled ? 0.28 : 0.16;
      material.needsUpdate = true;
    },
    dispose: () => {
      geometry.dispose();
      material.dispose();
      colorTex?.dispose();
      alphaTex?.dispose();
    },
  };
}

export type PedagogicalVectorMaterialOptions = {
  color: number | string;
  emissiveIntensity?: number;
  opacity?: number;
  clearcoat?: number;
  depthTest?: boolean;
};

/**
 * Create a PBR-blended satin-luminous material for 3D pedagogical vector arrows
 * (current I, magnetic field B, Ampere force F) so teaching overlays catch studio
 * specular highlights and blend cohesively with photorealistic apparatus instead of
 * looking like flat unlit stickers.
 */
export function createPedagogicalVectorMaterial(
  options: PedagogicalVectorMaterialOptions,
): MeshPhysicalMaterial {
  const baseColor = new Color(options.color);
  const opacity = options.opacity ?? 1.0;
  return new MeshPhysicalMaterial({
    color: baseColor,
    emissive: baseColor.clone(),
    emissiveIntensity: options.emissiveIntensity ?? 0.34,
    roughness: 0.24,
    metalness: 0.08,
    clearcoat: options.clearcoat ?? 0.65,
    clearcoatRoughness: 0.14,
    envMapIntensity: 0.92,
    transparent: opacity < 0.999,
    opacity,
    depthTest: options.depthTest ?? true,
  });
}

/**
 * Generate an energy-conserving 64x64 Pre-Integrated Skin Subsurface Scattering LUT
 * (Eric Penner / GPU Pro 2 & d'Eon 3-channel dermal diffusion kernel), shared across
 * 3D physics lessons featuring anatomical human hands (Ampere's right-hand grip rule,
 * left-hand Ampere-force rule, right-hand induction rule, electrostatic/mechanical touch).
 *   - U axis [0..1]: rawDotNL * 0.5 + 0.5  (cosTheta in [-1, +1])
 *   - V axis [0..1]: normalized surface curvature kappa in [0.06, 1.0]
 * Guarantees strict energy conservation (frontal cosTheta = +1 never exceeds 1.0, preventing
 * AgX highlight desaturation/washout) while softly wrapping red dermal scatter across shadow
 * terminators for supple, living human skin.
 */
export function createPreIntegratedSkinLut(size = 64): DataTexture {
  const n = Math.max(16, Math.min(256, Math.floor(size)));
  const data = new Uint8Array(n * n * 4);
  const steps = 72;
  const dPhi = (Math.PI * 2) / steps;

  for (let iy = 0; iy < n; iy += 1) {
    const curv = 0.06 + (iy / Math.max(1, n - 1)) * 0.94;
    const sigmaR = 0.14 + 0.70 * curv;
    const sigmaG = 0.07 + 0.29 * curv;
    const sigmaB = 0.04 + 0.16 * curv;

    let normR = 0;
    let normG = 0;
    let normB = 0;
    for (let k = 0; k < steps; k += 1) {
      const phi = -Math.PI + (k + 0.5) * dPhi;
      normR += Math.exp(-(phi * phi) / (2 * sigmaR * sigmaR));
      normG += Math.exp(-(phi * phi) / (2 * sigmaG * sigmaG));
      normB += Math.exp(-(phi * phi) / (2 * sigmaB * sigmaB));
    }

    for (let ix = 0; ix < n; ix += 1) {
      const cosTheta = (ix / Math.max(1, n - 1)) * 2 - 1;
      const theta = Math.acos(Math.max(-1, Math.min(1, cosTheta)));
      let accR = 0;
      let accG = 0;
      let accB = 0;
      for (let k = 0; k < steps; k += 1) {
        const phi = -Math.PI + (k + 0.5) * dPhi;
        const inc = Math.max(0, Math.cos(theta + phi));
        if (inc <= 0) continue;
        accR += inc * Math.exp(-(phi * phi) / (2 * sigmaR * sigmaR));
        accG += inc * Math.exp(-(phi * phi) / (2 * sigmaG * sigmaG));
        accB += inc * Math.exp(-(phi * phi) / (2 * sigmaB * sigmaB));
      }
      const r = Math.min(1, accR / Math.max(1e-6, normR));
      const g = Math.min(1, accG / Math.max(1e-6, normG));
      const b = Math.min(1, accB / Math.max(1e-6, normB));
      const idx = (iy * n + ix) * 4;
      data[idx] = Math.round(r * 255);
      data[idx + 1] = Math.round(g * 255);
      data[idx + 2] = Math.round(b * 255);
      data[idx + 3] = 255;
    }
  }

  const lut = new DataTexture(data, n, n, RGBAFormat);
  lut.colorSpace = NoColorSpace;
  lut.wrapS = ClampToEdgeWrapping;
  lut.wrapT = ClampToEdgeWrapping;
  lut.minFilter = LinearFilter;
  lut.magFilter = LinearFilter;
  lut.generateMipmaps = false;
  lut.needsUpdate = true;
  return lut;
}

/**
 * Enhance a glTF human hand skin material with single-pass energy-conserving
 * Pre-Integrated Skin Subsurface Scattering (LUT + hardware derivative surface curvature)
 * + Raytraced Tissue Thickness Backscatter (carried via `KHR_materials_sheen` `sheenColorMap`)
 * + Dual-Lobe Sebum Specular.
 *
 * Classroom 4K iGPU invariant: keeps `transmission === 0` (zero extra render passes and zero
 * `transmissionRenderTarget` allocation), and registers any extracted `sheenColorMap` into
 * `extractedTextures` for deterministic GPU disposal on unmount.
 */
export function enhanceRealisticSkinMaterial(
  mat: MeshPhysicalMaterial | MeshStandardMaterial,
  skinLut: DataTexture,
  extractedTextures?: Set<Texture>,
): void {
  mat.color.set('#ffffff');
  mat.roughness = 1.0; // Driven directly by baked dual-lobe ORM micro-roughness texture
  let sssMap: Texture | null = null;
  if ('sheen' in mat) {
    if (mat.sheenColorMap) {
      sssMap = mat.sheenColorMap;
      sssMap.colorSpace = NoColorSpace;
      sssMap.needsUpdate = true;
      extractedTextures?.add(sssMap);
      mat.sheenColorMap = null;
    }
    mat.transmission = 0;
    mat.sheen = 0.22;
    mat.sheenRoughness = 0.56;
    mat.sheenColor = new Color('#ffe0d0');
    // Delicate secondary sebum lipid specular lobe (Dual-Lobe Skin BRDF per Jimenez / d'Eon)
    mat.clearcoat = 0.08;
    mat.clearcoatRoughness = 0.36;
    mat.specularIntensity = 0.46;
    mat.ior = 1.41;
  }
  mat.aoMapIntensity = 0.88;
  if (mat.normalScale) {
    mat.normalScale.set(0.68, 0.68);
  }
  mat.envMapIntensity = 0.44;
  const hasSss = sssMap ? 1.0 : 0.0;
  mat.customProgramCacheKey = () => `pvl-human-skin-preint-sss-v5-${hasSss}`;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uSkinPreIntLut = { value: skinLut };
    shader.uniforms.uSkinSssMap = { value: sssMap ?? skinLut };
    shader.uniforms.uHasSkinSssMap = { value: hasSss };

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform sampler2D uSkinPreIntLut;
        uniform sampler2D uSkinSssMap;
        uniform float uHasSkinSssMap;`,
      )
      .replace(
        'reflectedLight.directDiffuse += irradiance * diffuseBRDF * ( 1.0 - F );',
        `{
          float rawDotNL = dot( geometryNormal, directLight.direction );
          float dN = length( fwidth( geometryNormal ) );
          float dP = max( 1e-4, length( fwidth( geometryPosition ) ) );
          float pvlCurv = clamp( ( dN / dP ) * 0.24, 0.08, 0.94 );
          vec3 sssLut = texture2D( uSkinPreIntLut, vec2( rawDotNL * 0.5 + 0.5, pvlCurv ) ).rgb;

          vec3 sssData = vec3( 0.35, 0.45, 0.65 );
          #ifdef USE_MAP
            if ( uHasSkinSssMap > 0.5 ) {
              sssData = texture2D( uSkinSssMap, vMapUv ).rgb;
            }
          #endif
          float thinness = sssData.r;
          float perfusion = sssData.g;
          // Isolate pre-integrated skin scatter to actual skin texels on merged character atlases (e.g. Nezha hair/armor)
          float skinMask = uHasSkinSssMap > 0.5 ? smoothstep( 0.02, 0.28, thinness + perfusion ) : 1.0;

          // Back-scattered warm hemoglobin translucency through thin fingertips, finger webs & margins
          vec3 transDir = normalize( directLight.direction + geometryNormal * 0.34 );
          float backView = pow( clamp( dot( geometryViewDir, -transDir ), 0.0, 1.0 ), 2.5 );
          vec3 transGlow = vec3( 0.94, 0.22, 0.11 ) * ( backView * thinness * ( 0.22 + 0.32 * perfusion ) );

          vec3 pvlSkinIrr = directLight.color * ( mix( vec3( dotNL ), sssLut, 0.90 * skinMask ) + transGlow );
          reflectedLight.directDiffuse += pvlSkinIrr * diffuseBRDF * ( 1.0 - F );
        }`,
      )
      .replace(
        '#include <lights_fragment_end>',
        `#include <lights_fragment_end>
        // Warm subdermal ambient scatter lift in deep crevices (masked to skin so dark hair stays crisp)
        {
          float pvlCreviceMask = 1.0;
          #ifdef USE_MAP
            if ( uHasSkinSssMap > 0.5 ) {
              vec2 sssRG = texture2D( uSkinSssMap, vMapUv ).rg;
              pvlCreviceMask = smoothstep( 0.02, 0.28, sssRG.r + sssRG.g );
            }
          #endif
          float dirLum = dot( reflectedLight.directDiffuse, vec3( 0.299, 0.587, 0.114 ) );
          float shadowMask = 1.0 - smoothstep( 0.0, 0.32, dirLum );
          reflectedLight.indirectDiffuse *= mix( vec3( 1.0 ), vec3( 1.12, 0.96, 0.91 ), shadowMask * 0.75 * pvlCreviceMask );
        }`,
      );
  };
  mat.needsUpdate = true;
}

/**
 * Calibrate glossy translucent 3D human keratin fingernails (IOR 1.50, crisp curved clearcoat,
 * rosy vascular nail-bed subsurface warmth) without extra render passes.
 */
export function enhanceRealisticNailMaterial(mat: MeshPhysicalMaterial | MeshStandardMaterial): void {
  mat.color.set('#ffffff');
  mat.roughness = 1.0; // Driven by dedicated baked nail ORM map (~0.19 plate, ~0.40 cuticle)
  if ('clearcoat' in mat) {
    mat.transmission = 0;
    mat.ior = 1.50;
    mat.specularIntensity = 0.68;
    mat.clearcoat = 0.82;
    mat.clearcoatRoughness = 0.085;
    mat.sheen = 0.08;
    mat.sheenRoughness = 0.42;
    mat.sheenColor = new Color('#ffe2da');
  }
  mat.aoMapIntensity = 0.92;
  if (mat.normalScale) {
    mat.normalScale.set(0.28, 0.28);
  }
  mat.envMapIntensity = 0.72;
  mat.customProgramCacheKey = () => 'pvl-human-nail-keratin-v2';
  mat.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <lights_fragment_end>',
      `#include <lights_fragment_end>
      {
        float lumN = dot( reflectedLight.directDiffuse, vec3( 0.299, 0.587, 0.114 ) );
        float bedSss = smoothstep( 0.0, 0.48, lumN ) * ( 1.0 - smoothstep( 0.48, 1.15, lumN ) );
        reflectedLight.directDiffuse += diffuseColor.rgb * vec3( 0.86, 0.28, 0.22 ) * ( bedSss * 0.16 );
      }`,
    );
  };
  mat.needsUpdate = true;
}
