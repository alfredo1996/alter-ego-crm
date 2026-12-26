import { addMonths, format } from "date-fns"

import { test, expect } from "./fixtures"
import { signIn, navigateTo, openEditPlan, uniqueName } from "./helpers/test-utils"

import type { BackendAdapter } from "@/lib/backend"
import type { Page } from "@playwright/test"

type MockWindow = Window & { __mockBackend?: BackendAdapter }

// A company account opened with €8,000 and a contract of 10 d a month at €500 from this month: €5,000 of net every month.
// A proposal at 100 % and €1,000 a day adds €10,000 a month to "With Pipeline".
async function seed(page: Page) {
  const startMonth = format(new Date(), "yyyy-MM")
  const client = uniqueName("Projections Client")
  await page.evaluate(
    async ({ client, startMonth }) => {
      const backend = (window as MockWindow).__mockBackend
      const user = await backend?.auth.getCurrentUser()
      if (!backend || !user) throw new Error("no mock backend or user")
      const { id: clientId } = await backend.db.createClient(user.id, { name: client })
      await backend.db.createEngagement(user.id, { clientId, name: "Retainer", dailyRate: 500, vatApplicable: true, defaultDaysPerMonth: 10, startMonth, contractedDays: null })
      await backend.db.createOpportunity(user.id, { clientId, title: "Next", stage: "proposal", probability: 100, dailyRate: 1000, estimatedDaysPerMonth: 10, estimatedDurationMonths: 36, vatApplicable: true })
      await backend.db.createCompanyAccount(user.id, { name: "Runway Bank", openingBalance: 8000, openingDate: new Date(2020, 0, 1) })
    },
    { client, startMonth },
  )
  return client
}

const noSidewaysScroll = async (page: Page) =>
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width)

const money = (n: number) => `€${n.toLocaleString("en-IE")}`
/** A summary card, by its label. */
const card = (page: Page, label: string) => page.getByRole("region", { name: "Summary" }).getByText(label).locator("..")

test("the horizon, the pipeline switch, Edit Plan and the floor each move what the page says", async ({ page }) => {
  await signIn(page)
  const client = await seed(page)
  await navigateTo(page, "Projections", "/projections")
  await expect(page.getByRole("heading", { name: "Projections", level: 1 })).toBeVisible()

  // Six months of €5,000, and the balance from the €8,000 in the account: each month after this one adds its net.
  await expect(card(page, "Net, next 6 months")).toContainText(money(30000))
  await expect(card(page, `Balance at end of ${format(addMonths(new Date(), 5), "MMMM")}`)).toContainText(money(8000 + 5 * 5000))
  await expect(card(page, "Billing falls off")).toContainText("Not in view")
  await expect(page.getByRole("heading", { name: "Money Ahead", level: 2 })).toBeVisible()
  await expect(page.getByRole("heading", { name: "Balance", level: 2 })).toBeVisible()
  await expect(page.getByRole("heading", { name: "Contracts", level: 2 })).toBeVisible()
  await expect(page.getByRole("table")).toHaveCount(0) // Month by Month is folded

  await page.getByRole("button", { name: "3 months" }).click()
  await expect(card(page, "Net, next 3 months")).toContainText(money(15000))
  await page.getByRole("button", { name: "12 months" }).click()
  await expect(card(page, "Net, next 12 months")).toContainText(money(60000))
  await page.getByRole("button", { name: "With Pipeline" }).click()
  await expect(card(page, "Net, next 12 months")).toContainText(money(180000))
  await page.getByRole("button", { name: "Committed" }).click()
  await page.getByRole("button", { name: "6 months" }).click()

  await page.getByRole("button", { name: /^Month by Month/ }).click()
  await expect(page.getByRole("table", { name: /^The plan by month/ }).getByRole("row")).toHaveCount(1 + 6)

  // Ten more days at €500 this month: the card behind the sheet follows what is typed.
  await openEditPlan(page)
  await page.getByRole("button", { name: `${client} · Retainer, ${format(new Date(), "MMMM yyyy")}: 10 d planned`, exact: true }).click()
  await page.getByRole("spinbutton").fill("20")
  await page.getByRole("spinbutton").press("Enter")
  await page.getByRole("button", { name: "Done" }).click()
  await expect(card(page, "Net, next 6 months")).toContainText(money(35000))

  await page.getByRole("button", { name: "Set Floor" }).click()
  const dialog = page.getByRole("dialog", { name: "Set Floor" })
  await dialog.getByLabel("Floor").fill("12000")
  await dialog.getByRole("button", { name: "Save" }).click()
  await expect(dialog).toBeHidden()
  await expect(page.getByRole("button", { name: "Floor €12,000" })).toBeVisible()
  await expect(card(page, `Balance at end of ${format(addMonths(new Date(), 5), "MMMM")}`)).toContainText("under your €12,000 floor now")
  await noSidewaysScroll(page)
})

test("at 375 px Projections fits the page, Contracts are a card list and Edit Plan opens", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 })
  await signIn(page)
  const client = await seed(page)
  await navigateTo(page, "Projections", "/projections")

  await expect(page.getByRole("heading", { name: "Contracts", level: 2 })).toBeVisible()
  await expect(page.getByText(client).first()).toBeVisible()
  await noSidewaysScroll(page)
  await page.getByRole("button", { name: /^Month by Month/ }).click()
  await expect(page.getByRole("table", { name: /^The plan by month/ })).toBeVisible()
  await noSidewaysScroll(page)
  await openEditPlan(page)
  await expect(page.getByRole("dialog", { name: "Edit Plan" })).toBeVisible()
  await noSidewaysScroll(page)
})

// A lease from last month to three months ahead at €500 + €100 a month: its rent runs in this month and the next three.
// projections.spec.ts runs in the chromium project only, so the phone is a viewport of its own, as the test above does.
for (const [where, size] of [["desktop", { width: 1280, height: 800 }], ["a phone", { width: 375, height: 800 }]] as const) {
  test(`a lease puts its rent in Net and in a Rent column of Month by Month, on ${where}`, async ({ page }) => {
    await page.setViewportSize(size)
    await signIn(page)
    await seed(page)
    const day = (n: number, d: string) => `${format(addMonths(new Date(), n), "yyyy-MM")}-${d}`
    await page.evaluate(
      async ({ start, end, tenant }) => {
        const backend = (window as MockWindow).__mockBackend
        const user = await backend?.auth.getCurrentUser()
        if (!backend || !user) throw new Error("no mock backend or user")
        const { id: tenantId } = await backend.db.createTenant(user.id, { firstName: tenant, surname: "Bianchi" })
        await backend.db.createLease(user.id, { tenantId, property: "Via Esempio 1", room: "Room 1", rent: 500, contribution: 100, startDate: start, endDate: end })
      },
      { start: day(-1, "01"), end: day(3, "28"), tenant: uniqueName("Anna") },
    )
    await navigateTo(page, "Projections", "/projections")
    // Six months of €5,000 billed, and four months of €600 of rent.
    await expect(card(page, "Net, next 6 months")).toContainText(money(30000 + 4 * 600))
    await expect(card(page, "Net, next 6 months")).toContainText(`${money(2400)} rent`)
    await page.getByRole("button", { name: /^Month by Month/ }).click()
    const table = page.getByRole("table", { name: /^The plan by month/ })
    await expect(table.getByRole("columnheader", { name: "Rent" })).toBeVisible()
    await expect(table.getByRole("cell", { name: "€600", exact: true })).toHaveCount(4)
    await noSidewaysScroll(page)
  })
}

// A real browser reports "" with badInput for "7-3": the cell must keep its days, not go back to the default.
test("Edit Plan refuses a value that is not a number of days, keeps the stored one and says why", async ({ page }) => {
  await signIn(page)
  const client = uniqueName("Refused Client")
  const person = uniqueName("Giulia")
  await page.evaluate(
    async ({ client, person, startMonth }) => {
      const backend = (window as MockWindow).__mockBackend
      const user = await backend?.auth.getCurrentUser()
      if (!backend || !user) throw new Error("no mock backend or user")
      const { id: clientId } = await backend.db.createClient(user.id, { name: client })
      const { id: engagementId } = await backend.db.createEngagement(user.id, { clientId, name: "Retainer", dailyRate: 500, vatApplicable: true, defaultDaysPerMonth: 10, startMonth, contractedDays: null })
      const { id: collaboratorId } = await backend.db.createCollaborator(user.id, { name: person, type: "freelancer" })
      await backend.db.createAssignment(user.id, { collaboratorId, engagementId, dailyRate: 300, from: startMonth, until: null, defaultDays: 5, monthDays: {} })
    },
    { client, person, startMonth: format(new Date(), "yyyy-MM") },
  )
  await navigateTo(page, "Projections", "/projections")
  const sheet = await openEditPlan(page)
  const month = format(new Date(), "MMMM yyyy")
  const said = page.getByRole("status").filter({ hasText: "Type a number, like 2 or 2.5." })
  const input = sheet.getByRole("spinbutton")
  const typeAfter = async (text: string) => {
    await input.press("End")
    await input.pressSequentially(text)
    await input.press("Enter")
    // Announced while the sheet is open (it hides the rest of the page from the accessibility tree).
    await expect(said).toBeAttached()
    await expect(input).toHaveCount(0)
  }

  const contract = sheet.getByRole("button", { name: new RegExp(`^${client} · Retainer, ${month}:`) })
  await contract.click()
  await input.fill("7")
  await input.press("Enter")
  await expect(contract).toHaveText("7")
  await contract.click()
  await typeAfter("-3")
  await expect(contract).toHaveText("7")

  const theirs = sheet.getByRole("button", { name: new RegExp(`^of which ${person} .*, ${month}:`) })
  await theirs.click()
  await input.fill("4")
  await input.press("Enter")
  await expect(theirs).toHaveText("4")
  await expect(said).toHaveCount(0)
  await theirs.click()
  await typeAfter("e")
  await expect(theirs).toHaveText("4")
})
