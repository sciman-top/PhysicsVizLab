# PhysicsVizLab · 理象工坊物理可视化实验室

[![CI](https://github.com/sciman-top/PhysicsVizLab/actions/workflows/ci.yml/badge.svg)](https://github.com/sciman-top/PhysicsVizLab/actions/workflows/ci.yml)

面向初中物理教学的**离线优先、代码/合同驱动** 3D/2D 交互可视化课件实验室（2D Canvas + Blender/Three.js 真 3D）。所有物理模型采用纯函数内核，支持 16:9 极简课堂舞台、断网单文件秒开与 PPT/WPS 无边框联动。

## 一线教师 3 步开箱使用

1. **获取离线合集**：前往本仓库 [Releases](https://github.com/sciman-top/PhysicsVizLab/releases) 下载最新 `PhysicsVizLab合集.zip`（或本机执行 `corepack pnpm build:deliverables` 一键构建）。
2. **断网直接授课**：解压后双击 `PhysicsVizLab合集/index.html` 打开轻量目录，或直接把 `<专题>/<中文名>（王耀强）.html` 拷进 U 盘单独分享（推荐 Chrome 80+ / Edge 浏览器，零外网请求）。
3. **教室大屏与 PPT 联动**：合集内附 `PPT联动工具/PPT无边框全屏启动器.cmd` 与《PPT 与 WPS 嵌入使用指南》，并支持键盘快捷键（`Space` 播放/暂停、`R` 复位视图/状态、`Esc` 关闭说明弹窗）。

> 现役课程由 `scenes/<topic>/<slug>/scene.json` 自动发现并生成，不在文档中手抄清单；详见 [deliverables/README.md](./deliverables/README.md)。

## 开发者快速上手

```bash
corepack pnpm install
corepack pnpm dev                 # 启动本地交互开发服务器
corepack pnpm build:deliverables  # 构建完整离线合集 deliverables/PhysicsVizLab合集/
corepack pnpm typecheck && corepack pnpm lint && corepack pnpm test
```

## 文档导航

- 完整制作流程与工程命令：[README_先读我.md](./README_先读我.md)
- 仓库规则与门禁约束：[AGENTS.md](./AGENTS.md)
- 项目章程与产品边界：[docs/00_项目章程.md](./docs/00_项目章程.md)
- 架构与核心决策演进：[docs/09_决策记录.md](./docs/09_决策记录.md)
- 物理勘误与参与贡献：[CONTRIBUTING.md](./CONTRIBUTING.md)

## 双层开源与内容许可 / Dual License

- **软件代码与工程工具链**：[MIT License](./LICENSE)
- **原创教学内容、3D 模型资产、铭牌贴图与交付画面**：**CC BY-NC-SA 4.0**，适用边界与署名说明见 [CONTENT_LICENSE.md](./CONTENT_LICENSE.md)（机器可读清单见 [REUSE.toml](./REUSE.toml)）

> **English Summary**: PhysicsVizLab is an offline-first, contract-driven 3D/2D interactive physics visualization lab for junior-high physics education, built with React, TypeScript, Three.js, and Blender. Code and tooling are MIT-licensed; original educational content and 3D assets are licensed under CC BY-NC-SA 4.0.
