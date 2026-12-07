import { describe, expect, it } from 'vitest';
import { BoxGeometry, Group, Mesh, MeshPhysicalMaterial, MeshStandardMaterial } from 'three';
import { tunePhysicalLabMaterials } from './studioLookDev';

describe('studioLookDev material calibration (ADR-050 & ADR-053)', () => {
  it('separates metallic, opaque dielectric, and transmissive optical materials idempotently without mutating albedo', () => {
    const root = new Group();
    const metalMat = new MeshStandardMaterial({
      color: 0xd4af37,
      metalness: 0.88,
      roughness: 0.05, // too mirror-like before clamping
    });
    const ceramicMat = new MeshStandardMaterial({
      color: 0xe4e8ee,
      metalness: 0.05,
      roughness: 0.32,
    });
    const lensMat = new MeshPhysicalMaterial({
      color: 0xeef8ff,
      metalness: 0.0,
      roughness: 0.04,
      ior: 1.517,
      transmission: 0.94,
      thickness: 0.018,
    });

    const m1 = new Mesh(new BoxGeometry(1, 1, 1), metalMat);
    const m2 = new Mesh(new BoxGeometry(1, 1, 1), ceramicMat);
    const m3 = new Mesh(new BoxGeometry(1, 1, 1), metalMat); // shared material
    const m4 = new Mesh(new BoxGeometry(1, 1, 1), lensMat);
    root.add(m1, m2, m3, m4);

    const first = tunePhysicalLabMaterials(root);
    expect(first).toEqual({ total: 3, metallic: 1, dielectric: 1, transmissive: 1 });
    expect(metalMat.envMapIntensity).toBeCloseTo(1.28, 5);
    expect(metalMat.roughness).toBeCloseTo(0.14, 5);
    expect(ceramicMat.envMapIntensity).toBeCloseTo(0.78, 5);
    expect(ceramicMat.roughness).toBeCloseTo(0.32, 5);
    // Optical glass must stay crystal-clear (0.04), NOT clamped to opaque dielectric 0.22
    expect(lensMat.envMapIntensity).toBeCloseTo(1.15, 5);
    expect(lensMat.roughness).toBeCloseTo(0.04, 5);
    expect(metalMat.color.getHex()).toBe(0xd4af37);
    expect(ceramicMat.color.getHex()).toBe(0xe4e8ee);
    expect(lensMat.color.getHex()).toBe(0xeef8ff);

    // Calling again is idempotent
    const second = tunePhysicalLabMaterials(root);
    expect(second).toEqual(first);
    expect(metalMat.roughness).toBeCloseTo(0.14, 5);
    expect(lensMat.roughness).toBeCloseTo(0.04, 5);

    m1.geometry.dispose();
    m2.geometry.dispose();
    m3.geometry.dispose();
    m4.geometry.dispose();
    metalMat.dispose();
    ceramicMat.dispose();
    lensMat.dispose();
  });
});
