import { readFile } from "node:fs/promises"

import { test, expect } from "./fixtures"
import { signIn, navigateTo, uniqueName } from "./helpers/test-utils"

import type { BackendAdapter } from "@/lib/backend"
/** A FatturaPA XML fills in Record Invoice and New Cost, and Import Invoices adds many costs: on the mock backend, with synthetic files. */

type MockWindow = Window & { __mockBackend?: BackendAdapter }

const FIXTURES = "src/lib/__tests__/fixtures/fattura-pa"

/** The standard fixture, with its document number swapped, so every run's row is its own. */
async function invoiceXml(name: string, number: string, swap: Record<string, string> = {}) {
  const text = Object.entries({ "<Numero>112/2026": `<Numero>${number}`, ...swap }).reduce(
    (x, [from, to]) => x.replaceAll(from, to),
    await readFile(`${FIXTURES}/standard.xml`, "utf8"),
  )
  return { name, mimeType: "application/xml", buffer: Buffer.from(text) }
}

test.describe("a FatturaPA XML on the forms", () => {
  test.beforeEach(async ({ page }) => {
    await signIn(page)
  })

  test("Record Invoice fills from a dropped XML, writes nothing until saved, and keeps the file", async ({ page }) => {
    // The file's customer is a client, found by its VAT number.
    const client = uniqueName("Cliente")
    await page.evaluate(async (name) => {
      const backend = (window as MockWindow).__mockBackend!
      const user = await backend.auth.getCurrentUser()
      await backend.db.createClient(user!.id, { name, vatNumber: "IT09999999991" })
    }, client)
    const number = `E2E-${Date.now()}`
    await navigateTo(page, "Invoices", "/invoices")
    await page.getByRole("button", { name: "Create Invoice", exact: true }).click()
    const sheet = page.getByRole("dialog", { name: "Record Invoice" })
    await sheet.getByLabel("Choose invoice XML").setInputFiles(await invoiceXml("fill.xml", number))

    await expect(sheet.getByText("Filled in from fill.xml")).toBeVisible()
    await expect(sheet.getByLabel("Invoice number")).toHaveValue(number)
    await expect(sheet.getByLabel("Net amount")).toHaveValue("1130.00")
    await expect(sheet.getByLabel("VAT")).toHaveValue("224.60")
    expect(await page.evaluate(async () => {
      const backend = (window as MockWindow).__mockBackend!
      return (await backend.db.getInvoices((await backend.auth.getCurrentUser())!.id)).length
    })).toBe(0)

    await sheet.getByRole("button", { name: "Record Invoice" }).click()
    await expect(sheet).toBeHidden()
    const files = await page.evaluate(async (n) => {
      const backend = (window as MockWindow).__mockBackend!
      const invoice = (await backend.db.getInvoices((await backend.auth.getCurrentUser())!.id)).find((i) => i.number === n)
      return { amount: invoice?.amount, vat: invoice?.vat, files: invoice?.files.map((f) => f.name) }
    }, number)
    expect(files).toEqual({ amount: 1130, vat: 224.6, files: ["fill.xml"] })
    await expect(page.locator("#invoices").getByRole("button", { name: number, exact: true }).first()).toBeVisible()
  })

  test("Import Invoices adds two received invoices from two files, each with its file", async ({ page }) => {
    await navigateTo(page, "Costs", "/costs")
    const first = await invoiceXml("one.xml", `E2E-A-${Date.now()}`)
    const second = await invoiceXml("two.xml", `E2E-B-${Date.now()}`, { "Studio Esempio S.r.l.": "Fornitore Due S.r.l." })
    await page.getByLabel("Choose invoices to import").setInputFiles([first, second])

    const list = page.getByRole("dialog", { name: "Import Invoices" })
    await expect(list.getByText("2 to add")).toBeVisible()
    await list.getByRole("button", { name: "Add 2 Costs" }).click()
    await expect(list).toBeHidden()
    await expect(page.getByText("2 costs added.", { exact: true })).toBeVisible()
    const costs = await page.evaluate(async () => {
      const backend = (window as MockWindow).__mockBackend!
      return (await backend.db.getCompanyExpenses((await backend.auth.getCurrentUser())!.id)).map((e) => [e.description, e.files.map((f) => f.name)])
    })
    expect(costs).toEqual(expect.arrayContaining([["Studio Esempio S.r.l.", ["one.xml"]], ["Fornitore Due S.r.l.", ["two.xml"]]]))
  })
})

// A phone keeps the list on its own cards, and nothing spills sideways.
test("Import Invoices fits a phone", async ({ page, isMobile }) => {
  test.skip(!isMobile, "phone layout")
  await signIn(page)
  await navigateTo(page, "Costs", "/costs")
  await page.getByLabel("Choose invoices to import").setInputFiles([await invoiceXml("one.xml", `E2E-M-${Date.now()}`)])
  const list = page.getByRole("dialog", { name: "Import Invoices" })
  await expect(list.getByRole("button", { name: "Add 1 Cost" })).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width)
})

