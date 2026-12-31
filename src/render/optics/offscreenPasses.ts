/**
 * Offscreen & Multi-Pass Rendering Modules for `ConvexLensCanvas`:
 *   - `createRetinaWindowPass`: Mode B dual retinal-inverted / brain-upright live defocus windows
 *
 * Note: The legacy stencil-clipped `createVirtualPortalPass` has been replaced by the
 * first-principles `createThinLensRefractionPass` in `thinLensRefractionPass.ts`.
 */

import {
  Color,
  GLSL3,
  HalfFloatType,
  LinearFilter,
  Mesh,
  OrthographicCamera,
  PlaneGeometry,
  RGBAFormat,
  Scene,
  ShaderMaterial,
  UnsignedByteType,
  Vector2,
  Vector4,
  WebGLRenderTarget,
  type WebGLRenderer,
} from 'three';
import { EYE_N_VITREOUS } from '../../domain/optics/humanEyeEngine';
import {
  evaluateModeBObjectImaging,
  MODE_B_IMAGE_BOUND_CM,
  solveThinLensParaxial,
  type ModeBObjectId,
} from '../../domain/optics/thinLens3d';

export const LAYER_VIRTUAL_IMAGE = 1;
/** Top offset (px) matching the Mode B retina window DOM frame (top: 18 + labelHeight: 26 = 44 px). */
export const RETINA_WINDOW_TOP_PX = 44;
/** Fixed physical retinal FOV half-span (cm) in reduced-eye mode (diameter = 1.80 cm) so near-large / far-small scaling is physically faithful. */
export const EYE_RETINA_FOV_HALF_SPAN_CM = 0.9;

// ---------------------------------------------------------------------------
// Mode B Independent Retina + Brain Visual Cortex Imaging Windows
// ---------------------------------------------------------------------------

export interface RetinaWindowPass {
  render: (params: {
    renderer: WebGLRenderer;
    imageScene: Scene;
    quadCam: OrthographicCamera;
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
  const RETINA_RT_SIZE = 384;
  let retinaRt: WebGLRenderTarget | null = null;
  let blurRtA: WebGLRenderTarget | null = null;
  let blurRtB: WebGLRenderTarget | null = null;

  const createRt = (useHalfFloat: boolean, depthBuffer: boolean): WebGLRenderTarget =>
    new WebGLRenderTarget(RETINA_RT_SIZE, RETINA_RT_SIZE, {
      minFilter: LinearFilter,
      magFilter: LinearFilter,
      format: RGBAFormat,
      type: useHalfFloat ? HalfFloatType : UnsignedByteType,
      depthBuffer,
      stencilBuffer: false,
    });

  const ensureRetinaRts = (renderer: WebGLRenderer) => {
    if (!retinaRt || !blurRtA || !blurRtB) {
      const useHalfFloat =
        renderer.capabilities.isWebGL2 &&
        (Boolean(renderer.extensions.get('EXT_color_buffer_float')) ||
          Boolean(renderer.extensions.get('EXT_color_buffer_half_float')));
      if (!retinaRt) retinaRt = createRt(useHalfFloat, true);
      if (!blurRtA) blurRtA = createRt(useHalfFloat, false);
      if (!blurRtB) blurRtB = createRt(useHalfFloat, false);
    }
    return { retinaRt, blurRtA, blurRtB };
  };

  const retinaCam = new OrthographicCamera(-1, 1, 1, -1, 0.05, 160);

  // Separable 1D Gaussian blur pass (17 taps per pass; 1× H+V for mild/moderate defocus, 2× H+V for wide bokeh)
  const blurMat = new ShaderMaterial({
    glslVersion: GLSL3,
    transparent: false,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
    uniforms: {
      uTex: { value: null },
      uDir: { value: new Vector2(1, 0) },
      uRadius: { value: 0.0 },
    },
    vertexShader: /* glsl */ `
      out vec2 vUv;
      void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      in vec2 vUv;
      out vec4 fragColor;
      uniform sampler2D uTex;
      uniform vec2 uDir;
      uniform float uRadius;
      void main() {
        const int HALF_TAPS = 8;
        float sigma = max(uRadius * 0.45, 0.0005);
        float invTwoSigmaSq = 0.5 / (sigma * sigma);
        float stepUv = uRadius / float(HALF_TAPS);
        vec3 sum = texture(uTex, vUv).rgb;
        float totalW = 1.0;
        for (int i = 1; i <= HALF_TAPS; i++) {
          float dist = float(i) * stepUv;
          float w = exp(-(dist * dist) * invTwoSigmaSq);
          vec2 offset = uDir * dist;
          vec3 sPos = texture(uTex, clamp(vUv + offset, 0.002, 0.998)).rgb;
          vec3 sNeg = texture(uTex, clamp(vUv - offset, 0.002, 0.998)).rgb;
          sum += (sPos + sNeg) * w;
          totalW += 2.0 * w;
        }
        fragColor = vec4(sum / totalW, 1.0);
      }
    `,
  });
  const blurScene = new Scene();
  const blurMesh = new Mesh(new PlaneGeometry(2, 2), blurMat);
  blurScene.add(blurMesh);

  const retinaMat = new ShaderMaterial({
    glslVersion: GLSL3,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
    uniforms: {
      uTex: { value: null },
      uFlip: { value: 0.0 },
      uHasRealImage: { value: 1.0 },
    },
    vertexShader: /* glsl */ `
      out vec2 vUv;
      void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      in vec2 vUv;
      out vec4 fragColor;
      uniform sampler2D uTex;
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
        } else {
          col = texture(uTex, uv).rgb;
        }
        // Strictly bounded Reinhard highlight roll-off [0, 1) + sRGB output encoding
        vec3 mapped = col / (1.0 + col);
        vec4 srgb = linearToOutputTexel(vec4(mapped, 1.0));
        // Keep identical vignette for retina and brain panels so perceived brightness matches faithfully
        float vig = smoothstep(0.38, 0.495, r) * 0.18;
        fragColor = vec4(clamp(srgb.rgb - vig, 0.0, 1.0), 1.0);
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
    const prevLocalClip = renderer.localClippingEnabled;
    renderer.getViewport(prevViewport);
    renderer.getScissor(prevScissor);
    const prevScissorTest = renderer.getScissorTest();
    renderer.getClearColor(prevClearColor);
    const prevClearAlpha = renderer.getClearAlpha();
    const prevVis = hideMarker.visible;

    try {
      const { retinaRt: rt, blurRtA: rtA, blurRtB: rtB } = ensureRetinaRts(renderer);
      const solB = solveThinLensParaxial(focalLengthCm, objectDistanceCm, lensOffsetYCm);
      const hasRealImage = solB.imageType === 'real' && solB.imageDistanceCm !== null;
      const isEyeScale = focalLengthCm <= 2.2;
      const nPrime = isEyeScale ? EYE_N_VITREOUS : 1;
      const vImg = hasRealImage ? solB.imageDistanceCm! * nPrime : focalLengthCm * nPrime;
      const magAbs = solB.signedMagnification !== null ? Math.abs(solB.signedMagnification) : 0.2;
      const imgSummary = evaluateModeBObjectImaging(modeBObject, focalLengthCm, objectDistanceCm, nPrime);
      // In reduced-eye mode (f <= 2.2 cm), use a fixed physical retinal FOV (diameter 1.80 cm)
      // so retinal image size faithfully reflects real near-large / far-small angular scaling.
      // In external thin-lens mode, keep adaptive framing so large air images never clip the rim.
      const exactHalfHeight =
        imgSummary.maxRealImageHeightCm !== null
          ? imgSummary.maxRealImageHeightCm * 0.5
          : magAbs * 3.5;
      const halfSpan = isEyeScale
        ? EYE_RETINA_FOV_HALF_SPAN_CM
        : Math.max(0.14, Math.min(28, Math.max(magAbs * 4.2, exactHalfHeight * 1.42)));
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

      if (hasRealImage) {
        hideMarker.visible = false;
        renderer.clippingPlanes = [];
        renderer.localClippingEnabled = false;
        renderer.setScissorTest(false);
        renderer.setRenderTarget(rt);
        renderer.setViewport(0, 0, RETINA_RT_SIZE, RETINA_RT_SIZE);
        renderer.setClearColor(retinaClearColor, 1);
        renderer.autoClear = true;
        renderer.render(imageScene, retinaCam);

        if (safeBlur > 0.001) {
          // Adaptive 1-round (34 taps/px) for small-to-medium defocus, 2-round (68 taps/px) for wide bokeh
          const useTwoRounds = safeBlur > 0.045;
          const passRadius = useTwoRounds ? safeBlur * Math.SQRT1_2 : safeBlur;
          blurMat.uniforms.uRadius!.value = passRadius;

          // Round 1: rt -> rtA (H) -> rtB (V)
          blurMat.uniforms.uTex!.value = rt.texture;
          blurMat.uniforms.uDir!.value.set(1, 0);
          renderer.setRenderTarget(rtA);
          renderer.render(blurScene, quadCam);

          blurMat.uniforms.uTex!.value = rtA.texture;
          blurMat.uniforms.uDir!.value.set(0, 1);
          renderer.setRenderTarget(rtB);
          renderer.render(blurScene, quadCam);

          if (useTwoRounds) {
            // Round 2: rtB -> rtA (H) -> rtB (V)
            blurMat.uniforms.uTex!.value = rtB.texture;
            blurMat.uniforms.uDir!.value.set(1, 0);
            renderer.setRenderTarget(rtA);
            renderer.render(blurScene, quadCam);

            blurMat.uniforms.uTex!.value = rtA.texture;
            blurMat.uniforms.uDir!.value.set(0, 1);
            renderer.setRenderTarget(rtB);
            renderer.render(blurScene, quadCam);
          }

          retinaMat.uniforms.uTex!.value = rtB.texture;
        } else {
          retinaMat.uniforms.uTex!.value = rt.texture;
        }

        renderer.clippingPlanes = prevClip;
        renderer.localClippingEnabled = prevLocalClip;
        renderer.setClearColor(prevClearColor, prevClearAlpha);
        renderer.setRenderTarget(prevTarget);
        hideMarker.visible = prevVis;
      }

      const maxPairWidth = Math.max(120, logicalW - rightOffsetPx - 24);
      const winSize = Math.min(168, Math.floor((maxPairWidth - 18) * 0.5));
      const idealRetinaX = logicalW - rightOffsetPx - 632;
      const vxRetina = Math.max(12, Math.min(idealRetinaX, logicalW - rightOffsetPx - (winSize * 2 + 18)));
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
      renderer.localClippingEnabled = prevLocalClip;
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
    blurRtA?.dispose();
    blurRtA = null;
    blurRtB?.dispose();
    blurRtB = null;
    blurMat.uniforms.uTex!.value = null;
    retinaMat.uniforms.uTex!.value = null;
  };

  const dispose = () => {
    blurMesh.geometry.dispose();
    blurMat.dispose();
    retinaMesh.geometry.dispose();
    retinaMat.dispose();
    resetContext();
  };

  return { render, resetContext, dispose };
}
