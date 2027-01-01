import { useEffect, useLayoutEffect, useRef } from 'react';
import type { OpticalMaterialId } from '../../domain/optics/snellThickLens';
import { prefersReducedMotion } from '../../runtime/reducedMotion';
import type { QualityMode, QualityTier } from '../qualityGovernor';
import { createOpticsSceneHost, type OpticsSceneHost } from './opticsSceneHost';
import type { Vec3Tuple } from './opticsMotionController';
import { createThickLens3DRig, type AberrationPresetId } from './thickLensRig';

export type ModeDCameraPreset =
  | 'thick-lens'
  | 'thick-lens-astigmatism'
  | 'thick-lens-distortion-rear';

const MODE_D_CAMERAS: Record<ModeDCameraPreset, { pos: Vec3Tuple; target: Vec3Tuple }> = {
  'thick-lens': { pos: [4, 0, 44], target: [4, 0, 0] },
  'thick-lens-astigmatism': { pos: [-11, 10.5, 29], target: [4.5, 1.0, 0] },
  'thick-lens-distortion-rear': { pos: [4, 0, 44], target: [4, 0, 0] },
};

export interface ModeDCanvasProps {
  aberrationPreset: AberrationPresetId;
  thickLensMaterial: OpticalMaterialId;
  thickLensRadiusCm: number;
  thickLensStopSide: 'front' | 'rear';
  qualityMode: QualityMode;
  cameraCommand: { id: number; preset: ModeDCameraPreset } | null;
  onActiveTierChange?: (tier: QualityTier) => void;
  onRenderStatusChange?: (status: { ready: boolean; error?: string }) => void;
}

function defaultPresetFor(aberration: AberrationPresetId, stopSide: 'front' | 'rear'): ModeDCameraPreset {
  if (aberration === 'astigmatism') return 'thick-lens-astigmatism';
  if (aberration === 'distortion' && stopSide === 'rear') return 'thick-lens-distortion-rear';
  return 'thick-lens';
}

export function ModeDCanvas(props: ModeDCanvasProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const propsRef = useRef(props);
  useLayoutEffect(() => {
    propsRef.current = props;
  });

  const hostRef = useRef<OpticsSceneHost | null>(null);
  const syncRef = useRef<(() => void) | null>(null);
  const lastCameraCmdIdRef = useRef<number>(-1);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const p0 = propsRef.current;
    const initCam = MODE_D_CAMERAS[defaultPresetFor(p0.aberrationPreset, p0.thickLensStopSide)];
    let hostRefLocal: OpticsSceneHost | null = null;
    const rig = createThickLens3DRig(() => hostRefLocal?.requestFrame());

    const host = createOpticsSceneHost({
      container,
      qualityMode: p0.qualityMode,
      camera: {
        pos: initCam.pos,
        target: initCam.target,
        fov: 35,
        minDistance: 6,
        maxDistance: 145,
      },
      onActiveTierChange: (tier) => propsRef.current.onActiveTierChange?.(tier),
      onRenderStatusChange: (status) => propsRef.current.onRenderStatusChange?.(status),
      onFrame: (_now, _dt, h) => {
        h.renderer.autoClear = true;
        h.renderer.render(h.underlayScene, h.camera);
        const prev = h.renderer.autoClear;
        try {
          h.renderer.autoClear = false;
          h.renderer.clearDepth();
          h.renderer.render(h.scene, h.camera);
        } finally {
          h.renderer.autoClear = prev;
        }
        return false;
      },
    });

    if (!host) {
      rig.dispose();
      return;
    }

    hostRefLocal = host;
    host.scene.add(rig.root);
    hostRef.current = host;

    const sync = () => {
      const p = propsRef.current;
      rig.root.visible = true;
      rig.update({
        aberrationPreset: p.aberrationPreset,
        materialId: p.thickLensMaterial,
        curvatureRadiusCm: p.thickLensRadiusCm,
        stopSide: p.thickLensStopSide,
      });
      host.markShadowsDirty();
      host.requestFrame();
    };
    syncRef.current = sync;
    sync();

    return () => {
      syncRef.current = null;
      hostRef.current = null;
      rig.dispose();
      host.dispose();
    };
  }, []);

  useEffect(() => {
    hostRef.current?.setQualityMode(props.qualityMode);
  }, [props.qualityMode]);

  useEffect(() => {
    syncRef.current?.();
  }, [props.aberrationPreset, props.thickLensMaterial, props.thickLensRadiusCm, props.thickLensStopSide]);

  useEffect(() => {
    const cmd = props.cameraCommand;
    const host = hostRef.current;
    if (!cmd || !host || cmd.id === lastCameraCmdIdRef.current) return;
    lastCameraCmdIdRef.current = cmd.id;
    const spec = MODE_D_CAMERAS[cmd.preset];
    if (!spec) return;
    host.flyTo(spec.pos, spec.target, 35, prefersReducedMotion());
  }, [props.cameraCommand]);

  return (
    <div
      ref={containerRef}
      style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', overflow: 'hidden' }}
    />
  );
}
