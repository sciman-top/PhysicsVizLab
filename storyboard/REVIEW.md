# 动画审查入口

批准状态以 `evidence/storyboard/*-gate.json` 回执与 `pnpm storyboard:list` / `pnpm storyboard:animatic:list` 为准（上次核对 2026-12-04：关键帧 21 个、Animatic 3 个，均 approved；关键帧系 2026-11-11 第五轮深审重批）。原因与哈希绑定见各 `storyboard/*.keyframes.json` 与 `animatics.json`。任何源变更都会使对应批准自动失效，届时以 `storyboard:check` / `storyboard:animatic:check` 的实时输出为准。

## 0. 先看胶片带（整段一眼看完）

先看下面的胶片带：每场景 18 格覆盖整条时间轴，约 0.2 秒生成。
它只回答一个问题——**这一段里有没有"该发生却没发生"的事**。

> 胶片带与第 2 节的 Animatic 都是生成物，不入 Git（ADR-030"一条命令重建"）；fresh clone 后先运行 `pnpm storyboard:animatic` 与 `pnpm storyboard:filmstrip` 重建，再点击以下链接。

- [滑动变阻器胶片带](./filmstrips/rheostat-filmstrip.png)
- [焦耳热胶片带](./filmstrips/joule-filmstrip.png)
- [直流电动机胶片带](./filmstrips/dc-motor-filmstrip.png)

胶片带是审查辅助，不是证据：它抽样自 Animatic，有损且尺寸小。
批准仍以下面的 Contact Sheet（全分辨率 Stage PNG）为准。

## 1. 关键帧

- 滑动变阻器 Contact Sheet：[PNG 审查图](./contact-sheets/rheostat.png)（[SVG 版式](./contact-sheets/rheostat.svg)）
- 焦耳热 Contact Sheet：[PNG 审查图](./contact-sheets/joule.png)（[SVG 版式](./contact-sheets/joule.svg)）
- 直流电动机 Contact Sheet：[PNG 审查图](./contact-sheets/dc-motor.png)（[SVG 版式](./contact-sheets/dc-motor.svg)）

## 1.5 锚点：哪些帧真的在成片里

`storyboard/shots.json` 的 `anchors` 是唯一真源。`storyboard:render` 不只读它，而是**把成片轨道驱动到锚点时刻，逐项比对场景发布的状态**，不一致就打印 `still=… film=…`。

判据是「渲染出来的状态」而不是「锚点自己怎么写」——这条区别是本项目真实踩过的坑：早先的门禁比较的是 `setupOverride` 与 `setup`，于是把 5 张 `sliderP` 与成片不同的帧判成"在片内"，同时把唯一与成片一致的帧判成"不在片内"，结论正好反了。

当前实测：

| 场景 | 真正在成片里 | 仅供审查 |
|---|---|---|
| 滑动变阻器 | 2/10（`rheo-00-film-start`、`rheo-09-film-end`） | `rheo-01/02/03/04/05/06/07/08` |
| 焦耳热 | 3/5 | `joule-03-param-current`、`joule-04-param-resistance` |
| 直流电动机 | 3/6 | `motor-03/04/05` |

变阻器成片只跑 `A+C` 且 `sliderP=0.72` 一条轨道、滑片全程不动，所以只有首末两帧能代表它；其余 8 帧是刻意取极值（0 / 0.25 / 0.5 / 0.75 / 1、B+C、A+B、C+D）的**审查帧**。

要让审查帧进片，先扩展 shot 合同（改 `setup`、拆独立 shot 或多轨），再批准；否则批准等于给成片背书上没画过的内容。

## 2. Animatic

Animatic 为生成物，不入 Git；缺失或过期时先运行 `pnpm storyboard:animatic`（见第 0 节说明）。

- [滑动变阻器 Animatic](./animatics/rheostat-animatic.mp4)
- [焦耳热 Animatic](./animatics/joule-animatic.mp4)
- [直流电动机 Animatic](./animatics/dc-motor-animatic.mp4)

## 3. 批准命令

```powershell
corepack pnpm storyboard:approve approve rheostat <frame-id> --by "姓名" --note "批准原因"
corepack pnpm storyboard:approve reject rheostat <frame-id> --by "姓名" --reason "驳回原因"

corepack pnpm storyboard:animatic:approve rheostat --by "姓名" --note "运动与节奏通过"
corepack pnpm storyboard:animatic:reject rheostat --by "姓名" --reason "漂移/卡顿/转场问题"
```

关键帧未全部批准时，Animatic 批准命令会重新检查当前关键帧并拒绝执行。全部都批准后运行：

```powershell
corepack pnpm export:media
```
