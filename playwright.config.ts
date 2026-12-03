import { defineConfig, devices } from "@playwright/test";
import { createConfig, presets, server } from "./e2e/testkit/config";

/**
 * Browser tests for the frontend. Run with `mytester test`.
 *
 * Playwright builds the app and serves `dist/` with Vite's preview server. Specs mock every
 * `/api/*` call, so no test talks to the Sure Petcare cloud or changes the real flap.
 */
const p = presets(devices); // p.desktop, p.mobile, p.iphone, p.webkit, p.iphoneWebkit

const PORT = 4173;

export default defineConfig(
  createConfig({
    testDir: "e2e",
    baseURL: `http://127.0.0.1:${PORT}`,
    webServer: server({
      command: `npm run build && npx vite preview --host 127.0.0.1 --port ${PORT} --strictPort`,
      port: PORT,
      timeout: 120_000,
      // Always serve a fresh build, never a stale preview left running.
      reuseExistingServer: false,
    }),
    projects: [
      { ...p.mobile, testMatch: /mobile\/.*\.spec\.ts$/ },
      { ...p.iphoneWebkit, testMatch: /mobile\/.*\.spec\.ts$/ },
    ],
  }),
);
