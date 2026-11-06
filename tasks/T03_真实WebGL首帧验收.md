# T03 — 真 GPU 3D 浏览器首帧（G2）
**前置**：T02 的 G1 已 VERIFIED；T00 已完成。
## 任务
- 先按目标镜头生成并审查默认机位、旋转机位和关键结构帧；关键帧未批准时只交付技术样机，不进入正式动画镜头。
- 原生 Three.js（GLTFLoader）加载 GLB，在简洁场景中设置摄像机、环境、照明，支持鼠标旋转、缩放、复位（触屏为可选外壳能力）。
- 实现资源加载失败、GLB 缺失、着色器异常、GPU 上下文丢失的显式诊断。
- 不做六接法右侧大控制面板；只有真实模型和必要操作。
- 实机运行 Chrome 和 Edge，输出型号、浏览器版本、可见真实模型的多机位截图、console error 日志；可加程序化非空像素检测作为补充。证据采集用 `node tools/acceptance/run-g2-acceptance.mjs`（GPU 字符串/截图/fps/context loss 一键产出到 `evidence/T03/`，用法与边界见 tools/acceptance/README.md；软件渲染环境自动 exit 2 BLOCKED）。
## 验收
G2：**实际硬件 WebGL2 渲染成功**。测试环境无 GPU 时返回 BLOCKED，且**“用户本机验收脚本/一键命令 + 预期输出清单”是此时的默认交付物**（不是可选附件），不得通过 2D 画布降级冒充验收通过。
## 写入范围
`src/render/`（当前 3D 渲染落点）、`tests/e2e/` 新增用例、`tools/acceptance/`、`evidence/T03/`、本任务书状态块；Scene 契约接口改动需集成代理批准。

## 状态
- STATUS: VERIFIED
- 证据: `evidence/T03/e2e-{chromium,chrome,edge}-{initial,rotated}.png`；`evidence/T03/acceptance-2026-11-06T18-23-28-787Z/` 的 Edge 有头真实 GPU、非背景像素判别、多机位截图；官方 glTF Validator 0/0/0。
- 阻塞: 无仓库内阻塞。
- 下一步: 继续按动画镜头需要优化模型、材质和构图；不要求特定教室 GPU 复测。
