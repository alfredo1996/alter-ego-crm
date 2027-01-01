import { test, expect } from "./fixtures"
import { navigateTo, signIn, uniqueName } from "./helpers/test-utils"

import type { BackendAdapter } from "@/lib/backend"

/**
 * #246: a page left open while chat writes the same records. The "assistant" here is the mock
 * backend, changed behind the page; see Providers.
 */

type MockWindow = Window & { __mockBackend?: BackendAdapter }

test.beforeEach(async ({ page }) => {
  await signIn(page)
})

test("a cost changed behind the open form keeps the new amount when a note is saved", async ({ page }) => {
  const name = uniqueName("Accountant")
  await page.evaluate(async (description) => {
    const backend = (window as MockWindow).__mockBackend!
    const u = (await backend.auth.getCurrentUser())!.id
    await backend.db.createCompanyExpense(u, { description, category: "accountant", amount: 1769, date: new Date() })
  }, name)

  await navigateTo(page, "Costs", "/costs")
  await page.getByRole("button", { name: `Edit ${name}` }).first().click()
  const dialog = page.getByRole("dialog", { name: "Edit Cost" })
  await expect(dialog.getByLabel(/^Amount Before VAT/)).toHaveValue("1769")

  await page.evaluate(async (description) => {
    const backend = (window as MockWindow).__mockBackend!
    const u = (await backend.auth.getCurrentUser())!.id
    const cost = (await backend.db.getCompanyExpenses(u)).find((e) => e.description === description)!
    await backend.db.updateCompanyExpense(u, cost.id, { amount: 2000 })
  }, name)

  await dialog.getByLabel("Notes (optional)").fill("checked")
  await dialog.getByRole("button", { name: "Save Changes" }).click()
  await expect(dialog).toBeHidden()
  await expect
    .poll(() =>
      page.evaluate(async (description) => {
        const backend = (window as MockWindow).__mockBackend!
        const u = (await backend.auth.getCurrentUser())!.id
        const cost = (await backend.db.getCompanyExpenses(u)).find((e) => e.description === description)!
        return [cost.amount, cost.notes]
      }, name),
    )
    .toEqual([2000, "checked"])
})

test("a movement changed behind the open form keeps the new amount when a note is saved", async ({ page }) => {
  const name = uniqueName("Director pay")
  await page.evaluate(async (description) => {
    const backend = (window as MockWindow).__mockBackend!
    const u = (await backend.auth.getCurrentUser())!.id
    const account = await backend.db.createCompanyAccount(u, { name: "Main Bank", openingBalance: 5000, openingDate: new Date(2026, 0, 1) })
    await backend.db.createCompanyMovement(u, {
      kind: "compensation", direction: "out", amount: 2200, date: new Date(), accountId: account.id, description,
    })
  }, name)

  await navigateTo(page, "Cash Book", "/cash-book")
  await page.getByRole("tab", { name: "Movements" }).click()
  await page.getByRole("tabpanel", { name: "Movements" }).getByRole("button", { name, exact: true }).click()
  const dialog = page.getByRole("dialog", { name: "Edit Movement" })
  await expect(dialog.getByLabel("Amount", { exact: true })).toHaveValue("2200")

  await page.evaluate(async (description) => {
    const backend = (window as MockWindow).__mockBackend!
    const u = (await backend.auth.getCurrentUser())!.id
    const movement = (await backend.db.getCompanyMovements(u)).find((m) => m.description === description)!
    await backend.db.updateCompanyMovement(u, movement.id, { amount: 2300 })
  }, name)

  await dialog.getByLabel("Notes (optional)").fill("November")
  await dialog.getByRole("button", { name: "Save", exact: true }).click()
  await expect(dialog).toBeHidden()
  await expect
    .poll(() =>
      page.evaluate(async (description) => {
        const backend = (window as MockWindow).__mockBackend!
        const u = (await backend.auth.getCurrentUser())!.id
        const movement = (await backend.db.getCompanyMovements(u)).find((m) => m.description === description)!
        return [movement.amount, movement.notes]
      }, name),
    )
    .toEqual([2300, "November"])
})

test("Mark Paid on an invoice paid meanwhile writes nothing and says when and where it was paid", async ({ page }) => {
  const number = uniqueName("41")
  await page.evaluate(async (n) => {
    const backend = (window as MockWindow).__mockBackend!
    const u = (await backend.auth.getCurrentUser())!.id
    const { id: clientId } = await backend.db.createClient(u, { name: `Client ${n}` })
    await backend.db.createCompanyAccount(u, { name: "Main Bank", openingBalance: 0, openingDate: new Date(2026, 0, 1) })
    const now = new Date()
    const yearMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`
    await backend.db.createInvoice(u, { clientId, number: n, yearMonth, amount: 1000, vat: 0 })
  }, number)

  await navigateTo(page, "Invoices", "/invoices")
  await page.getByRole("row").filter({ has: page.getByRole("button", { name: number, exact: true }) }).getByRole("button", { name: "Mark Paid" }).click()
  const popup = page.getByRole("dialog", { name: `Mark ${number} Paid` })
  await expect(popup.getByRole("button", { name: "Mark Paid" })).toBeVisible()

  const paid = await page.evaluate(async (n) => {
    const backend = (window as MockWindow).__mockBackend!
    const u = (await backend.auth.getCurrentUser())!.id
    const invoice = (await backend.db.getInvoices(u)).find((i) => i.number === n)!
    const second = await backend.db.createCompanyAccount(u, { name: "Second Bank", openingBalance: 0, openingDate: new Date(2026, 0, 1) })
    const day = new Date(new Date().getFullYear(), 0, 2)
    await backend.db.updateInvoice(u, invoice.id, { paidDate: day, paidAccountId: second.id })
    return { day: day.getTime(), account: second.id }
  }, number)

  await popup.getByRole("button", { name: "Mark Paid" }).click()
  await expect(page.getByText(new RegExp(`Invoice ${number} was already paid on 2 Jan into Second Bank\\. Nothing was changed\\.`)).first()).toBeVisible()
  await expect(popup).toBeHidden()
  // The list shows the current state.
  await expect(page.getByRole("row").filter({ has: page.getByRole("button", { name: number, exact: true }) })).toContainText("Paid 2 Jan")
  const after = await page.evaluate(async (n) => {
    const backend = (window as MockWindow).__mockBackend!
    const u = (await backend.auth.getCurrentUser())!.id
    const invoice = (await backend.db.getInvoices(u)).find((i) => i.number === n)!
    return { day: invoice.paidDate!.getTime(), account: invoice.paidAccountId }
  }, number)
  expect(after).toEqual(paid)
})

test("a price chat added behind the open form is kept beside the one added on the page", async ({ page }) => {
  const name = uniqueName("Hosting")
  await page.evaluate(async (description) => {
    const backend = (window as MockWindow).__mockBackend!
    const u = (await backend.auth.getCurrentUser())!.id
    await backend.db.createCompanyExpense(u, {
      description, category: "software", amount: 100, date: new Date(2026, 0, 1), isRecurring: true, recurrenceMonths: 1,
    })
  }, name)

  await navigateTo(page, "Costs", "/costs")
  await page.getByRole("button", { name: new RegExp(`^More for ${name}`) }).click()
  await page.getByRole("menuitem", { name: "Edit Recurring Cost" }).click()
  const dialog = page.getByRole("dialog", { name: "Edit Recurring Cost" })
  await expect(dialog).toBeVisible()

  await page.evaluate(async (description) => {
    const backend = (window as MockWindow).__mockBackend!
    const u = (await backend.auth.getCurrentUser())!.id
    const cost = (await backend.db.getCompanyExpenses(u)).find((e) => e.description === description)!
    await backend.db.updateCompanyExpense(u, cost.id, { priceChanges: [{ from: "2030-04", amount: 150 }] })
  }, name)

  await dialog.getByRole("button", { name: "Add Change" }).click()
  await dialog.getByLabel("Change From").fill("2030-01")
  await dialog.getByLabel("New Amount Each Time").fill("120")
  await dialog.getByRole("button", { name: "Save Change", exact: true }).click()
  await dialog.getByRole("button", { name: "Save Changes" }).click()
  await expect(dialog).toBeHidden()
  await expect
    .poll(() =>
      page.evaluate(async (description) => {
        const backend = (window as MockWindow).__mockBackend!
        const u = (await backend.auth.getCurrentUser())!.id
        const cost = (await backend.db.getCompanyExpenses(u)).find((e) => e.description === description)!
        return (cost.priceChanges ?? []).map((c) => [c.from, c.amount])
      }, name),
    )
    .toEqual([["2030-01", 120], ["2030-04", 150]])
})
