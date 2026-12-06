import { useEffect, useRef } from 'react';
import {
  DRUDE_ELECTRON_RADIUS,
  DRUDE_LOGICAL_HEIGHT,
  DRUDE_LOGICAL_WIDTH,
  DRUDE_WALL_HEIGHT,
  createDrudeWorld,
  stepDrudeWorld,
  syncDrudeVisualParams,
  type DrudeWorld,
} from '../domain/joule-drude';
import { COLORS, canvasFont, canvasMathFont, drudeIonPalette, rgba } from '../design/tokens';
import { bindPageVisibilityPause, computeCappedPixelRatio } from './qualityGovernor';

type Props = {
  currentA: number;
  resistanceOhm: number;
  speed: number;
  playing: boolean;
  showTracer: boolean;
  resetSignal: number;
  randomSeed: number;
};

type CachedIonSprite = {
  heatBucket: number;
  radiusKey: number;
  sphereCanvas: HTMLCanvasElement;
  glowCanvas: HTMLCanvasElement;
  sphereHalf: number;
  glowHalf: number;
};

const SPRITE_OVERSAMPLE = 2;

function buildIonSprites(heatBucket: number, radiusKey: number): CachedIonSprite {
  const heat = heatBucket / 48;
  const radius = radiusKey * 0.5;
  const palette = drudeIonPalette(heat);

  // 1. Pre-rendered 3D shaded ion sphere
  const sphereHalf = Math.ceil(radius + 4);
  const sphereCanvas = document.createElement('canvas');
  sphereCanvas.width = sphereHalf * 2 * SPRITE_OVERSAMPLE;
  sphereCanvas.height = sphereHalf * 2 * SPRITE_OVERSAMPLE;
  const sctx = sphereCanvas.getContext('2d');
  if (sctx) {
    sctx.scale(SPRITE_OVERSAMPLE, SPRITE_OVERSAMPLE);
    const cx = sphereHalf;
    const cy = sphereHalf;
    const grad = sctx.createRadialGradient(
      cx - radius * 0.34,
      cy - radius * 0.34,
      radius * 0.04,
      cx,
      cy,
      radius,
    );
    grad.addColorStop(0, `rgb(${palette.highlight.r}, ${palette.highlight.g}, ${palette.highlight.b})`);
    grad.addColorStop(0.24, `rgb(${palette.core.r}, ${palette.core.g}, ${palette.core.b})`);
    grad.addColorStop(
      0.74,
      `rgb(${Math.round((palette.core.r + palette.dark.r) * 0.45)}, ${Math.round((palette.core.g + palette.dark.g) * 0.45)}, ${Math.round((palette.core.b + palette.dark.b) * 0.45)})`,
    );
    grad.addColorStop(1, `rgb(${palette.dark.r}, ${palette.dark.g}, ${palette.dark.b})`);

    sctx.fillStyle = grad;
    sctx.beginPath();
    sctx.arc(cx, cy, radius, 0, Math.PI * 2);
    sctx.fill();

    sctx.strokeStyle = `rgba(${palette.highlight.r}, ${palette.highlight.g}, ${palette.highlight.b}, ${0.22 + heat * 0.25})`;
    sctx.lineWidth = 1.6;
    sctx.stroke();
  }

  // 2. Pre-rendered additive thermal bloom halo
  const glowRadius = radius * (1.35 + heat * 1.65);
  const glowHalf = Math.ceil(glowRadius + 4);
  const glowCanvas = document.createElement('canvas');
  glowCanvas.width = glowHalf * 2 * SPRITE_OVERSAMPLE;
  glowCanvas.height = glowHalf * 2 * SPRITE_OVERSAMPLE;
  const gctx = glowCanvas.getContext('2d');
  if (gctx) {
    gctx.scale(SPRITE_OVERSAMPLE, SPRITE_OVERSAMPLE);
    const cx = glowHalf;
    const cy = glowHalf;
    const glowAlpha = 0.14 + heat * 0.56;
    const ggrad = gctx.createRadialGradient(cx, cy, radius * 0.35, cx, cy, glowRadius);
    ggrad.addColorStop(0, `rgba(${palette.glow.r}, ${palette.glow.g}, ${palette.glow.b}, ${glowAlpha})`);
    ggrad.addColorStop(0.55, `rgba(${palette.glow.r}, ${palette.glow.g}, ${palette.glow.b}, ${glowAlpha * 0.35})`);
    ggrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    gctx.fillStyle = ggrad;
    gctx.beginPath();
    gctx.arc(cx, cy, glowRadius, 0, Math.PI * 2);
    gctx.fill();
  }

  return { heatBucket, radiusKey, sphereCanvas, glowCanvas, sphereHalf, glowHalf };
}

function drawWorld(
  context: CanvasRenderingContext2D,
  world: DrudeWorld,
  showTracer: boolean,
  spriteCache: { current: CachedIonSprite | null },
) {
  const width = DRUDE_LOGICAL_WIDTH;
  const height = DRUDE_LOGICAL_HEIGHT;
  const heat = world.heatLevel;

  // Background (dark laboratory void outside the cylindrical conductor)
  context.fillStyle = COLORS.drudeBg;
  context.fillRect(0, 0, width, height);

  const innerTop = world.innerTop;
  const innerBottom = world.innerBottom;
  const innerH = innerBottom - innerTop;
  const topWallY = innerTop - DRUDE_WALL_HEIGHT;
  const bottomWallY = innerBottom;

  // Subtle external thermal radiation halo outside hot wire walls
  if (heat > 0.25) {
    const radAlpha = (heat - 0.25) * 0.22;
    const radSpan = 90 + heat * 120;
    const topHalo = context.createLinearGradient(0, topWallY - radSpan, 0, topWallY);
    topHalo.addColorStop(0, 'rgba(255, 45, 25, 0)');
    topHalo.addColorStop(1, `rgba(255, 45, 25, ${radAlpha.toFixed(3)})`);
    context.fillStyle = topHalo;
    context.fillRect(0, Math.max(0, topWallY - radSpan), width, radSpan);

    const botHalo = context.createLinearGradient(0, bottomWallY + DRUDE_WALL_HEIGHT, 0, bottomWallY + DRUDE_WALL_HEIGHT + radSpan);
    botHalo.addColorStop(0, `rgba(255, 45, 25, ${radAlpha.toFixed(3)})`);
    botHalo.addColorStop(1, 'rgba(255, 45, 25, 0)');
    context.fillStyle = botHalo;
    context.fillRect(0, bottomWallY + DRUDE_WALL_HEIGHT, width, radSpan);
  }

  // Conductor metallic walls (slide smoothly inward/outward as R changes cross-section S ∝ 1/R)
  const topGrad = context.createLinearGradient(0, topWallY, 0, topWallY + DRUDE_WALL_HEIGHT);
  topGrad.addColorStop(0, '#0f172a');
  topGrad.addColorStop(0.32, '#475569');
  topGrad.addColorStop(0.52, '#94a3b8');
  topGrad.addColorStop(0.74, '#334155');
  topGrad.addColorStop(1, '#0b1220');
  context.fillStyle = topGrad;
  context.fillRect(0, topWallY, width, DRUDE_WALL_HEIGHT);

  const botGrad = context.createLinearGradient(0, bottomWallY, 0, bottomWallY + DRUDE_WALL_HEIGHT);
  botGrad.addColorStop(0, '#0b1220');
  botGrad.addColorStop(0.26, '#334155');
  botGrad.addColorStop(0.48, '#94a3b8');
  botGrad.addColorStop(0.68, '#475569');
  botGrad.addColorStop(1, '#0f172a');
  context.fillStyle = botGrad;
  context.fillRect(0, bottomWallY, width, DRUDE_WALL_HEIGHT);

  // Inner conductor chamber shading
  const innerGrad = context.createLinearGradient(0, innerTop, 0, innerBottom);
  innerGrad.addColorStop(0, 'rgba(3, 6, 12, 0.92)');
  innerGrad.addColorStop(0.16, 'rgba(8, 15, 28, 0.5)');
  innerGrad.addColorStop(0.84, 'rgba(8, 15, 28, 0.5)');
  innerGrad.addColorStop(1, 'rgba(3, 6, 12, 0.92)');
  context.fillStyle = innerGrad;
  context.fillRect(0, innerTop, width, innerH);

  // Subtle ambient thermal warmth inside chamber at high heat
  if (heat > 0.15) {
    const warmAlpha = (heat - 0.15) * 0.16;
    const ambientGrad = context.createLinearGradient(0, innerTop, 0, innerBottom);
    ambientGrad.addColorStop(0, 'rgba(255, 40, 20, 0)');
    ambientGrad.addColorStop(0.5, `rgba(255, 42, 24, ${warmAlpha.toFixed(3)})`);
    ambientGrad.addColorStop(1, 'rgba(255, 40, 20, 0)');
    context.fillStyle = ambientGrad;
    context.fillRect(0, innerTop, width, innerH);
  }

  // Crisp inner wall rim lines
  context.strokeStyle = 'rgba(148, 163, 184, 0.38)';
  context.lineWidth = 2;
  context.beginPath();
  context.moveTo(0, innerTop);
  context.lineTo(width, innerTop);
  context.moveTo(0, innerBottom);
  context.lineTo(width, innerBottom);
  context.stroke();

  // Clip particle rendering strictly inside the current conductor chamber
  context.save();
  context.beginPath();
  context.rect(0, innerTop, width, innerH);
  context.clip();

  // Refresh cached ion sprites only when heat bucket or radius bucket changes
  const heatBucket = Math.round(heat * 48);
  const radiusKey = Math.round(world.ionRadius * 2);
  let sprites = spriteCache.current;
  if (!sprites || sprites.heatBucket !== heatBucket || sprites.radiusKey !== radiusKey) {
    sprites = buildIonSprites(heatBucket, radiusKey);
    spriteCache.current = sprites;
  }

  // Pass 1: Thermal glow halos under visible ions (smooth fade when resizing wire via R)
  context.save();
  context.globalCompositeOperation = 'lighter';
  const gHalf = sprites.glowHalf;
  const gSize = gHalf * 2;
  for (const ion of world.ions) {
    if (ion.opacity <= 0.01) continue;
    context.globalAlpha = ion.opacity;
    const ix = ion.baseX + ion.ux;
    const iy = ion.baseY + ion.uy;
    context.drawImage(sprites.glowCanvas, ix - gHalf, iy - gHalf, gSize, gSize);
  }
  context.restore();

  // Pass 2: Visible positive ion spheres + per-ion collision excitation flash
  const sHalf = sprites.sphereHalf;
  const sSize = sHalf * 2;
  for (const ion of world.ions) {
    if (ion.opacity <= 0.01) continue;
    context.save();
    context.globalAlpha = ion.opacity;
    const ix = ion.baseX + ion.ux;
    const iy = ion.baseY + ion.uy;
    context.drawImage(sprites.sphereCanvas, ix - sHalf, iy - sHalf, sSize, sSize);

    if (ion.flash > 0.03) {
      context.globalCompositeOperation = 'lighter';
      const flashAlpha = ion.flash * 0.55 * ion.opacity;
      const flashR = world.ionRadius * (1.05 + ion.flash * 0.35);
      const fgrad = context.createRadialGradient(ix, iy, world.ionRadius * 0.1, ix, iy, flashR);
      fgrad.addColorStop(0, `rgba(255, 248, 225, ${flashAlpha.toFixed(3)})`);
      fgrad.addColorStop(0.55, `rgba(255, 160, 90, ${(flashAlpha * 0.45).toFixed(3)})`);
      fgrad.addColorStop(1, 'rgba(255, 80, 40, 0)');
      context.fillStyle = fgrad;
      context.beginPath();
      context.arc(ix, iy, flashR, 0, Math.PI * 2);
      context.fill();
    }
    context.restore();
  }

  // Pass 3: Subtle impact sparks at real collision contact points
  if (world.sparks.length > 0) {
    context.save();
    context.globalCompositeOperation = 'lighter';
    for (const spark of world.sparks) {
      const alpha = spark.life * spark.intensity * 0.85;
      const r = 4 + (1 - spark.life) * 8;
      context.fillStyle = rgba(COLORS.drudeSpark, alpha);
      context.beginPath();
      context.arc(spark.x, spark.y, r * 0.45, 0, Math.PI * 2);
      context.fill();

      context.strokeStyle = rgba(COLORS.drudeTracer, alpha * 0.65);
      context.lineWidth = 1.6;
      context.beginPath();
      context.arc(spark.x, spark.y, r, 0, Math.PI * 2);
      context.stroke();
    }
    context.restore();
  }

  // Pass 4: Optional tracer electron zigzag path (shows multi-directional rebounds)
  if (showTracer && world.tracerTrail.length > 1) {
    context.save();
    context.lineCap = 'round';
    context.lineJoin = 'round';
    const count = world.tracerTrail.length;
    for (let i = 1; i < count; i += 1) {
      const prev = world.tracerTrail[i - 1]!;
      const curr = world.tracerTrail[i]!;
      if (curr.breakBefore) continue;
      const freshness = i / count;
      context.strokeStyle = rgba(COLORS.drudeTracer, 0.08 + freshness * 0.84);
      context.lineWidth = 1.6 + freshness * 2.4;
      context.beginPath();
      context.moveTo(prev.x, prev.y);
      context.lineTo(curr.x, curr.y);
      context.stroke();
    }
    context.restore();
  }

  // Pass 5: Active free electrons (clean glowing particles, zero fixed horizontal tails)
  context.save();
  context.globalCompositeOperation = 'lighter';
  const eCoreR = DRUDE_ELECTRON_RADIUS * 0.62;
  const eHaloR = DRUDE_ELECTRON_RADIUS * 1.55;
  const activeCount = world.activeElectronCount;
  for (let i = 0; i < activeCount; i += 1) {
    const e = world.electrons[i]!;
    const isTracer = showTracer && i === 0;
    if (isTracer) {
      context.fillStyle = rgba(COLORS.drudeTracer, 0.52);
      context.beginPath();
      context.arc(e.x, e.y, DRUDE_ELECTRON_RADIUS * 2.2, 0, Math.PI * 2);
      context.fill();

      context.fillStyle = '#ffffff';
      context.beginPath();
      context.arc(e.x, e.y, DRUDE_ELECTRON_RADIUS * 0.9, 0, Math.PI * 2);
      context.fill();
      continue;
    }

    context.fillStyle = rgba(COLORS.drudeElectron, 0.48);
    context.beginPath();
    context.arc(e.x, e.y, eHaloR, 0, Math.PI * 2);
    context.fill();

    context.fillStyle = '#ffffff';
    context.beginPath();
    context.arc(e.x, e.y, eCoreR, 0, Math.PI * 2);
    context.fill();
  }
  context.restore();

  context.restore();

  // Pass 6: Minimalist polarity & direction cues outside top metallic wall when I > 0.
  // Follows GB/T 3100–3102 typography: Chinese labels upright sans, scalar `I` italic serif,
  // particle symbol `e⁻` upright serif.
  if (world.currentA > 0.05) {
    const cueY = Math.max(28, topWallY - 22);
    context.save();
    context.textBaseline = 'middle';

    // Left (−) and Right (+) terminal polarity badges
    context.font = canvasFont(28, 800);
    context.textAlign = 'left';
    context.fillStyle = 'rgba(125, 211, 252, 0.88)';
    context.fillText('− 电源负极', 26, cueY);

    context.textAlign = 'right';
    context.fillStyle = 'rgba(248, 113, 113, 0.88)';
    context.fillText('电源正极 +', width - 26, cueY);

    // Center-left: `← 电流 ` (upright sans) + `I` (italic mathematical serif)
    const drawMixedCenter = (
      centerX: number,
      color: string,
      runs: ReadonlyArray<{ text: string; font: string; dy?: number }>,
    ) => {
      context.fillStyle = color;
      context.textAlign = 'left';
      const widths = runs.map((run) => {
        context.font = run.font;
        return context.measureText(run.text).width;
      });
      const totalW = widths.reduce((sum, w) => sum + w, 0);
      let cursorX = centerX - totalW * 0.5;
      for (let i = 0; i < runs.length; i += 1) {
        const run = runs[i]!;
        context.font = run.font;
        context.fillText(run.text, cursorX, cueY + (run.dy ?? 0));
        cursorX += widths[i]!;
      }
    };

    drawMixedCenter(width * 0.5 - 115, 'rgba(251, 191, 36, 0.90)', [
      { text: '← 电流 ', font: canvasFont(22, 700) },
      { text: 'I', font: canvasMathFont(28, 700, 'italic'), dy: 1 },
    ]);

    drawMixedCenter(width * 0.5 + 125, 'rgba(147, 197, 253, 0.90)', [
      { text: '自由电子 ', font: canvasFont(22, 700) },
      { text: 'e', font: canvasMathFont(26, 700, 'normal') },
      { text: '−', font: canvasMathFont(18, 700, 'normal'), dy: -8 },
      { text: ' →', font: canvasFont(22, 700) },
    ]);
    context.restore();
  }
}

export function JouleDrudeCanvas({
  currentA,
  resistanceOhm,
  speed,
  playing,
  showTracer,
  resetSignal,
  randomSeed,
}: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const paramsRef = useRef({ currentA, resistanceOhm, speed, playing, showTracer });
  const worldRef = useRef<DrudeWorld | null>(null);
  const spriteCacheRef = useRef<CachedIonSprite | null>(null);
  const kickRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    paramsRef.current = { currentA, resistanceOhm, speed, playing, showTracer };
    const world = worldRef.current;
    if (world && !playing) {
      syncDrudeVisualParams(world, { currentA, resistanceOhm });
    }
    kickRef.current?.();
  }, [currentA, resistanceOhm, speed, playing, showTracer]);

  // Reset world cleanly when user clicks 复位
  useEffect(() => {
    const { currentA: c, resistanceOhm: r } = paramsRef.current;
    worldRef.current = createDrudeWorld(randomSeed, { currentA: c, resistanceOhm: r });
    kickRef.current?.();
  }, [resetSignal, randomSeed]);

  // Independent 60fps simulation loop while playing; true zero-rAF on-demand render while paused
  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext('2d');
    if (!canvas || !context) return;

    if (!worldRef.current) {
      const { currentA: c, resistanceOhm: r } = paramsRef.current;
      worldRef.current = createDrudeWorld(randomSeed, { currentA: c, resistanceOhm: r });
    }

    let disposed = false;
    let rafId = 0;
    let lastNow: number | null = null;
    let lastWidth = 0;
    let lastHeight = 0;
    let lastDpr = 0;

    let pageHidden = typeof document !== 'undefined' && document.hidden;

    const syncBackingSize = () => {
      const rect = canvas.getBoundingClientRect();
      const width = Math.max(1, Math.round(rect.width));
      const height = Math.max(1, Math.round(rect.height));
      const dpr = computeCappedPixelRatio(height, window.devicePixelRatio || 1, 'balanced');
      const backingWidth = Math.round(width * dpr);
      const backingHeight = Math.round(height * dpr);
      if (backingWidth !== lastWidth || backingHeight !== lastHeight || dpr !== lastDpr) {
        canvas.width = backingWidth;
        canvas.height = backingHeight;
        lastWidth = backingWidth;
        lastHeight = backingHeight;
        lastDpr = dpr;
      }
      const scaleX = backingWidth / DRUDE_LOGICAL_WIDTH;
      const scaleY = backingHeight / DRUDE_LOGICAL_HEIGHT;
      context.setTransform(scaleX, 0, 0, scaleY, 0, 0);
    };

    const renderNow = () => {
      const world = worldRef.current;
      if (disposed || !world) return;
      syncBackingSize();
      drawWorld(context, world, paramsRef.current.showTracer, spriteCacheRef);
    };

    const tick = (now: number) => {
      rafId = 0;
      if (disposed || pageHidden) {
        lastNow = null;
        return;
      }
      const world = worldRef.current;
      const { currentA: c, resistanceOhm: r, speed: spd, playing: isPlaying, showTracer: tracer } = paramsRef.current;

      if (world) {
        if (isPlaying && lastNow !== null && now > lastNow) {
          const dtReal = Math.min((now - lastNow) / 1000, 0.05);
          stepDrudeWorld(world, dtReal * spd, { currentA: c, resistanceOhm: r });
        }
        syncBackingSize();
        drawWorld(context, world, tracer, spriteCacheRef);
      }

      if (isPlaying && !pageHidden) {
        lastNow = now;
        rafId = requestAnimationFrame(tick);
      } else {
        lastNow = null;
      }
    };

    const kick = () => {
      if (disposed) return;
      if (paramsRef.current.playing && !pageHidden) {
        if (rafId === 0) {
          lastNow = null;
          rafId = requestAnimationFrame(tick);
        }
      } else {
        if (rafId !== 0) {
          cancelAnimationFrame(rafId);
          rafId = 0;
        }
        lastNow = null;
        if (!pageHidden) renderNow();
      }
    };

    kickRef.current = kick;

    const unbindVisibility = bindPageVisibilityPause(
      () => {
        pageHidden = true;
        if (rafId !== 0) {
          cancelAnimationFrame(rafId);
          rafId = 0;
        }
        lastNow = null;
      },
      () => {
        pageHidden = false;
        kick();
      },
    );

    const observer = new ResizeObserver(() => {
      if (!pageHidden) renderNow();
    });
    observer.observe(canvas);

    kick();
    return () => {
      disposed = true;
      unbindVisibility();
      kickRef.current = null;
      if (rafId !== 0) cancelAnimationFrame(rafId);
      observer.disconnect();
    };
  }, [randomSeed]);

  return (
    <canvas
      ref={canvasRef}
      className="joule-canvas"
      aria-label="焦耳热微观德鲁德散射实时模拟画面"
      data-testid="joule-drude-canvas"
    />
  );
}
