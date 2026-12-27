import { gzipSync } from 'node:zlib';
import { BoxGeometry, Group, InstancedMesh, MeshBasicMaterial, PerspectiveCamera, Plane, Vector3 } from 'three';
import { describe, expect, it, vi } from 'vitest';
import {
  bindWebGLContextRecovery,
  computeAdaptiveDragPlane,
  createStudioOrbitControls,
  decodeGzipBase64ToArrayBuffer,
  disposeObject,
} from './ThreeSceneHost';

describe('ThreeSceneHost helpers', () => {
  it('round-trips gzip+base64 binary payloads via native DecompressionStream and pure-JS fflate fallback', async () => {
    const sample = new Uint8Array([0x67, 0x6c, 0x54, 0x46, 0x02, 0x00, 0x00, 0x00, ...Array.from({ length: 256 }, (_, i) => i)]);
    const gzB64 = gzipSync(sample, { level: 9 }).toString('base64');
    const decoded = new Uint8Array(await decodeGzipBase64ToArrayBuffer(`\n  ${gzB64}\n`));
    expect(Array.from(decoded)).toEqual(Array.from(sample));

    // Simulate legacy classroom browser without DecompressionStream
    const origDecompressionStream = globalThis.DecompressionStream;
    try {
      (globalThis as unknown as { DecompressionStream?: typeof DecompressionStream }).DecompressionStream = undefined;
      const fallbackDecoded = new Uint8Array(await decodeGzipBase64ToArrayBuffer(gzB64));
      expect(Array.from(fallbackDecoded)).toEqual(Array.from(sample));
    } finally {
      (globalThis as unknown as { DecompressionStream?: typeof DecompressionStream }).DecompressionStream = origDecompressionStream;
    }
  });

  it('tracks webglcontextlost / webglcontextrestored lifecycle cleanly', () => {
    const listeners = new Map<string, (ev: Event) => void>();
    const fakeCanvas = {
      dataset: {} as Record<string, string | undefined>,
      addEventListener: (type: string, fn: (ev: Event) => void) => listeners.set(type, fn),
      removeEventListener: (type: string) => listeners.delete(type),
    } as unknown as HTMLCanvasElement;

    const onLost = vi.fn();
    const onRestored = vi.fn();
    const unbind = bindWebGLContextRecovery(fakeCanvas, { onLost, onRestored });

    const preventDefault = vi.fn();
    listeners.get('webglcontextlost')?.({ preventDefault } as unknown as Event);
    expect(preventDefault).toHaveBeenCalledTimes(1);
    expect(fakeCanvas.dataset.contextLost).toBe('1');
    expect(onLost).toHaveBeenCalledTimes(1);

    listeners.get('webglcontextrestored')?.({} as Event);
    expect(fakeCanvas.dataset.contextLost).toBeUndefined();
    expect(onRestored).toHaveBeenCalledTimes(1);

    unbind();
    expect(listeners.size).toBe(0);
  });

  it('applies safe turntable defaults in createStudioOrbitControls (no pan, polar dead-zone)', () => {
    const fakeDom = {
      style: { touchAction: '' },
      clientWidth: 1280,
      clientHeight: 720,
      ownerDocument: { addEventListener: vi.fn(), removeEventListener: vi.fn() },
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      setPointerCapture: vi.fn(),
      releasePointerCapture: vi.fn(),
      getRootNode: () => ({ addEventListener: vi.fn(), removeEventListener: vi.fn() }),
    } as unknown as HTMLElement;
    const camera = new PerspectiveCamera(38, 16 / 9, 0.1, 100);
    camera.position.set(0, 2, 6);

    const controls = createStudioOrbitControls(camera, fakeDom);
    expect(controls.enableDamping).toBe(true);
    expect(controls.enablePan).toBe(false);
    expect(controls.rotateSpeed).toBeCloseTo(0.8, 5);
    expect(controls.minPolarAngle).toBeCloseTo(0.04, 5);
    expect(controls.maxPolarAngle).toBeCloseTo(Math.PI - 0.04, 5);
    controls.dispose();
  });

  it('computes non-degenerate adaptive drag planes for front, side, and top-down views', () => {
    const camera = new PerspectiveCamera(35, 16 / 9, 0.1, 100);
    const anchor = new Vector3(2, 1, 0);
    const plane = new Plane();

    // Front view -> XY plane at z=0 when anchorZZeroForFrontView=true
    camera.position.set(0, 0, 20);
    camera.lookAt(0, 0, 0);
    computeAdaptiveDragPlane(camera, anchor, plane, { anchorZZeroForFrontView: true });
    expect(Math.abs(plane.normal.z)).toBeCloseTo(1, 4);
    expect(plane.constant).toBeCloseTo(0, 4);

    // Side end-on view -> vertical plane facing camera horizontally (non-parallel to X-axis ray)
    camera.position.set(25, 1, 0);
    camera.lookAt(0, 1, 0);
    computeAdaptiveDragPlane(camera, anchor, plane, { anchorZZeroForFrontView: true });
    expect(Math.abs(plane.normal.x)).toBeGreaterThan(0.9);
    expect(plane.distanceToPoint(anchor)).toBeCloseTo(0, 4);

    // Top-down view -> horizontal plane (normal +Y)
    camera.position.set(0, 30, 0.1);
    camera.lookAt(0, 0, 0);
    computeAdaptiveDragPlane(camera, anchor, plane, { anchorZZeroForFrontView: true });
    expect(plane.normal.y).toBeCloseTo(1, 4);
    expect(plane.distanceToPoint(anchor)).toBeCloseTo(0, 4);
  });

  it('disposes InstancedMesh instance buffers alongside geometry and material in disposeObject', () => {
    const group = new Group();
    const geo = new BoxGeometry(1, 1, 1);
    const mat = new MeshBasicMaterial();
    const inst = new InstancedMesh(geo, mat, 4);

    const instDisposeSpy = vi.spyOn(inst, 'dispose');
    const geoDisposeSpy = vi.spyOn(geo, 'dispose');
    const matDisposeSpy = vi.spyOn(mat, 'dispose');

    group.add(inst);
    disposeObject(group);

    expect(instDisposeSpy).toHaveBeenCalledTimes(1);
    expect(geoDisposeSpy).toHaveBeenCalledTimes(1);
    expect(matDisposeSpy).toHaveBeenCalledTimes(1);
  });
});
