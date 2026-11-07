import { useId } from 'react';
import { calculateRheostat, type RheostatConnection } from '../domain/rheostat';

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

/**
 * 示意图灯泡的额定电阻（欧）。这是二维示意电路的教学参数，不进入物理模型；
 * 亮度只按 `U=U₀` 串联分压单调映射（rEff 越大灯泡越暗），不做热辐射模拟。
 */
const BULB_OHM = 4;

export function WireDiagram({ connection, sliderP, rMaxOhm, compact = false }: Props) {
  const rawId = useId();
  const safeId = rawId.replace(/[^a-zA-Z0-9_-]/g, '');
  const clipId = `active-clip-${safeId}`;
  const glowGradId = `bulb-glow-${safeId}`;

  // 唯一物理真源：阻值、有效段全部来自 domain，渲染层不得重算公式（docs/02）。
  const state = calculateRheostat(connection, sliderP, rMaxOhm);
  const rEff = state.effectiveResistanceOhm;
  const activeSegment = state.activeSegment;

  const isC_D = connection === 'C+D';
  const isA_B = connection === 'A+B';
  // 亮度因子：0.15 (最暗) 到 1.0 (最亮)；对 rEff 单调递减，满足 docs/05 G8。
  const rTotal = rEff + BULB_OHM;
  const brightness = isC_D ? 1.0 : isA_B ? 0.22 : Math.max(0.18, Math.min(0.95, (BULB_OHM / rTotal) * 1.6));

  // 变阻器有效红段区间
  const clampedP = Math.max(0, Math.min(1, sliderP));
  const startX = activeSegment === 'BP' ? COIL_X0 + COIL_WIDTH * clampedP : COIL_X0;
  const endX = activeSegment === 'AP' ? COIL_X0 + COIL_WIDTH * clampedP : COIL_X1;
  const visible = activeSegment !== 'NONE';
  const sliderX = COIL_X0 + COIL_WIDTH * clampedP;

  // 绘制密绕电阻线圈
  const coilElements = [];
  for (let i = 0; i < TURNS; i += 1) {
    const x = COIL_X0 + (i / (TURNS - 1)) * COIL_WIDTH;
    coilElements.push(
      <line
        key={i}
        x1={x}
        y1="36"
        x2={x}
        y2="66"
        stroke="#334155"
        strokeWidth="3.5"
        strokeLinecap="round"
      />,
    );
  }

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
          {!compact && (
            <radialGradient id={glowGradId} cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="#fef08a" stopOpacity={brightness * 0.9} />
              <stop offset="40%" stopColor="#f59e0b" stopOpacity={brightness * 0.45} />
              <stop offset="100%" stopColor="#f59e0b" stopOpacity="0" />
            </radialGradient>
          )}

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
        <rect x="0" y="0" width="440" height={compact ? 104 : 215} rx="8" fill="#07111e" />

        {/* --- 1. 小灯泡组件（仅完整模式；四格按契约不常驻灯泡） --- */}
        {!compact && (
          <g data-part="bulb">
            {/* 灯泡动态发光外晕 */}
            <circle cx="68" cy="48" r={18 + 32 * brightness} fill={`url(#${glowGradId})`} />
            {/* 玻璃泡 */}
            <circle cx="68" cy="48" r="22" fill="rgba(255,255,255,0.08)" stroke="#94a3b8" strokeWidth="1.8" />
            {/* 发光钨丝 */}
            <path
              d="M 61 58 L 65 42 L 68 38 L 71 42 L 75 58"
              fill="none"
              stroke={brightness > 0.4 ? '#fffbeb' : '#fde047'}
              strokeWidth={brightness > 0.4 ? '2.5' : '1.8'}
            />
            {/* 灯座与接线柱 */}
            <rect x="59" y="68" width="18" height="10" rx="2" fill="#64748b" />
            <rect x="42" y="78" width="52" height="9" rx="3" fill="#1e293b" stroke="#334155" strokeWidth="1" />
            <circle cx="48" cy="82" r="3" fill="#facc15" />
            <circle cx="88" cy="82" r="3" fill="#facc15" />
          </g>
        )}

        {/* --- 2. 滑动变阻器组件 --- */}
        {/* 绝缘瓷筒 */}
        <rect x="170" y="35" width="230" height="34" rx="4" fill="#e2e8f0" stroke="#cbd5e1" strokeWidth="1.5" />
        {/* 暗色线圈底图 */}
        <g>{coilElements}</g>
        {/* 红色有效电阻线圈高亮段 (带测试 ID) */}
        <g clipPath={`url(#${clipId})`} data-testid={`active-wire-${connection}`}>
          {coilElements.map((el, i) => {
            const x = COIL_X0 + (i / (TURNS - 1)) * COIL_WIDTH;
            return (
              <line
                key={`act-${i}`}
                x1={x}
                y1="34"
                x2={x}
                y2="68"
                stroke="#ff2244"
                strokeWidth="4"
                strokeLinecap="round"
              />
            );
          })}
        </g>
        {/* 金属滑杆 */}
        <rect x="156" y="19" width="258" height="7" rx="3" fill="#cbd5e1" stroke="#475569" strokeWidth="1.2" />
        {/* 左右支架 */}
        <rect x="150" y="14" width="14" height="74" rx="3" fill="#0f172a" stroke="#334155" strokeWidth="1.5" />
        <rect x="406" y="14" width="14" height="74" rx="3" fill="#0f172a" stroke="#334155" strokeWidth="1.5" />
        {/* 端子柱与标注 A, B, C, D */}
        <circle cx="162" cy="22" r="4.5" fill="#facc15" stroke="#0f172a" strokeWidth="1" />
        <text x="162" y="14" fill="#f8fafc" fontSize="11" fontWeight="bold" textAnchor="middle">C</text>

        <circle cx="408" cy="22" r="4.5" fill="#facc15" stroke="#0f172a" strokeWidth="1" />
        <text x="408" y="14" fill="#f8fafc" fontSize="11" fontWeight="bold" textAnchor="middle">D</text>

        <circle cx="162" cy="70" r="4.5" fill="#facc15" stroke="#0f172a" strokeWidth="1" />
        <text x="162" y="86" fill="#f8fafc" fontSize="11" fontWeight="bold" textAnchor="middle">A</text>

        <circle cx="408" cy="70" r="4.5" fill="#facc15" stroke="#0f172a" strokeWidth="1" />
        <text x="408" y="86" fill="#f8fafc" fontSize="11" fontWeight="bold" textAnchor="middle">B</text>

        {/* 滑片总成 P */}
        <rect x={sliderX - 8} y="12" width="16" height="15" rx="3" fill="#1e293b" stroke="#facc15" strokeWidth="1.2" />
        <path d={`M ${sliderX} 27 V 37`} stroke="#facc15" strokeWidth="3" strokeLinecap="round" />
        <text x={sliderX} y="8" fill="#fde047" fontSize="12" fontWeight="800" textAnchor="middle">P</text>

        {/* --- 3. 完整实验电路（仅完整模式） --- */}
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
            {/* 连线 1: 电池负极 -> 灯泡左柱 */}
            <path d="M 36 169 H 20 V 82 H 45" fill="none" stroke="#facc15" strokeWidth="3" strokeLinejoin="round" />
            {/* 连线 2: 灯泡右柱 -> 变阻器端子 1 */}
            <path
              d={`M 91 82 H 115 V ${term1Y} H ${term1X}`}
              fill="none"
              stroke="#facc15"
              strokeWidth="3"
              strokeLinejoin="round"
            />
            {/* 连线 3: 变阻器端子 2 -> 沿右侧绕下 -> 开关右柱 */}
            <path
              d={`M ${term2X} ${term2Y} H 430 V 171 H 338`}
              fill="none"
              stroke="#facc15"
              strokeWidth="3"
              strokeLinejoin="round"
            />
            {/* 连线 4: 开关左柱 -> 电池正极 */}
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
