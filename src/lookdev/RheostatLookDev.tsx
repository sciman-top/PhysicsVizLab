import { useEffect, useRef, useState } from 'react';
import {
  ACESFilmicToneMapping,
  AgXToneMapping,
  CircleGeometry,
  Color,
  Curve,
  DirectionalLight,
  FogExp2,
  HemisphereLight,
  Mesh,
  MeshStandardMaterial,
  NeutralToneMapping,
  NoToneMapping,
  PCFSoftShadowMap,
  PerspectiveCamera,
  PMREMGenerator,
  Scene,
  ShadowMaterial,
  SRGBColorSpace,
  TubeGeometry,
  Vector2,
  Vector3,
  WebGLRenderer,
  type Object3D,
  type ToneMapping,
} from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import candidateModelUrl from '../../assets/models/candidates/rheostat-v3/rheostat-v3.glb?url';
import candidateSpec from '../../assets/models/candidates/rheostat-v3/rheostat-v3.source.json';
import legacyModelUrl from '../../assets/models/rheostat.glb?url';
import legacySpec from '../../assets/models/rheostat.source.json';
import { calculateRheostat, type RheostatConnection } from '../domain/rheostat';
import { COLORS } from '../design/tokens';
import { contactU, createActiveHelixMesh, disposeObject, helixPoint, type HelixConfig } from '../render/helix';

class LookDevHelixCurve extends Curve<Vector3> {
  private readonly cfg: HelixConfig;
  private readonly startU: number;
  private readonly endU: number;
  constructor(cfg: HelixConfig, startU: number, endU: number) {
    super();
    this.cfg = cfg;
    this.startU = startU;
    this.endU = endU;
  }
  override getPoint(t: number, target = new Vector3()): Vector3 {
    const u = this.startU + (this.endU - this.startU) * t;
    const p = helixPoint(u, this.cfg);
    return target.set(p.x, p.y, p.z);
  }
}

function v3FrontContactU(p: number, turns: number): number {
  const clamped = Math.max(0, Math.min(1, p));
  const k = Math.max(0, Math.min(turns - 1, Math.round(clamped * turns - 0.25)));
  return (k + 0.25) / turns;
}

function createV3ActiveHelix(cfg: HelixConfig, startU: number, endU: number, radius: number): Mesh {
  const curve = new LookDevHelixCurve(cfg, startU, endU);
  const segs = Math.max(24, Math.ceil((endU - startU) * cfg.samples * 0.55));
  const geo = new TubeGeometry(curve, segs, radius, 8, false);
  const mat = new MeshStandardMaterial({
    color: 0xff1e3c,
    emissive: 0xc8102e,
    emissiveIntensity: 1.15,
    roughness: 0.28,
    metalness: 0.22,
  });
  const mesh = new Mesh(geo, mat);
  mesh.name = 'ActiveWireSegment_V3';
  return mesh;
}

type LookDevParams = {
  model: 'v3' | 'legacy';
  mat: 'override' | 'glb';
  ao: boolean;
  ibl: boolean;
  ground: 'none' | 'plane' | 'shadow';
  tm: 'none' | 'aces' | 'neutral' | 'agx';
  exp: number;
  shot: 'oblique' | 'closeup';
  p: number;
  conn: RheostatConnection;
  pixelCap: number; // 0 = native, 720 or 1080 = capped height
  ondemand: boolean;
  gtao: boolean;
};

type PerfResult = {
  durationMs: number;
  frames: number;
  p50Ms: number;
  p95Ms: number;
  p99Ms: number;
  maxMs: number;
  avgFps: number;
  longFramesOver33ms: number;
  drawCalls: number;
  triangles: number;
  drawingBuffer: { width: number; height: number };
};

type LookDevApi = {
  ready: boolean;
  error: string | null;
  params: LookDevParams;
  setSliderP: (p: number) => void;
  getStats: () => {
    ready: boolean;
    error: string | null;
    triangles: number;
    drawCalls: number;
    geometries: number;
    textures: number;
    drawingBuffer: { width: number; height: number };
    contextLost: boolean;
    contextRestoredCount: number;
    sliderX: number | null;
    effectiveResistanceOhm: number;
  };
  simulateContextLoss: () => Promise<{ lost: boolean; restored: boolean }>;
  runDynamicPerfBench: (durationSec: number) => Promise<PerfResult>;
};

declare global {
  interface Window {
    __pvl_lookdev?: LookDevApi;
  }
}

function parseParams(): LookDevParams {
  const q = new URLSearchParams(window.location.search);
  const model = q.get('model') === 'legacy' ? 'legacy' : 'v3';
  const mat = q.get('mat') === 'override' ? 'override' : 'glb';
  const ao = q.get('ao') !== '0';
  const ibl = q.get('ibl') === '1';
  const rawGround = q.get('ground');
  const ground: LookDevParams['ground'] = rawGround === 'shadow'
    ? 'shadow'
    : rawGround === 'plane'
      ? 'plane'
      : 'none';
  const rawTm = q.get('tm');
  const tm: LookDevParams['tm'] = rawTm === 'none' || rawTm === 'neutral' || rawTm === 'agx' ? rawTm : 'aces';
  const expVal = Number(q.get('exp') ?? '1.0');
  const exp = Number.isFinite(expVal) && expVal > 0 ? expVal : 1.0;
  const shot = q.get('shot') === 'closeup' ? 'closeup' : 'oblique';
  const pVal = Number(q.get('p') ?? '0.5');
  const p = Number.isFinite(pVal) ? Math.max(0, Math.min(1, pVal)) : 0.5;
  const rawConn = q.get('conn') ?? 'A+C';
  const conn = (['A+C', 'A+D', 'B+C', 'B+D', 'A+B', 'C+D'] as const).includes(rawConn as RheostatConnection)
    ? (rawConn as RheostatConnection)
    : 'A+C';
  const pixelCap = Math.max(0, Number(q.get('pixelCap') ?? '0') || 0);
  const ondemand = q.get('ondemand') !== '0';
  const gtao = q.get('gtao') === '1';
  return { model, mat, ao, ibl, ground, tm, exp, shot, p, conn, pixelCap, ondemand, gtao };
}

function mapToneMapping(tm: LookDevParams['tm']): ToneMapping {
  if (tm === 'none') return NoToneMapping;
  if (tm === 'neutral') return NeutralToneMapping;
  if (tm === 'agx') return AgXToneMapping;
  return ACESFilmicToneMapping;
}

function percentile(sorted: number[], ratio: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil(sorted.length * ratio) - 1));
  return Number((sorted[idx] ?? 0).toFixed(3));
}

export function RheostatLookDev() {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const [params] = useState<LookDevParams>(() => parseParams());
  const [status, setStatus] = useState('Loading look-dev scene…');

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    let cancelled = false;

    const spec = params.model === 'legacy' ? legacySpec : candidateSpec;
    const modelUrl = params.model === 'legacy' ? legacyModelUrl : candidateModelUrl;
    const helixCfg: HelixConfig = {
      length: spec.length,
      radius: spec.wireRadius,
      turns: spec.turns,
      samples: 1500,
    };

    const width = host.clientWidth || 1920;
    const height = host.clientHeight || 1080;

    const bgNumber = Number.parseInt(COLORS.stageBg.slice(1), 16);
    const scene = new Scene();
    scene.background = new Color(bgNumber);
    scene.fog = new FogExp2(bgNumber, 0.018);

    const camera = new PerspectiveCamera(34, width / height, 0.1, 100);
    const renderer = new WebGLRenderer({ antialias: true, powerPreference: 'high-performance', preserveDrawingBuffer: true });
    renderer.outputColorSpace = SRGBColorSpace;
    renderer.toneMapping = mapToneMapping(params.tm);
    renderer.toneMappingExposure = params.exp;
    renderer.shadowMap.enabled = params.ground === 'shadow';
    renderer.shadowMap.type = PCFSoftShadowMap;

    const baseDpr = Math.min(window.devicePixelRatio || 1, 2);
    const effectiveRatio = params.pixelCap > 0
      ? Math.min(baseDpr, params.pixelCap / Math.max(1, height))
      : baseDpr;
    renderer.setPixelRatio(Math.max(0.5, effectiveRatio));
    renderer.setSize(width, height, false);

    const canvas = renderer.domElement;
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.style.display = 'block';
    host.replaceChildren(canvas);

    // Studio lighting rig (held constant across A1/A2/B1/B2/C arms)
    const hemi = new HemisphereLight(0xdcebff, 0x0b1628, params.ibl ? 0.55 : 0.95);
    const key = new DirectionalLight(0xfffaf0, params.ibl ? 1.85 : 2.35);
    key.position.set(5.5, 8.2, 6.4);
    key.castShadow = params.ground === 'shadow';
    key.shadow.mapSize.set(2048, 2048);
    key.shadow.camera.near = 1;
    key.shadow.camera.far = 24;
    key.shadow.camera.left = -6.5;
    key.shadow.camera.right = 6.5;
    key.shadow.camera.top = 5;
    key.shadow.camera.bottom = -5;
    key.shadow.bias = -0.0004;
    key.shadow.radius = 4;

    const fill = new DirectionalLight(0x9bc4f7, params.ibl ? 0.55 : 0.85);
    fill.position.set(-6.5, 3.8, -3.5);

    const rim = new DirectionalLight(0xdbeafe, params.ibl ? 0.65 : 0.9);
    rim.position.set(0.5, 4.5, -7.2);

    scene.add(hemi, key, fill, rim);

    // B1: Studio softbox IBL via Three.js native RoomEnvironment + PMREMGenerator
    let pmrem: PMREMGenerator | null = null;
    let envTarget: ReturnType<PMREMGenerator['fromScene']> | null = null;
    if (params.ibl) {
      pmrem = new PMREMGenerator(renderer);
      const room = new RoomEnvironment();
      envTarget = pmrem.fromScene(room, 0.04);
      scene.environment = envTarget.texture;
      scene.environmentIntensity = 0.36;
      room.dispose();
    }

    // B2: Ground receiving plane (identical plane for both 'plane' and 'shadow' arms; only contact shadow toggles)
    const groundY = 'footBottomY' in spec && typeof spec.footBottomY === 'number' ? spec.footBottomY : -1.96;
    if (params.ground === 'plane' || params.ground === 'shadow') {
      const floor = new Mesh(
        new CircleGeometry(14, 64),
        new MeshStandardMaterial({
          color: 0x0b172a,
          roughness: 0.78,
          metalness: 0.08,
        }),
      );
      floor.rotation.x = -Math.PI / 2;
      floor.position.y = groundY - 0.002;
      floor.receiveShadow = params.ground === 'shadow';
      scene.add(floor);

      if (params.ground === 'shadow') {
        const contactShadow = new Mesh(
          new CircleGeometry(13.8, 64),
          new ShadowMaterial({ opacity: 0.55 }),
        );
        contactShadow.rotation.x = -Math.PI / 2;
        contactShadow.position.y = groundY;
        contactShadow.receiveShadow = true;
        scene.add(contactShadow);
      }
    }

    // D4: Optional native Three.js GTAOPass (zero new dependency)
    let composer: EffectComposer | null = null;
    let gtaoPass: GTAOPass | null = null;
    if (params.gtao) {
      composer = new EffectComposer(renderer);
      composer.addPass(new RenderPass(scene, camera));
      gtaoPass = new GTAOPass(scene, camera, width, height);
      gtaoPass.output = GTAOPass.OUTPUT.Default;
      composer.addPass(gtaoPass);
      composer.addPass(new OutputPass());
    }

    const controls = new OrbitControls(camera, canvas);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;

    let sliderObj: Object3D | null = null;
    let activeMesh: Mesh | null = null;
    let modelRoot: Object3D | null = null;
    let currentP = params.p;
    let contextLost = false;
    let contextRestoredCount = 0;
    let rafId = 0;

    const positionCamera = (pVal: number) => {
      const contact = params.model === 'v3' ? v3FrontContactU(pVal, helixCfg.turns) : contactU(pVal, helixCfg.turns);
      const sx = (contact - 0.5) * helixCfg.length;
      if (params.shot === 'closeup') {
        camera.position.set(sx + 1.35, 1.15, 3.85);
        controls.target.set(sx, 0.72, 0.45);
      } else {
        camera.position.set(3.2, 2.35, 9.2);
        controls.target.set(0, 0.05, 0);
      }
      camera.updateProjectionMatrix();
      controls.update();
    };

    const renderFrame = () => {
      if (contextLost) return;
      if (composer) composer.render();
      else renderer.render(scene, camera);
    };

    const updateActiveAndSlider = (pVal: number) => {
      currentP = Math.max(0, Math.min(1, pVal));
      const rheo = calculateRheostat(params.conn, currentP, 20);
      const contact = params.model === 'v3' ? v3FrontContactU(currentP, helixCfg.turns) : contactU(currentP, helixCfg.turns);
      if (sliderObj) {
        sliderObj.position.x = (contact - 0.5) * helixCfg.length;
      }
      if (activeMesh) {
        activeMesh.parent?.remove(activeMesh);
        disposeObject(activeMesh);
        activeMesh = null;
      }
      let range: [number, number] | null = null;
      if (rheo.activeSegment === 'AP') range = [0, contact];
      else if (rheo.activeSegment === 'BP') range = [contact, 1];
      else if (rheo.activeSegment === 'AB') range = [0, 1];
      if (range && Math.abs(range[1] - range[0]) > 1e-6) {
        activeMesh = params.model === 'v3'
          ? createV3ActiveHelix(helixCfg, range[0], range[1], spec.wireThickness + 0.006)
          : createActiveHelixMesh(helixCfg, range[0], range[1]);
        scene.add(activeMesh);
      }
      if (params.shot === 'closeup') {
        positionCamera(currentP);
      }
      renderFrame();
    };

    const onContextLost = (e: Event) => {
      e.preventDefault();
      contextLost = true;
      setStatus('WebGL context lost');
    };
    const onContextRestored = () => {
      contextLost = false;
      contextRestoredCount += 1;
      setStatus(`WebGL context restored (#${contextRestoredCount})`);
      renderFrame();
    };
    canvas.addEventListener('webglcontextlost', onContextLost);
    canvas.addEventListener('webglcontextrestored', onContextRestored);

    const api: LookDevApi = {
      ready: false,
      error: null,
      params,
      setSliderP: (nextP: number) => updateActiveAndSlider(nextP),
      getStats: () => {
        const size = new Vector2();
        renderer.getDrawingBufferSize(size);
        const rheo = calculateRheostat(params.conn, currentP, 20);
        return {
          ready: api.ready,
          error: api.error,
          triangles: renderer.info.render.triangles,
          drawCalls: renderer.info.render.calls,
          geometries: renderer.info.memory.geometries,
          textures: renderer.info.memory.textures,
          drawingBuffer: { width: size.x, height: size.y },
          contextLost,
          contextRestoredCount,
          sliderX: sliderObj ? Number(sliderObj.position.x.toFixed(4)) : null,
          effectiveResistanceOhm: Number(rheo.effectiveResistanceOhm.toFixed(3)),
        };
      },
      simulateContextLoss: async () => {
        const ext = renderer.getContext().getExtension('WEBGL_lose_context');
        if (!ext) return { lost: false, restored: false };
        ext.loseContext();
        await new Promise((r) => setTimeout(r, 120));
        const wasLost = contextLost;
        ext.restoreContext();
        await new Promise((r) => setTimeout(r, 250));
        return { lost: wasLost, restored: !contextLost && contextRestoredCount > 0 };
      },
      runDynamicPerfBench: (durationSec: number) => new Promise((resolveBench) => {
        const targetMs = Math.max(500, durationSec * 1000);
        const times: number[] = [];
        const start = performance.now();
        let prev = start;
        const step = (now: number) => {
          const dt = now - prev;
          prev = now;
          if (times.length > 0 || now - start > 0) times.push(dt);
          const elapsed = now - start;
          const phase = (elapsed / 2500) * Math.PI * 2;
          const pNext = 0.5 + 0.42 * Math.sin(phase);
          updateActiveAndSlider(pNext);
          if (elapsed < targetMs) {
            requestAnimationFrame(step);
          } else {
            const sorted = [...times].sort((a, b) => a - b);
            const size = new Vector2();
            renderer.getDrawingBufferSize(size);
            const totalElapsed = performance.now() - start;
            resolveBench({
              durationMs: Number(totalElapsed.toFixed(1)),
              frames: times.length,
              p50Ms: percentile(sorted, 0.5),
              p95Ms: percentile(sorted, 0.95),
              p99Ms: percentile(sorted, 0.99),
              maxMs: Number((sorted[sorted.length - 1] ?? 0).toFixed(3)),
              avgFps: Number(((times.length * 1000) / Math.max(1, totalElapsed)).toFixed(2)),
              longFramesOver33ms: times.filter((t) => t > 33.3).length,
              drawCalls: renderer.info.render.calls,
              triangles: renderer.info.render.triangles,
              drawingBuffer: { width: size.x, height: size.y },
            });
          }
        };
        requestAnimationFrame(step);
      }),
    };
    window.__pvl_lookdev = api;

    const loader = new GLTFLoader();
    loader.load(
      modelUrl,
      (gltf) => {
        if (cancelled) {
          disposeObject(gltf.scene);
          return;
        }
        modelRoot = gltf.scene;
        gltf.scene.traverse((child) => {
          if (!(child instanceof Mesh)) return;
          child.castShadow = params.ground === 'shadow';
          child.receiveShadow = params.ground === 'shadow';

          if (params.mat === 'override') {
            // A1 arm: legacy runtime material override (destroys GLB PBR & textures)
            const replaceMat = (next: MeshStandardMaterial) => {
              const prevMat = child.material;
              child.material = next;
              if (Array.isArray(prevMat)) prevMat.forEach((m) => m.dispose());
              else prevMat?.dispose();
            };
            if (child.name.includes('Ceramic')) {
              replaceMat(new MeshStandardMaterial({ color: 0xf5f7fb, roughness: 0.15, metalness: 0.04 }));
            } else if (child.name.includes('Rod')) {
              replaceMat(new MeshStandardMaterial({ color: 0xffffff, roughness: 0.1, metalness: 0.96 }));
            } else if (child.name.includes('Wire')) {
              replaceMat(new MeshStandardMaterial({ color: 0x1e242d, roughness: 0.35, metalness: 0.65 }));
            } else if (child.name.includes('Terminal') || child.name.includes('Knob')) {
              replaceMat(new MeshStandardMaterial({ color: 0xd4af37, roughness: 0.28, metalness: 0.85 }));
            } else if (child.name.includes('Slider')) {
              replaceMat(new MeshStandardMaterial({ color: 0x1e293b, roughness: 0.42, metalness: 0.25 }));
            }
          } else if (!params.ao) {
            // Explicitly strip texture maps when ao=0 is requested
            const mats = Array.isArray(child.material) ? child.material : [child.material];
            for (const m of mats) {
              if (m instanceof MeshStandardMaterial) {
                m.map = null;
                m.roughnessMap = null;
                m.metalnessMap = null;
                m.aoMap = null;
                m.needsUpdate = true;
              }
            }
          }
        });

        sliderObj = gltf.scene.getObjectByName(spec.stableNodeNames.slider) ?? null;
        scene.add(gltf.scene);
        positionCamera(currentP);
        updateActiveAndSlider(currentP);

        api.ready = true;
        setStatus(`READY | model=${params.model} mat=${params.mat} ibl=${params.ibl ? 1 : 0} ground=${params.ground} tm=${params.tm} exp=${params.exp}`);

        if (!params.ondemand) {
          const loop = () => {
            if (cancelled) return;
            controls.update();
            renderFrame();
            rafId = requestAnimationFrame(loop);
          };
          rafId = requestAnimationFrame(loop);
        }
      },
      undefined,
      (err) => {
        api.error = err instanceof Error ? err.message : String(err);
        setStatus(`ERROR: ${api.error}`);
      },
    );

    return () => {
      cancelled = true;
      if (rafId) cancelAnimationFrame(rafId);
      canvas.removeEventListener('webglcontextlost', onContextLost);
      canvas.removeEventListener('webglcontextrestored', onContextRestored);
      controls.dispose();
      if (activeMesh) disposeObject(activeMesh);
      if (modelRoot) disposeObject(modelRoot);
      if (gtaoPass) gtaoPass.dispose();
      if (composer) composer.dispose();
      if (envTarget) envTarget.dispose();
      if (pmrem) pmrem.dispose();
      renderer.dispose();
      delete window.__pvl_lookdev;
    };
  }, [params]);

  return (
    <main
      style={{
        width: '100vw',
        height: '100vh',
        margin: 0,
        padding: 0,
        overflow: 'hidden',
        background: COLORS.stageBg,
        position: 'relative',
      }}
      data-testid="lookdev-root"
      data-status={status}
    >
      <div ref={hostRef} style={{ width: '100%', height: '100%' }} />
    </main>
  );
}
