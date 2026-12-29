import { describe, expect, it } from "vitest"

import { creditOffers, invoiceLines, matchVatType, periodWords, positive, printedNumber, toIssuedDocument } from "../invoice"

import type { BillingMonth } from "@/lib/invoices"
import type { Invoice } from "@/types"

const month = (yearMonth: string, logged: Record<string, number>) =>
  ({ yearMonth, contracts: Object.entries(logged).map(([engagementId, value]) => ({ engagementId, logged: value })) }) as unknown as BillingMonth
const labels = { all: (period: string) => `Services, ${period}`, contract: (period: string, id: string) => `Services, ${period}: ${id}` }
const invoice = (amount: number, fromMonth: string | null = null) => ({ amount, fromMonth, yearMonth: "2026-12" })

describe("invoiceLines", () => {
  it.each([
    ["3:1 hours value", 5000, [month("2026-12", { a: 3000, b: 1000 })], [3750, 1250]],
    ["shares that don't divide evenly", 100, [month("2026-12", { a: 1, b: 1, c: 1 })], [33.33, 33.33, 33.34]],
    ["one contract", 5000, [month("2026-12", { a: 800 })], [5000]],
    ["no hours", 5000, [], [5000]],
    ["hours outside the period only", 5000, [month("2026-11", { a: 1, b: 1 })], [5000]],
  ])("splits the net: %s", (_name, amount, months, nets) => {
    expect(invoiceLines(invoice(amount), { months }, labels).map((l) => l.net)).toEqual(nets)
  })

  it("adds a contract's hours over the covered months", () => {
    const lines = invoiceLines(invoice(400, "2026-11"), { months: [month("2026-11", { a: 100, b: 100 }), month("2026-12", { a: 200 })] }, labels)
    expect(lines).toEqual([
      { name: "Services, November–December 2026: a", net: 300 },
      { name: "Services, November–December 2026: b", net: 100 },
    ])
  })

  it.each([
    [null, "2026-12", "December 2026"],
    ["2026-10", "2026-12", "October–December 2026"],
    ["2025-12", "2026-01", "December 2025–January 2026"],
  ])("words the period %s–%s", (fromMonth, yearMonth, words) => {
    expect(periodWords({ fromMonth, yearMonth })).toBe(words)
    expect(invoiceLines({ amount: 1, fromMonth, yearMonth }, { months: [] }, labels)).toEqual([{ name: `Services, ${words}`, net: 1 }])
  })
})

describe("printedNumber", () => {
  it.each([
    [null, "14"],
    ["", "14"],
    ["/FPA", "14/FPA"],
  ])("prints 14 with numeration %s as %s", (numeration, printed) => {
    expect(printedNumber({ number: 14, numeration })).toBe(printed)
  })
})

describe("matchVatType", () => {
  const types = [
    { id: 9, value: 22, description: "22% split", eiType: "S" },
    { id: 0, value: 22, description: null, eiType: null },
    { id: 3, value: 10, description: null, eiType: null },
    { id: 6, value: 0, description: "Art. 7-ter", eiType: "2.1" },
  ]
  it.each([
    ["€1,100 on €5,000", 5000, 1100, 0],
    ["a 10% rate", 33.33, 3.33, 3],
    ["0%", 5000, 0, null],
    ["a rate that isn't whole", 5000, 1125, null],
    ["a rate with no type", 5000, 200, null],
  ])("%s", (_name, amount, vat, id) => {
    expect(matchVatType({ amount, vat }, types)?.id ?? null).toBe(id)
  })
})

describe("toIssuedDocument", () => {
  it("builds the e-invoice for Fatture in Cloud to number", () => {
    const { data } = toIssuedDocument({
      client: { id: 54, name: "Lumen Srl", vat_number: "01234567890", ei_code: "ABC1234" },
      date: "2026-12-31",
      dueDate: "2027-01-30",
      amount: 100,
      vat: 22,
      lines: [{ name: "A", net: 33.33 }, { name: "B", net: 66.67 }],
      vatTypeId: 0,
      method: { id: 4, ei_payment_method: "MP05", bank_iban: "IT00SYNTHETIC" },
      accountId: 7,
    })
    expect(data).toEqual({
      type: "invoice",
      entity: { id: 54, name: "Lumen Srl", vat_number: "01234567890", ei_code: "ABC1234", e_invoice: true },
      date: "2026-12-31",
      e_invoice: true,
      ei_data: { payment_method: "MP05", bank_iban: "IT00SYNTHETIC" },
      payment_method: { id: 4 },
      items_list: [
        { name: "A", net_price: 33.33, qty: 1, vat: { id: 0 } },
        { name: "B", net_price: 66.67, qty: 1, vat: { id: 0 } },
      ],
      payments_list: [{ amount: 122, due_date: "2027-01-30", status: "not_paid", payment_account: { id: 7 } }],
    })
    expect(data).not.toHaveProperty("number")
  })

  const input = {
    client: { id: 54 },
    date: "2027-01-08",
    dueDate: "2027-01-08",
    amount: 10,
    vat: 2.2,
    lines: [{ name: "Part of it", net: 10 }],
    vatTypeId: 0,
    method: { id: 4, ei_payment_method: "MP05" },
    accountId: null,
  }

  it("builds a partial credit note: its type, positive amounts and the invoice it corrects", () => {
    expect(toIssuedDocument({ ...input, corrects: { number: "14", date: "2026-12-31" } }).data).toEqual({
      type: "credit_note",
      entity: { id: 54, e_invoice: true },
      date: "2027-01-08",
      e_invoice: true,
      ei_data: { payment_method: "MP05", invoice_number: "14", invoice_date: "2026-12-31" },
      payment_method: { id: 4 },
      items_list: [{ name: "Part of it", net_price: 10, qty: 1, vat: { id: 0 } }],
      payments_list: [{ amount: 12.2, due_date: "2027-01-08", status: "not_paid" }],
    })
  })
})

describe("positive", () => {
  it.each([
    ["a credit note", -1000, -220, { amount: 1000, vat: 220, credit: true }],
    ["a 0% credit note", -200, -0, { amount: 200, vat: 0, credit: true }],
    ["a 0% credit note stored with 0", -200, 0, { amount: 200, vat: 0, credit: true }],
    ["a credit note with a positive VAT", -100, 22, { amount: 100, vat: -22, credit: true }],
    ["an invoice", 5000, 1100, { amount: 5000, vat: 1100, credit: false }],
    ["an invoice with a negative VAT", 100, -22, { amount: 100, vat: -22, credit: false }],
  ])("reads %s with positive amounts", (_name, amount, vat, expected) => {
    expect(positive({ amount, vat })).toStrictEqual(expected)
  })

  it("lets the VAT rate of a credit note be matched", () => {
    expect(matchVatType(positive({ amount: -1000, vat: -220 }), [{ id: 0, value: 22, description: null, eiType: null }])?.id).toBe(0)
  })
})

describe("creditOffers", () => {
  const row = (id: string, yearMonth: string, amount: number, over: Partial<Invoice> = {}) =>
    ({ id, clientId: "c", engagementId: null, fromMonth: null, yearMonth, amount, vat: 0, createdAt: new Date(2026, 0, 1), ...over }) as Invoice
  const credit = row("cn", "2026-12", -100)
  const others = [row("other-credit", "2026-12", -5), row("not-his", "2026-12", 100, { clientId: "d" }), credit]
  const offered = (...invoices: Invoice[]) => {
    const { offers, covering, chosen } = creditOffers(credit, [...invoices, ...others], [])
    return { offers: offers.map((i) => i.id), covering: covering.map((i) => i.id), chosen }
  }

  it("offers an older row that names only the customer's contract", () => {
    const old = row("old", "2026-12", 1, { clientId: null, engagementId: "e" })
    const { offers, chosen } = creditOffers(credit, [old, credit], [{ id: "e", clientId: "c" }])
    expect([offers.map((i) => i.id), chosen]).toEqual([["old"], "old"])
  })

  it.each([
    ["none shares a month", [row("a", "2026-10", 1), row("b", "2026-11", 1)], { offers: ["b", "a"], covering: [], chosen: "" }],
    ["one does", [row("jan", "2027-01", 1), row("dec", "2026-12", 1)], { offers: ["dec", "jan"], covering: ["dec"], chosen: "dec" }],
    [
      "two do",
      [row("q4", "2026-12", 1, { fromMonth: "2026-10" }), row("late", "2027-02", 1), row("dec", "2026-12", 1, { createdAt: new Date(2026, 1, 1) })],
      { offers: ["dec", "q4", "late"], covering: ["dec", "q4"], chosen: "" },
    ],
  ])("offers the customer's invoices, those of its months first: %s", (_name, invoices, expected) => {
    expect(offered(...invoices)).toEqual(expected)
  })
})
