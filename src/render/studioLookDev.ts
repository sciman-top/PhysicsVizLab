import {
  BackSide,
  BoxGeometry,
  CanvasTexture,
  Color,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  PMREMGenerator,
  Scene,
  SRGBColorSpace,
  type Object3D,
  type Texture,
  type WebGLRenderer,
} from 'three';
import { PHYSICAL_MATERIAL_GUARDRAILS } from '../design/materials';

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

  const addPanel = (
    w: number,
    h: number,
    colorHex: number,
    intensity: number,
    pos: [number, number, number],
    rot: [number, number, number],
  ) => {
    const geo = new PlaneGeometry(w, h);
    const col = new Color(colorHex).multiplyScalar(intensity);
    const mat = new MeshBasicMaterial({ color: col });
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
  addPanel(24, 24, 0x08101e, 1.0, [0, -7.8, 0], [-Math.PI / 2, 0, 0]);

  const envTarget = pmrem.fromScene(studio, 0.035);

  for (const geo of geometries) geo.dispose();
  for (const mat of materials) mat.dispose();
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

export type ContactShadowOptions = {
  /** World-space width along X. */
  width: number;
  /** World-space depth along Z. */
  depth: number;
  /** World-space Y height (placed just under apparatus feet). */
  y: number;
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

    // 3. Tighter dual foot contact shadows beneath left & right cast-iron brackets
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
