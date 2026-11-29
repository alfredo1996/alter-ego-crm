import { test, expect } from "./fixtures"

// Run by the app-check-blocked project of playwright.app-check.config.ts: the same build, served from a name
// that is not localhost (so the debug provider is off and the real reCAPTCHA provider runs), with every
// request to reCAPTCHA aborted, as a blocker, a filtering DNS or a proxy would. The SDK waits for the script
// with no timeout, so without the guard in guarded-recaptcha-provider.ts sign-in never leaves the browser.
test("sign-in is sent within seconds when reCAPTCHA cannot be reached", async ({ page }) => {
  const signIns: string[] = []
  await page.route(/www\.google\.com\/recaptcha\//, (route) => route.abort())
  await page.route(/identitytoolkit\.googleapis\.com/, async (route) => {
    if (route.request().url().includes("accounts:signInWithPassword")) signIns.push(route.request().url())
    await route.fulfill({
      status: 400,
      contentType: "application/json",
      body: JSON.stringify({ error: { code: 400, message: "INVALID_LOGIN_CREDENTIALS" } }),
    })
  })

  await page.goto("/login")
  await page.getByLabel("Email").fill("owner@example.com")
  await page.getByLabel("Password").fill("not-a-real-password")
  await page.getByRole("button", { name: "Sign In" }).click()

  // The guard gives up after 5 s; 15 s is its bound plus the slowest CI.
  await expect.poll(() => signIns.length, { timeout: 15_000 }).toBe(1)
  await expect(page.getByText("Firebase: Error (auth/invalid-credential).")).toBeVisible()
  await expect(page.getByRole("button", { name: "Sign In" })).toBeEnabled()
})
