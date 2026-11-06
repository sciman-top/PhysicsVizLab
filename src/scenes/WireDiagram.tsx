import { useId } from 'react';
import type { ActiveSegment } from '../domain/rheostat';

type Props = {
  activeSegment: ActiveSegment;
  sliderP: number;
  label: string;
  compact?: boolean;
};

const X0 = 42;
const X1 = 338;
const WIDTH = X1 - X0;
const TURNS = 11;

function makeCoilPath(): string {
  const step = WIDTH / TURNS;
  let path = `M ${X0} 69 C ${X0 + step * 0.3} 26 ${X0 + step * 0.7} 26 ${X0 + step} 69`;
  for (let index = 1; index < TURNS; index += 1) {
    const x = X0 + step * index;
    path += ` C ${x + step * 0.3} 112 ${x + step * 0.7} 112 ${x + step} 69`;
  }
  return path;
}

const COIL_PATH = makeCoilPath();

export function WireDiagram({ activeSegment, sliderP, label, compact = false }: Props) {
  const rawId = useId();
  const clipId = `active-${rawId.replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const startX = activeSegment === 'BP' ? X0 + WIDTH * sliderP : X0;
  const endX = activeSegment === 'AP' ? X0 + WIDTH * sliderP : X1;
  const visible = activeSegment !== 'NONE';

  return (
    <figure className={compact ? 'wire-figure compact' : 'wire-figure'} data-testid={`wire-${label}`}>
      <svg viewBox="0 0 380 150" role="img" aria-label={`${label} 的电阻丝路径示意，红色表示有效段`}>
        <defs>
          <clipPath id={clipId}>
            <rect x={startX} y="15" width={visible ? Math.max(0, endX - startX) : 0} height="120" />
          </clipPath>
        </defs>
        <path d={COIL_PATH} className="coil-shadow" />
        <path d={COIL_PATH} className="coil-line" />
        <path d={COIL_PATH} className="coil-active" clipPath={`url(#${clipId})`} data-testid={`active-wire-${label}`} />
        <path d="M 20 69 H 42 M 338 69 H 360" className="terminal-line" />
        <text x="14" y="118" className="terminal-label">A</text>
        <text x="351" y="118" className="terminal-label">B</text>
        <text x={X0 + WIDTH * sliderP - 5} y="27" className="slider-label">P</text>
        <path d={`M ${X0 + WIDTH * sliderP} 31 V 16`} className="slider-line" />
        <text x="190" y="143" textAnchor="middle" className="segment-label">
          {activeSegment === 'NONE' ? '没有电阻丝接入' : `有效段 ${activeSegment}`}
        </text>
      </svg>
      <figcaption>{label}</figcaption>
    </figure>
  );
}
