import { defineConfig, devices } from "@playwright/test";

// End-to-end tests against the production build, served by `vite preview`.
// Each test gets a fresh browser context, so a fresh IndexedDB. Time is
// driven with page.clock, so a whole 8:00 speech runs in a second.
const PORT = 4173;

export default defineConfig({
  testDir: "tests",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  // Locally, also an HTML report (playwright-report/), with the layout tests' screenshots attached.
  reporter: process.env.CI ? "github" : [["list"], ["html", { open: "never" }]],
  use: {
    baseURL: `http://localhost:${PORT}`,
    viewport: { width: 1280, height: 800 },
    trace: "retain-on-failure",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 800 } } }],
  webServer: {
    command: `pnpm --filter @debate-timer/web build && pnpm --filter @debate-timer/web preview --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}/admin`,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});
