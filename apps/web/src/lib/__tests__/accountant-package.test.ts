import { strFromU8, unzipSync } from "fflate"
import { describe, expect, it } from "vitest"

import { buildPackage, buildPrimaNota, packageFileName, packagePeriod, packageSummary, packageWorkbookRange, quarterBounds } from "../accountant-package"
import { bookRows } from "../cash-book"
import { readXlsx } from "../xlsx"

import type { CompanyAccount, CompanyExpense, CompanyMovement, Invoice } from "@/types"

const at = new Date(2026, 0, 1)
const d = (s: string) => new Date(`${s}T12:00:00`)
const account = (id: string, name: string): CompanyAccount => ({
  id, name, userId: "u", openingBalance: 1000, openingDate: d("2026-01-01"), statementBalance: null, statementDate: null, importRef: null, createdAt: at, updatedAt: at,
})
const ACCOUNTS = [account("main", "Main Bank"), account("second", "Second Bank")]
const file = (name: string) => ({ path: `f/${name}`, name, kind: "xml" as const, size: 3, uploadedAt: at })
const expense = (o: Partial<CompanyExpense> & Pick<CompanyExpense, "id" | "amount">): CompanyExpense => ({
  userId: "u", description: "Hosting", category: "bank_fees", date: d("2026-08-03"), isRecurring: false, recurrenceMonths: null, notes: null,
  accountId: "main", paidByOwner: false, vat: null, documentRef: null, project: null, recurringExpenseId: null, dateEstimated: false,
  importRef: null, collaboratorId: null, engagementId: null, forMonth: null, files: [], createdAt: at, updatedAt: at, ...o,
})
const movement = (o: Partial<CompanyMovement> & Pick<CompanyMovement, "id" | "kind" | "direction" | "amount">): CompanyMovement => ({
  userId: "u", date: d("2026-08-10"), accountId: "main", toAccountId: null, expenseId: null, description: "Row", documentRef: null,
  project: null, counterparty: null, notes: null, dateEstimated: false, importRef: null, createdAt: at, updatedAt: at, ...o,
})
const invoice = (o: Partial<Invoice> & Pick<Invoice, "id" | "number">): Invoice => ({
  userId: "u", clientId: "c1", engagementId: null, fromMonth: null, yearMonth: "2026-08", amount: 100, vat: 0, dueDate: null,
  paidDate: null, paidAccountId: null, files: [], createdAt: at, updatedAt: at, ...o,
})

const base = {
  expenses: [
    expense({ id: "e1", amount: 100, vat: 22, documentRef: "INV-1", description: "Hosting", files: [file("e1.xml")] }),
    expense({ id: "e2", amount: 5, description: "Bank fee", date: d("2026-09-30") }),
    expense({ id: "bill", amount: 1000, accountId: null, documentRef: "41/26", description: "Chairs", date: d("2026-07-15"), files: [file("bill.xml")] }),
    expense({ id: "old", amount: 9, description: "June cost", date: d("2026-06-30") }),
  ],
  movements: [
    movement({ id: "t", kind: "transfer", direction: "out", amount: 300, toAccountId: "second", description: "Top up" }),
    movement({ id: "tax", kind: "tax", direction: "out", amount: 50, description: "F24", counterparty: "Agenzia" }),
    movement({ id: "sp", kind: "supplier_payment", direction: "out", amount: 400, expenseId: "bill", counterparty: "Rossi", description: "Chairs, first part", date: d("2026-07-20") }),
    movement({ id: "in", kind: "income", direction: "in", amount: 70, description: "Refund in" }),
  ],
  invoices: [invoice({ id: "i1", number: "7" }), invoice({ id: "i2", number: "8", yearMonth: "2026-07", files: [file("i2.xml")] })],
  loans: [],
  clients: [],
  engagements: [],
}
const data = { accounts: ACCOUNTS, ...base, ...bookRows({ accounts: ACCOUNTS, ...base }) }
const q3 = { ...quarterBounds("2026", 3), accountId: null }

describe("period names", () => {
  it.each([
    [{ from: "2026-10-01", to: "2026-10-31" }, "2026-10"],
    [{ from: "2026-07-01", to: "2026-09-30" }, "2026-Q3"],
    [{ from: "2026-01-01", to: "2026-12-31" }, "2026"],
    [{ from: "2026-01-01", to: "2026-03-31" }, "2026-Q1"],
  ])("%j is %s", (p, name) => {
    expect(packagePeriod(p)).toBe(name)
    expect(packageFileName(p)).toBe(`${name}-accountant-package.zip`)
  })
  it("gives each quarter its bounds", () => {
    expect([1, 2, 3, 4].map((q) => quarterBounds("2026", q))).toEqual([
      { from: "2026-01-01", to: "2026-03-31" }, { from: "2026-04-01", to: "2026-06-30" },
      { from: "2026-07-01", to: "2026-09-30" }, { from: "2026-10-01", to: "2026-12-31" },
    ])
  })
})

describe("buildPackage", () => {
  const load = async (f: { name: string }) => new TextEncoder().encode(f.name)
  it("zips the workbook and the files of a quarter spanning months, even when names clash, and no CSV", async () => {
    const clash = {
      ...data,
      expenses: [...data.expenses, expense({ id: "e3", amount: 1, description: "Hosting", documentRef: "INV-1", files: [file("e3.xml")] })],
    }
    const out = await buildPackage(clash, q3, () => "Acme", load, "2026-12-04")
    const zip = unzipSync(out.bytes)
    expect(Object.keys(zip).sort()).toEqual([
      "Prime Note 2026.xlsx",
      "costs/2026-07-15 Chairs (41-26).xml",
      "costs/2026-08-03 Hosting (INV-1) (2).xml",
      "costs/2026-08-03 Hosting (INV-1).xml",
      "invoices/2026-07 Invoice 8 (Acme).xml",
    ])
    // The year to date: January to September, as the owner's file grew month by month.
    expect(await sheetsOf(zip["Prime Note 2026.xlsx"])).toEqual(["Saldo", "Gennaio", "Febbraio", "Marzo", "Aprile", "Maggio", "Giugno", "Luglio", "Agosto", "Settembre", "Verifica"])
    expect([out.name, out.files, out.missing]).toEqual(["2026-Q3-accountant-package.zip", 4, 2])
  })
  it("links each Documento to the entry the zip holds, by the same name", async () => {
    const out = await buildPackage(data, q3, () => "Acme", load, "2026-12-04")
    const book = strFromU8(unzipSync(unzipSync(out.bytes)["Prime Note 2026.xlsx"])["xl/worksheets/sheet8.xml"])
    for (const path of Object.keys(unzipSync(out.bytes)).filter((k) => k.startsWith("costs/") && k.includes("2026-07"))) {
      expect(book).toContain(`<f>HYPERLINK("${path}","bill.xml")</f>`)
    }
  })
  it("zips every file of a cost and counts them", async () => {
    const more = { ...base, expenses: [...base.expenses, expense({ id: "e4", amount: 2, description: "Print run", documentRef: "118-26", files: [file("p1.xml"), file("p2.xml")] })] }
    const two = { accounts: ACCOUNTS, ...more, ...bookRows({ accounts: ACCOUNTS, ...more }) }
    const out = await buildPackage(two, q3, () => "Acme", load, "2026-12-04")
    const names = Object.keys(unzipSync(out.bytes))
    expect(names).toContain("costs/2026-08-03 Print run (118-26) (file 1 of 2).xml")
    expect(names).toContain("costs/2026-08-03 Print run (118-26) (file 2 of 2).xml")
    expect(out.files).toBe(5)
  })
  it("counts files, not records, for the status line", () => {
    const two = { ...data, expenses: [...data.expenses, expense({ id: "e4", amount: 2, description: "Print run", files: [file("p1.xml"), file("p2.xml")] })] }
    expect(packageSummary(two, q3, () => "Acme")).toMatchObject({ files: 5, costsWithout: 1, invoicesWithout: 1 })
  })
  it("counts the workbook's rows for the status line", () => {
    expect(packageSummary(data, q3, () => "Acme")).toMatchObject({ files: 3, costsWithout: 1, invoicesWithout: 1 })
    expect(packageSummary(data, q3, () => "Acme").rows).toBeGreaterThan(8)
  })
})

describe("the year to date", () => {
  it("runs from January, or from the month the first account opened", () => {
    expect(packageWorkbookRange(ACCOUNTS, q3)).toEqual({ from: "2026-01-01", to: "2026-09-30" })
    const late = [{ ...ACCOUNTS[0], openingDate: d("2026-05-12") }, ACCOUNTS[1]]
    expect(packageWorkbookRange(late, q3)).toEqual({ from: "2026-01-01", to: "2026-09-30" })
    const both = late.map((a) => ({ ...a, openingDate: d("2026-05-12") }))
    expect(packageWorkbookRange(both, q3)).toEqual({ from: "2026-05-01", to: "2026-09-30" })
  })
  it("starts at the earliest month a document sits in, when accounts opened later", () => {
    const march = ACCOUNTS.map((a) => ({ ...a, openingDate: d("2026-03-02") }))
    // Invoice 1/2026 accrued in January: its row is in the workbook.
    const jan = { invoices: [invoice({ id: "j", number: "1", yearMonth: "2026-01" })], expenses: [] }
    expect(packageWorkbookRange(march, q3, jan)).toEqual({ from: "2026-01-01", to: "2026-09-30" })
    // A cost with no account counts as a document too; one on an account does not.
    const feb = { invoices: [], expenses: [expense({ id: "x", amount: 1, accountId: null, date: d("2026-02-10") }), expense({ id: "y", amount: 1, date: d("2026-01-10") })] }
    expect(packageWorkbookRange(march, q3, feb)).toEqual({ from: "2026-02-01", to: "2026-09-30" })
    expect(packageWorkbookRange(march, q3, { invoices: [], expenses: [] })).toEqual({ from: "2026-03-01", to: "2026-09-30" })
  })
  it("is the month asked for when it is before every account opened, never an inverted range", async () => {
    const may = ACCOUNTS.map((a) => ({ ...a, openingDate: d("2026-05-12") }))
    const early = { from: "2026-03-01", to: "2026-03-31", accountId: null }
    expect(packageWorkbookRange(may, early)).toEqual({ from: "2026-03-01", to: "2026-03-31" })
    const out = await buildPrimaNota({ ...data, accounts: may }, { ...packageWorkbookRange(may, early), accountId: null }, () => "Acme", "2026-12-04")
    expect(await sheetsOf(out.bytes)).toEqual(["Saldo", "Marzo", "Verifica"])
  })
  it("gives Export exactly the months asked, named by the period", async () => {
    const out = await buildPrimaNota(data, { from: "2026-08-01", to: "2026-09-30", accountId: null }, () => "Acme", "2026-12-04")
    expect(out.name).toBe("Prime Note 2026-08 2026-09.xlsx")
    expect(await sheetsOf(out.bytes)).toEqual(["Saldo", "Agosto", "Settembre", "Verifica"])
  })
})

const sheetsOf = async (bytes: Uint8Array) => (await readXlsx(bytes)).sheets.map((x) => x.name)
