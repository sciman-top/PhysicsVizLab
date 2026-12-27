import { useCallback, useEffect, useRef } from 'react';
import quadCenterPlaqueUrl from '../../../assets/nameplates/quad-center-plaque.png';
import { canvasFont } from '../../design/tokens';
import { stepThermalRelaxation } from '../../domain/dynamics';
import { evaluateRheostatBulbCircuit } from '../../domain/rheostat-circuit';
import {
  drawBrassLug,
  drawRealisticBattery,
  drawRealisticBulb,
  drawRealisticSwitch,
} from '../circuit2d/components';
import { drawCornerAttributionImprint } from '../primitives2d';
import { bindPageVisibilityPause, computeCappedPixelRatio } from '../qualityGovernor';
import { clientToLogicalPoint, getEffectiveCanvasScale } from '../../runtime/viewportScale';
import {
  EQUIV_QUAD_CODES,
  FOUR_CONN_QUAD_CODES,
  R_MAX_OHM,
  V3_WIRE_TURNS,
  evaluateLegacyConn,
  getAnalysisCopy,
  type LegacyConnCode,
} from './legacyAdapter';

export type QuadVariant = 'equiv' | 'quad';

let cachedQuadPlaqueImg: HTMLImageElement | null = null;
function getQuadCenterPlaqueImage(onReady?: () => void): HTMLImageElement | null {
  if (typeof Image === 'undefined') return null;
  if (!cachedQuadPlaqueImg) {
    const img = new Image();
    img.src = quadCenterPlaqueUrl;
    cachedQuadPlaqueImg = img;
  }
  if (!cachedQuadPlaqueImg.complete && onReady) {
    cachedQuadPlaqueImg.addEventListener('load', onReady, { once: true });
  }
  return cachedQuadPlaqueImg;
}

type Props = {
  variant: QuadVariant;
  positions: readonly [number, number, number, number];
  independentDrag: boolean;
  onDragPosition: (panelIndex: number, nextP: number) => void;
};

type PanelHitRect = {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
};

function getRheostat2DGeometry(rx: number, ry: number, rw: number, rh: number) {
  // Generous exposed white porcelain shoulders at both ends before the metal end clamps
  const capW = Math.max(15, rw * 0.088);
  const clampW = 5.5;
  const clampLeftX = rx + capW;
  const clampRightX = rx + rw - capW - clampW;
  const termAY = ry + rh + 16;
  return {
    capW,
    clampW,
    clampLeftX,
    clampRightX,
    coilStartX: clampLeftX + clampW + 2,
    coilEndX: clampRightX - 2,
    termA: { x: clampLeftX + clampW / 2, y: termAY },
    termB: { x: clampRightX + clampW / 2, y: termAY },
    termC: { x: rx - 18, y: ry - 12 },
    termD: { x: rx + rw + 18, y: ry - 12 },
  };
}

function drawRealisticRheostat2D(
  ctx: CanvasRenderingContext2D,
  rx: number,
  ry: number,
  rw: number,
  rh: number,
  pVal: number,
  code: LegacyConnCode,
  activeSegment: 'AP' | 'BP' | 'AB' | 'NONE',
  s: number,
) {
  ctx.save();
  const geo = getRheostat2DGeometry(rx, ry, rw, rh);

  // 1. White glazed ceramic core with exposed shoulders
  const tubeGrad = ctx.createLinearGradient(0, ry, 0, ry + rh);
  tubeGrad.addColorStop(0, '#ffffff');
  tubeGrad.addColorStop(0.25, '#f8fafc');
  tubeGrad.addColorStop(0.7, '#e2e8f0');
  tubeGrad.addColorStop(1, '#94a3b8');
  ctx.fillStyle = tubeGrad;
  ctx.strokeStyle = '#64748b';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.roundRect(rx, ry, rw, rh, 6);
  ctx.fill();
  ctx.stroke();

  // 2. Chrome end clamping rings + lower terminal ear tabs directly at coil ends
  const clampGrad = ctx.createLinearGradient(0, ry - 2, 0, ry + rh + 2);
  clampGrad.addColorStop(0, '#cbd5e1');
  clampGrad.addColorStop(0.35, '#ffffff');
  clampGrad.addColorStop(0.75, '#94a3b8');
  clampGrad.addColorStop(1, '#475569');
  ctx.fillStyle = clampGrad;
  ctx.fillRect(geo.clampLeftX, ry - 1, geo.clampW, rh + 2);
  ctx.fillRect(geo.clampRightX, ry - 1, geo.clampW, rh + 2);
  // Lower ear tabs descending from end clamps to A & B terminals
  ctx.fillRect(geo.termA.x - 3, ry + rh, 6, 14);
  ctx.fillRect(geo.termB.x - 3, ry + rh, 6, 14);

  // 3. 22 crisp, sparse 3D-shaded coil turns (consistent with V3 3D GLB!)
  const coilStartX = geo.coilStartX;
  const coilEndX = geo.coilEndX;
  const coilW = coilEndX - coilStartX;
  const turns = V3_WIRE_TURNS;
  const pitch = coilW / turns;
  const wireW = Math.max(2.2, pitch * 0.62);

  const redTurnGrad = ctx.createLinearGradient(0, ry, 0, ry + rh);
  redTurnGrad.addColorStop(0, '#fca5a5');
  redTurnGrad.addColorStop(0.28, '#ef4444');
  redTurnGrad.addColorStop(0.72, '#dc2626');
  redTurnGrad.addColorStop(1, '#991b1b');

  const darkTurnGrad = ctx.createLinearGradient(0, ry, 0, ry + rh);
  darkTurnGrad.addColorStop(0, '#475569');
  darkTurnGrad.addColorStop(0.3, '#1e293b');
  darkTurnGrad.addColorStop(0.75, '#0f172a');
  darkTurnGrad.addColorStop(1, '#020617');

  for (let i = 0; i < turns; i += 1) {
    const u = (i + 0.5) / turns;
    const tx = coilStartX + i * pitch + (pitch - wireW) / 2;
    const isRed = activeSegment === 'AB'
      || (activeSegment === 'AP' && u <= pVal + 0.008)
      || (activeSegment === 'BP' && u >= pVal - 0.008);

    ctx.fillStyle = isRed ? redTurnGrad : darkTurnGrad;
    ctx.beginPath();
    ctx.roundRect(tx, ry + 1, wireW, rh - 2, 1.5);
    ctx.fill();

    // Subtle specular highlight
    ctx.fillStyle = isRed ? 'rgba(255,255,255,0.48)' : 'rgba(255,255,255,0.24)';
    ctx.fillRect(tx + 0.4, ry + 3.5, Math.max(1, wireW - 0.8), 2.2);
  }

  // 4. Midline silver scraped contact track (turns red on active section)
  const trackY = ry + rh * 0.48;
  const trackH = 4.5;
  ctx.fillStyle = '#cbd5e1';
  ctx.fillRect(coilStartX, trackY, coilW, trackH);
  if (activeSegment !== 'NONE') {
    const r0 = activeSegment === 'BP' ? pVal : 0;
    const r1 = activeSegment === 'AP' ? pVal : 1;
    ctx.fillStyle = '#ef4444';
    ctx.fillRect(coilStartX + r0 * coilW, trackY, (r1 - r0) * coilW, trackH);
  }

  // 5. Continuous upper chrome conducting rod
  const rodH = 6.5;
  const rodY = ry - 15;
  const rodGrad = ctx.createLinearGradient(0, rodY, 0, rodY + rodH);
  rodGrad.addColorStop(0, '#64748b');
  rodGrad.addColorStop(0.3, '#ffffff');
  rodGrad.addColorStop(0.7, '#cbd5e1');
  rodGrad.addColorStop(1, '#334155');
  ctx.fillStyle = rodGrad;
  ctx.fillRect(rx - 14, rodY, rw + 28, rodH);

  // 6. Cast-iron A-frame brackets on both ends
  for (const isRight of [false, true]) {
    const bx = isRight ? rx + rw : rx - 14;
    ctx.fillStyle = '#1e293b';
    ctx.strokeStyle = '#64748b';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    if (!isRight) {
      ctx.moveTo(bx + 14, ry - 20);
      ctx.lineTo(bx + 2, ry - 20);
      ctx.lineTo(bx + 2, ry + rh + 4);
      ctx.lineTo(bx - 8, ry + rh + 16);
      ctx.lineTo(bx + 14, ry + rh + 16);
    } else {
      ctx.moveTo(bx, ry - 20);
      ctx.lineTo(bx + 12, ry - 20);
      ctx.lineTo(bx + 12, ry + rh + 4);
      ctx.lineTo(bx + 22, ry + rh + 16);
      ctx.lineTo(bx, ry + rh + 16);
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }

  // 7. Physical leads connecting winding ends straight into A & B end-clamp terminals
  const isAActive = activeSegment === 'AP' || activeSegment === 'AB';
  const isBActive = activeSegment === 'BP' || activeSegment === 'AB';
  ctx.lineWidth = 2.6;
  ctx.lineCap = 'round';
  ctx.strokeStyle = isAActive ? '#ef4444' : '#334155';
  ctx.beginPath();
  ctx.moveTo(coilStartX + 1, ry + rh - 2);
  ctx.lineTo(geo.termA.x, geo.termA.y);
  ctx.stroke();

  ctx.strokeStyle = isBActive ? '#ef4444' : '#334155';
  ctx.beginPath();
  ctx.moveTo(coilEndX - 1, ry + rh - 2);
  ctx.lineTo(geo.termB.x, geo.termB.y);
  ctx.stroke();

  // 8. Sculpted Slider assembly P (ergonomic bakelite knob + chrome sleeve + beveled wiper blade + large P badge)
  const sliderX = coilStartX + pVal * coilW;

  // Ergonomic black bakelite slider knob with top highlight
  const knobGrad = ctx.createLinearGradient(0, ry - 29, 0, ry - 15);
  knobGrad.addColorStop(0, '#475569');
  knobGrad.addColorStop(0.35, '#1e293b');
  knobGrad.addColorStop(1, '#020617');
  ctx.fillStyle = knobGrad;
  ctx.strokeStyle = '#38bdf8';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.roundRect(sliderX - 15, ry - 27, 30, 12, 4.5);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = 'rgba(226, 232, 240, 0.35)';
  ctx.fillRect(sliderX - 10, ry - 25.2, 20, 2);

  // Chrome collar sleeve riding over metal rod
  const colGrad = ctx.createLinearGradient(0, rodY - 2, 0, rodY + rodH + 2);
  colGrad.addColorStop(0, '#94a3b8');
  colGrad.addColorStop(0.35, '#ffffff');
  colGrad.addColorStop(0.8, '#64748b');
  colGrad.addColorStop(1, '#334155');
  ctx.fillStyle = colGrad;
  ctx.strokeStyle = '#334155';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.roundRect(sliderX - 9, rodY - 1.5, 18, rodH + 3, 2);
  ctx.fill();
  ctx.stroke();

  // Vertical metallic spring wiper arm down to midline track
  const armGrad = ctx.createLinearGradient(sliderX - 4, 0, sliderX + 4, 0);
  armGrad.addColorStop(0, '#94a3b8');
  armGrad.addColorStop(0.45, '#f8fafc');
  armGrad.addColorStop(1, '#475569');
  ctx.fillStyle = armGrad;
  ctx.strokeStyle = '#334155';
  ctx.lineWidth = 1;
  ctx.fillRect(sliderX - 4, rodY + rodH, 8, trackY - (rodY + rodH) + trackH + 1);
  ctx.strokeRect(sliderX - 4, rodY + rodH, 8, trackY - (rodY + rodH) + trackH + 1);

  // Bright silver contact shoe
  ctx.fillStyle = '#ffffff';
  ctx.strokeStyle = '#38bdf8';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.arc(sliderX, trackY + trackH / 2, 4, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Classroom-legible large floating P badge (scaled cleanly with panel size)
  const pR = Math.max(10.5, 13 * s);
  const pY = ry - Math.max(30, 36 * s);
  ctx.fillStyle = '#0284c7';
  ctx.strokeStyle = '#7dd3fc';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(sliderX, pY, pR, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#ffffff';
  ctx.font = canvasFont(Math.round(Math.max(13, 15.5 * s)), 700);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('P', sliderX, pY + 0.5);

  // 9. Classroom-legible Terminal badges A / B / C / D
  const drawTerm = (label: string, cx: number, cy: number, active: boolean, redAccent: boolean) => {
    const r = 14.5;
    ctx.fillStyle = '#d97706';
    ctx.beginPath();
    ctx.arc(cx, cy, r + 2.2, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = active ? (redAccent ? '#ef4444' : '#0284c7') : '#0f172a';
    ctx.strokeStyle = active ? (redAccent ? '#fecaca' : '#bae6fd') : '#64748b';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#ffffff';
    ctx.font = canvasFont(17, 700);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, cx, cy + 0.5);
  };

  drawTerm('C', geo.termC.x, geo.termC.y, code.includes('C'), false);
  drawTerm('D', geo.termD.x, geo.termD.y, code.includes('D'), false);
  drawTerm('A', geo.termA.x, geo.termA.y, code.includes('A'), true);
  drawTerm('B', geo.termB.x, geo.termB.y, code.includes('B'), true);

  ctx.restore();
}

function drawCircuitPanel(
  ctx: CanvasRenderingContext2D,
  code: LegacyConnCode,
  sliderP: number,
  bx: number,
  by: number,
  bw: number,
  bh: number,
  displayBrightness?: number,
): PanelHitRect {
  const { adapter, state } = evaluateLegacyConn(code, sliderP);
  const copy = getAnalysisCopy(code, sliderP);
  const bulbState = evaluateRheostatBulbCircuit(adapter.canonical, sliderP, R_MAX_OHM);
  const s = Math.max(0.62, Math.min(1.08, Math.min(bw / 640, bh / 340)));

  // Card frame
  ctx.save();
  ctx.fillStyle = 'rgba(13, 24, 42, 0.92)';
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.24)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.roundRect(bx, by, bw, bh, 14);
  ctx.fill();
  ctx.stroke();

  // Top-left connection pill (back-row classroom legible)
  const pillW = 106 * s;
  const pillH = 36 * s;
  ctx.fillStyle = 'rgba(15, 23, 42, 0.96)';
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.78)';
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.roundRect(bx + 14, by + 12, pillW, pillH, pillH / 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#f8fafc';
  ctx.font = canvasFont(Math.round(22 * s), 700);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(adapter.label, bx + 14 + pillW / 2, by + 12 + pillH / 2 + 0.5);

  // Component coordinates (extra top headroom so P badge & top wire never collide or clip)
  const bulbX = bx + bw * 0.16;
  const bulbY = by + bh * 0.38;
  const batX = bx + bw * 0.17;
  const batY = by + bh * 0.85;
  const swX = bx + bw * 0.65;
  const swY = by + bh * 0.85;
  const rheoX = bx + bw * 0.44;
  const rheoY = by + bh * 0.29;
  const rheoW = bw * 0.47;
  const rheoH = Math.max(36, Math.min(54, bh * 0.17));

  // Brightness strictly derived from single-source Ohm's law & Joule power (I = U/(R_L+R_eff), P = I²R_L),
  // optionally filtered through realistic tungsten filament thermal inertia (heat ~75 ms, cool ~145 ms).
  const brightness = displayBrightness ?? bulbState.brightness;

  // Wire anchor points
  const batNegX = batX - 62 * s;
  const batNegY = batY;
  const batPosX = batX + 62 * s;
  const batPosY = batY;
  const bulbInX = bulbX - 26 * s;
  const bulbInY = bulbY + 19 * s;
  const bulbOutX = bulbX + 26 * s;
  const bulbOutY = bulbY + 19 * s;
  const swInX = swX - 42 * s;
  const swInY = swY + 2 * s;
  const swOutX = swX + 42 * s;
  const swOutY = swY + 2 * s;

  const { termA, termB, termC, termD, coilStartX, coilEndX } = getRheostat2DGeometry(rheoX, rheoY, rheoW, rheoH);

  // 1. Draw yellow connecting wires FIRST (underneath rheostat terminals & resistance card -> zero letter occlusion)
  ctx.strokeStyle = '#facc15';
  ctx.lineWidth = Math.max(2.2, 3.0 * s);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // Wire 1: Battery (-) -> Bulb left
  ctx.beginPath();
  ctx.moveTo(batNegX, batNegY);
  ctx.bezierCurveTo(batNegX - 32 * s, batNegY, bulbInX - 32 * s, bulbInY + 28 * s, bulbInX, bulbInY);
  ctx.stroke();

  // Wire 2: Battery (+) -> Switch left
  ctx.beginPath();
  ctx.moveTo(batPosX, batPosY);
  ctx.bezierCurveTo(batPosX + 40 * s, batPosY, swInX - 40 * s, swInY, swInX, swInY);
  ctx.stroke();

  // Wire 3 & 4: Unified supply polarity across 2D & 3D via adapter.inTerm / adapter.outTerm:
  // Battery (+) -> Switch -> inTerm -> [Rheostat] -> outTerm -> Bulb -> Battery (-).
  const underCardY = by + bh * 0.74;
  const ceilY = by + 7;

  const wireSwitchToTerm = (term: 'A' | 'B' | 'C' | 'D') => {
    ctx.beginPath();
    ctx.moveTo(swOutX, swOutY);
    if (term === 'A') {
      ctx.bezierCurveTo(swOutX + 24 * s, swOutY, swOutX + 22 * s, underCardY, swX, underCardY);
      ctx.bezierCurveTo(rheoX - 24 * s, underCardY, termA.x - 14 * s, termA.y + 34 * s, termA.x, termA.y);
    } else if (term === 'B') {
      ctx.bezierCurveTo(swOutX + 34 * s, swOutY, termB.x + 28 * s, termB.y + 30 * s, termB.x, termB.y);
    } else if (term === 'D') {
      // Route cleanly past the right bracket while staying clear of the lower-right corner watermark
      const rightLaneX = Math.min(bx + bw - 22 * s, Math.max(termD.x + 22 * s, rheoX + rheoW + 34 * s));
      ctx.bezierCurveTo(rightLaneX, swOutY - 12 * s, rightLaneX, termD.y + 38 * s, termD.x, termD.y);
    } else {
      // Switch -> C: route below resistance card then up the left side of rheostat (avoids bulb & card)
      const leftLaneX = rheoX - 28 * s;
      ctx.bezierCurveTo(swOutX + 24 * s, swOutY, swOutX + 22 * s, underCardY, swX, underCardY);
      ctx.bezierCurveTo(leftLaneX, underCardY, leftLaneX - 10 * s, termC.y + 18 * s, termC.x, termC.y);
    }
    ctx.stroke();
  };

  const wireBulbToTerm = (term: 'A' | 'B' | 'C' | 'D') => {
    ctx.beginPath();
    ctx.moveTo(bulbOutX, bulbOutY);
    if (term === 'D') {
      ctx.bezierCurveTo(bulbOutX + 56 * s, ceilY, rheoX + rheoW * 0.55, ceilY, termD.x, termD.y);
    } else if (term === 'C') {
      ctx.bezierCurveTo(bulbOutX + 35 * s, bulbOutY - 20 * s, termC.x - 36 * s, termC.y - 14 * s, termC.x, termC.y);
    } else if (term === 'A') {
      // Route below the left bracket foot and up into A so wire never crosses the bracket
      ctx.bezierCurveTo(bulbOutX + 36 * s, bulbOutY + 26 * s, termA.x - 18 * s, termA.y + 34 * s, termA.x, termA.y);
    } else {
      // Bulb -> B: route cleanly below resistance card (underCardY) so wire never cuts behind the card
      ctx.bezierCurveTo(bulbOutX + 36 * s, underCardY + 6 * s, rheoX + rheoW * 0.72, underCardY + 6 * s, termB.x, termB.y);
    }
    ctx.stroke();
  };

  wireSwitchToTerm(adapter.inTerm);
  wireBulbToTerm(adapter.outTerm);

  // 2. Draw physical components & rheostat ON TOP of wires (A/B/C/D badges stay 100% legible)
  drawRealisticBulb(ctx, bulbX, bulbY, brightness, s);
  drawRealisticBattery(ctx, batX, batY, s);
  drawRealisticSwitch(ctx, swX, swY, s);
  drawBrassLug(ctx, batNegX, batNegY, s);
  drawBrassLug(ctx, bulbInX, bulbInY, s);
  drawBrassLug(ctx, bulbOutX, bulbOutY, s);
  drawBrassLug(ctx, batPosX, batPosY, s);
  drawBrassLug(ctx, swInX, swInY, s);
  drawBrassLug(ctx, swOutX, swOutY, s);
  drawRealisticRheostat2D(ctx, rheoX, rheoY, rheoW, rheoH, sliderP, code, state.activeSegment, s);

  // 3. Prominent glowing resistance card below rheostat (drawn above wires so zero line clipping)
  const isLongLabel = copy.cardValue.length > 14;
  const cardW = Math.min((isLongLabel ? 336 : 284) * s, rheoW * 1.12);
  const cardH = 44 * s;
  const cardX = rheoX + rheoW / 2 - cardW / 2;
  const cardY = by + bh * 0.56;
  ctx.fillStyle = 'rgba(12, 23, 40, 0.97)';
  ctx.strokeStyle = state.activeSegment === 'NONE' ? '#fbbf24' : '#38bdf8';
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.roundRect(cardX, cardY, cardW, cardH, 12);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = state.activeSegment === 'NONE' ? '#fde68a' : '#7dd3fc';
  ctx.font = canvasFont(Math.round((isLongLabel ? 19.5 : 26) * s), 700);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(copy.cardValue, cardX + cardW / 2, cardY + cardH / 2 + 1);

  ctx.restore();

  return {
    x0: coilStartX,
    x1: coilEndX,
    y0: rheoY - 48,
    y1: rheoY + rheoH + 16,
  };
}

/** Asymmetric incandescent tungsten filament time constants (radiative cooling > resistive heating). */
const BULB_THERMAL_TAU_RISE_S = 0.075;
const BULB_THERMAL_TAU_FALL_S = 0.145;

export function RheostatQuad2D({ variant, positions, independentDrag, onDragPosition }: Props) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const hitRectsRef = useRef<PanelHitRect[]>([]);
  const draggingPanelRef = useRef<number | null>(null);
  const displayedBrightnessRef = useRef<[number, number, number, number] | null>(null);
  const targetBrightnessRef = useRef<[number, number, number, number]>([0, 0, 0, 0]);
  const positionsRef = useRef(positions);
  const codesRef = useRef(variant === 'equiv' ? EQUIV_QUAD_CODES : FOUR_CONN_QUAD_CODES);
  const variantRef = useRef(variant);

  const codes = variant === 'equiv' ? EQUIV_QUAD_CODES : FOUR_CONN_QUAD_CODES;

  const computeTargets = useCallback(
    (activeCodes: readonly LegacyConnCode[], activePositions: readonly [number, number, number, number]): [number, number, number, number] => [
      evaluateRheostatBulbCircuit(evaluateLegacyConn(activeCodes[0]!, activePositions[0]).adapter.canonical, activePositions[0], R_MAX_OHM).brightness,
      evaluateRheostatBulbCircuit(evaluateLegacyConn(activeCodes[1]!, activePositions[1]).adapter.canonical, activePositions[1], R_MAX_OHM).brightness,
      evaluateRheostatBulbCircuit(evaluateLegacyConn(activeCodes[2]!, activePositions[2]).adapter.canonical, activePositions[2], R_MAX_OHM).brightness,
      evaluateRheostatBulbCircuit(evaluateLegacyConn(activeCodes[3]!, activePositions[3]).adapter.canonical, activePositions[3], R_MAX_OHM).brightness,
    ],
    [],
  );

  const drawAll = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const cssW = Math.max(320, Math.round(canvas.clientWidth || canvas.getBoundingClientRect().width || 1280));
    const cssH = Math.max(240, Math.round(canvas.clientHeight || canvas.getBoundingClientRect().height || 720));
    const effectiveScale = getEffectiveCanvasScale(canvas);
    const dpr = computeCappedPixelRatio(cssH * effectiveScale, (window.devicePixelRatio || 1) * effectiveScale, 'balanced');

    if (canvas.width !== Math.round(cssW * dpr) || canvas.height !== Math.round(cssH * dpr)) {
      canvas.width = Math.round(cssW * dpr);
      canvas.height = Math.round(cssH * dpr);
    }

    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#0a1526';
    ctx.fillRect(0, 0, cssW, cssH);

    const activeCodes = codesRef.current;
    const activePositions = positionsRef.current;
    const targets = computeTargets(activeCodes, activePositions);
    targetBrightnessRef.current = targets;
    if (!displayedBrightnessRef.current) {
      displayedBrightnessRef.current = [...targets];
    }
    const displayed = displayedBrightnessRef.current;

    const pad = 12;
    const gap = 20;
    const cellW = (cssW - pad * 2 - gap) / 2;
    const cellH = (cssH - pad * 2 - gap) / 2;
    const rects: PanelHitRect[] = [];

    for (let i = 0; i < 4; i += 1) {
      const col = i % 2;
      const row = Math.floor(i / 2);
      const px = pad + col * (cellW + gap);
      const py = pad + row * (cellH + gap);
      const hr = drawCircuitPanel(ctx, activeCodes[i]!, activePositions[i] ?? 0.5, px, py, cellW, cellH, displayed[i]);
      rects.push(hr);
    }

    // Pre-baked anodized center cross-divider bridge & riveted maker plaque
    // (`assets/nameplates/quad-center-plaque.png`, 1024x64 RGB).
    // Serves as the structural horizontal divider bridge across the central 2x2 junction
    // so removing the inlined Base64 PNG leaves the divider bridge missing, while centered
    // placement resists text replacement & edge cropping (ADR-051 / ADR-054).
    const plaqueImg = getQuadCenterPlaqueImage();
    if (plaqueImg && plaqueImg.complete && plaqueImg.naturalWidth > 0) {
      const bridgeH = Math.max(24, Math.min(32, Math.round(cssH * 0.030)));
      const bridgeW = Math.min(cssW - pad * 2, Math.round(bridgeH * (plaqueImg.naturalWidth / plaqueImg.naturalHeight)));
      const bridgeX = Math.round((cssW - bridgeW) / 2);
      const bridgeY = Math.round((cssH - bridgeH) / 2);
      const midY = Math.round(cssH / 2);
      ctx.save();
      if (bridgeX > pad + 6) {
        ctx.strokeStyle = 'rgba(71, 108, 148, 0.42)';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(pad, midY);
        ctx.lineTo(bridgeX + 10, midY);
        ctx.moveTo(bridgeX + bridgeW - 10, midY);
        ctx.lineTo(cssW - pad, midY);
        ctx.stroke();
      }
      ctx.drawImage(plaqueImg, bridgeX, bridgeY, bridgeW, bridgeH);
      ctx.restore();
    }

    drawCornerAttributionImprint(ctx, cssW, cssH);

    hitRectsRef.current = rects;
  }, [computeTargets]);

  const rafIdRef = useRef(0);
  const lastTsRef = useRef(0);
  const hiddenRef = useRef(typeof document !== 'undefined' && document.hidden);
  const drawAllRef = useRef(drawAll);
  useEffect(() => {
    drawAllRef.current = drawAll;
  }, [drawAll]);

  const ensureThermalLoop = useCallback(() => {
    if (hiddenRef.current || rafIdRef.current !== 0) return;
    const cur = displayedBrightnessRef.current;
    const curTargets = targetBrightnessRef.current;
    if (!cur || !cur.some((val, idx) => Math.abs(val - curTargets[idx]!) >= 0.0012)) return;

    const stepThermal = (now: number) => {
      rafIdRef.current = 0;
      if (hiddenRef.current) {
        lastTsRef.current = 0;
        return;
      }
      const dt = lastTsRef.current > 0 ? Math.min(0.05, Math.max(0, (now - lastTsRef.current) / 1000)) : 1 / 60;
      lastTsRef.current = now;
      const displayed = displayedBrightnessRef.current;
      const targets = targetBrightnessRef.current;
      if (!displayed) return;
      let stillMoving = false;
      for (let i = 0; i < 4; i += 1) {
        const nextVal = stepThermalRelaxation(
          displayed[i]!,
          targets[i]!,
          BULB_THERMAL_TAU_RISE_S,
          BULB_THERMAL_TAU_FALL_S,
          dt,
        );
        if (Math.abs(nextVal - targets[i]!) < 0.0012) {
          displayed[i] = targets[i]!;
        } else {
          displayed[i] = nextVal;
          stillMoving = true;
        }
      }
      drawAllRef.current();
      if (stillMoving) {
        rafIdRef.current = window.requestAnimationFrame(stepThermal);
      } else {
        lastTsRef.current = 0;
      }
    };

    rafIdRef.current = window.requestAnimationFrame(stepThermal);
  }, []);

  useEffect(() => {
    const unbindVisibility = bindPageVisibilityPause(
      () => {
        hiddenRef.current = true;
        if (rafIdRef.current) {
          window.cancelAnimationFrame(rafIdRef.current);
          rafIdRef.current = 0;
        }
        lastTsRef.current = 0;
      },
      () => {
        hiddenRef.current = false;
        ensureThermalLoop();
      },
    );
    return () => {
      unbindVisibility();
      if (rafIdRef.current) {
        window.cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = 0;
      }
    };
  }, [ensureThermalLoop]);

  useEffect(() => {
    positionsRef.current = positions;
    codesRef.current = codes;
    const targets = computeTargets(codes, positions);
    targetBrightnessRef.current = targets;
    if (!displayedBrightnessRef.current || variantRef.current !== variant) {
      // Snap immediately on mount or variant switch so initial frame is steady-state exact
      variantRef.current = variant;
      displayedBrightnessRef.current = [...targets];
      getQuadCenterPlaqueImage(() => drawAllRef.current());
      drawAllRef.current();
      return;
    }

    // Immediate repaint for slider position while persistent thermal rAF continues uninterrupted
    drawAllRef.current();
    ensureThermalLoop();
  }, [codes, computeTargets, ensureThermalLoop, positions, variant]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const onResize = () => drawAll();
    const obs = new ResizeObserver(onResize);
    obs.observe(canvas);
    window.addEventListener('resize', onResize);
    return () => {
      obs.disconnect();
      window.removeEventListener('resize', onResize);
    };
  }, [drawAll]);

  const updateFromClientX = (panelIdx: number, clientX: number) => {
    const canvas = canvasRef.current;
    const hr = hitRectsRef.current[panelIdx];
    if (!canvas || !hr) return;
    const { x: localX } = clientToLogicalPoint(canvas, clientX, 0);
    const nextP = Math.max(0, Math.min(1, (localX - hr.x0) / Math.max(1, hr.x1 - hr.x0)));
    onDragPosition(panelIdx, nextP);
  };

  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    window.getSelection()?.removeAllRanges();
    if (!independentDrag) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const { x, y } = clientToLogicalPoint(canvas, e.clientX, e.clientY);
    const isTouch = e.pointerType === 'touch' || e.pointerType === 'pen';
    const padX = isTouch ? 34 : 20;
    const padY = isTouch ? 18 : 8;
    const idx = hitRectsRef.current.findIndex(
      (hr) => x >= hr.x0 - padX && x <= hr.x1 + padX && y >= hr.y0 - padY && y <= hr.y1 + padY,
    );
    if (idx >= 0) {
      e.preventDefault();
      draggingPanelRef.current = idx;
      canvas.setPointerCapture(e.pointerId);
      updateFromClientX(idx, e.clientX);
    }
  };

  const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (draggingPanelRef.current === null) return;
    updateFromClientX(draggingPanelRef.current, e.clientX);
  };

  const onPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (draggingPanelRef.current === null) return;
    draggingPanelRef.current = null;
    try {
      canvasRef.current?.releasePointerCapture(e.pointerId);
    } catch {
      // ignore if capture already released
    }
  };

  return (
    <canvas
      ref={canvasRef}
      data-testid={variant === 'equiv' ? 'rheostat-equiv-canvas' : 'rheostat-quad-canvas'}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onDragStart={(e) => e.preventDefault()}
      style={{
        width: '100%',
        height: '100%',
        display: 'block',
        userSelect: 'none',
        WebkitUserSelect: 'none',
        cursor: independentDrag ? 'ew-resize' : 'default',
        touchAction: independentDrag ? 'none' : 'auto',
      }}
    />
  );
}
