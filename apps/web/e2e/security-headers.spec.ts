import { test, expect } from "./fixtures"

// The auto fixture must really fail a test on a violation: test.fail passes only if the test fails, so a
// fixture that stops recording turns these red. Each blocked <img> is a violation of img-src.
const BLOCKED = "https://example.com/x.png"

test("the fixture fails a test whose last statement trips the policy", async ({ page }) => {
  test.fail()
  await page.goto("/login")
  await page.evaluate((src) => {
    const img = document.createElement("img")
    img.src = src
    document.body.append(img)
  }, BLOCKED)
})

// View on an invoice PDF opens window.open("about:blank") first, so a popup is the same shape.
test("the fixture fails a test whose about:blank popup trips the policy", async ({ page }) => {
  test.fail()
  await page.goto("/login")
  const popup = page.waitForEvent("popup")
  await page.evaluate((src) => {
    const w = window.open("about:blank", "_blank")!
    w.document.write(`<img src="${src}">`)
    w.document.close()
  }, BLOCKED)
  await (await popup).waitForTimeout(500)
})

// #347, #11: every page carries the enforced policy and no X-Powered-By.
// page.request, not page.goto: a full load would wipe the mock backend.
for (const path of ["/login", "/register"]) {
  test(`${path} sends an enforced CSP and no x-powered-by`, async ({ page }) => {
    const res = await page.request.get(path)
    const h = res.headers()
    expect(h["content-security-policy"]).toContain("frame-ancestors 'none'")
    expect(h["content-security-policy"]).toContain("report-uri /api/csp-report")
    expect(h["content-security-policy-report-only"]).toBeUndefined()
    expect(h["x-powered-by"]).toBeUndefined()
  })
}
