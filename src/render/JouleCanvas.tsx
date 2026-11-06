import { useEffect, useRef } from 'react';
import { evaluateJoule } from '../domain/joule';

type Props = { timeSeconds: number; currentA?: number; resistanceOhm?: number; durationSeconds?: number };

/**
 * Canvas 2D rendering of the Joule-heating teaching metaphor.
 *
 * Everything drawn here is derived from the pure `evaluateJoule` state; the
 * component never computes Q itself (docs/02: no second implementation of a
 * physics formula in the UI layer).
 */
export function JouleCanvas({ timeSeconds, currentA = 1, resistanceOhm = 2, durationSeconds = 12 }: Props) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current; const context = canvas?.getContext('2d'); if (!canvas || !context) return;
    const width = 960; const height = 480; canvas.width = width; canvas.height = height;
    const state = evaluateJoule(timeSeconds, 42, durationSeconds, currentA, resistanceOhm);
    context.fillStyle = '#07101c'; context.fillRect(0, 0, width, height);
    const rows = 5; const cols = 13; const spacingX = 68; const spacingY = 54;
    for (let row = 0; row < rows; row += 1) for (let col = 0; col < cols; col += 1) {
      const x = 48 + col * spacingX; const y = 88 + row * spacingY; const pulse = 3 + state.heatFactor * 12;
      context.beginPath(); context.arc(x + Math.sin(state.particlePhase + row) * pulse, y + Math.cos(state.particlePhase + col) * pulse, 12 + state.heatFactor * 5, 0, Math.PI * 2); context.fillStyle = `rgb(${55 + state.heatFactor * 190},${85 - state.heatFactor * 40},${190 - state.heatFactor * 150})`; context.fill();
    }
    for (let i = 0; i < 16; i += 1) { const x = ((i * 91 + state.particlePhase * 80) % (width + 60)) - 30; const y = 60 + ((i * 37) % 350); context.beginPath(); context.arc(x, y, 4, 0, Math.PI * 2); context.fillStyle = '#79f3f0'; context.fill(); }
    context.fillStyle = '#e8eef8'; context.font = '600 22px system-ui';
    context.fillText(`焦耳热 · t = ${state.timeSeconds.toFixed(1)} s · I = ${state.currentA} A · R = ${state.resistanceOhm} Ω · Q = ${state.energyJ.toFixed(1)} J`, 32, 36);
    context.fillStyle = '#9aabc4'; context.font = '16px system-ui';
    context.fillText('S1/S2 视觉隐喻：粒子闪光不等同真实电子散射', 32, height - 22);
  }, [timeSeconds, currentA, resistanceOhm, durationSeconds]);
  return <canvas ref={ref} className="joule-canvas" aria-label="焦耳热二维确定性画面" />;
}
