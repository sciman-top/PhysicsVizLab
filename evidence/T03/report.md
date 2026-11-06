# T03 真 WebGL2 与 GLB 验收

日期：2026-11-07（Asia/Shanghai）

## 浏览器矩阵

- Playwright Chromium 156：11/11 通过。
- Installed Chrome 156：11/11 通过。
- Installed Edge 156：11/11 通过。
- 三项同时验证真实 GLB 加载、`data-render-evidence=drawn`、非空像素、相机拖拽/复位、路径追踪、四格和迁移挑战。

## 有头真实 GPU

证据目录：`evidence/T03/acceptance-2026-11-06T18-23-28-787Z/`

- Browser: Edge headed
- GPU: ANGLE / NVIDIA GeForce GTX 1650 SUPER, D3D11
- WebGL2: true
- GLB: `Rheostat_GLB`, 18 meshes
- Pixel samples: 7/36 model-distinct background checks, coverage 0.194
- Console/page errors: 0
- Context loss: false
- FPS: ≈170.1 over 6 s
- JS heap: 8.9 MB
- Screenshots: full, canvas, rotated canvas

## 状态

- G2 / T03：VERIFIED（当前开发机与三浏览器范围）。
- 该结果不证明 Intel UHD 630 底线档、真实课堂投影与长期稳定性。
- 2026-11-07 之前的“程序化占位螺旋”证据已被本 GLB 证据取代；旧目录保留作历史，不得再作为当前资产状态。
