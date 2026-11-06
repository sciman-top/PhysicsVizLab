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

export function disposeObject(object: THREE.Object3D): void {
  object.traverse((child) => {
    const mesh = child as THREE.Mesh;
    if (mesh.geometry) mesh.geometry.dispose();
    const material = mesh.material;
    if (Array.isArray(material)) material.forEach((item) => item.dispose());
    else if (material) material.dispose();
  });
}
