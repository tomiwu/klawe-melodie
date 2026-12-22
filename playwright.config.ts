import { defineConfig, devices } from "@playwright/test";

const port = process.env["E2E_PORT"] ?? "4173";
const baseURL = `http://localhost:${port}/klawe-melodie/`;

export default defineConfig({
  testDir: "e2e",
  forbidOnly: true,
  workers: 1,
  retries: process.env.CI ? 2 : 0,
  timeout: 90_000,
  expect: { timeout: 20_000 },
  reporter: [["list"], ["html", { open: "never" }]],
  use: {
    baseURL,
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command: `npm run build -- --bypass-lock && npx vite preview --port ${port} --strictPort`,
    url: baseURL,
    reuseExistingServer: false,
    timeout: 120_000,
  },
});
