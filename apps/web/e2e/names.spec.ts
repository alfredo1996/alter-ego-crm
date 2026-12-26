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

async function seed(page: Page, client = CLIENT, contracts = [CONTRACT]) {
  await page.evaluate(
    async ({ client, contracts }) => {
      const backend = (window as Window & { __mockBackend?: BackendAdapter }).__mockBackend
      if (!backend) throw new Error("window.__mockBackend is missing: the server must run the mock backend")
      const u = (await backend.auth.getCurrentUser())!.id
      const ym = (n: number) => {
        const d = new Date(new Date().getFullYear(), new Date().getMonth() + n, 1)
        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`
      }
      const c = await backend.db.createClient(u, { name: client })
      for (const name of contracts) {
        const e = await backend.db.createEngagement(u, {
          clientId: c.id, name, dailyRate: 1000, vatApplicable: true, defaultDaysPerMonth: 4, contractedDays: 40,
          startMonth: ym(-1), endMonth: ym(3),
        })
        // Last month's hours, not yet invoiced: the Invoices page lists them as ready.
        await backend.db.setTimecard(u, { engagementId: e.id, date: `${ym(-1)}-10`, hours: 16 })
      }
    },
    { client, contracts },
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

const LONG_CLIENT = "Alpine Resorts Group and Affiliated Mountain Lodges"
const LONG = ["Guest 360 Platform Unification and Loyalty Programme", "Front Desk Recommendations Rollout Across Every Resort"]

/** The link's box lies inside the box of the list item that holds it, and a click on its middle is its own. */
async function staysInCard(page: Page, name: string) {
  const link = page.getByRole("link", { name, exact: true }).first()
  await link.scrollIntoViewIfNeeded()
  const [inside, hit] = await link.evaluate((a) => {
    const card = a.closest("li")!.getBoundingClientRect()
    const boxes = [...a.getClientRects()]
    const first = boxes[0]
    return [
      boxes.every((b) => b.left >= card.left && b.right <= card.right),
      document.elementFromPoint(first.left + first.width / 2, first.top + first.height / 2) === a,
    ] as const
  })
  expect([name, inside, hit]).toEqual([name, true, true])
}

test("long names stay inside their Ready to Invoice card on a desktop", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await signIn(page)
  await seed(page, LONG_CLIENT, LONG)
  await navigateTo(page, "Invoices", "/invoices")
  for (const name of [LONG_CLIENT, ...LONG]) await staysInCard(page, name)
})

test.describe("on a 375px touch screen", () => {
  test.use({ viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true })

  test("long names wrap or truncate: no sideways scroll, and every name can be tapped", async ({ page }) => {
    await signIn(page)
    await seed(page, LONG_CLIENT, LONG)
    await navigateTo(page, "Projections", "/projections")
    // One row of the Contracts table: its contract over its client.
    const row = page.getByRole("listitem").filter({ has: page.getByRole("link", { name: LONG[0], exact: true }) }).first()
    const contract = row.getByRole("link", { name: LONG[0], exact: true })
    const client = row.getByRole("link", { name: LONG_CLIENT, exact: true })
    await expect(contract).toBeVisible()
    const [above, below] = [(await contract.boundingBox())!, (await client.boundingBox())!]
    expect(below.y).toBeGreaterThan(above.y + above.height / 2)
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(375)

    await navigateTo(page, "Invoices", "/invoices")
    for (const name of [LONG_CLIENT, ...LONG]) await staysInCard(page, name)
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(375)
  })
})
