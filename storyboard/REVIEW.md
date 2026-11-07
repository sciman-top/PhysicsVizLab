# 动画审查入口

当前：关键帧 `0/19 approved`，Animatic `0/3 approved`。正式媒体发布保持阻断。

## 0. 先看胶片带（整段一眼看完）

先看下面的胶片带：每场景 18 格覆盖整条时间轴，约 0.2 秒生成。
它只回答一个问题——**这一段里有没有"该发生却没发生"的事**。

- [滑动变阻器胶片带](./filmstrips/rheostat-filmstrip.png)
- [焦耳热胶片带](./filmstrips/joule-filmstrip.png)
- [直流电动机胶片带](./filmstrips/dc-motor-filmstrip.png)

胶片带是审查辅助，不是证据：它抽样自 Animatic，有损且尺寸小。
批准仍以下面的 Contact Sheet（全分辨率 Stage PNG）为准。

## 1. 关键帧

- [滑动变阻器 Contact Sheet](./contact-sheets/rheostat.svg)
- [焦耳热 Contact Sheet](./contact-sheets/joule.svg)
- [直流电动机 Contact Sheet](./contact-sheets/dc-motor.svg)

## 2. Animatic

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
