/**
 * Scene Director protocol — deterministic, UI-independent state & readiness bus.
 *
 * Why this exists (ADR-043):
 *   1. Previously, `tools/storyboard/runtime.mjs` drove scenes by locating
 *      Chinese workbench controls (`getByLabel('教学时间').fill(...)`), coupling
 *      the entire media pipeline to UI labels, React's input value-tracker, and
 *      HTML `<input type="range" step="...">` quantization.
 *   2. `docs/02` requires every scene to support serializable state export /
 *      import (`getState` / `applyState`) so a teaching state can be saved,
 *      shared and restored identically.
 *   3. Readiness signalling (`getReadyStatus`) generalizes Remotion's
 *      `delayRender` handshake across all scenes instead of hardcoding
 *      `if (scene === 'rheostat')` inside the capture tool.
 *
 * The Director calls the *exact same* React state setters as the workbench UI;
 * it is never a second physics implementation.
 */

export type SceneDirectorState = Record<string, unknown>;

export type SceneCameraPose = {
  pos: [number, number, number];
  target: [number, number, number];
};

export type SceneCameraRig = {
  getPose: () => SceneCameraPose | null;
  setPose: (
    pos: [number, number, number],
    target: [number, number, number],
    smooth?: boolean,
  ) => void;
};

export type SceneAnchorResult = {
  point: [number, number];
  rect?: [number, number, number, number];
  visible?: boolean;
};

export type SceneAnchorProvider = (targetId: string) => SceneAnchorResult | null;

export type SceneReadyStatus = {
  ready: boolean;
  error?: string | null;
  detail?: string;
};

export type SceneDirectorController = {
  getState: () => SceneDirectorState;
  applyState: (patch: SceneDirectorState) => void;
  reset: () => void;
  setNormalizedProgress: (progress: number) => void;
  getReadyStatus: () => SceneReadyStatus;
  getUrlQuery?: () => string;
  togglePlay?: () => void;
  stepClock?: (deltaSeconds: number) => void;
  getCameraPose?: () => SceneCameraPose | null;
  setCameraPose?: (
    pos: [number, number, number],
    target: [number, number, number],
    smooth?: boolean,
  ) => void;
};

export type SceneSnapshot = {
  schemaVersion: '1.0';
  sceneId: string;
  state: SceneDirectorState;
};

export type SceneVideoSnapshot = {
  schemaVersion: '1.1';
  sceneId: string;
  urlQuery: string | null;
  state: SceneDirectorState;
  camera: SceneCameraPose | null;
};

export type SceneDirectorHost = {
  version: 1;
  register: (sceneId: string, controller: SceneDirectorController) => void;
  unregister: (sceneId: string, controller?: SceneDirectorController) => void;
  has: (sceneId: string) => boolean;
  listScenes: () => string[];
  getState: (sceneId: string) => SceneDirectorState | null;
  applyState: (sceneId: string, patch: SceneDirectorState) => void;
  reset: (sceneId: string) => void;
  setNormalizedProgress: (sceneId: string, progress: number) => void;
  getReadyStatus: (sceneId: string) => SceneReadyStatus;
  getUrlQuery: (sceneId: string) => string | null;
  togglePlay: (sceneId: string) => boolean;
  stepClock: (sceneId: string, deltaSeconds: number) => boolean;
  getCameraPose: (sceneId: string) => SceneCameraPose | null;
  setCameraPose: (
    sceneId: string,
    pos: [number, number, number],
    target: [number, number, number],
    smooth?: boolean,
  ) => boolean;
  registerCameraRig: (rig: SceneCameraRig) => () => void;
  registerAnchorProvider: (provider: SceneAnchorProvider) => () => void;
  getAnchor: (sceneId: string, targetId: string) => SceneAnchorResult | null;
  exportSnapshot: (sceneId: string) => string;
  exportVideoSnapshot: (sceneId: string) => string;
  importSnapshot: (sceneId: string, rawJson: string) => SceneDirectorState;
};

declare global {
  interface Window {
    __physicsvizlab_director?: SceneDirectorHost;
  }
}

export function createSceneDirectorHost(): SceneDirectorHost {
  const controllers = new Map<string, SceneDirectorController>();
  const cameraRigs: SceneCameraRig[] = [];
  const anchorProviders: SceneAnchorProvider[] = [];

  const getActiveCameraRig = (): SceneCameraRig | null =>
    cameraRigs.length > 0 ? cameraRigs[cameraRigs.length - 1] ?? null : null;

  const requireController = (sceneId: string): SceneDirectorController => {
    const controller = controllers.get(sceneId);
    if (!controller) {
      throw new Error(`SceneDirector: scene "${sceneId}" is not registered`);
    }
    return controller;
  };

  return {
    version: 1,
    register(sceneId, controller) {
      controllers.set(sceneId, controller);
    },
    unregister(sceneId, controller) {
      if (!controller || controllers.get(sceneId) === controller) {
        controllers.delete(sceneId);
      }
    },
    has(sceneId) {
      return controllers.has(sceneId);
    },
    listScenes() {
      return [...controllers.keys()];
    },
    getState(sceneId) {
      const controller = controllers.get(sceneId);
      return controller ? controller.getState() : null;
    },
    applyState(sceneId, patch) {
      if (!patch || typeof patch !== 'object' || Array.isArray(patch)) {
        throw new Error(`SceneDirector: patch for "${sceneId}" must be a plain object`);
      }
      requireController(sceneId).applyState(patch);
    },
    reset(sceneId) {
      requireController(sceneId).reset();
    },
    setNormalizedProgress(sceneId, progress) {
      if (!Number.isFinite(progress)) {
        throw new Error(`SceneDirector: progress for "${sceneId}" must be finite`);
      }
      const clamped = Math.min(1, Math.max(0, progress));
      requireController(sceneId).setNormalizedProgress(clamped);
    },
    getReadyStatus(sceneId) {
      const controller = controllers.get(sceneId);
      if (!controller) return { ready: false, detail: 'unregistered' };
      return controller.getReadyStatus();
    },
    getUrlQuery(sceneId) {
      const controller = controllers.get(sceneId);
      return controller?.getUrlQuery ? controller.getUrlQuery() : null;
    },
    togglePlay(sceneId) {
      const controller = controllers.get(sceneId);
      if (!controller?.togglePlay) return false;
      controller.togglePlay();
      return true;
    },
    stepClock(sceneId, deltaSeconds) {
      const controller = controllers.get(sceneId);
      if (!controller?.stepClock) return false;
      controller.stepClock(deltaSeconds);
      return true;
    },
    getCameraPose(sceneId) {
      const controller = controllers.get(sceneId);
      if (controller?.getCameraPose) {
        return controller.getCameraPose();
      }
      if (!controller) return null;
      return getActiveCameraRig()?.getPose() ?? null;
    },
    setCameraPose(sceneId, pos, target, smooth = false) {
      const controller = controllers.get(sceneId);
      if (controller?.setCameraPose) {
        controller.setCameraPose(pos, target, smooth);
        return true;
      }
      if (!controller) return false;
      const fallbackRig = getActiveCameraRig();
      if (!fallbackRig) return false;
      fallbackRig.setPose(pos, target, smooth);
      return true;
    },
    registerCameraRig(rig) {
      cameraRigs.push(rig);
      return () => {
        const idx = cameraRigs.lastIndexOf(rig);
        if (idx !== -1) cameraRigs.splice(idx, 1);
      };
    },
    registerAnchorProvider(provider) {
      anchorProviders.push(provider);
      return () => {
        const idx = anchorProviders.lastIndexOf(provider);
        if (idx !== -1) anchorProviders.splice(idx, 1);
      };
    },
    getAnchor(_sceneId, targetId) {
      if (!targetId) return null;
      for (let i = anchorProviders.length - 1; i >= 0; i -= 1) {
        try {
          const hit = anchorProviders[i]?.(targetId);
          if (hit) return hit;
        } catch {
          // Ignore inactive provider errors and fall through
        }
      }
      if (typeof document !== 'undefined' && typeof window !== 'undefined') {
        const vw = Math.max(1, window.innerWidth);
        const vh = Math.max(1, window.innerHeight);
        const safeId = targetId.replace(/"/g, '\\"');
        const el = document.querySelector(`[data-video-anchor="${safeId}"]`) as HTMLElement | null;
        if (el) {
          const r = el.getBoundingClientRect();
          if (r.width > 1 && r.height > 1) {
            const x1 = r.left / vw;
            const y1 = r.top / vh;
            const x2 = r.right / vw;
            const y2 = r.bottom / vh;
            return {
              point: [(x1 + x2) * 0.5, (y1 + y2) * 0.5],
              rect: [x1, y1, x2, y2],
              visible: true,
            };
          }
        }
      }
      return null;
    },
    exportSnapshot(sceneId) {
      const snapshot: SceneSnapshot = {
        schemaVersion: '1.0',
        sceneId,
        state: requireController(sceneId).getState(),
      };
      return JSON.stringify(snapshot, null, 2);
    },
    exportVideoSnapshot(sceneId) {
      const controller = requireController(sceneId);
      const camera = controller.getCameraPose
        ? controller.getCameraPose()
        : (getActiveCameraRig()?.getPose() ?? null);
      const snapshot: SceneVideoSnapshot = {
        schemaVersion: '1.1',
        sceneId,
        urlQuery: controller.getUrlQuery ? controller.getUrlQuery() : null,
        state: controller.getState(),
        camera,
      };
      return JSON.stringify(snapshot, null, 2);
    },
    importSnapshot(sceneId, rawJson) {
      let parsed: unknown;
      try {
        parsed = JSON.parse(rawJson);
      } catch (error) {
        throw new Error(
          `Invalid snapshot JSON: ${error instanceof Error ? error.message : String(error)}`,
          { cause: error },
        );
      }
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new Error('Snapshot must be a JSON object');
      }
      const record = parsed as Record<string, unknown>;
      if (record.schemaVersion !== '1.0') {
        throw new Error(`Unsupported snapshot schemaVersion: ${String(record.schemaVersion)}`);
      }
      if (record.sceneId !== sceneId) {
        throw new Error(`Snapshot belongs to scene "${String(record.sceneId)}", expected "${sceneId}"`);
      }
      if (!record.state || typeof record.state !== 'object' || Array.isArray(record.state)) {
        throw new Error('Snapshot state must be a plain object');
      }
      const state = record.state as SceneDirectorState;
      requireController(sceneId).applyState(state);
      return state;
    },
  };
}

let singletonHost: SceneDirectorHost | null = null;

export function getSceneDirector(): SceneDirectorHost {
  if (typeof window !== 'undefined') {
    if (!window.__physicsvizlab_director) {
      window.__physicsvizlab_director = createSceneDirectorHost();
    }
    return window.__physicsvizlab_director;
  }
  if (!singletonHost) {
    singletonHost = createSceneDirectorHost();
  }
  return singletonHost;
}
