# V1 复制品重放验收（2026-11-08）

- 目的：证明"已提交的代码在干净检出、换一台机器的情况下仍能重建出同样的产物"
- 方法：`git clone` 本地仓到临时目录 → `pnpm install --frozen-lockfile` → 全链重建 → 逐字节比对 SHA256
- 起点：`afb2da1`（含 references 字节修复）
- 复制品：`%TEMP%\pvz-replay-checkout`（git status 为空，无未提交改动）

## 结果

| 步骤 | 退出码 |
|---|---|
| `pnpm install --frozen-lockfile` | 0 |
| `pnpm lint` | 0 |
| `pnpm typecheck` | 0 |
| `pnpm test` | 0（**193/193**） |
| `pnpm build` | 0 |
| `pnpm validate:model` | 0（Khronos 0/0/0） |
| `pnpm fonts:check` | 0 |
| `pnpm verify:integrity` | 0（53 文件）**首次运行为 1，见下方缺陷** |
| `pnpm test:e2e` | 0（**9/9**，44.5 s） |
| `pnpm storyboard:render` | 0，13 条断言全过 |
| `pnpm storyboard:animatic` | 0，60/144/144 帧 |

## 逐字节比对

| 产物 | 一致 |
|---|---|
| 关键帧 PNG | **19 / 19 逐字节一致** |
| Animatic MP4 | **3 / 3 逐字节一致** |

## 本次验收发现并修复的缺陷（真实的，不是演练）

**`references/` 的字节在干净克隆里被 Git 改写。**
`* text=auto eol=lf` 会把资料树里带 CRLF 的文本文件转成 LF，于是
`pnpm verify:integrity` 在干净克隆中失败（实测 10 个 CSV/JSON/HTML/TXT，
20045 → 19419 等）。这与 AGENTS.md「用户原始资料只读、完整性以 SHA256 清单为准」
直接矛盾，但在原工作区里从不暴露（文件已存在，不会被重写）。

修复分两步（`e009241`、`afb2da1`）：
1. `.gitattributes` 增加 `references/** -text -eol -diff`；
2. `-text` 只影响未来转换，索引里早已是 LF 版本，因此
   `git add --renormalize -- references` 把 5 个文件的工作区原始字节重新登记。

修复后在**全新克隆**中 `verify:integrity` = 0。

## 结论

**VERIFIED**：已提交状态可复现——同样的源码、同样的资产、同样的锁文件，
在干净环境里产出逐字节相同的 19 帧与 3 段 Animatic。

边界：同一台机器、同一 GPU（GTX 1650 SUPER）、同一 Playwright Chromium 版本。
跨机器像素一致性依据 docs/05 不作承诺，本验收也不主张。
