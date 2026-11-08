import { useId } from 'react';
import { calculateRheostat, type RheostatConnection } from '../domain/rheostat';
import { COLORS } from '../design/tokens';

type Props = {
  /** 接线端子对，只接受六种合法接法；端子路由由它唯一决定。 */
  connection: RheostatConnection;
  sliderP: number;
  /** 最大阻值，来自场景合同（manifest），不得在图里硬编码。 */
  rMaxOhm: number;
  /**
   * 四格对比模式。AGENTS 领域不变量：四格是“二维同源示意”，只保留变阻器本体、
   * 端子、红色有效段与滑片——人物、流动光点、灯泡和公式不常驻，以比较清晰和
   * 排版稳定为先。完整实验电路（灯泡/电池/开关/回路）只在“观察与追踪”绘制。
   */
  compact?: boolean;
};

/** 端子柱在 440×215 图幅中的坐标（C/D 在上方金属杆两端，A/B 在下方电阻丝两端）。 */
const TERMINALS = ['A', 'B', 'C', 'D'] as const;
type Terminal = (typeof TERMINALS)[number];

const TERMINAL_POSITIONS: Record<Terminal, readonly [number, number]> = {
  A: [162, 70],
  B: [408, 70],
  C: [162, 22],
  D: [408, 22],
};

function isTerminal(value: string): value is Terminal {
  return (TERMINALS as readonly string[]).includes(value);
}

/**
 * 由接法字符串严格解析两个被接入端子的坐标。
 *
 * 此前用 `label.includes('C')` 嗅探加默认值兜底：A+C 的第二个端子落到默认 D、
 * B+D 的第一个端子落到默认 A，于是默认接法 A+C 被画成 C+D 短接回路、B+D 被画成
 * A+D。现在逐端查表，未知端子直接抛错，不再有静默默认。
 */
export function terminalAnchors(
  connection: RheostatConnection,
): { first: readonly [number, number]; second: readonly [number, number] } {
  const [first, second] = connection.split('+');
  if (!first || !second || !isTerminal(first) || !isTerminal(second)) {
    throw new Error(`Unknown rheostat terminal pair: ${connection}`);
  }
  return { first: TERMINAL_POSITIONS[first], second: TERMINAL_POSITIONS[second] };
}

const COIL_X0 = 175;
const COIL_X1 = 395;
const COIL_WIDTH = COIL_X1 - COIL_X0;
/**
 * 二维示意图画 18 匝，三维资产是 26 匝（`rheostat.source.json`）：示意图的
 * 职责是让"有效段长短"一眼可读，密集到 26 匝会在 500px 卡片里糊成色块。
 * 这是声明的绘制简化——接线端子、有效段映射与阻值全部同源于
 * `calculateRheostat`，匝数不是物理量载体（docs/05 G3 的同一轨迹约束
 * 针对三维画面的参数化轨迹，不约束这张卡片图）。
 */
const TURNS = 18;

export function WireDiagram({ connection, sliderP, rMaxOhm, compact = false }: Props) {
  const rawId = useId();
  const clipId = `active-clip-${rawId.replace(/[^a-zA-Z0-9_-]/g, '')}`;

  // 唯一物理真源：阻值、有效段全部来自 domain，渲染层不得重算公式（docs/02）。
  const state = calculateRheostat(connection, sliderP, rMaxOhm);
  const rEff = state.effectiveResistanceOhm;
  const activeSegment = state.activeSegment;

  // 变阻器有效红段区间
  const clampedP = Math.max(0, Math.min(1, sliderP));
  const startX = activeSegment === 'BP' ? COIL_X0 + COIL_WIDTH * clampedP : COIL_X0;
  const endX = activeSegment === 'AP' ? COIL_X0 + COIL_WIDTH * clampedP : COIL_X1;
  const visible = activeSegment !== 'NONE';
  const sliderX = COIL_X0 + COIL_WIDTH * clampedP;

  // 绘制密绕电阻线圈。只建一份数据结构，暗色与红色两遍共用，
  // 避免同一批 x 坐标被两处独立计算后再也保证不了对齐。
  const coilX = Array.from({ length: TURNS }, (_, index) => COIL_X0 + (index / (TURNS - 1)) * COIL_WIDTH);

  // 端子路由：由接法严格解析，无默认兜底。
  const { first, second } = terminalAnchors(connection);
  const [term1X, term1Y] = first;
  const [term2X, term2Y] = second;

  // 四格模式裁掉下方电池/开关区，只保留变阻器本体。
  const viewBox = compact ? '0 0 440 104' : '0 0 440 215';

  return (
    <figure className={compact ? 'wire-figure compact' : 'wire-figure'} data-testid={`wire-${connection}`} data-wire-mode={compact ? 'compact' : 'full'}>
      <svg viewBox={viewBox} role="img" aria-label={`${connection} 完整回路实验示意图`}>
        <defs>
          <clipPath id={clipId}>
            <rect
              x={startX - 2}
              y="30"
              width={visible ? Math.max(0, endX - startX + 4) : 0}
              height="45"
            />
          </clipPath>
        </defs>

        {/* 背景轻度暗底 */}
        <rect x="0" y="0" width="440" height={compact ? 104 : 215} rx="8" fill={COLORS.stageBg} />

        {/* --- 1. 滑动变阻器本体 --- */}
        {/* 绝缘瓷筒 */}
        <rect x="170" y="35" width="230" height="34" rx="4" fill="#e2e8f0" stroke="#cbd5e1" strokeWidth="1.5" />
        {/* 暗色线圈底图 */}
        <g>
          {coilX.map((x) => (
            <line key={x} x1={x} y1="36" x2={x} y2="66" stroke="#334155" strokeWidth="3.5" strokeLinecap="round" />
          ))}
        </g>
        {/* 红色有效电阻线圈高亮段 (带测试 ID) */}
        <g clipPath={`url(#${clipId})`} data-testid={`active-wire-${connection}`}>
          {coilX.map((x) => (
            <line key={`act-${x}`} x1={x} y1="34" x2={x} y2="68" stroke={COLORS.activePath} strokeWidth="4" strokeLinecap="round" />
          ))}
        </g>
        {/* 金属滑杆 */}
        <rect x="156" y="19" width="258" height="7" rx="3" fill="#cbd5e1" stroke="#475569" strokeWidth="1.2" />
        {/* 左右支架 */}
        <rect x="150" y="14" width="14" height="74" rx="3" fill="#0f172a" stroke="#334155" strokeWidth="1.5" />
        <rect x="406" y="14" width="14" height="74" rx="3" fill="#0f172a" stroke="#334155" strokeWidth="1.5" />

        {/* 端子柱与标注 A, B, C, D —— 位置表是唯一真源，标注不再另写一份坐标 */}
        {TERMINALS.map((terminal) => {
          const [x, y] = TERMINAL_POSITIONS[terminal];
          return (
            <g key={terminal} data-terminal={terminal}>
              <circle cx={x} cy={y} r="4.5" fill="#facc15" stroke="#0f172a" strokeWidth="1" />
              <text x={x} y={y < 50 ? 14 : 86} fill="#f8fafc" fontSize="11" fontWeight="bold" textAnchor="middle">
                {terminal}
              </text>
            </g>
          );
        })}

        {/* 滑片总成 P */}
        <rect x={sliderX - 8} y="12" width="16" height="15" rx="3" fill="#1e293b" stroke="#facc15" strokeWidth="1.2" />
        <path d={`M ${sliderX} 27 V 37`} stroke="#facc15" strokeWidth="3" strokeLinecap="round" />
        <text x={sliderX} y="8" fill="#fde047" fontSize="12" fontWeight="800" textAnchor="middle">P</text>

        {/* --- 2. 完整实验电路（仅完整模式） --- */}
        {!compact && (
          <g data-part="circuit">
            {/* 电池盒 (左下方，双节干电池) */}
            <rect x="36" y="152" width="145" height="34" rx="4" fill="#0f172a" stroke="#334155" strokeWidth="1.5" />
            {/* 电池 1 */}
            <rect x="44" y="157" width="56" height="24" rx="2" fill="#475569" stroke="#64748b" strokeWidth="1" />
            <rect x="100" y="164" width="4" height="10" rx="1" fill="#cbd5e1" />
            {/* 电池 2 */}
            <rect x="112" y="157" width="56" height="24" rx="2" fill="#475569" stroke="#64748b" strokeWidth="1" />
            <rect x="168" y="164" width="4" height="10" rx="1" fill="#cbd5e1" />
            {/* 负极弹簧 */}
            <path d="M 44 163 L 41 166 L 44 170 L 41 174 L 44 178" fill="none" stroke="#94a3b8" strokeWidth="1.5" />
            {/* 正负极引出点 */}
            <circle cx="36" cy="169" r="3.5" fill="#facc15" />
            <circle cx="181" cy="169" r="3.5" fill="#facc15" />
            <text x="36" y="146" fill="#60a5fa" fontSize="12" fontWeight="bold" textAnchor="middle">-</text>
            <text x="181" y="146" fill="#f87171" fontSize="12" fontWeight="bold" textAnchor="middle">+</text>

            {/* 单刀开关 (右下方) */}
            <rect x="260" y="158" width="90" height="26" rx="4" fill="#0f172a" stroke="#334155" strokeWidth="1.5" />
            <circle cx="275" cy="171" r="3.5" fill="#facc15" />
            <circle cx="335" cy="171" r="3.5" fill="#facc15" />
            {/* 闭合铜刀片 */}
            <line x1="275" y1="171" x2="335" y2="171" stroke="#facc15" strokeWidth="3.5" strokeLinecap="round" />
            <circle cx="305" cy="171" r="3" fill="#0f172a" stroke="#facc15" strokeWidth="1.5" />

            {/* 亮黄色回路连线 (真实连接电路) */}
            {/* 连线 1: 电池负极 -> 变阻器端子 1 */}
            {/* 二端子回路里没有灯泡：`calculateRheostat` 是纯电阻的端子对模型，
                画一个"随阻值变暗的灯泡"就等于自证了一条本模型没算过的分压关系。 */}
            <path
              d={`M 36 169 H 20 V ${term1Y} H ${term1X}`}
              fill="none"
              stroke="#facc15"
              strokeWidth="3"
              strokeLinejoin="round"
            />
            {/* 连线 2: 变阻器端子 2 -> 沿右侧绕下 -> 开关右柱 */}
            <path
              d={`M ${term2X} ${term2Y} H 430 V 171 H 338`}
              fill="none"
              stroke="#facc15"
              strokeWidth="3"
              strokeLinejoin="round"
            />
            {/* 连线 3: 开关左柱 -> 电池正极 */}
            <path d="M 272 171 H 181" fill="none" stroke="#facc15" strokeWidth="3" strokeLinejoin="round" />
          </g>
        )}

        {/* 底部接法与状态摘要（完整模式）。NONE 只来自 C+D，短接警示即其唯一文案。 */}
        {!compact && (
          <text x="220" y="206" textAnchor="middle" fill="#94a3b8" fontSize="12" fontWeight="600">
            {activeSegment === 'NONE'
              ? '直通金属杆（短接警示）· 电阻为零'
              : `接法 ${connection} · 有效段 ${activeSegment} · R ≈ ${rEff.toFixed(1)} Ω`}
          </text>
        )}
      </svg>
      <figcaption>{connection}</figcaption>
    </figure>
  );
}
