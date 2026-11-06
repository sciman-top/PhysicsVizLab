# AGENTS.md — PhysicsVizLab
**项目契约**: 2.0
**全局规则复核**: 9.93
**最后更新**: 2026-11-07

本文件适用于仓库根目录及其所有子目录；子目录局部规范只可收紧、不得放松安全与验收要求。

## 1. 当前落点与目标归宿
- source of truth：`docs/00~11`、`tasks/T00~T08`、`schemas/scene.schema.json`、`examples/rheostat_golden_cases.json`、`scenes/electricity/rheostat/scene.json`、`assets/models/rheostat.source.json`。
- entrypoint：`package.json` 的 `dev/build/typecheck/test/test:e2e/validate:model/package:offline/test:offline`；Windows 课堂包入口为发行目录中的 `启动课堂演示.cmd`。每项工作先读 `README_先读我.md`、`docs/00`、`docs/02`、`docs/05` 与当前任务书。
- 当前落点：变阻器真 3D、焦耳热二维、电动机 2.5D、路径/四格/挑战与逐帧媒体链已建立，0.3.2 三场景离线课堂包通过解压验收；“已建”不等于目标课堂硬件、真实课堂与独立人工 QA 已验收。
- 目标归宿：初中物理教学仿真生产平台（Canvas/SVG 2D、2.5D、Blender+Three.js 真 3D、教学时间轴、离线课堂播放器、可复现媒体导出），按 `docs/06` 路线图逐阶段验收推进。
- 边界：不自行发明 WebGL 引擎、物理计算引擎、完整 Blender 或通用视频编辑器；非目标清单见 `docs/00`。

## A. 仓库事实与模块边界
- domain_invariants：下列条目即本仓领域不变量，实现细节以当前代码与测试为准。
- `references/`、`rheostat/`、既有原型、课件与评审记录是用户原始资料，只读；完整性以 `CONTENTS_AND_SHA256.json` 与 `references/rheostat-v2-full/SHA256_manifest.csv` 为准。视觉概念图只作风格交流，不作接线、尺寸或模型拓扑依据。
- 分层与目录以 `docs/02` 为准：physics-core / scene-runtime / teaching-timeline / render-2d / render-3d / presentation-ui / asset-pipeline / export；增量创建，先跑通最小闭环，不一次生成空包。
- 物理公式只在一处实现：UI 与 shader 不得重复计算，统一由 physics-core 返回规范化中间状态；教学时钟与物理时钟双时钟分离，映射写入场景元数据。
- 变阻器同时保留“端子对有效路径模型”和“通电电流模型”；六种端子对按单一串联回路处理，额外外部跳线形成的并联拓扑不在首发六接法内，不得静默混用。
- 电阻丝是三维连续螺旋，网格、动态红色段、小人、光点、滑片触点由同一参数化轨迹与接法规则驱动；弧长按数值采样或解析几何求得，不得把轴向长度当作导线长度。
- 红色高亮表示教学路径/有效电阻，不是物理发热发红；小人只是路径追踪隐喻，不等同电子速度。
- 模型与渲染/交互/教学时间轴分离；单位与近似条件明确；确定性回放必须可测试；模型参数与场景 Schema 版本化。
- 离线课堂包不调用 CDN；开发期可安装依赖，交付包包含必要本地资源。
- 四格总结显示同一滑片位置下的四个代表接法（A+C / B+C / A+B / C+D）与红色有效电阻丝，共用一个同步控制；A+D、B+D 与对应代表接法物理等效，页面必须声明该等效性。四格的实现形态是**二维同源示意**（`src/scenes/WireDiagram.tsx`，与三维共用同一 `calculateRheostat` 状态），不是四台三维实物——单机四个 WebGL 上下文超出目标核显预算；改变该取舍须先有 G6 实测数据。人物、流动光点、灯泡和公式均不常驻。

## B. 执行与风险边界
- 先 G0→G1→G2 再开发完整控制台；可独立启动 2D 原型迁移，但 2D 应急画面必须明确标记，不得冒充 3D 验收。
- 未经必要性论证不新增 npm 库、编译器、框架、微服务或复杂 monorepo；新增依赖注明版本、许可证与替代方案；复杂新依赖先做小规模 proof-of-concept。
- TypeScript strict、可读命名、核心物理逻辑纯函数、明确场景合同、GPU 资源可靠释放与复用、合理错误状态。
- 任务不受阻时推进到当前任务书完成点；不得擅自把后续阶段视为已完成；无关功能不顺带开发。
- 文档与代码持续同步；重要架构变化补写 ADR 至 `docs/09`。
- 终端记录不得包含 API Key、访问令牌或用户敏感文件路径内容。

## C. 门禁、证据与回滚
- minimum gates：按变更面取最低充分层级；以仓库当前真实脚本为准，未建立的门禁不得假报已执行。
- 工程基线（T00 之后）：`pnpm lint`、`pnpm typecheck`、`pnpm test`；涉构建或发布加 `pnpm build`、`pnpm test:e2e`、`pnpm validate:model`；涉及成片加 `pnpm export:media`；课堂包发布再加 `pnpm package:offline` 与解压目录验收。
- 验收关卡 G0~G7 以 `docs/05` 为准。G1 真 3D 需可检查 `.blend`/`.glb` 与多角度证据；G2 需 WebGL2 真实 Chrome/Edge 截图、设备信息与可见模型像素——成功创建 WebGL 上下文不等于模型已渲染；无可用硬件标 G2 BLOCKED，不得声称通过。
- 物理正确性按 `examples/rheostat_golden_cases.json` 自动测试 58 条语义用例（静态 42 + 非法输入 12 + 切换序列 4），另有通电回路、资产、场景合同和路径测试；测试总数不等于 58 条黄金用例数。
- 反误报：软件渲染/2D 备用图、AI 生成图、压缩包校验通过均不能替代真实运行证据；截图必须实测。
- 证据按 `evidence-template/RELEASE_EVIDENCE_TEMPLATE.md` 输出：变更文件、命令与退出码、测试报告、截图路径、自动化结果、手工设备检查、未解决问题、下一任务。
- 状态只用 VERIFIED / PARTIAL / BLOCKED / NOT STARTED；证据不足不得填 VERIFIED；只有当前阶段验收通过才进入路线图下一阶段。

## D. Git 与回滚
- rollback：本节即回滚入口。T00 建仓后 baseline=`main`；回滚只撤销本任务切片。`references/`、`rheostat/` 等用户原始资料不在任何回滚或清理范围内。
- `references/`、`rheostat/` 等用户原始资料不在任何回滚或清理范围内；任何任务不得删除、覆盖或强推。
