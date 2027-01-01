import { useEffect, useRef, useState } from 'react';
import {
  AdditiveBlending,
  AmbientLight,
  BufferAttribute,
  BufferGeometry,
  CapsuleGeometry,
  CatmullRomCurve3,
  Color,
  ConeGeometry,
  CylinderGeometry,
  DirectionalLight,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  Object3D,
  PCFShadowMap,
  PerspectiveCamera,
  Points,
  Quaternion,
  Raycaster,
  Scene,
  ShaderMaterial,
  Shape,
  ExtrudeGeometry,
  TubeGeometry,
  Vector3,
  type Texture,
  type WebGLRenderer,
} from 'three';
import {
  SOLENOID_CASES,
  SOLENOID_SPEC,
  computeRightHandPose,
  computeSolenoidPhysicsState,
  evaluateSolenoidMagneticField,
  generateSolenoidFieldLines,
  sampleCompleteWire,
  sampleWindingAnimationFrame,
  type CoreMode,
  type CurrentDirection,
  type HandGripMode,
  type SolenoidCaseId,
  type SolenoidFieldLineCurve,
  type SolenoidPhysicsState,
  type WindingType,
} from '../domain/solenoidAmpere';
import {
  bindPageVisibilityPause,
  computeCappedPixelRatio,
  createQualityGovernor,
  type QualityMode,
  type QualityTier,
} from './qualityGovernor';
import { CLASSROOM_BADGE } from '../design/tokens';
import { getEffectiveCanvasScale } from '../runtime/viewportScale';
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
  configureStudioKeyShadow,
  createLabBenchContactShadow,
  createLabMicroSurfaceMaps,
  createLabStudioTabletop,
  createPreIntegratedSkinLut,
  createSoftShadowFloor,
  createStudioBackdropTexture,
  createTeachingStudioEnv,
  enhanceRealisticNailMaterial,
  enhanceRealisticSkinMaterial,
  tunePhysicalLabMaterials,
  upgradeStudioEnvironment,
  type ContactShadowHandle,
  type LabStudioTabletopHandle,
  type StudioEnvHandle,
} from './studioLookDev';
import { createSafeFrameLoop } from './frameScheduler';
import { createCameraMotionRig } from './cameraMotionRig';
import { prefersReducedMotion } from '../runtime/reducedMotion';
import { stepCriticallyDampedSpring } from '../domain/optics/spring';
import solenoidAmpereGlbUrl from '../../assets/models/solenoid-ampere/solenoid-ampere.glb?url';

export type SolenoidStageMode = 'winding' | 'single' | 'compare-winding' | 'compare-current';
export type SolenoidCameraCommandType = 'reset' | 'back180' | 'top';

export interface SolenoidViewportConfig {
  id: 'main' | 'left' | 'right';
  title: string;
  subtitle: string;
  winding: WindingType;
  currentDir: CurrentDirection;
  windingProgress01: number;
  isWindingDemo: boolean;
}

export interface SolenoidAmpereCanvasProps {
  stage: SolenoidStageMode;
  caseId: SolenoidCaseId;
  /** Pair selector for dual comparison: 0 = (1 vs 2) or (1 vs 3), 1 = (3 vs 4) or (2 vs 4) */
  comparePairIndex: 0 | 1;
  /** Manual winding progress [0..1] for Winding A (left) and Winding B (right) */
  windingProgressA: number;
  windingProgressB: number;
  /** Optional solo focus in winding mode */
  windingSolo: 'both' | 'A' | 'B';
  showHand: boolean;
  handTranslucent: boolean;
  handGrip: HandGripMode;
  showCurrentArrows: boolean;
  /** Translucent copper wire mode: red dashed current flows INSIDE the center of the wire */
  wireTranslucent: boolean;
  /** Current flow speed multiplier (0.5 = slow, 1 = normal, 2 = fast) */
  currentSpeed: number;
  /** Increment to replay the turn-by-turn current inflow sweep from the + terminal */
  currentReplaySeq: number;
  showPoles: boolean;
  showTerminals: boolean;
  showFieldLines: boolean;
  showCompasses: boolean;
  coreMode: CoreMode;
  playingFlow: boolean;
  qualityMode: QualityMode;
  cameraCommand: { id: number; type: SolenoidCameraCommandType } | null;
  onQualityTierChange?: (tier: QualityTier) => void;
  onRenderStatusChange?: (status: { ready: boolean; error?: string }) => void;
}

interface ProjectedTag {
  key: string;
  text: string;
  x: number;
  y: number;
  tone: 'pole-n' | 'pole-s' | 'term-pos' | 'term-neg';
  visible: boolean;
}

const DEFAULT_CAM_POS = new Vector3(0.42, 0.68, 5.65);
const DEFAULT_CAM_TARGET = new Vector3(0.06, -0.14, 0);

const TAG_SLOTS = [
  'main-L',
  'main-R',
  'main-termL',
  'main-termR',
  'left-L',
  'left-R',
  'left-termL',
  'left-termR',
  'right-L',
  'right-R',
  'right-termL',
  'right-termR',
] as const;

function createPulseShaderMaterial(): ShaderMaterial {
  return new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    uniforms: {
      uColor: { value: new Color('#38bdf8') },
      uOpacity: { value: 1.0 },
    },
    vertexShader: `
      attribute float aSize;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = aSize * (360.0 / max(1.0, -mv.z));
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: `
      uniform vec3 uColor;
      uniform float uOpacity;
      void main() {
        float d = length(gl_PointCoord - vec2(0.5));
        if (d > 0.5) discard;
        float halo = smoothstep(0.5, 0.05, d);
        float hotCore = smoothstep(0.26, 0.02, d);
        vec3 col = mix(uColor, vec3(1.0, 1.0, 1.0), hotCore * 0.85);
        gl_FragColor = vec4(col, halo * uOpacity);
      }
    `,
  });
}

/**
 * Open (non-closed) field lines are truncated for display, not physics: fade the tube to zero
 * alpha over the outer ~22% at both ends so the endpoints never read as physical stops.
 * TubeGeometry stores the path parameter in uv.x (0 -> 1 along the line).
 */
function createTruncatedLineMaterial(color: Color, opacity: number): ShaderMaterial {
  return new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: {
      uColor: { value: color },
      uOpacity: { value: opacity },
    },
    vertexShader: `
      varying float vAlong;
      void main() {
        vAlong = uv.x;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform vec3 uColor;
      uniform float uOpacity;
      varying float vAlong;
      void main() {
        float fade = smoothstep(0.0, 0.22, vAlong) * (1.0 - smoothstep(0.78, 1.0, vAlong));
        gl_FragColor = vec4(uColor, uOpacity * fade);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}

function buildViewports(props: SolenoidAmpereCanvasProps): SolenoidViewportConfig[] {
  if (props.stage === 'winding') {
    const left: SolenoidViewportConfig = {
      id: 'left',
      title: '绕法 A',
      subtitle: '',
      winding: 'A',
      currentDir: 'left-to-right',
      windingProgress01: props.windingProgressA,
      isWindingDemo: true,
    };
    const right: SolenoidViewportConfig = {
      id: 'right',
      title: '绕法 B',
      subtitle: '',
      winding: 'B',
      currentDir: 'left-to-right',
      windingProgress01: props.windingProgressB,
      isWindingDemo: true,
    };
    if (props.windingSolo === 'A') return [{ ...left, id: 'main' }];
    if (props.windingSolo === 'B') return [{ ...right, id: 'main' }];
    return [left, right];
  }

  if (props.stage === 'single') {
    const cfg = SOLENOID_CASES[props.caseId];
    return [
      {
        id: 'main',
        title: cfg.label,
        subtitle: '',
        winding: cfg.winding,
        currentDir: cfg.currentDir,
        windingProgress01: 1,
        isWindingDemo: false,
      },
    ];
  }

  if (props.stage === 'compare-winding') {
    const cLeft = SOLENOID_CASES[props.comparePairIndex === 0 ? 1 : 3];
    const cRight = SOLENOID_CASES[props.comparePairIndex === 0 ? 2 : 4];
    return [
      {
        id: 'left',
        title: '绕法 A',
        subtitle: '',
        winding: cLeft.winding,
        currentDir: cLeft.currentDir,
        windingProgress01: 1,
        isWindingDemo: false,
      },
      {
        id: 'right',
        title: '绕法 B',
        subtitle: '',
        winding: cRight.winding,
        currentDir: cRight.currentDir,
        windingProgress01: 1,
        isWindingDemo: false,
      },
    ];
  }

  // compare-current: same winding, opposite current (1 vs 3, or 2 vs 4)
  const cLeft = SOLENOID_CASES[props.comparePairIndex === 0 ? 1 : 2];
  const cRight = SOLENOID_CASES[props.comparePairIndex === 0 ? 3 : 4];
  return [
    {
      id: 'left',
      title: '左正右负',
      subtitle: '',
      winding: cLeft.winding,
      currentDir: cLeft.currentDir,
      windingProgress01: 1,
      isWindingDemo: false,
    },
    {
      id: 'right',
      title: '左负右正',
      subtitle: '',
      winding: cRight.winding,
      currentDir: cRight.currentDir,
      windingProgress01: 1,
      isWindingDemo: false,
    },
  ];
}

interface RigVisuals {
  scene: Scene;
  root: Group;
  keyLight: DirectionalLight;
  studioTabletop: LabStudioTabletopHandle;
  contactShadow: ContactShadowHandle;
  shadowFloor: ContactShadowHandle;
  bobbinGroup: Object3D;
  ironCoreGroup: Object3D;
  rightHandGroup: Object3D;
  rightHandSkinMeshes: Mesh[];
  handArrowsGroup: Object3D;
  compassLeft: Object3D;
  compassRight: Object3D;
  compassTop: Object3D;
  compassLeftNeedle: Object3D;
  compassRightNeedle: Object3D;
  compassTopNeedle: Object3D;
  terminalLeft: Group;
  terminalRight: Group;
  terminalLeftSleeveMat: MeshPhysicalMaterial;
  terminalRightSleeveMat: MeshPhysicalMaterial;
  wireMesh: Mesh;
  wireKey: string;
  currentDashes: InstancedMesh;
  currentWaveHead: Mesh;
  frontArrowsGroup: Group;
  frontArrowsKey: string;
  lastReplaySeq: number;
  currentWaveProgress: number;
  currentPathPts: Vector3[];
  currentPathTans: Vector3[];
  currentPathNrms: Vector3[];
  fieldGroup: Group;
  fieldLinesKey: string;
  fieldCurves: SolenoidFieldLineCurve[];
  pulsePoints: Points;
  pulsePositions: Float32Array;
  pulseSizes: Float32Array;
  pulseMat: ShaderMaterial;
  // Smooth animated states
  handYawCur: number;
  handYawVel: number;
  handRollCur: number;
  handRollVel: number;
  ironSlideCur: number;
  compassInitialized: boolean;
  compassLeftAngleCur: number;
  compassLeftVelCur: number;
  compassRightAngleCur: number;
  compassRightVelCur: number;
  compassTopAngleCur: number;
  compassTopVelCur: number;
  compassTopYCur: number;
}

function createTerminalPostAssembly(
  brassMat: MeshPhysicalMaterial,
  sleeveMat: MeshPhysicalMaterial,
): Group {
  const g = new Group();
  const sleeveGeo = new CylinderGeometry(0.098, 0.112, 0.19, 24);
  const sleeve = new Mesh(sleeveGeo, sleeveMat);
  sleeve.position.y = -0.02;
  sleeve.castShadow = true;
  sleeve.receiveShadow = true;
  g.add(sleeve);

  const ferruleGeo = new CylinderGeometry(0.082, 0.096, 0.065, 24);
  const ferrule = new Mesh(ferruleGeo, brassMat);
  ferrule.position.y = 0.095;
  ferrule.castShadow = true;
  ferrule.receiveShadow = true;
  g.add(ferrule);

  const collarGeo = new CylinderGeometry(0.122, 0.122, 0.042, 24);
  const collar = new Mesh(collarGeo, brassMat);
  collar.position.y = -0.128;
  collar.castShadow = true;
  collar.receiveShadow = true;
  g.add(collar);

  const nutGeo = new CylinderGeometry(0.088, 0.072, 0.068, 12);
  const nut = new Mesh(nutGeo, brassMat);
  nut.position.y = -0.175;
  nut.castShadow = true;
  nut.receiveShadow = true;
  g.add(nut);

  return g;
}

function buildRigFromTemplate(
  templateRoot: Object3D,
  copperMat: MeshPhysicalMaterial,
  brassMat: MeshPhysicalMaterial,
  arrowConeMat: MeshPhysicalMaterial,
  skinLut: ReturnType<typeof createPreIntegratedSkinLut>,
  extractedSssTextures: Set<Texture>,
): RigVisuals {
  const scene = new Scene();
  scene.background = null;

  // Portrait-calibrated 3-point + warm rim lighting: avoids cold blue washout under AgX while
  // activating warm hemoglobin backscatter along finger margins, tips & soft coil contact shadows
  const ambient = new AmbientLight('#dce6f5', 0.34);
  const key = new DirectionalLight('#fff6eb', 2.18);
  key.position.set(3.4, 5.2, 5.8);
  key.castShadow = true;
  configureStudioKeyShadow(key, {
    halfExtent: 3.1,
    near: 1.0,
    far: 16.0,
    bias: -0.0004,
    normalBias: 0.018,
    radius: 3.4,
    mapSize: 2048,
  });
  const fill = new DirectionalLight('#cfe2fb', 0.74);
  fill.position.set(-4.8, 2.2, 3.6);
  const rim = new DirectionalLight('#ffe8d2', 1.42);
  rim.position.set(0.4, 3.8, -5.0);
  scene.add(ambient, key, fill, rim);

  const root = new Group();
  scene.add(root);

  // Subtle matte studio bench + contact shadow halo + real-time soft shadow receiver (high tier)
  const benchY = SOLENOID_SPEC.leadBottomY - 0.24;
  const studioTabletop = createLabStudioTabletop({
    width: 8.6,
    depth: 5.6,
    y: benchY - 0.006,
    style: 'satin-slate',
  });
  const contactShadow = createLabBenchContactShadow({
    width: 6.2,
    depth: 3.6,
    y: benchY,
    footprint: 'rail',
    opacity: 0.64,
  });
  const shadowFloor = createSoftShadowFloor({
    radius: 3.8,
    y: benchY + 0.004,
    opacity: 0.24,
  });
  // Never let the invisible shadow receiver / tabletop halo write depth and clip lower magnetic field arcs!
  for (const floorMesh of [studioTabletop.mesh, contactShadow.mesh, shadowFloor.mesh]) {
    floorMesh.renderOrder = -2;
    const mat = floorMesh.material;
    if (mat && !Array.isArray(mat)) {
      mat.depthWrite = false;
    }
  }
  shadowFloor.mesh.visible = true;
  scene.add(studioTabletop.mesh, contactShadow.mesh, shadowFloor.mesh);

  const cloned = templateRoot.clone(true);

  const bobbinGroup = cloned.getObjectByName('SolenoidBobbin_Assembly') ?? new Group();
  const ironCoreGroup = cloned.getObjectByName('IronCore_Assembly') ?? new Group();
  const rightHandGroup = cloned.getObjectByName('RightHand_Assembly') ?? new Group();
  const handArrowsGroup = rightHandGroup.getObjectByName('Hand_FingerArrows_Group') ?? new Group();
  const compassTemplate = cloned.getObjectByName('Compass_Assembly') ?? new Group();

  // Detach from template root and mount cleanly under our rig root
  root.add(bobbinGroup, ironCoreGroup, rightHandGroup);

  // Clone & enhance RightHand skin and independent 3D keratin fingernails
  const rightHandSkinMeshes: Mesh[] = [];
  const skinGroup = rightHandGroup.getObjectByName('RightHand_Skin_Group');
  if (skinGroup) {
    skinGroup.traverse((child) => {
      if ((child as Mesh).isMesh) {
        const m = child as Mesh;
        m.castShadow = true;
        m.receiveShadow = true;
        const tuneHandMat = (c: MeshPhysicalMaterial | MeshStandardMaterial) => {
          const isNail =
            m.name.toLowerCase().includes('nail') || c.name.toLowerCase().includes('nail');
          if (isNail) {
            m.userData.isNail = true;
            c.userData.isNail = true;
            enhanceRealisticNailMaterial(c);
          } else {
            enhanceRealisticSkinMaterial(c, skinLut, extractedSssTextures);
          }
        };
        if (Array.isArray(m.material)) {
          m.material = m.material.map((mm) => {
            const c = mm.clone();
            if (c instanceof MeshPhysicalMaterial || c instanceof MeshStandardMaterial) {
              tuneHandMat(c);
            }
            return c;
          });
        } else if (m.material) {
          const c = m.material.clone();
          if (c instanceof MeshPhysicalMaterial || c instanceof MeshStandardMaterial) {
            tuneHandMat(c);
          }
          m.material = c;
        }
        rightHandSkinMeshes.push(m);
      }
    });
  }

  // Keep dorsal finger arrows PURE VIVID CRIMSON RED (unlit + bypass AgX so red never washes out to pink/white)
  handArrowsGroup.traverse((child) => {
    if ((child as Mesh).isMesh) {
      const m = child as Mesh;
      m.material = new MeshBasicMaterial({
        color: new Color('#e60012'),
        toneMapped: false,
      });
    }
  });

  // Enable soft contact shadow casting/receiving on solenoid bobbin & iron core
  bobbinGroup.traverse((child) => {
    if ((child as Mesh).isMesh) {
      child.castShadow = true;
      child.receiveShadow = true;
    }
  });
  ironCoreGroup.traverse((child) => {
    if ((child as Mesh).isMesh) {
      child.castShadow = true;
      child.receiveShadow = true;
    }
  });

  // Clone materials on IronCore so X-ray toggle works cleanly per rig
  ironCoreGroup.traverse((child) => {
    if ((child as Mesh).isMesh) {
      const m = child as Mesh;
      if (Array.isArray(m.material)) {
        m.material = m.material.map((mm) => mm.clone());
      } else if (m.material) {
        m.material = m.material.clone();
      }
    }
  });

  // Three precision 3D compasses: flanking left/right solenoid ends + top equatorial exterior
  // (contrasting axial end alignment with opposite exterior N -> S direction above the coil)
  const compassLeft = compassTemplate.clone(true);
  const compassRight = compassTemplate.clone(true);
  const compassTop = compassTemplate.clone(true);
  const compassX = SOLENOID_SPEC.coreHalfLength + 0.66;
  compassLeft.position.set(-compassX, -0.02, 0);
  compassRight.position.set(+compassX, -0.02, 0);
  compassTop.position.set(0, 1.14, 0);
  compassLeft.scale.setScalar(0.92);
  compassRight.scale.setScalar(0.92);
  compassTop.scale.setScalar(0.84);
  for (const comp of [compassLeft, compassRight, compassTop]) {
    comp.traverse((child) => {
      if ((child as Mesh).isMesh) {
        child.castShadow = true;
        child.receiveShadow = true;
      }
    });
  }
  root.add(compassLeft, compassRight, compassTop);

  const compassLeftNeedle = compassLeft.getObjectByName('Compass_Needle_Pivot') ?? compassLeft;
  const compassRightNeedle = compassRight.getObjectByName('Compass_Needle_Pivot') ?? compassRight;
  const compassTopNeedle = compassTop.getObjectByName('Compass_Needle_Pivot') ?? compassTop;

  // Machined brass & color-coded insulated binding posts at the two lead ends
  const terminalLeftSleeveMat = new MeshPhysicalMaterial({
    color: new Color('#dc2626'),
    metalness: 0.05,
    roughness: 0.36,
    clearcoat: 0.45,
    clearcoatRoughness: 0.18,
    envMapIntensity: 0.9,
  });
  const terminalRightSleeveMat = terminalLeftSleeveMat.clone();
  terminalRightSleeveMat.color.set('#2563eb');
  const terminalLeft = createTerminalPostAssembly(brassMat, terminalLeftSleeveMat);
  const terminalRight = createTerminalPostAssembly(brassMat, terminalRightSleeveMat);
  root.add(terminalLeft, terminalRight);

  // Dynamic continuous copper wire mesh
  const wireMesh = new Mesh(new BufferGeometry(), copperMat);
  wireMesh.castShadow = true;
  wireMesh.receiveShadow = true;
  wireMesh.renderOrder = 1;
  root.add(wireMesh);

  // Smooth rounded capsule amber-gold current segments (vivid & 3D even inside translucent wire!)
  const dashGeo = new CapsuleGeometry(0.025, 0.072, 6, 12);
  const dashCount = 96;
  const currentDashes = new InstancedMesh(dashGeo, arrowConeMat, dashCount);
  currentDashes.instanceMatrix.setUsage(35048); // DynamicDrawUsage
  currentDashes.renderOrder = 3;
  root.add(currentDashes);

  // Leading arrowhead at the front of the turn-by-turn current wave
  const waveHeadGeo = new ConeGeometry(0.072, 0.175, 18);
  const currentWaveHead = new Mesh(waveHeadGeo, arrowConeMat);
  currentWaveHead.renderOrder = 3;
  root.add(currentWaveHead);

  // Stationary bold front-face arrows on every front turn + left/right leads
  const frontArrowsGroup = new Group();
  frontArrowsGroup.renderOrder = 3;
  root.add(frontArrowsGroup);

  // Closed 3D magnetic field lines group + luminous direction pulse points
  const fieldGroup = new Group();
  root.add(fieldGroup);

  // 250 pulse slots ensure inserting the iron core (25 curves vs 17 hollow) maintains or increases
  // per-line luminous pulse density (10 pulses/line with iron vs 9 hollow) instead of thinning out.
  const maxPulses = 250;
  const pulsePositions = new Float32Array(maxPulses * 3);
  const pulseSizes = new Float32Array(maxPulses);
  const pulseGeo = new BufferGeometry();
  pulseGeo.setAttribute('position', new BufferAttribute(pulsePositions, 3));
  pulseGeo.setAttribute('aSize', new BufferAttribute(pulseSizes, 1));
  const pulseMat = createPulseShaderMaterial();
  const pulsePoints = new Points(pulseGeo, pulseMat);
  fieldGroup.add(pulsePoints);

  return {
    scene,
    root,
    keyLight: key,
    studioTabletop,
    contactShadow,
    shadowFloor,
    bobbinGroup,
    ironCoreGroup,
    rightHandGroup,
    rightHandSkinMeshes,
    handArrowsGroup,
    compassLeft,
    compassRight,
    compassTop,
    compassLeftNeedle,
    compassRightNeedle,
    compassTopNeedle,
    terminalLeft,
    terminalRight,
    terminalLeftSleeveMat,
    terminalRightSleeveMat,
    wireMesh,
    wireKey: '',
    currentDashes,
    currentWaveHead,
    frontArrowsGroup,
    frontArrowsKey: '',
    lastReplaySeq: 0,
    currentWaveProgress: 0,
    currentPathPts: [],
    currentPathTans: [],
    currentPathNrms: [],
    fieldGroup,
    fieldLinesKey: '',
    fieldCurves: [],
    pulsePoints,
    pulsePositions,
    pulseSizes,
    pulseMat,
    handYawCur: 0,
    handYawVel: 0,
    handRollCur: 0,
    handRollVel: 0,
    ironSlideCur: 1,
    compassInitialized: false,
    compassLeftAngleCur: 0,
    compassLeftVelCur: 0,
    compassRightAngleCur: 0,
    compassRightVelCur: 0,
    compassTopAngleCur: 0,
    compassTopVelCur: 0,
    compassTopYCur: 1.14,
  };
}

function rebuildRigWire(rig: RigVisuals, cfg: SolenoidViewportConfig): void {
  const quantP = cfg.isWindingDemo ? Math.round(cfg.windingProgress01 * 240) / 240 : 1;
  const nextKey = `${cfg.winding}:${cfg.isWindingDemo ? quantP : 'full'}`;
  if (rig.wireKey === nextKey) return;
  rig.wireKey = nextKey;

  const frame = cfg.isWindingDemo
    ? sampleWindingAnimationFrame(cfg.winding, quantP, 26)
    : null;
  const samples = frame ? frame.points : sampleCompleteWire(cfg.winding, 28);

  const vecs: Vector3[] = [];
  for (const s of samples) {
    const v = new Vector3(s.position.x, s.position.y, s.position.z);
    if (vecs.length === 0 || vecs[vecs.length - 1]!.distanceToSquared(v) > 1e-8) {
      vecs.push(v);
    }
  }
  const curve = new CatmullRomCurve3(vecs, false, 'centripetal', 0.2);
  const tubularSegs = Math.max(64, Math.min(320, vecs.length * 2));
  const nextGeo = new TubeGeometry(curve, tubularSegs, SOLENOID_SPEC.wireRadius, 24, false);

  rig.wireMesh.geometry.dispose();
  rig.wireMesh.geometry = nextGeo;

  // Cache evenly-spaced path points, tangents & STRICTLY ORTHOGONAL outward normals
  // (Gram-Schmidt against tangent guarantees dashes on vertical leads NEVER sink into the copper wire!)
  const sampleCount = 240;
  rig.currentPathPts = [];
  rig.currentPathTans = [];
  rig.currentPathNrms = [];
  for (let i = 0; i <= sampleCount; i++) {
    const u = i / sampleCount;
    const pt = curve.getPointAt(u);
    const tan = curve.getTangentAt(u).normalize();
    const rawRad = new Vector3(0, pt.y, pt.z);
    // Project radial vector orthogonal to wire tangent so vertical leads push cleanly outward along +/-Z!
    const ortho = rawRad.clone().addScaledVector(tan, -rawRad.dot(tan));
    if (ortho.lengthSq() < 1e-4) {
      ortho.set(0, 0, pt.z >= 0 ? 1 : -1);
    } else {
      ortho.normalize();
    }
    rig.currentPathPts.push(pt);
    rig.currentPathTans.push(tan);
    rig.currentPathNrms.push(ortho);
  }
}

function createFlatArrowGeometry(length = 0.24, headW = 0.135, shaftW = 0.048, depth = 0.022): ExtrudeGeometry {
  const halfLen = length * 0.5;
  const headLen = length * 0.44;
  const shape = new Shape();
  // Pointing along +Y in XY plane
  shape.moveTo(0, halfLen);
  shape.lineTo(headW * 0.5, halfLen - headLen);
  shape.lineTo(shaftW * 0.5, halfLen - headLen);
  shape.lineTo(shaftW * 0.5, -halfLen);
  shape.lineTo(-shaftW * 0.5, -halfLen);
  shape.lineTo(-shaftW * 0.5, halfLen - headLen);
  shape.lineTo(-headW * 0.5, halfLen - headLen);
  shape.closePath();
  const geo = new ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness: 0.007,
    bevelSize: 0.005,
    bevelSegments: 3,
  });
  geo.translate(0, 0, -depth * 0.5);
  return geo;
}

function rebuildFrontCoilArrows(
  rig: RigVisuals,
  phys: SolenoidPhysicsState,
): void {
  const { winding, currentDir } = phys;
  const nextKey = `${winding}:${currentDir}`;
  if (rig.frontArrowsKey === nextKey) return;
  rig.frontArrowsKey = nextKey;
  rig.currentWaveProgress = 0; // Restart turn-by-turn inflow sweep on case/direction change

  for (let i = rig.frontArrowsGroup.children.length - 1; i >= 0; i--) {
    const child = rig.frontArrowsGroup.children[i];
    if (child) {
      disposeObject(child);
      rig.frontArrowsGroup.remove(child);
    }
  }

  const dirSign = currentDir === 'left-to-right' ? 1 : -1;
  const zSign = winding === 'A' ? -1 : 1;
  // Front-face arrow direction is the single domain truth computed from the 3D helix geometry
  // (computeSolenoidPhysicsState.frontCurrentDirection); the renderer never re-derives the sign.
  const frontDirY = phys.frontCurrentDirection === 'up' ? 1 : -1;

  const arrowGeo = createFlatArrowGeometry(0.30, 0.168, 0.068, 0.028);
  // 3D beveled vivid crimson & electric-gold lacquer (toneMapped: false prevents AgX washout
  // to pale cream/pink while preserving real directional 3D bevel shading!)
  const frontArrowMat = new MeshPhysicalMaterial({
    color: new Color('#e60012'),
    emissive: new Color('#99000a'),
    emissiveIntensity: 0.28,
    metalness: 0.04,
    roughness: 0.34,
    clearcoat: 0.45,
    clearcoatRoughness: 0.18,
    envMapIntensity: 0.28,
    toneMapped: false,
  });
  const leadArrowMat = new MeshPhysicalMaterial({
    color: new Color('#ffd800'),
    emissive: new Color('#cc8800'),
    emissiveIntensity: 0.30,
    metalness: 0.05,
    roughness: 0.32,
    clearcoat: 0.40,
    clearcoatRoughness: 0.18,
    envMapIntensity: 0.30,
    toneMapped: false,
  });

  // 7 stationary bold crimson arrows planted on EVERY front-facing strand (+Z) of the 6.5-turn solenoid
  const thetaMax = SOLENOID_SPEC.totalTurns * Math.PI * 2;
  for (let k = 0; k < SOLENOID_SPEC.frontStrands; k++) {
    // Winding A hits front (+Z) at theta = (2k + 1) * PI; Winding B hits front (+Z) at theta = 2k * PI
    const theta = winding === 'A' ? (2 * k + 1) * Math.PI : 2 * k * Math.PI;
    const uHelix = theta / thetaMax;
    const x = -SOLENOID_SPEC.coilHalfLength + uHelix * (SOLENOID_SPEC.coilHalfLength * 2);
    const arrow = new Mesh(arrowGeo, frontArrowMat);
    arrow.position.set(x, 0, SOLENOID_SPEC.coilRadius + SOLENOID_SPEC.wireRadius + 0.032);
    arrow.renderOrder = 3;
    if (frontDirY < 0) arrow.rotation.z = Math.PI;
    // Normalized path fraction along current flow direction so each arrow reveals as the wave passes it
    const flowU = dirSign > 0 ? 0.06 + uHelix * 0.88 : 0.06 + (1 - uHelix) * 0.88;
    arrow.userData.revealAt = flowU;
    rig.frontArrowsGroup.add(arrow);
  }

  // Left & right vertical lead arrows: placed on the front (+Z) face of each vertical lead,
  // cleanly below the bottom coil turns (y = leadBottomY * 0.78) so BOTH in/out arrows are
  // always clearly visible above the +/- terminal badges from the front view!
  const leadArrowGeo = createFlatArrowGeometry(0.25, 0.145, 0.056, 0.028);
  const leadArrowY = SOLENOID_SPEC.leadBottomY * 0.78;
  const leftArrow = new Mesh(leadArrowGeo, leadArrowMat);
  leftArrow.renderOrder = 3;
  leftArrow.position.set(
    -SOLENOID_SPEC.coilHalfLength,
    leadArrowY,
    zSign * SOLENOID_SPEC.coilRadius + SOLENOID_SPEC.wireRadius + 0.036,
  );
  if (dirSign < 0) leftArrow.rotation.z = Math.PI;
  leftArrow.userData.revealAt = dirSign > 0 ? 0.02 : 0.96;
  leftArrow.userData.isLeadArrow = true;
  rig.frontArrowsGroup.add(leftArrow);

  const rightArrow = new Mesh(leadArrowGeo, leadArrowMat);
  rightArrow.renderOrder = 3;
  rightArrow.position.set(
    +SOLENOID_SPEC.coilHalfLength,
    leadArrowY,
    -zSign * SOLENOID_SPEC.coilRadius + SOLENOID_SPEC.wireRadius + 0.036,
  );
  if (dirSign > 0) rightArrow.rotation.z = Math.PI;
  rightArrow.userData.revealAt = dirSign > 0 ? 0.96 : 0.02;
  rightArrow.userData.isLeadArrow = true;
  rig.frontArrowsGroup.add(rightArrow);
}

function rebuildRigFieldLines(
  rig: RigVisuals,
  northSignX: 1 | -1,
  coreMode: CoreMode,
): void {
  const isIron = coreMode !== 'hollow';
  const nextKey = `${northSignX}:${isIron ? 'iron' : 'hollow'}`;
  if (rig.fieldLinesKey === nextKey) return;
  rig.fieldLinesKey = nextKey;

  // Remove old line tube meshes while keeping pulsePoints
  for (let i = rig.fieldGroup.children.length - 1; i >= 0; i--) {
    const child = rig.fieldGroup.children[i];
    if (child && child !== rig.pulsePoints) {
      disposeObject(child);
      rig.fieldGroup.remove(child);
    }
  }

  // currentScale = 1: the lesson has no current-magnitude control, and the iron enhancement is
  // applied inside the solver from spec.ironCoreFieldMultiplier (never via this argument).
  const curves = generateSolenoidFieldLines(northSignX, 1.0, SOLENOID_SPEC, isIron);
  rig.fieldCurves = curves.filter((c) => isIron || !c.ironEnhancedOnly);

  const lineColor = new Color(isIron ? '#38bdf8' : '#60a5fa');
  const lineOpacity = isIron ? 0.88 : 0.72;
  const lineMatOuter = new MeshBasicMaterial({
    color: lineColor,
    transparent: true,
    opacity: lineOpacity,
    depthWrite: false,
  });
  // The on-axis line is the only open curve; its far ends are a display truncation, so they fade
  // out over the outer ~22% instead of ending in a physical-looking hard cut.
  const truncatedLineMat = createTruncatedLineMaterial(lineColor.clone(), lineOpacity);

  // Pure closed magnetic field line tubes; direction is shown solely by flowing luminous pulses.
  // Tubular segments follow the resampled point count so dense pole-face regions stay smooth.
  for (const c of rig.fieldCurves) {
    const pts = c.points.map((p) => new Vector3(p.position.x, p.position.y, p.position.z));
    if (pts.length < 4) continue;
    const cat = new CatmullRomCurve3(pts, c.closed, 'centripetal', 0.25);
    const tubeGeo = new TubeGeometry(cat, Math.min(400, pts.length * 2), isIron ? 0.020 : 0.016, 6, c.closed);
    const tube = new Mesh(tubeGeo, c.closed ? lineMatOuter : truncatedLineMat);
    rig.fieldGroup.add(tube);
  }
}

export function SolenoidAmpere3DCanvas(props: SolenoidAmpereCanvasProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const tagElsRef = useRef<Map<string, HTMLDivElement>>(new Map());
  const requestRenderRef = useRef<() => void>(() => {});
  const propsRef = useRef(props);
  propsRef.current = props;

  const [contextLost, setContextLost] = useState(false);

  const cameraCommandRef = useRef(props.cameraCommand);
  cameraCommandRef.current = props.cameraCommand;

  // Wake the on-demand frame loop only when render-affecting props change.
  useEffect(() => {
    requestRenderRef.current();
  }, [
    props.stage,
    props.caseId,
    props.comparePairIndex,
    props.windingProgressA,
    props.windingProgressB,
    props.windingSolo,
    props.showHand,
    props.handTranslucent,
    props.handGrip,
    props.showCurrentArrows,
    props.wireTranslucent,
    props.currentSpeed,
    props.currentReplaySeq,
    props.showPoles,
    props.showTerminals,
    props.showFieldLines,
    props.showCompasses,
    props.coreMode,
    props.playingFlow,
    props.qualityMode,
    props.cameraCommand,
  ]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    let disposed = false;
    let renderer: WebGLRenderer;
    try {
      renderer = createStudioRenderer({
        alpha: true,
        toneMappingExposure: 1.08,
      });
    } catch (err) {
      propsRef.current.onRenderStatusChange?.({
        ready: false,
        error: err instanceof Error ? err.message : 'WebGL initialization failed',
      });
      return;
    }

    renderer.setClearColor(0x000000, 0);
    renderer.shadowMap.enabled = false;
    renderer.shadowMap.type = PCFShadowMap;
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.touchAction = 'none';
    container.appendChild(renderer.domElement);

    const camera = new PerspectiveCamera(35, 16 / 9, 0.1, 60);
    // Dual comparison halves the viewport: pull the camera back just enough that both end
    // compasses (|x| = coreHalfLength + 0.66, housing radius ≈ 0.45) stay fully inside each half
    // instead of being clipped by the outer edge or the centre divider. Solved from the actual
    // container aspect and the 40 deg dual FOV, so it also holds for URL-direct loads.
    const dualFitScale = () => {
      const halfW = Math.max(1, container.clientWidth) * 0.5;
      const halfH = Math.max(1, container.clientHeight);
      const baseDist = DEFAULT_CAM_POS.distanceTo(DEFAULT_CAM_TARGET);
      const needHalfWidth = SOLENOID_SPEC.coreHalfLength + 0.66 + 0.45 + 0.08;
      return Math.max(1.16, needHalfWidth / (Math.tan((40 * Math.PI) / 360) * (halfW / halfH) * baseDist));
    };
    camera.position
      .copy(DEFAULT_CAM_POS)
      .multiplyScalar(buildViewports(propsRef.current).length === 2 ? dualFitScale() : 1.0);

    const controls = createStudioOrbitControls(camera, renderer.domElement);
    controls.target.copy(DEFAULT_CAM_TARGET);
    controls.minDistance = 2.4;
    controls.maxDistance = 10.5;
    controls.enablePan = false;
    controls.update();

    const microMaps = createLabMicroSurfaceMaps();
    let studioEnv: StudioEnvHandle = createTeachingStudioEnv(renderer);
    const singleBackdrop = createStudioBackdropTexture({ theme: 'solenoid', width: 1024, height: 576, cornerImprint: true });
    const dualPlainBackdrop = createStudioBackdropTexture({ theme: 'solenoid', width: 512, height: 576, cornerImprint: false });
    const dualRightBackdrop = createStudioBackdropTexture({ theme: 'solenoid', width: 512, height: 576, cornerImprint: true });
    let activeTier: QualityTier = 'high';

    // Authentic enameled magnet copper wire (deep reddish-bronze lacquer coat with crisp studio specular)
    const copperMat = new MeshPhysicalMaterial({
      color: new Color('#d4733e'),
      metalness: 0.84,
      roughness: 0.24,
      anisotropy: 0.44,
      anisotropyRotation: 0,
      clearcoat: 0.68,
      clearcoatRoughness: 0.11,
      roughnessMap: microMaps.brushedRoughness,
      bumpMap: microMaps.brushedBump,
      bumpScale: 0.0028,
      envMapIntensity: 1.58,
    });

    // Machined satin brass for lead binding posts (lathe-turned micro-grooves)
    const brassMat = new MeshPhysicalMaterial({
      color: new Color('#d4af37'),
      metalness: 0.92,
      roughness: 0.24,
      anisotropy: 0.50,
      anisotropyRotation: 0,
      roughnessMap: microMaps.turnedMetalRoughness,
      bumpMap: microMaps.turnedMetalBump,
      bumpScale: 0.0024,
      envMapIntensity: 1.38,
    });

    // High-contrast electric-gold 3D current capsules (toneMapped: false prevents AgX desaturation
    // into skin-like cream while retaining crisp 3D cylindrical shading against copper & skin)
    const arrowConeMat = new MeshPhysicalMaterial({
      color: new Color('#ffe000'),
      emissive: new Color('#e69500'),
      emissiveIntensity: 0.36,
      metalness: 0.04,
      roughness: 0.30,
      clearcoat: 0.42,
      clearcoatRoughness: 0.16,
      envMapIntensity: 0.32,
      toneMapped: false,
    });

    let rigs: [RigVisuals, RigVisuals] | null = null;
    let contextLostFlag = false;
    let envEpoch = 0;
    let requestSolenoidFrame: () => void = () => {};
    const upgradeEnvAsync = () => {
      if (!rigs) return;
      const [rigA, rigB] = rigs;
      const epoch = ++envEpoch;
      const startEnv = studioEnv;
      void upgradeStudioEnvironment(
        renderer,
        rigA.scene,
        startEnv,
        () => disposed || contextLostFlag || epoch !== envEpoch,
        { disposePrevious: false },
      ).then(({ source, handle }) => {
        if (disposed || contextLostFlag || epoch !== envEpoch) {
          if (handle !== startEnv && handle !== studioEnv) handle.dispose();
          return;
        }
        if (handle !== studioEnv) {
          const prev = studioEnv;
          studioEnv = handle;
          prev.dispose();
        }
        rigA.scene.environment = studioEnv.texture;
        rigB.scene.environment = studioEnv.texture;
        renderer.domElement.dataset.studioEnv = source;
        requestSolenoidFrame();
      });
    };
    const skinLut = createPreIntegratedSkinLut(64);
    const extractedSssTextures = new Set<Texture>();
    const loader = createStudioGltfLoader();

    loadStudioGltf(
      loader,
      solenoidAmpereGlbUrl,
      (gltf) => {
        if (disposed) {
          disposeObject(gltf.scene);
          return;
        }
        tunePhysicalLabMaterials(gltf.scene);
        const rigA = buildRigFromTemplate(
          gltf.scene,
          copperMat,
          brassMat,
          arrowConeMat,
          skinLut,
          extractedSssTextures,
        );
        const rigB = buildRigFromTemplate(
          gltf.scene,
          copperMat,
          brassMat,
          arrowConeMat,
          skinLut,
          extractedSssTextures,
        );
        rigA.scene.environment = studioEnv.texture;
        rigB.scene.environment = studioEnv.texture;
        const enableShadows = activeTier !== 'safe';
        const envScale = activeTier === 'safe' ? 0.82 : 1.08;
        renderer.shadowMap.enabled = enableShadows;
        rigA.scene.environmentIntensity = envScale;
        rigB.scene.environmentIntensity = envScale;
        rigA.shadowFloor.mesh.visible = enableShadows;
        rigB.shadowFloor.mesh.visible = enableShadows;
        rigA.keyLight.castShadow = enableShadows;
        rigB.keyLight.castShadow = enableShadows;
        if (enableShadows) renderer.shadowMap.needsUpdate = true;
        rigs = [rigA, rigB];
        disposeObject(gltf.scene);
        propsRef.current.onRenderStatusChange?.({ ready: true });
        requestSolenoidFrame();

        // Upgrade asynchronously to offline CC0 Poly Haven Studio HDRI (ADR-063)
        upgradeEnvAsync();
      },
      (err) => {
        if (disposed) return;
        propsRef.current.onRenderStatusChange?.({
          ready: false,
          error: err instanceof Error ? err.message : 'Failed to load solenoid-ampere.glb',
        });
      },
    );

    const governor = createQualityGovernor({
      initialMode: propsRef.current.qualityMode,
      onTierChange: (tier) => {
        activeTier = tier;
        const effectiveScale = getEffectiveCanvasScale(container);
        const dpr = computeCappedPixelRatio(
          Math.max(1, container.clientHeight),
          (window.devicePixelRatio || 1) * effectiveScale,
          tier,
        );
        renderer.setPixelRatio(dpr);
        if (rigs) {
          const envScale = tier === 'safe' ? 0.82 : 1.08;
          const enableShadows = tier !== 'safe';
          renderer.shadowMap.enabled = enableShadows;
          rigs[0].scene.environmentIntensity = envScale;
          rigs[1].scene.environmentIntensity = envScale;
          rigs[0].shadowFloor.mesh.visible = enableShadows;
          rigs[1].shadowFloor.mesh.visible = enableShadows;
          rigs[0].keyLight.castShadow = enableShadows;
          rigs[1].keyLight.castShadow = enableShadows;
          if (enableShadows) renderer.shadowMap.needsUpdate = true;
        }
        propsRef.current.onQualityTierChange?.(tier);
        requestSolenoidFrame();
      },
    });

    const unbindRecovery = bindWebGLContextRecovery(renderer.domElement, {
      onLost: () => {
        contextLostFlag = true;
        setContextLost(true);
      },
      onRestored: () => {
        if (disposed) return;
        contextLostFlag = false;
        studioEnv.dispose();
        studioEnv = createTeachingStudioEnv(renderer);
        if (rigs) {
          rigs[0].scene.environment = studioEnv.texture;
          rigs[1].scene.environment = studioEnv.texture;
          refreshProceduralTextures([rigs[0].scene, rigs[1].scene]);
          upgradeEnvAsync();
        }
        singleBackdrop.texture.needsUpdate = true;
        dualPlainBackdrop.texture.needsUpdate = true;
        dualRightBackdrop.texture.needsUpdate = true;
        skinLut.needsUpdate = true;
        if (renderer.shadowMap.enabled) renderer.shadowMap.needsUpdate = true;
        setContextLost(false);
        requestSolenoidFrame();
      },
    });

    const resize = () => {
      const w = Math.max(1, container.clientWidth);
      const h = Math.max(1, container.clientHeight);
      const effectiveScale = getEffectiveCanvasScale(container);
      renderer.setPixelRatio(computeCappedPixelRatio(h, (window.devicePixelRatio || 1) * effectiveScale, activeTier));
      renderer.setSize(w, h, false);
      requestSolenoidFrame();
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(container);
    window.addEventListener('resize', resize);

    // Critically-damped camera transition state (shared CameraMotionRig)
    let lastCamCmdId = 0;
    const camToPos = new Vector3();
    const cameraRig = createCameraMotionRig(
      [camera.position.x, camera.position.y, camera.position.z],
      [controls.target.x, controls.target.y, controls.target.z],
      camera.fov,
    );
    const onControlStart = () => {
      cameraRig.cancel();
      requestSolenoidFrame();
    };
    const onControlChange = () => {
      requestSolenoidFrame();
    };
    controls.addEventListener('start', onControlStart);
    controls.addEventListener('change', onControlChange);

    const tmpMatrix = new Matrix4();
    const tmpQuat = new Quaternion();
    const tmpQRoll = new Quaternion();
    const tmpQYaw = new Quaternion();
    const tmpScale = new Vector3(1, 1, 1);
    const zeroScale = new Vector3(0, 0, 0);
    const tmpPos = new Vector3();
    const tmpTan = new Vector3();
    const tmpViewDir = new Vector3();
    const xAxis = new Vector3(1, 0, 0);
    const upY = new Vector3(0, 1, 0);
    const projVec = new Vector3();
    const tagAnchor = new Vector3();
    const tagRayDir = new Vector3();
    const tagRaycaster = new Raycaster();
    let lastTagCacheKey = '';

    let flowClock = 0;
    let fieldPulseClock = 0;

    const updateSingleRig = (rig: RigVisuals, cfg: SolenoidViewportConfig, dt: number, curProps: SolenoidAmpereCanvasProps): boolean => {
      let rigAnimating = false;
      const phys = computeSolenoidPhysicsState(cfg.winding, cfg.currentDir);
      rebuildRigWire(rig, cfg);

      // Position & color-code the machined lead-end binding posts (+ red / - blue)
      const showTermPosts = !cfg.isWindingDemo;
      rig.terminalLeft.visible = showTermPosts;
      rig.terminalRight.visible = showTermPosts;
      if (showTermPosts) {
        const zSign = cfg.winding === 'A' ? -1 : 1;
        rig.terminalLeft.position.set(
          -SOLENOID_SPEC.coilHalfLength,
          SOLENOID_SPEC.leadBottomY - 0.02,
          zSign * SOLENOID_SPEC.coilRadius,
        );
        rig.terminalRight.position.set(
          +SOLENOID_SPEC.coilHalfLength,
          SOLENOID_SPEC.leadBottomY - 0.02,
          -zSign * SOLENOID_SPEC.coilRadius,
        );
        rig.terminalLeftSleeveMat.color.set(phys.leftTerminal === '+' ? '#dc2626' : '#2563eb');
        rig.terminalRightSleeveMat.color.set(phys.rightTerminal === '+' ? '#dc2626' : '#2563eb');
      }

      // Bobbin (winding demo only) vs pure air-core vs Iron Core
      if (cfg.isWindingDemo) {
        rig.bobbinGroup.visible = true;
        rig.ironCoreGroup.visible = false;
      } else {
        const isIron = curProps.coreMode !== 'hollow';
        rig.bobbinGroup.visible = false;
        const targetSlide = isIron ? 0 : 1;
        if (Math.abs(targetSlide - rig.ironSlideCur) > 1e-3) {
          rig.ironSlideCur += (targetSlide - rig.ironSlideCur) * Math.min(1, dt * 7.5);
          if (Math.abs(targetSlide - rig.ironSlideCur) <= 1e-3) rig.ironSlideCur = targetSlide;
          else rigAnimating = true;
        } else {
          rig.ironSlideCur = targetSlide;
        }
        rig.ironCoreGroup.visible = isIron || rig.ironSlideCur < 0.98;
        rig.ironCoreGroup.position.set(rig.ironSlideCur * 2.4, 0, 0);

        const isXray = curProps.coreMode === 'iron-xray';
        const nextIronDepthWrite = !isXray;
        rig.ironCoreGroup.traverse((child) => {
          if ((child as Mesh).isMesh) {
            const mat = (child as Mesh).material as MeshStandardMaterial;
            if (mat && (mat.transparent !== isXray || mat.depthWrite !== nextIronDepthWrite)) {
              mat.transparent = isXray;
              mat.depthWrite = nextIronDepthWrite;
              mat.opacity = isXray ? 0.28 : 1.0;
              mat.needsUpdate = true;
            }
          }
        });
      }

      // Copper wire + lead-end binding posts (brass nut/ferrule/collar & colored sleeve) solid vs translucent
      const isWireTrans = !cfg.isWindingDemo && curProps.wireTranslucent;
      if (copperMat.transparent !== isWireTrans) {
        copperMat.transparent = isWireTrans;
        copperMat.needsUpdate = true;
      }
      copperMat.opacity = isWireTrans ? 0.26 : 1.0;
      copperMat.depthWrite = !isWireTrans;
      for (const termMat of [brassMat, rig.terminalLeftSleeveMat, rig.terminalRightSleeveMat]) {
        if (termMat.transparent !== isWireTrans) {
          termMat.transparent = isWireTrans;
          termMat.needsUpdate = true;
        }
        termMat.opacity = isWireTrans ? 0.30 : 1.0;
        termMat.depthWrite = !isWireTrans;
      }
      rig.currentDashes.renderOrder = isWireTrans ? 4 : 2;
      rig.currentWaveHead.renderOrder = isWireTrans ? 4 : 2;
      rig.wireMesh.renderOrder = 1;

      // Turn-by-turn current wave + stationary front-face arrows + always-available lead-end in/out arrows
      const showArrows = !cfg.isWindingDemo && curProps.showCurrentArrows && rig.currentPathPts.length > 2;
      const showLeadArrows = !cfg.isWindingDemo && curProps.showTerminals;
      rig.currentDashes.visible = showArrows;
      rig.frontArrowsGroup.visible = showArrows || showLeadArrows;
      rig.currentWaveHead.visible = false;

      if (!cfg.isWindingDemo) {
        const prevKey = rig.frontArrowsKey;
        rebuildFrontCoilArrows(rig, phys);
        if (prevKey !== rig.frontArrowsKey && !curProps.playingFlow) {
          // If paused when switching cases, keep full static progress so toggling "电流" shows arrows immediately
          rig.currentWaveProgress = 1;
        }
        if (curProps.currentReplaySeq !== rig.lastReplaySeq) {
          rig.lastReplaySeq = curProps.currentReplaySeq;
          rig.currentWaveProgress = 0;
        }
      }

      if (showArrows) {
        const spd = Math.max(0.25, curProps.currentSpeed);
        if (curProps.playingFlow) rigAnimating = true;
        // Slower, classroom-legible turn-by-turn inflow sweep (~7.5s at 1x, ~15s at 0.5x)
        if (curProps.playingFlow && rig.currentWaveProgress < 1) {
          rig.currentWaveProgress = Math.min(1, rig.currentWaveProgress + dt * 0.135 * spd);
        }
        const waveP = rig.currentWaveProgress;
        const dirSign = cfg.currentDir === 'left-to-right' ? 1 : -1;
        const nPts = rig.currentPathPts.length - 1;
        const count = rig.currentDashes.count;
        const phase = (flowClock * 0.048 * spd) % (1 / count);
        const dashRadialOffset = curProps.wireTranslucent ? 0 : SOLENOID_SPEC.wireRadius + 0.018;

        for (let i = 0; i < count; i++) {
          const flowU = i / count + phase;
          if (flowU > waveP || flowU > 0.995) {
            tmpMatrix.compose(tmpPos, tmpQuat, zeroScale);
            rig.currentDashes.setMatrixAt(i, tmpMatrix);
            continue;
          }
          const pathU = dirSign > 0 ? flowU : 1 - flowU;
          const fi = Math.max(0, Math.min(nPts - 0.001, pathU * nPts));
          const idx = Math.floor(fi);
          const frac = fi - idx;
          const pA = rig.currentPathPts[idx];
          const pB = rig.currentPathPts[idx + 1];
          const tanRaw = rig.currentPathTans[idx];
          const nrmRaw = rig.currentPathNrms[idx];
          if (!pA || !pB || !tanRaw || !nrmRaw) continue;
          tmpPos.lerpVectors(pA, pB, frac).addScaledVector(nrmRaw, dashRadialOffset);
          tmpTan.copy(tanRaw).multiplyScalar(dirSign).normalize();
          tmpQuat.setFromUnitVectors(upY, tmpTan);
          tmpMatrix.compose(tmpPos, tmpQuat, tmpScale);
          rig.currentDashes.setMatrixAt(i, tmpMatrix);
        }
        rig.currentDashes.instanceMatrix.needsUpdate = true;

        if (waveP > 0.02 && waveP < 0.99) {
          rig.currentWaveHead.visible = true;
          const pathU = dirSign > 0 ? waveP : 1 - waveP;
          const idx = Math.min(nPts - 1, Math.floor(pathU * nPts));
          const pA = rig.currentPathPts[idx];
          const tanRaw = rig.currentPathTans[idx];
          const nrmRaw = rig.currentPathNrms[idx];
          if (pA && tanRaw && nrmRaw) {
            const headOffset = curProps.wireTranslucent ? 0 : SOLENOID_SPEC.wireRadius + 0.022;
            rig.currentWaveHead.position.copy(pA).addScaledVector(nrmRaw, headOffset);
            tmpTan.copy(tanRaw).multiplyScalar(dirSign).normalize();
            rig.currentWaveHead.quaternion.setFromUnitVectors(upY, tmpTan);
          }
        }
      }

      if (showArrows || showLeadArrows) {
        const waveP = rig.currentWaveProgress;
        for (const child of rig.frontArrowsGroup.children) {
          if (child.userData.isLeadArrow) {
            child.visible = showLeadArrows;
          } else {
            const revealAt = typeof child.userData.revealAt === 'number' ? child.userData.revealAt : 0;
            child.visible = showArrows && waveP >= revealAt;
          }
        }
      }

      // 3D Real Right Hand + Full-length 3-arrow dorsal tracks
      const showHand = !cfg.isWindingDemo && curProps.showHand;
      rig.rightHandGroup.visible = showHand;
      // Hide tabletop, contact shadow & ShadowMaterial receiver while the hand is shown:
      // both are transparent planes (rendered after opaque meshes in Three.js) at benchY,
      // which otherwise slice horizontally across the wrist and paint coil shadows onto it.
      rig.studioTabletop.mesh.visible = !showHand;
      rig.contactShadow.mesh.visible = !showHand;
      rig.shadowFloor.mesh.visible = !showHand && activeTier === 'high';
      if (showHand) {
        const pose = computeRightHandPose(phys.northSignX, curProps.handGrip);
        // Shortest-angle critically-damped spring for smooth natural wrist & palm turn
        const stepAngleSpring = (cur: number, vel: number, target: number): [number, number] => {
          let diff = ((target - cur + Math.PI) % (Math.PI * 2)) - Math.PI;
          if (diff < -Math.PI) diff += Math.PI * 2;
          if (Math.abs(diff) <= 1e-3 && Math.abs(vel) <= 1e-3) return [target, 0];
          const next = stepCriticallyDampedSpring({ value: cur, velocity: vel }, cur + diff, 12.0, dt);
          rigAnimating = true;
          return [next.value, next.velocity];
        };
        [rig.handYawCur, rig.handYawVel] = stepAngleSpring(rig.handYawCur, rig.handYawVel, pose.yawYRad);
        [rig.handRollCur, rig.handRollVel] = stepAngleSpring(rig.handRollCur, rig.handRollVel, pose.axialRollRad);

        // Apply axial roll around local X, then yaw around world Y (reuse preallocated Quaternions)
        tmpQRoll.setFromAxisAngle(xAxis, rig.handRollCur);
        tmpQYaw.setFromAxisAngle(upY, rig.handYawCur);
        rig.rightHandGroup.quaternion.copy(tmpQYaw).multiply(tmpQRoll);

        // Translucent skin vs nails: render skin first (depthWrite=true) and nails after (depthWrite=false)
        // so semi-transparent fingernails never write depth ahead of skin or bleed dark background through.
        const isHandTrans = curProps.handTranslucent;
        for (const m of rig.rightHandSkinMeshes) {
          const isNailMesh = m.userData.isNail === true;
          m.renderOrder = isHandTrans ? (isNailMesh ? 3 : 2) : 0;
          const mats = Array.isArray(m.material) ? m.material : [m.material];
          for (const rawMat of mats) {
            const mat = rawMat as MeshStandardMaterial | undefined;
            if (!mat) continue;
            const isNailMat = isNailMesh || mat.userData.isNail === true;
            const nextDepthWrite = isHandTrans ? !isNailMat : true;
            if (mat.transparent !== isHandTrans || mat.depthWrite !== nextDepthWrite) {
              mat.transparent = isHandTrans;
              mat.depthWrite = nextDepthWrite;
              mat.needsUpdate = true;
            }
            mat.opacity = isHandTrans ? (isNailMat ? 0.56 : 0.62) : 1.0;
          }
        }
        rig.handArrowsGroup.visible = true;
      }

      // Closed 3D magnetic field lines & vivid luminous direction pulses
      const showField = !cfg.isWindingDemo && curProps.showFieldLines;
      rig.fieldGroup.visible = showField;
      if (showField) {
        rigAnimating = true;
        rebuildRigFieldLines(rig, phys.northSignX, curProps.coreMode);
        const nCurves = rig.fieldCurves.length;
        const maxP = rig.pulseSizes.length;
        // Cap hollow mode at 9 pulses/curve so inserting the iron core (25 curves -> 10 pulses/curve)
        // visibly increases pulse density along every line rather than diluting it.
        const maxPerCurve = curProps.coreMode !== 'hollow' ? 10 : 9;
        const pulsesPerCurve = nCurves > 0 ? Math.max(4, Math.min(maxPerCurve, Math.floor(maxP / nCurves))) : 0;
        let pIdx = 0;
        for (let ci = 0; ci < nCurves; ci++) {
          const curve = rig.fieldCurves[ci];
          if (!curve) continue;
          const pts = curve.points;
          for (let k = 0; k < pulsesPerCurve && pIdx < maxP; k++) {
            const u = (k / pulsesPerCurve + fieldPulseClock * 0.16 + ci * 0.05) % 1;
            const fi = u * (pts.length - 1);
            const idx = Math.floor(fi);
            const nextIdx = curve.closed ? (idx + 1) % pts.length : Math.min(pts.length - 1, idx + 1);
            const frac = fi - idx;
            const s0 = pts[idx];
            const s1 = pts[nextIdx];
            if (!s0 || !s1) continue;
            const p0 = s0.position;
            const p1 = s1.position;
            rig.pulsePositions[pIdx * 3] = p0.x + (p1.x - p0.x) * frac;
            rig.pulsePositions[pIdx * 3 + 1] = p0.y + (p1.y - p0.y) * frac;
            rig.pulsePositions[pIdx * 3 + 2] = p0.z + (p1.z - p0.z) * frac;
            // Open (display-truncated) lines fade their pulses to zero at the non-physical ends,
            // in step with the tube alpha, so no pulse pops out at a hard-cut endpoint.
            const endFade = curve.closed ? 1 : Math.max(0, Math.min(1, u / 0.22, (1 - u) / 0.22));
            rig.pulseSizes[pIdx] = (curProps.coreMode !== 'hollow' ? 0.38 : 0.30) * endFade;
            pIdx += 1;
          }
        }
        for (; pIdx < maxP; pIdx++) {
          rig.pulseSizes[pIdx] = 0;
        }
        const posAttr = rig.pulsePoints.geometry.attributes.position;
        const sizeAttr = rig.pulsePoints.geometry.attributes.aSize;
        if (posAttr) posAttr.needsUpdate = true;
        if (sizeAttr) sizeAttr.needsUpdate = true;
        const opacityUniform = rig.pulseMat.uniforms.uOpacity;
        if (opacityUniform) opacityUniform.value = curProps.coreMode !== 'hollow' ? 1.0 : 0.92;
      }

      // Left, Right & Top Exterior 3D Lab Compasses (underdamped magnetic-torque needle aligned to local B(r))
      const showComp = !cfg.isWindingDemo && curProps.showCompasses;
      rig.compassLeft.visible = showComp;
      rig.compassRight.visible = showComp;
      rig.compassTop.visible = showComp;
      if (showComp) {
        const isIronCore = curProps.coreMode !== 'hollow';
        const handPoseNow = computeRightHandPose(phys.northSignX, curProps.handGrip);
        const targetTopY = showHand && handPoseNow.armSide === 'above' ? 1.34 : 1.14;
        if (Math.abs(targetTopY - rig.compassTopYCur) > 1e-3) {
          rig.compassTopYCur += (targetTopY - rig.compassTopYCur) * Math.min(1, dt * 8.0);
          if (Math.abs(targetTopY - rig.compassTopYCur) <= 1e-3) rig.compassTopYCur = targetTopY;
          else rigAnimating = true;
        } else {
          rig.compassTopYCur = targetTopY;
        }
        rig.compassTop.position.set(0, rig.compassTopYCur, 0);

        const bL = evaluateSolenoidMagneticField(
          { x: rig.compassLeft.position.x, y: 0, z: 0 },
          phys.northSignX,
          1.0, // currentScale; iron enhancement comes from spec inside the solver
          SOLENOID_SPEC,
          isIronCore,
        );
        const bR = evaluateSolenoidMagneticField(
          { x: rig.compassRight.position.x, y: 0, z: 0 },
          phys.northSignX,
          1.0, // currentScale; iron enhancement comes from spec inside the solver
          SOLENOID_SPEC,
          isIronCore,
        );
        const bT = evaluateSolenoidMagneticField(
          { x: 0, y: rig.compassTopYCur, z: 0 },
          phys.northSignX,
          1.0, // currentScale; iron enhancement comes from spec inside the solver
          SOLENOID_SPEC,
          isIronCore,
        );
        // Needle N tip is along +X in local compass coordinates; rotate around Y so +X points along (bx, 0, bz)
        const targetL = Math.atan2(-bL.z, bL.x);
        const targetR = Math.atan2(-bR.z, bR.x);
        const targetT = Math.atan2(-bT.z, bT.x);

        if (!rig.compassInitialized) {
          rig.compassLeftAngleCur = targetL;
          rig.compassRightAngleCur = targetR;
          rig.compassTopAngleCur = targetT;
          rig.compassLeftVelCur = 0;
          rig.compassRightVelCur = 0;
          rig.compassTopVelCur = 0;
          rig.compassInitialized = true;
        } else {
          // Underdamped 2nd-order rotational oscillator whose restoring stiffness scales with
          // sqrt(|B(r)|) at each compass's actual location (clamped for smooth classroom legibility).
          const omegaForField = (bx: number, by: number, bz: number) => {
            const bMag = Math.hypot(bx, by, bz);
            const scaled = 11.2 * Math.sqrt(Math.max(0.25, bMag / 0.25));
            return Math.max(9.0, Math.min(22.0, scaled));
          };
          const zeta = 0.44;
          const stepOsc = (cur: number, vel: number, target: number, omega: number): [number, number] => {
            let initDiff = ((target - cur + Math.PI) % (Math.PI * 2)) - Math.PI;
            if (initDiff < -Math.PI) initDiff += Math.PI * 2;
            if (Math.abs(initDiff) <= 1e-3 && Math.abs(vel) <= 1e-3) return [target, 0];
            let angle = cur;
            let v = vel;
            const subDt = dt * 0.5;
            for (let s = 0; s < 2; s++) {
              let diff = ((target - angle + Math.PI) % (Math.PI * 2)) - Math.PI;
              if (diff < -Math.PI) diff += Math.PI * 2;
              const acc = omega * omega * diff - 2 * zeta * omega * v;
              v += acc * subDt;
              angle += v * subDt;
            }
            rigAnimating = true;
            return [angle, v];
          };
          [rig.compassLeftAngleCur, rig.compassLeftVelCur] = stepOsc(
            rig.compassLeftAngleCur,
            rig.compassLeftVelCur,
            targetL,
            omegaForField(bL.x, bL.y, bL.z),
          );
          [rig.compassRightAngleCur, rig.compassRightVelCur] = stepOsc(
            rig.compassRightAngleCur,
            rig.compassRightVelCur,
            targetR,
            omegaForField(bR.x, bR.y, bR.z),
          );
          [rig.compassTopAngleCur, rig.compassTopVelCur] = stepOsc(
            rig.compassTopAngleCur,
            rig.compassTopVelCur,
            targetT,
            omegaForField(bT.x, bT.y, bT.z),
          );
        }

        rig.compassLeftNeedle.rotation.set(0, rig.compassLeftAngleCur, 0);
        rig.compassRightNeedle.rotation.set(0, rig.compassRightAngleCur, 0);
        rig.compassTopNeedle.rotation.set(0, rig.compassTopAngleCur, 0);
      } else {
        rig.compassInitialized = false;
      }
      return rigAnimating;
    };

    let lastNow = performance.now();
    let pageHidden = false;
    let lastQualityMode: QualityMode = propsRef.current.qualityMode;

    const frameLoop = createSafeFrameLoop((now) => {
      if (disposed || pageHidden || contextLostFlag) {
        lastNow = now;
        return false;
      }
      const dt = Math.min(0.05, Math.max(0.001, (now - lastNow) / 1000));
      lastNow = now;
      const curProps = propsRef.current;
      if (curProps.qualityMode !== lastQualityMode) {
        lastQualityMode = curProps.qualityMode;
        governor.setMode(curProps.qualityMode);
      }
      governor.recordFrameDuration(dt * 1000);

      if (curProps.playingFlow) {
        flowClock += dt;
      }
      if (curProps.showFieldLines) {
        fieldPulseClock += dt;
      }

      // Handle camera commands (reset / back 180° / top)
      const cmd = cameraCommandRef.current;
      if (cmd && cmd.id !== lastCamCmdId) {
        lastCamCmdId = cmd.id;

        const viewportsNow = buildViewports(curProps);
        const distScale = viewportsNow.length === 2 ? dualFitScale() : 1.0;

        if (cmd.type === 'reset') {
          camToPos.copy(DEFAULT_CAM_POS).multiplyScalar(distScale);
        } else if (cmd.type === 'back180') {
          const rel = tmpViewDir.copy(camera.position).sub(controls.target);
          rel.x = -rel.x;
          rel.z = -rel.z;
          camToPos.copy(controls.target).add(rel);
        } else if (cmd.type === 'top') {
          camToPos.set(0, 5.2 * distScale, 0.35);
        }
        cameraRig.setGoal(
          [camera.position.x, camera.position.y, camera.position.z],
          [controls.target.x, controls.target.y, controls.target.z],
          camera.fov,
          [camToPos.x, camToPos.y, camToPos.z],
          [DEFAULT_CAM_TARGET.x, DEFAULT_CAM_TARGET.y, DEFAULT_CAM_TARGET.z],
          camera.fov,
          prefersReducedMotion(),
        );
        if (!cameraRig.isActive()) {
          camera.position.copy(camToPos);
          controls.target.copy(DEFAULT_CAM_TARGET);
        }
      }

      let needsMoreFrames = false;
      if (cameraRig.isActive()) {
        const nextCam = cameraRig.step(dt);
        camera.position.set(nextCam.pos[0], nextCam.pos[1], nextCam.pos[2]);
        controls.target.set(nextCam.target[0], nextCam.target[1], nextCam.target[2]);
        if (cameraRig.isActive()) needsMoreFrames = true;
      }
      if (controls.update()) needsMoreFrames = true;

      if (!rigs) return false;

      const viewports = buildViewports(curProps);
      const width = Math.max(1, container.clientWidth);
      const height = Math.max(1, container.clientHeight);
      const isDual = viewports.length === 2;

      renderer.setScissorTest(true);
      const nextTags: ProjectedTag[] = [];
      const tagKeyParts: string[] = [
        `${width}x${height}`,
        `${camera.position.x.toFixed(3)},${camera.position.y.toFixed(3)},${camera.position.z.toFixed(3)}`,
        `${controls.target.x.toFixed(3)},${controls.target.y.toFixed(3)},${controls.target.z.toFixed(3)}`,
        `${curProps.showHand ? 1 : 0}${curProps.handTranslucent ? 1 : 0}${curProps.wireTranslucent ? 1 : 0}${curProps.coreMode}${curProps.showCompasses ? 1 : 0}${curProps.showPoles ? 1 : 0}${curProps.showTerminals ? 1 : 0}`,
      ];
      for (let i = 0; i < viewports.length; i++) {
        const vp = viewports[i];
        const rig = rigs[i];
        if (!vp || !rig) continue;
        if (updateSingleRig(rig, vp, dt, curProps)) needsMoreFrames = true;
        tagKeyParts.push(
          `${vp.id}:${vp.winding}:${vp.currentDir}:${vp.isWindingDemo ? 1 : 0}:${rig.handYawCur.toFixed(2)}:${rig.handRollCur.toFixed(2)}:${rig.ironSlideCur.toFixed(2)}:${rig.compassTopYCur.toFixed(2)}`,
        );
      }
      const tagCacheKey = tagKeyParts.join('|');
      const shouldUpdateTags = tagCacheKey !== lastTagCacheKey;
      if (shouldUpdateTags) lastTagCacheKey = tagCacheKey;

      for (let i = 0; i < viewports.length; i++) {
        const vp = viewports[i];
        const rig = rigs[i];
        if (!vp || !rig) continue;
        rig.scene.background = isDual
          ? vp.id === 'left'
            ? dualPlainBackdrop.texture
            : dualRightBackdrop.texture
          : singleBackdrop.texture;

        const vpX = isDual ? (i === 0 ? 0 : Math.floor(width * 0.5)) : 0;
        const vpW = isDual ? (i === 0 ? Math.floor(width * 0.5) : width - Math.floor(width * 0.5)) : width;
        const vpH = height;

        camera.aspect = vpW / Math.max(1, vpH);
        camera.fov = isDual ? 40 : 34;
        camera.updateProjectionMatrix();

        renderer.setViewport(vpX, 0, vpW, vpH);
        renderer.setScissor(vpX, 0, vpW, vpH);
        renderer.clearDepth();
        renderer.render(rig.scene, camera);

        // Collect solid occluders (opaque hand, solid copper coil, solid iron core, bobbin, compasses)
        if (shouldUpdateTags && !vp.isWindingDemo) {
          const phys = computeSolenoidPhysicsState(vp.winding, vp.currentDir);
          const zSign = vp.winding === 'A' ? -1 : 1;
          const occluders: Object3D[] = [];
          if (curProps.showHand && !curProps.handTranslucent) occluders.push(...rig.rightHandSkinMeshes);
          if (!curProps.wireTranslucent) occluders.push(rig.wireMesh);
          if (curProps.coreMode === 'iron') occluders.push(rig.ironCoreGroup);
          if (rig.bobbinGroup.visible) occluders.push(rig.bobbinGroup);
          if (curProps.showCompasses) occluders.push(rig.compassLeft, rig.compassRight, rig.compassTop);

          const viewDir = tmpViewDir.copy(camera.position).sub(controls.target).normalize();
          const nearAxisEndOn = Math.abs(viewDir.x) > 0.86;
          const pushTag = (key: string, text: string, wx: number, wy: number, wz: number, tone: ProjectedTag['tone'], forceHide = false) => {
            tagAnchor.set(wx, wy, wz);
            projVec.copy(tagAnchor).project(camera);
            const sx = vpX + (projVec.x * 0.5 + 0.5) * vpW;
            const sy = (-projVec.y * 0.5 + 0.5) * vpH;
            let visible = !forceHide && projVec.z < 1 && sx > vpX + 16 && sx < vpX + vpW - 16 && sy > 20 && sy < vpH - 20;
            if (visible && occluders.length > 0) {
              tagRayDir.subVectors(tagAnchor, camera.position);
              const distToAnchor = tagRayDir.length();
              if (distToAnchor > 0.2) {
                tagRaycaster.set(camera.position, tagRayDir.divideScalar(distToAnchor));
                tagRaycaster.near = 0.05;
                tagRaycaster.far = Math.max(0.05, distToAnchor - 0.05);
                if (tagRaycaster.intersectObjects(occluders, true).length > 0) visible = false;
              }
            }
            nextTags.push({ key, text, x: sx, y: sy, tone, visible });
          };

          if (curProps.showPoles) {
            const poleX = curProps.coreMode === 'hollow' ? SOLENOID_SPEC.coilHalfLength + 0.25 : SOLENOID_SPEC.ironCoreHalfLength + 0.14;
            pushTag(`${vp.id}-L`, phys.leftPole, -poleX, 0, 0, phys.leftPole === 'N' ? 'pole-n' : 'pole-s', nearAxisEndOn && viewDir.x > 0);
            pushTag(`${vp.id}-R`, phys.rightPole, +poleX, 0, 0, phys.rightPole === 'N' ? 'pole-n' : 'pole-s', nearAxisEndOn && viewDir.x < 0);
          }
          if (curProps.showTerminals) {
            const termY = SOLENOID_SPEC.leadBottomY - 0.229;
            pushTag(`${vp.id}-termL`, phys.leftTerminal, -SOLENOID_SPEC.coilHalfLength, termY, zSign * SOLENOID_SPEC.coilRadius, phys.leftTerminal === '+' ? 'term-pos' : 'term-neg');
            pushTag(`${vp.id}-termR`, phys.rightTerminal, +SOLENOID_SPEC.coilHalfLength, termY, -zSign * SOLENOID_SPEC.coilRadius, phys.rightTerminal === '+' ? 'term-pos' : 'term-neg');
          }
        }
      }

      renderer.setScissorTest(false);

      // Sync 2D N/S/+/- badge DOM nodes directly in rAF (only when camera/state changed)
      if (shouldUpdateTags) {
        const tagMap = tagElsRef.current;
        const activeKeys = new Set<string>();
        for (const tag of nextTags) {
          if (!tag.visible) continue;
          const el = tagMap.get(tag.key);
          if (!el) continue;
          activeKeys.add(tag.key);
          const bg =
            tag.tone === 'pole-n' || tag.tone === 'term-pos'
              ? 'rgba(220, 38, 38, 0.92)'
              : 'rgba(37, 99, 235, 0.92)';
          if (el.textContent !== tag.text) el.textContent = tag.text;
          if (el.style.background !== bg) el.style.background = bg;
          const isTerm = tag.tone === 'term-pos' || tag.tone === 'term-neg';
          el.style.transform = isTerm
            ? `translate3d(${tag.x.toFixed(2)}px, ${tag.y.toFixed(2)}px, 0) translate(-50%, ${CLASSROOM_BADGE.anchorGapPx}px)`
            : `translate3d(${tag.x.toFixed(2)}px, ${tag.y.toFixed(2)}px, 0) translate(-50%, -50%)`;
          if (el.style.display !== 'flex') el.style.display = 'flex';
        }
        for (const [key, el] of tagMap) {
          if (!activeKeys.has(key) && el.style.display !== 'none') {
            el.style.display = 'none';
          }
        }
      }
      return needsMoreFrames;
    });

    requestSolenoidFrame = () => {
      if (disposed || pageHidden || contextLostFlag) return;
      frameLoop.requestFrame();
    };
    requestRenderRef.current = requestSolenoidFrame;
    const unbindVisibility = bindPageVisibilityPause(
      () => {
        pageHidden = true;
      },
      () => {
        pageHidden = false;
        lastNow = performance.now();
        frameLoop.requestFrame();
      },
    );
    frameLoop.requestFrame();

    return () => {
      disposed = true;
      requestRenderRef.current = () => {};
      frameLoop.dispose();
      unbindVisibility();
      unbindRecovery();
      ro.disconnect();
      window.removeEventListener('resize', resize);
      controls.removeEventListener('start', onControlStart);
      controls.removeEventListener('change', onControlChange);
      controls.dispose();
      if (rigs) {
        rigs[0].keyLight.shadow.dispose();
        rigs[0].studioTabletop.dispose();
        rigs[0].contactShadow.dispose();
        rigs[0].shadowFloor.dispose();
        rigs[1].keyLight.shadow.dispose();
        rigs[1].studioTabletop.dispose();
        rigs[1].contactShadow.dispose();
        rigs[1].shadowFloor.dispose();
        disposeObject(rigs[0].scene);
        disposeObject(rigs[1].scene);
      }
      copperMat.dispose();
      brassMat.dispose();
      arrowConeMat.dispose();
      skinLut.dispose();
      for (const tex of extractedSssTextures) {
        tex.dispose();
      }
      extractedSssTextures.clear();
      microMaps.dispose();
      singleBackdrop.dispose();
      dualPlainBackdrop.dispose();
      dualRightBackdrop.dispose();
      studioEnv.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  const isDualLayout = props.stage !== 'single';

  return (
    <div
      style={{
        position: 'relative',
        width: '100%',
        height: '100%',
        overflow: 'hidden',
        background:
          'radial-gradient(ellipse at 50% 42%, #13233d 0%, #0b1526 58%, #060c18 100%)',
        userSelect: 'none',
      }}
    >
      <div ref={containerRef} style={{ position: 'absolute', inset: 0 }} />

      {/* Crisp vertical center divider in dual-comparison mode */}
      {isDualLayout && (
        <div
          aria-hidden="true"
          style={{
            position: 'absolute',
            top: '8%',
            bottom: '10%',
            left: '50%',
            width: 1,
            background:
              'linear-gradient(to bottom, transparent, rgba(148, 197, 255, 0.36) 18%, rgba(148, 197, 255, 0.36) 82%, transparent)',
            pointerEvents: 'none',
          }}
        />
      )}

      {/* 3D-projected N/S pole & +/- terminal badges (unified classroom back-row legible sizing) */}
      {TAG_SLOTS.map((key) => (
        <div
          key={key}
          data-testid={`solenoid-tag-${key}`}
          ref={(el) => {
            if (el) tagElsRef.current.set(key, el);
            else tagElsRef.current.delete(key);
          }}
          style={{
            position: 'absolute',
            left: 0,
            top: 0,
            transform: 'translate3d(-9999px, -9999px, 0)',
            willChange: 'transform',
            pointerEvents: 'none',
            minWidth: CLASSROOM_BADGE.size,
            height: CLASSROOM_BADGE.size,
            padding: `0 ${CLASSROOM_BADGE.paddingX}px`,
            borderRadius: 999,
            border: `${CLASSROOM_BADGE.borderWidth}px solid rgba(255,255,255,0.95)`,
            color: '#ffffff',
            display: 'none',
            alignItems: 'center',
            justifyContent: 'center',
            fontSize: CLASSROOM_BADGE.fontSize,
            fontWeight: 800,
            lineHeight: 1,
            boxShadow: '0 6px 18px rgba(0, 0, 0, 0.58)',
          }}
        />
      ))}

      {contextLost && (
        <div
          style={{
            position: 'absolute',
            inset: 0,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            background: 'rgba(6, 12, 24, 0.85)',
            color: '#f8fafc',
            fontSize: 18,
          }}
        >
          WebGL 渲染上下文正在恢复…
        </div>
      )}
    </div>
  );
}
