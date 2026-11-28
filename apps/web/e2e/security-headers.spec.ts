import { test, expect } from "./fixtures"
import { signIn } from "./helpers/test-utils"

// #386: zod's JIT (Function probe + compile) tripped script-src 'unsafe-eval' on every page.
test("/login and /settings raise no eval CSP violation", async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as { __cspEval: string[] }
    w.__cspEval = []
    document.addEventListener("securitypolicyviolation", (e) => {
      if (e.blockedURI === "eval") w.__cspEval.push(e.sourceFile)
    })
  })
  const seen = () => page.evaluate(() => (window as unknown as { __cspEval: string[] }).__cspEval)
  await page.goto("/login")
  await page.getByLabel("Email").waitFor()
  expect(await seen()).toEqual([])
  await signIn(page)
  await page.getByRole("heading", { name: "Settings", level: 1 }).waitFor()
  expect(await seen()).toEqual([])
})

// Personal Finance's own zod (packages/modules/finance/src/lib/zod.ts) runs jitless too.
test("/dashboard raises no eval CSP violation", async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as { __cspEval: string[] }
    w.__cspEval = []
    document.addEventListener("securitypolicyviolation", (e) => {
      if (e.blockedURI === "eval") w.__cspEval.push(e.sourceFile)
    })
  })
  await signIn(page, "/dashboard")
  await page.getByRole("heading", { name: "Dashboard", level: 1 }).waitFor()
  expect(await page.evaluate(() => (window as unknown as { __cspEval: string[] }).__cspEval)).toEqual([])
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
