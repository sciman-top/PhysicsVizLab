import type { Dispatch } from 'react';
import { clampOccluderXCm } from '../../../../domain/optics/occlusionModel';
import {
  CANDLE_FLAME_HEIGHT_CM,
  MIN_SCREEN_DISTANCE_CM,
} from '../../../../domain/optics/presets';
import { ConvexLensCanvas, type ConvexLensCameraPreset } from '../../../../render/ConvexLensCanvas';
import type { BenchRulerMode } from '../../../../render/optics/opticalBenchBuilder';
import type { QualityMode, QualityTier } from '../../../../render/qualityGovernor';
import { ModeACandleProbePill, ModeAOccluderPill } from '../../ModeAPanel';
import type { ModeAAction, ModeADerived, ModeAState } from '../../modeAReducer';
import { RegimeStatusBadge } from '../../RegimeStatusBadge';

export interface ModeAStageViewProps {
  readonly modeA: ModeAState;
  readonly derivedA: ModeADerived;
  readonly dispatchModeA: Dispatch<ModeAAction>;
  readonly benchRulerMode: BenchRulerMode;
  readonly qualityMode: QualityMode;
  readonly cameraCommand: { id: number; preset: ConvexLensCameraPreset } | null;
  readonly overlayRightOffsetPx: number;
  readonly occluderPanelCollapsed: boolean;
  readonly onToggleOccluderPanelCollapsed: () => void;
  readonly onActiveTierChange: (tier: QualityTier) => void;
  readonly onRegisterPoseApplier: (
    fn: ((pos: [number, number, number], target: [number, number, number], smooth?: boolean) => void) | null,
  ) => void;
  readonly onRegisterPoseGetter: (
    fn: (() => { pos: [number, number, number]; target: [number, number, number] }) | null,
  ) => void;
  readonly onRenderStatusChange: (status: { ready: boolean; error?: string }) => void;
}

export function ModeAStageView({
  modeA,
  derivedA,
  dispatchModeA,
  benchRulerMode,
  qualityMode,
  cameraCommand,
  overlayRightOffsetPx,
  occluderPanelCollapsed,
  onToggleOccluderPanelCollapsed,
  onActiveTierChange,
  onRegisterPoseApplier,
  onRegisterPoseGetter,
  onRenderStatusChange,
}: ModeAStageViewProps) {
  const renderBoundaryWarning = () => {
    const v = derivedA.paraxial.imageDistanceCm;
    let warningText: string | null = modeA.collimatedParallel ? null : derivedA.focusLimitNotice;
    if (!modeA.collimatedParallel && warningText === null && v !== null) {
      if (derivedA.paraxial.imageType === 'real') {
        if (derivedA.paraxial.isOutOfBenchRange) {
          warningText = `实像超出光具座（v = ${v.toFixed(1)} cm）`;
        } else if (v > derivedA.maxScreenReachCm + 1e-4) {
          warningText = `实像超出光屏最远行程（v = ${v.toFixed(1)} cm）`;
        } else if (v < MIN_SCREEN_DISTANCE_CM - 1e-4) {
          warningText = `实像小于光屏最近行程（v = ${v.toFixed(2)} cm）`;
        }
      }
    }
    return (
      <div
        style={{
          position: 'absolute',
          top: 18,
          left: 22,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'flex-start',
          gap: 8,
          pointerEvents: 'none',
          zIndex: 10,
        }}
      >
        {warningText !== null && (
          <div
            data-testid="convex-lens-boundary-warning"
            style={{
              background: 'rgba(124, 45, 18, 0.9)',
              border: '1px solid rgba(251, 146, 60, 0.72)',
              borderRadius: 10,
              padding: '7px 14px',
              color: '#ffedd5',
              fontSize: 19,
              fontWeight: 600,
              backdropFilter: 'blur(6px)',
            }}
          >
            {warningText}
          </div>
        )}

        <RegimeStatusBadge
          paraxial={derivedA.paraxial}
          collimatedParallel={modeA.collimatedParallel}
          sourceKind={modeA.sourceKind}
          sourceOffsetYCm={modeA.sourceOffsetYCm}
          lensOffsetYCm={modeA.lensOffsetYCm}
          showConclusion
        />
      </div>
    );
  };

  return (
    <>
      <div style={{ position: 'absolute', inset: 0, overflow: 'hidden' }}>
        <ConvexLensCanvas
          fLedAlign={modeA.fLedAlign}
          focalLengthCm={modeA.focalLengthCm}
          lensXCm={modeA.lensXCm}
          objectDistanceCm={modeA.objectDistanceCm}
          screenDistanceCm={
            modeA.reversibilitySplitView ? modeA.screenDistanceCm : derivedA.effectiveScreenDistanceCm
          }
          sourceKind={modeA.sourceKind}
          sourceDiameterCm={modeA.sourceDiameterCm}
          sourceOffsetYCm={modeA.sourceOffsetYCm}
          collimatedParallel={modeA.collimatedParallel}
          screenMaterial={modeA.screenMaterial}
          rulerMode={benchRulerMode}
          screenRemoved={modeA.screenRemoved}
          showSpatialImage={derivedA.effectiveShowSpatialImage}
          showSpatialSilhouette={modeA.showSpatialSilhouette}
          occluderMode={modeA.occluderMode}
          occluderXCm={derivedA.effectiveOccXCm}
          occluderOffsetYCm={modeA.occluderOffsetYCm}
          occluderCardSizeCm={modeA.occluderCardSizeCm}
          showBlindZone={modeA.showBlindZone}
          showUmbraZone={modeA.showUmbraZone}
          showAxisAndFocal={modeA.showAxisAndFocal}
          rayDisplayLevel={modeA.rayDisplayLevel}
          showLightCone={modeA.showLightCone}
          rayAnimNonce={modeA.rayAnimNonce}
          rayAnimHidden={modeA.rayAnimState === 'hidden-after-drag'}
          onRayAnimComplete={() => dispatchModeA({ type: 'COMPLETE_RAY_ANIM' })}
          candleBaseYCm={modeA.candleBaseYCm}
          waxHeightCm={modeA.waxHeightCm}
          candleProbeEnabled={!modeA.reversibilitySplitView && modeA.candleProbeEnabled}
          candleProbeFrac={modeA.candleProbeFrac}
          candleProbeAutoScan={
            !modeA.reversibilitySplitView && modeA.candleProbeEnabled && modeA.candleProbeAutoScan
          }
          onDragCandleProbeFrac={(frac) =>
            dispatchModeA({ type: 'SET_CANDLE_PROBE_FRAC', frac, stopAutoScan: true })
          }
          onCandleProbeScanSync={(frac) => dispatchModeA({ type: 'SET_CANDLE_PROBE_FRAC', frac })}
          lensOffsetYCm={modeA.lensOffsetYCm}
          screenOffsetYCm={
            modeA.reversibilitySplitView ? modeA.screenOffsetYCm : derivedA.effectiveScreenOffsetYCm
          }
          reversibilityGhostXCm={modeA.reversibilityGhostXCm}
          reverseRays={modeA.reversibilitySplitView ? modeA.lowerReverseRays : false}
          isSplitPane={modeA.reversibilitySplitView}
          minObjectDistanceCm={modeA.reversibilitySplitView ? derivedA.splitMinRealU : undefined}
          splitConjugate={
            modeA.reversibilitySplitView
              ? {
                  lensXCm: -modeA.lensXCm,
                  objectDistanceCm: derivedA.swappedObjectDistCm,
                  screenDistanceCm: derivedA.swappedScreenDistCm,
                  occluderXCm: clampOccluderXCm({
                    occluderMode: modeA.occluderMode,
                    occluderXCm: modeA.occluderXCm,
                    objectDistanceCm: derivedA.swappedObjectDistCm,
                    screenDistanceCm: derivedA.swappedScreenDistCm,
                    screenRemoved: modeA.screenRemoved,
                    collimatedParallel: modeA.collimatedParallel,
                    lensXCm: -modeA.lensXCm,
                    mirrorOpticalX: true,
                  }),
                  onDragObjectDistance: (u) =>
                    dispatchModeA({ type: 'SET_OBJECT_DISTANCE', objectDistanceCm: u, fromSplitUpper: true }),
                  onDragLensPosition: (upperX, nextY) =>
                    dispatchModeA({ type: 'DRAG_LENS_POSITION', nextLensX: -upperX, nextLensY: nextY }),
                  onDragScreenDistance: (u) =>
                    dispatchModeA({ type: 'SET_OBJECT_DISTANCE', objectDistanceCm: u }),
                }
              : null
          }
          qualityMode={qualityMode}
          cameraCommand={cameraCommand}
          onRegisterPoseApplier={onRegisterPoseApplier}
          onRegisterPoseGetter={onRegisterPoseGetter}
          onActiveTierChange={onActiveTierChange}
          onDragObjectDistance={(u) => dispatchModeA({ type: 'SET_OBJECT_DISTANCE', objectDistanceCm: u })}
          onDragSourceOffsetY={(offsetYCm) => dispatchModeA({ type: 'SET_SOURCE_OFFSET_Y', offsetYCm })}
          onDragCandleBaseY={(baseYCm) => dispatchModeA({ type: 'SET_CANDLE_BASE_Y', baseYCm })}
          onDragLensPosition={(nextLensX, nextLensY) =>
            dispatchModeA({ type: 'DRAG_LENS_POSITION', nextLensX, nextLensY })
          }
          onDragScreenDistance={(d) => dispatchModeA({ type: 'SET_SCREEN_DISTANCE', screenDistanceCm: d })}
          onDragScreenOffsetY={(offsetYCm) => dispatchModeA({ type: 'SET_SCREEN_OFFSET_Y', offsetYCm })}
          onDragOccluderX={(xCm) => dispatchModeA({ type: 'SET_OCCLUDER_X', xCm })}
          onDragOccluderOffsetY={(offsetYCm) => dispatchModeA({ type: 'SET_OCCLUDER_OFFSET_Y', offsetYCm })}
          onRenderStatusChange={onRenderStatusChange}
        />

        {modeA.reversibilitySplitView && (
          <>
            <div
              style={{
                position: 'absolute',
                left: 0,
                right: 0,
                top: '50%',
                height: 2,
                background: 'rgba(56, 189, 248, 0.72)',
                pointerEvents: 'none',
                zIndex: 10,
              }}
            />
            <div
              style={{
                position: 'absolute',
                top: 'calc(50% + 8px)',
                left: 14,
                display: 'flex',
                alignItems: 'center',
                gap: 10,
                zIndex: 11,
              }}
            >
              <button
                type="button"
                aria-pressed={modeA.lowerReverseRays}
                onClick={() => dispatchModeA({ type: 'TOGGLE_LOWER_REVERSE_RAYS' })}
                title="切换逆向光路（像→物）"
                style={{
                  minHeight: 38,
                  padding: '4px 12px',
                  borderRadius: 8,
                  border: modeA.lowerReverseRays
                    ? '1px solid #fde047'
                    : '1px solid rgba(148,163,184,0.38)',
                  background: modeA.lowerReverseRays
                    ? 'rgba(234, 179, 8, 0.34)'
                    : 'rgba(30, 41, 59, 0.82)',
                  color: modeA.lowerReverseRays ? '#fef9c3' : '#e2e8f0',
                  fontSize: 16,
                  fontWeight: 700,
                  cursor: 'pointer',
                  whiteSpace: 'nowrap',
                  touchAction: 'manipulation',
                }}
              >
                逆向光路
              </button>
            </div>
          </>
        )}
      </div>

      {!modeA.reversibilitySplitView && renderBoundaryWarning()}

      {!modeA.reversibilitySplitView &&
        (modeA.occluderMode === 1 ||
          (modeA.sourceKind === 'candle' && !modeA.collimatedParallel && modeA.candleProbeEnabled)) && (
          <div
            style={{
              position: 'absolute',
              top: 18,
              right: overlayRightOffsetPx,
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'flex-end',
              gap: 10,
              pointerEvents: 'none',
              zIndex: 12,
            }}
          >
            {modeA.occluderMode === 1 && (
              <ModeAOccluderPill
                sourceKind={modeA.sourceKind}
                collimatedParallel={modeA.collimatedParallel}
                showBlindZone={modeA.showBlindZone}
                showUmbraZone={modeA.showUmbraZone}
                collapsed={occluderPanelCollapsed}
                onToggleShowBlindZone={() => dispatchModeA({ type: 'TOGGLE_BLIND_ZONE' })}
                onToggleShowUmbraZone={() => dispatchModeA({ type: 'TOGGLE_UMBRA_ZONE' })}
                onToggleCollapsed={onToggleOccluderPanelCollapsed}
              />
            )}
            {modeA.sourceKind === 'candle' &&
              !modeA.collimatedParallel &&
              modeA.candleProbeEnabled &&
              (() => {
                const probeYCm =
                  modeA.candleBaseYCm + modeA.waxHeightCm + modeA.candleProbeFrac * CANDLE_FLAME_HEIGHT_CM;
                const imageYCm =
                  derivedA.paraxial.signedMagnification !== null
                    ? modeA.lensOffsetYCm +
                      derivedA.paraxial.signedMagnification * (probeYCm - modeA.lensOffsetYCm)
                    : null;
                return (
                  <ModeACandleProbePill
                    probeFrac={modeA.candleProbeFrac}
                    probeYCm={probeYCm}
                    imageYCm={imageYCm}
                    imageType={derivedA.paraxial.imageType}
                    autoScan={modeA.candleProbeAutoScan}
                    onChangeProbeFrac={(frac) =>
                      dispatchModeA({ type: 'SET_CANDLE_PROBE_FRAC', frac, stopAutoScan: true })
                    }
                    onToggleAutoScan={() => dispatchModeA({ type: 'TOGGLE_CANDLE_PROBE_AUTO_SCAN' })}
                    onClose={() => dispatchModeA({ type: 'SET_CANDLE_PROBE_ENABLED', enabled: false })}
                  />
                );
              })()}
          </div>
        )}
    </>
  );
}
