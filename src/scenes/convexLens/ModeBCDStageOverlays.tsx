import { EYE_F_MAX_CM } from '../../domain/optics/humanEyeEngine';
import { computeLocus2DRays, sampleShape2DPoint, type LocusShape2D } from '../../domain/optics/locus2d';
import type { ModeBObjectImagingSummary, ParaxialImageSolution, SphereConjugateClassification } from '../../domain/optics/thinLens3d';
import type { ModeBObjectKind } from '../../render/optics/modeB3dImage';
import { Formula, Op, Var } from '../../ui/PhysMath';
import { SPHERE_SHORT_LABELS } from './constants';
import type { ModeBViewMode } from './ModeBPanel';

export interface ModeBRetinaMetrics {
  cocCm: number | null;
  imageDistCm: number | null;
  sharpnessPct: number;
  blurFactor: number;
  imageHeightCm: number | null;
  focusLabel: string;
  focusColor: string;
  accommodationFocalCm: number;
  atNearLimit: boolean;
  atFarLimit: boolean;
}

export interface ModeBStageOverlaysProps {
  modeBViewMode: ModeBViewMode;
  modeBObject: ModeBObjectKind;
  modeB2DShape: LocusShape2D;
  modeB2DPointT: number;
  modeBRetinaEnabled: boolean;
  modeBRetinaMetrics: ModeBRetinaMetrics;
  modeBNPrime: number;
  modeBImaging: ModeBObjectImagingSummary;
  sphereState: SphereConjugateClassification;
  focalLengthCm: number;
  objectDistanceCm: number;
  paraxial: ParaxialImageSolution;
  overlayRightOffsetPx: number;
}

export function ModeBStageOverlays({
  modeBViewMode,
  modeBObject,
  modeB2DShape,
  modeB2DPointT,
  modeBRetinaEnabled,
  modeBRetinaMetrics,
  modeBNPrime,
  modeBImaging,
  sphereState,
  focalLengthCm,
  objectDistanceCm,
  paraxial,
  overlayRightOffsetPx,
}: ModeBStageOverlaysProps) {
  return (
    <>
      {modeBViewMode === '3d' && modeBRetinaEnabled && (
        <div
          style={{
            position: 'absolute',
            right: overlayRightOffsetPx,
            top: 18,
            width: 632,
            color: '#f8fafc',
            zIndex: 11,
            pointerEvents: 'none',
            display: 'flex',
            flexDirection: 'row',
            alignItems: 'flex-start',
          }}
        >
          <div style={{ width: 168, flexShrink: 0, display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
            <div style={{ height: 26, fontSize: 17, fontWeight: 700, color: '#fed7aa', lineHeight: '26px', whiteSpace: 'nowrap' }}>
              {paraxial.imageType !== 'real'
                ? '视网膜（无实像）'
                : modeBImaging.regime === 'straddling-focus'
                  ? '视网膜（散焦/分裂）'
                  : '视网膜（倒立实像）'}
            </div>
            <div
              style={{
                width: 168,
                height: 168,
                borderRadius: 12,
                border: '2px solid rgba(251, 146, 60, 0.88)',
                boxSizing: 'border-box',
                pointerEvents: 'none',
              }}
            />
          </div>
          <div
            style={{
              width: 18,
              height: 190,
              flexShrink: 0,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              paddingTop: 22,
              color: '#7dd3fc',
              fontSize: 17,
              fontWeight: 800,
            }}
          >
            →
          </div>
          <div style={{ width: 168, flexShrink: 0, display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
            <div style={{ height: 26, fontSize: 17, fontWeight: 700, color: '#bae6fd', lineHeight: '26px', whiteSpace: 'nowrap' }}>
              {paraxial.imageType !== 'real'
                ? '大脑视觉（无清晰像）'
                : modeBImaging.regime === 'straddling-focus'
                  ? '大脑视觉（散焦）'
                  : '大脑视觉（正立还原）'}
            </div>
            <div
              style={{
                width: 168,
                height: 168,
                borderRadius: 12,
                border: '2px solid rgba(56, 189, 248, 0.88)',
                boxSizing: 'border-box',
                pointerEvents: 'none',
              }}
            />
          </div>
          <div
            style={{
              width: 266,
              flexShrink: 0,
              minHeight: 168,
              height: 168,
              marginLeft: 12,
              marginTop: 26,
              padding: '12px 14px',
              background: 'rgba(15, 23, 42, 0.92)',
              border: '1px solid rgba(251, 146, 60, 0.55)',
              borderRadius: 12,
              boxSizing: 'border-box',
              display: 'flex',
              flexDirection: 'column',
              justifyContent: 'space-between',
              gap: 6,
              fontSize: 16,
              color: '#cbd5e1',
              pointerEvents: 'auto',
              backdropFilter: 'blur(8px)',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6, height: 24 }}>
              <strong style={{ fontSize: 17, color: '#fed7aa', whiteSpace: 'nowrap' }}>视觉成像</strong>
              <span
                style={{
                  fontSize: 17,
                  fontWeight: 700,
                  fontVariantNumeric: 'tabular-nums',
                  color: modeBRetinaMetrics.sharpnessPct >= 85 ? '#4ade80' : '#fbbf24',
                  whiteSpace: 'nowrap',
                }}
              >
                清晰度 {modeBRetinaMetrics.sharpnessPct}%
              </span>
            </div>
            <div style={{ height: 24, lineHeight: '24px', fontSize: 16, fontWeight: 600, color: modeBRetinaMetrics.focusColor, whiteSpace: 'nowrap' }}>
              {modeBRetinaMetrics.focusLabel}
            </div>
            <div style={{ height: 22, lineHeight: '22px', fontVariantNumeric: 'tabular-nums', fontSize: 15, color: '#e2e8f0', whiteSpace: 'nowrap' }}>
              晶状体 <Formula><Var>f</Var><Op>=</Op>{modeBRetinaMetrics.accommodationFocalCm.toFixed(2)}</Formula> cm
              {modeBRetinaMetrics.atNearLimit
                ? '（近点极限）'
                : modeBRetinaMetrics.atFarLimit
                  ? '（放松极限）'
                  : ''}
            </div>
            <div style={{ height: 22, lineHeight: '22px', fontVariantNumeric: 'tabular-nums', fontSize: 15, color: '#cbd5e1', whiteSpace: 'nowrap' }}>
              像高：
              {modeBRetinaMetrics.imageHeightCm !== null
                ? `${modeBRetinaMetrics.imageHeightCm.toFixed(2)} cm`
                : '—'}
            </div>
            <div style={{ height: 22, lineHeight: '22px', fontVariantNumeric: 'tabular-nums', fontSize: 15, color: '#94a3b8', whiteSpace: 'nowrap' }}>
              视窗 Ø1.80 cm · 眼轴固定 2.27 cm
            </div>
          </div>
        </div>
      )}

      {modeBViewMode === '2d' ? (
        (() => {
          const pObj2D = sampleShape2DPoint(modeB2DShape, objectDistanceCm, modeB2DPointT);
          const rays2D = computeLocus2DRays(pObj2D, focalLengthCm, -45, 55);
          const circleLocusLabel: Record<typeof sphereState.state, string> = {
            1: '扁椭圆',
            2: '正圆',
            3: '长椭圆',
            4: '抛物线',
            5: '双曲线',
            6: '抛物线',
            7: '虚椭圆',
          };
          const shapeTitle =
            modeB2DShape === 'square'
              ? '正方形'
              : modeB2DShape === 'triangle'
                ? '等边三角形'
                : `圆 · ${circleLocusLabel[sphereState.state]}`;
          return (
            <div
              style={{
                position: 'absolute',
                top: 18,
                left: 22,
                display: 'flex',
                flexDirection: 'column',
                gap: 3,
                background: 'rgba(15, 23, 42, 0.88)',
                border: '1px solid rgba(56, 189, 248, 0.55)',
                borderRadius: 10,
                padding: '7px 14px',
                color: '#e2e8f0',
                fontVariantNumeric: 'tabular-nums',
                whiteSpace: 'nowrap',
                pointerEvents: 'none',
                zIndex: 10,
                backdropFilter: 'blur(8px)',
              }}
            >
              <div style={{ fontSize: 19, fontWeight: 700, color: '#bae6fd' }}>{shapeTitle}</div>
              <div style={{ fontSize: 19, fontWeight: 600 }}>
                {rays2D.imagePoint && rays2D.localMagnification !== null ? (
                  <>
                    {rays2D.imageType === 'virtual' ? '虚像 · ' : ''}
                    <Formula>
                      |<Var>m</Var>|<Op>=</Op>{Math.abs(rays2D.localMagnification).toFixed(2)}
                    </Formula>
                  </>
                ) : (
                  '焦面不成像'
                )}
              </div>
            </div>
          );
        })()
      ) : (
        <div
          style={{
            position: 'absolute',
            top: 18,
            left: 22,
            display: 'flex',
            flexDirection: 'column',
            gap: 3,
            background: 'rgba(15, 23, 42, 0.86)',
            border:
              modeBObject === 'sphere'
                ? '1px solid rgba(245, 158, 11, 0.6)'
                : '1px solid rgba(167, 139, 250, 0.55)',
            borderRadius: 10,
            padding: '7px 14px',
            color: '#e2e8f0',
            fontVariantNumeric: 'tabular-nums',
            whiteSpace: 'nowrap',
            pointerEvents: 'none',
            zIndex: 10,
            backdropFilter: 'blur(8px)',
          }}
        >
          {modeBObject === 'sphere' && (
            <div style={{ fontSize: 19, fontWeight: 700, color: '#fef3c7' }}>
              {modeBNPrime > 1 ? (
                <>
                  玻璃体 <Formula><Var>n′</Var><Op>=</Op>1.336</Formula> · {SPHERE_SHORT_LABELS[sphereState.state]}
                </>
              ) : (
                SPHERE_SHORT_LABELS[sphereState.state]
              )}
            </div>
          )}
          {modeBObject !== 'sphere' && modeBImaging.regime === 'straddling-focus' && (
            <div style={{ fontSize: 19, fontWeight: 700, color: '#fde68a' }}>
              横跨焦平面 · 右实像 + 左虚像分裂
            </div>
          )}
          <div style={{ fontSize: 19, fontWeight: 600 }}>
            {paraxial.imageDistanceCm !== null && paraxial.signedMagnification !== null ? (
              <>
                {modeBImaging.regime === 'virtual'
                  ? '虚像 · '
                  : modeBImaging.regime === 'straddling-focus'
                    ? '中心点 · '
                    : ''}
                <Formula>
                  |<Var>m</Var>|<Op>=</Op>{Math.abs(paraxial.signedMagnification).toFixed(2)}
                </Formula>
                {' · 轴向 '}
                <Formula>
                  |<Var sub="∥">m</Var>|<Op>=</Op>{(modeBNPrime * paraxial.signedMagnification ** 2).toFixed(2)}
                </Formula>
              </>
            ) : (
              '焦面附近 · 像趋无穷远'
            )}
          </div>
        </div>
      )}
    </>
  );
}

export interface SingleEyeStatusBadgeProps {
  eyePresetMode: string;
  exactGlassesFocalCm: number | null;
  eyeRefraction: { kind: string; correctionDiopters: number };
  eyeFocalLengthCm: number;
  eyeObjectAtInfinity: boolean;
  eyeObjectDistCm: number;
  retinalBlurRadiusCm: number;
}

export function SingleEyeStatusBadge({
  eyePresetMode,
  exactGlassesFocalCm,
  eyeRefraction,
  eyeFocalLengthCm,
  eyeObjectAtInfinity,
  eyeObjectDistCm,
  retinalBlurRadiusCm,
}: SingleEyeStatusBadgeProps) {
  return (
    <div
      style={{
        position: 'absolute',
        top: 18,
        left: 22,
        background: 'rgba(15, 23, 42, 0.86)',
        border: '1px solid rgba(74, 222, 128, 0.45)',
        borderRadius: 10,
        padding: '7px 14px',
        color: '#e2e8f0',
        fontSize: 19,
        fontWeight: 600,
        fontVariantNumeric: 'tabular-nums',
        pointerEvents: 'none',
        zIndex: 10,
        backdropFilter: 'blur(8px)',
      }}
    >
      {eyePresetMode === 'presbyopia'
        ? exactGlassesFocalCm !== null && exactGlassesFocalCm > 0
          ? `老花眼（当前物距约需 +${Math.round(10000 / exactGlassesFocalCm)} 度老花镜）`
          : '老花眼（当前物距无需老花镜）'
        : eyeRefraction.kind === 'emmetropia'
          ? '正常眼'
          : eyeRefraction.correctionDiopters === 0
            ? `${eyeRefraction.kind === 'myopia' ? '高度近视' : '高度远视'}（超常规镜片矫正范围）`
            : `${eyeRefraction.kind === 'myopia' ? '近视约 ' : '远视约 '}${Math.abs(eyeRefraction.correctionDiopters * 100).toFixed(0)} 度（看远）`}
      {' · '}
      {eyePresetMode === 'presbyopia'
        ? eyeObjectAtInfinity && Math.abs(eyeFocalLengthCm - EYE_F_MAX_CM) <= 0.01
          ? '睫状体放松 · 看远清晰'
          : '晶状体硬化调节不足'
        : eyeFocalLengthCm < EYE_F_MAX_CM - 0.01
          ? '睫状体收缩 · 晶状体变厚'
          : '睫状体放松 · 晶状体变薄'}
      {' · '}物距 {eyeObjectAtInfinity ? '∞' : `${eyeObjectDistCm} cm`}
      {' · '}光斑 {retinalBlurRadiusCm.toFixed(2)} cm
    </div>
  );
}
