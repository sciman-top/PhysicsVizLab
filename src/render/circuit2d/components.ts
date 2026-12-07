/**
 * Shared 2D realistic physical electricity lab components for Canvas2D scenes
 * (battery holder, knife switch, incandescent lamp with physically mapped color temperature,
 * and stamped brass ring lugs).
 *
 * Lives under `src/render/` so all electricity scenes (`rheostat`, `joule`, `dc-motor`)
 * can reuse identical industrial visual craft without breaking dependency layers.
 */

import { canvasFont } from '../../design/tokens';

export function drawBrassLug(ctx: CanvasRenderingContext2D, lx: number, ly: number, s: number): void {
  ctx.save();
  const r = 4.6 * s;
  const g = ctx.createRadialGradient(lx - 1.2 * s, ly - 1.2 * s, 0.8 * s, lx, ly, r);
  g.addColorStop(0, '#fef08a');
  g.addColorStop(0.55, '#f59e0b');
  g.addColorStop(1, '#92400e');
  ctx.fillStyle = g;
  ctx.strokeStyle = '#78350f';
  ctx.lineWidth = Math.max(1, 1.0 * s);
  ctx.beginPath();
  ctx.arc(lx, ly, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#451a03';
  ctx.beginPath();
  ctx.arc(lx, ly, 1.8 * s, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

export function drawRealisticBulb(
  ctx: CanvasRenderingContext2D,
  bx: number,
  by: number,
  brightness: number,
  s: number,
): void {
  const b = Math.max(0, Math.min(1, brightness));
  ctx.save();
  ctx.translate(bx, by);
  ctx.scale(s, s);

  // Physical incandescent radial glow: dim amber-orange at low power -> warm golden-white at full power
  if (b > 0.02) {
    const glowR = 22 + b * 46;
    const glow = ctx.createRadialGradient(0, -14, 3, 0, -14, glowR);
    if (b < 0.3) {
      glow.addColorStop(0, `rgba(251, 146, 60, ${b * 1.65})`);
      glow.addColorStop(0.45, `rgba(234, 88, 12, ${b * 0.95})`);
      glow.addColorStop(1, 'rgba(234, 88, 12, 0)');
    } else {
      glow.addColorStop(0, `rgba(255, 250, 210, ${Math.min(0.96, b * 1.08)})`);
      glow.addColorStop(0.35, `rgba(253, 224, 71, ${b * 0.75})`);
      glow.addColorStop(0.72, `rgba(245, 158, 11, ${b * 0.30})`);
      glow.addColorStop(1, 'rgba(245, 158, 11, 0)');
    }
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(0, -14, glowR, 0, Math.PI * 2);
    ctx.fill();
  }

  // Subtle base drop shadow
  ctx.fillStyle = 'rgba(2, 6, 23, 0.52)';
  ctx.beginPath();
  ctx.roundRect(-36, 17, 72, 13, 5);
  ctx.fill();

  // Porcelain lamp holder base with top specular bevel
  const baseGrad = ctx.createLinearGradient(-35, 13, 35, 27);
  baseGrad.addColorStop(0, '#ffffff');
  baseGrad.addColorStop(0.5, '#cbd5e1');
  baseGrad.addColorStop(1, '#64748b');
  ctx.fillStyle = baseGrad;
  ctx.strokeStyle = '#475569';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.roundRect(-35, 13, 70, 14, 4.5);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = 'rgba(255,255,255,0.65)';
  ctx.fillRect(-31, 14.5, 62, 2);

  // Threaded metallic Edison screw socket collar
  const sockGrad = ctx.createLinearGradient(-12, 0, 12, 0);
  sockGrad.addColorStop(0, '#64748b');
  sockGrad.addColorStop(0.32, '#f8fafc');
  sockGrad.addColorStop(0.7, '#94a3b8');
  sockGrad.addColorStop(1, '#334155');
  ctx.fillStyle = sockGrad;
  ctx.strokeStyle = '#475569';
  ctx.lineWidth = 1.1;
  ctx.beginPath();
  ctx.roundRect(-11.5, 2.5, 23, 11.5, 2);
  ctx.fill();
  ctx.stroke();
  ctx.strokeStyle = 'rgba(30, 41, 59, 0.55)';
  ctx.lineWidth = 1;
  for (const ty of [5.5, 8.5, 11.5]) {
    ctx.beginPath();
    ctx.moveTo(-10.5, ty);
    ctx.lineTo(10.5, ty);
    ctx.stroke();
  }

  // Glass envelope (low-power amber tint vs high-power luminous gold)
  const glassGrad = ctx.createRadialGradient(-6, -20, 2, 0, -14, 21);
  if (b >= 0.3) {
    glassGrad.addColorStop(0, `rgba(255, 253, 232, ${0.42 + b * 0.55})`);
    glassGrad.addColorStop(0.6, `rgba(253, 224, 71, ${0.22 + b * 0.52})`);
    glassGrad.addColorStop(1, `rgba(217, 119, 6, ${0.16 + b * 0.34})`);
  } else if (b > 0.04) {
    glassGrad.addColorStop(0, `rgba(254, 215, 170, ${0.24 + b * 1.1})`);
    glassGrad.addColorStop(0.65, `rgba(234, 88, 12, ${0.14 + b * 0.6})`);
    glassGrad.addColorStop(1, 'rgba(30, 41, 59, 0.34)');
  } else {
    glassGrad.addColorStop(0, 'rgba(226, 232, 240, 0.24)');
    glassGrad.addColorStop(0.7, 'rgba(100, 116, 139, 0.16)');
    glassGrad.addColorStop(1, 'rgba(30, 41, 59, 0.32)');
  }
  ctx.fillStyle = glassGrad;
  ctx.strokeStyle = b >= 0.3
    ? 'rgba(253, 224, 71, 0.75)'
    : b > 0.04
      ? 'rgba(251, 146, 60, 0.58)'
      : 'rgba(148, 163, 184, 0.55)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(0, -14, 18, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Tungsten filament with realistic color-temperature shift (dim orange -> bright white-yellow)
  ctx.strokeStyle = b >= 0.35 ? '#fffbeb' : b > 0.04 ? '#fb923c' : '#64748b';
  ctx.lineWidth = b >= 0.35 ? 2.2 : b > 0.04 ? 1.8 : 1.3;
  ctx.beginPath();
  ctx.moveTo(-5, 3);
  ctx.lineTo(-5, -12);
  ctx.lineTo(-2, -17);
  ctx.lineTo(0, -12);
  ctx.lineTo(2, -17);
  ctx.lineTo(5, -12);
  ctx.lineTo(5, 3);
  ctx.stroke();

  // Specular highlight arc on glass
  ctx.strokeStyle = 'rgba(255,255,255,0.55)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(0, -14, 14, -Math.PI * 0.82, -Math.PI * 0.55);
  ctx.stroke();

  // Left & right brass binding posts on holder
  for (const px of [-26, 26]) {
    ctx.fillStyle = '#f59e0b';
    ctx.strokeStyle = '#78350f';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(px, 19, 4.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  ctx.restore();
}

export function drawRealisticBattery(ctx: CanvasRenderingContext2D, bx: number, by: number, s: number): void {
  ctx.save();
  ctx.translate(bx, by);
  ctx.scale(s, s);

  ctx.fillStyle = 'rgba(2, 6, 23, 0.52)';
  ctx.beginPath();
  ctx.roundRect(-66, -13, 132, 35, 7);
  ctx.fill();

  const trayGrad = ctx.createLinearGradient(0, -18, 0, 18);
  trayGrad.addColorStop(0, '#1e293b');
  trayGrad.addColorStop(0.5, '#0f172a');
  trayGrad.addColorStop(1, '#020617');
  ctx.fillStyle = trayGrad;
  ctx.strokeStyle = '#64748b';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.roundRect(-65, -18, 130, 36, 6.5);
  ctx.fill();
  ctx.stroke();

  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 1.5;
  for (const sx0 of [-61, 1]) {
    ctx.beginPath();
    ctx.moveTo(sx0, -7);
    ctx.lineTo(sx0 + 3, -4);
    ctx.lineTo(sx0, 0);
    ctx.lineTo(sx0 + 3, 4);
    ctx.lineTo(sx0, 7);
    ctx.stroke();
  }

  for (const cx of [-29, 31]) {
    const cellX = cx - 26;
    const bodyGrad = ctx.createLinearGradient(0, -12, 0, 12);
    bodyGrad.addColorStop(0, '#475569');
    bodyGrad.addColorStop(0.22, '#334155');
    bodyGrad.addColorStop(0.55, '#1e293b');
    bodyGrad.addColorStop(1, '#020617');
    ctx.fillStyle = bodyGrad;
    ctx.beginPath();
    ctx.roundRect(cellX, -12, 48, 24, 3);
    ctx.fill();

    const goldGrad = ctx.createLinearGradient(0, -12, 0, 12);
    goldGrad.addColorStop(0, '#fef08a');
    goldGrad.addColorStop(0.28, '#f59e0b');
    goldGrad.addColorStop(0.72, '#d97706');
    goldGrad.addColorStop(1, '#92400e');
    ctx.fillStyle = goldGrad;
    ctx.fillRect(cellX + 32, -12, 16, 24);

    ctx.fillStyle = 'rgba(255, 255, 255, 0.22)';
    ctx.fillRect(cellX + 2, -9.5, 44, 3);

    ctx.fillStyle = '#e2e8f0';
    ctx.fillRect(cellX + 48, -5, 4, 10);

    ctx.fillStyle = '#f8fafc';
    ctx.font = canvasFont(10, 700);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('1.5V AA', cellX + 18, 0.5);
  }

  ctx.fillStyle = '#cbd5e1';
  ctx.font = canvasFont(15, 700);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('−', -59, -12);
  ctx.fillStyle = '#fb7185';
  ctx.fillText('+', 59, -12);

  ctx.restore();
}

export function drawRealisticSwitch(ctx: CanvasRenderingContext2D, sx: number, sy: number, s: number): void {
  ctx.save();
  ctx.translate(sx, sy);
  ctx.scale(s, s);

  ctx.fillStyle = 'rgba(2, 6, 23, 0.55)';
  ctx.beginPath();
  ctx.roundRect(-55, 6, 110, 14, 6);
  ctx.fill();

  const baseGrad = ctx.createLinearGradient(0, 1, 0, 18);
  baseGrad.addColorStop(0, '#475569');
  baseGrad.addColorStop(0.22, '#1e293b');
  baseGrad.addColorStop(0.85, '#0f172a');
  baseGrad.addColorStop(1, '#020617');
  ctx.fillStyle = baseGrad;
  ctx.strokeStyle = '#64748b';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.roundRect(-54, 1, 108, 16, 4.5);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = 'rgba(226, 232, 240, 0.22)';
  ctx.fillRect(-50, 2.5, 100, 2);

  const brassGrad = ctx.createLinearGradient(0, -16, 0, 5);
  brassGrad.addColorStop(0, '#fef9c3');
  brassGrad.addColorStop(0.4, '#f59e0b');
  brassGrad.addColorStop(0.8, '#b45309');
  brassGrad.addColorStop(1, '#78350f');
  ctx.fillStyle = brassGrad;
  ctx.fillRect(-44, -2, 24, 4);
  ctx.fillRect(18, -2, 26, 4);

  ctx.strokeStyle = '#78350f';
  ctx.lineWidth = 1.1;
  ctx.beginPath();
  ctx.roundRect(-27, -15, 11, 17, 2);
  ctx.fill();
  ctx.stroke();

  ctx.beginPath();
  ctx.roundRect(14, -16, 11, 18, 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#fef08a';
  ctx.fillRect(16, -15, 2.5, 11);

  const copperGrad = ctx.createLinearGradient(0, -14, 0, -5);
  copperGrad.addColorStop(0, '#ffedd5');
  copperGrad.addColorStop(0.32, '#fb923c');
  copperGrad.addColorStop(0.68, '#c2410c');
  copperGrad.addColorStop(1, '#7c2d12');
  ctx.fillStyle = copperGrad;
  ctx.strokeStyle = '#7c2d12';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.roundRect(-23, -13, 45, 7, 2);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = 'rgba(255, 247, 237, 0.55)';
  ctx.fillRect(-20, -11.8, 39, 1.5);

  ctx.fillStyle = '#e2e8f0';
  ctx.strokeStyle = '#475569';
  ctx.beginPath();
  ctx.arc(-21.5, -9.5, 2.6, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = brassGrad;
  ctx.fillRect(21, -12.5, 4, 6);

  const hGrad = ctx.createLinearGradient(0, -15, 0, -4);
  hGrad.addColorStop(0, '#fecaca');
  hGrad.addColorStop(0.28, '#ef4444');
  hGrad.addColorStop(0.7, '#b91c1c');
  hGrad.addColorStop(1, '#450a0a');
  ctx.fillStyle = hGrad;
  ctx.strokeStyle = '#450a0a';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.roundRect(24, -14.5, 24, 10, 5);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = 'rgba(255, 255, 255, 0.45)';
  ctx.beginPath();
  ctx.roundRect(27, -13.2, 17, 2.2, 1.1);
  ctx.fill();

  for (const px of [-43, 43]) {
    ctx.fillStyle = brassGrad;
    ctx.strokeStyle = '#78350f';
    ctx.beginPath();
    ctx.roundRect(px - 6.5, -8.5, 13, 11, 2.5);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#fef08a';
    ctx.fillRect(px - 4.5, -7.5, 2.5, 9);
  }

  ctx.restore();
}
