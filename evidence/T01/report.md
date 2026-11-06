# T01 焦耳热二维迁移证据

日期：2026-11-07（Asia/Shanghai）

## 已完成

- 新增 `evaluateJoule(timeSeconds, seed, durationSeconds)` 纯函数；时间、种子和热效应因子可重复重建。
- 新增 Canvas 2D 场景，接入同一播放器的场景选择器；视觉粒子明确标注为 S1/S2 隐喻，不宣称电子散射精确模拟。
- 教学时间可拖动，默认 12 秒时序，Canvas 画面只由纯函数状态和固定种子驱动。

## 验证

- Vitest：3 个测试文件、64 个断言通过；焦耳热测试覆盖相同时间/种子一致、时长截断和非法时间。
- Playwright Chromium：3 个测试通过；焦耳热场景可切换、时间可交互、页面无 console/page error、无外部请求。
- `pnpm typecheck`、`pnpm build`：退出码 0。

## 状态

- T01：**PARTIAL**。确定性二维场景和播放器接入完成；与旧 HTML 的逐帧视觉对照、0/3/6/9/12 秒截图基线、MediaRecorder 实时录制和高质量逐帧导出尚未完成。
- G0：**PARTIAL**。隐喻级别与时间状态已声明；完整科学审核表和独立 QA 签署仍缺失。

## 未完成

旧原型中的 `Math.random()`、`Date.now()` 和实时 WebM 逻辑仍只存在于 `references/legacy/` 只读资料中，未被直接包装为交付代码。后续应先建立截图基线，再决定是否保留实时录制，并把逐帧导出放入 T07。

## 2026-11-07 更新

- STATUS: VERIFIED（T01 范围）
- `evaluateJoule` 已改为定量 `Q=I²Rt`；当前教学示例固定 I=1 A、R=2 Ω，12 s 时为 24 J。
- 已生成 Chromium/Chrome/Edge 三套 0/3/6/9/12 秒截图，共 15 张，位于本目录。
- T01 不包含逐帧 MP4；MediaRecorder 与 FFmpeg 制作链仍按 ADR-010 归 T07。
