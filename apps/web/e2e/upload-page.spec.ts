import { test, expect } from "./fixtures"

/**
 * The page behind create_upload_url's pageUrl, with no sign-in. A live link cannot be made here: the mock
 * backend of the server and the one in the browser are two separate memories, so only the "no longer valid"
 * state is reachable; the picker, the refusals and the send are covered by the component's unit tests.
 */
test("an unknown link says it is no longer valid, with no picker and no sign-in", async ({ page }) => {
  await page.goto(`/upload/${"A".repeat(43)}`)
  await expect(page.getByRole("heading", { level: 1, name: "Link No Longer Valid" })).toBeVisible()
  await expect(page.getByText("Ask Claude for a new link.", { exact: false })).toBeVisible()
  await expect(page.getByRole("button", { name: "Upload", exact: true })).toHaveCount(0)
  await expect(page).toHaveURL(/\/upload\//)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
  await expect(page.locator('meta[name="referrer"]')).toHaveAttribute("content", "no-referrer")
})
