# T00 工程基线证据

日期：2026-11-06（Asia/Shanghai）

## 目标与范围

建立一个可见、可构建、可测试、无 CDN 依赖的最小播放器，并验证一个纯函数物理核心和场景生命周期基线。页面中的线圈是明确标注的 2D 占位画面，不承担 G1/G2 真 3D 验收。

## 实际变更

- `package.json` / `pnpm-lock.yaml`：锁定 Vite 8.3.6、React 19.3.1、TypeScript 7.0.2、Vitest 5.1.0、Playwright 1.64.1 等工具链。
- `src/domain/rheostat.ts`：六接法理想模型的纯函数和边界校验。
- `src/runtime/scene.ts`：`idle/loading/ready/error/disposed` 生命周期基线。
- `src/App.tsx`、`src/main.tsx`、`src/styles.css`：可见 T00 占位播放器。
- `src/domain/rheostat.test.ts`：六接法代表用例和非法输入测试。
- `tests/e2e/baseline.spec.ts`：浏览器可见性、交互、页面异常和截图测试。

## 实际命令与结果

| 命令 | 退出码 | 结果 |
|---|---:|---|
| `pnpm install --frozen-lockfile` | 0 | 依赖可按锁文件安装 |
| `pnpm typecheck` | 0 | TypeScript strict 通过 |
| `pnpm lint` | 0 | 当前基线以 strict 类型检查作为轻量 lint 门禁 |
| `pnpm test` | 0 | 1 个测试文件，7 个断言通过 |
| `pnpm build` | 0 | Vite 生产构建成功 |
| `pnpm test:e2e` | 0 | Chromium 页面测试通过，截图已生成 |

截图：`evidence/T00-baseline.png`

## 验收状态

- T00：**VERIFIED**（仓库工程基线范围内）
- G0：**PARTIAL**（变阻器代表公式已有测试；完整 30+ JSON 用例尚未接入 TypeScript 测试）
- G1：**NOT STARTED**（无 `.blend/.glb` 运行资产）
- G2：**NOT STARTED**（尚未加载真实模型并完成 WebGL2 多机位证据）
- G3：**NOT STARTED**
- G4：**PARTIAL**（前期资料包 42 组数学检查通过；应用尚未接入全部黄金用例）
- G5/G6/G7：**NOT STARTED**

## 未解决问题与回滚

真实模型尺寸、匝数、接点工艺和目标课堂 GPU 仍待核验。回滚入口是 T00 的 Git 提交；用户原始资料位于 `references/` 和 `references/rheostat-v2-full/`，不属于清理范围。

## 下一步

T02/T03 纵向样机：先产生可检查的最小 `.blend/.glb`，再用 Three.js WebGL2 在实际播放器中加载并记录多机位截图和设备信息。只有这条链通过后才扩展完整 3D 教学 UI。
