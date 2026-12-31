import { UI_CLASSROOM } from '../../design/tokens';
import { EYE_N_VITREOUS } from '../../domain/optics/humanEyeEngine';
import type { LocusShape2D } from '../../domain/optics/locus2d';
import { MAX_OBJECT_DISTANCE_CM, SPHERE_MIN_U_CM, SPHERE_RADIUS_CM } from '../../domain/optics/presets';
import type { classifySphereConjugateState, getSpherePresetAvailability } from '../../domain/optics/thinLens3d';
import type { ModeBObjectKind } from '../../render/optics/modeB3dImage';
import { BAR_DIVIDER_STYLE, ctrlButtonStyle, DROPUP_PANEL_STYLE, SPHERE_SHORT_LABELS } from './constants';

export type ModeBDropupId = 'sphere' | null;
export type ModeBViewMode = '3d' | '2d';

export interface ModeBControlBarProps {
  modeBViewMode: ModeBViewMode;
  modeBRetinaEnabled: boolean;
  modeB2DShape: LocusShape2D;
  modeB2DPlaying: boolean;
  modeB2DShowFullLocus: boolean;
  modeBObject: ModeBObjectKind;
  focalLengthCm: number;
  minObjectDistanceCm: number;
  sphereState: ReturnType<typeof classifySphereConjugateState>;
  sphereAvail: ReturnType<typeof getSpherePresetAvailability>;
  openMenu: ModeBDropupId;
  onChangeViewMode: (view: ModeBViewMode) => void;
  onToggleRetina: () => void;
  onChange2DShape: (shape: LocusShape2D) => void;
  onChangeObject: (kind: ModeBObjectKind) => void;
  onToggle2DPlaying: () => void;
  onToggle2DFullLocus: () => void;
  onReset2DLocus: () => void;
  onToggleMenu: (menu: Exclude<ModeBDropupId, null>) => void;
  onCloseMenu: () => void;
  onChangeObjectDistanceCm: (u: number) => void;
}

function renderShape2DIcon(shape: LocusShape2D) {
  return (
    <svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true" style={{ flexShrink: 0 }}>
      {shape === 'circle' && (
        <circle cx="8" cy="8" r="5.6" stroke="currentColor" strokeWidth="1.6" />
      )}
      {shape === 'square' && (
        <rect x="2.6" y="2.6" width="10.8" height="10.8" rx="1" stroke="currentColor" strokeWidth="1.6" />
      )}
      {shape === 'triangle' && (
        <polygon points="8,2.2 14,13.2 2,13.2" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
      )}
    </svg>
  );
}

function renderObject3DIcon(kind: ModeBObjectKind) {
  return (
    <svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true" style={{ flexShrink: 0 }}>
      {kind === 'sphere' && (
        <>
          <circle cx="8" cy="8" r="5.8" stroke="currentColor" strokeWidth="1.5" />
          <ellipse cx="8" cy="8" rx="5.8" ry="2.2" stroke="currentColor" strokeWidth="1.1" opacity="0.75" />
        </>
      )}
      {kind === 'cube' && (
        <>
          <polygon points="8,1.8 13.4,4.8 13.4,11.2 8,14.2 2.6,11.2 2.6,4.8" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
          <path d="M2.6 4.8 L8 7.8 L13.4 4.8 M8 7.8 L8 14.2" stroke="currentColor" strokeWidth="1.2" opacity="0.8" />
        </>
      )}
      {kind === 'cone' && (
        <>
          <path d="M8 2.2 L13.4 11.8 M8 2.2 L2.6 11.8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
          <ellipse cx="8" cy="11.8" rx="5.4" ry="2.0" stroke="currentColor" strokeWidth="1.4" />
        </>
      )}
    </svg>
  );
}

/**
 * Mode B bottom-bar demonstration controls:
 *   2D/3D 切换 | 人眼视角 | 图形/物体 | 播放/完整轨迹/重绘 或 球面7态
 */
export function ModeBControlBarGroups(props: ModeBControlBarProps) {
  const {
    modeBViewMode,
    modeBRetinaEnabled,
    modeB2DShape,
    modeB2DPlaying,
    modeB2DShowFullLocus,
    modeBObject,
    focalLengthCm,
    minObjectDistanceCm,
    sphereState,
    sphereAvail,
    openMenu,
    onChangeViewMode,
    onToggleRetina,
    onChange2DShape,
    onChangeObject,
    onToggle2DPlaying,
    onToggle2DFullLocus,
    onReset2DLocus,
    onToggleMenu,
    onCloseMenu,
    onChangeObjectDistanceCm,
  } = props;
  const retinaDisabled = modeBViewMode === '2d';

  const shape2DWidths: Record<LocusShape2D, number> = {
    circle: 78,
    square: 102,
    triangle: 124,
  };
  const object3DWidths: Record<ModeBObjectKind, number> = {
    sphere: 96,
    cube: 108,
    cone: 96,
  };

  const nPrime = focalLengthCm <= 2.2 ? EYE_N_VITREOUS : 1;
  const uSphereExact = focalLengthCm + Math.hypot(nPrime * focalLengthCm, SPHERE_RADIUS_CM);
  const uMidLong = 0.5 * (focalLengthCm + SPHERE_RADIUS_CM + uSphereExact);
  const uState1 = Math.min(MAX_OBJECT_DISTANCE_CM, Number((uSphereExact + 5).toFixed(1)));
  const uState7 = Number(
    Math.max(SPHERE_MIN_U_CM, 0.5 * (SPHERE_MIN_U_CM + (focalLengthCm - SPHERE_RADIUS_CM))).toFixed(2),
  );
  const spherePresets = [
    { s: 1 as const, u: uState1, label: SPHERE_SHORT_LABELS[1], ok: uState1 > uSphereExact + 0.01 && uState1 >= minObjectDistanceCm },
    { s: 2 as const, u: Number(uSphereExact.toFixed(5)), label: SPHERE_SHORT_LABELS[2], ok: uSphereExact <= MAX_OBJECT_DISTANCE_CM && uSphereExact >= minObjectDistanceCm },
    { s: 3 as const, u: Number(uMidLong.toFixed(2)), label: SPHERE_SHORT_LABELS[3], ok: uMidLong >= minObjectDistanceCm },
    { s: 4 as const, u: Number((focalLengthCm + SPHERE_RADIUS_CM).toFixed(4)), label: SPHERE_SHORT_LABELS[4], ok: focalLengthCm + SPHERE_RADIUS_CM >= minObjectDistanceCm },
    { s: 5 as const, u: Number(Math.max(SPHERE_MIN_U_CM, focalLengthCm).toFixed(2)), label: SPHERE_SHORT_LABELS[5], ok: Math.max(SPHERE_MIN_U_CM, focalLengthCm) >= minObjectDistanceCm },
    { s: 6 as const, u: Number((focalLengthCm - SPHERE_RADIUS_CM).toFixed(4)), label: SPHERE_SHORT_LABELS[6], ok: sphereAvail.state6Available && focalLengthCm - SPHERE_RADIUS_CM >= minObjectDistanceCm },
    { s: 7 as const, u: uState7, label: SPHERE_SHORT_LABELS[7], ok: sphereAvail.state7Available && uState7 >= minObjectDistanceCm },
  ];

  return (
    <div
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 8,
        flexWrap: 'nowrap',
      }}
    >
      <div style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 6, width: 316, flexShrink: 0 }}>
        <button
          type="button"
          aria-pressed={modeBViewMode === '3d'}
          title={modeBViewMode === '2d' ? '点击切换至 3D 立体像' : '点击切换至 2D 光路图'}
          onClick={() => onChangeViewMode(modeBViewMode === '2d' ? '3d' : '2d')}
          style={{
            minHeight: 40,
            width: 128,
            flexShrink: 0,
            padding: '0 10px',
            borderRadius: 8,
            border: '1px solid #38bdf8',
            background: 'rgba(56,189,248,0.24)',
            color: '#e0f2fe',
            cursor: 'pointer',
            fontSize: 15,
            fontWeight: 700,
            textAlign: 'center',
            whiteSpace: 'nowrap',
            touchAction: 'manipulation',
          }}
        >
          {modeBViewMode === '2d' ? '2D 光路图 ⇄' : '3D 立体像 ⇄'}
        </button>
        <button
          type="button"
          disabled={retinaDisabled}
          aria-pressed={!retinaDisabled && modeBRetinaEnabled}
          onClick={onToggleRetina}
          title={
            retinaDisabled
              ? '切换至 3D 立体像后可开启人眼视角对比窗'
              : '切换为约化眼焦距（f = 1.7 cm）并开启视网膜与大脑视觉对比窗'
          }
          style={{
            ...ctrlButtonStyle({ active: !retinaDisabled && modeBRetinaEnabled, disabled: retinaDisabled, minHeight: 40 }),
            width: 96,
            flexShrink: 0,
            padding: '0 10px',
            fontSize: 15,
            textAlign: 'center',
            whiteSpace: 'nowrap',
            touchAction: 'manipulation',
          }}
        >
          人眼视角
        </button>
      </div>

      <div style={BAR_DIVIDER_STYLE} aria-hidden="true" />

      <div style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 6, width: 316, flexShrink: 0 }}>
        {modeBViewMode === '2d'
          ? (
              [
                ['circle', '圆'],
                ['square', '正方形'],
                ['triangle', '等边三角形'],
              ] as const
            ).map(([shapeId, lbl]) => {
              const active = modeB2DShape === shapeId;
              return (
                <button
                  key={shapeId}
                  type="button"
                  aria-pressed={active}
                  onClick={() => onChange2DShape(shapeId)}
                  style={{
                    minHeight: 40,
                    width: shape2DWidths[shapeId],
                    flexShrink: 0,
                    padding: '0 8px',
                    borderRadius: 8,
                    border: active ? '1px solid #38bdf8' : '1px solid rgba(148,163,184,0.34)',
                    background: active ? 'rgba(56,189,248,0.24)' : 'rgba(30,41,59,0.82)',
                    color: active ? '#e0f2fe' : '#f1f5f9',
                    cursor: 'pointer',
                    fontSize: 15,
                    fontWeight: active ? 700 : 500,
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 5,
                    whiteSpace: 'nowrap',
                    touchAction: 'manipulation',
                  }}
                >
                  {renderShape2DIcon(shapeId)}
                  <span>{lbl}</span>
                </button>
              );
            })
          : (
              [
                ['sphere', '足球'],
                ['cube', '正方体'],
                ['cone', '圆锥'],
              ] as const
            ).map(([k, lbl]) => {
              const active = modeBObject === k;
              return (
                <button
                  key={k}
                  type="button"
                  aria-pressed={active}
                  onClick={() => onChangeObject(k)}
                  style={{
                    minHeight: 40,
                    width: object3DWidths[k],
                    flexShrink: 0,
                    padding: '0 6px',
                    borderRadius: 8,
                    border: active ? '1px solid #38bdf8' : '1px solid rgba(148,163,184,0.34)',
                    background: active ? 'rgba(56,189,248,0.24)' : 'rgba(30,41,59,0.82)',
                    color: active ? '#e0f2fe' : '#f1f5f9',
                    cursor: 'pointer',
                    fontSize: 15,
                    fontWeight: active ? 700 : 500,
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 5,
                    whiteSpace: 'nowrap',
                    touchAction: 'manipulation',
                  }}
                >
                  {renderObject3DIcon(k)}
                  <span>{lbl}</span>
                </button>
              );
            })}
      </div>

      <div style={BAR_DIVIDER_STYLE} aria-hidden="true" />

      <div style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'flex-start', gap: 8, width: 272, flexShrink: 0 }}>
      {modeBViewMode === '2d' ? (
        <>
          <button
            type="button"
            aria-pressed={modeB2DPlaying}
            onClick={onToggle2DPlaying}
            style={{
              minHeight: 40,
              width: 92,
              flexShrink: 0,
              padding: '0 10px',
              borderRadius: 8,
              border: modeB2DPlaying ? '1px solid #38bdf8' : '1px solid rgba(148,163,184,0.34)',
              background: modeB2DPlaying ? 'rgba(56,189,248,0.24)' : 'rgba(30,41,59,0.82)',
              color: modeB2DPlaying ? '#e0f2fe' : '#f1f5f9',
              cursor: 'pointer',
              fontSize: 15,
              fontWeight: 600,
              textAlign: 'center',
              whiteSpace: 'nowrap',
            }}
          >
            {modeB2DPlaying ? '⏸ 暂停' : '▶ 播放'}
          </button>
          <button
            type="button"
            aria-pressed={modeB2DShowFullLocus}
            onClick={onToggle2DFullLocus}
            style={{
              minHeight: 40,
              width: 96,
              flexShrink: 0,
              padding: '0 10px',
              borderRadius: 8,
              border: modeB2DShowFullLocus ? '1px solid #38bdf8' : '1px solid rgba(148,163,184,0.34)',
              background: modeB2DShowFullLocus ? 'rgba(56,189,248,0.24)' : 'rgba(30,41,59,0.82)',
              color: modeB2DShowFullLocus ? '#e0f2fe' : '#f1f5f9',
              cursor: 'pointer',
              fontSize: 15,
              fontWeight: 600,
              textAlign: 'center',
              whiteSpace: 'nowrap',
            }}
          >
            完整轨迹
          </button>
          <button
            type="button"
            onClick={onReset2DLocus}
            style={{
              ...ctrlButtonStyle({ minHeight: 40 }),
              width: 68,
              flexShrink: 0,
              padding: '0 10px',
              fontSize: 15,
              textAlign: 'center',
              whiteSpace: 'nowrap',
            }}
          >
            重绘
          </button>
        </>
      ) : (
        <div
          data-menu-id="sphere"
          style={{
            position: 'relative',
            flexShrink: 0,
            visibility: modeBObject === 'sphere' ? 'visible' : 'hidden',
            pointerEvents: modeBObject === 'sphere' ? 'auto' : 'none',
          }}
          aria-hidden={modeBObject !== 'sphere'}
        >
          <button
            type="button"
            disabled={modeBObject !== 'sphere'}
            aria-expanded={modeBObject === 'sphere' && openMenu === 'sphere'}
            onClick={() => onToggleMenu('sphere')}
            style={{
              ...ctrlButtonStyle({ active: openMenu === 'sphere', minHeight: 40 }),
              width: 152,
              padding: '0 10px',
              fontSize: 15,
              textAlign: 'center',
              whiteSpace: 'nowrap',
            }}
          >
            {SPHERE_SHORT_LABELS[sphereState.state]} ▴
          </button>
          {modeBObject === 'sphere' && openMenu === 'sphere' && (
            <div style={{ ...DROPUP_PANEL_STYLE, minWidth: 162, borderColor: 'rgba(56,189,248,0.48)' }}>
              {spherePresets.map((item) => {
                const active = sphereState.state === item.s;
                return (
                  <button
                    key={item.s}
                    type="button"
                    disabled={!item.ok}
                    onClick={() => {
                      onChangeObjectDistanceCm(Math.max(minObjectDistanceCm, Math.min(MAX_OBJECT_DISTANCE_CM, item.u)));
                      onCloseMenu();
                    }}
                    style={{
                      minHeight: 38,
                      padding: '4px 10px',
                      borderRadius: 7,
                      border: active
                        ? '1px solid #38bdf8'
                        : item.ok
                          ? '1px solid transparent'
                          : `1px dashed ${UI_CLASSROOM.disabledBorder}`,
                      background: active ? 'rgba(56,189,248,0.24)' : 'transparent',
                      color: item.ok ? '#f8fafc' : UI_CLASSROOM.disabledText,
                      opacity: 1,
                      cursor: item.ok ? 'pointer' : 'not-allowed',
                      fontSize: 15,
                      fontWeight: active ? 700 : item.ok ? 500 : 600,
                      textAlign: 'left',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {item.label}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}
      </div>
    </div>
  );
}
