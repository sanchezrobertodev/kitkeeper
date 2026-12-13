import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./tests",
  fullyParallel: true,
  workers: 2,
  expect: { timeout: 10_000 },
  use: { baseURL: "http://127.0.0.1:1455", viewport: { width: 1360, height: 860 }, colorScheme: "dark", locale: "en-US" },
  webServer: { command: "npm run dev -- --mode test --host 127.0.0.1 --port 1455 --strictPort", url: "http://127.0.0.1:1455" },
});
