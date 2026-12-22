import { describe, expect, it } from "vitest"

import { estimateFacts, nextPaymentsLine, payHint, proposeFor, recurringStatus } from "../cash-book-recurring"

import type { CompanyExpense, CompanyMovement, Invoice } from "@/types"

const at = new Date(2026, 4, 1)
const d = (day: string) => new Date(`${day}T00:00:00`)
const cost = (o: Partial<CompanyExpense> & Pick<CompanyExpense, "id">): CompanyExpense => ({
  userId: "u1", description: "Cost", category: "other", amount: 100, date: d("2026-05-12"), isRecurring: false, recurrenceMonths: null,
  notes: null, accountId: null, paidByOwner: false, vat: 0, documentRef: null, project: null, recurringExpenseId: null,
  dateEstimated: false, importRef: null, collaboratorId: null, engagementId: null, forMonth: null, files: [], createdAt: at, updatedAt: at, ...o,
})
const today = d("2026-10-15")

describe("recurringStatus", () => {
  it("is due when no payment covers this month, and the next payment follows the last one", () => {
    const fee = cost({ id: "fee", isRecurring: true, recurrenceMonths: 1 })
    const sep = cost({ id: "p", recurringExpenseId: "fee", date: d("2026-09-12") })
    expect(recurringStatus(fee, [fee, sep], today)).toEqual({ state: "due", next: d("2026-10-12") })
  })

  it("is due from its start date when it was never paid, however long ago that was", () => {
    const old = cost({ id: "old", isRecurring: true, recurrenceMonths: 1, date: d("2026-03-01") })
    expect(recurringStatus(old, [old], today)).toEqual({ state: "due", next: d("2026-03-01") })
  })

  it("is paid for the month a payment covers, and the next payment is a month on", () => {
    const desk = cost({ id: "desk", isRecurring: true, recurrenceMonths: 1 })
    const oct = cost({ id: "p", recurringExpenseId: "desk", date: d("2026-10-05") })
    expect(recurringStatus(desk, [desk, oct], today)).toEqual({ state: "paid", next: d("2026-11-05"), paidFor: "2026-10" })
  })

  it("keeps a yearly cost paid for the year, and counts no refund as a payment", () => {
    const insurance = cost({ id: "ins", isRecurring: true, recurrenceMonths: 12 })
    const paid = cost({ id: "p", recurringExpenseId: "ins", date: d("2026-03-01") })
    const refund = cost({ id: "r", recurringExpenseId: "ins", date: d("2026-10-01"), amount: -50 })
    expect(recurringStatus(insurance, [insurance, paid, refund], today)).toMatchObject({ state: "paid", next: d("2027-03-01") })
    expect(recurringStatus(insurance, [insurance, refund], today)).toMatchObject({ state: "due" })
  })

  it("a counted-when-paid estimate waits between its payment months, and is due in one", () => {
    // Quarterly from Sep 2026: Sep, Dec, Mar. On 15 Oct it waits for December (the day is its start day).
    const q = cost({ id: "q", isRecurring: true, recurrenceMonths: 3, countedWhenPaid: true, date: d("2026-09-10") })
    expect(recurringStatus(q, [q], today)).toEqual({ state: "waiting", next: d("2026-12-10") })
    expect(recurringStatus(q, [q], d("2026-12-02"))).toEqual({ state: "due", next: d("2026-12-10") })
    const sep = cost({ id: "p", recurringExpenseId: "q", date: d("2026-09-12") })
    expect(recurringStatus(q, [q, sep], d("2026-09-20"))).toEqual({ state: "paid", next: d("2026-12-10"), paidFor: "2026-09" })
  })

  it("an estimate past its end month is ended, and one ending this month is still due", () => {
    const ended = cost({ id: "e", isRecurring: true, recurrenceMonths: 1, endMonth: "2026-09", date: d("2026-01-05") })
    expect(recurringStatus(ended, [ended], today)).toMatchObject({ state: "ended" })
    expect(recurringStatus({ ...ended, endMonth: "2026-10" }, [ended], today)).toMatchObject({ state: "due" })
  })

  it("an ended estimate does not say it ends after: the Ended card already says it", () => {
    const ended = cost({ id: "e", isRecurring: true, recurrenceMonths: 1, endMonth: "2026-09", date: d("2026-01-05") })
    expect(estimateFacts(ended, today)).toEqual([])
    expect(estimateFacts({ ...ended, endMonth: "2026-10" }, today)).toEqual(["Ends after Oct 2026"])
  })

  it("is not ended while its end month has not passed, but has no next payment once the last is made", () => {
    // Quarterly from Nov 2026 ending Apr 2027 pays Nov, Feb: on 15 Mar the next (May) is past the end.
    const q = cost({ id: "q", isRecurring: true, recurrenceMonths: 3, countedWhenPaid: true, date: d("2026-11-10"), endMonth: "2027-04" })
    expect(recurringStatus(q, [q], d("2027-03-15"))).toEqual({ state: "waiting", next: d("2027-05-10"), last: true })
    const feb = cost({ id: "p", recurringExpenseId: "q", date: d("2027-02-12") })
    expect(recurringStatus(q, [q, feb], d("2027-02-20"))).toEqual({ state: "paid", next: d("2027-05-10"), paidFor: "2027-02", last: true })
    expect(recurringStatus(q, [q], d("2027-05-02"))).toMatchObject({ state: "ended" })
  })

  it("a spread estimate paid in its end month has no next payment", () => {
    const desk = cost({ id: "d", isRecurring: true, recurrenceMonths: 1, endMonth: "2026-10", date: d("2026-01-05") })
    const oct = cost({ id: "p", recurringExpenseId: "d", date: d("2026-10-05") })
    expect(recurringStatus(desk, [desk, oct], today)).toEqual({ state: "paid", next: d("2026-11-05"), paidFor: "2026-10", last: true })
  })

  it("says when it pays, its price and its end, only where they apply", () => {
    const acc = cost({
      id: "a", isRecurring: true, recurrenceMonths: 3, countedWhenPaid: true, amount: 1200, date: d("2026-01-15"),
      priceChanges: [{ from: "2026-07", amount: 1350 }], endMonth: "2027-12",
    })
    expect(estimateFacts(acc, today)).toEqual(["Pays in Jan, Apr, Jul, Oct", "Price €1,350.00 since Jul 2026", "Ends after Dec 2027"])
    expect(estimateFacts({ ...acc, priceChanges: [{ from: "2026-12", amount: 1400 }], endMonth: null }, today)).toEqual([
      "Pays in Jan, Apr, Jul, Oct",
      "Price €1,400.00 from Dec 2026",
    ])
    const yearly = cost({ id: "y", isRecurring: true, recurrenceMonths: 12, countedWhenPaid: true, date: d("2026-03-05") })
    expect(estimateFacts(yearly, today)).toEqual(["Pays in March"])
    // Spread (as stored before the field): no payment months to name.
    expect(estimateFacts({ ...yearly, countedWhenPaid: false }, today)).toEqual([])
  })

  it("is upcoming before its start month, due from it", () => {
    const later = cost({ id: "l", isRecurring: true, date: d("2026-12-01") })
    expect(recurringStatus(later, [later], today)).toEqual({ state: "upcoming", next: d("2026-12-01") })
    const now = cost({ id: "n", isRecurring: true, date: d("2026-10-20") })
    expect(recurringStatus(now, [now], today)).toEqual({ state: "due", next: d("2026-10-20") })
  })
})

describe("nextPaymentsLine", () => {
  const acc = (o: Partial<CompanyExpense> = {}) =>
    cost({ id: "acc", isRecurring: true, recurrenceMonths: 3, countedWhenPaid: true, amount: 1200, date: d("2026-01-15"), ...o })

  it("lists up to four payment months from now with the total at the price in force, and the Plan's month against the stored one", () => {
    const stored = acc()
    const draft = acc({ priceChanges: [{ from: "2027-07", amount: 1350 }] })
    // Jul 2026 onward: Jul 2026 (1200), Oct 2026 (1200), Jan 2027 (1200), Apr 2027 (1200).
    expect(nextPaymentsLine(draft, [stored], "2026-07")).toBe(
      "Next payments: Jul 2026, Oct 2026, Jan 2027, Apr 2027 · €4,800.00 in all · Plan other costs in Jul 2026 €1,200 (was €1,200)",
    )
    // From Jul 2027 the changed price counts: 4 × 1,350.
    expect(nextPaymentsLine(draft, [stored], "2027-07")).toBe(
      "Next payments: Jul 2027, Oct 2027, Jan 2028, Apr 2028 · €5,400.00 in all · Plan other costs in Jul 2027 €1,350 (was €1,200)",
    )
  })

  it("stops at the end month, says so when no payment is left, and has no 'was' for a new cost", () => {
    expect(nextPaymentsLine(acc({ endMonth: "2027-02" }), [], "2026-07")).toBe(
      "Next payments: Jul 2026, Oct 2026, Jan 2027 · €3,600.00 in all · Plan other costs in Jul 2026 €1,200",
    )
    expect(nextPaymentsLine(acc({ endMonth: "2026-08" }), [], "2026-09")).toBe("No payments ahead: it ends before the next payment month.")
  })

  it("is only for an estimate counted when paid", () => {
    expect(nextPaymentsLine(acc({ countedWhenPaid: false }), [], "2026-07")).toBeNull()
  })
})

describe("payHint", () => {
  const q = cost({ id: "q", description: "Accountant", isRecurring: true, recurrenceMonths: 3, date: d("2026-01-15") })

  it.each([
    ["spread quarterly: the old period", q, "2026-05-10", 'The Plan counts this cost instead of "Accountant" for 3 months from May 2026.'],
    ["spread monthly", { ...q, recurrenceMonths: 1 }, "2026-05-10", 'The Plan counts this cost instead of "Accountant" in May 2026.'],
    ["counted when paid: the nearest payment month", { ...q, countedWhenPaid: true }, "2026-05-10", 'The Plan counts this cost instead of "Accountant" in April 2026, the payment month nearest this date.'],
    ["no date yet", q, "", 'The Plan counts this cost instead of "Accountant" in its month.'],
  ])("%s", (_n, linked, date, want) => expect(payHint(linked, date)).toBe(want))
})

describe("proposeFor", () => {
  const inv = (o: Partial<Invoice> & Pick<Invoice, "id" | "number" | "amount" | "vat">): Invoice => ({
    userId: "u1", clientId: "nordwind", engagementId: null, fromMonth: null, yearMonth: "2026-11", dueDate: null,
    paidDate: null, paidAccountId: null, files: [], createdAt: at, updatedAt: at, ...o,
  })
  const clients = [{ id: "nordwind", name: "Nordwind Retail S.p.A." }, { id: "rossi", name: "Rossi Consulting Srl" }]
  const base = { invoices: [] as Invoice[], expenses: [] as CompanyExpense[], movements: [] as CompanyMovement[], clients, engagements: [] }
  const incoming = (amount: number, description = "BONIFICO") => ({ amount, description })
  const outgoing = (amount: number, description = "ADDEBITO") => ({ amount: -amount, description })
  const ids = (p: ReturnType<typeof proposeFor>) => p.proposals.map((x) => (x.kind === "invoice" ? x.invoice.id : x.kind === "supplier" ? x.bill.expense.id : x.estimate.id))

  it("proposes the unpaid invoice whose total (net + VAT) is the amount", () => {
    const open = { ...base, invoices: [inv({ id: "a", number: "41/2026", amount: 2500, vat: 550 }), inv({ id: "b", number: "42/2026", amount: 100, vat: 22 })] }
    const p = proposeFor(incoming(3050), "2026-12-03", open)
    expect(ids(p)).toEqual(["a"])
    expect(p.proposals[0]).toMatchObject({ shortfall: 0 })
    expect(p.decided).toBe(true)
  })

  it("ranks the invoice whose number is in the description first, and decides on it", () => {
    const open = { ...base, invoices: [inv({ id: "a", number: "39/2026", amount: 2500, vat: 550 }), inv({ id: "b", number: "41/2026", amount: 2500, vat: 550 })] }
    const p = proposeFor(incoming(3050, "SALDO FATT. 41/2026"), "2026-12-03", open)
    expect(ids(p)).toEqual(["b", "a"])
    expect(p.decided).toBe(true)
  })

  it("ranks the invoice whose client is in the description first", () => {
    const open = { ...base, invoices: [inv({ id: "a", number: "39/2026", amount: 2500, vat: 550 }), inv({ id: "b", number: "40/2026", clientId: "rossi", amount: 2500, vat: 550 })] }
    const p = proposeFor(incoming(3050, "BONIFICO DA ROSSI CONSULTING SRL"), "2026-12-03", open)
    expect(ids(p)).toEqual(["b", "a"])
    expect(p.decided).toBe(true)
  })

  it("lists two equal invoices with neither named, and decides on neither", () => {
    const open = { ...base, invoices: [inv({ id: "a", number: "39/2026", amount: 2500, vat: 550 }), inv({ id: "b", number: "40/2026", clientId: "rossi", amount: 2500, vat: 550 })] }
    const p = proposeFor(incoming(3050, "BONIFICO"), "2026-12-03", open)
    expect(ids(p)).toEqual(["a", "b"])
    expect(p.decided).toBe(false)
  })

  it("proposes an invoice up to the bank-fee limit short, with the shortfall, and not beyond it or over it", () => {
    const open = { ...base, invoices: [inv({ id: "a", number: "38/2026", amount: 1000, vat: 220 })] }
    const short = proposeFor(incoming(1215), "2026-12-17", open)
    expect(ids(short)).toEqual(["a"])
    expect(short.proposals[0]).toMatchObject({ shortfall: 5 })
    expect(ids(proposeFor(incoming(1170), "2026-12-17", open))).toEqual(["a"]) // exactly 50 short
    expect(ids(proposeFor(incoming(1160), "2026-12-17", open))).toEqual([]) // 60 short
    expect(ids(proposeFor(incoming(1225), "2026-12-17", open))).toEqual([]) // over the total
  })

  it("puts an exact invoice before a short one, even when the short one is named", () => {
    const open = { ...base, invoices: [inv({ id: "short", number: "41/2026", amount: 1000, vat: 220 }), inv({ id: "exact", number: "42/2026", amount: 1000, vat: 215 })] }
    expect(ids(proposeFor(incoming(1215, "FATT. 41/2026"), "2026-12-17", open))).toEqual(["exact", "short"])
  })

  it("never proposes a paid invoice, a credit note, or a cost for money in", () => {
    const open = {
      ...base,
      invoices: [inv({ id: "p", number: "1/2026", amount: 1000, vat: 220, paidDate: d("2026-11-30") }), inv({ id: "nc", number: "NC 1", amount: -1000, vat: -220 })],
      expenses: [cost({ id: "bill", amount: 1000, vat: 220, documentRef: "245/A" })],
    }
    expect(proposeFor(incoming(1220), "2026-12-17", open).proposals).toEqual([])
  })

  it("proposes the owed supplier invoice for money out, owed = total less payments, and never an invoice", () => {
    const bill = cost({ id: "bill", description: "Verdi Grafica Srl", amount: 1110, vat: 244.6, documentRef: "245/A" })
    const half = { id: "pay", kind: "supplier_payment", direction: "out", amount: 500, expenseId: "bill" } as CompanyMovement
    const open = { ...base, expenses: [bill], movements: [half], invoices: [inv({ id: "a", number: "1/2026", amount: 854.6, vat: 0 })] }
    expect(ids(proposeFor(outgoing(854.6, "FT 245/A"), "2026-12-11", open))).toEqual(["bill"])
    expect(proposeFor(outgoing(1354.6), "2026-12-11", open).proposals).toEqual([]) // the whole total is no longer owed
  })

  it("proposes a recurring estimate for its month amount with VAT, not on the net, not outside its months, not once paid", () => {
    const fibre = cost({ id: "fibre", description: "Fibre Internet", amount: 30, vat: 6.6, isRecurring: true, recurrenceMonths: 1, date: d("2026-01-09"), endMonth: "2026-12" })
    const open = { ...base, expenses: [fibre] }
    expect(ids(proposeFor(outgoing(36.6), "2026-12-09", open))).toEqual(["fibre"])
    expect(proposeFor(outgoing(30), "2026-12-09", open).proposals).toEqual([])
    expect(proposeFor(outgoing(36.6), "2027-01-09", open).proposals).toEqual([])
    expect(proposeFor(outgoing(36.6), "2025-12-09", open).proposals).toEqual([])
    const paid = cost({ id: "p", recurringExpenseId: "fibre", amount: 30, vat: 6.6, date: d("2026-12-03") })
    expect(proposeFor(outgoing(36.6), "2026-12-09", { ...base, expenses: [fibre, paid] }).proposals).toEqual([])
  })

  it.each([
    ["a date holding the number's digits", [["a", "2/2026", "1000"], ["b", "5/2026", "1000"]], "BONIFICO SEPA DEL 15/02/2026"],
    ["another number that ends in this one", [["a", "1/2026", "1000"], ["b", "7/2026", "1000"]], "SALDO FATT. 41/2026"],
  ])("names no invoice from %s in the description", (_n, rows, description) => {
    const open = { ...base, invoices: rows.map(([id, number, amount], i) => inv({ id, number, amount: Number(amount), vat: 220, clientId: i ? "rossi" : "nordwind" })) }
    const p = proposeFor(incoming(1220, description), "2026-12-03", open)
    expect(p.proposals.map((x) => (x.kind === "invoice" ? x.named : "other"))).toEqual([null, null])
    expect(p.decided).toBe(false)
  })

  it("names a supplier invoice by its reference only as a whole token, not inside a date", () => {
    const open = { ...base, expenses: [cost({ id: "s1", amount: 100, vat: 22, documentRef: "12", description: "Verdi" }), cost({ id: "s2", amount: 100, vat: 22, documentRef: "88", description: "Neri" })] }
    expect(proposeFor(outgoing(122, "ADDEBITO DEL 03/12/2026"), "2026-12-03", open).decided).toBe(false)
    const named = proposeFor(outgoing(122, "FATT 12 DEL 03/12/2026"), "2026-12-03", open)
    expect(named.proposals[0]).toMatchObject({ named: "reference" })
    expect(named.decided).toBe(true)
  })

  it("proposes an invoice for the amount net of its open credit notes, ticked, and for the gross, unticked; neither when a credit is paid", () => {
    const credit = inv({ id: "nc", number: "NC 5", amount: -200, vat: -44 })
    const open = { ...base, invoices: [inv({ id: "a", number: "5/2026", amount: 1000, vat: 220 }), credit] }
    expect(proposeFor(incoming(976), "2026-12-14", open).proposals[0]).toMatchObject({ settleCredits: true, shortfall: 0 })
    expect(proposeFor(incoming(1220), "2026-12-14", open).proposals[0]).toMatchObject({ settleCredits: false, shortfall: 0 })
    expect(proposeFor(incoming(971), "2026-12-14", open).proposals[0]).toMatchObject({ settleCredits: true, shortfall: 5 })
    const paid = { ...open, invoices: [open.invoices[0], { ...credit, paidDate: d("2026-11-30") }] }
    expect(proposeFor(incoming(976), "2026-12-14", paid).proposals).toEqual([])
  })

  it("scales a recurring cost's VAT with its price, in the proposal and for the amount that matches", () => {
    const fibre = cost({ id: "f", description: "Fibre", amount: 30, vat: 6.6, isRecurring: true, recurrenceMonths: 1, date: d("2026-01-09"), priceChanges: [{ from: "2026-07", amount: 40 }] })
    const open = { ...base, expenses: [fibre] }
    expect(proposeFor(outgoing(48.8), "2026-12-09", open).proposals[0]).toMatchObject({ net: 40, vat: 8.8 })
    expect(proposeFor(outgoing(46.6), "2026-12-09", open).proposals).toEqual([])
  })

  it("proposes a quarterly cost counted when paid for a debit a few days after its due month", () => {
    const q = cost({ id: "q", description: "Accountant", amount: 600, vat: 132, isRecurring: true, recurrenceMonths: 3, countedWhenPaid: true, date: d("2026-03-30") })
    expect(ids(proposeFor(outgoing(732), "2027-01-02", { ...base, expenses: [q] }))).toEqual(["q"])
    const paid = cost({ id: "p", recurringExpenseId: "q", amount: 600, vat: 132, date: d("2026-12-30") })
    expect(proposeFor(outgoing(732), "2027-01-02", { ...base, expenses: [q, paid] }).proposals).toEqual([])
  })

  it("does not propose an invoice for a credit smaller than the fee it would book", () => {
    const open = { ...base, invoices: [inv({ id: "a", number: "9/2026", amount: 40, vat: 0 })] }
    expect(proposeFor(incoming(0.4, "INTERESSI CREDITORI"), "2026-12-31", open).proposals).toEqual([])
    expect(ids(proposeFor(incoming(35, "BONIFICO"), "2026-12-31", open))).toEqual(["a"])
  })

  it("proposes nothing when nothing matches, and money in never a supplier or a recurring cost", () => {
    const open = { ...base, expenses: [cost({ id: "bill", amount: 100, vat: 0, documentRef: "9" }), cost({ id: "r", amount: 100, vat: 0, isRecurring: true, recurrenceMonths: 1 })] }
    expect(proposeFor(outgoing(2.5), "2026-12-15", open)).toEqual({ proposals: [], decided: false })
    expect(proposeFor(incoming(100), "2026-12-15", open).proposals).toEqual([])
  })
})
