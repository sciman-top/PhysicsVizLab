import { AUTHOR_WATERMARK_LINES } from '../../design/attribution';
import { canvasFont } from '../../design/tokens';

export type ArrowHeadOptions = {
  color: string;
  size?: number;
  fraction?: number;
};

/**
 * Draws a filled directional arrowhead along segment `(x0, y0) -> (x1, y1)` at
 * normalized parameter `fraction` (default `1` = tip; `0.5` = midpoint).
 */
export function drawArrowHeadOnSegment(
  ctx: CanvasRenderingContext2D,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  options: ArrowHeadOptions,
): void {
  const frac = options.fraction ?? 1;
  const len = options.size ?? 9;
  const mx = x0 + (x1 - x0) * frac;
  const my = y0 + (y1 - y0) * frac;
  const angle = Math.atan2(y1 - y0, x1 - x0);
  ctx.save();
  ctx.translate(mx, my);
  ctx.rotate(angle);
  ctx.fillStyle = options.color;
  ctx.beginPath();
  ctx.moveTo(len * 0.55, 0);
  ctx.lineTo(-len * 0.55, -len * 0.44);
  ctx.lineTo(-len * 0.3, 0);
  ctx.lineTo(-len * 0.55, len * 0.44);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

export type RulerScaleOptions = {
  minValue: number;
  maxValue: number;
  step?: number;
  majorStep?: number;
  midStep?: number;
  y: number;
  scale?: number;
  valueToX: (value: number) => number;
  formatMajorLabel?: (value: number) => string;
  majorColor?: string;
  minorColor?: string;
  labelColor?: string;
};

/**
 * Reusable metric ruler graduation primitive for optical benches, mechanics
 * tracks, and spring/lever scales (ADR-058 / P2-2).
 */
export function drawRulerScale(
  ctx: CanvasRenderingContext2D,
  options: RulerScaleOptions,
): void {
  const step = options.step ?? 1;
  const majorStep = options.majorStep ?? 10;
  const midStep = options.midStep ?? 5;
  const s = options.scale ?? 1;
  const majorColor = options.majorColor ?? '#94a3b8';
  const minorColor = options.minorColor ?? 'rgba(148, 163, 184, 0.45)';
  const labelColor = options.labelColor ?? '#cbd5e1';
  const formatLabel = options.formatMajorLabel ?? ((v) => String(Math.abs(v)));

  ctx.save();
  for (let v = options.minValue; v <= options.maxValue + 1e-9; v += step) {
    const rounded = Math.round(v / step) * step;
    const tx = options.valueToX(rounded);
    const isMajor = Math.abs(rounded % majorStep) < 1e-6;
    const isMid = Math.abs(rounded % midStep) < 1e-6;
    const tickH = isMajor ? 12 * s : isMid ? 8 * s : 4.5 * s;

    ctx.strokeStyle = isMajor ? majorColor : minorColor;
    ctx.lineWidth = isMajor ? 1.5 : 1;
    ctx.beginPath();
    ctx.moveTo(tx, options.y);
    ctx.lineTo(tx, options.y + tickH);
    ctx.stroke();

    if (isMajor) {
      ctx.fillStyle = labelColor;
      ctx.font = canvasFont(Math.max(14, Math.round(14 * s)), 600);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillText(formatLabel(rounded), tx, options.y + 13 * s);
    }
  }
  ctx.restore();
}

export type HudCardOptions = {
  x: number;
  y: number;
  width: number;
  height: number;
  radius?: number;
  fill?: string;
  stroke?: string;
  lineWidth?: number;
};

/**
 * Draws a consistent dark-studio translucent HUD card panel on Canvas2D.
 */
export function drawHudCard(
  ctx: CanvasRenderingContext2D,
  options: HudCardOptions,
): void {
  ctx.save();
  ctx.fillStyle = options.fill ?? 'rgba(9, 19, 36, 0.88)';
  ctx.strokeStyle = options.stroke ?? 'rgba(56, 189, 248, 0.42)';
  ctx.lineWidth = options.lineWidth ?? 1.6;
  ctx.beginPath();
  ctx.roundRect(options.x, options.y, options.width, options.height, options.radius ?? 14);
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}

/**
 * Renders the 3-line author attribution imprint directly onto a 2D canvas in the
 * bottom-right corner tucked behind the DOM `.watermark` pill (zero ghosting when
 * the pill is visible, legible when hidden or captured).
 */
export function drawCornerAttributionImprint(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
): void {
  if (width < 240 || height < 140) return;
  const fontSize = Math.max(10, Math.min(13, Math.round(width * 0.0075)));
  const lineStep = Math.round(fontSize * 1.35);
  const rightX = width - Math.max(28, Math.round(width * 0.024));
  const baseY = height - Math.max(22, Math.round(height * 0.032));
  ctx.save();
  // Subtle ambient diagonal micro-imprint (survives corner cropping, zero visual clutter)
  if (width >= 600 && height >= 320) {
    ctx.save();
    ctx.translate(width * 0.22, height * 0.22);
    ctx.rotate(-0.24);
    ctx.font = canvasFont(Math.max(12, Math.round(fontSize * 1.25)), 600);
    ctx.fillStyle = 'rgba(196, 218, 244, 0.032)';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(`${AUTHOR_WATERMARK_LINES[0] ?? ''} · ${AUTHOR_WATERMARK_LINES[1] ?? ''}`, 0, 0);
    ctx.restore();
  }
  ctx.font = canvasFont(fontSize, 600);
  ctx.fillStyle = 'rgba(186, 212, 242, 0.28)';
  ctx.textAlign = 'right';
  ctx.textBaseline = 'bottom';
  ctx.fillText(AUTHOR_WATERMARK_LINES[0] ?? '', rightX, baseY - lineStep * 2);
  ctx.fillText(AUTHOR_WATERMARK_LINES[1] ?? '', rightX, baseY - lineStep);
  ctx.fillText(AUTHOR_WATERMARK_LINES[2] ?? '', rightX, baseY);
  ctx.restore();
}
