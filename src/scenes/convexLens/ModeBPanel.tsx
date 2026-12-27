import { EYE_N_VITREOUS } from '../../domain/optics/humanEyeEngine';
import { MAX_OBJECT_DISTANCE_CM, SPHERE_MIN_U_CM, SPHERE_RADIUS_CM } from '../../domain/optics/presets';
import type { classifySphereConjugateState, getSpherePresetAvailability } from '../../domain/optics/thinLens3d';
import type { ModeBObjectKind, NezhaPoseId } from '../../render/optics/modeB3dImage';
import { BAR_DIVIDER_STYLE, DROPUP_PANEL_STYLE, NEZHA_POSE_META, SPHERE_SHORT_LABELS } from './constants';

export type ModeBDropupId = 'sphere' | 'nezha' | null;

export interface ModeBControlBarProps {
  modeBObject: ModeBObjectKind;
  modeBSectionCut: boolean;
  modeBRetinaEnabled: boolean;
  modeBNezhaPose: NezhaPoseId;
  modeBNezhaPlaying: boolean;
  focalLengthCm: number;
  sphereState: ReturnType<typeof classifySphereConjugateState>;
  sphereAvail: ReturnType<typeof getSpherePresetAvailability>;
  openMenu: ModeBDropupId;
  onToggleMenu: (menu: Exclude<ModeBDropupId, null>) => void;
  onCloseMenu: () => void;
  onChangeObject: (kind: ModeBObjectKind) => void;
  onToggleSectionCut: () => void;
  onToggleRetina: () => void;
  onChangeNezhaPose: (pose: NezhaPoseId) => void;
  onToggleNezhaPlaying: () => void;
  onChangeObjectDistanceCm: (u: number) => void;
}

/**
 * Context-sensitive bottom-bar groups for 立体物的像 (Mode B):
 *   Group 1: 立体物 | Group 2: 剖面 & 人眼 | Group 3: 专属预设（球面7态 / 哪吒招式）
 */
export function ModeBControlBarGroups(props: ModeBControlBarProps) {
  const {
    modeBObject,
    modeBSectionCut,
    modeBRetinaEnabled,
    modeBNezhaPose,
    modeBNezhaPlaying,
    focalLengthCm,
    sphereState,
    sphereAvail,
    openMenu,
    onToggleMenu,
    onCloseMenu,
    onChangeObject,
    onToggleSectionCut,
    onToggleRetina,
    onChangeNezhaPose,
    onToggleNezhaPlaying,
    onChangeObjectDistanceCm,
  } = props;

  const nPrime = focalLengthCm <= 2.2 ? EYE_N_VITREOUS : 1;
  const uSphereExact = focalLengthCm + Math.hypot(nPrime * focalLengthCm, SPHERE_RADIUS_CM);
  const uMidLong = 0.5 * (focalLengthCm + SPHERE_RADIUS_CM + uSphereExact);
  const uState1 = Math.min(MAX_OBJECT_DISTANCE_CM, Number((uSphereExact + 5).toFixed(1)));
  const uState7 = Number(
    Math.max(SPHERE_MIN_U_CM, 0.5 * (SPHERE_MIN_U_CM + (focalLengthCm - SPHERE_RADIUS_CM))).toFixed(2),
  );
  const spherePresets = [
    { s: 1 as const, u: uState1, label: SPHERE_SHORT_LABELS[1], ok: uState1 > uSphereExact + 0.01 },
    { s: 2 as const, u: Number(uSphereExact.toFixed(5)), label: SPHERE_SHORT_LABELS[2], ok: uSphereExact <= MAX_OBJECT_DISTANCE_CM },
    { s: 3 as const, u: Number(uMidLong.toFixed(2)), label: SPHERE_SHORT_LABELS[3], ok: true },
    { s: 4 as const, u: Number((focalLengthCm + SPHERE_RADIUS_CM).toFixed(4)), label: SPHERE_SHORT_LABELS[4], ok: true },
    { s: 5 as const, u: Number(Math.max(SPHERE_MIN_U_CM, focalLengthCm).toFixed(2)), label: SPHERE_SHORT_LABELS[5], ok: true },
    { s: 6 as const, u: Number((focalLengthCm - SPHERE_RADIUS_CM).toFixed(4)), label: SPHERE_SHORT_LABELS[6], ok: sphereAvail.state6Available },
    { s: 7 as const, u: uState7, label: SPHERE_SHORT_LABELS[7], ok: sphereAvail.state7Available },
  ];

  return (
    <>
      {/* Group 1: 3D Objects */}
      <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
        {(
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
              onClick={() => onChangeObject(k)}
              style={{
                minHeight: 40,
                padding: '0 13px',
                borderRadius: 8,
                border: active ? '1px solid #a78bfa' : '1px solid rgba(148,163,184,0.28)',
                background: active ? 'rgba(167,139,250,0.24)' : 'rgba(30,41,59,0.75)',
                color: '#f8fafc',
                cursor: 'pointer',
                fontSize: 15,
                fontWeight: active ? 700 : 500,
                whiteSpace: 'nowrap',
              }}
            >
              {lbl}
            </button>
          );
        })}
      </div>

      <div style={BAR_DIVIDER_STYLE} aria-hidden="true" />

      {/* Group 2: View Modes (Section Cut & Human Eye) */}
      <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
        <button
          type="button"
          onClick={onToggleSectionCut}
          style={{
            minHeight: 40,
            padding: '0 12px',
            borderRadius: 8,
            border: modeBSectionCut ? '1px solid #38bdf8' : '1px solid rgba(148,163,184,0.28)',
            background: modeBSectionCut ? 'rgba(56,189,248,0.24)' : 'rgba(30,41,59,0.75)',
            color: '#f8fafc',
            cursor: 'pointer',
            fontSize: 15,
            fontWeight: 600,
            whiteSpace: 'nowrap',
          }}
        >
          剖面：{modeBSectionCut ? '开' : '关'}
        </button>
        <button
          type="button"
          onClick={onToggleRetina}
          style={{
            minHeight: 40,
            padding: '0 14px',
            borderRadius: 8,
            border: modeBRetinaEnabled ? '1px solid #4ade80' : '1px solid rgba(74,222,128,0.45)',
            background: modeBRetinaEnabled ? 'rgba(74,222,128,0.24)' : 'rgba(30,41,59,0.75)',
            color: modeBRetinaEnabled ? '#dcfce7' : '#f8fafc',
            cursor: 'pointer',
            fontSize: 15,
            fontWeight: 600,
            whiteSpace: 'nowrap',
          }}
        >
          人眼：{modeBRetinaEnabled ? '开' : '关'}
        </button>
      </div>

      {/* Group 3: Context-sensitive Presets */}
      {modeBObject === 'sphere' && (
        <>
          <div style={BAR_DIVIDER_STYLE} aria-hidden="true" />
          <div style={{ position: 'relative' }}>
            <button
              type="button"
              aria-expanded={openMenu === 'sphere'}
              onClick={() => onToggleMenu('sphere')}
              style={{
                minHeight: 40,
                padding: '0 12px',
                borderRadius: 8,
                border: openMenu === 'sphere' ? '1px solid #f59e0b' : '1px solid rgba(245,158,11,0.55)',
                background: openMenu === 'sphere' ? 'rgba(245,158,11,0.28)' : 'rgba(245,158,11,0.16)',
                color: '#fef3c7',
                cursor: 'pointer',
                fontSize: 15,
                fontWeight: 600,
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
                        onChangeObjectDistanceCm(Math.max(SPHERE_MIN_U_CM, Math.min(MAX_OBJECT_DISTANCE_CM, item.u)));
                        onCloseMenu();
                      }}
                      style={{
                        minHeight: 38,
                        padding: '4px 10px',
                        borderRadius: 7,
                        border: active ? '1px solid #f59e0b' : '1px solid transparent',
                        background: active ? 'rgba(245,158,11,0.24)' : 'transparent',
                        color: item.ok ? '#f8fafc' : '#64748b',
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
        </>
      )}

      {modeBObject === 'nezha' && (
        <>
          <div style={BAR_DIVIDER_STYLE} aria-hidden="true" />
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <div style={{ position: 'relative' }}>
              <button
                type="button"
                aria-expanded={openMenu === 'nezha'}
                onClick={() => onToggleMenu('nezha')}
                style={{
                  minHeight: 40,
                  padding: '0 12px',
                  borderRadius: 8,
                  border: openMenu === 'nezha' ? '1px solid #fb923c' : '1px solid rgba(251,146,60,0.55)',
                  background: openMenu === 'nezha' ? 'rgba(251,146,60,0.28)' : 'rgba(251,146,60,0.16)',
                  color: '#ffedd5',
                  cursor: 'pointer',
                  fontSize: 15,
                  fontWeight: 600,
                  whiteSpace: 'nowrap',
                }}
              >
                招式：{NEZHA_POSE_META[modeBNezhaPose].label} ▴
              </button>
              {openMenu === 'nezha' && (
                <div style={{ ...DROPUP_PANEL_STYLE, minWidth: 236, borderColor: 'rgba(251,146,60,0.5)' }}>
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
                        <span style={{ fontSize: 15, color: active ? '#fed7aa' : '#94a3b8' }}>{meta.badge}</span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
            <button
              type="button"
              onClick={onToggleNezhaPlaying}
              style={{
                minHeight: 40,
                padding: '0 12px',
                borderRadius: 8,
                border: modeBNezhaPlaying ? '1px solid #4ade80' : '1px solid rgba(148,163,184,0.35)',
                background: modeBNezhaPlaying ? 'rgba(74,222,128,0.22)' : 'rgba(30,41,59,0.78)',
                color: modeBNezhaPlaying ? '#dcfce7' : '#e2e8f0',
                cursor: 'pointer',
                fontSize: 15,
                fontWeight: 600,
                whiteSpace: 'nowrap',
              }}
            >
              {modeBNezhaPlaying ? '⏸ 定格' : '▶ 演武'}
            </button>
          </div>
        </>
      )}

      <div style={BAR_DIVIDER_STYLE} aria-hidden="true" />
    </>
  );
}
