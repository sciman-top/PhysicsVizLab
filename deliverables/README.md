# 交付物归宿

本目录只放**可由命令一键重建**的产物（全部 gitignored），确保任何交付文件都可追溯到当前源码与 `scenes/<topic>/<slug>/scene.json` 物理真源。

## 唯一主交付形态（ADR-044 / ADR-045 / ADR-057）

执行 `corepack pnpm build:deliverables` 后，构建管线自动扫描全部 `scenes/<topic>/<slug>/scene.json` 并发重建统一离线合集（具体课程清单以 `scenes/` 目录为准，不在文档中手抄）：

| 路径 | 性质 | 来源 |
|---|---|---|
| `PhysicsVizLab合集/index.html` | 轻量目录壳（按需 `<iframe>` 加载单课、切走即销毁释放显存） | `tools/media/build-catalog-pack.mjs` |
| `PhysicsVizLab合集/许可与校验/` | 随包许可文本（`LICENSE.txt` / `CC-BY-NC-SA-4.0.txt` / `CONTENT_LICENSE.md` / `THIRD_PARTY_NOTICES.md`）与 `BUILD_SHA256.json` 构建哈希回执 | `tools/media/build-catalog-pack.mjs` |
| `PhysicsVizLab合集/PPT联动工具/` | PowerPoint / WPS 零插件无边框全屏启动器（`PPT无边框全屏启动器.cmd`）与 `PPT与WPS嵌入使用指南.md`（含 URL 预设参数与 WebView2 页内嵌入说明，ADR-058） | `tools/media/build-catalog-pack.mjs` |
| `PhysicsVizLab合集/<专题>/<中文名>（王耀强）.html` | 独立 16:9 离线单课 HTML（2D 课自动树摇零 Three.js，3D 课按需内联自身压缩 GLB；可直接单独分享） | `tools/media/build-offline-html.mjs`（单课增量：`corepack pnpm build:scene <slug>`） |

> **历史交付与归档说明**：
> - 每次重建如有内容变化，上一版单课自动归档至本机 `_external/versions/<专题>/<动画名>/`；
> - 已退役的逐帧视频导出与分镜审批链、旧版参考素材均已归档至本机 `_external/`（详见 `docs/00_项目章程.md` 与 `docs/09_决策记录.md`）。

## 离线强制要求（由 `build-offline-html.mjs`、`verify:attribution` 与 `tests/e2e/offline-file.spec.ts` 机器核验）

1. **零外网依赖**：禁止任何公网 CDN；E2E 以 `file://` 加载并拦截全部 `http(s)` 请求后仍零报错运行。
2. **单一物理与资产真源**：每课 GLB 资产的路径、字节长度与 SHA-256 绑定于 `scenes/<topic>/<slug>/scene.json`，经 `corepack pnpm validate:models` 与单测双重校验。
3. **双核极速模式优先**：自动注入 `renderer=webkit` / `force-rendering` / `X-UA-Compatible` meta 标签。
4. **按需树摇与回执绑定**：2D 单课零 Three.js/GLB 字节；3D 单课仅内联自身压缩 GLB；每次构建同步刷新 `许可与校验/BUILD_SHA256.json`。
