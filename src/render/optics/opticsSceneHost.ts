import {
  AmbientLight,
  CanvasTexture,
  DataTexture,
  DirectionalLight,
  Object3D,
  PCFShadowMap,
  PerspectiveCamera,
  Scene,
  type Material,
  type Texture,
  type WebGLRenderer,
} from 'three';
import type { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { getEffectiveCanvasScale } from '../../runtime/viewportScale';
import { prefersReducedMotion } from '../../runtime/reducedMotion';
import { createSafeFrameLoop, type SafeFrameLoop } from '../frameScheduler';
import {
  QUALITY_PROFILES,
  bindPageVisibilityPause,
  computeCappedPixelRatio,
  createQualityGovernor,
  type QualityMode,
  type QualityTier,
} from '../qualityGovernor';
import {
  configureStudioKeyShadow,
  createStudioBackdropTexture,
  createTeachingStudioEnv,
  upgradeStudioEnvironment,
  type StudioEnvHandle,
} from '../studioLookDev';
import {
  TEXTURE_SLOTS,
  bindWebGLContextRecovery,
  createStudioOrbitControls,
  createStudioRenderer,
} from '../ThreeSceneHost';
import { createCameraMotionRig, type CameraMotionRig, type Vec3Tuple } from './opticsMotionController';

export interface OpticsHostCameraInit {
  pos: Vec3Tuple;
  target: Vec3Tuple;
  fov?: number;
  near?: number;
  far?: number;
  minDistance?: number;
  maxDistance?: number;
  panBounds?: { xMin: number; xMax: number; yMin: number; yMax: number };
}

export interface OpticsSceneHostOptions {
  container: HTMLElement;
  qualityMode: QualityMode;
  autoStartTier?: QualityTier;
  stencil?: boolean;
  cornerImprint?: boolean;
  camera: OpticsHostCameraInit;
  extraEnvScenes?: Scene[];
  getAspect?: (w: number, h: number) => number;
  shouldEnableShadows?: (tier: QualityTier) => boolean;
  onTierChange?: (tier: QualityTier, host: OpticsSceneHost) => void;
  onActiveTierChange?: (tier: QualityTier) => void;
  onRenderStatusChange?: (status: { ready: boolean; error?: string }) => void;
  onContextLost?: () => void;
  onContextRestored?: (host: OpticsSceneHost) => void;
  onControlsChange?: (host: OpticsSceneHost) => void;
  onFrame: (nowMs: number, dtSec: number, host: OpticsSceneHost) => boolean;
}

export interface OpticsSceneHost {
  readonly renderer: WebGLRenderer;
  readonly canvas: HTMLCanvasElement;
  readonly scene: Scene;
  readonly underlayScene: Scene;
  readonly backdropTexture: Texture;
  readonly camera: PerspectiveCamera;
  readonly controls: OrbitControls;
  readonly keyLight: DirectionalLight;
  readonly cameraMotion: CameraMotionRig;
  readonly loop: SafeFrameLoop;
  getTier(): QualityTier;
  setQualityMode(mode: QualityMode): void;
  requestFrame(): void;
  flyTo(pos: Vec3Tuple, target: Vec3Tuple, fov?: number, immediate?: boolean): void;
  markShadowsDirty(): void;
  isViewDirty(): boolean;
  updateSize(): void;
  dispose(): void;
}

function refreshProceduralTextures(roots: Scene[]): void {
  const refreshed = new Set<Texture>();
  const touchTex = (tex: unknown) => {
    if ((tex instanceof CanvasTexture || tex instanceof DataTexture) && !refreshed.has(tex)) {
      tex.needsUpdate = true;
      refreshed.add(tex);
    }
  };
  const touchMat = (mat: Material | null | undefined) => {
    if (!mat) return;
    const rec = mat as unknown as Record<string, unknown>;
    for (const slot of TEXTURE_SLOTS) {
      touchTex(rec[slot]);
    }
    const uniforms = (mat as { uniforms?: Record<string, { value?: unknown }> }).uniforms;
    if (uniforms) {
      for (const u of Object.values(uniforms)) {
        touchTex(u?.value);
      }
    }
  };
  for (const root of roots) {
    touchTex(root.background);
    root.traverse((obj: Object3D) => {
      const mat = (obj as { material?: Material | Material[] }).material;
      if (Array.isArray(mat)) mat.forEach(touchMat);
      else touchMat(mat);
    });
  }
}

export function createOpticsSceneHost(options: OpticsSceneHostOptions): OpticsSceneHost | null {
  const { container } = options;

  let renderer: WebGLRenderer;
  try {
    renderer = createStudioRenderer({
      toneMappingExposure: 1.0,
      shadowMapEnabled: false,
      stencil: options.stencil ?? false,
    });
  } catch (err) {
    options.onRenderStatusChange?.({
      ready: false,
      error: err instanceof Error ? err.message : 'WebGL2 unavailable',
    });
    return null;
  }

  if (!renderer.capabilities.isWebGL2) {
    renderer.dispose();
    options.onRenderStatusChange?.({
      ready: false,
      error: '当前浏览器不支持 WebGL2，请切换 Chrome/Edge 硬件加速内核。',
    });
    return null;
  }

  renderer.localClippingEnabled = true;
  renderer.shadowMap.type = PCFShadowMap;
  renderer.shadowMap.autoUpdate = false;
  renderer.shadowMap.needsUpdate = true;

  const STUDIO_CYCLORAMA_CSS =
    'radial-gradient(ellipse 104% 96% at 50% 48%, rgba(210, 218, 232, 0.09) 0%, rgba(148, 160, 178, 0.035) 45%, rgba(6, 8, 12, 0) 100%), linear-gradient(180deg, #080a0e 0%, #0f1218 54%, #12161e 70%, #090b10 100%)';
  const prevContainerBg = container.style.background;
  if (!prevContainerBg) {
    container.style.background = STUDIO_CYCLORAMA_CSS;
  }

  const canvas = renderer.domElement;
  canvas.style.width = '100%';
  canvas.style.height = '100%';
  canvas.style.display = 'block';
  canvas.style.touchAction = 'none';
  // Keep canvas transparent until its first real WebGL frame finishes so tab
  // switches between modes never flash an unpainted #000000 framebuffer.
  canvas.style.opacity = '0';
  canvas.style.transition = prefersReducedMotion() ? 'none' : 'opacity 140ms ease-out';
  container.appendChild(canvas);

  const scene = new Scene();
  scene.background = null;
  const backdropHandle = createStudioBackdropTexture({
    cornerImprint: options.cornerImprint ?? true,
  });
  const underlayScene = new Scene();
  underlayScene.background = backdropHandle.texture;

  const camInit = options.camera;
  const camera = new PerspectiveCamera(
    camInit.fov ?? 35,
    16 / 9,
    camInit.near ?? 0.5,
    camInit.far ?? 450,
  );
  camera.position.set(...camInit.pos);

  const controls = createStudioOrbitControls(camera, canvas, {
    target: [...camInit.target],
    minDistance: camInit.minDistance ?? 6,
    maxDistance: camInit.maxDistance ?? 145,
    enablePan: true,
  });
  controls.screenSpacePanning = true;
  controls.panSpeed = 0.85;

  const panBounds = camInit.panBounds ?? { xMin: -54, xMax: 54, yMin: -20, yMax: 24 };
  let baseEnvIntensity = 0.85;
  let envHandle: StudioEnvHandle = createTeachingStudioEnv(renderer);
  const allEnvScenes = [scene, ...(options.extraEnvScenes ?? [])];
  let currentTier: QualityTier =
    options.qualityMode === 'auto' ? (options.autoStartTier ?? 'balanced') : options.qualityMode;

  const applyEnv = () => {
    const intensity = baseEnvIntensity * QUALITY_PROFILES[currentTier].envIntensityScale;
    for (const s of allEnvScenes) {
      s.environment = envHandle.texture;
      s.environmentIntensity = intensity;
    }
  };
  applyEnv();

  const ambient = new AmbientLight(0xdce6f5, 0.07);
  const keyLight = new DirectionalLight(0xfff5e8, 1.88);
  keyLight.position.set(22, 48, 34);
  configureStudioKeyShadow(keyLight, {
    halfExtent: 58,
    near: 4,
    far: 145,
    bias: -0.0005,
    normalBias: 0.04,
    radius: 2.4,
    mapSize: 2048,
  });
  const fillLight = new DirectionalLight(0xc8dffb, 0.36);
  fillLight.position.set(-36, 22, 26);
  const rimLight = new DirectionalLight(0xffe6cc, 1.14);
  rimLight.position.set(8, 31, -34);
  scene.add(ambient, keyLight, fillLight, rimLight);

  const cameraMotion = createCameraMotionRig(camInit.pos, camInit.target, camInit.fov ?? 35);
  controls.addEventListener('start', () => cameraMotion.cancel());

  let disposed = false;
  let contextLost = false;
  let firstFramePainted = false;
  let lastFrameTs = 0;
  let viewDirty = true;

  let lastSizeW = -1;
  let lastSizeH = -1;
  let lastSizeDpr = -1;
  let lastSizeAspect = -1;

  const updateSize = () => {
    const w = container.clientWidth;
    const h = container.clientHeight;
    if (w <= 0 || h <= 0) return;
    const dpr = computeCappedPixelRatio(
      h,
      (window.devicePixelRatio || 1) * getEffectiveCanvasScale(container),
      currentTier,
    );
    const aspect = options.getAspect ? options.getAspect(w, h) : w / h;
    if (
      w === lastSizeW &&
      h === lastSizeH &&
      Math.abs(dpr - lastSizeDpr) < 1e-4 &&
      Math.abs(aspect - lastSizeAspect) < 1e-4
    ) {
      return;
    }
    lastSizeW = w;
    lastSizeH = h;
    lastSizeDpr = dpr;
    lastSizeAspect = aspect;
    viewDirty = true;
    renderer.setPixelRatio(dpr);
    renderer.setSize(w, h, false);
    camera.aspect = aspect;
    camera.updateProjectionMatrix();
  };

  const applyTierVisuals = (tier: QualityTier) => {
    const enableShadows = options.shouldEnableShadows
      ? options.shouldEnableShadows(tier)
      : QUALITY_PROFILES[tier].onDemandShadows;
    renderer.shadowMap.enabled = enableShadows;
    keyLight.castShadow = enableShadows;
    if (enableShadows) renderer.shadowMap.needsUpdate = true;
    renderer.transmissionResolutionScale = tier === 'high' ? 0.75 : tier === 'balanced' ? 0.5 : 0.35;
  };

  let hostRefObj: OpticsSceneHost | null = null;

  const loop = createSafeFrameLoop((nowMs) => {
    if (disposed || contextLost) {
      lastFrameTs = 0;
      return false;
    }
    const prevTs = lastFrameTs;
    const dtSec = prevTs > 0 ? Math.min(0.05, Math.max(1 / 240, (nowMs - prevTs) / 1000)) : 1 / 60;
    if (prevTs > 0) {
      governor.recordFrameDuration(nowMs - prevTs);
    }
    lastFrameTs = nowMs;

    const wasCamActive = cameraMotion.isActive();
    const camStep = cameraMotion.step(dtSec);
    if (wasCamActive) {
      camera.position.set(...camStep.pos);
      controls.target.set(...camStep.target);
      if (Math.abs(camera.fov - camStep.fov) > 1e-3) {
        camera.fov = camStep.fov;
        camera.updateProjectionMatrix();
      }
    }
    const camMoving = camStep.active;
    const controlsMoving = controls.update();
    // Clamp pan target inside classroom-safe bounds
    const clampedX = Math.max(panBounds.xMin, Math.min(panBounds.xMax, controls.target.x));
    const clampedY = Math.max(panBounds.yMin, Math.min(panBounds.yMax, controls.target.y));
    if (clampedX !== controls.target.x || clampedY !== controls.target.y) {
      const dx = clampedX - controls.target.x;
      const dy = clampedY - controls.target.y;
      controls.target.x = clampedX;
      controls.target.y = clampedY;
      camera.position.x += dx;
      camera.position.y += dy;
    }

    if (camMoving || controlsMoving) {
      viewDirty = true;
    }

    const frameBefore = renderer.info.render.frame;
    const wantMore = hostRefObj ? options.onFrame(nowMs, dtSec, hostRefObj) : false;
    if (!firstFramePainted && renderer.info.render.frame > frameBefore) {
      firstFramePainted = true;
      canvas.style.opacity = '1';
    }
    viewDirty = false;
    const keepGoing = camMoving || controlsMoving || wantMore;
    if (!keepGoing) {
      lastFrameTs = 0;
    }
    return keepGoing;
  });

  const governor = createQualityGovernor({
    initialMode: options.qualityMode,
    autoStartTier: options.autoStartTier ?? 'balanced',
    onTierChange: (tier) => {
      currentTier = tier;
      applyEnv();
      applyTierVisuals(tier);
      updateSize();
      options.onTierChange?.(tier, host);
      options.onActiveTierChange?.(tier);
      loop.requestFrame();
    },
  });

  const host: OpticsSceneHost = {
    renderer,
    canvas,
    scene,
    underlayScene,
    backdropTexture: backdropHandle.texture,
    camera,
    controls,
    keyLight,
    cameraMotion,
    loop,
    getTier: () => currentTier,
    setQualityMode: (mode) => governor.setMode(mode),
    requestFrame: () => loop.requestFrame(),
    flyTo: (pos, target, fov = camera.fov, immediate = false) => {
      cameraMotion.setGoal(
        [camera.position.x, camera.position.y, camera.position.z],
        [controls.target.x, controls.target.y, controls.target.z],
        camera.fov,
        pos,
        target,
        fov,
        immediate,
      );
      if (immediate) {
        viewDirty = true;
        camera.position.set(...pos);
        controls.target.set(...target);
        if (Math.abs(camera.fov - fov) > 1e-3) {
          camera.fov = fov;
          camera.updateProjectionMatrix();
        }
        controls.update();
      }
      loop.requestFrame();
    },
    markShadowsDirty: () => {
      renderer.shadowMap.needsUpdate = true;
    },
    isViewDirty: () => viewDirty,
    updateSize,
    dispose: () => {
      if (disposed) return;
      disposed = true;
      loop.dispose();
      ro.disconnect();
      window.removeEventListener('resize', onWinResize);
      window.visualViewport?.removeEventListener('resize', onWinResize);
      if (resizeRafId !== null) {
        cancelAnimationFrame(resizeRafId);
        resizeRafId = null;
      }
      unbindPageVisibility();
      unbindContextRecovery();
      controls.removeEventListener('change', onControlsChange);
      controls.dispose();
      envHandle.dispose();
      backdropHandle.dispose();
      keyLight.shadow.dispose();
      renderer.dispose();
      if (canvas.parentElement === container) {
        container.removeChild(canvas);
      }
      if (!prevContainerBg) {
        container.style.background = '';
      }
    },
  };
  hostRefObj = host;

  currentTier = governor.getTier();
  applyEnv();
  applyTierVisuals(currentTier);
  updateSize();
  options.onTierChange?.(currentTier, host);
  options.onActiveTierChange?.(currentTier);

  const onControlsChange = () => {
    viewDirty = true;
    loop.requestFrame();
    options.onControlsChange?.(host);
  };
  controls.addEventListener('change', onControlsChange);

  let resizeRafId: number | null = null;
  const scheduleResizeUpdate = () => {
    if (disposed || resizeRafId !== null) return;
    resizeRafId = requestAnimationFrame(() => {
      resizeRafId = null;
      if (disposed) return;
      updateSize();
      loop.requestFrame();
    });
  };
  const ro = new ResizeObserver(() => {
    scheduleResizeUpdate();
  });
  ro.observe(container);
  const onWinResize = () => {
    scheduleResizeUpdate();
  };
  window.addEventListener('resize', onWinResize);
  window.visualViewport?.addEventListener('resize', onWinResize);
  const unbindPageVisibility = bindPageVisibilityPause(
    () => {
      lastFrameTs = 0;
    },
    () => {
      if (disposed || contextLost) return;
      lastFrameTs = 0;
      loop.requestFrame();
    },
  );

  let envEpoch = 0;
  const upgradeEnvAsync = () => {
    const epoch = ++envEpoch;
    const startEnv = envHandle;
    void upgradeStudioEnvironment(
      renderer,
      scene,
      startEnv,
      () => disposed || contextLost || epoch !== envEpoch,
      { disposePrevious: false },
    ).then((res) => {
      if (disposed || contextLost || epoch !== envEpoch) {
        if (res.handle !== startEnv && res.handle !== envHandle) {
          res.handle.dispose();
        }
        return;
      }
      if (res.handle !== envHandle) {
        const prev = envHandle;
        envHandle = res.handle;
        prev.dispose();
      }
      baseEnvIntensity = res.source === 'hdri-studio-512' ? 0.58 : 0.85;
      applyEnv();
      loop.requestFrame();
    });
  };
  upgradeEnvAsync();

  const unbindContextRecovery = bindWebGLContextRecovery(canvas, {
    onLost: () => {
      contextLost = true;
      firstFramePainted = false;
      canvas.style.opacity = '0';
      lastFrameTs = 0;
      options.onContextLost?.();
      options.onRenderStatusChange?.({
        ready: false,
        error: '3D 渲染上下文已暂停，正在尝试恢复…',
      });
    },
    onRestored: () => {
      if (disposed) return;
      contextLost = false;
      envHandle.dispose();
      baseEnvIntensity = 0.85;
      envHandle = createTeachingStudioEnv(renderer);
      applyEnv();
      upgradeEnvAsync();
      refreshProceduralTextures([underlayScene, ...allEnvScenes]);
      renderer.shadowMap.needsUpdate = true;
      lastSizeW = -1;
      viewDirty = true;
      updateSize();
      options.onContextRestored?.(host);
      options.onRenderStatusChange?.({ ready: true });
      loop.requestFrame();
    },
  });

  options.onRenderStatusChange?.({ ready: true });
  return host;
}
