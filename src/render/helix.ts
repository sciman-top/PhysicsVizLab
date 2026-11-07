import {
  BufferGeometry,
  Curve,
  Line,
  LineBasicMaterial,
  Mesh,
  MeshStandardMaterial,
  TubeGeometry,
  Vector3,
  type Object3D,
} from 'three';

export type HelixConfig = { length: number; radius: number; turns: number; samples: number };

export function helixPoint(u: number, config: HelixConfig): Vector3 {
  const angle = 2 * Math.PI * config.turns * u;
  return new Vector3((u - 0.5) * config.length, config.radius * Math.cos(angle), config.radius * Math.sin(angle));
}

/**
 * The slider tongue rides on the top of the winding, so it can only touch the
 * wire where the helix crosses y = +radius — that is `u = k / turns`.
 *
 * Before this existed, the highlight ended at the raw `sliderP`, which for most
 * positions lands on the underside or the back of the coil: at p = 0.25 and
 * p = 0.75 the red segment stopped at (y, z) = (-1.255, 0), i.e. the bottom of
 * the cylinder, where no slider can reach. docs/05 G3 requires the contact
 * point and the highlight end to agree, so the endpoint snaps to the nearest
 * top crossing.
 *
 * Deviation is bounded by half a turn pitch (1 / (2 * turns) of the length,
 * <= 1.9 % of the wire) and is documented as a rendering approximation; the
 * resistance itself stays the ideal continuous `p * Rmax`.
 */
export function contactU(sliderP: number, turns: number): number {
  if (!Number.isFinite(turns) || turns <= 0) throw new RangeError('turns must be positive');
  const clamped = Math.min(1, Math.max(0, sliderP));
  return Math.round(clamped * turns) / turns;
}

/** Largest possible gap between the ideal slider position and the snapped contact. */
export function contactSnapTolerance(turns: number): number {
  return 1 / (2 * turns);
}

export function createHelixLine(config: HelixConfig, startU = 0, endU = 1): Line {
  const count = Math.max(2, Math.ceil((endU - startU) * config.samples) + 1);
  const points = Array.from({ length: count }, (_, i) => helixPoint(startU + (endU - startU) * (i / (count - 1)), config));
  return new Line(new BufferGeometry().setFromPoints(points), new LineBasicMaterial({ color: 0xb3c4dc }));
}

class PartialHelixCurve extends Curve<Vector3> {
  constructor(
    private readonly config: HelixConfig,
    private readonly startU: number,
    private readonly endU: number,
  ) {
    super();
  }

  override getPoint(t: number, target = new Vector3()): Vector3 {
    return target.copy(helixPoint(this.startU + (this.endU - this.startU) * t, this.config));
  }
}

export function createActiveHelixMesh(config: HelixConfig, startU: number, endU: number): Mesh {
  const clampedStart = Math.min(startU, endU);
  const clampedEnd = Math.max(startU, endU);
  const curve = new PartialHelixCurve(config, clampedStart, clampedEnd);
  const tubeSegments = Math.max(8, Math.ceil((clampedEnd - clampedStart) * config.samples * 0.34));
  const geometry = new TubeGeometry(curve, tubeSegments, 0.031, 6, false);
  const material = new MeshStandardMaterial({
    color: 0xff2244,
    emissive: 0xe11d48,
    emissiveIntensity: 1.6,
    roughness: 0.26,
    metalness: 0.2,
  });
  const mesh = new Mesh(geometry, material);
  mesh.name = 'ActiveWireSegment';
  return mesh;
}

/** Texture slots a MeshStandardMaterial can own; all must be released. */
const TEXTURE_SLOTS = [
  'map',
  'normalMap',
  'roughnessMap',
  'metalnessMap',
  'emissiveMap',
  'aoMap',
  'alphaMap',
  'envMap',
] as const;

function disposeMaterial(material: unknown): void {
  const mat = material as { dispose?: () => void } & Record<string, unknown>;
  mat.dispose?.();
  // The current GLB ships no textures, but a future Blender export can: a
  // material-only dispose orphans every texture it references.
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
