import { defineConfig, devices } from '@playwright/test';

// e2e 跑的是构建产物（build → preview），不是 dev server：离线与相对路径验收必须针对 dist（docs/05 G7、T00 验收）。
export default defineConfig({
  testDir: './tests/e2e',
  fullyParallel: false,
  workers: 3,
  timeout: 60_000,
  use: { baseURL: 'http://127.0.0.1:4173', trace: 'retain-on-failure' },
  webServer: {
    // npm run 保证任何 Node 环境（pnpm/npm/corepack）都可执行；scripts 与 pnpm 完全同源
    command: 'npm run build && npm run preview',
    url: 'http://127.0.0.1:4173',
    reuseExistingServer: !process.env.CI,
    timeout: 180_000,
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    { name: 'chrome', use: { ...devices['Desktop Chrome'], channel: 'chrome' } },
    { name: 'edge', use: { ...devices['Desktop Edge'], channel: 'msedge' } },
  ],
});
