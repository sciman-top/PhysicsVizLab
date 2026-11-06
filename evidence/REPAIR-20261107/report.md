# 合同层修复切片证据（REPAIR-20261107）

- 任务：全面审查报告第五节 #1~#12 修复（用户授权连续执行）
- Commit：见 git log（本提交同时包含并行会话进行中的 T00/T03 脚手架改动，见"纠缠说明"）
- 日期：2026-11-07

## 修改面（修复切片）
- P0：AGENTS.md 自述/路径/金例数；examples/rheostat_golden_cases.json 扩容（42 静态+12 非法+4 序列，独立推导生成）；src/domain/rheostat.test.ts 改 JSON 驱动；schemas/scene.schema.json v1.1（clockMapping/nonInferences/randomSeed/enum 输入/资产 sha256+相对路径/semver）；docs/05 G0 执行细则+G4 用例数+G6 基准显卡规则；docs/06 M5 补 G6；T08 承接 G6；T02 Blender 环境预检+降级预案；T03 验收脚本默认交付+拼写。
- P1：docs/01 F05/F07/F10/F11/F15/性能降级规则/学生模式/水印归属；docs/03 scienceLevel 口径、C+D 短路警示、外电路口径、背面弱化量化、四格等效与"滑片不起作用"标注、12 秒时序归属；docs/04 未接入歧义、44px 单一口径、FPS 规则、浏览器矩阵、资产预算、可访问性新节；docs/07 导出裁决+FFmpeg 义务+CC0 即时留痕；docs/08 快照语义/task 状态格式/QA 仲裁/写入范围；九份任务书全部补"写入范围"；vite.config.ts base:'./'；playwright.config.ts 对构建产物；e2e console 捕获+零外网断言；scene.ts 补 update()。
- P2：evidence-template 升级+机器可读 release_evidence.json；ADR-008~010；prompts/03、04 同步；CONTENTS_AND_SHA256.json 全仓重生成（38→111 条）。

## 命令与退出码（pwsh/bash 实测，ZCode 会话）
| 命令 | 结果 |
|---|---|
| `corepack pnpm typecheck` | 通过，exit 0 |
| `corepack pnpm lint` | 通过，exit 0（lint=tsc，eslint BLOCKED 见 ADR-009） |
| `corepack pnpm test` | 59/59 通过，exit 0 |
| `corepack pnpm build` | 通过，exit 0（chunk>500kB 警告，来自并行会话引入的 three.js，属 T03 处理面） |
| `corepack pnpm test:e2e` | 2/2 通过（构建产物 preview；含零外网请求+重载断言；console 捕获无错误） |
| JSON 校验（schema/golden/release_evidence/package.json） | 全部 parse 通过 |
| CONTENTS_AND_SHA256.json 重生成 | 111 条，哈希长度抽验通过 |

## 阻塞（诚实记录）
1. **eslint 门禁 BLOCKED**：typescript-eslint 8.72.1 拒绝 TypeScript 7.0（需 ≥7.1，上游 #10940）。lint 暂维持 tsc；eslint 依赖与 flat config 已锁定就位（ADR-009）。降级 TS 6 属用户级决策，未擅自执行。
2. G6 基准显卡、T02 Blender 环境、T03 真机 GPU：需用户硬件决策/配合，任务书已写明 BLOCKED 出口与默认交付物。

## 纠缠说明（回滚注意）
本提交工作树含并行会话未提交的 T00/T03 进行中改动（three.js 依赖、src/render/ HelixCanvas、tsconfig.app.json、styles.css），与修复切片经 package.json/App.tsx 纠缠，无法安全拆分。**回滚本提交会同时撤销上述并行工作**；如需只撤合同修复，应基于本提交做选择性 revert。

## 下一任务
T01（2D 迁移）与 T02（Blender 资产，先环境预检）可并行启动；T03 需 G1 后进行；G6 基准显卡请用户决策后记入 docs/09。
