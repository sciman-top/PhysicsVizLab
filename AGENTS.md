# AGENTS.md — PhysicsVizLab
**项目契约**: 2.0
**全局规则复核**: 9.93
**最后更新**: 2026-11-08

本文件适用于仓库根目录及其所有子目录；子目录局部规范只可收紧、不得放松安全与验收要求。

## 1. 当前落点与目标归宿
- source of truth：`docs/00~11`、`tasks/T00~T11`、`schemas/scene.schema.json`、`examples/rheostat_golden_cases.json`、`scenes/electricity/{rheostat,joule,dc-motor}/scene.json`、`storyboard/shots.json`、`storyboard/*.keyframes.json`、`assets/models/rheostat.source.json`。
- entrypoint：`package.json` 的 `dev/build/build:offline/typecheck/test/test:e2e/validate:model/storyboard:render/check/list/animatic/animatic:check/animatic:approve/export:media`。正式交付提供双形态 HTML（多文件 `dist/` 与同源内联的单文件离线版，ADR-041）；旧的"第二物理实现"单文件课件不在交付合同内。核心制作不再包含离线课堂打包器、主机加载或课堂验收脚本；历史发行物只保留在证据与 Git 历史中。每项工作先读 `README_先读我.md`、`docs/00`、`docs/02`、`docs/05` 与当前任务书。
- 当前落点：三场景动画、真 3D/2.5D/2D 表现、路径运动、确定性时钟、逐帧媒体链与锚点门禁已建立；本版本主线是“动画设计→参数化制作→运动与镜头优化→逐帧渲染→媒体导出”。
- 目标归宿：初中物理动画设计、制作、渲染与优化工具；交互播放器和离线包只作为预览/发布辅助。
- 边界：不自行发明 WebGL 引擎、物理计算引擎、完整 Blender 或通用视频编辑器；非目标清单见 `docs/00`。

## A. 仓库事实与模块边界
- domain_invariants：下列条目即本仓领域不变量，实现细节以当前代码与测试为准。
- `stage-frame` 是动画画面的唯一输出边界；默认 1920×1080、16:9。关键帧、Animatic 和最终媒体不得截整页、工作台或浏览器视口；绕过 Stage 的单文件课件或网页截图不属于交付物。
- `storyboard/shots.json` 是镜头时长、初始状态、Stage 规格与**成片锚点**的唯一制作真源；场景 manifest 负责物理与教学元数据。
- 依赖方向 `ui → render → design → domain`、`scenes → render/design/domain/runtime`、`runtime → domain`、`render → runtime`（水印状态店，2026-11-11 第五轮深审补记）；`render/` 不得 import `ui/`，`domain/` 不 import 上层，`design/` 是叶子层。该边界由 `eslint.config.js` 的 `no-restricted-imports` 强制（ADR-034），不再只是文档声明。
- `references/`、`rheostat/`、既有原型、课件与评审记录是用户原始资料，只读；完整性以 `CONTENTS_AND_SHA256.json` 与 `references/rheostat-v2-full/SHA256_manifest.csv` 为准（对不上账的旧媒体已移出仓库，归档在本机 `_external/`，Git 历史可恢复）。视觉概念图只作风格交流，不作接线、尺寸或模型拓扑依据。
- 分层与目录以 `docs/02` 为准：physics-core / scene-runtime / teaching-timeline / render-2d / render-3d / presentation-ui / asset-pipeline / export；增量创建，先跑通最小闭环，不一次生成空包。
- 物理公式与接线拓扑只在一处实现：`src/domain/rheostat.ts` 的 `TOPOLOGY` 表是端子对、有效段、杆是否在回路的唯一真源；UI、shader 与 `rheostat-circuit` 不得重复计算或重新推导。教学时钟与物理时钟双时钟分离，映射写入场景元数据。
- 变阻器同时保留“端子对有效路径模型”和“通电电流模型”；六种端子对按单一串联回路处理，额外外部跳线形成的并联拓扑不在首发六接法内，不得静默混用；纯端子对模型不含灯泡或分压，二维回路图不得画出模型未计算的元件。
- 动画镜头必须遵循“设计意图/分镜 → 真实关键帧 + Contact Sheet → 人工批准 → Animatic 动态审查 → 正式媒体”；未批准或已失效的关键帧/Animatic 不得作为成片依据。静帧要在成片中成立就必须在 `shots.json.anchors` 声明位置；`setupOverride` 改了接法/模式的帧在成片里没有对应画面，只能作为审查参考。
- 电阻丝是三维连续螺旋，网格、动态红色段、小人、光点、滑片触点由同一参数化轨迹与接法规则驱动；弧长按数值采样或解析几何求得，不得把轴向长度当作导线长度。画面内的几何必须在 `rheostat.glb` 与其 `source.json` 声明的稳定节点里，运行时不得追加资产之外的网格。
- 红色高亮表示教学路径/有效电阻，不是物理发热发红；小人只是路径追踪隐喻，不等同电子速度。
- 模型与渲染/交互/教学时间轴分离；单位与近似条件明确；确定性回放必须可测试；模型参数与场景 Schema 版本化。
- 开发期可安装依赖，核心制作链不调用 CDN；离线预览包已移出当前工程入口，不作为本仓库门禁。
- 四格总结显示同一滑片位置下的四个代表接法（A+C / B+C / A+B / C+D）与红色有效电阻丝，共用一个同步控制；A+D、B+D 与对应代表接法物理等效，页面必须声明该等效性。四格采用**二维同源示意**（`src/scenes/WireDiagram.tsx`，与三维共用同一 `calculateRheostat` 状态），以比较清晰和排版稳定为先；人物、流动光点、灯泡和公式不常驻。

## B. 执行与风险边界
- 以动画镜头为单位推进：科学意图 → 资产/几何 → 实际画面 → 运动/路径 → 逐帧媒体。交互播放器服务于动画检查，不得反客为主。
- 未经必要性论证不新增 npm 库、编译器、框架、微服务或复杂 monorepo；新增依赖注明版本、许可证与替代方案；复杂新依赖先做小规模 proof-of-concept。
- TypeScript strict、可读命名、核心物理逻辑纯函数、明确场景合同、GPU 资源可靠释放与复用、合理错误状态。画面上的读数必须与驱动它的模型同源（docs/05 G8）。
- 任务不受阻时推进到当前任务书完成点；不得擅自把后续阶段视为已完成；无关功能不顺带开发。
- 文档与代码持续同步；重要架构变化补写 ADR 至 `docs/09`。
- 终端记录不得包含 API Key、访问令牌或用户敏感文件路径内容。

## C. 门禁、证据与回滚
- minimum gates：按变更面取最低充分层级；以仓库当前真实脚本为准，未建立的门禁不得假报已执行。
- 工程基线：`pnpm lint`、`pnpm typecheck`、`pnpm test`、`pnpm deadcode`；涉场景构建、模型或资产改动加 `pnpm build`、`pnpm test:e2e`（单 chromium）、`pnpm validate:model`；动画画面改动加 `pnpm storyboard:render`、`pnpm storyboard:animatic`；改动画面文本或新增中文文案后加 `pnpm fonts:check`；改 `references/` 后加 `pnpm verify:integrity`；涉及成片运行 `pnpm export:media`，其内部必须重建当前关键帧与 Animatic 并验证批准；涉交付形态改动加 `pnpm build:offline`（单文件离线版的构建自检 + e2e 随 `test:e2e` 执行）。课堂设备矩阵与主机加载不属于当前门禁。
- Canvas 字体只能经 `src/design/tokens.ts` 的 `canvasFont()` 设置，字形来自仓内自托管子集。场景状态经 `runtime/useStageMetrics` 发布快照，`storyboard:render` 的 `assert` 读它而不是读 DOM 瞬时属性。
- 核心验收以 `docs/05` 为准：G0 科学意图/分镜、G1 资产、G2 实际渲染、G3 运动/镜头、G4 物理、G5 动画构图与节奏、G7 媒体可复现。G6 仅作开发环境性能诊断，不强制教室 GPU；真实课堂、触控、投影和学习效果为可选外部反馈。
- 默认汇报聚焦动画设计、制作、运动和媒体质量；不重复展示已通过的浏览器细节或离线包验收，除非本次变更触及该边界或用户明确询问。
- 离线交付收敛为 `pnpm build:offline` 的单文件 HTML（与 `dist/` 同源内联，ADR-041）；离线预览包、启动器、设备矩阵、课堂部署和真实环境验收已从当前仓库的主动工程面移除；若未来重新提出发行需求，应另立范围、入口和回滚方案。
- 物理正确性按 `examples/rheostat_golden_cases.json` 自动测试 58 条语义用例（静态 42 + 非法输入 12 + 切换序列 4），另有通电回路、资产、场景合同和路径测试；测试总数不等于 58 条黄金用例数。
- 反误报：软件渲染/2D 备用图、AI 生成图、压缩包校验通过均不能替代实际动画运行证据；截图与成片必须实测，且必须来自 `stage-frame`。
- 证据按 `evidence-template/RELEASE_EVIDENCE_TEMPLATE.md` 输出：变更文件、命令与退出码、测试报告、Stage 截图路径、自动化结果、Contact Sheet/Animatic 人工批准、未解决问题、下一任务。
- 状态只用 VERIFIED / PARTIAL / BLOCKED / NOT STARTED；证据不足不得填 VERIFIED。当前路线以动画、资产、渲染、时间轴和媒体门禁为主线；外部环境或现场反馈仅作可选参考，不阻断动画制作与媒体发布阶段。

## D. Git 与回滚
- rollback：本节即回滚入口。T00 建仓后 baseline=`main`；回滚只撤销本任务切片。用户原始资料不得删除、覆盖或强推；必须移出仓库又需本机留存的材料进 `_external/`（gitignore），删除已跟踪文件前先归档并给出恢复入口。
