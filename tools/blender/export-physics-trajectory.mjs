#!/usr/bin/env node
/**
 * Deterministic physics-to-Blender cinema trajectory exporter (ADR-050).
 *
 * Imports `src/domain/rheostat.ts` directly (Node 24 native TS stripping) so
 * offline Blender EEVEE/Cycles cinema shots obey the exact same physics truth
 * and contact-turn snapping as the interactive Three.js classroom lesson.
 *
 * Output defaults to `_external/cinema/rheostat-trajectory.json` (gitignored).
 */
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { calculateRheostat } from '../../src/domain/rheostat.ts';

const ROOT = resolve(fileURLToPath(new URL('../..', import.meta.url)));
const SPEC_PATH = resolve(ROOT, 'assets/models/candidates/rheostat-v3/rheostat-v3.source.json');
const DEFAULT_OUT = resolve(ROOT, '_external/cinema/rheostat-trajectory.json');

const args = process.argv.slice(2);
const outArgIdx = args.indexOf('--out');
const outPath = outArgIdx >= 0 && args[outArgIdx + 1]
  ? resolve(ROOT, args[outArgIdx + 1])
  : DEFAULT_OUT;

const specBytes = readFileSync(SPEC_PATH);
const spec = JSON.parse(specBytes.toString('utf8'));
const specSha256 = createHash('sha256').update(specBytes).digest('hex');

const FPS = 24;
const DURATION_SECONDS = 8.0;
const FRAME_COUNT = Math.round(FPS * DURATION_SECONDS) + 1; // closed-interval-end-hold
const R_MAX_OHM = 20;
const CONNECTION = 'A+D';

function smoothstep(t) {
  const c = Math.max(0, Math.min(1, t));
  return c * c * (3 - 2 * c);
}

/** Smooth cinematic slider choreography: hold -> sweep right -> hold -> sweep left. */
function sliderProgram(normT) {
  if (normT < 0.12) return 0.18;
  if (normT < 0.50) return 0.18 + 0.68 * smoothstep((normT - 0.12) / 0.38);
  if (normT < 0.62) return 0.86;
  if (normT < 0.92) return 0.86 - 0.56 * smoothstep((normT - 0.62) / 0.30);
  return 0.30;
}

/** Snap slider to front midline wire turn (matches RheostatV3 helixMath). */
function snapFrontContactU(p, turns) {
  const clamped = Math.max(0, Math.min(1, p));
  const rawTurn = clamped * turns;
  const k = Math.max(0, Math.min(turns - 1, Math.round(rawTurn - 0.25)));
  return Math.max(0, Math.min(1, (k + 0.25) / turns));
}

const frames = [];
for (let i = 0; i < FRAME_COUNT; i += 1) {
  const progress = i / (FRAME_COUNT - 1);
  const timeSeconds = Number((progress * DURATION_SECONDS).toFixed(6));
  const sliderP = Number(sliderProgram(progress).toFixed(6));
  const state = calculateRheostat(CONNECTION, sliderP, R_MAX_OHM);

  const contactU = snapFrontContactU(sliderP, spec.turns);
  const sliderX = Number(((contactU - 0.5) * spec.length).toFixed(6));
  if (!Number.isFinite(sliderX) || !Number.isFinite(state.effectiveResistanceOhm)) {
    throw new Error(`Non-finite physics sample at frame ${i}`);
  }

  frames.push({
    frame: i + 1,
    timeSeconds,
    sliderP,
    contactU: Number(contactU.toFixed(6)),
    sliderX,
    activeSegment: state.activeSegment,
    effectiveResistanceOhm: Number(state.effectiveResistanceOhm.toFixed(4)),
  });
}

const payload = {
  schema: 'physicsvizlab.cinema-trajectory.v1',
  scene: 'rheostat-v3',
  sourceTruth: 'src/domain/rheostat.ts',
  sampling: 'closed-interval-end-hold',
  fps: FPS,
  durationSeconds: DURATION_SECONDS,
  frameCount: FRAME_COUNT,
  connection: CONNECTION,
  maxResistanceOhm: R_MAX_OHM,
  model: {
    glb: spec.glb,
    sourceSpecSha256: specSha256,
    sliderNodeName: spec.stableNodeNames.slider,
    footBottomY: spec.footBottomY,
  },
  frames,
};

mkdirSync(dirname(outPath), { recursive: true });
writeFileSync(outPath, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');

const minOhm = Math.min(...frames.map((f) => f.effectiveResistanceOhm));
const maxOhm = Math.max(...frames.map((f) => f.effectiveResistanceOhm));
console.log(`[cinema:trajectory] Exported ${FRAME_COUNT} frames @ ${FPS}fps -> ${relative(ROOT, outPath).replaceAll('\\', '/')}`);
console.log(`[cinema:trajectory] Connection=${CONNECTION} | R range=[${minOhm.toFixed(2)}, ${maxOhm.toFixed(2)}] Ω`);
console.log('[cinema:trajectory] Next step (once Blender 4.2+ is installed):');
console.log(`  blender -b -P tools/blender/render_cinema_shot.py -- --trajectory "${relative(ROOT, outPath).replaceAll('\\', '/')}" --engine EEVEE`);
