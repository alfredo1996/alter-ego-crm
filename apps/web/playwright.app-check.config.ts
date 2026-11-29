import { defineConfig, devices } from "@playwright/test";

/**
 * The App Check E2E: a production build on the Firebase backend, with a site key set. NEXT_PUBLIC_* is
 * inlined at build time, so it needs a build of its own and the default `pnpm test:e2e` does not run it.
 * `pnpm test:e2e:app-check` does (set APP_CHECK_E2E_PORT for another port). The Firebase values are
 * synthetic: the specs answer the App Check exchange and Auth themselves. They do load reCAPTCHA Enterprise
 * from Google (the debug provider still renders its widget), so the run needs the network for that; the
 * app-check-blocked project aborts those requests instead.
 */
const port = process.env.APP_CHECK_E2E_PORT ?? "3012";

export default defineConfig({
  testDir: "./e2e",
  testMatch: ["app-check.spec.ts", "app-check-blocked.spec.ts"],
  timeout: 60_000,
  retries: 0,
  reporter: "list",
  use: { baseURL: `http://localhost:${port}`, actionTimeout: 15_000, navigationTimeout: 30_000 },
  projects: [
    // Served from localhost: App Check uses the debug provider.
    { name: "app-check", testMatch: "app-check.spec.ts", use: { ...devices["Desktop Chrome"] } },
    // Served from app.test (mapped to this machine): not localhost, so the reCAPTCHA provider runs.
    {
      name: "app-check-blocked",
      testMatch: "app-check-blocked.spec.ts",
      use: {
        ...devices["Desktop Chrome"],
        baseURL: `http://app.test:${port}`,
        launchOptions: { args: ["--host-resolver-rules=MAP app.test 127.0.0.1"] },
      },
    },
  ],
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
