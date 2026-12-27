/**
 * Offscreen & Multi-Pass Rendering Modules for `ConvexLensCanvas`:
 *   1. `createVirtualPortalPass`: Stencil-clipped lens aperture virtual-image portal
 *   2. `createRetinaWindowPass`: Mode B dual retinal-inverted / brain-upright live defocus windows
 *   3. `createLoupePass`: Draggable circular brass magnifying glass (2.4x live 3D inspection)
 */

import {
  AlwaysStencilFunc,
  CircleGeometry,
  Color,
  DoubleSide,
  EqualStencilFunc,
  HalfFloatType,
  KeepStencilOp,
  LinearFilter,
  Mesh,
  MeshBasicMaterial,
  OrthographicCamera,
  PerspectiveCamera,
  Plane,
  PlaneGeometry,
  ReplaceStencilOp,
  RGBAFormat,
  Scene,
  ShaderMaterial,
  UnsignedByteType,
  Vector2,
  WebGLRenderTarget,
  type Texture,
  type WebGLRenderer,
} from 'three';
import { EYE_N_VITREOUS } from '../../domain/optics/humanEyeEngine';
import { solveThinLensParaxial } from '../../domain/optics/thinLens3d';
import type { OpticalBenchRig } from './opticalBenchBuilder';

export const LAYER_VIRTUAL_IMAGE = 1;

// ---------------------------------------------------------------------------
// 1. Virtual-Image Stencil Aperture Portal
// ---------------------------------------------------------------------------

export interface VirtualPortalPass {
  render: (params: {
    renderer: WebGLRenderer;
    scene: Scene;
    camera: PerspectiveCamera;
    rig: OpticalBenchRig;
    lensXCm: number;
    lensOffsetYCm: number;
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
    depthTest: false,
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
    depthTest: false,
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
    lensXCm,
    lensOffsetYCm,
  }) => {
    const prevGlassVis = rig.lensAssembly.glassMesh.visible;
    const prevBg = scene.background;
    const prevAutoClear = renderer.autoClear;
    const prevLayersMask = camera.layers.mask;
    const prevWasVirtualStyle = rig.spatialImage.isVirtualStyle();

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
      rig.lensAssembly.glassMesh.visible = false;
      camera.layers.set(0);
      renderer.render(scene, camera);

      portalMaskMesh.position.set(lensXCm, lensOffsetYCm, 0);
      portalBgMesh.position.set(lensXCm, lensOffsetYCm, 0);
      portalSheenMesh.position.set(lensXCm, lensOffsetYCm, 0);
      renderer.getDrawingBufferSize(portalDrawingBufSize);
      portalBgMat.uniforms.uResolution!.value.copy(portalDrawingBufSize);

      renderer.autoClear = false;
      renderer.render(portalMaskScene, camera);
      renderer.render(portalBgScene, camera);

      rig.spatialImage.group.traverse((obj) => {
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
      rig.spatialImage.setVirtualStyle(false);
      rig.spatialImage.setOpacity(0.95);
      scene.background = null;
      camera.layers.set(LAYER_VIRTUAL_IMAGE);
      renderer.render(scene, camera);
      renderer.render(portalSheenScene, camera);
    } finally {
      scene.background = prevBg;
      camera.layers.mask = prevLayersMask;
      rig.lensAssembly.glassMesh.visible = prevGlassVis;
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
      rig.spatialImage.setVirtualStyle(prevWasVirtualStyle);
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
    lensXCm: number;
    lensOffsetYCm: number;
    blurFactor: number;
    rightOffsetPx: number;
    hideMarker: { visible: boolean };
  }) => void;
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

  const render: RetinaWindowPass['render'] = ({
    renderer,
    imageScene,
    quadCam,
    viewportW,
    viewportH,
    focalLengthCm,
    objectDistanceCm,
    lensXCm,
    lensOffsetYCm,
    blurFactor,
    rightOffsetPx,
    hideMarker,
  }) => {
    const prevAutoClear = renderer.autoClear;
    const prevTarget = renderer.getRenderTarget();
    const prevClip = renderer.clippingPlanes;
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
      // Account for exact 3D sphere transverse semi-axis b = f*r / sqrt((u-f)^2 - r^2) at close range so the ball never clips the circular rim
      const rObj = 3.0;
      const du = objectDistanceCm - focalLengthCm;
      const exactSphereRadius =
        hasRealImage && du > rObj + 0.15 ? (focalLengthCm * rObj) / Math.sqrt(du * du - rObj * rObj) : magAbs * rObj;
      const halfSpan = Math.max(0.14, Math.min(28, Math.max(magAbs * 4.2, exactSphereRadius * 1.42)));
      const camDepth = Math.max(1.2, halfSpan * 4.0);
      retinaCam.left = -halfSpan;
      retinaCam.right = halfSpan;
      retinaCam.top = halfSpan;
      retinaCam.bottom = -halfSpan;
      retinaCam.near = 0.05;
      // Clamp far plane strictly in front of the lens (x = lensXCm) so virtual images on the object side can never leak into the retina!
      retinaCam.far = Math.max(0.5, Math.min(camDepth * 3.5, vImg + camDepth - 0.05));
      retinaCam.position.set(lensXCm + vImg + camDepth, lensOffsetYCm, 0);
      retinaCam.up.set(0, 1, 0);
      retinaCam.lookAt(lensXCm + vImg, lensOffsetYCm, 0);
      retinaCam.updateProjectionMatrix();

      retinaMat.uniforms.uHasRealImage!.value = hasRealImage ? 1.0 : 0.0;
      retinaMat.uniforms.uBlur!.value = Math.min(0.18, Math.max(0, blurFactor));

      if (hasRealImage) {
        hideMarker.visible = false;
        // Ensure retina / brain windows ALWAYS capture the full, uncut 3D real image even when main-stage sectionCut is ON
        renderer.clippingPlanes = [];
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
      const vxRetina = Math.max(0, viewportW - rightOffsetPx - 586);
      const vxBrain = Math.max(0, vxRetina + winSize + 18);
      const vy = Math.max(0, viewportH - (40 + winSize));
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
      renderer.setScissorTest(prevScissorTest);
      renderer.setViewport(0, 0, viewportW, viewportH);
      renderer.autoClear = prevAutoClear;
    }
  };

  const dispose = () => {
    retinaMesh.geometry.dispose();
    retinaMat.dispose();
    retinaRt?.dispose();
    retinaRt = null;
  };

  return { render, dispose };
}

// ---------------------------------------------------------------------------
// 3. Draggable Circular Brass Magnifying Glass (2.4x Live Inspection)
// ---------------------------------------------------------------------------

export interface LoupePass {
  render: (params: {
    renderer: WebGLRenderer;
    scene: Scene;
    imageScene: Scene;
    mainCamera: PerspectiveCamera;
    quadCam: OrthographicCamera;
    viewportW: number;
    viewportH: number;
    normX: number;
    normY: number;
    labMode: 'mode-a' | 'mode-b' | 'mode-c' | 'mode-d';
    rig: OpticalBenchRig;
    eyeLabelsVisibleObj: { visible: boolean };
    modeBObjMarker: { visible: boolean };
    modeBImgMarker: { visible: boolean };
    imageClippingPlanes?: Plane[];
  }) => void;
  dispose: () => void;
}

export function createLoupePass(): LoupePass {
  let loupeRt: WebGLRenderTarget | null = null;
  const ensureLoupeRt = (renderer: WebGLRenderer): WebGLRenderTarget => {
    if (!loupeRt) {
      const useHalfFloat =
        renderer.capabilities.isWebGL2 && Boolean(renderer.extensions.get('EXT_color_buffer_float'));
      loupeRt = new WebGLRenderTarget(1024, 1024, {
        minFilter: LinearFilter,
        magFilter: LinearFilter,
        format: RGBAFormat,
        type: useHalfFloat ? HalfFloatType : UnsignedByteType,
        depthBuffer: true,
        stencilBuffer: false,
      });
      loupeMat.uniforms.uTex!.value = loupeRt.texture;
    }
    return loupeRt;
  };
  const loupeCamera = new PerspectiveCamera(35, 1, 0.5, 450);
  const loupeMat = new ShaderMaterial({
    transparent: true,
    depthTest: false,
    depthWrite: false,
    uniforms: {
      uTex: { value: null },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
    `,
    fragmentShader: /* glsl */ `
      varying vec2 vUv;
      uniform sampler2D uTex;
      void main() {
        vec2 d = vUv - 0.5;
        float r = length(d);
        if (r > 0.495) discard;
        vec2 magUv = 0.5 + d * (0.94 + 0.24 * r * r);
        vec4 texel = texture2D(uTex, clamp(magUv, 0.0, 1.0));
        gl_FragColor = vec4(texel.rgb, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        float rim = smoothstep(0.45, 0.495, r) * 0.06;
        gl_FragColor.rgb = clamp(gl_FragColor.rgb - rim, 0.0, 1.0);
        gl_FragColor.a = 1.0;
      }
    `,
  });
  const loupeScene = new Scene();
  const loupeMesh = new Mesh(new PlaneGeometry(2, 2), loupeMat);
  loupeScene.add(loupeMesh);

  const render: LoupePass['render'] = ({
    renderer,
    scene,
    imageScene,
    mainCamera,
    quadCam,
    viewportW,
    viewportH,
    normX,
    normY,
    labMode,
    rig,
    eyeLabelsVisibleObj,
    modeBObjMarker,
    modeBImgMarker,
    imageClippingPlanes,
  }) => {
    const diameter = 204;
    const zoom = 2.4;
    const cx = normX * viewportW;
    const cyFromTop = normY * viewportH;
    const span = diameter / zoom;

    loupeCamera.position.copy(mainCamera.position);
    loupeCamera.quaternion.copy(mainCamera.quaternion);
    loupeCamera.fov = mainCamera.fov;
    loupeCamera.near = mainCamera.near;
    loupeCamera.far = mainCamera.far;
    loupeCamera.setViewOffset(viewportW, viewportH, cx - span * 0.5, cyFromTop - span * 0.5, span, span);
    loupeCamera.updateProjectionMatrix();

    const prevTarget = renderer.getRenderTarget();
    const prevAutoClear = renderer.autoClear;
    const prevClip = renderer.clippingPlanes;
    const prevScissorTest = renderer.getScissorTest();

    const savedVis = {
      spatialImage: rig.spatialImage.group.visible,
      rays: rig.raysGroup.visible,
      cone: rig.coneGroup.visible,
      axis: rig.principalAxisLine.visible,
      marker: rig.imagePointMarker.visible,
      ghost: rig.reversibilityGhostGroup.visible,
      f1: rig.focalMarkers.f1.visible,
      f2: rig.focalMarkers.f2.visible,
      twoF1: rig.focalMarkers.twoF1.visible,
      twoF2: rig.focalMarkers.twoF2.visible,
      eyeLabels: eyeLabelsVisibleObj.visible,
      objCenter: modeBObjMarker.visible,
      imgCenter: modeBImgMarker.visible,
    };

    try {
      const rt = ensureLoupeRt(renderer);
      if (labMode === 'mode-a') {
        rig.spatialImage.group.visible = false;
        rig.raysGroup.visible = false;
        rig.coneGroup.visible = false;
        rig.principalAxisLine.visible = false;
        rig.imagePointMarker.visible = false;
        rig.reversibilityGhostGroup.visible = false;
        rig.focalMarkers.f1.visible = false;
        rig.focalMarkers.f2.visible = false;
        rig.focalMarkers.twoF1.visible = false;
        rig.focalMarkers.twoF2.visible = false;
      } else if (labMode === 'mode-b') {
        rig.principalAxisLine.visible = false;
        rig.focalMarkers.f1.visible = false;
        rig.focalMarkers.f2.visible = false;
        rig.focalMarkers.twoF1.visible = false;
        rig.focalMarkers.twoF2.visible = false;
        modeBObjMarker.visible = false;
        modeBImgMarker.visible = false;
      } else if (labMode === 'mode-c') {
        eyeLabelsVisibleObj.visible = false;
      }

      renderer.setRenderTarget(rt);
      renderer.autoClear = true;
      renderer.render(scene, loupeCamera);
      if (labMode === 'mode-b') {
        if (imageClippingPlanes && imageClippingPlanes.length > 0) {
          renderer.clippingPlanes = imageClippingPlanes;
        }
        renderer.autoClear = false;
        renderer.render(imageScene, loupeCamera);
        renderer.clippingPlanes = prevClip;
      }
      renderer.setRenderTarget(prevTarget);

      const vx = Math.round(cx - diameter * 0.5);
      const vy = Math.round(viewportH - cyFromTop - diameter * 0.5);
      renderer.autoClear = false;
      renderer.setScissorTest(true);
      renderer.setViewport(vx, vy, diameter, diameter);
      renderer.setScissor(vx, vy, diameter, diameter);
      renderer.render(loupeScene, quadCam);
    } finally {
      rig.spatialImage.group.visible = savedVis.spatialImage;
      rig.raysGroup.visible = savedVis.rays;
      rig.coneGroup.visible = savedVis.cone;
      rig.principalAxisLine.visible = savedVis.axis;
      rig.imagePointMarker.visible = savedVis.marker;
      rig.reversibilityGhostGroup.visible = savedVis.ghost;
      rig.focalMarkers.f1.visible = savedVis.f1;
      rig.focalMarkers.f2.visible = savedVis.f2;
      rig.focalMarkers.twoF1.visible = savedVis.twoF1;
      rig.focalMarkers.twoF2.visible = savedVis.twoF2;
      eyeLabelsVisibleObj.visible = savedVis.eyeLabels;
      modeBObjMarker.visible = savedVis.objCenter;
      modeBImgMarker.visible = savedVis.imgCenter;
      renderer.clippingPlanes = prevClip;
      renderer.setRenderTarget(prevTarget);
      renderer.setScissorTest(prevScissorTest);
      renderer.setViewport(0, 0, viewportW, viewportH);
      renderer.autoClear = prevAutoClear;
    }
  };

  const dispose = () => {
    loupeMesh.geometry.dispose();
    loupeMat.dispose();
    loupeRt?.dispose();
    loupeRt = null;
  };

  return { render, dispose };
}
