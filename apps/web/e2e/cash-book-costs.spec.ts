import { readFile } from "node:fs/promises"

import { format } from "date-fns"
import { strFromU8, unzipSync } from "fflate"

import { test, expect } from "./fixtures"
import { seedCashBook } from "./helpers/cash-book-seed"
import { signIn, navigateTo } from "./helpers/test-utils"

import type { BackendAdapter } from "@/lib/backend"
import type { Locator, Page } from "@playwright/test"

/**
 * Costs and shareholder loans in the Cash Book, on the mock backend with the
 * synthetic book of helpers/cash-book-seed: Main Bank ends at €8,109.36 and
 * Second Bank at €2,400.00; the SRL owes the owner €3,000 (a €3,000 loan, a
 * €480 fridge on the card, €480 paid back); €2,500 is owed on invoice INV 40.
 */

async function pick(page: Page, scope: Locator, label: string, option: string) {
  await scope.getByRole("combobox", { name: label }).click()
  await page.getByRole("option", { name: option, exact: true }).click()
}

const card = (page: Page, name: string) => page.getByRole("region", { name: "Accounts" }).getByRole("article", { name, exact: true })
const owedHeld = (page: Page, label: string) => page.getByRole("region", { name: "Summary" }).getByRole("article", { name: label, exact: true })

const now = new Date()
const lastMonth = new Date(now.getFullYear(), now.getMonth() - 1, 1)

test.describe("Cash Book costs and loans", () => {
  test.beforeEach(async ({ page }) => {
    await signIn(page)
  })

  test("Escape keeps a typed cost, Cancel closes it and focus goes back", async ({ page }) => {
    await navigateTo(page, "Costs", "/costs")
    const add = page.getByRole("button", { name: "Add Cost" })
    await add.click()
    const dialog = page.getByRole("dialog", { name: "New Cost" })
    await dialog.getByLabel("Amount").first().fill("42")
    await page.keyboard.press("Escape")
    await expect(dialog.getByLabel("Amount").first()).toHaveValue("42")
    await dialog.getByRole("button", { name: "Cancel" }).click()
    await expect(dialog).toBeHidden()
    await expect(add).toBeFocused()
  })

  test("a cost paid from an account is in the sheet, the balance and on Costs", async ({ page }) => {
    await seedCashBook(page)
    await navigateTo(page, "Cash Book", "/cash-book")
    await expect(card(page, "Main Bank").getByText("€8,109.36")).toBeVisible()

    await page.getByRole("button", { name: "Add Movement" }).click()
    const dialog = page.getByRole("dialog", { name: "Add Movement" })
    await expect(dialog.getByRole("combobox", { name: "Type" })).toHaveText("Cost")
    await dialog.getByLabel("Amount").fill("122")
    await dialog.getByLabel("Of Which VAT").fill("22")
    await pick(page, dialog, "From Account", "Main Bank")
    await pick(page, dialog, "Category", "Software & Tools")
    await dialog.getByLabel("Description (optional)").fill("Domain renewal")
    await dialog.getByLabel("Cost Centre (optional)").fill("Consulting")
    await expect(dialog.getByText("On Costs and in the Plan: €100.00 + VAT €22.00.")).toBeVisible()
    await dialog.getByRole("button", { name: "Save", exact: true }).click()
    await expect(dialog).toBeHidden()

    // The bank lost what was paid, VAT included.
    await expect(card(page, "Main Bank").getByText("€7,987.36")).toBeVisible()
    const sheet = page.getByRole("tabpanel", { name: "Movements" })
    await expect(sheet.getByRole("button", { name: "Domain renewal" })).toBeVisible()
    const line = sheet.getByRole("row").filter({ has: page.getByRole("button", { name: "Domain renewal" }) })
    await expect(line.getByText("Cost: Software & Tools", { exact: true })).toBeVisible()
    await expect(line.getByRole("cell").nth(1)).toHaveText("Consulting")
    await expect(line.getByRole("cell").nth(4)).toHaveText("−€122.00")

    await navigateTo(page, "Costs", "/costs")
    const row = page.getByRole("row").filter({ hasText: "Domain renewal" })
    await expect(row).toContainText("€100.00")
    await expect(row).toContainText("+ VAT €22.00")
    await expect(row).toContainText("Main Bank")
  })

  test("a cost on the owner's card raises SRL Owes You, and a repayment lowers it", async ({ page }) => {
    await seedCashBook(page)
    await navigateTo(page, "Costs", "/costs")
    // The StatCard in the Summary strip: its label's parent holds the figure.
    const owes = page.getByRole("region", { name: "Summary" }).getByText("SRL Owes You", { exact: true }).locator("..")
    await expect(owes).toContainText("€3,000.00")

    await page.getByRole("button", { name: "Add Cost" }).click()
    const dialog = page.getByRole("dialog", { name: "New Cost" })
    await dialog.getByLabel("Description").fill("Desk chair")
    await pick(page, dialog, "Paid From", "Owner's Personal Card")
    await dialog.getByLabel("Amount Before VAT").fill("200")
    await dialog.getByRole("button", { name: "Add Cost" }).click()
    await expect(dialog).toBeHidden()
    await expect(owes).toContainText("€3,200.00")

    // The same figure on the Cash Book, and no account moved.
    await navigateTo(page, "Cash Book", "/cash-book")
    await expect(owedHeld(page, "SRL owes you")).toContainText("€3,200.00")
    await expect(card(page, "Main Bank").getByText("€8,109.36")).toBeVisible()

    await page.getByRole("button", { name: "Add Movement" }).click()
    const move = page.getByRole("dialog", { name: "Add Movement" })
    await pick(page, move, "Type", "Shareholder Loan Repayment")
    await move.getByLabel("Amount").fill("200")
    await pick(page, move, "From Account", "Main Bank")
    await expect(move.getByText("The SRL owes you €3,200.00 now, €3,000.00 after this.")).toBeVisible()
    await move.getByRole("button", { name: "Save", exact: true }).click()
    await expect(move).toBeHidden()
    await expect(owedHeld(page, "SRL owes you")).toContainText("€3,000.00")
    await expect(card(page, "Main Bank").getByText("€7,909.36")).toBeVisible()
  })

  test("a supplier invoice paid in two parts ends with nothing owed", async ({ page }) => {
    await seedCashBook(page)
    await navigateTo(page, "Costs", "/costs")
    await page.getByRole("button", { name: "Add Cost" }).click()
    const dialog = page.getByRole("dialog", { name: "New Cost" })
    await dialog.getByLabel("Description").fill("Plumbing works")
    await pick(page, dialog, "Paid From", "Not Paid Yet")
    await dialog.getByLabel("Amount Before VAT").fill("1000")
    await dialog.getByRole("textbox", { name: "Document", exact: true }).fill("PL 7")
    await dialog.getByLabel("Cost Centre (optional)").fill("Flat Rental")
    await expect(dialog.getByText(/^A supplier invoice to pay later: it shows in You Owe Suppliers/)).toBeVisible()
    await dialog.getByRole("button", { name: "Add Cost" }).click()
    await expect(dialog).toBeHidden()

    await navigateTo(page, "Cash Book", "/cash-book")
    await page.getByRole("tab", { name: "Owed & Held" }).click()
    const suppliers = page.getByRole("region", { name: "You Owe Suppliers" })
    await expect(suppliers).toContainText("€3,500.00")

    for (const [part, left] of [["600", "€400.00 owed"], ["400", null]] as const) {
      await suppliers.getByRole("button", { name: "Pay PL 7" }).click()
      const pay = page.getByRole("dialog", { name: "Add Movement" })
      await expect(pay.getByRole("combobox", { name: "Type" })).toHaveText("Supplier Invoice Payment")
      await pay.getByLabel("Amount").fill(part)
      await pick(page, pay, "From Account", "Main Bank")
      await pay.getByRole("button", { name: "Save", exact: true }).click()
      await expect(pay).toBeHidden()
      if (left) await expect(suppliers.getByText(left)).toBeVisible()
    }
    await expect(suppliers.getByRole("button", { name: "Pay PL 7" })).toHaveCount(0)
    await expect(suppliers).toContainText("€2,500.00")
    // €1,000 left the bank in two parts.
    await expect(card(page, "Main Bank").getByText("€7,109.36")).toBeVisible()

    await navigateTo(page, "Costs", "/costs")
    const row = page.getByRole("row").filter({ hasText: "Plumbing works" })
    await expect(row).toContainText("Paid by Supplier Invoice Payments")
    // Its payments are in the Cash Book: it stays a supplier invoice, never paid twice.
    await row.getByRole("button", { name: "Edit Plumbing works" }).click()
    const edit = page.getByRole("dialog", { name: "Edit Cost" })
    await expect(edit.getByRole("combobox", { name: "Paid From" })).toBeDisabled()
    await expect(edit.getByText(/^Paid in the Cash Book by Supplier Invoice Payments/)).toBeVisible()
  })

  test("a recurring cost's payment stands for it in Projections, never on top of it", async ({ page }) => {
    await navigateTo(page, "Costs", "/costs")
    await page.getByRole("button", { name: "Add Recurring Cost" }).click()
    const dialog = page.getByRole("dialog", { name: "New Recurring Cost" })
    await dialog.getByLabel("Description").fill("Accountant")
    await dialog.getByLabel("Amount Each Time").fill("300")
    await dialog.getByRole("button", { name: "Add Recurring Cost" }).click()
    await expect(dialog).toBeHidden()

    const net = async () => {
      await navigateTo(page, "Projections", "/projections")
      await page.getByRole("button", { name: /^Month by Month/ }).click()
      // Net is the fourth column after the month's header (Billed, Collaborators, Other costs, Net); a company account would add the balance after it.
      return page.getByRole("row").filter({ hasText: format(now, "MMM yyyy") }).first().getByRole("cell").nth(3)
    }
    await expect(await net()).toHaveText("-€300")

    await navigateTo(page, "Costs", "/costs")
    await page.getByRole("button", { name: "Record Payment of Accountant" }).click()
    const pay = page.getByRole("dialog", { name: "Record Payment" })
    await expect(pay.getByRole("combobox", { name: "Pays Recurring Cost" })).toContainText("Accountant")
    await pay.getByRole("button", { name: "Record Payment" }).click()
    await expect(pay).toBeHidden()
    await expect(page.getByRole("row").filter({ hasText: "Pays: Accountant" })).toBeVisible()
    // The month counts the payment instead of the estimate.
    await expect(await net()).toHaveText("-€300")

    // A cost that pays no estimate adds to it.
    await navigateTo(page, "Costs", "/costs")
    await page.getByRole("button", { name: "Add Cost" }).click()
    const other = page.getByRole("dialog", { name: "New Cost" })
    await other.getByLabel("Description").fill("Office cleaning")
    await other.getByLabel("Amount Before VAT").fill("300")
    await expect(other.getByText('Does it pay "Accountant"? Pick it, or the Plan counts both.')).toBeVisible()
    await other.getByRole("button", { name: "Add Cost" }).click()
    await expect(other).toBeHidden()
    await expect(await net()).toHaveText("-€600")
  })

  test("Cost Centres says each one's gain or loss, deposits and loans apart", async ({ page }) => {
    await seedCashBook(page)
    await navigateTo(page, "Cash Book", "/cash-book")
    await page.getByRole("button", { name: "Previous month" }).click()
    await page.getByRole("tab", { name: "Cost Centres" }).click()
    const panel = page.getByRole("tabpanel", { name: "Cost Centres" })
    const centre = (name: string) => panel.getByRole("listitem").filter({ has: page.getByRole("heading", { name, exact: true }) })
    // Invoice 1 net of VAT, less the Google payment.
    await expect(centre("Consulting")).toContainText("Gain €3,988.00")
    // Rent and contribution 750, less rent 1,200, the renovation invoice 4,000 and the card's fridge 480.
    await expect(centre("Flat Rental")).toContainText("Loss €4,930.00")
    await expect(centre("Flat Rental")).toContainText("tenants' deposits €700.00")
    await expect(centre("All Cost Centres")).toContainText("Loss €942.00")
    await expect(panel.getByText(/€3,000\.00 lent to the SRL/)).toBeVisible()

    // Through Main Bank the renovation invoice is in no account: left out, and the help says so.
    await pick(page, page.getByRole("main"), "Account", "Main Bank")
    await expect(centre("Flat Rental")).toHaveCount(0)
    await expect(panel.getByText(/Supplier invoices and costs paid with your own card went through no account/)).toBeVisible()
  })

  test("Export picks a month and an account and saves the prima nota workbook", async ({ page }) => {
    await seedCashBook(page)
    await navigateTo(page, "Cash Book", "/cash-book")
    await page.getByRole("button", { name: "More" }).click()
    await page.getByRole("menuitem", { name: "Export", exact: true }).click()
    const dialog = page.getByRole("dialog", { name: "Export" })
    await pick(page, dialog, "Period", "A Month")
    await pick(page, dialog, "Month", format(lastMonth, "MMMM yyyy"))
    await pick(page, dialog, "Account", "Second Bank")
    await expect(dialog.getByRole("status")).toContainText(`File: Prime Note ${format(lastMonth, "yyyy-MM")}.xlsx`)
    const download = page.waitForEvent("download")
    await dialog.getByRole("button", { name: "Download Excel" }).click()
    const file = await download
    expect(file.suggestedFilename()).toBe(`Prime Note ${format(lastMonth, "yyyy-MM")}.xlsx`)
    const zip = unzipSync(new Uint8Array(await readFile((await file.path())!)))
    const strings = strFromU8(zip["xl/sharedStrings.xml"])
    // One account: only its columns, and the cost centre as a column of X.
    expect(strings).toContain("Entrata Second Bank")
    expect(strings).not.toContain("Entrata Main Bank")
    expect(strings).toContain("Spesa per Flat Rental")
    expect(strings).toContain("Flat rent")
  })

  test("Export Package for a quarter saves a zip with the prima nota workbook and the files", async ({ page }) => {
    await seedCashBook(page)
    // The laptop (FT 12, paid from Main Bank on the 1st of this month) gets its supplier invoice.
    await page.evaluate(async () => {
      const backend = (window as Window & { __mockBackend?: BackendAdapter }).__mockBackend!
      const u = (await backend.auth.getCurrentUser())!.id
      const laptop = (await backend.db.getCompanyExpenses(u)).find((e) => e.description === "Laptop")!
      const file = await backend.files.upload(u, new Blob(["<FatturaElettronica/>"]), "FT12.xml")
      await backend.db.updateCompanyExpense(u, laptop.id, { files: [file] })
    })
    await navigateTo(page, "Cash Book", "/cash-book")
    await page.getByRole("button", { name: "More" }).click()
    await page.getByRole("menuitem", { name: "Export", exact: true }).click()
    const dialog = page.getByRole("dialog", { name: "Export" })
    await expect(dialog.getByRole("radiogroup", { name: "What to export" }).getByRole("radio", { name: "Prima Nota (Excel)" })).toBeChecked()
    await dialog.getByRole("radio", { name: "Accountant's Package" }).click()
    await expect(dialog.getByLabel("Cost Centre")).toHaveCount(0)
    await pick(page, dialog, "Period", "A Quarter")
    const now = new Date()
    const period = `${now.getFullYear()}-Q${Math.ceil((now.getMonth() + 1) / 3)}`
    await expect(dialog.getByRole("status")).toContainText(`File: ${period}-accountant-package.zip`)
    const download = page.waitForEvent("download")
    await dialog.getByRole("button", { name: "Download Package" }).click()
    const saved = await download
    expect(saved.suggestedFilename()).toBe(`${period}-accountant-package.zip`)
    const zip = unzipSync(new Uint8Array(await readFile((await saved.path())!)))
    const first = `${format(now, "yyyy-MM")}-01`
    expect(Object.keys(zip).sort()).toEqual([`Prime Note ${now.getFullYear()}.xlsx`, `costs/${first} Laptop (FT 12).xml`])
    expect(strFromU8(zip[`costs/${first} Laptop (FT 12).xml`])).toBe("<FatturaElettronica/>")
    const book = unzipSync(zip[`Prime Note ${now.getFullYear()}.xlsx`])
    // The Documento cell opens the file that sits in the zip.
    const sheets = Object.keys(book).filter((k) => k.startsWith("xl/worksheets/"))
    expect(sheets.map((k) => strFromU8(book[k])).join("")).toContain(`HYPERLINK("costs/${first} Laptop (FT 12).xml","FT12.xml")`)
  })
})
