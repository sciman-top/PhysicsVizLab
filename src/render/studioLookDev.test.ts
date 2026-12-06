import { describe, expect, it } from 'vitest';
import { BoxGeometry, Group, Mesh, MeshStandardMaterial } from 'three';
import { tunePhysicalLabMaterials } from './studioLookDev';

describe('studioLookDev material calibration (ADR-050)', () => {
  it('separates metallic and dielectric envMapIntensity idempotently without mutating albedo', () => {
    const root = new Group();
    const metalMat = new MeshStandardMaterial({
      color: 0xd4af37,
      metalness: 0.88,
      roughness: 0.05, // too mirror-like before clamping
    });
    const ceramicMat = new MeshStandardMaterial({
      color: 0xf1f5f9,
      metalness: 0.05,
      roughness: 0.32,
    });

    const m1 = new Mesh(new BoxGeometry(1, 1, 1), metalMat);
    const m2 = new Mesh(new BoxGeometry(1, 1, 1), ceramicMat);
    const m3 = new Mesh(new BoxGeometry(1, 1, 1), metalMat); // shared material
    root.add(m1, m2, m3);

    const first = tunePhysicalLabMaterials(root);
    expect(first).toEqual({ total: 2, metallic: 1, dielectric: 1 });
    expect(metalMat.envMapIntensity).toBeCloseTo(1.28, 5);
    expect(metalMat.roughness).toBeCloseTo(0.14, 5);
    expect(ceramicMat.envMapIntensity).toBeCloseTo(0.78, 5);
    expect(ceramicMat.roughness).toBeCloseTo(0.32, 5);
    expect(metalMat.color.getHex()).toBe(0xd4af37);
    expect(ceramicMat.color.getHex()).toBe(0xf1f5f9);

    // Calling again is idempotent
    const second = tunePhysicalLabMaterials(root);
    expect(second).toEqual(first);
    expect(metalMat.roughness).toBeCloseTo(0.14, 5);

    m1.geometry.dispose();
    m2.geometry.dispose();
    m3.geometry.dispose();
    metalMat.dispose();
    ceramicMat.dispose();
  });
});
