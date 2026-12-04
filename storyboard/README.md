# 关键帧审查（Storyboard Keyframe Review）

动画制作前先渲染少量关键帧并逐一人工批准。批准帧是运动/镜头设计的视觉参考和风险覆盖证据；若某帧必须成为时间轴的精确锚点，应在镜头合同中显式声明，不能从文件名或等间隔采样推断。

当前审查入口：[REVIEW.md](./REVIEW.md)。

## 为什么放在渲染之前

构图、结构、标注错误在单帧上改是几秒钟，等 60 帧渲染完再发现就要重跑整条媒体链。本仓真实案例：红色有效段在 p=0.25/0.75 时终点落在圆柱**底部** `(y,z)=(-1.255,0)`，滑片物理上接触不到。等间隔采样（0/25/50/75/100%）完全没暴露它，而在 p=0.25 的关键帧上一眼可见。

## 三条硬规则

**0. 采样端点必须有合同。** 当前镜头使用 `shots.json.sampling.endpointPolicy=closed-interval-end-hold`：媒体帧状态按 `index / (frameCount - 1)` 采样，末帧显示 `t=duration` 并保持一个帧时长。Animatic、正式媒体和报告共用该策略，不能在脚本中各自解释。

自动 receipt 还记录 exact-SHA 的 unique-frame ratio 和连续重复帧上限，用于发现明显静止/量化卡顿；这些数值不能替代作者观看 Animatic。

**1. 关键帧必须是真实渲染，不是概念图。**
帧由同一个渲染器、同一套资产、同一确定性时钟产出（`tools/storyboard/render-keyframes.mjs`）。`docs/05` 反误报条款禁止用 AI 图或手绘冒充运行证据。若参考图和最终产物不同源，动画永远做不像。

**2. 按 `kind` 选帧，不按等间隔时间。**
等间隔采样恰好漏掉全部关键点。每帧必须声明 `kind`：

| kind | 用来抓什么 |
|---|---|
| `start` / `end` | 首末构图是否稳定、会不会跳变 |
| `boundary` | 参数或时间轴边界帧（t=0、端位与相位切换边界，ADR-026） |
| `contact-snap` | 触点与高亮端点是否同步（p=0.25/0.75 一类回归点） |
| `occlusion` | 路径过背面是否连续、不跨匝跳线 |
| `reversal` | 方向反转帧（A+C 右移变大 vs B+C 右移变小） |
| `phase-change` | 接法切换、换向断流等相位突变 |
| `param-change` | 参数极值（I×3 → Q×9 之类） |
| `explanation` | 学生必须看懂的那一帧、安全警示文案 |

**注意边界**：关键帧只能抓构图、结构、标注、可读性。**动态缺陷（抽搐、卡顿、漂移）它抓不到**，必须配合低帧率 animatic 观看。两者互补，不能互相替代。

**3. 批准必须可证伪，且会自动失效。**
批准记录 `by` / `at` / 被批准 PNG 的 `SHA256`，并绑定当前 shot plan 与关键帧合同摘要。重渲染、改动镜头合同或审查期望后，绑定不匹配，批准自动变 `stale-approval`——评审者无法继续沿用旧批准。

## 唯一取景

唯一合法目标是 `data-testid="stage-frame"`。Stage 由 `storyboard/shots.json` 固定为 1920×1080、16:9；关键帧、Animatic 与最终媒体都截同一个元素。整页截图已删除，网页导航、滑块和控制卡不得进入动画画面。

## 用法

```powershell
corepack pnpm storyboard:render        # 渲染全部场景关键帧 → storyboard/renders/<scene>/
                                       # + Contact Sheet → storyboard/contact-sheets/<scene>.{png,svg}
corepack pnpm storyboard:list          # 查看每帧状态（approved / pending / rejected）

# 逐帧审查后批准或驳回（批准必须绑定真实渲染的 PNG）
corepack pnpm storyboard:approve approve rheostat rheo-02-contact-quarter --by "姓名" --note "触点已与滑片对齐"
corepack pnpm storyboard:approve reject  joule joule-03-param-current --by "姓名" --reason "粒子过曝，看不出 I² 关系"
corepack pnpm storyboard:approve revoke  joule joule-03-param-current

corepack pnpm storyboard:animatic      # 12fps、640×360 动态预览 → storyboard/animatics/
corepack pnpm storyboard:animatic:list
corepack pnpm storyboard:animatic:approve rheostat --by "姓名" --note "运动连续"

corepack pnpm storyboard:check         # 重建当前关键帧；任一未批准则 exit 1
corepack pnpm storyboard:animatic:check # 先重验关键帧，再重建 Animatic；任一未批准则 exit 1
```

## 轮次与失效

- 改资产 / 相机 / 标注文案 / 布局后**必须重渲染并重新审查**，旧批准会自动失效（哈希变化）。
- `storyboard:check` 返回非 0 时，`deliverables/electricity/` 下的成片不得当作已交付。
- `storyboard:animatic:check` 返回非 0 时同样不得发布。
- `pnpm export:media` 会先重建当前关键帧和 Animatic，任一失败都不会覆盖正式媒体。
- Animatic 可以先生成用于预览，但 `approve-animatic` 会重新校验当前关键帧；关键帧未批准时拒绝批准 Animatic。没有 `anchor` 的关键帧只作为静态风险参考，不能被描述为已经进入 Animatic 时间轴。

## 当前状态

三场景关键帧与 Animatic（5/12/12 秒）已按 canonical Stage 重建。数量与批准状态以 `evidence/storyboard/*-gate.json` 回执与 `pnpm storyboard:list` / `pnpm storyboard:animatic:list` 为准（审查入口见 `storyboard/REVIEW.md`），不在本文件重复记账；批准历史写在各 `storyboard/*.keyframes.json` 与 `animatics.json` 内。
