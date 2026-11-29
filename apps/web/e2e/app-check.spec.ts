import { test, expect } from "./fixtures"

// Run by playwright.app-check.config.ts: a Firebase build with a reCAPTCHA site key, served from localhost,
// so App Check uses the debug provider. The fixture fails the test on any Content-Security-Policy violation.
// The SDK still loads reCAPTCHA Enterprise (script and anchor frame) from Google, so this run needs the
// network for them and proves the policy admits them; a console line about the policy from Google's own frame
// would fail it too, which is accepted: it would be a policy problem worth seeing. Auth and the App Check
// exchange are answered here, there is no backend behind the synthetic Firebase values.
// Loading data after sign-in under App Check is not covered (named gap, #10): it needs the emulators.
test("sign-in sends the App Check token on a build with the debug provider", async ({ page }) => {
  const exchanges: string[] = []
  const signIns: { url: string; appCheck: string | undefined }[] = []
  await page.route(/firebaseappcheck\.googleapis\.com/, async (route) => {
    exchanges.push(route.request().url())
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ token: "synthetic-app-check-token", ttl: "3600s" }),
    })
  })
  await page.route(/identitytoolkit\.googleapis\.com/, async (route) => {
    const req = route.request()
    if (req.url().includes("accounts:signInWithPassword")) {
      signIns.push({ url: req.url(), appCheck: req.headers()["x-firebase-appcheck"] })
    }
    await route.fulfill({
      status: 400,
      contentType: "application/json",
      body: JSON.stringify({ error: { code: 400, message: "INVALID_LOGIN_CREDENTIALS" } }),
    })
  })

  await page.goto("/login")
  await expect(page.getByRole("button", { name: "Sign In" })).toBeVisible()
  // The SDK hides reCAPTCHA's badge, so the page says the site is protected by it.
  await expect(page.getByText("This site is protected by reCAPTCHA.")).toBeVisible()
  await expect.poll(() => exchanges.length).toBeGreaterThan(0)
  expect(exchanges[0]).toContain("/projects/demo-alter-ego/apps/1:000000000000:web:0000000000000000:exchangeDebugToken")
  await expect.poll(() => page.frames().some((f) => f.url().startsWith("https://www.google.com/recaptcha/enterprise/anchor"))).toBe(true)

  await page.getByLabel("Email").fill("owner@example.com")
  await page.getByLabel("Password").fill("not-a-real-password")
  await page.getByRole("button", { name: "Sign In" }).click()
  await expect(page.getByText("Firebase: Error (auth/invalid-credential).")).toBeVisible()
  expect(signIns).toHaveLength(1)
  expect(signIns[0].appCheck).toBe("synthetic-app-check-token")
})
