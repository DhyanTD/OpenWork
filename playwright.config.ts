import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "tests/e2e",
  workers: 1,
  timeout: 60000,
  use: {
    baseURL: "http://127.0.0.1:1421",
    viewport: { width: 1440, height: 1000 },
    timezoneId: "Asia/Kolkata",
    screenshot: "only-on-failure",
    trace: "retain-on-failure",
  },
  webServer: {
    command: "node scripts/tool.mjs browser-test",
    url: "http://127.0.0.1:1421",
    reuseExistingServer: false,
    timeout: 120000,
  },
});
