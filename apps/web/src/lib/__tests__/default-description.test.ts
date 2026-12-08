import { describe, expect, it } from "vitest"

import { bookRows } from "../cash-book"
import { bankFeeNumbers, defaultCost, defaultLoan, defaultMovement, defaultTransfer, words } from "../default-description"
import { buildWorkbook } from "../prima-nota-workbook"

import type { CellObject } from "../prima-nota-workbook-model"
import type { CompanyAccount, CompanyExpense, CompanyExpenseCategory, CompanyLoan, CompanyMovement, CompanyMovementKind } from "@/types"

const at = new Date(2026, 0, 1)
const d = (s: string) => new Date(`${s}T12:00:00`)
const account = (id: string, name: string): CompanyAccount => ({
  id, name, userId: "u", openingBalance: 0, openingDate: d("2026-05-01"), statementBalance: null, statementDate: null, importRef: null, createdAt: at, updatedAt: at,
})
const ACCOUNTS = [account("main", "Main Bank"), account("second", "Second Bank")]
const BILL = {
  id: "bill", userId: "u", description: "Studio Rossi fattura 45/2026", category: "accountant", amount: 100, date: d("2026-06-03"), isRecurring: false, recurrenceMonths: null,
  notes: null, accountId: null, paidByOwner: false, vat: null, documentRef: "45/2026", project: null, recurringExpenseId: null, dateEstimated: false, importRef: null,
  collaboratorId: null, engagementId: null, forMonth: null, files: [], createdAt: at, updatedAt: at,
} as CompanyExpense

/** The one description the workbook writes on a month sheet for this company data. */
function writtenAll(parts: { expenses?: CompanyExpense[]; movements?: CompanyMovement[]; loans?: CompanyLoan[] }): string[] {
  const company = { invoices: [], expenses: parts.expenses ?? [], movements: parts.movements ?? [], loans: parts.loans ?? [] }
  const data = { accounts: ACCOUNTS, ...company, ...bookRows({ accounts: ACCOUNTS, ...company, clients: [], engagements: [] }) }
  const s = buildWorkbook(data, { from: "2026-06-01", to: "2026-06-30", accountId: null, customerOf: () => "", paths: null, today: "2026-12-04" }).sheets.find((x) => x.name === "Giugno")!
  const val = (c: unknown) => (c && typeof c === "object" ? (c as CellObject).v : c)
  const col = s.rows[0].map(val).indexOf("Descrizione")
  const out = s.rows.slice(1).map((r) => val(r[col])).filter((v) => !String(v).startsWith("Saldo iniziale"))
  return out.map(String)
}
function written(parts: Parameters<typeof writtenAll>[0]): string {
  const out = writtenAll(parts)
  expect(out).toHaveLength(1)
  return out[0]
}

const expense = (category: CompanyExpenseCategory, description: string, sign: 1 | -1): CompanyExpense => ({
  ...BILL, id: "e", category, description, amount: sign * 100, accountId: "main", documentRef: null,
})
const movement = (kind: CompanyMovementKind, direction: "in" | "out", description: string, extra: Partial<CompanyMovement> = {}): CompanyMovement => ({
  id: "m", userId: "u", kind, direction, amount: 50, date: d("2026-06-10"), accountId: "main", toAccountId: null, expenseId: null, description, documentRef: null,
  project: null, counterparty: null, notes: null, dateEstimated: false, importRef: null, createdAt: at, updatedAt: at, ...extra,
} as CompanyMovement)
const loan = (direction: CompanyLoan["direction"], description: string): CompanyLoan => ({
  id: "l", userId: "u", description, direction, amount: 50, date: d("2026-06-05"), notes: null, accountId: "main", dateEstimated: false, importRef: null, createdAt: at, updatedAt: at,
})

const CATEGORIES: CompanyExpenseCategory[] = ["rent", "software", "accountant", "insurance", "office_supplies", "travel", "marketing", "legal", "bank_fees", "collaborators", "other"]
const KINDS: CompanyMovementKind[] = ["income", "client_income", "deposit_held", "deposit_paid", "capital", "vat", "tax", "compensation", "supplier_payment"]

describe("a blank description saved in the language in use", () => {
  describe("costs", () => {
    it.each(CATEGORIES.flatMap((c) => [[c, false], [c, true]] as const))("%s refund=%s: English is recognised and Italian is what the workbook writes", (category, refund) => {
      const italian = defaultCost("it", category, refund)
      expect(written({ expenses: [expense(category, defaultCost("en", category, refund), refund ? -1 : 1)] })).toBe(italian)
      expect(written({ expenses: [expense(category, italian, refund ? -1 : 1)] })).toBe(italian)
    })
  })

  describe("movements", () => {
    it.each(KINDS.flatMap((k) => [[k, "in"], [k, "out"]] as const))("%s %s", (kind, direction) => {
      const italian = defaultMovement("it", kind, direction)
      // A supplier payment is linked to nothing here, so it keeps the type's name.
      expect(written({ movements: [movement(kind, direction, defaultMovement("en", kind, direction))] })).toBe(italian)
      expect(written({ movements: [movement(kind, direction, italian)] })).toBe(italian)
    })

    it("a supplier payment of a bill takes the bill's words, saved in either language", () => {
      for (const lang of ["en", "it"] as const) {
        const m = movement("supplier_payment", "out", defaultMovement(lang, "supplier_payment", "out"), { expenseId: "bill" })
        // The bill itself and its payment: both read as the supplier's words.
        expect(writtenAll({ expenses: [BILL], movements: [m] })).toEqual(["Studio Rossi fattura 45/2026", "Studio Rossi fattura 45/2026"])
      }
    })

    it("a transfer names both accounts, in either language", () => {
      const italian = defaultTransfer("it", "Main Bank", "Second Bank")
      expect(italian).toBe("Giroconto da Main Bank a Second Bank")
      expect(defaultTransfer("en", "Main Bank", "Second Bank")).toBe("Transfer to Second Bank")
      for (const lang of ["en", "it"] as const) {
        const m = movement("transfer", "out", defaultTransfer(lang, "Main Bank", "Second Bank"), { toAccountId: "second" })
        expect(written({ movements: [m] })).toBe(italian)
      }
    })
  })

  describe("loans", () => {
    it.each([["to_company", "in"], ["from_company", "out"]] as const)("%s: both English cases and the Italian are recognised", (direction, dir) => {
      const italian = defaultLoan("it", dir)
      expect(italian).toBe(dir === "in" ? "Finanziamento soci" : "Rimborso finanziamento soci")
      for (const saved of [defaultLoan("en", dir), defaultLoan("en", dir, true), italian]) {
        expect(written({ loans: [loan(direction, saved)] })).toBe(italian)
      }
    })
  })

  it("keeps the English words the app saved before", () => {
    expect([defaultCost("en", "software", false), defaultCost("en", "bank_fees", true), defaultMovement("en", "vat", "out"), defaultLoan("en", "in"), defaultLoan("en", "out", true)]).toEqual([
      "Software & Tools", "Refund: Bank Fees", "VAT (F24)", "Shareholder loan", "Shareholder Loan Repayment",
    ])
  })
})

describe("the other words the app writes itself", () => {
  it.each([
    ["bankFeeOn", (w: ReturnType<typeof words>) => w.bankFeeOn("14/2026, 15/2026"), "Bank fee on invoice 14/2026, 15/2026", "Commissione su incasso fattura 14/2026, 15/2026"],
    ["rent part", (w: ReturnType<typeof words>) => w.part.rent, "rent", "affitto"],
    ["deposit part", (w: ReturnType<typeof words>) => w.part.deposit, "deposit", "deposito cauzionale"],
    ["contribution part", (w: ReturnType<typeof words>) => w.part.contribution, "expense contribution", "contributo spese"],
    ["rent and contributions part", (w: ReturnType<typeof words>) => w.part.rentAndContributions, "rent and contributions", "affitto e contributi"],
    ["refund deducted part", (w: ReturnType<typeof words>) => w.part.refundDeducted, "refund deducted", "rimborso decurtato"],
    ["excelRef", (w: ReturnType<typeof words>) => w.excelRef("X-1"), "Excel ref: X-1", "Rif. Excel: X-1"],
    ["landlord", (w: ReturnType<typeof words>) => w.landlord, "Landlord", "Locatore"],
    ["netOfCredit", (w: ReturnType<typeof words>) => w.netOfCredit("NC 1, NC 2"), "Net of credit note NC 1, NC 2", "Al netto della nota di credito NC 1, NC 2"],
    ["overpayment", (w: ReturnType<typeof words>) => w.overpayment("101/2026"), "Overpayment on invoice 101/2026, to review", "Incasso in eccesso sulla fattura 101/2026, da verificare"],
    ["payout", (w: ReturnType<typeof words>) => w.payout, "Payout", "Pagamento piattaforma"],
    ["commission", (w: ReturnType<typeof words>) => w.commission, "Platform commission", "Commissione piattaforma"],
    ["reverseCharge", (w: ReturnType<typeof words>) => w.reverseCharge, "Reverse charge", "Reverse charge"],
  ])("%s", (_, say, en, it) => {
    expect([say(words("en")), say(words("it"))]).toEqual([en, it])
  })

  it("the Italian bank fee is the workbook's own sentence", () => {
    expect(written({ expenses: [expense("bank_fees", words("it").bankFeeOn("45/2026"), 1)] })).toBe("Commissione su incasso fattura 45/2026")
  })

  it.each([
    ["Bank fee on invoice 14/2026", ["14/2026"]],
    ["Bank fee on invoice 14/2026, 15/2026", ["14/2026", "15/2026"]],
    ["Commissione su incasso fattura 14/2026", ["14/2026"]],
    ["Commissione su incasso fattura 14/2026, 15/2026", ["14/2026", "15/2026"]],
    ["Bank fee on invoice ", null],
    ["Commissione bancaria", null],
    ["Monthly bank fee on invoice 14/2026", null],
  ])("bankFeeNumbers(%j) reads the invoices of either language", (description, numbers) => {
    expect(bankFeeNumbers(description)).toEqual(numbers)
  })
})

