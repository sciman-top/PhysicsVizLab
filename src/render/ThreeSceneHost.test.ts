import { gzipSync } from 'node:zlib';
import { describe, expect, it, vi } from 'vitest';
import { bindWebGLContextRecovery, decodeGzipBase64ToArrayBuffer } from './ThreeSceneHost';

describe('ThreeSceneHost helpers', () => {
  it('round-trips gzip+base64 binary payloads via native DecompressionStream', async () => {
    const sample = new Uint8Array([0x67, 0x6c, 0x54, 0x46, 0x02, 0x00, 0x00, 0x00, ...Array.from({ length: 256 }, (_, i) => i)]);
    const gzB64 = gzipSync(sample, { level: 9 }).toString('base64');
    const decoded = new Uint8Array(await decodeGzipBase64ToArrayBuffer(`\n  ${gzB64}\n`));
    expect(Array.from(decoded)).toEqual(Array.from(sample));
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
});
