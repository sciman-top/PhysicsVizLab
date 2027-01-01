# PhysicsVizLab 双层许可与署名说明（Licensing & Attribution）

本仓库（`PhysicsVizLab`，`<https://github.com/sciman-top/PhysicsVizLab>`）采用 **“软件代码 `MIT` + 原创教学美术/3D 资产/动画内容 `CC-BY-NC-SA-4.0`”** 双层许可架构，以兼顾工程工具链的开源协作与一线物理教师原创教学内容的合规传播。

> **权利人同一性声明**：本仓库及随包产物中出现的自然人署名 **广州番禺王耀强**、微信公众号 **`sciman逸居`** 与 GitHub 账号 **`sciman-top`** 均指向同一原创作者与著作权人。
>
> **不溯及既往声明**：在 2026-12-06 本声明确立之前，已按根 `LICENSE`（MIT）公开发布的历史版本与快照仍受当时所授予的不可撤销许可条款保护；本边界说明适用于当前及后续维护与发布的版本。

---

## 1. 适用边界划分（按内容性质界定，而非仅按目录一刀切）

| 资产与内容类别 | 涵盖范围 | 适用许可证（SPDX） | 说明 |
| :--- | :--- | :--- | :--- |
| **软件代码与工程工具** | `src/`、`tools/`、`tests/`、`schemas/` 与构建配置文件中的**程序逻辑、物理计算内核、渲染管线与工程脚本**（不含下列原创教学文案） | **MIT License**（`MIT`，见根目录 [LICENSE](./LICENSE)） | 可自由学习、修改、复用与再分发，须保留版权声明与 MIT 许可文本。 |
| **原创教学内容、3D 模型与视听交付物** | `assets/models/`（`.blend` / `.glb`）、`assets/library/`（公制实验室母件库 `.blend` 与清单）、`assets/nameplates/`（铭牌与纹理源图）、`assets/diagrams/`（AI 辅助精修教学配图，AI 参与情况逐张登记于同目录 `source.json`）、`scenes/`（含 `scene.json` 与分镜文档）及 `src/` 中内嵌的**原创中文教学讲解、原理说明弹窗文案与模型边界说明**、`deliverables/` 中的独立教学动画视觉内容、关键帧截图及导出 MP4 / GIF 成片 | **CC BY-NC-SA 4.0**（`CC-BY-NC-SA-4.0`，署名-非商业性使用-相同方式共享 4.0 国际许可协议） | 须按 CC BY-NC-SA 4.0 给予适当署名、提供许可链接并标明修改情况，限于非商业性使用情境，改编作品须以相同方式共享。 |
| **第三方开源依赖与字体** | React、Three.js、Inter / Noto Sans SC 字体子集等 | 各自原许可证 | 完整清单与 NOTICE 见 [THIRD_PARTY_NOTICES.md](./THIRD_PARTY_NOTICES.md)。 |
| **原始只读参考资料** | `references/` | 原始资料只读归档（不按 MIT / CC 再分发） | 完整性受 `CONTENTS_AND_SHA256.json` 校验，仅作项目内部核对与授权追溯依据。 |

---

## 2. 作者署名与推荐展示方式

- **原作者与著作权人**：广州番禺王耀强（微信公众号：`sciman逸居` · GitHub：`sciman-top` · 初中物理教研”Q群:323728546）
- **权威署名配置文件**：仓库单一真源位于 `src/design/attribution.json`，供离线单课 HTML、3D 资产元数据（glTF 2.0 `asset.copyright` 与铭牌 PNG `tEXt/iTXt`）、模型校验器与构建管线统一读取；仓库根目录同时提供符合 **FSFE REUSE 3.2+** 规范的 `REUSE.toml` 与官方协议原文 `LICENSES/MIT.txt`、`LICENSES/CC-BY-NC-SA-4.0.txt`。
- **标准 CC 署名要求（CC BY-NC-SA 4.0 第 3(a) 条）**：使用或改编上述受 CC 许可的教学资产与动画内容时，须以与使用媒介、方式和情境相适应的合理方式：
  1. 保留创作者身份、版权声明、许可声明与免责声明；
  2. 提供指向本许可协议的 URI 或超链接（`<https://creativecommons.org/licenses/by-nc-sa/4.0/>`）；
  3. 标明是否对原作品进行了修改并保留既往修改说明。
- **作者推荐的合理署名方式（非额外法律限制）**：在课堂投屏、课件嵌入或教学分享时，推荐保留动画画面右下角作者角标以及教具/画布内的原生铭牌落款；如因裁剪、二次排版等合理媒介需要调整呈现形式，仍请以显著清晰的方式标明原作者与来源。

---

## 3. CC BY-NC-SA 4.0 许可协议规范引用与核心条款

- **协议全称**：Creative Commons Attribution-NonCommercial-ShareAlike 4.0 International（知识共享 署名-非商业性使用-相同方式共享 4.0 国际公共许可协议）
- **SPDX 标识符**：`CC-BY-NC-SA-4.0`
- **官方协议摘要页（Deed）**：`<https://creativecommons.org/licenses/by-nc-sa/4.0/>`
- **官方完整法律文本（英文原版 Legal Code）**：`<https://creativecommons.org/licenses/by-nc-sa/4.0/legalcode>`
- **官方完整法律文本（简体中文译本）**：`<https://creativecommons.org/licenses/by-nc-sa/4.0/legalcode.zh-hans>`
- **核心条款速览（供离线单文件查阅，最终解释以官方完整法律文本为准）**：
  - **署名（BY）**：必须给出适当的署名，提供指向本许可协议的链接，同时标明是否作了修改。
  - **非商业性使用（NC）**：不得将本受许可教学内容、3D 模型与视听交付物用于主要旨在获取商业优势或金钱报酬的用途。
  - **相同方式共享（SA）**：如果您再混合、转换或者基于受 CC 许可的内容创作，您必须基于与本许可一致（或 CC 官方认可兼容）的许可协议分发您的贡献。
  - **没有附加限制（No Additional Restrictions）**：不得适用法律术语或者技术措施从而限制其他人做许可协议允许的事情。

---

## 4. 商业使用、单独授权与版本确权溯源

- **免费非商业教学使用**：一线物理教师、学生及公益教研活动在非商业情境下使用和分享本系列教学动画完全免费，欢迎课堂直接演示。
- **商业使用单独授权**：若涉及商业出版、付费课程打包、商业平台收录或企业定制等商业性使用情境，请通过微信公众号 **`sciman逸居`** 联系作者获取单独书面授权。
- **版本溯源与确权指纹**：每次正式构建离线合集时，构建管线自动生成 `许可与校验/BUILD_SHA256.json`（记录 `gitHead`、全部参与构建文件的 `sourceInputsSha256` 聚合摘要与每个交付文件的 SHA-256 哈希）；里程碑版本可结合 GitHub Release Tag、可信时间戳或著作权登记形成完整在先发布证据链。

> 本说明用于清晰界定开源仓库与离线教学交付物的授权范围与工程规范，不构成正式法律意见；具体权利义务以根 `LICENSE`（MIT）与 CC BY-NC-SA 4.0 官方完整法律文本为准。
