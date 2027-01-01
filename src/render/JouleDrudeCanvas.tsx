import { useEffect, useRef } from 'react';
import jouleWallStampUrl from '../../assets/nameplates/joule-wall-stamp.png';
import { scaleFrameDelta } from '../domain/dynamics';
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
import { ensureFontsReady } from '../design/fonts';
import { COLORS, canvasFont, canvasMathFont, drudeIonPalette, rgba } from '../design/tokens';
import { drawCornerAttributionImprint } from './primitives2d';
import { createSafeFrameLoop } from './frameScheduler';
import { bindPageVisibilityPause, computeCappedPixelRatio } from './qualityGovernor';

let cachedJouleStampImg: HTMLImageElement | null = null;
function getJouleWallStampImage(onReady?: () => void): HTMLImageElement | null {
  if (typeof Image === 'undefined') return null;
  if (!cachedJouleStampImg) {
    const img = new Image();
    img.src = jouleWallStampUrl;
    cachedJouleStampImg = img;
  }
  if (!cachedJouleStampImg.complete && onReady) {
    cachedJouleStampImg.addEventListener('load', onReady, { once: true });
  }
  return cachedJouleStampImg;
}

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

type CachedStaticAssets = {
  backdrop: HTMLCanvasElement;
  electronCanvas: HTMLCanvasElement;
  electronHalf: number;
  tracerCanvas: HTMLCanvasElement;
  tracerHalf: number;
};

const SPRITE_OVERSAMPLE = 2;

/**
 * Pre-render static laboratory dark-field microscope backdrop & HDR electron
 * sprites once per mount so per-frame animation incurs zero gradient allocation.
 */
function buildStaticAssets(): CachedStaticAssets {
  // 1. Dark-field optical microscope backdrop with subtle vignette & faint measurement grid
  const backdrop = document.createElement('canvas');
  backdrop.width = DRUDE_LOGICAL_WIDTH;
  backdrop.height = DRUDE_LOGICAL_HEIGHT;
  const bctx = backdrop.getContext('2d');
  if (bctx) {
    const bgGrad = bctx.createRadialGradient(
      DRUDE_LOGICAL_WIDTH * 0.5,
      DRUDE_LOGICAL_HEIGHT * 0.5,
      80,
      DRUDE_LOGICAL_WIDTH * 0.5,
      DRUDE_LOGICAL_HEIGHT * 0.5,
      DRUDE_LOGICAL_WIDTH * 0.68,
    );
    bgGrad.addColorStop(0, '#0a1628');
    bgGrad.addColorStop(0.58, COLORS.drudeBg);
    bgGrad.addColorStop(1, '#02050b');
    bctx.fillStyle = bgGrad;
    bctx.fillRect(0, 0, DRUDE_LOGICAL_WIDTH, DRUDE_LOGICAL_HEIGHT);

    // Subtle precision optical-bench grid outside & behind chamber
    bctx.strokeStyle = 'rgba(148, 163, 184, 0.035)';
    bctx.lineWidth = 1;
    bctx.beginPath();
    for (let x = 80; x < DRUDE_LOGICAL_WIDTH; x += 80) {
      bctx.moveTo(x + 0.5, 0);
      bctx.lineTo(x + 0.5, DRUDE_LOGICAL_HEIGHT);
    }
    for (let y = 80; y < DRUDE_LOGICAL_HEIGHT; y += 80) {
      bctx.moveTo(0, y + 0.5);
      bctx.lineTo(DRUDE_LOGICAL_WIDTH, y + 0.5);
    }
    bctx.stroke();

    // Fine deterministic optical-bench micro-grain & subtle brushed horizontal sheen (zero per-frame cost)
    let seed = 0x51a7c3d1;
    const nextRand = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    bctx.fillStyle = 'rgba(186, 214, 245, 0.022)';
    for (let i = 0; i < 360; i += 1) {
      const rx = nextRand() * DRUDE_LOGICAL_WIDTH;
      const ry = nextRand() * DRUDE_LOGICAL_HEIGHT;
      const rw = 14 + nextRand() * 64;
      bctx.fillRect(rx, ry, rw, 1);
    }
  }

  // 2. HDR free-electron sprite (soft cyan bloom + crisp white core)
  const makeParticleSprite = (radius: number, haloColor: string, coreRatio: number) => {
    const half = Math.ceil(radius + 3);
    const canvas = document.createElement('canvas');
    canvas.width = half * 2 * SPRITE_OVERSAMPLE;
    canvas.height = half * 2 * SPRITE_OVERSAMPLE;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.scale(SPRITE_OVERSAMPLE, SPRITE_OVERSAMPLE);
      const grad = ctx.createRadialGradient(half, half, radius * 0.05, half, half, radius);
      grad.addColorStop(0, 'rgba(255, 255, 255, 1)');
      grad.addColorStop(coreRatio, 'rgba(255, 255, 255, 0.92)');
      grad.addColorStop(coreRatio + 0.22, rgba(haloColor, 0.65));
      grad.addColorStop(0.72, rgba(haloColor, 0.22));
      grad.addColorStop(1, rgba(haloColor, 0));
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(half, half, radius, 0, Math.PI * 2);
      ctx.fill();
    }
    return { canvas, half };
  };

  const electron = makeParticleSprite(DRUDE_ELECTRON_RADIUS * 2.1, COLORS.drudeElectron, 0.26);
  const tracer = makeParticleSprite(DRUDE_ELECTRON_RADIUS * 2.85, COLORS.drudeTracer, 0.30);

  return {
    backdrop,
    electronCanvas: electron.canvas,
    electronHalf: electron.half,
    tracerCanvas: tracer.canvas,
    tracerHalf: tracer.half,
  };
}

function buildIonSprites(heatBucket: number, radiusKey: number): CachedIonSprite {
  const heat = heatBucket / 48;
  const radius = radiusKey * 0.5;
  const palette = drudeIonPalette(heat);

  // 1. Pre-rendered 3D shaded ion sphere (key specular + core + lower-right rim bounce + faint '+' etching)
  const sphereHalf = Math.ceil(radius + 5);
  const sphereCanvas = document.createElement('canvas');
  sphereCanvas.width = sphereHalf * 2 * SPRITE_OVERSAMPLE;
  sphereCanvas.height = sphereHalf * 2 * SPRITE_OVERSAMPLE;
  const sctx = sphereCanvas.getContext('2d');
  if (sctx) {
    sctx.scale(SPRITE_OVERSAMPLE, SPRITE_OVERSAMPLE);
    const cx = sphereHalf;
    const cy = sphereHalf;

    // Primary 3D body gradient
    const grad = sctx.createRadialGradient(
      cx - radius * 0.34,
      cy - radius * 0.36,
      radius * 0.05,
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

    sctx.save();
    sctx.beginPath();
    sctx.arc(cx, cy, radius, 0, Math.PI * 2);
    sctx.fillStyle = grad;
    sctx.fill();
    sctx.clip();

    // Lower-right ambient bounce light (gives glass/ceramic 3D sphericity)
    const rimGrad = sctx.createRadialGradient(
      cx + radius * 0.46,
      cy + radius * 0.48,
      radius * 0.04,
      cx + radius * 0.42,
      cy + radius * 0.44,
      radius * 0.72,
    );
    rimGrad.addColorStop(0, `rgba(${palette.highlight.r}, ${palette.highlight.g}, ${palette.highlight.b}, ${(0.28 + heat * 0.22).toFixed(3)})`);
    rimGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    sctx.fillStyle = rimGrad;
    sctx.fillRect(cx - radius, cy - radius, radius * 2, radius * 2);

    // Crisp upper-left studio specular highlight bead
    const specGrad = sctx.createRadialGradient(
      cx - radius * 0.36,
      cy - radius * 0.38,
      0.5,
      cx - radius * 0.36,
      cy - radius * 0.38,
      radius * 0.34,
    );
    specGrad.addColorStop(0, 'rgba(255, 255, 255, 0.72)');
    specGrad.addColorStop(0.45, 'rgba(255, 255, 255, 0.18)');
    specGrad.addColorStop(1, 'rgba(255, 255, 255, 0)');
    sctx.fillStyle = specGrad;
    sctx.beginPath();
    sctx.arc(cx - radius * 0.36, cy - radius * 0.38, radius * 0.34, 0, Math.PI * 2);
    sctx.fill();

    // Classroom-legible '+' positive-ion glyph centered on sphere
    const arm = Math.max(4.5, radius * 0.31);
    sctx.strokeStyle = `rgba(255, 255, 255, ${(0.56 + heat * 0.24).toFixed(3)})`;
    sctx.lineWidth = Math.max(2.2, radius * 0.11);
    sctx.lineCap = 'round';
    sctx.beginPath();
    sctx.moveTo(cx - arm, cy);
    sctx.lineTo(cx + arm, cy);
    sctx.moveTo(cx, cy - arm);
    sctx.lineTo(cx, cy + arm);
    sctx.stroke();

    sctx.restore();

    // Fine Fresnel outer edge contour
    sctx.strokeStyle = `rgba(${palette.highlight.r}, ${palette.highlight.g}, ${palette.highlight.b}, ${0.30 + heat * 0.26})`;
    sctx.lineWidth = 1.5;
    sctx.beginPath();
    sctx.arc(cx, cy, radius - 0.5, 0, Math.PI * 2);
    sctx.stroke();
  }

  // 2. Pre-rendered additive thermal bloom halo (smooth exponential falloff)
  const glowRadius = radius * (1.42 + heat * 1.75);
  const glowHalf = Math.ceil(glowRadius + 4);
  const glowCanvas = document.createElement('canvas');
  glowCanvas.width = glowHalf * 2 * SPRITE_OVERSAMPLE;
  glowCanvas.height = glowHalf * 2 * SPRITE_OVERSAMPLE;
  const gctx = glowCanvas.getContext('2d');
  if (gctx) {
    gctx.scale(SPRITE_OVERSAMPLE, SPRITE_OVERSAMPLE);
    const cx = glowHalf;
    const cy = glowHalf;
    const glowAlpha = 0.16 + heat * 0.58;
    const ggrad = gctx.createRadialGradient(cx, cy, radius * 0.3, cx, cy, glowRadius);
    ggrad.addColorStop(0, `rgba(${palette.glow.r}, ${palette.glow.g}, ${palette.glow.b}, ${glowAlpha})`);
    ggrad.addColorStop(0.45, `rgba(${palette.glow.r}, ${palette.glow.g}, ${palette.glow.b}, ${glowAlpha * 0.42})`);
    ggrad.addColorStop(0.78, `rgba(${palette.glow.r}, ${palette.glow.g}, ${palette.glow.b}, ${glowAlpha * 0.10})`);
    ggrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    gctx.fillStyle = ggrad;
    gctx.beginPath();
    gctx.arc(cx, cy, glowRadius, 0, Math.PI * 2);
    gctx.fill();
  }

  return { heatBucket, radiusKey, sphereCanvas, glowCanvas, sphereHalf, glowHalf };
}

function rgbTupleRgba(rgb: { readonly r: number; readonly g: number; readonly b: number }, alpha: number): string {
  return `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${alpha.toFixed(3)})`;
}

function drawCapsuleBadge(
  ctx: CanvasRenderingContext2D,
  centerX: number,
  centerY: number,
  width: number,
  height: number,
  borderColor: string,
) {
  const x = centerX - width * 0.5;
  const y = centerY - height * 0.5;
  ctx.fillStyle = 'rgba(7, 16, 30, 0.78)';
  ctx.strokeStyle = borderColor;
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.roundRect(x, y, width, height, height * 0.5);
  ctx.fill();
  ctx.stroke();
}

function drawWorld(
  context: CanvasRenderingContext2D,
  world: DrudeWorld,
  showTracer: boolean,
  spriteCache: { current: CachedIonSprite | null },
  staticAssets: CachedStaticAssets,
) {
  const width = DRUDE_LOGICAL_WIDTH;
  const height = DRUDE_LOGICAL_HEIGHT;
  const heat = world.heatLevel;

  // Background: cached dark-field microscope backdrop
  context.drawImage(staticAssets.backdrop, 0, 0, width, height);

  const innerTop = world.innerTop;
  const innerBottom = world.innerBottom;
  const innerH = innerBottom - innerTop;
  const topWallY = innerTop - DRUDE_WALL_HEIGHT;
  const bottomWallY = innerBottom;

  // Subtle external thermal radiation halo outside hot wire walls
  if (heat > 0.20) {
    const radAlpha = (heat - 0.20) * 0.25;
    const radSpan = 95 + heat * 135;
    const topHalo = context.createLinearGradient(0, topWallY - radSpan, 0, topWallY);
    topHalo.addColorStop(0, 'rgba(255, 55, 25, 0)');
    topHalo.addColorStop(1, `rgba(255, 55, 25, ${radAlpha.toFixed(3)})`);
    context.fillStyle = topHalo;
    context.fillRect(0, Math.max(0, topWallY - radSpan), width, radSpan);

    const botHalo = context.createLinearGradient(0, bottomWallY + DRUDE_WALL_HEIGHT, 0, bottomWallY + DRUDE_WALL_HEIGHT + radSpan);
    botHalo.addColorStop(0, `rgba(255, 55, 25, ${radAlpha.toFixed(3)})`);
    botHalo.addColorStop(1, 'rgba(255, 55, 25, 0)');
    context.fillStyle = botHalo;
    context.fillRect(0, bottomWallY + DRUDE_WALL_HEIGHT, width, radSpan);
  }

  // Precision machined metallic cylindrical walls (slide inward/outward as S ∝ 1/R).
  // The lower conductor wall is rendered directly from the full-span pre-baked brushed
  // steel texture (`assets/nameplates/joule-wall-stamp.png`, 1920x56 RGB + centered
  // laser-etched maker engraving) with no separate gradient
  // backdrop beneath it, so removing the inlined Base64 PNG breaks the wall itself (ADR-054).
  const drawMetallicWall = (wallY: number, isTop: boolean) => {
    if (isTop) {
      const grad = context.createLinearGradient(0, wallY, 0, wallY + DRUDE_WALL_HEIGHT);
      grad.addColorStop(0, '#0c1424');
      grad.addColorStop(0.18, '#334155');
      grad.addColorStop(0.42, '#94a3b8');
      grad.addColorStop(0.50, '#e2e8f0');
      grad.addColorStop(0.62, '#64748b');
      grad.addColorStop(0.86, '#1e293b');
      grad.addColorStop(1, '#09111f');
      context.fillStyle = grad;
      context.fillRect(0, wallY, width, DRUDE_WALL_HEIGHT);

      // Subtle horizontal brushed-metal micro-grain
      context.fillStyle = 'rgba(255, 255, 255, 0.06)';
      context.fillRect(0, wallY + DRUDE_WALL_HEIGHT * 0.34, width, 1.5);
      context.fillRect(0, wallY + DRUDE_WALL_HEIGHT * 0.64, width, 1.0);
    } else {
      const wallImg = getJouleWallStampImage();
      if (wallImg && wallImg.complete && wallImg.naturalWidth > 0) {
        context.drawImage(wallImg, 0, wallY, width, DRUDE_WALL_HEIGHT);
      }
    }

    // Monotonic thermal inner-edge warm reflection along chamber boundary (strictly tied to absolute power P)
    if (heat > 0.08) {
      const innerEdgeAlpha = Math.min(0.62, (heat - 0.08) * 0.56);
      const auraH = 18;
      const edgeY = isTop ? wallY + DRUDE_WALL_HEIGHT - auraH : wallY;
      const wallPalette = drudeIonPalette(heat);
      const edgeGrad = context.createLinearGradient(0, edgeY, 0, edgeY + auraH);
      if (isTop) {
        edgeGrad.addColorStop(0, rgbTupleRgba(wallPalette.glow, 0));
        edgeGrad.addColorStop(1, rgbTupleRgba(wallPalette.glow, innerEdgeAlpha));
      } else {
        edgeGrad.addColorStop(0, rgbTupleRgba(wallPalette.glow, innerEdgeAlpha));
        edgeGrad.addColorStop(1, rgbTupleRgba(wallPalette.glow, 0));
      }
      context.fillStyle = edgeGrad;
      context.fillRect(0, edgeY, width, auraH);
    }
  };

  drawMetallicWall(topWallY, true);
  drawMetallicWall(bottomWallY, false);

  // Inner cylindrical chamber shading (depth concavity + subtle glass-cutaway sheen)
  const innerGrad = context.createLinearGradient(0, innerTop, 0, innerBottom);
  innerGrad.addColorStop(0, 'rgba(2, 5, 11, 0.94)');
  innerGrad.addColorStop(0.14, 'rgba(7, 15, 30, 0.52)');
  innerGrad.addColorStop(0.50, 'rgba(11, 22, 42, 0.36)');
  innerGrad.addColorStop(0.86, 'rgba(7, 15, 30, 0.52)');
  innerGrad.addColorStop(1, 'rgba(2, 5, 11, 0.94)');
  context.fillStyle = innerGrad;
  context.fillRect(0, innerTop, width, innerH);

  // Subtle horizontal cylindrical glass-cutaway highlight ribbon
  const sheenY = innerTop + innerH * 0.10;
  const sheenH = Math.max(14, innerH * 0.12);
  const sheenGrad = context.createLinearGradient(0, sheenY, 0, sheenY + sheenH);
  sheenGrad.addColorStop(0, 'rgba(226, 232, 240, 0)');
  sheenGrad.addColorStop(0.45, 'rgba(226, 232, 240, 0.055)');
  sheenGrad.addColorStop(1, 'rgba(226, 232, 240, 0)');
  context.fillStyle = sheenGrad;
  context.fillRect(0, sheenY, width, sheenH);

  // Subtle electrode potential ambient edge glows when I > 0 (left negative cool cyan -> right positive warm red)
  if (world.currentA > 0.05) {
    const fieldStrength = Math.min(1, world.currentA / 4.5);
    const leftGlow = context.createLinearGradient(0, 0, 170, 0);
    leftGlow.addColorStop(0, `rgba(56, 189, 248, ${(0.12 * fieldStrength).toFixed(3)})`);
    leftGlow.addColorStop(1, 'rgba(56, 189, 248, 0)');
    context.fillStyle = leftGlow;
    context.fillRect(0, innerTop, 170, innerH);

    const rightGlow = context.createLinearGradient(width - 170, 0, width, 0);
    rightGlow.addColorStop(0, 'rgba(248, 113, 113, 0)');
    rightGlow.addColorStop(1, `rgba(248, 113, 113, ${(0.12 * fieldStrength).toFixed(3)})`);
    context.fillStyle = rightGlow;
    context.fillRect(width - 170, innerTop, 170, innerH);
  }

  // Subtle ambient thermal warmth inside chamber at high heat
  if (heat > 0.12) {
    const warmAlpha = (heat - 0.12) * 0.19;
    const ambientGrad = context.createLinearGradient(0, innerTop, 0, innerBottom);
    ambientGrad.addColorStop(0, 'rgba(255, 45, 20, 0)');
    ambientGrad.addColorStop(0.5, `rgba(255, 52, 24, ${warmAlpha.toFixed(3)})`);
    ambientGrad.addColorStop(1, 'rgba(255, 45, 20, 0)');
    context.fillStyle = ambientGrad;
    context.fillRect(0, innerTop, width, innerH);
  }

  // Crisp chamfered inner wall rim lines
  context.strokeStyle = 'rgba(203, 213, 225, 0.44)';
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
      const flashAlpha = ion.flash * 0.62 * ion.opacity;
      const flashR = world.ionRadius * (1.08 + ion.flash * 0.42);
      const fgrad = context.createRadialGradient(ix, iy, world.ionRadius * 0.08, ix, iy, flashR);
      fgrad.addColorStop(0, `rgba(255, 252, 235, ${flashAlpha.toFixed(3)})`);
      fgrad.addColorStop(0.52, `rgba(255, 168, 92, ${(flashAlpha * 0.50).toFixed(3)})`);
      fgrad.addColorStop(1, 'rgba(255, 80, 40, 0)');
      context.fillStyle = fgrad;
      context.beginPath();
      context.arc(ix, iy, flashR, 0, Math.PI * 2);
      context.fill();
    }
    context.restore();
  }

  // Pass 3: Crisp impact sparks & energy rings at real collision contact points
  if (world.sparks.length > 0) {
    context.save();
    context.globalCompositeOperation = 'lighter';
    for (const spark of world.sparks) {
      const alpha = spark.life * spark.intensity * 0.92;
      const r = 4.5 + (1 - spark.life) * 11;
      context.fillStyle = rgba(COLORS.drudeSpark, alpha);
      context.beginPath();
      context.arc(spark.x, spark.y, r * 0.42, 0, Math.PI * 2);
      context.fill();

      context.strokeStyle = rgba(COLORS.drudeTracer, alpha * 0.72);
      context.lineWidth = 1.8;
      context.beginPath();
      context.arc(spark.x, spark.y, r, 0, Math.PI * 2);
      context.stroke();
    }
    context.restore();
  }

  // Pass 4: Optional dual-layer glowing tracer zigzag path (shows multi-directional rebounds clearly from back row)
  if (showTracer && world.tracerTrail.length > 1) {
    context.save();
    context.lineCap = 'round';
    context.lineJoin = 'round';
    const count = world.tracerTrail.length;

    // Soft additive bloom under-stroke
    context.save();
    context.globalCompositeOperation = 'lighter';
    for (let i = 1; i < count; i += 1) {
      const prev = world.tracerTrail[i - 1]!;
      const curr = world.tracerTrail[i]!;
      if (curr.breakBefore) continue;
      const freshness = i / count;
      context.strokeStyle = rgba(COLORS.drudeTracer, 0.04 + freshness * 0.24);
      context.lineWidth = 4.5 + freshness * 4.5;
      context.beginPath();
      context.moveTo(prev.x, prev.y);
      context.lineTo(curr.x, curr.y);
      context.stroke();
    }
    context.restore();

    // Sharp core trajectory
    for (let i = 1; i < count; i += 1) {
      const prev = world.tracerTrail[i - 1]!;
      const curr = world.tracerTrail[i]!;
      if (curr.breakBefore) continue;
      const freshness = i / count;
      context.strokeStyle = rgba(COLORS.drudeTracer, 0.14 + freshness * 0.84);
      context.lineWidth = 1.6 + freshness * 2.4;
      context.beginPath();
      context.moveTo(prev.x, prev.y);
      context.lineTo(curr.x, curr.y);
      context.stroke();
    }
    context.restore();
  }

  // Pass 5: Active free electrons (HDR pre-baked sprites + true instantaneous velocity micro-streak)
  context.save();
  context.globalCompositeOperation = 'lighter';
  const eHalf = staticAssets.electronHalf;
  const eSize = eHalf * 2;
  const tHalf = staticAssets.tracerHalf;
  const tSize = tHalf * 2;
  const activeCount = world.activeElectronCount;

  context.lineCap = 'round';
  for (let i = 0; i < activeCount; i += 1) {
    const e = world.electrons[i]!;
    const isTracer = showTracer && i === 0;
    const speedMag = Math.hypot(e.vx, e.vy);
    // True instantaneous-velocity micro-streak (never fixed horizontal, strictly aligned with (vx, vy))
    if (speedMag > 90) {
      const streakLen = Math.min(13, speedMag * 0.018);
      const inv = 1 / speedMag;
      context.strokeStyle = isTracer
        ? rgba(COLORS.drudeTracer, 0.42)
        : rgba(COLORS.drudeElectron, 0.32);
      context.lineWidth = isTracer ? 3.2 : 2.1;
      context.beginPath();
      context.moveTo(e.x, e.y);
      context.lineTo(e.x - e.vx * inv * streakLen, e.y - e.vy * inv * streakLen);
      context.stroke();
    }

    if (isTracer) {
      context.drawImage(staticAssets.tracerCanvas, e.x - tHalf, e.y - tHalf, tSize, tSize);
    } else {
      context.drawImage(staticAssets.electronCanvas, e.x - eHalf, e.y - eHalf, eSize, eSize);
    }
  }
  context.restore();

  context.restore();

  // Pass 6: Refined frosted-capsule polarity & direction cues outside top metallic wall when I > 0.
  // Follows GB/T 3100–3102 typography: Chinese upright sans, scalar `I` italic serif, `e⁻` upright serif.
  if (world.currentA > 0.05) {
    const cueY = Math.max(30, topWallY - 26);
    context.save();
    context.textBaseline = 'middle';

    // Left (−) and Right (+) electrode pills
    drawCapsuleBadge(context, 108, cueY, 178, 38, 'rgba(56, 189, 248, 0.42)');
    context.font = canvasFont(24, 800);
    context.textAlign = 'center';
    context.fillStyle = 'rgba(125, 211, 252, 0.95)';
    context.fillText('− 电源负极', 108, cueY);

    drawCapsuleBadge(context, width - 108, cueY, 178, 38, 'rgba(248, 113, 113, 0.42)');
    context.fillStyle = 'rgba(248, 113, 113, 0.95)';
    context.fillText('电源正极 +', width - 108, cueY);

    // Center-left & center-right direction capsules
    const drawMixedCenter = (
      centerX: number,
      pillWidth: number,
      borderColor: string,
      color: string,
      runs: ReadonlyArray<{ text: string; font: string; dy?: number }>,
    ) => {
      drawCapsuleBadge(context, centerX, cueY, pillWidth, 38, borderColor);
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

    drawMixedCenter(width * 0.5 - 122, 168, 'rgba(250, 204, 21, 0.48)', 'rgba(253, 224, 71, 0.98)', [
      { text: '← 电流 ', font: canvasFont(23, 700) },
      { text: 'I', font: canvasMathFont(28, 700, 'italic'), dy: 1 },
    ]);

    drawMixedCenter(width * 0.5 + 126, 220, 'rgba(56, 189, 248, 0.48)', 'rgba(147, 197, 253, 0.98)', [
      { text: '自由电子 ', font: canvasFont(23, 700) },
      { text: 'e', font: canvasMathFont(27, 700, 'normal') },
      { text: '−', font: canvasMathFont(20, 700, 'normal'), dy: -9 },
      { text: ' →', font: canvasFont(23, 700) },
    ]);
    context.restore();
  }

  // Pass 7: Monotonic absolute Joule power heat-meter bar in upper-right corridor (PhET linked representation)
  // Positioned cleanly between the central direction pills and the right (+) electrode across R = 1..10 Ω.
  {
    const cueY = Math.max(30, topWallY - 26);
    const meterW = 440;
    const meterH = 40;
    const meterCx = width * 0.758;
    const meterX = meterCx - meterW * 0.5;
    const powerW = world.powerW;
    // Strictly monotonic mapping against absolute scale (never normalized to current frame!)
    const fillFrac = Math.max(0, Math.min(1, world.heatLevel));
    const meterPal = drudeIonPalette(fillFrac);

    context.save();
    drawCapsuleBadge(context, meterCx, cueY, meterW, meterH, rgbTupleRgba(meterPal.glow, 0.56));

    context.textBaseline = 'middle';
    context.textAlign = 'left';
    context.font = canvasFont(22, 700);
    context.fillStyle = '#e2e8f0';
    context.fillText('电热功率', meterX + 16, cueY);

    // Track bar
    const barX = meterX + 118;
    const barW = 192;
    const barH = 14;
    const barY = cueY - barH * 0.5;
    context.fillStyle = 'rgba(30, 41, 59, 0.95)';
    context.strokeStyle = 'rgba(148, 163, 184, 0.36)';
    context.lineWidth = 1.2;
    context.beginPath();
    context.roundRect(barX, barY, barW, barH, barH * 0.5);
    context.fill();
    context.stroke();

    if (fillFrac > 0.004) {
      const fillW = Math.max(barH, barW * fillFrac);
      const fillGrad = context.createLinearGradient(barX, 0, barX + barW, 0);
      fillGrad.addColorStop(0, '#38bdf8');
      fillGrad.addColorStop(0.38, '#a855f7');
      fillGrad.addColorStop(0.74, '#f97316');
      fillGrad.addColorStop(1, '#ef4444');
      context.fillStyle = fillGrad;
      context.beginPath();
      context.roundRect(barX, barY, fillW, barH, barH * 0.5);
      context.fill();
    }

    context.textAlign = 'right';
    context.font = canvasFont(23, 800);
    context.fillStyle = powerW > 0.05 ? rgbTupleRgba(meterPal.highlight, 1) : '#cbd5e1';
    context.fillText(`${powerW.toFixed(1)} W`, meterX + meterW - 16, cueY);
    context.restore();
  }

  drawCornerAttributionImprint(context, width, height);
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
  const staticAssetsRef = useRef<CachedStaticAssets | null>(null);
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

    if (!staticAssetsRef.current) {
      staticAssetsRef.current = buildStaticAssets();
    }
    const staticAssets = staticAssetsRef.current;

    if (!worldRef.current) {
      const { currentA: c, resistanceOhm: r } = paramsRef.current;
      worldRef.current = createDrudeWorld(randomSeed, { currentA: c, resistanceOhm: r });
    }

    let disposed = false;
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
      drawWorld(context, world, paramsRef.current.showTracer, spriteCacheRef, staticAssets);
    };
    getJouleWallStampImage(() => {
      if (!disposed) renderNow();
    });
    void ensureFontsReady().then(() => {
      if (!disposed && !paramsRef.current.playing) renderNow();
    });

    const frameLoop = createSafeFrameLoop((now) => {
      if (disposed || pageHidden) {
        lastNow = null;
        return false;
      }
      const world = worldRef.current;
      const { currentA: c, resistanceOhm: r, speed: spd, playing: isPlaying, showTracer: tracer } = paramsRef.current;

      if (world) {
        if (isPlaying && lastNow !== null && now > lastNow) {
          const scaledDt = scaleFrameDelta((now - lastNow) / 1000, spd, 0.05);
          stepDrudeWorld(world, scaledDt, { currentA: c, resistanceOhm: r });
        }
        syncBackingSize();
        drawWorld(context, world, tracer, spriteCacheRef, staticAssets);
      }

      if (isPlaying && !pageHidden) {
        lastNow = now;
        return true;
      }
      lastNow = null;
      return false;
    });

    const kick = () => {
      if (disposed) return;
      if (paramsRef.current.playing && !pageHidden) {
        if (!frameLoop.isScheduled()) {
          lastNow = null;
          frameLoop.requestFrame();
        }
      } else {
        lastNow = null;
        if (!pageHidden) renderNow();
      }
    };

    kickRef.current = kick;

    const unbindVisibility = bindPageVisibilityPause(
      () => {
        pageHidden = true;
        lastNow = null;
      },
      () => {
        pageHidden = false;
        kick();
      },
    );

    const onViewportResize = () => {
      if (!pageHidden) renderNow();
    };
    const observer = new ResizeObserver(onViewportResize);
    observer.observe(canvas);
    window.addEventListener('resize', onViewportResize);

    kick();
    return () => {
      disposed = true;
      unbindVisibility();
      kickRef.current = null;
      frameLoop.dispose();
      observer.disconnect();
      window.removeEventListener('resize', onViewportResize);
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
