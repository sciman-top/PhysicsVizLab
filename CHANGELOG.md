# Changelog

## Unreleased

- Trimmed `deliverables/releases/` to the latest `0.3.2` archive; older zips remain retrievable from git history.
- Removed the unused `SceneLifecycle` state machine; scene lifecycle is React-native (lazy = load, ErrorBoundary = error, unmount cleanup = dispose) and docs/02 now records that as fact.
- Added `src/domain/easing.ts` (pure, unit-tested) so shot easing is an explicit choice (docs/05 G3); default stays `linear` until the storyboard declares otherwise.
- docs alignment: PRD output rules match the 0.4 exporter (16:9 stage capture, 1:1 teaching duration from shots.json, opt-in palette GIF); docs/02 directory section reflects the real single-package layout and React-native lifecycle; M5 no longer lists performance as a gate; task write-scopes point at `src/render/`; AGENTS source-of-truth now includes dc-motor scene.json and the storyboard contract.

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
