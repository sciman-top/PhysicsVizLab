# Changelog

> 本文件按发版记录，版本号对应 `package.json`；未发版的变更不在这里逐条补记，见 `docs/09_决策记录.md` 与 git log。

## 0.9.5 — 2026-12-14 · AI 配图线收口：锁定环境、来源登记、发布审计与许可/文档补全（ADR-062）

- **锁定 Python 环境（替代全局安装）**：`tools/diagrams/` 与 `tools/diagrams/iopaint-env/` 两个 uv 项目（`uv.lock` + `.python-version` 3.11）。IOPaint 上游已归档且元数据自相矛盾（`Pillow==9.5.0` vs rembg `pillow>=13`；忠实解析落 transformers 5.x），iopaint-env 用 override 钉版复现实测可用版本集；实测同 ROI 同掩膜下新旧环境 LaMa 输出 SHA-256 逐字节一致，掩膜外 0 像素变化。`lama-erase.py` 自动经 `uv run --project tools/diagrams/iopaint-env --frozen` 调用（`PVL_IOPAINT_BIN` 可覆盖）；`.venv/` 入 `.gitignore`/`.antigravityignore`/eslint（`**/.venv/`，flat config 模式为根相对，嵌套目录需 glob）。
- **来源登记 sidecar**：`tools/diagrams/diagram_source.py` 为每张配图维护 `assets/diagrams/<slug>/source.json`（origin/processing/verification/thirdPartyMarks 人填段 + files[] 机器段），三张既有配图已补建并如实标注 `recordStatus: partial`（生成服务/提示词未记录）；机器段由新增契约测试 `src/contracts/diagram-source.test.ts` 门禁与磁盘一致（含 SVG 引用层完整性）。
- **发布审计（review aid）**：`publish-diagram.py` 新增与上一版的改动区域高亮（ImageMagick `compare`）与 OCR 标签清单（Tesseract chi_sim+eng，`--audit-only` 可单跑，外部工具缺失自动跳过）；标定记录在册：小铭牌召回 12/13、描边大标题仅 2/11，人工 GB 清单不因此免除。中文 OCR 词库 `chi_sim.traineddata`（tessdata_fast，Apache-2.0）落 `.tools/tessdata/`（gitignored）。
- **许可与登记面**：`REUSE.toml` 与 `CONTENT_LICENSE.md` 将 `assets/diagrams/**` 纳入 CC BY-NC-SA 4.0；docs/07 登记配图工具链（IOPaint 归档状态、迁移触发）、AI 配图线专节与四个增量标杆（Carbon Motion / OSP Tracker / fast-check / 课标条目映射）；docs/04 删除退役视频轨与失效脚本引用、qualityGovernor 三档画质写入正文；docs/08 登记 ComfyUI 模板"未验证、无环境"并把已落地技能更新为三项；`diagram-precision-retouch` 技能拆分为 SKILL.md + 2 references，新增 `tools/diagrams/README.md`。
- **验证（改动后全量实测）**：`py_compile` 14 文件、`lint` 0、`typecheck` 0、`test` 277/277（33 文件）、`deadcode` 0、`fonts:check` 通过（6 文件 / 693 码位）、`build` 0、`build:deliverables` 0（4 单课并发重建）、`verify:attribution` PASSED（5 checks，绑定 BUILD_SHA256）、`test:e2e` 12/12（38.6 s）；环境等价性与 OCR 标定数字见 ADR-062。
- **同日第三切片（ADR-063）**：三张 `source.json` 的 origin 按作者口述补填（多个 AI 生成服务混用、逐张参数未记录，`recordStatus` 如实保持 partial）；新增 `tools/blender/compare_hdri_lookdev.py` 用 Blender 自带 8 张 CC0 棚拍 EXR 对母件子集做三变体同机位渲染（`_external/lookdev/hdri-compare/`），裁决"HDRI 只作 IBL 反射源、背景与接触阴影保持程序化"，实施时机绑定母件库迁移教具重建切片；本切片零交付像素改动。
- **同日第四切片（ADR-064，教具材质真源迁移 + HDRI IBL 落地）**：电动机 9 材质 / 变阻器 7 材质改由 `physicalMaterials.json` 驱动（教学编码色与漆包黑为声明式覆盖；陶瓷/铸铁/铭牌贴图载体保留自定义并登记后续项）；两件 GLB 经 `build:models` 重优化校验（电动机 475→306 KiB、变阻器 583.6 KiB 持平；节点稳定合同 39/67 保持，材料 14→12 / 10→8）；新增 `src/assets/studio-512.hdr`（393 KB CC0）与 `upgradeStudioEnvironment()`——程序化首帧 + 异步 HDRI 仅换 IBL 反射源，离线链抽取 Radiance 载荷（3D 单课 +313 KiB）、验收器等待 `data-studio-env` 保确定性；全门禁绿（test 277/277、verify:attribution PASSED、e2e 12/12），运行时探针 `hdri-studio-512` + 两课 1080p 截图逐一肉眼对照（金属反射增强、教学编码零回归、曝光无需补偿）。工程教训入册：rolldown 懒绑定 `startsWith` 常量折叠会死码消除离线分支（改用运行时正则）；`HDRLoader.parse` 返回 texData 而非 Texture（按字段合同手工组装）。
- **同日第五切片（ADR-065，社区吸收 + 参考图登记 + reduced-motion）**：一手核对约 100 个仓库与 33 个规范页后，把社区硬规则并入现有技能而不安装技能包——`blender-physics-studio` 新增 `references/assembly-pbr-and-export-verification.md`（数据贴图 Non-Color、法线 +Y/`--dx-normal`、灯泡额定功率≠辐射功率、Blender 4.5.13 LTS 实测的装配陷阱与连接图校验、导出验证纪律；5.3 专属 API 不照搬），`physics-interactive-lesson` 新增「界面动效时长与 reduced-motion」一节并补 DIRECT 入口与 OSP 现状，`diagram-precision-retouch` 新增「生图调用与来源登记纪律」；`docs/07` 登记六行新标杆、PhET 逐仓许可事实（仿真仓未检出许可证、`skiffle` 为 GPL-3.0）、**触发即装清单**与四行不采用项，`docs/08` 同步登记。新增参考图 `references/legacy/家庭电路教学示意图_2K.png` 经 `integrity:rebuild` 纳入清单（49→50，`docs/11` 记为 C 级：只作版式与视觉意向参考）。reduced-motion：新增 `src/runtime/reducedMotion.ts`，`prefers-reduced-motion: reduce` 下关闭 `.lesson-page` 入场动画，电动机「复位」与变阻器视角复位直接吸附到默认视角，被演示的物理运动不受影响。验证：`verify:integrity` files=50、`lint` 0、`typecheck` 0、`test` 280/280、`deadcode` 0、`build`、`build:deliverables`、`verify:attribution` PASSED、`test:e2e` 15/15（新增 3 条）。本切片未安装任何工具。
- **同日第六切片（ADR-066，贴图载体材质迁入注册表，ADR-064 后续项）**：`physicalMaterials.json` schema 1.1→1.2，新增可选字段 `textures`（albedo / ORM 的仓库路径或程序生成器、色彩空间、图像名、`linkOcclusion`）、`baseColorLinear` 与 `doubleSided`，并新增 4 个载体条目（`rheostat-ceramic-glaze`、`rheostat-cast-iron-painted`、`rheostat-nameplate-aluminum`、`dc-motor-power-housing`）；`tools/blender/pbr_materials.py` 承载贴图接线（与旧 `make_material` 连法一致，贴图缺失即 fail-closed，铸铁 MR 生成器逐行迁入），并加守卫：载体条目声明了不接线的 IOR/涂层/体积标量即报错。两份 `build_*.py` 删除 5 个贴图加载函数与 2 份 `make_material`（净减 205 行），GLB 材质名不变。**重建后两件 GLB 的 SHA-256 与 `scene.json` 登记值一致**（`scene.json` 零变化）；`validate:models` 两件 PASS、`validate:lab-library` PASS（15 材质 / 11 集合）；4 个机位迁移前后截图像素差异 AE=0/RMSE=0，迁移前后 GLB 材质块 20 项逐字段一致。**遗留项**：`pnpm nameplates:build` 不能复现已提交贴图（重跑后 7 张全部被改写，带文字的 5 张约 70%–75% 像素不同），操作警示已写入 `docs/04`、`README_先读我.md` 与 `blender-physics-studio` 技能，权威版本待作者裁决。

## 0.9.4 — 2026-12-06 · 二轮审计收口：矛盾修复、媒体证据链重批核清与 0.9.3 残留入库

- **文档矛盾与引用失真修复（三路只读审计 + 逐项亲核）**：`tasks/T12` 冻结基准哈希 `9D266797…` 改指真实载体 `references/legacy/`（合集文件现哈希 `4cfbb798…`，改述为 V3 同源构建产物）；`docs/07` 专项授权登记更新为 `references/legacy/` 现路径（保留 2026-12-04 登记时点括注），并统一四处 `assets/SOURCES.md` 旧口径为 `THIRD_PARTY_NOTICES.md` 唯一登记载体、技能附文路径补全防与根 `references/` 混淆；`docs/02` 目录树补 `src/lookdev/`、`tools/lookdev/` 与 ADR-050 模块；`docs/09` ADR-041 补 `build:offline` 收口注记；`.gitignore` 两处过时注释更正；`.antigravityignore` 补三个守卫模式（`deliverables/qa/`、`deliverables/releases/*/`、`.dsh-acl-recovery/`）并声明以 `.gitignore` 为准。
- **0.9.3 后未提交收尾入库**：`labAudio.ts` 微音效试点下线的文档/技能同步（ADR-050 修订口径：评估后取消，声学专项按需重评）；`eslint.config.js` flat config 重复 `no-restricted-imports` 块按层去重（ESLint 覆盖语义下重复块会相互抵消）；`knip.json` 补登 `cinema:*`/`optimize:model:v3` 入口；`export:media`/`storyboard:render`/`storyboard:animatic` 系列与 `verify:lesson:rheostat` 去 `npm run build` 间接层，改 `tsc -b && vite build` 直连。
- **媒体证据链重批核清（fail-closed 闭环）**：`export:media` 判定 21/21 关键帧 `stale-approval`（dd3ba6c 三课运动改动后未重批，旧 `release.json` 声明的 gate 哈希与磁盘失配）→ 按制作主链重拍（重拍与已审 Contact Sheet 逐字节一致，确定性得证）→ **作者书面授权下 AI 视觉代审**：三张 Contact Sheet 与三张胶片带逐帧复审（变阻器 p=1%→100% 红段单调生长、焦耳热三段斜率 2 W→8 W→16 W 精确吻合 I²/R 倍增且 8+32+64=104 J、电动机 ω 上升与换向死区减速凹陷符合动力学）→ 21 帧与 3 Animatic 重批（批准记录 `--by` 如实标注 AI 代审身份，可随时 `reject`/`revoke` 重批）→ `export:media` 恢复 `RELEASED`，两份 gate 回执哈希（`fb48b847…`/`818b6238…`）与 `release.json` 声明逐字节闭环，rheostat MP4 与上一 RELEASED 版逐字节一致（确定性重编码）。`tools/lookdev/capture-v3-modes.mjs` 同步 dd3ba6c 精简后的按钮文案（`下一步`/`播放`/`暂停`/`显示有效电阻`），六模式 file:// 零外网实测恢复可用。
- **文档状态同步**：`tasks/T12` S4 失配警示核清、STATUS 更新（余项仅 C3/C4 真机实测）；`docs/06` T12 行同步。
- **验证（改动后全量实测）**：`lint` 0、`typecheck` 0、`test` 284/284（28 文件）、`deadcode` 0、`verify:integrity`（49/49）、`test:e2e` 11/11（31.8 s）、`export:media` `RELEASED` + 哈希闭环、`verify:lesson:rheostat` 整链 exit 0（`validate:model:v3` → `tsc -b` → 离线三课构建 → 合集壳 → 六模式实测，零外部请求）。

## 0.9.3 — 2026-12-06 · ADR-044~049 收口与全仓冗余清理、契约对齐

- **前期演进补记（ADR-044~049，详述见 `docs/09`）**：离线交付收口至统一离线合集 `deliverables/PhysicsVizLab合集/`（轻量按需目录壳 `index.html` + 16:9 极简独立单课 HTML）与三层基线自动归档（`_external/versions/`）；《滑动变阻器》完成 T12 S1–S3 整杆工业级 V3 重构并切换为仓内同源构建；《焦耳定律》单课切为二维德鲁德散射 `P=I²R` 与圆柱截面积联动；《直流电动机》单课拆出实时连续动力学 `MotorLiveCanvas`；三课统一落地按需「原理与模型说明」弹窗、GB/T 3100–3102 国标物理排版（`PhysMath` / `canvasMathFont`）与确定性动画立项 5 步定型规范。
- **本轮全仓清理与架构收口**：
  - **清理本机可重建缓存/备份（~570 MB）**：删除 `assets/models/candidates/rheostat-v3/rheostat-v3.blend1`、`.tools/media/`、`.tools/animatics/`、`.tools/locks/`、`.zcode/`、`_external/cleanup-20261205/` 与 `tsconfig.*.tsbuildinfo`。
  - **归档并移出孤立/废弃已跟踪文件（恢复入口 `_external/cleanup-20261206/` 与 `_external/evidence-archive-20261206/T12/`）**：下线 ADR-044 已摒弃的 `--lite`/`--ultra-lite` 无 3D 变体与巨型合集脚本（`RheostatLiteLesson.tsx`、`RheostatLiteCanvas.tsx`、`package.json` 的 `build:offline*`、`__PVL_LITE__` 宏）；归档零引用一次性脚本 `tools/lookdev/capture-v3-ladder.mjs`（移除 `knip.json` 硬豁免）与零生产调用 `src/domain/integrator.{ts,test.ts}`；将 `evidence/T12/{frames,modes}` 28 张 lookdev/模式原帧 PNG（~18.7 MB）归档并纳入 `.gitignore`/`.antigravityignore`，Git 仅保留 JSON 回执与 3 张自包含 Contact Sheet。
  - **工程与契约修复**：抽取 `tools/media/discover-scenes.mjs` 消除 `build-offline-html.mjs` 与 `build-catalog-pack.mjs` 重复发现逻辑并删除旧目录常量；将 `RheostatLookDev` 严格限为 `import.meta.env.DEV`（生产 `dist/` 零 LookDev chunk）并在 `eslint.config.js` 纳管 `src/lookdev/` 边界；`.github/workflows/ci.yml` 切换为 `validate:model:v3` + `build:deliverables`；`vite.config.ts` 补齐 `__PVL_OFFLINE__: false`；`.antigravityignore` 同步 `deliverables/PhysicsVizLab合集/`；`src/scenes/rheostat-v3/legacyAdapter.ts` 消除 `R_MAX_OHM`/`V3_WIRE_TURNS` 二次硬编码并改直读 `manifest.ts` 与 `rheostat-v3.source.json`；`scenes/electricity/joule/scene.json` 与 `JouleLesson.tsx` 显式写明工作台成片轨（`Q=I²Rt`）与独立课堂轨（Drude `P=I²R`）双轨口径；`tools/fonts/build-subset.py` 补齐新画布渲染器（`JouleDrudeCanvas`、`MotorLiveCanvas`、`RheostatV3Canvas`、`RheostatQuad2D`）并重建字体子集（6 文件 / 741 码位）。
  - **文档与规则单源化**：合并 `docs/09` 重复的 ADR-043/043b；统一 `AGENTS.md`、`README.md`、`README_先读我.md`、`deliverables/README.md`、`tools/blender/README.md`、`docs/00,01,02,04,05,06,07,10`、`tasks/T07~T12`、`.agents/skills/physics-interactive-lesson/SKILL.md`（修正“晶格色温”措辞违背“三不混”）、`src/design/fonts-noop.ts` 注释与 `evidence-template/*` 中的交付路径、脚本名、T12/V3 真源与 `release.json` 实时回执口径。
- **验证（改动后全量实测）**：`lint` 0、`typecheck` 0、`test` **267/267**（24 文件）、`deadcode` 0、`verify:integrity`（49/49）、`validate:model`（0/0/0 + geometryAudit PASSED）、`validate:model:v3`（0 errors + continuousRod/sliderClearance/contact/uvTex 全 true）、`fonts:check`（6 文件 / 741 码位）、`build` 0、`build:deliverables` 0（`index.html` 13.4 KiB + 变阻器 2.40 MB + 焦耳定律 296 KiB + 直流电动机 296 KiB）、`test:e2e` **11/11**（28.9 s）。

## 0.9.2 — 2026-12-05 · ADR-043 落账：多形态离线矩阵、Scene Director 协议与媒体链首次 RELEASED

- **裁决摘要（ADR-043，补充 ADR-041/042；详情见 `docs/09`）**：① 四形态同源离线矩阵——`build:offline`（全量 3D 2.53 MB）、`build:offline:lite`（零 Three.js/GLB + 自托管字体 1.26 MB）、`build:offline:ultra-lite`（零 3D/GLB/WOFF2 317 KB）、`--scene <id>` 单场景定向版；lite 2D 渲染器消费与 3D 同一份 domain 输出，非第二物理实现。② 一核三壳：`RheostatLessonCore` 单实现 + 3D/2D 双壳，`App.tsx` render/studio/classroom 三模式（`?mode=classroom` 为 ADR-042 课堂壳），`scenes/registry.ts` 编译期树摇。③ Scene Director 协议（`src/runtime/sceneDirector.ts`）：媒体管线由 UI 中文标签驱动改为 UI 无关状态总线（同一批 React setter，非第二实现），就绪握手泛化。④ `shots.schema.json` 新增 shot 级 `setupOverride` 与关键帧 `tracks` 插值（已批准 shots.json 未动，能力备而未用）。⑤ `HelixCanvas` 按需渲染、`export:media` 三场景并发导出、跨帧率运动门禁标尺修正——30fps 鸽巢阻断解除，`release.json` 首次 `RELEASED`（证据 `evidence/T07/media-export.json`）。⑥ 字体子集语料收敛（800→707 码位）。⑦ 预留件 `src/domain/integrator.ts`（RK4/半隐式 Euler，零调用，回收条件见 ADR）与新增 CI（`.github/workflows/ci.yml`）。
- **收口与清理（本版文档切片）**：工作区约 1100 行未提交改动此前自称"ADR-043"但决策记录缺失，本版补写 ADR-043 正文并同步 deliverables/README（四形态产物表）、docs/06（T12 任务书登记）。V3 内容冻结基准 `变阻器-滑动变阻器教学动画-最终正式版.html`（SHA-256 核对一致）归档至 `_external/deliverables-archive/v3-baseline-20261205/`；删除磁盘残留 `dist-offline/joule-ultra-lite/`、`tools/fonts/__pycache__/`、`_external/cleanup-20261205/ft5.log`。建 `tasks/T12_变阻器V3视觉重构与课堂交互.md`（NOT STARTED，证据落 `evidence/T12/`）。
- **验证（收口后实测）**：`lint` 0、`typecheck` 0、`test` 220/220（21 文件）、`deadcode` 0、`test:e2e` 11/11（含 lite/ultra-lite 三变体 file:// 与零外网断言）、`build:offline:lite` 1.26 MB / `build:offline:ultra-lite` 317 KB 自检通过、`fonts:check` 707 码位 current、`storyboard:check` / `storyboard:animatic:check` exit 0（批准回执为准）。

## 0.9.1 — 2026-12-04 · 滑动变阻器 V3 升级合同：基线翻转、独立课堂轨与连续导电杆（ADR-042）+ 第二轮独立评审修订

- **裁决摘要（ADR-042，修订 ADR-033 第 2 项、补充 ADR-041；详情见 `docs/09`）**：作者现用课件 `deliverables/变阻器-滑动变阻器教学动画-最终正式版.html`（本机忽略资产，SHA-256 `9D266797…672CD7`，即归档的"最终交付-13"离线版）成为 V3 的内容/6 模式/8 步组装/两类四格/中文文案**冻结验收基准**，在仓库内重建视觉层；课堂交互发布为与媒体轨并行的**独立轨道**（缺一体机实测只阻断对应机型声明）。结构改判：`Upper_Rod` 恢复为一根连续导电杆，修复随 V3 首个切片落地，本版未改运行代码与资产。
- **第二轮独立评审修订（本版）**：① 对照阶梯拆成真正的单变量（几何 → 材质所有权 → 棚拍 IBL → 地面接触阴影 → 色调映射四臂 → 像素预算），并写明"现版"是无色调映射直出。② 冻结清单机器回查发现 28 条用户可见文案漏项，逐字总表与提取脚本补入交接包（`_external/handoff-v2/`，不入库）。③ 全库旧口径（"离线发行包/课堂发行已移出"、"21 帧待批准"）对齐为"以回执为准"。④ 勘误：旧课件"从 CDN 加载、各 170 KB"针对 2026-11-08 移除的版本；本机现存同名文件是作者其后的离线版（815,664 B，全文件无外链），移出交付位的依据不变（第二物理实现、绕过 GLB 合同、不经构建管线），定性见 `deliverables/README.md`。
- **留作者裁决（Agent 不代决）**：组装步数（源码注释写 9 步、实现为 8 步，按 8 步冻结）；视觉基调与色调映射定版；C 组 5 项科学性修正；冻结清单是否入库；FFmpeg GPL 分发合规处置（见 `docs/07`）。（注：`docs/07` 专项授权已由作者本人于 2026-12-04 登记落盘。）
- **未执行**：`build`、`test:e2e`、`validate:model`、`storyboard:check`、`export:media` 本版未重跑（仅文档与版本号变更）；V3 的任务书（`tasks/T12`）由执行会话开工时建立。
- **验证**：`lint` 0、`typecheck` 0、`test` 210/210（19 文件）、`deadcode` 0（`5bb339c` 与本版提交前各实测一次）；`storyboard:list` 21/21 approved、`storyboard:animatic:list` 3/3 approved（只读查询）；`deliverables/electricity/release.json` 仍为 2026-11-08 的 `BLOCKED`——批准后尚未重跑 `export:media`。
- **2026-12-05 仓库清理与契约收口（`5dfb1a0` / `0eba93c`）**：归档旧包 `rheostat-0.3.2.zip` 与历史日志/截图至 `_external/`，修复 `THIRD_PARTY_NOTICES.md`、证据模板与 `T01~T08` 断链/矛盾；修复 `vite.offline.config.ts` Vite 8 警告、精确锁定 `@gltf-transform/*`、修复 `package.json` 在 `corepack pnpm` 下的子构建调用、统一三场景工作台标题与模型边界说明单源消费 `scene.json`、加固跨层契约测试。实测 `export:media`：KF0（21/21）与 AN0（3/3）全绿，但 30fps 成片在 `rheostat` 触发 `max consecutive duplicate frames 2 exceeds 1`——根因为鸽巢原理（5 s × 30 fps = 150 帧 > 101 个整数百分比）叠加小人绕至陶瓷筒背面合法物理遮挡（`helix z < 0`），留待 V3 镜头合同迭代一并定版，不擅自修改已批准的 `shots.json` 或 `stage-frame` 画面。
- **2026-12-05 二次收口（`40cb63a` / `01d03d4` / 本条）**：独立审计后修复 11 处文档矛盾——AGENTS.md 入口脚本改 `storyboard:` 全名并注非穷举、门禁括号补 KF0/AN0/FS0、docs/00 课堂轨 ADR 误引勘误、docs/05 建议门禁补 `deadcode`/`fonts:check`/`verify:integrity`、docs/06 T07/T11 共同待办口径、docs/09 ADR-007/021/027/038/039/041 状态与勘误注记、docs/03 补 V3 四格口径注记、docs/11 补登 `references/legacy/变阻器.html`、deliverables/README 当前内容表补列两个 gitignored HTML、tasks 六份归档路径补 `evidence/` 层级；CHANGELOG 0.7.0~0.9.1 瘦身为摘要+`docs/09` 指针（保留验证数字）。归档移出零引用孤儿样张 `evidence/storyboard/animatic-samples/`（9 张，先归档后删）。磁盘核实后删除 `_external/workspace-backup-20261108-0843/`（patch 与快照内容已全部落库）与 `_external/handoff-v2-review-backups/`（三个早于 V2.2 终版的评审快照）；`_external/references-archive/07_原始附件/` 三段 MP4 经核实为用户原始视频（非重复拷贝），保留。门禁：lint/typecheck/test 210/210/deadcode/build/e2e 10/10/storyboard:check 21/21/animatic:check 3/3 全绿（收口前基线实测）；文档切片以交叉引用 grep 复查替代（gate_na）。
- **2026-12-05 三次收口（`de0df42` / `4edbfa0` / 本条）**：三路独立审计后收口残留——①回执口径：5 处"批准后尚未重跑 `export:media`、`release.json` 仍是 2026-11-08 `BLOCKED`"的过期记账（docs/05、docs/06、deliverables/README、T07、T11）统一改为"已于 2026-12-05 重跑并被 rheostat 30fps 重复帧门禁阻断（鸽巢根因见上条），以回执为准"。②批准状态单源化：REVIEW.md、storyboard/README、T11 不再硬编码"21/21+3/3"与锚点计数，唯一权威统一为 `evidence/storyboard/*-gate.json` 回执与 `storyboard:list`/`animatic:list`。③归档：零引用历史审计报告 6 项（AUDIT-20261107/08 的 report、REPAIR-20261107、REVIEW-20261107 两份、T03-T04）并入本机 `_external/evidence-archive-20261205/evidence/` 既有同名日志目录（恢复入口=Git 历史）；`references/rheostat/` 4 张 E 系列 PNG 与 v2-full 同编号图 SHA256 逐字节相同，去重归档至 `_external/references-archive/rheostat-dedup/`，完整性清单重建为 49 文件并 `verify:integrity` 核验；删除零仓内引用的 `GEMINI.md`（不再使用 Gemini CLI；`CLAUDE.md` 与 `.antigravityignore` 保留，后者用途为约束 Antigravity 工作区索引）。④过时引用：docs/11 完整性缺口节改写（MP4 归档、现存 PDF 已被根清单覆盖、53→49）、docs/05 Contact Sheet 体量口径改"数百 KB"、docs/09 ADR-042 回滚清单补 `docs/03`、blender README 补 ADR-042 4.5.9 锁定、deliverables/README 补归档脚本去向、REVIEW.md 补生成物 fresh-clone 重建提示、T07 历史 banner 改指向归档。⑤工具面：`animatic`/`export-all` 删除只认默认值的死 CLI 参数（fps/width/height/positional），渲染参数单源 `shots.json` profile；`render-keyframes` 硬编码 joule 时长 12 改导入 `JOULE_DURATION_SECONDS`；`.gitignore` 删 6 行不会再生成的配置产物条目；`tsconfig.app.json`/`approve-animatic.mjs` 格式修复；`build-subset.py` 补 fontTools 依赖注释。门禁（改动后实测）：`lint` 0、`typecheck` 0、`test` 210/210、`deadcode` 0、`verify:integrity` 49 文件、`storyboard:list` 21/21 approved、`storyboard:animatic --check` 21/21+3/3 approved；`build`/`test:e2e`/`validate:model`/`fonts:check`/`storyboard:render` 为 gate_na（不涉 src 生产代码、场景、模型、资产、字体文案与渲染逻辑）。审计误报订正：`.antigravityignore` 实已含 `*.blend1`，无需修改。

## 0.9.0 — 2026-11-11 · 双形态 HTML 交付：同源内联的单文件离线版（ADR-041，修订 ADR-039）

- **裁决摘要（ADR-041，修订 ADR-039；管线与四条离线强制要求的机器核验细节见 `docs/09`）**：正式交付同时提供多文件 Web 版（`pnpm build` → `dist/`）与单文件离线版（`pnpm build:offline` → `deliverables/物理动画-离线单文件.html`）；单文件版**从 dist 同源字节内联**（不走"旧 HTML 离线化"路线），零外网、file:// 直开、双核极速 metas、WebGL 兜底全部由构建自检与 e2e 断言；旧 `变阻器-*.html` 与并行会话探针维持 ignore、不获交付地位。
- **验证**：`lint` 0、`typecheck` 0、`test` 210/210、`deadcode` 0、`build:offline` 自检通过、`test:e2e` **10/10**（9 基线 + 1 离线）。

## 0.8.0 — 2026-11-11 · 第五轮深审：焦耳 Q–t 轨迹改判累积热量，批准链持久化收口（ADR-040）

- **裁决摘要（ADR-040；P0 细节、契约补记与"评估后不采纳"清单见 `docs/09`）**：① 焦耳 Q–t 轨迹改判**累积热量**（`JoulePhaseState.cumulativeFullJ` 归 domain，渲染器只消费不自算，拐点斜率由回归测试钉住），重拍后呈 2→8→16 W 递增斜率。② 批准链持久化缺口关闭：`approved` 字段首次随 keyframes.json / animatics.json 入库，重拍重批 21 帧 + 3 Animatic，fresh clone 媒体门禁恢复可绿。③ 契约卫生：`render → runtime` 边补入方向表、jsdom 借 `autoInstallPeers` 回潜被彻底移除、舞台背景色回归单源、GIF 确定性编码、docs/05"21 vs 19 帧"等文档矛盾纠正（其中"单文件 HTML 必须离线"规范与 ADR-039 的类别冲突已由 ADR-041 裁决，见 0.9.0）。
- **验证**：`lint` 0、`typecheck` 0、`test` **210/210**（19 文件）、`deadcode` 0、`fonts:check` 799 码位、`storyboard:check` 21/21 approved、`storyboard:animatic:check` 3/3 approved、`test:e2e` 9/9、`validate:model` 0/0/0、`verify:integrity` 53 文件。

## 0.7.0 — 2026-11-08 · 第四轮深审：撤回单文件主交付，锚点门禁改判渲染状态（ADR-039）

- **裁决摘要（ADR-039；撤回四条约束比对、锚点门禁修正细节见 `docs/09`）**：① 撤回 ADR-038 的"单文件 HTML 主交付"——两份旧课件违反四条已写下约束（第二物理实现常数不一致、程序化几何不加载 GLB、CDN 依赖、无构建入口），连同孤儿截图脚本移出仓库（归档 `_external/deliverables-archive/rejected-standalone-html/`）。② 锚点门禁改判"渲染状态"：驱动成片轨道到锚点时刻，`compareStillToFilm` 比对场景自己发布的两份快照（原判据实测结论相反）。③ 补齐真实成片帧（`rheo-00-film-start` / `rheo-09-film-end`）、修掉 joule 参数帧"靠巧合"的 pin、更正 rheostat scene.json 过期资产哈希并改为逐字节比对、删除一条实际不生效的 lint 规则。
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
