import { useCallback, useEffect, useRef } from 'react';
import railPlaqueUrl from '../../assets/nameplates/quad-center-plaque.png';
import { ensureFontsReady } from '../design/fonts';
import { COLORS, canvasFont, canvasMathFont } from '../design/tokens';
import {
  evaluateConvexLens,
  snapOpticalDistance,
  type ConvexLensState,
} from '../domain/solvers/optics2d';
import { computeCappedPixelRatio } from './qualityGovernor';
import { clientToLogicalPoint, getEffectiveCanvasScale } from '../runtime/viewportScale';
import { drawArrowHeadOnSegment, drawHudCard, drawRulerScale } from './primitives2d';

export type ConvexLensCanvasProps = {
  focalLengthCm: number;
  objectDistanceCm: number;
  screenDistanceCm: number;
  showPrincipalRays: boolean;
  showLightCone: boolean;
  onChangeObjectDistance: (uCm: number) => void;
  onChangeScreenDistance: (screenCm: number) => void;
};

const BENCH_MIN_X = -46;
const BENCH_MAX_X = 46;
const OBJECT_HEIGHT_CM = 4.2;
const LENS_HALF_APERTURE_CM = 7.4;

let cachedRailPlaque: HTMLImageElement | null = null;
function getRailPlaqueImage(onReady?: () => void): HTMLImageElement | null {
  if (typeof Image === 'undefined') return null;
  if (!cachedRailPlaque) {
    const img = new Image();
    img.src = railPlaqueUrl;
    cachedRailPlaque = img;
  }
  if (!cachedRailPlaque.complete && onReady) {
    cachedRailPlaque.addEventListener('load', onReady, { once: true });
  }
  return cachedRailPlaque;
}

function drawCandleFlame(
  ctx: CanvasRenderingContext2D,
  baseX: number,
  baseY: number,
  tipY: number,
  scaleX: number,
  flicker: number,
  alpha: number,
  blurPx = 0,
): void {
  const height = Math.abs(tipY - baseY);
  if (height < 2) return;
  const dir = tipY < baseY ? -1 : 1; // -1 upright, +1 inverted
  const flameH = height * 0.44;
  const bodyH = height - flameH;
  const bodyW = Math.max(4, Math.min(20, height * 0.14 * scaleX));
  const flameBaseY = baseY + dir * bodyH;
  const sway = flicker * Math.min(2.6, flameH * 0.06);

  ctx.save();
  ctx.globalAlpha = alpha;
  if (blurPx > 0.5) {
    ctx.filter = `blur(${Math.min(18, blurPx).toFixed(1)}px)`;
  }

  // Wax candle body (warm ivory cylinder gradient)
  const waxGrad = ctx.createLinearGradient(baseX - bodyW * 0.6, 0, baseX + bodyW * 0.6, 0);
  waxGrad.addColorStop(0, '#cbd5e1');
  waxGrad.addColorStop(0.35, '#f8fafc');
  waxGrad.addColorStop(0.72, '#e2e8f0');
  waxGrad.addColorStop(1, '#94a3b8');
  ctx.fillStyle = waxGrad;
  const rectTop = Math.min(baseY, flameBaseY);
  ctx.beginPath();
  ctx.roundRect(baseX - bodyW * 0.5, rectTop, bodyW, bodyH, 3);
  ctx.fill();

  // Wick
  ctx.strokeStyle = '#1e293b';
  ctx.lineWidth = Math.max(1.2, bodyW * 0.12);
  ctx.beginPath();
  ctx.moveTo(baseX, flameBaseY);
  ctx.lineTo(baseX, flameBaseY + dir * Math.min(6, flameH * 0.14));
  ctx.stroke();

  // Outer warm glow halo
  const flameCenterY = flameBaseY + dir * (flameH * 0.48);
  const glowR = Math.max(12, flameH * 0.85);
  const glow = ctx.createRadialGradient(baseX + sway * 0.5, flameCenterY, 2, baseX, flameCenterY, glowR);
  glow.addColorStop(0, 'rgba(254, 240, 138, 0.52)');
  glow.addColorStop(0.45, 'rgba(251, 146, 60, 0.24)');
  glow.addColorStop(1, 'rgba(234, 88, 12, 0)');
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(baseX + sway * 0.5, flameCenterY, glowR, 0, Math.PI * 2);
  ctx.fill();

  // Outer teardrop flame
  const fw = Math.max(4, flameH * 0.34);
  const flameGrad = ctx.createLinearGradient(baseX, flameBaseY, baseX, tipY);
  flameGrad.addColorStop(0, '#38bdf8');
  flameGrad.addColorStop(0.18, '#f59e0b');
  flameGrad.addColorStop(0.65, '#fde047');
  flameGrad.addColorStop(1, '#fffbeb');
  ctx.fillStyle = flameGrad;
  ctx.beginPath();
  ctx.moveTo(baseX, flameBaseY);
  ctx.bezierCurveTo(
    baseX - fw,
    flameBaseY + dir * flameH * 0.28,
    baseX - fw * 0.62 + sway,
    flameBaseY + dir * flameH * 0.72,
    baseX + sway,
    tipY,
  );
  ctx.bezierCurveTo(
    baseX + fw * 0.62 + sway,
    flameBaseY + dir * flameH * 0.72,
    baseX + fw,
    flameBaseY + dir * flameH * 0.28,
    baseX,
    flameBaseY,
  );
  ctx.closePath();
  ctx.fill();

  // Inner bright core
  ctx.fillStyle = 'rgba(255, 253, 235, 0.92)';
  ctx.beginPath();
  ctx.ellipse(
    baseX + sway * 0.35,
    flameBaseY + dir * flameH * 0.38,
    fw * 0.32,
    flameH * 0.22,
    0,
    0,
    Math.PI * 2,
  );
  ctx.fill();
  ctx.restore();
}

function drawRayArrowHead(
  ctx: CanvasRenderingContext2D,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  frac: number,
  color: string,
): void {
  drawArrowHeadOnSegment(ctx, x0, y0, x1, y1, { color, fraction: frac, size: 11 });
}

export function ConvexLensCanvas(props: ConvexLensCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const propsRef = useRef(props);
  useEffect(() => {
    propsRef.current = props;
  }, [props]);

  const draggingRef = useRef<'candle' | 'screen' | null>(null);
  const layoutRef = useRef({
    cx: 640,
    axisY: 360,
    pxPerCm: 12,
    candleX: 340,
    screenX: 840,
    railTopY: 500,
  });

  const drawFrame = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const p = propsRef.current;
    const cssW = Math.max(320, Math.round(canvas.clientWidth || canvas.getBoundingClientRect().width || 1280));
    const cssH = Math.max(180, Math.round(canvas.clientHeight || canvas.getBoundingClientRect().height || 720));
    const effectiveScale = getEffectiveCanvasScale(canvas);
    const dpr = computeCappedPixelRatio(cssH * effectiveScale, (window.devicePixelRatio || 1) * effectiveScale, 'balanced');
    const backW = Math.round(cssW * dpr);
    const backH = Math.round(cssH * dpr);
    if (canvas.width !== backW || canvas.height !== backH) {
      canvas.width = backW;
      canvas.height = backH;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const state: ConvexLensState = evaluateConvexLens({
      focalLengthCm: p.focalLengthCm,
      objectDistanceCm: p.objectDistanceCm,
      objectHeightCm: OBJECT_HEIGHT_CM,
      screenDistanceCm: p.screenDistanceCm,
      lensHalfApertureCm: LENS_HALF_APERTURE_CM,
      benchMinXCm: BENCH_MIN_X,
      benchMaxXCm: BENCH_MAX_X,
    });

    const s = Math.min(cssW / 1280, cssH / 720);
    const cx = cssW * 0.5;
    const axisY = cssH * 0.49;
    const benchMargin = cssW * 0.055;
    const pxPerCm = (cssW - benchMargin * 2) / (BENCH_MAX_X - BENCH_MIN_X);
    const toX = (xCm: number) => cx + xCm * pxPerCm;
    const toY = (yCm: number) => axisY - yCm * pxPerCm;

    const railTopY = Math.min(cssH - 96 * s, axisY + (LENS_HALF_APERTURE_CM + 4.4) * pxPerCm);
    const railH = Math.max(40, 48 * s);
    const candlePxX = toX(-state.objectDistanceCm);
    const screenPxX = toX(state.screenDistanceCm);

    layoutRef.current = {
      cx,
      axisY,
      pxPerCm,
      candleX: candlePxX,
      screenX: screenPxX,
      railTopY,
    };

    // 1. Photographic tabletop dark studio cyclorama backdrop
    const bgGrad = ctx.createLinearGradient(0, 0, 0, cssH);
    bgGrad.addColorStop(0, '#07101f');
    bgGrad.addColorStop(0.56, '#0c1b33');
    bgGrad.addColorStop(0.84, '#091528');
    bgGrad.addColorStop(1, '#060d1a');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, cssW, cssH);

    // Subtle studio overhead spotlight behind optical lens
    const spot = ctx.createRadialGradient(cx, axisY, 18, cx, axisY, cssW * 0.44);
    spot.addColorStop(0, 'rgba(56, 189, 248, 0.12)');
    spot.addColorStop(0.5, 'rgba(30, 64, 122, 0.05)');
    spot.addColorStop(1, 'rgba(7, 16, 31, 0)');
    ctx.fillStyle = spot;
    ctx.fillRect(0, 0, cssW, cssH);

    // 2. Principal optical axis (dashed) & optical landmarks (2F, F, O, F', 2F')
    ctx.save();
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.42)';
    ctx.lineWidth = 1.4;
    ctx.setLineDash([8, 6]);
    ctx.beginPath();
    ctx.moveTo(toX(BENCH_MIN_X), axisY);
    ctx.lineTo(toX(BENCH_MAX_X), axisY);
    ctx.stroke();
    ctx.setLineDash([]);

    // Vertical faint guide lines at ±f and ±2f
    const marks = [
      { xCm: -2 * state.focalLengthCm, label: '2F', accent: '#38bdf8' },
      { xCm: -state.focalLengthCm, label: 'F', accent: '#f59e0b' },
      { xCm: state.focalLengthCm, label: 'F', accent: '#f59e0b' },
      { xCm: 2 * state.focalLengthCm, label: '2F', accent: '#38bdf8' },
    ];
    for (const m of marks) {
      const mx = toX(m.xCm);
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.14)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(mx, axisY - LENS_HALF_APERTURE_CM * pxPerCm * 1.05);
      ctx.lineTo(mx, railTopY);
      ctx.stroke();

      ctx.fillStyle = m.accent;
      ctx.beginPath();
      ctx.arc(mx, axisY, 4.4 * s, 0, Math.PI * 2);
      ctx.fill();

      ctx.font = canvasMathFont(Math.round(18 * s), 700, 'italic');
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillText(m.label, mx, axisY + 9 * s);
    }

    // Optical center O label
    ctx.fillStyle = '#e2e8f0';
    ctx.font = canvasMathFont(Math.round(18 * s), 700, 'normal');
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText('O', cx + 8 * s, axisY + 8 * s);
    ctx.restore();

    // 3. Full aperture translucent light cone + 4. Three principal rays (clipped cleanly above optical rail)
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, cssW, railTopY);
    ctx.clip();

    if (p.showLightCone && state.coneRays.length === 2) {
      const [topRay, botRay] = state.coneRays;
      if (topRay && botRay) {
        const clipRightX = state.imageType === 'real' ? state.screenDistanceCm : BENCH_MAX_X;
        const evalY = (ray: typeof topRay, xCm: number) => {
          const [p0, p1] = ray.refracted;
          const t = (xCm - p0.x) / Math.max(1e-9, p1.x - p0.x);
          return p0.y + (p1.y - p0.y) * t;
        };

        ctx.save();
        // Incident cone (candle tip -> lens aperture)
        const incGrad = ctx.createLinearGradient(candlePxX, 0, cx, 0);
        incGrad.addColorStop(0, 'rgba(253, 224, 71, 0.24)');
        incGrad.addColorStop(1, 'rgba(253, 224, 71, 0.08)');
        ctx.fillStyle = incGrad;
        ctx.beginPath();
        ctx.moveTo(toX(topRay.incident[0].x), toY(topRay.incident[0].y));
        ctx.lineTo(toX(topRay.incident[1].x), toY(topRay.incident[1].y));
        ctx.lineTo(toX(botRay.incident[1].x), toY(botRay.incident[1].y));
        ctx.closePath();
        ctx.fill();

        // Refracted cone (lens aperture -> screen / bench right)
        const refGrad = ctx.createLinearGradient(cx, 0, toX(clipRightX), 0);
        refGrad.addColorStop(0, 'rgba(253, 224, 71, 0.14)');
        refGrad.addColorStop(0.85, 'rgba(251, 191, 36, 0.18)');
        refGrad.addColorStop(1, 'rgba(251, 191, 36, 0.06)');
        ctx.fillStyle = refGrad;
        ctx.beginPath();
        ctx.moveTo(toX(topRay.refracted[0].x), toY(topRay.refracted[0].y));
        ctx.lineTo(toX(clipRightX), toY(evalY(topRay, clipRightX)));
        ctx.lineTo(toX(clipRightX), toY(evalY(botRay, clipRightX)));
        ctx.lineTo(toX(botRay.refracted[0].x), toY(botRay.refracted[0].y));
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
    }

    // 4. Three principal rays (color-coded for clear causal tracking)
    if (p.showPrincipalRays) {
      const rayPalette = {
        parallel: '#fbbf24', // amber: parallel -> F2
        center: '#38bdf8',   // sky: straight through O
        focal: '#34d399',    // emerald: through F1 -> parallel
        cone: '#fde047',
      };
      for (const ray of state.principalRays) {
        const color = rayPalette[ray.kind];
        const [i0, i1] = ray.incident;
        const [r0, r1] = ray.refracted;
        const stopX = state.imageType === 'real' ? Math.max(state.screenDistanceCm, state.imageDistanceCm ?? state.screenDistanceCm) : BENCH_MAX_X;
        const clampedStopX = Math.min(BENCH_MAX_X, stopX);
        const rT = (clampedStopX - r0.x) / Math.max(1e-9, r1.x - r0.x);
        const endRx = toX(clampedStopX);
        const endRy = toY(r0.y + (r1.y - r0.y) * rT);

        ctx.save();
        ctx.strokeStyle = color;
        ctx.lineWidth = Math.max(2, 2.4 * s);
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(toX(i0.x), toY(i0.y));
        ctx.lineTo(toX(i1.x), toY(i1.y));
        ctx.lineTo(endRx, endRy);
        ctx.stroke();

        drawRayArrowHead(ctx, toX(i0.x), toY(i0.y), toX(i1.x), toY(i1.y), 0.52, color);
        drawRayArrowHead(ctx, toX(r0.x), toY(r0.y), endRx, endRy, 0.45, color);

        // Virtual backward extension (dashed) when u < f
        if (ray.virtualExtension && state.imageDistanceCm !== null && state.imageHeightCm !== null) {
          const [v0] = ray.virtualExtension;
          ctx.setLineDash([7, 6]);
          ctx.globalAlpha = 0.72;
          ctx.beginPath();
          ctx.moveTo(toX(v0.x), toY(v0.y));
          ctx.lineTo(toX(state.imageDistanceCm), toY(state.imageHeightCm));
          ctx.stroke();
          ctx.setLineDash([]);
        }
        ctx.restore();
      }
    }
    ctx.restore();

    // 5. Realistic machined aluminum optical bench rail + centimeter ruler + integrated maker plate
    const railX0 = toX(BENCH_MIN_X) - 16 * s;
    const railW = toX(BENCH_MAX_X) - toX(BENCH_MIN_X) + 32 * s;
    const railGrad = ctx.createLinearGradient(0, railTopY, 0, railTopY + railH);
    railGrad.addColorStop(0, '#334155');
    railGrad.addColorStop(0.28, '#1e293b');
    railGrad.addColorStop(0.85, '#0f172a');
    railGrad.addColorStop(1, '#09111f');
    ctx.fillStyle = railGrad;
    ctx.strokeStyle = '#475569';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.roundRect(railX0, railTopY, railW, railH, 8);
    ctx.fill();
    ctx.stroke();

    // Centimeter ruler graduations along upper rail lip (shared primitives2d)
    drawRulerScale(ctx, {
      minValue: -45,
      maxValue: 45,
      step: 1,
      majorStep: 10,
      midStep: 5,
      y: railTopY + 1,
      scale: s,
      valueToX: toX,
    });

    // Integrated anodized maker plaque flush-mounted at center of optical rail (ADR-051/054)
    const plaqueImg = getRailPlaqueImage();
    if (plaqueImg && plaqueImg.complete && plaqueImg.naturalWidth > 0) {
      const pH = Math.max(20, Math.min(28, railH * 0.56));
      const pW = Math.round(pH * (plaqueImg.naturalWidth / plaqueImg.naturalHeight));
      ctx.drawImage(plaqueImg, Math.round(cx - pW / 2), Math.round(railTopY + railH - pH - 2), pW, pH);
    }

    // 6. Optical mounts (candle stand, lens holder, frosted screen stand)
    const drawStand = (xPx: number, label: string, accent: string, interactive: boolean) => {
      ctx.save();
      // Vertical steel pillar
      ctx.fillStyle = '#64748b';
      ctx.fillRect(xPx - 3.5 * s, axisY, 7 * s, railTopY - axisY);
      // Slider carriage saddle on rail
      const saddleW = 46 * s;
      const saddleH = 22 * s;
      ctx.fillStyle = '#1e293b';
      ctx.strokeStyle = interactive ? accent : '#64748b';
      ctx.lineWidth = interactive ? 2.2 : 1.5;
      ctx.beginPath();
      ctx.roundRect(xPx - saddleW / 2, railTopY - saddleH + 4 * s, saddleW, saddleH, 6);
      ctx.fill();
      ctx.stroke();

      // Label tag under saddle
      ctx.fillStyle = interactive ? accent : '#cbd5e1';
      ctx.font = canvasFont(Math.round(14 * s), 700);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      ctx.fillText(label, xPx, railTopY - saddleH - 2 * s);
      ctx.restore();
    };

    // 7. Realistic BK7 transmissive biconvex glass lens at x = 0
    const lensH = LENS_HALF_APERTURE_CM * pxPerCm;
    const lensHalfThick = Math.max(12, 16 * s);
    drawStand(cx, '凸透镜', '#94a3b8', false);
    ctx.save();
    const glassGrad = ctx.createLinearGradient(cx - lensHalfThick, axisY - lensH, cx + lensHalfThick, axisY + lensH);
    glassGrad.addColorStop(0, 'rgba(186, 230, 253, 0.55)');
    glassGrad.addColorStop(0.32, 'rgba(224, 242, 254, 0.24)');
    glassGrad.addColorStop(0.68, 'rgba(125, 211, 252, 0.34)');
    glassGrad.addColorStop(1, 'rgba(56, 189, 248, 0.52)');
    ctx.fillStyle = glassGrad;
    ctx.strokeStyle = 'rgba(186, 230, 253, 0.92)';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(cx, axisY - lensH);
    ctx.quadraticCurveTo(cx + lensHalfThick * 1.8, axisY, cx, axisY + lensH);
    ctx.quadraticCurveTo(cx - lensHalfThick * 1.8, axisY, cx, axisY - lensH);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Specular glass highlight ribbon
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.62)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(cx - lensHalfThick * 0.38, axisY - lensH * 0.72);
    ctx.quadraticCurveTo(cx - lensHalfThick * 0.95, axisY - lensH * 0.1, cx - lensHalfThick * 0.42, axisY + lensH * 0.54);
    ctx.stroke();
    ctx.restore();

    // 8. Candle object (left, draggable) — steady-state crisp flame (0% idle CPU burn)
    drawStand(candlePxX, '蜡烛（拖动）', '#fbbf24', true);
    drawCandleFlame(ctx, candlePxX, axisY, toY(state.objectHeightCm), 1, 0, 1, 0);

    // 9. Virtual upright magnified image (left side when u < f)
    if (state.imageType === 'virtual' && state.imageDistanceCm !== null && state.imageHeightCm !== null) {
      const vx = toX(Math.max(BENCH_MIN_X + 2, state.imageDistanceCm));
      const vTipY = toY(Math.min(LENS_HALF_APERTURE_CM * 1.45, state.imageHeightCm));
      drawCandleFlame(ctx, vx, axisY, vTipY, 1.15, 0, 0.46, 0);
      ctx.save();
      ctx.fillStyle = '#c4b5fd';
      ctx.font = canvasFont(Math.round(16 * s), 700);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      ctx.fillText('正立放大虚像', vx, Math.max(66 * s, vTipY - 10 * s));
      ctx.restore();
    }

    // 10. Real inverted image indicator in free space + interactive frosted glass screen
    const screenH = Math.max(LENS_HALF_APERTURE_CM * pxPerCm * 1.18, 92 * s);
    drawStand(screenPxX, '光屏（拖动）', state.screenSharpness > 0.85 ? '#34d399' : '#38bdf8', true);

    // Draw translucent real image marker at exact v if off-screen
    if (
      state.imageType === 'real'
      && state.imageDistanceCm !== null
      && state.imageHeightCm !== null
      && state.imageDistanceCm <= BENCH_MAX_X
    ) {
      const imgX = toX(state.imageDistanceCm);
      const imgTipY = toY(Math.max(-LENS_HALF_APERTURE_CM * 1.35, state.imageHeightCm));
      if (Math.abs(state.imageDistanceCm - state.screenDistanceCm) > 1.2) {
        drawCandleFlame(ctx, imgX, axisY, imgTipY, 0.9, 0, 0.25, 0);
      }
    }

    // Frosted ground-glass screen panel
    ctx.save();
    const focused = state.screenSharpness > 0.85;
    ctx.fillStyle = 'rgba(226, 232, 240, 0.16)';
    ctx.strokeStyle = focused ? '#34d399' : '#94a3b8';
    ctx.lineWidth = focused ? 3 : 2;
    ctx.beginPath();
    ctx.roundRect(screenPxX - 5 * s, axisY - screenH * 0.48, 10 * s, screenH * 0.96, 4);
    ctx.fill();
    ctx.stroke();

    // Projected image directly on screen edge (sharp when v == screenX, blurred bokeh when defocused)
    if (state.imageType === 'real') {
      const projTipY = toY(Math.max(-LENS_HALF_APERTURE_CM * 1.15, Math.min(LENS_HALF_APERTURE_CM * 1.15, state.screenProjectedTipYCm)));
      const blurPx = Math.min(14, state.screenBlurRadiusCm * pxPerCm * 0.42);
      const imgAlpha = 0.28 + 0.72 * state.screenSharpness;
      drawCandleFlame(ctx, screenPxX, axisY, projTipY, 0.95, 0, imgAlpha, blurPx);
    }
    ctx.restore();

    // 11. Top-left live status badge + Top-right frosted screen front-view inset
    ctx.save();
    const hudX = 26 * s;
    const hudY = 20 * s;
    const hudW = 486 * s;
    const hudH = 96 * s;
    drawHudCard(ctx, { x: hudX, y: hudY, width: hudW, height: hudH });

    ctx.fillStyle = '#f8fafc';
    ctx.font = canvasFont(Math.round(22 * s), 800);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(state.regimeLabel, hudX + 18 * s, hudY + 14 * s);

    const outsideBench = state.imageDistanceCm !== null
      && (state.imageDistanceCm > BENCH_MAX_X || state.imageDistanceCm < BENCH_MIN_X);
    const vStr = state.imageDistanceCm === null ? '∞' : `${Math.abs(state.imageDistanceCm).toFixed(1)} cm${outsideBench ? '（像超出台面）' : ''}`;
    const magStr = state.magnification === null ? '—' : `${state.magnification.toFixed(2)}×`;
    ctx.fillStyle = '#93c5fd';
    ctx.font = canvasFont(Math.round(16.5 * s), 600);
    ctx.fillText(
      `f = ${state.focalLengthCm} cm · u = ${state.objectDistanceCm.toFixed(1)} cm · v = ${vStr} · 放大率 ${magStr}`,
      hudX + 18 * s,
      hudY + 46 * s,
    );
    ctx.fillStyle = '#fbbf24';
    ctx.font = canvasFont(Math.round(15 * s), 600);
    ctx.fillText(`典型应用：${state.applicationLabel}`, hudX + 18 * s, hudY + 70 * s);

    // Top-right Screen Front-View Inset (shows students live frosted-glass focus clarity!)
    const insetW = 196 * s;
    const insetH = 148 * s;
    const insetX = cssW - insetW - 26 * s;
    const insetY = 20 * s;
    drawHudCard(ctx, {
      x: insetX,
      y: insetY,
      width: insetW,
      height: insetH,
      fill: 'rgba(9, 19, 36, 0.90)',
      stroke: focused ? '#34d399' : 'rgba(148, 163, 184, 0.45)',
      lineWidth: focused ? 2.2 : 1.5,
    });

    ctx.fillStyle = focused ? '#6ee7b7' : '#cbd5e1';
    ctx.font = canvasFont(Math.round(15 * s), 700);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    const screenStatus = state.imageType === 'real'
      ? (focused ? '光屏实景 · 对焦清晰' : `光屏实景 · 模糊 (${Math.round(state.screenSharpness * 100)}%)`)
      : (state.imageType === 'virtual' ? '光屏实景 · 虚像不可承接' : '光屏实景 · 平行光斑');
    ctx.fillText(screenStatus, insetX + insetW / 2, insetY + 10 * s);

    // Clip inside inset frosted-glass aperture
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(insetX + 10 * s, insetY + 34 * s, insetW - 20 * s, insetH - 44 * s, 8);
    ctx.clip();
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(insetX + 10 * s, insetY + 34 * s, insetW - 20 * s, insetH - 44 * s);

    const insetCx = insetX + insetW / 2;
    const insetAxisY = insetY + 56 * s;
    if (state.imageType === 'real') {
      const scaledH = Math.max(16 * s, Math.min(72 * s, Math.abs(state.screenProjectedTipYCm) * pxPerCm * 0.55));
      const blurInset = Math.min(16, state.screenBlurRadiusCm * pxPerCm * 0.55);
      drawCandleFlame(ctx, insetCx, insetAxisY, insetAxisY + scaledH, 1.0, 0, 0.35 + 0.65 * state.screenSharpness, blurInset);
    } else {
      // Soft diffused amber light patch on screen when no real image forms
      const patchR = Math.max(22 * s, Math.min(48 * s, state.screenBlurRadiusCm * pxPerCm * 0.45));
      const patchGrad = ctx.createRadialGradient(insetCx, insetY + 86 * s, 2, insetCx, insetY + 86 * s, patchR);
      patchGrad.addColorStop(0, 'rgba(253, 224, 71, 0.36)');
      patchGrad.addColorStop(0.6, 'rgba(251, 146, 60, 0.16)');
      patchGrad.addColorStop(1, 'rgba(251, 146, 60, 0)');
      ctx.fillStyle = patchGrad;
      ctx.fillRect(insetX + 10 * s, insetY + 34 * s, insetW - 20 * s, insetH - 44 * s);
    }
    ctx.restore();
    ctx.restore();

    // Publish dataset attributes for E2E & verification
    canvas.dataset.regime = state.regime;
    canvas.dataset.uCm = state.objectDistanceCm.toFixed(1);
    canvas.dataset.vCm = state.imageDistanceCm === null ? 'inf' : state.imageDistanceCm.toFixed(2);
    canvas.dataset.sharpness = state.screenSharpness.toFixed(3);
    canvas.dataset.renderEvidence = 'drawn';
  }, []);

  // Pure on-demand rendering: repaint immediately when optical parameters change (0% idle CPU/GPU)
  useEffect(() => {
    drawFrame();
  }, [
    drawFrame,
    props.focalLengthCm,
    props.objectDistanceCm,
    props.screenDistanceCm,
    props.showPrincipalRays,
    props.showLightCone,
  ]);

  useEffect(() => {
    let disposed = false;
    getRailPlaqueImage(() => {
      if (!disposed) drawFrame();
    });
    void ensureFontsReady().then(() => {
      if (!disposed) drawFrame();
    });

    const canvas = canvasRef.current;
    const onViewportResize = () => drawFrame();
    const observer = canvas ? new ResizeObserver(onViewportResize) : null;
    if (canvas && observer) observer.observe(canvas);
    window.addEventListener('resize', onViewportResize);

    return () => {
      disposed = true;
      observer?.disconnect();
      window.removeEventListener('resize', onViewportResize);
    };
  }, [drawFrame]);

  const updateDrag = (clientX: number) => {
    const canvas = canvasRef.current;
    const target = draggingRef.current;
    if (!canvas || !target) return;
    const { x: localX } = clientToLogicalPoint(canvas, clientX, 0);
    const { cx, pxPerCm } = layoutRef.current;
    const xCm = (localX - cx) / Math.max(1, pxPerCm);
    const f = propsRef.current.focalLengthCm;

    if (target === 'candle') {
      const rawU = Math.max(4, Math.min(42, -xCm));
      const snapped = snapOpticalDistance(rawU, f, 0.7);
      propsRef.current.onChangeObjectDistance(Math.round(snapped * 2) / 2);
    } else {
      const rawScreen = Math.max(6, Math.min(44, xCm));
      // Magnetic snap to exact real image distance v if within 0.8 cm
      const u = propsRef.current.objectDistanceCm;
      let finalScreen = rawScreen;
      if (u > f + 0.3) {
        const exactV = (u * f) / (u - f);
        if (Math.abs(rawScreen - exactV) <= 0.85) {
          finalScreen = Math.max(6, Math.min(44, exactV));
        }
      }
      propsRef.current.onChangeScreenDistance(Math.round(finalScreen * 2) / 2);
    }
  };

  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    window.getSelection()?.removeAllRanges();
    const canvas = canvasRef.current;
    if (!canvas) return;
    const { x } = clientToLogicalPoint(canvas, e.clientX, e.clientY);
    const { candleX, screenX, cx } = layoutRef.current;
    const hitTol = e.pointerType === 'touch' ? 48 : 34;

    if (Math.abs(x - candleX) <= hitTol) {
      draggingRef.current = 'candle';
    } else if (Math.abs(x - screenX) <= hitTol) {
      draggingRef.current = 'screen';
    } else if (x < cx - 20) {
      draggingRef.current = 'candle';
    } else if (x > cx + 20) {
      draggingRef.current = 'screen';
    } else {
      return;
    }
    e.preventDefault();
    canvas.setPointerCapture(e.pointerId);
    updateDrag(e.clientX);
  };

  const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!draggingRef.current) return;
    updateDrag(e.clientX);
  };

  const onPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!draggingRef.current) return;
    draggingRef.current = null;
    try {
      canvasRef.current?.releasePointerCapture(e.pointerId);
    } catch {
      // ignore if capture already released
    }
  };

  return (
    <canvas
      ref={canvasRef}
      className="joule-canvas"
      aria-label="凸透镜成像规律二维交互实验画面"
      data-testid="convex-lens-canvas"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onDragStart={(e) => e.preventDefault()}
      style={{
        width: '100%',
        height: '100%',
        display: 'block',
        background: COLORS.stageBg,
        userSelect: 'none',
        WebkitUserSelect: 'none',
        touchAction: 'none',
        cursor: 'ew-resize',
      }}
    />
  );
}
