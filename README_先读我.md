# PhysicsVizLab · 理象工坊物理可视化实验室

版本号以 `package.json` 为准；现行主线见 ADR-057 / ADR-060。

**核心定位**：面向初中物理教学的离线优先、代码/合同驱动交互可视化课件实验室（2D Canvas + Blender/Three.js 真 3D）。唯一主交付为同源双形态 HTML：多文件 Web 版 `dist/` 与**统一离线合集 `deliverables/PhysicsVizLab合集/`**（轻量按需目录壳 `index.html` + 16:9 极简独立单课离线 HTML，拔网线双击即用，ADR-044/045/057）。

## 课程资产

课程清单以 `scenes/` 目录与合集目录壳为准，不在这里手抄（每课由 `scenes/<topic>/<slug>/scene.json` 自动发现）。每课按空间维度选用 Canvas 2D 解析方程或 Blender → GLB → Three.js 真 3D，统一接入 URL 参数预设、离线单课打包与署名验收；各课的教学模式与物理边界见对应 `scene.json` 的 `catalog` 与 `nonInferences`。

## 架构特点

- **单轨所见即所得**：`pnpm dev`、`dist/` 与 `deliverables/PhysicsVizLab合集/` 使用完全同一套物理真源、3D/2D 渲染器与交互界面，不再维护双套实现。
- **声明式自动发现**：`scenes/<topic>/<slug>/scene.json`（v1.2）是课程元数据、物理参数、目录排序与 3D 资产哈希的单一真源，由 `tools/media/discover-scenes.mjs` 与 `virtual:pvl-scenes` 自动接入前端注册表、离线打包、3D 校验与断网署名验收。
- **严控单文件离线体量**：2D 单课自动剔除 Three.js 与 WOFF2 字体（体量以当前构建回执为准）；3D 单课采用原生 Three.js + `KHR_mesh_quantization` + `EXT_texture_webp`（零 WASM 解码器、零外部 CDN）。
- **参数预设**：URL 可直达指定合法课堂参数；Web 可导入导出公开参数，保留旧 JSON 协议，但不承诺恢复动态进度与相机位置。
- **Web 离线缓存**：成功预缓存后可断网使用；更新等待旧版标签页关闭后激活，安装失败保留旧版。独立单课 HTML 可直接 `file://` 运行，无需首次联网。
- **清晰双层许可**：软件代码与工具遵循 `MIT`（见 `LICENSE`），原创 3D 教具与教学内容遵循 `CC BY-NC-SA 4.0`（见 `CONTENT_LICENSE.md`、`REUSE.toml` 与 `src/design/attribution.json`）。

## 常用工程命令

```powershell
corepack pnpm install --frozen-lockfile
corepack pnpm dev                   # 启动本地多课交互预览
corepack pnpm lint                  # ESLint + 单向分层边界检查
corepack pnpm typecheck             # TypeScript strict 校验
corepack pnpm test                  # Vitest 物理纯函数、PhET Fuzz 与契约测试
corepack pnpm deadcode              # knip 未使用文件/导出/依赖检查
corepack pnpm validate:models       # 自动校验全部 scene.json 声明的 3D GLB 哈希、节点与 Khronos 规范
corepack pnpm optimize:models       # 对 3D GLB 执行 dedup + weld + quantize + WebP 压缩
corepack pnpm build:lab-library     # 构建公制 Blender 通用实验室资产库 assets/library/lab_kit.blend
corepack pnpm validate:lab-library  # 校验通用实验室资产库与 physicalMaterials.json 材质注册表
corepack pnpm scaffold:scene        # 一键生成通过 v1.2 schema 校验的新课目录与物理骨架
corepack pnpm nameplates:build      # 确定性生成 3D/2D 教具本体可见铭牌与 ORM 蚀刻贴图；默认只比对不覆盖，与已提交贴图不一致时写入 _external/nameplates-staging/ 并报错，确认采纳才加 --write（ADR-072）
corepack pnpm fonts:build           # 自动扫描画布与物理语料重建自托管字体子集
corepack pnpm fonts:check           # 校验字体子集覆盖当前画布语料
corepack pnpm verify:integrity      # 校验 references/ 只读原始资料 SHA256
corepack pnpm build                 # 构建多文件 Web 版 dist/
corepack pnpm build:deliverables    # 并发一键生成统一离线合集 deliverables/PhysicsVizLab合集/
corepack pnpm build:catalog         # 单独重建合集目录壳 index.html 与 BUILD_SHA256.json
corepack pnpm verify:attribution    # 断网 file:// 隐藏角标后的全课 1080p 渲染与署名验收
corepack pnpm test:e2e              # 运行 Playwright 浏览器与 file:// 离线合集端到端测试
```

环境要求（双机维护：Git 只同步代码与锁文件，工具实体不随行，每台机器按下述对齐）：Node ≥ 22.18；Python 由各 `tools/*/pyproject.toml` 锁定（≥3.11，经 `uv sync --project <dir>` 就地解析）；Blender 优先走仓库 `.tools/blender/` 便携版（gitignored，解析顺序见 `tools/blender/resolve-blender.mjs`）。工具链版本锚点与换机重建步骤以 `docs/08`「机器本地工具链锚点」为唯一真源，两台不得各用各的；video 线需本机 `ffmpeg`；diagrams 线外部工具缺失时会**静默跳过**对应审计步骤，发布前须按 `tools/diagrams/README.md` 核对。

## 目录结构

- `src/domain/`：纯函数物理求解器、黄金用例与 PhET-style Fuzz 测试（零 DOM/Three.js 依赖）。
- `src/render/`：2D Canvas 与 Three.js 3D 渲染器、共享 `ThreeSceneHost.ts`、`studioLookDev.ts`、`qualityGovernor.ts` 与 `rheostat-v3/` 渲染模块。
- `src/runtime/`：可序列化场景导演总线（`sceneDirector.ts`）、舞台指标与水印偏好存储。
- `src/design/`：视觉 Token、跨引擎物理 PBR 材质真源（`physicalMaterials.json`）、署名真源（`attribution.json`）与自托管字体子集。
- `src/scenes/`：各课交互编排组件与基于 `virtual:pvl-scenes` 的自动发现注册层。
- `src/ui/`：通用壳组件（`StageFrame`、`LessonControlBar`、`useLessonShortcuts`、`LessonNotesModal`、`PhysMath`、`ErrorBoundary`）。
- `src/contracts/`：Schema、资产哈希、脚手架、署名与文档/技能引用的契约测试。
- `scenes/<topic>/<slug>/scene.json`：版本化场景合同（v1.2，新增课程唯一注册入口）。
- `assets/models/<slug>/`：Blender 源、WebP+量化优化 GLB 与稳定节点合同。
- `assets/library/`：公制 Blender 通用实验室母件与 Geometry Nodes 参数化 Rig 库。
- `deliverables/PhysicsVizLab合集/`：一键重建的唯一正式离线交付合集（gitignore）。
- `references/`：只读历史基准资料。
