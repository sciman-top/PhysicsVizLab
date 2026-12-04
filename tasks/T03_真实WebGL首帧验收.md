# T03 — 真 GPU 3D 浏览器首帧（G2，历史归档）
**前置**：T02 的 G1 已 VERIFIED；T00 已完成。
## 任务
- 先按目标镜头生成并审查默认机位、旋转机位和关键结构帧；关键帧未批准时只交付技术样机，不进入正式动画镜头。
- 原生 Three.js（GLTFLoader）加载 GLB，在简洁场景中设置摄像机、环境、照明，支持鼠标旋转和缩放，用于制作与调试视角。
- 实现资源加载失败、GLB 缺失、着色器异常、GPU 上下文丢失的显式诊断。
- 不做六接法右侧大控制面板；只有真实模型和必要操作。
- 运行当前真实渲染入口，输出可见模型像素、加载失败和控制台错误证据；GPU 型号、主机矩阵和课堂设备不再作为任务门禁。历史证据保留在 `evidence/T03/`，新的画面审查统一走 `storyboard:render`。
## 验收
G2：**当前开发环境实际 WebGL2 渲染成功**，并以 `stage-frame` 可见模型像素为证据；当前环境无 GPU 时如实标记 BLOCKED，不扩展到用户设备或课堂机器，不得用 2D 画布降级冒充。
## 写入范围
`src/render/`（当前 3D 渲染落点）、`tests/e2e/`、`evidence/T03/`、本任务书状态块；Scene 契约接口改动需集成代理批准。

## 状态
- STATUS: VERIFIED
- 证据: `evidence/T03/report.md`（历史 e2e 与 acceptance 多机位截图已于 2026-12-05 归档至本机 `_external/evidence-archive-20261205/evidence/T03/`，现行画面审查走 `storyboard:render`）；官方 glTF Validator 0/0/0。
- 阻塞: 无仓库内阻塞。
- 下一步: 继续按动画镜头需要优化模型、材质和构图；不要求特定教室 GPU 复测。
