# 舞台排版、大屏交互与离线交付红线

## 一、16:9 固定逻辑画板 4 铁律（ADR-076）
1. **禁 `vw`/`vh`/`100vh` 与底栏 `flex-wrap`**：整页锁定在 `1920×1080` 逻辑画板由 `src/runtime/viewportScale.ts` 等比居中留边；画板内部一律使用确定 `px` 尺寸，确保 4:3 / 16:10 / 21:9 / 150% DPI / 合集 `#embed=1` iframe 下零换行、零裁切、零滚动条。
2. **缩放容器读 `clientWidth/clientHeight`**：2D Canvas 尺寸与 3D DOM/SVG 投影坐标严禁使用被 CSS `transform: scale()` 缩放后的 `getBoundingClientRect()` 充当逻辑画布宽高，必须读 `clientWidth / clientHeight`；同时监听 `ResizeObserver`、`window.resize` 与 `window.visualViewport?.resize` 并经 `requestAnimationFrame` 合并重绘（卸载时 `cancelAnimationFrame`），用 `getEffectiveCanvasScale()` 计算 DPR。
3. **2D 拖拽坐标换算与指针捕获防御**：鼠标/触控指针坐标必须经 `clientToLogicalPoint()` 换算回逻辑画布坐标，杜绝缩放下拖拽偏移；调用 `setPointerCapture` 一律包 `try/catch`，防止合成指针事件或瞬时失活指针抛出 `NotFoundError` 卡死拖拽状态。
4. **防文本选中劫持**：画布与舞台全链路 `user-select: none`、拦截 `dragstart`、并在 `pointerdown` 清空选区（仅输入框与说明弹窗正文可复制）。

## 二、精确态交互与 React 状态防坑
1. **滑条步长与域容差匹配**：若某物理特征态（如 `u = f` 或 `2f`）有判定容差 `eps`，滑条 `step` 应 `<= eps / 10` 或配合磁吸（参考 `src/domain/optics/stickySnap.ts`），防止滑条无论怎么拖都踩不到精确临界态。
2. **受控数字输入框草稿态**：允许自由输入数值的控件必须维护独立草稿字符串态（`onBlur` / `Enter` 时校验提交，非法回退），避免用户输入小数点或清空重打时被实时受控值强行打断。
3. **严禁在 `setState(updater)` 内写副作用**：React StrictMode 会双重调用状态更新函数，任何 DOM 操作、导演通知、音频或 ref 累加严禁放进 `setState(prev => ...)` 回调内。
4. **固定分区零位移**：顶部公共模式标签与常驻入口固定左右分区，切换任意模式公共标签 `0 px` 位移；所有按钮 `min-height >= 38–42px` + `touch-action: manipulation`，滑条 `pan-x`，画布 `none`。
5. **3D 教室标签后排字号须进单测护栏**：仅靠口头约定照顾后排字号极易在迭代中回退；新增 3D 精灵标注须收敛到统一最小字号与世界高度常量（如 `OPTICS_LABEL_MIN_FONT_PX = 54`、`OPTICS_LABEL_MIN_SCALE_H = 1.85`），并在对应单测中做源码/常量级断言守门。
6. **复杂状态机采用 Post-Reducer 幂等不变量收敛门与双层同源限位**：多模式 `useReducer` 严禁在每个 `case` 零散复制 `sync*` 同步联动状态；应在 reducer 出口**及 URL/预设初始态构造出口**串联同一道纯函数幂等不变量门（如 `normalizeModeAState`），门内夹紧逻辑须无条件基于当前全态（严禁依赖“某字段本步刚变动”的增量条件而跳过对关联元件的夹紧），并配确定性随机动作 Fuzz（500–1000 步）封杀组合边界漏同步。涉及元件空间限位/排斥区/隐藏态放行（如平行光隐藏光源）时，拖拽控制器与 reducer 必须共用 `src/domain/` 同一套边界条件，严禁只放开拖拽层而 reducer 仍按旧隐藏坐标形成“空气墙”。
7. **多子模式共享单一 WebGL `<Canvas>` 实例**：按模式拆壳时，若多个子模式底层共用同一 3D 引擎，切子模式必须保持单一 `<Canvas>` 挂载、仅切换叠加层，避免 React 卸载重建 `WebGLRenderer` 导致核显闪烁与就绪态错乱。
8. **模态弹窗与覆盖层必须屏蔽快捷键穿透**：所有接入 `useLessonShortcuts` 的单课须传入 `disabled: showNotes`（及同类弹窗态），宿主捕获层须同时拦截目录面板与参数预设面板（`catalogOpen || snapshotOpen`）下的 `Space` / 方向键 / `R`，避免学生在弹窗阅读时误按重置全课。

## 三、离线单文件打包与署名防坑
1. **`String.prototype.replace` 防 `$&` 误插**：在 `tools/media/build-offline-html.mjs` 等构建脚本中向 HTML 模板注入 JS/CSS/Base64 载荷时，第二参数**必须使用函数回调 `() => payload`**，严禁直接传字符串（压缩 JS 中的 `$&` / `$'` 会触发正则替换破坏脚本）。
2. **GLB 与超大 ES 模块零 WASM 流式 Gzip 自举**：离线单课自动将 3D GLB 抽离为独立 `gzip-base64` 载荷块；当单课主 JS 超过 `950 KiB` 阈值时，`build-offline-html.mjs` 亦将其压缩为 `pvl-gz-module-*` 载荷块，运行时经浏览器原生 `DecompressionStream('gzip')` + `Blob URL` `import()` 启动并立即 `revokeObjectURL`（零 WASM、`file://` 零外网，可将 1.8 MB 重型 3D 课压至 ~0.94 MB）。引导错误兜底须带 `errShown` 防重入锁（避免专属内核升级提示被 `.catch()` 通用文案覆盖），业务源码 `src/` 不得依赖运行时 `import.meta.url` / `document.currentScript`；严禁引入依赖外部 `.wasm` 文件的 Draco/KTX2 解码器。
3. **独立单课字体与体积**：默认经 `vite.offline.config.ts` 将 `src/design/fonts.ts` 别名替换为 `fonts-noop.ts` 剔除 ~1 MB WOFF2 字体，回落系统无衬线字体；验收时须同时核对 Web 自托管字体与离线系统字体两种排版。
4. **双层署名与铭牌**：署名真源为 `src/design/attribution.json`；`corepack pnpm nameplates:build` 默认只比对不覆盖已提交贴图（确认采纳才 `--write`）；`src/contracts/attribution.test.ts` 与 `corepack pnpm verify:attribution` 自动守门，不重复造轮子。
