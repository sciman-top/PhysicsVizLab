# AGENTS.md — PhysicsVizLab
**项目契约**: 2.0
**全局规则复核**: 9.95
**最后更新**: 2026-12-27

本文件适用于仓库根目录及其所有子目录；子目录局部规范只可收紧、不得放松安全与验收要求。

## 1. 当前落点与目标归宿
- source of truth：`docs/00~11`、`schemas/scene.schema.json`（v1.2）、`examples/*_golden_cases.json`、`scenes/<topic>/<slug>/scene.json`（由 `tools/media/discover-scenes.mjs` 与 `virtual:pvl-scenes` 自动发现；课程清单以 `scenes/` 目录为准，不在文档里手抄）、`src/design/physicalMaterials.json`（跨引擎物理 PBR 材质真源）、`src/design/attribution.json`（作者署名与双层许可真源）、`REUSE.toml` 与 `LICENSES/`（FSFE REUSE 3.2+ 机器可读双层许可）、`assets/library/lab_kit.source.json`（公制实验室母件库）、`assets/models/<slug>/*.source.json`（正式 3D 资产合同）。
- entrypoint：`package.json` 脚本（`dev/preview/build/build:deliverables/build:catalog/typecheck/lint/test/test:e2e/deadcode/validate:models/optimize:models/build:lab-library/validate:lab-library/lookdev:lab-library/scaffold:scene/nameplates:build/verify:attribution/verify:lesson:rheostat/verify:integrity/fonts:build/fonts:check`，完整清单以 `package.json` 为准）。唯一主交付按 ADR-044/045/057 收口至 `deliverables/PhysicsVizLab合集/`（轻量按需目录壳 `index.html` + `<专题>/<中文名>.html` 16:9 极简独立单课离线 HTML）与同源 Web 版 `dist/`。`references/` 仅作只读历史基线，构建旧版本固定归档至 `_external/versions/<专题>/<动画名>/`；已退役的旧视频/分镜轨与双语言盲水印/XMP 脚本归档于 `_external/archive-*-20261207/`。
- 目标归宿：面向初中物理教学的离线优先、代码/合同驱动交互可视化课件实验室（2D Canvas + Three.js/Blender 真 3D）；不自建通用物理/WebGL 引擎、不建通用在线教学平台/账号支付、不采用生成式 AI 视频（非目标见 `docs/00_项目章程.md` 与 ADR-057）。

## A. 仓库事实与模块边界
- domain_invariants：下列条目即本仓核心不变量；单场景物理与视觉细节见 `docs/02_工程架构.md` 与 `docs/03_物理教学科学性规范.md`。
- 仓内技能是现行做法的入口：改动 `scenes/`、`assets/models/`、`tools/blender/`、`assets/diagrams/` 或对应渲染器前，先加载（不加载技能的宿主直接读取）`.agents/skills/` 下对应技能的 `SKILL.md` 及其按场景指定的参考文件；其中标明"必须复用"的条目指向已验证的共享实现，不另起一套。
- 单轨所见即所得：`pnpm dev`、`dist/` 与 `deliverables/PhysicsVizLab合集/` 共享同一套 3D/2D 渲染器与物理真源，不再维护媒体/课堂双套实现。所有独立离线单课必须满足 `file://` 零外网请求（禁 CDN）与 16:9 极简舞台契约。
- 依赖方向由 `eslint.config.js` 的 `no-restricted-imports` 强制：`ui/scenes → render/runtime → design/domain`；`render/` 与 `runtime/` 禁止 import `ui/` 或 `scenes/`，`design/` 为叶子层，`domain/` 为纯函数核心且禁止向上导入。
- `references/` 只读，完整性以 `CONTENTS_AND_SHA256.json` 为准；视觉概念图不作接线、尺寸或拓扑依据。
- 物理与几何单一真源：`src/domain/rheostat.ts` 的 `TOPOLOGY` 表是变阻器接线拓扑唯一真源；所有 3D 资产均在 `scenes/<topic>/<slug>/scene.json` 的 `assets[]` 声明精确 `sizeBytes` 与 `sha256` 并指向 `modelSpec` 稳定节点合同，经 `pnpm validate:models` 与 `scene-manifest.test.ts` 双重校验。
- Canvas 字体经 `src/design/tokens.ts` 的 `canvasFont()` 统一封装，语料由 `tools/fonts/build-subset.py` 自动扫描 `src/render/`、`src/domain/` 与 `scenes/**/*.json` 保持同步；独立课堂单课默认剔除 ~1 MB WOFF2 字体以严控体积。

## B. 执行与风险边界
- TypeScript strict、核心物理纯函数、GPU 资源经 `src/render/ThreeSceneHost.ts` 可靠释放、画面读数与物理模型同源、视觉隐喻与定量方程分层声明。
- 未经必要性论证不新增重依赖，新增依赖注明版本、许可证与替代方案；重要架构变化补写 ADR 至 `docs/09_决策记录.md`。
- 终端记录不得包含 API Key、访问令牌或用户敏感文件路径内容。
- 收口时只把下次会用到的已验证结论写回所属文档：工程教训与决策进 `docs/09_决策记录.md`（ADR，一事一条；一课迭代期的结论先写技能参考，课堂实测验收通过后再写 ADR；条目自推送起不可变，未推送的可就地合并；修订旧条目时在被修订条目的标题括号里加"已由 ADR-xxx 修订"）或对应规范；只出现一次的结论不新建文档。规则、文档与技能里的 `pnpm` 脚本和仓库路径引用、技能 description 预算与 ADR 回指由 `src/contracts/docs-contract.test.ts` 校验；可从仓库推导的清单、数量与版本不在入口文档手抄。

## C. 门禁、证据与回滚
- minimum gates：按变更面取最低充分层级，以仓库当前真实脚本为准，未执行的门禁不得假报。
- 工程基线：`pnpm lint`、`pnpm typecheck`、`pnpm test`、`pnpm deadcode`；涉 Python 脚本加 `py_compile`；涉画布文案加 `pnpm fonts:check`；涉 3D 模型/材质加 `pnpm validate:models`、`pnpm validate:lab-library`；涉 `references/` 加 `pnpm verify:integrity`；交付与交互变更加 `pnpm build`、`pnpm build:deliverables`、`pnpm verify:attribution`、`pnpm test:e2e`。
- 真实教室核显/触控大屏性能与手感按独立真机实测声明，不得用无头软件渲染替代真机硬件承诺；证据状态只用 `VERIFIED / PARTIAL / BLOCKED / NOT STARTED`。

## D. Git 与回滚
- rollback：本节即回滚入口；Git baseline=`main`，回滚只撤销本任务切片。
- 用户原始资料不得删除、覆盖或强推；必须移出仓库又需本机留存的材料进 `_external/`（gitignore），删除已跟踪文件前先归档并给出恢复入口。
- 并行与推送：多会话并行写同一工作区是常态。开工、提交、并入前按 `docs/08_AI协作与开发流程.md` 用文件 mtime 复核对方是否仍在写，不在主树跑重建类门禁；推送前确认上一条 CI run 不为红，推送后 `gh run watch` 跟到结束，红了先修再开新切片。
