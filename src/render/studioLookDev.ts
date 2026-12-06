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
  addPanel(14, 4.5, 0xfff8ec, 3.1, [0, 7.6, 1.5], [Math.PI / 2, 0, 0]);
  // 2. Front-upper fill strip (illuminates front coil turns & 20Ω 2A nameplate)
  addPanel(11, 2.8, 0xe8f3ff, 1.65, [0, 3.8, 10.5], [Math.PI * 0.14, Math.PI, 0]);
  // 3. Left cool rim softbox (sculpts cast-iron brackets & brass terminal chamfers)
  addPanel(5.5, 8.0, 0xbae6fd, 1.85, [-11.5, 2.2, 2.5], [0, Math.PI / 2, 0]);
  // 4. Right warm-neutral key-side bounce
  addPanel(5.5, 8.0, 0xfef3c7, 1.55, [11.5, 2.6, 3.0], [0, -Math.PI / 2, 0]);
  // 5. Rear rim accent for silhouette separation on dark classroom screens
  addPanel(12, 3.2, 0x7dd3fc, 1.45, [0, 3.5, -11.2], [0, 0, 0]);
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

    // 1. Subtle cool lab-bench ambient bounce rim (very faint grounding cue)
    ctx.save();
    ctx.translate(texW * 0.5, texH * 0.5);
    ctx.scale(1, 0.52);
    const benchGrad = ctx.createRadialGradient(0, 0, texW * 0.12, 0, 0, texW * 0.48);
    benchGrad.addColorStop(0, 'rgba(56, 189, 248, 0.08)');
    benchGrad.addColorStop(0.55, 'rgba(15, 31, 56, 0.06)');
    benchGrad.addColorStop(1, 'rgba(10, 21, 38, 0)');
    ctx.fillStyle = benchGrad;
    ctx.beginPath();
    ctx.arc(0, 0, texW * 0.48, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // 2. Central soft occlusion shadow beneath main porcelain body
    ctx.save();
    ctx.translate(texW * 0.5, texH * 0.5);
    ctx.scale(1, 0.42);
    const bodyGrad = ctx.createRadialGradient(0, 0, texW * 0.04, 0, 0, texW * 0.38);
    bodyGrad.addColorStop(0, 'rgba(2, 6, 16, 0.58)');
    bodyGrad.addColorStop(0.55, 'rgba(2, 6, 16, 0.30)');
    bodyGrad.addColorStop(1, 'rgba(2, 6, 16, 0)');
    ctx.fillStyle = bodyGrad;
    ctx.beginPath();
    ctx.arc(0, 0, texW * 0.38, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // 3. Tighter dual foot contact shadows beneath left & right cast-iron brackets
    const footRatio = Math.max(0.1, Math.min(0.42, options.footSpanRatio ?? 0.31));
    for (const sign of [-1, 1]) {
      ctx.save();
      ctx.translate(texW * (0.5 + sign * footRatio), texH * 0.52);
      ctx.scale(0.65, 0.95);
      const footGrad = ctx.createRadialGradient(0, 0, 6, 0, 0, 74);
      footGrad.addColorStop(0, 'rgba(1, 4, 12, 0.84)');
      footGrad.addColorStop(0.42, 'rgba(2, 6, 16, 0.48)');
      footGrad.addColorStop(1, 'rgba(2, 6, 16, 0)');
      ctx.fillStyle = footGrad;
      ctx.beginPath();
      ctx.arc(0, 0, 74, 0, Math.PI * 2);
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
};

/**
 * Calibrate PBR material envMapIntensity & roughness guardrails for tabletop
 * physics apparatus without altering albedo, textures, or contract semantics.
 * Idempotent across repeated calls.
 */
export function tunePhysicalLabMaterials(root: Object3D): MaterialTuneSummary {
  const seen = new Set<MeshStandardMaterial>();
  let metallic = 0;
  let dielectric = 0;

  root.traverse((obj) => {
    if (!(obj instanceof Mesh)) return;
    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
    for (const mat of mats) {
      if (!(mat instanceof MeshStandardMaterial) || seen.has(mat)) continue;
      seen.add(mat);
      if (mat.metalness >= 0.5) {
        // Metallic rods, brass terminals & slider contact catch crisp studio softbox ribbons
        mat.envMapIntensity = 1.28;
        mat.roughness = Math.max(0.14, Math.min(0.62, mat.roughness));
        metallic += 1;
      } else {
        // Porcelain glaze, enameled wire & matte painted brackets keep balanced fresnel depth
        mat.envMapIntensity = 0.78;
        mat.roughness = Math.max(0.22, mat.roughness);
        dielectric += 1;
      }
      mat.needsUpdate = true;
    }
  });

  return {
    total: seen.size,
    metallic,
    dielectric,
  };
}
