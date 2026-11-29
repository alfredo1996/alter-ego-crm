import { defineConfig, devices } from "@playwright/test";

/**
 * The App Check E2E: a production build on the Firebase backend, with a site key set. NEXT_PUBLIC_* is
 * inlined at build time, so it needs a build of its own and the default `pnpm test:e2e` does not run it.
 * `pnpm test:e2e:app-check` does (set APP_CHECK_E2E_PORT for another port). The Firebase values are
 * synthetic: no request leaves the browser, the spec answers the App Check exchange itself.
 */
const port = process.env.APP_CHECK_E2E_PORT ?? "3012";

export default defineConfig({
  testDir: "./e2e",
  testMatch: "app-check.spec.ts",
  timeout: 60_000,
  retries: 0,
  reporter: "list",
  use: { baseURL: `http://localhost:${port}`, actionTimeout: 15_000, navigationTimeout: 30_000 },
  projects: [{ name: "app-check", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command: `pnpm build && pnpm start --port ${port}`,
    env: {
      NEXT_PUBLIC_BACKEND: "firebase",
      NEXT_PUBLIC_FIREBASE_API_KEY: "synthetic-api-key",
      NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN: "demo-alter-ego.firebaseapp.com",
      NEXT_PUBLIC_FIREBASE_PROJECT_ID: "demo-alter-ego",
      NEXT_PUBLIC_FIREBASE_APP_ID: "1:000000000000:web:0000000000000000",
      NEXT_PUBLIC_RECAPTCHA_SITE_KEY: "your-site-key",
    },
    url: `http://localhost:${port}`,
    timeout: 300_000,
    reuseExistingServer: false,
  },
});
