import { useEffect, useRef } from 'react';
import { COLORS, canvasFont } from '../design/tokens';

export type RheostatStageProps = {
  sliderP: number;
  activeSegment: 'AP' | 'BP' | 'AB' | 'NONE';
  pathProgress: number;
  trackerMode: 'point' | 'person';
  xray: boolean;
  onStatus: (status: string) => void;
};

const TURNS = 26;

/**
 * Lightweight 2D Canvas rheostat stage — zero Three.js, zero GLB, zero WebGL.
 *
 * Built for the ultra-light offline HTML deliverable (ADR-043): consumes the
 * exact same `activeSegment`, `sliderP` and `pathProgress` outputs from
 * `src/domain/rheostat.ts` as the 3D `HelixCanvas`, and explicitly badges
 * itself as a 2D schematic renderer so it can never be mistaken for real 3D
 * WebGL evidence (docs/05 anti-misreporting clause).
 */
export function RheostatLiteCanvas({
  sliderP,
  activeSegment,
  pathProgress,
  trackerMode,
  xray,
  onStatus,
}: RheostatStageProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const statusRef = useRef(onStatus);

  useEffect(() => {
    statusRef.current = onStatus;
  }, [onStatus]);

  useEffect(() => {
    statusRef.current('2D LITE READY · 无 3D 引擎');
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const draw = () => {
      const rect = canvas.getBoundingClientRect();
      const width = Math.max(320, Math.round(rect.width || 960));
      const height = Math.max(180, Math.round(rect.height || 540));
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr)) {
        canvas.width = Math.round(width * dpr);
        canvas.height = Math.round(height * dpr);
      }

      ctx.save();
      ctx.scale(dpr, dpr);

      // Background
      ctx.fillStyle = COLORS.stageBg;
      ctx.fillRect(0, 0, width, height);

      // Subtle studio vignette
      const bgGrad = ctx.createRadialGradient(width * 0.5, height * 0.48, 20, width * 0.5, height * 0.5, width * 0.62);
      bgGrad.addColorStop(0, 'rgba(30, 58, 95, 0.28)');
      bgGrad.addColorStop(1, 'rgba(7, 17, 31, 0)');
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, width, height);

      // Layout geometry relative to stage
      const padX = width * 0.14;
      const coilLeft = padX + width * 0.04;
      const coilRight = width - padX - width * 0.04;
      const coilW = coilRight - coilLeft;
      const coilCenterY = height * 0.57;
      const coilRadiusY = Math.min(height * 0.145, coilW * 0.11);
      const rodY = coilCenterY - coilRadiusY - height * 0.14;
      const clampedP = Math.min(1, Math.max(0, sliderP));
      const snappedTurn = Math.round(clampedP * TURNS);
      const contactRatio = snappedTurn / TURNS;
      const sliderX = coilLeft + coilW * contactRatio;

      // Active segment bounds in [0, 1]
      const activeRange: [number, number] | null = activeSegment === 'AP'
        ? [0, contactRatio]
        : activeSegment === 'BP'
          ? [contactRatio, 1]
          : activeSegment === 'AB'
            ? [0, 1]
            : null;

      // Ground line shadow
      ctx.fillStyle = 'rgba(2, 8, 16, 0.6)';
      ctx.beginPath();
      ctx.ellipse(width * 0.5, coilCenterY + coilRadiusY + height * 0.15, coilW * 0.58, height * 0.032, 0, 0, Math.PI * 2);
      ctx.fill();

      // Left & right insulated brackets
      const bracketW = Math.max(14, width * 0.022);
      const bracketTop = rodY - height * 0.03;
      const bracketBottom = coilCenterY + coilRadiusY + height * 0.13;
      ctx.fillStyle = '#142234';
      ctx.strokeStyle = '#334d6b';
      ctx.lineWidth = 2;
      for (const bx of [coilLeft - bracketW * 1.4, coilRight + bracketW * 0.4]) {
        ctx.beginPath();
        ctx.roundRect(bx, bracketTop, bracketW, bracketBottom - bracketTop, 6);
        ctx.fill();
        ctx.stroke();
      }

      // Back half of coil turns (visible in x-ray or faint behind ceramic)
      const drawTurnHalf = (front: boolean) => {
        for (let i = 0; i < TURNS; i += 1) {
          const u = (i + 0.5) / TURNS;
          const x = coilLeft + u * coilW;
          const inActive = activeRange !== null && u >= activeRange[0] - 1e-6 && u <= activeRange[1] + 1e-6;
          ctx.beginPath();
          const tilt = (coilW / TURNS) * 0.42;
          if (front) {
            ctx.moveTo(x - tilt * 0.5, coilCenterY - coilRadiusY);
            ctx.quadraticCurveTo(x + tilt * 0.35, coilCenterY, x + tilt * 0.5, coilCenterY + coilRadiusY);
          } else {
            ctx.moveTo(x + tilt * 0.5, coilCenterY - coilRadiusY);
            ctx.quadraticCurveTo(x - tilt * 0.35, coilCenterY, x - tilt * 0.5, coilCenterY + coilRadiusY);
          }
          if (inActive) {
            ctx.strokeStyle = front ? COLORS.activePath : 'rgba(255, 77, 109, 0.48)';
            ctx.lineWidth = front ? Math.max(3, width * 0.004) : Math.max(2, width * 0.0028);
          } else {
            ctx.strokeStyle = front ? '#4b5b70' : 'rgba(75, 91, 112, 0.35)';
            ctx.lineWidth = front ? Math.max(2.2, width * 0.003) : Math.max(1.5, width * 0.002);
          }
          ctx.lineCap = 'round';
          ctx.stroke();
        }
      };

      drawTurnHalf(false);

      // Ceramic core cylinder (translucent when xray is enabled)
      const coreGrad = ctx.createLinearGradient(0, coilCenterY - coilRadiusY, 0, coilCenterY + coilRadiusY);
      if (xray) {
        coreGrad.addColorStop(0, 'rgba(226, 232, 240, 0.24)');
        coreGrad.addColorStop(0.45, 'rgba(248, 250, 252, 0.14)');
        coreGrad.addColorStop(1, 'rgba(148, 163, 184, 0.22)');
      } else {
        coreGrad.addColorStop(0, '#cbd5e1');
        coreGrad.addColorStop(0.35, '#f1f5f9');
        coreGrad.addColorStop(0.75, '#94a3b8');
        coreGrad.addColorStop(1, '#64748b');
      }
      ctx.fillStyle = coreGrad;
      ctx.strokeStyle = xray ? 'rgba(203, 213, 225, 0.4)' : '#cbd5e1';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.roundRect(coilLeft - 6, coilCenterY - coilRadiusY * 0.9, coilW + 12, coilRadiusY * 1.8, 10);
      ctx.fill();
      ctx.stroke();

      // Front half of coil turns
      drawTurnHalf(true);

      // Continuous upper conductive metal rod (C-D)
      const rodHeight = Math.max(8, height * 0.02);
      const rodGrad = ctx.createLinearGradient(0, rodY - rodHeight / 2, 0, rodY + rodHeight / 2);
      rodGrad.addColorStop(0, '#f8fafc');
      rodGrad.addColorStop(0.5, '#cbd5e1');
      rodGrad.addColorStop(1, '#64748b');
      ctx.fillStyle = rodGrad;
      ctx.strokeStyle = activeSegment === 'NONE' ? COLORS.activePath : '#94a3b8';
      ctx.lineWidth = activeSegment === 'NONE' ? 2.6 : 1;
      ctx.beginPath();
      ctx.roundRect(coilLeft - bracketW * 1.1, rodY - rodHeight / 2, coilW + bracketW * 2.2, rodHeight, 4);
      ctx.fill();
      ctx.stroke();

      // Slider carriage & contact tongue on top of the winding
      const sliderW = Math.max(28, width * 0.044);
      const sliderH = Math.max(22, height * 0.055);
      // Contact tongue touching coil top
      ctx.strokeStyle = '#facc15';
      ctx.lineWidth = Math.max(3.5, width * 0.005);
      ctx.beginPath();
      ctx.moveTo(sliderX, rodY + rodHeight * 0.5);
      ctx.lineTo(sliderX, coilCenterY - coilRadiusY + 2);
      ctx.stroke();

      // Contact highlight dot
      ctx.fillStyle = '#fde047';
      ctx.beginPath();
      ctx.arc(sliderX, coilCenterY - coilRadiusY, Math.max(4, width * 0.0055), 0, Math.PI * 2);
      ctx.fill();

      // Slider body
      ctx.fillStyle = '#1e293b';
      ctx.strokeStyle = '#facc15';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(sliderX - sliderW / 2, rodY - sliderH * 0.72, sliderW, sliderH, 6);
      ctx.fill();
      ctx.stroke();

      // Slider label P
      ctx.fillStyle = '#fde047';
      ctx.font = canvasFont(Math.max(13, Math.round(height * 0.028)), 700);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      ctx.fillText('P', sliderX, rodY - sliderH * 0.8);

      // Terminals A, B, C, D
      const terminals: Array<{ label: string; x: number; y: number; dy: number }> = [
        { label: 'A', x: coilLeft - bracketW * 0.9, y: coilCenterY + coilRadiusY * 0.85, dy: 24 },
        { label: 'B', x: coilRight + bracketW * 0.9, y: coilCenterY + coilRadiusY * 0.85, dy: 24 },
        { label: 'C', x: coilLeft - bracketW * 0.9, y: rodY, dy: -16 },
        { label: 'D', x: coilRight + bracketW * 0.9, y: rodY, dy: -16 },
      ];
      for (const term of terminals) {
        ctx.fillStyle = '#d4af37';
        ctx.strokeStyle = '#0f172a';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(term.x, term.y, Math.max(6, width * 0.0085), 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = COLORS.textPrimary;
        ctx.font = canvasFont(Math.max(13, Math.round(height * 0.028)), 700);
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(term.label, term.x, term.y + term.dy);
      }

      // Path tracker (light point or explorer icon) moving along active helix
      if (activeRange && Math.abs(activeRange[1] - activeRange[0]) > 1e-6) {
        const clampedProg = Math.min(1, Math.max(0, pathProgress));
        const u = activeRange[0] + (activeRange[1] - activeRange[0]) * clampedProg;
        const angle = 2 * Math.PI * TURNS * u;
        const tx = coilLeft + u * coilW;
        const ty = coilCenterY - Math.cos(angle) * coilRadiusY;
        const onBack = Math.sin(angle) < 0;

        if (!onBack || xray) {
          ctx.save();
          ctx.globalAlpha = onBack ? 0.45 : 1;
          if (trackerMode === 'point') {
            ctx.fillStyle = '#ffd06b';
            ctx.shadowColor = '#ff9d2f';
            ctx.shadowBlur = 14;
            ctx.beginPath();
            ctx.arc(tx, ty, Math.max(6.5, width * 0.0095), 0, Math.PI * 2);
            ctx.fill();
          } else {
            // Compact explorer avatar matching 3D color semantics (yellow helmet + cyan jacket)
            const r = Math.max(7, width * 0.0095);
            ctx.fillStyle = '#0284c7';
            ctx.beginPath();
            ctx.roundRect(tx - r * 0.7, ty - r * 0.4, r * 1.4, r * 1.5, 4);
            ctx.fill();
            ctx.fillStyle = '#fbbf24';
            ctx.beginPath();
            ctx.arc(tx, ty - r * 0.9, r * 0.72, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = '#facc15';
            ctx.beginPath();
            ctx.arc(tx, ty - r * 1.05, r * 0.85, Math.PI, 0);
            ctx.fill();
          }
          ctx.restore();
        }
      }

      // Explicit badge declaring 2D lightweight mode (anti-misreporting clause)
      ctx.fillStyle = 'rgba(13, 29, 49, 0.84)';
      ctx.strokeStyle = '#2e665f';
      ctx.lineWidth = 1;
      const badgeText = '2D 轻量示意 · 无 3D 引擎';
      ctx.font = canvasFont(Math.max(12, Math.round(height * 0.023)), 600);
      const metrics = ctx.measureText(badgeText);
      const badgeW = metrics.width + 22;
      const badgeH = Math.max(26, height * 0.048);
      const badgeX = width - badgeW - 18;
      const badgeY = 16;
      ctx.beginPath();
      ctx.roundRect(badgeX, badgeY, badgeW, badgeH, 999);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#82e3c2';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(badgeText, badgeX + badgeW / 2, badgeY + badgeH / 2 + 0.5);

      ctx.restore();
    };

    draw();
    const observer = new ResizeObserver(draw);
    observer.observe(canvas);
    return () => observer.disconnect();
  }, [activeSegment, pathProgress, sliderP, trackerMode, xray]);

  return (
    <div className="webgl-wrap">
      <div
        className="webgl-panel"
        data-testid="rheostat-lite-panel"
        data-renderer-backend="canvas2d-lite"
        data-path-progress={pathProgress.toFixed(3)}
        data-tracker-mode={trackerMode}
        data-xray={String(xray)}
      >
        <canvas
          ref={canvasRef}
          aria-label="滑动变阻器轻量二维示意图"
          style={{ width: '100%', height: '100%', display: 'block' }}
        />
      </div>
    </div>
  );
}
