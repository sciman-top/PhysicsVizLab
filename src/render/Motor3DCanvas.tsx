import { useEffect, useRef, useState } from 'react';
import {
  Color,
  DirectionalLight,
  HemisphereLight,
  Mesh,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  PerspectiveCamera,
  Scene,
  Vector3,
  type Object3D,
  type WebGLRenderer,
} from 'three';
import dcMotorGlbUrl from '../../assets/models/dc-motor/dc-motor.glb?url';
import dcMotorSpec from '../../assets/models/dc-motor/dc-motor.source.json';
import {
  consumeFixedTimestep,
  createFixedTimestepAccumulator,
  lerpAngle,
  scaleFrameDelta,
} from '../domain/dynamics';
import {
  createMotorSimState,
  snapStepMotorAngle,
  snapshotMotorSimState,
  stepMotorSimState,
  type MotorMode,
  type MotorSimState,
  type MotorState,
} from '../domain/dc-motor';
import { COLORS } from '../design/tokens';
import { prefersReducedMotion } from '../runtime/reducedMotion';
import { createCameraMotionRig } from './cameraMotionRig';
import { createSafeFrameLoop } from './frameScheduler';
import {
  bindWebGLContextRecovery,
  createStudioGltfLoader,
  createStudioOrbitControls,
  createStudioRenderer,
  disposeObject,
  loadStudioGltf,
  refreshProceduralTextures,
} from './ThreeSceneHost';
import {
  computeSafeFlexWirePath,
  createCommutationSparkSystem,
  createCurrentBeadsSystem,
  createDynamicWire3D,
  createFaceBadge,
  createMagneticFieldArrows,
  createVectorArrow3D,
} from './motor3dVisuals';
import {
  bindPageVisibilityPause,
  computeCappedPixelRatio,
  createQualityGovernor,
  type QualityMode,
  type QualityTier,
} from './qualityGovernor';
import {
  configureStudioKeyShadow,
  createLabBenchContactShadow,
  createLabMicroSurfaceMaps,
  createLabStudioTabletop,
  createSoftShadowFloor,
  createStudioBackdropTexture,
  createTeachingStudioEnv,
  tunePhysicalLabMaterials,
  upgradeStudioEnvironment,
} from './studioLookDev';

export type MotorStepRequest = {
  id: number;
  dir: -1 | 1;
};

export type Motor3DCanvasProps = {
  mode: MotorMode;
  reverseMagnetic: boolean;
  reversePower: boolean;
  showB: boolean;
  showI: boolean;
  showF: boolean;
  translucent: boolean;
  playing: boolean;
  speed: number;
  resetSignal: number;
  stepRequest: MotorStepRequest | null;
  qualityMode?: QualityMode;
  onQualityTierChange?: (tier: QualityTier) => void;
  onPhaseHintChange?: (hint: string) => void;
  onRenderStatusChange?: (status: { ready: boolean; error?: string }) => void;
};

const DEFAULT_CAM_POS = new Vector3(2.22, 2.72, 9.15);
const DEFAULT_CAM_TARGET = new Vector3(0, -0.46, 0.96);

const POLE_NORTH_COLOR = new Color(COLORS.poleNorth);
const POLE_SOUTH_COLOR = new Color(COLORS.poleSouth);

function setMeshColor(obj: Object3D | null, color: Color): void {
  if (!obj) return;
  obj.traverse((child) => {
    if (!(child instanceof Mesh)) return;
    const mats = Array.isArray(child.material) ? child.material : [child.material];
    for (const mat of mats) {
      if (mat instanceof MeshStandardMaterial) {
        mat.color.copy(color);
      }
    }
  });
}

function setMeshTranslucent(obj: Object3D | null, translucent: boolean, opacity = 0.22): void {
  if (!obj) return;
  obj.traverse((child) => {
    if (!(child instanceof Mesh)) return;
    const mats = Array.isArray(child.material) ? child.material : [child.material];
    for (const mat of mats) {
      if (mat instanceof MeshStandardMaterial) {
        mat.transparent = translucent;
        mat.opacity = translucent ? opacity : 1;
        mat.depthWrite = !translucent;
        mat.needsUpdate = true;
      }
    }
  });
}

export function Motor3DCanvas({
  mode,
  reverseMagnetic,
  reversePower,
  showB,
  showI,
  showF,
  translucent,
  playing,
  speed,
  resetSignal,
  stepRequest,
  qualityMode = 'auto',
  onQualityTierChange,
  onPhaseHintChange,
  onRenderStatusChange,
}: Motor3DCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [contextLost, setContextLost] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const renderStatusCallbackRef = useRef(onRenderStatusChange);
  const simRef = useRef<MotorSimState>(createMotorSimState());
  const prevSimRef = useRef<MotorSimState>(createMotorSimState());
  const accRef = useRef(createFixedTimestepAccumulator(1 / 120, 0.25));
  const beadPhaseRef = useRef(0);

  const paramsRef = useRef({
    mode,
    reverseMagnetic,
    reversePower,
    showB,
    showI,
    showF,
    translucent,
    playing,
    speed,
    qualityMode,
    onQualityTierChange,
    onPhaseHintChange,
  });

  const requestRenderRef = useRef<(() => void) | null>(null);
  const triggerCameraResetRef = useRef<(() => void) | null>(null);
  const setQualityModeRef = useRef<((mode: QualityMode) => void) | null>(null);
  const isFirstResetRef = useRef(true);

  useEffect(() => {
    renderStatusCallbackRef.current = onRenderStatusChange;
    paramsRef.current = {
      mode,
      reverseMagnetic,
      reversePower,
      showB,
      showI,
      showF,
      translucent,
      playing,
      speed,
      qualityMode,
      onQualityTierChange,
      onPhaseHintChange,
    };
    setQualityModeRef.current?.(qualityMode);
    requestRenderRef.current?.();
  }, [
    mode,
    reverseMagnetic,
    reversePower,
    showB,
    showI,
    showF,
    translucent,
    playing,
    speed,
    qualityMode,
    onQualityTierChange,
    onPhaseHintChange,
    onRenderStatusChange,
  ]);

  useEffect(() => {
    if (!stepRequest) return;
    const nextTheta = snapStepMotorAngle(simRef.current.theta, stepRequest.dir, 15);
    simRef.current.theta = nextTheta;
    simRef.current.omega = 0;
    prevSimRef.current.theta = nextTheta;
    prevSimRef.current.omega = 0;
    accRef.current.accumulator = 0;
    beadPhaseRef.current = (beadPhaseRef.current + (stepRequest.dir > 0 ? 0.08 : -0.08) + 1) % 1;
    requestRenderRef.current?.();
  }, [stepRequest]);

  useEffect(() => {
    simRef.current = createMotorSimState();
    prevSimRef.current = createMotorSimState();
    accRef.current.accumulator = 0;
    beadPhaseRef.current = 0;
    if (isFirstResetRef.current) {
      isFirstResetRef.current = false;
    } else {
      triggerCameraResetRef.current?.();
    }
    requestRenderRef.current?.();
  }, [resetSignal]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    let disposed = false;
    let pageHidden = typeof document !== 'undefined' && document.hidden;
    let lastNow: number | null = null;
    let glbLoaded = false;
    let reportedReady = false;
    const reportFailure = (error: unknown) => {
      if (disposed) return;
      const message = error instanceof Error ? error.message : String(error);
      glbLoaded = false;
      reportedReady = false;
      canvas.dataset.renderError = message;
      canvas.dataset.renderEvidence = 'error';
      setLoadError(message);
      renderStatusCallbackRef.current?.({ ready: false, error: message });
    };

    let renderer: WebGLRenderer;
    try {
      renderer = createStudioRenderer({ canvas, alpha: false, toneMappingExposure: 1.06, shadowMapEnabled: false });
    } catch (err) {
      reportFailure(err);
      return;
    }

    const scene = new Scene();
    let studioEnv = createTeachingStudioEnv(renderer);
    const backdrop = createStudioBackdropTexture();
    scene.environment = studioEnv.texture;
    scene.background = backdrop.texture;
    // ADR-063: paint the procedural softbox first, then upgrade reflections to
    // the CC0 studio HDRI once decoded; canvas[data-studio-env] records the
    // final source so screenshot verification can wait deterministically.
    // The studio HDRI is brighter in its specular spots than the procedural
    // softbox this scene was calibrated against — with scene.environmentIntensity
    // left at the default 1.0 the coated stator magnets catch washed-out white
    // reflections, so the HDRI state is scaled down (fallback keeps the
    // original calibration). Eyeballed against 1080p shots, 2026-12-14.
    const HDRI_ENV_INTENSITY_SCALE = 0.32;
    let activeEnvBaseScale = 1.0;
    let envEpoch = 0;
    let contextLostFlag = false;
    const upgradeEnvAsync = () => {
      const epoch = ++envEpoch;
      const startEnv = studioEnv;
      void upgradeStudioEnvironment(
        renderer,
        scene,
        startEnv,
        () => disposed || contextLostFlag || epoch !== envEpoch,
        { disposePrevious: false },
      ).then((env) => {
        if (disposed || contextLostFlag || epoch !== envEpoch) {
          if (env.handle !== startEnv && env.handle !== studioEnv) env.handle.dispose();
          return;
        }
        if (env.handle !== studioEnv) {
          const prev = studioEnv;
          studioEnv = env.handle;
          prev.dispose();
        }
        scene.environment = studioEnv.texture;
        canvas.dataset.studioEnv = env.source;
        if (env.source === 'hdri-studio-512') {
          activeEnvBaseScale = HDRI_ENV_INTENSITY_SCALE;
          scene.environmentIntensity = activeEnvBaseScale * qualityGovernor.getProfile().envIntensityScale;
        }
        requestRender();
      });
    };
    upgradeEnvAsync();

    const camera = new PerspectiveCamera(34, 16 / 9, 0.1, 60);
    camera.position.copy(DEFAULT_CAM_POS);

    const controls = createStudioOrbitControls(camera, canvas, {
      target: DEFAULT_CAM_TARGET,
      dampingFactor: 0.085,
      enablePan: false,
      minDistance: 2.8,
      maxDistance: 12.5,
      maxPolarAngle: Math.PI * 0.92,
      minPolarAngle: 0.04,
    });

    // Soft studio 3-point lighting complementing PMREM softbox IBL
    const hemi = new HemisphereLight(0xdbeafe, 0x0f172a, 0.42);
    const keyLight = new DirectionalLight(0xfff5e6, 1.72);
    keyLight.position.set(4.5, 6.2, 5.5);
    configureStudioKeyShadow(keyLight, { halfExtent: 4.2, far: 22, bias: -0.0005, radius: 3.2 });
    const rimLight = new DirectionalLight(0x7dd3fc, 1.15);
    rimLight.position.set(-5.2, 3.0, -4.5);
    scene.add(hemi, keyLight, rimLight);

    const microMaps = createLabMicroSurfaceMaps({ size: 256, repeat: 2, seed: 20261230 });
    const studioTabletop = createLabStudioTabletop({
      width: 12.2,
      depth: 11.4,
      y: dcMotorSpec.footBottomY - 0.009,
      z: 0.65,
      style: 'phenolic-bench',
      microMaps,
    });
    scene.add(studioTabletop.mesh);

    const contactShadow = createLabBenchContactShadow({
      width: 6.6,
      depth: 7.2,
      y: dcMotorSpec.footBottomY - 0.004,
      footprint: 'central-oval',
      opacity: 0.76,
    });
    contactShadow.mesh.position.z = 0.65;
    scene.add(contactShadow.mesh);

    const shadowFloor = createSoftShadowFloor({
      radius: 7.2,
      y: dcMotorSpec.footBottomY - 0.001,
      z: 0.65,
      opacity: 0.34,
    });
    scene.add(shadowFloor.mesh);

    // Dynamic physics overlays (zero-GC pre-allocated handles)
    const magField = createMagneticFieldArrows();
    const arrowIRed = createVectorArrow3D(COLORS.vectorI, 'I', false, 0.024, 0.062, 0.18, 0.42);
    const arrowIBlue = createVectorArrow3D(COLORS.vectorI, 'I', false, 0.024, 0.062, 0.18, 0.42);
    const arrowFRed = createVectorArrow3D(COLORS.vectorF, 'F', true, 0.026, 0.068, 0.20, 0.44);
    const arrowFBlue = createVectorArrow3D(COLORS.vectorF, 'F', true, 0.026, 0.068, 0.20, 0.44);
    const currentBeads = createCurrentBeadsSystem(3);
    const sparks = createCommutationSparkSystem(
      dcMotorSpec.commOuterRadius + 0.015,
      dcMotorSpec.commZCenter,
    );
    const wireSegments = 30;
    const wirePointCount = wireSegments + 1;
    const wireLeft = createDynamicWire3D(COLORS.coilRed, 0.048, wireSegments, 12);
    const wireRight = createDynamicWire3D(COLORS.coilBlue, 0.048, wireSegments, 12);
    const flexWireBuf = new Float32Array(wirePointCount * 3);

    // Front face N/S magnet pole badges (placed cleanly above brush pillars) and +/- power supply badges
    const badgeLeftPole = createFaceBadge(0.60, 0.60, 'S', '#ffffff', 172);
    badgeLeftPole.mesh.position.set(-1.66, 0.44, dcMotorSpec.magnetHalfDepth + 0.012);
    const badgeRightPole = createFaceBadge(0.60, 0.60, 'N', '#ffffff', 172);
    badgeRightPole.mesh.position.set(1.66, 0.44, dcMotorSpec.magnetHalfDepth + 0.012);

    const badgePowerLeft = createFaceBadge(0.42, 0.42, '+', '#ffffff', 178);
    badgePowerLeft.mesh.position.set(dcMotorSpec.powerTerminalThree.left[0]!, -1.24, dcMotorSpec.powerZ + 0.308);
    const badgePowerRight = createFaceBadge(0.42, 0.42, '−', '#ffffff', 178);
    badgePowerRight.mesh.position.set(dcMotorSpec.powerTerminalThree.right[0]!, -1.24, dcMotorSpec.powerZ + 0.308);

    scene.add(
      magField.group,
      arrowIRed.group,
      arrowIBlue.group,
      arrowFRed.group,
      arrowFBlue.group,
      currentBeads.group,
      sparks.group,
      wireLeft.mesh,
      wireRight.mesh,
      badgeLeftPole.mesh,
      badgeRightPole.mesh,
      badgePowerLeft.mesh,
      badgePowerRight.mesh,
    );

    // GLB node references populated once loaded
    let modelRoot: Object3D | null = null;
    let rotorNode: Object3D | null = null;
    let commGroupNode: Object3D | null = null;
    let brushesGroupNode: Object3D | null = null;
    let noCommLeadExtNode: Object3D | null = null;
    let magnetLeftNode: Object3D | null = null;
    let magnetRightNode: Object3D | null = null;
    let powerPlateLeftNode: Object3D | null = null;
    let powerPlateRightNode: Object3D | null = null;
    let translucentNodes: Array<Object3D | null> = [];

    // Shared critically-damped camera glide controller (visual-ladder-and-motion.md)
    const cameraMotion = createCameraMotionRig(
      [DEFAULT_CAM_POS.x, DEFAULT_CAM_POS.y, DEFAULT_CAM_POS.z],
      [DEFAULT_CAM_TARGET.x, DEFAULT_CAM_TARGET.y, DEFAULT_CAM_TARGET.z],
      camera.fov,
    );

    // Scratch vectors (zero GC in render loop)
    const vFrom = new Vector3();
    const vTo = new Vector3();
    const vOff = new Vector3();
    const wP0 = new Vector3();
    const wP1 = new Vector3();
    const wP2 = new Vector3();
    const wP3 = new Vector3();
    const brushTermL = new Vector3(...(dcMotorSpec.brushTerminalThree.left as [number, number, number]));
    const brushTermR = new Vector3(...(dcMotorSpec.brushTerminalThree.right as [number, number, number]));
    const powerTermL = new Vector3(...(dcMotorSpec.powerTerminalThree.left as [number, number, number]));
    const powerTermR = new Vector3(...(dcMotorSpec.powerTerminalThree.right as [number, number, number]));

    let lastWidth = 0;
    let lastHeight = 0;
    let lastDpr = 0;
    let lastReverseMag: boolean | null = null;
    let lastReversePow: boolean | null = null;
    let lastTranslucent: boolean | null = null;
    let lastPhaseHint = '';

    const applyQualityProfile = (tier: QualityTier) => {
      const profile = qualityGovernor.getProfile();
      scene.environmentIntensity = activeEnvBaseScale * profile.envIntensityScale;
      studioTabletop.setHighTierPolish(tier === 'high');
      contactShadow.mesh.visible = profile.contactShadow;
      renderer.shadowMap.enabled = profile.shadows;
      keyLight.castShadow = profile.shadows;
      shadowFloor.mesh.visible = profile.shadows;
      renderer.shadowMap.needsUpdate = profile.shadows;
      canvas.dataset.qualityTier = tier;
      lastDpr = 0;
      paramsRef.current.onQualityTierChange?.(tier);
    };

    const qualityGovernor = createQualityGovernor({
      initialMode: paramsRef.current.qualityMode ?? 'auto',
      autoStartTier: 'balanced',
      onTierChange: (tier) => {
        applyQualityProfile(tier);
      },
    });
    setQualityModeRef.current = (nextMode) => {
      const nextTier = qualityGovernor.setMode(nextMode);
      applyQualityProfile(nextTier);
    };
    applyQualityProfile(qualityGovernor.getTier());

    const syncViewportSize = () => {
      const rect = canvas.getBoundingClientRect();
      const displayW = Math.max(1, Math.round(rect.width));
      const displayH = Math.max(1, Math.round(rect.height));
      const dpr = computeCappedPixelRatio(
        displayH,
        window.devicePixelRatio || 1,
        qualityGovernor.getTier(),
      );
      if (displayW !== lastWidth || displayH !== lastHeight || dpr !== lastDpr) {
        lastWidth = displayW;
        lastHeight = displayH;
        lastDpr = dpr;
        renderer.setPixelRatio(dpr);
        renderer.setSize(displayW, displayH, false);
        camera.aspect = displayW / displayH;
        camera.updateProjectionMatrix();
      }
    };

    const syncMetrics = (state: MotorState) => {
      canvas.dataset.mode = state.mode;
      canvas.dataset.currentDirection = String(state.currentDirection);
      canvas.dataset.forceDirection = String(state.forceDirection);
      canvas.dataset.manualSwap = String(state.manualSwap);
      canvas.dataset.theta = state.theta.toFixed(6);
      canvas.dataset.omega = state.omega.toFixed(6);
      canvas.dataset.torque = state.torque.toFixed(6);
      canvas.dataset.timeSeconds = state.timeSeconds.toFixed(6);
      if (glbLoaded) canvas.dataset.renderEvidence = 'drawn';
    };

    const applySceneState = (state: MotorState) => {
      const p = paramsRef.current;
      const theta = state.theta;
      const isComm = state.mode === 'commutator';

      // 1. Rotor rotation: exact single-axis mapping matching x = R*sin(theta), y = R*cos(theta)
      if (rotorNode) rotorNode.rotation.z = -theta;
      if (commGroupNode) commGroupNode.visible = isComm;
      if (brushesGroupNode) brushesGroupNode.visible = isComm;
      if (noCommLeadExtNode) noCommLeadExtNode.visible = !isComm;

      // 2. Magnet polarity: sync BOTH color (always Red N / Blue S) AND N/S front badges
      if (lastReverseMag !== state.reverseMagnetic) {
        lastReverseMag = state.reverseMagnetic;
        setMeshColor(magnetLeftNode, state.reverseMagnetic ? POLE_NORTH_COLOR : POLE_SOUTH_COLOR);
        setMeshColor(magnetRightNode, state.reverseMagnetic ? POLE_SOUTH_COLOR : POLE_NORTH_COLOR);
        badgeLeftPole.setLabel(state.reverseMagnetic ? 'N' : 'S');
        badgeRightPole.setLabel(state.reverseMagnetic ? 'S' : 'N');
      }

      // 2b. Optional translucency mode (magnets, 4 pillars/base, bearings & central shaft)
      if (lastTranslucent !== p.translucent) {
        lastTranslucent = p.translucent;
        for (const node of translucentNodes) {
          setMeshTranslucent(node, p.translucent, 0.22);
        }
        const badgeOpacity = p.translucent ? 0.78 : 1;
        if (!Array.isArray(badgeLeftPole.mesh.material)) badgeLeftPole.mesh.material.opacity = badgeOpacity;
        if (!Array.isArray(badgeRightPole.mesh.material)) badgeRightPole.mesh.material.opacity = badgeOpacity;
      }

      // 3. Power supply polarity: sync plates, +/- badges, and wire insulation colors
      const leftWireHex = state.reversePower ? COLORS.coilBlue : COLORS.coilRed;
      const rightWireHex = state.reversePower ? COLORS.coilRed : COLORS.coilBlue;
      if (lastReversePow !== state.reversePower) {
        lastReversePow = state.reversePower;
        setMeshColor(powerPlateLeftNode, state.reversePower ? POLE_SOUTH_COLOR : POLE_NORTH_COLOR);
        setMeshColor(powerPlateRightNode, state.reversePower ? POLE_NORTH_COLOR : POLE_SOUTH_COLOR);
        badgePowerLeft.setLabel(state.reversePower ? '−' : '+');
        badgePowerRight.setLabel(state.reversePower ? '+' : '−');
        wireLeft.setColor(leftWireHex);
        wireRight.setColor(rightWireHex);
      }

      // 4. External 3D circuit wires
      if (isComm) {
        wP0.copy(powerTermL);
        wP1.set(-1.38, -0.78, dcMotorSpec.powerZ - 0.12);
        wP2.set(-1.58, 0.34, dcMotorSpec.commZCenter + 0.42);
        wP3.copy(brushTermL);
        wireLeft.updateCurve(wP0, wP1, wP2, wP3);

        wP0.copy(powerTermR);
        wP1.set(1.38, -0.78, dcMotorSpec.powerZ - 0.12);
        wP2.set(1.58, 0.34, dcMotorSpec.commZCenter + 0.42);
        wP3.copy(brushTermR);
        wireRight.updateCurve(wP0, wP1, wP2, wP3);
      } else {
        // Original legacy pedagogy: in `manual_swap`, the program automatically swaps
        // the two external leads each time the coil crosses vertical equilibrium (sin(theta) > 0).
        const swap = state.mode === 'manual_swap' && Math.sin(theta) > 0;
        const leadR = dcMotorSpec.leadAxisOffset;
        const redLeadX = leadR * Math.sin(theta);
        const redLeadY = leadR * Math.cos(theta);
        const blueLeadX = -redLeadX;
        const blueLeadY = -redLeadY;

        const targetLeftX = swap ? blueLeadX : redLeadX;
        const targetLeftY = swap ? blueLeadY : redLeadY;
        const targetRightX = swap ? redLeadX : blueLeadX;
        const targetRightY = swap ? redLeadY : blueLeadY;

        // Full 360-degree collision-free flexible lead routing (clears front bearing, pillar & shaft)
        computeSafeFlexWirePath(
          powerTermL.x,
          powerTermL.y,
          powerTermL.z,
          targetLeftX,
          targetLeftY,
          -1,
          flexWireBuf,
          wirePointCount,
        );
        wireLeft.updatePolyline(flexWireBuf);

        computeSafeFlexWirePath(
          powerTermR.x,
          powerTermR.y,
          powerTermR.z,
          targetRightX,
          targetRightY,
          1,
          flexWireBuf,
          wirePointCount,
        );
        wireRight.updatePolyline(flexWireBuf);
      }

      // 5. B / I / F 3D vector arrows + current beads + lever arm + sparks
      const rx = dcMotorSpec.coilRadius * Math.sin(theta);
      const ry = dcMotorSpec.coilRadius * Math.cos(theta);
      const bx = -rx;
      const by = -ry;

      magField.update(state.magneticDirection, p.showB);

      const showCurrentVectors = p.showI && state.currentDirection !== 0;
      arrowIRed.setVisible(showCurrentVectors);
      arrowIBlue.setVisible(showCurrentVectors);
      if (showCurrentVectors) {
        // iDir = +1 -> Red flows into screen (-Z), Blue flows out (+Z)
        // Lift arrow slightly above/outside the copper tube so shaft & cone stay 100% clear
        const dz = -0.36 * state.currentDirection;
        const nrmR = Math.max(0.001, Math.hypot(rx, ry));
        const ux = rx / nrmR;
        const uy = ry / nrmR;
        const lift = 0.14;

        vFrom.set(rx + ux * lift, ry + uy * lift, -dz);
        vTo.set(rx + ux * lift, ry + uy * lift, dz);
        vOff.set(ux * 0.18, uy * 0.18 + 0.14, 0.14);
        arrowIRed.setEndpoints(vFrom, vTo, vOff);

        vFrom.set(bx - ux * lift, by - uy * lift, dz);
        vTo.set(bx - ux * lift, by - uy * lift, -dz);
        vOff.set(-ux * 0.18, -uy * 0.18 - 0.14, 0.14);
        arrowIBlue.setEndpoints(vFrom, vTo, vOff);
      }

      currentBeads.update(
        theta,
        dcMotorSpec.coilRadius,
        dcMotorSpec.coilHalfLength,
        state.currentDirection,
        beadPhaseRef.current,
        p.showI,
      );

      const showForceVectors = p.showF && state.forceDirection !== 0;
      arrowFRed.setVisible(showForceVectors);
      arrowFBlue.setVisible(showForceVectors);
      if (showForceVectors) {
        const clampedCurrentVisual = Math.max(0.25, Math.min(1.35, state.effectiveCurrentRatio));
        const fScale = 0.78 + 0.28 * clampedCurrentVisual;
        const fMag = 0.70 * fScale * state.forceDirection;
        const dirSign = Math.sign(fMag);

        // Anchor F arrows on the front half of the active straight conductor (z = 0.52,
        // strictly inside magnetHalfDepth = 1.04 & coilHalfLength = 0.92) and offset labels
        // inward toward the open central air gap so BOTH left and right opposite Ampère force
        // vectors stay unobstructed from the default 3/4 view without disabling depthTest.
        const forceZ = 0.52;
        const redInwardX = rx >= 0 ? -0.28 : 0.24;
        vFrom.set(rx, ry, forceZ);
        vTo.set(rx, ry + fMag, forceZ);
        vOff.set(redInwardX, dirSign > 0 ? 0.10 : -0.06, 0.22);
        arrowFRed.setEndpoints(vFrom, vTo, vOff);

        const blueInwardX = bx >= 0 ? -0.28 : 0.24;
        vFrom.set(bx, by, forceZ);
        vTo.set(bx, by - fMag, forceZ);
        vOff.set(blueInwardX, -dirSign > 0 ? 0.10 : -0.06, 0.22);
        arrowFBlue.setEndpoints(vFrom, vTo, vOff);
      }

      // Emit concise Mayer-signaling phase cue only on phase transitions (zero 60Hz React churn)
      let nextHint: string;
      if (state.mode === 'commutator') {
        nextHint = state.currentDirection === 0
          ? '换向瞬间 · 线圈靠惯性越过平衡位置'
          : '换向器通电 · 安培力矩驱动持续转动';
      } else if (state.mode === 'manual_swap') {
        nextHint = '换接演示 · 过平衡位置自动对调外接线';
      } else if (state.leverArmFactor < 0.14) {
        nextHint = '无换向器 · 到达平衡位置（力矩归零）';
      } else {
        const emDriveDir = Math.sin(state.theta) * state.magneticDirection * state.currentDirection;
        const isReverseBraking = Math.abs(state.omega) >= 0.05 && state.omega * emDriveDir < 0;
        nextHint = isReverseBraking
          ? '无换向器 · 越过平衡位置后受力反向阻转'
          : '无换向器 · 初始受力正向驱动，越过平衡位置后将反向阻转';
      }
      if (nextHint !== lastPhaseHint) {
        lastPhaseHint = nextHint;
        p.onPhaseHintChange?.(nextHint);
      }

      sparks.update(state.commutationSpark, state.timeSeconds, isComm);
    };

    const frameLoop = createSafeFrameLoop((now) => {
      const frameStartMs = performance.now();
      if (disposed || pageHidden || contextLostFlag) {
        lastNow = null;
        return false;
      }

      const p = paramsRef.current;
      const rawRealDt = lastNow !== null && now > lastNow ? (now - lastNow) / 1000 : 0;
      const dtReal = Math.min(rawRealDt, 0.05);
      lastNow = now;

      const liveOpts = {
        mode: p.mode,
        reverseMagnetic: p.reverseMagnetic,
        reversePower: p.reversePower,
        autoSwapOnCross: true,
      };

      let state: MotorState;
      if (p.playing && rawRealDt > 0) {
        const scaledDt = scaleFrameDelta(rawRealDt, p.speed, 0.05);
        const alpha = consumeFixedTimestep(accRef.current, scaledDt, (fixedDt) => {
          prevSimRef.current.timeSeconds = simRef.current.timeSeconds;
          prevSimRef.current.theta = simRef.current.theta;
          prevSimRef.current.omega = simRef.current.omega;
          const stepped = stepMotorSimState(simRef.current, fixedDt, liveOpts);
          if (stepped.currentDirection !== 0) {
            // Calm, human-readable current marker speed along the coil arms
            const clampedCurrent = Math.max(0.25, Math.min(1.35, stepped.effectiveCurrentRatio));
            const flowSpeed = 0.32 + 0.48 * clampedCurrent;
            beadPhaseRef.current = (beadPhaseRef.current + flowSpeed * fixedDt) % 1;
          }
        });
        const interpSim: MotorSimState = {
          timeSeconds: prevSimRef.current.timeSeconds + (simRef.current.timeSeconds - prevSimRef.current.timeSeconds) * alpha,
          theta: lerpAngle(prevSimRef.current.theta, simRef.current.theta, alpha),
          omega: prevSimRef.current.omega + (simRef.current.omega - prevSimRef.current.omega) * alpha,
        };
        state = snapshotMotorSimState(interpSim, liveOpts);
      } else {
        state = snapshotMotorSimState(simRef.current, liveOpts);
      }

      // Smooth critically-damped camera reset via shared cameraMotionRig
      if (cameraMotion.isActive()) {
        const dtCam = dtReal > 0 ? dtReal : 1 / 60;
        const glide = cameraMotion.step(dtCam);
        camera.position.set(glide.pos[0], glide.pos[1], glide.pos[2]);
        controls.target.set(glide.target[0], glide.target[1], glide.target[2]);
      }

      const dampingMoved = controls.update();
      syncViewportSize();
      applySceneState(state);

      renderer.render(scene, camera);
      if (glbLoaded && !reportedReady) {
        reportedReady = true;
        renderStatusCallbackRef.current?.({ ready: true });
      }
      const frameWorkMs = performance.now() - frameStartMs;
      const frameIntervalMs = rawRealDt > 0 ? rawRealDt * 1000 : 0;
      if (p.playing || cameraMotion.isActive()) {
        // Track actual wall-clock frame cadence (captures GPU/compositor slowdowns) alongside JS+submit work
        const observedMs = frameIntervalMs > 0 ? Math.max(frameWorkMs, frameIntervalMs) : frameWorkMs;
        qualityGovernor.recordFrameDuration(observedMs);
      }
      syncMetrics(state);

      const keepRunning = p.playing || cameraMotion.isActive() || dampingMoved;
      if (!keepRunning) lastNow = null;
      return keepRunning;
    });

    const requestRender = () => {
      if (!disposed && !pageHidden) frameLoop.requestFrame();
    };
    requestRenderRef.current = requestRender;

    const triggerCameraReset = () => {
      const immediate = prefersReducedMotion();
      cameraMotion.setGoal(
        [camera.position.x, camera.position.y, camera.position.z],
        [controls.target.x, controls.target.y, controls.target.z],
        camera.fov,
        [DEFAULT_CAM_POS.x, DEFAULT_CAM_POS.y, DEFAULT_CAM_POS.z],
        [DEFAULT_CAM_TARGET.x, DEFAULT_CAM_TARGET.y, DEFAULT_CAM_TARGET.z],
        camera.fov,
        immediate,
      );
      if (immediate) {
        camera.position.copy(DEFAULT_CAM_POS);
        controls.target.copy(DEFAULT_CAM_TARGET);
      }
      requestRender();
    };
    triggerCameraResetRef.current = triggerCameraReset;

    const onControlStart = () => {
      cameraMotion.cancel();
      requestRender();
    };
    const onControlChange = () => {
      requestRender();
    };
    controls.addEventListener('start', onControlStart);
    controls.addEventListener('change', onControlChange);

    // Prevent browser text selection hijack when dragging to orbit 3D view
    const onPointerDown = () => {
      window.getSelection()?.removeAllRanges();
    };
    const onDragStart = (e: DragEvent) => {
      e.preventDefault();
    };
    const onDblClick = () => {
      triggerCameraReset();
    };
    canvas.addEventListener('pointerdown', onPointerDown);
    canvas.addEventListener('dragstart', onDragStart);
    canvas.addEventListener('dblclick', onDblClick);
    const unbindContextRecovery = bindWebGLContextRecovery(canvas, {
      onLost: () => {
        contextLostFlag = true;
        canvas.dataset.renderError = 'webgl-context-lost';
        canvas.dataset.renderEvidence = 'context-lost';
        if (!disposed) setContextLost(true);
        reportedReady = false;
        renderStatusCallbackRef.current?.({ ready: false, error: 'webgl-context-lost' });
      },
      onRestored: () => {
        delete canvas.dataset.renderError;
        lastDpr = 0;
        if (!disposed) {
          contextLostFlag = false;
          studioEnv.dispose();
          activeEnvBaseScale = 1.0;
          studioEnv = createTeachingStudioEnv(renderer);
          scene.environment = studioEnv.texture;
          scene.environmentIntensity = activeEnvBaseScale * qualityGovernor.getProfile().envIntensityScale;
          upgradeEnvAsync();
          refreshProceduralTextures([scene]);
          if (renderer.shadowMap.enabled) renderer.shadowMap.needsUpdate = true;
          setContextLost(false);
          requestRender();
        }
      },
    });

    const unbindVisibility = bindPageVisibilityPause(
      () => {
        pageHidden = true;
        lastNow = null;
      },
      () => {
        pageHidden = false;
        lastNow = null;
        requestRender();
      },
    );

    const onViewportResize = () => requestRender();
    const observer = new ResizeObserver(onViewportResize);
    observer.observe(canvas);
    window.addEventListener('resize', onViewportResize);

    // Load parametric Blender 4.5 GLB
    const loader = createStudioGltfLoader();
    loadStudioGltf(loader, dcMotorGlbUrl, (gltf) => {
      if (disposed) {
        disposeObject(gltf.scene);
        return;
      }
      modelRoot = gltf.scene;
      // Upgrade scalar apparatus materials with physical clearcoat + micro-surface grain
      // while preserving Cycles baked AO (aoMap on TEXCOORD_1) and the nameplate ORM carrier.
      const upgradedMats = new Map<MeshStandardMaterial, MeshPhysicalMaterial>();
      modelRoot.traverse((obj) => {
        if (!(obj instanceof Mesh)) return;
        obj.castShadow = true;
        obj.receiveShadow = true;
        const oldMat = obj.material;
        if (!(oldMat instanceof MeshStandardMaterial)) return;
        if (oldMat.name === 'PowerSupply_Housing_Mat') return;

        let nextMat = upgradedMats.get(oldMat);
        if (!nextMat) {
          const nm = `${obj.name} ${oldMat.name}`.toLowerCase();
          const isMagnetOrPlate = nm.includes('magnet') || nm.includes('polarity');
          const isCastBase = nm.includes('base') || nm.includes('pillar') || nm.includes('cradle');
          const isBrassOrComm =
            nm.includes('brass') || nm.includes('commutator') || nm.includes('holder') || nm.includes('terminal') || nm.includes('busbar');
          const isSteel = nm.includes('shaft') || nm.includes('spring') || nm.includes('bearing');

          nextMat = new MeshPhysicalMaterial({
            name: oldMat.name,
            color: oldMat.color.clone(),
            metalness: oldMat.metalness,
            roughness: oldMat.roughness,
            ...(oldMat.aoMap ? { aoMap: oldMat.aoMap, aoMapIntensity: 0.92 } : {}),
            ...(isMagnetOrPlate
              ? {
                  bumpMap: microMaps.enamelBump,
                  bumpScale: 0.004,
                  roughnessMap: microMaps.enamelRoughness,
                  roughness: 0.85,
                  clearcoat: 0.72,
                  clearcoatRoughness: 0.16,
                }
              : isCastBase
                ? {
                    bumpMap: microMaps.castIronBump,
                    bumpScale: 0.012,
                    roughnessMap: microMaps.castIronRoughness,
                    roughness: 0.96,
                    clearcoat: 0.12,
                    clearcoatRoughness: 0.36,
                  }
                : isBrassOrComm
                  ? {
                      bumpMap: microMaps.turnedMetalBump,
                      bumpScale: 0.005,
                      roughnessMap: microMaps.turnedMetalRoughness,
                      roughness: 0.88,
                      ...(obj.geometry.hasAttribute('tangent') ? { anisotropy: 0.52, anisotropyRotation: 0 } : {}),
                      clearcoat: 0.18,
                      clearcoatRoughness: 0.22,
                    }
                  : isSteel
                    ? {
                        bumpMap: microMaps.brushedBump,
                        bumpScale: 0.006,
                        roughnessMap: microMaps.brushedRoughness,
                        roughness: 0.86,
                        ...(obj.geometry.hasAttribute('tangent') ? { anisotropy: 0.64, anisotropyRotation: Math.PI * 0.5 } : {}),
                      }
                    : {}),
          });
          upgradedMats.set(oldMat, nextMat);
          oldMat.dispose();
        }
        obj.material = nextMat;
      });
      tunePhysicalLabMaterials(modelRoot);
      scene.add(modelRoot);

      const names = dcMotorSpec.stableNodeNames;
      rotorNode = modelRoot.getObjectByName(names.rotor) ?? null;
      commGroupNode = modelRoot.getObjectByName(names.commutatorGroup) ?? null;
      brushesGroupNode = modelRoot.getObjectByName(names.brushesGroup) ?? null;
      noCommLeadExtNode = modelRoot.getObjectByName(names.noCommLeadExtGroup) ?? null;
      magnetLeftNode = modelRoot.getObjectByName(names.magnetLeft) ?? null;
      magnetRightNode = modelRoot.getObjectByName(names.magnetRight) ?? null;
      powerPlateLeftNode = modelRoot.getObjectByName(names.powerPlateLeft) ?? null;
      powerPlateRightNode = modelRoot.getObjectByName(names.powerPlateRight) ?? null;
      const missingNodes = [
        !rotorNode ? names.rotor : null,
        !commGroupNode ? names.commutatorGroup : null,
        !brushesGroupNode ? names.brushesGroup : null,
        !magnetLeftNode ? names.magnetLeft : null,
        !magnetRightNode ? names.magnetRight : null,
      ].filter(Boolean);
      if (missingNodes.length > 0) {
        scene.remove(modelRoot);
        disposeObject(modelRoot);
        modelRoot = null;
        reportFailure(new Error(`GLB_MISSING_NODES:${missingNodes.join(',')}`));
        return;
      }
      translucentNodes = [
        magnetLeftNode,
        magnetRightNode,
        modelRoot.getObjectByName(names.baseCradle) ?? null,
        modelRoot.getObjectByName(names.shaftBearings) ?? null,
        modelRoot.getObjectByName(names.brushPillarLeft) ?? null,
        modelRoot.getObjectByName(names.brushPillarRight) ?? null,
        modelRoot.getObjectByName(names.shaft) ?? null,
        modelRoot.getObjectByName(names.shaftIndex) ?? null,
      ];
      lastReverseMag = null;
      lastReversePow = null;
      lastTranslucent = null;
      glbLoaded = true;
      requestRender();
    }, (err) => {
      reportFailure(err);
    });

    requestRender();

    return () => {
      disposed = true;
      requestRenderRef.current = null;
      triggerCameraResetRef.current = null;
      setQualityModeRef.current = null;
      frameLoop.dispose();
      unbindVisibility();
      observer.disconnect();
      window.removeEventListener('resize', onViewportResize);
      controls.removeEventListener('start', onControlStart);
      controls.removeEventListener('change', onControlChange);
      controls.dispose();
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('dragstart', onDragStart);
      canvas.removeEventListener('dblclick', onDblClick);
      unbindContextRecovery();

      if (modelRoot) disposeObject(modelRoot);
      magField.dispose();
      arrowIRed.dispose();
      arrowIBlue.dispose();
      arrowFRed.dispose();
      arrowFBlue.dispose();
      currentBeads.dispose();
      sparks.dispose();
      wireLeft.dispose();
      wireRight.dispose();
      badgeLeftPole.dispose();
      badgeRightPole.dispose();
      badgePowerLeft.dispose();
      badgePowerRight.dispose();
      keyLight.shadow.dispose();
      contactShadow.dispose();
      shadowFloor.dispose();
      studioTabletop.dispose();
      microMaps.dispose();
      backdrop.dispose();
      studioEnv.dispose();
      renderer.dispose();
    };
  }, []);

  return (
    <>
      <canvas
        ref={canvasRef}
        className="motor-canvas motor-canvas-3d"
        aria-label="直流电动机 3D 实时教学画面"
        data-testid="motor-canvas"
      />
      {contextLost && (
        <div className="webgl-context-banner" role="alert">
          <strong>3D 渲染上下文已重置</strong>
          <p>教室核显驱动正在恢复 WebGL 画面；如未自动恢复，请点击下方按钮重新加载。</p>
          <button type="button" className="primary-action" onClick={() => window.location.reload()}>
            刷新恢复
          </button>
        </div>
      )}
      {loadError && (
        <div className="webgl-context-banner" role="alert">
          <strong>3D 模型加载失败</strong>
          <p>模型未能完整读取，当前画面尚未就绪。请重新加载课件。</p>
          <p>诊断信息：{loadError}</p>
          <button type="button" className="primary-action" onClick={() => window.location.reload()}>
            刷新恢复
          </button>
        </div>
      )}
    </>
  );
}
