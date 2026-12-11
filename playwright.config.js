import { defineConfig, devices } from '@playwright/test';

const baseURL = 'http://127.0.0.1:4179';
const localSupabase = 'http://127.0.0.1:55321';
if (process.env.VITE_SUPABASE_URL !== localSupabase || !process.env.VITE_SUPABASE_ANON_KEY) {
  throw new Error('E2E 테스트에는 127.0.0.1:55321의 테스트용 Supabase URL과 공개 키가 필요합니다.');
}

export default defineConfig({
  testDir: './e2e',
  timeout: 60_000,
  expect: { timeout: 12_000 },
  workers: 1,
  use: { baseURL },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    { name: 'webkit', testMatch: '**/survey-flow.spec.js', use: { ...devices['Desktop Safari'] } },
  ],
  webServer: {
    command: 'npm run build && npm run preview -- --host 127.0.0.1 --port 4179 --strictPort',
    url: baseURL,
    timeout: 120_000,
    reuseExistingServer: false,
  },
});
