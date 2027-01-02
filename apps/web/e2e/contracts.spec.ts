import { test, expect } from "./fixtures"
import { signIn, navigateTo } from "./helpers/test-utils"

import type { BackendAdapter } from "@/lib/backend"
import type { Page } from "@playwright/test"

/**
 * The Contracts timeline on the mock backend, made-up data only: Alpine Resorts Group with a running
 * contract and a deal in the pipeline. A page load wipes the mock, so the page is opened by the sidebar's link.
 * On a phone (375 px) the page never scrolls sideways: the timeline scrolls inside its card.
 */
const CLIENT = "Alpine Resorts Group"
const CONTRACT = "Guest 360 MVP"
const DEAL = "Front-desk guest card"

async function seed(page: Page) {
  await page.evaluate(
    async ({ client, contract, deal }) => {
      const backend = (window as Window & { __mockBackend?: BackendAdapter }).__mockBackend
      if (!backend) throw new Error("window.__mockBackend is missing: the server must run the mock backend")
      const u = (await backend.auth.getCurrentUser())!.id
      const ym = (n: number) => {
        const d = new Date(new Date().getFullYear(), new Date().getMonth() + n, 1)
        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`
      }
      const c = await backend.db.createClient(u, { name: client })
      const e = await backend.db.createEngagement(u, {
        clientId: c.id, name: contract, dailyRate: 1000, vatApplicable: true, defaultDaysPerMonth: 4, contractedDays: 11,
        startMonth: ym(-1), endMonth: ym(3),
      })
      await backend.db.setTimecard(u, { engagementId: e.id, date: `${ym(-1)}-10`, hours: 16 })
      await backend.db.createOpportunity(u, {
        clientId: c.id, title: deal, stage: "proposal", probability: 40, dailyRate: 900, estimatedDaysPerMonth: 5,
        estimatedDurationMonths: 2, expectedStartMonth: ym(2), vatApplicable: true,
      })
    },
    { client: CLIENT, contract: CONTRACT, deal: DEAL },
  )
}

test.describe("Contracts", () => {
  test.beforeEach(async ({ page, isMobile }) => {
    await signIn(page)
    if (isMobile) await page.setViewportSize({ width: 375, height: 667 })
  })

  test("a contract's name and bar open its page, and Earlier moves the window", async ({ page }) => {
    await seed(page)
    await navigateTo(page, "Contracts", "/contracts")
    await expect(page.getByRole("heading", { name: "Contracts", level: 1 })).toBeVisible()
    const range = page.getByText(/^[A-Z][a-z]{2} \d{4} – [A-Z][a-z]{2} \d{4}$/)
    const before = await range.textContent()
    await page.getByRole("button", { name: "Earlier" }).click()
    await expect(range).not.toHaveText(before!)

    const timeline = page.getByRole("region", { name: "Timeline" })
    for (const link of [timeline.getByRole("link", { name: CONTRACT, exact: true }), timeline.getByRole("link", { name: new RegExp(`^${CONTRACT}, ${CLIENT}`) })]) {
      await link.click()
      await expect(page.getByRole("heading", { name: CONTRACT, level: 1 })).toBeVisible()
      await expect(page).toHaveTitle(CONTRACT)
      await page.getByRole("main").getByRole("link", { name: "Back to Contracts" }).click()
      await expect(page.getByRole("heading", { name: "Contracts", level: 1 })).toBeVisible()
    }
  })

  test("Create Invoice for a listed month opens on that month, and the page never scrolls sideways", async ({ page }) => {
    await seed(page)
    await navigateTo(page, "Contracts", "/contracts")
    await page.getByRole("region", { name: "Timeline" }).getByRole("link", { name: CONTRACT, exact: true }).click()
    await expect(page.getByRole("heading", { name: CONTRACT, level: 1 })).toBeVisible()
    for (const name of ["Summary", "Numbers", "Billing", "Tasks", "Terms"]) await expect(page.getByRole("heading", { name, exact: true })).toBeVisible()
    await expect(page.getByRole("row", { name: /^Total/ })).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0)

    const month = new Date(new Date().getFullYear(), new Date().getMonth() - 1, 1).toLocaleDateString("en-US", { month: "long", year: "numeric" })
    await page.getByRole("button", { name: `Create Invoice for ${month}` }).click()
    const sheet = page.getByRole("dialog")
    await expect(sheet.getByRole("combobox", { name: "From" })).toContainText(month.split(" ")[0].slice(0, 3))
    await expect(sheet.getByRole("combobox", { name: "To" })).toContainText(month.split(" ")[0].slice(0, 3))
  })

  test("Hide Pipeline takes the deal off the timeline", async ({ page }) => {
    await seed(page)
    await navigateTo(page, "Contracts", "/contracts")
    const timeline = page.getByRole("region", { name: "Timeline" })
    // The deal's name is a link beside its bar's, whose own name goes on with the client.
    await expect(timeline.getByRole("link", { name: new RegExp(`^${DEAL}, ${CLIENT}`) })).toBeVisible()
    await page.getByRole("button", { name: "Hide Pipeline" }).click()
    await expect(page.getByRole("button", { name: "Show Pipeline" })).toBeVisible()
    await expect(timeline.getByRole("link", { name: new RegExp(`^${DEAL}`) })).toHaveCount(0)
  })

  test("on a phone the bars are thumb-sized and the contract column stays put while the card scrolls", async ({ page, isMobile }) => {
    test.skip(!isMobile, "a phone behaviour")
    await seed(page)
    await navigateTo(page, "Contracts", "/contracts")
    const timeline = page.getByRole("region", { name: "Timeline" })
    const box = await timeline.getByRole("link", { name: new RegExp(`^${CONTRACT}, ${CLIENT}`) }).boundingBox()
    expect(box!.height).toBeGreaterThanOrEqual(44)
    const name = timeline.getByText(CONTRACT, { exact: true })
    const x = (await name.boundingBox())!.x
    await timeline.locator(".overflow-x-auto").evaluate((el) => { el.scrollLeft = 200 })
    expect((await name.boundingBox())!.x).toBe(x)
  })

  test("on a phone the timeline opens with the Today line in view", async ({ page, isMobile }) => {
    test.skip(!isMobile, "a phone behaviour")
    await seed(page)
    await navigateTo(page, "Contracts", "/contracts")
    const timeline = page.getByRole("region", { name: "Timeline" })
    const scroller = (await timeline.locator(".overflow-x-auto").boundingBox())!
    const today = (await timeline.locator("[data-today]").boundingBox())!
    expect(today.x).toBeGreaterThanOrEqual(scroller.x + 168)
    expect(today.x + today.width).toBeLessThanOrEqual(scroller.x + scroller.width)
  })

  test("a contract that starts later than a client invoice shows nothing from before its start", async ({ page }) => {
    // Next month's contract, invoiced four months back: before #244 it took the invoice, and its table started there.
    const start = await page.evaluate(async () => {
      const backend = (window as Window & { __mockBackend?: BackendAdapter }).__mockBackend!
      const u = (await backend.auth.getCurrentUser())!.id
      const month = (n: number) => new Date(new Date().getFullYear(), new Date().getMonth() + n, 1)
      const ym = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`
      const c = await backend.db.createClient(u, { name: "Nordwind" })
      await backend.db.createEngagement(u, {
        clientId: c.id, name: "Phase 2", dailyRate: 500, vatApplicable: true, defaultDaysPerMonth: 4, contractedDays: 8,
        startMonth: ym(month(1)), endMonth: ym(month(2)),
      })
      await backend.db.createInvoice(u, { clientId: c.id, number: "1", yearMonth: ym(month(-4)), amount: 3000, vat: 660 })
      return { year: month(1).getFullYear(), quarter: Math.floor(month(1).getMonth() / 3) + 1 }
    })
    await navigateTo(page, "Contracts", "/contracts")
    await page.getByRole("region", { name: "Timeline" }).getByRole("link", { name: "Phase 2", exact: true }).click()
    await expect(page.getByRole("heading", { name: "Phase 2", level: 1 })).toBeVisible()
    await expect(page.getByRole("button", { name: /^Q\d \d{4}$/ }).first()).toHaveText(`Q${start.quarter} ${start.year}`)
    await expect(page.getByText("Nothing to invoice yet. The first month appears here once its hours are logged.")).toBeVisible()
  })

  test("hours, an event and a decision added to one day are listed under it, fold, and are found from another month", async ({ page }) => {
    await seed(page)
    await navigateTo(page, "Contracts", "/contracts")
    await page.getByRole("region", { name: "Timeline" }).getByRole("link", { name: CONTRACT, exact: true }).click()
    const story = page.getByRole("region", { name: "Day by Day" })
    const long = `Retry the load three times\n\n${"One missed file is normal on a Monday. ".repeat(8)}Alert after the third.`

    await story.getByRole("button", { name: "Add to a Day" }).first().click()
    const add = story.getByRole("group", { name: "Add to a Day" })
    // A day of last month, so that "Add" on it has to carry its date, not today's.
    const past = new Date(new Date().getFullYear(), new Date().getMonth() - 1, 15)
    await add.getByLabel("Date").fill(`${past.getFullYear()}-${String(past.getMonth() + 1).padStart(2, "0")}-15`)
    await add.getByRole("textbox", { name: "Hours" }).fill("8")
    await add.getByRole("combobox", { name: "Type" }).click()
    await page.getByRole("option", { name: "Event" }).click()
    await add.getByRole("textbox", { name: /^Text\./ }).fill("Export missing overnight")
    await add.getByRole("button", { name: "Save", exact: true }).click()
    await expect(add).toBeHidden()

    const day = story.getByRole("article").filter({ hasText: "Export missing overnight" })
    await day.getByRole("button", { name: /^Add to / }).click()
    await add.getByRole("combobox", { name: "Type" }).click()
    await page.getByRole("option", { name: "Decision" }).click()
    await add.getByRole("textbox", { name: /^Text\./ }).fill(long)
    await add.getByRole("button", { name: "Save", exact: true }).click()
    await expect(add).toBeHidden()

    await expect(day.getByRole("listitem")).toHaveText("8 hYou")
    await expect(day.getByRole("heading", { level: 4 })).toHaveText(["Retry the load three times", "Export missing overnight"])
    await expect(day.getByText("Event", { exact: true })).toBeVisible()
    await expect(day.getByText("Decision", { exact: true })).toBeVisible()
    await expect(day).not.toContainText("Alert after the third.")
    await day.getByRole("button", { name: "Read All" }).click()
    await expect(day).toContainText("Alert after the third.")
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0)

    const now = new Date().toLocaleDateString("en-US", { month: "long", year: "numeric" })
    await story.getByRole("button", { name: new RegExp(`^${now}:`) }).click()
    await expect(day).toHaveCount(0)
    await story.getByRole("searchbox").fill("third")
    await expect(story.getByRole("heading", { name: "“third” in every month · 1" })).toBeVisible()
    await expect(story.getByRole("heading", { level: 4 })).toHaveText(["Retry the load three times"])
  })

  test("an end typed before an amendment added behind the open window is refused, then saved corrected", async ({ page }) => {
    const ym = (n: number) => {
      const d = new Date(new Date().getFullYear(), new Date().getMonth() + n, 1)
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`
    }
    const stored = () =>
      page.evaluate(async (name) => {
        const backend = (window as Window & { __mockBackend?: BackendAdapter }).__mockBackend!
        const u = (await backend.auth.getCurrentUser())!.id
        const e = (await backend.db.getEngagements(u)).find((c) => c.name === name)!
        return { endDate: e.endDate, amendments: (e.amendments ?? []).map((a) => a.from) }
      }, CONTRACT)
    await seed(page)
    await navigateTo(page, "Contracts", "/contracts")
    await page.getByRole("link", { name: CONTRACT }).first().click()
    await page.getByRole("button", { name: /^More actions/ }).click()
    await page.getByRole("menuitem", { name: /^Edit/ }).click()
    const dialog = page.getByRole("dialog", { name: "Edit Contract" })
    await expect(dialog).toBeVisible()

    await page.evaluate(
      async ({ name, from }) => {
        const backend = (window as Window & { __mockBackend?: BackendAdapter }).__mockBackend!
        const u = (await backend.auth.getCurrentUser())!.id
        const e = (await backend.db.getEngagements(u)).find((c) => c.name === name)!
        await backend.db.updateEngagement(u, e.id, {
          amendments: [{ from, dailyRate: 1100, addedDays: null, lastDay: null, lastDayBefore: null, note: null }],
        })
      },
      { name: CONTRACT, from: ym(2) },
    )

    const end = dialog.getByLabel("End date")
    await end.fill(`${ym(1)}-15`)
    await dialog.getByRole("button", { name: "Save" }).click()
    await expect(dialog.getByRole("alert")).toHaveText("This contract changed while this window was open, so nothing was saved.")
    await expect(end).toHaveValue(`${ym(1)}-15`)
    await expect(end).toHaveAccessibleDescription(/would never apply/)

    await end.fill(`${ym(2)}-15`)
    await dialog.getByRole("button", { name: "Save" }).click()
    await expect(dialog).toBeHidden()
    await expect.poll(stored).toEqual({
      endDate: `${ym(2)}-15`,
      amendments: [ym(2)],
    })
  })
})
