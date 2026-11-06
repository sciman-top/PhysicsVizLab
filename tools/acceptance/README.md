# tools/acceptance — 真机验收 harness

一条命令在本机真实浏览器（Edge/Chrome，有头模式优先）中跑构建产物，产出 G2/G6 所需的机器证据。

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
| 1 | 其他失败 | 构建/浏览器/页面问题，看控制台 |

## 边界（反误报声明）
- 采不到的指标如实标 n/a（显存需 G6 时用 GPU 任务管理器人工补记；`performance.memory` 仅 Chromium）。
- 页面为程序化占位模型时，本报告**不构成 G1/G2 通过**；正式 G2 证据 = 本 harness 输出 + T02 真实 GLB + QA 独立审查。
- 浏览器启动顺序：Edge 有头 → Chrome 有头 → Chromium 有头 → Chromium 无头；实际使用哪个记录在 `gpu-info.json.launchLabel`。无 GPU 环境跑本 harness 会得到诚实的 exit 2 BLOCKED 证据（这正是它在沙箱中的预期行为）。
