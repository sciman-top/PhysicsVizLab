import { useEffect, useRef } from 'react';
import { evaluateJoule } from '../domain/joule';

type Props = {
  timeSeconds: number;
  currentA?: number;
  resistanceOhm?: number;
  durationSeconds?: number;
  randomSeed: number;
};

/**
 * Canvas 2D rendering of the Joule-heating film frame.
 *
 * Layout contract (learned from the first delivered film, where the readout was
 * covered by particles and the top line duplicated the stage caption):
 *
 *   1. A reserved header band holds the numbers. Particles are drawn only inside
 *      the plot band, so text can never be overdrawn.
 *   2. The equation line is dropped from the canvas — the stage caption already
 *      carries `t / I / R`, and printing it twice made the frame read as a debug
 *      overlay rather than a frame.
 *   3. Everything else comes from the pure `evaluateJoule` state; this component
 *      never recomputes a physics formula (docs/02).
 */
export function JouleCanvas({
  timeSeconds,
  currentA = 1,
  resistanceOhm = 2,
  durationSeconds = 12,
  randomSeed,
}: Props) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    const context = canvas?.getContext('2d');
    if (!canvas || !context) return;

    const draw = () => {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const width = Math.max(1, Math.round(rect.width));
      const height = Math.max(1, Math.round(rect.height));
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      context.setTransform(dpr, 0, 0, dpr, 0, 0);

      const state = evaluateJoule(timeSeconds, randomSeed, durationSeconds, currentA, resistanceOhm);
      context.fillStyle = '#07101c';
      context.fillRect(0, 0, width, height);

      // Reserved bands: text lives here, particles never enter.
      const headerHeight = height * 0.2;
      const footerHeight = height * 0.12;
      const plotTop = headerHeight;
      const plotBottom = height - footerHeight;

      // Header: the single most important number, then the formula it satisfies.
      const titleSize = Math.max(16, height * 0.072);
      const subSize = Math.max(11, height * 0.032);
      context.textBaseline = 'alphabetic';
      context.fillStyle = '#e8eef8';
      context.font = `700 ${titleSize}px system-ui, sans-serif`;
      context.fillText(`Q = ${state.energyJ.toFixed(1)} J`, width * 0.04, height * 0.085);
      context.fillStyle = '#9aabc4';
      context.font = `${subSize}px system-ui, sans-serif`;
      context.fillText(`Q = I²Rt = (${state.currentA} A)² × ${state.resistanceOhm} Ω × ${state.timeSeconds.toFixed(1)} s`, width * 0.04, height * 0.145);

      // Plot band only: particles are clipped to it.
      context.save();
      context.beginPath();
      context.rect(0, plotTop, width, plotBottom - plotTop);
      context.clip();

      // --- 1. 金属导电管壁（上下壁拉丝高光渐变）---
      const wallH = Math.max(14, (plotBottom - plotTop) * 0.08);
      const topWallY = plotTop;
      const bottomWallY = plotBottom - wallH;

      const topGrad = context.createLinearGradient(0, topWallY, 0, topWallY + wallH);
      topGrad.addColorStop(0, '#1e293b');
      topGrad.addColorStop(0.35, '#64748b');
      topGrad.addColorStop(0.5, '#94a3b8');
      topGrad.addColorStop(0.65, '#475569');
      topGrad.addColorStop(1, '#0f172a');
      context.fillStyle = topGrad;
      context.fillRect(0, topWallY, width, wallH);

      const botGrad = context.createLinearGradient(0, bottomWallY, 0, bottomWallY + wallH);
      botGrad.addColorStop(0, '#0f172a');
      botGrad.addColorStop(0.35, '#475569');
      botGrad.addColorStop(0.5, '#94a3b8');
      botGrad.addColorStop(0.65, '#64748b');
      botGrad.addColorStop(1, '#1e293b');
      context.fillStyle = botGrad;
      context.fillRect(0, bottomWallY, width, wallH);

      // 导电管内部腔体背景
      const innerTop = topWallY + wallH;
      const innerBottom = bottomWallY;
      const innerH = innerBottom - innerTop;
      const innerGrad = context.createLinearGradient(0, innerTop, 0, innerBottom);
      innerGrad.addColorStop(0, 'rgba(5, 10, 20, 0.95)');
      innerGrad.addColorStop(0.2, 'rgba(10, 18, 32, 0.6)');
      innerGrad.addColorStop(0.8, 'rgba(10, 18, 32, 0.6)');
      innerGrad.addColorStop(1, 'rgba(5, 10, 20, 0.95)');
      context.fillStyle = innerGrad;
      context.fillRect(0, innerTop, width, innerH);

      // --- 2. 金属阳离子六方交错点阵（立体球体着色与热振动发光）---
      const rows = 5;
      const cols = 15;
      const padX = width * 0.05;
      const spacingX = (width - padX * 2) / (cols - 1);
      const spacingY = innerH / (rows + 0.2);
      const ionRadius = Math.min(spacingX, spacingY) * 0.33;
      const powerFactor = Math.pow(state.heatFactor, 2.0); // Q ∝ I²t
      const vibAmp = ionRadius * (0.12 + powerFactor * 0.65);

      // 阳离子动态色温映射 (冷蓝 -> 紫红 -> 炽热金橙红)
      let rVal: number, gVal: number, bVal: number;
      if (powerFactor < 0.35) {
        const tRatio = powerFactor / 0.35;
        rVal = 40 + 90 * tRatio;
        gVal = 65 + 15 * tRatio;
        bVal = 195 + 15 * tRatio;
      } else {
        const tRatio = (powerFactor - 0.35) / 0.65;
        rVal = 130 + 125 * tRatio;
        gVal = 80 - 45 * tRatio;
        bVal = 210 - 190 * tRatio;
      }

      // 绘制离子径向发光光晕 (Bloom Halo)
      const glowOpacity = Math.min(0.85, 0.15 + powerFactor * 0.7);
      context.save();
      context.globalCompositeOperation = 'lighter';
      for (let row = 0; row < rows; row += 1) {
        const offsetX = (row % 2 === 0) ? 0 : spacingX * 0.5;
        for (let col = 0; col < cols; col += 1) {
          const ionPhase = (row * 3.7 + col * 5.1 + randomSeed * 0.1);
          const ix = padX + col * spacingX + offsetX + Math.sin(state.particlePhase * 14 + ionPhase) * vibAmp;
          const iy = innerTop + (row + 0.6) * spacingY + Math.cos(state.particlePhase * 11 + ionPhase * 1.3) * vibAmp;

          const glowSize = ionRadius * (1.2 + powerFactor * 2.2);
          const glowGrad = context.createRadialGradient(ix, iy, ionRadius * 0.4, ix, iy, glowSize);
          glowGrad.addColorStop(0, `rgba(${Math.round(rVal)}, ${Math.round(gVal)}, ${Math.round(bVal)}, ${glowOpacity * 0.75})`);
          glowGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
          context.fillStyle = glowGrad;
          context.beginPath();
          context.arc(ix, iy, glowSize, 0, Math.PI * 2);
          context.fill();
        }
      }
      context.restore();

      // 绘制金属阳离子实体（立体高光径向渐变球）
      for (let row = 0; row < rows; row += 1) {
        const offsetX = (row % 2 === 0) ? 0 : spacingX * 0.5;
        for (let col = 0; col < cols; col += 1) {
          const ionPhase = (row * 3.7 + col * 5.1 + randomSeed * 0.1);
          const ix = padX + col * spacingX + offsetX + Math.sin(state.particlePhase * 14 + ionPhase) * vibAmp;
          const iy = innerTop + (row + 0.6) * spacingY + Math.cos(state.particlePhase * 11 + ionPhase * 1.3) * vibAmp;

          // 3D 渐变高光球
          const sphereGrad = context.createRadialGradient(
            ix - ionRadius * 0.35,
            iy - ionRadius * 0.35,
            ionRadius * 0.05,
            ix,
            iy,
            ionRadius,
          );
          const hlBright = powerFactor > 0.6 ? 255 : 230;
          sphereGrad.addColorStop(0, `rgb(${hlBright}, ${hlBright}, 255)`);
          sphereGrad.addColorStop(0.25, `rgb(${Math.round(rVal)}, ${Math.round(gVal)}, ${Math.round(bVal)})`);
          sphereGrad.addColorStop(0.75, `rgb(${Math.round(rVal * 0.5)}, ${Math.round(gVal * 0.4)}, ${Math.round(bVal * 0.5)})`);
          sphereGrad.addColorStop(1.0, '#020617');

          context.fillStyle = sphereGrad;
          context.beginPath();
          context.arc(ix, iy, ionRadius, 0, Math.PI * 2);
          context.fill();

          // 离子边缘微弱环光
          context.strokeStyle = `rgba(${Math.round(rVal)}, ${Math.round(gVal)}, ${Math.round(bVal)}, 0.4)`;
          context.lineWidth = 1.5;
          context.stroke();
        }
      }

      // --- 3. 自由电子定向漂移流与碰撞散射痕迹 ---
      const electronCount = 38;
      const electronRadius = Math.max(3, ionRadius * 0.22);
      const speedFactor = 1.0 + state.currentA * 1.2;
      const tailLength = ionRadius * (1.2 + state.currentA * 1.8);

      for (let idx = 0; idx < electronCount; idx += 1) {
        const seedIdx = (idx * 97 + randomSeed * 13) % 1000;
        const rawProgress = (state.particlePhase * speedFactor * 0.8 + idx / electronCount) % 1.0;
        const ex = -40 + rawProgress * (width + 80);
        const baseEy = innerTop + ((seedIdx % 89) / 89) * (innerH - 24) + 12;
        const jitter = Math.sin(state.particlePhase * 25 + idx * 4.3) * (1.5 + powerFactor * 5);
        const ey = baseEy + jitter;

        // 拖尾渐变
        const tailGrad = context.createLinearGradient(ex, ey, ex - tailLength, ey);
        tailGrad.addColorStop(0, 'rgba(56, 189, 248, 0.95)');
        tailGrad.addColorStop(0.6, 'rgba(56, 189, 248, 0.3)');
        tailGrad.addColorStop(1, 'rgba(56, 189, 248, 0)');

        context.beginPath();
        context.moveTo(ex, ey);
        context.lineTo(ex - tailLength, ey);
        context.strokeStyle = tailGrad;
        context.lineWidth = Math.max(2, electronRadius * 0.8);
        context.lineCap = 'round';
        context.stroke();

        // 电子发光核心
        context.save();
        context.globalCompositeOperation = 'lighter';
        context.fillStyle = '#ffffff';
        context.beginPath();
        context.arc(ex, ey, electronRadius * 0.65, 0, Math.PI * 2);
        context.fill();

        context.fillStyle = 'rgba(56, 189, 248, 0.65)';
        context.beginPath();
        context.arc(ex, ey, electronRadius * 1.3, 0, Math.PI * 2);
        context.fill();
        context.restore();
      }
      context.restore();

      context.fillStyle = '#7d8fa6';
      context.font = `${subSize}px system-ui, sans-serif`;
      context.fillText('S1/S2 视觉隐喻：粒子闪光不等同真实电子散射', width * 0.04, height * 0.965);
    };

    draw();
    const observer = new ResizeObserver(draw);
    observer.observe(canvas);
    return () => observer.disconnect();
  }, [timeSeconds, currentA, resistanceOhm, durationSeconds, randomSeed]);

  return <canvas ref={ref} className="joule-canvas" aria-label="焦耳热二维确定性动画画面" />;
}
