---
name: blender-physics-studio
description: >-
  Use this skill when writing or iterating Blender 4.2+/4.5 LTS Python (`bpy`)
  scripts in PhysicsVizLab — either for parametric GLB apparatus authoring
  (`tools/blender/build_*.py`) or deterministic cinema-grade offline MP4 rendering
  (`tools/blender/render_cinema_shot.py`) driven by `src/domain/` trajectories.
---

# PhysicsVizLab Blender 4.x+ 参数化教具与电影级离线渲染工作流

本技能将现代 Blender 4.2+/4.5 LTS `bpy` API 约束、产品棚拍级 LookDev（倒角、AgX、柔光箱、4 GB 显存安全预算）与本仓**“物理真源（`src/domain/`）驱动离线电影轨”**闭环固化为防踩坑 SOP，杜绝 AI 混用已废弃的 Blender 2.8/3.x API 或生成“好看但物理错误”的动画。

> **按需加载参考（Progressive Disclosure）**：
> - 涉及跨引擎 PBR 材质真源（`src/design/physicalMaterials.json` / `tools/blender/pbr_materials.py`）、Khronos glTF 2.0 尺度规范或 `assets/library/lab_kit.blend` 通用教具资产库链接复用时，先阅读 [物理 PBR 材质标准与实验室通用资产库规范](./references/pbr-and-asset-library.md)。

---

## 一、Blender 4.2+ / 4.5 LTS 现代 `bpy` 硬性红线（防废弃 API 报错）

1. **渲染引擎名称**：
   - Blender 4.2+ 中 EEVEE 标识符为 `BLENDER_EEVEE_NEXT`（旧版 `BLENDER_EEVEE` 仅作回退判断），Cycles 为 `CYCLES`；
   - 严禁调用已移除的 `scene.eevee.use_bloom` / `use_ssr` / `use_gtao`（4.2+ 已由光追/合成器接管）。
2. **Principled BSDF 4.x 接口**：
   - `Specular` 已更名为 `Specular IOR Level`；
   - `Subsurface` 已拆分为 `Subsurface Weight` + `Subsurface Scale`；
   - `Coat` 相关为 `Coat Weight` / `Coat Roughness`（不再是 `Clearcoat`）；
   - `Transmission` 为 `Transmission Weight`。
3. **色彩管理**：
   - 统一优先 `scene.view_settings.view_transform = 'AgX'`（低版本回退 `'Filmic'`），保证金属与玻璃高光自然滚落不死白。
4. **坐标系严格映射与 BMesh 实例化（Blender Z-up ↔ Three.js Y-up）**：
   - Blender 导入/导出 glTF/GLB 时自动执行 `(x, y, z)_three ↔ (x, -z, y)_blender`；
   - 凡需与前端代码共享接触点、绕线方程或底座高度（如 `footBottomY`）的脚本，必须读取同目录 `*.source.json`，严禁在脚本里手写第二套魔数尺寸；
   - 创建临时 `BMesh` 一律使用 `bmesh.new()`（严禁调用 `bmesh.types.BMesh()`，Blender 4.5 会抛 `TypeError`）。

---

## 二、两类产出模式与硬件预算（适配本机 GTX 1650 SUPER 4 GB 显存）

### 模式 A｜课堂交互用 GLB 教具建模（`tools/blender/build_<scene>.py`）
1. **工业质感、显隐节点边界与原生铭牌红线**：
   - 所有硬棱边部件（支架、接线柱、滑片、金属块、光学座）必须加微倒角（`Bevel` modifier 或倒角几何），消除生硬 CG 纸片边；暗色铸铁/碳刷在深蓝舞台下需保留适度漫反射底色与粗糙度，避免糊黑看不清结构；
   - 100% 网格基元必须带合法 `TEXCOORD_0` UV 通道，并绑定真实 PBR 贴图或可校准粗糙度参数；
   - 稳定节点名必须与 `*.source.json` 完全一致（供 Three.js 运行时查询与动画驱动），且**严格按运行时显隐边界划分父节点**（例如与换向器配套的径向引线归入 `Commutator_Assembly`，避免隐藏换向器后线圈露出残桩）；
   - 新 3D 教具原生署名、双通道蚀刻与 Khronos XMP 红线（ADR-051 / ADR-054）：所有作者/版权/盲水印参数统一读取 **`src/design/attribution.json`**；经 `corepack pnpm nameplates:build`（`tools/models/render-nameplates.py`，支持发布机通过 `PVL_WATERMARK_SEED` 注入私有种子）将 Albedo 铭牌（自动嵌入 8×8 DCT 频域盲水印 + UTF-8 PNG `iTXt` 版权头）与配对 **glTF 2.0 ORM 激光蚀刻贴图**（`R=1.0, G=Roughness, B=Metallic`，`Non-Color` 经 `ShaderNodeSeparateColor` 接 `Roughness` / `Metallic`）确定性输出至受版本控制的 `assets/nameplates/`（禁放 `_external/`）；建模脚本加载源图必须 **fail-closed（缺失即 `raise FileNotFoundError` 报错）**；署名优先直接烘焙融入**默认视角正面无遮挡的必需主体 PBR 材质**（如白瓷筒左右裸露肩部、电源盒正面一体化面板，亦不与 `20Ω 2A` 等教学规格混成假厂家铭牌）；导出 GLB 时同步写入 `export_copyright` 并调用 `tools/blender/gltf_xmp_helper.py`（或 `corepack pnpm models:xmp`）注入 Khronos 官方 **`KHR_xmp_json_ld`** 元数据包，将 `copyright`、`attributionMaterials` 与 `nameplateSources` 登记进 `*.source.json` 供 `validate:model:*`（含 `KHR_xmp_json_ld`、GLB 内嵌盲水印解码与 ORM 蚀刻通道核验）强校验。
2. **体量控制与出厂验证**：
   - 细长螺旋线/弹簧等高频重复曲面的截面边数控制在 `10–14` 段（避免单个绕线独占 > 50% GLB 体积）；
   - 导出后必跑专项结构校验（如 `corepack pnpm validate:model:v3`）与体量审计（`node tools/models/optimize-glb.mjs <path>`），确保 Khronos `gltf-validator` 0 errors 且 100% UV 保留。

### 模式 B｜电影级概念短片 MP4（`export-physics-trajectory.mjs` → `render_cinema_shot.py`）
1. **物理真源唯一绑定**：
   - 严禁在 Blender 脚本里重新手写物理公式；
   - 先通过 `corepack pnpm cinema:trajectory` 从 `src/domain/*.ts` 导出确定性 `24 fps`（`closed-interval-end-hold`）轨迹 JSON 至 `_external/cinema/`，再由 `bpy` 逐帧写入关键帧。
2. **4 GB 显存安全配置**：
   - **80% 常规高质感镜头优先 `EEVEE`（`BLENDER_EEVEE_NEXT`）**：TAA 采样 `32–64`，1920×1080 @ 24 fps 几分钟即可出片；
   - **关键光学折射/焦散/微距剖切镜头使用 `CYCLES`**：开启 `OPENIMAGEDENOISE`，`samples = 64–96`，`max_bounces = 6`（`diffuse=3, glossy=3`），贴图单边 ≤ 2048 px，单镜稳稳控制在 4 GB 显存内；
   - 严禁在大场景盲目开启全屏重体积雾（Volumetric Scatter）或无上限折射反弹。
3. **三点棚拍布光与景深规范**：
   - 主光（顶部暖白 Area 柔光箱）+ 侧轮廓光（冷白 Area）+ 补光（暖中性 Area）+ 低反射率哑光实验室台面；
   - 微距相机（`lens = 60–85 mm`），景深 `aperture_fstop >= 4.0`——既保留电影焦外质感，又保证关键刻度、接触点与铭牌清晰锐利不糊掉。

---

## 三、视觉闭环自检流程（防盲渲返工）

1. **单帧四视图快检**：先渲染首帧、中帧、末帧与关键接触特写（4 张 1280×720 低采样快图），用多模态肉眼逐一核对：无穿模、无漂浮、高光不过曝、关键物理量与铭牌清晰可读；
2. **整段 EEVEE 预览**：确认运镜节奏流畅无跳变；
3. **正式 1080p 出帧 + FFmpeg 压制（含静态作者与许可容器元数据）**：
   ```bash
   ffmpeg -y -framerate 24 -i _external/cinema/frames/frame_%04d.png \
     -c:v libx264 -pix_fmt yuv420p -crf 18 -movflags +faststart \
     -metadata artist="广州番禺王耀强 (sciman逸居)" \
     -metadata copyright="© 广州番禺王耀强 (sciman逸居) · PhysicsVizLab · CC BY-NC-SA 4.0" \
     _external/cinema/<scene>-cinema.mp4
   ```
   输出 `2.5–4 Mbps` H.264 MP4，确保任意老旧教室一体机硬解满帧播放。

---

## 四、安全与归档纪律

- 修改 `.blend` 或覆盖 GLB 前，先备份原件到 `_external/versions/models/`；
- 绝不覆盖受保护正式资产 `assets/models/rheostat.{blend,glb}` 与 `references/`；
- 引入外部 CC0 贴图/HDRI（Poly Haven / ambientCG）时，即时登记来源、许可证与修改说明至 `THIRD_PARTY_NOTICES.md`（并按需在 `assets/` 下建 `SOURCES.md` 台账）。
