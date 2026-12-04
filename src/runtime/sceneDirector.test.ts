import { describe, expect, it } from 'vitest';
import { createSceneDirectorHost } from './sceneDirector';

describe('SceneDirectorHost', () => {
  it('registers scenes, applies state patches, and round-trips JSON snapshots', () => {
    const host = createSceneDirectorHost();
    let state = { connection: 'A+C', sliderP: 0.5, pathProgress: 0 };

    host.register('rheostat', {
      getState: () => ({ ...state }),
      applyState: (patch) => {
        state = { ...state, ...(patch as Partial<typeof state>) };
      },
      reset: () => {
        state = { connection: 'A+C', sliderP: 0.5, pathProgress: 0 };
      },
      setNormalizedProgress: (progress) => {
        state = { ...state, pathProgress: progress };
      },
      getReadyStatus: () => ({ ready: true, detail: 'drawn' }),
    });

    expect(host.has('rheostat')).toBe(true);
    expect(host.getReadyStatus('rheostat')).toEqual({ ready: true, detail: 'drawn' });

    host.applyState('rheostat', { connection: 'B+C', sliderP: 0.8 });
    host.setNormalizedProgress('rheostat', 0.42);
    expect(host.getState('rheostat')).toEqual({ connection: 'B+C', sliderP: 0.8, pathProgress: 0.42 });

    const snapshot = host.exportSnapshot('rheostat');
    host.reset('rheostat');
    expect(host.getState('rheostat')).toEqual({ connection: 'A+C', sliderP: 0.5, pathProgress: 0 });

    host.importSnapshot('rheostat', snapshot);
    expect(host.getState('rheostat')).toEqual({ connection: 'B+C', sliderP: 0.8, pathProgress: 0.42 });
  });

  it('rejects snapshots targeting a different scene or invalid schema version', () => {
    const host = createSceneDirectorHost();
    host.register('joule', {
      getState: () => ({ t: 0 }),
      applyState: () => {},
      reset: () => {},
      setNormalizedProgress: () => {},
      getReadyStatus: () => ({ ready: true }),
    });

    expect(() => host.importSnapshot('joule', JSON.stringify({
      schemaVersion: '1.0',
      sceneId: 'rheostat',
      state: { sliderP: 0.5 },
    }))).toThrow(/belongs to scene "rheostat"/);

    expect(() => host.importSnapshot('joule', JSON.stringify({
      schemaVersion: '2.0',
      sceneId: 'joule',
      state: { t: 1 },
    }))).toThrow(/Unsupported snapshot schemaVersion/);
  });

  it('clamps normalized progress and reports unregistered scenes as not ready', () => {
    const host = createSceneDirectorHost();
    let lastProgress = -1;
    host.register('dc-motor', {
      getState: () => ({ timeSeconds: lastProgress * 12 }),
      applyState: () => {},
      reset: () => {},
      setNormalizedProgress: (p) => { lastProgress = p; },
      getReadyStatus: () => ({ ready: true }),
    });

    host.setNormalizedProgress('dc-motor', 1.5);
    expect(lastProgress).toBe(1);
    host.setNormalizedProgress('dc-motor', -0.2);
    expect(lastProgress).toBe(0);

    host.unregister('dc-motor');
    expect(host.getReadyStatus('dc-motor')).toEqual({ ready: false, detail: 'unregistered' });
  });
});
