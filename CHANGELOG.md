# Changelog

## 0.9.1 — 2026-12-04 · 滑动变阻器 V3 升级合同：基线翻转、独立课堂轨与连续导电杆（ADR-042）+ 第二轮独立评审修订

- **裁决（ADR-042，修订 ADR-033 第 2 项、补充 ADR-041）**：作者现用课件 `deliverables/变阻器-滑动变阻器教学动画-最终正式版.html`（本机忽略资产，SHA-256 `9D266797…672CD7`，即归档的“最终交付-13”离线版）成为滑动变阻器重构的**内容、6 模式、8 步组装、两类四格与中文文案的冻结验收基准**；在仓库内重建视觉层，不在旧单文件上原地硬改。课堂交互发布成为与 `stage-frame` 媒体轨并行的**独立轨道**（各自审批发布；缺一体机真机实测只阻断对应机型声明，标 `PARTIAL`/`BLOCKED`）。
- **结构改判**：ADR-033 第 2 项为规避穿模把 `Upper_Rod` 拆成两段短柱，与实物资料及现用课件不符——真实结构是一根连续导电杆穿过滑片套筒。修复随 V3 首个切片落地，本版未改运行代码与资产。
- **第二轮独立评审修订（本版）**：① 对照阶梯拆成真正的单变量（几何 → 材质所有权 → 棚拍 IBL → 地面接触阴影 → 色调映射四臂 → 像素预算），并写明“现版”是无色调映射直出（现用课件未设置 tone mapping）。② 冻结清单经机器回查发现 28 条用户可见文案漏项，在交接包补入逐字总表与提取脚本（交接包属 `_external/`，不入库）。③ 文档一致性：`AGENTS.md`（补 G8、课堂轨表述）、`README_先读我.md`、`docs/00/01/02/05/06/08`、`deliverables/README.md` 中与 ADR-041/042 矛盾的旧表述（“离线发行包 / 课堂发行已移出”）与过期状态（“21 帧与 3 Animatic 待批准”）全部对齐为“以回执为准”。
- **勘误**：`deliverables/README` 所述旧课件“从 CDN 加载、各 170 KB”针对的是 2026-11-08 移除的版本（175,146 B，SHA-256 `3cae9117…`）；本机现存同名文件是作者其后的离线版（815,664 B，three r128 与 OrbitControls 内联、全文件无外链）。移出交付位的依据不变：第二物理实现、绕过 GLB 合同、不经构建管线。
- **留作者裁决（Agent 不代决）**：组装步数（源码注释写 9 步、实现为 8 步，按 8 步冻结）；视觉基调与色调映射定版；C 组 5 项科学性修正；冻结清单是否入库；FFmpeg GPL 分发合规处置（见 `docs/07`）。（注：`docs/07` 专项授权已由作者本人于 2026-12-04 登记落盘。）
- **未执行**：`build`、`test:e2e`、`validate:model`、`storyboard:check`、`export:media` 本版未重跑（仅文档与版本号变更）；V3 的任务书（`tasks/T12`）由执行会话开工时建立。
- **验证**：`lint` 0、`typecheck` 0、`test` 210/210（19 文件）、`deadcode` 0（`5bb339c` 与本版提交前各实测一次）；`storyboard:list` 21/21 approved、`storyboard:animatic:list` 3/3 approved（只读查询）；`deliverables/electricity/release.json` 仍为 2026-11-08 的 `BLOCKED`——批准后尚未重跑 `export:media`。
- **2026-12-05 仓库清理与契约收口（`5dfb1a0` / `0eba93c`）**：归档旧包 `rheostat-0.3.2.zip` 与历史日志/截图至 `_external/`，修复 `THIRD_PARTY_NOTICES.md`、证据模板与 `T01~T08` 断链/矛盾；修复 `vite.offline.config.ts` Vite 8 警告、精确锁定 `@gltf-transform/*`、修复 `package.json` 在 `corepack pnpm` 下的子构建调用、统一三场景工作台标题与模型边界说明单源消费 `scene.json`、加固跨层契约测试。实测 `export:media`：KF0（21/21）与 AN0（3/3）全绿，但 30fps 成片在 `rheostat` 触发 `max consecutive duplicate frames 2 exceeds 1`——根因为鸽巢原理（5 s × 30 fps = 150 帧 > 101 个整数百分比）叠加小人绕至陶瓷筒背面合法物理遮挡（`helix z < 0`），留待 V3 镜头合同迭代一并定版，不擅自修改已批准的 `shots.json` 或 `stage-frame` 画面。

## 0.9.0 — 2026-11-11 · 双形态 HTML 交付：同源内联的单文件离线版（ADR-041，修订 ADR-039）

- **裁决**：按用户要求同时提供两种 HTML——多文件 Web 版（`pnpm build` → `dist/`）与单文件离线版（`pnpm build:offline` → `deliverables/物理动画-离线单文件.html`）。关键决策：单文件版**从 dist 同源字节内联**，不走"旧 HTML 离线化"路线——旧文件的第二物理实现（WIRE_TURNS=34 vs 资产合同 26）不因内联 three 而消失。
- **管线**：`vite.offline.config.ts`（`inlineDynamicImports` 折叠 lazy 场景 chunk + `assetsInlineLimit` 烤入 GLB/字体 data: URL）→ `tools/media/build-offline-html.mjs`（内联 JS/CSS、剔 modulepreload、注入双核 webkit metas、自检无残留资产/外链、打 SHA256 回执，实测 2.66 MB / 0.6s）。
- **四条离线强制要求全部机器核验**：零外网（构建自检 + e2e abort 全部 http(s)）、即插即用（e2e 以 file:// 直开）、双核极速 metas（e2e 断言）、WebGL 兜底（同源继承 ErrorBoundary 中文排查指引，无需旧方案的手写遮罩）。
- **e2e 新用例** `tests/e2e/offline-file.spec.ts`：构建产物 → file:// 加载 → GLB 真渲染（`data-render-evidence: drawn`）→ 三场景切换零外网。基线 9 条不受影响。
- **合同面**：deliverables/README 双形态表 + 四要求核验方式；AGENTS.md 入口清单加 `build:offline`、离线交付边界改述；旧 `变阻器-*.html` 与并行会话探针维持 ignore、不获交付地位。
- **验证**：`lint` 0、`typecheck` 0、`test` 210/210、`deadcode` 0、`build:offline` 自检通过、`test:e2e` **10/10**（9 基线 + 1 离线）。

## 0.8.0 — 2026-11-11 · 第五轮深审：焦耳 Q–t 轨迹改判累积热量，批准链持久化收口（ADR-040）

- **P0：Q–t 轨迹画的是每段自身能量而非累积 Q**：`JouleCanvas` 拐点误用 `phase.fullEnergyJ`，三段节目画出 8→32→64 J（斜率 2→6→8 W），与帧上"斜率 = I²R"及文案"×4、×2"矛盾，实时标记（累积 104 J）与曲线终点脱节 40 J。数字断言全绿但曲线几何无门禁——"数字有门禁、曲线无门禁"的盲区缺陷。修正：`JoulePhaseState` 新增 `cumulativeFullJ`（物理事实归 domain），渲染器只消费不自算，新增回归测试钉住"拐点间斜率 = 该段 I²R"。重拍后 joule-05-end 呈 2→8→16 W 递增斜率。
- **P0：批准链断裂根因是"批准从未入库"**：6579e58 变更 shots.json 使 21 帧批准按设计失效，而重批闭环未执行；且 Git 历史上 keyframes.json 从未含 `approved` 字段——fresh clone 的媒体门禁永远不可能绿。本次重拍 21 帧（仅 joule-05-end 像素变化）、重批 21 帧 + 3 Animatic，并**连同批准字段提交** keyframes.json / animatics.json，持久化缺口关闭。
- **契约补记**：AGENTS.md 方向表补 `render → runtime`（水印状态店，全仓唯一未声明边）；jsdom@31.0.0 被 pnpm `autoInstallPeers` 默认开启悄悄装回（ADR-032/037 勘误），`pnpm-workspace.yaml` 显式关闭并重解析，lockfile 彻底移除 jsdom；`tools/fonts/__pycache__/*.pyc` 出库并忽略 `__pycache__/`；删除悬空的 `minimumReleaseAgeExclude`。
- **卫生**：舞台背景色三处手抄（HelixCanvas clear/fog + renderEvidence）回归 `tokens.COLORS.stageBg` 单源；GIF 编码补 `deterministicEncodeArgs()`（双次编码 SHA256 实测一致）；删除三个无消费者且名不副实的 `data-*-at-end` 属性；`MotorCanvas` 注释路径指正；`RheostatLesson` 电流读数 null 兜底；docs/05"21 vs 19 帧"矛盾与画面带表述纠正、docs/11 清单口径、storyboard/README 过期快照改为指向回执。
- **评估后不采纳**（理由见 ADR-040 §五）：TubeGeometry 重建 churn（无实测性能问题）、全部可选依赖升级（audit 干净，TS 6.0.3 仍被 typescript-eslint peer 阻断）、engines 下限验证矩阵（无 CI，记录为已知限制）。
- **留用户裁决**：并行会话在 deliverables/README.md 固化的"单文件 HTML 必须离线"规范与 ADR-039 的交付类别裁定存在冲突，恢复该类别须新 ADR 覆盖四条约束。
- **验证**：`lint` 0、`typecheck` 0、`test` **210/210**（19 文件）、`deadcode` 0、`fonts:check` 799 码位、`storyboard:check` 21/21 approved、`storyboard:animatic:check` 3/3 approved、`test:e2e` 9/9、`validate:model` 0/0/0、`verify:integrity` 53 文件。

## 0.7.0 — 2026-11-08 · 第四轮深审：撤回单文件主交付，锚点门禁改判渲染状态（ADR-039）

- **撤回 ADR-038 的"单文件 HTML 主交付"**：`deliverables/变阻器-*(最终正式版|最终交付-01).html` 同时违反四条已写下的约束——文件内自带 `getSliderContactHelixU()` 且常数不同（`WIRE_TURNS=34`/`CYLINDER_RADIUS=2.4` vs 资产合同的 `26`/`1.18`）、用 `TubeGeometry` 程序化生成几何而不加载 GLB、从 CDN 引入 three r128 与 Tailwind、且没有任何构建命令产生它。两份 HTML 与只给它截图的孤儿脚本 `tools/capture-deliverables-v05.mjs` 移出仓库，归档在 `_external/deliverables-archive/rejected-standalone-html/`。`deliverables/README.md` 改写为逐条记录删除理由。
- **锚点门禁改判"渲染状态"**：原判据比较 `setupOverride` 与 `setup`，实测结论反了——`rheo-02/03/04`（滑片 0.25/0.5/0.75）被报"在片内"而成片全程 0.72，唯一与成片一致的 `rheo-08` 被报"不在片内"。改为把成片轨道驱动到锚点时刻，用 `compareStillToFilm` 比对场景自己发布的两份快照，不一致打印 `still=… film=…`。
- **补齐真实的成片帧**：变阻器原 8 张关键帧**没有一张**代表成片实际画面。新增 `rheo-00-film-start` / `rheo-09-film-end`（参数与 `setup` 一致，带 `slider_p`/`path_progress`/`effective_resistance_ohm` 断言），`rheo-08-end` 降为极值审查帧。实测：rheostat 2/10、joule 3/5、dc-motor 3/6 的锚点帧真正在成片里。
- **修掉 joule 参数帧"靠巧合"的 pin**：`joule-01`(I=1,R=2) 与 `joule-02`(I=2,R=2) 请求的正是成片程序在该时刻已有的值，React value tracker 抑制未变化的 `input` 事件 → pin 未生效；而 `joule-03`(I=3)/`joule-04`(R=4) 生效。改为先显式点 pin 再驱动滑块，并断言 pin 已生效。
- **删除一条不可能失败的 lint 规则**：`src/**` 的 `no-restricted-imports` 用 `importNames: ['*']`，实测只拦 `import * as X`，而对仓库实际书写的 `import { X } from` 与默认导入完全放行。分层边界仍由 render/domain/runtime/design 的精确块强制（注入式复验通过）。
- **修正过期的资产哈希**：`scenes/electricity/rheostat/scene.json` 声明 `f00eef99…`/482752 B，实际 GLB 是 `9b8dd809…`/500324 B（ADR-033 拆杆后未同步）；测试只校验哈希"形状"。已更正，并把测试改为逐字节比对实际文件。
- **验证**：`lint` 0、`typecheck` 0、`test` **213/213**（19 文件，新增 `anchor-coverage.test.ts` 7 条）、`deadcode` 0、`fonts:check` current（788 码位）、`storyboard:render` 21 帧 **21 条断言全过**。

## 0.6.2 — 2026-11-08 · 依赖与本地工具去冗余（ADR-037）

- **卸载 `eslint-plugin-import-x` 4.18.0（含 29 个传递包）**：它只在 `plugins` 里注册过，**没有任何 `import-x/*` 规则被启用**；分层边界实际由 ESLint 核心规则 `no-restricted-imports` 实现，不需要插件。移除后用注入式实验复验：向 `JouleCanvas.tsx` 加 `import { ErrorBoundary } from '../ui/ErrorBoundary'`，`pnpm lint` 仍准确报错，规则强度未变。
  - 这类冗余 `knip` 查不出来——它判断"模块有没有被 import"，而插件确实被 import 了；冗余在"注册了但没启用规则"这一层。
- **清理可重建缓存**：`.tools/animatics/`（39.5 MB，每次重拍前自清）、`test-results/`（8.4 MB）、会话期 TEMP PoC 残留（~14.2 MB）。
- **逐项核查后确认不可删**：`odiff-bin`（`findBinary` 是差异图的唯一实现）、`knip`（`pnpm deadcode` 门禁）、`@gltf-transform/functions`（`inspect()` 只在 functions 里）、`gltf-validator`、`@fontsource/*`（字体子集原料）、`eslint-plugin-react-hooks`（实测展开 16 条真实规则，与 import-x 相反）、`.tools/blender` 1.27 GB（GLB 必须由它重建，非缓存）。
- `_external/` 历史归档（29.8 MB）**未动**：属用户原始资料与已移出仓库的发行物，删除需明确授权。
- **验证**：`lint` 0、`typecheck` 0、`test` 200/200、`deadcode` 0、`build` 通过。
## 0.6.1 — 2026-11-08 · 关键帧/审查图 HTML+SVG 路线评估（ADR-036）

- **结论先行：关键帧生成方式不换。** 本仓关键帧不是手绘图，而是 Playwright 截取 canonical `stage-frame` 的真实渲染（Canvas 2D / WebGL2 / 2.5D / 少量 SVG）。换成"用 HTML/SVG 画图再导出"会削弱"成片必须来自真实渲染"这条硬约束。
- **审查图不引入排版引擎**（实测判决）
  - `@resvg/resvg-js`（MPL-2.0）：渲染现有 Contact Sheet 时**相对路径 `<image href>` 全部静默丢失**（出 8 个空卡），中文不折行、溢出卡片。修它等于自写资源解析 + 换行引擎。
  - `satori` / `@vercel/og`（MPL-2.0）：为 OG 图设计，需自带字体二进制、不跑 CSS 布局、同样不解析相对 `<image>`。
  - `html-to-image` / `modern-screenshot` / `dom-to-image-more`（MIT）：浏览器内序列化 DOM，本仓已有 Node 侧 Playwright，多一层依赖无收益。
  - **已有 Chromium 就是最合适的工具**：排版、字体、相对路径全对。零新依赖。
  - `animejs` / GSAP 一并否决：动画由教学时钟驱动（ADR-015），补间库会造第二套时间源。
- **顺带修掉两个真实缺陷**
  - **caption 溢出卡片**：原按字符数截断（`length > 82`），而中文宽度约 ASCII 的 2 倍。实测 8/8 条 caption 溢出（最严重 +294 px），页眉标题溢出画布 +83 px、设计意图 +190 px——`<text>` 静默画在 `<rect>` 外，无门禁会失败。改为按像素宽度折行（CJK 1 em / 拉丁 0.55 em），页眉高度由实际行数推导，卡片高度随行数增长。
  - **Contact Sheet 不可分享**：SVG 用 `../renders/` 相对引用，实测复制到其他目录后 8/8 张图静默丢失（画面只剩空卡）。内嵌 base64 会把 6 KB 撑到 13.5 MB。现同时产出自包含 PNG（~390 KB），同浏览器渲染，并断言 SVG/PNG 画布尺寸一致、任一资源加载失败即抛错。
- **验证**：`lint` 0、`typecheck` 0、`test` 200/200、`deadcode` 0、`fonts:check` current、`test:e2e` 9/9、`storyboard:render` 通过；溢出探针从"卡片 8 条 + 画布 2 条"降到**均为 0**。
## 0.6.0 — 2026-11-08 · 四项门禁缺口落地（ADR-035）

- **运动门禁改为画面带口径（并纠正上一轮的错误结论）**
  - 全帧唯一率被底部字幕污染：字幕打印实时读数，所以**无论画面是否在动，全帧唯一率恒为 1.000**。门禁改为测量 `.stage-caption` 之上的画面带，高度在捕获时**实测**（rheostat 字幕带占 89.43% @640×360、94.98% @1920×1080；写死百分比会在其中一个 profile 上错）。
  - 新判据是"有没有连续冻结"而非"每帧都不同"：`identicalRunLengths()` 区分孤立重复与连续冻结。三条 Animatic 的 `longestIdenticalRun` 实测均为 1。
  - **纠正 ADR-034 的一半结论**：变阻器画面带 0.817 不是缺陷。60 帧里 11 帧（2/5/8/21/24/27/30/33/36/52/55/58）画面带与前帧完全相同，是因为追踪小人走到螺旋背面被线圈正确遮挡（实测这些帧 helix `z` 全部 < 0）。这是 docs/05 G3 要求的正确渲染；套用默认 0.9 会把它判成失败。该场景改为在 `shots.json.motion.pictureBand` 声明 0.8 并附实测依据。
- **相邻关键帧差异有数字**（odiff-bin 4.5.0，MIT）
  - `storyboard:render` 新增 `visualDiffs`：每对相邻关键帧的差异像素数、百分比与 diff 图，**忽略字幕带**。实测 `rheo-01→02` 16196 px（0.78%）、`joule-02→03` 928498 px（44.78%）。
  - 抗锯齿比较默认**关闭**：开启后同一对帧从 19860 px 变为 15590 px，而画面里的字与线圈边缘全是 AA 边缘。
  - 定位是审查辅助，不进批准哈希链；身份判定仍以 SHA256 为准（odiff 是另一个解码器）。
- **色彩编码固定为 BT.709**
  - 三条交付 Animatic 与正式媒体现在都带 `tv,bt709,bt709,bt709`；`assertColourTags` 缺标签即失败。强制以 bt601 误读的差异从 4.8% 降到 1.99%。
  - 转换与标签来自同一常量（`tools/storyboard/lib/colour.mjs`）。**只贴标签不改矩阵会更失真**（对 PNG 基准 1.723 → 2.182），所以两者必须同源。
- **分层边界与死代码补自动门禁**
  - 新增 `src/design/` 叶子层，`tokens.ts` 与 `fonts/` 从 `ui/` 下移。渲染器必须能取色，而 `render/` 不得 import `ui/`——留在原地会让规则与渲染需求直接矛盾。
  - `eslint.config.js` 对 `render/`、`domain/`、`runtime/`、`design/` 声明 `no-restricted-imports`；**已用注入非法 import 的方式证明规则会失败**，而非只看"跑通零报错"。
  - `pnpm deadcode`（knip 6.44.2）进基线门禁，抓出并删除 3 个真实死代码：`createHelixLine`（连带 3 个 three 导入）、`readAllStageMetrics`、`motorManifest`。
- **同时修掉的两个真实缺陷**
  - `_external/` 未进 eslint `ignores`：会话中途自动生成的备份目录让 `pnpm lint` 凭空出现 97 个 `no-undef`。
  - 字体门禁按设计触发两次：新增中文说明进入语料后 `fonts:check` 失败，重建后 774 → 778 码位。
- **验证**：`lint` 0、`typecheck` 0、`test` 200/200（18 文件）、`deadcode` 0、`build` 通过、`test:e2e` 9/9、`storyboard:render` / `storyboard:animatic` 三场景通过、`export:media` 在 0 批准下仍按设计失败。
## 0.5.0 — 2026-11-08 · 第三轮全面深审（ADR-033）

- **物理与教学缺陷**
  - 焦耳热：画面打印的每一项 Q = I²R·Δt 改用该段**已流逝**时间，并新增机器断言 `formula_sum_round`；此前段内帧会出现「Q = 6.0 J，公式算得 8.0 J」的自相矛盾。Q–t 曲线改为画到当前采样点，不再在 t=0 就画出整条未来曲线。
  - 电动机：库仑摩擦停转判定改为沿**当前转向**比较驱动转矩。此前反转电源/反转磁极后 `|drive| ≤ friction` 每过一次零速就判停，教学主张「反转电源即反转转向」在模型里不成立。新增 `dc-motor.behaviour.test.ts` 覆盖反转、无换向器、手动换接。
  - 变阻器：迁移挑战的正确答案曾与自己的反馈文案矛盾（A+C 被判「移到 B 端」却提示「P 到 A 越长」），现由 `activeSegment` 推导；四格「显示结论」改为逐格给出可核对的因果句。
  - 变阻器资产：`Upper_Rod` 连续整根穿过滑片本体，现拆为两根带让位间隙的短杆（`Upper_Rod` / `Upper_Rod_Right`），并同步 `rheostat.source.json`、Validator 合同与运行时节点校验。
- **结构收敛**
  - `rheostat-circuit.ts` 不再自带一份端子对拓扑：阻值、有效段、路径统一由 `rheostat.ts` 的单一 `TOPOLOGY` 表导出，新增 19 条一致性测试锁死。
  - 二维回路图删除「随阻值变暗的灯泡」：`calculateRheostat` 是纯端子对模型，从不计算串联分压；同时修正端子标注只写一份坐标、C/D 柱压住滑杆的几何错误。
  - `Watermark` 从 `ui/` 移到 `render/`，可见性存储移到 `runtime/`，`ui/StageFrame` 不再被渲染层反向依赖（原先形成 `render → ui → render` 环）。
- **门禁补强**
  - `shots.json` 新增 `anchors`：静帧必须声明在成片时间轴上的位置，且其自身进度必须与声明一致（一帧容差）。`storyboard:render` 现在会打印「在成片轨道上 / 仅供审查 / 与 shots.json 不同的 setup（未进入成片）」三类帧。
  - 场景状态改为经 `publishStageMetrics()` 发布快照，`data-*` 只作回退。此前断言读取的是 React 提交瞬间的 DOM，标题节点在水合/替换之间被读到「属性不存在」，正确的帧被判失败。
  - 字体子集语料新增 `storyboard/*.md`（661 → 766 码位），审查用语与画面用语同步更新时不再漏字。
  - `useTeachingClock` 重新起步时按 rAF 时间戳增量推进，标签页节流不再让教学时刻落后墙钟。
  - WebGL 帧循环改为资产就绪后启动（此前 GLB 下载全程空转渲染），`preserveDrawingBuffer` 只在 render-only 采样时开启。
- **大砍非必要面**
  - 移出仓库：13 个绕过 `stage-frame` 的单文件 HTML 课件与远程构建截图、5 份静态子代理提示词、3 段无法与 `SHA256_manifest.csv` 对账的旧视频（约 8.2 MB）。全部归档在本地 `_external/`（已 gitignore），Git 历史仍可恢复。
  - 删除 9 条死 CSS 选择器与 4 个未被任何渲染器使用的颜色令牌。

## 0.4.1 — 2026-11-07

- Fixed the four-panel/observe wire diagram drawing the default A+C connection as a C+D short circuit and B+D as A+D: terminal routing is now a strict per-terminal lookup (`terminalAnchors`), and the diagram's resistance/effective segment come from `calculateRheostat` instead of a re-implemented formula (ADR-032).
- Aligned the compact four-panel diagrams with the project contract: no bulb, battery, switch or formula line — the full teaching circuit stays in the observe stage only.
- Consolidated the storyboard pipeline: new `tools/storyboard/lib/` holds the single approval-state machine (6 states), a timeout-guarded subprocess runner, shared CLI parsing, frame statistics and the capture browser host; `export:media` now writes the BLOCKED marker on any post-gate crash.
- Made the filmstrip receipt truthful: the FFmpeg `select` filter and the reported indices derive from the same array, so first/last frames are actually sampled.
- Motor τ readout now uses the same `appliedTorque` as the integrator (includes Coulomb friction), so the displayed torque is the torque that drives the rotor (docs/05 G8).
- e2e: added four-panel terminal/bulb assertions, a 1920×1080 canonical-stage check, and moved debug screenshots to the ignored `test-results/` so runs stop polluting the tracked `evidence/` tree.
- Removed the unused `jsdom` devDependency; bumped `@playwright/test` to 1.65.0; corrected `engines` to `node >=22.18` (the pipeline imports `src/domain/*.ts` directly, which needs Node type stripping).
- Added missing `tokens.test.ts` (stage background mirror + canvas font contract) and dropped the dead `TYPE_SCALE`/`MONO_STACK` tokens and watermark re-export.

## 0.4.0 — 2026-11-07

- Made the canonical 16:9 Stage the only capture target for keyframes, Animatics and delivered media; removed full-page screenshots and the fixed 60-frame/2-second recipe.
- Added `storyboard/shots.json`, render-only mode, a Joule scene manifest and one `rheostat / joule / dc-motor` registry.
- Added Contact Sheets, 12 FPS Animatics, SHA256-bound approvals and a fail-closed media gate that re-renders current keyframes and Animatics before encoding.
- Removed classroom full screen and global keyboard transport from the core workflow; browser tests now protect the actual render/Stage boundary.
- Trimmed `deliverables/releases/` to the latest `0.3.2` archive; older zips remain retrievable from git history.
- Removed the unused `SceneLifecycle` state machine; scene lifecycle is React-native (lazy = load, ErrorBoundary = error, unmount cleanup = dispose) and docs/02 now records that as fact.
- Added `src/domain/easing.ts` (pure, unit-tested) so shot easing is an explicit choice (docs/05 G3); default stays `linear` until the storyboard declares otherwise.
- docs alignment: PRD output rules match the 0.4 exporter (16:9 stage capture, 1:1 teaching duration from shots.json, opt-in palette GIF); docs/02 directory section reflects the real single-package layout and React-native lifecycle; M5 no longer lists performance as a gate; task write-scopes point at `src/render/`; AGENTS source-of-truth now includes dc-motor scene.json and the storyboard contract.
- Locked `profiles.animatic`/`profiles.media` to explicit video encoder fields and `profiles.gif` to explicit palette fields in `storyboard/shots.schema.json`; the exporter now derives its report and ffprobe expectations from those profiles instead of stale hard-coded text.
- Clarified that persistent keyframe PNGs live under `storyboard/renders/`; full media PNG sequences are temporary `.tools/` cache files unless a separate delivery contract requests them. Added receipt/profile/state-isolation notes to the animation production record.
- Decoupled the Joule teaching timeline from the coarse 0.1 s UI step (`0.01 s` scene precision) so 12 FPS Animatics do not repeat quantized states; the workbench now starts from the shot plan's declared `setup.t`.
- Keyframe and Animatic approvals now bind the shot plan and storyboard contract digests in addition to image/video hashes; invalid motor `manualSwap=true` declarations fail before rendering instead of being silently ignored.
- Formal media export now refuses scene subsets before writing the global release marker; scene durations/setup are read from the shot plan, render-only watermark visibility is deterministic, and missing static assets return 404 instead of an HTML fallback.

## 0.3.2 — 2026-11-07

- Added the P0 classroom controls that were still missing from the PRD: full screen (F07), the three-line author watermark (docs/01) and keyboard transport (docs/04: Space play/pause, arrows single-step).
- Fixed the red path segment ending on the underside of the coil at p=0.25/0.75: the highlight and the slider carriage now snap to the top-of-coil turn the tongue can actually touch.
- Made the e2e gate reproducible: its own server per run, no trace-file contention, port overridable via `E2E_PORT`.
- Accepted the four-panel view as a 2D same-source diagram (ADR-017) and recorded the teaching clock, pixel evidence and A+B circuit decisions as ADR-015..018.

## 0.3.1 — 2026-11-07

- Added a diagnosable React error boundary so unexpected scene failures do not become a black screen.
- Strengthened G2 pixel evidence by measuring distance from the known WebGL clear colour instead of accepting the background as rendered content.
- Added regression tests for the false-positive pixel check and the UI fallback contract.
- Fixed an intermittent negative requestAnimationFrame delta in the shared teaching clock that could trigger the new error boundary in throttled Chrome/Edge tabs.
- Unified scene playback around a deterministic teaching clock with pause, seek, step, speed and reset semantics.
- Parameterized the Joule model controls and read rheostat and motor defaults from versioned scene manifests.
- Corrected the A+B ideal circuit resistance regression and added coverage for the C+D rod-only path.

## 0.3.0 — 2026-11-07

- Strengthened pixel evidence so a cleared background cannot pass as a rendered model.
- Added three-browser P=0/0.25/0.5/0.75/1 path captures and repeated scene-switch verification.
- Rebuilt the final offline classroom package from the frozen three-scene runtime.

## 0.2.9 — 2026-11-07

- Optimized the Three.js rendering path to update tracker positions without recreating meshes each frame.
- Verified repeated scene switching and the final three-scene offline package.

## 0.2.8 — 2026-11-07

- 发布元数据改为三场景离线课堂包，包含滑动变阻器、焦耳热和直流电动机。
- 更新启动说明和 release manifest 的场景清单。

## 0.2.7 — 2026-11-07

- Finalized the offline package verification with all three teaching scenes.
- Added the DC-motor 2.5D scene and deterministic MP4/GIF media export.

## 0.2.6 — 2026-11-07

- Included the DC-motor scene in the portable classroom package.
- Added a second offline acceptance screenshot for the motor scene.

## 0.2.4 — 2026-11-07

- Added explicit over-current warning using the documented 2 A teaching example.
- Kept the path tracker stable: red tube is rebuilt only when connection or P changes; tracker position updates without GPU object churn.
- Bundled third-party notices and project licensing status with the classroom release.

## 0.2.3 — 2026-11-07

- Added point/person path tracking, progress controls and x-ray display.
- Verified a freshly extracted offline package in Edge with all external requests blocked.

## 0.2.2 — 2026-11-07

- Added a real Blender-authored GLB and WebGL2 loader with visible-pixel evidence.
- Split lazy-loaded scenes; added Chrome, Edge and Chromium browser gates.

## 0.2.1 — 2026-11-07

- Added portable Windows offline launcher and immutable release manifest.

## 0.2.0 — 2026-11-07

- Established the predicate-first rheostat lesson, four-panel comparison and maximum-resistance challenge.
