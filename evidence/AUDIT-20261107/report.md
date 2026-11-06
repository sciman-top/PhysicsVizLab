# 审查建议落地证据（AUDIT-20261107）

- 日期：2026-11-07（Asia/Shanghai）
- 依据：`evidence/REVIEW-20261107-audit2` 对应审查结论（本轮对话），按“第 0 批 → 第 3 批”顺序连续执行
- 授权：用户明确授权“按推荐/建议连续自动修复和优化，直至完成所有任务”
- 范围：只改 `src/`、`tests/`、`tools/`、`docs/`、根配置；`references/`、`rheostat/` 未触碰

## 修改面

### 第 0 批 正确性（P0）

| # | 问题 | 修复 | 文件 |
|---|---|---|---|
| 0-1 | 可见像素判据假阳性：清屏色 `#07111f` 合计 55 > 阈值 24，只 `gl.clear()` 的空画布被判 16/16 drawn | 新增 `renderEvidence.ts`，改用“与清屏色的通道最大距离 > 20 且 ≥4/36 采样点” | `src/render/renderEvidence.ts`、`renderEvidence.test.ts`、`HelixCanvas.tsx` |
| 0-2 | `evaluateRheostatCircuit` 给 A+B 串了金属杆电阻（20.025 Ω），与同函数 `path=['A','B']` 及 docs/03 `R=Rmax` 矛盾 | `rodInCircuit = isAc \|\| isBc \|\| isCd`；补 A+B 与 C+D 拓扑断言 | `src/domain/rheostat-circuit.ts`、`rheostat-circuit.test.ts` |
| 0-3 | 无 ErrorBoundary：WebGL/驱动异常会使 React 整树崩溃，回到 V1/V1.1 白屏模式 | 新增可诊断兜底（原因、重试、重载、chrome://gpu 提示），按场景 key 隔离 | `src/ui/ErrorBoundary.tsx`、`ErrorBoundary.test.tsx`、`App.tsx`、`styles.css` |
| 0-4 | `package-offline.ps1` 默认版本硬编码 `0.2.0`，与应用版本不符；`.blend1` 与每版解压目录入库 | 版本改读 `package.json`；gitignore 加 `*.blend1`、`deliverables/releases/*/`，并 `git rm --cached` 94 个解压文件 + `rheostat.blend1`（磁盘文件保留） | `tools/package-offline.ps1`、`.gitignore` |

附加：`vitest.config.ts` 的 include 仅 `*.test.ts`，会静默跳过所有 `.test.tsx` 组件测试；已加入 `src/**/*.test.tsx`。

### 第 1 批 可信度（P0-G3 / 门禁）

| # | 问题 | 修复 | 文件 |
|---|---|---|---|
| 1-1 | 红色高亮终点取裸 `sliderP`，p=0.25/0.75 落在圆柱底部 `(y,z)=(-1.255,0)`，滑片物理上接触不到 | 新增 `contactU()` 吸附到顶部匝位 `u=k/turns`；滑片车厢同步吸附；半匝容差与回归断言 | `src/render/helix.ts`、`helix.test.ts`、`HelixCanvas.tsx` |
| 1-2 | e2e 同一代码三次不同结果（16/9/3 失败）：`reuseExistingServer` 复用收尾中的 preview → `ERR_CONNECTION_REFUSED`；`trace` 并发写 → `ENOENT *.trace`；固定端口与同机其它会话抢占用 | `reuseExistingServer:false`、`trace:'off'`、端口可用 `E2E_PORT` 覆盖、preview 端口由脚本传入 | `playwright.config.ts`、`package.json` |

### 第 2 批 架构回正（P1）

| # | 问题 | 修复 | 文件 |
|---|---|---|---|
| 2-1 | 三场景各写一套墙钟播放循环（rAF+delta、setInterval+0.05、仅滑块），`stateAt(t)` 无法断言，`SceneLifecycle` 零引用 | 新增纯函数教学时钟 + React hook，三场景全部改用；`advanceClock` 拒绝负 delta，hook 层对 rAF 帧起始时间戳 clamp | `src/runtime/teachingClock.ts`、`teachingClock.test.ts`、`useTeachingClock.ts`、三个 Lesson |
| 2-2 | `scene.json` 只被测试读取，UI 硬编码 `Rmax=20` 五处，合同不产生运行时约束 | 新增 `manifest.ts` 从真实 manifest 读默认值/量程/枚举；`R_MAX`、接法列表、滑块默认值、电机时长全部来自合同 | `src/scenes/manifest.ts`、`RheostatLesson.tsx`、`MotorLesson.tsx` |
| 2-3 | PRD F02「物理模型可参数化」在 UI 层未落地：焦耳热固定 I=1 A / R=2 Ω | 增加 I、R 滑块与播放/单步/复位/调速；画布与数值同源 | `JouleLesson.tsx`、`JouleCanvas.tsx` |

### 第 3 批 文档对齐

| # | 问题 | 修复 | 文件 |
|---|---|---|---|
| 3-1 | 四格文档写“四台实物”，实现是 SVG 示意 | 承认二维同源形态并写入约束与理由（ADR-017） | `AGENTS.md`、`docs/03` |
| 3-2 | 平台叙事与单案例证据的剪刀差 | 新增“定位口径（2026-11-07 校准）”，明确当前形态与冻结项 | `docs/00` |
| 3-3 | 本轮决策未记录 | 新增 ADR-015（教学时钟）、ADR-016（像素判据）、ADR-017（四格形态）、ADR-018（A+B 拓扑） | `docs/09` |
| 3-4 | 验收标准未含新判据 | G2 补像素判据、G3 补触点同步判据、G5 补时间轴判据 | `docs/05` |

## 命令与退出码（本次实测）

| 命令 | 结果 |
|---|---|
| `corepack pnpm lint` | exit 0 |
| `corepack pnpm typecheck` | exit 0 |
| `corepack pnpm test` | exit 0，10 files / 108 tests |
| `corepack pnpm build` | exit 0（RheostatLesson chunk 675 kB，three.js，已知并接受） |
| `corepack pnpm exec playwright test --workers=1 --trace=off --project=chromium --project=chrome --project=edge` | exit 0，33/33（11 tests × 3 browsers；本轮 fresh run） |
| `corepack pnpm validate:model` | exit 0，Khronos 0/0/0 |
| `corepack pnpm verify:integrity` | exit 0，326 条，stale 0 |

历史 e2e 修复前基线（同一代码、改动前配置）：16 失败 → 9 失败 → 3 失败；本轮稳定配置下 fresh run 为 33/33。

## 新增测试语义

- `renderEvidence.test.ts`：把旧判据写成回归断言（清屏色合计 55 > 24），防止退回绝对亮度判据；雾/地平面计背景；单亮点不足以判 drawn。
- `helix.test.ts`：`contactU` 吸附点 y=+radius、z=0；裸 `sliderP` 落在底部的回归断言；半匝偏差上界；非法 turns 抛错。
- `teachingClock.test.ts`：暂停/恢复/跳转往返后 `stateAt` 相等；到达终点停止；单步；变速不改位置；量化到微秒。
- `ErrorBoundary.test.tsx`：正常渲染与失败兜底（含原因文本、重试、重载）。
- `rheostat-circuit.test.ts`：A+B 不得含杆电阻、C+D 只有杆电阻。
- e2e 新增：`teaching clock rebuilds the same state after pause, resume and seek`、`Joule scene exposes current and resistance as real physics inputs`。

## 未完成 / 仍待外部条件

- G6 目标核显（UHD 630 级）实测、真实课堂机投影与触控、学习效果前测/后测：仍需真实硬件与真人，任何自动化不能替代。
- 单文件发行（替代 launcher）仅列入 `docs/09` 待决策，未做 PoC。
- CI 尚未建立；本轮门禁为本地实测。

## 补充：P1-4 剩余三项与受控实战验收（0.3.2）

审查 P1-4 列出的四项 PRD 缺失中，本轮补完剩余三项：

| # | PRD 要求 | 实现 | 文件 |
|---|---|---|---|
| 4-1 | F07 全屏（P0） | `useFullscreen`（标准 API + WebKit 回退，失败显式提示） | `src/ui/useFullscreen.ts`、`App.tsx` |
| 4-2 | docs/01 三行水印，默认显示、可切换、跨主题共享 | `useWatermark` + `Watermark`，原文逐字保留并加断言防改写 | `src/ui/Watermark.tsx`、`Watermark.test.tsx` |
| 4-3 | docs/04 键盘可达（Space 播放暂停、方向键调值、F 全屏） | `useKeyboardTransport`，显式排除表单控件避免双触发 | `src/ui/useKeyboardTransport.ts`、三个 Lesson |
| 4-4 | 白屏兜底 | 已于第 0 批完成 | `src/ui/ErrorBoundary.tsx` |

**受控实战验收（0.3.2）**：`pnpm test:offline` 现在两轮串联——先验证包可运行，再验证课堂控件在**解压后的包内**真实可用。7/7 PASS，详见 `evidence/T08/field-acceptance-0.3.2.md`。

首轮该验收 6/7，失败项 `变阻器触点同步: render evidence null` 经查为检查脚本竞态（切场景后 GLB 未加载完就读属性），已修正为显式等待并追加 coverage 断言，复跑 7/7。该记录保留，因其说明“断言写错”既能造成误判失败、也能造成误报通过。

**新增门禁**：`check-offline-controls.mjs` 已接入 `tools/acceptance/run-offline-package.ps1`，随 `pnpm test:offline` 自动执行。

## 回滚

- 本切片可按文件级撤销：删除新增文件（`renderEvidence.*`、`ErrorBoundary.*`、`teachingClock.*`、`useTeachingClock.ts`、`manifest.ts`）并将被改文件回退到 `6184f4d`。
- 第 0-4 的 `git rm --cached` 只解除跟踪，磁盘文件仍在；恢复用 `git add -f deliverables/releases/<version>/ assets/models/rheostat.blend1`。
- 无数据库、无外部服务、无 `references/` 变更，无需数据回滚。

> **后续范围修订（ADR-020）**：上文“仍待外部条件”中的真实课堂、目标核显、触控投影和学习效果不再是核心门禁。项目主线已收缩为动画设计、制作、渲染优化和媒体成品；本文作为历史审计记录保留。
