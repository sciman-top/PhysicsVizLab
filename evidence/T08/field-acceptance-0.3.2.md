# 受控实战验收（0.3.2）— 解压包 + 断网 + 课堂全流程

> 历史可选项：项目核心已收缩为动画设计、制作与媒体输出（ADR-020）。本报告只证明预览包可用，不再要求真实课堂复验。
> 本报告引用的原始截图已于 2026-12-05 归档至本机 `_external/evidence-archive-20261205/evidence/T08/`（ZIP 归档于 `_external/releases-archive/`）。

- 日期：2026-11-07（Asia/Shanghai）
- 对象：`deliverables/releases/rheostat-0.3.2.zip`
- 性质：**受控自动化实战验收**（真实构建产物 → 真实 ZIP → 全新解压目录 → 本地 launcher → 断网路由阻断 → 真实 Edge 浏览器驱动）
- 边界：这**不是**真实课堂机的物理验收。目标核显（UHD 630 级）、真实投影/触屏、学习效果已按 ADR-020 移出当前动画核心门禁；本文件只记录受控预览包回归。

## 与“模拟”的区别

本条链路没有使用 dev server、没有使用内存模拟、没有跳过打包步骤。每一步都是交付物本身：

```
pnpm build → dist/ → package-offline.ps1 → ZIP + SHA256 → Expand-Archive 到全新目录
→ 启动该目录内的 launcher.ps1（127.0.0.1 本地 HTTP）
→ Playwright 真实 Edge，route 层阻断全部非本地请求
```

## 执行记录

| 项 | 值 |
|---|---|
| 版本 | 0.3.2 |
| ZIP | `deliverables/releases/rheostat-0.3.2.zip` |
| ZIP SHA256（声明） | `1dd18eae58bba984fb7d718a4617ac4b058a4aa1637fdd59705fb8a436c97d5e` |
| ZIP SHA256（实测） | 同上，**一致** |
| release-manifest.json | version=0.3.2，entrypoint=`启动课堂演示.cmd`，14 个文件带独立 SHA256 |
| 解压目录 | `deliverables/qa/rheostat-0.3.2-extracted/rheostat-0.3.2/`（全新，非开发目录复用） |
| 浏览器 | 已安装 Microsoft Edge（Playwright `channel: msedge`，有头能力） |
| 外网 | `page.route` 阻断并断言，结果 `externalRequests: []` |
| 控制台 | `consoleErrors: []` |
| 入口命令 | `pnpm test:offline`（自动选最新 ZIP） |

## 验收结果

### 第一轮：包可运行（G7 底线）

`check-offline-package.mjs`：`backend=webgl2`、`modelLoaded=true`、`modelName=Rheostat_GLB`、`meshCount=18`、`pixelEvidence=drawn`、零外部请求、零错误。

### 第二轮：课堂控件在包内真实可用（本轮新增）

`check-offline-controls.mjs`，7/7 PASS：

| # | 检查 | 结果 | 证据 |
|---|---|---|---|
| 1 | 全屏（PRD F07, P0） | PASS | 真实点击进入 `document.fullscreenElement`，再退出；`entered=true, exited=true` |
| 2 | 水印三行（docs/01） | PASS | 三行原文可见，取消勾选后消失，重新勾选后恢复 |
| 3 | 键盘可达（docs/04） | PASS | ArrowRight 4.0→4.5 s，ArrowLeft 回 4.0 s，Space 播放/暂停 |
| 4 | 教学时钟状态重建（F05） | PASS | t=6 → 11 → 6 后焦耳热回到 `12.0 J`，与首次完全一致 |
| 5 | 焦耳热 I/R 参数化（F02） | PASS | t=10 s，R 2→4 Ω，Q 20.0 → 40.0 J |
| 6 | 变阻器触点同步（G3） | PASS | p=0.25 / 0.75 均保持 `drawn` 且 coverage > 0 |
| 7 | 四格与迁移挑战 | PASS | 4 张卡、等效性声明存在、挑战判定“判断正确” |

截图：`evidence/T08/offline-controls.png`（1920×1080，含全屏按钮、水印开关、右下角三行水印）、`evidence/T08/offline-fullscreen.png`。

## 本轮实战验收抓到的真实问题

**首次运行 6/7，`变阻器触点同步` 失败**：`p=0.25: render evidence null`。

- 根因：我的检查脚本在切换到变阻器后立刻读取 `data-render-evidence`，但切场景会重新挂载 `HelixCanvas`，GLB 尚未加载完成时该属性还不存在——**是检查脚本的竞态，不是产品缺陷**。
- 处置：改为显式等待 `data-model-loaded=true` 且 `data-render-evidence` 非 null，并追加 `data-evidence-coverage > 0` 断言。
- 复跑结果：7/7 PASS。

这条记录保留下来，因为它正是“模拟验收”最容易掩盖的东西：断言写得不对时，失败会被当成产品问题，或更糟——被写成 PASS。

## 与 G 关卡的对应

| 关卡 | 本条能证明 | 本条不能证明 |
|---|---|---|
| G2 浏览器 GPU 渲染 | 真实 Edge + WebGL2 + 真实 GLB + 非背景像素（新判据） | 目标核显 UHD 630 表现 |
| G5 触屏/教学 | 全屏、键盘、四格、挑战、预测/验证在包内可用 | 真实触屏手势、后排投影可读性 |
| G7 离线发布 | ZIP 校验、全新解压、断网、零 CDN、首帧可见 | 全新 Windows 用户账户、真实教室网络策略 |
| G6 性能 | 未在本轮测量 | 全部（`--mode g6` 需在目标机执行） |
| 教学有效性 | 未在本轮验证 | 全部 |

## 回滚

- 本轮只新增 `tools/acceptance/check-offline-controls.mjs`、`evidence/T08/field-acceptance-0.3.2.md` 与两张截图，并让 `run-offline-package.ps1` 串联调用。
- 回滚：删除该脚本与证据文件，还原 `run-offline-package.ps1` 的单轮调用；已发布的 0.3.2 包不受影响（可保留或删除 zip，磁盘解压目录在 gitignore 内）。
