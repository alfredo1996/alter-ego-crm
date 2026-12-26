import { test, expect } from "./fixtures"
import { seedDemo } from "./helpers/demo"
import { signIn, navigateTo } from "./helpers/test-utils"

import type { BackendAdapter } from "@/lib/backend"
import type { Locator, Page } from "@playwright/test"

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

/** Signed in, with the demo data: every page lived in. */
async function demo(page: Page) {
  await signIn(page)
  await seedDemo(page)
}

// A section link's own history entry has no state of Next's: Back changed the address and left the next page on screen.
test("after a section link, one Back brings back the page and its section, and a second leaves the section", async ({ page }) => {
  await demo(page)
  await navigateTo(page, "Contracts", "/contracts")
  await page.getByRole("link", { name: "Product Graph", exact: true }).first().click()
  const contract = page.getByRole("heading", { name: "Product Graph", level: 1 })
  await expect(contract).toBeVisible()
  const address = new URL(page.url()).pathname
  await page.getByRole("navigation", { name: "Sections" }).getByRole("link", { name: /^Solution/ }).click()
  await expect(page).toHaveURL(`${address}#solution`)
  await page.getByRole("link", { name: "Product Knowledge Graph", exact: true }).first().click()
  await expect(page.getByRole("heading", { name: "Product Knowledge Graph", level: 1 })).toBeVisible()
  await page.goBack()
  await expect(page).toHaveURL(`${address}#solution`)
  await expect(contract).toBeVisible()
  await page.goBack()
  await expect(page).toHaveURL(address)
  await expect(contract).toBeVisible()
})

// On a slow machine the second jump comes before React has drawn the first.
test("two quick section jumps, and Back to the first loads no page anew", async ({ page }) => {
  await demo(page)
  await navigateTo(page, "Contracts", "/contracts")
  await page.getByRole("link", { name: "Product Graph", exact: true }).first().click()
  const contract = page.getByRole("heading", { name: "Product Graph", level: 1 })
  await expect(contract).toBeVisible()
  const address = new URL(page.url()).pathname
  const cpu = await page.context().newCDPSession(page)
  await cpu.send("Emulation.setCPUThrottlingRate", { rate: 6 })
  await page.evaluate(async () => {
    ;(window as { stayed?: boolean }).stayed = true
    const link = (name: string) => document.querySelector<HTMLAnchorElement>(`nav[aria-label="Sections"] a[href="#${name}"]`)!
    link("solution").click()
    await new Promise((done) => setTimeout(done, 40))
    link("numbers").click()
  })
  await expect(page).toHaveURL(`${address}#numbers`)
  await cpu.send("Emulation.setCPUThrottlingRate", { rate: 1 })
  await page.goBack()
  await expect(page).toHaveURL(`${address}#solution`)
  await expect(contract).toBeVisible()
  await page.goBack()
  await expect(page).toHaveURL(address)
  await expect(contract).toBeVisible()
  expect(await page.evaluate(() => (window as { stayed?: boolean }).stayed)).toBe(true)
})

/** The element in the middle of the screen, and how far down the page is then. */
async function middle(page: Page, link: Locator) {
  await link.evaluate((a) => a.scrollIntoView({ block: "center" }))
  return page.evaluate(() => window.scrollY)
}

test("Back with a deal still open returns to the place on Deadlines, not its top", async ({ page }) => {
  await demo(page)
  // Short, so the link is a scroll away on any screen.
  await page.setViewportSize({ width: page.viewportSize()!.width, height: 500 })
  await navigateTo(page, "Deadlines", "/deadlines")
  const link = page.getByRole("link", { name: "Open Deal" }).first()
  const left = await middle(page, link)
  expect(left).toBeGreaterThan(0)
  await link.click()
  await expect(page.getByRole("dialog", { name: "Edit Opportunity" })).toBeVisible()
  await page.goBack()
  await expect(page.getByRole("dialog")).toHaveCount(0)
  await expect(page.getByRole("heading", { name: "Deadlines", level: 1 })).not.toBeFocused()
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(left)
})

/** The Costs filters are in a sheet on a phone. */
async function inFilters(page: Page, isMobile: boolean, act: () => Promise<void>) {
  if (isMobile) await page.getByRole("button", { name: /^Filters/ }).click()
  await act()
  if (isMobile) await page.keyboard.press("Escape")
}

test("Back to Costs finds the category picked before a row's contract was opened", async ({ page, isMobile }) => {
  await demo(page)
  await navigateTo(page, "Costs", "/costs")
  const category = page.getByRole("combobox", { name: "Category" }).filter({ visible: true })
  await inFilters(page, isMobile, async () => {
    await category.click()
    await page.getByRole("option", { name: "Collaborators" }).click()
  })
  await expect(page).toHaveURL(/\/costs\?category=collaborators$/)
  await page.getByRole("link", { name: "Product Graph", exact: true }).filter({ visible: true }).first().click()
  await expect(page.getByRole("heading", { name: "Product Graph", level: 1 })).toBeVisible()
  await page.goBack()
  await expect(page).toHaveURL(/\/costs\?category=collaborators$/)
  await inFilters(page, isMobile, () => expect(category).toContainText("Collaborators"))
})

test.describe("on a phone, a row under a chart", () => {
  test.use({ viewport: { width: 393, height: 851 }, hasTouch: true, isMobile: true })

  // The charts drew short until measured, then grew, and Chrome added the growth to the restored scroll.
  for (const [nav, url, row] of [["Projections", "/projections", "Lumen Srl"], ["Reports", "/reports", "Groceries"]] as const) {
    test(`Back to ${nav} leaves it where it was`, async ({ page }) => {
      await demo(page)
      await navigateTo(page, nav, url)
      const link = page.getByRole("main").getByRole("link", { name: row }).filter({ visible: true }).last()
      await middle(page, link)
      const top = async () => Math.round((await link.boundingBox())!.y)
      const before = await top()
      await link.tap()
      await expect(page).not.toHaveURL(new RegExp(`${url}$`))
      await page.goBack()
      await expect(page).toHaveURL(new RegExp(`${url}$`))
      await expect(link).toBeVisible()
      // The charts are measured once each is drawn at its own width.
      await expect
        .poll(() =>
          page.locator("main svg.w-full").evaluateAll((all) =>
            all.length > 0 && all.every((s) => Math.round((s as SVGSVGElement).viewBox.baseVal.width) === Math.round(s.getBoundingClientRect().width))
          )
        )
        .toBe(true)
      await expect.poll(top).toBe(before)
    })
  }
})
