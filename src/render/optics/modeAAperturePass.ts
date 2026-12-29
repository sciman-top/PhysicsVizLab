import {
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
  type WebGLRenderer,
} from 'three';
import { CANDLE_FLAME_HEIGHT_CM, DEFAULT_LENS_RADIUS_CM } from '../../domain/optics/presets';
import type { QualityTier } from '../qualityGovernor';
import {
  buildLinearSourceTexture,
  computeGpuSourceLod,
  createScreenApertureMaterial,
  updateCandleSourceTexture,
} from './screenApertureShader';
import type { ConvexLensCanvasProps } from './modeATypes';

export const TIER_SAMPLE_COUNT: Record<QualityTier, number> = {
  high: 144,
  balanced: 96,
  safe: 48,
};

export const TIER_RT_SIZE: Record<QualityTier, number> = {
  high: 1024,
  balanced: 768,
  safe: 512,
};

export interface ModeAAperturePass {
  readonly screenRt: WebGLRenderTarget;
  readonly screenMat: ShaderMaterial;
  readonly fLedTex: DataTexture;
  readonly candleTex: DataTexture;
  ensureUpperScreenRt(tier: QualityTier): WebGLRenderTarget;
  syncTier(tier: QualityTier, p: ConvexLensCanvasProps): void;
  updateCandleBottomY(candleBottomY: number): void;
  setCandleSwayZ(swayZ: number): void;
  renderToTarget(renderer: WebGLRenderer, target: WebGLRenderTarget, candleSwayOnly?: boolean): void;
  handleContextRestored(tier: QualityTier): void;
  dispose(): void;
}

export function createModeAAperturePass(initialTier: QualityTier): ModeAAperturePass {
  const screenRt = new WebGLRenderTarget(TIER_RT_SIZE[initialTier], TIER_RT_SIZE[initialTier], {
    minFilter: LinearFilter,
    magFilter: LinearFilter,
    format: RGBAFormat,
    type: UnsignedByteType,
    depthBuffer: false,
    stencilBuffer: false,
  });
  let upperScreenRt: WebGLRenderTarget | null = null;

  const ensureUpperScreenRt = (tier: QualityTier) => {
    if (!upperScreenRt) {
      const rtSize = TIER_RT_SIZE[tier];
      upperScreenRt = new WebGLRenderTarget(rtSize, rtSize, {
        minFilter: LinearFilter,
        magFilter: LinearFilter,
        format: RGBAFormat,
        type: UnsignedByteType,
        depthBuffer: false,
        stencilBuffer: false,
      });
    }
    return upperScreenRt;
  };

  const fLedTex = buildLinearSourceTexture('f-led');
  const candleTex = buildLinearSourceTexture('candle', 0, CANDLE_FLAME_HEIGHT_CM, 0);
  let lastCandleBottomY = 0;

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
    screenMat.uniforms.uCandleBottomY!.value = candleBottomY;
    if (Math.abs(candleBottomY - lastCandleBottomY) > 1e-4) {
      lastCandleBottomY = candleBottomY;
      updateCandleSourceTexture(candleTex, 0, candleBottomY, CANDLE_FLAME_HEIGHT_CM);
    }
  };

  const setCandleSwayZ = (swayZ: number) => {
    screenMat.uniforms.uCandleSwayZ!.value = swayZ;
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

  const handleContextRestored = (tier: QualityTier) => {
    const rtSize = TIER_RT_SIZE[tier];
    screenRt.dispose();
    screenRt.setSize(rtSize, rtSize);
    if (upperScreenRt) {
      upperScreenRt.dispose();
      upperScreenRt.setSize(rtSize, rtSize);
    }
    fLedTex.needsUpdate = true;
    candleTex.needsUpdate = true;
  };

  const dispose = () => {
    screenQuadMesh.geometry.dispose();
    screenMat.dispose();
    fLedTex.dispose();
    candleTex.dispose();
    screenRt.dispose();
    upperScreenRt?.dispose();
  };

  return {
    screenRt,
    screenMat,
    fLedTex,
    candleTex,
    ensureUpperScreenRt,
    syncTier,
    updateCandleBottomY,
    setCandleSwayZ,
    renderToTarget,
    handleContextRestored,
    dispose,
  };
}
