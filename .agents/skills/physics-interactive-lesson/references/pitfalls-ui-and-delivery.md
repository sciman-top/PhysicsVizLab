# 舞台排版、大屏交互、视觉配色与离线署名红线（PhysicsVizLab 沉淀）

专注 **16:9 教室舞台布局、公式与按钮排版、色彩分层、离线瘦身与署名许可**。物理内核见 [pitfalls-simulation.md](./pitfalls-simulation.md)；3D/Canvas 渲染见 [pitfalls-3d-and-canvas.md](./pitfalls-3d-and-canvas.md)。

---

## 一、16:9 固定逻辑画板与舞台排版红线（ADR-076）

1. **固定逻辑画板四铁律**：外壳锁定 `1920×1080` + CSS `transform: scale()` 居中留边：
   - 禁在画板内用 `vw`/`vh`/`100vh` 与底栏 `flex-wrap: wrap`，一律确定 `px`；
   - `.stage-frame` 内画布宿主保持 `position: absolute; inset: 0; overflow: hidden; min-height: 0`（禁被内联 `position: relative` 覆盖撑破 grid）；
   - 2D 绘图与 3D 标注投影读未缩放 `clientWidth / clientHeight`（禁 `getBoundingClientRect()`）；2D 拖拽用 `clientToLogicalPoint()` 还原；所有渲染器监听 `window.resize` 并用 `getEffectiveCanvasScale()` 算 DPR。
2. **公式、选择与按钮基础**：
   - `.phys-term` 用 `display: inline; white-space: nowrap`，`.phys-sup`/`.phys-sub` 用 `position: relative; top: -0.42em / +0.26em; line-height: 0`，`.phys-frac` 用 `align-items: stretch; text-align: center`（防 Flex 吞 `vertical-align`）；
   - 全链路默认 `user-select: none`（仅搜索框与 `.lesson-notes-body` 保留 `text`），画布拦截 `dragstart`；补 `.choice.selected:hover:not(:disabled)` 防 `:hover` 吞选中态。
3. **3D 贴附徽章后排字号与底边锚点**：同级 3D 投影徽章（`N/S`、`+/-`）统一引用 `CLASSROOM_BADGE`（`size: 54, fontSize: 32`，`classroom-badge.test.ts` 守卫），3D 锚点设物体精确底面配 `translate(-50%, ${anchorGapPx}px)`；3D `CanvasTexture` 文字牌用 `measureText()` 动态定宽防裁剪。
4. **实机目视与 E2E 定位器隔离**：改 UI/Canvas/弹窗后必离线截屏并用 `read_file` 目视复核；多课 Web 壳与课内导航同名按钮的 E2E 断言须限定 `getByRole('navigation', { name: '...' })` 作用域；异步 rAF 属性断言用 `await expect(locator).toHaveAttribute(...)`。

---

## 二、课堂极简交互、多模式隔离与防跳动红线

1. **顶栏、左下角与底栏严格分责（取消右侧常驻抽屉）**：
   - 顶栏用 `justify-content: space-between` 左右固定分区（`Δx = 0px`），课标核心页签居左、竖线 + `拓展` 组标后接拓展页签（去掉 `A/B/C/D` 冗余前缀），同类复位紧邻；
   - 舞台左下角仅放「高频观察视角 + 重置视角 + 观察工具 + 交互提示」；
   - 底栏收敛为**单行分组 + 互斥上拉菜单**（共用单 `bottomMenu` 状态，支持 `Escape` 与 click-outside 关闭），按「器材/对象 → 核心参数 → 实验动作 → 显示层」排列；多阶段共用底栏锁固定槽位与按钮 `minWidth`，不可用时原位 `disabled` 严禁条件插拔导致滑块横跳。
2. **启发式零剧透静止态 & 复位全还原**：
   - 进入探究/对比态绝不自动播放，默认隐藏推导结论与辅助层，只留已知输入条件；`复位` 同步停播、回归友好默认慢速并还原干净初始叠加态；静态场流光时钟与电流暂停态解耦，支持独立开关；
   - 可直拖演示的工况不另加预设菜单；左上角读数牌不复述标尺/底栏已有量，按钮用最短无歧义名词；重构旧版前必逐分支精读源码。
3. **跨模式参数隔离、精确输入与误差匹配**：
   - 底栏只渲染当前模式真实生效控件，切模式按目标合法域复位共享参数并关闭专属小窗与菜单；右上角 DOM 卡与离屏 Pass 共享同一右边距常量；
   - 受控数字输入框用草稿态 `draft: string | null`，`onBlur`/`Enter` 校验提交、`Escape` 取消；
   - **精确态三者匹配**：滑条 `step` 取域容差的 `≤ 1/10`（如容差 `1e-4` 配 `step=1e-5`），预设小数位远小于容差，防浏览器吸附或方向键跳离精确态。
4. **滞回吸附、互斥闭环与 URL 直达**：
   - 特殊点吸附统一用 `stickySnap.ts`（`createStickySnapper` 滞回 + 平滑追回，禁单阈值阶跃）；
   - 排他子模式对冲突控件执行“禁用 + 写 `title` + 切入关闭 + 切出恢复”；自动对焦等派生态的全部退出入口走统一 `disable*()` 先回写 `effective*` 再关闭；
   - 初始化只解析一次 `readMergedUrlParams()`，URL 显式带从属参数时自动解锁前置开关或切入对应模式，先判模式再按域钳位；切场景清上一场景 URL `#hash` 与过期 `cameraCommand`。
5. **React 状态机与容错铁律**：
   - 禁在 `setState(updater)` 内写副作用；整组禁用用 `<fieldset disabled>` 并同步屏蔽 `useLessonShortcuts`；多参数原子切换抽独立 `useReducer`（禁 `onClick` 串联多 `onChange*` 闭包覆写）；
   - 3D 外壳必按 `renderStatus.error` 挂载 `.webgl-context-banner`；2D 卸载 WebGL 时 `getReadyStatus()` 返 `{ ready: true }`，切 3D 复位 `ready: false`。

---

## 三、视觉配色与教室后排清晰度基线（按 `+0.06` 眩光核算）

1. **热色带与粒子对比**：用 5 锚点高饱和弧线（`#2563eb → #6d28d9 → #db2777 → #ef233c → #ff2222`）避开蓝→橙直连发灰；电子用纯白核 + `#22f3ff` 冰青光圈；去掉全员拖尾，改单颗琥珀金 `#fde047` 示踪粒子开关（跨周期 `breakBefore` 断线）；边缘粒子进出用 `opacity` 平滑淡入淡出。
2. **中性炭黑背景 & 双屏标注**：发光光路课用中性石墨炭黑背景（`#080a0e → #12161e`）并压暗大桌面防泛白；光学屏默认提供高对比黑底哑光屏并保留白色哑光屏（真实实验），白/磨砂屏按 `pow(1 - visMix, 2.2)` 防粉化，失焦用自适应 `textureLod()` 抗噪。
3. **禁用态防叠乘 & 亮色字色**：`styles.css` 已有 `button:disabled { opacity: 0.48 }`，禁再叠加父级低透明度，统一单层 `opacity: 0.72–0.75` + `#cbd5e1` + 虚线框；黄/绿/橙亮面配深炭字 `#0f172a`，深底配白字 + `4–6px` 描边；暗房红/玫红光路提亮至 `#ff4d4f` / `#ff5c77`，2D 主网格 `opacity ≥ 0.26`、3D 主光轴 `#e2e8f0 (≥ 0.78)`。

---

## 四、离线瘦身、署名许可与新课交付必检

1. **离线安全打包与 Gzip 解耦**：
   - 无画布中文文本的 2D 单课启用 `useSystemFonts: true` 剥离 ~1 MB 字体；对外更名只改 `scene.json` 的 `catalog.label` / `exportName`；
   - `build-offline-html.mjs` 注入字符串时 `replace` 第二参数一律用函数回调 `() => ...`（防 `$&` 元字符误插），JSON-LD 用 `\u003c` 转义；离线 3D 资产统一复用 `decodeGzipBase64ToArrayBuffer()`（原生 `DecompressionStream` + `fflate.gunzipSync` 兜底）；并发构建归档用独立临时快照并在 `finally` 清理。
2. **双层署名与 fail-closed 门禁（ADR-051 / ADR-057）**：
   - 严禁把署名校验耦合进物理仿真参数，不做 JS 混淆或已归档的 DCT 盲水印 / `KHR_xmp_json_ld`；
   - 铭牌源图放受版本控制的 `assets/nameplates/`（`nameplates:build` 默认只比对不覆盖，ADR-072），建模脚本缺失直接 `raise FileNotFoundError`；`validate:models` 遍历真实主体 `primitive.getMaterial()` 并比对贴图 SHA-256 防“闲置材质”假绿灯；
   - 右下角水印保留 `attribution.json` 完整 **3 行**，教具小铭牌保留 **2 行**；3D 场景统一复用 `createStudioBackdropTexture()`、2D 统一复用 `drawCornerAttributionImprint()`，交付前跑 `pnpm verify:attribution` 验收隐藏 DOM 角标后的 1080p 像素方差（`lumRange >= 12`）与目视清晰度；单课 HTML 零外链内嵌完整 `LICENSE` + `CONTENT_LICENSE.md` + `THIRD_PARTY_NOTICES.md`。
3. **新建 / 拆分独立单课必检 5 项（ADR-085）**：
   - `<StageFrame watermark={isStandalone || watermark.visible}>` 必显式透传；
   - 使用 `useMergedStandaloneTopbar()` 时在自身顶栏右侧补齐 `mergedTopbar.merged && mergedTopbar.toggleFullscreen` 全屏按钮，Web 模式不重复渲染水印开关；
   - 新增中文场景/画布文案后跑 `corepack pnpm fonts:build && corepack pnpm fonts:check`；
   - 纯程序化 3D 单课（`assets: []`）按 `assets.length > 0` 区分 GLB 校验并补齐 `offline-file.spec.ts` 与 `baseline.spec.ts`；
   - 拆分独立子 Canvas 后同步透传相机位姿保存/恢复与 `data-testid` 契约。
