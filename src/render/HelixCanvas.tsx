import { useEffect, useRef } from 'react';
import {
  ACESFilmicToneMapping,
  BoxGeometry,
  CircleGeometry,
  CylinderGeometry,
  DirectionalLight,
  FogExp2,
  Group,
  HemisphereLight,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  PerspectiveCamera,
  Scene,
  SphereGeometry,
  SRGBColorSpace,
  Vector3,
  WebGLRenderer,
  type Object3D,
} from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import modelUrl from '../../assets/models/rheostat.glb?url';
import sourceSpec from '../../assets/models/rheostat.source.json';
import { COLORS } from '../design/tokens';
import { contactU, createActiveHelixMesh, disposeObject, helixPoint, type HelixConfig } from './helix';
import { evaluatePixelEvidence, type RenderEvidence } from './renderEvidence';

/** The stage background as a number, for three.js clear colour and fog (tokens is the single source). */
const STAGE_BG_NUMBER = Number.parseInt(COLORS.stageBg.slice(1), 16);

export type RheostatStageProps = {
  sliderP: number;
  activeSegment: 'AP' | 'BP' | 'AB' | 'NONE';
  pathProgress: number;
  trackerMode: 'point' | 'person';
  xray: boolean;
  onStatus: (status: string) => void;
};

type Props = RheostatStageProps;

type Runtime = {
  scene: Scene;
  renderer: WebGLRenderer;
  camera: PerspectiveCamera;
  controls: OrbitControls;
  active: Mesh | null;
  tracker: Object3D | null;
  trackerMode: Props['trackerMode'] | null;
  slider: Object3D | null;
  model: Object3D | null;
  raf: number;
  renderNow: () => void;
  requestRender: () => void;
};

const config: HelixConfig = {
  length: sourceSpec.length,
  radius: sourceSpec.wireRadius,
  turns: sourceSpec.turns,
  samples: 1500,
};
const MODEL_LENGTH = sourceSpec.length;

function activeRange(activeSegment: Props['activeSegment'], sliderP: number): [number, number] | null {
  // The highlight ends where the slider tongue actually touches the winding —
  // the nearest top-of-coil crossing — not at the raw continuous position.
  // Without the snap, p = 0.25 / 0.75 ended the red tube at the bottom of the
  // cylinder, which no slider can reach (docs/05 G3).
  const contact = contactU(sliderP, config.turns);
  if (activeSegment === 'AP') return [0, contact];
  if (activeSegment === 'BP') return [contact, 1];
  if (activeSegment === 'AB') return [0, 1];
  return null;
}

function setSlider(runtime: Runtime, sliderP: number) {
  // Same snap as the highlight end: the tongue sits on one turn, so the
  // carriage must not drift ahead of the red segment it is touching.
  if (runtime.slider) runtime.slider.position.x = (contactU(sliderP, config.turns) - 0.5) * MODEL_LENGTH;
}

function setActiveSegment(runtime: Runtime, sliderP: number, activeSegment: Props['activeSegment']) {
  if (runtime.active) {
    runtime.active.parent?.remove(runtime.active);
    disposeObject(runtime.active);
  }
  const range = activeRange(activeSegment, sliderP);
  if (!range || Math.abs(range[1] - range[0]) < 1e-6) {
    runtime.active = null;
    return;
  }
  const mesh = createActiveHelixMesh(config, range[0], range[1]);
  runtime.scene.add(mesh);
  runtime.active = mesh;
}

type ExplorerCharacter = Group & {
  leftLeg?: Group;
  rightLeg?: Group;
  leftArm?: Group;
  rightArm?: Group;
  torso?: Group;
  head?: Group;
};

function createExplorerPerson(): ExplorerCharacter {
  const root = new Group() as ExplorerCharacter;
  root.name = 'PathTracker_Person';

  const charRoot = new Group();
  charRoot.name = 'CharRoot';
  root.add(charRoot);

  // Materials
  const skinMat = new MeshStandardMaterial({ color: 0xfbbf24, roughness: 0.55 });
  const hatMat = new MeshStandardMaterial({ color: 0xfacc15, roughness: 0.22, metalness: 0.1 });
  const lampMat = new MeshStandardMaterial({ color: 0xfffbeb, emissive: 0xfff7d0, emissiveIntensity: 2.8, roughness: 0.2 });
  const lampHousingMat = new MeshStandardMaterial({ color: 0x334155, roughness: 0.4, metalness: 0.7 });
  const jacketMat = new MeshStandardMaterial({ color: 0x0284c7, roughness: 0.45 });
  const pantsMat = new MeshStandardMaterial({ color: 0x1e3a8a, roughness: 0.5 });
  const bootMat = new MeshStandardMaterial({ color: 0x5c2b0e, roughness: 0.65 });
  const packMat = new MeshStandardMaterial({ color: 0x78350f, roughness: 0.6 });
  const eyeMat = new MeshStandardMaterial({ color: 0x0f172a, roughness: 0.3 });

  // Torso
  const torsoGroup = new Group();
  torsoGroup.position.y = 0.22;
  const bodyMesh = new Mesh(new CylinderGeometry(0.085, 0.07, 0.18, 12), jacketMat);
  torsoGroup.add(bodyMesh);

  // Backpack
  const packMesh = new Mesh(new BoxGeometry(0.09, 0.14, 0.08), packMat);
  packMesh.position.set(0, 0.01, -0.09);
  torsoGroup.add(packMesh);

  // Head & Helmet
  const headGroup = new Group();
  headGroup.position.y = 0.14;
  const faceMesh = new Mesh(new SphereGeometry(0.095, 16, 12), skinMat);
  headGroup.add(faceMesh);

  // Eyes
  const leftEye = new Mesh(new SphereGeometry(0.013, 8, 8), eyeMat);
  leftEye.position.set(-0.032, 0.015, 0.085);
  const rightEye = new Mesh(new SphereGeometry(0.013, 8, 8), eyeMat);
  rightEye.position.set(0.032, 0.015, 0.085);
  headGroup.add(leftEye, rightEye);

  // Yellow Safety Helmet
  const hatDome = new Mesh(new SphereGeometry(0.115, 16, 14, 0, Math.PI * 2, 0, Math.PI * 0.62), hatMat);
  hatDome.position.y = 0.03;
  const hatBrim = new Mesh(new CylinderGeometry(0.135, 0.135, 0.012, 16), hatMat);
  hatBrim.position.y = 0.025;
  headGroup.add(hatDome, hatBrim);

  // Miner's headlamp
  const lampHousing = new Mesh(new CylinderGeometry(0.03, 0.04, 0.05, 10), lampHousingMat);
  lampHousing.rotation.x = Math.PI / 2;
  lampHousing.position.set(0, 0.05, 0.11);
  const lampLens = new Mesh(new CylinderGeometry(0.026, 0.026, 0.01, 10), lampMat);
  lampLens.rotation.x = Math.PI / 2;
  lampLens.position.set(0, 0.05, 0.136);
  headGroup.add(lampHousing, lampLens);

  torsoGroup.add(headGroup);
  charRoot.add(torsoGroup);

  // Arms
  const leftArm = new Group();
  leftArm.position.set(-0.11, 0.28, 0);
  const leftArmMesh = new Mesh(new CylinderGeometry(0.026, 0.026, 0.13, 8), jacketMat);
  leftArmMesh.position.y = -0.065;
  const leftHand = new Mesh(new SphereGeometry(0.025, 8, 8), skinMat);
  leftHand.position.y = -0.13;
  leftArm.add(leftArmMesh, leftHand);

  const rightArm = new Group();
  rightArm.position.set(0.11, 0.28, 0);
  const rightArmMesh = new Mesh(new CylinderGeometry(0.026, 0.026, 0.13, 8), jacketMat);
  rightArmMesh.position.y = -0.065;
  const rightHand = new Mesh(new SphereGeometry(0.025, 8, 8), skinMat);
  rightHand.position.y = -0.13;
  rightArm.add(rightArmMesh, rightHand);

  charRoot.add(leftArm, rightArm);

  // Legs with boots
  const leftLeg = new Group();
  leftLeg.position.set(-0.045, 0.14, 0);
  const leftLegMesh = new Mesh(new CylinderGeometry(0.03, 0.028, 0.12, 8), pantsMat);
  leftLegMesh.position.y = -0.06;
  const leftBoot = new Mesh(new BoxGeometry(0.04, 0.04, 0.07), bootMat);
  leftBoot.position.set(0, -0.12, 0.015);
  leftLeg.add(leftLegMesh, leftBoot);

  const rightLeg = new Group();
  rightLeg.position.set(0.045, 0.14, 0);
  const rightLegMesh = new Mesh(new CylinderGeometry(0.03, 0.028, 0.12, 8), pantsMat);
  rightLegMesh.position.y = -0.06;
  const rightBoot = new Mesh(new BoxGeometry(0.04, 0.04, 0.07), bootMat);
  rightBoot.position.set(0, -0.12, 0.015);
  rightLeg.add(rightLegMesh, rightBoot);

  charRoot.add(leftLeg, rightLeg);

  root.leftLeg = leftLeg;
  root.rightLeg = rightLeg;
  root.leftArm = leftArm;
  root.rightArm = rightArm;
  root.torso = torsoGroup;
  root.head = headGroup;
  root.scale.set(1.42, 1.42, 1.42);

  return root;
}

function createTracker(mode: Props['trackerMode']): Object3D {
  if (mode === 'point') {
    const marker = new Mesh(
      new SphereGeometry(0.11, 20, 16),
      new MeshStandardMaterial({ color: 0xffd06b, emissive: 0xff9d2f, emissiveIntensity: 2.1, roughness: 0.22 }),
    );
    marker.name = 'PathTracker_Point';
    return marker;
  }
  return createExplorerPerson();
}

function setTracker(
  runtime: Runtime,
  sliderP: number,
  activeSegment: Props['activeSegment'],
  pathProgress: number,
  mode: Props['trackerMode'],
) {
  const range = activeRange(activeSegment, sliderP);
  if (!range) {
    if (runtime.tracker) {
      runtime.tracker.parent?.remove(runtime.tracker);
      disposeObject(runtime.tracker);
    }
    runtime.tracker = null;
    runtime.trackerMode = null;
    return;
  }
  if (runtime.tracker && runtime.trackerMode !== mode) {
    runtime.tracker.parent?.remove(runtime.tracker);
    disposeObject(runtime.tracker);
    runtime.tracker = null;
  }
  if (!runtime.tracker) {
    runtime.tracker = createTracker(mode);
    runtime.scene.add(runtime.tracker);
    runtime.trackerMode = mode;
  }
  const u = range[0] + (range[1] - range[0]) * pathProgress;
  const pos = helixPoint(u, config);
  runtime.tracker.position.copy(pos);

  if (mode === 'person') {
    const explorer = runtime.tracker as ExplorerCharacter;
    // Tangent calculation along helix:
    const angle = 2 * Math.PI * config.turns * u;
    const dx = config.length / (config.turns * 2 * Math.PI);
    const dy = -config.radius * Math.sin(angle);
    const dz = config.radius * Math.cos(angle);
    const tangent = new Vector3(dx, dy, dz).normalize();
    const normal = new Vector3(0, Math.cos(angle), Math.sin(angle)).normalize();
    const binormal = new Vector3().crossVectors(tangent, normal).normalize();

    // Orient explorer: Up is normal, Forward is tangent
    const rotMatrix = new Matrix4().makeBasis(binormal.negate(), normal, tangent);
    explorer.quaternion.setFromRotationMatrix(rotMatrix);
    explorer.position.addScaledVector(normal, 0.05);

    // Dynamic running gait animation
    const strideFreq = config.turns * 2 * Math.PI * 2.6;
    const phi = u * strideFreq;
    const stride = Math.sin(phi);
    if (explorer.leftLeg && explorer.rightLeg && explorer.leftArm && explorer.rightArm && explorer.torso) {
      explorer.leftLeg.rotation.x = stride * 0.72;
      explorer.rightLeg.rotation.x = -stride * 0.72;
      explorer.leftArm.rotation.x = -stride * 0.65;
      explorer.rightArm.rotation.x = stride * 0.65;
      explorer.torso.position.y = 0.22 + Math.abs(stride) * 0.015;
      explorer.torso.rotation.x = 0.12;
    }
  }
}
function setXray(runtime: Runtime, enabled: boolean) {
  runtime.model?.traverse((child) => {
    if (!(child instanceof Mesh)) return;
    const materials = Array.isArray(child.material) ? child.material : [child.material];
    for (const material of materials) {
      if (!(material instanceof MeshStandardMaterial)) continue;
      material.transparent = enabled;
      material.opacity = enabled ? 0.38 : 1;
      material.depthWrite = !enabled;
      material.needsUpdate = true;
    }
  });
}

function sampleDrawnEvidence(renderer: WebGLRenderer): RenderEvidence {
  const gl = renderer.getContext();
  const width = gl.drawingBufferWidth;
  const height = gl.drawingBufferHeight;
  const pixels = new Uint8Array(4 * 36);
  const pixel = new Uint8Array(4);
  let offset = 0;
  for (let row = 1; row <= 6; row += 1) {
    for (let column = 1; column <= 6; column += 1) {
      gl.readPixels(
        Math.floor((width * column) / 7),
        Math.floor((height * row) / 7),
        1,
        1,
        gl.RGBA,
        gl.UNSIGNED_BYTE,
        pixel,
      );
      pixels.set(pixel, offset);
      offset += 4;
    }
  }
  return evaluatePixelEvidence(pixels);
}

export function HelixCanvas({ sliderP, activeSegment, pathProgress, trackerMode, xray, onStatus }: Props) {
  const hostRef = useRef<HTMLDivElement>(null);
  const stateRef = useRef<Runtime | null>(null);
  const latestRef = useRef({ sliderP, activeSegment, pathProgress, trackerMode, xray });
  // Status callbacks live behind a ref so an unstable caller callback can never
  // tear down and rebuild the whole WebGL runtime (the effect below must run
  // exactly once per mount).
  const statusRef = useRef(onStatus);

  useEffect(() => {
    latestRef.current = { sliderP, activeSegment, pathProgress, trackerMode, xray };
  }, [activeSegment, pathProgress, sliderP, trackerMode, xray]);

  useEffect(() => {
    statusRef.current = onStatus;
  }, [onStatus]);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    let cancelled = false;

    const canvas = document.createElement('canvas');
    canvas.setAttribute('aria-label', '可旋转的滑动变阻器三维模型');
    // `preserveDrawingBuffer` is only needed while the frame is sampled with
    // `gl.readPixels` (the drawn-pixel evidence in render-only mode). Keeping it
    // on permanently costs a full extra buffer copy per frame for the whole life
    // of the preview.
    const shouldPreserve = Boolean(document.querySelector('[data-testid="render-root"]'));
    const context = canvas.getContext('webgl2', {
      antialias: true,
      alpha: false,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: shouldPreserve,
    });
    if (!context) {
      statusRef.current('WebGL2 ERROR: context unavailable');
      host.dataset.rendererBackend = 'error';
      return;
    }

    let renderer: WebGLRenderer;
    try {
      renderer = new WebGLRenderer({ canvas, context, antialias: true, preserveDrawingBuffer: shouldPreserve });
    } catch (error) {
      statusRef.current(`WebGL2 ERROR: ${error instanceof Error ? error.message : String(error)}`);
      host.dataset.rendererBackend = 'error';
      return;
    }

    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setClearColor(STAGE_BG_NUMBER, 1);
    renderer.outputColorSpace = SRGBColorSpace;
    renderer.toneMapping = ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.shadowMap.enabled = true;
    host.appendChild(canvas);

    const scene = new Scene();
    scene.fog = new FogExp2(STAGE_BG_NUMBER, 0.028);
    const camera = new PerspectiveCamera(36, 1, 0.1, 100);
    camera.position.set(8.2, 5.4, 10.8);
    camera.lookAt(0, 0.15, 0);

    const controls = new OrbitControls(camera, canvas);
    controls.enableDamping = true;
    controls.dampingFactor = 0.07;
    controls.enablePan = false;
    controls.minDistance = 6;
    controls.maxDistance = 22;
    controls.minPolarAngle = Math.PI * 0.16;
    controls.maxPolarAngle = Math.PI * 0.79;
    controls.target.set(0, 0.15, 0);
    controls.update();

    scene.add(new HemisphereLight(0xf1f5f9, 0x1e293b, 1.6));
    const key = new DirectionalLight(0xfffdf5, 3.6);
    key.position.set(6, 9, 8);
    key.castShadow = true;
    key.shadow.mapSize.width = 2048;
    key.shadow.mapSize.height = 2048;
    scene.add(key);

    const rim = new DirectionalLight(0x38bdf8, 2.0);
    rim.position.set(-8, 4, -6);
    scene.add(rim);

    const fill = new DirectionalLight(0xffeedd, 1.2);
    fill.position.set(0, -4, 6);
    scene.add(fill);

    const floor = new Mesh(
      new CircleGeometry(14, 64),
      new MeshStandardMaterial({ color: 0x09111e, roughness: 0.9, metalness: 0.1 }),
    );
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -2.05;
    floor.receiveShadow = true;
    scene.add(floor);

    const runtime: Runtime = {
      scene,
      renderer,
      camera,
      controls,
      active: null,
      tracker: null,
      trackerMode: null,
      slider: null,
      model: null,
      raf: 0,
      renderNow: () => {},
      requestRender: () => {},
    };
    stateRef.current = runtime;

    // On-demand rendering (ADR-043 / Three.js official best practice):
    // Only render when scene state, viewport size, or OrbitControls damping
    // changes; drop to 0% GPU/rAF overhead once the camera settles.
    const lastCameraPos = new Vector3().copy(camera.position);
    const lastTargetPos = new Vector3().copy(controls.target);
    let dragging = false;
    let inTick = false;
    let dampingFrames = 0;

    const renderNow = () => {
      if (!stateRef.current || !runtime.model) return;
      renderer.render(scene, camera);
      lastCameraPos.copy(camera.position);
      lastTargetPos.copy(controls.target);
    };

    const tickOnDemand = () => {
      runtime.raf = 0;
      if (!stateRef.current || !runtime.model) return;
      inTick = true;
      controls.update();
      inTick = false;
      renderer.render(scene, camera);
      const moved =
        camera.position.distanceToSquared(lastCameraPos) > 1e-7
        || controls.target.distanceToSquared(lastTargetPos) > 1e-7;
      lastCameraPos.copy(camera.position);
      lastTargetPos.copy(controls.target);
      if (dragging) {
        dampingFrames = 0;
        runtime.raf = requestAnimationFrame(tickOnDemand);
      } else if (moved && dampingFrames < 90) {
        dampingFrames += 1;
        runtime.raf = requestAnimationFrame(tickOnDemand);
      } else {
        dampingFrames = 0;
      }
    };

    const requestRender = () => {
      if (inTick || !stateRef.current || !runtime.model) return;
      if (!runtime.raf) {
        runtime.raf = requestAnimationFrame(tickOnDemand);
      }
    };

    runtime.renderNow = renderNow;
    runtime.requestRender = requestRender;

    const onControlStart = () => {
      dragging = true;
      dampingFrames = 0;
      requestRender();
    };
    const onControlEnd = () => {
      dragging = false;
      requestRender();
    };
    controls.addEventListener('change', requestRender);
    controls.addEventListener('start', onControlStart);
    controls.addEventListener('end', onControlEnd);

    setActiveSegment(runtime, latestRef.current.sliderP, latestRef.current.activeSegment);

    const resize = () => {
      const width = host.clientWidth || 720;
      const height = host.clientHeight || 420;
      renderer.setSize(width, height, false);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
      renderNow();
    };
    const onContextLost = (event: Event) => {
      event.preventDefault();
      host.dataset.contextLost = 'true';
      statusRef.current('WebGL2 ERROR: context lost');
    };
    const onContextRestored = () => {
      host.dataset.contextLost = 'false';
      statusRef.current('WebGL2 READY · context restored');
      renderNow();
    };

    resize();
    // Layout-driven size changes (not only window resizes) must resize the
    // drawing buffer too, matching the Canvas-2D scenes' ResizeObserver.
    const hostResizeObserver = new ResizeObserver(() => resize());
    hostResizeObserver.observe(host);
    window.addEventListener('resize', resize);
    canvas.addEventListener('webglcontextlost', onContextLost);
    canvas.addEventListener('webglcontextrestored', onContextRestored);
    // The frame loop starts after the model is in the scene. Starting it here
    // meant the GPU rendered a fog-and-floor-only frame every rAF tick for the
    // whole GLB download — wasted energy in every preview, and in render-only
    // mode a blank stage that "looked alive" while assets were still arriving.
    host.dataset.rendererBackend = 'webgl2';
    host.dataset.contextLost = 'false';
    statusRef.current('WebGL2 READY · GLB loading');

    const loader = new GLTFLoader();
    loader.load(
      modelUrl,
      (gltf) => {
        if (cancelled) {
          disposeObject(gltf.scene);
          return;
        }
        const requiredNodes = [
          sourceSpec.stableNodeNames.wire,
          sourceSpec.stableNodeNames.slider,
          sourceSpec.stableNodeNames.ceramic,
          // The rod ships as two stubs with a clearance gap under the carriage
          // (see tools/blender/build_rheostat.py); a single continuous bar drew
          // the rod through the slider body.
          ...(sourceSpec.stableNodeNames.rodNodes ?? [sourceSpec.stableNodeNames.rod]),
          ...sourceSpec.stableNodeNames.terminals,
        ];
        const missingNodes = requiredNodes.filter((name) => !gltf.scene.getObjectByName(name));
        if (missingNodes.length > 0) {
          host.dataset.modelLoaded = 'false';
          host.dataset.renderEvidence = 'error';
          disposeObject(gltf.scene);
          statusRef.current(`GLB ERROR: missing stable node(s) ${missingNodes.join(', ')}`);
          return;
        }
        let meshes = 0;
        gltf.scene.traverse((child) => {
          if (child instanceof Mesh) {
            meshes += 1;
            child.castShadow = true;
            child.receiveShadow = true;

            // Enhance materials with studio grade PBR. The GLB's own material is
            // disposed here: keeping it alive after the swap orphans its GPU
            // program/uniforms until context loss (a leak on every scene exit).
            const replaceMaterial = (next: MeshStandardMaterial) => {
              const previous = child.material;
              child.material = next;
              if (Array.isArray(previous)) previous.forEach((item) => item.dispose());
              else previous?.dispose();
            };
            if (child.name.includes('Ceramic') || child.name === sourceSpec.stableNodeNames.ceramic) {
              replaceMaterial(new MeshStandardMaterial({
                color: 0xf5f7fb,
                roughness: 0.15,
                metalness: 0.04,
              }));
            } else if (child.name.includes('Rod') || child.name === sourceSpec.stableNodeNames.rod) {
              replaceMaterial(new MeshStandardMaterial({
                color: 0xffffff,
                roughness: 0.1,
                metalness: 0.96,
              }));
            } else if (child.name.includes('Wire') || child.name === sourceSpec.stableNodeNames.wire) {
              replaceMaterial(new MeshStandardMaterial({
                color: 0x1e242d,
                roughness: 0.35,
                metalness: 0.65,
              }));
            } else if (child.name.includes('Terminal') || child.name.includes('Knob')) {
              replaceMaterial(new MeshStandardMaterial({
                color: 0xd4af37,
                roughness: 0.28,
                metalness: 0.85,
              }));
            } else if (child.name.includes('Slider') || child.name === sourceSpec.stableNodeNames.slider) {
              replaceMaterial(new MeshStandardMaterial({
                color: 0x1e293b,
                roughness: 0.42,
                metalness: 0.25,
              }));
            }
          }
        });
        gltf.scene.name = 'Rheostat_GLB';
        scene.add(gltf.scene);
        runtime.model = gltf.scene;
        runtime.slider = gltf.scene.getObjectByName(sourceSpec.stableNodeNames.slider) ?? null;

        // Procedural geometry used to be appended here after load:
        //   * `Slider_ContactArm` / `Slider_ContactShoe` at hard-coded local
        //     y = -0.24 / -0.46, which matched neither the winding radius nor
        //     `helixPoint()`, and were never updated when `sliderP` moved — the
        //     contact shoe simply did not follow the coil;
        //   * `Procedural_Apparatus_Details`: collars and C/D knobs at hard-coded
        //     x = ±2.76 / ±3.14 that duplicated parts already present in the GLB.
        //
        // Both were deleted. They were not in `rheostat.glb` and not in
        // `rheostat.source.json`, so the frames did not show the validated asset:
        // glTF Validator passed on geometry that was never on screen, and editing
        // the Blender source could not change those parts. The parts they were
        // imitating already exist as real nodes — `Slider_Assembly` (with
        // `Slider_Carriage`, `Slider_Contact`, `Slider_Rod_Collar`) and
        // `Terminal_C/D`. Anything else the film needs belongs in Blender.
        for (const staleName of ['Slider_ContactArm', 'Slider_ContactShoe', 'Procedural_Apparatus_Details']) {
          const stale = gltf.scene.getObjectByName(staleName);
          if (stale) {
            stale.parent?.remove(stale);
            disposeObject(stale);
          }
        }

        setSlider(runtime, latestRef.current.sliderP);
        setActiveSegment(runtime, latestRef.current.sliderP, latestRef.current.activeSegment);
        setTracker(runtime, latestRef.current.sliderP, latestRef.current.activeSegment, latestRef.current.pathProgress, latestRef.current.trackerMode);
        setXray(runtime, latestRef.current.xray);
        host.dataset.pathProgress = latestRef.current.pathProgress.toFixed(3);
        host.dataset.trackerMode = latestRef.current.trackerMode;
        host.dataset.xray = String(latestRef.current.xray);
        host.dataset.modelLoaded = 'true';
        host.dataset.modelName = gltf.scene.name;
        host.dataset.meshCount = String(meshes);
        statusRef.current(`WebGL2 READY · GLB ${meshes} meshes`);
        renderNow();

        requestAnimationFrame(() => {
          if (cancelled) return;
          renderNow();
          const evidence = sampleDrawnEvidence(renderer);
          host.dataset.drawnSampleCount = String(evidence.drawnSamples);
          host.dataset.evidenceSampleTotal = String(evidence.sampleCount);
          host.dataset.evidenceCoverage = evidence.coverage.toFixed(3);
          host.dataset.renderEvidence = evidence.verdict;
        });
      },
      undefined,
      (error) => {
        host.dataset.modelLoaded = 'false';
        host.dataset.renderEvidence = 'blank';
        statusRef.current(`GLB ERROR: ${error instanceof Error ? error.message : String(error)}`);
      },
    );

    return () => {
      cancelled = true;
      window.removeEventListener('resize', resize);
      canvas.removeEventListener('webglcontextlost', onContextLost);
      canvas.removeEventListener('webglcontextrestored', onContextRestored);
      hostResizeObserver.disconnect();
      controls.removeEventListener('change', requestRender);
      controls.removeEventListener('start', onControlStart);
      controls.removeEventListener('end', onControlEnd);
      controls.dispose();
      if (runtime.raf) cancelAnimationFrame(runtime.raf);
      disposeObject(scene);
      renderer.dispose();
      renderer.forceContextLoss();
      canvas.remove();
      stateRef.current = null;
      host.dataset.disposed = 'true';
    };
    // Runs once per mount: scene props flow in through `latestRef`, status
    // flows out through `statusRef`. See the refs above.
  }, []);

  useEffect(() => {
    const runtime = stateRef.current;
    if (!runtime) return;
    setSlider(runtime, sliderP);
    setActiveSegment(runtime, sliderP, activeSegment);
    runtime.renderNow();
  }, [activeSegment, sliderP]);

  useEffect(() => {
    const runtime = stateRef.current;
    if (!runtime) return;
    setTracker(runtime, sliderP, activeSegment, pathProgress, trackerMode);
    runtime.renderNow();
    const host = hostRef.current;
    if (host) {
      host.dataset.pathProgress = pathProgress.toFixed(3);
      host.dataset.trackerMode = trackerMode;
    }
  }, [activeSegment, pathProgress, sliderP, trackerMode]);

  useEffect(() => {
    const runtime = stateRef.current;
    if (!runtime) return;
    setXray(runtime, xray);
    runtime.renderNow();
    const host = hostRef.current;
    if (host) host.dataset.xray = String(xray);
  }, [xray]);

  return (
    <div className="webgl-wrap">
      <div ref={hostRef} className="webgl-panel" data-testid="webgl-panel" />
    </div>
  );
}
