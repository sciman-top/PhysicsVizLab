import type { CSSProperties } from 'react';
import { UI_CLASSROOM } from '../../design/tokens';
import type { RayDisplayLevel, SourceKind } from '../../domain/optics/presets';
import type { OpticalMaterialId } from '../../domain/optics/snellThickLens';
import type { SphereConjugateStateId } from '../../domain/optics/thinLens3d';

export const SPHERE_SHORT_LABELS: Record<SphereConjugateStateId, string> = {
  1: '扁椭球',
  2: '严格球面',
  3: '长椭球',
  4: '右抛物面',
  5: '双叶双曲面',
  6: '左抛物面',
  7: '焦内虚椭球',
};

export const BAR_DIVIDER_STYLE: CSSProperties = {
  width: 1,
  height: 24,
  background: UI_CLASSROOM.borderSubtle,
  flexShrink: 0,
};

/**
 * Tier-1 unified button visual tokens (sky-blue #38bdf8 primary accent).
 * Used for topbar, bottombar, dropdown/dropup items, and secondary controls inside floating cards.
 */
export function ctrlButtonStyle(opts: {
  active?: boolean;
  disabled?: boolean;
  suppressed?: boolean;
  minHeight?: number;
  menuItem?: boolean;
} = {}): CSSProperties {
  const { active = false, disabled = false, suppressed = false, minHeight = 38, menuItem = false } = opts;
  if (disabled) {
    return {
      minHeight,
      borderRadius: menuItem ? 7 : 8,
      border: '1px dashed var(--pvl-disabled-border)',
      background: menuItem ? 'transparent' : 'var(--pvl-disabled-bg)',
      color: 'var(--pvl-disabled-text)',
      opacity: 1,
      cursor: 'not-allowed',
      fontWeight: 600,
    };
  }
  if (suppressed) {
    return {
      minHeight,
      borderRadius: menuItem ? 7 : 8,
      border: '1px dashed var(--pvl-control-active-border)',
      background: 'var(--pvl-control-active-bg)',
      color: 'var(--pvl-control-active-text)',
      opacity: 0.78,
      cursor: 'pointer',
      fontWeight: 600,
    };
  }
  if (active) {
    return {
      minHeight,
      borderRadius: menuItem ? 7 : 8,
      border: '1px solid var(--pvl-control-active-border)',
      background: 'var(--pvl-control-active-bg)',
      color: 'var(--pvl-control-active-text)',
      opacity: 1,
      cursor: 'pointer',
      fontWeight: 700,
    };
  }
  return {
    minHeight,
    borderRadius: menuItem ? 7 : 8,
    border: menuItem ? '1px solid transparent' : '1px solid var(--pvl-control-border)',
    background: menuItem ? 'transparent' : 'var(--pvl-control-bg)',
    color: 'var(--pvl-control-text)',
    opacity: 1,
    cursor: 'pointer',
    fontWeight: 600,
  };
}

/**
 * Tier-2 contextual stage CTA pill tokens (amber-gold #facc15).
 * Reserved exclusively for special situational triggers floating on the 3D stage:
 *   - 移动火焰的发光点 / 自动调节 / 眼球特写 / 逆向光路
 * Falls back to muted dashed style when disabled so inactive controls never compete for attention.
 */
export function stageCtaPillStyle(opts: {
  active?: boolean;
  disabled?: boolean;
} = {}): CSSProperties {
  const { active = false, disabled = false } = opts;
  if (disabled) {
    return {
      minHeight: 40,
      padding: '0 15px',
      borderRadius: 999,
      border: `1.5px dashed ${UI_CLASSROOM.disabledBorder}`,
      background: UI_CLASSROOM.disabledBg,
      color: UI_CLASSROOM.disabledText,
      cursor: 'not-allowed',
      opacity: 1,
      fontSize: 16,
      fontWeight: 600,
      backdropFilter: 'blur(6px)',
      touchAction: 'manipulation',
      whiteSpace: 'nowrap',
    };
  }
  return {
    minHeight: 40,
    padding: '0 15px',
    borderRadius: 999,
    border: active ? '1.5px solid #facc15' : '1.5px solid rgba(250, 204, 21, 0.85)',
    background: active ? 'rgba(250, 204, 21, 0.24)' : 'var(--pvl-pill-bg)',
    color: active ? '#fef9c3' : 'var(--pvl-pill-accent)',
    cursor: 'pointer',
    opacity: 1,
    fontSize: 16,
    fontWeight: 700,
    boxShadow: active
      ? '0 0 0 1px rgba(250, 204, 21, 0.2), 0 4px 14px rgba(0, 0, 0, 0.3)'
      : '0 3px 10px rgba(0, 0, 0, 0.26)',
    backdropFilter: 'blur(6px)',
    touchAction: 'manipulation',
    whiteSpace: 'nowrap',
  };
}

export const DROPUP_PANEL_STYLE: CSSProperties = {
  position: 'absolute',
  bottom: 'calc(100% + 8px)',
  left: 0,
  minWidth: 164,
  background: 'var(--pvl-menu-bg)',
  backdropFilter: 'blur(12px)',
  border: '1px solid var(--pvl-menu-border)',
  borderRadius: 10,
  padding: 6,
  display: 'flex',
  flexDirection: 'column',
  gap: 4,
  zIndex: 30,
  boxShadow: 'var(--pvl-menu-shadow)',
};

export const DROPDOWN_PANEL_STYLE: CSSProperties = {
  position: 'absolute',
  top: 'calc(100% + 8px)',
  left: 0,
  minWidth: 164,
  background: 'var(--pvl-menu-bg)',
  backdropFilter: 'blur(12px)',
  border: '1px solid var(--pvl-menu-border)',
  borderRadius: 10,
  padding: 6,
  display: 'flex',
  flexDirection: 'column',
  gap: 4,
  zIndex: 40,
  boxShadow: 'var(--pvl-menu-shadow)',
};

export const RAY_LEVEL_LABELS: Record<RayDisplayLevel, string> = {
  0: '无线（隐藏光线）',
  1: '二线（两条特殊光线）',
  2: '三线（三条特殊光线）',
  3: '体积光锥',
  4: '特殊光线 + 光锥',
  5: '五线（五条等距光线）',
};

export const TYPICAL_FOCAL_LENGTHS_CM = [5, 8, 10, 12, 15, 20] as const;

export const THICK_LENS_MATERIAL_META: Record<OpticalMaterialId, { shortCn: string; tip: string }> = {
  'N-BK7': { shortCn: '冕牌玻璃', tip: 'N-BK7 冕牌光学玻璃（低色散，常作标准正透镜）' },
  'N-SF11': { shortCn: '重火石玻璃', tip: 'N-SF11 重火石玻璃（高折射率、强色散，色差更明显）' },
  PMMA: { shortCn: '有机玻璃', tip: 'PMMA 光学有机玻璃（轻质塑料镜片）' },
  WATER_20C: { shortCn: '20℃ 纯水', tip: '20℃ 纯水折射介质' },
};

export const SOURCE_LABELS: Record<SourceKind, string> = {
  'f-led': 'F-LED 灯板',
  candle: '蜡烛',
  'point-bulb': '点光源',
  'uniform-disk': '均匀背光屏',
};

/**
 * Default classroom framing for "眼观实像" (Eye Viewing Convex Lens):
 *   f = 10 cm, u = 20 cm (2F default, real image S' at +20 cm),
 *   eye initially at x = 44 cm (clearly viewing inverted real image),
 *   so the teacher can freely drag either the object or the eye along the optical rail.
 */
export const EYE_VIEW_DEFAULT_F_CM = 10;
export const EYE_VIEW_DEFAULT_U_CM = 20;
export const EYE_VIEW_MIN_U_CM = 4;
export const EYE_VIEW_MAX_U_CM = 35;
export const EYE_VIEW_DEFAULT_EYE_X_CM = 44;
export const EYE_VIEW_DEFAULT_GLASSES_F_CM = -16.67;
