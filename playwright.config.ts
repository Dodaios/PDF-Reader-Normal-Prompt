import { defineConfig } from '@playwright/test'
const baseURL = 'http://127.0.0.1:43157'
export default defineConfig({
  testDir: './tests',
  testMatch: '**/*.spec.ts',
  workers: 3,
  timeout: 45000,
  expect: { timeout: 10000 },
  retries: 0,
  use: { baseURL, viewport: { width: 1440, height: 900 }, trace: 'retain-on-failure' },
  projects: ['chromium', 'firefox', 'webkit'].map((browserName) => ({
    name: browserName,
    use: { browserName: browserName as 'chromium' | 'webkit' | 'firefox' },
  })),
  webServer: {
    command: 'npm run preview -- --port 43157 --strictPort',
    url: baseURL,
    reuseExistingServer: false,
  },
})
