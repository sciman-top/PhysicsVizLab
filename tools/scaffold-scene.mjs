#!/usr/bin/env node
/**
 * PhysicsVizLab Scene & Lesson Scaffolder (ADR-053).
 *
 * Generates a schema-validated, contract-compliant skeleton for a new junior-high
 * physics lesson so every new creation inherits:
 *   1. Validated `scenes/<topic>/<slug>/scene.json` (checked against `schemas/scene.schema.json` v1.1)
 *   2. Pre-filled Pedagogical Shot Brief (PhET misconceptions + 3-layer model + 5-stage Visual Ladder)
 *   3. `examples/<slug>_golden_cases.json` (zero-input, critical snap, control-variable slots)
 *   4. `src/domain/<slug>.ts` + `src/domain/<slug>.test.ts` (zero-DOM pure physics kernel + dual API)
 *   5. For `--engine 3d`: `tools/blender/build_<slug_underscore>.py` wired to shared PBR registry & Lab Asset Library
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import Ajv2020 from 'ajv/dist/2020.js';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const SCHEMA_PATH = join(ROOT, 'schemas', 'scene.schema.json');
const ATTRIBUTION = JSON.parse(readFileSync(join(ROOT, 'src', 'design', 'attribution.json'), 'utf-8'));

const TOPIC_META = {
  electricity: {
    topicLabel: '电学',
    defaultChapter: '电路与电功',
    defaultBenchmark: 'ngspice / PySpice（离线真值校验，不复制 GPL CircuitJS1 代码）',
    physportInventory: 'BEMA（Brief Electricity & Magnetism Assessment）',
    defaultInput: { id: 'voltageV', label: '电源电压', unit: 'V', min: 0, max: 6, step: 0.5, default: 3 },
  },
  optics: {
    topicLabel: '光学',
    defaultChapter: '透镜及其应用',
    defaultBenchmark: 'ricktu288/ray-optics（Apache-2.0 解析光线求交参考）',
    physportInventory: 'PhysPort Geometric Optics Misconceptions',
    defaultInput: { id: 'objectDistanceCm', label: '物距 u', unit: 'cm', min: 5, max: 40, step: 1, default: 25 },
  },
  mechanics: {
    topicLabel: '力学',
    defaultChapter: '运动和力',
    defaultBenchmark: 'myPhysicsLab（Apache-2.0）解析解 + RK4/辛欧拉（离线 SymPy/SciPy 校核）',
    physportInventory: 'FCI（Force Concept Inventory）/ TUG-K（运动图像）',
    defaultInput: { id: 'forceN', label: '施加拉力 F', unit: 'N', min: 0, max: 20, step: 0.5, default: 6 },
  },
  thermodynamics: {
    topicLabel: '热学',
    defaultChapter: '内能与热现象',
    defaultBenchmark: '守恒律 + 弛豫方程（离线 SciPy 校核）',
    physportInventory: 'TCE（Thermal Concept Evaluation）',
    defaultInput: { id: 'heatPowerW', label: '加热功率 P', unit: 'W', min: 0, max: 100, step: 5, default: 40 },
  },
  acoustics: {
    topicLabel: '声学',
    defaultChapter: '声现象',
    defaultBenchmark: '波动解析解（离线 SciPy 校核）',
    physportInventory: 'Mechanical Waves Conceptual Survey (MWCS)',
    defaultInput: { id: 'frequencyHz', label: '振动频率 f', unit: 'Hz', min: 100, max: 1000, step: 50, default: 440 },
  },
};

const VALID_ENGINES = new Set(['2d', '2.5d', '3d']);

function parseArgs(argv) {
  const opts = {
    topic: '',
    slug: '',
    title: '',
    engine: '2d',
    chapter: '',
    outRoot: ROOT,
    dryRun: false,
    force: false,
    help: false,
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') {
      opts.help = true;
    } else if (arg === '--dry-run') {
      opts.dryRun = true;
    } else if (arg === '--force') {
      opts.force = true;
    } else if (arg === '--topic') {
      opts.topic = argv[++i] ?? '';
    } else if (arg === '--slug') {
      opts.slug = argv[++i] ?? '';
    } else if (arg === '--title') {
      opts.title = argv[++i] ?? '';
    } else if (arg === '--engine') {
      opts.engine = argv[++i] ?? '';
    } else if (arg === '--chapter') {
      opts.chapter = argv[++i] ?? '';
    } else if (arg === '--out-root') {
      opts.outRoot = resolve(argv[++i] ?? ROOT);
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }
  return opts;
}

function toCamelCase(slug) {
  return slug.replace(/-([a-z0-9])/g, (_, ch) => ch.toUpperCase());
}

function toPascalCase(slug) {
  const camel = toCamelCase(slug);
  return camel.charAt(0).toUpperCase() + camel.slice(1);
}

function buildSceneManifest(opts, meta) {
  const chapter = opts.chapter || meta.defaultChapter;
  return {
    schemaVersion: '1.2',
    id: `${opts.topic}.${opts.slug}`,
    title: `${opts.title}：核心规律探究`,
    grade: '初中',
    representation: opts.engine === '3d' ? ['REALISTIC', 'EXPLANATORY'] : ['EXPLANATORY', 'SCHEMATIC'],
    scienceLevel: 'S3',
    inputs: [
      {
        id: 'timeSeconds',
        label: '教学时间',
        unit: 's',
        min: 0,
        max: 10,
        step: 0.01,
        default: 0,
      },
      meta.defaultInput,
    ],
    assumptions: [
      `教学简化模型：遵循初中物理 ${meta.topicLabel}（${chapter}）标准近似，忽略高阶耗散与非理想寄生效应`,
      `基准校核口径：关键数值与边界工况对照 ${meta.defaultBenchmark}`,
    ],
    nonInferences: [
      '不能把画面中用于聚焦注意力的辅助色带或示意矢量粗细直接当作绝对标定测量值',
      '不能将当前理想化中学模型外推至声明参数区间外的极端非理想工况',
    ],
    clockMapping: {
      teachingClock: '播放、暂停、单步与时间滑块控制的教学演示时间',
      physicsClock: '与物理演化方程绑定的确定性仿真时间',
      mapping: '1 教学秒对应 1 物理秒；同一参数与时间必须重建同一物理状态',
    },
    randomSeed: 42,
    assets: [],
    pedagogicalQuestions: [
      `调节 ${meta.defaultInput.label} 时，画面的核心物理机制发生了什么变化？`,
      '在零输入或临界点位置，现象为什么会出现特征转折？',
    ],
    license: `${ATTRIBUTION.licenses.content.name} (see CONTENT_LICENSE.md)`,
    version: '0.1.0',
    catalog: {
      order: 99,
      topic: opts.topic,
      topicLabel: meta.topicLabel,
      label: opts.title,
      chapter,
      summary: `围绕“${opts.title}”构建确定性物理内核与可视化演示，联动呈现核心参数与物理规律。`,
      tags: [opts.title, meta.topicLabel, opts.engine.toUpperCase()],
      renderEngine: opts.engine,
      immersive: false,
      entry: `./${toPascalCase(opts.slug)}Lesson`,
      exportName: `${toPascalCase(opts.slug)}Lesson`,
    },
  };
}

function buildPedagogicalBrief(opts, meta) {
  return `# 教学分镜前置卡 — ${opts.title}（\`${opts.topic}.${opts.slug}\`）

> 由 \`tools/scaffold-scene.mjs\` 生成，配合 \`.agents/skills/physics-interactive-lesson/SKILL.md\` Step 1 与参考库在开工前补全。

## 1. 课题定位与三层模型声明
- **专题 / 渲染引擎**：${meta.topicLabel} / \`${opts.engine}\`
- **基准校核参考**：${meta.defaultBenchmark}
- **底层物理规律**：\`<填写支配方程与守恒律>\`
- **中学教学简化假设**：\`<填写忽略项与有效参数区间>\`
- **视觉隐喻与不可推断清单**：\`<与 scene.json nonInferences 严格一致>\`

## 2. 学生前概念误区、PhysPort 诊断映射与 POE 认知冲突（PhET + Tversky）
- **PER 参考量表**：${meta.physportInventory}
- **核心误区 1**：\`<填写典型迷思（优先对照 PhysPort 高频错误选项）>\`
  - **破除误区的决定性画面**：\`<填写关键对照状态>\`
- **核心误区 2**：\`<填写典型迷思>\`
  - **破除误区的决定性画面**：\`<填写关键对照状态>\`
- **POE（预测 → 观察 → 解释）与 Tversky 一致性检查**：
  - **先猜后看临界工况**：\`<列明 1 组最易产生“理解错觉”的转折实验，设计可选遮罩/停顿揭示>\`
  - **视觉结构一致性（Congruence）**：确认矢量方向/长度、发散色带（\`divergingFieldRgb\`）或离散矢量色（\`OKABE_ITO_VECTORS\`）与物理因果严格单调对应。

## 3. 参数 ↔ 物理机理载体 ↔ 临界磁吸点
| 可调参数 | 画面物理机理载体（禁假滑块） | 直接操纵方式 | 临界磁吸点 | 同色公式映射 |
|---|---|---|---|---|
| \`${meta.defaultInput.id}\`（${meta.defaultInput.label}） | \`<填写可见几何/视觉变化>\` | \`<画布直拖优先>\` | \`<零值 / 临界转折点>\` | \`<PhysMath tone>\` |

## 4. 五阶视觉阶梯（Visual Ladder）与 Mayer 多媒体认知四项检查
1. **实物锚点**：默认正中棚拍构图（3D 统一 \`AgXToneMapping\` + \`createTeachingStudioEnv\` + \`high\` 档 \`configureStudioKeyShadow\` / \`createSoftShadowFloor\`）；
2. **剖切揭示**：按需半透明或剖切暴露内部核心结构；
3. **降噪分层（Mayer 一致性）**：剔除非因果装饰，非焦点背景压至 15%–40%；
4. **隐形量叠加（Mayer 空间临近 + 绝对单调编码）**：矢量、光路、场线或热力标尺紧贴物理载体且与实物坐标严格同源（光路须裁切止于实验台/光具座上方不越界）；
5. **认知停顿（Mayer 分段控制）**：临界点提供磁吸定位或步进检查，关键变化后保留 \`0.6–1.2 s\` 稳定观察窗口。

## 5. 双层作者署名与离线交付检查（ADR-051 / ADR-057 / ADR-058 必检）
- **第一层（外挂角标与机器可读元信息）**：独立离线单课接入 \`LessonNotesModal\`、共享 \`<Watermark>\`（单一真源 \`src/design/attribution.json\`）、SPDX 脚本版权头、\`schema.org/LearningResource\` JSON-LD 及随包 \`#pvl-license-bundle\`；同时接入 \`urlPresets.ts\`（PPT/WPS 分页直达）与 \`ExperimentDataRecorder\`（定量探究课数据表）。
- **第二层（画面内本体落款与轻量化压缩）**：3D 课通过 \`corepack pnpm nameplates:build\` 生成 \`assets/nameplates/\` 可见铭牌与 ORM 蚀刻贴图，导出 GLB 写入 \`asset.copyright\` 并运行 \`corepack pnpm optimize:models\`（\`quantize + EXT_texture_webp\`），将精确 \`sizeBytes\`/\`sha256\` 登记至 \`scene.json\` 走 \`corepack pnpm validate:models\` 强校验；2D 课优先复用 \`src/render/primitives2d/\` 并在本体结构居中融入预烘焙铭牌贴图。
- **自动发现与验收回执**：\`scene.json\` v1.2 会自动接入 \`virtual:pvl-scenes\`、\`build:deliverables\` 与 \`corepack pnpm verify:attribution\`（自动遍历全部单课 1080p 断网截图核验）。
`;
}

function buildGoldenCases(opts, meta) {
  return {
    note: `${opts.title}（${opts.topic}.${opts.slug}）物理黄金用例骨架；参考基准：${meta.defaultBenchmark}。开工前补齐实测解析值。`,
    sceneId: `${opts.topic}.${opts.slug}`,
    tolerance: 1e-6,
    cases: [
      {
        caseId: 'G01-zero-baseline',
        description: '零输入/基准静止工况',
        inputs: { timeSeconds: 0, [meta.defaultInput.id]: meta.defaultInput.min },
        expected: { normalizedResponse: 0 },
      },
      {
        caseId: 'G02-default-nominal',
        description: '默认教学展示工况',
        inputs: { timeSeconds: 1, [meta.defaultInput.id]: meta.defaultInput.default },
        expected: {
          normalizedResponse: Number(
            (
              (meta.defaultInput.default - meta.defaultInput.min) /
              Math.max(1e-9, meta.defaultInput.max - meta.defaultInput.min)
            ).toFixed(6),
          ),
        },
      },
      {
        caseId: 'G03-upper-boundary',
        description: '参数上限边界工况',
        inputs: { timeSeconds: 2, [meta.defaultInput.id]: meta.defaultInput.max },
        expected: { normalizedResponse: 1 },
      },
    ],
  };
}

function buildDomainModule(opts, meta) {
  const pascal = toPascalCase(opts.slug);
  const paramId = meta.defaultInput.id;
  return `/**
 * Pure deterministic physics domain kernel for ${opts.title} (${opts.topic}.${opts.slug}).
 *
 * Layer rule (eslint.config.js): zero DOM / Canvas / React / design imports.
 * Reference benchmark: ${meta.defaultBenchmark}.
 */

export type ${pascal}Params = {
  readonly ${paramId}: number;
};

export type ${pascal}Snapshot = {
  readonly timeSeconds: number;
  readonly ${paramId}: number;
  readonly normalizedResponse: number;
};

export type ${pascal}SimState = {
  timeSeconds: number;
  params: ${pascal}Params;
};

const MIN_VALUE = ${meta.defaultInput.min};
const MAX_VALUE = ${meta.defaultInput.max};

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

/** Deterministic closed-form evaluation for media/storyboard track. */
export function evaluate${pascal}(
  timeSeconds: number,
  params: ${pascal}Params,
): ${pascal}Snapshot {
  const clamped = clamp(params.${paramId}, MIN_VALUE, MAX_VALUE);
  const span = Math.max(1e-9, MAX_VALUE - MIN_VALUE);
  return {
    timeSeconds: Math.max(0, timeSeconds),
    ${paramId}: clamped,
    normalizedResponse: (clamped - MIN_VALUE) / span,
  };
}

/** Stateful interactive simulation track initializer. */
export function create${pascal}SimState(params: ${pascal}Params): ${pascal}SimState {
  return {
    timeSeconds: 0,
    params: { ${paramId}: clamp(params.${paramId}, MIN_VALUE, MAX_VALUE) },
  };
}

/** Advance interactive simulation state by a validated positive dt (seconds). */
export function step${pascal}SimState(state: ${pascal}SimState, dt: number): ${pascal}Snapshot {
  if (dt > 0) {
    state.timeSeconds += dt;
  }
  return evaluate${pascal}(state.timeSeconds, state.params);
}
`;
}

function buildDomainTest(opts, meta) {
  const pascal = toPascalCase(opts.slug);
  const paramId = meta.defaultInput.id;
  return `import { describe, expect, it } from 'vitest';
import {
  create${pascal}SimState,
  evaluate${pascal},
  step${pascal}SimState,
} from './${opts.slug}';

describe('${opts.topic}.${opts.slug} physics domain invariants', () => {
  it('returns deterministic zero-input and upper-boundary snapshots', () => {
    const low = evaluate${pascal}(0, { ${paramId}: ${meta.defaultInput.min} });
    const high = evaluate${pascal}(2, { ${paramId}: ${meta.defaultInput.max} });
    expect(low.normalizedResponse).toBeCloseTo(0, 6);
    expect(high.normalizedResponse).toBeCloseTo(1, 6);
  });

  it('keeps stateful stepping consistent with closed-form evaluation across pauses', () => {
    const state = create${pascal}SimState({ ${paramId}: ${meta.defaultInput.default} });
    step${pascal}SimState(state, 0.5);
    step${pascal}SimState(state, 0); // pause must not drift
    const snap = step${pascal}SimState(state, 0.5);
    const ref = evaluate${pascal}(1.0, { ${paramId}: ${meta.defaultInput.default} });
    expect(snap).toEqual(ref);
  });

  it('survives deterministic seeded fuzz sweeps with finite bounded outputs (PhET Fuzz)', () => {
    let seed = 0x50564c99;
    const nextRand = () => {
      seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const state = create${pascal}SimState({ ${paramId}: ${meta.defaultInput.default} });
    for (let i = 0; i < 64; i += 1) {
      const value = ${meta.defaultInput.min} + nextRand() * (${meta.defaultInput.max} - ${meta.defaultInput.min});
      state.params = { ${paramId}: value };
      const snap = step${pascal}SimState(state, nextRand() * 0.05);
      expect(Number.isFinite(snap.normalizedResponse)).toBe(true);
      expect(snap.normalizedResponse).toBeGreaterThanOrEqual(0);
      expect(snap.normalizedResponse).toBeLessThanOrEqual(1);
    }
  });
});
`;
}

function buildBlenderStarter(opts) {
  const snake = opts.slug.replace(/-/g, '_');
  return `"""Parametric Blender 4.5 LTS apparatus builder for ${opts.title} (${opts.topic}.${opts.slug}).

Follows PhysicsVizLab ADR-053:
  - Uses metric scale (1 unit = 1 meter)
  - Sources PBR materials from \`src/design/physicalMaterials.json\` via \`pbr_materials.py\`
  - Links reusable studio/apparatus collections from \`assets/library/lab_kit.blend\`
"""

from __future__ import annotations

import sys
from pathlib import Path

import bpy

SCRIPT_DIR = Path(__file__).resolve().parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

from pbr_materials import create_principled_material  # noqa: E402

ROOT = SCRIPT_DIR.parents[1]
LIB_BLEND = ROOT / "assets" / "library" / "lab_kit.blend"
OUT_DIR = ROOT / "assets" / "models" / "${opts.slug}"
BLEND_PATH = OUT_DIR / "${opts.slug}.blend"
GLB_PATH = OUT_DIR / "${opts.slug}.glb"


def link_lab_collection(collection_name: str, instance_name: str, location=(0.0, 0.0, 0.0)):
    if not LIB_BLEND.exists():
        raise FileNotFoundError(
            f"Missing lab asset library {LIB_BLEND}; run 'corepack pnpm build:lab-library' first."
        )
    with bpy.data.libraries.load(str(LIB_BLEND), link=True) as (data_from, data_to):
        if collection_name not in data_from.collections:
            raise KeyError(f"Asset collection {collection_name!r} not found in {LIB_BLEND}")
        data_to.collections = [collection_name]
    inst = bpy.data.objects.new(instance_name, None)
    inst.instance_type = "COLLECTION"
    inst.instance_collection = data_to.collections[0]
    inst.location = location
    bpy.context.scene.collection.objects.link(inst)
    return inst


def main() -> None:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.unit_settings.system = "METRIC"
    scene.unit_settings.scale_length = 1.0
    if "AgX" in [i.identifier for i in scene.view_settings.bl_rna.properties["view_transform"].enum_items]:
        scene.view_settings.view_transform = "AgX"

    # Shared physical materials from single source of truth (src/design/physicalMaterials.json)
    brass_mat = create_principled_material(bpy, "brass")
    _base = link_lab_collection("PVL_Apparatus_UniversalBase", "${snake}_Base", (0.0, 0.0, 0.0))
    # Parametric Geometry Nodes physics rigs are also available in lab_kit.blend (PhysicsVizLab/Rigs):
    #   PVL_Rig_VectorArrow / PVL_Rig_HelicalSpring / PVL_Rig_CatenaryLead

    # Example bound geometry (replace with real parametric apparatus & ADR-051 baked nameplate)
    bpy.ops.mesh.primitive_cylinder_add(radius=0.008, depth=0.024, location=(0.0, 0.0, 0.030))
    marker = bpy.context.active_object
    marker.name = "${snake}_StarterPost"
    marker.data.materials.append(brass_mat)

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=str(BLEND_PATH))
    bpy.ops.file.make_paths_relative()
    bpy.ops.wm.save_as_mainfile(filepath=str(BLEND_PATH))
    bpy.ops.export_scene.gltf(
        filepath=str(GLB_PATH),
        export_format="GLB",
        export_yup=True,
        export_image_format="WEBP",
        export_copyright=${JSON.stringify(ATTRIBUTION.licenses.assetCopyright)},
    )
    print(f"[${opts.slug}] Exported {GLB_PATH}")


if __name__ == "__main__":
    main()
`;
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help || !opts.topic || !opts.slug || !opts.title) {
    console.log(
      'Usage: corepack pnpm scaffold:scene -- --topic <electricity|optics|mechanics|thermodynamics|acoustics> ' +
        '--slug <kebab-case> --title <中文课题名> [--engine 2d|2.5d|3d] [--chapter <章节>] [--out-root <dir>] [--dry-run] [--force]',
    );
    process.exit(opts.help ? 0 : 1);
  }

  const meta = TOPIC_META[opts.topic];
  if (!meta) {
    console.error(`Unsupported --topic "${opts.topic}". Allowed: ${Object.keys(TOPIC_META).join(', ')}`);
    process.exit(1);
  }
  if (!/^[a-z][a-z0-9-]+$/.test(opts.slug)) {
    console.error(`Invalid --slug "${opts.slug}". Must match /^[a-z][a-z0-9-]+$/`);
    process.exit(1);
  }
  if (!VALID_ENGINES.has(opts.engine)) {
    console.error(`Invalid --engine "${opts.engine}". Allowed: 2d, 2.5d, 3d`);
    process.exit(1);
  }

  const manifest = buildSceneManifest(opts, meta);
  const schema = JSON.parse(readFileSync(SCHEMA_PATH, 'utf-8'));
  const ajv = new Ajv2020({ allErrors: true, strict: false });
  const validate = ajv.compile(schema);
  if (!validate(manifest)) {
    console.error('[scaffold:scene] Generated scene.json failed schema validation:');
    console.error(JSON.stringify(validate.errors, null, 2));
    process.exit(1);
  }

  const files = [
    {
      rel: `scenes/${opts.topic}/${opts.slug}/scene.json`,
      content: JSON.stringify(manifest, null, 2) + '\n',
    },
    {
      rel: `scenes/${opts.topic}/${opts.slug}/pedagogical-brief.md`,
      content: buildPedagogicalBrief(opts, meta),
    },
    {
      rel: `examples/${opts.slug}_golden_cases.json`,
      content: JSON.stringify(buildGoldenCases(opts, meta), null, 2) + '\n',
    },
    {
      rel: `src/domain/${opts.slug}.ts`,
      content: buildDomainModule(opts, meta),
    },
    {
      rel: `src/domain/${opts.slug}.test.ts`,
      content: buildDomainTest(opts, meta),
    },
  ];

  if (opts.engine === '3d') {
    const snake = opts.slug.replace(/-/g, '_');
    files.push({
      rel: `tools/blender/build_${snake}.py`,
      content: buildBlenderStarter(opts),
    });
  }

  if (opts.dryRun) {
    console.log(`[scaffold:scene] DRY-RUN PASS (scene.schema.json v1.1 validated) for ${manifest.id}:`);
    for (const f of files) {
      console.log(`  + ${f.rel} (${f.content.length} bytes)`);
    }
    console.log('Next steps after writing:');
    console.log('  1. Run `corepack pnpm fonts:build` to include new Chinese glyphs in Canvas font subsets.');
    console.log(`  2. Wire src/domain/${opts.slug}.ts into src/scenes/ so knip deadcode stays green.`);
    if (opts.engine === '3d') {
      console.log('  3. Add ADR-051 baked nameplate & a dedicated tools/models/validate-*.mjs check.');
    }
    process.exit(0);
  }

  const existing = files
    .map((f) => ({ rel: f.rel, abs: join(opts.outRoot, f.rel) }))
    .filter((f) => existsSync(f.abs));
  if (existing.length > 0 && !opts.force) {
    console.error('[scaffold:scene] Refusing to overwrite existing files (pass --force to overwrite):');
    for (const f of existing) console.error(`  - ${f.rel}`);
    process.exit(1);
  }

  for (const f of files) {
    const abs = join(opts.outRoot, f.rel);
    mkdirSync(dirname(abs), { recursive: true });
    writeFileSync(abs, f.content, 'utf-8');
  }

  console.log(`[scaffold:scene] Created ${files.length} schema-validated files for ${manifest.id}:`);
  for (const f of files) {
    console.log(`  + ${f.rel}`);
  }
  console.log('Next steps:');
  console.log('  1. Implement canvas/lesson under src/render/ + src/scenes/ (reuse src/domain/solvers/, studioLookDev & Watermark).');
  console.log('  2. Register manifest & lazy lesson in src/scenes/manifest.ts + src/scenes/registry.ts (catalog & standalone titles auto-sync from scene.json).');
  console.log('  3. Run `corepack pnpm fonts:build` and `corepack pnpm build:deliverables`, then add the lesson to tools/media/verify-attribution.mjs & tests/e2e/offline-file.spec.ts.');
  if (opts.engine === '3d') {
    console.log('  4. Add ADR-051 nameplate baking and a dedicated validator using tools/models/lib/glb-audit.mjs.');
  }
}

main();
