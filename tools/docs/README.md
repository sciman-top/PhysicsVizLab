# PhysicsVizLab 教研评介文档（`.docx`）可复现构建工具

面向普通初中物理教师的专题图文评介文章，统一采用 **Markdown 真源 + 离线实景截图 + 通用 `.docx` 排版精修** 的单轨可复现流程。

## 文件职责

- `build-review-docx.py`：通用排版构建器（仅依赖本机 `pandoc`、`Pillow` 与 Python 标准库）。支持将 Markdown + LaTeX 数学公式转为原生 Word OMML 公式，并自动应用 A4 版式、微软雅黑排版、三线改良表格、琥珀色科学边界卡片、图注 `keepNext` 绑定、页眉/页码及可选 LibreOffice PDF 渲染校验。
- `capture-electricity-review.mjs` + `electricity-figs.json`：电学三课评介文章的端到端重建脚本与插图裁切/并排拼接声明；原文真源位于 `docs/reviews/electricity-animations-review.md`。

## 常用命令

```powershell
# 全流程重建（离线截 2x 高清图 -> 拼图 -> 生成 .docx -> LibreOffice PDF 校验）
corepack pnpm docs:review:electricity

# 仅修改文案后快速重出 .docx（复用 .tools/docs-review/electricity/shots/ 已有截图）
node tools/docs/capture-electricity-review.mjs --skip-capture
```

## 复用与排坑要点

1. **OPC 命名空间红线**：修改 `.docx` 内的 `[Content_Types].xml` 与 `word/_rels/document.xml.rels` 时，必须保留默认无前缀命名空间（`<Types xmlns="...">` / `<Relationships xmlns="...">`）；若经 `ElementTree` 默认序列化带出 `ns0:` 前缀，Word 与 LibreOffice 会直接报错拒载。`build-review-docx.py` 已内置防回归处理。
2. **中文路径与 LibreOffice 校验**：Windows 下直接向 `soffice --convert-to pdf` 传入中文路径偶发加载失败，校验阶段统一复制到 ASCII 临时文件名后再导出。
3. **新增其他专题文章（如光学/力学）**：在 `docs/reviews/<topic>-review.md` 撰写 Markdown（科学边界卡片用包含 `科学边界提醒` 的引用块即可自动套用琥珀卡片样式），配套一份 `<topic>-figs.json` 与截图脚本即可直接复用 `build-review-docx.py`。
