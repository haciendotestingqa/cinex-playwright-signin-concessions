import { defineConfig, devices } from '@playwright/test';
import dotenv from 'dotenv';
import path from 'path';

dotenv.config({ path: path.resolve(__dirname, '.env') });

const baseURL = process.env.CINEX_BASE_URL || 'https://www.cinex.com.ve';

export default defineConfig({
  testDir: './tests',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  workers: process.env.CI ? 2 : undefined,
  timeout: 60_000,
  expect: { timeout: 15_000 },
  reporter: [
    ['list'],
    ['html', { open: 'never', outputFolder: 'playwright-report' }],
    ['junit', { outputFile: 'test-results/junit.xml' }],
    // Necesario para xray:import con evidence (screenshots)
    ['json', { outputFile: 'test-results/results.json' }],
  ],
  use: {
    baseURL,
    trace: 'on-first-retry',
    // Do not use screenshot:'on': Cinex often paints a blank auto viewport.
    // Focused evidence is attached from src/fixtures/xray.ts
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
    locale: 'es-VE',
    // Suppress native geolocation prompt (Cinex / maps)
    permissions: ['geolocation'],
    geolocation: { latitude: 10.4806, longitude: -66.9036 }, // Caracas
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
    {
      name: 'firefox',
      // Firefox is slower on Cinex shell; avoid 60s false fails on paint waits
      timeout: 90_000,
      use: { ...devices['Desktop Firefox'] },
    },
    {
      name: 'webkit',
      use: { ...devices['Desktop Safari'] },
    },
  ],
});
