import { describe, expect, it } from 'vitest';
import { createSceneDirectorHost, type SceneDirectorController } from './sceneDirector';
import { buildSceneDirectorProxy } from './useSceneDirector';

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

  it('omits unsupported optional callbacks on proxy so capability probes return false honestly', () => {
    const host = createSceneDirectorHost();
    let stepped = 0;
    const baseController: SceneDirectorController = {
      getState: () => ({ ok: true }),
      applyState: () => {},
      reset: () => {},
      setNormalizedProgress: () => {},
      getReadyStatus: () => ({ ready: true }),
    };

    const minimalProxy = buildSceneDirectorProxy(
      { current: baseController },
      { hasTogglePlay: false, hasStepClock: false, hasSetCameraPose: false },
    );
    host.register('minimal', minimalProxy);
    expect(host.getUrlQuery('minimal')).toBeNull();
    expect(host.togglePlay('minimal')).toBe(false);
    expect(host.stepClock('minimal', 0.5)).toBe(false);
    expect(host.setCameraPose('minimal', [1, 2, 3], [0, 0, 0])).toBe(false);

    const steppingProxy = buildSceneDirectorProxy(
      { current: { ...baseController, getUrlQuery: () => 'mode=path&p=0.5', stepClock: (dt) => { stepped += dt; } } },
      { hasGetUrlQuery: true, hasTogglePlay: false, hasStepClock: true, hasSetCameraPose: false },
    );
    host.register('stepper', steppingProxy);
    expect(host.getUrlQuery('stepper')).toBe('mode=path&p=0.5');
    expect(host.togglePlay('stepper')).toBe(false);
    expect(host.stepClock('stepper', 0.25)).toBe(true);
    expect(stepped).toBeCloseTo(0.25, 9);
  });

  it('bridges fallback camera rigs and exports storyboard video snapshots cleanly', () => {
    const host = createSceneDirectorHost();
    let pose = { pos: [1, 2, 3] as [number, number, number], target: [0, 0, 0] as [number, number, number] };
    const baseController: SceneDirectorController = {
      getState: () => ({ mode: 'path', p: 0.5 }),
      applyState: () => {},
      reset: () => {},
      setNormalizedProgress: () => {},
      getReadyStatus: () => ({ ready: true }),
      getUrlQuery: () => 'mode=path&p=0.5',
    };
    host.register('demo', baseController);

    expect(host.getCameraPose('demo')).toBeNull();
    expect(host.setCameraPose('demo', [4, 5, 6], [0, 1, 0])).toBe(false);

    const unregister = host.registerCameraRig({
      getPose: () => pose,
      setPose: (pos, target) => {
        pose = { pos, target };
      },
    });
    expect(host.getCameraPose('demo')).toEqual({ pos: [1, 2, 3], target: [0, 0, 0] });
    expect(host.setCameraPose('demo', [10, 2, 8], [0, 1, 0])).toBe(true);
    expect(host.getCameraPose('demo')).toEqual({ pos: [10, 2, 8], target: [0, 1, 0] });

    const snap = JSON.parse(host.exportVideoSnapshot('demo')) as {
      schemaVersion: string;
      sceneId: string;
      urlQuery: string;
      camera: { pos: number[]; target: number[] };
    };
    expect(snap.schemaVersion).toBe('1.1');
    expect(snap.sceneId).toBe('demo');
    expect(snap.urlQuery).toBe('mode=path&p=0.5');
    expect(snap.camera).toEqual({ pos: [10, 2, 8], target: [0, 1, 0] });

    unregister();
    expect(host.getCameraPose('demo')).toBeNull();
  });
});
