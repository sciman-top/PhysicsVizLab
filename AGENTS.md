# AGENTS.md — PhysicsVizLab
**项目契约**: 2.0
**全局规则复核**: 9.93
**最后更新**: 2026-11-07

本文件适用于仓库根目录及其所有子目录；子目录局部规范只可收紧、不得放松安全与验收要求。

## 1. 当前落点与目标归宿
- source of truth：`docs/00~11`、`tasks/T00~T08`、`schemas/scene.schema.json`、`examples/rheostat_golden_cases.json`、`scenes/electricity/{rheostat,dc-motor}/scene.json`、`storyboard/`（关键帧与镜头合同 + shots.json，成片门禁数据源）、`assets/models/rheostat.source.json`。
- entrypoint：`package.json` 的 `dev/build/typecheck/test/test:e2e/validate:model/storyboard:render/check/list/export:media`；`package:offline/test:offline` 仅在需要分发预览包时使用。每项工作先读 `README_先读我.md`、`docs/00`、`docs/02`、`docs/05` 与当前任务书。
- 当前落点：三场景动画、真 3D/2.5D/2D 表现、路径运动、确定性时钟和逐帧媒体链已建立；本版本主线是“动画设计→参数化制作→运动与镜头优化→逐帧渲染→媒体导出”。
- 目标归宿：初中物理动画设计、制作、渲染与优化工具；交互播放器和离线包只作为预览/发布辅助。
- 边界：不自行发明 WebGL 引擎、物理计算引擎、完整 Blender 或通用视频编辑器；非目标清单见 `docs/00`。

## A. 仓库事实与模块边界
- domain_invariants：下列条目即本仓领域不变量，实现细节以当前代码与测试为准。
- `references/`、`rheostat/`、既有原型、课件与评审记录是用户原始资料，只读；完整性以 `CONTENTS_AND_SHA256.json` 与 `references/rheostat-v2-full/SHA256_manifest.csv` 为准。视觉概念图只作风格交流，不作接线、尺寸或模型拓扑依据。
- 分层与目录以 `docs/02` 为准：physics-core / scene-runtime / teaching-timeline / render-2d / render-3d / presentation-ui / asset-pipeline / export；增量创建，先跑通最小闭环，不一次生成空包。
- 物理公式只在一处实现：UI 与 shader 不得重复计算，统一由 physics-core 返回规范化中间状态；教学时钟与物理时钟双时钟分离，映射写入场景元数据。
- 变阻器同时保留“端子对有效路径模型”和“通电电流模型”；六种端子对按单一串联回路处理，额外外部跳线形成的并联拓扑不在首发六接法内，不得静默混用。
- 动画镜头必须遵循“设计意图/分镜 → 真实关键帧 → 人工批准 → animatic → 运动/镜头优化 → 正式媒体”；未批准或已失效的关键帧不得作为成片依据。
- 电阻丝是三维连续螺旋，网格、动态红色段、小人、光点、滑片触点由同一参数化轨迹与接法规则驱动；弧长按数值采样或解析几何求得，不得把轴向长度当作导线长度。
- 红色高亮表示教学路径/有效电阻，不是物理发热发红；小人只是路径追踪隐喻，不等同电子速度。
- 模型与渲染/交互/教学时间轴分离；单位与近似条件明确；确定性回放必须可测试；模型参数与场景 Schema 版本化。
- 可选离线预览包不调用 CDN；开发期可安装依赖，交付包包含必要本地资源。
- 四格总结显示同一滑片位置下的四个代表接法（A+C / B+C / A+B / C+D）与红色有效电阻丝，共用一个同步控制；A+D、B+D 与对应代表接法物理等效，页面必须声明该等效性。四格采用**二维同源示意**（`src/scenes/WireDiagram.tsx`，与三维共用同一 `calculateRheostat` 状态），以比较清晰和排版稳定为先；人物、流动光点、灯泡和公式不常驻。

## B. 执行与风险边界
- 以动画镜头为单位推进：科学意图 → 资产/几何 → 实际画面 → 运动/路径 → 逐帧媒体。交互播放器服务于动画检查，不得反客为主。
- 未经必要性论证不新增 npm 库、编译器、框架、微服务或复杂 monorepo；新增依赖注明版本、许可证与替代方案；复杂新依赖先做小规模 proof-of-concept。
- TypeScript strict、可读命名、核心物理逻辑纯函数、明确场景合同、GPU 资源可靠释放与复用、合理错误状态。
- 任务不受阻时推进到当前任务书完成点；不得擅自把后续阶段视为已完成；无关功能不顺带开发。
- 文档与代码持续同步；重要架构变化补写 ADR 至 `docs/09`。
- 终端记录不得包含 API Key、访问令牌或用户敏感文件路径内容。

## C. 门禁、证据与回滚
- minimum gates：按变更面取最低充分层级；以仓库当前真实脚本为准，未建立的门禁不得假报已执行。
- 工程基线（T00 之后）：`pnpm lint`、`pnpm typecheck`、`pnpm test`；涉场景构建或模型改动加 `pnpm build`、`pnpm test:e2e`、`pnpm validate:model`；涉及成片加 `pnpm export:media`；仅在明确要发布离线包时再加 `pnpm package:offline` 与解压目录验收。
- 核心验收以 `docs/05` 为准：G0 科学意图/分镜、G1 资产、G2 实际渲染、G3 运动/镜头、G4 物理、G5 动画构图与节奏、G7 媒体可复现。G6 仅作开发环境性能诊断，不强制教室 GPU；真实课堂、触控、投影和学习效果为可选外部反馈。
- 默认汇报聚焦动画设计、制作、运动和媒体质量；不重复展示已通过的浏览器细节或离线包验收，除非本次变更触及该边界或用户明确询问。
- 离线预览包冻结为可选副产物。未明确要求打包/分发时，不扩展启动器、设备矩阵、课堂部署或真实环境验收。
- 物理正确性按 `examples/rheostat_golden_cases.json` 自动测试 58 条语义用例（静态 42 + 非法输入 12 + 切换序列 4），另有通电回路、资产、场景合同和路径测试；测试总数不等于 58 条黄金用例数。
- 反误报：软件渲染/2D 备用图、AI 生成图、压缩包校验通过均不能替代实际动画运行证据；截图与成片必须实测。
- 证据按 `evidence-template/RELEASE_EVIDENCE_TEMPLATE.md` 输出：变更文件、命令与退出码、测试报告、截图路径、自动化结果、手工设备检查、未解决问题、下一任务。
- 状态只用 VERIFIED / PARTIAL / BLOCKED / NOT STARTED；证据不足不得填 VERIFIED。当前路线以动画、资产、渲染、时间轴和媒体门禁为主线；课堂现场证据不足时只影响可选集成任务，不阻断动画制作阶段。

## D. Git 与回滚
- rollback：本节即回滚入口。T00 建仓后 baseline=`main`；回滚只撤销本任务切片。`references/`、`rheostat/` 等用户原始资料不在任何回滚或清理范围内。
- `references/`、`rheostat/` 等用户原始资料不在任何回滚或清理范围内；任何任务不得删除、覆盖或强推。
