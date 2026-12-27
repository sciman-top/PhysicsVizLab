# 凸透镜成像交互动画——PhysicsVizLab 正式技术设计方案（v2.3.1 最终冻结版）

> **文档状态**：v2.3.1 最终技术勘误与冻结版——基于本地仓库源码（Git 历史旧课程 + Three.js `0.187.0` 真实 Shader/Renderer 源码）与独立数值验算，补齐全部剩余数学定义、物理边界与工程验收缺口。
> **核心原则**：物理正确性 > 视觉效果；数学严谨性 > 动画流畅度；教学价值 > 功能数量；可验证实现 > 理想指标。

---

## 1. 项目定位、仓库实查与历史 URL 兼容契约

### 1.1 本地仓库实查结果
- **已核实基础设施**：`AGENTS.md`、`eslint.config.js`、`schemas/scene.schema.json`（v1.2）、`Three.js 0.187.0`、`src/domain/solvers/optics2d.ts`、`ThreeSceneHost.ts`、`studioLookDev.ts`、`qualityGovernor.ts`、`urlPresets.ts`、`viewportScale.ts`、`StageFrame.tsx`。
- **工作区现状**：旧 2D 实现（`scenes/optics/convex-lens/scene.json`、`src/render/ConvexLensCanvas.tsx`、`src/scenes/ConvexLensLesson.tsx`）在本地工作区处于未提交删除状态，不恢复、不覆盖用户改动；重建沿用历史场景 ID **`optics.convex-lens`**。
- **历史 URL 参数精确兼容契约**（核查 `git show HEAD:src/scenes/ConvexLensLesson.tsx`）：
  | 旧 URL 参数 | 旧含义（实查源码） | v2.3.1 兼容映射与冲突优先级 |
  | :--- | :--- | :--- |
  | `f` | 焦距 `focalLengthCm`（默认 `10`） | 直接映射为薄透镜焦距 `f`（钳制至合法区间） |
  | `u` | 物距 `objectDistanceCm`（默认 `25`） | 直接映射为 `u_source`；物理像距始终由 `(f, u)` 唯一解析计算，**绝不维护第二套像距** |
  | `v` | **光屏距透镜距离 `screenDistanceCm`**（默认 `16.5`） | 仅初始化光屏滑块位置 `x_screen`（钳制至 `[6, 55]`），因此与 `(f, u)` 物理像距无冲突；若 `v` 缺省且 `u > f`，默认吸附至精确像距（超量程则停靠 `55 cm`） |
  | `rays` | 布尔值（默认 `true`），主光路开关 | `rays=1` 映射至五档光路第 2 档（三条特殊光线），`rays=0` 映射至 0 档 |
  | `cone` | 布尔值（默认 `true`），光锥开关 | `cone=1` 时若 `rays=1` 升级为第 4 档（体积光锥叠加特殊光线）；非法值回退默认值 |

---

## 2. 核心功能与明确排除项（保留 v2.3 范围零扩张）

- **模式 A（经典平面实验，初中课堂 v1.0 主线）**：5 标准工况、三条特殊光线独立开关（$u<f$ 第三条为反向延长线过左侧 $F$ 的入射光）、三类光源（F-LED 24 芯片 / 动态蜡烛含底座与燃短、火焰固定 `1.6 cm` / 宽幅均匀面光源）、四套独立遮挡预设（A 半遮挡、B1 左侧 $1.5f\to 3f$ `u_source=16, D=12 cm`、B2 右侧几何阴影、B3 外部平行准直背景）、双材质光屏（`16×16 cm` 白屏漫反射 / 磨砂屏漫透射）、物屏互换留影、虚像区轻量视线提示。
- **模式 B（外部空气理想薄透镜 3D 共轭像，恒 $n'=1$）**：正方体/足球/圆锥 + 7 种状态 + $z=0$ 剖面。
- **独立专题与可选扩展**：Phase 4A 独立非对称介质约化眼（$n'=1.336$）、Phase 4B 真实双球面厚透镜与六类像差实验室、Phase 5 True-3D Loupe 与哪吒轻量 GLB。
- **明确排除项**：实时 $v-u$ 曲线与像速矢量、透镜表面反射双鬼影、波动衍射与蒙特卡洛路径追踪、仿真手指。

---

## 3. 物理模型与适用边界（诚实声明矩阵）

与 v2.3 一致并同步写入 `scene.json` `assumptions` / `nonInferences`：外部薄透镜恒定 $n=n'=1$（折射在 $x=0$ 发生，3D 玻璃仅为外观）；反向孔径积分是几何光学相对照度估计而非波动光学 PSF；磨砂屏为漫透射且实体光束在屏面终止；约化眼非完整生理眼球（首版简化瞳孔与主平面 $H$ 重合）；厚透镜为严格几何像差不含衍射。

---

## 4. 数学公式与勘误补全（全部经独立实算核验）

### 4.1 外部薄透镜 3D 映射、无除零法线与球体 7 状态（保留 v2.3 冻结结论）
- 外部薄透镜恒 $n'=1$，$x_2 = \frac{f x_1}{D},\ y_2 = \Delta y_{\text{lens}} + \frac{f \tilde{y}_1}{D},\ z_2 = \frac{f z_1}{D}$，$\det(J) = \frac{f^4}{D^4} > 0$（保手性不翻绕序）。
- `sideSign = (D < 0.0) ? -1.0 : 1.0`，`safeD = sideSign * max(abs(D), clipEps)`，法线 $x$ 分量采用 **`abs(safeD) * n1.x`** 确保 $D=0$ 且 $\mathbf{n}_1 = (\pm 1,0,0)$ 时零 `NaN`；自适应裁剪宽 $\varepsilon(f) = \min(0.25, 0.015f)$；CPU 端 Sutherland-Hodgman 裁剪（静态 `Float32Array` 池 + `setDrawRange`，零 GC 列为实测目标而非提前宣称）。
- 球体固定 $r=3.0\text{ cm}, \delta=0.5\text{ cm}$（$u_{\min}=3.5\text{ cm}$），状态 5 在 $f < 6.5$ 时为 $3.5 \le u < f+3$、$f \ge 6.5$ 时为 $f-3 < u < f+3$；状态 6 需 $f \ge 6.5$，状态 7 需 $f > 6.5$。

### 4.2 光屏照度精确几何立体角、线性 Mipmap 纹理与 B3 焦面面积积分
1. **升级为精确几何立体角权重**（独立实算证明在 $16\times 16\text{ cm}$ 光屏四角 $x_s=15\text{ cm}$ 时近轴近似误差高达 `49.1%`，故全屏采用精确权重）：
   $$w_k = \frac{x_s}{\big(x_s^2 + (\eta_k - y_s)^2 + (\zeta_k - z_s)^2\big)^{3/2}} \cdot x_{\text{ref}}^2 \quad (x_{\text{ref}} = 2f)$$
   - 对单点光源、24 芯片 F-LED、均匀扩展面光源分别独立定义照度归一化（不把点光源平方反比错误推广至无限大均匀面光源）。
   - 解析弥散圆直径基准：$D_{\text{CoC}} = 2 R_{\text{lens}} |1 - x_s/v|$。
2. **WebGL2 光源线性 Mipmap 纹理完整契约**：
   - `format: RGBAFormat`、`type: HalfFloatType`（不支持时回退 `UnsignedByteType`）、`colorSpace: LinearSRGBColorSpace`（线性光强，零重复 sRGB 解码）、`magFilter: LinearFilter`、`minFilter: LinearMipmapLinearFilter`（确保 Mipmap 真正生效）、`generateMipmaps: true`、`maxLod: 6.0`、`wrapS/wrapT: ClampToEdgeWrapping` + 片元显式 `[0, 1]` 越界返回 `0.0`；
   - **保护边精确核算**：纹理覆盖宽 `W_src,cm = 24.0 cm`（$[-12, +12]\text{ cm}$），`OCC-05` 宽幅面光源直径 `20.0 cm`（$[-10, +10]\text{ cm}$）在**每侧留出 `2.0 cm`（单侧 `8.33%`、双侧合计 `16.67%`）零像素保护边**，且均匀面光源在 CPU/GPU 均支持直接走解析圆盘判定，彻底杜绝截断；
   - 采样步长 $\Delta d = |K| R_{\text{lens}} \sqrt{\pi/N}$（$|K|<10^{-5}$ 时 `lod=0.0`），$\text{lod} = \operatorname{clamp}(\log_2(\Delta d \cdot 256 / 24.0),\ 0.0,\ 6.0)$。
3. **预设 B3（外部平行准直背景）与 $x_s = f$ 焦点面积积分**：
   - $x_s \neq f$（$|x_s - f| > \Delta x_{\text{pix}}$）：二维孔径反解 $(\eta, \zeta) = \frac{1}{1-x_s/f}(y_s, z_s)$，倍率 $M = 1 - x_s/f$（与 `u_occ` 无关），相对几何照度 $\propto (1 - x_s/f)^{-2}$；
   - $|x_s - f| \le \Delta x_{\text{pix}}$（焦点奇异分支）：纯几何光学下所有未遮挡平行光汇聚于无面积数学焦点 $(f, \Delta y_{\text{lens}}, 0)$，计算遮挡物裁剪后的**剩余通光面积比 $A_{\text{open}} / (\pi R_{\text{lens}}^2)$**，按单像素覆盖核沉积相对总通量，并诚实声明“纯几何焦点非真实衍射艾里斑”。

### 4.3 人眼完整 $2\times 2$ ABCD 矩阵、总倍率等价证明与四极点边界（`humanEyeEngine.ts`）
- **统一状态矢量与系统矩阵**（约化光线矢量 $(y,\ n\theta)^T$，向右为 $+x$）：
  $$M = \begin{pmatrix} A & B \\ C & D \end{pmatrix} = T\!\left(\frac{v'_{\text{retina}}}{n'}\right) L(P_e)\, T(d_{gH})\, L(P_g)\, T(d_1)$$
  其中 $T(s) = \begin{pmatrix} 1 & s \\ 0 & 1 \end{pmatrix}$，$L(P) = \begin{pmatrix} 1 & 0 \\ -P & 1 \end{pmatrix}$，$P_e = 1/f_{\text{eye}}$，$P_g = 1/f_g$，$d_1 = x_g - x(S')$（实物在镜前为正，虚物在镜后为负），$d_{gH} = 1.630\text{ cm}$，$s = v'_{\text{retina}} / n'$（正视眼 $2.2712 / 1.336 = 1.700\text{ cm}$），恢复明视近点 $d_{\text{near}} = 10\text{ cm}$（$f_{\text{eye,min}} = 1.45299\text{ cm}$）。
- **物像共轭与聚散度快捷公式等价证明**：
  - 符号定义：$L_1 = 1/(-d_1) = 1/(x(S') - x_g)$（会聚虚物为正、发散实物为负），$L'_1 = L_1 + P_g$，$L_2 = \frac{L'_1}{1 - d_{gH} L'_1}$，$L'_2 = L_2 + P_e$。
  - **精确准则**：**当且仅当共轭清晰成像（$B = M_{12} = 0$）时**，系统横向倍率严格等于 **$m = M_{11} = A$**，代数展开与聚散度快捷式 $m_{\text{total}} = \frac{L_1}{(1 - d_{gH} L'_1) L'_2}$ 恒等（`EYE-07` 独立脚本实算 $M_{11} = \mathbf{+0.102225}$ 且 $M_{12} = \mathbf{0.00000000}$！）；**离焦（$B \neq 0$）时不强行定义有限像高倍率**，一律由 ABCD 矩阵按主透镜口径与瞳孔双孔径约束计算视网膜弥散圆半径 $R_{\text{retina}}$！
  - **四类极点精确行为**（无 `NaN/Infinity`）：
    1. $x(S') = x_g$（$d_1 = 0$）：ABCD 直接给出 $M = T(s)L(P_e)T(d_{gH})L(P_g)$，无除零；
    2. $1 - d_{gH} L'_1 = 0$（一次像经眼镜成在主平面 $H$）：ABCD 直接传播，光斑由双孔径决定；
    3. $u_e \to 0$（正视眼会聚光束实像落在 $H$，$x(S')=15$）：$R_{\text{retina}} = \frac{R_{\text{lens}} v'_{\text{retina}}}{n'|x(S')|} = \mathbf{0.453333\text{ cm}}$（轴性近视按实际 $v'_{\text{retina}}$ 重算）；
    4. $L'_2 = 0$（$u_e = f_{\text{eye}} = 1.700$ 裸眼）：眼内成平行光束，$R_{\text{retina}} = R_{\text{pupil}} = \mathbf{0.25000\text{ cm}}$。

### 4.4 厚透镜、权威材料与六类像差实算基准（`snellThickLens.ts`）
- 保留已核实的 SCHOTT N-BK7（`1.516800 / 64.17`）、SCHOTT N-SF11（`1.784720 / 25.68`）、PMMA Sultanova 2009（`1.490618 / 53.18`）与 IAPWS R9-97 纯水（精确系数表 Phase 4B-1 核对入仓）。
- **全部六类像差实算基准表**（双凸 N-BK7 $R=\pm 10, d=2.0, R_{\text{eff}}=3.8$；平凸彗差镜 $R_1=\infty, R_2=-5.17, d=1.5, R_{\text{eff}}=3.2$）：
  1. **球差**：$x(3.6) - x(0.5) = \mathbf{-2.303\text{ cm}}$；
  2. **色差（N-SF11, $h=1.0$）**：$x_C - x_F = \mathbf{+0.241\text{ cm}}$；
  3. **彗差（平凸, $u=30, y_1=3, r_{\text{beam}}=2$）**：$x_{\text{img}}=15.700\text{ cm}$，边缘光中点相对主光线偏移 **`-0.252 cm`**；
  4. **像散（双凸, $u=25, y_1=5$）**：$x_T = \mathbf{15.444\text{ cm}},\ x_S = \mathbf{16.318\text{ cm}},\ \Delta_{TS} = \mathbf{0.874\text{ cm}}$；
  5. **场曲（双凸, $u=25$，中位焦面 $x_{\text{medial}}=(x_T+x_S)/2$）**：$y_1 \in \{0.5, 2.0, 3.5, 5.0\} \implies x_{\text{medial}} \in \{\mathbf{17.149,\ 16.943,\ 16.509,\ 15.881}\}\text{ cm}$（向透镜单调弯曲 `1.268 cm`）；
  6. **畸变（双凸, $u=20, y_1=5, x_{\text{img,par}}=20.7123, y_{\text{ideal}}=-5.1810$，光阑直径 `2.4 cm`）**：前置光阑 $x_{\text{stop}}=-4 \implies y_{\text{actual}}=-4.9079$，相对畸变率 **`-5.271%`（桶形）**；后置光阑 $x_{\text{stop}}=+4 \implies y_{\text{actual}}=-5.4995$，相对畸变率 **`+6.148%`（枕形）**。

---

## 5. Three.js 0.187.0 源码级渲染契约

1. **Transmission 背景双 Pass 真实隔离**（经实查 `node_modules/three/build/three.module.js` `renderTransmissionPass` 证实普通 Layer 无法在单次 render 中单独隐藏主视口可见的不透明像体）：
   - **Pass 1**：正常渲染 `mainScene`（光具座 + 光源 + 透射玻璃透镜），3D 像体不放入 `mainScene`，彻底杜绝进入 `transmissionRenderTarget`；
   - **Pass 2**：设置 `renderer.autoClear = false`，用同一相机在不清除深度缓冲的前提下渲染仅含 3D 像体（不透明 + `depthWrite: true`）的 `imageScene`，渲染结束立即恢复 `renderer.autoClear = true`，确保与光具座深度遮挡完全正确且零状态污染。
2. **Phase 5 哪吒 `SkinnedMesh` 完整 `onBeforeCompile` 契约**（核查 Three.js `0.187.0` 顶点管线顺序）：
   - 限制 GLB 导入为刚性变换 + 均匀缩放（或显式传入世界法线矩阵 `mat3(inverse(transpose(modelMatrix)))`）；
   - 在 `#include <skinning_vertex>` 之后替换 `#include <project_vertex>`，同步更新 **`transformed`、`worldPosition`、`mvPosition`、`gl_Position`、`vNormal`**（保证 `clipping_planes`、`lighting` 与 `depth` 全链路指向变形后同一几何；像体不投射阴影）；保留单侧活动硬约束 **$|D| \ge \varepsilon(f)$**；关闭不适用视锥裁剪（`frustumCulled = false`）；
   - 标准材质 `DoubleSide` 保留 Three.js 内置 `gl_FrontFacing` 处理，**严禁重复翻转法线**；自定义片元 Shader 单独处理正反面。
3. **版本锁定与兼容**：`package.json` 锁定 `three: "0.187.0"`，在升级 Three.js 版本前必须通过 Shader 编译与渲染回归测试。

---

## 6. 性能、离线交付与分阶段实施（Phase 0 ~ Phase 5 保持不变）

- 保持 Phase 0–5 原有依赖关系与 **Phase 2 初中课堂 v1.0 硬停点**，不增加新阶段；所有未真机实测的帧时间（平均/P50/P95/P99）与零 GC 目标统一标记 **`PARTIAL`**。
- 全部 28 组可直接转码为 Vitest 的黄金用例见 [convex_lens_v2.3.1_physics_tests.md](./convex_lens_v2.3.1_physics_tests.md)。
