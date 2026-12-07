# AGENTS.md — PhysicsVizLab
**项目契约**: 2.0
**全局规则复核**: 9.95
**最后更新**: 2026-12-07

本文件适用于仓库根目录及其所有子目录；子目录局部规范只可收紧、不得放松安全与验收要求。

## 1. 当前落点与目标归宿
- source of truth：`docs/00~11`、`tasks/T00~T12`、`schemas/scene.schema.json`、`examples/rheostat_golden_cases.json`、`scenes/electricity/{rheostat,joule,dc-motor}/scene.json`、`storyboard/shots.json`、`storyboard/*.keyframes.json`、`src/design/physicalMaterials.json`（跨引擎物理 PBR 材质真源）、`src/design/attribution.json`（作者署名、双层许可与频域盲水印真源）、`REUSE.toml` 与 `LICENSES/`（FSFE REUSE 3.2+ 机器可读双层许可与协议全文）、`assets/library/lab_kit.source.json`（公制实验室母件库）、`assets/models/rheostat.source.json`（媒体轨正式基线）与 `assets/models/candidates/rheostat-v3/rheostat-v3.source.json`（课堂轨 V3 资产）。
- entrypoint：`package.json` 脚本（`dev/build/build:deliverables/build:catalog/typecheck/test/test:e2e/validate:model/validate:model:v3/validate:model:dc-motor/build:lab-library/validate:lab-library/lookdev:lab-library/scaffold:scene/nameplates:build/models:xmp/verify:watermark/verify:attribution/provenance:timestamp/verify:lesson:rheostat/storyboard:render/storyboard:check/storyboard:list/storyboard:approve/storyboard:animatic/storyboard:animatic:check/storyboard:animatic:approve/export:media`，非穷举，完整清单以 `package.json` 为准）；正式离线交付按 ADR-044/045/046 收口至 `deliverables/PhysicsVizLab合集/`（轻量目录壳 `index.html` + `<专题>/<中文名>.html` 16:9 极简独立单课文件）。其中 `references/legacy/` 仅作首次初始起点与完整性校验只读基线，后续迭代以 `deliverables/PhysicsVizLab合集/` 中最新成稿为基线，中间版本固定归档至 `_external/versions/<专题>/<动画名>/`。每项工作先读 `README_先读我.md`、`docs/00_项目章程.md`、`docs/02_工程架构.md`、`docs/05_验收发布标准.md` 与当前任务书。
- 目标归宿：初中物理动画设计、制作、渲染与优化工具；主线是“动画设计 → 参数化制作 → 运动与镜头优化 → 逐帧渲染 → 媒体导出”，不自建 WebGL/物理引擎、Blender 或通用视频编辑器（非目标见 `docs/00_项目章程.md`）。

## A. 仓库事实与模块边界
- domain_invariants：下列条目即本仓核心不变量；单场景物理/视觉/四格细节见 `docs/02_工程架构.md` 与 `docs/03_物理教学科学性规范.md`。
- `stage-frame`（1920×1080、16:9）是动画画面的唯一合法输出边界；关键帧、Animatic 与成片不得截整页或工作台。`storyboard/shots.json` 是镜头、Stage 与成片锚点的唯一制作真源。
- 依赖方向由 `eslint.config.js` 的 `no-restricted-imports` 强制：`ui → render → design → domain`、`scenes → render/design/domain/runtime`、`runtime → domain`、`render → runtime`；`render/` 不 import `ui/`，`domain/` 不 import 上层，`design/` 为叶子层，`src/lookdev/` 为 dev-only 且禁止被生产层引用。
- `references/` 与既有原始资料只读，完整性以 `CONTENTS_AND_SHA256.json` 与 `references/rheostat-v2-full/SHA256_manifest.csv` 为准；视觉概念图不作接线、尺寸或拓扑依据。
- 物理与几何单一真源：`src/domain/rheostat.ts` 的 `TOPOLOGY` 表是接线拓扑唯一真源，UI/shader 不得重复推导；画面几何必须在 `rheostat.glb` 与其 `source.json` 声明的稳定节点内，运行时不得凭空追加网格；教学时钟与物理时钟分离并写入场景元数据。
- 制作主链：“设计意图/分镜 → 真实关键帧 + Contact Sheet → 人工批准 → Animatic 动态审查 → 正式媒体”；未批准或失效的关键帧/Animatic 不得作为成片依据；Canvas 字体只经 `src/design/tokens.ts` 的 `canvasFont()` 使用仓内自托管子集，核心制作链不调用 CDN。

## B. 执行与风险边界
- 以动画镜头为单位推进，工作台预览播放器服务于动画检查不反客为主，课堂交互课件只在 ADR-042 独立轨道内发布；TypeScript strict、核心物理纯函数、GPU 资源可靠释放、画面读数与模型同源。
- 未经必要性论证不新增重依赖，新增依赖注明版本、许可证与替代方案；重要架构变化补写 ADR 至 `docs/09_决策记录.md`。
- 终端记录不得包含 API Key、访问令牌或用户敏感文件路径内容。

## C. 门禁、证据与回滚
- minimum gates：按变更面取最低充分层级，以仓库当前真实脚本为准，未建立的门禁不得假报已执行。
- 工程基线：`pnpm lint`、`pnpm typecheck`、`pnpm test`、`pnpm deadcode`；涉场景/模型/资产加 `pnpm build`、`pnpm test:e2e`、`pnpm validate:model`、`pnpm validate:model:v3`、`pnpm validate:model:dc-motor`、`pnpm validate:lab-library`、`pnpm verify:watermark`；画面改动加 `pnpm storyboard:render`、`pnpm storyboard:animatic`；改文案加 `pnpm fonts:check`；改 `references/` 加 `pnpm verify:integrity`；成片走 `pnpm export:media`；交付形态/署名改动加 `pnpm build:deliverables`、`pnpm verify:attribution`。
- 验收标准以 `docs/05_验收发布标准.md`（G0–G5、G7、G8 及动画前置门 KF0/AN0；FS0 为审查辅助）为准；G6 仅作开发性能诊断，课堂设备矩阵与主机加载不属于媒体轨门禁，按 ADR-042 课堂轨单独实测与声明。
- 反误报：软件渲染/2D 备用图、AI 生成图或压缩包校验不能替代 `stage-frame` 实测证据；证据按 `evidence-template/RELEASE_EVIDENCE_TEMPLATE.md` 输出，状态只用 `VERIFIED / PARTIAL / BLOCKED / NOT STARTED`。

## D. Git 与回滚
- rollback：本节即回滚入口；Git baseline=`main`，回滚只撤销本任务切片。
- 用户原始资料不得删除、覆盖或强推；必须移出仓库又需本机留存的材料进 `_external/`（gitignore），删除已跟踪文件前先归档并给出恢复入口。
