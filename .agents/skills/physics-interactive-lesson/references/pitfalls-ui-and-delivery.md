# 舞台排版、大屏交互、视觉配色与离线署名红线（PhysicsVizLab 沉淀）

专注 **16:9 教室舞台布局、公式与按钮排版、色彩分层、离线瘦身与署名许可**；物理内核见 [pitfalls-simulation.md](./pitfalls-simulation.md)，渲染见 [pitfalls-3d-and-canvas.md](./pitfalls-3d-and-canvas.md)。

---

## 一、舞台布局、公式排版与交互克制红线

### 1. 16:9 `.stage-frame` 内 3D 舞台容器禁被内联 `position: relative` 覆盖
- **铁律**：`.stage-frame`（`aspect-ratio: 16 / 9`）内所有画布宿主必须保持 `position: absolute; inset: 0; overflow: hidden; min-height: 0`（grid 行用 `minmax(0, 1fr)`），防止 WebGL `<canvas>` 撑高 grid 导致主体裁切或底部微注移出舞台。

### 2. CSS Flexbox 容器吞掉 `vertical-align` 导致公式上标掉基线、分式横线收缩
- **解法**：`.phys-term` 用 `display: inline; white-space: nowrap`，`.phys-sup`/`.phys-sub` 用 `position: relative; top: -0.42em / +0.26em; line-height: 0; vertical-align: baseline`；`.phys-frac` 设 `align-items: stretch; text-align: center`。

### 3. 仅依赖 DOM 文本断言而不做实机截屏目视复核
- **解法**：每次改 UI 排版、Canvas 绘制或弹窗文案后，必须离线 Playwright 截屏并用 `read_file` 逐张目视复核（覆盖常规、极值与弹窗）。

### 4. 全局禁用 `user-select` 防拖动被文本选区劫持
- **解法**：目录壳（`build-catalog-pack.mjs`）、`src/styles.css`、独立单课与 `<canvas>` 全链路默认 `user-select: none`（仅搜索框与 `.lesson-notes-body` 保留 `text`）；画布拦截 `dragstart` 并在 `pointerdown` 清理选区。

### 5. 顶栏导航固定分区与极简克制
- **解法**：顶栏用 `justify-content: space-between` 左右固定分区（跨模式公共标签左缘 `Δx = 0 px`）；无声学教学目的不加音频、无必要不增冗余视角按钮与装饰 Emoji，原理解释统一进 `LessonNotesModal`。

### 6. 重构旧版课件前必逐分支精读源码
- **解法**：先列出“交互模式 ↔ 物理分支”对照表，禁仅凭按钮文案猜测逻辑。

### 7. `:hover` 吞选中态与异步 rAF 断言竞态
- **解法**：补 `.choice.selected:hover:not(:disabled)` 保护激活态；E2E 校验 rAF 异步属性用 `await expect(locator).toHaveAttribute(...)`。

### 8. 探针出生点锚定主教学区 & 方向流光支持独立开关
- **解法**：探针默认坐标锚定默认视角教学核心区并留净空；静态场方向流光在 3D/2D 均支持独立开关。

### 10. 启发式课堂默认「零剧透静止态」与「复位全状态还原」
- **标准解法**：
  1. 进入探究/对比阶段时**绝不自动播放**，默认隐藏推导结论与辅助叠加层（如右手、N/S 极、线圈内电流、磁感线、小磁针），仅保留已知输入条件（如 `+`/`-` 与端头出入箭头）；
  2. `播放 / 暂停`（单键双态 + `Space`）在未开启演示层时自动开启并从起点逐段演示，`重播` 强制归零重演，独立图层开关在暂停态直接静态显隐；静态场的流动光点使用独立时钟，不与电流暂停态耦合，且无需在流动光点之外叠加多余静态圆锥箭头；
  3. `复位` 除恢复默认视角外，同步停止播放、速度回归课堂讲解友好的默认慢速（如 `0.5×`）并还原干净初始叠加态。

### 11. 多阶段共用底栏须固定槽位与分组分隔符（`Δx = 0px, Δy = 0px`）
- **标准解法**：禁止按阶段条件卸载第二行控制栏或让可变文案按钮自由伸缩；不适用阶段原位置灰占位，为所有可变文案按钮锁定 `minWidth`，并用竖向分组分隔符区分播放控制、电流/对象、辅助工具与场量开关，确保跨阶段切换核心按钮像素坐标零偏移。

### 12. 整页 16:9 固定逻辑画板（`transform: scale`）下 4 类必防陷阱（ADR-076）
- **背景**：为彻底消除不同课室一体机（4:3 / 16:10 / 21:9 及 Windows 125%–200% DPI 缩放）下的按钮折行、变形与导线拉偏，外壳采用 `1920×1080` 固定逻辑画板 + CSS `transform: scale()` 居中留深色边。在缩放容器内开发新课必须严守 4 条红线：
  1. **禁在画板内使用 `vw` / `vh` / `100vh` 与底栏 `flex-wrap: wrap`**：视口单位读取的是物理窗口而非 `1920×1080` 画板，会在非 16:9 屏上破坏比例；所有字体、按钮、标签一律用确定 `px` 值；
  2. **2D 绘图与 3D DOM/SVG 标注投影禁读 `getBoundingClientRect()` 当逻辑尺寸**：`getBoundingClientRect()` 返回缩放后屏幕像素，拿它画布或投影会让标注缩到左上角、画布双倍发糊；必须读未缩放的 `clientWidth / clientHeight`；
  3. **2D 指针拖拽必须做缩放坐标还原**：`e.clientX - rect.left` 是缩放后像素，须调用 `src/runtime/viewportScale.ts` 的 `clientToLogicalPoint(canvas, clientX, clientY)` 映射回逻辑画板（3D Raycaster NDC 因分子分母同除 `rect.width` 天然免疫）；
  4. **必须额外监听 `window.resize` 同步 DPR**：祖先 `transform: scale()` 变化不会触发子元素的 `ResizeObserver`，所有 2D/3D 渲染器须监听 `window.resize` 并通过 `getEffectiveCanvasScale(el)` 计算有效 DPR，避免 4K 一体机拉伸发虚。

### 13. 3D 贴附教学徽章（N/S/+/-）须统一后排字号并用底边锚点定位
- **铁律**：
  1. **字号单一真源**：所有同级 3D 投影徽章（如 `N/S` 与 `+`/`-`）必须引用 `src/design/tokens.ts` 的 `CLASSROOM_BADGE`（`size: 54, fontSize: 32, borderWidth: 3`），禁止在单课中单独缩小 `+`/`-` 或其他关键符号；
  2. **紧贴物体下方不靠固定 3D Y 偏移赌像素距离**：将 3D 锚点设在物体精确底面坐标（如接线柱螺母底面），配合 CSS `translate(-50%, ${CLASSROOM_BADGE.anchorGapPx}px)`，保证任意缩放与视角下间距恒定且永不重叠；
  3. **契约测试守卫**：由 `src/contracts/classroom-badge.test.ts` 校验后排可读下限（`fontSize >= 28`、`size >= 48`）与单课引用。

### 14. 多物理域单课须按模式隔离底栏控件、常驻高频视角胶囊并防辅助标记遮像
- **标准解法**：
  1. **按模式严格隔离底栏控件与参数范围**：同一单课包含不同物理尺规的子模式（如 1 m 光具座 vs 22.7 mm 约化眼 vs 厚透镜像差）时，底栏只渲染当前模式真实生效的滑块与按钮（绝不留“拖了无响应”的跨模式无效控件误导课堂）；
  2. **高频视角常驻主画面左下角**：将「正视光路」「复位视角」等高频按钮以轻量化胶囊常驻主画面左下角，无需先展开右上角菜单；3D 可自由旋转时精简冗余特写视角按钮；
  3. **克制辅助标记与无冗余开关**：遮挡/对比类开关支持再次单击即撤除；空间像交点标记须精致小巧并在光屏对焦贴合实像时自动隐藏，避免压住清晰像。

### 15. 多模式 3D 单课交互手感、精确输入与跨模式参数隔离基线
- **标准解法**：
  1. **完整 3D 交互闭环**：`OrbitControls` 启用右键屏幕空间平移（`enablePan: true, screenSpacePanning: true` + `target` 安全边界钳位），配合 `raycaster` 实时悬停 `grab` 光标反馈与紧凑命中盒，左下角简明提示 `左键拖元件/旋转 · 右键平移 · 滚轮缩放`；
  2. **关键连续物理量配精确数字输入框**：除 3D 拖拽与滑块外，在底栏为高频精调量（如物距 `u`）提供紧凑数字输入框，便于课堂一键定位特殊点；
  3. **跨模式参数安全域复位与专属小窗联动**：跨模式共享参数（如焦距 `f` 在眼球 `1.7 cm` 与常规 `10 cm` 之间）切入时须按目标模式合法域自动复位并同步关联量；模式专属独立小窗（如视网膜显像窗）在切离对应物理工况（`f > 2.2 cm`）或切模式时自动关闭；模式切换时同步收起全部下拉菜单；双联互换模式须全程锁死成实像下限（`u > f`）并实现上下窗物/屏/镜双向共轭联动。

### 16. 取消右侧常驻抽屉、改用顶栏无前缀标签与底栏互斥上拉菜单
- **背景与复现**：多模式单课保留右侧常驻折叠抽屉会挤压 16:9 主舞台，且易让离屏小窗/感知卡片硬编码 `right: 380` 与抽屉开合失同步。
- **标准解法**：
  1. 教学情景切换统一升至固定顶栏（去掉 `A/B/C/D` 冗余字母前缀，高频子模式独立成标签并按教学顺序排列）；
  2. 移除右侧悬浮抽屉，将控件按语义分组（竖向分隔符）收敛至**单行底栏 + 互斥上拉菜单**（共用单个 `bottomMenu` 状态），高频动作（如 `取下光屏`）直放主底栏；
  3. 所有右上角 DOM 卡片与离屏 RenderPass 共享同一个右边距常量（如 `overlayRightOffsetPx`），杜绝两处硬编码漂移。

### 17. 多课 Web 壳与课内导航同名按钮的 E2E 定位器作用域隔离
- **复现现象**：多场景 Web 壳的外层 `navigation[name="动画场景"]` 与课内模式栏 `navigation[name="...教学模式"]` 同时包含同名按钮（如 `凸透镜成像`），`page.getByRole('button', { name: '...' })` 会触发 Playwright strict-mode 冲突。
- **标准解法**：跨模式/切课 E2E 断言统一限定到 `page.getByRole('navigation', { name: '...' }).getByRole('button', ...)`。

### 18. 居中底栏防滑块横跳、受控数字框草稿态与 WebGL 报错显性横幅
- **复现现象**：居中底栏在拖动滑块跨临界点时，滑块左侧条件插拔按钮会令滑块横向位移引发反跳反馈环；受控 `<input type="number">` 在 `onChange` 立即 clamp 会导致无法清空或输入多位数前缀；3D 画布 `try/catch` 吞掉 WebGL2 异常后若外壳未渲染 `renderStatus.error` 会整页静默黑屏。
- **标准解法**：
  1. 跨临界点显隐的关联按钮保持固定槽位（不可用时 `disabled`），严禁在拖拽期间改变滑块水平坐标；
  2. 精确数字输入框使用草稿态 `draft: string | null`，在 `onBlur`/`Enter` 校验有限性与合法域后提交，`Escape` 取消；
  3. 3D 场景外壳必须按 `renderStatus.error` 挂载 `.webgl-context-banner` 诊断与刷新提示（分屏多窗全接入），全部上拉菜单统一纳入单状态并支持 `Escape` 与 click-outside 关闭。

### 19. “精确态”预设、滑条步进与域判定容差三者须匹配
- **复现现象**：域层按容差判定精确态（如严格球面像 `|u − u*| ≤ 1e-4 cm`），预设按钮把物距设到精确值，但滑条仍是 `0.5` 步进：浏览器把预设值吸附到步进网格（`20.44031` 显示成 `20.5`），师生一碰滑条（含按一次方向键）就静默跳离精确态（《凸透镜成像》审查实测）。
- **标准解法**：
  1. 滑条 `step` 取域容差的约 1/10 或更小：Chromium 实测 `step=1e-4` 时按一次左方向键落点误差 `1.1e-4` 越界，`step=1e-5` 时两侧各连按 4 次仍在界内且取值无浮点尾数；
  2. 预设值的小数位须让舍入误差远小于容差（`toFixed(5)` 对 `1e-4 cm` 容差足够）；
  3. 验收编排“选精确态预设 → 滑条聚焦 → 方向键”的状态迁移链并读舞台状态徽章，不要只看预设点击后的瞬时状态。

### 20. 课标/拓展分区、职责纯化与“零重复”极简文案红线（《凸透镜成像》迭代沉淀）
- **背景与复现**：多模式单课迭代后期容易出现拓展页签穿插打断课标主线、视角按钮与图层开关跨区混放、条件插拔按钮引起底栏横跳、状态牌重复复述标尺/底栏已有读数，以及为可直拖过程叠加冗余预设菜单与括号解释文案。
- **标准解法**：
  1. **顶栏按课标主线分组**：课标核心页签居左，竖线 + 轻量 `拓展` 组标后接拓展探究页签，不在每个拓展按钮内部重复叠放角标；同类复位动作收口相邻（如 `重置` 紧挨舞台左下角 `重置视角`）；
  2. **舞台左下角与底栏严格分责**：舞台左下角仅放「观察视角 + 重置 + 观察工具（如放大镜）+ 交互提示」；底栏按课堂动线分四组（`器材/对象 → 核心参数 → 实验动作 → 显示层`），同类动作相邻，`显示 ▴` 统一收口辅助光路/示意层与可独立关闭的规律结论（支持 POE）；
  3. **固定宽度二合一与所见即所控**：可拆装且含多形态的器材（如无屏/黑屏/白屏/磨砂屏）收敛为固定宽度下拉，消除装拆横跳；未装配时同步置灰其专属滑块与视角按钮，严禁“对着空气拖动”；
  4. **可直拖不增预设、状态牌零重复、按钮零括号赘述**：能通过拖动元件/滑块自然演示的工况不另加预设菜单，不随意在舞台右上角弹临时动作浮窗；左上角读数牌不复述标尺、底栏或光屏画面已直观呈现的量，只留核心结论与派生量（如 $|m|$、$m_\parallel$）；按钮文案用最短无歧义名词且跨页签术语一致。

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
5. **发光光路课件优先中性石墨炭黑背景 + 高对比黑/白双屏标注**：
   - 暗蓝渐变与中央蓝色光晕会吃掉青色光线、`F` 焦标、青色虚像及暖白体积光锥；共享影棚背景 `createStudioBackdropTexture()` 应保持低饱和中性石墨炭黑（`#080a0e → #12161e` + 低强度中性主光衰减），同时压暗水平大桌面并降低 `envMapIntensity`（如 `0.14`）防 `AgX` 泛白抢视线。
   - 光学演示屏可默认提供 **`黑底哑光屏（高对比）`** 以显著提升后排红/黄光斑辨识度，并在菜单内并列保留与明确标注 **`白色哑光屏（真实实验）`**，兼顾远距清晰度与实验真实性教学说明。
6. **教学语义层与离屏屏面须设 `toneMapped: false` 豁免 `AgXToneMapping`**：
   - `src/render/ThreeSceneHost.ts` 的 `AgXToneMapping` 适合金属/玻璃 PBR 器具，但会把高饱和纯色教学层压灰漂粉（鲜红 `#ff2228` → 暗砖红/淡粉、纯黄 → 奶黄、青 → 淡冰蓝、玫红 → 樱花粉）；若光源设了豁免而实像/虚像或屏面漏设，还会造成“物与像不同色”的视觉假象。
   - 凡需忠实色相与后排辨识度的教学层——光线/虚线/箭头锥、焦点环/标记珠、发光 LED 灯珠及空间实虚像、以及离屏 `WebGLRenderTarget` 展示面——统一设 `toneMapped: false`；透明叠加体积光锥同理须避免多余的二次衰减乘数以免在投影上隐形。
7. **白屏与磨砂屏抗稀释 + Mipmap 抗噪**：
   - 白屏/磨砂屏的非线性照度衰减按 `pow(1.0 - visMix, 2.2)` 加速消减非目标通道防粉化；失焦态保留自适应 `textureLod()` 柔和抗噪（精确对焦 `LOD = 0`）。
8. **暗腔底色、禁用态防隐身与教室后排眩光对比度基线（按 `+0.06` 眩光抬升核算）**：
   - 暗腔结构压深为暗褐红，后焦标记用冷暖强反差色；按钮收敛为中性描边 + 单一激活色，左下角提示加半透明胶囊底。
   - **禁用态防双倍透明叠乘**：`src/styles.css` 已有 `button:disabled { opacity: 0.48 }`，禁再叠加父容器低 `opacity`；禁用按钮/滑块须去父级降透明，统一内联单层 `opacity: 0.72–0.75` + `#cbd5e1` + 虚线框（半开灯 `≥ 3.5:1`）。
   - **亮色色块禁一律白字**：黄/绿/橙等高明度面改深炭字 `#0f172a`，深底面（红/蓝/紫）配白字并统一加 `4–6px` 外描边。
   - **暗房辅助线与红光提亮**：2D 主网格 `opacity ≥ 0.26`、焦面/参考轨迹 `≥ 0.50`、坐标数字纯色 `#cbd5e1`（`≥ 15px`）、3D 主光轴 `#e2e8f0`（`opacity ≥ 0.78`）；暗底红/玫红光路与小窗符号适当提亮（如 `#ff4d4f` / `#ff5c77` / `#ff6ba8`）保半开灯 `≥ 3.3:1`，未入眼辅助灰线压退至 `#64748b (a=0.38)`。
9. **3D `CanvasTexture` 悬浮文字牌自适应宽度**：用 `measureText()` 动态定宽并同步放大 `sprite.scale.x`（见 `src/render/optics/sharedOpticsPrimitives.ts` 的 `createOpticsLabelSprite`）防长中文裁剪。

---

## 三、架构与离线交付瘦身经验

1. **2D 独立单课瘦身 ~78%**：无画布中文文本的极简单课，在 `build-offline-html.mjs` 中启用 `useSystemFonts: true` 可剥离 `~1.02 MB` 自托管中文字体子集，使 2D 单课降至 `~350 KB` 秒开秒发。
2. **对外更名不破内部资产标识**：对外离线文件名与目录卡片名通过 `scene.json` 的 `catalog.label` / `exportName` 声明，保持稳定 slug 与资产校验哈希不受影响。
3. **渲染性能基线**：200–300 图元的微观物理动画优先用 `Canvas 2D`，避免无必要引入 WebGL/Three.js；低配教室电脑与触控一体机的实际流畅度仍须以实机测量为准，不得仅凭技术选型做绝对化承诺。
4. **离线单文件安全拼接、双轨 Gzip 解压与并发构建零残留**：
   - `tools/media/build-offline-html.mjs` 用 `String.prototype.replace` 注入脚本、Meta 或许可文本时，**第二参数一律使用函数回调 `() => ...`**（杜绝 `$&` / `` $` `` / `$'` 元字符把整段 HTML 重复插入），JSON-LD 用 `\u003c` 转义，JS 模块避免二次转义破坏已有 `<\/script` 正则字面量；
   - 离线 3D 资产（GLB / HDR）统一复用 `src/render/ThreeSceneHost.ts` 的 `decodeGzipBase64ToArrayBuffer()`：优先原生 `DecompressionStream('gzip')`，不支持时自动回退 Three.js 内置纯 JS `fflate.gunzipSync`（零 WASM、仅增 ~4 KiB、全兼容旧核浏览器）；
   - 并发构建归档旧版本须使用独立临时快照目录并在 `finally` 清理，严禁向已清空的交付目录回写旧 HTML；`isUnrelatedSceneFile` 须排除各单课专属子目录（`src/scenes/convexLens/`、`src/render/optics/`、`src/domain/optics/` 等）保障单课增量缓存命中。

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
5. **署名双层分工固化 & WebGL/2D 背景像素层统一对齐（防裸背景盲区）**：
   - 右下角舞台水印与画布兜底文本严格保留 `src/design/attribution.json` 完整 **3 行**（`Watermark.test.tsx` 守卫）；教具正面小铭牌仅保留 **2 行**，互不混改；
   - 严禁 3D 场景 `scene.background = null` 且把铭牌仅挂在条件隐藏配件（如空心态隐藏的螺线管骨架），导致隐藏 DOM 后零署名。所有 3D 场景统一复用 `createStudioBackdropTexture()`（`studioLookDev.ts`，双视口右半幅配 `512×576`），2D 画布统一复用 `drawCornerAttributionImprint()`（`primitives2d/index.ts`），对齐 `.watermark` 位置实现零重影零额外 DrawCall，并在 `attribution.test.ts` 守卫接入；
6. **公开仓客户端无绝对防篡改，黄金验收用例是“隐藏角标看截图”**：
   - 禁用 JS 混淆、反调试、自愈 DOM 与密钥外置；交付前跑 `corepack pnpm verify:attribution`，自动隐藏全部 DOM 角标并校验右下角印记区非空像素方差（`lumRange >= 12`），再肉眼复核 1080p 截图（含主模式与子模式）。
7. **公开仓库双层许可须明确适用边界，随包内嵌完整许可文本**：
   - 根 `LICENSE`（MIT）与内容资产 `CC BY-NC-SA 4.0` 在 `CONTENT_LICENSE.md`、`README`、HTML `<meta>`（零外链）与 `LessonNotesModal` 中明确目录边界；单课 HTML 零外链内嵌完整 `LICENSE` + `CONTENT_LICENSE.md` + `THIRD_PARTY_NOTICES.md`，合集目录同步附带本地副本与 `BUILD_SHA256.json`。
8. **盲水印与 XMP 打包已归档，不要再引入（ADR-057）**：
   - ADR-054 期间自研的 8×8 DCT 盲水印与 `KHR_xmp_json_ld` 打包器已归档至 `_external/archive-watermark-xmp-20261207/`。现行署名栈以 `src/design/attribution.json`、教具本体铭牌、GLB `asset.copyright` 与 `pnpm verify:attribution` 为准。
9. **模型校验门禁必须防“闲置材质”假绿灯 + 3D 标注避让原生署名**：
   - 校验器按稳定主体节点遍历实际 `primitive.getMaterial()` 并逐字节比对嵌入贴图与 `assets/nameplates/*.png` 的 SHA-256；同时检查 3D 标注锚点不压字。

## 五、教具防跳跃吸附与模式切换控件闭环

1. **滞回锁死 + 平滑追回**：特殊位置吸附统一复用 `src/domain/optics/stickySnap.ts` 的 `createStickySnapper({ enterRadius, exitRadius, blendRadius })`（`onPointerDown` 调 `prime()`），严禁单阈值硬阶跃；垂直拖拽同步更新 `dragHitbox`。
2. **互斥控件“禁用 + 复位 + 自动恢复”**：进入排他子模式（如`1字屏`、平行光 `u = ∞`、物屏互换双联）时，冲突控件（`自动对焦`/`对焦实像`/`物屏互换`/`物距 u`）须同步 `disabled` 并写明 `title`，切入时主动关闭已激活开关（如 `setAutoFocusScreen(false)`），切出后自动恢复。
3. **专属子选项就近固定占位**：仅特定子选项可用的控件紧邻该选项右侧固定占位（非激活态按二.8 用虚线框 + 单层 `opacity: 0.72` + `#cbd5e1` 标 `disabled`），防底栏横跳且后排可读。
4. **URL 参数直达自动解锁前置开关 + 派生状态多入口同步**：
   - 初始化只解析一次 `readMergedUrlParams()`；URL 显式携带从属参数（如 `v`/`screen` 或 `modeBView`/`nezhaPose`）时须自动解锁前置开关（如 `screenRemoved = false`）或切入对应模式，禁被默认态静默屏蔽；
   - 自动对焦等联动开关须在全部改参入口（拖物/拖镜/改焦距/切光源）同步更新，遥测与清晰度指标统一读取最终生效值（`effectiveScreenDistanceCm`）。
5. **跨课 UI 状态机、禁用态、叠层避让与模式切换共性红线（全仓深度审查沉淀）**：
   - **React updater 禁副作用**：不在 `setState(updater)` 内写副作用或读外部局部变量；到点停播用 `ref` 或独立定时，末步重播加 `!playing` 守卫；
   - **四端同源禁用**：整组禁用用 `<fieldset disabled>` 并同步屏蔽 `useLessonShortcuts`；禁用按钮 `aria-pressed`/高亮前置可用条件；舞台覆层渲染条件与开关同源，顶层弹窗捕获拦截底层快捷键；
   - **派生自动态统一退出 + 共享钳位**：自动对焦等派生态的**全部**退出入口（3D 拖拽、滑条、边界取消、Director 切态）走统一 `disable*()` 先回写 `effective*` 再关闭，防退出跳变；3D 拖拽与滑条共享同一安全钳位防区间反转；
   - **零幽灵状态与同步恢复**：切场景清上一场景 URL `#hash` 与过期 `cameraCommand`；枚举白名单校验，`reset()` 覆盖全部受控态；退出双联同步返回恢复值供切模式钳位；URL 先判模式再按域钳位（2D 模式禁残留 3D 专属对象）；
   - **叠层、原子 Reducer 与 2D 卸载探针**：左上多卡用 `flex-column`；清晰态省 `filter`，散焦 `blur` 挂 `<svg>`；非激活按钮禁常亮彩框，浮层禁复述读数。子面板禁在 `onClick` 串联多 `onChange*`（同帧闭包覆盖预设），抽独立 `useReducer`（如 `src/scenes/convexLens/eyeStateReducer.ts`）原子 `dispatch`；2D 卸载 WebGL 时 `getReadyStatus()` 返 `{ ready: true }`、切 3D 复位 `ready: false`；后台 rAF 扫描排除分屏，分屏拖屏禁对漂移共轭目标开磁吸。
6. **新建/拆分独立单课交付必检 5 项清单（ADR-085 沉淀）**：
   - `<StageFrame watermark={isStandalone || watermark.visible}>` 必显式透传（默认 `false`，漏传会导致离线单课零水印且 `verify:attribution` 超时）；
   - 使用 `useMergedStandaloneTopbar()` 隐藏外层顶栏的单课，须在自身顶栏右侧补齐 `mergedTopbar.merged && mergedTopbar.toggleFullscreen` 全屏按钮，且不在 Web 模式下重复渲染水印开关；
   - 新增中文场景清单或文案后必跑 `corepack pnpm fonts:build && corepack pnpm fonts:check` 刷新 WOFF2 子集；
   - 纯程序化 3D 单课（`assets: []`）须在 `scene-manifest.test.ts` 与 `offline-file.spec.ts` 中按 `assets.length > 0` 区分 GLB 校验，并补齐独立离线零外网烟测与 `baseline.spec.ts` 路由覆盖；
   - 多模式拆分独立子 Canvas 后，凡壳层依赖的相机位姿保存/恢复（如特写切换）与 `data-testid` 契约须同步透传到每个对应子 Canvas，且切 3D 模式时复位 `renderStatus.ready = false`。
