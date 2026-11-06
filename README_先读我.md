# PhysicsVizLab · 物理可视化实验室

当前版本：`0.2.7`（2026-11-07）

这是面向初中物理课堂的离线教学场景播放器原型。当前包含：滑动变阻器真 3D、焦耳热确定性二维场景、直流电动机 2.5D 场景；变阻器具备连续电阻丝、有效路径高亮、光点/小人追踪、六接法、四格比较和最大阻值挑战。

## 当前已验证

- Blender 4.5.9 LTS 可从 `tools/blender/build_rheostat.py` 重建 `.blend` 与 `.glb`。
- 官方 Khronos glTF Validator：0 error、0 warning、0 info。
- Chromium、Chrome、Edge 三种浏览器项目通过真实 WebGL2、GLB 加载、非空像素、路径追踪与课堂交互 e2e。
- 解压后的离线包在 Edge 中阻断外网后运行，无外部请求、无 console/page error；入口为 `启动课堂演示.cmd`。

详细证据见 `evidence/T01`、`T02`、`T03`、`T06`、`T08`。目标最低配课堂 GPU、真实课堂学习效果和独立 QA 签署仍需外部验收。

## 启动开发

```powershell
corepack pnpm install --frozen-lockfile
corepack pnpm dev
```

工程门禁：

```powershell
corepack pnpm lint
corepack pnpm typecheck
corepack pnpm test
corepack pnpm build
corepack pnpm test:e2e
corepack pnpm validate:model
```

重新生成变阻器资产：

```powershell
pwsh -NoProfile -File tools\blender\build_rheostat.ps1
corepack pnpm validate:model
```

构建并验收离线课堂包：

```powershell
pwsh -NoProfile -File tools\package-offline.ps1 -Version 0.2.8
pwsh -NoProfile -File tools\acceptance\run-offline-package.ps1
```

## 目录

- `src/domain/`：纯函数物理与教学状态。
- `scenes/`：场景合同与实际课堂流程。
- `assets/models/`：Blender 源、GLB、导出参数与稳定节点名称。
- `tools/blender/`：资产构建与环境预检。
- `tools/acceptance/`：真实 GPU、多浏览器与解压包验收。
- `deliverables/releases/`：版本化离线课堂 ZIP、SHA256、回滚对象。
- `docs/` 与 `tasks/`：产品、科学、工程和验收真源。
- `references/`：用户原始资料，只读。

## 科学边界

模型是教学参数化装置，不是特定摄影实物的计量级复刻。当前六种端子对按理想均匀线圈、单一串联回路和低阻金属杆近似；红色表示被选择的有效路径，不代表发热；小人与光点不代表电子漂移速度；C+D 直通不得当作可安全接电源的正常调阻方式。
