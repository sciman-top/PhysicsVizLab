# 参与贡献与物理勘误指南（Contributing to PhysicsVizLab）

欢迎一线物理教师、物理教育研究者与开源工程师共同打磨 PhysicsVizLab！

## 1. 反馈物理科学性勘误或课堂使用建议（无需懂代码）

- 请直接使用仓库的 Issue 模板提交：
  - **物理科学性勘误**：说明课程名称、参数状态、观测现象以及对应的物理原理或教材依据；
  - **教学建议 / 新课需求**：说明目标知识点、对应学段与课堂高频难点。
- 项目定位边界请先阅读 [docs/00_项目章程.md](./docs/00_项目章程.md)（聚焦极简直观的离线交互演示课件，不做账号平台、不做题库/探究记录表、不采用生成式 AI 视频）。

## 2. 提交代码或 3D 资产改动

1. 阅读仓库根规则 [AGENTS.md](./AGENTS.md) 与 [docs/02_工程架构.md](./docs/02_工程架构.md)，遵守依赖方向 `ui/scenes -> render/runtime -> design/domain`。
2. 核心物理计算保持纯函数放置于 `src/domain/` 并补充单元测试。
3. 提交 PR 前请至少通过日常快车道校验：
   ```bash
   corepack pnpm typecheck
   corepack pnpm lint
   corepack pnpm test
   ```
   涉及中文画布文案时补跑 `corepack pnpm fonts:check`，涉及 3D GLB 或母件库时补跑 `corepack pnpm validate:models` / `corepack pnpm validate:lab-library`。

## 3. 许可约定

- 贡献的软件代码与工具脚本按根目录 [LICENSE](./LICENSE)（MIT）开源；
- 贡献的原创教学文案、3D 模型与视觉资产按 [CONTENT_LICENSE.md](./CONTENT_LICENSE.md)（CC BY-NC-SA 4.0）共享，并在 [REUSE.toml](./REUSE.toml) 保持归属清晰。
