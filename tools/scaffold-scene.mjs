#!/usr/bin/env node
/**
 * Minimal schema-compliant scene scaffolder for PhysicsVizLab.
 *
 * Generates:
 *   1. `scenes/<topic>/<slug>/scene.json` (schemaVersion 1.2, auto-discovered by `virtual:pvl-scenes`)
 *   2. `src/domain/<camelSlug>.ts` + `src/domain/<camelSlug>.test.ts` (pure deterministic solver skeleton)
 *   3. `src/scenes/<PascalSlug>Lesson.tsx` (thin <= 120-line shell pre-wired with StageFrame,
 *      LessonControlBar, LessonNotesModal, shortcuts, URL presets & SceneDirector)
 *
 * Usage:
 *   node tools/scaffold-scene.mjs --topic mechanics --slug lever-balance --label 杠杆平衡 --engine 2d [--chapter 简单机械] [--science S3] [--dry-run]
 */
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { discoverScenes } from './media/discover-scenes.mjs';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));

const TOPIC_LABELS = {
  electricity: '电学',
  optics: '光学',
  mechanics: '力学',
  thermodynamics: '热学',
  acoustics: '声学',
};

function parseArgs(argv) {
  const values = new Map();
  const flags = new Set();
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (!token.startsWith('--')) continue;
    const next = argv[i + 1];
    if (next && !next.startsWith('--')) {
      values.set(token, next);
      i += 1;
    } else {
      flags.add(token);
    }
  }
  return {
    get: (k, fallback = '') => values.get(k) ?? fallback,
    has: (k) => flags.has(k),
  };
}

function toPascal(slug) {
  return slug
    .split('-')
    .filter(Boolean)
    .map((p) => p[0].toUpperCase() + p.slice(1))
    .join('');
}

function toCamel(slug) {
  const p = toPascal(slug);
  return p ? p[0].toLowerCase() + p.slice(1) : slug;
}

const args = parseArgs(process.argv.slice(2));
const topic = args.get('--topic').trim().toLowerCase();
const slug = args.get('--slug').trim().toLowerCase();
const label = args.get('--label').trim();
const engine = args.get('--engine', '2d').trim().toLowerCase();
const science = args.get('--science', 'S3').trim().toUpperCase();
const chapter = args.get('--chapter', '核心概念').trim();
const dryRun = args.has('--dry-run');

if (!topic || !/^[a-z][a-z0-9-]+$/u.test(topic)) {
  console.error('[scaffold] Missing or invalid --topic (e.g. mechanics, thermodynamics, electricity, optics).');
  process.exit(1);
}
if (!slug || !/^[a-z][a-z0-9-]+$/u.test(slug)) {
  console.error('[scaffold] Missing or invalid --slug (kebab-case, e.g. lever-balance).');
  process.exit(1);
}
if (!label) {
  console.error('[scaffold] Missing --label (Chinese lesson name, e.g. 杠杆平衡).');
  process.exit(1);
}
if (!['2d', '2.5d', '3d'].includes(engine)) {
  console.error(`[scaffold] Invalid --engine "${engine}". Expected 2d | 2.5d | 3d.`);
  process.exit(1);
}
if (!['S1', 'S2', 'S3'].includes(science)) {
  console.error(`[scaffold] Invalid --science "${science}". Expected S1 | S2 | S3.`);
  process.exit(1);
}

const existingScenes = discoverScenes(ROOT);
const nextOrder = existingScenes.reduce((max, s) => Math.max(max, s.order || 0), 0) + 1;
const topicLabel = args.get('--topic-label', TOPIC_LABELS[topic] ?? topic).trim();
const pascal = toPascal(slug);
const camel = toCamel(slug);
const exportName = `${pascal}Lesson`;

const plannedFiles = [
  {
    rel: `scenes/${topic}/${slug}/scene.json`,
    content: `${JSON.stringify(
      {
        schemaVersion: '1.2',
        id: `${topic}.${slug}`,
        title: label,
        grade: '初中',
        representation: ['EXPLANATORY', 'SCHEMATIC'],
        scienceLevel: science,
        inputs: [
          {
            id: 'value',
            label: '示例参数',
            unit: '1',
            min: 0,
            max: 10,
            step: 0.5,
            default: 5,
          },
        ],
        assumptions: ['请在实现物理内核前补充本课核心物理模型与理想化前提。'],
        nonInferences: ['画面示意元素不直接等同于真实实验误差或未建模次级效应。'],
        clockMapping: {
          teachingClock: '教师可控播放/暂停与参数调节共享连续时间基线',
          physicsClock: '纯函数解析或固定步长数值求解',
          mapping: '1 教学秒 = 1 物理秒',
        },
        randomSeed: 0,
        assets: [],
        pedagogicalQuestions: [
          '核心自变量增大时，画面中的关键物理量如何定量变化？',
          '临界或零输入工况下系统呈现什么极限状态？',
          '有哪些常见日常直觉与该物理规律相反？',
        ],
        references: [],
        license: 'CC BY-NC-SA 4.0 (see CONTENT_LICENSE.md)',
        version: '0.1.0',
        catalog: {
          order: nextOrder,
          topic,
          topicLabel,
          label,
          chapter,
          summary: `${label}交互可视化课件（待补充教学简介）。`,
          tags: [topicLabel, label],
          renderEngine: engine,
          immersive: false,
          ...(engine === '3d' ? { offlineHdr: false } : {}),
          entry: `./${exportName}`,
          exportName,
        },
      },
      null,
      2,
    )}\n`,
  },
  {
    rel: `src/domain/${camel}.ts`,
    content: `export interface ${pascal}Input {
  readonly value: number;
}

export interface ${pascal}Result {
  readonly value: number;
}

export function evaluate${pascal}(input: ${pascal}Input): ${pascal}Result {
  const safe = Number.isFinite(input.value) ? Math.max(0, Math.min(10, input.value)) : 0;
  return { value: safe };
}
`,
  },
  {
    rel: `src/domain/${camel}.test.ts`,
    content: `import { describe, expect, it } from 'vitest';
import { evaluate${pascal} } from './${camel}';

describe('${camel} domain model', () => {
  it('clamps non-finite and out-of-range inputs cleanly', () => {
    expect(evaluate${pascal}({ value: Number.NaN }).value).toBe(0);
    expect(evaluate${pascal}({ value: 5 }).value).toBe(5);
    expect(evaluate${pascal}({ value: 99 }).value).toBe(10);
  });
});
`,
  },
  {
    rel: `src/scenes/${exportName}.tsx`,
    content: `import { useMemo, useState } from 'react';
import { evaluate${pascal} } from '../domain/${camel}';
import { useWatermark } from '../render/Watermark';
import { useSceneDirector } from '../runtime/useSceneDirector';
import { useStageMetrics } from '../runtime/useStageMetrics';
import { buildPresetQueryString, readMergedUrlParams, readUrlNumber } from '../runtime/urlPresets';
import { LessonControlBar } from '../ui/LessonControlBar';
import { LessonNotesModal } from '../ui/LessonNotesModal';
import { StageFrame } from '../ui/StageFrame';
import { useLessonShortcuts } from '../ui/useLessonShortcuts';
import { presetNumber, validatePreset } from './presetValidation';

export function ${exportName}() {
  const urlParams = useMemo(() => readMergedUrlParams(), []);
  const isStandalone = typeof __PVL_ONLY_SCENE__ !== 'undefined' && __PVL_ONLY_SCENE__ !== null;
  const watermark = useWatermark();
  const [value, setValue] = useState(() =>
    readUrlNumber(urlParams, 'value', 5, { min: 0, max: 10, step: 0.5 }),
  );
  const [showNotes, setShowNotes] = useState(false);

  const result = useMemo(() => evaluate${pascal}({ value }), [value]);

  const handleReset = () => setValue(5);

  useLessonShortcuts({ disabled: showNotes, onReset: handleReset });
  useStageMetrics('${slug}', { value: result.value });
  useSceneDirector('${slug}', {
    getState: () => ({ value }),
    applyState: (patch) => {
      validatePreset(patch, { value: presetNumber(0, 10) });
      if (typeof patch.value === 'number') setValue(patch.value);
    },
    reset: handleReset,
    setNormalizedProgress: (p) => setValue(Number((p * 10).toFixed(1))),
    getReadyStatus: () => ({ ready: true, detail: '${slug}-${engine}' }),
    getUrlQuery: () => buildPresetQueryString({ value }),
  });

  return (
    <article className="lesson-page standalone-lesson">
      <section className="lesson-grid">
        <StageFrame watermark={isStandalone || watermark.visible}>
          <div style={{ display: 'grid', placeItems: 'center', width: '100%', height: '100%' }}>
            <strong>${label}：{result.value.toFixed(1)}</strong>
          </div>
        </StageFrame>
        <LessonControlBar>
          <div className="standalone-group">
            <label>
              <span>参数</span>
              <input
                type="range"
                min={0}
                max={10}
                step={0.5}
                value={value}
                onChange={(e) => setValue(Number(e.target.value))}
              />
              <output>{value.toFixed(1)}</output>
            </label>
            <button type="button" className="secondary-action" onClick={handleReset}>复位</button>
            <button type="button" className="secondary-action" onClick={() => setShowNotes(true)}>说明</button>
          </div>
        </LessonControlBar>
      </section>
      <LessonNotesModal open={showNotes} onClose={() => setShowNotes(false)} titleId="${slug}-notes-title" title="${label} · 原理与模型说明">
        <div className="standalone-note-block">
          <h3>物理模型与简化边界</h3>
          <ul>
            <li>请在正式实现时对照 docs/03 “三不混”规范补齐定量公式与简化假设。</li>
          </ul>
        </div>
      </LessonNotesModal>
    </article>
  );
}
`,
  },
];

const collisions = plannedFiles.filter((f) => existsSync(join(ROOT, f.rel)));
if (collisions.length > 0) {
  console.error(`[scaffold] Refusing to overwrite existing files:\n${collisions.map((c) => `  - ${c.rel}`).join('\n')}`);
  process.exit(1);
}

for (const file of plannedFiles) {
  if (dryRun) {
    console.log(`[scaffold:dry-run] would create ${file.rel} (${Buffer.byteLength(file.content, 'utf8')} B)`);
  } else {
    const abs = join(ROOT, file.rel);
    mkdirSync(dirname(abs), { recursive: true });
    writeFileSync(abs, file.content, 'utf8');
    console.log(`[scaffold] created ${file.rel}`);
  }
}

if (engine === '3d') {
  console.log(
    `[scaffold] Note: 3D lessons require either a Blender GLB + modelSpec in scenes/${topic}/${slug}/scene.json`
    + ' (built via tools/blender/build_<slug>.py && pnpm build:models), or registration as a procedural 3D scene in src/contracts/scene-manifest.test.ts.',
  );
}
