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

// ---------------------------------------------------------------------------
// Mode B Independent Retina + Brain Visual Cortex Imaging Windows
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
    glslVersion: GLSL3,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
    uniforms: {
      uTex: { value: null },
      uBlur: { value: 0.0 },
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
            col += texture(uTex, sUv).rgb * w;
            totalW += w;
          }
          col /= max(totalW, 0.0001);
        } else {
          col = texture(uTex, uv).rgb;
        }
        // Strictly bounded Reinhard highlight roll-off [0, 1) + sRGB output encoding
        vec3 mapped = col / (1.0 + col);
        vec4 srgb = linearToOutputTexel(vec4(mapped, 1.0));
        float vig = smoothstep(0.38, 0.495, r) * ((uFlip > 0.5) ? 0.14 : 0.25);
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
