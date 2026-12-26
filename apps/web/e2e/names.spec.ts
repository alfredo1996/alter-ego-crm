import { test, expect } from "./fixtures"
import { signIn, navigateTo } from "./helpers/test-utils"

import type { BackendAdapter } from "@/lib/backend"
import type { Page } from "@playwright/test"

/**
 * A contract's name opens its page from the pages that list it, and Back returns (mock backend, made-up data only).
 * A page load wipes the mock, so every page is opened by the sidebar's link.
 */
const CLIENT = "Alpine Resorts Group"
const CONTRACT = "Guest 360 MVP"

async function seed(page: Page) {
  await page.evaluate(
    async ({ client, contract }) => {
      const backend = (window as Window & { __mockBackend?: BackendAdapter }).__mockBackend
      if (!backend) throw new Error("window.__mockBackend is missing: the server must run the mock backend")
      const u = (await backend.auth.getCurrentUser())!.id
      const ym = (n: number) => {
        const d = new Date(new Date().getFullYear(), new Date().getMonth() + n, 1)
        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`
      }
      const c = await backend.db.createClient(u, { name: client })
      const e = await backend.db.createEngagement(u, {
        clientId: c.id, name: contract, dailyRate: 1000, vatApplicable: true, defaultDaysPerMonth: 4, contractedDays: 40,
        startMonth: ym(-1), endMonth: ym(3),
      })
      // Last month's hours, not yet invoiced: the Invoices page lists them as ready.
      await backend.db.setTimecard(u, { engagementId: e.id, date: `${ym(-1)}-10`, hours: 16 })
    },
    { client: CLIENT, contract: CONTRACT },
  )
}

test("a contract's name opens its page from Projections, Hours and Invoices, and Back returns", async ({ page }) => {
  await signIn(page)
  await seed(page)
  for (const [nav, url] of [["Projections", "/projections"], ["Hours", "/hours"], ["Invoices", "/invoices"]] as const) {
    await navigateTo(page, nav, url)
    await expect(page.getByRole("heading", { name: nav, level: 1 })).toBeVisible()
    await page.getByRole("link", { name: CONTRACT, exact: true }).first().click()
    await expect(page.getByRole("heading", { name: CONTRACT, level: 1 })).toBeVisible()
    await page.goBack()
    await expect(page).toHaveURL(new RegExp(`${url}$`))
    await expect(page.getByRole("heading", { name: nav, level: 1 })).toBeVisible()
  }
})
