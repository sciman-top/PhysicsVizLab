import type { CSSProperties } from 'react';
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
  background: 'rgba(148, 163, 184, 0.3)',
  flexShrink: 0,
};

export const DROPUP_PANEL_STYLE: CSSProperties = {
  position: 'absolute',
  bottom: 'calc(100% + 8px)',
  left: 0,
  minWidth: 164,
  background: 'rgba(11, 17, 30, 0.94)',
  backdropFilter: 'blur(12px)',
  border: '1px solid rgba(56, 189, 248, 0.42)',
  borderRadius: 10,
  padding: 6,
  display: 'flex',
  flexDirection: 'column',
  gap: 4,
  zIndex: 30,
  boxShadow: '0 12px 32px rgba(0, 0, 0, 0.56)',
};

export const DROPDOWN_PANEL_STYLE: CSSProperties = {
  position: 'absolute',
  top: 'calc(100% + 8px)',
  left: 0,
  minWidth: 164,
  background: 'rgba(11, 17, 30, 0.96)',
  backdropFilter: 'blur(12px)',
  border: '1px solid rgba(56, 189, 248, 0.42)',
  borderRadius: 10,
  padding: 6,
  display: 'flex',
  flexDirection: 'column',
  gap: 4,
  zIndex: 40,
  boxShadow: '0 14px 36px rgba(0, 0, 0, 0.62)',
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
