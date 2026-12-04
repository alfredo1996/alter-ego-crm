import { endOfMonth, format, startOfMonth, subMonths } from "date-fns"

import { test, expect } from "./fixtures"
import { seedMonthEndExample } from "./helpers/month-end-seed"
import { signIn, navigateTo } from "./helpers/test-utils"

import type { BackendAdapter } from "@/lib/backend"
import type { Locator, Page } from "@playwright/test"

/**
 * Check Balance with a bank statement (CAMT.053), synthetic: Main Bank, made-up lines. The Cash Book
 * test seeds its own account; the Month End one uses the plan's example D.
 */

const last = subMonths(startOfMonth(new Date()), 1)
const ymd = (d: number) => format(new Date(last.getFullYear(), last.getMonth(), d), "yyyy-MM-dd")
const dmy = (d: number) => format(new Date(last.getFullYear(), last.getMonth(), d), "dd/MM/yyyy")

const bal = (cd: string, amt: number, dt: string) =>
  `<Bal><Tp><CdOrPrtry><Cd>${cd}</Cd></CdOrPrtry></Tp><Amt Ccy="EUR">${amt.toFixed(2)}</Amt><CdtDbtInd>${amt < 0 ? "DBIT" : "CRDT"}</CdtDbtInd><Dt><Dt>${dt}</Dt></Dt></Bal>`
const ntry = (amt: number, dt: string, info: string) =>
  `<Ntry><Amt Ccy="EUR">${Math.abs(amt).toFixed(2)}</Amt><CdtDbtInd>${amt < 0 ? "DBIT" : "CRDT"}</CdtDbtInd><BookgDt><Dt>${dt}</Dt></BookgDt><NtryDtls><TxDtls><RmtInf><Ustrd>${info}</Ustrd></RmtInf></TxDtls></NtryDtls></Ntry>`
/** Last month's statement: opening and closing balances, then the lines as [day of month, amount, description]. */
const statement = (opening: number, closing: number, lines: [number, number, string][]) => ({
  name: "statement.xml",
  mimeType: "application/xml",
  buffer: Buffer.from(
    `<?xml version="1.0"?><Document xmlns="urn:iso:std:iso:20022:tech:xsd:camt.053.001.02"><BkToCstmrStmt><Stmt>${bal("OPBD", opening, ymd(1))}${bal("CLBD", closing, format(endOfMonth(last), "yyyy-MM-dd"))}${lines.map(([d, a, i]) => ntry(a, ymd(d), i)).join("")}</Stmt></BkToCstmrStmt></Document>`,
  ),
})

/** A file dropped on `target`, as a browser sends it. */
async function drop(page: Page, target: Locator, file: { name: string; buffer: Buffer }) {
  const dataTransfer = await page.evaluateHandle(({ name, xml }) => {
    const dt = new DataTransfer()
    dt.items.add(new File([xml], name, { type: "application/xml" }))
    return dt
  }, { name: file.name, xml: file.buffer.toString() })
  await target.dispatchEvent("drop", { dataTransfer })
}

test.describe("Check Balance with a bank statement", () => {
  test("Cash Book: fills in the balance, lists two days, adds a line and keeps the statement", async ({ page }) => {
    await signIn(page)
    await page.evaluate(async (dates) => {
      const backend = (window as Window & { __mockBackend?: BackendAdapter }).__mockBackend
      if (!backend) throw new Error("window.__mockBackend is missing: the server must run the mock backend")
      const user = await backend.auth.getCurrentUser()
      if (!user) throw new Error("not signed in")
      const main = await backend.db.createCompanyAccount(user.id, {
        name: "Main Bank", openingBalance: 1000, openingDate: new Date(dates.opened + "T00:00:00"),
      })
      await backend.db.createCompanyMovement(user.id, {
        kind: "income", direction: "in", amount: 300, date: new Date(dates.paid + "T00:00:00"), accountId: main.id, description: "Rent in",
      })
    }, { opened: format(subMonths(last, 1), "yyyy-MM-dd"), paid: ymd(3) })
    await navigateTo(page, "Cash Book", "/cash-book")

    await page.getByRole("button", { name: "Check Balance" }).first().click()
    const check = page.getByRole("dialog", { name: "Check Balance" })
    await drop(page, check.getByRole("region", { name: "Main Bank" }), statement(1000, 1277.7, [[3, 300, "Rent in"], [10, -47.3, "Card payment"], [20, 25, "Refund"]]))
    await expect(check.getByLabel("Bank Balance")).toHaveValue("1277.7")
    await expect(check.getByLabel("On", { exact: true })).toHaveValue(format(endOfMonth(last), "yyyy-MM-dd"))
    await expect(check.getByText("2 days differ")).toBeVisible()

    await check.getByRole("list", { name: `Bank lines, ${dmy(10)}` }).getByRole("button", { name: "Add to Cash Book" }).click()
    const add = page.getByRole("dialog", { name: /Add Movement/ })
    await expect(add.getByLabel("Amount")).toHaveValue("47.3")
    await expect(add.getByLabel("Date")).toHaveValue(ymd(10))
    await expect(add.getByLabel("Description")).toHaveValue("Card payment")
    await add.getByRole("button", { name: "Save", exact: true }).click()
    await expect(add).toBeHidden()
    await expect(check).toBeFocused()

    await expect(check.getByText("1 day differs")).toBeVisible()
    await expect(check.getByRole("list", { name: "Added" })).toContainText("Card payment")

    // An incoming line opens as Rent & Other Income.
    await check.getByRole("list", { name: `Bank lines, ${dmy(20)}` }).getByRole("button", { name: "Add to Cash Book" }).click()
    await expect(add.getByRole("combobox", { name: "Type" })).toHaveText("Rent & Other Income")
    await add.getByRole("button", { name: "Cancel" }).click()
    await expect(add).toBeHidden()
    await expect(check).toBeFocused()
    await expect(check.getByText("1 day differs")).toBeVisible()
  })

  test("Month End: the same from the Bank step", async ({ page }) => {
    await signIn(page)
    await seedMonthEndExample(page, "D")
    await navigateTo(page, "Month End", "/month-end")
    await page.getByRole("region", { name: "Bank" }).getByRole("button", { name: "Check Balance" }).click()
    const check = page.getByRole("dialog", { name: "Check Balance" })
    await check.getByLabel("Bank Statement").setInputFiles(statement(1000, 3148.7, [[10, -47.3, "Card payment"], [15, 2196, "Invoice 13"]]))
    await expect(check.getByLabel("Bank Balance")).toHaveValue("3148.7")
    await expect(check.getByText("1 day differs", { exact: true })).toBeVisible()

    await check.getByRole("list", { name: `Bank lines, ${dmy(10)}` }).getByRole("button", { name: "Add to Cash Book" }).click()
    const add = page.getByRole("dialog", { name: /Add Movement/ })
    await expect(add.getByLabel("Amount")).toHaveValue("47.3")
    await add.getByRole("button", { name: "Save", exact: true }).click()
    await expect(add).toBeHidden()
    await expect(check).toBeFocused()
    await expect(check.getByRole("list", { name: "Added" })).toContainText("Card payment")
  })
})
