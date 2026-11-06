# G6 current machine performance

日期：2026-11-07（Asia/Shanghai）

## 环境

- Windows 11 10.0.26300
- NVIDIA GeForce GTX 1650 SUPER，驱动 32.0.16.1656
- 32 GB RAM
- Microsoft Edge 156（Playwright `msedge-headed`）
- WebGL2 ANGLE / Direct3D11

## 结果

证据目录：`evidence/T08/acceptance-2026-11-06T17-27-48-107Z/`

- 30 s rAF: 5101 帧，约 170 FPS
- JS heap: 11.5 MB
- GLB loaded: true，18 meshes
- sampled pixels: drawn
- context lost: false
- console/page errors: 0

## 结论

- 当前 GLB 单场景在开发机有充足余量。
- **G6 底线档仍为 BLOCKED**：Intel UHD 630/730/770 或实际最低配课堂机尚未实测，也未完成多轮场景切换、显存曲线和投影触控的人工验收。不得把 GTX 1650 SUPER 数字当作目标课堂性能。
