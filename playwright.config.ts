import { defineConfig, devices } from '@playwright/test';
import fs from 'node:fs';

function resolveLocalExecutable(): string | undefined {
  const candidates = [
    process.env.PLAYWRIGHT_EXECUTABLE_PATH,
    'C:\\Users\\harik\\AppData\\Local\\ms-playwright\\chromium-1255\\chrome-win64\\chrome.exe',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  ].filter(Boolean) as string[];
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  return undefined;
}

const localExe = resolveLocalExecutable();

export default defineConfig({
  testDir: './e2e',
  timeout: 120_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  retries: process.env.CI ? 1 : 0,
  workers: 1,
  reporter: [['list'], ['html', { open: 'never', outputFolder: 'playwright-report' }]],
  use: {
    baseURL: process.env.E2E_URL || 'http://127.0.0.1:4173/',
    actionTimeout: 10_000,
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
    video: 'off',
  },
  projects: [
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
        ...(localExe && !process.env.CI
          ? { launchOptions: { executablePath: localExe, args: ['--disable-gpu'] } }
          : {}),
      },
    },
    ...(process.platform === 'win32' && fs.existsSync('C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe')
      ? [
          {
            name: 'msedge',
            use: {
              ...devices['Desktop Edge'],
              channel: 'msedge',
            },
          },
        ]
      : []),
    ...(process.platform === 'win32' && fs.existsSync('C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe')
      ? [
          {
            name: 'chrome',
            use: {
              ...devices['Desktop Chrome'],
              channel: 'chrome',
            },
          },
        ]
      : []),
  ],
  webServer: process.env.E2E_URL
    ? undefined
    : {
        command: 'npm run preview -- --port 4173 --host 127.0.0.1',
        url: 'http://127.0.0.1:4173/',
        reuseExistingServer: !process.env.CI,
        timeout: 60_000,
      },
});
