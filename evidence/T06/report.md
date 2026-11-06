# T06 六接法、四格与课堂挑战

日期：2026-11-07（Asia/Shanghai）

## 自动证据

- `examples/rheostat_golden_cases.json` 58 条语义用例通过。
- `src/domain/rheostat-circuit.test.ts` 覆盖端子对通电回路、电流、C+D 短接和边界输入。
- Chromium/Chrome/Edge 对四格、同步滑片、挑战和零外网请求 e2e 通过。
- 三浏览器 × P=0/0.25/0.5/0.75/1 截图共 15 张，位于 `evidence/T06/`。

## 教学约束

- A+B 与 C+D 均明确标注“滑片不起作用”。
- C+D 显示直通金属杆/短接警示语义，不当作正常调阻。
- 页面同时给出有效段文字，不只依赖红色。

## 状态

- T06/G5：PARTIAL。
- 尚缺真实教师触控、后排投影可读性与误操作观察。
