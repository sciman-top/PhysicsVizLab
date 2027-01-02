import { useEffect, useRef } from 'react';
import { canvasFont } from '../../design/tokens';
import {
  computeLocus2DRays,
  getShape2DVertices,
  LOCUS_SHAPE_DIMENSIONS_CM,
  sampleShape2DLocusPolylines,
  sampleShape2DPoint,
  type LocusShape2D,
  type Point2D,
} from '../../domain/optics/locus2d';
import { MAX_OBJECT_DISTANCE_CM } from '../../domain/optics/presets';
import { createStickySnapper } from '../../domain/optics/stickySnap';
import { getSphereSnapTargets } from '../../domain/optics/thinLens3d';
import { prefersReducedMotion } from '../../runtime/reducedMotion';
import { getSceneDirector } from '../../runtime/sceneDirector';
import { clientToLogicalPoint, getEffectiveCanvasScale } from '../../runtime/viewportScale';
import { createSafeFrameLoop } from '../frameScheduler';
import { drawArrowHeadOnSegment, drawCornerAttributionImprint } from '../primitives2d';
import { bindPageVisibilityPause, computeCappedPixelRatio } from '../qualityGovernor';
import { getConvexBenchPlaqueImage } from './sharedOpticsPrimitives';

export interface ModeB2DRayLocusCanvasProps {
  shape: LocusShape2D;
  focalLengthCm: number;
  objectDistanceCm: number;
  minObjectDistanceCm: number;
  /** Normalized perimeter parameter in [0, 1]. */
  pointProgress: number;
  playing: boolean;
  showFullLocus: boolean;
  resetViewNonce?: number;
  onPointProgressChange: (nextT: number) => void;
  onPlayingChange: (playing: boolean) => void;
  onObjectDistanceChange: (nextU: number) => void;
}

interface ViewportTransform {
  width: number;
  height: number;
  originX: number;
  originY: number;
  pxPerCm: number;
  xMinCm: number;
  xMaxCm: number;
  yMinCm: number;
  yMaxCm: number;
}

const EDGE_COLORS = ['#38bdf8', '#fb923c', '#f472b6', '#facc15'] as const;
const EDGE_FAINT_COLORS = [
  'rgba(56, 189, 248, 0.58)',
  'rgba(251, 146, 60, 0.58)',
  'rgba(244, 114, 182, 0.58)',
  'rgba(250, 204, 21, 0.58)',
] as const;

function buildTransform(
  width: number,
  height: number,
  zoom = 1,
  panCm: Point2D = { x: 0, y: 0 },
): ViewportTransform {
  const basePxPerCm = Math.max(8, Math.min(width / 94, height / 46));
  const pxPerCm = basePxPerCm * zoom;
  const originX = width * 0.45 + panCm.x * pxPerCm;
  const originY = height * 0.52 - panCm.y * pxPerCm;
  return {
    width,
    height,
    originX,
    originY,
    pxPerCm,
    xMinCm: -originX / pxPerCm,
    xMaxCm: (width - originX) / pxPerCm,
    yMinCm: -(height - originY) / pxPerCm,
    yMaxCm: originY / pxPerCm,
  };
}

function toPx(vt: ViewportTransform, pt: Point2D): { x: number; y: number } {
  return {
    x: vt.originX + pt.x * vt.pxPerCm,
    y: vt.originY - pt.y * vt.pxPerCm,
  };
}

function toCm(vt: ViewportTransform, px: number, py: number): Point2D {
  return {
    x: (px - vt.originX) / vt.pxPerCm,
    y: (vt.originY - py) / vt.pxPerCm,
  };
}

/**
 * Projects an arbitrary cursor `(x, y)` in cm onto the nearest perimeter parameter `t` in `[0, 1)`.
 */
function projectPointToShapeT(
  shape: LocusShape2D,
  objectDistanceCm: number,
  cursor: Point2D,
): number {
  if (shape === 'circle') {
    const dx = cursor.x - -objectDistanceCm;
    const dy = cursor.y;
    const angle = Math.atan2(dy, dx);
    // Inverse of angle = pi/2 - 2*pi*t
    const rawT = (Math.PI * 0.5 - angle) / (Math.PI * 2);
    return ((rawT % 1) + 1) % 1;
  }
  const verts = getShape2DVertices(shape, objectDistanceCm);
  const n = verts.length;
  let bestT = 0;
  let bestDistSq = Infinity;
  for (let i = 0; i < n; i++) {
    const a = verts[i]!;
    const b = verts[(i + 1) % n]!;
    const abx = b.x - a.x;
    const aby = b.y - a.y;
    const abLenSq = abx * abx + aby * aby;
    const alpha =
      abLenSq > 1e-9
        ? Math.max(0, Math.min(1, ((cursor.x - a.x) * abx + (cursor.y - a.y) * aby) / abLenSq))
        : 0;
    const px = a.x + abx * alpha;
    const py = a.y + aby * alpha;
    const distSq = (cursor.x - px) ** 2 + (cursor.y - py) ** 2;
    if (distSq < bestDistSq) {
      bestDistSq = distSq;
      bestT = (i + alpha) / n;
    }
  }
  return bestT;
}

export function ModeB2DRayLocusCanvas(props: ModeB2DRayLocusCanvasProps) {
  const {
    shape,
    focalLengthCm,
    objectDistanceCm,
    minObjectDistanceCm,
    pointProgress,
    playing,
    showFullLocus,
    resetViewNonce = 0,
    onPointProgressChange,
    onPlayingChange,
    onObjectDistanceChange,
  } = props;

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const anchorCoordsRef = useRef<{ p: [number, number] | null; pPrime: [number, number] | null }>({
    p: null,
    pPrime: null,
  });
  const stateRef = useRef({
    shape,
    focalLengthCm,
    objectDistanceCm,
    minObjectDistanceCm,
    pointProgress,
    playing,
    showFullLocus,
  });

  const callbacksRef = useRef({
    onPointProgressChange,
    onPlayingChange,
    onObjectDistanceChange,
  });

  useEffect(() => {
    stateRef.current = {
      shape,
      focalLengthCm,
      objectDistanceCm,
      minObjectDistanceCm,
      pointProgress,
      playing,
      showFullLocus,
    };
  }, [
    shape,
    focalLengthCm,
    objectDistanceCm,
    minObjectDistanceCm,
    pointProgress,
    playing,
    showFullLocus,
  ]);

  useEffect(() => {
    callbacksRef.current = {
      onPointProgressChange,
      onPlayingChange,
      onObjectDistanceChange,
    };
  }, [onPointProgressChange, onPlayingChange, onObjectDistanceChange]);

  const dragRef = useRef<
    | { kind: 'point'; pointerId: number }
    | { kind: 'object'; pointerId: number; startMouseXCm: number; startU: number }
    | { kind: 'pan'; pointerId: number; startX: number; startY: number; startPanX: number; startPanY: number }
    | null
  >(null);
  const viewZoomRef = useRef(1);
  const viewPanCmRef = useRef<Point2D>({ x: 0, y: 0 });
  const drawRef = useRef<() => void>(() => {});
  const uSnapperRef = useRef(
    createStickySnapper({ enterRadius: 0.3, exitRadius: 0.55, blendRadius: 1.2 }),
  );
  const liveProgressRef = useRef(pointProgress);
  const prevPropProgressRef = useRef(pointProgress);
  const snapPulseRef = useRef<{ xCm: number; yCm: number; startMs: number; color: string } | null>(null);
  const snapPulseRafRef = useRef<number | null>(null);
  const lastSnapKeyRef = useRef('');

  const triggerSnapPulse2D = (key: string, xCm: number, yCm: number, color = '#38bdf8') => {
    if (lastSnapKeyRef.current === key || prefersReducedMotion()) return;
    lastSnapKeyRef.current = key;
    snapPulseRef.current = { xCm, yCm, startMs: performance.now(), color };
    if (snapPulseRafRef.current !== null) return;
    const step = () => {
      snapPulseRafRef.current = null;
      const pulse = snapPulseRef.current;
      if (!pulse) return;
      const t = (performance.now() - pulse.startMs) / 360;
      if (t >= 1) {
        snapPulseRef.current = null;
        drawRef.current();
        return;
      }
      drawRef.current();
      snapPulseRafRef.current = requestAnimationFrame(step);
    };
    snapPulseRafRef.current = requestAnimationFrame(step);
  };

  // Sync external pointProgress updates (e.g. "重绘" button reset to 0 or drag) into the ref
  useEffect(() => {
    if (prevPropProgressRef.current !== pointProgress) {
      prevPropProgressRef.current = pointProgress;
      liveProgressRef.current = pointProgress;
      stateRef.current.pointProgress = pointProgress;
      drawRef.current();
    }
  }, [pointProgress]);

  useEffect(() => {
    if (resetViewNonce <= 0) return;
    viewZoomRef.current = 1;
    viewPanCmRef.current = { x: 0, y: 0 };
    drawRef.current();
  }, [resetViewNonce]);

  // Smooth safe rAF animation loop for the moving luminous point (throttled ~5 Hz HUD readout sync, pauses on hidden tab or reduced motion)
  useEffect(() => {
    if (!playing || prefersReducedMotion()) return;
    let lastTime = 0;
    let lastHudSyncTime = 0;
    let hiddenPaused = typeof document !== 'undefined' && document.hidden;
    const speedPerSec = 0.14; // ~7.1s per full perimeter loop for clear classroom observation

    const loop = createSafeFrameLoop((now) => {
      if (hiddenPaused) return false;
      if (lastTime === 0) {
        lastTime = now;
        lastHudSyncTime = now;
        return true;
      }
      const dt = Math.min(0.05, Math.max(0, (now - lastTime) / 1000));
      lastTime = now;
      const next = (liveProgressRef.current + dt * speedPerSec) % 1;
      liveProgressRef.current = next;
      stateRef.current.pointProgress = next;
      drawRef.current();
      if (now - lastHudSyncTime >= 200) {
        lastHudSyncTime = now;
        prevPropProgressRef.current = next;
        callbacksRef.current.onPointProgressChange(next);
      }
      return true;
    });

    const unbindVisibility = bindPageVisibilityPause(
      () => {
        hiddenPaused = true;
        lastTime = 0;
      },
      () => {
        hiddenPaused = false;
        lastTime = 0;
        loop.requestFrame();
      },
    );

    if (!hiddenPaused) {
      loop.requestFrame();
    }
    return () => {
      unbindVisibility();
      loop.dispose();
      // Persist latest progress back to parent only when stopping/unmounting
      prevPropProgressRef.current = liveProgressRef.current;
      callbacksRef.current.onPointProgressChange(liveProgressRef.current);
    };
  }, [playing]);

  // Mount-only ResizeObserver & window resize binding (never torn down per frame)
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let cachedFullKey = '';
    let cachedFullPolys: ReturnType<typeof sampleShape2DLocusPolylines> = [];
    let cachedProgKey = '';
    let cachedProgPolys: ReturnType<typeof sampleShape2DLocusPolylines> = [];
    let cachedBgGradH = -1;
    let cachedBgGrad: CanvasGradient | null = null;

    const draw = () => {
      const w = canvas.clientWidth;
      const h = canvas.clientHeight;
      if (w <= 0 || h <= 0) return;

      const cssScale = getEffectiveCanvasScale(canvas);
      // Cap backing-store vertical height to 1440px (matching 3D high tier) via shared helper.
      const dpr = computeCappedPixelRatio(h, (window.devicePixelRatio || 1) * cssScale, 'high');
      const targetW = Math.max(1, Math.round(w * dpr));
      const targetH = Math.max(1, Math.round(h * dpr));
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }

      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      ctx.save();
      ctx.scale(dpr, dpr);

      const vt = buildTransform(w, h, viewZoomRef.current, viewPanCmRef.current);
      const s = stateRef.current;

      // 1. Background (cache vertical gradient across frames until canvas height changes)
      if (!cachedBgGrad || cachedBgGradH !== h) {
        const g = ctx.createLinearGradient(0, 0, 0, h);
        g.addColorStop(0, '#070d1a');
        g.addColorStop(1, '#0b1324');
        cachedBgGrad = g;
        cachedBgGradH = h;
      }
      ctx.fillStyle = cachedBgGrad;
      ctx.fillRect(0, 0, w, h);

      // 2. Coordinate grid (adaptive step with zoom)
      const minorStep = vt.pxPerCm < 7 ? 10 : vt.pxPerCm > 32 ? 2 : 5;
      const majorStep = minorStep * 2;
      const startX = Math.floor(vt.xMinCm / minorStep) * minorStep;
      const endX = Math.ceil(vt.xMaxCm / minorStep) * minorStep;
      const startY = Math.floor(vt.yMinCm / minorStep) * minorStep;
      const endY = Math.ceil(vt.yMaxCm / minorStep) * minorStep;

      for (let gx = startX; gx <= endX; gx += minorStep) {
        const px = vt.originX + gx * vt.pxPerCm;
        const isMajor = Math.abs(gx % majorStep) < 1e-6;
        ctx.strokeStyle = isMajor ? 'rgba(148, 163, 184, 0.34)' : 'rgba(148, 163, 184, 0.19)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(px, 0);
        ctx.lineTo(px, h);
        ctx.stroke();

        if (isMajor && gx !== 0) {
          ctx.fillStyle = '#cbd5e1';
          ctx.font = canvasFont(17, 600);
          ctx.textAlign = 'center';
          ctx.textBaseline = 'top';
          ctx.fillText(String(gx), px, vt.originY + 8);
        }
      }

      const lensHalfH = Math.min(h * 0.41, 18 * vt.pxPerCm);
      const lensTopY = vt.originY - lensHalfH;
      const lensBotY = vt.originY + lensHalfH;
      const lensBulge = Math.max(12, Math.min(20, vt.pxPerCm * 0.9));
      const lensLabelY = Math.max(26, lensTopY - 16);

      for (let gy = startY; gy <= endY; gy += minorStep) {
        const py = vt.originY - gy * vt.pxPerCm;
        const isMajor = Math.abs(gy % majorStep) < 1e-6;
        ctx.strokeStyle = isMajor ? 'rgba(148, 163, 184, 0.34)' : 'rgba(148, 163, 184, 0.19)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(0, py);
        ctx.lineTo(w, py);
        ctx.stroke();

        // Skip y-axis tick label when it collides with the "凸透镜" title above the lens top.
        const collidesWithLensLabel = py >= lensLabelY - 26 && py <= lensLabelY + 8;
        if (isMajor && gy !== 0 && !collidesWithLensLabel) {
          ctx.fillStyle = '#cbd5e1';
          ctx.font = canvasFont(17, 600);
          ctx.textAlign = 'right';
          ctx.textBaseline = 'middle';
          ctx.fillText(String(gy), vt.originX - 10, py);
        }
      }

      // 3. Principal axis (y = 0)
      ctx.strokeStyle = 'rgba(226, 232, 240, 0.72)';
      ctx.lineWidth = 2.0;
      ctx.beginPath();
      ctx.moveTo(0, vt.originY);
      ctx.lineTo(w, vt.originY);
      ctx.stroke();

      // 4. Thin convex lens at x = 0
      ctx.save();
      ctx.fillStyle = 'rgba(56, 189, 248, 0.14)';
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(vt.originX, lensTopY);
      ctx.quadraticCurveTo(vt.originX + lensBulge, vt.originY, vt.originX, lensBotY);
      ctx.quadraticCurveTo(vt.originX - lensBulge, vt.originY, vt.originX, lensTopY);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      ctx.font = canvasFont(19, 700);
      ctx.textAlign = 'left';
      ctx.textBaseline = 'bottom';
      ctx.lineWidth = 4;
      ctx.strokeStyle = 'rgba(7, 13, 26, 0.88)';
      ctx.strokeText('凸透镜', vt.originX + 10, lensLabelY);
      ctx.fillStyle = '#bae6fd';
      ctx.fillText('凸透镜', vt.originX + 10, lensLabelY);
      ctx.restore();

      // 6. Optical landmarks: O, F, F, 2F, 2F (aligned with 3D F=cyan / 2F=orange convention)
      const landmarks = [
        { x: 0, label: 'O', color: '#e2e8f0' },
        { x: -s.focalLengthCm, label: 'F', color: '#22d3ee' },
        { x: s.focalLengthCm, label: 'F', color: '#22d3ee' },
        { x: -2 * s.focalLengthCm, label: '2F', color: '#f97316' },
        { x: 2 * s.focalLengthCm, label: '2F', color: '#f97316' },
      ];
      const fPixelGap = Math.abs(toPx(vt, { x: s.focalLengthCm, y: 0 }).x - vt.originX);
      const placedLandmarks: { x: number; y: number }[] = [];
      for (const lm of landmarks) {
        const p = toPx(vt, { x: lm.x, y: 0 });
        if (p.x < 16 || p.x > w - 16) continue;
        ctx.fillStyle = lm.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, lm.label === 'O' ? 4.5 : 5, 0, Math.PI * 2);
        ctx.fill();
        if (lm.label !== 'O' && fPixelGap < 26 && lm.label.startsWith('2F')) continue;
        ctx.font = canvasFont(19, 700);
        ctx.textAlign = 'center';
        const isStaggered = fPixelGap < 46 && lm.label.startsWith('2F');
        ctx.textBaseline = 'bottom';
        const lx = p.x + (lm.label === 'O' ? 14 : 0);
        const ly = isStaggered ? p.y - 30 : p.y - 12;
        ctx.lineWidth = 4;
        ctx.strokeStyle = 'rgba(7, 13, 26, 0.88)';
        ctx.strokeText(lm.label, lx, ly);
        ctx.fillStyle = lm.color;
        ctx.fillText(lm.label, lx, ly);
        placedLandmarks.push({ x: lx, y: ly });
      }

      // 7. 2D Object Shape (transparent interior; matching outline color with image)
      ctx.save();
      if (s.shape === 'circle') {
        ctx.strokeStyle = EDGE_COLORS[0];
        ctx.lineWidth = 2.8;
        const centerPx = toPx(vt, { x: -s.objectDistanceCm, y: 0 });
        const rPx = LOCUS_SHAPE_DIMENSIONS_CM.circleRadius * vt.pxPerCm;
        ctx.beginPath();
        ctx.arc(centerPx.x, centerPx.y, rPx, 0, Math.PI * 2);
        ctx.stroke();

        ctx.fillStyle = EDGE_COLORS[0];
        ctx.beginPath();
        ctx.arc(centerPx.x, centerPx.y, 4, 0, Math.PI * 2);
        ctx.fill();
      } else {
        const verts = getShape2DVertices(s.shape, s.objectDistanceCm);
        ctx.lineCap = 'round';
        ctx.lineWidth = 3.4;
        for (let i = 0; i < verts.length; i++) {
          const p0 = toPx(vt, verts[i]!);
          const p1 = toPx(vt, verts[(i + 1) % verts.length]!);
          ctx.strokeStyle = EDGE_COLORS[i % EDGE_COLORS.length]!;
          ctx.beginPath();
          ctx.moveTo(p0.x, p0.y);
          ctx.lineTo(p1.x, p1.y);
          ctx.stroke();
        }

        for (const v of verts) {
          const vp = toPx(vt, v);
          ctx.fillStyle = '#f8fafc';
          ctx.beginPath();
          ctx.arc(vp.x, vp.y, 4, 0, Math.PI * 2);
          ctx.fill();
        }

        if (s.shape === 'square') {
          const a = LOCUS_SHAPE_DIMENSIONS_CM.squareHalfSide;
          const topMid = toPx(vt, { x: -s.objectDistanceCm, y: a });
          const botMid = toPx(vt, { x: -s.objectDistanceCm, y: -a });
          ctx.font = canvasFont(19, 700);
          ctx.textAlign = 'center';
          ctx.lineWidth = 4;
          ctx.strokeStyle = 'rgba(7, 13, 26, 0.88)';
          ctx.textBaseline = 'bottom';
          ctx.strokeText('a', topMid.x, topMid.y - 6);
          ctx.fillStyle = EDGE_COLORS[0];
          ctx.fillText('a', topMid.x, topMid.y - 6);
          ctx.textBaseline = 'top';
          ctx.strokeText('b', botMid.x, botMid.y + 6);
          ctx.fillStyle = EDGE_COLORS[2];
          ctx.fillText('b', botMid.x, botMid.y + 6);
        }
      }
      ctx.restore();

      // 8. Reference full locus (faint) + progressive traced locus (matching edge colors for polygons)
      const drawPolylines = (
        polylines: ReturnType<typeof sampleShape2DLocusPolylines>,
        isFaint: boolean,
        lineWidth: number,
      ) => {
        for (const poly of polylines) {
          if (poly.points.length < 2) continue;
          ctx.save();
          const palette = isFaint ? EDGE_FAINT_COLORS : EDGE_COLORS;
          ctx.strokeStyle = palette[poly.edgeIndex % palette.length]!;
          ctx.lineWidth = lineWidth;
          ctx.lineJoin = 'round';
          ctx.lineCap = 'round';
          if (poly.imageType === 'virtual') {
            ctx.setLineDash([7, 6]);
          }
          ctx.beginPath();
          poly.points.forEach((pt, idx) => {
            const px = toPx(vt, pt);
            if (idx === 0) ctx.moveTo(px.x, px.y);
            else ctx.lineTo(px.x, px.y);
          });
          ctx.stroke();
          ctx.restore();
        }
      };

      const fullKey = `${s.shape}|${s.objectDistanceCm.toFixed(4)}|${s.focalLengthCm.toFixed(4)}`;
      if (s.showFullLocus || s.pointProgress >= 0.999) {
        if (fullKey !== cachedFullKey) {
          cachedFullKey = fullKey;
          cachedFullPolys = sampleShape2DLocusPolylines(
            s.shape,
            s.objectDistanceCm,
            s.focalLengthCm,
            1,
            360,
            140,
          );
        }
        if (s.showFullLocus) {
          drawPolylines(cachedFullPolys, true, 2.4);
        }
      }

      if (s.pointProgress > 0.002) {
        if (s.pointProgress >= 0.999) {
          drawPolylines(cachedFullPolys, false, 4.0);
        } else {
          const progKey = `${fullKey}|${s.pointProgress.toFixed(3)}`;
          if (progKey !== cachedProgKey) {
            cachedProgKey = progKey;
            cachedProgPolys = sampleShape2DLocusPolylines(
              s.shape,
              s.objectDistanceCm,
              s.focalLengthCm,
              s.pointProgress,
              360,
              140,
            );
          }
          drawPolylines(cachedProgPolys, false, 4.0);
        }
      }

      // 9. Moving luminous point P and two principal rays
      const pObj = sampleShape2DPoint(s.shape, s.objectDistanceCm, s.pointProgress);
      const rays = computeLocus2DRays(pObj, s.focalLengthCm, vt.xMinCm, vt.xMaxCm);

      const drawSeg = (
        seg: { start: Point2D; end: Point2D },
        color: string,
        dashed: boolean,
        withArrow: boolean,
        width = 2.2,
      ) => {
        const p0 = toPx(vt, seg.start);
        const p1 = toPx(vt, seg.end);
        ctx.save();
        ctx.strokeStyle = color;
        ctx.lineWidth = width;
        if (dashed) ctx.setLineDash([7, 6]);
        ctx.beginPath();
        ctx.moveTo(p0.x, p0.y);
        ctx.lineTo(p1.x, p1.y);
        ctx.stroke();
        if (withArrow && Math.hypot(p1.x - p0.x, p1.y - p0.y) > 28) {
          drawArrowHeadOnSegment(ctx, p0.x, p0.y, p1.x, p1.y, {
            color,
            size: 12,
            fraction: 0.56,
          });
        }
        ctx.restore();
      };

      // Parallel ray (sky blue)
      drawSeg(rays.parallelIncident, '#38bdf8', false, true, 2.8);
      drawSeg(rays.parallelRefracted, '#38bdf8', false, true, 2.8);
      if (rays.parallelExtension) {
        drawSeg(rays.parallelExtension, 'rgba(56, 189, 248, 0.88)', true, false, 2.4);
      }

      // Optical center ray (amber)
      drawSeg(rays.centerIncident, '#facc15', false, true, 2.8);
      drawSeg(rays.centerRefracted, '#facc15', false, true, 2.8);
      if (rays.centerExtension) {
        drawSeg(rays.centerExtension, 'rgba(250, 204, 21, 0.88)', true, false, 2.4);
      }

      // Luminous point P
      const pObjPx = toPx(vt, pObj);
      ctx.save();
      ctx.fillStyle = 'rgba(232, 121, 249, 0.28)';
      ctx.beginPath();
      ctx.arc(pObjPx.x, pObjPx.y, 13, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#e879f9';
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(pObjPx.x, pObjPx.y, 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      const drawPointTag = (tag: string, px: number, py: number, flipRight: boolean, flipBelow: boolean) => {
        ctx.font = canvasFont(19, 700);
        ctx.textAlign = flipRight ? 'left' : 'right';
        ctx.textBaseline = flipBelow ? 'top' : 'bottom';
        ctx.lineWidth = 4;
        ctx.strokeStyle = 'rgba(10, 15, 28, 0.85)';
        const lx = flipRight ? px + 12 : px - 12;
        const ly = flipBelow ? py + 12 : py - 10;
        ctx.strokeText(tag, lx, ly);
        ctx.fillStyle = '#f5d0fe';
        ctx.fillText(tag, lx, ly);
      };

      const pFlipRight = pObjPx.x < 56;
      const pFlipBelow = pObjPx.y < 42 || placedLandmarks.some((l) => Math.hypot(l.x - (pObjPx.x - 10), l.y - (pObjPx.y - 10)) < 30);
      drawPointTag('P', pObjPx.x, pObjPx.y, pFlipRight, pFlipBelow);
      ctx.restore();

      const cRect = canvas.getBoundingClientRect();
      const vw = Math.max(1, window.innerWidth);
      const vh = Math.max(1, window.innerHeight);
      const scaleX = cRect.width / Math.max(1, w);
      const scaleY = cRect.height / Math.max(1, h);
      anchorCoordsRef.current.p = [
        Number(((cRect.left + pObjPx.x * scaleX) / vw).toFixed(5)),
        Number(((cRect.top + pObjPx.y * scaleY) / vh).toFixed(5)),
      ];
      anchorCoordsRef.current.pPrime = null;

      // Image point P'
      if (rays.imagePoint) {
        const pImgPx = toPx(vt, rays.imagePoint);
        if (pImgPx.x >= -40 && pImgPx.x <= w + 40 && pImgPx.y >= -40 && pImgPx.y <= h + 40) {
          anchorCoordsRef.current.pPrime = [
            Number(((cRect.left + pImgPx.x * scaleX) / vw).toFixed(5)),
            Number(((cRect.top + pImgPx.y * scaleY) / vh).toFixed(5)),
          ];
          ctx.save();
          ctx.fillStyle = '#e879f9';
          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(pImgPx.x, pImgPx.y, 6.5, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
          drawPointTag('P′', pImgPx.x, pImgPx.y, pImgPx.x <= w - 56, pImgPx.y < 42);
          ctx.restore();
        }
      }

      // 10. Integral engraved maker plaque at bottom-center + corner imprint behind DOM .watermark
      const plaqueImg = getConvexBenchPlaqueImage();
      if (plaqueImg && plaqueImg.complete && plaqueImg.naturalWidth > 0 && w >= 640 && h >= 360) {
        const plaqueH = 26;
        const plaqueW = Math.round(plaqueH * (plaqueImg.naturalWidth / plaqueImg.naturalHeight));
        const plaqueX = Math.round((w - plaqueW) * 0.5);
        const plaqueY = h - plaqueH - 14;
        ctx.save();
        ctx.globalAlpha = 0.88;
        ctx.drawImage(plaqueImg, plaqueX, plaqueY, plaqueW, plaqueH);
        ctx.restore();
      }
      drawCornerAttributionImprint(ctx, w, h);

      const pulse = snapPulseRef.current;
      if (pulse) {
        const t = Math.min(1, Math.max(0, (performance.now() - pulse.startMs) / 360));
        const ease = 1 - Math.pow(1 - t, 3);
        const centerPx = toPx(vt, { x: pulse.xCm, y: pulse.yCm });
        const radiusPx = (14 + ease * 42) * Math.min(1.35, Math.max(0.75, vt.pxPerCm / 12));
        ctx.save();
        ctx.globalAlpha = (1 - ease) * 0.9;
        ctx.strokeStyle = pulse.color;
        ctx.lineWidth = Math.max(1.5, 4.2 * (1 - ease * 0.55));
        ctx.beginPath();
        ctx.arc(centerPx.x, centerPx.y, radiusPx, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      ctx.restore();
    };

    drawRef.current = draw;
    draw();
    const onPlaqueLoad = () => drawRef.current();
    const plaqueImgOnMount = getConvexBenchPlaqueImage();
    if (plaqueImgOnMount && !plaqueImgOnMount.complete) {
      plaqueImgOnMount.addEventListener('load', onPlaqueLoad);
    }
    let resizeRafId: number | null = null;
    const scheduleDraw = () => {
      if (resizeRafId !== null) return;
      resizeRafId = requestAnimationFrame(() => { resizeRafId = null; drawRef.current(); });
    };
    const ro = new ResizeObserver(scheduleDraw);
    ro.observe(canvas);
    window.addEventListener('resize', scheduleDraw);
    window.visualViewport?.addEventListener('resize', scheduleDraw);
    return () => {
      if (resizeRafId !== null) cancelAnimationFrame(resizeRafId);
      if (snapPulseRafRef.current !== null) cancelAnimationFrame(snapPulseRafRef.current);
      plaqueImgOnMount?.removeEventListener('load', onPlaqueLoad);
      ro.disconnect();
      window.removeEventListener('resize', scheduleDraw);
      window.visualViewport?.removeEventListener('resize', scheduleDraw);
    };
  }, []);

  // Redraw when declarative props change (skip redundant repaint when only pointProgress echoed from rAF)
  const prevStaticDrawKeyRef = useRef('');
  useEffect(() => {
    const staticKey = `${shape}|${focalLengthCm}|${objectDistanceCm}|${showFullLocus}`;
    const staticChanged = staticKey !== prevStaticDrawKeyRef.current;
    prevStaticDrawKeyRef.current = staticKey;
    if (staticChanged) {
      lastSnapKeyRef.current = '';
    }
    if (!staticChanged && Math.abs(pointProgress - liveProgressRef.current) < 1e-6) {
      return;
    }
    stateRef.current.pointProgress = liveProgressRef.current;
    drawRef.current();
  }, [shape, focalLengthCm, objectDistanceCm, pointProgress, showFullLocus]);

  // Cursor-centered mouse wheel zoom
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const w = canvas.clientWidth;
      const h = canvas.clientHeight;
      if (w <= 0 || h <= 0) return;

      const local = clientToLogicalPoint(canvas, e.clientX, e.clientY);
      const oldZoom = viewZoomRef.current;
      const oldPan = viewPanCmRef.current;
      const oldVt = buildTransform(w, h, oldZoom, oldPan);
      const worldBefore = toCm(oldVt, local.x, local.y);

      const factor = Math.exp(-e.deltaY * 0.0012);
      const nextZoom = Math.max(0.25, Math.min(6.0, oldZoom * factor));
      const basePxPerCm = Math.max(8, Math.min(w / 94, h / 46));
      const nextPxPerCm = basePxPerCm * nextZoom;

      // Solve pan so worldBefore stays pinned under (local.x, local.y)
      const nextOriginX = local.x - worldBefore.x * nextPxPerCm;
      const nextOriginY = local.y + worldBefore.y * nextPxPerCm;
      viewZoomRef.current = nextZoom;
      viewPanCmRef.current = {
        x: (nextOriginX - w * 0.45) / nextPxPerCm,
        y: (h * 0.52 - nextOriginY) / nextPxPerCm,
      };
      drawRef.current();
    };
    canvas.addEventListener('wheel', onWheel, { passive: false });
    return () => canvas.removeEventListener('wheel', onWheel);
  }, []);

  const hitTestDraggable = (
    vt: ViewportTransform,
    local: Point2D,
    s: typeof stateRef.current,
  ): 'point' | 'object' | null => {
    const pObj = sampleShape2DPoint(s.shape, s.objectDistanceCm, s.pointProgress);
    const pObjPx = toPx(vt, pObj);
    if (Math.hypot(local.x - pObjPx.x, local.y - pObjPx.y) <= 28) {
      return 'point';
    }
    const cursorCm = toCm(vt, local.x, local.y);
    const shapeHalf =
      s.shape === 'square'
        ? LOCUS_SHAPE_DIMENSIONS_CM.squareHalfSide
        : LOCUS_SHAPE_DIMENSIONS_CM.circleRadius;
    if (
      Math.abs(cursorCm.x - -s.objectDistanceCm) <= shapeHalf + 2.5 &&
      Math.abs(cursorCm.y) <= shapeHalf + 2.5
    ) {
      return 'object';
    }
    return null;
  };

  // Clear any stuck drag if the window loses focus mid-gesture
  useEffect(() => {
    const clearStuckDrag = () => {
      if (!dragRef.current) return;
      dragRef.current = null;
      if (canvasRef.current) {
        canvasRef.current.style.cursor = 'default';
      }
    };
    window.addEventListener('blur', clearStuckDrag);
    const unregisterAnchors = getSceneDirector().registerAnchorProvider((targetId) => {
      if (targetId === 'modeb-2d-p' && anchorCoordsRef.current.p) {
        return { point: anchorCoordsRef.current.p, visible: true };
      }
      if (targetId === 'modeb-2d-p-prime' && anchorCoordsRef.current.pPrime) {
        return { point: anchorCoordsRef.current.pPrime, visible: true };
      }
      return null;
    });
    return () => {
      window.removeEventListener('blur', clearStuckDrag);
      unregisterAnchors();
    };
  }, []);

  // Pointer interaction: drag P along perimeter, drag shape for u, or pan empty canvas
  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.button !== 0 || !e.isPrimary) return;
    if (dragRef.current) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    const vt = buildTransform(w, h, viewZoomRef.current, viewPanCmRef.current);
    const local = clientToLogicalPoint(canvas, e.clientX, e.clientY);
    const s = stateRef.current;
    const hit = hitTestDraggable(vt, local, s);

    const capturePointer = (id: number) => { try { canvas.setPointerCapture?.(id); } catch { /* ignore */ } };
    if (hit === 'point') {
      dragRef.current = { kind: 'point', pointerId: e.pointerId };
      canvas.style.cursor = 'grabbing';
      callbacksRef.current.onPlayingChange(false);
      capturePointer(e.pointerId);
      return;
    }
    if (hit === 'object') {
      const cursorCm = toCm(vt, local.x, local.y);
      const targets =
        s.shape === 'circle'
          ? getSphereSnapTargets(
              s.focalLengthCm,
              LOCUS_SHAPE_DIMENSIONS_CM.circleRadius,
              1,
              s.minObjectDistanceCm,
            )
          : [s.focalLengthCm, 2 * s.focalLengthCm];
      uSnapperRef.current.reset();
      uSnapperRef.current.prime(s.objectDistanceCm, targets);
      dragRef.current = {
        kind: 'object',
        pointerId: e.pointerId,
        startMouseXCm: cursorCm.x,
        startU: s.objectDistanceCm,
      };
      canvas.style.cursor = 'grabbing';
      capturePointer(e.pointerId);
      return;
    }
    // Pan empty background
    dragRef.current = {
      kind: 'pan',
      pointerId: e.pointerId,
      startX: local.x,
      startY: local.y,
      startPanX: viewPanCmRef.current.x,
      startPanY: viewPanCmRef.current.y,
    };
    canvas.style.cursor = 'grabbing';
    capturePointer(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const drag = dragRef.current;
    const canvas = canvasRef.current;
    if (!canvas) return;
    if (drag && e.pointerId !== drag.pointerId) return;
    const vt = buildTransform(
      canvas.clientWidth,
      canvas.clientHeight,
      viewZoomRef.current,
      viewPanCmRef.current,
    );
    const local = clientToLogicalPoint(canvas, e.clientX, e.clientY);

    if (!drag) {
      const hit = hitTestDraggable(vt, local, stateRef.current);
      canvas.style.cursor = hit ? 'grab' : 'default';
      return;
    }

    if (drag.kind === 'pan') {
      viewPanCmRef.current = {
        x: drag.startPanX + (local.x - drag.startX) / vt.pxPerCm,
        y: drag.startPanY - (local.y - drag.startY) / vt.pxPerCm,
      };
      drawRef.current();
      return;
    }

    const cursorCm = toCm(vt, local.x, local.y);
    const s = stateRef.current;

    if (drag.kind === 'point') {
      const nextT = projectPointToShapeT(s.shape, s.objectDistanceCm, cursorCm);
      liveProgressRef.current = nextT;
      stateRef.current.pointProgress = nextT;
      prevPropProgressRef.current = nextT;
      drawRef.current();
      callbacksRef.current.onPointProgressChange(nextT);
    } else if (drag.kind === 'object') {
      const deltaX = cursorCm.x - drag.startMouseXCm;
      const rawU = Math.max(
        s.minObjectDistanceCm,
        Math.min(MAX_OBJECT_DISTANCE_CM, drag.startU - deltaX),
      );
      const targets =
        s.shape === 'circle'
          ? getSphereSnapTargets(
              s.focalLengthCm,
              LOCUS_SHAPE_DIMENSIONS_CM.circleRadius,
              1,
              s.minObjectDistanceCm,
            )
          : [s.focalLengthCm, 2 * s.focalLengthCm];
      const snapped = uSnapperRef.current.step(rawU, targets);
      const clampedU = Math.max(s.minObjectDistanceCm, Math.min(MAX_OBJECT_DISTANCE_CM, snapped));
      const hitExact = targets.some((t) => Math.abs(clampedU - t) < 1e-4);
      if (hitExact) {
        const isCircleConic = s.shape === 'circle';
        const isSphereTarget =
          isCircleConic &&
          Math.abs(clampedU - (s.focalLengthCm + Math.hypot(s.focalLengthCm, LOCUS_SHAPE_DIMENSIONS_CM.circleRadius))) < 0.02;
        const pulseColor = isSphereTarget ? '#38bdf8' : '#fbbf24';
        triggerSnapPulse2D(`u_${s.shape}_${clampedU.toFixed(2)}`, -clampedU, 0, pulseColor);
      } else {
        lastSnapKeyRef.current = '';
      }
      callbacksRef.current.onObjectDistanceChange(
        hitExact ? Number(clampedU.toFixed(5)) : Number(clampedU.toFixed(1)),
      );
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (dragRef.current && e.pointerId !== dragRef.current.pointerId) return;
    if (dragRef.current && canvasRef.current) {
      try {
        canvasRef.current.releasePointerCapture(e.pointerId);
      } catch {
        // ignore
      }
      const canvas = canvasRef.current;
      const vt = buildTransform(
        canvas.clientWidth,
        canvas.clientHeight,
        viewZoomRef.current,
        viewPanCmRef.current,
      );
      const local = clientToLogicalPoint(canvas, e.clientX, e.clientY);
      const hit = hitTestDraggable(vt, local, stateRef.current);
      canvas.style.cursor = hit ? 'grab' : 'default';
    }
    dragRef.current = null;
    lastSnapKeyRef.current = '';
  };

  const handleLostPointerCapture = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (dragRef.current && e.pointerId !== dragRef.current.pointerId) return;
    dragRef.current = null;
    lastSnapKeyRef.current = '';
    if (canvasRef.current) {
      canvasRef.current.style.cursor = 'default';
    }
  };

  const handleDoubleClick = () => {
    viewZoomRef.current = 1;
    viewPanCmRef.current = { x: 0, y: 0 };
    drawRef.current();
  };

  return (
    <canvas
      ref={canvasRef}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      onLostPointerCapture={handleLostPointerCapture}
      onDoubleClick={handleDoubleClick}
      style={{
        width: '100%',
        height: '100%',
        display: 'block',
        touchAction: 'none',
        userSelect: 'none',
        cursor: 'default',
      }}
    />
  );
}
