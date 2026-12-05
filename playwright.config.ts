import { defineConfig } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";

const oztRuntime = (process.env.OPEN_WORK_TEST_OZT_RUNTIME ??= join(
  tmpdir(),
  "ow-ozt-" + randomUUID().slice(0, 12),
));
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
    env: { XDG_RUNTIME_DIR: oztRuntime },
    command: "node scripts/tool.mjs browser-test",
    url: "http://127.0.0.1:1421",
    reuseExistingServer: false,
    timeout: 120000,
  },
});
