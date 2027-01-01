import { useEffect, useRef, useState } from 'react';
import {
  BoxGeometry,
  DirectionalLight,
  HemisphereLight,
  Mesh,
  MeshBasicMaterial,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  PerspectiveCamera,
  Plane,
  Scene,
  Vector3,
  type Color,
  type Object3D,
  type Raycaster,
  type WebGLRenderer,
} from 'three';
import type { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import v3ModelUrl from '../../../assets/models/rheostat/rheostat.glb?url';
import v3Spec from '../../../assets/models/rheostat/rheostat.source.json';
import { FONT_STACK } from '../../design/tokens';
import { getEffectiveCanvasScale } from '../../runtime/viewportScale';
import {
  bindWebGLContextRecovery,
  computeAdaptiveDragPlane,
  createStudioGltfLoader,
  createStudioOrbitControls,
  createStudioRenderer,
  disposeObject,
  loadStudioGltf,
  refreshProceduralTextures,
} from '../ThreeSceneHost';
import { createSafeFrameLoop } from '../frameScheduler';
import {
  createThreePointerDragController,
  type ThreePointerDragController,
} from '../threePointerDrag';
import {
  createSecondOrderVec3,
  resetSecondOrderVec3,
  stepSecondOrderVec3,
  type SecondOrderVec3State,
} from '../../domain/dynamics';
import { prefersReducedMotion } from '../../runtime/reducedMotion';
import {
  bindPageVisibilityPause,
  computeCappedPixelRatio,
  createQualityGovernor,
  type QualityMode,
  type QualityTier,
} from '../qualityGovernor';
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
} from '../studioLookDev';
import {
  ASSEMBLY_STEPS,
  evaluateLegacyConn,
  type FocusPartId,
  type LegacyConnCode,
  type V3Mode,
} from './legacyAdapter';
import {
  applyRedCoilRange,
  createFullV3RedCoil,
  type RedCoilBundle,
  v3ContinuousContactU,
} from './helixMath';
import { createExternalLeadsSystem, type ExternalLeadsSystem } from './externalLeads';
import {
  type ChibiRunner,
  createChibiRunner,
  setCharacterOrientation,
} from './chibiRunner';
import { evaluateRunnerPoseByTime, getConnTerminals } from './physicalSchedule';

export type Props = {
  active?: boolean;
  mode: V3Mode;
  conn: LegacyConnCode;
  sliderP: number;
  xray: boolean;
  showLabels: boolean;
  focusPart: FocusPartId | null;
  focusPulseSignal: number;
  resetSignal: number;
  assemblyStep: number;
  showAssemblyLabels: boolean;
  pathPlaying: boolean;
  pathSpeed: number;
  pathResetSignal: number;
  onPathFinish?: () => void;
  onSliderChange?: (p: number) => void;
  showAnalysisHighlight: boolean;
  onWebGLStatus?: (ready: boolean) => void;
  qualityMode?: QualityMode;
  onQualityTierChange?: (tier: QualityTier) => void;
};

type CalloutDef = {
  id: string;
  partGroup: FocusPartId;
  label: string;
  anchor: [number, number, number];
  offsetX: number;
  offsetY: number;
};

const AB_TERM_X = v3Spec.length / 2 + 0.14;

const STRUCTURE_CALLOUTS: ReadonlyArray<CalloutDef> = [
  { id: 'c', partGroup: 'terminals', label: '接线柱C', anchor: [-4.12, 1.78, 0], offsetX: -110, offsetY: -64 },
  { id: 'rod', partGroup: 'metalRod', label: '金属杆', anchor: [-1.55, 1.78, 0], offsetX: -36, offsetY: -82 },
  { id: 'slider', partGroup: 'sliderP', label: '滑片P', anchor: [0, 2.38, 0], offsetX: 86, offsetY: -66 },
  { id: 'd', partGroup: 'terminals', label: '接线柱D', anchor: [4.12, 1.78, 0], offsetX: 110, offsetY: -64 },
  // Point squarely onto the upper-front exposed white porcelain shoulder, clear of the midline maker stamp
  { id: 'ceramic', partGroup: 'porcelainTube', label: '瓷筒', anchor: [-3.08, 0.88, 0.78], offsetX: -165, offsetY: -18 },
  // Point squarely onto a lower-front dark coil wire surface
  { id: 'coil', partGroup: 'coil', label: '电阻线圈', anchor: [0.48, -1.01, 0.73], offsetX: 44, offsetY: 88 },
  { id: 'a', partGroup: 'terminals', label: '接线柱A', anchor: [-AB_TERM_X, -1.24, 1.48], offsetX: -112, offsetY: 66 },
  { id: 'b', partGroup: 'terminals', label: '接线柱B', anchor: [AB_TERM_X, -1.24, 1.48], offsetX: 102, offsetY: 48 },
];

const PART_PULSE_NODES: Record<FocusPartId, ReadonlyArray<string>> = {
  metalRod: [v3Spec.stableNodeNames.rod],
  sliderP: [v3Spec.stableNodeNames.slider],
  coil: [v3Spec.stableNodeNames.wire, v3Spec.stableNodeNames.scratchTrack],
  porcelainTube: [v3Spec.stableNodeNames.ceramic],
  terminals: v3Spec.stableNodeNames.terminals,
};

// Centered, symmetric front-facing default view
const DEFAULT_VIEW = {
  pos: [0, 0.85, 10.6] as [number, number, number],
  target: [0, 0.08, 0] as [number, number, number],
};

// Directional entrance offsets (Three.js Y-up) for 8-step assembly animation
const ASSEMBLY_NODE_OFFSET: Record<string, [number, number, number]> = {
  Ceramic_Core: [0, 1.15, 0],
  ResistanceWire_Continuous: [0, 0, 1.35],
  Contact_Scratch_Track: [0, 0, 1.35],
  Wire_End_Ring_Left: [-1.45, 0, 0],
  Wire_End_Ring_Right: [1.45, 0, 0],
  Terminal_A: [0, -0.95, 0.9],
  Terminal_B: [0, -0.95, 0.9],
  Bracket_Left: [-0.9, -1.25, 0],
  Bracket_Right: [0.9, -1.25, 0],
  Slider_Assembly: [0, 1.45, 0],
  Upper_Rod: [-3.2, 0, 0],
  Terminal_C: [-1.25, 0, 0],
  Terminal_D: [1.25, 0, 0],
};
const ASSEMBLY_ANIM_DURATION_S = 0.42;

type CalloutDomRefs = {
  line: SVGLineElement | null;
  dot: SVGCircleElement | null;
  pill: SVGGElement | null;
  rect: SVGRectElement | null;
};

type PulseEntry = {
  mat: MeshStandardMaterial;
  origEmissive: Color;
  origIntensity: number;
};

type RuntimeRef = {
  scene: Scene;
  camera: PerspectiveCamera;
  renderer: WebGLRenderer;
  controls: OrbitControls;
  model: Object3D | null;
  slider: Object3D | null;
  sliderHitProxy: Mesh | null;
  activeRed: RedCoilBundle;
  externalLeads: ExternalLeadsSystem;
  runner: ChibiRunner;
  originalPos: Map<string, Vector3>;
  cameraTargetPos: Vector3 | null;
  cameraTargetLook: Vector3 | null;
  cameraPosDyn: SecondOrderVec3State;
  cameraLookDyn: SecondOrderVec3State;
  pulsePart: FocusPartId | null;
  pulseStartTs: number;
  pulseEntries: PulseEntry[];
  assemblyAnimStep: number | null;
  assemblyAnimStartTs: number;
  lastAssemblyStep: number;
  pathTime: number;
  pathTotalDuration: number;
  lastPathFrameTs: number;
  liveSliderP: number;
  applyRunnerFrame: (slerpAlpha?: number) => boolean;
  syncModelToProps: () => void;
  startPartPulse: (part: FocusPartId) => void;
  requestRender: () => void;
  cancelFrame: () => void;
  resizeAndRender: () => void;
  setQualityMode: (mode: QualityMode) => void;
};

export function RheostatV3Canvas(props: Props) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const calloutDomRefs = useRef<Record<string, CalloutDomRefs>>({});
  const runtimeRef = useRef<RuntimeRef | null>(null);
  const propsRef = useRef(props);
  const [webglError, setWebglError] = useState<string | null>(null);
  const [contextLost, setContextLost] = useState(false);

  useEffect(() => {
    propsRef.current = props;
  }, [props]);

  // 1. Initialize WebGL2 scene with single-rAF re-entry guard (prevents 2^N rAF storm!)
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    let cancelled = false;

    let renderer: WebGLRenderer;
    try {
      renderer = createStudioRenderer({
        toneMappingExposure: 1.06,
        shadowMapEnabled: false,
        shadowAutoUpdate: false,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      queueMicrotask(() => {
        if (!cancelled) setWebglError(msg);
      });
      propsRef.current.onWebGLStatus?.(false);
      return;
    }

    const BASE_ENV_INTENSITY = 0.48;
    let currentTier: QualityTier =
      propsRef.current.qualityMode && propsRef.current.qualityMode !== 'auto'
        ? propsRef.current.qualityMode
        : 'balanced';

    const applySize = () => {
      const w = host.clientWidth || 1280;
      const h = host.clientHeight || 720;
      const effectiveScale = getEffectiveCanvasScale(host);
      const dpr = computeCappedPixelRatio(h, (window.devicePixelRatio || 1) * effectiveScale, currentTier);
      renderer.setPixelRatio(dpr);
      renderer.setSize(w, h, false);
      return { w, h };
    };

    const { w: initW, h: initH } = applySize();
    const canvas = renderer.domElement;
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.style.display = 'block';
    canvas.style.userSelect = 'none';
    canvas.style.touchAction = 'none';
    canvas.dataset.testid = 'rheostat-v3-canvas';
    canvas.dataset.qualityTier = currentTier;
    host.replaceChildren(canvas);

    const scene = new Scene();
    const studioBackdrop = createStudioBackdropTexture();
    scene.background = studioBackdrop.texture;

    const camera = new PerspectiveCamera(34, initW / initH, 0.1, 100);
    camera.position.set(...DEFAULT_VIEW.pos);

    const controls = createStudioOrbitControls(camera, canvas, {
      target: DEFAULT_VIEW.target,
      dampingFactor: 0.12,
      rotateSpeed: 0.85,
      enablePan: false,
      minDistance: 4.5,
      maxDistance: 16.5,
      minPolarAngle: 0.04,
      maxPolarAngle: Math.PI - 0.04,
    });

    const hemi = new HemisphereLight(0xe0f2fe, 0x0f172a, 0.72);
    const key = new DirectionalLight(0xfffaf0, 1.82);
    key.position.set(5.2, 7.8, 6.8);
    configureStudioKeyShadow(key, { halfExtent: 5.8, bias: -0.0004, radius: 3.5 });
    const fill = new DirectionalLight(0x93c5fd, 0.68);
    fill.position.set(-6.0, 3.2, 3.5);
    const frontBrassFill = new DirectionalLight(0xffeed8, 0.58);
    frontBrassFill.position.set(0.0, -1.6, 8.5);
    const rim = new DirectionalLight(0xe0f2fe, 0.86);
    rim.position.set(0.5, 4.4, -7.2);
    scene.add(hemi, key, fill, frontBrassFill, rim);

    let studioEnv = createTeachingStudioEnv(renderer);
    scene.environment = studioEnv.texture;
    scene.environmentIntensity = BASE_ENV_INTENSITY;
    // ADR-063: upgrade reflections to the CC0 studio HDRI once decoded;
    // canvas[data-studio-env] records the final source for deterministic
    // screenshot verification. The backdrop/bench/contact shadows stay.
    const canvasEl = renderer.domElement;
    let contextLostFlag = false;
    let envEpoch = 0;
    let requestRenderHook: () => void = () => {};
    const upgradeEnvAsync = () => {
      const epoch = ++envEpoch;
      const startEnv = studioEnv;
      void upgradeStudioEnvironment(
        renderer,
        scene,
        startEnv,
        () => cancelled || contextLostFlag || epoch !== envEpoch,
        { disposePrevious: false },
      ).then((env) => {
        if (cancelled || contextLostFlag || epoch !== envEpoch) {
          if (env.handle !== startEnv && env.handle !== studioEnv) env.handle.dispose();
          return;
        }
        if (env.handle !== studioEnv) {
          const prev = studioEnv;
          studioEnv = env.handle;
          prev.dispose();
        }
        scene.environment = studioEnv.texture;
        canvasEl.dataset.studioEnv = env.source;
        requestRenderHook();
      });
    };
    upgradeEnvAsync();

    const microMaps = createLabMicroSurfaceMaps({ size: 256, repeat: 2, seed: 20261231 });
    const studioTabletop = createLabStudioTabletop({
      width: 18.0,
      depth: 12.0,
      y: v3Spec.footBottomY - 0.015,
      z: 0.08,
      style: 'phenolic-bench',
      microMaps,
    });
    scene.add(studioTabletop.mesh);

    const contactShadow = createLabBenchContactShadow({
      width: 12.2,
      depth: 6.0,
      y: v3Spec.footBottomY - 0.01,
      footSpanRatio: 0.285,
      opacity: 0.86,
    });
    scene.add(contactShadow.mesh);

    const shadowFloor = createSoftShadowFloor({
      radius: 11.5,
      y: v3Spec.footBottomY - 0.004,
      z: 0.08,
      opacity: 0.36,
    });
    scene.add(shadowFloor.mesh);

    const applyQualityProfile = (tier: QualityTier) => {
      currentTier = tier;
      const profile = qualityGov.getProfile();
      scene.environmentIntensity = BASE_ENV_INTENSITY * profile.envIntensityScale;
      const p = propsRef.current;
      const showShadowInStep = p.mode !== 'assembly' || p.assemblyStep >= 2;
      const enableShadows = profile.onDemandShadows;
      studioTabletop.mesh.visible = showShadowInStep;
      studioTabletop.setHighTierPolish(tier === 'high');
      contactShadow.mesh.visible = profile.contactShadow && showShadowInStep;
      renderer.shadowMap.enabled = enableShadows;
      key.castShadow = enableShadows;
      shadowFloor.mesh.visible = enableShadows && showShadowInStep;
      renderer.shadowMap.needsUpdate = enableShadows;
      canvas.dataset.qualityTier = tier;
      const { w, h } = applySize();
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      propsRef.current.onQualityTierChange?.(tier);
    };

    const qualityGov = createQualityGovernor({
      initialMode: propsRef.current.qualityMode ?? 'auto',
      autoStartTier: 'balanced',
      onTierChange: (nextTier) => {
        applyQualityProfile(nextTier);
      },
    });
    currentTier = qualityGov.getTier();
    applyQualityProfile(currentTier);

    const activeRed = createFullV3RedCoil();
    scene.add(activeRed.root);

    const externalLeads = createExternalLeadsSystem();
    scene.add(externalLeads.root);

    const runner = createChibiRunner();
    runner.root.visible = false;
    scene.add(runner.root);

    let draggingOrbit = false;
    let dragController: ThreePointerDragController | null = null;
    let sliderDragOffsetX = 0;
    let leadSwayAngle = 0;
    let leadSwayVel = 0;
    let dampingFrames = 0;
    const lastCamPos = camera.position.clone();
    const lastTarget = controls.target.clone();
    const dragPlane = new Plane(new Vector3(0, 0, 1), 0);
    const dragHit = new Vector3();
    const projVec = new Vector3();
    const camDirVec = new Vector3();
    let pageHidden = typeof document !== 'undefined' && document.hidden;
    let lastActiveFrameTs = 0;

    const applyRunnerFrame = (slerpAlpha = 1): boolean => {
      const p = propsRef.current;
      if (p.mode === 'path') {
        runner.root.visible = true;
        const pose = evaluateRunnerPoseByTime(p.conn, runtime.liveSliderP, runtime.pathTime, externalLeads.leads);
        runtime.pathTotalDuration = pose.totalDuration;
        setCharacterOrientation(runner.root, pose.pos, pose.fwd, pose.up, slerpAlpha);
        runner.updateGait(pose.gaitPhase, pose.speedRatio);
        applyRedCoilRange(activeRed, pose.redRange);
        return pose.finished;
      }
      runner.root.visible = false;
      return false;
    };

    const updateStructureCalloutsDom = () => {
      const p = propsRef.current;
      if (p.mode !== 'structure' || !p.showLabels) return;
      const w = host.clientWidth || 1280;
      const h = host.clientHeight || 720;
      for (const def of STRUCTURE_CALLOUTS) {
        const refs = calloutDomRefs.current[def.id];
        if (!refs) continue;
        projVec.set(def.anchor[0], def.anchor[1], def.anchor[2]);
        if (def.id === 'slider' && runtime.slider) {
          projVec.x = runtime.slider.position.x;
        }
        projVec.project(camera);
        const behindCamera = projVec.z > 1 || projVec.z < -1;
        const vis = behindCamera ? 'none' : '';
        const ax = (projVec.x * 0.5 + 0.5) * w;
        const ay = (-projVec.y * 0.5 + 0.5) * h;
        const lx = Math.max(78, Math.min(w - 78, ax + def.offsetX));
        const ly = Math.max(32, Math.min(h - 32, ay + def.offsetY));
        const highlighted = p.focusPart === def.partGroup;
        if (refs.line) {
          refs.line.style.display = vis;
          refs.line.setAttribute('x1', ax.toFixed(1));
          refs.line.setAttribute('y1', ay.toFixed(1));
          refs.line.setAttribute('x2', lx.toFixed(1));
          refs.line.setAttribute('y2', ly.toFixed(1));
          refs.line.setAttribute('stroke', highlighted ? '#facc15' : '#7dd3fc');
          refs.line.setAttribute('stroke-width', highlighted ? '3' : '2');
        }
        if (refs.dot) {
          refs.dot.style.display = vis;
          refs.dot.setAttribute('cx', ax.toFixed(1));
          refs.dot.setAttribute('cy', ay.toFixed(1));
          refs.dot.setAttribute('fill', highlighted ? '#facc15' : '#38bdf8');
        }
        if (refs.pill) {
          refs.pill.style.display = vis;
          refs.pill.setAttribute(
            'transform',
            highlighted
              ? `translate(${lx.toFixed(1)},${ly.toFixed(1)}) scale(1.08)`
              : `translate(${lx.toFixed(1)},${ly.toFixed(1)})`,
          );
        }
        if (refs.rect) {
          refs.rect.setAttribute('stroke', highlighted ? '#facc15' : '#38bdf8');
          refs.rect.setAttribute('stroke-width', highlighted ? '2.8' : '2');
        }
      }
    };

    const clearPulse = () => {
      for (const entry of runtime.pulseEntries) {
        entry.mat.emissive.copy(entry.origEmissive);
        entry.mat.emissiveIntensity = entry.origIntensity;
      }
      runtime.pulseEntries = [];
      runtime.pulsePart = null;
      runtime.pulseStartTs = 0;
    };

    const startPartPulse = (part: FocusPartId) => {
      clearPulse();
      if (!runtime.model) return;
      const seen = new Set<MeshStandardMaterial>();
      const entries: PulseEntry[] = [];
      for (const nodeName of PART_PULSE_NODES[part]) {
        const rootObj = runtime.model.getObjectByName(nodeName);
        if (!rootObj) continue;
        rootObj.traverse((obj) => {
          if (!(obj instanceof Mesh)) return;
          const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
          for (const m of mats) {
            if (m instanceof MeshStandardMaterial && !seen.has(m)) {
              seen.add(m);
              entries.push({
                mat: m,
                origEmissive: m.emissive.clone(),
                origIntensity: m.emissiveIntensity,
              });
            }
          }
        });
      }
      runtime.pulsePart = part;
      runtime.pulseEntries = entries;
      runtime.pulseStartTs = performance.now();
      requestRender();
    };

    const frameLoop = createSafeFrameLoop((now: number) => {
      if (cancelled || pageHidden || contextLostFlag) {
        lastActiveFrameTs = 0;
        return false;
      }

      const frameDt = lastActiveFrameTs > 0
        ? Math.min(0.05, Math.max(1 / 240, (now - lastActiveFrameTs) / 1000))
        : 1 / 60;
      if (lastActiveFrameTs > 0) {
        qualityGov.recordFrameDuration(now - lastActiveFrameTs);
      }
      lastActiveFrameTs = now;

      const p = propsRef.current;
      let pathActive = false;
      if (p.mode === 'path' && p.pathPlaying) {
        const dt = runtime.lastPathFrameTs > 0 ? Math.min(0.08, Math.max(0, (now - runtime.lastPathFrameTs) / 1000)) : 0;
        runtime.lastPathFrameTs = now;
        runtime.pathTime += dt * p.pathSpeed;
        const slerpAlpha = dt > 0 ? 1 - Math.exp(-dt * 26) : 1;
        const finished = applyRunnerFrame(slerpAlpha);
        if (finished) {
          runtime.pathTime = runtime.pathTotalDuration;
          runtime.lastPathFrameTs = 0;
          p.onPathFinish?.();
        } else {
          pathActive = true;
        }
      } else {
        runtime.lastPathFrameTs = 0;
      }

      let camAnimating = false;
      if (runtime.cameraTargetPos && runtime.cameraTargetLook) {
        const nextPos = stepSecondOrderVec3(
          runtime.cameraPosDyn,
          frameDt,
          runtime.cameraTargetPos.x,
          runtime.cameraTargetPos.y,
          runtime.cameraTargetPos.z,
        );
        const nextLook = stepSecondOrderVec3(
          runtime.cameraLookDyn,
          frameDt,
          runtime.cameraTargetLook.x,
          runtime.cameraTargetLook.y,
          runtime.cameraTargetLook.z,
        );
        camera.position.set(nextPos[0], nextPos[1], nextPos[2]);
        controls.target.set(nextLook[0], nextLook[1], nextLook[2]);
        const posVelSq =
          runtime.cameraPosDyn.yd[0] ** 2
          + runtime.cameraPosDyn.yd[1] ** 2
          + runtime.cameraPosDyn.yd[2] ** 2;
        if (
          camera.position.distanceTo(runtime.cameraTargetPos) < 0.015
          && controls.target.distanceTo(runtime.cameraTargetLook) < 0.015
          && posVelSq < 0.01
        ) {
          camera.position.copy(runtime.cameraTargetPos);
          controls.target.copy(runtime.cameraTargetLook);
          runtime.cameraTargetPos = null;
          runtime.cameraTargetLook = null;
        } else {
          camAnimating = true;
        }
      }

      let pulseActive = false;
      if (runtime.pulsePart && runtime.pulseEntries.length > 0) {
        const elapsed = (now - runtime.pulseStartTs) / 1000;
        if (elapsed >= 1.3) {
          clearPulse();
        } else {
          const glow = Math.sin((elapsed / 1.3) * Math.PI * 3) * 0.5 + 0.5;
          for (const entry of runtime.pulseEntries) {
            entry.mat.emissive.setHex(0x38bdf8);
            entry.mat.emissiveIntensity = 0.25 + glow * 0.95;
          }
          pulseActive = true;
        }
      }

      let assemblyAnimating = false;
      if (p.mode === 'assembly' && runtime.model && runtime.assemblyAnimStep !== null) {
        const elapsed = (now - runtime.assemblyAnimStartTs) / 1000;
        const rawU = Math.max(0, Math.min(1, elapsed / ASSEMBLY_ANIM_DURATION_S));
        const easeOut = 1 - Math.pow(1 - rawU, 3);
        const remain = 1 - easeOut;
        const stepDef = ASSEMBLY_STEPS[runtime.assemblyAnimStep];
        if (stepDef) {
          for (const nodeName of stepDef.nodeNames) {
            const obj = runtime.model.getObjectByName(nodeName);
            const orig = runtime.originalPos.get(nodeName);
            const offset = ASSEMBLY_NODE_OFFSET[nodeName];
            if (obj && orig && offset) {
              obj.position.set(
                orig.x + offset[0] * remain,
                orig.y + offset[1] * remain,
                orig.z + offset[2] * remain,
              );
            }
          }
        }
        if (rawU >= 1) {
          runtime.assemblyAnimStep = null;
        } else {
          assemblyAnimating = true;
        }
        if (renderer.shadowMap.enabled) renderer.shadowMap.needsUpdate = true;
      }

      let leadSwayActive = false;
      if (Math.abs(leadSwayAngle) > 1e-4 || Math.abs(leadSwayVel) > 1e-4) {
        const dtSway = Math.min(frameDt, 0.04);
        const omega = 9.5;
        const zeta = 0.52;
        const acc = -omega * omega * leadSwayAngle - 2 * zeta * omega * leadSwayVel;
        leadSwayVel += acc * dtSway;
        leadSwayAngle += leadSwayVel * dtSway;
        if (Math.abs(leadSwayAngle) < 1e-4 && Math.abs(leadSwayVel) < 1e-4) {
          leadSwayAngle = 0;
          leadSwayVel = 0;
        } else {
          leadSwayActive = true;
        }
        externalLeads.setSway(leadSwayAngle);
      }

      controls.update();
      renderer.render(scene, camera);

      const moved =
        camera.position.distanceToSquared(lastCamPos) > 1e-7
        || controls.target.distanceToSquared(lastTarget) > 1e-7;
      lastCamPos.copy(camera.position);
      lastTarget.copy(controls.target);

      updateStructureCalloutsDom();

      if (propsRef.current.active === false) {
        dampingFrames = 0;
        lastActiveFrameTs = 0;
        return false;
      }
      if (
        draggingOrbit
        || dragController?.isDragging()
        || camAnimating
        || pathActive
        || pulseActive
        || assemblyAnimating
        || leadSwayActive
      ) {
        dampingFrames = 0;
        return true;
      }
      if (moved && dampingFrames < 55) {
        dampingFrames += 1;
        return true;
      }
      dampingFrames = 0;
      lastActiveFrameTs = 0;
      return false;
    });

    const requestRender = () => {
      if (!cancelled && !pageHidden && propsRef.current.active !== false) frameLoop.requestFrame();
    };

    const cancelFrame = () => {
      runtime.lastPathFrameTs = 0;
      lastActiveFrameTs = 0;
    };

    const syncModelToProps = () => {
      const p = propsRef.current;
      const prevRatio =
        p.mode === 'path' && runtime.pathTotalDuration > 1e-4 && runtime.pathTime > 0
          ? Math.min(1, runtime.pathTime / runtime.pathTotalDuration)
          : null;
      runtime.liveSliderP = p.sliderP;
      const contactU = v3ContinuousContactU(p.sliderP);
      const sliderX = (contactU - 0.5) * v3Spec.length;

      if (runtime.model) {
        const shouldAnimateStep =
          p.mode === 'assembly' && p.assemblyStep > runtime.lastAssemblyStep;
        if (p.mode !== 'assembly' || p.assemblyStep < runtime.lastAssemblyStep) {
          runtime.assemblyAnimStep = null;
        }
        if (shouldAnimateStep) {
          runtime.assemblyAnimStep = p.assemblyStep;
          runtime.assemblyAnimStartTs = performance.now();
        }
        runtime.lastAssemblyStep = p.mode === 'assembly' ? p.assemblyStep : -1;

        for (const step of ASSEMBLY_STEPS) {
          const visible = p.mode !== 'assembly' || step.index <= p.assemblyStep;
          const isAnimatingNow = p.mode === 'assembly' && runtime.assemblyAnimStep === step.index;
          for (const nodeName of step.nodeNames) {
            const obj = runtime.model.getObjectByName(nodeName);
            if (!obj) continue;
            obj.visible = visible;
            const orig = runtime.originalPos.get(nodeName);
            if (orig && !isAnimatingNow) obj.position.copy(orig);
          }
        }

        if (runtime.slider && runtime.assemblyAnimStep !== 5) {
          runtime.slider.position.x = p.mode === 'assembly' ? 0 : sliderX;
        }

        const ceramic = runtime.model.getObjectByName(v3Spec.stableNodeNames.ceramic);
        if (ceramic instanceof Mesh && ceramic.material instanceof MeshStandardMaterial) {
          ceramic.material.transparent = p.xray;
          ceramic.material.opacity = p.xray ? 0.24 : 1.0;
          ceramic.material.depthWrite = !p.xray;
          ceramic.material.needsUpdate = true;
        }
      }

      const showShadowInStep = p.mode !== 'assembly' || p.assemblyStep >= 2;
      const profile = qualityGov.getProfile();
      studioTabletop.mesh.visible = showShadowInStep;
      contactShadow.mesh.visible = profile.contactShadow && showShadowInStep;
      shadowFloor.mesh.visible = profile.onDemandShadows && showShadowInStep;
      if (profile.onDemandShadows) renderer.shadowMap.needsUpdate = true;

      const { inTerm, outTerm } = getConnTerminals(p.conn);
      const showLeads = p.mode === 'path' || p.mode === 'analysis';
      runtime.externalLeads.update(showLeads, inTerm, outTerm);

      if (p.mode === 'path') {
        if (prevRatio !== null) {
          // Smoothly preserve proportional runner progress when dragging sliderP mid-playback
          const probe = evaluateRunnerPoseByTime(p.conn, runtime.liveSliderP, 0, externalLeads.leads);
          runtime.pathTotalDuration = probe.totalDuration;
          runtime.pathTime = p.pathPlaying
            ? Math.min(probe.totalDuration * 0.995, prevRatio * probe.totalDuration)
            : Math.min(probe.totalDuration, prevRatio * probe.totalDuration);
        }
        runtime.applyRunnerFrame();
      } else if (p.mode === 'analysis' && p.showAnalysisHighlight) {
        const { state } = evaluateLegacyConn(p.conn, p.sliderP);
        let range: [number, number] | null = null;
        if (state.activeSegment === 'AP') range = [0, contactU];
        else if (state.activeSegment === 'BP') range = [contactU, 1];
        else if (state.activeSegment === 'AB') range = [0, 1];
        applyRedCoilRange(runtime.activeRed, range);
      } else {
        applyRedCoilRange(runtime.activeRed, null);
      }

      requestRender();
    };

    const resizeAndRender = () => {
      if (cancelled || propsRef.current.active === false) return;
      const { w, h } = applySize();
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      requestRender();
    };

    const runtime: RuntimeRef = {
      scene,
      camera,
      renderer,
      controls,
      model: null,
      slider: null,
      sliderHitProxy: null,
      activeRed,
      externalLeads,
      runner,
      originalPos: new Map(),
      cameraTargetPos: null,
      cameraTargetLook: null,
      cameraPosDyn: createSecondOrderVec3(
        { f: 2.6, zeta: 0.94, r: 0 },
        DEFAULT_VIEW.pos[0],
        DEFAULT_VIEW.pos[1],
        DEFAULT_VIEW.pos[2],
      ),
      cameraLookDyn: createSecondOrderVec3(
        { f: 2.6, zeta: 0.94, r: 0 },
        DEFAULT_VIEW.target[0],
        DEFAULT_VIEW.target[1],
        DEFAULT_VIEW.target[2],
      ),
      pulsePart: null,
      pulseStartTs: 0,
      pulseEntries: [],
      assemblyAnimStep: null,
      assemblyAnimStartTs: 0,
      lastAssemblyStep: -1,
      pathTime: 0,
      pathTotalDuration: 10,
      lastPathFrameTs: 0,
      liveSliderP: propsRef.current.sliderP,
      applyRunnerFrame,
      syncModelToProps,
      startPartPulse,
      requestRender,
      cancelFrame,
      resizeAndRender,
      setQualityMode: (mode: QualityMode) => {
        const nextTier = qualityGov.setMode(mode);
        applyQualityProfile(nextTier);
        requestRender();
      },
    };
    runtimeRef.current = runtime;

    // Direct 3D mouse dragging of Slider_P using a lightweight 12-tri bounding box proxy
    const hitSlider = (raycaster: Raycaster, e: PointerEvent): boolean => {
      if (!runtime.sliderHitProxy || propsRef.current.mode === 'assembly') return false;
      const isTouch = e.pointerType === 'touch' || e.pointerType === 'pen';
      if (isTouch) {
        runtime.sliderHitProxy.scale.set(1.38, 1.25, 1.38);
        runtime.sliderHitProxy.updateMatrixWorld();
      }
      const hit = raycaster.intersectObject(runtime.sliderHitProxy, false).length > 0;
      if (isTouch) {
        runtime.sliderHitProxy.scale.set(1, 1, 1);
        runtime.sliderHitProxy.updateMatrixWorld();
      }
      return hit;
    };

    dragController = createThreePointerDragController(canvas, camera, controls, {
      onPick: (raycaster, e) => {
        if (!hitSlider(raycaster, e) || !runtime.slider) return false;
        computeAdaptiveDragPlane(camera, runtime.slider.position, dragPlane, {
          tmpCamDir: camDirVec,
        });
        if (
          Math.abs(raycaster.ray.direction.dot(dragPlane.normal)) >= 0.08
          && raycaster.ray.intersectPlane(dragPlane, dragHit)
        ) {
          sliderDragOffsetX = runtime.slider.position.x - dragHit.x;
        } else {
          sliderDragOffsetX = 0;
        }
        requestRender();
        return true;
      },
      onMove: (raycaster) => {
        if (!runtime.slider) return;
        if (
          Math.abs(raycaster.ray.direction.dot(dragPlane.normal)) < 0.08
          || !raycaster.ray.intersectPlane(dragPlane, dragHit)
        ) {
          return;
        }
        const rawX = dragHit.x + sliderDragOffsetX;
        const nextP = Math.max(0, Math.min(1, rawX / v3Spec.length + 0.5));
        const deltaP = nextP - runtime.liveSliderP;
        if (Math.abs(deltaP) > 1e-5) {
          leadSwayVel = Math.max(-0.55, Math.min(0.55, leadSwayVel - deltaP * 1.45));
        }
        runtime.liveSliderP = nextP;
        const contactU = v3ContinuousContactU(nextP);
        runtime.slider.position.x = (contactU - 0.5) * v3Spec.length;
        if (renderer.shadowMap.enabled) renderer.shadowMap.needsUpdate = true;
        const cur = propsRef.current;
        if (cur.mode === 'path') {
          const prevRatio =
            runtime.pathTotalDuration > 1e-4 && runtime.pathTime > 0
              ? Math.min(1, runtime.pathTime / runtime.pathTotalDuration)
              : null;
          if (prevRatio !== null) {
            const probe = evaluateRunnerPoseByTime(cur.conn, nextP, 0, externalLeads.leads);
            runtime.pathTotalDuration = probe.totalDuration;
            runtime.pathTime = cur.pathPlaying
              ? Math.min(probe.totalDuration * 0.995, prevRatio * probe.totalDuration)
              : Math.min(probe.totalDuration, prevRatio * probe.totalDuration);
          }
          applyRunnerFrame();
        } else if (cur.mode === 'analysis' && cur.showAnalysisHighlight) {
          const { state } = evaluateLegacyConn(cur.conn, nextP);
          let range: [number, number] | null = null;
          if (state.activeSegment === 'AP') range = [0, contactU];
          else if (state.activeSegment === 'BP') range = [contactU, 1];
          else if (state.activeSegment === 'AB') range = [0, 1];
          applyRedCoilRange(activeRed, range);
        }
        cur.onSliderChange?.(nextP);
        requestRender();
      },
      onHover: (raycaster, e) => !draggingOrbit && hitSlider(raycaster, e),
      onEnd: () => {
        requestRender();
      },
    });

    const onStart = () => {
      draggingOrbit = true;
      runtime.cameraTargetPos = null;
      runtime.cameraTargetLook = null;
      requestRender();
    };
    const onEnd = () => {
      draggingOrbit = false;
      requestRender();
    };
    controls.addEventListener('start', onStart);
    controls.addEventListener('end', onEnd);
    controls.addEventListener('change', requestRender);

    requestRenderHook = requestRender;
    const unbindContextRecovery = bindWebGLContextRecovery(canvas, {
      onLost: () => {
        contextLostFlag = true;
        if (!cancelled) setContextLost(true);
      },
      onRestored: () => {
        if (!cancelled) {
          contextLostFlag = false;
          studioEnv.dispose();
          studioEnv = createTeachingStudioEnv(renderer);
          scene.environment = studioEnv.texture;
          upgradeEnvAsync();
          refreshProceduralTextures([scene]);
          if (renderer.shadowMap.enabled) renderer.shadowMap.needsUpdate = true;
          setContextLost(false);
          requestRender();
        }
      },
    });

    const onViewportResize = () => {
      const { w, h } = applySize();
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      requestRender();
    };
    const resizeObs = new ResizeObserver(onViewportResize);
    resizeObs.observe(host);
    window.addEventListener('resize', onViewportResize);

    const unbindVisibility = bindPageVisibilityPause(
      () => {
        pageHidden = true;
        cancelFrame();
      },
      () => {
        pageHidden = false;
        runtime.lastPathFrameTs = 0;
        lastActiveFrameTs = 0;
        requestRender();
      },
    );

    const loader = createStudioGltfLoader();
    loadStudioGltf(
      loader,
      v3ModelUrl,
      (gltf) => {
        if (cancelled) {
          disposeObject(gltf.scene);
          return;
        }
        const enhancedMats = new Map<MeshStandardMaterial, MeshStandardMaterial>();
        gltf.scene.traverse((obj) => {
          if (obj.name) runtime.originalPos.set(obj.name, obj.position.clone());
          if (!(obj instanceof Mesh)) return;
          obj.castShadow = true;
          obj.receiveShadow = true;
          const oldMat = obj.material;
          if (!(oldMat instanceof MeshStandardMaterial)) return;
          const cached = enhancedMats.get(oldMat);
          if (cached) {
            obj.material = cached;
            return;
          }
          if (oldMat.name === 'Ceramic_Glaze_PBR' || oldMat.name === 'Nameplate_Aluminum') {
            enhancedMats.set(oldMat, oldMat);
            return;
          }

          if (oldMat.aoMap) {
            oldMat.aoMapIntensity = 0.88;
          }
          const nm = `${obj.name} ${oldMat.name}`.toLowerCase();
          const isBrass = nm.includes('brass') || nm.includes('terminal');
          const isSteelRod = nm.includes('rod') || nm.includes('chrome') || nm.includes('collar') || nm.includes('ring');

          if (isBrass || isSteelRod) {
            const hasTangent = obj.geometry.hasAttribute('tangent');
            const physMat = new MeshPhysicalMaterial({
              name: oldMat.name,
              color: oldMat.color.clone(),
              metalness: oldMat.metalness,
              roughness: oldMat.roughness,
              ...(oldMat.map ? { map: oldMat.map } : {}),
              ...(oldMat.aoMap ? { aoMap: oldMat.aoMap, aoMapIntensity: 0.88 } : {}),
              ...(oldMat.normalMap ? { normalMap: oldMat.normalMap, normalScale: oldMat.normalScale.clone() } : {}),
              bumpMap: isBrass ? microMaps.turnedMetalBump : microMaps.brushedBump,
              bumpScale: 0.005,
              roughnessMap: oldMat.roughnessMap ?? (isBrass ? microMaps.turnedMetalRoughness : microMaps.brushedRoughness),
              // Guard against NaN speckles on non-tangent quantized GLB meshes (opticsVisualPolish.ts)
              ...(hasTangent ? { anisotropy: isBrass ? 0.48 : 0.65, anisotropyRotation: isBrass ? 0 : Math.PI * 0.5 } : {}),
              ...(isBrass ? { clearcoat: 0.14, clearcoatRoughness: 0.22 } : {}),
            });
            enhancedMats.set(oldMat, physMat);
            obj.material = physMat;
            oldMat.dispose();
            return;
          }

          if (nm.includes('bracket') || nm.includes('cast')) {
            oldMat.bumpMap = microMaps.castIronBump;
            oldMat.bumpScale = 0.012;
          } else if (nm.includes('wire') || nm.includes('resistance')) {
            oldMat.bumpMap = microMaps.brushedBump;
            oldMat.bumpScale = 0.004;
            oldMat.roughness = Math.min(oldMat.roughness, 0.30);
          }
          oldMat.needsUpdate = true;
          enhancedMats.set(oldMat, oldMat);
        });
        tunePhysicalLabMaterials(gltf.scene);
        runtime.model = gltf.scene;
        runtime.slider = gltf.scene.getObjectByName(v3Spec.stableNodeNames.slider) ?? null;
        if (runtime.slider) {
          const hitProxy = new Mesh(
            new BoxGeometry(1.15, 2.75, 2.95),
            new MeshBasicMaterial({ visible: false }),
          );
          hitProxy.name = 'Slider_HitProxy';
          hitProxy.position.set(0, 1.15, 0);
          runtime.slider.add(hitProxy);
          runtime.sliderHitProxy = hitProxy;
        }
        scene.add(gltf.scene);
        // Apply current mode / assemblyStep / sliderP / xray immediately upon async GLB ready
        syncModelToProps();
        propsRef.current.onWebGLStatus?.(true);
      },
      (err) => {
        if (cancelled) return;
        setWebglError(err instanceof Error ? err.message : String(err));
        propsRef.current.onWebGLStatus?.(false);
      },
    );

    return () => {
      cancelled = true;
      unbindVisibility();
      frameLoop.dispose();
      resizeObs.disconnect();
      window.removeEventListener('resize', onViewportResize);
      controls.removeEventListener('start', onStart);
      controls.removeEventListener('end', onEnd);
      controls.removeEventListener('change', requestRender);
      dragController?.dispose();
      unbindContextRecovery();
      controls.dispose();
      disposeObject(activeRed.root);
      disposeObject(externalLeads.root);
      if (runtime.model) disposeObject(runtime.model);
      disposeObject(runner.root);
      key.shadow.dispose();
      contactShadow.dispose();
      shadowFloor.dispose();
      studioTabletop.dispose();
      microMaps.dispose();
      studioBackdrop.dispose();
      studioEnv.dispose();
      renderer.dispose();
      runtimeRef.current = null;
    };
  }, []);

  // 1b. Sync explicit quality mode changes from classroom toolbar
  useEffect(() => {
    const rt = runtimeRef.current;
    if (!rt || !props.qualityMode) return;
    rt.setQualityMode(props.qualityMode);
  }, [props.qualityMode]);

  // 2. Geometry / material / external leads effect
  useEffect(() => {
    const rt = runtimeRef.current;
    if (!rt) return;
    rt.syncModelToProps();
  }, [
    props.mode,
    props.conn,
    props.sliderP,
    props.xray,
    props.assemblyStep,
    props.showAnalysisHighlight,
    props.showLabels,
  ]);

  // 3. Kick native Three.js rAF when path playback toggles or resets
  useEffect(() => {
    const rt = runtimeRef.current;
    if (!rt) return;
    if (props.pathPlaying && rt.pathTime >= rt.pathTotalDuration - 1e-3) {
      rt.pathTime = 0;
    }
    rt.lastPathFrameTs = 0;
    rt.applyRunnerFrame();
    rt.requestRender();
  }, [props.pathPlaying, props.pathSpeed, props.mode]);

  useEffect(() => {
    const rt = runtimeRef.current;
    if (!rt || props.pathResetSignal === 0) return;
    rt.pathTime = 0;
    rt.lastPathFrameTs = 0;
    rt.applyRunnerFrame();
    rt.requestRender();
  }, [props.pathResetSignal]);

  // 4. In-place part highlight pulse (never zooms or moves camera)
  useEffect(() => {
    const rt = runtimeRef.current;
    if (!rt) return;
    if (props.focusPart && props.focusPulseSignal > 0) {
      rt.startPartPulse(props.focusPart);
    } else {
      rt.requestRender();
    }
  }, [props.focusPart, props.focusPulseSignal]);

  // 5. Keep-alive visibility toggle: pause rAF when hidden under 2D quad modes, instant resume when active
  useEffect(() => {
    const rt = runtimeRef.current;
    if (!rt) return;
    if (props.active === false) {
      rt.cancelFrame();
    } else {
      rt.syncModelToProps();
      rt.resizeAndRender();
    }
  }, [props.active]);

  useEffect(() => {
    const rt = runtimeRef.current;
    if (!rt || props.resetSignal === 0) return;
    if (prefersReducedMotion()) {
      // OS "reduce motion": jump to the default view instead of flying there.
      rt.cameraTargetPos = null;
      rt.cameraTargetLook = null;
      rt.camera.position.set(...DEFAULT_VIEW.pos);
      rt.controls.target.set(...DEFAULT_VIEW.target);
      rt.requestRender();
      return;
    }
    resetSecondOrderVec3(rt.cameraPosDyn, rt.camera.position.x, rt.camera.position.y, rt.camera.position.z);
    resetSecondOrderVec3(rt.cameraLookDyn, rt.controls.target.x, rt.controls.target.y, rt.controls.target.z);
    rt.cameraTargetPos = new Vector3(...DEFAULT_VIEW.pos);
    rt.cameraTargetLook = new Vector3(...DEFAULT_VIEW.target);
    rt.requestRender();
  }, [props.resetSignal]);

  if (webglError) {
    return (
      <div
        role="alert"
        style={{
          width: '100%',
          height: '100%',
          display: 'grid',
          placeItems: 'center',
          padding: 24,
          background: '#0a1526',
          color: '#f1f5f9',
        }}
      >
        <div
          style={{
            maxWidth: 560,
            padding: 24,
            borderRadius: 16,
            background: '#0f1e36',
            border: '1px solid #3b82f6',
            lineHeight: 1.7,
          }}
        >
          <h2 style={{ margin: '0 0 12px', color: '#fbbf24', fontSize: 19 }}>
            ⚠️ 3D 渲染未能启动 (WebGL 初始化失败)
          </h2>
          <p style={{ margin: '0 0 10px', color: '#cbd5e1', fontSize: 14 }}>
            请按以下三步快速排查：
          </p>
          <ol style={{ margin: 0, paddingLeft: 20, color: '#e2e8f0', fontSize: 14 }}>
            <li>优先使用现代浏览器（Microsoft Edge / Google Chrome）打开本课件；</li>
            <li>若使用 360 / QQ 等双核浏览器，请点击地址栏右侧闪电图标切换至「极速模式 (⚡)」；</li>
            <li>在浏览器设置中开启「硬件加速（图形加速）」后重启浏览器。</li>
          </ol>
          <p style={{ margin: '12px 0 0', fontSize: 12, color: '#94a3b8' }}>诊断信息：{webglError}</p>
        </div>
      </div>
    );
  }

  const { state: evalState } = evaluateLegacyConn(props.conn, props.sliderP);
  const currentStep = ASSEMBLY_STEPS[props.assemblyStep] ?? ASSEMBLY_STEPS[0]!;

  return (
    <div style={{ position: 'relative', width: '100%', height: '100%', overflow: 'hidden' }}>
      <div ref={hostRef} style={{ width: '100%', height: '100%' }} />

      {/* Mode 1: 8 Structure Callout Leader Lines (direct SVG DOM ref updates, 0 React re-renders) */}
      {props.mode === 'structure' && props.showLabels && (
        <svg
          style={{
            position: 'absolute',
            inset: 0,
            width: '100%',
            height: '100%',
            pointerEvents: 'none',
          }}
        >
          {STRUCTURE_CALLOUTS.map((c) => (
            <g key={c.id}>
              <line
                ref={(el) => {
                  const slot = (calloutDomRefs.current[c.id] ??= { line: null, dot: null, pill: null, rect: null });
                  slot.line = el;
                }}
                x1="0"
                y1="0"
                x2="0"
                y2="0"
                stroke="#7dd3fc"
                strokeWidth="2"
                strokeDasharray="4 3"
              />
              <circle
                ref={(el) => {
                  const slot = (calloutDomRefs.current[c.id] ??= { line: null, dot: null, pill: null, rect: null });
                  slot.dot = el;
                }}
                cx="0"
                cy="0"
                r="4.5"
                fill="#38bdf8"
              />
              <g
                ref={(el) => {
                  const slot = (calloutDomRefs.current[c.id] ??= { line: null, dot: null, pill: null, rect: null });
                  slot.pill = el;
                }}
                transform="translate(-999,-999)"
              >
                <rect
                  ref={(el) => {
                    const slot = (calloutDomRefs.current[c.id] ??= { line: null, dot: null, pill: null, rect: null });
                    slot.rect = el;
                  }}
                  x="-68"
                  y="-22"
                  width="136"
                  height="44"
                  rx="22"
                  fill="rgba(11, 23, 42, 0.94)"
                  stroke="#38bdf8"
                  strokeWidth="2"
                />
                <text
                  x="0"
                  y="7.5"
                  textAnchor="middle"
                  fill="#f8fafc"
                  fontSize="22"
                  fontWeight="800"
                  fontFamily={FONT_STACK}
                >
                  {c.label}
                </text>
              </g>
            </g>
          ))}
        </svg>
      )}

      {/* Mode 2: Assembly Part Label Banner */}
      {props.mode === 'assembly' && props.showAssemblyLabels && (
        <div
          style={{
            position: 'absolute',
            top: 18,
            left: '50%',
            transform: 'translateX(-50%)',
            padding: '10px 26px',
            borderRadius: 999,
            background: 'var(--pvl-pill-bg)',
            border: '2px solid #38bdf8',
            color: 'var(--pvl-pill-text)',
            fontSize: 22,
            fontWeight: 800,
            pointerEvents: 'none',
            whiteSpace: 'nowrap',
          }}
        >
          {currentStep.label}
        </div>
      )}

      {/* Mode 4: Concise Big Resistance Readout Badge (positioned right below coil between feet) */}
      {props.mode === 'analysis' && props.showAnalysisHighlight && (
        <div
          style={{
            position: 'absolute',
            bottom: '11%',
            left: '50%',
            transform: 'translateX(-50%)',
            padding: '12px 32px',
            borderRadius: 18,
            background: 'var(--pvl-pill-bg)',
            border: evalState.activeSegment === 'NONE' ? '2px solid #f59e0b' : '2px solid #fb7185',
            pointerEvents: 'none',
            boxShadow: '0 10px 32px rgba(0,0,0,0.55)',
            textAlign: 'center',
          }}
        >
          <div style={{ fontSize: 38, fontWeight: 800, color: evalState.activeSegment === 'NONE' ? '#fbbf24' : '#fb7185', letterSpacing: '0.02em' }}>
            有效电阻：{evalState.effectiveResistanceOhm.toFixed(1)} Ω
          </div>
          {evalState.activeSegment === 'NONE' && (
            <div style={{ marginTop: 4, fontSize: 18, fontWeight: 700, color: 'var(--pvl-pill-accent)', whiteSpace: 'nowrap' }}>
              ⚠️ 仅经金属杆 · 滑片不起作用（不可直接接电源，会短路）
            </div>
          )}
          {evalState.activeSegment === 'AB' && (
            <div style={{ marginTop: 4, fontSize: 18, fontWeight: 700, color: 'var(--pvl-pill-sub)', whiteSpace: 'nowrap' }}>
              定值全段电阻丝 · 滑片不起作用
            </div>
          )}
        </div>
      )}
      {contextLost && (
        <div className="webgl-context-banner" role="alert">
          <strong>3D 渲染上下文已重置</strong>
          <p>教室核显驱动正在恢复 WebGL 画面；如未自动恢复，请点击下方按钮重新加载。</p>
          <button type="button" className="primary-action" onClick={() => window.location.reload()}>
            刷新恢复
          </button>
        </div>
      )}
    </div>
  );
}
