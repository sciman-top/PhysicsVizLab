/**
 * Offscreen & Multi-Pass Rendering Modules for `ConvexLensCanvas`:
 *   1. `createVirtualPortalPass`: Stencil-clipped lens aperture virtual-image portal
 *   2. `createRetinaWindowPass`: Mode B dual retinal-inverted / brain-upright live defocus windows
 */

import {
  AlwaysStencilFunc,
  CircleGeometry,
  Color,
  DoubleSide,
  EqualStencilFunc,
  Group,
  HalfFloatType,
  KeepStencilOp,
  LinearFilter,
  Mesh,
  MeshBasicMaterial,
  OrthographicCamera,
  PerspectiveCamera,
  PlaneGeometry,
  ReplaceStencilOp,
  RGBAFormat,
  Scene,
  ShaderMaterial,
  UnsignedByteType,
  Vector2,
  Vector4,
  WebGLRenderTarget,
  type Texture,
  type WebGLRenderer,
} from 'three';
import { EYE_N_VITREOUS } from '../../domain/optics/humanEyeEngine';
import {
  evaluateModeBObjectImaging,
  MODE_B_IMAGE_BOUND_CM,
  solveThinLensParaxial,
  type ModeBObjectId,
} from '../../domain/optics/thinLens3d';
import type { OpticalBenchRig } from './opticalBenchBuilder';

export const LAYER_VIRTUAL_IMAGE = 1;
/** Top offset (px) matching the Mode B retina window DOM frame (top: 18 + labelHeight: 26 = 44 px). */
export const RETINA_WINDOW_TOP_PX = 44;

// ---------------------------------------------------------------------------
// 1. Virtual-Image Stencil Aperture Portal
// ---------------------------------------------------------------------------

export interface VirtualPortalPass {
  render: (params: {
    renderer: WebGLRenderer;
    scene: Scene;
    camera: PerspectiveCamera;
    rig?: OpticalBenchRig;
    glassMesh?: Mesh;
    virtualGroup?: Group;
    setPortalStyle?: (active: boolean) => void;
    lensXCm: number;
    lensOffsetYCm: number;
    lensRadiusCm?: number;
  }) => void;
  dispose: () => void;
}

export function createVirtualPortalPass(backdropTexture: Texture): VirtualPortalPass {
  const portalApertureGeo = new CircleGeometry(3.86, 64);
  const portalMaskMat = new MeshBasicMaterial({
    side: DoubleSide,
    colorWrite: false,
    depthWrite: false,
    depthTest: true,
    stencilWrite: true,
    stencilFunc: AlwaysStencilFunc,
    stencilRef: 1,
    stencilFuncMask: 0xff,
    stencilWriteMask: 0xff,
    stencilFail: KeepStencilOp,
    stencilZFail: KeepStencilOp,
    stencilZPass: ReplaceStencilOp,
  });
  const portalMaskMesh = new Mesh(portalApertureGeo, portalMaskMat);
  portalMaskMesh.rotation.y = Math.PI / 2;
  const portalMaskScene = new Scene();
  portalMaskScene.add(portalMaskMesh);

  const portalDrawingBufSize = new Vector2(1280, 720);
  const portalBgMat = new ShaderMaterial({
    side: DoubleSide,
    depthTest: true,
    depthWrite: false,
    stencilWrite: true,
    stencilFunc: EqualStencilFunc,
    stencilRef: 1,
    stencilFuncMask: 0xff,
    stencilWriteMask: 0x00,
    stencilFail: KeepStencilOp,
    stencilZFail: KeepStencilOp,
    stencilZPass: KeepStencilOp,
    uniforms: {
      uBackdrop: { value: backdropTexture },
      uResolution: { value: new Vector2(1280, 720) },
    },
    vertexShader: /* glsl */ `
      void main() {
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uBackdrop;
      uniform vec2 uResolution;
      void main() {
        vec2 screenUv = gl_FragCoord.xy / max(uResolution, vec2(1.0));
        vec3 bg = texture2D(uBackdrop, screenUv).rgb;
        vec3 tinted = mix(bg, vec3(0.18, 0.30, 0.48), 0.24);
        gl_FragColor = vec4(tinted, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  const portalBgMesh = new Mesh(portalApertureGeo, portalBgMat);
  portalBgMesh.rotation.y = Math.PI / 2;
  const portalBgScene = new Scene();
  portalBgScene.add(portalBgMesh);

  const portalSheenMat = new ShaderMaterial({
    side: DoubleSide,
    transparent: true,
    depthTest: true,
    depthWrite: false,
    stencilWrite: true,
    stencilFunc: EqualStencilFunc,
    stencilRef: 1,
    stencilFuncMask: 0xff,
    stencilWriteMask: 0x00,
    stencilFail: KeepStencilOp,
    stencilZFail: KeepStencilOp,
    stencilZPass: KeepStencilOp,
    vertexShader: /* glsl */ `
      varying vec2 vLocal;
      void main() {
        vLocal = uv * 2.0 - 1.0;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec2 vLocal;
      void main() {
        float r = length(vLocal);
        float rim = smoothstep(0.68, 1.0, r);
        float sheenBand = (1.0 - smoothstep(0.0, 0.42, abs((vLocal.x * 0.72 + vLocal.y * 0.69) - 0.36))) * 0.08;
        vec3 col = mix(vec3(0.86, 0.94, 1.0), vec3(0.58, 0.78, 0.99), rim);
        float alpha = clamp(rim * 0.22 + sheenBand, 0.0, 0.30);
        gl_FragColor = vec4(col, alpha);
        #include <colorspace_fragment>
      }
    `,
  });
  const portalSheenMesh = new Mesh(portalApertureGeo, portalSheenMat);
  portalSheenMesh.rotation.y = Math.PI / 2;
  const portalSheenScene = new Scene();
  portalSheenScene.add(portalSheenMesh);

  const render: VirtualPortalPass['render'] = ({
    renderer,
    scene,
    camera,
    rig,
    glassMesh: customGlassMesh,
    virtualGroup: customVirtualGroup,
    setPortalStyle,
    lensXCm,
    lensOffsetYCm,
    lensRadiusCm = 3.86,
  }) => {
    const glassMesh = customGlassMesh ?? rig?.lensAssembly.glassMesh;
    const virtualGroup = customVirtualGroup ?? rig?.spatialImage.group;
    if (!glassMesh || !virtualGroup) return;

    const prevGlassVis = glassMesh.visible;
    const prevBg = scene.background;
    const prevAutoClear = renderer.autoClear;
    const prevLayersMask = camera.layers.mask;
    const prevWasVirtualStyle = rig ? rig.spatialImage.isVirtualStyle() : false;

    // Deduplicate shared materials (e.g., 23 F-LED chips share one MeshBasicMaterial)
    // so restoring never overwrites original stencil state with polluted intermediate values.
    const prevMatStates = new Map<
      MeshBasicMaterial,
      {
        opacity: number;
        depthTest: boolean;
        stencilWrite: boolean;
        stencilFunc: typeof AlwaysStencilFunc;
        stencilRef: number;
        stencilFuncMask: number;
        stencilWriteMask: number;
        stencilFail: typeof KeepStencilOp;
        stencilZFail: typeof KeepStencilOp;
        stencilZPass: typeof KeepStencilOp;
      }
    >();

    try {
      glassMesh.visible = false;
      camera.layers.set(0);
      renderer.render(scene, camera);

      const radiusScale = lensRadiusCm / 3.86;
      portalMaskMesh.position.set(lensXCm, lensOffsetYCm, 0);
      portalMaskMesh.scale.setScalar(radiusScale);
      portalBgMesh.position.set(lensXCm, lensOffsetYCm, 0);
      portalBgMesh.scale.setScalar(radiusScale);
      portalSheenMesh.position.set(lensXCm, lensOffsetYCm, 0);
      portalSheenMesh.scale.setScalar(radiusScale);
      renderer.getDrawingBufferSize(portalDrawingBufSize);
      portalBgMat.uniforms.uResolution!.value.copy(portalDrawingBufSize);

      renderer.autoClear = false;
      renderer.clearStencil();
      renderer.render(portalMaskScene, camera);
      renderer.render(portalBgScene, camera);

      virtualGroup.traverse((obj) => {
        const rawMat = (obj as Mesh).material;
        const mats = Array.isArray(rawMat) ? rawMat : rawMat ? [rawMat] : [];
        for (const item of mats) {
          const m = item as MeshBasicMaterial;
          if (!prevMatStates.has(m)) {
            prevMatStates.set(m, {
              opacity: m.opacity,
              depthTest: m.depthTest,
              stencilWrite: m.stencilWrite,
              stencilFunc: m.stencilFunc as typeof AlwaysStencilFunc,
              stencilRef: m.stencilRef,
              stencilFuncMask: m.stencilFuncMask,
              stencilWriteMask: m.stencilWriteMask,
              stencilFail: m.stencilFail as typeof KeepStencilOp,
              stencilZFail: m.stencilZFail as typeof KeepStencilOp,
              stencilZPass: m.stencilZPass as typeof KeepStencilOp,
            });
            m.depthTest = false;
            m.stencilWrite = true;
            m.stencilFunc = EqualStencilFunc;
            m.stencilRef = 1;
            m.stencilFuncMask = 0xff;
            m.stencilWriteMask = 0x00;
            m.stencilFail = KeepStencilOp;
            m.stencilZFail = KeepStencilOp;
            m.stencilZPass = KeepStencilOp;
          }
        }
      });
      if (setPortalStyle) {
        setPortalStyle(true);
      } else if (rig) {
        rig.spatialImage.setVirtualStyle(false);
        rig.spatialImage.setOpacity(0.95);
      }
      scene.background = null;
      camera.layers.set(LAYER_VIRTUAL_IMAGE);
      renderer.render(scene, camera);
      renderer.render(portalSheenScene, camera);
    } finally {
      scene.background = prevBg;
      camera.layers.mask = prevLayersMask;
      glassMesh.visible = prevGlassVis;
      // Restore virtual style before re-applying exact saved per-material opacity & stencil state
      // so setVirtualStyle never overwrites pre-portal opacity or stencil flags.
      if (setPortalStyle) {
        setPortalStyle(false);
      } else if (rig) {
        rig.spatialImage.setVirtualStyle(prevWasVirtualStyle);
      }
      prevMatStates.forEach((s, mat) => {
        mat.opacity = s.opacity;
        mat.depthTest = s.depthTest;
        mat.stencilWrite = s.stencilWrite;
        mat.stencilFunc = s.stencilFunc;
        mat.stencilRef = s.stencilRef;
        mat.stencilFuncMask = s.stencilFuncMask;
        mat.stencilWriteMask = s.stencilWriteMask;
        mat.stencilFail = s.stencilFail;
        mat.stencilZFail = s.stencilZFail;
        mat.stencilZPass = s.stencilZPass;
      });
      renderer.autoClear = prevAutoClear;
    }
  };

  const dispose = () => {
    portalApertureGeo.dispose();
    portalMaskMat.dispose();
    portalBgMat.dispose();
    portalSheenMat.dispose();
  };

  return { render, dispose };
}

// ---------------------------------------------------------------------------
// 2. Mode B Independent Retina + Brain Visual Cortex Imaging Windows
// ---------------------------------------------------------------------------

export interface RetinaWindowPass {
  render: (params: {
    renderer: WebGLRenderer;
    imageScene: Scene;
    quadCam: OrthographicCamera;
    viewportW: number;
    viewportH: number;
    focalLengthCm: number;
    objectDistanceCm: number;
    modeBObject?: ModeBObjectId;
    lensXCm: number;
    lensOffsetYCm: number;
    blurFactor: number;
    rightOffsetPx: number;
    hideMarker: { visible: boolean };
  }) => void;
  resetContext: () => void;
  dispose: () => void;
}

export function createRetinaWindowPass(): RetinaWindowPass {
  let retinaRt: WebGLRenderTarget | null = null;
  const ensureRetinaRt = (renderer: WebGLRenderer): WebGLRenderTarget => {
    if (!retinaRt) {
      const useHalfFloat =
        renderer.capabilities.isWebGL2 && Boolean(renderer.extensions.get('EXT_color_buffer_float'));
      retinaRt = new WebGLRenderTarget(384, 384, {
        minFilter: LinearFilter,
        magFilter: LinearFilter,
        format: RGBAFormat,
        type: useHalfFloat ? HalfFloatType : UnsignedByteType,
        depthBuffer: true,
        stencilBuffer: false,
      });
      retinaMat.uniforms.uTex!.value = retinaRt.texture;
    }
    return retinaRt;
  };
  const retinaCam = new OrthographicCamera(-1, 1, 1, -1, 0.05, 160);
  const retinaMat = new ShaderMaterial({
    transparent: true,
    depthTest: false,
    depthWrite: false,
    uniforms: {
      uTex: { value: null },
      uBlur: { value: 0.0 },
      uFlip: { value: 0.0 },
      uHasRealImage: { value: 1.0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
    `,
    fragmentShader: /* glsl */ `
      varying vec2 vUv;
      uniform sampler2D uTex;
      uniform float uBlur;
      uniform float uFlip;
      uniform float uHasRealImage;
      void main() {
        vec2 uv = (uFlip > 0.5) ? (1.0 - vUv) : vUv;
        vec2 d = uv - 0.5;
        float r = length(d);
        if (r > 0.495) discard;
        vec3 col = vec3(0.0);
        if (uHasRealImage < 0.5) {
          // Virtual image (u <= f): diverging rays cannot form a real image on the retina — show soft diffuse glow
          float glow = exp(-r * r * 5.2);
          col = mix(vec3(0.06, 0.018, 0.012), vec3(0.24, 0.14, 0.10), glow);
        } else if (uBlur > 0.001) {
          // Smooth 25-tap Vogel-disk circular aperture bokeh (physically faithful CoC without 8-tap ring ghosting)
          const int SAMPLES = 25;
          const float GOLDEN_ANGLE = 2.39996323;
          float totalW = 0.0;
          for (int i = 0; i < SAMPLES; i++) {
            float fi = float(i);
            float rad = sqrt((fi + 0.5) / float(SAMPLES)) * uBlur;
            float ang = fi * GOLDEN_ANGLE;
            vec2 offset = vec2(cos(ang), sin(ang)) * rad;
            vec2 sUv = clamp(uv + offset, 0.004, 0.996);
            float w = 1.0 - 0.25 * (rad / max(uBlur, 0.0001));
            col += texture2D(uTex, sUv).rgb * w;
            totalW += w;
          }
          col /= max(totalW, 0.0001);
        } else {
          col = texture2D(uTex, uv).rgb;
        }
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        float vig = smoothstep(0.38, 0.495, r) * ((uFlip > 0.5) ? 0.14 : 0.25);
        gl_FragColor.rgb = clamp(gl_FragColor.rgb - vig, 0.0, 1.0);
        gl_FragColor.a = 1.0;
      }
    `,
  });
  const retinaScene = new Scene();
  const retinaMesh = new Mesh(new PlaneGeometry(2, 2), retinaMat);
  retinaScene.add(retinaMesh);
  const retinaClearColor = new Color(0x3a1812);
  const prevClearColor = new Color();
  const prevViewport = new Vector4();
  const prevScissor = new Vector4();
  const tmpSize = new Vector2();

  const render: RetinaWindowPass['render'] = ({
    renderer,
    imageScene,
    quadCam,
    focalLengthCm,
    objectDistanceCm,
    modeBObject = 'sphere',
    lensXCm,
    lensOffsetYCm,
    blurFactor,
    rightOffsetPx,
    hideMarker,
  }) => {
    renderer.getSize(tmpSize);
    const logicalW = tmpSize.x;
    const logicalH = tmpSize.y;
    if (
      !Number.isFinite(logicalW) ||
      !Number.isFinite(logicalH) ||
      logicalW <= 1 ||
      logicalH <= 1 ||
      !Number.isFinite(focalLengthCm) ||
      focalLengthCm <= 1e-4 ||
      !Number.isFinite(objectDistanceCm) ||
      objectDistanceCm <= 1e-4 ||
      !Number.isFinite(lensXCm) ||
      !Number.isFinite(lensOffsetYCm) ||
      !Number.isFinite(rightOffsetPx)
    ) {
      return;
    }

    const prevAutoClear = renderer.autoClear;
    const prevTarget = renderer.getRenderTarget();
    const prevClip = renderer.clippingPlanes;
    renderer.getViewport(prevViewport);
    renderer.getScissor(prevScissor);
    const prevScissorTest = renderer.getScissorTest();
    renderer.getClearColor(prevClearColor);
    const prevClearAlpha = renderer.getClearAlpha();
    const prevVis = hideMarker.visible;

    try {
      const rt = ensureRetinaRt(renderer);
      const solB = solveThinLensParaxial(focalLengthCm, objectDistanceCm, lensOffsetYCm);
      const hasRealImage = solB.imageType === 'real' && solB.imageDistanceCm !== null;
      const nPrime = focalLengthCm <= 2.2 ? EYE_N_VITREOUS : 1;
      const vImg = hasRealImage ? solB.imageDistanceCm! * nPrime : focalLengthCm * nPrime;
      const magAbs = solB.signedMagnification !== null ? Math.abs(solB.signedMagnification) : 0.2;
      const imgSummary = evaluateModeBObjectImaging(modeBObject, focalLengthCm, objectDistanceCm, nPrime);
      // Use exact per-object 3D max transverse half-height when available so neither sphere nor stretched cube clips the rim
      const exactHalfHeight =
        imgSummary.maxRealImageHeightCm !== null
          ? imgSummary.maxRealImageHeightCm * 0.5
          : magAbs * 3.5;
      const halfSpan = Math.max(0.14, Math.min(28, Math.max(magAbs * 4.2, exactHalfHeight * 1.42)));
      const camDepth = Math.max(1.2, halfSpan * 4.0);
      // Place camera strictly behind the farthest real-image axial extent (capped to stage AABB) so stretched
      // frustums or focal-plane-adjacent objects never punch through the orthographic near plane!
      const farRealX =
        imgSummary.realImageFarXCm !== null
          ? Math.min(MODE_B_IMAGE_BOUND_CM, imgSummary.realImageFarXCm)
          : imgSummary.regime === 'straddling-focus'
            ? MODE_B_IMAGE_BOUND_CM
            : vImg;
      const camXRel = Math.max(vImg, farRealX) + camDepth;
      retinaCam.left = -halfSpan;
      retinaCam.right = halfSpan;
      retinaCam.top = halfSpan;
      retinaCam.bottom = -halfSpan;
      retinaCam.near = 0.05;
      // Clamp far plane strictly in front of the lens (x = lensXCm) so virtual images on the object side can never leak into the retina!
      retinaCam.far = Math.max(0.5, camXRel - 0.05);
      retinaCam.position.set(lensXCm + camXRel, lensOffsetYCm, 0);
      retinaCam.up.set(0, 1, 0);
      retinaCam.lookAt(lensXCm + vImg, lensOffsetYCm, 0);
      retinaCam.updateProjectionMatrix();

      const safeBlur = Number.isFinite(blurFactor) ? Math.min(0.18, Math.max(0, blurFactor)) : 0;
      retinaMat.uniforms.uHasRealImage!.value = hasRealImage ? 1.0 : 0.0;
      retinaMat.uniforms.uBlur!.value = safeBlur;

      if (hasRealImage) {
        hideMarker.visible = false;
        renderer.clippingPlanes = [];
        renderer.setScissorTest(false);
        renderer.setRenderTarget(rt);
        renderer.setClearColor(retinaClearColor, 1);
        renderer.autoClear = true;
        renderer.render(imageScene, retinaCam);
        renderer.clippingPlanes = prevClip;
        renderer.setClearColor(prevClearColor, prevClearAlpha);
        renderer.setRenderTarget(prevTarget);
        hideMarker.visible = prevVis;
      }

      const winSize = 168;
      const vxRetina = Math.max(0, logicalW - rightOffsetPx - 586);
      const vxBrain = Math.max(0, vxRetina + winSize + 18);
      const vy = Math.max(0, logicalH - (RETINA_WINDOW_TOP_PX + winSize));
      renderer.autoClear = false;
      renderer.setScissorTest(true);

      retinaMat.uniforms.uFlip!.value = 0.0;
      renderer.setViewport(vxRetina, vy, winSize, winSize);
      renderer.setScissor(vxRetina, vy, winSize, winSize);
      renderer.render(retinaScene, quadCam);

      retinaMat.uniforms.uFlip!.value = 1.0;
      renderer.setViewport(vxBrain, vy, winSize, winSize);
      renderer.setScissor(vxBrain, vy, winSize, winSize);
      renderer.render(retinaScene, quadCam);
    } finally {
      hideMarker.visible = prevVis;
      renderer.clippingPlanes = prevClip;
      renderer.setClearColor(prevClearColor, prevClearAlpha);
      renderer.setRenderTarget(prevTarget);
      renderer.setViewport(prevViewport);
      renderer.setScissor(prevScissor);
      renderer.setScissorTest(prevScissorTest);
      renderer.autoClear = prevAutoClear;
    }
  };

  const resetContext = () => {
    retinaRt?.dispose();
    retinaRt = null;
    retinaMat.uniforms.uTex!.value = null;
  };

  const dispose = () => {
    retinaMesh.geometry.dispose();
    retinaMat.dispose();
    resetContext();
  };

  return { render, resetContext, dispose };
}
