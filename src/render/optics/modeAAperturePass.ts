import {
  HalfFloatType,
  LinearFilter,
  Mesh,
  OrthographicCamera,
  PlaneGeometry,
  RGBAFormat,
  Scene,
  UnsignedByteType,
  WebGLRenderTarget,
  type DataTexture,
  type ShaderMaterial,
  type Texture,
  type TextureDataType,
  type WebGLRenderer,
} from 'three';
import { DEFAULT_LENS_RADIUS_CM } from '../../domain/optics/presets';
import type { QualityTier } from '../qualityGovernor';
import {
  buildLinearSourceTexture,
  computeGpuSourceLod,
  createScreenApertureMaterial,
} from './screenApertureShader';
import type { ConvexLensCanvasProps } from './modeATypes';

export const TIER_SAMPLE_COUNT: Record<QualityTier, number> = {
  high: 144,
  balanced: 96,
  safe: 48,
};

export const TIER_RT_SIZE: Record<QualityTier, number> = {
  high: 896,
  balanced: 768,
  safe: 512,
};

export interface ModeAAperturePass {
  readonly screenRt: WebGLRenderTarget;
  readonly screenMat: ShaderMaterial;
  readonly fLedTex: DataTexture;
  /** Upgrade offscreen screen RTs to HalfFloatType when WebGL2 float/half-float render targets are supported. */
  configurePrecision(renderer: WebGLRenderer, tier: QualityTier): Texture;
  ensureUpperScreenRt(tier: QualityTier): WebGLRenderTarget;
  syncTier(tier: QualityTier, p: ConvexLensCanvasProps): void;
  updateCandleBottomY(candleBottomY: number): void;
  setCandleSwayZ(swayZ: number): void;
  setCandleTilt(tiltXCm: number): void;
  renderToTarget(renderer: WebGLRenderer, target: WebGLRenderTarget, candleSwayOnly?: boolean): void;
  /**
   * Rebuilds offscreen render targets after WebGL context restoration and returns the new
   * `screenRt.texture`; callers MUST rebind it to any mesh material consuming the screen map.
   */
  handleContextRestored(tier: QualityTier): Texture;
  dispose(): void;
}

function createApertureRenderTarget(size: number, type: TextureDataType): WebGLRenderTarget {
  return new WebGLRenderTarget(size, size, {
    minFilter: LinearFilter,
    magFilter: LinearFilter,
    format: RGBAFormat,
    type,
    depthBuffer: false,
    stencilBuffer: false,
  });
}

export function createModeAAperturePass(initialTier: QualityTier): ModeAAperturePass {
  let targetType: TextureDataType = UnsignedByteType;
  let screenRt = createApertureRenderTarget(TIER_RT_SIZE[initialTier], targetType);
  let upperScreenRt: WebGLRenderTarget | null = null;

  const configurePrecision = (renderer: WebGLRenderer, tier: QualityTier): Texture => {
    const supportsHalfFloat =
      renderer.capabilities.isWebGL2 &&
      Boolean(
        renderer.extensions.get('EXT_color_buffer_float') ||
          renderer.extensions.get('EXT_color_buffer_half_float'),
      );
    const nextType: TextureDataType = supportsHalfFloat ? HalfFloatType : UnsignedByteType;
    if (nextType !== targetType) {
      targetType = nextType;
      const rtSize = TIER_RT_SIZE[tier];
      screenRt.dispose();
      screenRt = createApertureRenderTarget(rtSize, targetType);
      if (upperScreenRt) {
        upperScreenRt.dispose();
        upperScreenRt = createApertureRenderTarget(rtSize, targetType);
      }
    }
    return screenRt.texture;
  };

  const ensureUpperScreenRt = (tier: QualityTier) => {
    if (!upperScreenRt) {
      upperScreenRt = createApertureRenderTarget(TIER_RT_SIZE[tier], targetType);
    }
    return upperScreenRt;
  };

  const fLedTex = buildLinearSourceTexture('f-led');

  const screenMat = createScreenApertureMaterial(fLedTex);
  const screenQuadScene = new Scene();
  const screenQuadCam = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const screenQuadMesh = new Mesh(new PlaneGeometry(2, 2), screenMat);
  screenQuadScene.add(screenQuadMesh);

  const syncTier = (tier: QualityTier, p: ConvexLensCanvasProps) => {
    const rtSize = TIER_RT_SIZE[tier];
    if (screenRt.width !== rtSize || screenRt.height !== rtSize) {
      screenRt.setSize(rtSize, rtSize);
    }
    if (upperScreenRt && (upperScreenRt.width !== rtSize || upperScreenRt.height !== rtSize)) {
      upperScreenRt.setSize(rtSize, rtSize);
    }
    const sampleCount = TIER_SAMPLE_COUNT[tier];
    screenMat.uniforms.uSamples!.value = sampleCount;
    screenMat.uniforms.uLod!.value = computeGpuSourceLod(
      p.objectDistanceCm,
      p.focalLengthCm,
      p.screenDistanceCm,
      DEFAULT_LENS_RADIUS_CM,
      sampleCount,
    );
  };

  const updateCandleBottomY = (candleBottomY: number) => {
    // Candle emission is evaluated analytically in screenApertureShader (uSourceKind == 1);
    // only the uniform needs updating (no CPU canvas repaint or texture upload).
    screenMat.uniforms.uCandleBottomY!.value = candleBottomY;
  };

  const setCandleSwayZ = (swayZ: number) => {
    screenMat.uniforms.uCandleSwayZ!.value = swayZ;
  };

  const setCandleTilt = (tiltXCm: number) => {
    screenMat.uniforms.uCandleTilt!.value = tiltXCm;
  };

  const renderToTarget = (
    renderer: WebGLRenderer,
    target: WebGLRenderTarget,
    candleSwayOnly = false,
  ) => {
    const prevTarget = renderer.getRenderTarget();
    const prevScissorTest = renderer.getScissorTest();
    const prevAutoClear = renderer.autoClear;
    const prevSampleCount = screenMat.uniforms.uSamples!.value as number;
    if (candleSwayOnly && prevSampleCount > 64) {
      screenMat.uniforms.uSamples!.value = 64;
    }
    try {
      renderer.setScissorTest(false);
      renderer.autoClear = true;
      renderer.setRenderTarget(target);
      renderer.render(screenQuadScene, screenQuadCam);
    } finally {
      if (candleSwayOnly) {
        screenMat.uniforms.uSamples!.value = prevSampleCount;
      }
      renderer.setRenderTarget(prevTarget);
      renderer.setScissorTest(prevScissorTest);
      renderer.autoClear = prevAutoClear;
    }
  };

  const handleContextRestored = (tier: QualityTier): Texture => {
    const rtSize = TIER_RT_SIZE[tier];
    screenRt.dispose();
    screenRt = createApertureRenderTarget(rtSize, targetType);
    if (upperScreenRt) {
      upperScreenRt.dispose();
      upperScreenRt = createApertureRenderTarget(rtSize, targetType);
    }
    fLedTex.needsUpdate = true;
    return screenRt.texture;
  };

  const dispose = () => {
    screenQuadMesh.geometry.dispose();
    screenMat.dispose();
    fLedTex.dispose();
    screenRt.dispose();
    upperScreenRt?.dispose();
  };

  return {
    get screenRt() {
      return screenRt;
    },
    screenMat,
    fLedTex,
    configurePrecision,
    ensureUpperScreenRt,
    syncTier,
    updateCandleBottomY,
    setCandleSwayZ,
    setCandleTilt,
    renderToTarget,
    handleContextRestored,
    dispose,
  };
}
