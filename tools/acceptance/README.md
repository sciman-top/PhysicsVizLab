# tools/acceptance — 开发环境渲染诊断 harness

一条命令在开发机真实浏览器中跑构建产物，主要用于发现 WebGL/GLB/资源释放问题。它不是核心动画质量指标，也不承担教室设备认证。

## 用法
```powershell
pnpm build                       # 先有构建产物
node tools/acceptance/run-g2-acceptance.mjs                # G2 冒烟：GPU 信息+截图+fps(10s)
node tools/acceptance/run-g2-acceptance.mjs --mode g6 --seconds 30   # G6：30s 帧率+内存
```
输出：`evidence/T03/acceptance-<时间戳>/`（G2）或 `evidence/T08/acceptance-<时间戳>/`（G6）：`report.md`、`gpu-info.json`、整页与 canvas 截图。

## 退出码与判定
| 码 | 判定 | 含义 |
|---|---|---|
| 0 | REAL_GPU | 真硬件 GPU + WebGL2，渲染证据可用于 G2（仍需 T02 真资产 + QA 审查） |
| 2 | SOFTWARE_RENDERER | SwiftShader/llvmpipe 等软件渲染——**BLOCKED，不得作为 G2 证据**（docs/05 反误报） |
| 3 | NO_WEBGL2 | 无 WebGL2 |
| 4 | MODEL_NOT_RENDERED | GLB 未加载或页面采样无非空像素——不得作为 G2 证据 |
| 1 | 其他失败 | 构建/浏览器/页面问题，看控制台 |

## 边界（反误报声明）
- 采不到的指标如实标 n/a（显存需 G6 时用 GPU 任务管理器人工补记；`performance.memory` 仅 Chromium）。
- 当前 harness 会等待 `data-model-loaded=true`、`data-render-evidence=drawn`，并保存初始/旋转画面。它证明开发机上的实际渲染，不要求进一步做课堂机复验。
- 浏览器启动顺序：Edge 有头 → Chrome 有头 → Chromium 有头 → Chromium 无头；实际使用哪个记录在 `gpu-info.json.launchLabel`。无 GPU 环境跑本 harness 会得到诚实的 exit 2 BLOCKED 证据（这正是它在沙箱中的预期行为）。
