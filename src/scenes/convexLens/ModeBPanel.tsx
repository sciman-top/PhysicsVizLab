import { EYE_N_VITREOUS } from '../../domain/optics/humanEyeEngine';
import type { LocusShape2D } from '../../domain/optics/locus2d';
import { MAX_OBJECT_DISTANCE_CM, SPHERE_MIN_U_CM, SPHERE_RADIUS_CM } from '../../domain/optics/presets';
import type { classifySphereConjugateState, getSpherePresetAvailability } from '../../domain/optics/thinLens3d';
import type { ModeBObjectKind, NezhaPoseId } from '../../render/optics/modeB3dImage';
import { BAR_DIVIDER_STYLE, DROPUP_PANEL_STYLE, NEZHA_POSE_META, SPHERE_SHORT_LABELS } from './constants';

export type ModeBDropupId = 'sphere' | 'nezha' | null;
export type ModeBViewMode = '3d' | '2d';

export interface ModeBControlBarProps {
  section?: 'all' | 'left' | 'right';
  modeBViewMode: ModeBViewMode;
  modeB2DShape: LocusShape2D;
  modeB2DPlaying: boolean;
  modeB2DShowFullLocus: boolean;
  modeBObject: ModeBObjectKind;
  modeBRetinaEnabled: boolean;
  modeBNezhaPose: NezhaPoseId;
  modeBNezhaPlaying: boolean;
  focalLengthCm: number;
  minObjectDistanceCm: number;
  sphereState: ReturnType<typeof classifySphereConjugateState>;
  sphereAvail: ReturnType<typeof getSpherePresetAvailability>;
  openMenu: ModeBDropupId;
  onChangeViewMode: (view: ModeBViewMode) => void;
  onChange2DShape: (shape: LocusShape2D) => void;
  onToggle2DPlaying: () => void;
  onToggle2DFullLocus: () => void;
  onReset2DLocus: () => void;
  onToggleMenu: (menu: Exclude<ModeBDropupId, null>) => void;
  onCloseMenu: () => void;
  onChangeObject: (kind: ModeBObjectKind) => void;
  onToggleRetina: () => void;
  onChangeNezhaPose: (pose: NezhaPoseId) => void;
  onToggleNezhaPlaying: () => void;
  onChangeObjectDistanceCm: (u: number) => void;
}

/**
 * Context-sensitive bottom-bar groups for 立体物的像 (Mode B):
 *   View switch: 2D 光路过程 | 3D 立体像
 *   3D: 立体物 | 人眼视角 | 专属预设（球面7态 / 哪吒招式）
 *   2D: 平面图形（正方形/等边三角形/圆） | 发光点动画（播放/完整轨迹/重绘）
 */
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
  if (kind === 'nezha') return null;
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

export function ModeBControlBarGroups(props: ModeBControlBarProps) {
  const {
    section = 'all',
    modeBViewMode,
    modeB2DShape,
    modeB2DPlaying,
    modeB2DShowFullLocus,
    modeBObject,
    modeBRetinaEnabled,
    modeBNezhaPose,
    modeBNezhaPlaying,
    focalLengthCm,
    minObjectDistanceCm,
    sphereState,
    sphereAvail,
    openMenu,
    onChangeViewMode,
    onChange2DShape,
    onToggle2DPlaying,
    onToggle2DFullLocus,
    onReset2DLocus,
    onToggleMenu,
    onCloseMenu,
    onChangeObject,
    onToggleRetina,
    onChangeNezhaPose,
    onToggleNezhaPlaying,
    onChangeObjectDistanceCm,
  } = props;

  const showLeft = section === 'all' || section === 'left';
  const showRight = section === 'all' || section === 'right';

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

  // Fixed slot widths guarantee zero horizontal button shift across all Mode B view/object/preset clicks.
  const shape2DWidths: Record<LocusShape2D, number> = {
    circle: 78,
    square: 102,
    triangle: 124,
  };
  const object3DWidths: Record<ModeBObjectKind, number> = {
    sphere: 74,
    cube: 88,
    cone: 74,
    nezha: 62,
  };

  return (
    <>
      {showLeft && (
        <>
          {/* Fixed-width Slot 1: 2D 光路图 <-> 3D 立体像 */}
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
              border: modeBViewMode === '2d' ? '1px solid #38bdf8' : '1px solid #a78bfa',
              background: modeBViewMode === '2d' ? 'rgba(56,189,248,0.22)' : 'rgba(167,139,250,0.22)',
              color: modeBViewMode === '2d' ? '#e0f2fe' : '#f3e8ff',
              cursor: 'pointer',
              fontSize: 15,
              fontWeight: 700,
              textAlign: 'center',
              whiteSpace: 'nowrap',
            }}
          >
            {modeBViewMode === '2d' ? '2D 光路图 ⇄' : '3D 立体像 ⇄'}
          </button>

          <div style={BAR_DIVIDER_STYLE} aria-hidden="true" />

          {/* Fixed-width Slot 2 (316px): 2D shapes or 3D objects occupy identical horizontal footprint */}
          <div
            style={{
              width: 316,
              flexShrink: 0,
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 6,
            }}
          >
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
                        border: active ? '1px solid #4ade80' : '1px solid rgba(148,163,184,0.28)',
                        background: active ? 'rgba(74,222,128,0.22)' : 'rgba(30,41,59,0.75)',
                        color: active ? '#dcfce7' : '#f8fafc',
                        cursor: 'pointer',
                        fontSize: 15,
                        fontWeight: active ? 700 : 500,
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: 5,
                        whiteSpace: 'nowrap',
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
                    ['nezha', '哪吒'],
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
                        border: active ? '1px solid #a78bfa' : '1px solid rgba(148,163,184,0.28)',
                        background: active ? 'rgba(167,139,250,0.24)' : 'rgba(30,41,59,0.75)',
                        color: '#f8fafc',
                        cursor: 'pointer',
                        fontSize: 15,
                        fontWeight: active ? 700 : 500,
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: 5,
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {renderObject3DIcon(k)}
                      <span>{lbl}</span>
                    </button>
                  );
                })}
          </div>

          <div style={BAR_DIVIDER_STYLE} aria-hidden="true" />
        </>
      )}

      {showRight && (
        <>
          {/* Fixed-width Slot 4 (364px, left-aligned): contextual controls never push preceding buttons */}
          <div
            style={{
              width: 364,
              flexShrink: 0,
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'flex-start',
              gap: 8,
            }}
          >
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
                    border: modeB2DPlaying ? '1px solid #e879f9' : '1px solid rgba(148,163,184,0.35)',
                    background: modeB2DPlaying ? 'rgba(232,121,249,0.22)' : 'rgba(30,41,59,0.78)',
                    color: modeB2DPlaying ? '#fae8ff' : '#e2e8f0',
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
                    width: 124,
                    flexShrink: 0,
                    padding: '0 10px',
                    borderRadius: 8,
                    border: modeB2DShowFullLocus ? '1px solid #f87171' : '1px solid rgba(148,163,184,0.32)',
                    background: modeB2DShowFullLocus ? 'rgba(248,113,113,0.2)' : 'rgba(30,41,59,0.75)',
                    color: modeB2DShowFullLocus ? '#fee2e2' : '#cbd5e1',
                    cursor: 'pointer',
                    fontSize: 15,
                    fontWeight: 600,
                    textAlign: 'center',
                    whiteSpace: 'nowrap',
                  }}
                >
                  完整轨迹：{modeB2DShowFullLocus ? '开' : '关'}
                </button>
                <button
                  type="button"
                  onClick={onReset2DLocus}
                  style={{
                    minHeight: 40,
                    width: 68,
                    flexShrink: 0,
                    padding: '0 10px',
                    borderRadius: 8,
                    border: '1px solid rgba(148,163,184,0.32)',
                    background: 'rgba(30,41,59,0.75)',
                    color: '#f8fafc',
                    cursor: 'pointer',
                    fontSize: 15,
                    fontWeight: 600,
                    textAlign: 'center',
                    whiteSpace: 'nowrap',
                  }}
                >
                  重绘
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  aria-pressed={modeBRetinaEnabled}
                  onClick={onToggleRetina}
                  title="切换为约化眼焦距（f = 1.7 cm）并开启视网膜与大脑视觉对比窗"
                  style={{
                    minHeight: 40,
                    width: 124,
                    flexShrink: 0,
                    padding: '0 10px',
                    borderRadius: 8,
                    border: modeBRetinaEnabled ? '1px solid #4ade80' : '1px solid rgba(148,163,184,0.42)',
                    background: modeBRetinaEnabled ? 'rgba(74,222,128,0.24)' : 'rgba(30,41,59,0.88)',
                    color: modeBRetinaEnabled ? '#dcfce7' : '#f8fafc',
                    cursor: 'pointer',
                    fontSize: 15,
                    fontWeight: 600,
                    textAlign: 'center',
                    whiteSpace: 'nowrap',
                  }}
                >
                  人眼视角：{modeBRetinaEnabled ? '开' : '关'}
                </button>

                {modeBObject === 'sphere' && (
                  <div style={{ position: 'relative', flexShrink: 0 }}>
                    <button
                      type="button"
                      aria-expanded={openMenu === 'sphere'}
                      onClick={() => onToggleMenu('sphere')}
                      style={{
                        minHeight: 40,
                        width: 148,
                        padding: '0 10px',
                        borderRadius: 8,
                        border: openMenu === 'sphere' ? '1px solid #f59e0b' : '1px solid rgba(148,163,184,0.42)',
                        background: openMenu === 'sphere' ? 'rgba(245,158,11,0.28)' : 'rgba(30,41,59,0.88)',
                        color: openMenu === 'sphere' ? '#fef3c7' : '#f1f5f9',
                        cursor: 'pointer',
                        fontSize: 15,
                        fontWeight: 600,
                        textAlign: 'center',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {SPHERE_SHORT_LABELS[sphereState.state]} ▴
                    </button>
                    {openMenu === 'sphere' && (
                      <div style={{ ...DROPUP_PANEL_STYLE, minWidth: 162, borderColor: 'rgba(245,158,11,0.5)' }}>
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
                                  ? '1px solid #f59e0b'
                                  : item.ok
                                    ? '1px solid transparent'
                                    : '1px dashed rgba(148,163,184,0.42)',
                                background: active ? 'rgba(245,158,11,0.24)' : 'transparent',
                                color: item.ok ? '#f8fafc' : '#cbd5e1',
                                opacity: item.ok ? 1 : 0.72,
                                cursor: item.ok ? 'pointer' : 'not-allowed',
                                fontSize: 15,
                                fontWeight: active ? 700 : 500,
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

                {modeBObject === 'nezha' && (
                  <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                    <div style={{ position: 'relative' }}>
                      <button
                        type="button"
                        aria-expanded={openMenu === 'nezha'}
                        onClick={() => onToggleMenu('nezha')}
                        style={{
                          minHeight: 40,
                          width: 148,
                          padding: '0 10px',
                          borderRadius: 8,
                          border: openMenu === 'nezha' ? '1px solid #fb923c' : '1px solid rgba(148,163,184,0.42)',
                          background: openMenu === 'nezha' ? 'rgba(251,146,60,0.28)' : 'rgba(30,41,59,0.88)',
                          color: openMenu === 'nezha' ? '#ffedd5' : '#f1f5f9',
                          cursor: 'pointer',
                          fontSize: 15,
                          fontWeight: 600,
                          textAlign: 'center',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        招式：{NEZHA_POSE_META[modeBNezhaPose].label} ▴
                      </button>
                      {openMenu === 'nezha' && (
                        <div style={{ ...DROPUP_PANEL_STYLE, right: 0, left: 'auto', minWidth: 236, borderColor: 'rgba(251,146,60,0.5)' }}>
                          {(['stance', 'thrust', 'crane', 'flourish'] as const).map((poseId) => {
                            const meta = NEZHA_POSE_META[poseId];
                            const active = modeBNezhaPose === poseId;
                            return (
                              <button
                                key={poseId}
                                type="button"
                                title={meta.tip}
                                onClick={() => {
                                  onChangeNezhaPose(poseId);
                                  onCloseMenu();
                                }}
                                style={{
                                  minHeight: 38,
                                  padding: '4px 10px',
                                  borderRadius: 7,
                                  border: active ? '1px solid #fb923c' : '1px solid transparent',
                                  background: active ? 'rgba(251,146,60,0.24)' : 'transparent',
                                  color: '#f8fafc',
                                  cursor: 'pointer',
                                  display: 'flex',
                                  justifyContent: 'space-between',
                                  alignItems: 'center',
                                  gap: 10,
                                  fontSize: 15,
                                  whiteSpace: 'nowrap',
                                }}
                              >
                                <strong style={{ fontWeight: active ? 700 : 600 }}>{meta.label}</strong>
                                <span style={{ fontSize: 15, color: active ? '#fed7aa' : '#cbd5e1' }}>{meta.badge}</span>
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                    <button
                      type="button"
                      aria-pressed={modeBNezhaPlaying}
                      onClick={onToggleNezhaPlaying}
                      style={{
                        minHeight: 40,
                        width: 88,
                        padding: '0 10px',
                        borderRadius: 8,
                        border: modeBNezhaPlaying ? '1px solid #4ade80' : '1px solid rgba(148,163,184,0.35)',
                        background: modeBNezhaPlaying ? 'rgba(74,222,128,0.22)' : 'rgba(30,41,59,0.78)',
                        color: modeBNezhaPlaying ? '#dcfce7' : '#e2e8f0',
                        cursor: 'pointer',
                        fontSize: 15,
                        fontWeight: 600,
                        textAlign: 'center',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {modeBNezhaPlaying ? '⏸ 定格' : '▶ 演武'}
                    </button>
                  </div>
                )}
              </>
            )}
          </div>
          <div style={BAR_DIVIDER_STYLE} aria-hidden="true" />
        </>
      )}
    </>
  );
}
