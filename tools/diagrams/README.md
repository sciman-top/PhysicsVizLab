# tools/diagrams — AI 配图精修线的锁定 Python 环境

三层流程 = AI 生成底图（材质/氛围/布局）→ LaMa 清除 + rembg 抠图 → SVG 矢量导线/铭牌/标注。流程与踩坑详见 `.agents/skills/diagram-precision-retouch/`；来源登记与发布审计规范见 `docs/07_开源复用与许可证.md` 的 AI 配图线节。

## 环境（uv，Python 3.11）

| 项目 | 用途 | 关键依赖 |
|---|---|---|
| 本目录（`pyproject.toml` + `uv.lock`） | 抠图、纹理、发布与审计脚本 | numpy / Pillow / OpenCV / rembg / onnxruntime |
| `iopaint-env/` | LaMa 清除 | IOPaint 1.2.2 + CPU torch（override 钉版，理由见其 pyproject 注释） |

```bash
uv sync --frozen --project tools/diagrams
uv sync --frozen --project tools/diagrams/iopaint-env
```

IOPaint 上游仓库已归档（最后推送 2025-04-29）；迁移触发与目标见 `iopaint-env/pyproject.toml` 注释。两个项目钉在 Python 3.11（`.python-version`），与作者 2026-12-14 实测通过的版本集一致。

## 脚本

| 脚本 | 用途 |
|---|---|
| `cutout.py` | rembg/BiRefNet 前景抠图（RGBA） |
| `enhance-texture.py` | `micro-detail`（零幻觉微质感）与 `upscale`（Upscayl 超分） |
| `lama-erase.py` | 掩膜预检 overlay + 单趟 LaMa 清除（自动经 `uv run --project iopaint-env --frozen` 调 IOPaint；`PVL_IOPAINT_BIN` 可覆盖） |
| `publish-diagram.py` | 发布定稿 + 归档旧版 + 两项审计 + 刷新 `source.json`；支持 `--webp`、`--quant`（`pngquant` 极限视觉无损轻量 PNG）、`--html`（单文件零 CDN 离线展示）与 `--deliver-dir`（镜像至教师纯净交付目录） |
| `sync-diagram.py` | `diagram.json`（遵循 `schemas/diagram.schema.json`）与可编辑 SVG 的结构校验（`--validate`）、双向零漂移检查（`--check`）与精准同步（`--sync`） |
| `verify-retouch.py` | 闭环文字墨水包围盒对齐、保护区零越界、残墨门禁，以及基于 `diagram.json` 的对象白名单越界门禁（`--allow-ids`）、全局/分器材 SSIM+PSNR 对比报告（`--report`）与差异热力图（`--heatmap`） |
| `diagram_source.py` | 配图来源登记 `source.json` 的创建/刷新/检查（`--check` 可作只读检查） |

标准调用形：

```bash
uv run --project tools/diagrams python tools/diagrams/lama-erase.py --src in.png --mask mask.png --preview overlay.png
uv run --project tools/diagrams python tools/diagrams/cutout.py --src in.png --dst fg.png
uv run --project tools/diagrams python tools/diagrams/verify-retouch.py --orig orig.png --base base_clean.png --final final.png --spec spec.json
uv run --project tools/diagrams python tools/diagrams/publish-diagram.py --slug <slug> --src final.png --svg diagram.svg --layers base_clean.png
```

## 发布审计（review aid，非门禁、非证据）

每次 `publish-diagram.py` 写入 `_external/diagrams-audit/<slug>/`：

1. **改动区域比对**（ImageMagick `compare`，`--baseline` 或上一发布版）：红区高亮本次改动像素，用于核对"外科手术式"修改没有附带伤害。
2. **OCR 标签清单**（Tesseract chi_sim+eng, psm 11）：抽取成品图中的文本，用于抽查 AI 精修后的小字幻觉（`50Hz`→`20Hz`、标准号、品牌拼写）。2026-12-14 标定：白底黑字小铭牌召回 12/13；**描边大标题仅 2/11，不可依赖**——人工逐项核对不可省略。

## 关键操作纪律（防踩坑）
- **矢量承载拓扑**：导线、节点、国标铭牌与数值一律由 SVG 矢量层承载，AI 底图仅提供材质与氛围，不得作尺寸或接线依据；
- **外科手术式局部精修**：LaMa 擦除前先出 `--preview overlay.png` 核验掩膜边界，禁止整图重绘或扩伤保护区；
- **结构零漂移**：凡含 `diagram.json` 的配图，导出定稿前须跑 `sync-diagram.py --validate --check` 与 `verify-retouch.py`，发布统一走 `publish-diagram.py` 自动刷新 `source.json` 哈希（受 `src/contracts/diagram-source.test.ts` 门禁校验）。

中文 OCR 需要 `chi_sim.traineddata`：放在 `.tools/tessdata/`（gitignored）或 `$PVL_TESSDATA_DIR`。下载源 `tesseract-ocr/tessdata_fast`（Apache-2.0）：

```bash
curl -L -o .tools/tessdata/chi_sim.traineddata https://raw.githubusercontent.com/tesseract-ocr/tessdata_fast/main/chi_sim.traineddata
```

外部工具依赖（须在 PATH 或约定路径）：Upscayl、Inkscape 1.4.4、pngquant、Tesseract 5.5、ImageMagick 7.1.2。缺失时脚本跳过对应步骤并提示，不中断发布。

## `source.json` 来源登记

- 机器段 `files[]`（SHA-256/尺寸/角色）由 `diagram_source.py` 维护，`src/contracts/diagram-source.test.ts` 门禁其与磁盘一致。
- 人填段（`origin`/`processing`/`verification`/`thirdPartyMarks`）刷新时原样保留；`origin.recordStatus` 与 `verification.status` 未达 `complete`/`verified` 时脚本会提醒补填，但不设自动门禁（记录作者记忆无法自动化）。
- 许可登记：`assets/diagrams/**` 按 CC BY-NC-SA 4.0 归档于 `REUSE.toml`；AI 参与情况逐张记录，对外发布的标识义务按《人工智能生成合成内容标识办法》（2025-09-01 施行）由发布者评估。
