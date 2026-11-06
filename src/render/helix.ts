import * as THREE from 'three';

export type HelixConfig = { length: number; radius: number; turns: number; samples: number };

export function helixPoint(u: number, config: HelixConfig): THREE.Vector3 {
  const angle = 2 * Math.PI * config.turns * u;
  return new THREE.Vector3((u - 0.5) * config.length, config.radius * Math.cos(angle), config.radius * Math.sin(angle));
}

export function createHelixLine(config: HelixConfig, startU = 0, endU = 1): THREE.Line {
  const count = Math.max(2, Math.ceil((endU - startU) * config.samples) + 1);
  const points = Array.from({ length: count }, (_, i) => helixPoint(startU + (endU - startU) * (i / (count - 1)), config));
  return new THREE.Line(new THREE.BufferGeometry().setFromPoints(points), new THREE.LineBasicMaterial({ color: 0xb3c4dc }));
}

class PartialHelixCurve extends THREE.Curve<THREE.Vector3> {
  constructor(
    private readonly config: HelixConfig,
    private readonly startU: number,
    private readonly endU: number,
  ) {
    super();
  }

  getPoint(t: number, target = new THREE.Vector3()): THREE.Vector3 {
    return target.copy(helixPoint(this.startU + (this.endU - this.startU) * t, this.config));
  }
}

export function createActiveHelixMesh(config: HelixConfig, startU: number, endU: number): THREE.Mesh {
  const clampedStart = Math.min(startU, endU);
  const clampedEnd = Math.max(startU, endU);
  const curve = new PartialHelixCurve(config, clampedStart, clampedEnd);
  const tubeSegments = Math.max(8, Math.ceil((clampedEnd - clampedStart) * config.samples * 0.34));
  const geometry = new THREE.TubeGeometry(curve, tubeSegments, 0.031, 6, false);
  const material = new THREE.MeshStandardMaterial({
    color: 0xff657b,
    emissive: 0x661019,
    emissiveIntensity: 0.85,
    roughness: 0.38,
    metalness: 0.25,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'ActiveWireSegment';
  return mesh;
}

export function disposeObject(object: THREE.Object3D): void {
  object.traverse((child) => {
    const mesh = child as THREE.Mesh;
    if (mesh.geometry) mesh.geometry.dispose();
    const material = mesh.material;
    if (Array.isArray(material)) material.forEach((item) => item.dispose());
    else if (material) material.dispose();
  });
}
