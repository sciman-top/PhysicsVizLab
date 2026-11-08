# V3 验收报告自检

- 目的：证据目录对审阅者可直接使用——链接不断、引用的产物确实存在
- 范围：`evidence/AUDIT-20261108/*.md`、`storyboard/REVIEW.md`、`docs/*.md` 中的仓内路径引用

## 结果

| 检查 | 结果 |
|---|---|
| `storyboard/REVIEW.md` 的 9 条相对链接（胶片带 / Contact Sheet / Animatic） | **9/9 OK** |
| `docs/*.md` 中的仓内路径引用 | 4 处 `assets/SOURCES.md` 是**有意的前向引用**——docs/07 自己写明"当前该文件尚不存在，首次引入外部资产时必须先建"。不是断链。 |
| `evidence/AUDIT-20261108/*.md` 的相对链接 | **0 死链**（report.md 的回滚表已改为可点开的相对路径） |
| 报告引用的关键产物（Contact Sheet / Animatic / gltf-validation / keyframe-render） | 全部存在 |

## 已补齐

- `RELEASE_EVIDENCE.md`：按 `evidence-template/RELEASE_EVIDENCE_TEMPLATE.md` 逐项填写，
  G0–G8 逐项给出 VERIFIED / PARTIAL / N/A 与依据。
- `V1-replay.md`、`V2-fault-injection.md`：两项受控验收的独立记录（含退出码、失败理由、发现的缺陷）。
- 被引用的日志全部落盘：`gate-*-{before,after}.log`、`replay-*.log`、`ft*.log`。

## 未做（并说明原因）

- **没有生成 HTML 版报告**：Markdown + 相对链接已能直接打开并跳转；再加一层 HTML 生成器
  只会多一个需要维护的派生物，属于 docs/02 禁止的"为预留结构生成产物"。
- **没有校验 PNG/MP4 的像素内容**：那不是自检的职责，而是人工审查（G0/G5）的职责。

## 一个现场状态提醒

抓取本记录时，`storyboard/renders/` 正处于一次**进行中的重渲染**（rheostat 只到第 3 帧，
文件时间戳逐帧递增，目录里可见的 PNG 数量少于 19）。这是渲染脚本"先清空目录再逐帧写出"
的正常中间态，不是缺陷；但它说明**渲染进行中时证据目录不是一致快照**，任何验收都应在
`storyboard:render` 返回 exit 0 之后再读。
