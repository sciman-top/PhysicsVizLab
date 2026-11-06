# PhysicsVizLab · AI 开发交接包 V1.0

**定位**：交给 ChatGPT Desktop / Codex / Claude Code 等编码代理的**工作协议与任务书**；不是已经建成的软件，也不是已运行的 3D 模型。

## 当前工程状态（2026-11-06）

T00 工程基线已建立：根目录现在包含 Vite + React + TypeScript strict 播放器、pnpm 锁文件、纯函数变阻器计算核心、场景生命周期基线、Vitest 单测和 Playwright 浏览器验收。当前页面是明确标注的 2D 占位场景，不能作为真 3D 或 GPU 验收证据。T02/T03 的 Blender/GLB 和真实 WebGL2 证据仍未开始，详见 `evidence/T00/report.md`。

## 五分钟启动
1. 将此包解压到一个独立的工作目录，比如 `D:\CODE\PhysicsVizLab`；保留 `AGENTS.md` 在仓库根目录。
2. 将本包中的 `references/` 作为只读来源；不要把两份原始 HTML 当作现代工程源代码直接覆盖。
3. 在 ChatGPT Desktop / Codex 打开该目录，将 `prompts/00_总控启动提示词.md` 的全文作为第一条任务发送。
4. AI 必须先盘点资料并建立项目，按 `tasks/` 执行，**不得跳过真实 GPU 渲染验收**。
5. 如有原始 `rheostat_v2_full_with_sources.zip`，可另行解压到 `references/rheostat-v2-full/`；其中视频、课件及大图不包含在本轻量包内。

## 交付中的文件
- `AGENTS.md`：对整个仓库有效的最高优先级代理规则（用户对话与组织规则优先）。
- `docs/00~11`：PRD、架构、教学与科学审查、3D 资产标准、UI、QA、路线图、许可、AI 协作及 ADR。
- `tasks/T00~T08`：从初始化到课堂发布的独立任务书，每项带交付物与完成判据。
- `prompts/`：总控、3D 专项、二维迁移、独立 QA、视频等可复制指令。
- `schemas/scene.schema.json`：最小可扩展场景元数据 schema。
- `examples/rheostat_golden_cases.json`：六接法 × 多个滑片位置的物理测试基准。
- `references/legacy/`：两份既有 HTML 原型（只读）。
- `references/rheostat/`：少量原始实物/结构工程图与旧版审查报告。
- `evidence-template/`：验收证据模板。

## 推荐的工作方式
**先 G0→G1→G2，再开发完整控制台**。同时可以独立启动 2D 原型迁移，但不要让 2D 备用渲染冒充通过 3D 首帧。

**单一“完成”定义：**代码 + 实物可视/可运行 + 物理验证 + 浏览器/GPU 证据 + 离线验收。缺任一必要条件则标记未完成或阻塞。

## 素材出处
用户已有三类案例：直流电动机、焦耳定律电流热效应、滑动变阻器。视觉概念图仅供风格交流，不得作为准确接线、尺寸或模型拓扑依据。
