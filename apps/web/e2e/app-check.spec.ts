import { test, expect } from "./fixtures"

// Run by playwright.app-check.config.ts: a Firebase build with a reCAPTCHA site key, served from localhost,
// so App Check uses the debug provider. The fixture fails the test on any Content-Security-Policy violation.
// The SDK still loads reCAPTCHA Enterprise (script and anchor frame) from Google, so this run needs the
// network for them and proves the policy admits them; only the App Check exchange is answered here.
// It cannot sign in: there is no Auth backend behind the synthetic Firebase values.
test("the app loads on a build with the debug provider and exchanges its debug token", async ({ page }) => {
  const exchanges: string[] = []
  await page.route(/firebaseappcheck\.googleapis\.com/, async (route) => {
    exchanges.push(route.request().url())
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ token: "synthetic-app-check-token", ttl: "3600s" }),
    })
  })

  await page.goto("/login")
  await expect(page.getByRole("button", { name: "Sign In" })).toBeVisible()
  await expect.poll(() => exchanges.length).toBeGreaterThan(0)
  expect(exchanges[0]).toContain("/projects/demo-alter-ego/apps/1:000000000000:web:0000000000000000:exchangeDebugToken")
  await expect.poll(() => page.frames().some((f) => f.url().startsWith("https://www.google.com/recaptcha/enterprise/anchor"))).toBe(true)
})
