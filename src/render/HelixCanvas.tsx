import { useEffect, useRef } from 'react';
import {
  ACESFilmicToneMapping,
  CapsuleGeometry,
  CircleGeometry,
  DirectionalLight,
  FogExp2,
  Group,
  HemisphereLight,
  Mesh,
  MeshStandardMaterial,
  PerspectiveCamera,
  Scene,
  SphereGeometry,
  SRGBColorSpace,
  WebGLRenderer,
  type Object3D,
} from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import modelUrl from '../../assets/models/rheostat.glb?url';
import { contactU, createActiveHelixMesh, disposeObject, helixPoint, type HelixConfig } from './helix';
import { evaluatePixelEvidence, type RenderEvidence } from './renderEvidence';

type Props = {
  sliderP: number;
  activeSegment: 'AP' | 'BP' | 'AB' | 'NONE';
  pathProgress: number;
  trackerMode: 'point' | 'person';
  xray: boolean;
  onStatus: (status: string) => void;
};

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
};

const config: HelixConfig = { length: 6, radius: 1.255, turns: 26, samples: 1500 };
const MODEL_LENGTH = 6;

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

function createTracker(mode: Props['trackerMode']): Object3D {
  if (mode === 'point') {
    const marker = new Mesh(
      new SphereGeometry(0.11, 20, 16),
      new MeshStandardMaterial({ color: 0xffd06b, emissive: 0xff9d2f, emissiveIntensity: 2.1, roughness: 0.22 }),
    );
    marker.name = 'PathTracker_Point';
    return marker;
  }

  const person = new Group();
  person.name = 'PathTracker_Person';
  const body = new Mesh(
    new CapsuleGeometry(0.09, 0.2, 5, 10),
    new MeshStandardMaterial({ color: 0x65bfff, emissive: 0x143f6d, emissiveIntensity: 0.6, roughness: 0.5 }),
  );
  body.position.y = 0.16;
  const head = new Mesh(
    new SphereGeometry(0.1, 16, 12),
    new MeshStandardMaterial({ color: 0xffcb72, roughness: 0.55 }),
  );
  head.position.y = 0.36;
  person.add(body, head);
  return person;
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
  runtime.tracker.position.copy(helixPoint(u, config));
  if (mode === 'person') runtime.tracker.position.y += 0.06;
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

  useEffect(() => {
    latestRef.current = { sliderP, activeSegment, pathProgress, trackerMode, xray };
  }, [activeSegment, pathProgress, sliderP, trackerMode, xray]);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    let cancelled = false;

    const canvas = document.createElement('canvas');
    canvas.setAttribute('aria-label', '可旋转的滑动变阻器三维模型');
    const context = canvas.getContext('webgl2', {
      antialias: true,
      alpha: false,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: true,
    });
    if (!context) {
      onStatus('WebGL2 ERROR: context unavailable');
      host.dataset.rendererBackend = 'error';
      return;
    }

    let renderer: WebGLRenderer;
    try {
      renderer = new WebGLRenderer({ canvas, context, antialias: true, preserveDrawingBuffer: true });
    } catch (error) {
      onStatus(`WebGL2 ERROR: ${error instanceof Error ? error.message : String(error)}`);
      host.dataset.rendererBackend = 'error';
      return;
    }

    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setClearColor(0x07111f, 1);
    renderer.outputColorSpace = SRGBColorSpace;
    renderer.toneMapping = ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.shadowMap.enabled = true;
    host.appendChild(canvas);

    const scene = new Scene();
    scene.fog = new FogExp2(0x07111f, 0.028);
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

    scene.add(new HemisphereLight(0xbcd9ff, 0x11151d, 2.1));
    const key = new DirectionalLight(0xffe6d5, 3.4);
    key.position.set(5, 8, 7);
    key.castShadow = true;
    scene.add(key);
    const rim = new DirectionalLight(0x6bc9ff, 2.0);
    rim.position.set(-7, 3, -5);
    scene.add(rim);
    const floor = new Mesh(
      new CircleGeometry(13, 64),
      new MeshStandardMaterial({ color: 0x0a1422, roughness: 0.95, metalness: 0 }),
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
    };
    stateRef.current = runtime;
    setActiveSegment(runtime, latestRef.current.sliderP, latestRef.current.activeSegment);

    const resize = () => {
      const width = host.clientWidth || 720;
      const height = host.clientHeight || 420;
      renderer.setSize(width, height, false);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
    };
    const onContextLost = (event: Event) => {
      event.preventDefault();
      host.dataset.contextLost = 'true';
      onStatus('WebGL2 ERROR: context lost');
    };
    const onContextRestored = () => {
      host.dataset.contextLost = 'false';
      onStatus('WebGL2 READY · context restored');
    };

    const animate = () => {
      if (!stateRef.current) return;
      runtime.controls.update();
      renderer.render(scene, camera);
      runtime.raf = requestAnimationFrame(animate);
    };

    resize();
    window.addEventListener('resize', resize);
    canvas.addEventListener('webglcontextlost', onContextLost);
    canvas.addEventListener('webglcontextrestored', onContextRestored);
    animate();
    host.dataset.rendererBackend = 'webgl2';
    host.dataset.contextLost = 'false';
    onStatus('WebGL2 READY · GLB loading');

    const loader = new GLTFLoader();
    loader.load(
      modelUrl,
      (gltf) => {
        if (cancelled) {
          disposeObject(gltf.scene);
          return;
        }
        let meshes = 0;
        gltf.scene.traverse((child) => {
          if (child instanceof Mesh) {
            meshes += 1;
            child.castShadow = true;
            child.receiveShadow = true;
          }
        });
        gltf.scene.name = 'Rheostat_GLB';
        scene.add(gltf.scene);
        runtime.model = gltf.scene;
        runtime.slider = gltf.scene.getObjectByName('Slider_Assembly') ?? null;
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
        onStatus(`WebGL2 READY · GLB ${meshes} meshes`);

        requestAnimationFrame(() => {
          if (cancelled) return;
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
        onStatus(`GLB ERROR: ${error instanceof Error ? error.message : String(error)}`);
      },
    );

    return () => {
      cancelled = true;
      window.removeEventListener('resize', resize);
      canvas.removeEventListener('webglcontextlost', onContextLost);
      canvas.removeEventListener('webglcontextrestored', onContextRestored);
      controls.dispose();
      if (runtime.raf) cancelAnimationFrame(runtime.raf);
      disposeObject(scene);
      renderer.dispose();
      renderer.forceContextLoss();
      canvas.remove();
      stateRef.current = null;
      host.dataset.disposed = 'true';
    };
  }, [onStatus]);

  useEffect(() => {
    const runtime = stateRef.current;
    if (!runtime) return;
    setSlider(runtime, sliderP);
    setActiveSegment(runtime, sliderP, activeSegment);
  }, [activeSegment, sliderP]);

  useEffect(() => {
    const runtime = stateRef.current;
    if (!runtime) return;
    setTracker(runtime, sliderP, activeSegment, pathProgress, trackerMode);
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
    const host = hostRef.current;
    if (host) host.dataset.xray = String(xray);
  }, [xray]);

  const resetCamera = () => {
    const runtime = stateRef.current;
    if (!runtime) return;
    runtime.camera.position.set(8.2, 5.4, 10.8);
    runtime.controls.target.set(0, 0.15, 0);
    runtime.controls.update();
  };

  return (
    <div className="webgl-wrap">
      <div ref={hostRef} className="webgl-panel" data-testid="webgl-panel" />
      <button type="button" className="camera-reset" onClick={resetCamera}>复位视角</button>
    </div>
  );
}
