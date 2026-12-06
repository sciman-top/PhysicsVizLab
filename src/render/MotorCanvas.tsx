import { useCallback, useEffect, useLayoutEffect, useRef } from 'react';
import { evaluateMotor, type MotorOptions, type MotorState } from '../domain/dc-motor';
import { COLORS as TOKENS, canvasFont, canvasMathFont, rgb } from '../design/tokens';

type MotorCanvasProps = Omit<MotorOptions, 'timeSeconds'> & {
  timeSeconds: number;
  showB?: boolean;
  showI?: boolean;
  showF?: boolean;
  /** Hide telemetry/caption overlays so the 2.5D motor owns the stage. */
  minimal?: boolean;
};

export const MOTOR_LOGICAL_WIDTH = 960;
export const MOTOR_LOGICAL_HEIGHT = 540;
const WIDTH = MOTOR_LOGICAL_WIDTH;
const HEIGHT = MOTOR_LOGICAL_HEIGHT;

const CX = 500;
const CY = 240;

const COIL_WIDTH = 80;
const COIL_LENGTH = 150;
const R = 150;
const outX = 210;
const mH = 125;
const commR = 42;
const commDepth = 60;
const innerR = 22;
const brushW = 18;
const brushH = 36;
const brushD = 10;
const extLength = 150;
const yFront = -COIL_LENGTH / 2;
const yBack = COIL_LENGTH / 2;
const commY = yFront - extLength;
const axisOffset = 20;
const startY = 445;

/**
 * Depth bias that pushes the soft-iron core *behind* the winding.
 *
 * The painter's sort draws larger `depth` first, so a positive bias moves the
 * core earlier in the draw order — behind the coil wires. That is the physical
 * truth the picture must show: the winding is wrapped around the outside of the
 * core, so every coil lead has to pass in front of it. The bias is only needed
 * because a long cylinder shell and a thin tube can tie on mean projected depth;
 * it is a declared drawing order, not a fudge.
 *
 * History: the core was first biased -260 (i.e. drawn last) and swallowed the
 * whole winding; at 0 it covered the red lead. +60 is the ordering that survives
 * both checks.
 */
const CORE_DEPTH_BIAS = 60;

/**
 * Motor-local palette. Everything that is shared across the film (vectors,
 * coil halves, poles, brushes, ions) comes from `src/design/tokens.ts`; only the
 * motor's own shading ramp lives here. Hex literals for shared meanings were
 * how the same "current yellow" drifted between the 2D and 3D scenes.
 */
const COLORS = {
  bg: '#0a0f1d',
  magnetSOuter: '#020617',
  magnetSInner: TOKENS.poleSouth,
  magnetSTop: '#152e5a',
  magnetNOuter: '#450a0a',
  magnetNInner: TOKENS.poleNorth,
  magnetNTop: '#610e0e',
  coilRed: TOKENS.coilRed,
  coilBlue: TOKENS.coilBlue,
  vectorB: TOKENS.vectorB,
  vectorI: TOKENS.vectorI,
  vectorF: TOKENS.vectorF,
  commutatorRed: TOKENS.commutatorRed,
  commutatorBlue: TOKENS.commutatorBlue,
  brushFace: TOKENS.brushFace,
  brushTop: TOKENS.brushTop,
  brushEdge: TOKENS.brushEdge,
  ironCore: TOKENS.ironCore,
  ironCoreTop: TOKENS.ironCoreTop,
  ironCoreEdge: TOKENS.ironCoreEdge,
  shaft: TOKENS.shaft,
  textPrimary: TOKENS.textPrimary,
  textSecondary: TOKENS.textSecondary,
  solidShadow: '#020617',
};

const rgbCache: Record<string, { r: number; g: number; b: number }> = {};
Object.keys(COLORS).forEach((key) => {
  const hex = COLORS[key as keyof typeof COLORS];
  if (hex.startsWith('#') && hex.length === 7) rgbCache[hex] = rgb(hex);
});


const sCurveX = (z: number) => -Math.sqrt(Math.max(0, R * R - z * z));
const nCurveX = (z: number) => Math.sqrt(Math.max(0, R * R - z * z));

type Point3D = { x: number; y: number; z: number };
type ProjPoint = { x: number; y: number; depth: number };

const project = (x: number, y: number, z: number): ProjPoint => {
  const px = CX + x * 0.86 + y * 0.58;
  const py = CY - z * 0.86 - y * 0.38;
  const depth = -0.54 * x + 0.81 * y - 0.36 * z;
  return { x: px, y: py, depth };
};

const getShadedColor = (hex: string, angle: number, type: 'outer' | 'inner' | 'top' | 'bottom' | 'cut') => {
  let intensity = 1;
  if (type === 'outer') intensity = 0.82 + 0.18 * Math.sin(angle);
  else if (type === 'inner') intensity = 0.55 + 0.15 * Math.sin(angle);
  else if (type === 'top') intensity = 0.95;
  else if (type === 'bottom') intensity = 0.65;
  else if (type === 'cut') intensity = 0.75;
  const rgb = rgbCache[hex] || { r: 128, g: 128, b: 128 };
  return `rgb(${Math.min(255, Math.round(rgb.r * intensity))},${Math.min(255, Math.round(rgb.g * intensity))},${Math.min(255, Math.round(rgb.b * intensity))})`;
};

const drawPolygon = (
  ctx: CanvasRenderingContext2D,
  points: ProjPoint[],
  fillStyle: string,
  strokeStyle?: string,
  lineWidth = 1,
) => {
  ctx.fillStyle = fillStyle;
  ctx.strokeStyle = strokeStyle || fillStyle;
  ctx.lineWidth = lineWidth;
  ctx.lineJoin = 'round';
  ctx.beginPath();
  const first = points[0];
  if (!first) return;
  ctx.moveTo(first.x, first.y);
  for (let i = 1; i < points.length; i += 1) {
    const point = points[i];
    if (point) ctx.lineTo(point.x, point.y);
  }
  ctx.closePath();
  ctx.fill();
  if (lineWidth > 0) ctx.stroke();
};

const draw3DWire = (ctx: CanvasRenderingContext2D, color: string, width: number) => {
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.lineWidth = width + 2;
  ctx.strokeStyle = COLORS.solidShadow;
  ctx.stroke();
  ctx.lineWidth = width;
  ctx.strokeStyle = color;
  ctx.stroke();
};

const drawArrow = (
  ctx: CanvasRenderingContext2D,
  from: ProjPoint,
  to: ProjPoint,
  color: string,
  label: string,
  labelPos: 'top' | 'bottom' | 'side' = 'side',
  labelFont?: string,
) => {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  if (Math.abs(dx) < 0.1 && Math.abs(dy) < 0.1) return;
  const headlen = 11;
  const angle = Math.atan2(dy, dx);
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(from.x, from.y);
  ctx.lineTo(to.x, to.y);
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(to.x, to.y);
  ctx.lineTo(to.x - headlen * Math.cos(angle - Math.PI / 6), to.y - headlen * Math.sin(angle - Math.PI / 6));
  ctx.lineTo(to.x - headlen * Math.cos(angle + Math.PI / 6), to.y - headlen * Math.sin(angle + Math.PI / 6));
  ctx.closePath();
  ctx.fill();

  if (label) {
    ctx.save();
    ctx.font = labelFont ?? canvasFont(18, 700);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const midX = (from.x + to.x) / 2;
    const midY = (from.y + to.y) / 2;
    let lx = midX;
    let ly = midY;
    const offsetDist = 14;
    if (labelPos === 'bottom') ly += offsetDist;
    else if (labelPos === 'top') ly -= offsetDist;
    else {
      const len = Math.sqrt(dx * dx + dy * dy);
      if (len > 0) {
        lx += (-dy / len) * offsetDist;
        ly += (dx / len) * offsetDist;
      } else lx += offsetDist;
    }
    ctx.lineWidth = 4;
    ctx.lineJoin = 'round';
    ctx.strokeStyle = COLORS.bg;
    ctx.strokeText(label, lx, ly);
    ctx.fillStyle = color;
    ctx.fillText(label, lx, ly);
    ctx.restore();
  }
};

type RenderFace =
  | { type: 'poly'; projs: ProjPoint[]; fill: string; stroke: string; lw: number; depth: number }
  | { type: 'line'; projs: [ProjPoint, ProjPoint]; color: string; lw: number; depth: number; isTube: boolean; dash?: number[] };

export function drawMotor25D(
  ctx: CanvasRenderingContext2D,
  state: MotorState,
  showB: boolean,
  showI: boolean,
  showF: boolean,
  minimal: boolean,
) {
  ctx.clearRect(0, 0, WIDTH, HEIGHT);
  const bgGrad = ctx.createLinearGradient(0, 0, WIDTH, HEIGHT);
  bgGrad.addColorStop(0, '#0a0f1d');
  bgGrad.addColorStop(1, '#0f172a');
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, WIDTH, HEIGHT);

  const theta = state.theta;
  const rx = COIL_WIDTH * Math.sin(theta);
  const rz = COIL_WIDTH * Math.cos(theta);
  const bx = -COIL_WIDTH * Math.sin(theta);
  const bz = -COIL_WIDTH * Math.cos(theta);
  const pRedFront: Point3D = { x: rx, y: yFront, z: rz };
  const pRedBack: Point3D = { x: rx, y: yBack, z: rz };
  const pBlueFront: Point3D = { x: bx, y: yFront, z: bz };
  const pBlueBack: Point3D = { x: bx, y: yBack, z: bz };
  const pMidBack: Point3D = { x: 0, y: yBack, z: 0 };
  const pRedFrontCenter: Point3D = { x: axisOffset * Math.sin(theta), y: yFront, z: axisOffset * Math.cos(theta) };
  const pBlueFrontCenter: Point3D = { x: -axisOffset * Math.sin(theta), y: yFront, z: -axisOffset * Math.cos(theta) };
  const pRedExt: Point3D = { x: pRedFrontCenter.x, y: commY, z: pRedFrontCenter.z };
  const pBlueExt: Point3D = { x: pBlueFrontCenter.x, y: commY, z: pBlueFrontCenter.z };

  // 1. 背景层：马蹄形磁极（凹面极靴）立体渲染
  drawPolygon(
    ctx,
    [project(-outX, 170, mH), project(-outX, -95, mH), project(-outX, -95, -mH), project(-outX, 170, -mH)],
    COLORS.magnetSOuter,
    COLORS.magnetSOuter,
    2,
  );
  drawPolygon(
    ctx,
    [project(-outX, -95, mH), project(sCurveX(mH), -95, mH), project(sCurveX(mH), 170, mH), project(-outX, 170, mH)],
    COLORS.magnetSTop,
    COLORS.magnetSTop,
    2,
  );
  ctx.fillStyle = COLORS.magnetSInner;
  ctx.beginPath();
  for (let z = mH; z >= -mH; z -= 2) {
    const p = project(sCurveX(z), -95, z);
    if (z === mH) ctx.moveTo(p.x, p.y);
    else ctx.lineTo(p.x, p.y);
  }
  for (let z = -mH; z <= mH; z += 2) {
    const p = project(sCurveX(z), 170, z);
    ctx.lineTo(p.x, p.y);
  }
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = COLORS.magnetSOuter;
  ctx.beginPath();
  const pSFTL = project(-outX, -95, mH);
  ctx.moveTo(pSFTL.x, pSFTL.y);
  const pSFBL = project(-outX, -95, -mH);
  ctx.lineTo(pSFBL.x, pSFBL.y);
  for (let z = -mH; z <= mH; z += 2) {
    const p = project(sCurveX(z), -95, z);
    ctx.lineTo(p.x, p.y);
  }
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = COLORS.magnetSOuter;
  ctx.lineWidth = 2;
  ctx.stroke();

  // N 极 (右侧立体磁极)
  ctx.fillStyle = COLORS.magnetNInner;
  ctx.beginPath();
  for (let z = mH; z >= -mH; z -= 2) {
    const p = project(nCurveX(z), -95, z);
    if (z === mH) ctx.moveTo(p.x, p.y);
    else ctx.lineTo(p.x, p.y);
  }
  for (let z = -mH; z <= mH; z += 2) {
    const p = project(nCurveX(z), 170, z);
    ctx.lineTo(p.x, p.y);
  }
  ctx.closePath();
  ctx.fill();

  drawPolygon(
    ctx,
    [project(nCurveX(mH), -95, mH), project(outX, -95, mH), project(outX, 170, mH), project(nCurveX(mH), 170, mH)],
    COLORS.magnetNTop,
    COLORS.magnetNTop,
    2,
  );
  drawPolygon(
    ctx,
    [project(outX, -95, mH), project(outX, 170, mH), project(outX, 170, -mH), project(outX, -95, -mH)],
    COLORS.magnetNOuter,
    COLORS.magnetNOuter,
    2,
  );

  ctx.fillStyle = COLORS.magnetNOuter;
  ctx.beginPath();
  ctx.moveTo(project(outX, -95, mH).x, project(outX, -95, mH).y);
  for (let z = mH; z >= -mH; z -= 2) {
    const p = project(nCurveX(z), -95, z);
    ctx.lineTo(p.x, p.y);
  }
  ctx.lineTo(project(outX, -95, -mH).x, project(outX, -95, -mH).y);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = COLORS.magnetNOuter;
  ctx.lineWidth = 2;
  ctx.stroke();

  // 磁极 N / S 字符立体阴影标注
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.font = canvasFont(64, 800);
  const labelL = state.reverseMagnetic ? 'N' : 'S';
  const labelR = state.reverseMagnetic ? 'S' : 'N';
  const posS = project(-180, -95, 0);
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = 'rgba(0,0,0,0.6)';
  ctx.strokeText(labelL, posS.x, posS.y + 14);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.95)';
  ctx.fillText(labelL, posS.x, posS.y + 14);

  const posN = project(180, -95, 0);
  ctx.strokeStyle = 'rgba(0,0,0,0.6)';
  ctx.strokeText(labelR, posN.x, posN.y + 14);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.95)';
  ctx.fillText(labelR, posN.x, posN.y + 14);

  // 中心轴点划虚线
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
  ctx.lineWidth = 1.2;
  ctx.setLineDash([10, 10]);
  ctx.beginPath();
  const ax1 = project(0, -420, 0);
  const ax2 = project(0, 420, 0);
  ctx.moveTo(ax1.x, ax1.y);
  ctx.lineTo(ax2.x, ax2.y);
  ctx.stroke();

  // 独立单课模式：极淡平衡位置竖直参考线（帮助看清“线圈竖直时力臂归零、过线后力矩反向”）
  if (minimal) {
    const nearEquilibrium = Math.abs(Math.sin(theta)) < 0.14;
    ctx.strokeStyle = nearEquilibrium ? 'rgba(251, 191, 36, 0.52)' : 'rgba(148, 163, 184, 0.22)';
    ctx.lineWidth = nearEquilibrium ? 1.8 : 1.1;
    ctx.setLineDash([5, 6]);
    ctx.beginPath();
    const eqTop = project(0, 0, 108);
    const eqBot = project(0, 0, -108);
    ctx.moveTo(eqTop.x, eqTop.y);
    ctx.lineTo(eqBot.x, eqBot.y);
    ctx.stroke();
  }
  ctx.setLineDash([]);

  // 2. 中层：外电路（导线 + 电刷 + 直流电源）
  const wireColorRedSide = state.reversePower ? COLORS.coilBlue : COLORS.coilRed;
  const wireColorBlueSide = state.reversePower ? COLORS.coilRed : COLORS.coilBlue;
  const wireOffsetDynamic = -5 * Math.cos(theta);
  const leftMarginX = 220;
  const rightMarginX = 600;
  const battCenter = (leftMarginX + rightMarginX) / 2;
  const pBrushOuterL = project(-(commR + 1 + brushW), commY - commDepth / 2, 0);
  const pBrushOuterR = project(commR + 1 + brushW, commY - commDepth / 2, 0);
  const swapWires = state.mode === 'manual_swap' && state.manualSwap;
  const activeLeftExt = swapWires ? pBlueExt : pRedExt;
  const activeRightExt = swapWires ? pRedExt : pBlueExt;
  const battGap = 6;

  ctx.beginPath();
  if (state.mode === 'commutator') {
    ctx.moveTo(pBrushOuterL.x, pBrushOuterL.y);
    ctx.lineTo(leftMarginX, pBrushOuterL.y);
  } else {
    const pL = project(activeLeftExt.x, activeLeftExt.y, activeLeftExt.z);
    ctx.moveTo(pL.x, pL.y);
    ctx.bezierCurveTo(
      pL.x + (pBrushOuterL.x - pL.x) * 0.3,
      pL.y + wireOffsetDynamic,
      pBrushOuterL.x - (pBrushOuterL.x - pL.x) * 0.3,
      pBrushOuterL.y + wireOffsetDynamic,
      pBrushOuterL.x,
      pBrushOuterL.y,
    );
    ctx.lineTo(leftMarginX, pBrushOuterL.y);
  }
  ctx.lineTo(leftMarginX, startY);
  ctx.lineTo(battCenter - battGap, startY);
  draw3DWire(ctx, wireColorRedSide, 3.5);

  ctx.beginPath();
  if (state.mode === 'commutator') {
    ctx.moveTo(pBrushOuterR.x, pBrushOuterR.y);
    ctx.lineTo(rightMarginX, pBrushOuterR.y);
  } else {
    const pR = project(activeRightExt.x, activeRightExt.y, activeRightExt.z);
    ctx.moveTo(pR.x, pR.y);
    ctx.bezierCurveTo(
      pR.x + (pBrushOuterR.x - pR.x) * 0.3,
      pR.y - wireOffsetDynamic,
      pBrushOuterR.x - (pBrushOuterR.x - pR.x) * 0.3,
      pBrushOuterR.y - wireOffsetDynamic,
      pBrushOuterR.x,
      pBrushOuterR.y,
    );
    ctx.lineTo(rightMarginX, pBrushOuterR.y);
  }
  ctx.lineTo(rightMarginX, startY);
  ctx.lineTo(battCenter + battGap, startY);
  draw3DWire(ctx, wireColorBlueSide, 3.5);

  // 直流电池符号 (+ 长细红 / - 短粗蓝)
  const battColorL = state.reversePower ? COLORS.coilBlue : COLORS.coilRed;
  const battColorR = state.reversePower ? COLORS.coilRed : COLORS.coilBlue;
  const hL = state.reversePower ? 18 : 34;
  const hR = state.reversePower ? 34 : 18;
  const wL = state.reversePower ? 6 : 3;
  const wR = state.reversePower ? 3 : 6;
  ctx.fillStyle = battColorL;
  ctx.fillRect(battCenter - battGap - wL / 2, startY - hL / 2, wL, hL);
  ctx.fillStyle = battColorR;
  ctx.fillRect(battCenter + battGap - wR / 2, startY - hR / 2, wR, hR);

  // 3. 3D 核心渲染体系（面深度排序）
  const faces: RenderFace[] = [];

  const addPoly = (pts: Point3D[], fill: string, stroke: string, lw = 1, depthBias = 0) => {
    const projs = pts.map((p) => project(p.x, p.y, p.z));
    const depth = projs.reduce((s, p) => s + p.depth, 0) / projs.length + depthBias;
    faces.push({ type: 'poly', projs, fill, stroke, lw, depth });
    return depth;
  };

  const addWire = (
    p1: Point3D,
    p2: Point3D,
    color: string,
    lw: number,
    isTube = false,
    dash?: number[],
    overrideDepth: number | null = null,
  ) => {
    const pr1 = project(p1.x, p1.y, p1.z);
    const pr2 = project(p2.x, p2.y, p2.z);
    const depth = overrideDepth !== null ? overrideDepth : (pr1.depth + pr2.depth) / 2;
    faces.push({ type: 'line', projs: [pr1, pr2], color, lw, depth, isTube, dash });
  };

  // 空心铁芯：绕组绕在它外侧旋转。没有铁芯，学生看不到"绕组随轴一起转"
  // 的承载物；没有转轴，"绕固定轴转动"也无从判断。
  //
  // Radius: the coil's own vertices sit at `COIL_WIDTH` (80) from the axis, and
  // the two front leads bend in to `axisOffset` (20). The core therefore has to
  // be *smaller than the coil*, not smaller than the leads: at 0.62 × COIL_WIDTH
  // (49.6) it swallowed the whole winding and the red/blue coil disappeared
  // inside a grey cylinder. 0.45 keeps it clearly inside the loop while still
  // reading as a solid body rather than a line.
  const CORE_RADIUS = COIL_WIDTH * 0.45;
  const addCore = (coreR: number) => {
    const steps = 18;
    for (let i = 0; i < steps; i += 1) {
      const a1 = i * (Math.PI * 2 / steps);
      const a2 = a1 + Math.PI * 2 / steps;
      const mid = (a1 + a2) / 2;
      const x1 = coreR * Math.sin(a1);
      const z1 = coreR * Math.cos(a1);
      const x2 = coreR * Math.sin(a2);
      const z2 = coreR * Math.cos(a2);
      if (z1 + z2 < 0) continue; // 背侧由前侧遮挡
      // Commutator segments and brushes sit in front (smaller y) of the core, but
      // the segment-centroid depth of a flat shell lands perilously close to the
      // core's, so bias the core backwards explicitly instead of relying on it.
      addPoly(
        [{ x: x1, y: yFront + 6, z: z1 }, { x: x2, y: yFront + 6, z: z2 },
          { x: x2, y: yBack - 6, z: z2 }, { x: x1, y: yBack - 6, z: z1 }],
        getShadedColor(COLORS.ironCore, mid, 'outer'),
        COLORS.ironCoreEdge,
        0.6,
        CORE_DEPTH_BIAS,
      );
    }
  };
  addCore(CORE_RADIUS);

  // 转轴：从铁芯后端穿到前端，让"绕固定轴转动"有物理对象
  const shaftR = 9;
  addPoly(
    [{ x: -shaftR, y: yBack + 40, z: 0 }, { x: shaftR, y: yBack + 40, z: 0 },
      { x: shaftR, y: yFront - 20, z: 0 }, { x: -shaftR, y: yFront - 20, z: 0 }],
    COLORS.shaft,
    COLORS.ironCoreEdge,
    0.6,
  );

  // 轴线段
  addWire({ x: 0, y: yBack + 160, z: 0 }, { x: 0, y: yBack, z: 0 }, 'rgba(255, 255, 255, 0.65)', 1.5, false, [15, 6, 3, 6]);
  addWire({ x: 0, y: yBack, z: 0 }, { x: 0, y: yFront, z: 0 }, 'rgba(255, 255, 255, 0.65)', 1.5, false, [15, 6, 3, 6]);
  addWire({ x: 0, y: yFront, z: 0 }, { x: 0, y: yFront - 260, z: 0 }, 'rgba(255, 255, 255, 0.65)', 1.5, false, [15, 6, 3, 6]);

  // 矩形立体线圈
  addWire(pRedBack, pMidBack, COLORS.coilRed, 5, true);
  addWire(pMidBack, pBlueBack, COLORS.coilBlue, 5, true);
  addWire(pRedFront, pRedBack, COLORS.coilRed, 5, true);
  addWire(pBlueFront, pBlueBack, COLORS.coilBlue, 5, true);
  addWire(pRedFront, pRedFrontCenter, COLORS.coilRed, 5, true);
  addWire(pBlueFront, pBlueFrontCenter, COLORS.coilBlue, 5, true);
  addWire(pRedFrontCenter, pRedExt, COLORS.coilRed, 5, true);
  addWire(pBlueFrontCenter, pBlueExt, COLORS.coilBlue, 5, true);

  // 换向铜环与电刷 (仅在 commutator 模式)
  if (state.mode === 'commutator') {
    const drawCommHalf = (baseAngle: number, color: string) => {
      const gap = 0.12;
      const steps = 16;
      const dAng = (Math.PI - 2 * gap) / steps;
      for (let i = 0; i < steps; i += 1) {
        const a1 = baseAngle - Math.PI / 2 + gap + i * dAng;
        const a2 = a1 + dAng;
        const mid = (a1 + a2) / 2;
        const ot1 = { x: commR * Math.sin(a1), y: commY, z: commR * Math.cos(a1) };
        const ot2 = { x: commR * Math.sin(a2), y: commY, z: commR * Math.cos(a2) };
        const ob1 = { x: commR * Math.sin(a1), y: commY - commDepth, z: commR * Math.cos(a1) };
        const ob2 = { x: commR * Math.sin(a2), y: commY - commDepth, z: commR * Math.cos(a2) };
        const it1 = { x: innerR * Math.sin(a1), y: commY, z: innerR * Math.cos(a1) };
        const it2 = { x: innerR * Math.sin(a2), y: commY, z: innerR * Math.cos(a2) };
        const ib1 = { x: innerR * Math.sin(a1), y: commY - commDepth, z: innerR * Math.cos(a1) };
        const ib2 = { x: innerR * Math.sin(a2), y: commY - commDepth, z: innerR * Math.cos(a2) };

        const cOuter = getShadedColor(color, mid, 'outer');
        const cInner = getShadedColor(color, mid, 'inner');
        const cTop = getShadedColor(color, mid, 'top');
        const cBottom = getShadedColor(color, mid, 'bottom');

        const dOuter = addPoly([ot1, ot2, ob2, ob1], cOuter, cOuter, 0.5);
        const dInner = addPoly([it2, it1, ib1, ib2], cInner, cInner, 0.5);
        const dTop = addPoly([ot1, it1, it2, ot2], cTop, cTop, 0.5);
        const dBot = addPoly([ob2, ib2, ib1, ob1], cBottom, cBottom, 0.5);
        const zBias = -0.2;

        addWire(ot1, ot2, COLORS.solidShadow, 1.2, false, undefined, Math.min(dOuter, dTop) + zBias);
        addWire(it1, it2, COLORS.solidShadow, 1.2, false, undefined, Math.min(dInner, dTop) + zBias);
        addWire(ob1, ob2, COLORS.solidShadow, 1.2, false, undefined, Math.min(dOuter, dBot) + zBias);
        addWire(ib1, ib2, COLORS.solidShadow, 1.2, false, undefined, Math.min(dInner, dBot) + zBias);

        if (i === 0) {
          const dCut = addPoly([ot1, ob1, ib1, it1], getShadedColor(color, mid, 'cut'), COLORS.solidShadow, 0.5);
          addWire(ot1, ob1, COLORS.solidShadow, 1.2, false, undefined, Math.min(dOuter, dCut) + zBias);
          addWire(it1, ib1, COLORS.solidShadow, 1.2, false, undefined, Math.min(dInner, dCut) + zBias);
        }
        if (i === steps - 1) {
          const dCut = addPoly([ot2, it2, ib2, ob2], getShadedColor(color, mid, 'cut'), COLORS.solidShadow, 0.5);
          addWire(ot2, ob2, COLORS.solidShadow, 1.2, false, undefined, Math.min(dOuter, dCut) + zBias);
          addWire(it2, ib2, COLORS.solidShadow, 1.2, false, undefined, Math.min(dInner, dCut) + zBias);
        }
      }
    };

    drawCommHalf(theta, COLORS.commutatorRed);
    drawCommHalf(theta + Math.PI, COLORS.commutatorBlue);

    // 左右碳质电刷
    const addBrush = (cx: number, cy: number, cz: number) => {
      const x1 = cx - brushW / 2;
      const x2 = cx + brushW / 2;
      const y1 = cy - brushH / 2;
      const y2 = cy + brushH / 2;
      const z1 = cz - brushD / 2;
      const z2 = cz + brushD / 2;
      const p = {
        tfl: { x: x1, y: y1, z: z2 },
        tfr: { x: x2, y: y1, z: z2 },
        tbl: { x: x1, y: y1, z: z1 },
        tbr: { x: x2, y: y1, z: z1 },
        bfl: { x: x1, y: y2, z: z2 },
        bfr: { x: x2, y: y2, z: z2 },
        bbl: { x: x1, y: y2, z: z1 },
        bbr: { x: x2, y: y2, z: z1 },
      };
      addPoly([p.tfl, p.tfr, p.bfr, p.bfl], COLORS.brushFace, COLORS.brushEdge, 1);
      addPoly([p.tbr, p.tbl, p.bbl, p.bbr], COLORS.brushFace, COLORS.brushEdge, 1);
      addPoly([p.tbl, p.tfl, p.bfl, p.bbl], COLORS.brushFace, COLORS.brushEdge, 1);
      addPoly([p.tfr, p.tbr, p.bbr, p.bfr], COLORS.brushFace, COLORS.brushEdge, 1);
      addPoly([p.tbl, p.tbr, p.tfr, p.tfl], COLORS.brushTop, COLORS.brushEdge, 1);
      addPoly([p.bfl, p.bfr, p.bbr, p.bbl], COLORS.brushFace, COLORS.brushEdge, 1);
    };
    addBrush(-(commR + 1 + brushW / 2), commY - commDepth / 2, 0);
    addBrush(commR + 1 + brushW / 2, commY - commDepth / 2, 0);
  }

  // 按深度由远及近绘制面与线
  faces.sort((a, b) => b.depth - a.depth);
  for (const f of faces) {
    if (f.type === 'line') {
      ctx.beginPath();
      const [lineFrom, lineTo] = f.projs;
      if (!lineFrom || !lineTo) continue;
      ctx.moveTo(lineFrom.x, lineFrom.y);
      ctx.lineTo(lineTo.x, lineTo.y);
      if (f.dash && f.dash.length > 0) ctx.setLineDash(f.dash);
      else ctx.setLineDash([]);
      if (f.isTube) draw3DWire(ctx, f.color, f.lw);
      else {
        ctx.strokeStyle = f.color;
        ctx.lineWidth = f.lw;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.stroke();
      }
      ctx.setLineDash([]);
    } else {
      ctx.fillStyle = f.fill;
      ctx.strokeStyle = f.stroke;
      ctx.lineWidth = f.lw;
      ctx.lineJoin = 'round';
      ctx.beginPath();
      const head = f.projs[0];
      if (!head) continue;
      ctx.moveTo(head.x, head.y);
      for (let i = 1; i < f.projs.length; i += 1) {
        const point = f.projs[i];
        if (point) ctx.lineTo(point.x, point.y);
      }
      ctx.closePath();
      ctx.fill();
      if (f.lw > 0) ctx.stroke();
    }
  }

  // 4. 顶层 UI 物理矢量图层 (B / I / F)
  //
  // Battery polarity signs. These used to inherit the 64 px italic pole-label
  // font, so "+" and "−" were drawn at magnet-letter size and italicised — they
  // read as glyph decoration rather than as a supply polarity. They are set at
  // caption size, upright, and stroked with the stage colour so they stay
  // legible against the wire they sit on.
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.font = canvasFont(30, 800);
  const signL = state.reversePower ? '-' : '+';
  const signR = state.reversePower ? '+' : '-';
  ctx.lineWidth = 5;
  ctx.lineJoin = 'round';
  ctx.strokeStyle = COLORS.bg;

  ctx.strokeText(signL, battCenter - 22, startY - 20);
  ctx.fillStyle = signL === '+' ? COLORS.coilRed : COLORS.coilBlue;
  ctx.fillText(signL, battCenter - 22, startY - 20);

  ctx.strokeText(signR, battCenter + 22, startY - 20);
  ctx.fillStyle = signR === '+' ? COLORS.coilRed : COLORS.coilBlue;
  ctx.fillText(signR, battCenter + 22, startY - 20);

  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  const bDir = state.magneticDirection; // 1 或 -1
  const iDir = state.currentDirection; // -1, 0, 1

  const vecFont = minimal ? canvasMathFont(22, 800, 'italic') : undefined;
  const scalarFont = minimal ? canvasMathFont(22, 700, 'italic') : undefined;

  if (showB) {
    drawArrow(ctx, project(95 * -bDir, 0, 130), project(-95 * -bDir, 0, 130), COLORS.vectorB, 'B', 'top', vecFont);
    drawArrow(ctx, project(95 * -bDir, 0, -130), project(-95 * -bDir, 0, -130), COLORS.vectorB, 'B', 'bottom', vecFont);
  }

  if (showI && iDir !== 0) {
    drawArrow(ctx, project(rx, -20 * iDir, rz), project(rx, 20 * iDir, rz), COLORS.vectorI, 'I', 'side', scalarFont);
    drawArrow(ctx, project(bx, 20 * iDir, bz), project(bx, -20 * iDir, bz), COLORS.vectorI, 'I', 'side', scalarFont);

    if (minimal) {
      // Animated current-flow beads gliding along active coil arms at back-EMF modulated speed
      const flowSpeed = 1.6 + 2.4 * state.effectiveCurrentRatio;
      const basePhase = ((state.timeSeconds * flowSpeed) % 1 + 1) % 1;
      const drawBeads = (x: number, z: number, dirY: number) => {
        for (let k = 0; k < 3; k += 1) {
          const frac = (basePhase + k / 3) % 1;
          const yVal = dirY > 0
            ? yFront + (yBack - yFront) * frac
            : yBack - (yBack - yFront) * frac;
          const pt = project(x, yVal, z);
          ctx.save();
          ctx.fillStyle = '#fef08a';
          ctx.shadowColor = COLORS.vectorI;
          ctx.shadowBlur = 7;
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, 3.2, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
      };
      drawBeads(rx, rz, iDir);
      drawBeads(bx, bz, -iDir);
    }
  }

  if (showF && state.forceDirection !== 0) {
    const fScale = minimal ? 0.78 + 0.28 * state.effectiveCurrentRatio : 1;
    const fMag = 40 * fScale * state.forceDirection;
    drawArrow(ctx, project(rx, 0, rz), project(rx, 0, rz + fMag), COLORS.vectorF, 'F', 'side', vecFont);
    drawArrow(ctx, project(bx, 0, bz), project(bx, 0, bz - fMag), COLORS.vectorF, 'F', 'side', vecFont);

    if (minimal && state.leverArmFactor > 0.08) {
      // Visualise the instantaneous perpendicular torque lever arm (r · sin θ) from shaft axis
      const axisPt = project(0, 0, 0);
      const armFoot = project(rx, 0, 0);
      const coilMid = project(rx, 0, rz);
      ctx.save();
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.72)';
      ctx.lineWidth = 1.8;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(axisPt.x, axisPt.y);
      ctx.lineTo(armFoot.x, armFoot.y);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(248, 113, 113, 0.42)';
      ctx.beginPath();
      ctx.moveTo(armFoot.x, armFoot.y);
      ctx.lineTo(coilMid.x, coilMid.y);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = '#7dd3fc';
      ctx.beginPath();
      ctx.arc(armFoot.x, armFoot.y, 2.8, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  // Inductive brush-break micro-sparks at the commutator gap edge (standalone classroom mode)
  if (minimal && state.mode === 'commutator' && state.commutationSpark > 0.04) {
    const spark = state.commutationSpark;
    const drawBrushSpark = (cx: number) => {
      const pt = project(cx, commY - commDepth / 2, 0);
      ctx.save();
      const grad = ctx.createRadialGradient(pt.x, pt.y, 1, pt.x, pt.y, 14 * spark + 6);
      grad.addColorStop(0, `rgba(255, 255, 255, ${0.95 * spark})`);
      grad.addColorStop(0.35, `rgba(125, 211, 252, ${0.85 * spark})`);
      grad.addColorStop(0.7, `rgba(250, 204, 21, ${0.45 * spark})`);
      grad.addColorStop(1, 'rgba(56, 189, 248, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 14 * spark + 6, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = `rgba(224, 242, 254, ${0.9 * spark})`;
      ctx.lineWidth = 1.4;
      for (let ray = 0; ray < 5; ray += 1) {
        const ang = (ray / 5) * Math.PI * 2 + state.timeSeconds * 17;
        const rLen = (5 + 9 * spark) * (ray % 2 === 0 ? 1 : 0.65);
        ctx.beginPath();
        ctx.moveTo(pt.x, pt.y);
        ctx.lineTo(pt.x + Math.cos(ang) * rLen, pt.y + Math.sin(ang) * rLen);
        ctx.stroke();
      }
      ctx.restore();
    };
    drawBrushSpark(-(commR + 1));
    drawBrushSpark(commR + 1);
  }

  if (!minimal) {
    // 左上角与底部教学读数
    ctx.save();
    ctx.fillStyle = '#dce8f4';
    ctx.textAlign = 'left';
    ctx.font = canvasFont(24, 800);
    ctx.fillText(`直流电动机 · t = ${state.timeSeconds.toFixed(2)} s`, 32, 42);
    ctx.font = canvasFont(16, 600);
    ctx.fillStyle = COLORS.textSecondary;
    const modeLabel = state.mode === 'basic' ? '无换向器' : state.mode === 'manual_swap' ? '手动换接' : '有换向器';
    const modifiers = [
      state.manualSwap ? '已换接' : null,
      state.reverseMagnetic ? '磁场反向' : null,
      state.reversePower ? '电源反向' : null,
    ]
      .filter(Boolean)
      .join(' · ');
    ctx.fillText(`模式：${modeLabel}${modifiers ? ` · ${modifiers}` : ''}`, 32, 70);
    ctx.fillText(
      `θ ${state.theta.toFixed(2)} rad   ω ${state.omega.toFixed(3)} rad/s   τ ${state.torque.toFixed(4)}`,
      32,
      HEIGHT - 44,
    );
    ctx.fillText('B / I / F 为教学方向示意；运动采用近似转动模型。', 32, HEIGHT - 16);
    ctx.restore();
  }
}

export function MotorCanvas({
  timeSeconds,
  mode = 'commutator',
  reverseMagnetic = false,
  reversePower = false,
  manualSwap = false,
  showB = true,
  showI = true,
  showF = true,
  minimal = false,
}: MotorCanvasProps) {
  const ref = useRef<HTMLCanvasElement>(null);
  const state = evaluateMotor({ timeSeconds, mode, reverseMagnetic, reversePower, manualSwap });

  const draw = useCallback(() => {
    const canvas = ref.current;
    const context = canvas?.getContext('2d');
    if (!canvas || !context) return;
    const rect = canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const displayWidth = Math.max(1, rect.width);
    const displayHeight = Math.max(1, rect.height);
    // Reassigning canvas.width/height resets and reallocates the backing store;
    // drawMotor25D always paints the full logical area, so only resizes need it.
    const backingWidth = Math.round(displayWidth * dpr);
    const backingHeight = Math.round(displayHeight * dpr);
    if (canvas.width !== backingWidth || canvas.height !== backingHeight) {
      canvas.width = backingWidth;
      canvas.height = backingHeight;
    }
    context.setTransform(
      (displayWidth / WIDTH) * dpr,
      0,
      0,
      (displayHeight / HEIGHT) * dpr,
      0,
      0,
    );
    drawMotor25D(context, state, showB, showI, showF, minimal);
  }, [state, showB, showI, showF, minimal]);

  // Assignment happens in an effect, not during render: writing a ref while
  // rendering breaks React's purity contract under concurrent rendering.
  const drawRef = useRef(draw);
  useLayoutEffect(() => {
    drawRef.current = draw;
    drawRef.current();
  }, [draw]);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const observer = new ResizeObserver(() => drawRef.current());
    observer.observe(canvas);
    return () => observer.disconnect();
  }, []);

  return (
    <canvas
      ref={ref}
      className="motor-canvas"
      aria-label="直流电动机 2.5D 教学画面"
      data-testid="motor-canvas"
      data-mode={state.mode}
      data-current-direction={state.currentDirection}
      data-force-direction={state.forceDirection}
      data-manual-swap={String(state.manualSwap)}
      data-theta={state.theta.toFixed(6)}
      data-omega={state.omega.toFixed(6)}
      data-torque={state.torque.toFixed(6)}
      data-time-seconds={state.timeSeconds.toFixed(6)}
    />
  );
}