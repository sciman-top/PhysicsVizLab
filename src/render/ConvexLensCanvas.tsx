import { useEffect, useRef } from 'react';
import {
  AmbientLight,
  DirectionalLight,
  LinearFilter,
  Mesh,
  MeshBasicMaterial,
  OrthographicCamera,
  PerspectiveCamera,
  Plane,
  PlaneGeometry,
  Raycaster,
  RGBAFormat,
  Scene,
  UnsignedByteType,
  Vector2,
  Vector3,
  WebGLRenderTarget,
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
  type RayDisplayLevel,
  type ScreenMaterialKind,
  type SourceKind,
} from '../domain/optics/presets';
import { computeLensPlaneOpenFraction } from '../domain/optics/apertureIntegration';
import { clipPrincipalRaysAtOccluder } from '../domain/optics/principalRayOcclusion';
import {
  computePointSourceFanRays3D,
  computeThreePrincipalRays3D,
  evaluateCandleBurnDown,
  getModeBMinObjectDistanceCm,
  snapOpticalDistance,
  solveThinLensParaxial,
} from '../domain/optics/thinLens3d';
import { getEffectiveCanvasScale } from '../runtime/viewportScale';
import { createSafeFrameLoop } from './frameScheduler';
import {
  buildOpticalBenchRig,
  type OpticalBenchRig,
} from './optics/opticalBenchBuilder';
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
  createStudioBackdropTexture,
  createTeachingStudioEnv,
  upgradeStudioEnvironment,
} from './studioLookDev';
import {
  bindWebGLContextRecovery,
  createStudioOrbitControls,
  createStudioRenderer,
} from './ThreeSceneHost';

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
  lensOffsetYCm: number;
  screenOffsetYCm: number;
  reversibilityGhostXCm: number | null;
  // Optional reverse ray arrow mode (S' -> S) for illustrating optical reversibility in conjugate imaging
  reverseRays?: boolean;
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
    applier: ((pos: [number, number, number], target: [number, number, number]) => void) | null,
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
  studio: { pos: [0, 2.5, 76], target: [0, -2.0, 0] },
  // Decoupled optical-zoom close-up for Mode B 1:1 physical reduced eye (preserves true cm ruler scale)
  'mode-b-eye': { pos: [2.8, 1.0, 13.8], target: [1.0, 0, 0] },
  'side-2d': { pos: [0, 0.5, 72], target: [0, -1.0, 0] },
  'screen-rear': { pos: [52, 6, 18], target: [20, 0, 0] },
  // Off-axis telephoto front view: camera X aligns with the glasses (-7.8) for <0.6° dead-on lens profile,
  // while target X (+2.2) frames both glasses and full eyeball cleanly clear of the right drawer!
  'eye-lab': { pos: [-6.5, 0.1, 132], target: [2.2, 0, 0] },
  // Balanced classroom framing: frames full draggable object range (-35..-4 cm, default 2F=-20 cm)
  // and full draggable eye range (+3..+50 cm, default +44 cm) with generous room on both sides.
  'eye-view-lens': { pos: [9, 0, 76], target: [9, 0, 0] },
  'thick-lens': { pos: [4, 1.5, 44], target: [4, 0, 0] },
  // 3/4 oblique view reveals orthogonal Z-axis tangential focal line, XY sagittal focal line & 3D sagittal fan
  'thick-lens-astigmatism': { pos: [22, 13.5, 31], target: [4.5, 1.2, 0] },
  // Slightly left-shifted oblique view prevents rear stop plate (x ≈ +2.2..+3.6 cm) from going edge-on
  'thick-lens-distortion-rear': { pos: [-5, 2.0, 44], target: [4, 0, 0] },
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
    const canvas = renderer.domElement;
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.style.display = 'block';
    canvas.style.touchAction = 'none';
    container.appendChild(canvas);

    const scene = new Scene();
    const backdropHandle = createStudioBackdropTexture();
    scene.background = backdropHandle.texture;

    const camera = new PerspectiveCamera(35, 16 / 9, 0.5, 450);
    camera.position.set(...CAMERA_PRESETS.studio.pos);

    const controls = createStudioOrbitControls(camera, canvas, {
      target: CAMERA_PRESETS.studio.target,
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
    const ambient = new AmbientLight(0xdce6f5, 0.32);
    const keyLight = new DirectionalLight(0xfff6eb, 1.55);
    keyLight.position.set(24, 46, 36);
    const fillLight = new DirectionalLight(0xcfe2fb, 0.55);
    fillLight.position.set(-36, 22, 26);
    const rimLight = new DirectionalLight(0xffe8d2, 0.78);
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

    const rig: OpticalBenchRig = buildOpticalBenchRig(screenRt.texture, 4096);
    scene.add(rig.root);

    // Reusable clipping plane & material list for partial-occlusion clipping on Mode A spatial image
    const spatialClipPlane = new Plane(new Vector3(0, 1, 0), 0);
    const spatialClipPlanesActive = [spatialClipPlane];
    const emptyClipPlanes: Plane[] = [];
    const spatialClipMaterials: MeshBasicMaterial[] = [];
    {
      const seen = new Set<MeshBasicMaterial>();
      rig.spatialImage.group.traverse((obj) => {
        const m = (obj as Mesh).material;
        if (m && !Array.isArray(m) && !seen.has(m as MeshBasicMaterial)) {
          seen.add(m as MeshBasicMaterial);
          spatialClipMaterials.push(m as MeshBasicMaterial);
        }
      });
    }
    const setSpatialClipPlane = (active: boolean, normalY = 1, constant = 0) => {
      if (active) {
        spatialClipPlane.normal.set(0, normalY, 0);
        spatialClipPlane.constant = constant;
      }
      const next = active ? spatialClipPlanesActive : emptyClipPlanes;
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

    // Phase 3: Mode B 3D conjugate image rig with Three.js 0.187.0 Two-Pass Transmission Isolation
    const modeBRig = createModeB3DRig(() => {
      syncSceneRef.current?.();
      requestRenderRef.current?.();
    });
    scene.add(modeBRig.objectGroup);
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
    const imgAmbient = new AmbientLight(0xdce6f5, 0.32);
    const imgKey = new DirectionalLight(0xfff6eb, 1.55);
    imgKey.position.set(24, 46, 36);
    const imgFill = new DirectionalLight(0xcfe2fb, 0.55);
    imgFill.position.set(-36, 22, 26);
    const imgRim = new DirectionalLight(0xffe8d2, 0.78);
    imgRim.position.set(0, 18, -42);
    imageScene.add(imgAmbient, imgKey, imgFill, imgRim, modeBRig.imageGroup);

    // Phase 4A: Decoupled Reduced-Eye & Myopia Correction Glasses Rig
    const eyeRig = createHumanEye3DRig();
    scene.add(eyeRig.group);

    // Phase 4A-2: Direct Eye Viewing Convex Lens (Secondary Imaging) Rig
    const eyeViewingRig = createEyeViewingLens3DRig();
    scene.add(eyeViewingRig.group);

    // Phase 4B: Exact 3D Spherical Thick-Lens & 6-Aberration Snell Rig
    const thickLensRig = createThickLens3DRig();
    scene.add(thickLensRig.root);

    let lastLensF = -1;
    let screenDirty = true;
    let lastCandleUpdateMs = 0;
    let lastCandleSignature = '';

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
      autoStartTier: 'balanced',
      onTierChange: (tier) => {
        currentTier = tier;
        applyEnvironmentIntensity();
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
    syncScreenShaderTier();
    propsRef.current.onActiveTierChange?.(currentTier);
    setQualityModeRef.current = (mode) => governor.setMode(mode);

    let lastSyncedLabMode = propsRef.current.labMode;
    let checkDragStillValid: ((modeChanged: boolean) => void) | null = null;

    const syncSceneFromProps = () => {
      const p = propsRef.current;
      const modeChanged = p.labMode !== lastSyncedLabMode;
      lastSyncedLabMode = p.labMode;
      try {
        const xSign = p.mirrorOpticalX ? -1 : 1;

      // 1. Update lens geometry & markers if focal length or lens X changed
      if (Math.abs(p.focalLengthCm - lastLensF) > 1e-4) {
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
      rig.lensAssembly.rimMesh.position.y = p.lensOffsetYCm;
      rig.lensAssembly.bossMesh.position.y = -4.55 + p.lensOffsetYCm;
      const lensStemTopY = -4.55 + p.lensOffsetYCm - 0.35;
      const lensStemLen = Math.max(0.4, lensStemTopY - stemBaseY);
      rig.lensAssembly.stemMesh.scale.set(1, lensStemLen, 1);
      rig.lensAssembly.stemMesh.position.y = stemBaseY + lensStemLen * 0.5;
      rig.lensAssembly.stemMesh.visible = !useEyeLensModel;
      // Fit drag hitbox tightly to the compact cutaway eyeball in eye mode (avoid intercepting nearby orbit gestures!)
      const eyeRetinaDist = p.modeBRetinaDistCm ?? p.focalLengthCm * EYE_N_VITREOUS;
      rig.lensAssembly.dragHitbox.scale.set(
        useEyeLensModel ? Math.max(0.62, (eyeRetinaDist + 0.45) / 3.6) : 1,
        useEyeLensModel ? 0.19 : 1,
        useEyeLensModel ? 0.24 : 1,
      );
      rig.lensAssembly.dragHitbox.position.set(
        useEyeLensModel ? Math.max(0.45, (eyeRetinaDist - 0.3) * 0.5) : 0,
        p.lensOffsetYCm,
        0,
      );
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
      const screenStemTopY = -8.5 + p.screenOffsetYCm;
      const screenStemLen = Math.max(0.3, screenStemTopY - stemBaseY);
      rig.screenAssembly.stemMesh.scale.set(1, screenStemLen, 1);
      rig.screenAssembly.stemMesh.position.y = stemBaseY + screenStemLen * 0.5;
      rig.screenAssembly.stemMesh.visible = screenStemTopY > stemBaseY + 0.1;

      const isModeB = p.labMode === 'mode-b';
      const isModeC = p.labMode === 'mode-c';
      const isModeD = p.labMode === 'mode-d';

      // Mode C (Eye & Glasses) and Mode D (Thick-Lens Aberration Lab) are decoupled from bench
      rig.root.visible = !isModeC && !isModeD;
      thickLensRig.root.visible = isModeD;
      if (isModeD) {
        thickLensRig.update({
          aberrationPreset: p.aberrationPreset,
          materialId: p.thickLensMaterial,
          curvatureRadiusCm: p.thickLensRadiusCm,
          stopSide: p.thickLensStopSide,
        });
        eyeRig.update(false, p.eyeFocalLengthCm, p.eyeAxialElongationCm, p.eyeGlassesEnabled, p.eyeGlassesFocalCm, p.eyeObjectAtInfinity, p.eyeObjectDistCm, Boolean(p.eyeShowLabels));
        eyeViewingRig.update({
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
        modeBRig.update(false, p.modeBObject, p.focalLengthCm, p.objectDistanceCm, p.lensXCm, p.lensOffsetYCm);
        return;
      }

      const isEyeViewLens = isModeC && p.eyeSubMode === 'view-lens';
      eyeRig.update(
        isModeC && !isEyeViewLens,
        p.eyeFocalLengthCm,
        p.eyeAxialElongationCm,
        p.eyeGlassesEnabled,
        p.eyeGlassesFocalCm,
        p.eyeObjectAtInfinity,
        p.eyeObjectDistCm,
        Boolean(p.eyeShowLabels),
      );
      eyeViewingRig.update({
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
        modeBRig.update(false, p.modeBObject, p.focalLengthCm, p.objectDistanceCm, p.lensXCm, p.lensOffsetYCm);
        return;
      }

      // In Mode B, hide Mode A plane source/screen/occluder/rays and show 3D conjugate object & image.
      // For infinite collimated parallel light, hide the physical source object so parallel rays stream cleanly from far off-screen left!
      rig.sourceAssembly.group.visible = !isModeB && !p.collimatedParallel;
      rig.screenAssembly.group.visible = !isModeB && !p.screenRemoved;
      rig.raysGroup.visible = !isModeB;
      rig.coneGroup.visible = !isModeB;
      rig.virtualImageGroup.visible = false;
      rig.imagePointMarker.visible = false;

      modeBRig.update(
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
        rig.reversibilityGhostGroup.visible = false;
        rig.blindZoneGroup.visible = false;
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
      const stemTopY =
        p.sourceKind === 'f-led'
          ? -1.48 + fLedOffsetY
          : p.sourceKind === 'candle'
            ? p.candleBaseYCm - 0.15
            : p.sourceKind === 'point-bulb'
              ? -2.45 + p.sourceOffsetYCm
              : -p.sourceDiameterCm * 0.5 + p.sourceOffsetYCm;
      const stemLen = Math.max(0.4, stemTopY - stemBaseY);
      rig.sourceAssembly.stemMesh.scale.set(1, stemLen, 1);
      rig.sourceAssembly.stemMesh.position.y = stemBaseY + stemLen * 0.5;
      rig.sourceAssembly.stemMesh.visible = stemTopY > stemBaseY + 0.1;

      if (p.sourceKind === 'candle') {
        const waxH = Math.max(0.8, p.waxHeightCm);
        rig.sourceAssembly.candleSaucerMesh.position.set(0, p.candleBaseYCm - 0.15, 0);
        rig.sourceAssembly.candleWaxMesh.scale.set(1, waxH, 1);
        rig.sourceAssembly.candleWaxMesh.position.set(0, p.candleBaseYCm + waxH * 0.5, 0);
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
      rig.occluderAssembly.group.position.x = p.lensXCm + xSign * clampedOccX;
      rig.occluderAssembly.group.scale.x = xSign;
      rig.occluderAssembly.oneShapeGroup.scale.z = xSign;
      rig.occluderAssembly.halfCardGroup.position.y = p.lensOffsetYCm + p.occluderOffsetYCm;
      rig.occluderAssembly.oneShapeGroup.position.y = p.occluderOffsetYCm;
      if (p.occluderMode === 2) {
        rig.occluderAssembly.carriageGroup.visible = true;
        const occStemTopY = -4.6 + p.occluderOffsetYCm;
        const occStemLen = Math.max(0.4, occStemTopY - stemBaseY);
        rig.occluderAssembly.stemMesh.visible = occStemTopY > stemBaseY + 0.1;
        rig.occluderAssembly.stemMesh.scale.set(1, occStemLen, 1);
        rig.occluderAssembly.stemMesh.position.y = stemBaseY + occStemLen * 0.5;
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
        rig.occluderAssembly.dragHitbox.position.y = p.lensOffsetYCm + p.occluderOffsetYCm + HALF_CARD_HEIGHT_CM * 0.5;
      } else {
        rig.occluderAssembly.carriageGroup.visible = false;
        rig.occluderAssembly.stemMesh.visible = false;
        rig.occluderAssembly.dragHitbox.position.y = 0;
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
        Math.abs(sol.imageDistanceCm) <= 65;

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

        // When an opaque (black/white) screen sits right on the real-image plane, flatten and seat the spatial
        // overlay strictly on the front side of the screen so it never pokes through the opaque backPlate when
        // inspected from the rear camera (preserving the opaque-screen vs frosted-glass transmission contrast).
        const nearOpaqueScreen =
          !p.screenRemoved &&
          p.screenMaterial !== 'frosted-glass' &&
          !isVirtual &&
          Math.abs(sol.imageDistanceCm! - p.screenDistanceCm) < 1.0;
        const spatialLocalX = nearOpaqueScreen ? p.screenDistanceCm - 0.14 : sol.imageDistanceCm!;

        if (p.sourceKind === 'f-led') {
          rig.spatialImage.group.position.set(
            p.lensXCm + xSign * spatialLocalX,
            p.lensOffsetYCm + m * (fLedOffsetY - p.lensOffsetYCm),
            0,
          );
          rig.spatialImage.group.scale.set(nearOpaqueScreen ? xSign * 0.12 : xSign, m, xSign * m);
        } else {
          const waxH = Math.max(0.8, p.waxHeightCm);
          rig.spatialImage.candleSaucerMesh.position.set(0, p.candleBaseYCm - 0.15, 0);
          rig.spatialImage.candleWaxMesh.scale.set(1, waxH, 1);
          rig.spatialImage.candleWaxMesh.position.set(0, p.candleBaseYCm + waxH * 0.5, 0);
          rig.spatialImage.candleWickMesh.position.set(0, p.candleBaseYCm + waxH + 0.14, 0);
          rig.spatialImage.candleFlameGroup.position.set(0, p.candleBaseYCm + waxH, 0);
          const thicknessScale = nearOpaqueScreen ? 0.12 : Math.min(2.6, Math.max(0.25, Math.abs(m)));
          rig.spatialImage.group.position.set(
            p.lensXCm + xSign * spatialLocalX,
            p.lensOffsetYCm * (1 - m),
            0,
          );
          rig.spatialImage.group.scale.set(xSign * thicknessScale, m, m);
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
      const showRays = p.rayDisplayLevel === 1 || p.rayDisplayLevel === 2 || p.rayDisplayLevel === 4 || Boolean(p.reverseRays);
      const isLeftOneOccluder =
        p.occluderMode === 2 && !p.collimatedParallel && clampedOccX < -0.5 && clampedOccX > -p.objectDistanceCm + 0.5;
      const showCone = p.rayDisplayLevel === 3 || p.rayDisplayLevel === 4;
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
      } else if (isLeftOneOccluder) {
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
          edgeYCm: p.occluderOffsetYCm + 2.02,
          lensRadiusCm: DEFAULT_LENS_RADIUS_CM,
          lensOffsetYCm: p.lensOffsetYCm,
          focalLengthCm: p.focalLengthCm,
          screenXCm: effectiveScreenX,
          maxRays: p.rayDisplayLevel === 1 ? 2 : 3,
          visible: showRays || p.rayDisplayLevel === 3,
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
      } else if (p.sourceKind === 'point-bulb') {
        // Miniature point light bulb on principal axis: multi-ray fan + volumetric light cone
        // showing converging (u > f), parallel (u = f), and diverging-but-bent-inward (u < f) emergence.
        const fanRays = computePointSourceFanRays3D(
          p.focalLengthCm,
          p.objectDistanceCm,
          p.sourceOffsetYCm,
          p.lensOffsetYCm,
          DEFAULT_LENS_RADIUS_CM,
          BENCH_MAX_X_CM - p.lensXCm,
          p.rayDisplayLevel === 1 ? 3 : 5,
        );
        rig.updatePointSourceRays({
          rays: fanRays,
          objectDistanceCm: p.objectDistanceCm,
          sourceYCm: p.sourceOffsetYCm,
          focalLengthCm: p.focalLengthCm,
          lensOffsetYCm: p.lensOffsetYCm,
          screenXCm: effectiveScreenX,
          screenOffsetYCm: p.screenOffsetYCm,
          occluderMode: p.occluderMode,
          occluderXCm: clampedOccX,
          occluderOffsetYCm: p.occluderOffsetYCm,
          visible: showRays,
          reverseRays: Boolean(p.reverseRays),
        });
        rig.updateLightCone(
          p.objectDistanceCm,
          p.sourceOffsetYCm,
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
        // Strictly clip principal rays to the physical glass lens aperture (DEFAULT_LENS_RADIUS_CM)
        // so rays NEVER bend in empty air outside the lens rim!
        const allRays = computeThreePrincipalRays3D(
          p.focalLengthCm,
          p.objectDistanceCm,
          tipY,
          p.lensOffsetYCm,
          BENCH_MIN_X_CM - p.lensXCm,
          BENCH_MAX_X_CM - p.lensXCm,
          DEFAULT_LENS_RADIUS_CM,
        );
        const visibleRays = p.rayDisplayLevel === 1 ? allRays.slice(0, 2) : allRays;
        rig.updatePrincipalRays(
          // A ray absorbed by an opaque card never refracts: stop it on the card (same occluder geometry
          // as the screen shader and the 3D apparatus).
          clipPrincipalRaysAtOccluder(visibleRays, {
            occluderMode: p.occluderMode,
            occluderXCm: clampedOccX,
            occluderOffsetYCm: p.occluderOffsetYCm,
            lensOffsetYCm: p.lensOffsetYCm,
          }),
          effectiveScreenX,
          isFrosted,
          showRays,
          p.screenOffsetYCm,
          Boolean(p.reverseRays),
        );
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
          0,
        );
      }

      // Update GPU shader uniforms
      const sampleCount = TIER_SAMPLE_COUNT[currentTier];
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
        if (Math.abs(candleBottomY - lastCandleBottomY) > 1e-4) {
          lastCandleBottomY = candleBottomY;
          updateCandleSourceTexture(candleTex, 0, candleBottomY, CANDLE_FLAME_HEIGHT_CM);
        }
      }
      screenMat.uniforms.uSourceTex!.value = p.sourceKind === 'candle' ? candleTex : fLedTex;
      screenDirty = true;
      } finally {
        checkDragStillValid?.(modeChanged);
      }
    };

    syncSceneRef.current = syncSceneFromProps;

    let isApplyingExternalPose = false;
    const applyCameraPoseRef = (pos: [number, number, number], target: [number, number, number]) => {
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
      if (Math.abs(camera.fov - targetFov) > 0.1) {
        camera.fov = targetFov;
        camera.updateProjectionMatrix();
      }
      controls.maxDistance = preset === 'eye-lab' ? 220 : 145;
      const xSign = p.mirrorOpticalX ? -1 : 1;
      const screenAbsX = p.lensXCm + xSign * p.screenDistanceCm;
      isApplyingExternalPose = true;
      if (preset === 'screen-rear') {
        camera.position.set(screenAbsX + xSign * 26, 3 + p.screenOffsetYCm, 16);
        controls.target.set(screenAbsX, p.screenOffsetYCm, 0);
      } else if (preset === 'mode-b-eye') {
        camera.position.set(p.lensXCm + 2.8, p.lensOffsetYCm + 1.0, 13.8);
        controls.target.set(p.lensXCm + 1.0, p.lensOffsetYCm, 0);
      } else if (p.isSplitPane && (preset === 'side-2d' || preset === 'studio')) {
        // Fit full optical bench (-50..+55 cm) cleanly in the upper-middle of each half-height split pane
        // with generous bottom clearance above the bottom-left pills & bottom-right watermark!
        const zPull = preset === 'side-2d' ? 84 : 88;
        camera.position.set(0, preset === 'side-2d' ? -1.5 : 3.0, zPull);
        controls.target.set(0, -5.5, 0);
      } else {
        camera.position.set(...cfg.pos);
        controls.target.set(...cfg.target);
      }
      controls.update();
      isApplyingExternalPose = false;
      loop.requestFrame();
    };

    // 3D Direct Raycast Dragging with automatic horizontal/vertical axis lock so horizontal sliding never drifts Y!
    const raycaster = new Raycaster();
    const pointerNdc = new Vector2();
    const dragPlane = new Plane(new Vector3(0, 0, 1), 0);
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
    let activePointerId: number | null = null;
    let dragAxis: 'none' | 'x' | 'y' = 'none';
    let dragStartHitX = 0;
    let dragStartHitY = 0;
    let dragStartValX = 0;
    let dragStartValY = 0;
    let dragOffsetX = 0;
    let dragOffsetY = 0;

    const getPointerNdc = (ev: PointerEvent) => {
      const rect = canvas.getBoundingClientRect();
      pointerNdc.x = ((ev.clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
      pointerNdc.y = -((ev.clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1;
    };

    const getDraggableTargets = () => {
      const mode = propsRef.current.labMode;
      if (mode === 'mode-b') {
        return [rig.sourceAssembly.dragHitbox, rig.lensAssembly.dragHitbox];
      }
      if (mode === 'mode-a') {
        return [
          ...(rig.occluderAssembly.group.visible ? [rig.occluderAssembly.dragHitbox] : []),
          ...(!propsRef.current.collimatedParallel ? [rig.sourceAssembly.dragHitbox] : []),
          rig.lensAssembly.dragHitbox,
          ...(!propsRef.current.screenRemoved ? [rig.screenAssembly.dragHitbox] : []),
        ];
      }
      if (mode === 'mode-c' && propsRef.current.eyeSubMode === 'view-lens') {
        return [
          ...(propsRef.current.eyeViewGlassesEnabled ? [eyeViewingRig.glassesDragHitbox] : []),
          eyeViewingRig.eyeDragHitbox,
          eyeViewingRig.objectDragHitbox,
        ];
      }
      return [];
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

    const onDragStart = (ev: Event) => {
      ev.preventDefault();
    };

    const intersectDragPlaneSafely = (): boolean => {
      if (Math.abs(raycaster.ray.direction.z) < 0.08) return false;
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

    const onPointerDown = (ev: PointerEvent) => {
      if (ev.button !== 0 || !ev.isPrimary || activePointerId !== null) return;
      window.getSelection()?.removeAllRanges();
      const targets = getDraggableTargets();
      if (targets.length === 0) return;
      getPointerNdc(ev);
      raycaster.setFromCamera(pointerNdc, camera);
      const hits = raycaster.intersectObjects(targets, false);
      if (hits.length === 0) return;
      // Abort drag cleanly if camera ray is nearly parallel to z=0 plane (prevents end-on fly-out / teleport)
      if (!intersectDragPlaneSafely()) return;

      const kind = hits[0]!.object.userData.dragTarget as
        | 'source'
        | 'lens'
        | 'screen'
        | 'occluder'
        | 'eye-view-eye'
        | 'eye-view-object'
        | 'eye-view-glasses';
      ev.stopImmediatePropagation();
      activeDrag = kind;
      activePointerId = ev.pointerId;
      dragAxis = kind === 'eye-view-eye' || kind === 'eye-view-object' || kind === 'eye-view-glasses' ? 'x' : 'none';
      controls.enabled = false;
      try {
        canvas.setPointerCapture(ev.pointerId);
      } catch {
        // Ignore NotFoundError on synthetic/interrupted pointer streams
      }
      canvas.style.cursor = 'grabbing';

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
        kind === 'eye-view-eye' || kind === 'eye-view-object'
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
    };

    const onPointerMove = (ev: PointerEvent) => {
      if (activeDrag && activePointerId !== null && ev.pointerId !== activePointerId) return;
      if (!activeDrag && ev.buttons !== 0) return;
      getPointerNdc(ev);
      raycaster.setFromCamera(pointerNdc, camera);

      // Provide instant hover cursor feedback ("grab") when hovering over any draggable 3D apparatus
      if (!activeDrag) {
        const targets = getDraggableTargets();
        if (targets.length > 0) {
          const hovered = raycaster.intersectObjects(targets, false).length > 0;
          canvas.style.cursor = hovered ? 'grab' : 'default';
        } else {
          canvas.style.cursor = 'default';
        }
        return;
      }

      if (!intersectDragPlaneSafely()) return;

      const p = propsRef.current;
      const dx = Math.abs(dragHitPoint.x - dragStartHitX);
      const dy = Math.abs(dragHitPoint.y - dragStartHitY);
      if (dragAxis === 'none') {
        if (p.labMode === 'mode-b') {
          // Mode B moves smoothly along the optical rail immediately with zero vertical-lock hesitation
          dragAxis = 'x';
        } else if (Math.hypot(dx, dy) > 0.18) {
          // Prefer horizontal sliding unless user clearly drags vertically (>1.55x horizontal delta)
          dragAxis = dy > dx * 1.55 ? 'y' : 'x';
        }
      }
      if (dragAxis === 'none') return;

      const rawX = dragAxis === 'x' ? dragHitPoint.x + dragOffsetX : dragStartValX;
      const rawY = dragAxis === 'y' ? dragHitPoint.y + dragOffsetY : dragStartValY;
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
        const snappedU = snapOpticalDistance(rawU, f, 0.45);
        p.onDragEyeViewObjU?.(Number(Math.max(4, Math.min(35, snappedU)).toFixed(1)));
      } else if (activeDrag === 'source') {
        if (dragAxis === 'x') {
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
          const snappedU = snapOpticalDistance(rawU, p.focalLengthCm, 0.45);
          p.onDragObjectDistance?.(Number(Math.max(minU, Math.min(maxU, snappedU)).toFixed(1)));
        } else if (p.labMode === 'mode-a') {
          if (p.sourceKind === 'candle') {
            const nextBaseY = Math.max(-6.9, Math.min(-1.5, rawY));
            p.onDragCandleBaseY?.(Number(nextBaseY.toFixed(1)));
          } else {
            const nextY = Math.max(-3.5, Math.min(3.5, rawY));
            p.onDragSourceOffsetY?.(Number((Math.abs(nextY) < 0.18 ? 0 : nextY).toFixed(1)));
          }
        }
      } else if (activeDrag === 'lens') {
        const freeRail = p.labMode === 'mode-b' || (p.labMode === 'mode-a' && Boolean(p.screenRemoved) && !p.isSplitPane);
        const railMinX = freeRail ? BENCH_MIN_X_CM + 12 : -20;
        const railMaxX = freeRail ? BENCH_MAX_X_CM - 12 : 20;
        const clampedWorldX = Math.max(railMinX, Math.min(railMaxX, rawX));
        const snappedWorldX = Math.abs(clampedWorldX) < 0.25 ? 0 : clampedWorldX;
        const nextLensX =
          dragAxis === 'x'
            ? Number((xSign * snappedWorldX).toFixed(1))
            : Number((xSign * p.lensXCm).toFixed(1));
        const nextLensY =
          dragAxis === 'y'
            ? Number((Math.abs(Math.max(-3.0, Math.min(3.0, rawY))) < 0.18 ? 0 : Math.max(-3.0, Math.min(3.0, rawY))).toFixed(1))
            : p.lensOffsetYCm;
        p.onDragLensPosition?.(nextLensX, nextLensY);
      } else if (activeDrag === 'screen') {
        if (dragAxis === 'x') {
          const rawDist = xSign * (rawX - p.lensXCm);
          let clampedDist = Math.max(MIN_SCREEN_DISTANCE_CM, Math.min(MAX_SCREEN_DISTANCE_CM, rawDist));
          const sol = solveThinLensParaxial(p.focalLengthCm, p.objectDistanceCm);
          if (sol.imageType === 'real' && sol.imageDistanceCm !== null) {
            if (Math.abs(clampedDist - sol.imageDistanceCm) <= 0.55) {
              clampedDist = sol.imageDistanceCm;
            }
          }
          p.onDragScreenDistance?.(Number(clampedDist.toFixed(1)));
        } else {
          const nextScreenY = Math.max(-1.0, Math.min(3.5, rawY));
          p.onDragScreenOffsetY?.(Number((Math.abs(nextScreenY) < 0.18 ? 0 : nextScreenY).toFixed(1)));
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
          const snappedOccX = p.occluderMode === 1 && Math.abs(clampedOcc) < 1.2 ? 0 : clampedOcc;
          p.onDragOccluderX?.(Number(snappedOccX.toFixed(1)));
        } else if (p.occluderMode === 1) {
          const clampedCutY = Math.max(-6.5, Math.min(5.5, rawY));
          p.onDragOccluderOffsetY?.(Number((Math.abs(clampedCutY) < 0.15 ? 0 : clampedCutY).toFixed(2)));
        } else {
          const clampedOneY = Math.max(-3.5, Math.min(3.5, rawY));
          p.onDragOccluderOffsetY?.(Number((Math.abs(clampedOneY) < 0.18 ? 0 : clampedOneY).toFixed(1)));
        }
      }
    };

    const resetDragState = (pointerId?: number) => {
      if (!activeDrag) return;
      const pid = pointerId ?? activePointerId;
      activeDrag = null;
      activePointerId = null;
      dragAxis = 'none';
      controls.enabled = true;
      canvas.style.cursor = 'default';
      if (pid !== null && canvas.hasPointerCapture(pid)) {
        try {
          canvas.releasePointerCapture(pid);
        } catch {
          // Ignore already-released pointer capture
        }
      }
    };

    checkDragStillValid = (modeChanged: boolean) => {
      if (!activeDrag) return;
      if (modeChanged) {
        resetDragState();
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
        resetDragState();
      }
    };

    const endDrag = (ev: PointerEvent) => {
      if (!activeDrag) return;
      if (activePointerId !== null && ev.pointerId !== activePointerId) return;
      resetDragState(ev.pointerId);
    };

    const onWindowBlur = () => {
      resetDragState();
    };

    // Capture phase ensures direct 3D apparatus drag preempts OrbitControls rotation cleanly
    canvas.addEventListener('dragstart', onDragStart);
    canvas.addEventListener('pointerdown', onPointerDown, { capture: true });
    canvas.addEventListener('pointermove', onPointerMove);
    canvas.addEventListener('pointerup', endDrag);
    canvas.addEventListener('pointercancel', endDrag);
    canvas.addEventListener('lostpointercapture', endDrag);
    window.addEventListener('blur', onWindowBlur);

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
      let keepAnimating = false;

      // Advance Nezha martial-arts choreography & real-time 3D conjugate image when playing
      if (p.labMode === 'mode-b' && p.modeBObject === 'nezha' && p.modeBNezhaPlaying) {
        const rawDt = prevFrameTs > 0 ? (now - prevFrameTs) / 1000 : 1 / 60;
        const dtSec = rawDt > 0 ? Math.min(0.05, rawDt) : 1 / 60;
        if (modeBRig.tick(dtSec)) {
          keepAnimating = true;
        }
      }

      // Dynamic candle flame subtle animation (strictly Mode A & non-collimated; zero idle spin in Mode B/C/D!)
      const isModeA = !p.labMode || p.labMode === 'mode-a';
      if (isModeA && !p.collimatedParallel && p.sourceKind === 'candle') {
        keepAnimating = true;
        const phase = now * 0.006;
        rig.sourceAssembly.candleFlameGroup.rotation.x = Math.sin(phase) * 0.05;
        rig.spatialImage.candleFlameGroup.rotation.x = Math.sin(phase) * 0.05;
        const sig = `${p.candleBaseYCm.toFixed(2)}_${p.waxHeightCm.toFixed(2)}_${Math.floor(now / 55)}`;
        if (now - lastCandleUpdateMs >= 55 && sig !== lastCandleSignature) {
          lastCandleUpdateMs = now;
          lastCandleSignature = sig;
          const candleBottomY = p.candleBaseYCm + p.waxHeightCm;
          lastCandleBottomY = candleBottomY;
          updateCandleSourceTexture(candleTex, phase, candleBottomY, CANDLE_FLAME_HEIGHT_CM);
          screenMat.uniforms.uSourceTex!.value = candleTex;
          screenDirty = true;
        }
      }

      if (isModeA) {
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
      if (p.labMode === 'mode-b') {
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
      // aperture-clipped magnified virtual image inside the lens rim — NOT the real object behind it!
      const hitsLensAperture = (targetX: number, lensX: number, maxR: number): boolean => {
        const denom = targetX - camera.position.x;
        if (Math.abs(denom) <= 1e-3) return false;
        const tLens = (lensX - camera.position.x) / denom;
        if (tLens <= 0 || tLens >= 1) return false;
        const zAtLens = camera.position.z + tLens * (0 - camera.position.z);
        return Math.abs(zAtLens) < maxR;
      };

      const xSign = p.mirrorOpticalX ? -1 : 1;
      const solView =
        isModeA && !p.collimatedParallel
          ? solveThinLensParaxial(p.focalLengthCm, p.objectDistanceCm, p.lensOffsetYCm)
          : null;
      const dxFromLens = camera.position.x - p.lensXCm;
      const lensDistXZ = Math.max(1e-3, Math.hypot(dxFromLens, camera.position.z));
      const modeAImgX =
        solView?.imageType === 'virtual' && solView.imageDistanceCm !== null
          ? p.lensXCm + xSign * solView.imageDistanceCm
          : null;
      const modeAObjX = p.lensXCm - xSign * p.objectDistanceCm;
      const virtualHitsAperture =
        modeAImgX !== null &&
        (hitsLensAperture(modeAImgX, p.lensXCm, 3.65) || hitsLensAperture(modeAObjX, p.lensXCm, 3.65));
      const isViewingFromImageSide =
        dxFromLens * xSign > 1.5 &&
        Math.abs(dxFromLens) / lensDistXZ >= 0.55 &&
        virtualHitsAperture;
      const useModeAVirtualPortal = Boolean(
        isModeA &&
          !p.collimatedParallel &&
          solView?.imageType === 'virtual' &&
          solView.imageDistanceCm !== null &&
          rig.spatialImage.group.visible &&
          isViewingFromImageSide,
      );

      const isEyeViewLens = p.labMode === 'mode-c' && p.eyeSubMode === 'view-lens';
      const eyePortal = isEyeViewLens ? eyeViewingRig.getPortalState() : null;
      const eyeDxFromLens = camera.position.x;
      const eyeLensDistXZ = Math.max(1e-3, Math.hypot(eyeDxFromLens, camera.position.z));
      const eyeHitsAperture =
        eyePortal !== null &&
        eyePortal.isVirtual &&
        eyePortal.visible &&
        eyePortal.primaryImageXCm !== null &&
        (hitsLensAperture(eyePortal.primaryImageXCm, 0, eyePortal.lensRadiusCm * 0.96) ||
          hitsLensAperture(-eyePortal.objectDistanceCm, 0, eyePortal.lensRadiusCm * 0.96));
      const useEyeViewVirtualPortal = Boolean(
        eyeHitsAperture &&
          eyeDxFromLens > 1.5 &&
          Math.abs(eyeDxFromLens) / eyeLensDistXZ >= 0.55,
      );

      // Pass 1: Main scene (optical bench + physical glass lens transmission or virtual stencil portal)
      if (useModeAVirtualPortal) {
        virtualPortalPass.render({
          renderer,
          scene,
          camera,
          rig,
          lensXCm: p.lensXCm,
          lensOffsetYCm: p.lensOffsetYCm,
        });
      } else if (useEyeViewVirtualPortal && eyePortal) {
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
      if (p.labMode === 'mode-b') {
        if (p.focalLengthCm <= 2.2) {
          const solB = solveThinLensParaxial(p.focalLengthCm, p.objectDistanceCm, p.lensOffsetYCm);
          const retinaCm = p.modeBRetinaDistCm ?? p.focalLengthCm * EYE_N_VITREOUS;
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
      // Billboard shared F / 2F beacons in eye-viewing-lens mode so rings stay crisp from any camera angle
      if (p.labMode === 'mode-c' && p.eyeSubMode === 'view-lens') {
        for (const beacon of eyeViewingRig.focalBeacons) {
          beacon.quaternion.copy(camera.quaternion);
        }
      }
      // Pass 3: F / 2F optical-axis beacons (billboarded to face camera).
      if (isModeA || p.labMode === 'mode-b') {
        const isModeBOverlay = p.labMode === 'mode-b';
        const useDepthTest = !isModeBOverlay;
        const showAxisBeacons = p.focalLengthCm > 2.2;
        const sourceAbsX = p.lensXCm - xSign * p.objectDistanceCm;
        const screenAbsX = p.lensXCm + xSign * p.screenDistanceCm;
        rig.setFocalBeaconsDepthTest(useDepthTest);
        for (const beacon of rig.focalOverlayGroup.children) {
          beacon.quaternion.copy(camera.quaternion);
          const inRange = beacon.userData.inRange !== false;
          if (!showAxisBeacons || !inRange) {
            beacon.visible = false;
          } else if (isModeBOverlay) {
            beacon.visible = true;
          } else {
            const bx = beacon.position.x;
            const hitsSource = !p.collimatedParallel && Math.abs(bx - sourceAbsX) < 0.78;
            const hitsLens = Math.abs(bx - p.lensXCm) < 0.65;
            const hitsScreen = !p.screenRemoved && Math.abs(bx - screenAbsX) < 0.78;
            beacon.visible = !(hitsSource || hitsLens || hitsScreen);
          }
        }
        const prevAutoClear = renderer.autoClear;
        try {
          renderer.autoClear = false;
          renderer.render(overlayScene, camera);
        } finally {
          renderer.autoClear = prevAutoClear;
        }
      }
      // Mode B optional independent Retina Imaging Window (shows full uncut inverted 3D real image on retina + circular bokeh defocus!)
      if (p.labMode === 'mode-b' && p.modeBRetinaEnabled && !p.isSplitPane) {
        renderer.getSize(rendererLogicalSize);
        modeBRig.setRealImageRetinaOpaqueOverride(true);
        try {
          retinaPass.render({
            renderer,
            imageScene,
            quadCam: screenQuadCam,
            viewportW: rendererLogicalSize.x,
            viewportH: rendererLogicalSize.y,
            focalLengthCm: p.focalLengthCm,
            objectDistanceCm: p.objectDistanceCm,
            modeBObject: p.modeBObject,
            lensXCm: p.lensXCm,
            lensOffsetYCm: p.lensOffsetYCm,
            blurFactor: p.modeBRetinaBlurFactor ?? 0,
            rightOffsetPx: p.overlayRightOffsetPx ?? 346,
            hideMarker: modeBRig.imgCenterMarker,
          });
        } finally {
          modeBRig.setRealImageRetinaOpaqueOverride(false);
        }
      }

      // Optional draggable circular brass magnifying glass lens (works across ALL modes A/B/C/D!)
      if (p.screenLoupeEnabled && !p.isSplitPane) {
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
        resetDragState();
        propsRef.current.onRenderStatusChange?.({
          ready: false,
          error: 'WebGL 上下文已丢失，正在尝试恢复…',
        });
      },
      onRestored: () => {
        isContextLost = false;
        envEpoch += 1;
        // Release context-bound offscreen render targets and reset quality governor samples after context loss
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
    // Initial framing for split-view panes (strictly after `loop` is initialized — zero TDZ!)
    if (propsRef.current.isSplitPane) {
      camera.fov = 34;
      camera.updateProjectionMatrix();
      applyCameraPoseRef([0, 3.0, 88], [0, -5.5, 0]);
    }
    syncSceneFromProps();
    loop.requestFrame();
    propsRef.current.onRenderStatusChange?.({ ready: true });

    return () => {
      isDisposed = true;
      propsRef.current.onRegisterPoseApplier?.(null);
      propsRef.current.onRegisterPoseGetter?.(null);
      loop.dispose();
      unbindRecovery();
      resizeObserver?.disconnect();
      window.removeEventListener('resize', onResize);
      window.removeEventListener('blur', onWindowBlur);
      document.removeEventListener('visibilitychange', onVisibility);
      canvas.removeEventListener('dragstart', onDragStart);
      canvas.removeEventListener('pointerdown', onPointerDown, { capture: true });
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerup', endDrag);
      canvas.removeEventListener('pointercancel', endDrag);
      canvas.removeEventListener('lostpointercapture', endDrag);
      controls.dispose();
      modeBRig.dispose();
      eyeRig.dispose();
      eyeViewingRig.dispose();
      thickLensRig.dispose();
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
    };
  }, []);

  // Keep propsRef synced after commit (runs before subsequent effects in declaration order)
  useEffect(() => {
    propsRef.current = props;
  });

  // Fine-grained scene sync: ONLY rebuild 3D apparatus/rays/shader when optical/scene inputs change
  // (loupe drag, split-pane camera sync, section cut, or retina blur skip full rebuild and only request render!)
  useEffect(() => {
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
    props.screenMaterial,
    props.collimatedParallel,
    props.occluderMode,
    props.occluderXCm,
    props.occluderOffsetYCm,
    props.rayDisplayLevel,
    props.showSpatialImage,
    props.showBlindZone,
    props.reversibilityGhostXCm,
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
