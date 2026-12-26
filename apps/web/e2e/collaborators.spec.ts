import { addMonths, format } from "date-fns"

import { test, expect } from "./fixtures"
import { signIn, navigateTo, uniqueName } from "./helpers/test-utils"

import type { BackendAdapter } from "@/lib/backend"

/**
 * Collaborators on the mock backend: a fee with a change is created and edited on the
 * page, then read back on Projections, which splits Collaborators from the rest.
 * No contracts and no costs, so every figure on Projections is the fee: 1,000 this month,
 * then 1,500 a month after it.
 */
test.describe("Collaborators", () => {
  test.beforeEach(async ({ page }) => {
    await signIn(page)
  })

  test("offers Make Inactive instead of Delete once days are logged", async ({ page }) => {
    const name = uniqueName("Worked")
    await page.evaluate(async (who) => {
      const backend = (window as Window & { __mockBackend?: BackendAdapter }).__mockBackend!
      const user = (await backend.auth.getCurrentUser())!
      const { id: clientId } = await backend.db.createClient(user.id, { name: "Nordwind" })
      const { id: engagementId } = await backend.db.createEngagement(user.id, { clientId, name: "Graph", dailyRate: 520, vatApplicable: true, defaultDaysPerMonth: 8 })
      const { id: collaboratorId } = await backend.db.createCollaborator(user.id, { name: who, type: "freelancer", fee: null })
      await backend.db.setTimecard(user.id, { engagementId, collaboratorId, date: "2026-07-01", hours: 8 })
    }, name)

    await navigateTo(page, "Collaborators", "/collaborators")
    const card = page.getByRole("article", { name })
    await card.getByRole("button", { name: `More actions for ${name}` }).click()
    await page.getByRole("menuitem", { name: "Delete Collaborator" }).click()
    const confirm = page.getByRole("alertdialog", { name: "Delete Collaborator" })
    await expect(confirm).toContainText("has days logged")
    await expect(confirm.getByRole("button", { name: "Delete", exact: true })).toHaveCount(0)
    await confirm.getByRole("button", { name: "Make Inactive" }).click()
    await expect(confirm).toBeHidden()
    await expect(card).toContainText("Inactive")
  })

  test("creates a collaborator with a fee and a change, edits it, and Projections splits its cost", async ({ page }) => {
    const name = uniqueName("Studio")
    const renamed = `${name} Renamed`
    const now = new Date()
    await navigateTo(page, "Collaborators", "/collaborators")
    await expect(page.getByRole("heading", { name: "Collaborators", level: 1 })).toBeVisible()

    await page.getByRole("button", { name: "New Collaborator" }).click()
    const dialog = page.getByRole("dialog", { name: "New Collaborator" })
    await dialog.getByLabel("Name").fill(name)
    await dialog.getByRole("button", { name: "Company" }).click()
    await dialog.getByRole("switch", { name: "A fee every month" }).click()
    await dialog.getByLabel("A month").fill("1000")
    await dialog.getByLabel("From", { exact: true }).fill(format(now, "yyyy-MM"))
    await dialog.getByRole("button", { name: "Add Change" }).click()
    await dialog.getByLabel("Change From").fill(format(addMonths(now, 1), "yyyy-MM"))
    await dialog.getByLabel("New Amount a Month").fill("1500")
    await dialog.getByRole("button", { name: "Save Change" }).click()
    await expect(dialog.getByText(`From ${format(addMonths(now, 1), "MMM yyyy")}`)).toBeVisible()
    await dialog.getByRole("button", { name: "Create Collaborator" }).click()
    // It stays open on the new record, for On Contracts.
    await page.getByRole("dialog", { name: "Edit Collaborator" }).getByRole("button", { name: "Cancel" }).click()

    const card = page.getByRole("article", { name })
    await expect(card).toContainText("Company")
    await expect(card).toContainText("Active")
    await expect(card).toContainText("€1,000 a month")
    await expect(card).toContainText(`€1,500 from ${format(addMonths(now, 1), "MMM yyyy")}`)

    // Edit: the name changes, the fee stays.
    await card.getByRole("button", { name: `More actions for ${name}` }).click()
    await page.getByRole("menuitem", { name: "Edit Collaborator" }).click()
    const edit = page.getByRole("dialog", { name: "Edit Collaborator" })
    await edit.getByLabel("Name").fill(renamed)
    await edit.getByRole("button", { name: "Save" }).click()
    await expect(page.getByRole("article", { name: renamed })).toContainText("€1,000 a month")

    await navigateTo(page, "Projections", "/projections")
    // Six months: €1,000 this month, then €1,500 a month for the five after it.
    await expect(page.getByRole("region", { name: "Summary" }).getByText("Net, next 6 months").locator("..")).toContainText(/[-−]€8,500/)
    await expect(page.getByRole("region", { name: "Summary" }).getByText("Net, next 6 months").locator("..")).toContainText("€8,500 collaborators")
    await page.getByRole("button", { name: /^Month by Month/ }).click()
    const projection = page.getByRole("table", { name: /^The plan by month/ })
    await expect(projection.getByRole("columnheader", { name: "Collaborators" })).toBeVisible()
    await expect(projection.getByRole("columnheader", { name: "Other costs" })).toBeVisible()
    await expect(projection.getByRole("row", { name: new RegExp(`Fee changes ${renamed}`) })).toBeVisible()
  })

  test("rejects a fee that ends before it starts, in words", async ({ page }) => {
    await navigateTo(page, "Collaborators", "/collaborators")
    await page.getByRole("button", { name: "New Collaborator" }).click()
    const dialog = page.getByRole("dialog", { name: "New Collaborator" })
    await dialog.getByLabel("Name").fill(uniqueName("Late"))
    await dialog.getByRole("switch", { name: "A fee every month" }).click()
    await dialog.getByLabel("A month").fill("500")
    await dialog.getByLabel("From", { exact: true }).fill("2026-06")
    await dialog.getByLabel("Until").fill("2026-01")
    await dialog.getByRole("button", { name: "Create Collaborator" }).click()
    await expect(dialog.getByRole("alert")).toHaveText("The end is before the start")
  })
})
