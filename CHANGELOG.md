# Changelog

## 0.5.0 — 2026-11-08 · 第三轮全面深审（ADR-033）

- **物理与教学缺陷**
  - 焦耳热：画面打印的每一项 Q = I²R·Δt 改用该段**已流逝**时间，并新增机器断言 `formula_sum_round`；此前段内帧会出现「Q = 6.0 J，公式算得 8.0 J」的自相矛盾。Q–t 曲线改为画到当前采样点，不再在 t=0 就画出整条未来曲线。
  - 电动机：库仑摩擦停转判定改为沿**当前转向**比较驱动转矩。此前反转电源/反转磁极后 `|drive| ≤ friction` 每过一次零速就判停，教学主张「反转电源即反转转向」在模型里不成立。新增 `dc-motor.behaviour.test.ts` 覆盖反转、无换向器、手动换接。
  - 变阻器：迁移挑战的正确答案曾与自己的反馈文案矛盾（A+C 被判「移到 B 端」却提示「P 到 A 越长」），现由 `activeSegment` 推导；四格「显示结论」改为逐格给出可核对的因果句。
  - 变阻器资产：`Upper_Rod` 连续整根穿过滑片本体，现拆为两根带让位间隙的短杆（`Upper_Rod` / `Upper_Rod_Right`），并同步 `rheostat.source.json`、Validator 合同与运行时节点校验。
- **结构收敛**
  - `rheostat-circuit.ts` 不再自带一份端子对拓扑：阻值、有效段、路径统一由 `rheostat.ts` 的单一 `TOPOLOGY` 表导出，新增 19 条一致性测试锁死。
  - 二维回路图删除「随阻值变暗的灯泡」：`calculateRheostat` 是纯端子对模型，从不计算串联分压；同时修正端子标注只写一份坐标、C/D 柱压住滑杆的几何错误。
  - `Watermark` 从 `ui/` 移到 `render/`，可见性存储移到 `runtime/`，`ui/StageFrame` 不再被渲染层反向依赖（原先形成 `render → ui → render` 环）。
- **门禁补强**
  - `shots.json` 新增 `anchors`：静帧必须声明在成片时间轴上的位置，且其自身进度必须与声明一致（一帧容差）。`storyboard:render` 现在会打印「在成片轨道上 / 仅供审查 / 与 shots.json 不同的 setup（未进入成片）」三类帧。
  - 场景状态改为经 `publishStageMetrics()` 发布快照，`data-*` 只作回退。此前断言读取的是 React 提交瞬间的 DOM，标题节点在水合/替换之间被读到「属性不存在」，正确的帧被判失败。
  - 字体子集语料新增 `storyboard/*.md`（661 → 766 码位），审查用语与画面用语同步更新时不再漏字。
  - `useTeachingClock` 重新起步时按 rAF 时间戳增量推进，标签页节流不再让教学时刻落后墙钟。
  - WebGL 帧循环改为资产就绪后启动（此前 GLB 下载全程空转渲染），`preserveDrawingBuffer` 只在 render-only 采样时开启。
- **大砍非必要面**
  - 移出仓库：13 个绕过 `stage-frame` 的单文件 HTML 课件与远程构建截图、5 份静态子代理提示词、3 段无法与 `SHA256_manifest.csv` 对账的旧视频（约 8.2 MB）。全部归档在本地 `_external/`（已 gitignore），Git 历史仍可恢复。
  - 删除 9 条死 CSS 选择器与 4 个未被任何渲染器使用的颜色令牌。

## 0.4.1 — 2026-11-07

- Fixed the four-panel/observe wire diagram drawing the default A+C connection as a C+D short circuit and B+D as A+D: terminal routing is now a strict per-terminal lookup (`terminalAnchors`), and the diagram's resistance/effective segment come from `calculateRheostat` instead of a re-implemented formula (ADR-032).
- Aligned the compact four-panel diagrams with the project contract: no bulb, battery, switch or formula line — the full teaching circuit stays in the observe stage only.
- Consolidated the storyboard pipeline: new `tools/storyboard/lib/` holds the single approval-state machine (6 states), a timeout-guarded subprocess runner, shared CLI parsing, frame statistics and the capture browser host; `export:media` now writes the BLOCKED marker on any post-gate crash.
- Made the filmstrip receipt truthful: the FFmpeg `select` filter and the reported indices derive from the same array, so first/last frames are actually sampled.
- Motor τ readout now uses the same `appliedTorque` as the integrator (includes Coulomb friction), so the displayed torque is the torque that drives the rotor (docs/05 G8).
- e2e: added four-panel terminal/bulb assertions, a 1920×1080 canonical-stage check, and moved debug screenshots to the ignored `test-results/` so runs stop polluting the tracked `evidence/` tree.
- Removed the unused `jsdom` devDependency; bumped `@playwright/test` to 1.65.0; corrected `engines` to `node >=22.18` (the pipeline imports `src/domain/*.ts` directly, which needs Node type stripping).
- Added missing `tokens.test.ts` (stage background mirror + canvas font contract) and dropped the dead `TYPE_SCALE`/`MONO_STACK` tokens and watermark re-export.

## 0.4.0 — 2026-11-07

- Made the canonical 16:9 Stage the only capture target for keyframes, Animatics and delivered media; removed full-page screenshots and the fixed 60-frame/2-second recipe.
- Added `storyboard/shots.json`, render-only mode, a Joule scene manifest and one `rheostat / joule / dc-motor` registry.
- Added Contact Sheets, 12 FPS Animatics, SHA256-bound approvals and a fail-closed media gate that re-renders current keyframes and Animatics before encoding.
- Removed classroom full screen and global keyboard transport from the core workflow; browser tests now protect the actual render/Stage boundary.
- Trimmed `deliverables/releases/` to the latest `0.3.2` archive; older zips remain retrievable from git history.
- Removed the unused `SceneLifecycle` state machine; scene lifecycle is React-native (lazy = load, ErrorBoundary = error, unmount cleanup = dispose) and docs/02 now records that as fact.
- Added `src/domain/easing.ts` (pure, unit-tested) so shot easing is an explicit choice (docs/05 G3); default stays `linear` until the storyboard declares otherwise.
- docs alignment: PRD output rules match the 0.4 exporter (16:9 stage capture, 1:1 teaching duration from shots.json, opt-in palette GIF); docs/02 directory section reflects the real single-package layout and React-native lifecycle; M5 no longer lists performance as a gate; task write-scopes point at `src/render/`; AGENTS source-of-truth now includes dc-motor scene.json and the storyboard contract.
- Locked `profiles.animatic`/`profiles.media` to explicit video encoder fields and `profiles.gif` to explicit palette fields in `storyboard/shots.schema.json`; the exporter now derives its report and ffprobe expectations from those profiles instead of stale hard-coded text.
- Clarified that persistent keyframe PNGs live under `storyboard/renders/`; full media PNG sequences are temporary `.tools/` cache files unless a separate delivery contract requests them. Added receipt/profile/state-isolation notes to the animation production record.
- Decoupled the Joule teaching timeline from the coarse 0.1 s UI step (`0.01 s` scene precision) so 12 FPS Animatics do not repeat quantized states; the workbench now starts from the shot plan's declared `setup.t`.
- Keyframe and Animatic approvals now bind the shot plan and storyboard contract digests in addition to image/video hashes; invalid motor `manualSwap=true` declarations fail before rendering instead of being silently ignored.
- Formal media export now refuses scene subsets before writing the global release marker; scene durations/setup are read from the shot plan, render-only watermark visibility is deterministic, and missing static assets return 404 instead of an HTML fallback.

## 0.3.2 — 2026-11-07

- Added the P0 classroom controls that were still missing from the PRD: full screen (F07), the three-line author watermark (docs/01) and keyboard transport (docs/04: Space play/pause, arrows single-step).
- Fixed the red path segment ending on the underside of the coil at p=0.25/0.75: the highlight and the slider carriage now snap to the top-of-coil turn the tongue can actually touch.
- Made the e2e gate reproducible: its own server per run, no trace-file contention, port overridable via `E2E_PORT`.
- Accepted the four-panel view as a 2D same-source diagram (ADR-017) and recorded the teaching clock, pixel evidence and A+B circuit decisions as ADR-015..018.

## 0.3.1 — 2026-11-07

- Added a diagnosable React error boundary so unexpected scene failures do not become a black screen.
- Strengthened G2 pixel evidence by measuring distance from the known WebGL clear colour instead of accepting the background as rendered content.
- Added regression tests for the false-positive pixel check and the UI fallback contract.
- Fixed an intermittent negative requestAnimationFrame delta in the shared teaching clock that could trigger the new error boundary in throttled Chrome/Edge tabs.
- Unified scene playback around a deterministic teaching clock with pause, seek, step, speed and reset semantics.
- Parameterized the Joule model controls and read rheostat and motor defaults from versioned scene manifests.
- Corrected the A+B ideal circuit resistance regression and added coverage for the C+D rod-only path.

## 0.3.0 — 2026-11-07

- Strengthened pixel evidence so a cleared background cannot pass as a rendered model.
- Added three-browser P=0/0.25/0.5/0.75/1 path captures and repeated scene-switch verification.
- Rebuilt the final offline classroom package from the frozen three-scene runtime.

## 0.2.9 — 2026-11-07

- Optimized the Three.js rendering path to update tracker positions without recreating meshes each frame.
- Verified repeated scene switching and the final three-scene offline package.

## 0.2.8 — 2026-11-07

- 发布元数据改为三场景离线课堂包，包含滑动变阻器、焦耳热和直流电动机。
- 更新启动说明和 release manifest 的场景清单。

## 0.2.7 — 2026-11-07

- Finalized the offline package verification with all three teaching scenes.
- Added the DC-motor 2.5D scene and deterministic MP4/GIF media export.

## 0.2.6 — 2026-11-07

- Included the DC-motor scene in the portable classroom package.
- Added a second offline acceptance screenshot for the motor scene.

## 0.2.4 — 2026-11-07

- Added explicit over-current warning using the documented 2 A teaching example.
- Kept the path tracker stable: red tube is rebuilt only when connection or P changes; tracker position updates without GPU object churn.
- Bundled third-party notices and project licensing status with the classroom release.

## 0.2.3 — 2026-11-07

- Added point/person path tracking, progress controls and x-ray display.
- Verified a freshly extracted offline package in Edge with all external requests blocked.

## 0.2.2 — 2026-11-07

- Added a real Blender-authored GLB and WebGL2 loader with visible-pixel evidence.
- Split lazy-loaded scenes; added Chrome, Edge and Chromium browser gates.

## 0.2.1 — 2026-11-07

- Added portable Windows offline launcher and immutable release manifest.

## 0.2.0 — 2026-11-07

- Established the predicate-first rheostat lesson, four-panel comparison and maximum-resistance challenge.
