# T03/T04 程序化 WebGL 螺旋样机证据

日期：2026-11-07（Asia/Shanghai）

## 已完成

- 使用 Three.js `WebGLRenderer` 在构建产物中创建真实 WebGL canvas。
- 使用同一 `helixPoint(u)` 参数化中心线生成完整螺旋和有效红色区间。
- 支持指针拖拽旋转和“复位视角”；相机操作只改变视图状态，不触碰物理状态。
- 滑片位置和六接法物理状态继续由 `calculateRheostat` 产生；AB、CD、AP、BP 的高亮区间随状态更新。
- 场景销毁时释放几何、材质、renderer 与动画帧；渲染初始化失败会显示 `WebGL2 ERROR`。
- 生产预览通过 Playwright，包含页面可见性、滑片交互、console/pageerror、外网请求阻断和离线重载检查。

## 证据

- `evidence/T00-baseline.png`：真实浏览器构建产物截图，可见空间螺旋、透明支撑筒、红色有效段和 `WebGL2 READY`。
- 主机图形适配器：NVIDIA GeForce GTX 1650 SUPER；驱动 `32.0.16.1656`；显存报告约 4 GB。
- 浏览器自动化：Playwright Chromium 156.0.8078.4（Playwright v1.64.1）。

## 命令结果

| 命令 | 结果 |
|---|---|
| `pnpm typecheck` | 0，通过 |
| `pnpm lint` | 0，通过（当前以 strict 类型检查为门禁） |
| `pnpm test` | 0，通过，59 个断言 |
| `pnpm build` | 0，通过；包含 Three.js 构建产物 |
| `pnpm test:e2e` | 0，通过，2 个 Chromium 测试 |

## 验收状态

- T03：**PARTIAL**。浏览器 canvas、可见空间螺旋、状态诊断和真实主机 GPU 信息已具备；尚未在 Chrome 与 Edge 两个目标浏览器完成多机位人工截图，也没有通过 WebGL debug 扩展确认硬件加速路径。
- T04：**PARTIAL**。当前已验证同源参数化路径、有效段切换和相机手动旋转/复位；小人、光点、触点吸附、透视显影和弧长跟随尚未完成。
- G1：**BLOCKED**。本机未发现 Blender，仓库仍没有可检查的 `.blend`/`.glb`；程序化线条样机不能替代 Blender 资产门禁。
- G2：**PARTIAL**。真实 WebGL renderer 和可见模型像素已在 Playwright Chromium 中通过；目标浏览器双通道和人工 GPU 证据仍缺失。
- G3：**PARTIAL**。红色有效段与螺旋中心线共享参数；人物/光点和背面透视专项未完成。

## 风险与下一步

当前几何是教学验证用程序化线条，不能声称已经接近用户实物材质、端点、滑片或 Blender 拓扑。下一步继续完成：弧长查找表与触点、相机旋转/复位、路径追踪状态；同时保留 Blender 缺失导致的 G1 BLOCKED。安装 Blender 或提供实物测量后再推进真实资产验收。
