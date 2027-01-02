# AGENTS.md — PhysicsVizLab
**项目契约**: 2.0
**全局规则复核**: 9.95
**最后更新**: 2027-01-02

本文件适用于仓库根目录及其所有子目录；子目录局部规范只可收紧、不得放松安全与验收要求。

## 1. 当前落点与目标归宿
- source of truth：`docs/` 现役规范（`00/02/03/04/05/07/08/09`）、`schemas/scene.schema.json`（v1.2）、`examples/*_golden_cases.json`、`scenes/<topic>/<slug>/scene.json`（由 `tools/media/discover-scenes.mjs` 与 `virtual:pvl-scenes` 自动发现；课程清单以 `scenes/` 目录为准，不在文档里手抄）、`src/design/physicalMaterials.json`（跨引擎物理 PBR 材质真源）、`src/design/attribution.json`（作者署名与双层许可真源）、`REUSE.toml` 与 `LICENSES/`（FSFE REUSE 3.2+ 机器可读双层许可）、`assets/library/lab_kit.source.json`（公制实验室母件库）、`assets/models/<slug>/*.source.json`（正式 3D 资产合同）。
- entrypoint：`package.json` 脚本（`dev/preview/build/build:deliverables/build:catalog/typecheck/lint/test/test:e2e/deadcode/validate:models/optimize:models/build:lab-library/validate:lab-library/lookdev:lab-library/nameplates:build/verify:attribution/verify:integrity/fonts:build/fonts:check`，完整清单以 `package.json` 为准）。唯一主交付按 ADR-044/045/057 收口至 `deliverables/PhysicsVizLab合集/`（轻量按需目录壳 `index.html` + `<专题>/<中文名>.html` 16:9 极简独立单课离线 HTML）与同源 Web 版 `dist/`。`references/` 仅作只读历史基线，构建旧版本固定归档至 `_external/versions/<专题>/<动画名>/`；已退役的旧电影轨与盲水印/XMP 脚本归档于 `_external/`。现役程序化教学视频旁路管线收口于 `tools/video/`（静态插图 ADR-067 + 交互 HTML 动画 ADR-089），成片交付至 `deliverables/教学视频/`。
- 目标归宿：面向初中物理教学的离线优先、代码/合同驱动交互可视化课件实验室（2D Canvas + Three.js/Blender 真 3D）；不自建通用物理/WebGL 引擎、不建通用在线教学平台/账号支付、不采用生成式 AI 视频（非目标见 `docs/00_项目章程.md` 与 ADR-057）。

## A. 仓库事实与模块边界
- domain_invariants：下列条目即本仓核心不变量；单场景物理与视觉细节见 `docs/02_工程架构.md` 与 `docs/03_物理教学科学性规范.md`。
- 仓内技能是现行做法的入口：改动 `scenes/`、`assets/models/`、`tools/blender/`、`assets/diagrams/`、`tools/video/` 或对应渲染器前，以及**规划/制作/重拍任何 HTML 动画教学讲解视频前**，先加载（不支持自动加载技能的宿主直接读取）`.agents/skills/` 下对应技能的 `SKILL.md` 及其按场景指定的参考文件（教学视频必须先读 `.agents/skills/lesson-video-production/SKILL.md` 并执行 Step 0 教学思路访谈，严禁按常规教材套路自行脑补）；其中标明"必须复用"的条目指向已验证的共享实现，不另起一套。
- 单轨所见即所得：`pnpm dev`、`dist/` 与 `deliverables/PhysicsVizLab合集/` 共享同一套 3D/2D 渲染器与物理真源，不再维护媒体/课堂双套实现。所有独立离线单课必须满足 `file://` 零外网请求（禁 CDN）与 16:9 极简舞台契约。
- 依赖方向由 `eslint.config.js` 的 `no-restricted-imports` 强制：`ui/scenes → render/runtime → design/domain`；`render/` 与 `runtime/` 禁止 import `ui/` 或 `scenes/`，`design/` 为叶子层，`domain/` 为纯函数核心且禁止向上导入。
- `references/` 只读，完整性以 `CONTENTS_AND_SHA256.json` 为准；视觉概念图不作接线、尺寸或拓扑依据。
- 物理与几何单一真源：`src/domain/rheostat.ts` 的 `TOPOLOGY` 表是变阻器接线拓扑唯一真源；所有 3D 资产均在 `scenes/<topic>/<slug>/scene.json` 的 `assets[]` 声明精确 `sizeBytes` 与 `sha256` 并指向 `modelSpec` 稳定节点合同，经 `pnpm validate:models` 与 `scene-manifest.test.ts` 双重校验。
- Canvas 字体经 `src/design/tokens.ts` 的 `canvasFont()` 统一封装，语料由 `tools/fonts/build-subset.py` 自动扫描 `src/render/`、`src/domain/` 与 `scenes/**/*.json` 保持同步；独立课堂单课默认剔除 ~1 MB WOFF2 字体以严控体积。

## B. 执行与风险边界
- TypeScript strict、核心物理纯函数、GPU 资源经 `src/render/ThreeSceneHost.ts` 可靠释放、画面读数与物理模型同源、视觉隐喻与定量方程分层声明。
- 未经必要性论证不新增重依赖，新增依赖注明版本、许可证与替代方案；重要架构变化补写 ADR 至 `docs/09_决策记录.md`。
- 终端记录不得包含 API Key、访问令牌或用户敏感文件路径内容。
- 收口时只把下次会用到的已验证结论写回所属文档或 ADR（一课迭代期不强写 ADR）；单次重构不再做繁琐的文档路径/字节预算同步。

## C. 门禁、证据与回滚
- minimum gates：区分**日常开发快车道**与**发版/CI 兜底**，禁止在每轮迭代中重复跑全站重门禁。
- **日常开发快车道**：`pnpm typecheck`、`pnpm lint`、受影响目录的定向 `pnpm test <dir>`，以及单课增量离线打包 `pnpm build:scene <slug>`；仅在改动涉及对应资产时才跑 `fonts:check` / `validate:models`。
- **发版与 CI 兜底**：`pnpm test`（全量）、`pnpm deadcode`、`pnpm build`、`pnpm build:deliverables`、`pnpm verify:attribution`、`pnpm test:e2e`、`pnpm verify:integrity`、`pnpm validate:lab-library` 交由 CI 或发版前收口执行，不作为日常每轮编码的必跑项。
- 真实教室核显/触控大屏性能与手感按独立真机实测声明，不得用无头软件渲染替代真机硬件承诺；证据状态只用 `VERIFIED / PARTIAL / BLOCKED / NOT STARTED`。

## D. Git 与回滚
- rollback：本节即回滚入口；Git baseline=`main`，回滚只撤销本任务切片。
- 用户原始资料不得删除、覆盖或强推；必须移出仓库又需本机留存的材料进 `_external/`（gitignore），删除已跟踪文件前先归档并给出恢复入口。
- 并行与推送：多会话并行写同一工作区时避免踩踏对方正在修改的文件；推送后由 GitHub Actions CI 异步校验，日常不要求代理干等 `gh run watch`。
