import { Var } from '../../ui/PhysMath';
import { ctrlButtonStyle } from './constants';

/** Compact contextual card inside the top-right flex stack for moving a luminous point along the candle flame centerline. */
export function ModeACandleProbePill(props: {
  probeFrac: number;
  probeYCm: number;
  imageYCm: number | null;
  imageType: 'real' | 'virtual' | 'none';
  autoScan: boolean;
  onChangeProbeFrac: (frac: number) => void;
  onToggleAutoScan: () => void;
  onClose: () => void;
}) {
  const {
    probeFrac,
    probeYCm,
    imageYCm,
    imageType,
    autoScan,
    onChangeProbeFrac,
    onToggleAutoScan,
    onClose,
  } = props;

  const fmtY = (val: number) => {
    const norm = Math.abs(val) < 0.05 ? 0 : val;
    return `${norm >= 0 ? '+' : ''}${norm.toFixed(1)} cm`;
  };
  const imgNode =
    imageYCm === null || imageType === 'none' ? (
      '平行出射（无像点）'
    ) : (
      <>
        {imageType === 'virtual' ? '虚像点' : '实像点'} <Var>y′</Var> = {fmtY(imageYCm)}
      </>
    );

  return (
    <div
      data-testid="mode-a-candle-probe-pill"
      data-video-chrome="hide"
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: 7,
        width: 326,
        padding: '10px 12px',
        borderRadius: 12,
        background: 'var(--pvl-pill-bg)',
        border: '1px solid rgba(250, 204, 21, 0.5)',
        backdropFilter: 'blur(8px)',
        pointerEvents: 'auto',
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <strong style={{ fontSize: 18, color: 'var(--pvl-pill-accent)' }}>移动火焰的发光点</strong>
        <button
          type="button"
          onClick={onClose}
          style={{
            ...ctrlButtonStyle({ minHeight: 38 }),
            padding: '0 12px',
            fontSize: 15.5,
          }}
        >
          关闭
        </button>
      </div>
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          gap: 3,
          fontSize: 18,
          fontVariantNumeric: 'tabular-nums',
          lineHeight: 1.38,
        }}
      >
        <span style={{ color: 'var(--pvl-pill-accent)', whiteSpace: 'nowrap' }}>发光点 <Var>y</Var> = {fmtY(probeYCm)}</span>
        <span style={{ color: imageType === 'virtual' ? '#38bdf8' : '#22c55e', fontWeight: 600, whiteSpace: 'nowrap' }}>{imgNode}</span>
      </div>
      <label
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 8,
          fontSize: 16,
          color: 'var(--pvl-pill-text)',
        }}
      >
        <span style={{ whiteSpace: 'nowrap' }}>焰心→焰尖</span>
        <input
          type="range"
          aria-label="火焰发光点位置"
          min={0}
          max={1}
          step={0.01}
          value={probeFrac}
          onChange={(e) => onChangeProbeFrac(Number(e.target.value))}
          style={{ width: 156, minHeight: 38, height: 38, touchAction: 'pan-x' }}
        />
      </label>
      <div style={{ display: 'flex', gap: 6 }}>
        <button
          type="button"
          aria-pressed={autoScan}
          onClick={onToggleAutoScan}
          style={{
            ...ctrlButtonStyle({ active: autoScan, minHeight: 40 }),
            flex: 1,
            fontSize: 15.5,
          }}
        >
          {autoScan ? '⏸ 暂停扫描' : '▶ 自动扫描'}
        </button>
        {(
          [
            [0.05, '焰底'],
            [0.5, '焰心'],
            [0.98, '焰尖'],
          ] as const
        ).map(([frac, lbl]) => (
          <button
            key={lbl}
            type="button"
            onClick={() => onChangeProbeFrac(frac)}
            style={{
              minHeight: 40,
              padding: '0 10px',
              borderRadius: 8,
              border: '1px solid var(--pvl-control-border)',
              background: 'var(--pvl-control-bg)',
              color: 'var(--pvl-control-text)',
              cursor: 'pointer',
              fontSize: 15.5,
              fontWeight: 600,
              whiteSpace: 'nowrap',
              touchAction: 'manipulation',
            }}
          >
            {lbl}
          </button>
        ))}
      </div>
    </div>
  );
}
