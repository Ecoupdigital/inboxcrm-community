import { defineConfig, devices } from "@playwright/test";

const baseURL = process.env.BASE_URL || "http://127.0.0.1:8082";

export default defineConfig({
  testDir: "./tests/e2e",
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  // Local roda varios workers em paralelo (FILES concorrentes compartilhando a
  // mesma org de teste) -> timing flakiness inerente sob contencao. 1 retry local
  // (CI ja usa 2 + workers=1) e o padrao Playwright pra isso: um teste flaky por
  // timing passa no retry e o run fica verde, sem mascarar bug real (bug real
  // falha nos 2 attempts). Ex.: 66-03 Activities, 71-05B anexos passam isolados.
  retries: process.env.CI ? 2 : 1,
  workers: process.env.CI ? 1 : undefined,
  reporter: [["list"], ["html", { open: "never" }]],
  use: {
    baseURL,
    trace: "on-first-retry",
    screenshot: "only-on-failure",
    video: "retain-on-failure",
  },
  projects: [
    {
      name: "setup",
      testMatch: /auth\.setup\.ts/,
    },
    {
      name: "chromium",
      use: {
        ...devices["Desktop Chrome"],
        storageState: ".playwright/.auth/user.json",
      },
      dependencies: ["setup"],
    },
  ],
});
