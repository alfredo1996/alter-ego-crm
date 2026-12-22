import { eur } from "@alter-ego/kernel/currency"
import { formatDate, formatYearMonth } from "@alter-ego/kernel/dates"
import { addMonths, differenceInCalendarMonths, format } from "date-fns"

import { MAX_BANK_FEE, round2, supplierDocuments, type SupplierDocument } from "@/lib/cash-book"
import { eurCents, invoiceClientId, invoiceTotal } from "@/lib/invoices"
import { costsFor, countedWhenPaid, estimateCovered, estimateRuns, nearestPaymentMonth, priceIn } from "@/lib/projection"
import { english, type Translator } from "@/lib/translate"

import type { Client, CompanyExpense, CompanyMovement, Engagement, Invoice } from "@/types"

const monthName = (yearMonth: string, pattern: string) => formatDate(new Date(`${yearMonth}-01T00:00:00`), pattern)

/** What a recurring card says beyond the amount, only where it applies: the payment months, the price change, the end. */
export function estimateFacts(estimate: CompanyExpense, today: Date, t: Translator = english): string[] {
  const month = format(today, "yyyy-MM")
  const every = estimate.recurrenceMonths && estimate.recurrenceMonths > 0 ? estimate.recurrenceMonths : 1
  const facts: string[] = []
  if (countedWhenPaid(estimate) && 12 % every === 0) {
    const months = Array.from({ length: 12 / every }, (_, i) => addMonths(estimate.date, i * every)).sort((a, b) => a.getMonth() - b.getMonth())
    facts.push(t("cashBook.recurring.paysIn", { months: months.map((m) => formatDate(m, months.length === 1 ? "MMMM" : "MMM")).join(", ") }))
  }
  const changes = [...(estimate.priceChanges ?? [])].sort((a, b) => a.from.localeCompare(b.from))
  const next = changes.find((c) => c.from > month)
  const latest = changes.filter((c) => c.from <= month).pop()
  if (next) facts.push(t("cashBook.recurring.priceFrom", { amount: eurCents(next.amount), month: monthName(next.from, "MMM yyyy") }))
  else if (latest) facts.push(t("cashBook.recurring.priceSince", { amount: eurCents(latest.amount), month: monthName(latest.from, "MMM yyyy") }))
  // Once the end month has passed the Ended card says so; until then this does.
  if (estimate.endMonth && estimate.endMonth >= month) facts.push(t("cashBook.recurring.endsAfter", { month: monthName(estimate.endMonth, "MMM yyyy") }))
  return facts
}

export type RecurringStatus =
  | { state: "due"; next: Date }
  | { state: "paid"; next: Date; paidFor: string; last?: true }
  | { state: "upcoming"; next: Date }
  /** Counted when paid, and this month is not a payment month: the next one is `next`. */
  | { state: "waiting"; next: Date; last?: true }
  /** Past its end month: nothing more to pay. `last`: the next payment would fall after the end, so there is none to show. */
  | { state: "ended"; next: Date }

/**
 * Where a recurring estimate stands this month: paid (a linked payment covers it, the Plan's own rule),
 * due (none does) or upcoming (it starts later). The next payment falls one cadence after the last.
 */
export function recurringStatus(estimate: CompanyExpense, expenses: CompanyExpense[], today: Date): RecurringStatus {
  const every = estimate.recurrenceMonths && estimate.recurrenceMonths > 0 ? estimate.recurrenceMonths : 1
  const last = expenses
    .filter((e) => !e.isRecurring && e.amount > 0 && e.recurringExpenseId === estimate.id)
    .sort((a, b) => b.date.getTime() - a.date.getTime())[0]
  const next = last ? addMonths(last.date, every) : estimate.date
  const month = format(today, "yyyy-MM")
  if (format(estimate.date, "yyyy-MM") > month) return { state: "upcoming", next }
  if (estimate.endMonth && estimate.endMonth < month) return { state: "ended", next }
  if (countedWhenPaid(estimate)) {
    // The start day in the first payment month after this one (the start month and every Nth after it).
    const gone = differenceInCalendarMonths(today, estimate.date)
    const onward = addMonths(estimate.date, gone - (gone % every) + every)
    const final = estimate.endMonth && format(onward, "yyyy-MM") > estimate.endMonth ? ({ last: true } as const) : {}
    if (estimateCovered(estimate, month, expenses)) return { state: "paid", next: onward, paidFor: format(last!.date, "yyyy-MM"), ...final }
    if (estimateRuns(estimate, month)) return { state: "due", next: addMonths(estimate.date, gone) }
    return { state: "waiting", next: onward, ...final }
  }
  if (estimateCovered(estimate, month, expenses)) {
    const final = estimate.endMonth && format(next, "yyyy-MM") > estimate.endMonth ? ({ last: true } as const) : {}
    return { state: "paid", next, paidFor: format(last!.date, "yyyy-MM"), ...final }
  }
  return { state: "due", next }
}

/** The line under Pays Recurring Cost: which of the Plan's months the payment, dated `date` ("YYYY-MM-DD" or ""), stands in for. */
export function payHint(linked: CompanyExpense, date: string, t: Translator = english): string {
  const month = date.slice(0, 7)
  const every = linked.recurrenceMonths ?? 1
  const name = linked.description
  if (!month) return t("cashBook.recurring.hintMonthless", { name })
  if (countedWhenPaid(linked)) return t("cashBook.recurring.hintNearest", { name, month: formatYearMonth(nearestPaymentMonth(linked, month)) })
  return t("cashBook.recurring.hintIn", { name, every, month: formatYearMonth(month) })
}

const shiftMonth = (yearMonth: string, by: number) => format(addMonths(new Date(`${yearMonth}-01T00:00:00`), by), "yyyy-MM")

/**
 * The dialog's preview of an estimate counted when paid: its next payment months from `from` ("YYYY-MM") with what
 * they add up to at the price in force, and the Plan's other costs in the first of them, against what is stored.
 * `expenses` is every stored cost, the estimate's stored version included when it is being edited.
 */
export function nextPaymentsLine(draft: CompanyExpense, expenses: CompanyExpense[], from: string, t: Translator = english): string | null {
  if (!countedWhenPaid(draft)) return null
  const months: string[] = []
  // 120 months reaches the 4th payment of any cadence the form allows (up to 60 months) and stops an endless scan.
  for (let k = 0; k < 120 && months.length < 4; k++) if (estimateRuns(draft, shiftMonth(from, k))) months.push(shiftMonth(from, k))
  if (months.length === 0) return t("cashBook.recurring.noPayments")
  const total = months.reduce((sum, m) => sum + priceIn(draft, m), 0)
  const first = months[0]
  const stored = expenses.some((e) => e.id === draft.id)
  const now = costsFor([...expenses.filter((e) => e.id !== draft.id), draft], first)
  return t("cashBook.recurring.next", {
    months: months.map((m) => formatYearMonth(m, "MMM yyyy")).join(", "),
    total: eurCents(total),
    first: formatYearMonth(first, "MMM yyyy"),
    now: eur(now),
    was: stored ? t("cashBook.recurring.nextWas", { was: eur(costsFor(expenses, first)) }) : "",
  })
}

/** What a bank line could be paying, with how the bank's own description backs it. */
export type Proposal =
  | { kind: "invoice"; invoice: Invoice; client: string; shortfall: number; named: "number" | "client" | null }
  | { kind: "supplier"; bill: SupplierDocument; named: "reference" | "name" | null }
  | { kind: "recurring"; estimate: CompanyExpense; net: number; vat: number; named: "name" | null }

export type OpenItems = {
  invoices: Invoice[]
  expenses: CompanyExpense[]
  movements: CompanyMovement[]
  clients: Pick<Client, "id" | "name">[]
  engagements: Pick<Engagement, "id" | "clientId">[]
}

/** Letters and digits only, lower case: "Rossi Consulting S.r.l." and "ROSSI CONSULTING SRL" read alike. */
const squash = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "")
const mentions = (description: string, what: string | null | undefined) => {
  const w = squash(what ?? "")
  return w.length > 1 && squash(description).includes(w)
}

/**
 * The records an unmatched bank line could be paying, likeliest first, from what is still open. Money in: unpaid
 * invoices whose total equals it or exceeds it by at most MAX_BANK_FEE (Mark Paid books the shortfall as a bank
 * fee); money out: supplier invoices owing exactly it, and recurring costs whose amount with VAT in that month it
 * is. Exact before short; then those the description names. `decided` says the first one stands out: it is
 * alone, or named where the next is not. Otherwise the caller offers the list. Pure, nothing is written.
 */
export function proposeFor(line: { amount: number; description: string }, day: string, open: OpenItems): { proposals: Proposal[]; decided: boolean } {
  const amount = round2(Math.abs(line.amount))
  const found: Proposal[] = []
  if (line.amount > 0) {
    for (const invoice of open.invoices) {
      const shortfall = round2(invoiceTotal(invoice) - amount)
      if (invoice.paidDate || invoice.amount <= 0 || shortfall < 0 || shortfall > MAX_BANK_FEE) continue
      const client = open.clients.find((c) => c.id === invoiceClientId(invoice, open.engagements))?.name ?? ""
      const named = mentions(line.description, invoice.number) ? "number" : mentions(line.description, client) ? "client" : null
      found.push({ kind: "invoice", invoice, client, shortfall, named })
    }
  } else if (line.amount < 0) {
    for (const bill of supplierDocuments(open.expenses, open.movements).docs) {
      if (bill.owed !== amount) continue
      const named = mentions(line.description, bill.expense.documentRef) ? "reference" : mentions(line.description, bill.expense.description) ? "name" : null
      found.push({ kind: "supplier", bill, named })
    }
    const month = day.slice(0, 7)
    for (const estimate of open.expenses.filter((e) => e.isRecurring)) {
      const net = priceIn(estimate, month)
      const vat = estimate.vat ?? 0
      if (round2(net + vat) !== amount || !estimateRuns(estimate, month) || estimateCovered(estimate, month, open.expenses)) continue
      found.push({ kind: "recurring", estimate, net, vat, named: mentions(line.description, estimate.description) ? "name" : null })
    }
  }
  const rank = (p: Proposal) => (p.kind === "invoice" && p.shortfall > 0 ? 2 : 0) + (p.named ? 0 : 1)
  const proposals = found.sort((a, b) => rank(a) - rank(b))
  const [first, second] = proposals
  return { proposals, decided: first !== undefined && (second === undefined || (first.named !== null && second.named === null)) }
}
