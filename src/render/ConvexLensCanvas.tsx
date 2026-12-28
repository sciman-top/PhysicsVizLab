import { useEffect, useRef } from 'react';
import {
  AmbientLight,
  DirectionalLight,
  LinearFilter,
  Mesh,
  MeshBasicMaterial,
  Object3D,
  OrthographicCamera,
  PCFShadowMap,
  PerspectiveCamera,
  Plane,
  PlaneGeometry,
  RGBAFormat,
  Scene,
  UnsignedByteType,
  Vector2,
  Vector3,
  WebGLRenderTarget,
  type Raycaster,
} from 'three';
import { EYE_N_VITREOUS } from '../domain/optics/humanEyeEngine';
import {
  BENCH_MAX_X_CM,
  BENCH_MIN_X_CM,
  CANDLE_FLAME_HEIGHT_CM,
  DEFAULT_LENS_RADIUS_CM,
  MAX_OBJECT_DISTANCE_CM,
  MAX_SCREEN_DISTANCE_CM,
  MIN_OBJECT_DISTANCE_CM,
  MIN_SCREEN_DISTANCE_CM,
  ONE_OCCLUDER_SPEC,
  SPATIAL_IMAGE_MAX_DIST_CM,
  SPHERE_RADIUS_CM,
  type RayDisplayLevel,
  type ScreenMaterialKind,
  type SourceKind,
} from '../domain/optics/presets';
import { computeLensPlaneOpenFraction } from '../domain/optics/apertureIntegration';
import { clipPrincipalRaysAtOccluder } from '../domain/optics/principalRayOcclusion';
import { createStickySnapper } from '../domain/optics/stickySnap';
import {
  computePointSourceFanRays3D,
  computeThreePrincipalRays3D,
  evaluateCandleBurnDown,
  getModeBMinObjectDistanceCm,
  getSphereSnapTargets,
  solveThinLensParaxial,
} from '../domain/optics/thinLens3d';
import { getEffectiveCanvasScale } from '../runtime/viewportScale';
import { prefersReducedMotion } from '../runtime/reducedMotion';
import { createSafeFrameLoop } from './frameScheduler';
import {
  BENCH_RAIL_TOP_Y,
  buildOpticalBenchRig,
  type OpticalBenchRig,
} from './optics/opticalBenchBuilder';
import {
  createCameraMotionRig,
  createCandleInertialTilt,
  createOpticalParamDampener,
  createRailMotionSmoother,
  type RailMotionSnapshot,
} from './optics/opticsMotionController';
import { computeCandleFlameSwayCm } from './optics/opticsVisualPolish';
import {
  createModeB3DRig,
  type ModeBObjectKind,
  type NezhaPoseId,
} from './optics/modeB3dImage';
import { createHumanEye3DRig } from './optics/humanEyeRig';
import { createEyeViewingLens3DRig } from './optics/eyeViewingLensRig';
import {
  createLoupePass,
  createRetinaWindowPass,
  createVirtualPortalPass,
  LAYER_VIRTUAL_IMAGE,
} from './optics/offscreenPasses';
import {
  createThickLens3DRig,
  type AberrationPresetId,
} from './optics/thickLensRig';
import type { OpticalMaterialId } from '../domain/optics/snellThickLens';
import {
  apertureExposureResponse,
  buildLinearSourceTexture,
  computeGpuSourceLod,
  createScreenApertureMaterial,
  updateCandleSourceTexture,
  type GpuOccluderMode,
} from './optics/screenApertureShader';
import { HALF_CARD_HEIGHT_CM } from './optics/sharedOpticsPrimitives';
import {
  QUALITY_PROFILES,
  computeCappedPixelRatio,
  createQualityGovernor,
  type QualityMode,
  type QualityTier,
} from './qualityGovernor';
import {
  configureStudioKeyShadow,
  createStudioBackdropTexture,
  createTeachingStudioEnv,
  upgradeStudioEnvironment,
} from './studioLookDev';
import {
  bindWebGLContextRecovery,
  computeAdaptiveDragPlane,
  createStudioOrbitControls,
  createStudioRenderer,
} from './ThreeSceneHost';
import { createThreePointerDragController } from './threePointerDrag';

export type ConvexLensCameraPreset =
  | 'studio'
  | 'mode-b-eye'
  | 'side-2d'
  | 'screen-rear'
  | 'eye-lab'
  | 'eye-view-lens'
  | 'thick-lens'
  | 'thick-lens-astigmatism'
  | 'thick-lens-distortion-rear';

export type FLedAlignmentMode = 'above-axis' | 'center-axis';

export interface ConvexLensCanvasProps {
  labMode: 'mode-a' | 'mode-b' | 'mode-c' | 'mode-d';
  fLedAlign: FLedAlignmentMode;
  modeBObject: ModeBObjectKind;
  modeBNezhaPose?: NezhaPoseId;
  modeBNezhaPlaying?: boolean;
  modeBRetinaEnabled?: boolean;
  modeBRetinaDistCm?: number;
  modeBRetinaBlurFactor?: number;
  overlayRightOffsetPx?: number;
  // Phase 4A: Reduced-eye & glasses props
  eyeFocalLengthCm: number;
  eyeAxialElongationCm: number;
  eyeGlassesEnabled: boolean;
  eyeGlassesFocalCm: number;
  eyeObjectAtInfinity: boolean;
  eyeObjectDistCm: number;
  eyeShowLabels?: boolean;
  // Phase 4A-2: Eye directly viewing convex lens (secondary imaging)
  eyeSubMode?: 'single-eye' | 'view-lens';
  eyeViewSourceKind?: 'f-led' | 'candle';
  eyeViewLensF?: number;
  eyeViewObjU?: number;
  eyeViewEyeX?: number;
  eyeViewGlassesEnabled?: boolean;
  eyeViewGlassesFocalCm?: number;
  eyeViewGlassesX?: number;
  // Phase 4B: Thick-lens & 6-aberration lab props
  aberrationPreset: AberrationPresetId;
  thickLensMaterial: OpticalMaterialId;
  thickLensRadiusCm: number;
  thickLensStopSide: 'front' | 'rear';
  focalLengthCm: number;
  lensXCm: number;
  objectDistanceCm: number;
  screenDistanceCm: number;
  sourceKind: SourceKind;
  sourceDiameterCm: number;
  sourceOffsetYCm: number;
  collimatedParallel: boolean;
  screenMaterial: ScreenMaterialKind;
  screenRemoved?: boolean;
  showSpatialImage?: boolean;
  screenLoupeEnabled?: boolean;
  /** Normalized stage center [0..1, 0..1] of the draggable handheld magnifying glass */
  loupeCenterNorm?: { x: number; y: number };
  occluderMode: GpuOccluderMode;
  occluderXCm: number;
  occluderOffsetYCm: number;
  showBlindZone?: boolean;
  rayDisplayLevel: RayDisplayLevel;
  candleBaseYCm: number;
  waxHeightCm: number;
  candleProbeEnabled?: boolean;
  candleProbeFrac?: number;
  lensOffsetYCm: number;
  screenOffsetYCm: number;
  reversibilityGhostXCm: number | null;
  // Optional reverse ray arrow mode (S' -> S) for illustrating optical reversibility in conjugate imaging
  reverseRays?: boolean;
  // Interactive principal-ray drawing animation: increment nonce to replay 0->1 growth; rayAnimHidden=true hides rays after drag
  rayAnimNonce?: number;
  rayAnimHidden?: boolean;
  onRayAnimComplete?: () => void;
  // Optional split-view mirroring (places source on +X right, screen on -X left while keeping ruler unmirrored!)
  mirrorOpticalX?: boolean;
  // Optional compact split-view framing (widens camera distance so 32:9 half-height pane never clips the bench)
  isSplitPane?: boolean;
  // Optional minimum object distance override (used in split-view to enforce real-image u > f)
  minObjectDistanceCm?: number;
  // Shared camera synchronization across linked dual panes (imperative channel avoids per-frame React re-render)
  externalCameraPose?: { id: number; pos: [number, number, number]; target: [number, number, number] } | null;
  onCameraPoseChange?: (pos: [number, number, number], target: [number, number, number]) => void;
  onRegisterPoseApplier?: (
    applier: ((pos: [number, number, number], target: [number, number, number], smooth?: boolean) => void) | null,
  ) => void;
  onRegisterPoseGetter?: (
    getter: (() => { pos: [number, number, number]; target: [number, number, number] }) | null,
  ) => void;
  qualityMode: QualityMode;
  cameraCommand: { id: number; preset: ConvexLensCameraPreset } | null;
  onActiveTierChange?: (tier: QualityTier) => void;
  onDragObjectDistance?: (nextU: number) => void;
  onDragSourceOffsetY?: (nextY: number) => void;
  onDragCandleBaseY?: (nextY: number) => void;
  onDragLensPosition?: (nextLensX: number, nextLensY: number) => void;
  onDragScreenDistance?: (nextScreenX: number) => void;
  onDragScreenOffsetY?: (nextY: number) => void;
  onDragOccluderX?: (nextOccX: number) => void;
  onDragOccluderOffsetY?: (nextOccY: number) => void;
  onDragEyeViewX?: (nextEyeX: number) => void;
  onDragEyeViewObjU?: (nextU: number) => void;
  onDragEyeViewGlassesX?: (nextGlassesX: number) => void;
  onRenderStatusChange?: (status: { ready: boolean; error?: string }) => void;
}

const CAMERA_PRESETS: Record<
  ConvexLensCameraPreset,
  { pos: [number, number, number]; target: [number, number, number] }
> = {
  // Optional 3/4 optical-studio framing (accessible via the "立体视角" toggle):
  studio: { pos: [-11.5, 7.6, 86], target: [-1.0, -1.8, 0] },
  // Oblique magnified close-up for Mode B 1:1 physical reduced eye so retina & soccer ball are clearly visible
  'mode-b-eye': { pos: [-1.35, 0.45, 4.15], target: [1.05, 0, 0] },
  // Default panoramic zero-parallax straight-on view: frames full [-50, +50] cm bench + end pedestals
  'side-2d': { pos: [0, -1.0, 104], target: [0, -1.0, 0] },
  'screen-rear': { pos: [52, 6, 18], target: [20, 0, 0] },
  // Straight-on telephoto front view framing both glasses and full eyeball cleanly clear of the right drawer
  'eye-lab': { pos: [2.2, 0, 132], target: [2.2, 0, 0] },
  // Straight-on panoramic classroom framing: frames full draggable object range (-35..-4 cm) & eye range (+3..+50 cm)
  'eye-view-lens': { pos: [9, 0, 82], target: [9, 0, 0] },
  'thick-lens': { pos: [4, 0, 44], target: [4, 0, 0] },
  // Left-front 3/4 oblique view keeps the optical axis near-horizontal while separating
  // ray direction (+,+), Z-axis tangential focal line (+,-), and XY sagittal focal line (-,+)
  // by >50 deg on screen so their 3D orthogonality is unmistakable.
  'thick-lens-astigmatism': { pos: [-11, 10.5, 29], target: [4.5, 1.0, 0] },
  // Straight-on profile view for rear aperture stop distortion
  'thick-lens-distortion-rear': { pos: [4, 0, 44], target: [4, 0, 0] },
};

const TIER_SAMPLE_COUNT: Record<QualityTier, number> = {
  high: 144,
  balanced: 96,
  safe: 48,
};

const TIER_RT_SIZE: Record<QualityTier, number> = {
  high: 1024,
  balanced: 768,
  safe: 512,
};

export function ConvexLensCanvas(props: ConvexLensCanvasProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const propsRef = useRef(props);

  const requestRenderRef = useRef<(() => void) | null>(null);
  const markScreenDirtyRef = useRef<(() => void) | null>(null);
  const applyCameraPresetRef = useRef<((preset: ConvexLensCameraPreset) => void) | null>(null);
  const externalPoseApplierRef = useRef<
    ((pos: [number, number, number], target: [number, number, number]) => void) | null
  >(null);
  const setQualityModeRef = useRef<((mode: QualityMode) => void) | null>(null);
  const syncSceneRef = useRef<(() => void) | null>(null);
  const didInitialSyncRef = useRef(false);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    let renderer: ReturnType<typeof createStudioRenderer>;
    try {
      renderer = createStudioRenderer({
        toneMappingExposure: 1.0,
        shadowMapEnabled: false,
        stencil: true,
      });
    } catch (err) {
      propsRef.current.onRenderStatusChange?.({
        ready: false,
        error: err instanceof Error ? err.message : 'WebGL2 unavailable',
      });
      return;
    }

    if (!renderer.capabilities.isWebGL2) {
      renderer.dispose();
      propsRef.current.onRenderStatusChange?.({
        ready: false,
        error: '当前浏览器不支持 WebGL2，无法渲染光学孔径积分着色器，请切换 Chrome/Edge 硬件加速内核。',
      });
      return;
    }

    renderer.localClippingEnabled = true;
    renderer.shadowMap.type = PCFShadowMap;
    // On-demand shadow map updates: avoids 60 fps idle 2048x2048 shadow re-rendering in stationary candle mode!
    renderer.shadowMap.autoUpdate = false;
    renderer.shadowMap.needsUpdate = true;
    const canvas = renderer.domElement;
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.style.display = 'block';
    canvas.style.touchAction = 'none';
    container.appendChild(canvas);

    const scene = new Scene();
    const backdropHandle = createStudioBackdropTexture({
      cornerImprint: !(propsRef.current.isSplitPane && propsRef.current.mirrorOpticalX),
    });
    scene.background = backdropHandle.texture;

    const camera = new PerspectiveCamera(35, 16 / 9, 0.5, 450);
    camera.position.set(...CAMERA_PRESETS['side-2d'].pos);

    const controls = createStudioOrbitControls(camera, canvas, {
      target: CAMERA_PRESETS['side-2d'].target,
      minDistance: 6,
      maxDistance: 145,
      enablePan: true,
    });
    controls.screenSpacePanning = true;
    controls.panSpeed = 0.85;

    let baseEnvIntensity = 0.85;
    let envHandle = createTeachingStudioEnv(renderer);
    scene.environment = envHandle.texture;
    scene.environmentIntensity = baseEnvIntensity;

    // Balanced warm studio lighting calibrated for HDRI + dark lab bench & Nezha SSS (no bench washout)
    const ambient = new AmbientLight(0xdce6f5, 0.24);
    const keyLight = new DirectionalLight(0xfff5e8, 1.65);
    keyLight.position.set(22, 46, 36);
    configureStudioKeyShadow(keyLight, {
      halfExtent: 58,
      near: 4,
      far: 145,
      bias: -0.0005,
      normalBias: 0.04,
      radius: 3.0,
      mapSize: 2048,
    });
    const fillLight = new DirectionalLight(0xc8dffb, 0.48);
    fillLight.position.set(-36, 22, 26);
    const rimLight = new DirectionalLight(0xffe4c7, 0.88);
    rimLight.position.set(0, 18, -42);
    scene.add(ambient, keyLight, fillLight, rimLight);

    // Off-screen RenderTarget for GPU Backward Aperture Integration
    let currentTier: QualityTier =
      propsRef.current.qualityMode === 'auto' ? 'balanced' : propsRef.current.qualityMode;
    const screenRt = new WebGLRenderTarget(TIER_RT_SIZE[currentTier], TIER_RT_SIZE[currentTier], {
      minFilter: LinearFilter,
      magFilter: LinearFilter,
      format: RGBAFormat,
      type: UnsignedByteType,
      depthBuffer: false,
      stencilBuffer: false,
    });

    const fLedTex = buildLinearSourceTexture('f-led');
    const candleTex = buildLinearSourceTexture('candle', 0, CANDLE_FLAME_HEIGHT_CM, 0);
    let lastCandleBottomY = 0;
    const screenMat = createScreenApertureMaterial(fLedTex);
    const screenQuadScene = new Scene();
    const screenQuadCam = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
    const screenQuadMesh = new Mesh(new PlaneGeometry(2, 2), screenMat);
    screenQuadScene.add(screenQuadMesh);

    const loupePass = createLoupePass();
    const retinaPass = createRetinaWindowPass();

    let eyeViewingRigRef: ReturnType<typeof createEyeViewingLens3DRig> | null = null;
    const rig: OpticalBenchRig = buildOpticalBenchRig(screenRt.texture, 4096, (parts) => {
      if (parts?.lensMountTemplate) {
        eyeViewingRigRef?.attachPrecisionLensMount(parts.lensMountTemplate);
      }
      applyQualityTierVisuals(currentTier);
      renderer.shadowMap.needsUpdate = true;
      requestRenderRef.current?.();
    });
    scene.add(rig.root);

    // Keep Mode A spatial image strictly above the optical bench top rail (centerRod top = -9.86 cm)
    // so inverted magnified images never pierce through the rail or occlude the front ruler scale.
    const SPATIAL_BENCH_TOP_CLIP_Y = BENCH_RAIL_TOP_Y + 0.64;
    const benchTopClipPlane = new Plane(new Vector3(0, 1, 0), -SPATIAL_BENCH_TOP_CLIP_Y);
    // Reusable clipping plane & material list for partial-occlusion clipping on Mode A spatial image
    const spatialClipPlane = new Plane(new Vector3(0, 1, 0), 0);
    const spatialClipPlanesBase = [benchTopClipPlane];
    const spatialClipPlanesActive = [benchTopClipPlane, spatialClipPlane];
    const spatialClipMaterials: MeshBasicMaterial[] = [];
    {
      const seen = new Set<MeshBasicMaterial>();
      rig.spatialImage.group.traverse((obj) => {
        const m = (obj as Mesh).material;
        if (m && !Array.isArray(m) && !seen.has(m as MeshBasicMaterial)) {
          seen.add(m as MeshBasicMaterial);
          const mat = m as MeshBasicMaterial;
          mat.clippingPlanes = spatialClipPlanesBase;
          mat.needsUpdate = true;
          spatialClipMaterials.push(mat);
        }
      });
    }
    const setSpatialClipPlane = (active: boolean, normalY = 1, constant = 0) => {
      if (active) {
        spatialClipPlane.normal.set(0, normalY, 0);
        spatialClipPlane.constant = constant;
      }
      const next = active ? spatialClipPlanesActive : spatialClipPlanesBase;
      for (const mat of spatialClipMaterials) {
        const changed = (mat.clippingPlanes?.length ?? 0) !== next.length;
        mat.clippingPlanes = next;
        if (changed) mat.needsUpdate = true;
      }
    };

    // Virtual-image optical stencil portal (clips virtual image strictly inside the glass lens rim)
    rig.spatialImage.group.traverse((obj) => {
      obj.layers.set(LAYER_VIRTUAL_IMAGE);
    });
    const virtualPortalPass = createVirtualPortalPass(backdropHandle.texture);

    // Pass 3: Dedicated always-on-top focal overlay scene (renders F / 2F beacons AFTER both
    // Pass-1 objects AND Pass-2 Mode-B 3D conjugate images so right-side F / 2F are NEVER occluded!)
    const overlayScene = new Scene();
    overlayScene.add(rig.focalOverlayGroup);

    const isSplitPaneInit = Boolean(propsRef.current.isSplitPane);

    // Phase 3: Mode B 3D conjugate image rig with Three.js 0.187.0 Two-Pass Transmission Isolation
    // Split-view panes only run Mode A, so skip allocating Mode B / C / D rigs to halve VRAM usage.
    const modeBRig = isSplitPaneInit
      ? null
      : createModeB3DRig(() => {
          syncSceneRef.current?.();
          requestRenderRef.current?.();
        });
    if (modeBRig) {
      scene.add(modeBRig.objectGroup);
    }
    const imageScene = new Scene();
    imageScene.environment = envHandle.texture;
    imageScene.environmentIntensity = 0.85;
    let isDisposed = false;
    let isContextLost = false;
    let envEpoch = 0;
    const applyEnvironmentIntensity = () => {
      const scaled = baseEnvIntensity * QUALITY_PROFILES[currentTier].envIntensityScale;
      scene.environmentIntensity = scaled;
      imageScene.environmentIntensity = scaled;
    };
    const triggerHdriUpgrade = () => {
      const epoch = ++envEpoch;
      const startEnv = envHandle;
      void upgradeStudioEnvironment(
        renderer,
        scene,
        startEnv,
        () => isDisposed || isContextLost || epoch !== envEpoch,
        { disposePrevious: false },
      ).then((res) => {
        if (isDisposed || isContextLost || epoch !== envEpoch) {
          if (res.handle !== startEnv && res.handle !== envHandle) {
            res.handle.dispose();
          }
          return;
        }
        if (res.handle !== envHandle) {
          const prev = envHandle;
          envHandle = res.handle;
          scene.environment = envHandle.texture;
          imageScene.environment = envHandle.texture;
          prev.dispose();
        }
        // Studio HDRI has higher dynamic luminance than procedural softbox; keep bench & rails crisp, never washed out
        baseEnvIntensity = res.source === 'hdri-studio-512' ? 0.58 : 0.85;
        applyEnvironmentIntensity();
        requestRenderRef.current?.();
      });
    };
    triggerHdriUpgrade();
    if (modeBRig) {
      const imgAmbient = new AmbientLight(0xdce6f5, 0.32);
      const imgKey = new DirectionalLight(0xfff6eb, 1.55);
      imgKey.position.set(24, 46, 36);
      const imgFill = new DirectionalLight(0xcfe2fb, 0.55);
      imgFill.position.set(-36, 22, 26);
      const imgRim = new DirectionalLight(0xffe8d2, 0.78);
      imgRim.position.set(0, 18, -42);
      imageScene.add(imgAmbient, imgKey, imgFill, imgRim, modeBRig.imageGroup);
    }

    // Phase 4A: Decoupled Reduced-Eye & Myopia Correction Glasses Rig
    const eyeRig = isSplitPaneInit ? null : createHumanEye3DRig();
    if (eyeRig) {
      scene.add(eyeRig.group);
    }

    // Phase 4A-2: Direct Eye Viewing Convex Lens (Secondary Imaging) Rig
    const eyeViewingRig = isSplitPaneInit
      ? null
      : createEyeViewingLens3DRig(() => requestRenderRef.current?.());
    eyeViewingRigRef = eyeViewingRig;
    if (eyeViewingRig) {
      const existingLensMount = rig.getPrecisionLensMountTemplate();
      if (existingLensMount) {
        eyeViewingRig.attachPrecisionLensMount(existingLensMount);
      }
      scene.add(eyeViewingRig.group);
    }

    // Phase 4B: Exact 3D Spherical Thick-Lens & 6-Aberration Snell Rig
    const thickLensRig = isSplitPaneInit ? null : createThickLens3DRig();
    if (thickLensRig) {
      scene.add(thickLensRig.root);
    }

    let lastLensF = -1;
    let screenDirty = true;
    let lastCandleUpdateMs = 0;
    let lastParamUpdateMs = 0;
    let refineScreenTimer: ReturnType<typeof setTimeout> | null = null;
    let lastRayAnimNonce = propsRef.current.rayAnimNonce ?? 0;
    let rayAnimProgress = 1;
    let rayAnimPlaying = false;

    const cameraMotion = createCameraMotionRig(
      CAMERA_PRESETS['side-2d'].pos,
      CAMERA_PRESETS['side-2d'].target,
      35,
    );
    controls.addEventListener('start', () => {
      cameraMotion.cancel();
    });

    const readRailTargets = (src: ConvexLensCanvasProps): RailMotionSnapshot => ({
      objectDistanceCm: src.objectDistanceCm,
      screenDistanceCm: src.screenDistanceCm,
      lensXCm: src.lensXCm,
      occluderXCm: src.occluderXCm,
      focalLengthCm: src.focalLengthCm,
      lensOffsetYCm: src.lensOffsetYCm,
      sourceOffsetYCm: src.sourceOffsetYCm,
      screenOffsetYCm: src.screenOffsetYCm,
      occluderOffsetYCm: src.occluderOffsetYCm,
      candleBaseYCm: src.candleBaseYCm,
      waxHeightCm: src.waxHeightCm,
    });
    const railMotion = createRailMotionSmoother(readRailTargets(propsRef.current), {
      omegaRadPerSec: 16.5,
      jumpThresholdCm: 0.65,
    });
    const candleTiltSpring = createCandleInertialTilt(
      propsRef.current.lensXCm - (propsRef.current.mirrorOpticalX ? -1 : 1) * propsRef.current.objectDistanceCm,
    );

    const readModeCTargets = (src: ConvexLensCanvasProps) => ({
      eyeFocalLengthCm: src.eyeFocalLengthCm,
      eyeAxialElongationCm: src.eyeAxialElongationCm,
      eyeGlassesFocalCm: src.eyeGlassesFocalCm,
      eyeObjectDistCm: src.eyeObjectDistCm,
      eyeViewLensF: src.eyeViewLensF ?? 10,
      eyeViewObjU: src.eyeViewObjU ?? 20,
      eyeViewEyeX: src.eyeViewEyeX ?? 10,
      eyeViewGlassesX: src.eyeViewGlassesX ?? Math.max(1.7, (src.eyeViewEyeX ?? 10) - 3.0),
      eyeViewGlassesFocalCm: src.eyeViewGlassesFocalCm ?? -16.7,
    });
    const modeCDampener = createOpticalParamDampener(readModeCTargets(propsRef.current), {
      omegaRadPerSec: 14.5,
      epsilon: 0.004,
    });
    const modeDDampener = createOpticalParamDampener(
      { thickLensRadiusCm: propsRef.current.thickLensRadiusCm },
      { omegaRadPerSec: 15.0, epsilon: 0.005 },
    );
    let lastSnapKey = '';
    const emitSnapPulse = (key: string, worldX: number, worldY: number, colorHex = 0x38bdf8) => {
      if (key === lastSnapKey || prefersReducedMotion()) return;
      lastSnapKey = key;
      rig.triggerSnapPulse(worldX, worldY, colorHex);
      loop.requestFrame();
    };

    const applyQualityTierVisuals = (tier: QualityTier) => {
      const enableShadows = tier === 'high' && !propsRef.current.isSplitPane;
      renderer.shadowMap.enabled = enableShadows;
      keyLight.castShadow = enableShadows;
      if (enableShadows) {
        renderer.shadowMap.needsUpdate = true;
      }
      // Scale glass transmission offscreen RT to protect 4K classroom iGPUs (75%-88% fill-rate savings)
      renderer.transmissionResolutionScale =
        tier === 'high' ? 0.75 : tier === 'balanced' ? 0.5 : 0.35;
      rig.setQualityTier(tier);
      eyeViewingRig?.setQualityTier(tier);
    };

    const updateSize = () => {
      const w = container.clientWidth;
      const h = container.clientHeight;
      if (w <= 0 || h <= 0) return;
      const dpr = computeCappedPixelRatio(h, (window.devicePixelRatio || 1) * getEffectiveCanvasScale(container), currentTier);
      renderer.setPixelRatio(dpr);
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    };

    const syncScreenShaderTier = () => {
      const p = propsRef.current;
      const sampleCount = TIER_SAMPLE_COUNT[currentTier];
      screenMat.uniforms.uSamples!.value = sampleCount;
      screenMat.uniforms.uLod!.value = computeGpuSourceLod(
        p.objectDistanceCm,
        p.focalLengthCm,
        p.screenDistanceCm,
        DEFAULT_LENS_RADIUS_CM,
        sampleCount,
      );
      screenDirty = true;
    };

    const governor = createQualityGovernor({
      initialMode: propsRef.current.qualityMode,
      // Dual split-view renders two WebGL2 canvases simultaneously; start auto mode
      // at 'safe' so software-rendered CI and integrated GPUs never starve the main
      // thread with dual 60 Hz candle rAF loops before the 18-frame window expires.
      autoStartTier: isSplitPaneInit ? 'safe' : 'balanced',
      onTierChange: (tier) => {
        currentTier = tier;
        applyEnvironmentIntensity();
        applyQualityTierVisuals(tier);
        const rtSize = TIER_RT_SIZE[tier];
        screenRt.setSize(rtSize, rtSize);
        syncScreenShaderTier();
        updateSize();
        propsRef.current.onActiveTierChange?.(tier);
        loop.requestFrame();
      },
    });
    currentTier = governor.getTier();
    applyEnvironmentIntensity();
    applyQualityTierVisuals(currentTier);
    syncScreenShaderTier();
    propsRef.current.onActiveTierChange?.(currentTier);
    setQualityModeRef.current = (mode) => governor.setMode(mode);

    let lastSyncedLabMode = propsRef.current.labMode;
    let checkDragStillValid: ((modeChanged: boolean) => void) | null = null;

    const syncSceneWithParams = (p: ConvexLensCanvasProps, modeChanged: boolean) => {
      try {
        const xSign = p.mirrorOpticalX ? -1 : 1;
        const isModeB = p.labMode === 'mode-b';
        const isModeC = p.labMode === 'mode-c';
        const isModeD = p.labMode === 'mode-d';

        // Mode C (Eye & Glasses) and Mode D (Thick-Lens Aberration Lab) are decoupled from bench;
        // early-exit BEFORE running Mode A bench positioning & focal marker updates.
        rig.root.visible = !isModeC && !isModeD;
        if (thickLensRig) {
          thickLensRig.root.visible = isModeD;
        }
        if (isModeD) {
          thickLensRig?.update({
            aberrationPreset: p.aberrationPreset,
            materialId: p.thickLensMaterial,
            curvatureRadiusCm: p.thickLensRadiusCm,
            stopSide: p.thickLensStopSide,
          });
          eyeRig?.update(false, p.eyeFocalLengthCm, p.eyeAxialElongationCm, p.eyeGlassesEnabled, p.eyeGlassesFocalCm, p.eyeObjectAtInfinity, p.eyeObjectDistCm, Boolean(p.eyeShowLabels));
          eyeViewingRig?.update({
            enabled: false,
            sourceKind: p.eyeViewSourceKind ?? 'f-led',
            lensFocalLengthCm: p.eyeViewLensF ?? 10,
            objectDistanceCm: p.eyeViewObjU ?? 20,
            eyeXCm: p.eyeViewEyeX ?? 10,
            glassesEnabled: Boolean(p.eyeViewGlassesEnabled),
            glassesFocalCm: p.eyeViewGlassesFocalCm ?? -16.7,
            glassesXCm: p.eyeViewGlassesX,
            showLabels: Boolean(p.eyeShowLabels),
          });
          modeBRig?.update(false, p.modeBObject, p.focalLengthCm, p.objectDistanceCm, p.lensXCm, p.lensOffsetYCm);
          return;
        }

        const isEyeViewLens = isModeC && p.eyeSubMode === 'view-lens';
        eyeRig?.update(
          isModeC && !isEyeViewLens,
          p.eyeFocalLengthCm,
          p.eyeAxialElongationCm,
          p.eyeGlassesEnabled,
          p.eyeGlassesFocalCm,
          p.eyeObjectAtInfinity,
          p.eyeObjectDistCm,
          Boolean(p.eyeShowLabels),
        );
        eyeViewingRig?.update({
          enabled: isEyeViewLens,
          sourceKind: p.eyeViewSourceKind ?? 'f-led',
          lensFocalLengthCm: p.eyeViewLensF ?? 10,
          objectDistanceCm: p.eyeViewObjU ?? 20,
          eyeXCm: p.eyeViewEyeX ?? 10,
          glassesEnabled: Boolean(p.eyeViewGlassesEnabled),
          glassesFocalCm: p.eyeViewGlassesFocalCm ?? -16.7,
          glassesXCm: p.eyeViewGlassesX,
          showLabels: Boolean(p.eyeShowLabels),
        });
        if (isModeC) {
          modeBRig?.update(false, p.modeBObject, p.focalLengthCm, p.objectDistanceCm, p.lensXCm, p.lensOffsetYCm);
          return;
        }

      // 1. Update lens geometry & markers if focal length or lens X changed
      if (Math.abs(p.focalLengthCm - lastLensF) > 0.04) {
        rig.updateLensGeometry(p.focalLengthCm, DEFAULT_LENS_RADIUS_CM);
        lastLensF = p.focalLengthCm;
      }
      const useEyeLensModel = p.labMode === 'mode-b' && p.focalLengthCm <= 2.2;
      rig.updateFocalMarkers(
        p.focalLengthCm,
        p.lensXCm,
        p.lensOffsetYCm,
        useEyeLensModel ? EYE_N_VITREOUS : 1,
      );

      // 2. Position lens, source, screen, principal axis (mirrored along X when mirrorOpticalX is true,
      //    so the swapped upper pane physically puts Source on the RIGHT and Screen on the LEFT!)
      const stemBaseY = -10.5 + 2.8; // top of carriage post boss (-7.7)
      rig.updateEyeLensModel(
        useEyeLensModel,
        p.modeBRetinaDistCm ?? p.focalLengthCm,
        p.lensOffsetYCm,
      );
      rig.lensAssembly.group.position.x = p.lensXCm;
      rig.lensAssembly.glassMesh.position.y = p.lensOffsetYCm;
      rig.lensAssembly.groundEdgeMesh.position.y = p.lensOffsetYCm;
      rig.lensAssembly.precisionMountGroup.position.y = p.lensOffsetYCm;
      rig.lensAssembly.rimMesh.position.y = p.lensOffsetYCm;
      rig.lensAssembly.bossMesh.position.y = -(DEFAULT_LENS_RADIUS_CM + 0.55) + p.lensOffsetYCm;
      const lensStemTopY = -(DEFAULT_LENS_RADIUS_CM + 0.55) + p.lensOffsetYCm - 0.35;
      const lensStemLen = Math.max(0.4, lensStemTopY - stemBaseY);
      rig.lensAssembly.stemMesh.scale.set(1, lensStemLen, 1);
      rig.lensAssembly.stemMesh.position.y = stemBaseY + lensStemLen * 0.5;
      rig.lensAssembly.stemMesh.visible = !useEyeLensModel;
      // Hide the wide lens drag hitbox in compact eye mode: the solid eyeball meshes in eyeLensGroup
      // are directly pickable, so nearby empty space remains free for OrbitControls rotation.
      rig.lensAssembly.dragHitbox.visible = !useEyeLensModel;
      rig.lensAssembly.dragHitbox.scale.set(1, 1, 1);
      rig.lensAssembly.dragHitbox.position.set(0, p.lensOffsetYCm, 0);
      rig.principalAxisLine.position.y = p.lensOffsetYCm;

      rig.sourceAssembly.group.position.x = p.lensXCm - xSign * p.objectDistanceCm;
      rig.sourceAssembly.group.scale.x = xSign;
      // Flip optical face Z alongside X (equivalent to physical 180° Y-rotation) so the F-LED reads upright
      // and left-right correct when swapped to the right side, while keeping the rail pointer facing +Z!
      rig.sourceAssembly.fLedGroup.scale.z = xSign;
      rig.screenAssembly.group.position.x = p.lensXCm + xSign * p.screenDistanceCm;
      rig.screenAssembly.group.scale.x = xSign;
      rig.screenAssembly.frameGroup.scale.z = xSign;
      rig.screenAssembly.frameGroup.position.y = p.screenOffsetYCm;
      rig.screenAssembly.dragHitbox.position.y = p.screenOffsetYCm;
      const screenStemTopY = -8.5 + p.screenOffsetYCm;
      const screenStemLen = Math.max(0.3, screenStemTopY - stemBaseY);
      rig.screenAssembly.stemMesh.scale.set(1, screenStemLen, 1);
      rig.screenAssembly.stemMesh.position.y = stemBaseY + screenStemLen * 0.5;
      rig.screenAssembly.stemMesh.visible = screenStemTopY > stemBaseY + 0.1;

      // In Mode B, hide Mode A plane source/screen/occluder/rays and show 3D conjugate object & image.
      // For infinite collimated parallel light, hide the physical source object so parallel rays stream cleanly from far off-screen left!
      rig.sourceAssembly.group.visible = !isModeB && !p.collimatedParallel;
      rig.screenAssembly.group.visible = !isModeB && !p.screenRemoved;
      rig.raysGroup.visible = !isModeB;
      rig.coneGroup.visible = !isModeB;
      rig.virtualImageGroup.visible = false;
      rig.imagePointMarker.visible = false;

      modeBRig?.update(
        isModeB,
        p.modeBObject,
        p.focalLengthCm,
        p.objectDistanceCm,
        p.lensXCm,
        p.lensOffsetYCm,
        p.modeBNezhaPose ?? 'stance',
        Boolean(p.modeBNezhaPlaying),
      );

      if (isModeB) {
        rig.occluderAssembly.group.visible = false;
        rig.occluderAssembly.oneShapeLabel.visible = false;
        rig.reversibilityGhostGroup.visible = false;
        rig.blindZoneGroup.visible = false;
        rig.updateCandleProbeMarkers({
          visible: false,
          objectXCm: 0,
          flameBottomYCm: 0,
          flameTopYCm: 0,
          probeYCm: 0,
          imagePoint: null,
        });
        return;
      }

      // 3. Toggle source sub-models & vertical alignment ("above-axis" vs "center-axis" + vertical drag offset)
      const fLedOffsetY = (p.fLedAlign === 'center-axis' ? -1.775 : 0) + p.sourceOffsetYCm;
      rig.sourceAssembly.fLedGroup.visible = p.sourceKind === 'f-led';
      rig.sourceAssembly.fLedGroup.position.y = fLedOffsetY;
      rig.sourceAssembly.candleGroup.visible = p.sourceKind === 'candle';
      rig.sourceAssembly.pointBulbGroup.visible = p.sourceKind === 'point-bulb';
      rig.sourceAssembly.pointBulbGroup.position.y = p.sourceOffsetYCm;
      rig.sourceAssembly.uniformDiskGroup.visible = p.sourceKind === 'uniform-disk';
      rig.sourceAssembly.uniformDiskGroup.position.y = p.sourceOffsetYCm;

      // Dynamically terminate source vertical rod cleanly underneath the active source (zero clipping!)
      // Floating point light source has no stand or rail carriage.
      const isPointSource = p.sourceKind === 'point-bulb';
      rig.sourceAssembly.carriageGroup.visible = !isPointSource;
      const stemTopY =
        p.sourceKind === 'f-led'
          ? -1.48 + fLedOffsetY
          : p.sourceKind === 'candle'
            ? p.candleBaseYCm - 0.15
            : -p.sourceDiameterCm * 0.5 + p.sourceOffsetYCm;
      const stemLen = Math.max(0.4, stemTopY - stemBaseY);
      rig.sourceAssembly.stemMesh.scale.set(1, stemLen, 1);
      rig.sourceAssembly.stemMesh.position.y = stemBaseY + stemLen * 0.5;
      rig.sourceAssembly.stemMesh.visible = !isPointSource && stemTopY > stemBaseY + 0.1;
      if (isPointSource) {
        rig.sourceAssembly.dragHitbox.position.set(0, p.sourceOffsetYCm, 0);
        rig.sourceAssembly.dragHitbox.scale.set(0.9, 0.26, 0.5);
      } else if (p.sourceKind === 'f-led') {
        rig.sourceAssembly.dragHitbox.position.set(0, -1 + fLedOffsetY, 0);
        rig.sourceAssembly.dragHitbox.scale.set(1, 1, 1);
      } else if (p.sourceKind === 'candle') {
        rig.sourceAssembly.dragHitbox.position.set(0, p.candleBaseYCm + 4.0, 0);
        rig.sourceAssembly.dragHitbox.scale.set(1, 1, 1);
      } else {
        rig.sourceAssembly.dragHitbox.position.set(0, -1, 0);
        rig.sourceAssembly.dragHitbox.scale.set(1, 1, 1);
      }

      if (p.sourceKind === 'candle') {
        const waxH = Math.max(0.8, p.waxHeightCm);
        rig.sourceAssembly.candleSaucerMesh.position.set(0, p.candleBaseYCm - 0.15, 0);
        rig.sourceAssembly.candleSaucerGlbGroup.position.set(0, p.candleBaseYCm - 0.15, 0);
        rig.sourceAssembly.candleWaxMesh.scale.set(1, waxH, 1);
        rig.sourceAssembly.candleWaxMesh.position.set(0, p.candleBaseYCm + waxH * 0.5, 0);
        rig.sourceAssembly.candleTopCapGroup.position.set(0, p.candleBaseYCm + waxH, 0);
        rig.updateCandleWaxHeight(waxH);
        rig.sourceAssembly.candleWickMesh.position.set(0, p.candleBaseYCm + waxH + 0.14, 0);
        rig.sourceAssembly.candleFlameGroup.position.set(0, p.candleBaseYCm + waxH, 0);
      } else if (p.sourceKind === 'uniform-disk') {
        const scale = (p.sourceDiameterCm * 0.5) / 6.0;
        rig.sourceAssembly.uniformDiskGroup.scale.set(1, scale, scale);
      }

      // 4. Screen material (black matte high-contrast vs white matte vs translucent frosted glass)
      const isFrosted = p.screenMaterial === 'frosted-glass';
      const isBlackScreen = p.screenMaterial === 'black-matte';
      rig.screenAssembly.rearFace.visible = isFrosted;
      rig.screenAssembly.backPlate.visible = !isFrosted;
      const frontMat = rig.screenAssembly.frontFace.material as MeshBasicMaterial;
      if (frontMat.transparent !== isFrosted || frontMat.depthWrite !== !isFrosted) {
        frontMat.transparent = isFrosted;
        frontMat.depthWrite = !isFrosted;
        frontMat.needsUpdate = true;
      }
      const backMat = rig.screenAssembly.backPlate.material;
      if (!Array.isArray(backMat) && 'color' in backMat && backMat.color) {
        (backMat.color as { setHex: (h: number) => void }).setHex(isBlackScreen ? 0x111827 : 0xe2e8f0);
      }

      // 5. Occluder visibility, horizontal & vertical positioning
      const hasOcc = p.occluderMode !== 0;
      rig.occluderAssembly.group.visible = hasOcc;
      rig.occluderAssembly.halfCardGroup.visible = p.occluderMode === 1;
      rig.occluderAssembly.oneShapeGroup.visible = p.occluderMode === 2;
      // Keep occluder between source and screen when detached from lens
      const clampedOccX =
        p.occluderMode === 2
          ? Math.max(
              p.collimatedParallel ? BENCH_MIN_X_CM + 2 : -p.objectDistanceCm + 1.5,
              Math.min(p.screenDistanceCm - 1.5, p.occluderXCm),
            )
          : p.occluderMode === 1
            ? Math.max(-p.objectDistanceCm + 1.5, Math.min(0, p.occluderXCm))
            : p.occluderXCm;
      // "等效发光点" only applies when wide backlight illuminates the left-side "1" occluder
      rig.occluderAssembly.oneShapeLabel.visible =
        p.occluderMode === 2 &&
        !p.collimatedParallel &&
        p.sourceKind === 'uniform-disk' &&
        clampedOccX < -0.5 &&
        clampedOccX > -p.objectDistanceCm + 0.5;
      rig.occluderAssembly.group.position.x = p.lensXCm + xSign * clampedOccX;
      rig.occluderAssembly.group.scale.x = xSign;
      rig.occluderAssembly.oneShapeGroup.scale.z = xSign;
      rig.occluderAssembly.oneShapeLabel.position.set(
        p.lensXCm + xSign * (clampedOccX + 3.6),
        5.2 + p.occluderOffsetYCm,
        0,
      );
      rig.occluderAssembly.halfCardGroup.position.y = p.lensOffsetYCm + p.occluderOffsetYCm;
      rig.occluderAssembly.oneShapeGroup.position.y = p.occluderOffsetYCm;
      if (p.occluderMode === 2) {
        rig.occluderAssembly.carriageGroup.visible = true;
        const occStemTopY = -4.6 + p.occluderOffsetYCm;
        const occStemLen = Math.max(0.4, occStemTopY - stemBaseY);
        rig.occluderAssembly.stemMesh.visible = occStemTopY > stemBaseY + 0.1;
        rig.occluderAssembly.stemMesh.scale.set(1, occStemLen, 1);
        rig.occluderAssembly.stemMesh.position.y = stemBaseY + occStemLen * 0.5;
        rig.occluderAssembly.dragHitbox.position.set(0, p.occluderOffsetYCm, 0);
        rig.occluderAssembly.dragHitbox.scale.set(1, 1.05, 1);
      } else if (p.occluderMode === 1) {
        // Handheld floating opaque card: NO rail carriage or stem, free vertical & horizontal drag
        if (clampedOccX < -0.5) {
          rig.occluderAssembly.halfCardGroup.position.x = 0;
        } else {
          // Held cleanly just in front of lens glass (zero penetration)
          const sag = Math.min(DEFAULT_LENS_RADIUS_CM * 0.42, Math.max(0.32, (DEFAULT_LENS_RADIUS_CM * DEFAULT_LENS_RADIUS_CM) / (1.85 * p.focalLengthCm)));
          rig.occluderAssembly.halfCardGroup.position.x = -(0.16 + sag + 0.28);
        }
        rig.occluderAssembly.carriageGroup.visible = false;
        rig.occluderAssembly.stemMesh.visible = false;
        rig.occluderAssembly.dragHitbox.position.set(
          rig.occluderAssembly.halfCardGroup.position.x,
          p.lensOffsetYCm + p.occluderOffsetYCm + HALF_CARD_HEIGHT_CM * 0.5,
          0,
        );
        rig.occluderAssembly.dragHitbox.scale.set(1, 0.9, 1);
      } else {
        rig.occluderAssembly.carriageGroup.visible = false;
        rig.occluderAssembly.stemMesh.visible = false;
        rig.occluderAssembly.dragHitbox.position.set(0, 0, 0);
        rig.occluderAssembly.dragHitbox.scale.set(1, 1, 1);
      }

      // 6. Compute paraxial solution for rays, cone, and virtual image ghost
      const candleEval = evaluateCandleBurnDown({
        focalLengthCm: p.focalLengthCm,
        objectDistanceCm: p.objectDistanceCm,
        candleBaseYCm: p.candleBaseYCm,
        waxHeightCm: p.waxHeightCm,
        flameHeightCm: CANDLE_FLAME_HEIGHT_CM,
        lensOffsetYCm: p.lensOffsetYCm,
        screenOffsetYCm: p.screenOffsetYCm,
      });
      // For uniform-disk backlight and point-bulb, trace reference rays from center (sourceOffsetYCm), not F-LED top!
      const tipY =
        p.sourceKind === 'candle'
          ? candleEval.flameTopYCm
          : p.sourceKind === 'uniform-disk' || p.sourceKind === 'point-bulb'
            ? p.sourceOffsetYCm
            : 3.35 + fLedOffsetY;

      const sol = solveThinLensParaxial(p.focalLengthCm, p.objectDistanceCm, p.lensOffsetYCm);
      // Exact geometric blind-zone clipping for the opaque half-card (occluderMode === 1):
      // rays from object point y_obj passing below the card's bottom edge (cutLineY) must satisfy
      // (1 - tOcc) * y_obj + tOcc * (lensOffsetY - R) < cutLineY  =>  y_obj < yCritLow.
      // Points with y_obj >= yCritLow (and <= yCritHigh) lie inside the dark blind zone and form NO image!
      const srcMinY =
        p.sourceKind === 'candle'
          ? p.candleBaseYCm + p.waxHeightCm
          : p.sourceKind === 'f-led'
            ? 0.2 + fLedOffsetY
            : p.sourceKind === 'point-bulb'
              ? p.sourceOffsetYCm - 0.3
              : p.sourceOffsetYCm - p.sourceDiameterCm * 0.5;
      const srcMaxY =
        p.sourceKind === 'candle'
          ? p.candleBaseYCm + p.waxHeightCm + CANDLE_FLAME_HEIGHT_CM
          : p.sourceKind === 'f-led'
            ? 3.35 + fLedOffsetY
            : p.sourceKind === 'point-bulb'
              ? p.sourceOffsetYCm + 0.3
              : p.sourceOffsetYCm + p.sourceDiameterCm * 0.5;
      let isFullyOccluded = false;
      let clipActive = false;
      let clipNormalY = 1;
      let clipConstant = 0;
      if (
        p.occluderMode === 1 &&
        !p.collimatedParallel &&
        clampedOccX < -0.05 &&
        p.objectDistanceCm > 0.1 &&
        sol.signedMagnification !== null
      ) {
        const m = sol.signedMagnification;
        const tOcc = Math.max(0, Math.min(1, (clampedOccX + p.objectDistanceCm) / p.objectDistanceCm));
        const oneMinusT = Math.max(1e-4, 1 - tOcc);
        const cutLineY = p.lensOffsetYCm + p.occluderOffsetYCm;
        const yCardTop = cutLineY + HALF_CARD_HEIGHT_CM;
        const yCritLow = (cutLineY - tOcc * (p.lensOffsetYCm - DEFAULT_LENS_RADIUS_CM)) / oneMinusT;
        const yCritHigh = (yCardTop - tOcc * (p.lensOffsetYCm + DEFAULT_LENS_RADIUS_CM)) / oneMinusT;
        const lowBlocked = yCritLow <= srcMinY + 1e-3;
        const highBlocked = yCritHigh >= srcMaxY - 1e-3;

        if (lowBlocked && highBlocked) {
          isFullyOccluded = true;
        } else if (!lowBlocked && yCritLow < srcMaxY - 1e-3) {
          // Only source points with y_obj <= yCritLow can reach the lens below the card edge.
          const yImgCrit = p.lensOffsetYCm + m * (yCritLow - p.lensOffsetYCm);
          clipActive = true;
          clipNormalY = m < 0 ? 1 : -1;
          clipConstant = m < 0 ? -yImgCrit : yImgCrit;
        } else if (lowBlocked && !highBlocked && yCritHigh > srcMinY + 1e-3) {
          // Only source points with y_obj >= yCritHigh can reach the lens above the card top edge.
          const yImgCrit = p.lensOffsetYCm + m * (yCritHigh - p.lensOffsetYCm);
          clipActive = true;
          clipNormalY = m < 0 ? -1 : 1;
          clipConstant = m < 0 ? yImgCrit : -yImgCrit;
        }
      }
      setSpatialClipPlane(clipActive, clipNormalY, clipConstant);
      // Lens-plane regime = the complement of the blind-zone clip condition above (mode 1) or an exactly centred
      // "1"-plate (mode 2, same 0.01 cm tolerance as the screen shader). There the occluder removes aperture, not
      // image parts: the image stays complete and the screen texture dims with the open fraction.
      const occAtLensPlane =
        p.occluderMode === 1
          ? !p.collimatedParallel && clampedOccX >= -0.05
          : p.occluderMode === 2 && Math.abs(clampedOccX) <= 0.01;
      const canShowSpatial =
        p.showSpatialImage !== false &&
        !p.collimatedParallel &&
        !isFullyOccluded &&
        (p.sourceKind === 'f-led' || p.sourceKind === 'candle') &&
        sol.imageDistanceCm !== null &&
        sol.signedMagnification !== null &&
        Math.abs(sol.imageDistanceCm) <= SPATIAL_IMAGE_MAX_DIST_CM;

      if (canShowSpatial) {
        const m = sol.signedMagnification!;
        const isVirtual = sol.imageType === 'virtual';
        rig.spatialImage.group.visible = true;
        rig.spatialImage.fLedGroup.visible = p.sourceKind === 'f-led';
        rig.spatialImage.candleGroup.visible = p.sourceKind === 'candle';
        rig.spatialImage.setVirtualStyle(isVirtual);
        // The overlay sits on top of the screen texture (显示像 defaults to on), so it must follow the same
        // normalized exposure response or it hides the half-lens dimming the class is meant to see.
        const exposureNorm = apertureExposureResponse(1);
        rig.spatialImage.setOcclusionDim(
          occAtLensPlane
            ? apertureExposureResponse(
                computeLensPlaneOpenFraction(
                  DEFAULT_LENS_RADIUS_CM,
                  p.occluderMode === 1
                    ? { kind: 'half-lens-top', xCm: clampedOccX, cutEdgeYCm: p.occluderOffsetYCm }
                    : { kind: 'one-shape', xCm: clampedOccX, centerYCm: p.occluderOffsetYCm },
                  p.lensOffsetYCm,
                ),
              ) / Math.max(1e-6, exposureNorm)
            : 1,
        );

        // Smoothly flatten the spatial overlay as an opaque screen approaches the real-image plane
        // (eliminates abrupt 1.0 -> 0.12 thickness pop while guaranteeing zero poke-through behind backPlate).
        const screenDistErr = Math.abs(sol.imageDistanceCm! - p.screenDistanceCm);
        const canFlatten = !p.screenRemoved && p.screenMaterial !== 'frosted-glass' && !isVirtual;
        const flatT = canFlatten
          ? Math.max(0, Math.min(1, (1.35 - screenDistErr) / 1.05))
          : 0;
        const flatBlend = flatT * flatT * (3 - 2 * flatT);
        const spatialLocalX =
          flatBlend > 0.001
            ? sol.imageDistanceCm! * (1 - flatBlend) + (p.screenDistanceCm - 0.22) * flatBlend
            : sol.imageDistanceCm!;

        if (p.sourceKind === 'f-led') {
          rig.spatialImage.group.position.set(
            p.lensXCm + xSign * spatialLocalX,
            p.lensOffsetYCm + m * (fLedOffsetY - p.lensOffsetYCm),
            0,
          );
          const fScaleX = 1.0 * (1 - flatBlend) + 0.12 * flatBlend;
          rig.spatialImage.group.scale.set(xSign * fScaleX, m, xSign * m);
        } else {
          const waxH = Math.max(0.8, p.waxHeightCm);
          rig.spatialImage.candleSaucerMesh.position.set(0, p.candleBaseYCm - 0.15, 0);
          rig.spatialImage.candleWaxMesh.scale.set(1, waxH, 1);
          rig.spatialImage.candleWaxMesh.position.set(0, p.candleBaseYCm + waxH * 0.5, 0);
          rig.spatialImage.candleWickMesh.position.set(0, p.candleBaseYCm + waxH + 0.14, 0);
          rig.spatialImage.candleFlameGroup.position.set(0, p.candleBaseYCm + waxH, 0);
          const naturalScale = Math.min(2.6, Math.max(0.25, Math.abs(m)));
          const thicknessScale = naturalScale * (1 - flatBlend) + 0.08 * flatBlend;
          rig.spatialImage.group.position.set(
            p.lensXCm + xSign * spatialLocalX,
            p.lensOffsetYCm * (1 - m),
            0,
          );
          rig.spatialImage.group.scale.set(xSign * thicknessScale, m, xSign * m);
        }
      } else {
        rig.spatialImage.group.visible = false;
      }

      // Pinpoint image intersection marker removed to keep the optical bench visually clean
      rig.imagePointMarker.visible = false;

      // Reversibility ghost
      if (p.reversibilityGhostXCm !== null) {
        rig.reversibilityGhostGroup.visible = true;
        rig.reversibilityGhostGroup.position.set(p.lensXCm + xSign * p.reversibilityGhostXCm, p.lensOffsetYCm, 0);
      } else {
        rig.reversibilityGhostGroup.visible = false;
      }

      // Principal rays & light cone (shifted to lensXCm, mirrored along X when mirrorOpticalX is true)
      rig.raysGroup.position.x = p.lensXCm;
      rig.raysGroup.scale.x = xSign;
      rig.coneGroup.position.x = p.lensXCm;
      rig.coneGroup.scale.x = xSign;
      rig.blindZoneGroup.position.x = p.lensXCm;
      rig.blindZoneGroup.scale.x = xSign;
      rig.updateOcclusionBlindZone({
        occluderMode: p.occluderMode,
        occluderXCm: clampedOccX,
        occluderOffsetYCm: p.occluderOffsetYCm,
        lensRadiusCm: DEFAULT_LENS_RADIUS_CM,
        lensOffsetYCm: p.lensOffsetYCm,
        visible: p.showBlindZone !== false && !p.collimatedParallel,
      });
      const showRays =
        !p.rayAnimHidden &&
        (p.rayDisplayLevel === 1 || p.rayDisplayLevel === 2 || p.rayDisplayLevel === 4 || Boolean(p.reverseRays));
      const curAnimNonce = p.rayAnimNonce ?? 0;
      if (curAnimNonce !== lastRayAnimNonce) {
        lastRayAnimNonce = curAnimNonce;
        rayAnimProgress = 0;
        rayAnimPlaying = true;
      }
      if (p.rayAnimHidden) {
        rayAnimPlaying = false;
      }
      const activeAnimProgress = rayAnimPlaying ? rayAnimProgress : 1;
      const isLeftOneOccluder =
        p.occluderMode === 2 && !p.collimatedParallel && clampedOccX < -0.5 && clampedOccX > -p.objectDistanceCm + 0.5;
      const isOneShapeNonBacklight =
        p.occluderMode === 2 &&
        (p.sourceKind === 'f-led' || p.sourceKind === 'candle') &&
        !p.collimatedParallel;
      const isFocusedRealImage =
        !p.screenRemoved &&
        sol.imageType === 'real' &&
        sol.imageDistanceCm !== null &&
        Math.abs(p.screenDistanceCm - sol.imageDistanceCm) <= 0.15;
      const useOccluderEdgeMode = isLeftOneOccluder && p.sourceKind === 'uniform-disk';
      const isCandleProbeActive =
        Boolean(p.candleProbeEnabled) &&
        p.labMode === 'mode-a' &&
        p.sourceKind === 'candle' &&
        !p.collimatedParallel &&
        !useOccluderEdgeMode;
      const clampedProbeFrac = Math.max(0, Math.min(1, p.candleProbeFrac ?? 0.5));
      const probeOriginY = candleEval.flameBottomYCm + clampedProbeFrac * CANDLE_FLAME_HEIGHT_CM;
      const activeRayOriginY = isCandleProbeActive ? probeOriginY : tipY;
      rig.updateCandleProbeMarkers({
        visible: isCandleProbeActive,
        objectXCm: p.lensXCm - xSign * p.objectDistanceCm,
        flameBottomYCm: candleEval.flameBottomYCm,
        flameTopYCm: candleEval.flameTopYCm,
        probeYCm: probeOriginY,
        imagePoint:
          isCandleProbeActive &&
          sol.imageDistanceCm !== null &&
          sol.signedMagnification !== null &&
          Math.abs(sol.imageDistanceCm) <= SPATIAL_IMAGE_MAX_DIST_CM
            ? {
                x: p.lensXCm + xSign * sol.imageDistanceCm,
                y: p.lensOffsetYCm + sol.signedMagnification * (probeOriginY - p.lensOffsetYCm),
                isVirtual: sol.imageType === 'virtual',
              }
            : null,
      });
      const showCone = (p.rayDisplayLevel === 3 || p.rayDisplayLevel === 4) && !isOneShapeNonBacklight;
      const effectiveScreenX = p.screenRemoved ? BENCH_MAX_X_CM : p.screenDistanceCm;
      if (p.collimatedParallel) {
        rig.updateCollimatedRays(
          p.objectDistanceCm,
          DEFAULT_LENS_RADIUS_CM,
          p.lensOffsetYCm,
          p.focalLengthCm,
          effectiveScreenX,
          p.occluderMode,
          clampedOccX,
          p.occluderOffsetYCm,
          p.rayDisplayLevel,
        );
        rig.updateCollimatedBeam(
          DEFAULT_LENS_RADIUS_CM,
          p.lensOffsetYCm,
          p.focalLengthCm,
          effectiveScreenX,
          showCone,
          p.occluderMode,
          clampedOccX,
          p.occluderOffsetYCm,
        );
      } else if (useOccluderEdgeMode) {
        // Physically exact grazing-edge equivalent point B imaging rays (王耀强论文原理):
        // Uses valid special rays emitted by the actual source, falling back to real non-special rays when needed!
        const srcMinY =
          p.sourceKind === 'uniform-disk'
            ? p.sourceOffsetYCm - p.sourceDiameterCm * 0.5
            : p.sourceKind === 'candle'
              ? p.candleBaseYCm + p.waxHeightCm
              : 0.2 + fLedOffsetY;
        const srcMaxY =
          p.sourceKind === 'uniform-disk'
            ? p.sourceOffsetYCm + p.sourceDiameterCm * 0.5
            : p.sourceKind === 'candle'
              ? p.candleBaseYCm + p.waxHeightCm + CANDLE_FLAME_HEIGHT_CM
              : 3.35 + fLedOffsetY;
        rig.updateOccluderEdgeRays({
          objectDistanceCm: p.objectDistanceCm,
          srcMinYCm: srcMinY,
          srcMaxYCm: srcMaxY,
          occluderXCm: clampedOccX,
          edgeYCm: p.occluderOffsetYCm + ONE_OCCLUDER_SPEC.stemTopYCm,
          lensRadiusCm: DEFAULT_LENS_RADIUS_CM,
          lensOffsetYCm: p.lensOffsetYCm,
          focalLengthCm: p.focalLengthCm,
          screenXCm: effectiveScreenX,
          maxRays: p.rayDisplayLevel === 1 ? 2 : 3,
          visible: showRays,
        });
        rig.updateLightCone(
          p.objectDistanceCm,
          tipY,
          DEFAULT_LENS_RADIUS_CM,
          p.lensOffsetYCm,
          p.focalLengthCm,
          effectiveScreenX,
          showCone,
          p.occluderMode,
          clampedOccX,
          p.occluderOffsetYCm,
          p.sourceKind === 'uniform-disk' ? p.sourceDiameterCm * 0.5 : 0,
        );
      } else if (
        (p.sourceKind === 'point-bulb' && Math.abs(p.sourceOffsetYCm - p.lensOffsetYCm) <= 0.05) ||
        (isCandleProbeActive && Math.abs(activeRayOriginY - p.lensOffsetYCm) <= 0.08)
      ) {
        // On-axis point light source (or candle vertical-centerline probe passing through optical axis):
        // multi-ray fan + volumetric light cone showing exact convergence/parallel/divergence through the lens.
        const onAxisOriginY = isCandleProbeActive ? activeRayOriginY : p.sourceOffsetYCm;
        const fanRayCount: 3 | 5 = isCandleProbeActive && p.rayDisplayLevel === 1 ? 3 : 5;
        const fanRays = computePointSourceFanRays3D(
          p.focalLengthCm,
          p.objectDistanceCm,
          onAxisOriginY,
          p.lensOffsetYCm,
          DEFAULT_LENS_RADIUS_CM,
          BENCH_MAX_X_CM - p.lensXCm,
          fanRayCount,
        );
        rig.updatePointSourceRays({
          rays: fanRays,
          objectDistanceCm: p.objectDistanceCm,
          sourceYCm: onAxisOriginY,
          focalLengthCm: p.focalLengthCm,
          lensOffsetYCm: p.lensOffsetYCm,
          screenXCm: effectiveScreenX,
          screenOffsetYCm: p.screenOffsetYCm,
          occluderMode: p.occluderMode,
          occluderXCm: clampedOccX,
          occluderOffsetYCm: p.occluderOffsetYCm,
          visible: showRays,
          reverseRays: Boolean(p.reverseRays),
          animProgress: activeAnimProgress,
        });
        rig.updateLightCone(
          p.objectDistanceCm,
          onAxisOriginY,
          DEFAULT_LENS_RADIUS_CM,
          p.lensOffsetYCm,
          p.focalLengthCm,
          effectiveScreenX,
          showCone,
          p.occluderMode,
          clampedOccX,
          p.occluderOffsetYCm,
        );
      } else if (p.sourceKind === 'uniform-disk') {
        rig.updateExtendedDiskBoundaryRays({
          objectDistanceCm: p.objectDistanceCm,
          sourceYCm: p.sourceOffsetYCm,
          sourceRadiusCm: p.sourceDiameterCm * 0.5,
          lensRadiusCm: DEFAULT_LENS_RADIUS_CM,
          lensOffsetYCm: p.lensOffsetYCm,
          focalLengthCm: p.focalLengthCm,
          screenXCm: effectiveScreenX,
          occluderMode: p.occluderMode,
          occluderXCm: clampedOccX,
          occluderOffsetYCm: p.occluderOffsetYCm,
          visible: showRays,
          reverseRays: Boolean(p.reverseRays),
        });
        rig.updateLightCone(
          p.objectDistanceCm,
          tipY,
          DEFAULT_LENS_RADIUS_CM,
          p.lensOffsetYCm,
          p.focalLengthCm,
          effectiveScreenX,
          showCone,
          p.occluderMode,
          clampedOccX,
          p.occluderOffsetYCm,
          p.sourceDiameterCm * 0.5,
        );
      } else {
        const occState = {
          occluderMode: p.occluderMode,
          occluderXCm: clampedOccX,
          occluderOffsetYCm: p.occluderOffsetYCm,
          lensOffsetYCm: p.lensOffsetYCm,
        } as const;
        const buildClipped = (originY: number) => {
          const allRays = computeThreePrincipalRays3D(
            p.focalLengthCm,
            p.objectDistanceCm,
            originY,
            p.lensOffsetYCm,
            BENCH_MIN_X_CM - p.lensXCm,
            BENCH_MAX_X_CM - p.lensXCm,
            DEFAULT_LENS_RADIUS_CM,
            true,
          );
          const visibleRays =
            p.rayDisplayLevel === 1
              ? allRays.filter((r) => r.kind !== 'focal')
              : allRays;
          return clipPrincipalRaysAtOccluder(visibleRays, occState);
        };

        let chosenRays = buildClipped(activeRayOriginY);
        // When focused on real image behind a "1" occluder, rays pass through the circular hole off-axis
        // (left/right of the thin "1" stem at z=0), so test penetration against the hole aperture [-R, +R]
        // while keeping the ray origin fixed at activeRayOriginY and preserving
        // incident segments for rays blocked by the plate even when activeRayOriginY exceeds lens radius.
        if (isLeftOneOccluder && isOneShapeNonBacklight && isFocusedRealImage) {
          const allRays = computeThreePrincipalRays3D(
            p.focalLengthCm,
            p.objectDistanceCm,
            activeRayOriginY,
            p.lensOffsetYCm,
            BENCH_MIN_X_CM - p.lensXCm,
            BENCH_MAX_X_CM - p.lensXCm,
            DEFAULT_LENS_RADIUS_CM,
            true,
          );
          const visibleRays =
            p.rayDisplayLevel === 1 ? allRays.filter((r) => r.kind !== 'focal') : allRays;
          chosenRays = visibleRays.map((ray) => {
            const [p0, pHit] = ray.incident;
            const span = pHit.x - p0.x;
            if (clampedOccX >= p0.x - 1e-6 && clampedOccX < -0.01 && span > 1e-6) {
              const t = (clampedOccX - p0.x) / span;
              const yAtOcc = p0.y + t * (pHit.y - p0.y);
              const dyOcc = Math.abs(yAtOcc - p.occluderOffsetYCm);
              if (dyOcc > ONE_OCCLUDER_SPEC.holeRadiusCm && dyOcc <= ONE_OCCLUDER_SPEC.plateHalfHeightCm) {
                return {
                  kind: ray.kind,
                  incident: [p0, { x: clampedOccX, y: yAtOcc, z: 0 }] as const,
                  refracted: null,
                  virtualExtension: null,
                  focalGuideExtension: null,
                };
              }
            }
            return ray;
          });
        }

        rig.updatePrincipalRays(
          chosenRays,
          effectiveScreenX,
          isFrosted,
          showRays,
          p.screenOffsetYCm,
          Boolean(p.reverseRays),
          p.lensOffsetYCm,
          DEFAULT_LENS_RADIUS_CM,
          activeAnimProgress,
        );
        rig.updateLightCone(
          p.objectDistanceCm,
          activeRayOriginY,
          DEFAULT_LENS_RADIUS_CM,
          p.lensOffsetYCm,
          p.focalLengthCm,
          effectiveScreenX,
          showCone,
          p.occluderMode,
          clampedOccX,
          p.occluderOffsetYCm,
          0,
        );
      }

      // Update GPU shader uniforms (during active 3D drag or rapid slider scrub, temporarily cap
      // aperture samples at 48 for smooth 60 fps iGPU interaction, scheduling a full-sample refine pass after idle)
      const nowMs = performance.now();
      const isRapidParamBurst =
        !skipScreenDirtyInRayAnim &&
        activeDrag === null &&
        lastParamUpdateMs > 0 &&
        nowMs - lastParamUpdateMs < 150;
      if (!skipScreenDirtyInRayAnim) {
        lastParamUpdateMs = nowMs;
      }
      const baseSamples = TIER_SAMPLE_COUNT[currentTier];
      const useInteractiveDownsample = activeDrag !== null || isRapidParamBurst;
      const sampleCount = useInteractiveDownsample ? Math.min(baseSamples, 48) : baseSamples;
      if (isRapidParamBurst && sampleCount < baseSamples) {
        if (refineScreenTimer !== null) {
          clearTimeout(refineScreenTimer);
        }
        refineScreenTimer = setTimeout(() => {
          refineScreenTimer = null;
          if (isDisposed || activeDrag !== null) return;
          syncScreenShaderTier();
          loop.requestFrame();
        }, 160);
      } else if (!useInteractiveDownsample && refineScreenTimer !== null) {
        clearTimeout(refineScreenTimer);
        refineScreenTimer = null;
      }
      screenMat.uniforms.uFocalLength!.value = p.focalLengthCm;
      screenMat.uniforms.uObjectDistance!.value = p.objectDistanceCm;
      screenMat.uniforms.uScreenX!.value = p.screenDistanceCm;
      screenMat.uniforms.uScreenOffsetY!.value = p.screenOffsetYCm;
      screenMat.uniforms.uLensRadius!.value = DEFAULT_LENS_RADIUS_CM;
      screenMat.uniforms.uLensOffsetY!.value = p.lensOffsetYCm;
      screenMat.uniforms.uSourceKind!.value =
        p.sourceKind === 'f-led'
          ? 0
          : p.sourceKind === 'candle'
            ? 1
            : p.sourceKind === 'point-bulb'
              ? 3
              : 2;
      screenMat.uniforms.uSourceRadius!.value = p.sourceDiameterCm * 0.5;
      screenMat.uniforms.uSourceOffsetY!.value =
        p.sourceKind === 'f-led'
          ? fLedOffsetY
          : p.sourceKind === 'uniform-disk' || p.sourceKind === 'point-bulb'
            ? p.sourceOffsetYCm
            : 0;
      screenMat.uniforms.uCollimated!.value = p.collimatedParallel ? 1 : 0;
      screenMat.uniforms.uOccluderMode!.value = p.occluderMode;
      screenMat.uniforms.uOccluderX!.value = clampedOccX;
      screenMat.uniforms.uOccluderOffsetY!.value = p.occluderOffsetYCm;
      screenMat.uniforms.uSamples!.value = sampleCount;
      screenMat.uniforms.uIsFrosted!.value = isFrosted ? 1 : 0;
      screenMat.uniforms.uIsBlackScreen!.value = isBlackScreen ? 1 : 0;
      screenMat.uniforms.uLod!.value = computeGpuSourceLod(
        p.objectDistanceCm,
        p.focalLengthCm,
        p.screenDistanceCm,
        DEFAULT_LENS_RADIUS_CM,
        sampleCount,
      );
      if (p.sourceKind === 'candle') {
        const candleBottomY = p.candleBaseYCm + p.waxHeightCm;
        screenMat.uniforms.uCandleBottomY!.value = candleBottomY;
        if (Math.abs(candleBottomY - lastCandleBottomY) > 1e-4) {
          lastCandleBottomY = candleBottomY;
          updateCandleSourceTexture(candleTex, 0, candleBottomY, CANDLE_FLAME_HEIGHT_CM);
        }
      } else {
        screenMat.uniforms.uCandleSwayZ!.value = 0;
      }
      rig.setCandleLightEnabled(!p.collimatedParallel && p.sourceKind === 'candle');
      rig.setSourceLocalLight(
        p.collimatedParallel ? 'none' : p.sourceKind,
        p.sourceKind === 'f-led' ? fLedOffsetY : p.sourceOffsetYCm,
      );
      rig.setCarriageShadowPositions([
        { x: p.lensXCm - xSign * p.objectDistanceCm, visible: rig.sourceAssembly.group.visible && rig.sourceAssembly.carriageGroup.visible },
        { x: p.lensXCm, visible: !useEyeLensModel },
        { x: p.lensXCm + xSign * p.screenDistanceCm, visible: rig.screenAssembly.group.visible },
        { x: p.lensXCm + xSign * clampedOccX, visible: rig.occluderAssembly.carriageGroup.visible },
      ]);
      screenMat.uniforms.uSourceTex!.value = p.sourceKind === 'candle' ? candleTex : fLedTex;
      if (!skipScreenDirtyInRayAnim) {
        screenDirty = true;
        if (renderer.shadowMap.enabled) {
          renderer.shadowMap.needsUpdate = true;
        }
      }
      } finally {
        checkDragStillValid?.(modeChanged);
      }
    };

    let skipScreenDirtyInRayAnim = false;
    let lastSyncedMirrorX = Boolean(propsRef.current.mirrorOpticalX);
    const syncSceneFromProps = () => {
      const p = propsRef.current;
      const modeChanged = p.labMode !== lastSyncedLabMode;
      const mirrorChanged = Boolean(p.mirrorOpticalX) !== lastSyncedMirrorX;
      lastSyncedLabMode = p.labMode;
      lastSyncedMirrorX = Boolean(p.mirrorOpticalX);
      if (modeChanged) {
        if (rayAnimPlaying) {
          rayAnimPlaying = false;
          rayAnimProgress = 1;
        }
        candleTiltSpring.reset(
          p.lensXCm - (p.mirrorOpticalX ? -1 : 1) * p.objectDistanceCm,
        );
      } else if (mirrorChanged) {
        candleTiltSpring.reset(
          p.lensXCm - (p.mirrorOpticalX ? -1 : 1) * p.objectDistanceCm,
        );
      }
      const immediateBase =
        modeChanged ||
        activeDrag !== null ||
        Boolean(p.isSplitPane) ||
        prefersReducedMotion();
      railMotion.setTargets(readRailTargets(p), immediateBase || p.labMode === 'mode-c' || p.labMode === 'mode-d');
      const prevC = modeCDampener.getCurrent();
      const nextC = readModeCTargets(p);
      const glassesSignFlipped =
        prevC.eyeGlassesFocalCm * nextC.eyeGlassesFocalCm <= 0 ||
        prevC.eyeViewGlassesFocalCm * nextC.eyeViewGlassesFocalCm <= 0;
      modeCDampener.setTargets(nextC, immediateBase || p.labMode !== 'mode-c' || glassesSignFlipped);
      modeDDampener.setTargets({ thickLensRadiusCm: p.thickLensRadiusCm }, immediateBase || p.labMode !== 'mode-d');
      if (p.labMode === 'mode-c' || p.labMode === 'mode-d' || p.labMode === 'mode-b') {
        rig.setCandleLightEnabled(false);
        rig.setSourceLocalLight('none');
      }
      const curRail = railMotion.getCurrent();
      const curC = modeCDampener.getCurrent();
      const curD = modeDDampener.getCurrent();
      syncSceneWithParams({ ...p, ...curRail, ...curC, ...curD }, modeChanged);
    };

    syncSceneRef.current = syncSceneFromProps;

    let isApplyingExternalPose = false;
    const applyCameraPoseRef = (
      pos: [number, number, number],
      target: [number, number, number],
      smooth = false,
    ) => {
      if (smooth && !propsRef.current.isSplitPane && !prefersReducedMotion()) {
        cameraMotion.setGoal(
          [camera.position.x, camera.position.y, camera.position.z],
          [controls.target.x, controls.target.y, controls.target.z],
          camera.fov,
          pos,
          target,
          camera.fov,
          false,
        );
        loop.requestFrame();
        return;
      }
      cameraMotion.cancel();
      const prevDamping = controls.enableDamping;
      isApplyingExternalPose = true;
      try {
        controls.enableDamping = false;
        camera.position.set(pos[0], pos[1], pos[2]);
        controls.target.set(target[0], target[1], target[2]);
        controls.update();
      } finally {
        controls.enableDamping = prevDamping;
        isApplyingExternalPose = false;
      }
      loop.requestFrame();
    };

    applyCameraPresetRef.current = (preset: ConvexLensCameraPreset) => {
      const p = propsRef.current;
      const cfg = CAMERA_PRESETS[preset];
      const targetFov = preset === 'eye-lab' ? 14 : p.isSplitPane ? 34 : 35;
      controls.minDistance = preset === 'mode-b-eye' ? 3.5 : 6;
      controls.maxDistance = preset === 'eye-lab' ? 220 : 145;
      const xSign = p.mirrorOpticalX ? -1 : 1;
      const screenAbsX = p.lensXCm + xSign * p.screenDistanceCm;
      let goalPos: [number, number, number] = [...cfg.pos];
      let goalTarget: [number, number, number] = [...cfg.target];
      if (preset === 'screen-rear') {
        goalPos = [screenAbsX + xSign * 26, 3 + p.screenOffsetYCm, 16];
        goalTarget = [screenAbsX, p.screenOffsetYCm, 0];
      } else if (preset === 'mode-b-eye') {
        goalPos = [p.lensXCm + 1.05 - 2.4, p.lensOffsetYCm + 0.45, 4.15];
        goalTarget = [p.lensXCm + 1.05, p.lensOffsetYCm, 0];
      } else if (p.isSplitPane && (preset === 'side-2d' || preset === 'studio')) {
        if (preset === 'side-2d') {
          goalPos = [0, -2.0, 106];
          goalTarget = [0, -2.0, 0];
        } else {
          goalPos = [0, 3.0, 88];
          goalTarget = [0, -5.5, 0];
        }
      }
      const immediate = Boolean(p.isSplitPane) || prefersReducedMotion();
      cameraMotion.setGoal(
        [camera.position.x, camera.position.y, camera.position.z],
        [controls.target.x, controls.target.y, controls.target.z],
        camera.fov,
        goalPos,
        goalTarget,
        targetFov,
        immediate,
      );
      if (immediate) {
        if (Math.abs(camera.fov - targetFov) > 0.1) {
          camera.fov = targetFov;
          camera.updateProjectionMatrix();
        }
        applyCameraPoseRef(goalPos, goalTarget);
      } else {
        loop.requestFrame();
      }
    };

    // 3D Direct Raycast Dragging with automatic horizontal/vertical axis lock so horizontal sliding never drifts Y!
    const dragPlane = new Plane(new Vector3(0, 0, 1), 0);
    const camDirVec = new Vector3();
    const dragHitPoint = new Vector3();
    let activeDrag:
      | 'source'
      | 'lens'
      | 'screen'
      | 'occluder'
      | 'eye-view-eye'
      | 'eye-view-object'
      | 'eye-view-glasses'
      | null = null;
    let dragAxis: 'none' | 'x' | 'y' | 'xy' = 'none';
    let dragStartHitX = 0;
    let dragStartHitY = 0;
    let dragStartValX = 0;
    let dragStartValY = 0;
    let dragOffsetX = 0;
    let dragOffsetY = 0;

    // Stateful hysteresis + smooth-release snappers for every dragged degree of freedom
    const uSnapper = createStickySnapper({ enterRadius: 0.25, exitRadius: 0.48, blendRadius: 1.15 });
    const eyeObjUSnapper = createStickySnapper({ enterRadius: 0.25, exitRadius: 0.48, blendRadius: 1.15 });
    const pointSourceYSnapper = createStickySnapper({ enterRadius: 0.20, exitRadius: 0.40, blendRadius: 0.95 });
    const sourceYSnapper = createStickySnapper({ enterRadius: 0.16, exitRadius: 0.34, blendRadius: 0.85 });
    const lensXSnapper = createStickySnapper({ enterRadius: 0.22, exitRadius: 0.42, blendRadius: 1.00 });
    const lensYSnapper = createStickySnapper({ enterRadius: 0.16, exitRadius: 0.34, blendRadius: 0.85 });
    const screenXSnapper = createStickySnapper({ enterRadius: 0.28, exitRadius: 0.52, blendRadius: 1.25 });
    const screenYSnapper = createStickySnapper({ enterRadius: 0.16, exitRadius: 0.34, blendRadius: 0.85 });
    const occXSnapper = createStickySnapper({ enterRadius: 0.2, exitRadius: 0.38, blendRadius: 0.85 });
    const occYSnapper = createStickySnapper({ enterRadius: 0.16, exitRadius: 0.34, blendRadius: 0.85 });
    const allSnappers = [
      uSnapper,
      eyeObjUSnapper,
      pointSourceYSnapper,
      sourceYSnapper,
      lensXSnapper,
      lensYSnapper,
      screenXSnapper,
      screenYSnapper,
      occXSnapper,
      occYSnapper,
    ];

    type DragTargetKind =
      | 'source'
      | 'lens'
      | 'screen'
      | 'occluder'
      | 'eye-view-eye'
      | 'eye-view-object'
      | 'eye-view-glasses';

    const getDraggableEntries = (): Array<{ root: Object3D; kind: DragTargetKind }> => {
      const mode = propsRef.current.labMode;
      if (mode === 'mode-b') {
        return [
          ...(modeBRig ? [{ root: modeBRig.objectGroup, kind: 'source' as const }] : []),
          { root: rig.lensAssembly.group, kind: 'lens' },
        ];
      }
      if (mode === 'mode-a') {
        return [
          ...(rig.occluderAssembly.group.visible ? [{ root: rig.occluderAssembly.group, kind: 'occluder' as const }] : []),
          ...(!propsRef.current.collimatedParallel ? [{ root: rig.sourceAssembly.group, kind: 'source' as const }] : []),
          { root: rig.lensAssembly.group, kind: 'lens' as const },
          ...(!propsRef.current.screenRemoved ? [{ root: rig.screenAssembly.group, kind: 'screen' as const }] : []),
        ];
      }
      if (mode === 'mode-c' && propsRef.current.eyeSubMode === 'view-lens' && eyeViewingRig) {
        return [
          ...(propsRef.current.eyeViewGlassesEnabled && eyeViewingRig.glassesDragHitbox.parent
            ? [{ root: eyeViewingRig.glassesDragHitbox.parent, kind: 'eye-view-glasses' as const }]
            : []),
          ...(eyeViewingRig.eyeDragHitbox.parent
            ? [{ root: eyeViewingRig.eyeDragHitbox.parent, kind: 'eye-view-eye' as const }]
            : []),
          ...(eyeViewingRig.objectDragHitbox.parent
            ? [{ root: eyeViewingRig.objectDragHitbox.parent, kind: 'eye-view-object' as const }]
            : []),
        ];
      }
      return [];
    };

    const isObjectChainVisible = (obj: Object3D): boolean => {
      let cur: Object3D | null = obj;
      while (cur) {
        if (!cur.visible) return false;
        cur = cur.parent;
      }
      return true;
    };

    const isVisibleSolidMesh = (obj: Object3D): boolean => {
      if (!(obj instanceof Mesh)) return false;
      if (obj.userData.dragTarget) return false;
      const mat = Array.isArray(obj.material) ? obj.material[0] : obj.material;
      if (mat && 'visible' in mat && mat.visible === false) return false;
      if (mat && 'opacity' in mat && mat.transparent && mat.opacity === 0) return false;
      return true;
    };

    const pickDraggableTarget = (raycaster: Raycaster): { kind: DragTargetKind; point: Vector3 } | null => {
      const entries = getDraggableEntries();
      if (entries.length === 0) return null;
      const hits = raycaster.intersectObjects(
        entries.map((e) => e.root),
        true,
      );
      if (hits.length === 0) return null;

      const resolveKind = (obj: Object3D): DragTargetKind | null => {
        let cur: Object3D | null = obj;
        while (cur) {
          for (const entry of entries) {
            if (cur === entry.root) return entry.kind;
          }
          cur = cur.parent;
        }
        return null;
      };

      let fallbackHit: { kind: DragTargetKind; point: Vector3 } | null = null;
      for (const hit of hits) {
        if (!(hit.object instanceof Mesh)) continue;
        if (!isObjectChainVisible(hit.object)) continue;
        const kind = resolveKind(hit.object);
        if (!kind) continue;
        if (isVisibleSolidMesh(hit.object)) {
          return { kind, point: hit.point };
        }
        if (!fallbackHit) {
          fallbackHit = { kind, point: hit.point };
        }
      }
      return fallbackHit;
    };

    const computeClampedOccX = (p: ConvexLensCanvasProps): number => {
      if (p.occluderMode === 2) {
        return Math.max(
          p.collimatedParallel ? BENCH_MIN_X_CM + 2 : -p.objectDistanceCm + 1.5,
          Math.min(p.screenDistanceCm - 1.5, p.occluderXCm),
        );
      }
      if (p.occluderMode === 1) {
        return Math.max(-p.objectDistanceCm + 1.5, Math.min(0, p.occluderXCm));
      }
      return p.occluderXCm;
    };

    const intersectDragPlaneSafely = (raycaster: Raycaster): boolean => {
      if (Math.abs(raycaster.ray.direction.dot(dragPlane.normal)) < 0.08) return false;
      if (!raycaster.ray.intersectPlane(dragPlane, dragHitPoint)) return false;
      if (
        !Number.isFinite(dragHitPoint.x) ||
        !Number.isFinite(dragHitPoint.y) ||
        Math.abs(dragHitPoint.x) > 200 ||
        Math.abs(dragHitPoint.y) > 200
      ) {
        return false;
      }
      return true;
    };

    const dragController = createThreePointerDragController(canvas, camera, controls, {
      onHover: (raycaster) => Boolean(pickDraggableTarget(raycaster)),
      onPick: (raycaster) => {
        const picked = pickDraggableTarget(raycaster);
        if (!picked) return false;
        computeAdaptiveDragPlane(camera, picked.point, dragPlane, {
          anchorZZeroForFrontView: true,
          tmpCamDir: camDirVec,
        });
        // Abort drag cleanly if camera ray is nearly parallel to dragPlane (prevents end-on fly-out / teleport)
        if (!intersectDragPlaneSafely(raycaster)) return false;

        const kind = picked.kind;
        activeDrag = kind;
        dragAxis = kind === 'eye-view-eye' || kind === 'eye-view-object' || kind === 'eye-view-glasses' ? 'x' : 'none';

        const p = propsRef.current;
        const xSign = p.mirrorOpticalX ? -1 : 1;
        const curX =
          kind === 'eye-view-eye'
            ? (p.eyeViewEyeX ?? 10)
            : kind === 'eye-view-object'
              ? -(p.eyeViewObjU ?? 20)
              : kind === 'eye-view-glasses'
                ? (p.eyeViewGlassesX ?? Math.max(1.5, (p.eyeViewEyeX ?? 10) - 3.0))
                : kind === 'source'
                  ? p.lensXCm - xSign * p.objectDistanceCm
                  : kind === 'lens'
                    ? p.lensXCm
                    : kind === 'screen'
                      ? p.lensXCm + xSign * p.screenDistanceCm
                      : p.lensXCm + xSign * computeClampedOccX(p);
        const curY =
          kind === 'eye-view-eye' || kind === 'eye-view-object' || kind === 'eye-view-glasses'
            ? 0
            : kind === 'source'
              ? p.sourceKind === 'candle'
                ? p.candleBaseYCm
                : p.sourceOffsetYCm
              : kind === 'lens'
                ? p.lensOffsetYCm
                : kind === 'screen'
                  ? p.screenOffsetYCm
                  : p.occluderOffsetYCm;
        dragStartHitX = dragHitPoint.x;
        dragStartHitY = dragHitPoint.y;
        dragStartValX = curX;
        dragStartValY = curY;
        dragOffsetX = curX - dragHitPoint.x;
        dragOffsetY = curY - dragHitPoint.y;

        for (const s of allSnappers) s.reset();
        if (kind === 'eye-view-object') {
          const f = p.eyeViewLensF ?? 10;
          eyeObjUSnapper.prime(p.eyeViewObjU ?? 20, [f, 2 * f]);
        } else if (kind === 'source') {
          const sphereModeB = p.labMode === 'mode-b' && p.modeBObject === 'sphere';
          const modeBNPrime = sphereModeB && p.focalLengthCm <= 2.2 ? EYE_N_VITREOUS : 1;
          const baseMinU =
            p.labMode === 'mode-b'
              ? getModeBMinObjectDistanceCm(p.modeBObject, p.focalLengthCm)
              : MIN_OBJECT_DISTANCE_CM;
          const minU = Math.max(baseMinU, p.minObjectDistanceCm ?? baseMinU);
          const uTargets = sphereModeB
            ? getSphereSnapTargets(p.focalLengthCm, SPHERE_RADIUS_CM, modeBNPrime, minU)
            : [p.focalLengthCm, 2 * p.focalLengthCm];
          uSnapper.prime(p.objectDistanceCm, uTargets);
          if (p.sourceKind === 'candle') {
            const waxH = p.waxHeightCm ?? 5.0;
            const alignedBaseY = p.lensOffsetYCm - (waxH + CANDLE_FLAME_HEIGHT_CM * 0.5);
            sourceYSnapper.prime(p.candleBaseYCm ?? alignedBaseY, [alignedBaseY]);
          } else if (p.sourceKind === 'point-bulb') {
            pointSourceYSnapper.prime(p.sourceOffsetYCm, [p.lensOffsetYCm]);
          } else {
            sourceYSnapper.prime(p.sourceOffsetYCm, [0]);
          }
        } else if (kind === 'lens') {
          lensXSnapper.prime(p.lensXCm, [0]);
          lensYSnapper.prime(p.lensOffsetYCm, [0]);
        } else if (kind === 'screen') {
          const sol = solveThinLensParaxial(p.focalLengthCm, p.objectDistanceCm);
          const screenTargets =
            sol.imageType === 'real' && sol.imageDistanceCm !== null ? [sol.imageDistanceCm] : [];
          screenXSnapper.prime(p.screenDistanceCm, screenTargets);
          screenYSnapper.prime(p.screenOffsetYCm, [0]);
        } else if (kind === 'occluder') {
          occXSnapper.prime(computeClampedOccX(p), p.occluderMode === 1 ? [0] : []);
          occYSnapper.prime(p.occluderOffsetYCm, [0]);
        }
        return true;
      },
      onMove: (raycaster) => {
        if (!activeDrag || !intersectDragPlaneSafely(raycaster)) return;

      const p = propsRef.current;
      const dx = Math.abs(dragHitPoint.x - dragStartHitX);
      const dy = Math.abs(dragHitPoint.y - dragStartHitY);
      if (dragAxis === 'none') {
        if (p.labMode === 'mode-b') {
          // Mode B moves smoothly along the optical rail immediately with zero vertical-lock hesitation
          dragAxis = 'x';
        } else if (p.labMode === 'mode-a' && activeDrag === 'source' && p.sourceKind === 'point-bulb') {
          // Floating point light source moves freely in 2D (horizontal & vertical)
          dragAxis = 'xy';
        } else if (Math.hypot(dx, dy) > 0.45) {
          // Prefer horizontal sliding along the rail unless user drags vertically
          const verticalRatio = activeDrag === 'source' ? 1.15 : 1.55;
          dragAxis = dy > dx * verticalRatio ? 'y' : 'x';
        }
      }
      if (dragAxis === 'none') return;

      const rawX = dragAxis === 'x' || dragAxis === 'xy' ? dragHitPoint.x + dragOffsetX : dragStartValX;
      const rawY = dragAxis === 'y' || dragAxis === 'xy' ? dragHitPoint.y + dragOffsetY : dragStartValY;
      const xSign = p.mirrorOpticalX ? -1 : 1;

      if (activeDrag === 'eye-view-eye') {
        const minEyeX = p.eyeViewGlassesEnabled
          ? Math.max(3, (p.eyeViewGlassesX ?? 1.7) + 1.4)
          : 3;
        const nextEyeX = Math.max(minEyeX, Math.min(50, rawX));
        p.onDragEyeViewX?.(Number(nextEyeX.toFixed(1)));
      } else if (activeDrag === 'eye-view-glasses') {
        const maxGlassesX = Math.max(1.7, (p.eyeViewEyeX ?? 10) - 1.4);
        const nextGlassesX = Math.max(1.7, Math.min(maxGlassesX, rawX));
        p.onDragEyeViewGlassesX?.(Number(nextGlassesX.toFixed(1)));
      } else if (activeDrag === 'eye-view-object') {
        const f = p.eyeViewLensF ?? 10;
        const rawU = Math.max(4, Math.min(35, -rawX));
        const snappedU = eyeObjUSnapper.step(rawU, [f, 2 * f]);
        p.onDragEyeViewObjU?.(Number(Math.max(4, Math.min(35, snappedU)).toFixed(1)));
      } else if (activeDrag === 'source') {
        if (dragAxis === 'x' || dragAxis === 'xy') {
          const baseMinU =
            p.labMode === 'mode-b'
              ? getModeBMinObjectDistanceCm(p.modeBObject, p.focalLengthCm)
              : MIN_OBJECT_DISTANCE_CM;
          const minU = Math.max(baseMinU, p.minObjectDistanceCm ?? baseMinU);
          // Keep dragged object inside the physical optical bench rail bounds
          const railMaxU =
            xSign > 0
              ? p.lensXCm - (BENCH_MIN_X_CM + 2)
              : BENCH_MAX_X_CM - 2 - p.lensXCm;
          const maxU = Math.max(minU, Math.min(MAX_OBJECT_DISTANCE_CM, railMaxU));
          const rawDist = xSign * (p.lensXCm - rawX);
          const rawU = Math.max(minU, Math.min(maxU, rawDist));
          const sphereModeB = p.labMode === 'mode-b' && p.modeBObject === 'sphere';
          const modeBNPrime = sphereModeB && p.focalLengthCm <= 2.2 ? EYE_N_VITREOUS : 1;
          const uTargets = sphereModeB
            ? getSphereSnapTargets(p.focalLengthCm, SPHERE_RADIUS_CM, modeBNPrime, minU)
            : [p.focalLengthCm, 2 * p.focalLengthCm];
          const snappedU = uSnapper.step(rawU, uTargets);
          const clampedU = Math.max(minU, Math.min(maxU, snappedU));
          const hitExactTarget = uTargets.some((t) => Math.abs(clampedU - t) < 1e-4);
          if (hitExactTarget) {
            emitSnapPulse(`u_${clampedU.toFixed(2)}`, p.lensXCm - xSign * clampedU, p.lensOffsetYCm, 0xf59e0b);
          } else {
            lastSnapKey = '';
          }
          p.onDragObjectDistance?.(
            hitExactTarget ? Number(clampedU.toFixed(5)) : Number(clampedU.toFixed(1)),
          );
        }
        if ((dragAxis === 'y' || dragAxis === 'xy') && p.labMode === 'mode-a') {
          if (p.sourceKind === 'candle') {
            const nextBaseY = Math.max(-7.3, Math.min(8.0, rawY));
            const waxH = p.waxHeightCm ?? 5.0;
            const alignedBaseY = p.lensOffsetYCm - (waxH + CANDLE_FLAME_HEIGHT_CM * 0.5);
            const snappedBaseY = sourceYSnapper.step(nextBaseY, [alignedBaseY]);
            const hitAligned = Math.abs(snappedBaseY - alignedBaseY) < 1e-4;
            p.onDragCandleBaseY?.(
              hitAligned ? Number(snappedBaseY.toFixed(3)) : Number(snappedBaseY.toFixed(1)),
            );
          } else if (p.sourceKind === 'point-bulb') {
            const nextY = Math.max(-8.8, Math.min(20.0, rawY));
            const snappedY = pointSourceYSnapper.step(nextY, [p.lensOffsetYCm]);
            p.onDragSourceOffsetY?.(Number(snappedY.toFixed(1)));
          } else {
            // Keep F-LED housing bottom (-1.48 + fLedOffsetY) or uniform-disk bottom (-r + offsetY) cleanly above carriage top (-7.7)
            const alignOffset = p.fLedAlign === 'center-axis' ? -1.775 : 0;
            const minOffsetY =
              p.sourceKind === 'uniform-disk'
                ? -7.5 + (p.sourceDiameterCm ?? 12) * 0.5
                : -6.0 - alignOffset;
            const nextY = Math.max(minOffsetY, Math.min(20.0, rawY));
            const snappedY = sourceYSnapper.step(nextY, [0]);
            p.onDragSourceOffsetY?.(Number(snappedY.toFixed(1)));
          }
        }
      } else if (activeDrag === 'lens') {
        const freeRail = p.labMode === 'mode-b' || (p.labMode === 'mode-a' && Boolean(p.screenRemoved) && !p.isSplitPane);
        const railMinX = freeRail ? BENCH_MIN_X_CM + 12 : -20;
        const railMaxX = freeRail ? BENCH_MAX_X_CM - 12 : 20;
        const clampedWorldX = Math.max(railMinX, Math.min(railMaxX, rawX));
        const snappedWorldX = lensXSnapper.step(clampedWorldX, [0]);
        const nextLensX =
          dragAxis === 'x'
            ? Number(snappedWorldX.toFixed(1))
            : Number(p.lensXCm.toFixed(1));
        const nextLensY =
          dragAxis === 'y'
            ? Number(lensYSnapper.step(Math.max(-3.0, Math.min(3.0, rawY)), [0]).toFixed(1))
            : p.lensOffsetYCm;
        p.onDragLensPosition?.(nextLensX, nextLensY);
      } else if (activeDrag === 'screen') {
        if (dragAxis === 'x') {
          const railMaxScreen =
            xSign > 0
              ? BENCH_MAX_X_CM - 2 - p.lensXCm
              : p.lensXCm - (BENCH_MIN_X_CM + 2);
          const maxScreenDist = Math.max(
            MIN_SCREEN_DISTANCE_CM,
            Math.min(MAX_SCREEN_DISTANCE_CM, railMaxScreen),
          );
          const rawDist = xSign * (rawX - p.lensXCm);
          const clampedDist = Math.max(MIN_SCREEN_DISTANCE_CM, Math.min(maxScreenDist, rawDist));
          const sol = solveThinLensParaxial(p.focalLengthCm, p.objectDistanceCm);
          const screenTargets =
            sol.imageType === 'real' && sol.imageDistanceCm !== null ? [sol.imageDistanceCm] : [];
          const snappedDist = screenXSnapper.step(clampedDist, screenTargets);
          const clampedDistOut = Math.max(
            MIN_SCREEN_DISTANCE_CM,
            Math.min(maxScreenDist, snappedDist),
          );
          const hitExactScreen = screenTargets.some((t) => Math.abs(clampedDistOut - t) < 1e-4);
          if (hitExactScreen) {
            emitSnapPulse(`s_${clampedDistOut.toFixed(2)}`, p.lensXCm + xSign * clampedDistOut, p.lensOffsetYCm, 0x10b981);
          } else {
            lastSnapKey = '';
          }
          p.onDragScreenDistance?.(
            hitExactScreen ? Number(clampedDistOut.toFixed(4)) : Number(clampedDistOut.toFixed(1)),
          );
        } else {
          const nextScreenY = Math.max(-1.0, Math.min(3.5, rawY));
          p.onDragScreenOffsetY?.(Number(screenYSnapper.step(nextScreenY, [0]).toFixed(1)));
        }
      } else if (activeDrag === 'occluder') {
        if (dragAxis === 'x') {
          const relX = xSign * (rawX - p.lensXCm);
          const minOccX =
            p.occluderMode === 2
              ? p.collimatedParallel
                ? BENCH_MIN_X_CM + 2
                : -p.objectDistanceCm + 1.5
              : -p.objectDistanceCm + 1.5;
          const maxOccX = p.occluderMode === 2 ? p.screenDistanceCm - 1.5 : 0;
          const clampedOcc = Math.max(minOccX, Math.min(maxOccX, relX));
          const snappedOccX =
            p.occluderMode === 1 ? occXSnapper.step(clampedOcc, [0]) : clampedOcc;
          p.onDragOccluderX?.(Number(Math.max(minOccX, Math.min(maxOccX, snappedOccX)).toFixed(1)));
        } else if (p.occluderMode === 1) {
          const clampedCutY = Math.max(-6.5, Math.min(5.5, rawY));
          p.onDragOccluderOffsetY?.(Number(occYSnapper.step(clampedCutY, [0]).toFixed(2)));
        } else {
          const clampedOneY = Math.max(-3.5, Math.min(3.5, rawY));
          p.onDragOccluderOffsetY?.(Number(occYSnapper.step(clampedOneY, [0]).toFixed(1)));
        }
      }
      },
      onEnd: () => {
        if (!activeDrag) return;
        for (const s of allSnappers) s.reset();
        lastSnapKey = '';
        activeDrag = null;
        dragAxis = 'none';
        // Restore full aperture-integration sample quality immediately on drag release
        syncScreenShaderTier();
        loop.requestFrame();
      },
    });

    checkDragStillValid = (modeChanged: boolean) => {
      if (!activeDrag) return;
      if (modeChanged) {
        dragController.reset(true);
        return;
      }
      const p = propsRef.current;
      const stillValid =
        (activeDrag === 'source' &&
          ((p.labMode === 'mode-a' && rig.sourceAssembly.group.visible) || p.labMode === 'mode-b')) ||
        (activeDrag === 'lens' && (p.labMode === 'mode-a' || p.labMode === 'mode-b')) ||
        (activeDrag === 'screen' && p.labMode === 'mode-a' && rig.screenAssembly.group.visible) ||
        (activeDrag === 'occluder' && p.labMode === 'mode-a' && rig.occluderAssembly.group.visible) ||
        ((activeDrag === 'eye-view-eye' ||
          activeDrag === 'eye-view-object' ||
          (activeDrag === 'eye-view-glasses' && Boolean(p.eyeViewGlassesEnabled))) &&
          p.labMode === 'mode-c' &&
          p.eyeSubMode === 'view-lens');
      if (!stillValid) {
        dragController.reset(true);
      }
    };

    let lastFrameTs = 0;
    let wasAnimating = false;
    const rendererLogicalSize = new Vector2();
    const loop = createSafeFrameLoop((now) => {
      if (document.hidden || isContextLost || container.clientWidth <= 0 || container.clientHeight <= 0) {
        lastFrameTs = 0;
        wasAnimating = false;
        return false;
      }
      const prevFrameTs = lastFrameTs;
      // Only feed continuous animation frame intervals into QualityGovernor (never idle on-demand gaps!)
      if (wasAnimating && prevFrameTs > 0) {
        governor.recordFrameDuration(now - prevFrameTs);
      }
      lastFrameTs = now;

      const p = propsRef.current;
      const rawDt = prevFrameTs > 0 ? (now - prevFrameTs) / 1000 : 1 / 60;
      const dtSec = rawDt > 0 ? Math.min(0.05, rawDt) : 1 / 60;
      let keepAnimating = false;

      // Advance critically-damped camera glide when transitioning presets
      if (cameraMotion.isActive()) {
        const camStep = cameraMotion.step(dtSec);
        isApplyingExternalPose = true;
        try {
          camera.position.set(camStep.pos[0], camStep.pos[1], camStep.pos[2]);
          controls.target.set(camStep.target[0], camStep.target[1], camStep.target[2]);
          if (Math.abs(camera.fov - camStep.fov) > 0.03) {
            camera.fov = camStep.fov;
            camera.updateProjectionMatrix();
          }
          controls.update();
        } finally {
          isApplyingExternalPose = false;
        }
        if (camStep.active) keepAnimating = true;
      }

      // Advance critically-damped rail carriage glide (X + Y + waxHeight) & Mode C/D smooth param transitions
      const railAnimating = railMotion.isAnimating();
      const modeCAnimating = p.labMode === 'mode-c' && modeCDampener.isAnimating();
      const modeDAnimating = p.labMode === 'mode-d' && modeDDampener.isAnimating();
      if (railAnimating || modeCAnimating || modeDAnimating) {
        const curRail = railAnimating ? railMotion.step(dtSec) : railMotion.getCurrent();
        const curC = modeCAnimating ? modeCDampener.step(dtSec) : modeCDampener.getCurrent();
        const curD = modeDAnimating ? modeDDampener.step(dtSec) : modeDDampener.getCurrent();
        syncSceneWithParams({ ...p, ...curRail, ...curC, ...curD }, false);
        if (railMotion.isAnimating() || modeCDampener.isAnimating() || modeDDampener.isAnimating()) {
          keepAnimating = true;
        }
      }

      // Advance tactile magnetic-snap pulse ring animation
      if (rig.stepSnapPulse(dtSec)) {
        keepAnimating = true;
      }

      // Advance Nezha martial-arts choreography & real-time 3D conjugate image when playing
      const reducedMotionActive = prefersReducedMotion();
      if (modeBRig && p.labMode === 'mode-b' && p.modeBObject === 'nezha' && p.modeBNezhaPlaying && !reducedMotionActive) {
        if (modeBRig.tick(dtSec)) {
          keepAnimating = true;
        }
      }

      // Dynamic candle flame subtle animation (strictly Mode A & non-collimated; zero idle spin in Mode B/C/D!)
      const isModeA = !p.labMode || p.labMode === 'mode-a';
      if (isModeA && rayAnimPlaying && !p.rayAnimHidden) {
        rayAnimProgress = reducedMotionActive ? 1 : Math.min(1, rayAnimProgress + dtSec / 1.35);
        skipScreenDirtyInRayAnim = true;
        try {
          syncSceneRef.current?.();
        } finally {
          skipScreenDirtyInRayAnim = false;
        }
        if (rayAnimProgress >= 1) {
          rayAnimPlaying = false;
          p.onRayAnimComplete?.();
        } else {
          keepAnimating = true;
        }
      }
      if (isModeA && !p.collimatedParallel && p.sourceKind === 'candle') {
        const curCandleX =
          (railMotion.getCurrent().lensXCm ?? p.lensXCm) -
          (p.mirrorOpticalX ? -1 : 1) * railMotion.getCurrent().objectDistanceCm;
        const isStaticCandle = reducedMotionActive || currentTier === 'safe';
        if (!isStaticCandle) {
          keepAnimating = true;
        }
        const timeSec = isStaticCandle ? 0 : now * 0.001;
        rig.setCandlePhase(timeSec, isStaticCandle ? 0 : 1.0);
        const tiltCm = candleTiltSpring.step(curCandleX, dtSec, !isStaticCandle);
        rig.setCandleDragTilt(tiltCm * (p.mirrorOpticalX ? -1 : 1));
        if (candleTiltSpring.isActive()) {
          keepAnimating = true;
        }
        if (!p.screenRemoved) {
          // Throttled GPU-only flame sway on screen aperture shader (10 Hz high/balanced, static on safe)
          const swayIntervalMs = p.isSplitPane ? 160 : 100;
          if (!isStaticCandle && now - lastCandleUpdateMs >= swayIntervalMs) {
            lastCandleUpdateMs = now;
            screenMat.uniforms.uCandleSwayZ!.value = computeCandleFlameSwayCm(timeSec);
            screenDirty = true;
          }
        }
      }

      if (isModeA && !p.screenRemoved) {
        if (screenDirty) {
          const prevTarget = renderer.getRenderTarget();
          const prevScissorTest = renderer.getScissorTest();
          const prevAutoClear = renderer.autoClear;
          try {
            renderer.setScissorTest(false);
            renderer.autoClear = true;
            renderer.setRenderTarget(screenRt);
            renderer.render(screenQuadScene, screenQuadCam);
            screenDirty = false;
          } finally {
            renderer.setRenderTarget(prevTarget);
            renderer.setScissorTest(prevScissorTest);
            renderer.autoClear = prevAutoClear;
          }
        }
      }

      controls.update();
      // Compute whether the camera is viewing end-on along the optical axis (|dx|/dist >= 0.58)
      // BEFORE Pass 1 so both object/image center markers and F / 2F beacons respect true 3D occlusion immediately!
      const dxCam = camera.position.x - controls.target.x;
      const dzCam = camera.position.z - controls.target.z;
      const horizDist = Math.max(1e-3, Math.hypot(dxCam, dzCam));
      const isEndOnView = Math.abs(dxCam) / horizDist >= 0.58;
      if (p.labMode === 'mode-b' && modeBRig) {
        for (const g of [modeBRig.objCenterMarker, modeBRig.imgCenterMarker]) {
          g.traverse((obj) => {
            const m = (obj as Mesh).material as MeshBasicMaterial | undefined;
            if (m && m.depthTest !== isEndOnView) {
              m.depthTest = isEndOnView;
            }
          });
        }
      }
      // Determine whether the viewer is looking through the convex lens from the image side
      // while a virtual image (u < f) is active. In that view, physical reality shows ONLY the
      // aperture-clipped magnified virtual image inside the lens rim — NEVER the real object behind it!
      const xSign = p.mirrorOpticalX ? -1 : 1;
      const liveRail = railMotion.getCurrent();
      const solView =
        isModeA && !p.collimatedParallel
          ? solveThinLensParaxial(liveRail.focalLengthCm, liveRail.objectDistanceCm, liveRail.lensOffsetYCm)
          : null;
      const dxFromLens = camera.position.x - liveRail.lensXCm;
      const lensDistXZ = Math.max(1e-3, Math.hypot(dxFromLens, camera.position.z));
      const isViewingFromImageSide =
        dxFromLens * xSign > 1.5 &&
        Math.abs(dxFromLens) / lensDistXZ >= 0.42;
      const useModeAVirtualPortal = Boolean(
        isModeA &&
          !p.collimatedParallel &&
          solView?.imageType === 'virtual' &&
          solView.imageDistanceCm !== null &&
          rig.spatialImage.group.visible &&
          isViewingFromImageSide,
      );

      const isEyeViewLens = p.labMode === 'mode-c' && p.eyeSubMode === 'view-lens' && eyeViewingRig !== null;
      // Billboard shared F / 2F beacons in eye-viewing-lens mode BEFORE Pass 1 so orientation has zero 1-frame lag
      if (isEyeViewLens && eyeViewingRig) {
        for (const beacon of eyeViewingRig.focalBeacons) {
          beacon.quaternion.copy(camera.quaternion);
        }
      }
      // Update F / 2F optical-axis beacons BEFORE Pass 1:
      // Mode B (3D conjugate image) keeps them in the overlay pass so 3D objects never occlude F / 2F;
      // all other modes place them in the bottom scene layer (depthTest=true, negative renderOrder) so they
      // never cover objects, the lens, or real/virtual images.
      if (isModeA || p.labMode === 'mode-b') {
        const isModeBOverlay = p.labMode === 'mode-b';
        const showAxisBeacons = liveRail.focalLengthCm > 2.2;
        const sourceAbsX = liveRail.lensXCm - xSign * liveRail.objectDistanceCm;
        const screenAbsX = liveRail.lensXCm + xSign * liveRail.screenDistanceCm;
        rig.setFocalBeaconsOverlayMode(isModeBOverlay);
        for (const beacon of rig.focalBeacons) {
          beacon.quaternion.copy(camera.quaternion);
          const inRange = beacon.userData.inRange !== false;
          if (!showAxisBeacons || !inRange) {
            beacon.visible = false;
          } else if (isModeBOverlay) {
            beacon.visible = true;
          } else {
            const bx = beacon.position.x;
            const hitsSource = !p.collimatedParallel && Math.abs(bx - sourceAbsX) < 0.78;
            const hitsLens = Math.abs(bx - liveRail.lensXCm) < 0.65;
            const hitsScreen = !p.screenRemoved && Math.abs(bx - screenAbsX) < 0.78;
            beacon.visible = !(hitsSource || hitsLens || hitsScreen);
          }
        }
      }
      const eyePortal = isEyeViewLens && eyeViewingRig ? eyeViewingRig.getPortalState() : null;
      const eyeDxFromLens = camera.position.x;
      const eyeLensDistXZ = Math.max(1e-3, Math.hypot(eyeDxFromLens, camera.position.z));
      const useEyeViewVirtualPortal = Boolean(
        eyePortal !== null &&
          eyePortal.isVirtual &&
          eyePortal.visible &&
          eyePortal.primaryImageXCm !== null &&
          eyeDxFromLens > 1.5 &&
          Math.abs(eyeDxFromLens) / eyeLensDistXZ >= 0.42,
      );

      // Pass 1: Main scene (optical bench + physical glass lens transmission or virtual stencil portal)
      if (useModeAVirtualPortal) {
        virtualPortalPass.render({
          renderer,
          scene,
          camera,
          rig,
          lensXCm: liveRail.lensXCm,
          lensOffsetYCm: liveRail.lensOffsetYCm ?? p.lensOffsetYCm,
        });
      } else if (useEyeViewVirtualPortal && eyePortal && eyeViewingRig) {
        virtualPortalPass.render({
          renderer,
          scene,
          camera,
          glassMesh: eyeViewingRig.mainLensMesh,
          virtualGroup: eyeViewingRig.primaryImageGroup,
          setPortalStyle: eyeViewingRig.setPortalStyle,
          lensXCm: 0,
          lensOffsetYCm: 0,
          lensRadiusCm: eyePortal.lensRadiusCm,
        });
      } else {
        camera.layers.enable(0);
        camera.layers.enable(LAYER_VIRTUAL_IMAGE);
        renderer.render(scene, camera);
      }
      // Pass 2: Mode B 3D conjugate image overlay sharing Pass 1 depth buffer (zero double-refraction)
      let modeBBehindRetinaGhost = false;
      if (p.labMode === 'mode-b' && modeBRig) {
        if (liveRail.focalLengthCm <= 2.2) {
          const solB = solveThinLensParaxial(
            liveRail.focalLengthCm,
            liveRail.objectDistanceCm,
            liveRail.lensOffsetYCm,
          );
          const retinaCm = p.modeBRetinaDistCm ?? liveRail.focalLengthCm * EYE_N_VITREOUS;
          const vVitreous = solB.imageDistanceCm !== null ? solB.imageDistanceCm * EYE_N_VITREOUS : null;
          modeBBehindRetinaGhost = Boolean(
            solB.imageType === 'real' && vVitreous !== null && vVitreous > retinaCm + 0.08,
          );
        }
        modeBRig.setRealImageAuxiliaryGhost(modeBBehindRetinaGhost);
        const prevAutoClear = renderer.autoClear;
        try {
          renderer.autoClear = false;
          renderer.render(imageScene, camera);
        } finally {
          renderer.autoClear = prevAutoClear;
        }
      }
      // Pass 3: Overlay pass (Mode B always-on-top F / 2F beacons + active snap pulse ring).
      if (p.labMode === 'mode-b' || (isModeA && rig.focalOverlayGroup.children.some((c) => c.visible))) {
        const prevAutoClear = renderer.autoClear;
        try {
          renderer.autoClear = false;
          renderer.render(overlayScene, camera);
        } finally {
          renderer.autoClear = prevAutoClear;
        }
      }
      // Mode B optional independent Retina Imaging Window (shows full uncut inverted 3D real image on retina + circular bokeh defocus!)
      if (p.labMode === 'mode-b' && p.modeBRetinaEnabled && !p.isSplitPane && modeBRig) {
        renderer.getSize(rendererLogicalSize);
        modeBRig.setRealImageRetinaOpaqueOverride(true);
        try {
          retinaPass.render({
            renderer,
            imageScene,
            quadCam: screenQuadCam,
            viewportW: rendererLogicalSize.x,
            viewportH: rendererLogicalSize.y,
            focalLengthCm: liveRail.focalLengthCm,
            objectDistanceCm: liveRail.objectDistanceCm,
            modeBObject: p.modeBObject,
            lensXCm: liveRail.lensXCm,
            lensOffsetYCm: liveRail.lensOffsetYCm ?? p.lensOffsetYCm,
            blurFactor: p.modeBRetinaBlurFactor ?? 0,
            rightOffsetPx: p.overlayRightOffsetPx ?? 346,
            hideMarker: modeBRig.imgCenterMarker,
          });
        } finally {
          modeBRig.setRealImageRetinaOpaqueOverride(false);
        }
      }

      // Optional draggable circular brass magnifying glass lens (works across ALL modes A/B/C/D!)
      if (p.screenLoupeEnabled && !p.isSplitPane && eyeRig && modeBRig) {
        renderer.getSize(rendererLogicalSize);
        loupePass.render({
          renderer,
          scene,
          imageScene,
          mainCamera: camera,
          quadCam: screenQuadCam,
          viewportW: rendererLogicalSize.x,
          viewportH: rendererLogicalSize.y,
          normX: p.loupeCenterNorm?.x ?? 0.68,
          normY: p.loupeCenterNorm?.y ?? 0.46,
          labMode: p.labMode,
          rig,
          eyeLabelsVisibleObj: eyeRig.labelsGroup,
          modeBObjMarker: modeBRig.objCenterMarker,
          modeBImgMarker: modeBRig.imgCenterMarker,
          qualityTier: currentTier,
        });
      }
      wasAnimating = keepAnimating;
      if (!keepAnimating) {
        lastFrameTs = 0;
      }
      return keepAnimating;
    });

    requestRenderRef.current = () => loop.requestFrame();
    markScreenDirtyRef.current = () => {
      screenDirty = true;
      loop.requestFrame();
    };

    controls.addEventListener('change', () => {
      // Keep right-click panning safely bounded around the optical bench so the scene can never be lost off-screen.
      // Apply the same clamp delta to camera.position to prevent yaw/pitch drift or jitter at pan bounds.
      const clampedX = Math.max(-45, Math.min(45, controls.target.x));
      const clampedY = Math.max(-18, Math.min(18, controls.target.y));
      const clampedZ = Math.max(-20, Math.min(20, controls.target.z));
      const dx = clampedX - controls.target.x;
      const dy = clampedY - controls.target.y;
      const dz = clampedZ - controls.target.z;
      if (dx !== 0 || dy !== 0 || dz !== 0) {
        controls.target.set(clampedX, clampedY, clampedZ);
        camera.position.x += dx;
        camera.position.y += dy;
        camera.position.z += dz;
      }
      loop.requestFrame();
      if (!isApplyingExternalPose && propsRef.current.onCameraPoseChange) {
        propsRef.current.onCameraPoseChange(
          [camera.position.x, camera.position.y, camera.position.z],
          [controls.target.x, controls.target.y, controls.target.z],
        );
      }
    });

    // Store external pose applier on ref & register imperative sibling sync handle
    externalPoseApplierRef.current = applyCameraPoseRef;
    const getCameraPoseRef = () => ({
      pos: [camera.position.x, camera.position.y, camera.position.z] as [number, number, number],
      target: [controls.target.x, controls.target.y, controls.target.z] as [number, number, number],
    });
    propsRef.current.onRegisterPoseApplier?.(applyCameraPoseRef);
    propsRef.current.onRegisterPoseGetter?.(getCameraPoseRef);

    const unbindRecovery = bindWebGLContextRecovery(canvas, {
      onLost: () => {
        isContextLost = true;
        rayAnimPlaying = false;
        rayAnimProgress = 1;
        dragController.reset(true);
        propsRef.current.onRenderStatusChange?.({
          ready: false,
          error: 'WebGL 上下文已丢失，正在尝试恢复…',
        });
      },
      onRestored: () => {
        isContextLost = false;
        envEpoch += 1;
        // Release context-bound offscreen render targets and reset quality governor samples after context loss
        screenRt.dispose();
        screenRt.setSize(TIER_RT_SIZE[currentTier], TIER_RT_SIZE[currentTier]);
        retinaPass.resetContext();
        loupePass.resetContext();
        governor.resetSamples();
        // Rebuild PMREM IBL environment (GPU-only RenderTarget lost on context loss) & re-upload CPU textures
        envHandle.dispose();
        baseEnvIntensity = 0.85;
        envHandle = createTeachingStudioEnv(renderer);
        scene.environment = envHandle.texture;
        imageScene.environment = envHandle.texture;
        applyEnvironmentIntensity();
        triggerHdriUpgrade();
        fLedTex.needsUpdate = true;
        candleTex.needsUpdate = true;
        backdropHandle.texture.needsUpdate = true;
        if (renderer.shadowMap.enabled) {
          renderer.shadowMap.needsUpdate = true;
        }
        updateSize();
        screenDirty = true;
        syncSceneFromProps();
        loop.requestFrame();
        propsRef.current.onRenderStatusChange?.({ ready: true });
      },
    });

    const onResize = () => {
      updateSize();
      loop.requestFrame();
    };
    const onVisibility = () => {
      if (!document.hidden) {
        lastFrameTs = 0;
        loop.requestFrame();
      }
    };
    window.addEventListener('resize', onResize);
    document.addEventListener('visibilitychange', onVisibility);
    const resizeObserver =
      typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => onResize()) : null;
    resizeObserver?.observe(container);

    updateSize();
    // Initial framing for split-view panes or non-Mode-A direct URL entry (strictly after `loop` is initialized — zero TDZ!)
    if (propsRef.current.isSplitPane) {
      camera.fov = 34;
      camera.updateProjectionMatrix();
      applyCameraPoseRef([0, 3.0, 88], [0, -5.5, 0]);
    } else {
      const p0 = propsRef.current;
      const initialPreset: ConvexLensCameraPreset =
        p0.labMode === 'mode-c'
          ? p0.eyeSubMode === 'view-lens'
            ? 'eye-view-lens'
            : 'eye-lab'
          : p0.labMode === 'mode-d'
            ? p0.aberrationPreset === 'astigmatism'
              ? 'thick-lens-astigmatism'
              : p0.aberrationPreset === 'distortion' && p0.thickLensStopSide === 'rear'
                ? 'thick-lens-distortion-rear'
                : 'thick-lens'
            : 'side-2d';
      if (initialPreset !== 'side-2d') {
        const cfg = CAMERA_PRESETS[initialPreset];
        const targetFov = initialPreset === 'eye-lab' ? 14 : 35;
        controls.minDistance = 6;
        controls.maxDistance = initialPreset === 'eye-lab' ? 220 : 145;
        if (Math.abs(camera.fov - targetFov) > 0.1) {
          camera.fov = targetFov;
          camera.updateProjectionMatrix();
        }
        applyCameraPoseRef(cfg.pos, cfg.target);
      }
    }
    syncSceneFromProps();
    loop.requestFrame();
    propsRef.current.onRenderStatusChange?.({ ready: true });

    return () => {
      isDisposed = true;
      if (refineScreenTimer !== null) {
        clearTimeout(refineScreenTimer);
        refineScreenTimer = null;
      }
      propsRef.current.onRegisterPoseApplier?.(null);
      propsRef.current.onRegisterPoseGetter?.(null);
      loop.dispose();
      unbindRecovery();
      resizeObserver?.disconnect();
      window.removeEventListener('resize', onResize);
      document.removeEventListener('visibilitychange', onVisibility);
      dragController.dispose();
      controls.dispose();
      modeBRig?.dispose();
      eyeRig?.dispose();
      eyeViewingRig?.dispose();
      thickLensRig?.dispose();
      rig.dispose();
      virtualPortalPass.dispose();
      loupePass.dispose();
      retinaPass.dispose();
      screenQuadMesh.geometry.dispose();
      screenMat.dispose();
      fLedTex.dispose();
      candleTex.dispose();
      screenRt.dispose();
      envHandle.dispose();
      backdropHandle.dispose();
      renderer.dispose();
      if (canvas.parentElement === container) {
        container.removeChild(canvas);
      }
      requestRenderRef.current = null;
      markScreenDirtyRef.current = null;
      applyCameraPresetRef.current = null;
      externalPoseApplierRef.current = null;
      setQualityModeRef.current = null;
      syncSceneRef.current = null;
      didInitialSyncRef.current = false;
    };
  }, []);

  // Keep propsRef synced after commit (runs before subsequent effects in declaration order)
  useEffect(() => {
    propsRef.current = props;
  });

  // Fine-grained scene sync: ONLY rebuild 3D apparatus/rays/shader when optical/scene inputs change
  // (loupe drag, split-pane camera sync, section cut, or retina blur skip full rebuild and only request render!)
  useEffect(() => {
    if (!didInitialSyncRef.current) {
      didInitialSyncRef.current = true;
      return;
    }
    syncSceneRef.current?.();
    requestRenderRef.current?.();
  }, [
    props.labMode,
    props.modeBObject,
    props.modeBNezhaPose,
    props.modeBNezhaPlaying,
    props.modeBRetinaDistCm,
    props.focalLengthCm,
    props.objectDistanceCm,
    props.screenDistanceCm,
    props.lensXCm,
    props.lensOffsetYCm,
    props.sourceOffsetYCm,
    props.screenOffsetYCm,
    props.screenRemoved,
    props.sourceKind,
    props.fLedAlign,
    props.sourceDiameterCm,
    props.waxHeightCm,
    props.candleBaseYCm,
    props.candleProbeEnabled,
    props.candleProbeFrac,
    props.screenMaterial,
    props.collimatedParallel,
    props.occluderMode,
    props.occluderXCm,
    props.occluderOffsetYCm,
    props.rayDisplayLevel,
    props.showSpatialImage,
    props.showBlindZone,
    props.reversibilityGhostXCm,
    props.rayAnimNonce,
    props.rayAnimHidden,
    props.reverseRays,
    props.mirrorOpticalX,
    props.eyeSubMode,
    props.eyeFocalLengthCm,
    props.eyeAxialElongationCm,
    props.eyeGlassesEnabled,
    props.eyeGlassesFocalCm,
    props.eyeObjectAtInfinity,
    props.eyeObjectDistCm,
    props.eyeShowLabels,
    props.eyeViewSourceKind,
    props.eyeViewLensF,
    props.eyeViewObjU,
    props.eyeViewEyeX,
    props.eyeViewGlassesEnabled,
    props.eyeViewGlassesFocalCm,
    props.eyeViewGlassesX,
    props.aberrationPreset,
    props.thickLensMaterial,
    props.thickLensRadiusCm,
    props.thickLensStopSide,
  ]);

  // Lightweight redraw for overlay-only props (zero ray/shader/geometry rebuild)
  useEffect(() => {
    requestRenderRef.current?.();
  }, [
    props.screenLoupeEnabled,
    props.loupeCenterNorm,
    props.modeBRetinaEnabled,
    props.modeBRetinaBlurFactor,
    props.overlayRightOffsetPx,
  ]);

  useEffect(() => {
    setQualityModeRef.current?.(props.qualityMode);
  }, [props.qualityMode]);

  useEffect(() => {
    if (props.cameraCommand) {
      applyCameraPresetRef.current?.(props.cameraCommand.preset);
    }
  }, [props.cameraCommand]);

  useEffect(() => {
    if (props.externalCameraPose) {
      externalPoseApplierRef.current?.(
        props.externalCameraPose.pos,
        props.externalCameraPose.target,
      );
    }
  }, [props.externalCameraPose]);

  return (
    <div
      ref={containerRef}
      style={{
        width: '100%',
        height: '100%',
        position: 'relative',
        overflow: 'hidden',
        userSelect: 'none',
      }}
      data-testid="convex-lens-3d-canvas"
    />
  );
}
