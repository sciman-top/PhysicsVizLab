# 舞台排版、大屏交互、视觉配色与离线署名红线（PhysicsVizLab 沉淀）

本文件从原 `physics-pitfalls.md` 拆出，专注 **16:9 教室舞台布局、公式与按钮排版、色彩分层、离线瘦身交付与开源双层署名/许可红线**。涉及物理内核请读 [pitfalls-simulation.md](./pitfalls-simulation.md)；涉及 3D/Canvas 渲染请读 [pitfalls-3d-and-canvas.md](./pitfalls-3d-and-canvas.md)。

---

## 一、舞台布局、公式排版与交互克制红线

### 1. 16:9 `.stage-frame` 内 3D 舞台容器禁被内联 `position: relative` 覆盖
- **复现现象**：`.stage-frame` 采用 `container-type: size; aspect-ratio: 16 / 9`，若子容器被内联 `position: relative` 覆盖且缺少 `minmax(0, 1fr)` / `min-height: 0`，WebGL `<canvas>` 会把 grid 行撑成正方形，导致 3D 主体下移裁切、底部 `.stage-boundary-hint` 被推出舞台底边。
- **铁律**：`.stage-frame` 内所有 3D 舞台及画布宿主容器必须保持 `position: absolute; inset: 0; overflow: hidden; min-height: 0`（grid 行用 `minmax(0, 1fr)`）；交付前用真实浏览器校验 `canvasBox` 与 `stageBox` 严格 16:9 贴合且底部微注完全可见。

### 2. CSS Flexbox 容器吞掉 `vertical-align` 导致公式上标掉基线、分式横线收缩
- **标准解法**：
  1. `.phys-term` 使用 `display: inline; white-space: nowrap`，`.phys-sup` / `.phys-sub` 使用 `position: relative; top: -0.42em / +0.26em; line-height: 0; vertical-align: baseline`，在任意外层 flex 容器内都绝对稳定且不撑行高；
  2. `.phys-frac` 设 `align-items: stretch; text-align: center`，使分数线自动拉满分子/分母中的较宽者。

### 3. 仅依赖 DOM 文本断言而不做实机截屏目视复核
- **教训**：单元测试与 E2E 全绿时，肉眼检视 `1280×720` 截图仍抓出“弹窗底部截断 3 行”、“上标掉基线”、“分式横线过短”、“无衬线 `I` 像竖杠 `|`”等真实视觉缺陷。
- **标准解法**：每次修改 UI 排版、Canvas 绘制或弹窗文案后，必须执行离线断网 Playwright 截屏并用 `read_file` 逐张目视复核（覆盖常规、极值与弹窗状态）。

### 4. 未全局禁用 `user-select` 导致鼠标拖动动画被浏览器文本选区劫持
- **标准解法**：
  1. 在合集目录壳（`build-catalog-pack.mjs`）、全局样式（`src/styles.css`）、独立单课根容器与 2D/3D `<canvas>` 上默认全链路启用 `user-select: none; -webkit-user-select: none;`（仅搜索框与原理弹窗正文 `.lesson-notes-body` 保留 `user-select: text`）；
  2. 画布拦截 `dragstart`（`e.preventDefault()`），并在 `pointerdown` 首行调用 `window.getSelection()?.removeAllRanges()`，在 E2E 中固化“拖动后选中字符串为空”断言。

### 5. 顶部公共导航栏整行居中导致跨模式切换时按钮左右跳动
- **标准解法**：采用 `justify-content: space-between` 左右固定分区——左侧固定所有公共模式标签，右侧固定模式专属工具与最右侧常驻按钮（如 `原理说明`），并在 E2E 中断言跨模式切换公共标签左边缘坐标偏移严格等于 `0 px`。

### 6. 过度功能与装饰元素堆砌反噬课堂极简原则
- **标准解法**：无真实声学教学目的不加音频控件；支持鼠标自由旋转的 3D 场景不增冗余视角按钮；去掉按钮装饰 Emoji；读数牌用最精简的物理表达（如 `AB: 20.0 Ω`），完整原理解释统一收敛至按需打开的 `LessonNotesModal`。

### 7. 重构旧版课件只凭界面文字臆测，漏读源码导致核心教学模式语义偏离
- **标准解法**：重构任何既有教学动画前，必须**逐分支精读旧版源码**（如历史参考 HTML）并列出“交互模式 ↔ 物理分支”对照表，禁止仅凭按钮文字猜测逻辑。

### 8. 独立单课与 `index.html` 嵌入页字号割裂、`:hover` 吞选中态与异步 rAF 断言竞态
- **标准解法**：
  1. 按钮与角标统一采用响应式 `clamp(...)` 字号，在 1080p 与 720p 下同时抽检独立页与嵌入页计算像素一致性；
  2. 样式表显式补 `.choice.selected:hover:not(:disabled)` 保护激活态；
  3. E2E 校验 `rAF` 异步更新的 DOM 属性一律用 `await expect(locator).toHaveAttribute(...)`。

### 9. 交互探针默认出生点须锚定主教学区，方向光点须支持 3D/2D 全模式独立关闭
- **铁律**：探针默认坐标应通过领域坐标函数锚定当前默认视角的教学核心区（留足与城市/元件标点的视觉净空）；静态场的方向流光/脉冲指示器应在 3D 与 2D 模式下均支持独立开关，兼顾课堂方向提问、静态截图与破除“静态场在流动”迷思。

---

## 二、视觉配色与画面清晰度经验

1. **避免蓝→橙直连发灰发褐**：
   - 采用 5 锚点高饱和弧线（深钴蓝 `#2563eb` → 电光紫 `#6d28d9` → 亮洋红 `#db2777` → 正鲜红 `#ef233c` → 炽红 `#ff2222`），热态暗部用高饱和深血红 `#7a0912`、高光随热态转向暖金白 `#fff3c4`。
2. **前景粒子与冷/热背景双高对比**：
   - 低温正离子压深为深钴蓝，自由电子用纯白核 + 高明度冰青光圈 `#22f3ff`（冷态靠明度与青绿偏色分离，热态与鲜红形成正互补色）。
3. **去掉全员固定拖尾，改用单粒子示踪**：
   - 改为纯净发光微粒 + 碰撞瞬间微火花 + 1 颗琥珀金 `#fde047` **示踪粒子开关**（跨周期边界自动 `breakBefore` 断线不拉横线）。
4. **参数变化时物体进出用平滑淡入淡出**：
   - 导线随电阻收窄/加宽时，边缘正离子按 `opacity` 平滑过渡，避免单帧突兀闪现/消失。

---

## 三、架构与离线交付瘦身经验

1. **2D 独立单课瘦身 ~78%**：无画布中文文本的极简单课，在 `build-offline-html.mjs` 中启用 `useSystemFonts: true` 可剥离 `~1.02 MB` 自托管中文字体子集，使 2D 单课降至 `~350 KB` 秒开秒发。
2. **对外更名不破内部资产标识**：对外离线文件名与目录卡片名通过 `scene.json` 的 `catalog.label` / `exportName` 声明，保持稳定 slug 与资产校验哈希不受影响。
3. **渲染性能基线**：200–300 图元的微观物理动画优先用 `Canvas 2D`，避免无必要引入 WebGL/Three.js；低配教室电脑与触控一体机的实际流畅度仍须以实机测量为准，不得仅凭技术选型做绝对化承诺。

---

## 四、开源教学动画作者署名、防删边界与许可红线（ADR-051 / ADR-057 沉淀）

1. **严禁“静默逻辑耦合”污染物理真源**：
   - 绝对禁止把署名校验值映射到电阻、倍率、相位等物理仿真参数上。署名校验只放在**构建期与模型校验门禁（fail-closed）**。
2. **现代打包器会把 `String.fromCharCode(...)` 常量折叠回明文**：
   - 2D 画布落款应诚实写明文并每帧绘制进主画布帧缓冲（与右下角角标异侧），不写与成品不符的误导注释。
3. **铭牌源图禁放 `.gitignore` 目录，建模脚本缺失必须 fail-closed**：
   - 源图由 `tools/models/render-nameplates.py` 生成到受版本控制的 `assets/nameplates/`（默认只比对不覆盖，见 ADR-072）；Blender 脚本缺失文件直接 `raise FileNotFoundError`，并将 `asset.copyright` 与必需材质 `baseColorTexture` 纳入 `*.source.json` 与 `pnpm validate:models` 门禁。
4. **“模型里有铭牌”≠“默认视角可读”，且单纯 Blender `Join` 仍可按几何岛秒删**：
   - 将原生署名直接烘焙融入**默认视角正面无遮挡的必需主体 PBR 材质**，与教学规格视觉区隔不冒充真实厂家；同时补齐 2D 视图画布落款，避免切模式后丢失第二层署名。
5. **署名双层分工固化 & WebGL 背景像素层第二署名精准对齐**：
   - 右下角舞台水印与画布 GPU 烘焙兜底文本严格保留 `src/design/attribution.json` 完整 **3 行**（受 `Watermark.test.tsx` 字节守卫）；3D 磁体等教具正面小面积铭牌仅保留 **2 行**（`广州番禺王耀强` / `sciman逸居`），两者独立维护、禁止混改；
   - WebGL 背景纹理中烘焙的第二署名坐标与字号须严丝合缝对齐右下角 DOM `<Watermark>` 区域，做到正常显示零重影、DOM 水印被隐藏或 360° 录屏时无缝显露。
6. **公开仓客户端无绝对防篡改，黄金验收用例是“隐藏角标看截图”**：
   - 禁用 JS 混淆、反调试、自愈 DOM 与密钥外置；交付前统一跑 `corepack pnpm verify:attribution`，实测隐藏全部 DOM 角标后截取 1080p 默认视角与各主模式，肉眼确认原生署名清晰可读且不遮挡物理信息。
7. **公开仓库双层许可须明确适用边界，随包内嵌完整许可文本**：
   - 根 `LICENSE`（MIT）与内容资产 `CC BY-NC-SA 4.0` 在 `CONTENT_LICENSE.md`、`README`、HTML `<meta>`（零外链）与 `LessonNotesModal` 中明确目录边界；单课 HTML 零外链内嵌完整 `LICENSE` + `CONTENT_LICENSE.md` + `THIRD_PARTY_NOTICES.md`，合集目录同步附带本地副本与 `BUILD_SHA256.json`。
8. **盲水印与 XMP 打包已归档，不要再引入（ADR-057）**：
   - ADR-054 期间自研的 8×8 DCT 盲水印与 `KHR_xmp_json_ld` 打包器已归档至 `_external/archive-watermark-xmp-20261207/`。现行署名栈以 `src/design/attribution.json`、教具本体铭牌、GLB `asset.copyright` 与 `pnpm verify:attribution` 为准。
9. **模型校验门禁必须防“闲置材质”假绿灯 + 3D 标注避让原生署名**：
   - 校验器按稳定主体节点遍历实际 `primitive.getMaterial()` 并逐字节比对嵌入贴图与 `assets/nameplates/*.png` 的 SHA-256；同时检查 3D 标注锚点不压字。
