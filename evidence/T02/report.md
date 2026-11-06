# T02 参数化滑动变阻器资产证据

日期：2026-11-07（Asia/Shanghai）

## 资产

- `assets/models/rheostat.blend`：可编辑 Blender 源，包含 26 匝连续电阻丝、陶瓷芯、端环、金属杆、滑片组件、A/B/C/D 端子、支架、相机与灯光。
- `assets/models/rheostat.glb`：482,752 bytes，SHA256 `f00eef99e7f6a6cafd117aea5f23bd007d13139f6aa06cc456c781008d2ec2ea`。
- `assets/models/rheostat.source.json`：长度、半径、匝数、坐标约定和稳定节点名。
- `tools/blender/build_rheostat.py`：无网络、可从空白场景重建资产。

## 已验证

| 项 | 结果 |
|---|---|
| Blender | 4.5.9 LTS，portable；precheck PASS |
| glTF 版本 | 2.0 |
| Khronos Validator | 0 error / 0 warning / 0 info |
| 三角面 | 16,716 |
| 材质 | 5 |
| 贴图 | 0 |
| 稳定节点 | `ResistanceWire_Continuous`, `Slider_Assembly`, `Terminal_A~D` 等 |
| 浏览器加载 | Chromium/Chrome/Edge 均成功，18 meshes |

## 验收边界

- G1 结构/格式：VERIFIED。
- 独立人工视觉 QA：未签署。
- 用户实物的毫米级尺寸、接触舌与绝缘刮漆工艺：仍为待测参数。资产是参数化教学装置，不是计量级摄影复刻。
- 多角度渲染证据见 `evidence/T03/`；官方 Validator 原始报告见 `evidence/T02/gltf-validation.json`。

## 回滚

删除本任务新增的 `assets/models/*`、`tools/blender/build_rheostat.*` 与本证据文件即可；不影响 `references/`。
