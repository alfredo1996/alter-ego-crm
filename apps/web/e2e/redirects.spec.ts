import { test, expect } from "./fixtures"

// The company pages moved to English slugs. Old bookmarks must land on the new
// page, keeping the rest of the path and the query. page.request, not page.goto:
// a full load would wipe the mock backend, and the 308 itself is what matters.
const MOVED = [
  ["clienti", "clients"],
  ["attivita", "tasks"],
  ["scadenze", "deadlines"],
  ["costi", "costs"],
]

for (const [from, to] of MOVED) {
  test(`/${from} redirects permanently to /${to}`, async ({ page }) => {
    const bare = await page.request.get(`/${from}`, { maxRedirects: 0 })
    expect(bare.status()).toBe(308)
    expect(bare.headers().location).toBe(`/${to}`)

    const nested = await page.request.get(`/${from}/x?y=1`, { maxRedirects: 0 })
    expect(nested.status()).toBe(308)
    expect(nested.headers().location).toBe(`/${to}/x?y=1`)
  })
}
