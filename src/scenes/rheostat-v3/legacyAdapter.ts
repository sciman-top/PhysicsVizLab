/**
 * Single-source physics adapter & frozen V3 teaching contract (ADR-042 / T12 S3).
 *
 * All resistance and active-segment calculations delegate exclusively to
 * `src/domain/rheostat.ts` (`calculateRheostat` / `rheostatTopology`).
 * This adapter only preserves legacy terminal order (`CA`, `DB`, `DC`) for
 * directional path animation and maps frozen Chinese copy.
 */
import v3Spec from '../../../assets/models/candidates/rheostat-v3/rheostat-v3.source.json';
import {
  calculateRheostat,
  rheostatTopology,
  type RheostatConnection,
  type RheostatState,
} from '../../domain/rheostat';
import { WATERMARK_LINES as SHARED_WATERMARK_LINES } from '../../runtime/watermarkStore';
import { RHEOSTAT_INPUTS } from '../manifest';

export type V3Mode = 'structure' | 'assembly' | 'path' | 'analysis' | 'equiv' | 'quad';

export type LegacyConnCode = 'AD' | 'CA' | 'BC' | 'DB' | 'AB' | 'DC' | 'CD';

export type FocusPartId = 'metalRod' | 'sliderP' | 'coil' | 'porcelainTube' | 'terminals';

export type ConnAdapterInfo = {
  code: LegacyConnCode;
  label: string;
  canonical: RheostatConnection;
  inTerm: 'A' | 'B' | 'C' | 'D';
  outTerm: 'A' | 'B' | 'C' | 'D';
  reversePath: boolean;
  /** True when the entry terminal is on the upper metal rod (C or D). */
  enterFromRod: boolean;
};

export const V3_MODES: ReadonlyArray<{ id: V3Mode; label: string }> = [
  { id: 'structure', label: '结构' },
  { id: 'assembly', label: '组装' },
  { id: 'path', label: '电流路径' },
  { id: 'analysis', label: '电阻变化' },
  { id: 'equiv', label: '等效' },
  { id: 'quad', label: '四种接法' },
];

export const PATH_CONNECTIONS: ReadonlyArray<ConnAdapterInfo> = [
  { code: 'AD', label: 'A - D', canonical: 'A+D', inTerm: 'A', outTerm: 'D', reversePath: false, enterFromRod: false },
  { code: 'CA', label: 'C - A', canonical: 'A+C', inTerm: 'C', outTerm: 'A', reversePath: true, enterFromRod: true },
  { code: 'BC', label: 'B - C', canonical: 'B+C', inTerm: 'B', outTerm: 'C', reversePath: false, enterFromRod: false },
  { code: 'DB', label: 'D - B', canonical: 'B+D', inTerm: 'D', outTerm: 'B', reversePath: true, enterFromRod: true },
  { code: 'AB', label: 'A - B', canonical: 'A+B', inTerm: 'A', outTerm: 'B', reversePath: false, enterFromRod: false },
  { code: 'DC', label: 'D - C', canonical: 'C+D', inTerm: 'D', outTerm: 'C', reversePath: true, enterFromRod: true },
];

const CD_INFO: ConnAdapterInfo = {
  code: 'CD',
  label: 'C - D',
  canonical: 'C+D',
  inTerm: 'C',
  outTerm: 'D',
  reversePath: false,
  enterFromRod: true,
};

export function getConnAdapter(code: LegacyConnCode): ConnAdapterInfo {
  if (code === 'CD') return CD_INFO;
  return PATH_CONNECTIONS.find((c) => c.code === code) ?? PATH_CONNECTIONS[0]!;
}

export const EQUIV_QUAD_CODES: ReadonlyArray<LegacyConnCode> = ['AD', 'CA', 'BC', 'DB'];
export const FOUR_CONN_QUAD_CODES: ReadonlyArray<LegacyConnCode> = ['AD', 'BC', 'AB', 'CD'];

export const R_MAX_OHM = RHEOSTAT_INPUTS.nominalResistance.default;
export const V3_WIRE_TURNS = v3Spec.turns;

export function evaluateLegacyConn(code: LegacyConnCode, sliderP: number): {
  adapter: ConnAdapterInfo;
  state: RheostatState;
  topology: ReturnType<typeof rheostatTopology>;
  activeTurns: number;
} {
  const adapter = getConnAdapter(code);
  const clampedP = Math.max(0, Math.min(1, sliderP));
  const state = calculateRheostat(adapter.canonical, clampedP, R_MAX_OHM);
  const topology = rheostatTopology(adapter.canonical);
  let activeTurns = 0;
  if (state.activeSegment === 'AP') activeTurns = Math.round(clampedP * V3_WIRE_TURNS);
  else if (state.activeSegment === 'BP') activeTurns = Math.round((1 - clampedP) * V3_WIRE_TURNS);
  else if (state.activeSegment === 'AB') activeTurns = V3_WIRE_TURNS;
  return { adapter, state, topology, activeTurns };
}

export function getAnalysisCopy(code: LegacyConnCode, sliderP: number): {
  segmentLine: string;
  ruleLine: string;
  cardValue: string;
} {
  const { state } = evaluateLegacyConn(code, sliderP);
  const pct = Math.round(sliderP * 100);
  const invPct = Math.round((1 - sliderP) * 100);
  if (state.activeSegment === 'AP') {
    return {
      segmentLine: `(AP段 · 占全长 ${pct}%)`,
      ruleLine: '👉 滑片向右移：AP变长 → 电阻变大',
      cardValue: `AP: ${state.effectiveResistanceOhm.toFixed(1)} Ω`,
    };
  }
  if (state.activeSegment === 'BP') {
    return {
      segmentLine: `(BP段 · 占全长 ${invPct}%)`,
      ruleLine: '👉 滑片向右移：BP变短 → 电阻变小',
      cardValue: `BP: ${state.effectiveResistanceOhm.toFixed(1)} Ω`,
    };
  }
  if (state.activeSegment === 'AB') {
    return {
      segmentLine: '(AB全段电阻丝 · 定值 100%)',
      ruleLine: '👉 滑片移动：有效长度始终为全段，阻值恒为 20.0 Ω 不变',
      cardValue: 'AB全段: 20.0 Ω · 滑片无效',
    };
  }
  return {
    segmentLine: '(仅经过金属滑杆 · 电阻丝未接入)',
    ruleLine: '👉 滑片移动：仅经金属杆，电阻恒为 0.0 Ω',
    cardValue: '短接变阻器: 0.0 Ω · 滑片无效',
  };
}

export const ASSEMBLY_STEPS: ReadonlyArray<{
  index: number;
  label: string;
  partLabel: string;
  nodeNames: ReadonlyArray<string>;
}> = [
  { index: 0, label: '步骤 1: 绝缘圆柱白瓷筒引入', partLabel: '绝缘白瓷筒', nodeNames: ['Ceramic_Core'] },
  {
    index: 1,
    label: '步骤 2: 沿瓷筒外壁密绕漆包电阻线圈',
    partLabel: '漆包电阻线圈',
    nodeNames: ['ResistanceWire_Continuous', 'Contact_Scratch_Track'],
  },
  {
    index: 2,
    label: '步骤 3: 瓷筒两端紧固金属环箍装配',
    partLabel: '金属紧固环箍',
    nodeNames: ['Wire_End_Ring_Left', 'Wire_End_Ring_Right'],
  },
  { index: 3, label: '步骤 4: 安装下端接线柱 A、B', partLabel: '下接线柱 A / B', nodeNames: ['Terminal_A', 'Terminal_B'] },
  {
    index: 4,
    label: '步骤 5: 安装两侧铸铁八字外撇稳固支架',
    partLabel: '铸铁八字支架',
    nodeNames: ['Bracket_Left', 'Bracket_Right'],
  },
  { index: 5, label: '步骤 6: 组装弹性电刷与绝缘滑片组件 P', partLabel: '滑片组件 P', nodeNames: ['Slider_Assembly'] },
  { index: 6, label: '步骤 7: 穿入表面镀铬导电金属滑杆', partLabel: '镀铬金属滑杆', nodeNames: ['Upper_Rod'] },
  { index: 7, label: '步骤 8: 紧固安装上端接线柱螺母 C、D', partLabel: '上接线柱 C / D', nodeNames: ['Terminal_C', 'Terminal_D'] },
];

export const ASSEMBLY_SPEEDS: ReadonlyArray<{ value: number; label: string }> = [
  { value: 0.35, label: '0.35 慢' },
  { value: 0.7, label: '0.7 标准' },
  { value: 1.4, label: '1.4 快' },
];

export const PATH_SPEEDS: ReadonlyArray<{ value: number; label: string }> = [
  { value: 0.05, label: '0.05x (逐格研读)' },
  { value: 0.1, label: '0.1x (超慢动作)' },
  { value: 0.2, label: '0.2x (慢步踏圈)' },
  { value: 0.5, label: '0.5x (半速)' },
  { value: 1.0, label: '1.0x (标准)' },
  { value: 2.0, label: '2.0x (双倍速)' },
  { value: 3.0, label: '3.0x (快速)' },
  { value: 4.0, label: '4.0x (演示)' },
];

export const FOCUS_PARTS: ReadonlyArray<{ id: FocusPartId; label: string }> = [
  { id: 'metalRod', label: '金属杆' },
  { id: 'sliderP', label: '滑片P' },
  { id: 'coil', label: '电阻线圈' },
  { id: 'porcelainTube', label: '白瓷筒' },
  { id: 'terminals', label: '4个接线柱' },
];

export const WATERMARK_LINES = SHARED_WATERMARK_LINES;
