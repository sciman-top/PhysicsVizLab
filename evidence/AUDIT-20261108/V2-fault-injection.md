# V2 故障注入验收（2026-11-08）

- 目的：证明门禁会**失败**，而不是假通过
- 方法：在独立副本 `%TEMP%\pvz-replay-ft` 中逐项注入故障，观察退出码与**失败理由是否准确**
- 主仓工作区未被任何注入触碰（见 V4 回归）

## 结果

| # | 注入 | 期望 | 实际 | 失败理由是否准确 |
|---|---|---|---|---|
| FT-1 | 用 `gltf-transform` 删除 GLB 节点 `Upper_Rod_Right`（文件仍完全合法） | `validate:model` = 1 | 1 | ✅ `[GLTF][ERROR] missing stable node(s): Upper_Rod_Right`，且 `errors=0 warnings=0`——**格式合法但资产合同不通过** |
| FT-1b | 同上，跑运行时 | `storyboard:render` = 1 | 1 | ⚠️ 首次为 `page.waitForFunction: Timeout`，理由错误（见"修复"） |
| FT-1c | 同上，修复后 | 1 | 1 | ✅ `evidence=error, modelLoaded=false, status="GLB ERROR: missing stable node(s) Upper_Rod_Right"` |
| FT-2 | 直接翻转已渲染 `storyboard/renders/joule/joule-05-end.png` 的一个字节 | 篡改必须被发现 | 哈希 `8ed3c7e4…` → `518c4f57…` | ✅ 而且重渲染后哈希**回到** `8ed3c7e4…`——"改图混过批准"结构上不可能 |
| FT-3 | 写入伪造批准（`approvedSha256` 与 `contractSha256` 全错） | `storyboard:check` = 1，状态为 stale | 1，`1 stale` | ✅ `rheo-01-start [start] stale-approval`，媒体阻断 |
| FT-4 | 把 `rheo-02` 锚点从 0.6 改成 0.95 | `storyboard:render` = 1 | 1 | ✅ `anchors at progress 0.95 but its own pathProgress=0.6 … would be approved for a picture the film never shows` |
| FT-5 | 把焦耳末帧断言期望从 104 改成 108 | `storyboard:render` = 1 | 1 | ✅ `[FAIL] energy_round eq 108 (actual 104)` |

## 本次验收发现的缺陷（真实）

**运行时在资产合同失败时报"超时"而不是"缺节点"。**
`openRenderScene` 只等待 `data-render-evidence === "drawn"`。GLB 缺节点时，面板发布
`error` 并在状态条写明 `GLB ERROR: missing stable node(s) …`，而该函数会等满 30 秒再抛
`page.waitForFunction: Timeout`。门禁确实失败关闭了，但读者会去查浏览器，而不是查模型。

修复：等待任一种**终态**（`drawn` / `error` / `blank`），再读取 `data-*` 与状态条文本，
用根因抛错。修复后 FT-1c 直接报出缺失的节点名。

## 结论

**VERIFIED**：每一道门禁在被注入故障时都会失败关闭，且（修复后）失败理由指向根因。
本次注入同时产出了一个真实缺陷的修复。

边界：本组验证的是"门禁的判据有效"，不是"仓库没有 bug"；后者由 193 条单元测试、
9 条 e2e 与 19 帧锚点断言承担。
