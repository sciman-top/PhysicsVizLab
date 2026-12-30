# 开源 CC0 3D 资产选型与工业级写实皮肤/PBR 管线

## 一、合规免费 3D 资产来源红线
引入外部开源资产前必须逐项核对文件级许可并登记至 `THIRD_PARTY_NOTICES.md` 与 `REUSE.toml`：
- **人体/手部解剖底模**：MakeHuman / MPFB2 随附资产（`CC0-1.0`，仅提取 `.obj`/骨架权重，不引入 GPLv3 插件源码）；
- **PBR 贴图与棚拍 HDRI**：Poly Haven / ambientCG（`CC0-1.0`），按需降采样裁剪后本地打包（如 `src/assets/studio-512.hdr`）；
- **严禁**：混入非商用/来源不明的 Sketchfab 模型或未核实许可的 AI 生成贴图。

## 二、四段工业化资产管线（以人手/高精教具为基准）
1. **底模提取与姿态烘焙**：从 CC0 底模提取局部网格与骨架，在 Blender 中摆正教学姿态后应用形变并按运行时显隐拆分子节点；保持水密拓扑与干净 UV（`TEXCOORD_0`）。
2. **Blender Cycles 多通道烘焙**：高模细节（皱纹/关节沟/微孔）烘焙为切线空间 `+Y` 法线、AO 与厚度/曲率图，全部按 `Non-Color` 写入；输出无损 PNG 中间态（`export_image_format="AUTO"`）。
3. **离线瘦身优化（零 WASM）**：统一经 `corepack pnpm optimize:models` 执行 `dedup + weld + KHR_mesh_quantization + EXT_texture_webp`；严禁开启 Draco 或 KTX2（避免独立离线单课 HTML 携带外部 WASM 解码器）。
4. **Three.js 实时写实皮肤着色（单 Pass 预积分 SSS LUT）**：
   - 严禁对整只手或角色开启 `MeshPhysicalMaterial.transmission`（触发整屏二次渲染 Pass，希沃核显帧率雪崩）；
   - 必须直接复用 `src/render/studioLookDev.ts` 的 `createPreIntegratedSkinLut()`、`enhanceRealisticSkinMaterial()` 与 `upgradeStudioEnvironment()`，配合暖润人像三点光（压低冷环境光、配微暖轮廓逆光）实现零额外 Pass 的柔和肤色次表面散射；
   - 若涉及握持教具，手部骨架/根节点必须与所持器物轴向刚性绑定，并在正/侧/背多角度浏览器实渲染核查零穿模。
