import { defineConfig, devices } from '@playwright/test';

// E2E runs the built artifact (build → preview), not the dev server, so the
// Stage and relative asset paths are tested at the same boundary as capture.
//
// 稳定性（2026-11-07 实测修正）：同一份代码曾出现 16 失败 / 9 失败 / 3 失败三种结果，
// 根因都不是产品缺陷，而是门禁自身不可复现：
//   1. `reuseExistingServer: !CI` 会复用一个正在收尾的 preview 进程 →
//      page.goto: ERR_CONNECTION_REFUSED 127.0.0.1:4173（3 个 worker 同时撞上）；
//   2. 固定端口 4173 与同机其它手工 preview 会话抢端口；
//   3. Windows 上 `trace: 'retain-on-failure'` + 3 workers 并发写
//      test-results/.playwright-artifacts-* 会互相清理 → ENOENT *.trace。
// 处置：每次运行都自建服务器；端口可用 E2E_PORT 覆盖，避免与同机其它服务冲突；
// 关闭 trace，失败证据改用各用例自己落盘的截图与 error-context.md。
const port = Number(process.env.E2E_PORT ?? 4173);
// CI 在软件渲染的 runner 上跑整套用例比开发机慢约 3 倍（2026-12-25 e38639c 起：
// 单条 60 s 预算在一次普通的 getAttribute 调用里耗尽，两条离线用例连续超时）。
// CI 通过 E2E_TIMEOUT 放宽单条预算；开发机保持 60 s，不用 CI 的耗时冒充性能结论。
const isCI = Boolean(process.env.CI);
const timeout = Number(process.env.E2E_TIMEOUT ?? 60_000);

const skipDistBuild = Boolean(process.env.PVL_SKIP_DIST_BUILD);

export default defineConfig({
  testDir: './tests/e2e',
  fullyParallel: false,
  // GitHub Actions runners have 2 vCPUs and render WebGL2 in software (SwiftShader);
  // 3 concurrent Chromium 3D workers starve CPU and cause spurious 15s/300s timeouts.
  workers: isCI ? 1 : 3,
  timeout,
  expect: { timeout: isCI ? 30_000 : 15_000 },
  use: { baseURL: `http://127.0.0.1:${port}`, trace: 'off', screenshot: 'only-on-failure' },
  webServer: {
    // npm run 保证任何 Node 环境（pnpm/npm/corepack）都可执行；scripts 与 pnpm 完全同源。
    // 端口显式传入，防止与同机其它 preview 会话抢端口；CI 已预构建时跳过重复 build。
    command: skipDistBuild
      ? `npm run preview -- --port ${port}`
      : `npm run build && npm run preview -- --port ${port}`,
    url: `http://127.0.0.1:${port}`,
    reuseExistingServer: false,
    timeout: 240_000,
    stdout: 'pipe',
    stderr: 'pipe',
  },
  projects: [
    // One browser, deliberately.
    //
    // This config used to run chromium + chrome + edge = 27 tests. Chrome and
    // Edge are the same Chromium engine with the same WebGL stack, so they had
    // **zero independent failure modes** for the properties these tests assert
    // (stage 16:9 exactness, no workbench controls in frame, GLB actually drawn,
    // deterministic clock). docs/05 G6 already declares device certification out
    // of scope; the three-project matrix was leftover classroom-matrix work
    // costing three builds and three servers per run for no extra signal.
    //
    // The bundled Playwright Chromium is also the *capture* browser, so this
    // keeps the e2e gate and the keyframe/media gate on one engine.
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
  ],
});
