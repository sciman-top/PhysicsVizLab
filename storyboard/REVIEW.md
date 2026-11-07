# 动画审查入口

当前：关键帧 `0/19 approved`，Animatic `0/3 approved`。正式媒体发布保持阻断。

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
