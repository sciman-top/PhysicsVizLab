/**
 * First-Principles 3D Thin-Lens Optical Refraction Pass (`ThinLensRefractionPass`).
 *
 * Replaces fragile stencil-portal hacks with exact geometrical-optics conjugate camera rendering:
 *   - Uses `solveThinLensViewCamera()` (single source of truth in `src/domain/optics/thinLensCamera.ts`).
 *   - Renders real physical apparatus on the far side of the lens into offscreen render targets
 *     using exact off-axis frustums locked 1:1 to the lens clear aperture disk:
 *       * `inside-focal` (D < f): single upright conjugate perspective pass.
 *       * `beyond-focal` (D > f):
 *           - Near zone (between conjugate plane x* and lens): upright pass with Z-flipped projection
 *             so objects closer to the lens strictly occlude objects closer to x*.
 *           - Far zone (beyond x*): 180° inverted pass with standard depth ordering.
 *   - Composites near-over-far inside the physical lens aperture with:
 *       * Secondary-imaging bokeh defocus driven by `humanEyeEngine` (王耀强 paper).
 *       * Subtle optical crown-glass Fresnel sheen, rim tint, and specular reflection.
 *       * Normal depth-writing into the main scene so unrefracted far-side geometry NEVER leaks through.
 */

import {
  CircleGeometry,
  Color,
  DoubleSide,
  GLSL3,
  HalfFloatType,
  LinearFilter,
  Mesh,
  Object3D,
  PerspectiveCamera,
  Plane,
  RGBAFormat,
  Scene,
  ShaderMaterial,
  UnsignedByteType,
  Vector3,
  Vector4,
  WebGLRenderTarget,
  type Texture,
  type WebGLRenderer,
} from 'three';
import {
  solveThinLensViewCamera,
  type FrustumPlaneBounds,
  type ThinLensViewCameraSolution,
} from '../../domain/optics/thinLensCamera';
import { DEFAULT_LENS_RADIUS_CM } from '../../domain/optics/presets';
import type { QualityTier } from '../qualityGovernor';

const TIER_RT_SIZE: Record<QualityTier, number> = {
  safe: 256,
  balanced: 384,
  high: 512,
};

const CLIP_EPS_CM = 0.08;
const FOCAL_CLAMP_EPS_CM = 0.28;

/**
 * Dedicated Three.js layer for luminous optical emitters & active aperture occluders.
 * Because real laboratory observation through a convex lens has extreme luminance contrast
 * (flame / F-LED / point source vs dark housings, stands, rail & bench), ONLY objects
 * opted into `LAYER_OPTICAL_REFRACT` are captured by the conjugate refraction cameras.
 */
export const LAYER_OPTICAL_REFRACT = 2;

/** Recursively opts an emitter / occluder subtree into `LAYER_OPTICAL_REFRACT` while keeping layer 0 intact. */
export function markOpticalRefractable(root: Object3D): void {
  root.traverse((obj) => {
    obj.layers.enable(LAYER_OPTICAL_REFRACT);
  });
}

/**
 * Exact 3D ray-disk test: returns true ONLY when the 3D line of sight from `camera.position`
 * through `worldPoint` actually intersects the circular lens aperture (radius `lensRadiusCm`)
 * on the lens plane `x = lensXCm` in front of the camera.
 */
export function isWorldPointOverlappingLensAperture(
  camera: PerspectiveCamera,
  worldPoint: Vector3,
  lensXCm: number,
  lensOffsetYCm: number,
  lensRadiusCm: number,
): boolean {
  return computeAerialImageLensFade(camera, worldPoint, lensXCm, lensOffsetYCm, lensRadiusCm) < 0.05;
}

/**
 * Computes a smooth [0, 1] visibility factor for a foreground schematic aerial image as its
 * 3D sightline from `camera.position` crosses the lens rim:
 *   - `1.0` outside `1.18 * R` (full schematic aerial image visible)
 *   - smoothstep fade between `0.78 * R` and `1.18 * R` (zero abrupt pop-out at the lens rim)
 *   - `0.0` inside `0.78 * R` (refracted optical image inside the lens takes over cleanly)
 */
export function computeAerialImageLensFade(
  camera: PerspectiveCamera,
  worldPoint: Vector3,
  lensXCm: number,
  lensOffsetYCm: number,
  lensRadiusCm: number,
): number {
  const cx = camera.position.x;
  const cy = camera.position.y;
  const cz = camera.position.z;
  const dx = worldPoint.x - cx;
  if (Math.abs(dx) < 1e-4) return 1;
  const t = (lensXCm - cx) / dx;
  if (t <= 0) return 1;
  const hitY = cy + t * (worldPoint.y - cy);
  const hitZ = cz + t * (worldPoint.z - cz);
  const hitR = Math.hypot(hitY - lensOffsetYCm, hitZ);
  const inner = lensRadiusCm * 0.78;
  const outer = lensRadiusCm * 1.18;
  if (hitR <= inner) return 0;
  if (hitR >= outer) return 1;
  const u = (hitR - inner) / Math.max(1e-4, outer - inner);
  return u * u * (3 - 2 * u);
}

export interface ThinLensRefractionRenderParams {
  readonly renderer: WebGLRenderer;
  readonly scene: Scene;
  readonly camera: PerspectiveCamera;
  readonly lensXCm: number;
  readonly lensOffsetYCm: number;
  readonly focalLengthCm: number;
  readonly lensRadiusCm?: number;
  readonly xSign?: 1 | -1;
  readonly objectDistanceCm?: number | null;
  readonly collimatedParallel?: boolean;
  /** Physical glass mesh of the lens (hidden while rendering refraction and replaced by the refracting aperture). */
  readonly glassMesh: Mesh;
  /** Teaching overlays / non-physical elements to hide during refraction capture (rays, spatial images, screen, etc.). */
  readonly excludeObjects?: readonly (Object3D | null | undefined)[];
  /** Optional studio backdrop texture for empty sky inside the lens aperture. */
  readonly backdropTexture?: Texture;
}

export interface ThinLensRefractionPass {
  /** The refracting aperture disk mesh; add to the main scene once so Three.js opaque/transparent depth sorting works natively. */
  readonly apertureMesh: Mesh;
  /** Updates offscreen refraction textures, synchronizes `apertureMesh` vs `glassMesh` visibility, and returns the optical solution. */
  readonly update: (params: ThinLensRefractionRenderParams) => ThinLensViewCameraSolution;
  readonly setQualityTier: (tier: QualityTier) => void;
  readonly handleContextRestored: (tier: QualityTier) => void;
  readonly dispose: () => void;
}

function configureOffAxisPerspective(
  cam: PerspectiveCamera,
  pos: readonly [number, number, number],
  forward: Vector3,
  up: Vector3,
  bounds: FrustumPlaneBounds,
  nearDist: number,
  farDist: number,
  flipDepthZ: boolean,
): void {
  const safeNear = Math.max(0.05, nearDist);
  const safeFar = Math.max(safeNear + 1.0, farDist);
  const scale = safeNear / Math.max(0.05, bounds.refDist);

  cam.position.set(pos[0], pos[1], pos[2]);
  cam.up.copy(up);
  cam.lookAt(pos[0] + forward.x, pos[1] + forward.y, pos[2] + forward.z);
  cam.updateMatrixWorld(true);

  cam.near = safeNear;
  cam.far = safeFar;
  cam.projectionMatrix.makePerspective(
    bounds.left * scale,
    bounds.right * scale,
    bounds.top * scale,
    bounds.bottom * scale,
    safeNear,
    safeFar,
  );

  if (flipDepthZ) {
    // Negating row 2 flips z_ndc -> -z_ndc while preserving [-1, +1] range, frustum plane set,
    // and triangle winding, so standard LEQUAL depth testing lets objects closer to the lens win.
    const e = cam.projectionMatrix.elements;
    e[2] = -e[2]!;
    e[6] = -e[6]!;
    e[10] = -e[10]!;
    e[14] = -e[14]!;
  }
  cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();
}

export function createThinLensRefractionPass(
  initialTier: QualityTier = 'balanced',
  fallbackBackdropTexture?: Texture,
): ThinLensRefractionPass {
  let currentSize = TIER_RT_SIZE[initialTier];
  let nearRt: WebGLRenderTarget | null = null;
  let farRt: WebGLRenderTarget | null = null;

  const ensureTargets = (renderer: WebGLRenderer): { near: WebGLRenderTarget; far: WebGLRenderTarget } => {
    const useHalfFloat =
      renderer.capabilities.isWebGL2 &&
      Boolean(
        renderer.extensions.get('EXT_color_buffer_float') ||
          renderer.extensions.get('EXT_color_buffer_half_float'),
      );
    const targetType = useHalfFloat ? HalfFloatType : UnsignedByteType;
    if (!nearRt || nearRt.width !== currentSize) {
      nearRt?.dispose();
      farRt?.dispose();
      const opts = {
        minFilter: LinearFilter,
        magFilter: LinearFilter,
        format: RGBAFormat,
        type: targetType,
        depthBuffer: true,
        stencilBuffer: false,
      };
      nearRt = new WebGLRenderTarget(currentSize, currentSize, opts);
      farRt = new WebGLRenderTarget(currentSize, currentSize, opts);
      lensMat.uniforms.uNearTex!.value = nearRt.texture;
      lensMat.uniforms.uFarTex!.value = farRt.texture;
    }
    return { near: nearRt, far: farRt! };
  };

  const nearCam = new PerspectiveCamera(50, 1, 0.1, 300);
  const farCam = new PerspectiveCamera(50, 1, 0.1, 300);
  nearCam.layers.set(LAYER_OPTICAL_REFRACT);
  farCam.layers.set(LAYER_OPTICAL_REFRACT);
  const tmpForward = new Vector3();
  const tmpUp = new Vector3();
  const tmpClearColor = new Color();
  const tmpViewport = new Vector4();
  const tmpScissor = new Vector4();
  const clipFarSidePlane = new Plane();
  const clipNearZoneCrossPlane = new Plane();
  const clipFarZoneCrossPlane = new Plane();
  // Always-pass dummy plane so renderer.clippingPlanes keeps a constant length of 2 across all
  // refraction sub-passes, avoiding redundant NUM_CLIPPING_PLANES=1 vs 2 GLSL shader compilations.
  const clipAlwaysPassPlane = new Plane(new Vector3(1, 0, 0), 1e6);
  const twoClipPlanes: [Plane, Plane] = [clipFarSidePlane, clipAlwaysPassPlane];
  const tmpPlaneNormal = new Vector3();
  const hiddenEntries: { obj: Object3D; prevVis: boolean }[] = [];

  // Refracting lens aperture disk mesh rendered in its own mini-scene
  const apertureGeo = new CircleGeometry(1.0, 64);
  const lensMat = new ShaderMaterial({
    glslVersion: GLSL3,
    side: DoubleSide,
    transparent: false,
    depthTest: true,
    depthWrite: true,
    toneMapped: false,
    uniforms: {
      uNearTex: { value: null },
      uFarTex: { value: null },
      uBackdropTex: { value: fallbackBackdropTexture ?? null },
      uHasBackdrop: { value: fallbackBackdropTexture ? 1.0 : 0.0 },
      uHasFarZone: { value: 0.0 },
      uObserverSide: { value: 1.0 },
      uIsBeyondFocal: { value: 1.0 },
      uBlurRadius: { value: 0.0 },
      uViewport: { value: new Vector4(0, 0, 1280, 720) },
      uGlassRimStrength: { value: 0.42 },
    },
    vertexShader: /* glsl */ `
      out vec2 vDisk;
      out vec3 vNormalView;
      out vec3 vViewPos;
      void main() {
        // CircleGeometry lies in XY with radius 1.0; rotated +90 deg around Y maps +X_local -> -Z_world, +Y_local -> +Y_world
        vDisk = position.xy;
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vViewPos = -mvPos.xyz;
        vNormalView = normalize(normalMatrix * normal);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;

      uniform sampler2D uNearTex;
      uniform sampler2D uFarTex;
      uniform sampler2D uBackdropTex;
      uniform float uHasBackdrop;
      uniform float uHasFarZone;
      uniform float uObserverSide;
      uniform float uIsBeyondFocal;
      uniform float uBlurRadius;
      uniform vec4 uViewport;
      uniform float uGlassRimStrength;

      in vec2 vDisk;
      in vec3 vNormalView;
      in vec3 vViewPos;
      out vec4 fragColor;

      // 12-tap Vogel disk offsets for smooth circular bokeh defocus (Wang Yaoqiang secondary imaging)
      const vec2 BOKEH_TAPS[12] = vec2[12](
        vec2( 0.2887,  0.0000),
        vec2(-0.3688,  0.3408),
        vec2( 0.0564, -0.6429),
        vec2( 0.4535,  0.6122),
        vec2(-0.8407, -0.1753),
        vec2( 0.7852, -0.5204),
        vec2(-0.2738,  0.9618),
        vec2(-0.4910, -0.8711),
        vec2( 0.9999,  0.0155),
        vec2(-0.8920,  0.4521),
        vec2( 0.3646, -0.9312),
        vec2( 0.3714,  0.9285)
      );

      vec4 sampleRefracted(vec2 uvNear, vec2 uvFar) {
        vec4 nearCol = texture(uNearTex, clamp(uvNear, vec2(0.002), vec2(0.998)));
        if (uHasFarZone < 0.5) {
          return nearCol;
        }
        vec4 farCol = texture(uFarTex, clamp(uvFar, vec2(0.002), vec2(0.998)));
        float outA = nearCol.a + farCol.a * (1.0 - nearCol.a);
        vec3 outRgb = nearCol.rgb + farCol.rgb * (1.0 - nearCol.a);
        return vec4(outRgb, outA);
      }

      void main() {
        float r = length(vDisk);
        if (r > 1.0) discard;

        // World-space local coordinates on the lens disk (normalized by R):
        // With mesh.rotation.y = +PI/2: local +X -> world -Z, local +Y -> world +Y
        float zNorm = -vDisk.x;
        float yNorm = vDisk.y;

        // Exact UV mapping matching solveThinLensViewCamera():
        //   inside-focal: u = (-s * zNorm) * 0.5 + 0.5, v = yNorm * 0.5 + 0.5
        //   beyond-focal near: uNear = (s * zNorm) * 0.5 + 0.5, v = yNorm * 0.5 + 0.5
        //   beyond-focal far:  uFar  = (-s * zNorm) * 0.5 + 0.5, v = yNorm * 0.5 + 0.5
        float uNear = (uIsBeyondFocal > 0.5 ? (uObserverSide * zNorm) : (-uObserverSide * zNorm)) * 0.5 + 0.5;
        float uFar  = (-uObserverSide * zNorm) * 0.5 + 0.5;
        float vCoord = yNorm * 0.5 + 0.5;

        vec2 uvNear = vec2(uNear, vCoord);
        vec2 uvFar  = vec2(uFar, vCoord);

        vec4 refracted;
        if (uBlurRadius > 0.0008) {
          vec4 acc = sampleRefracted(uvNear, uvFar);
          for (int i = 0; i < 12; i++) {
            vec2 off = BOKEH_TAPS[i] * uBlurRadius;
            acc += sampleRefracted(uvNear + off, uvFar + vec2(-off.x, off.y));
          }
          refracted = acc / 13.0;
        } else {
          refracted = sampleRefracted(uvNear, uvFar);
        }

        // Hue-preserving soft HDR compression: prevents AgX from desaturating bright crimson F-LEDs into pink/salmon
        vec3 refractedRgb = refracted.rgb;
        float maxCh = max(max(refractedRgb.r, refractedRgb.g), refractedRgb.b);
        if (maxCh > 1.0) {
          refractedRgb *= (1.0 + 0.12 * log(maxCh)) / maxCh;
        }

        // Studio backdrop behind empty refracted rays
        vec3 bgCol = vec3(0.022, 0.032, 0.052);
        if (uHasBackdrop > 0.5) {
          vec2 screenUv = (gl_FragCoord.xy - uViewport.xy) / max(uViewport.zw, vec2(1.0));
          bgCol = texture(uBackdropTex, clamp(screenUv, vec2(0.0), vec2(1.0))).rgb;
        }

        // Composite premultiplied refracted luminous emitters over studio backdrop
        float alpha = clamp(refracted.a, 0.0, 1.0);
        vec3 col = refractedRgb + bgCol * (1.0 - alpha);

        // Subtle crown-glass Fresnel rim sheen only near the perimeter so the central image stays vivid & crystal-clear
        vec3 N = normalize(vNormalView);
        if (!gl_FrontFacing) N = -N;
        vec3 V = normalize(vViewPos);
        float fresnel = pow(max(1.0 - max(dot(N, V), 0.0), 1e-5), 3.2);
        float rim = smoothstep(0.76, 1.0, r);
        float sheenBand = (1.0 - smoothstep(0.0, 0.34, abs((vDisk.x * 0.72 + vDisk.y * 0.69) - 0.38))) * 0.028;
        vec3 glassTint = vec3(0.74, 0.88, 1.0);

        col += glassTint * ((rim * 0.12 + fresnel * 0.10 + sheenBand) * uGlassRimStrength * (1.0 - alpha * 0.65));

        fragColor = linearToOutputTexel(vec4(col, 1.0));
      }
    `,
  });

  const apertureMesh = new Mesh(apertureGeo, lensMat);
  apertureMesh.name = 'ThinLens_RefractionAperture';
  apertureMesh.rotation.y = Math.PI / 2;
  apertureMesh.visible = false;
  apertureMesh.frustumCulled = false;

  let lastActive = false;

  const update: ThinLensRefractionPass['update'] = (params) => {
    const {
      renderer,
      scene,
      camera,
      lensXCm,
      lensOffsetYCm,
      focalLengthCm,
      lensRadiusCm = DEFAULT_LENS_RADIUS_CM,
      xSign = 1,
      objectDistanceCm = null,
      collimatedParallel = false,
      glassMesh,
      excludeObjects = [],
      backdropTexture,
    } = params;

    // Smoothly clamp camera distance away from exact D == f singularity so perspective projection stays finite & continuous
    const rawDx = camera.position.x - lensXCm;
    const rawD = Math.abs(rawDx);
    let safeCamX = camera.position.x;
    if (Math.abs(rawD - focalLengthCm) < FOCAL_CLAMP_EPS_CM) {
      const side = rawDx >= 0 ? 1 : -1;
      const nudgedD = rawD >= focalLengthCm ? focalLengthCm + FOCAL_CLAMP_EPS_CM : Math.max(0.4, focalLengthCm - FOCAL_CLAMP_EPS_CM);
      safeCamX = lensXCm + side * nudgedD;
    }

    const sol = solveThinLensViewCamera({
      cameraPos: [safeCamX, camera.position.y, camera.position.z],
      lensXCm,
      lensOffsetYCm,
      focalLengthCm,
      lensRadiusCm,
      xSign,
      objectDistanceCm,
      collimatedParallel,
    });

    lastActive = sol.active && (sol.mode === 'inside-focal' || sol.mode === 'beyond-focal') && sol.conjugatePos !== null;
    if (!lastActive) {
      apertureMesh.visible = false;
      return sol;
    }

    const { near, far } = ensureTargets(renderer);
    const s = sol.observerWorldSide;
    const conj = sol.conjugatePos!;

    // Save renderer & scene state
    const prevTarget = renderer.getRenderTarget();
    const prevBg = scene.background;
    const prevAutoClear = renderer.autoClear;
    const prevClippingPlanes = renderer.clippingPlanes;
    const prevLocalClipping = renderer.localClippingEnabled;
    const prevScissorTest = renderer.getScissorTest();
    renderer.getViewport(tmpViewport);
    renderer.getScissor(tmpScissor);
    renderer.getClearColor(tmpClearColor);
    const prevClearAlpha = renderer.getClearAlpha();

    // Hide lens glass, refraction aperture itself, and non-physical teaching overlays during capture
    hiddenEntries.length = 0;
    const hideOnce = (obj: Object3D | null | undefined) => {
      if (!obj) return;
      hiddenEntries.push({ obj, prevVis: obj.visible });
      obj.visible = false;
    };
    hideOnce(glassMesh);
    hideOnce(apertureMesh);
    for (const obj of excludeObjects) hideOnce(obj);

    try {
      scene.background = null;
      renderer.autoClear = true;
      renderer.setScissorTest(false);
      renderer.setClearColor(0x000000, 0);
      renderer.localClippingEnabled = true;

      // Plane keeping only geometry strictly on the far side of the lens: s * x <= s * lensX - CLIP_EPS
      clipFarSidePlane.set(tmpPlaneNormal.set(-s, 0, 0), s * lensXCm - CLIP_EPS_CM);

      if (sol.mode === 'inside-focal' && sol.nearFrustum) {
        tmpForward.set(-s, 0, 0);
        tmpUp.set(0, 1, 0);
        configureOffAxisPerspective(
          nearCam,
          conj,
          tmpForward,
          tmpUp,
          sol.nearFrustum,
          Math.max(0.1, sol.nearFrustum.refDist - 0.1),
          sol.nearFrustum.refDist + 240,
          false,
        );
        twoClipPlanes[0] = clipFarSidePlane;
        twoClipPlanes[1] = clipAlwaysPassPlane;
        renderer.clippingPlanes = twoClipPlanes;
        renderer.setRenderTarget(near);
        renderer.setViewport(0, 0, near.width, near.height);
        renderer.clear(true, true, false);
        renderer.render(scene, nearCam);
      } else if (sol.mode === 'beyond-focal' && sol.nearFrustum && sol.farFrustum && sol.crossoverWorldX !== null) {
        const xCross = sol.crossoverWorldX;

        // Pass A: Near zone (between xCross and lens) — upright, reverse-Z depth so closer to lens wins.
        // Zero gap at xCross (separate render targets cannot Z-fight) eliminates any blind-plane slice hole.
        clipNearZoneCrossPlane.set(tmpPlaneNormal.set(s, 0, 0), -s * xCross);
        tmpForward.set(s, 0, 0);
        tmpUp.set(0, 1, 0);
        configureOffAxisPerspective(
          nearCam,
          conj,
          tmpForward,
          tmpUp,
          sol.nearFrustum,
          0.08,
          sol.nearFrustum.refDist + 1.0,
          true,
        );
        twoClipPlanes[0] = clipFarSidePlane;
        twoClipPlanes[1] = clipNearZoneCrossPlane;
        renderer.clippingPlanes = twoClipPlanes;
        renderer.setRenderTarget(near);
        renderer.setViewport(0, 0, near.width, near.height);
        renderer.clear(true, true, false);
        renderer.render(scene, nearCam);

        // Pass B: Far zone (beyond xCross) — 180° inverted, normal depth ordering
        clipFarZoneCrossPlane.set(tmpPlaneNormal.set(-s, 0, 0), s * xCross);
        tmpForward.set(-s, 0, 0);
        tmpUp.set(0, -1, 0);
        configureOffAxisPerspective(
          farCam,
          conj,
          tmpForward,
          tmpUp,
          sol.farFrustum,
          0.08,
          240,
          false,
        );
        twoClipPlanes[0] = clipFarZoneCrossPlane;
        twoClipPlanes[1] = clipAlwaysPassPlane;
        renderer.clippingPlanes = twoClipPlanes;
        renderer.setRenderTarget(far);
        renderer.setViewport(0, 0, far.width, far.height);
        renderer.clear(true, true, false);
        renderer.render(scene, farCam);
      }
    } finally {
      for (let i = hiddenEntries.length - 1; i >= 0; i--) {
        const entry = hiddenEntries[i]!;
        entry.obj.visible = entry.prevVis;
      }
      hiddenEntries.length = 0;
      scene.background = prevBg;
      renderer.clippingPlanes = prevClippingPlanes;
      renderer.localClippingEnabled = prevLocalClipping;
      renderer.setRenderTarget(prevTarget);
      renderer.setViewport(tmpViewport);
      renderer.setScissor(tmpScissor);
      renderer.setScissorTest(prevScissorTest);
      renderer.setClearColor(tmpClearColor, prevClearAlpha);
      renderer.autoClear = prevAutoClear;
    }

    // Update lens aperture mesh & shader uniforms for main pass.
    // Keep the outer 3D biconvex `glassMesh` visible so the lens retains its true curved 3D thickness
    // silhouette from every oblique angle while `apertureMesh` renders the refracted optical core inside.
    apertureMesh.position.set(lensXCm, lensOffsetYCm, 0);
    apertureMesh.scale.setScalar(lensRadiusCm * 0.985);
    apertureMesh.visible = true;

    const activeBackdrop = backdropTexture ?? fallbackBackdropTexture ?? null;
    const dpr = renderer.getPixelRatio();
    lensMat.uniforms.uBackdropTex!.value = activeBackdrop;
    lensMat.uniforms.uHasBackdrop!.value = activeBackdrop ? 1.0 : 0.0;
    lensMat.uniforms.uHasFarZone!.value = sol.mode === 'beyond-focal' ? 1.0 : 0.0;
    lensMat.uniforms.uObserverSide!.value = s;
    lensMat.uniforms.uIsBeyondFocal!.value = sol.mode === 'beyond-focal' ? 1.0 : 0.0;
    lensMat.uniforms.uBlurRadius!.value = sol.defocusBlurUv;
    lensMat.uniforms.uViewport!.value.set(
      tmpViewport.x * dpr,
      tmpViewport.y * dpr,
      tmpViewport.z * dpr,
      tmpViewport.w * dpr,
    );

    return sol;
  };

  const setQualityTier: ThinLensRefractionPass['setQualityTier'] = (tier) => {
    const nextSize = TIER_RT_SIZE[tier];
    if (nextSize === currentSize) return;
    currentSize = nextSize;
    if (nearRt && nearRt.width !== currentSize) {
      nearRt.dispose();
      nearRt = null;
      lensMat.uniforms.uNearTex!.value = null;
    }
    if (farRt && farRt.width !== currentSize) {
      farRt.dispose();
      farRt = null;
      lensMat.uniforms.uFarTex!.value = null;
    }
  };

  const handleContextRestored: ThinLensRefractionPass['handleContextRestored'] = (tier) => {
    currentSize = TIER_RT_SIZE[tier];
    nearRt?.dispose();
    farRt?.dispose();
    nearRt = null;
    farRt = null;
    lensMat.uniforms.uNearTex!.value = null;
    lensMat.uniforms.uFarTex!.value = null;
  };

  const dispose: ThinLensRefractionPass['dispose'] = () => {
    nearRt?.dispose();
    farRt?.dispose();
    nearRt = null;
    farRt = null;
    lensMat.uniforms.uNearTex!.value = null;
    lensMat.uniforms.uFarTex!.value = null;
    lensMat.uniforms.uBackdropTex!.value = null;
    apertureMesh.removeFromParent();
    apertureGeo.dispose();
    lensMat.dispose();
  };

  return {
    apertureMesh,
    update,
    setQualityTier,
    handleContextRestored,
    dispose,
  };
}
