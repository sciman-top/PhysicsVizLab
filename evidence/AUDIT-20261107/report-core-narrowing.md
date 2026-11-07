# 动画核心收缩与 Stage 重构证据（0.4）

- 日期：2026-11-07（Asia/Shanghai）
- 证据状态：历史收缩审计；当前门禁状态以 `evidence/storyboard/keyframe-*.json`、`evidence/storyboard/animatic-*.json` 和 `evidence/T07/media-export.json` 为准。
- 授权：用户要求“必须强化项目的核心，大砍非必要的无关要紧的部分”，并授权连续自动执行
- 范围：`src/`、`tools/`、`storyboard/`、`docs/`、根配置；`references/` 未触碰

## 一、核心发现：成片此前不是动画

抽取交付 MP4 的实际帧（`ffmpeg -vf select=eq(n\,30)`）后发现：

| 缺陷 | 证据 | 性质 |
|---|---|---|
| 成片含顶栏导航、场景页签、滑块、按钮、“课堂原型·离线”角标 | 抽帧可见 | **交付物性质错误**：是网页录屏，不是影片 |
| 成片含黄色焦点环 | 抽帧可见 | 交互残留被烧进成片 |
| 成片 2.0 s，教学内容时长 5 s / 12 s / 12 s | `60 帧 ÷ 30 fps` | 成片讲不完它要讲的课 |
| 关键帧 19/19 帧非 16:9（变阻器为 857×1085 竖版） | 实测 PNG 头 | 构图决策建立在观众看不到的画框上 |

根因：`export-all.mjs` 用 `page.screenshot()` 截整页，且帧数硬编码 60。

## 二、结构改造：Stage 成为唯一输出边界

新增 `src/ui/StageFrame.tsx`：

- `aspect-ratio: 16 / 9`，宽度由容器决定，**高度永不被内容撑开**；
- 水印在 stage **内部**，因此烧进成片，而不是浮在页面上；
- 内部不含任何交互控件；
- 是捕获路径唯一快照的元素。

`App` 新增 `?render=1&scene=&captureWidth=&captureHeight=` 渲染模式：该模式下只渲染舞台，不渲染工作台外壳。

三个场景重构为「舞台内 = 动画，舞台外 = 工作台控件」。

## 三、媒体链改造

`tools/media/export-all.mjs` + `tools/storyboard/runtime.mjs`：

| 项 | 改造前 | 改造后 |
|---|---|---|
| 捕获范围 | 整页 | `[data-testid=stage-frame]` |
| 分辨率 | 硬编码 1920×1080（但实际截到 1270×715） | 强制精确 1920×1080 并校验，不符即抛错 |
| 帧数 | 硬编码 60 | `durationSeconds × fps`，来自 `storyboard/shots.json` |
| 帧率/分辨率 | 不可配 | 由 `shots.json` 的 `profiles.media` 锁定为 1920×1080@30；Animatic/GIF profile 也版本化 |
| GIF | 5.6–6.0 MB | 12 fps + 128 色调色板量化 → 0.10–2.8 MB |
| 起始状态 | 依赖 UI 默认值 | `setup` 显式声明 |

`storyboard/shots.json` 成为镜头时长、初始状态、Stage 规格的唯一真源。

## 四、执行中抓到并修复的缺陷（全部为实测）

| # | 缺陷 | 根因 | 处置 |
|---|---|---|---|
| 1 | 早期曾尝试用 `--no-gate` 旁路门禁 | 旁路会把未审查画面误当成成片 | 当前入口已删除该旁路；未批准时正式导出保持 fail-closed，历史旁路样片不作定版证据 |
| 2 | 第 1 帧即 `Malformed value` | range `step=0.001`，`1/149=0.0067` 不是步长倍数；且 `export-all` 内联了一份未走共享层的 4 位小数实现 | 删除重复实现，统一走 `runtime.mjs` 的步长感知取整 |
| 3 | 150 帧全相同 | 帧目录未清理（原清理循环只 `statSync`，空操作），残留旧帧混入 | 改为 `rmSync` |
| 4 | ffmpeg 报 `height not divisible by 2 (1270x715)` | Stage 按 CSS 尺寸捕获，非交付分辨率 | 捕获前强制 stage 为精确交付尺寸并断言，另加 `scale=trunc(iw/2)*2` 兜底 |
| 5 | 成片是静止图（P=0.00，无红色段） | 依赖 UI 默认 `sliderP=0`，有效段长度为零 | `shots.json` 增加 `setup`，导出前显式应用 |
| 6 | “复位视角”按钮出现在成片里 | 按钮在 stage 内部 | 移出 stage |
| 7 | 底部说明被裁一半 | grid `1fr` 保留内在高度 | 改 `minmax(0, 1fr)` |
| 8 | 说明文字被水印压住 | 无右侧留白 | `padding-right: 26cqw` |
| 9 | Joule 公式文字被粒子遮挡、顶部参数重复 | 粒子全画布绘制 + 角标与画布内读数重复 | 画布改为保留页眉/页脚带，粒子裁剪进绘图区；删除重复行 |

## 五、收缩（删除的非核心部分）

| 删除 | 理由 |
|---|---|
| `src/ui/useFullscreen.ts` | 服务课堂投屏，动画制作不需要 |
| `src/ui/useKeyboardTransport.ts` | 同上 |
| `src/runtime/scene.ts`（`SceneLifecycle`） | 零引用死代码 |
| 全屏/键盘相关 e2e 与 CSS | 随功能删除 |

从主动工程面移除：`tools/package-offline.ps1`、`tools/acceptance/`、`packaging/`，以及 `package.json` 中对应入口。历史 `evidence/T08/` 与发行 ZIP 保留作背景，但不再参与当前构建或门禁。

## 六、验证（真实门禁）

| 命令 | 结果 |
|---|---|
| `pnpm lint` | exit 0 |
| `pnpm typecheck` | exit 0 |
| `pnpm test` | exit 0，**127 tests / 12 files** |
| `pnpm build` | exit 0 |
| `pnpm test:e2e` | exit 0，**27/27**（含“stage 精确 16:9 且无工作台控件”断言） |
| `pnpm export:media` | 当前 19 个关键帧/3 个 Animatic 未批准时应 exit 1，且不开始编码 |

### 成片实测（抽帧验证）

| 场景 | 帧数/时长 | 分辨率 | 内容校验 |
|---|---|---|---|
| rheostat | 150 / 5.0 s | 1920×1080 | P=0.72、14.40 Ω、红色有效段可见、说明与水印互不遮挡 |
| joule | 360 / 12.0 s | 1920×1080 | Q=16.0 J @ t=8.0 s、公式完整、粒子不遮字 |
| dc-motor | 360 / 12.0 s | 1920×1080 | θ/ω/τ 读数、B/I/F 箭头、2.5D 说明可见 |

三场景成片均**不含**导航、滑块、按钮、焦点环。

## 七、未完成 / 已知边界

1. **关键帧门禁尚未批准**：19 帧仍为 `pending`，因此正式 `pnpm export:media` 会 fail-closed，且不会覆盖现有候选媒体。这是设计意图——需作者逐帧审查后用 `storyboard/approve.mjs` 批准。
2. **当前输出 profile 已锁定**：正式媒体必须使用 `shots.json` 的 `profiles.media`；Animatic 与 GIF 的尺寸、帧率和色数也来自同一合同，避免批准 1920×1080 后用另一规格发布。
3. **GIF 体积**：joule / dc-motor 的 GIF 为 2.8 MB（12 s × 12 fps），rheostat 仅 0.10 MB。若需进一步压缩可降到 8 fps 或减小宽度。

## 九、当前架构复核依据

- Vite 静态构建：https://vite.dev/guide/static-deploy.html
- React 按需加载：https://react.dev/reference/react/lazy
- Three.js 与 GLTFLoader：https://threejs.org/docs/#manual/en/introduction/Creating-a-scene 、https://threejs.org/docs/#examples/en/loaders/GLTFLoader
- glTF 2.0 运行时资产规范：https://registry.khronos.org/glTF/specs/2.0/glTF-2.0.html
- Playwright 截图与浏览器版本：https://playwright.dev/docs/screenshots 、https://playwright.dev/docs/browsers
- FFmpeg image2/编码文档：https://ffmpeg.org/ffmpeg.html
- 备选方案定位：Remotion（React 视频编排）https://www.remotion.dev/docs/；Manim（Python 程序化数学动画）https://docs.manim.community/en/stable/；R3F（React Three.js renderer）https://r3f.docs.pmnd.rs/getting-started/introduction

这些资料支持当前收敛式重构：现有 GLB/Three.js Stage、Canvas/SVG 和人工关键帧门禁已经覆盖目标；暂不引入第二时间轴、第二渲染宿主、通用物理引擎或多包架构。

## 十、回滚

- 新增文件：`src/ui/StageFrame.tsx`、`storyboard/shots.json`、`storyboard/shots.schema.json`、`tools/storyboard/runtime.mjs`
- 主要改写：`tools/media/export-all.mjs`、`src/App.tsx`、三个 Lesson、`src/render/JouleCanvas.tsx`、`src/styles.css`
- 删除：`src/ui/useFullscreen.ts`、`src/ui/useKeyboardTransport.ts`、`src/runtime/scene.ts`
- 回滚到 `7b0ca21` 之前的动画前状态即可整体撤销本切片；`references/` 无变更。
