# 科学性审查与工程化使用说明 — 家庭配电线路示意图 2

- **审查对象**: `assets/diagrams/household-wiring-2/`（2560×1440 定稿与矢量可编辑母版）
- **审查日期**: `2026-12-14`
- **数据真源**: `diagram.json`（33 个器材、78 条矢量文字/符号、7 条回路）

---

## 1. 已核实项目（VERIFIED）

### 1.1 导线配色与电气拓扑（GB/T 6995.2 / 初中物理课标）
- **相线 (L)**：红色导线，经电能表 1 进 2 出 → 总断路器左极 → 配电箱顶部相线汇流分支 → 各支路断路器；所有照明单控开关均严格串联在相线（红线）上。
- **中性线 (N)**：蓝色导线，经电能表 3 进 4 出 → 总断路器右极 → 配电箱顶部中性线分支 → 各支路断路器；4#/6# 窄体 1P+N 断路器上下端均清晰标注蓝色 `N` 标识，蓝线对应接入 `N` 极。
- **保护接地线 (PE)**：黄绿双色导线，独立引入配电箱底部紫铜 `PE 汇流排`（不经过任何断路器/开关），右端经等宽黄绿尾线可靠接至金属配电箱体接地螺钉，各三孔插座与金属外壳灯具均从 PE 排并联引出保护线。

### 1.2 器材铭牌、型号与国家标准号
| 器材 | 铭牌参数 | 执行标准 | 核验状态 |
| :--- | :--- | :--- | :--- |
| 单相电子式电能表 | `220 V  5(60) A  50 Hz`、`1600 imp/(kW·h)  1级`、II 类双回字绝缘符号、显示 `0128.6 kW·h` | GB/T 17215 系列 | `VERIFIED` |
| 总断路器 | `CHNT 正泰 NXB-63 C40`、`230/400 V~  50 Hz`、`6000` | `GB/T 10963.1`（家用及类似场所用过电流保护断路器） | `VERIFIED` |
| 1#/2#/3#/5# 宽体漏电断路器 | `CHNT 正泰 NXBLE-63`（`C20 / C20 / C16 / C25`）、`230 V~  50 Hz`、`6000`、`IΔn = 30 mA`、`t ≤ 0.1 s  230 V~`、`每月按一次试验`（紧邻橙色 `T` 试验按钮）、蓝色复位键呈闭合按下态 | `GB/T 16917.1`（家用和类似用途的带过电流保护的剩余电流动作断路器 RCBO） | `VERIFIED` |
| 4#/6# 窄体漏电断路器 | `CHNT NB2LE`（`C25 / C10`）、A 型漏电波形符号、`IΔn = 30 mA`、`230 V~  50 Hz`、`6000`、上下 `N` 极标注、底部橙色 `T` 按钮 | `GB/T 16917.1` | `VERIFIED` |
| 柜式空调双极隔离开关 | `CHNT 正泰`、`双极隔离开关  25 A` | 家用大功率固定电器专用隔离开关 | `VERIFIED` |
| 大功率插座丝印 | 卫生间热水器、壁挂空调 1#/2# 三处带开关三孔插座均标注 `16 A 250 V~` | GB/T 2099.1 / GB/T 1002 | `VERIFIED` |
| 写实结构修正 | 侧吸式抽油烟机（`FOTILE 方太`）已去除底部多余 2 盏灯及墙面光晕；总断路器顶部 L/N 进线已补全到位至螺钉腔内；PE 汇流排上方蓝线已上移避让无遮挡 | 物理与实物结构一致性 | `VERIFIED` |

---

## 2. 隐藏接线与待确认/教学提示项（NOT VISIBLE / PARTIAL）

以下内容在 2D 正面教学示意图中属于背面或器材内部不可见结构，**不作凭空绘出，已在 `diagram.json` 中显式标注 `hiddenWiring: "partial"`**：

1. **插座背面端子接线**：各五孔/三孔插座背面的实际压线端子不可见；课堂讲解按现行国标“面对插座：左零 (N)、右火 (L)、上接地 (PE)”口诀说明即可，带开关 16A 插座的开关内部串联于相线侧。
2. **电能表与断路器内部结构**：电能表内部锰铜分流采样与电压线圈、断路器内部双金属片/电磁脱扣器与零序电流互感器未展开绘出。
3. **壁挂空调支路（4# `NB2LE C25` 供 2 台壁挂空调）工程提示**：图中以 1 路 C25 漏电断路器并联供两台 16A 带开关壁挂空调插座，在初中物理教学示意图中表达“并联支路与专用大功率插座”是清晰合理的；若涉及实际家装施工规范（如 JGJ 242），大匹数空调通常建议每台独立 16A 回路或确保干线截面积 ≥ 4 mm² 铜线。本图保持原设计不作擅自改动。
4. **柜式空调机背接线**：经 `25 A` 双极隔离开关后接入柜式空调内部端子及外壳 PE 接地点位于机身背部，正视图不可见。

---

## 3. 工程化局部修改与发布工作流

1. **精确修改文字/参数（改 `diagram.json` → 同步 SVG）**：
   ```powershell
   uv run --project tools/diagrams python tools/diagrams/sync-diagram.py --slug household-wiring-2 --sync
   uv run --project tools/diagrams python tools/diagrams/sync-diagram.py --slug household-wiring-2 --check
   ```
2. **渲染导出 + 对象白名单越界检测 + 对比报告**：
   ```powershell
   & "C:\Program Files\Inkscape\bin\inkscape.exe" "assets/diagrams/household-wiring-2/家庭配电线路示意图2_矢量可编辑.svg" --export-type=png --export-width=2560 --export-height=1440 --export-filename="tmp_final.png"
   uv run --project tools/diagrams python tools/diagrams/verify-retouch.py --orig "assets/diagrams/household-wiring-2/家庭配电线路示意图2_精修定稿.png" --final "tmp_final.png" --diagram "assets/diagrams/household-wiring-2/diagram.json" --allow-ids rcbo-1 --report "assets/diagrams/household-wiring-2/comparison-report.md"
   ```
3. **一键归档发布（含无损 PNG、高质量 WebP、纯净离线 HTML 与 `source.json` 哈希刷新）**：
   ```powershell
   uv run --project tools/diagrams python tools/diagrams/publish-diagram.py --slug household-wiring-2 --src "tmp_final.png" --name "家庭配电线路示意图2_精修定稿.png" --svg "assets/diagrams/household-wiring-2/家庭配电线路示意图2_矢量可编辑.svg" --no-compress --webp --html
   ```
