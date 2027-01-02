import { eurShort } from "@alter-ego/kernel/currency"
import { formatYearMonth, isoDate, parseYearMonth } from "@alter-ego/kernel/dates"
import {
  addMonths,
  differenceInCalendarMonths,
  format,
  getDaysInMonth,
  isLastDayOfMonth,
  lastDayOfMonth,
  setDate,
} from "date-fns"

import { invoicePaidInto } from "@/lib/cash-book"
import { monthsFrom, neverRan, rateAt, resolveAllocationGrid, toRevenueSources, walkGrid } from "@/lib/engagement-burndown"
import { contractDays, contractUnit, countIn, hoursToDays, inContractUnit, rateIn, unitNoun } from "@/lib/engagements"
import { IVA_RATE } from "@/lib/italian-tax"
import { taskClientId } from "@/lib/tasks"
import { say, type Translator } from "@/lib/translate"

import type { Allocation, Engagement, Invoice, Timecard } from "@/types"

/** `+ 0` turns -0 into 0: Intl prints -0 as "-€0.00", and a netted month is not negative. */
function round2(n: number): number {
  return Math.round(n * 100) / 100 + 0
}

/**
 * The customer an invoice bills: its own clientId, or — on a document written
 * before invoices named their customer — its contract's client. null when
 * neither is known. Every reader goes through this, so old documents need no
 * migration.
 */
// ponytail: #164's resolver, same shape: own clientId first, else the contract's.
export const invoiceClientId: (
  i: Pick<Invoice, "clientId" | "engagementId">,
  engagements: Pick<Engagement, "id" | "clientId">[],
) => string | null = taskClientId

/**
 * Cents matter here in a way they do not elsewhere in the CRM: an invoice total
 * is the exact figure on the paper, not a planning estimate, so this does not
 * reuse `eur` from the kernel (whole euros). Hours × rate can carry cents too.
 */
export { eurCents } from "@alter-ego/kernel/currency"

/**
 * Why deleteClient will refuse a client with these invoices, and which of them do it: money on a
 * company account (CLIENT_HAS_CASH) first, then Fatture in Cloud (CLIENT_HAS_FIC). null = it goes through.
 */
export function clientDeletionBlock(invoices: readonly Invoice[]): { reason: "cash" | "fic"; invoices: Invoice[] } | null {
  const cash = invoices.filter(invoicePaidInto)
  if (cash.length) return { reason: "cash", invoices: cash }
  const fic = invoices.filter((i) => i.fic)
  return fic.length ? { reason: "fic", invoices: fic } : null
}

/**
 * What the client actually owes: imponibile plus the VAT as charged.
 *
 * Deliberately NOT shared with plan-grid's `invoiceable()`, which forecasts VAT
 * at the statutory rate from a contract flag. That one predicts, this one
 * reports. Merging them is how a €0 reverse-charge invoice starts reading as 22%.
 */
export function invoiceTotal(invoice: Invoice): number {
  return round2(invoice.amount + invoice.vat)
}

/**
 * Display order: unpaid before paid, due-dated before undated (soonest first),
 * creation order as the tiebreak. One comparator, same shape as sortTasks.
 */
export function sortInvoices(invoices: Invoice[]): Invoice[] {
  return [...invoices].sort((a, b) => {
    const aPaid = a.paidDate != null
    const bPaid = b.paidDate != null
    if (aPaid !== bPaid) return aPaid ? 1 : -1
    if (a.dueDate && b.dueDate) return a.dueDate.getTime() - b.dueDate.getTime()
    if (!a.dueDate !== !b.dueDate) return a.dueDate ? -1 : 1
    return a.createdAt.getTime() - b.createdAt.getTime()
  })
}

/**
 * Overdue = unpaid and past its due date (date-only comparison). A credit note
 * is never overdue: it is money owed to the client, not chased from them.
 */
export function isInvoiceOverdue(invoice: Invoice, today: Date = new Date()): boolean {
  if (invoice.amount < 0) return false
  if (invoice.paidDate || !invoice.dueDate) return false
  const startOfToday = new Date(today.getFullYear(), today.getMonth(), today.getDate())
  return invoice.dueDate.getTime() < startOfToday.getTime()
}

/**
 * Unpaid, incl. VAT as charged, for ONE client's invoices: credit notes net
 * against unpaid invoices across all its contracts. Summed per client by the
 * caller, so the tile and the client's row always agree.
 */
export function outstanding(invoices: Invoice[]): number {
  const unpaid = invoices.filter((i) => !i.paidDate).reduce((sum, i) => sum + invoiceTotal(i), 0)
  // ponytail: per-client clamp; a real refund owed would read 0 — tick the credit note.
  return Math.max(0, round2(unpaid))
}

/**
 * The VAT to suggest for a net amount: the statutory rate on the VAT-liable
 * share of what was logged. Exact for a client whose contracts all carry VAT
 * (or none do), pro rata for a mixed one. A suggestion, never a rule.
 */
export function suggestedVat(amount: number, vatShare: number): number {
  return round2(amount * IVA_RATE * vatShare)
}

// ─── Periods: an invoice covering several months ────────────────────────────

/**
 * The accrual months an invoice covers, oldest first: fromMonth to yearMonth,
 * or yearMonth alone. Bad stored data (from at or after to) reads as one month.
 */
export function periodMonths(i: Pick<Invoice, "fromMonth" | "yearMonth">): string[] {
  if (!i.fromMonth || i.fromMonth >= i.yearMonth) return [i.yearMonth]
  // ponytail: capped at 12 like invoicePeriodError; longer stored data spreads over its first 12.
  return monthsFrom(i.fromMonth, 12).filter((m) => m <= i.yearMonth)
}

/**
 * Why a period cannot be recorded, or null. The one check the form and the MCP
 * share; the rules check only the shape. 12 months, so a typo in the year
 * cannot spread one invoice over a decade.
 */
export function invoicePeriodError(fromMonth: string | null, yearMonth: string): string | null {
  const problem = invoicePeriodProblem(fromMonth, yearMonth)
  if (problem === "order") return "The first month comes after the last one."
  if (problem === "span") return "An invoice covers at most 12 months."
  return null
}

/** What is wrong with a period, as a code the form words in the app's language; the MCP reads the English of `invoicePeriodError`. */
export function invoicePeriodProblem(fromMonth: string | null, yearMonth: string): "order" | "span" | null {
  if (!fromMonth) return null
  if (fromMonth > yearMonth) return "order"
  if (!monthsFrom(fromMonth, 12).includes(yearMonth)) return "span"
  return null
}

/** "Jul 2026", "Apr–Jun 2026", "Nov 2025–Jan 2026". */
export function invoicePeriodLabel(i: Pick<Invoice, "fromMonth" | "yearMonth">): string {
  const months = periodMonths(i)
  const last = formatYearMonth(i.yearMonth, "MMM yyyy")
  if (months.length === 1) return last
  const sameYear = months[0].slice(0, 4) === i.yearMonth.slice(0, 4)
  return `${formatYearMonth(months[0], sameYear ? "MMM" : "MMM yyyy")}–${last}`
}

// ─── Billing: logged hours against invoices ─────────────────────────────────

/** One contract's hours in a month, valued at its rate in force that month: a line of the client's invoice. */
export type BillingLine = { engagementId: string; hours: number; dailyRate: number; logged: number }

export type BillingMonth = {
  yearMonth: string
  /** null = untracked: before loggedSince, or after currentMonth. */
  hours: number | null
  /** Net: Σ over the lines of hoursToDays(hours) × that month's dailyRate. null when hours is null. */
  logged: number | null
  /** One line per contract with hours, in contract order; [] when the month is untracked. */
  contracts: BillingLine[]
  /** The VAT-liable share of logged, 0-1. 0 when logged is null or 0. */
  vatShare: number
  /**
   * Net: Σ of this month's share of each invoice, credit notes subtract. VAT is
   * never read. A single-month invoice's share is its amount.
   */
  invoiced: number
  /** This client's invoices with a share in this accrual month (a period one on each of its months), by createdAt. */
  invoices: Invoice[]
  /** logged − invoiced. null when logged is null. */
  left: number | null
  /**
   * What this month still holds of the balance: its left once months invoiced
   * ahead (one invoice covering several) have covered the oldest positive ones.
   * Σ unbilled = max(0, toInvoice); 0 for untracked and current months. Record
   * Invoice and get_unbilled offer this, never left: a quarter reads +/+/− by
   * month, and invoicing each + bills the same hours twice.
   */
  unbilled: number
  /**
   * Net: what an invoice still running into the current month can move back onto this ended month
   * once its shares are final. Not to invoice: it is not in unbilled or toInvoice. 0 when none. A month
   * can hold both: what the invoice can never cover is in unbilled.
   */
  provisional: number
  /** The running invoices `provisional` is to come from; [] when it is 0. */
  covering: Invoice[]
  /**
   * The client's first logged month came out ahead while a contract was already
   * running: hours start part-way, the invoice pays the whole month. Never
   * counts as ahead.
   */
  partlyLogged: boolean
}

export type ClientBilling = {
  clientId: string
  /** Months with hours or an invoice, newest first. */
  months: BillingMonth[]
  /** First month with a timecard on any of the client's contracts. null = never logged. */
  loggedSince: string | null
  /** Σ left over closed tracked months, a partly logged one aside. null when never logged. */
  toInvoice: number | null
  /** The current month's logged value so far. null when never logged. */
  thisMonth: number | null
  thisMonthHours: number | null
}

/**
 * What a client's logged hours are worth against what it was invoiced, per
 * accrual month (competenza). Invoices bill the customer, not a contract: one
 * invoice covers every contract's hours in its month, so the balance is the
 * client's and each month lists its contracts' lines. Only months from the
 * first timecard to the current month are tracked: history before hours were
 * logged shows as rows but never enters the balance. The current month is still
 * being worked, so it is "so far", never "to invoice". Hours dated after
 * `today` are scheduled, not worked: they count from their day on, and today's
 * own hours count.
 *
 * An invoice covering several months (fromMonth–yearMonth) is spread over them
 * in proportion to the value logged in each closed month, evenly when none is;
 * the current month and later ones, still being worked, take an even share each.
 * The shares add up to its amount to the cent. A share on an untracked month
 * shows on its row and never enters the balance, like any invoice there.
 *
 * ponytail: shares rebalance as months close, so a period's figures move until
 * its last month is over.
 *
 * `engagements` is every contract, not only the client's: a document written
 * before invoices named their customer finds its client through its contract.
 *
 * ponytail: a first month ahead counts as partly logged unless every contract's
 * startMonth says it began then or later; with startMonth null an invoice in
 * advance in that first month reads as to invoice — set startMonth to fix it.
 *
 * Each month's hours are valued at the rate in force that month (rateAt), so an
 * amendment never reprices the months before it. A rate snapshot on the timecard
 * would have fixed billing alone, while the plan still repriced.
 */
export function clientBilling(input: {
  clientId: string
  engagements: Pick<Engagement, "id" | "clientId" | "dailyRate" | "startMonth" | "vatApplicable" | "amendments">[]
  timecards: Pick<Timecard, "engagementId" | "date" | "hours">[]
  invoices: Invoice[]
  /** "YYYY-MM-DD": its month is the current month. */
  today: string
}): ClientBilling {
  const { clientId, engagements, today } = input
  const currentMonth = today.slice(0, 7)
  // Closed contracts included: their hours are still history.
  const own = engagements.filter((e) => e.clientId === clientId)
  const ownIds = new Set(own.map((e) => e.id))
  const vatIds = new Set(own.filter((e) => e.vatApplicable).map((e) => e.id))

  // month → contract → Σ hours
  const hoursByMonth = new Map<string, Map<string, number>>()
  for (const t of input.timecards) {
    if (!ownIds.has(t.engagementId) || t.date > today) continue
    // Dates are "YYYY-MM-DD" strings, so this month key cannot drift a timezone.
    const ym = t.date.slice(0, 7)
    const byContract = hoursByMonth.get(ym) ?? new Map<string, number>()
    byContract.set(t.engagementId, (byContract.get(t.engagementId) ?? 0) + t.hours)
    hoursByMonth.set(ym, byContract)
  }

  // Every month with hours is tracked: none is before the first, or after today.
  // Rounded per contract, then added: rates differ, and the lines must add up to the month.
  const linesByMonth = new Map<string, BillingLine[]>()
  for (const [ym, byContract] of hoursByMonth) {
    const lines: BillingLine[] = []
    for (const e of own) {
      const h = byContract.get(e.id)
      if (h === undefined) continue
      const hours = round2(h)
      const dailyRate = rateAt(e, ym)
      lines.push({ engagementId: e.id, hours, dailyRate, logged: round2(hoursToDays(hours) * dailyRate) })
    }
    linesByMonth.set(ym, lines)
  }
  const loggedIn = (ym: string) => round2((linesByMonth.get(ym) ?? []).reduce((sum, l) => sum + l.logged, 0))

  // month → each invoice's share of it; a single-month invoice is one share of its whole amount.
  const sharesByMonth = new Map<string, { invoice: Invoice; share: number }[]>()
  const invoices = input.invoices
    .filter((i) => invoiceClientId(i, engagements) === clientId)
    .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
  for (const invoice of invoices) {
    const period = periodMonths(invoice)
    const even = invoice.amount / period.length
    // Only a closed month's value is final: the current month and later each take an even
    // share, so an invoice in advance never piles onto the closed months and covers older ones.
    const weights = period.map((ym) => (ym < currentMonth ? loggedIn(ym) : null))
    const closed = weights.filter((w) => w !== null)
    const total = closed.reduce((sum, w) => sum + w, 0)
    let rest = invoice.amount
    period.forEach((ym, k) => {
      const w = weights[k]
      // The last month takes the remainder, so the shares add up to the amount exactly.
      const share =
        k === period.length - 1
          ? round2(rest)
          : round2(w === null || total === 0 ? even : (even * closed.length * w) / total)
      rest -= share
      sharesByMonth.set(ym, [...(sharesByMonth.get(ym) ?? []), { invoice, share }])
    })
  }

  const loggedSince = [...hoursByMonth.keys()].sort()[0] ?? null
  // Running before the first timecard: that month's invoice also pays days nobody logged.
  const startedEarlier =
    loggedSince !== null && own.some((e) => e.startMonth === null || e.startMonth < loggedSince)

  const months = [...new Set([...hoursByMonth.keys(), ...sharesByMonth.keys()])]
    .sort()
    .reverse()
    .map((yearMonth): BillingMonth => {
      const tracked = loggedSince !== null && loggedSince <= yearMonth && yearMonth <= currentMonth
      const contracts = linesByMonth.get(yearMonth) ?? []
      const vatLogged = contracts.reduce((sum, l) => (vatIds.has(l.engagementId) ? sum + l.logged : sum), 0)
      const hours = tracked ? round2(contracts.reduce((sum, l) => sum + l.hours, 0)) : null
      const logged = tracked ? loggedIn(yearMonth) : null
      const shares = sharesByMonth.get(yearMonth) ?? []
      const monthInvoices = shares.map((s) => s.invoice)
      const invoiced = round2(shares.reduce((sum, s) => sum + s.share, 0))
      const left = logged === null ? null : round2(logged - invoiced)
      const partlyLogged = startedEarlier && yearMonth === loggedSince && left !== null && left < 0
      return {
        yearMonth,
        hours,
        logged,
        contracts,
        // Rounded like logged, so a client whose contracts all carry VAT reads exactly 1.
        vatShare: logged ? round2(vatLogged) / logged : 0,
        invoiced,
        invoices: monthInvoices,
        left,
        unbilled: 0,
        provisional: 0,
        covering: [],
        partlyLogged,
      }
    })

  if (loggedSince === null) {
    return { clientId, months, loggedSince, toInvoice: null, thisMonth: null, thisMonthHours: null }
  }

  // Oldest first: a month ahead covers the oldest open months, and what it has
  // left over covers the next ones (an invoice in advance).
  let ahead = 0
  const open: BillingMonth[] = []
  for (const m of [...months].reverse()) {
    if (m.left === null || m.yearMonth >= currentMonth || m.partlyLogged) continue
    if (m.left > 0) {
      const covered = Math.min(ahead, m.left)
      ahead = round2(ahead - covered)
      m.unbilled = round2(m.left - covered)
      open.push(m)
    } else {
      ahead = round2(ahead - m.left)
      for (const o of open) {
        const covered = Math.min(ahead, o.unbilled)
        o.unbilled = round2(o.unbilled - covered)
        ahead = round2(ahead - covered)
      }
    }
  }

  // What each running invoice can still move back is one amount for all its months: what passes it is worked and
  // covered by nothing, so it is told now. Newest first, so that is told on the oldest, the month to invoice first.
  const movable = new Map(invoices.filter((i) => i.yearMonth >= currentMonth).map((i) => [i, movableOf(i, currentMonth)]))
  // And no more than the months not ended hold net: a credit note on them gives less back, and what this month has
  // logged already keeps its part. Nor more than all of them can move together, credit notes off: one that shares
  // only some of the ended months still counts against the rest.
  // ponytail: what moves back onto a partly logged first month pays no other, yet counts here; with a credit note that
  // part is told when the period ends. Take that month's surplus off the limit if it ever shows.
  const runsTo = [...movable.keys()].filter((i) => i.amount > 0 && periodMonths(i)[0] < currentMonth).map((i) => i.yearMonth).sort().at(-1) ?? ""
  const held = months.filter((m) => m.yearMonth >= currentMonth && m.yearMonth <= runsTo)
  const together = [...movable].reduce((sum, [i, x]) => (periodMonths(i)[0] < currentMonth ? sum + x : sum), 0)
  let limit = Math.max(0, Math.min(together, held.reduce((sum, m) => sum + m.invoiced, 0) - (held.find((m) => m.yearMonth === currentMonth)?.logged ?? 0)))
  for (const m of [...open].reverse()) {
    // The invoice that starts latest gives first: an older month can take only from one that reaches it.
    const running = m.invoices.filter((i) => movable.has(i)).sort((a, b) => periodMonths(b)[0].localeCompare(periodMonths(a)[0]))
    // A running credit note takes its own share off.
    const room = Math.max(0, Math.min(limit, running.reduce((sum, i) => sum + movable.get(i)!, 0)))
    const told = round2(m.unbilled - room)
    // A cent is the shares' rounding, not work left over.
    const provisional = told <= 0.01 ? m.unbilled : round2(room)
    if (provisional <= 0) continue
    const covering: Invoice[] = []
    let rest = provisional
    for (const i of running) {
      const part = Math.min(rest, movable.get(i)!)
      if (part < 0.005) continue
      covering.push(i)
      movable.set(i, movable.get(i)! - part)
      rest -= part
    }
    limit -= provisional
    if (covering.length === 0) continue
    Object.assign(m, { provisional, covering, unbilled: round2(m.unbilled - provisional) })
  }

  const current = months.find((m) => m.yearMonth === currentMonth)
  return {
    clientId,
    months,
    loggedSince,
    toInvoice: round2(months.reduce((sum, m) => sum + m.unbilled, 0) - ahead),
    thisMonth: current?.logged ?? 0,
    thisMonthHours: current?.hours ?? 0,
  }
}

/** The most a running invoice can move back: the months not ended yet each hold an even share, and if they log nothing it all comes back. */
function movableOf(invoice: Invoice, currentMonth: string): number {
  const period = periodMonths(invoice)
  return (invoice.amount * period.filter((ym) => ym >= currentMonth).length) / period.length
}

/** What is provisional over these months, and the invoices it is to come from, once each. */
export function provisionalOf(months: { provisional: number; covering: Invoice[] }[]): { amount: number; covering: Invoice[] } {
  return {
    amount: round2(months.reduce((sum, m) => sum + m.provisional, 0)),
    covering: [...new Set(months.flatMap((m) => m.covering))],
  }
}

/**
 * Each invoice's share of each month it covers: the net as clientBilling splits it
 * (by the value of the hours logged in each ended month, evenly with none; an even
 * share for the current month and later ones), evenly when no client is known; the
 * VAT in the net's proportion, to the cent, the remainder on the last month whose
 * net share isn't 0 (on the last month when all are), so a €0 month has no VAT.
 * Timecards are only read for an invoice covering several months.
 */
export function invoiceShares(input: Omit<Parameters<typeof clientBilling>[0], "clientId">) {
  const { engagements, timecards, today } = input
  return input.invoices.flatMap((invoice) => {
    const period = periodMonths(invoice)
    if (period.length === 1) return [{ invoice, yearMonth: invoice.yearMonth, amount: invoice.amount, vat: invoice.vat }]
    const clientId = invoiceClientId(invoice, engagements)
    // An invoice's share of each month depends on the hours alone, so it can be read on its own.
    const byMonth =
      clientId === null
        ? null
        : new Map(clientBilling({ clientId, engagements, timecards, invoices: [invoice], today }).months.map((m) => [m.yearMonth, m.invoiced]))
    let rest = invoice.amount
    const amounts = period.map((yearMonth, k) => {
      const amount = byMonth ? byMonth.get(yearMonth)! : round2(k === period.length - 1 ? rest : invoice.amount / period.length)
      rest -= amount
      return amount
    })
    const lastWithNet = amounts.findLastIndex((a) => a !== 0)
    const remainderAt = lastWithNet === -1 ? period.length - 1 : lastWithNet
    const vats = amounts.map((amount, k) =>
      k === remainderAt ? 0 : round2(invoice.amount === 0 ? invoice.vat / period.length : (invoice.vat * amount) / invoice.amount)
    )
    vats[remainderAt] = round2(vats.reduce((left, v) => left - v, invoice.vat))
    return period.map((yearMonth, k) => ({ invoice, yearMonth, amount: amounts[k], vat: vats[k] }))
  })
}

/** "5/2026 (Oct–Dec 2026), 6/2026 (Dec 2026)". */
export function coveringLabel(invoices: Invoice[]): string {
  return invoices.map((i) => `${i.number} (${invoicePeriodLabel(i)})`).join(", ")
}

/** The last month these running invoices cover, when a provisional amount turns final. */
export function coveredUntil(invoices: Invoice[]): string {
  return invoices.map((i) => i.yearMonth).sort().at(-1)!
}

/**
 * What is left to invoice of the month being worked: its logged value less what its invoices
 * cover, never below 0. covered: an invoice is on the month and leaves nothing, so none is offered.
 * An invoice over several months leaves nothing until the month ends: its share is only an even
 * one until then. One a credit note cancels covers nothing.
 * The month is still "so far": thisMonth stays the logged value.
 */
export function monthInProgress(billing: ClientBilling, currentMonth: string): { left: number; covered: boolean } {
  const month = billing.months.find((m) => m.yearMonth === currentMonth)
  if (!month || month.left === null) return { left: 0, covered: false }
  const invoiced = month.invoiced > 0
  const left = invoiced && month.invoices.some((i) => periodMonths(i).length > 1) ? 0 : Math.max(0, month.left)
  return { left, covered: invoiced && left === 0 }
}

/**
 * How far an invoice is from the hours of the months it covers: `more` past them,
 * `less` short of them; only a positive one says anything. The invoice form and
 * create_invoice both ask here.
 * `base` is the billing WITHOUT this invoice, `alone` the billing of this one by
 * itself; `net` its amount before VAT, null while there is none.
 */
export function againstHours(input: {
  base: ClientBilling
  alone: ClientBilling | null
  from: string
  to: string
  net: number | null
  credit: boolean
  today: string
}): { more: number; less: number } {
  const { base, alone, from, to, net, credit } = input
  if (credit || !net) return { more: 0, less: 0 }
  // `+ 0` turns -0 into 0.
  const cents = (n: number) => Math.round(n * 100) / 100 + 0
  const currentMonth = input.today.slice(0, 7)
  const covered = periodMonths({ fromMonth: from, yearMonth: to })
  const suggested = rangeSuggestion(base, from, to).amount
  const worked = base.months.find((m) => m.yearMonth === currentMonth && covered.includes(currentMonth))?.hours ?? 0
  const inProgress = suggested === 0 && worked > 0
  // Worked and not to invoice yet: an amount up to here is not beyond the hours.
  const upToHours = cents(suggested + provisionalOf(base.months.filter((m) => covered.includes(m.yearMonth))).amount)
  // Ended months and one still running: what stays depends on how it spreads, so only
  // what its share of the ended months passes their hours by is certain.
  if (from < currentMonth && to >= currentMonth) {
    const endedShare = (alone?.months ?? []).reduce((sum, m) => sum + (covered.includes(m.yearMonth) && m.yearMonth < currentMonth ? m.invoiced : 0), 0)
    return { more: cents(endedShare - upToHours), less: 0 }
  }
  return {
    more: cents(net - (inProgress ? monthInProgress(base, currentMonth).left : upToHours)),
    less: inProgress ? 0 : cents(suggested - net),
  }
}

// ─── Billing by contract: a client's invoices split over its contracts ──────

export type ContractBilling = {
  /**
   * Month → the contract's share of that month's invoiced, and of what it still holds to invoice.
   * `clientUnbilled` is the whole client's, which is what an invoice for the month starts from.
   */
  months: Map<string, { invoiced: number; unbilled: number; clientUnbilled: number; provisional: number; covering: Invoice[] }>
  /** What the client still has to invoice in months no contract takes (a credit note there): the whole client's. */
  unassigned: number
  /** The invoices with a share on the contract, newest period first: `part` is this contract's net share. */
  bills: { invoice: Invoice; part: number }[]
}

/**
 * One contract's part of its client's billing. Invoices bill the client, not a contract, so an ended month's
 * figure goes to the contracts by what each logged in it; with no hours, by the value planned (days at that
 * month's rate). The month under way and later ones go by the value planned first, as their hours are still
 * coming in; then by what is logged. With
 * neither, evenly between them. Only the contracts running that month share it, plus, by logged hours, any
 * that logged in it outside its dates. The parts add up to clientBilling's to the cent (the last contract of
 * a month takes the remainder) for every month some contract runs or logged in; a month none does belongs
 * to no contract and stays on the client only.
 */
export function contractBilling(input: {
  engagement: Pick<Engagement, "id" | "clientId">
  engagements: (Parameters<typeof clientBilling>[0]["engagements"][number] & Pick<Engagement, "endMonth" | "isActive">)[]
  timecards: Parameters<typeof clientBilling>[0]["timecards"]
  invoices: Invoice[]
  /** A contract's planned days in a month. */
  planned: (engagementId: string, yearMonth: string) => number
  today: string
}): ContractBilling {
  const { engagements, timecards, today, planned } = input
  const { id, clientId } = input.engagement
  const own = input.engagements.filter((e) => e.clientId === clientId)
  const invoices = input.invoices.filter((i) => invoiceClientId(i, engagements) === clientId)
  const billing = clientBilling({ clientId, engagements, timecards, invoices, today })
  const lines = new Map(billing.months.map((m) => [m.yearMonth, m.contracts]))

  /** The contracts a month is split between, with their weights: empty when none takes it. */
  const takers = (yearMonth: string): [string, number][] => {
    const candidates = own.filter((e) => !neverRan(e) && (e.startMonth === null || e.startMonth <= yearMonth) && (e.endMonth === null || e.endMonth >= yearMonth))
    const logged = (lines.get(yearMonth) ?? []).map((l): [string, number] => [l.engagementId, l.logged])
    const plan = candidates.map((e): [string, number] => [e.id, planned(e.id, yearMonth) * rateAt(e, yearMonth)])
    const weights = [
      ...(yearMonth < today.slice(0, 7) ? [logged, plan] : [plan, logged]),
      candidates.map((e): [string, number] => [e.id, 1]),
    ]
    return weights.map((w) => w.filter(([, x]) => x > 0)).find((w) => w.length > 0) ?? []
  }

  /** This contract's share of `amount` of a month. */
  const share = (amount: number, yearMonth: string): number => {
    const pick = takers(yearMonth)
    const worth = pick.reduce((s, [, x]) => s + x, 0)
    let rest = amount
    for (let k = 0; k < pick.length; k++) {
      const part = k === pick.length - 1 ? round2(rest) : round2((amount * pick[k][1]) / worth)
      if (pick[k][0] === id) return part
      rest -= part
    }
    return 0
  }

  const months: ContractBilling["months"] = new Map()
  const at = (yearMonth: string) => {
    const m = months.get(yearMonth) ?? { invoiced: 0, unbilled: 0, clientUnbilled: 0, provisional: 0, covering: [] }
    months.set(yearMonth, m)
    return m
  }
  let unassigned = 0
  for (const m of billing.months) {
    if (m.unbilled > 0 && takers(m.yearMonth).length === 0) unassigned = round2(unassigned + m.unbilled)
    if (m.unbilled > 0) Object.assign(at(m.yearMonth), { unbilled: share(m.unbilled, m.yearMonth), clientUnbilled: m.unbilled })
    const provisional = m.provisional > 0 ? share(m.provisional, m.yearMonth) : 0
    if (provisional > 0) Object.assign(at(m.yearMonth), { provisional, covering: m.covering })
  }
  const bills: ContractBilling["bills"] = []
  for (const invoice of [...invoices].sort((a, b) => b.yearMonth.localeCompare(a.yearMonth) || b.createdAt.getTime() - a.createdAt.getTime())) {
    // An invoice's share of each month depends on the hours alone, so it can be read on its own.
    let part = 0
    for (const m of clientBilling({ clientId, engagements, timecards, invoices: [invoice], today }).months) {
      if (m.invoices.length === 0) continue
      const mine = share(m.invoiced, m.yearMonth)
      at(m.yearMonth).invoiced = round2(at(m.yearMonth).invoiced + mine)
      part = round2(part + mine)
    }
    if (part !== 0) bills.push({ invoice, part })
  }
  return { months, unassigned, bills }
}

// ─── Amendment effects: what an amendment changes, before it is saved ───────

export type AmendmentEffects = {
  /**
   * Invoiced months whose price for this contract moves, oldest first, invoiced ahead
   * included. invoiced is the month's figure before the change; delta what this
   * contract's days there move: the hours worked, else the days planned.
   */
  invoicedRepriced: { yearMonth: string; invoiced: number; delta: number }[]
  /** How toInvoice moves: positive = a top-up to invoice, negative = invoiced ahead, a credit note. */
  toInvoiceDelta: number
  /** How what running invoices can still cover moves, when it does: not to invoice until their period ends. */
  provisionalDelta?: number
  /** Months from the current one to the end the budget still caps. Only when the end or the days change. */
  cappedAhead: string[]
  /** Months before `from` with more hours logged than the plan bills. Only when days are added. */
  cappedWithHours: { yearMonth: string; hours: number; billableDays: number }[]
  /** Budget left after the end month, which the Plan never bills. Only when the end or the days change. */
  daysLeftAtEnd: number
  /** Stored 0 rows the new end now covers: they stay 0. */
  zeroRowsInExtension: string[]
  /** Months already past that an extension now plans by default, with no stored row: nobody may have worked them. */
  pastMonthsPlanned: { yearMonth: string; days: number; value: number }[]
  /** Ready sentences for the reply and the dialog, the repriced months first. */
  warnings: string[]
}

/** Sorted "YYYY-MM"s as words: a run as a range ("Mar 2026–Sep 2026"), a list with holes month by month. */
export function monthRun(list: string[]): string {
  const mon = (ym: string) => formatYearMonth(ym, "MMM yyyy")
  return monthsFrom(list[0], list.length).at(-1) === list.at(-1)
    ? `${mon(list[0])}${list.length > 1 ? `–${mon(list[list.length - 1])}` : ""}`
    : list.map(mon).join(", ")
}

/**
 * What changing a contract from `before` to `after` does, from `from` on: a diff of
 * the client's billing and one walk of the contract, never an input to the numbers.
 * Remove passes them the other way round. `engagements` is every contract, as
 * clientBilling takes them; `allocations` every row, as the walk burns from the start.
 */
export function amendmentEffects(input: {
  before: Engagement
  after: Engagement
  from: string
  engagements: Engagement[]
  allocations: Allocation[]
  timecards: Pick<Timecard, "engagementId" | "date" | "hours">[]
  invoices: Invoice[]
  today: string
  /** The dialog's: the warnings in the app's words and language. Without it they are chat's. */
  t?: Translator
}): AmendmentEffects {
  const { before, after, from, today, t } = input
  const s = t ? say(t) : null
  const currentMonth = today.slice(0, 7)
  const mon = (ym: string) => formatYearMonth(ym, "MMM yyyy")
  const months = monthRun
  const bill = (e: Engagement) =>
    clientBilling({
      clientId: e.clientId,
      engagements: [...input.engagements.filter((x) => x.id !== e.id), e],
      timecards: input.timecards,
      invoices: input.invoices,
      today,
    })
  const was = bill(before)
  const now = bill(after)
  const provisionalDelta = round2(provisionalOf(now.months).amount - provisionalOf(was.months).amount)
  const end = after.endMonth
  // One walk from this month to the end, or to a month invoiced further ahead, the lead
  // from the contract's start included.
  const reach = [end, now.months[0]?.yearMonth].filter((m): m is string => !!m).sort().at(-1)
  const span = reach && reach > currentMonth ? differenceInCalendarMonths(parseYearMonth(reach), parseYearMonth(currentMonth)) + 1 : 1
  const unit = contractUnit(after)
  const cells = walkGrid({
    sources: toRevenueSources({ engagements: [after], opportunities: [], clients: [], scenario: "committed" }),
    allocations: input.allocations,
    fromMonth: currentMonth,
    months: span,
  })
  const hours = new Map<string, number>()
  for (const t of input.timecards) {
    if (t.engagementId === after.id && t.date <= today) hours.set(t.date.slice(0, 7), (hours.get(t.date.slice(0, 7)) ?? 0) + t.hours)
  }

  // A month is repriced when it holds an invoice and this contract's rate there moves,
  // whether or not hours are logged yet: an invoice in advance asks first too. Only this
  // contract's days count, so a multi-month invoice whose shares rebalance, or another
  // contract's hours, never read as repriced.
  const invoicedWas = new Map(was.months.map((m) => [m.yearMonth, m.invoiced]))
  const repriced = now.months
    .filter((m) => m.invoices.length > 0 && rateAt(before, m.yearMonth) !== rateAt(after, m.yearMonth))
    .reverse()
    .flatMap((m) => {
      const worked = round2(hours.get(m.yearMonth) ?? 0)
      // A closed month this contract never worked bills nothing at either rate.
      if (worked === 0 && m.yearMonth < currentMonth) return []
      const rateWas = rateAt(before, m.yearMonth)
      const rate = rateAt(after, m.yearMonth)
      const dayCount = worked > 0 ? hoursToDays(worked) : (cells.find((c) => c.yearMonth === m.yearMonth)?.billableDays ?? 0)
      const delta = round2(round2(dayCount * rate) - round2(dayCount * rateWas))
      return [{ m, worked: worked > 0, rateWas, rate, dayCount, delta, invoiced: invoicedWas.get(m.yearMonth) ?? m.invoiced }]
    })
  const invoicedRepriced = repriced.map(({ m, invoiced, delta }) => ({ yearMonth: m.yearMonth, invoiced, delta }))
  // The € difference, and what it asks for by where the month lands: undoing a rise is
  // "settled", never a credit note.
  const warnings = repriced.map(({ m, worked, rateWas, rate, dayCount, delta, invoiced }) => {
    const period = m.invoices.find((i) => periodMonths(i).length > 1)
    const ahead = worked ? "no" : "yes"
    const was$ = unit === "hour" ? rateIn(rateWas, unit) : eurShort(rateWas)
    const head = s
      ? period
        ? s("amend.warning.headPeriod", { month: mon(m.yearMonth), ahead, months: months(periodMonths(period)), amount: eurShort(period.amount) })
        : s("amend.warning.headAt", { month: mon(m.yearMonth), ahead, amount: eurShort(invoiced) })
      : `${mon(m.yearMonth)} is invoiced${worked ? "" : " ahead"} ` +
        (period ? `with ${months(periodMonths(period))} (${eurShort(period.amount)})` : `at ${eurShort(invoiced)}`)
    const at = s ? s("amend.warning.at", { rate: rateIn(rate, unit), was: was$ }) : `at ${rateIn(rate, unit)} instead of ${was$}`
    if (!worked) {
      if (dayCount > 0) {
        return s
          ? s("amend.warning.planned", { head, at, qty: countIn(round2(dayCount), unit), amount: eurShort(Math.abs(delta)), dir: delta > 0 ? "more" : "less" })
          : `${head}, with no hours on this contract yet: ${at} its ${countIn(round2(dayCount), unit)} planned come to ` +
              `${eurShort(Math.abs(delta))} ${delta > 0 ? "more, a top-up" : "less, a credit note"} once worked.`
      }
      return s
        ? s("amend.warning.unplanned", { head, unit, noun: unitNoun(unit), at })
        : `${head}, with no hours or planned ${unitNoun(unit)} on this contract yet: its hours will be priced ${at}.`
    }
    const rest = m.left ?? 0
    // A cut that leaves what is to invoice alone comes off the provisional part.
    const wasIn = was.months.find((x) => x.yearMonth === m.yearMonth)
    const offProvisional = !!wasIn && m.provisional < wasIn.provisional && m.unbilled >= wasIn.unbilled
    const change = s
      ? delta > 0
        ? rest > 0
          ? s("amend.warning.topUp", { amount: eurShort(delta) })
          : s("amend.warning.lessAhead", { amount: eurShort(delta) })
        : rest < 0
          ? s("amend.warning.credit", { amount: eurShort(-delta), rest: eurShort(-rest) })
          : s(offProvisional ? "amend.warning.lessProvisional" : "amend.warning.less", { amount: eurShort(-delta) })
      : delta > 0
        ? rest > 0
          ? `${eurShort(delta)} more to invoice (a top-up)`
          : `${eurShort(delta)} less invoiced ahead`
        : rest < 0
          ? `${eurShort(-delta)} less, so ${eurShort(-rest)} reads as invoiced ahead: issue a credit note, or it comes off your next invoice suggestion`
          : `${eurShort(-delta)} less ${offProvisional ? "provisional" : "to invoice"}`
    // Under a running invoice part of the month is not to invoice yet, the rise first of all.
    const until = m.provisional > 0 ? { amount: eurShort(m.provisional), runsTo: mon(coveredUntil(m.covering)) } : null
    const later = !until ? "" : s ? s("amend.warning.provisional", until) : `, with ${until.amount} of the month provisional until ${until.runsTo} ends`
    return s
      ? s("amend.warning.worked", { head, qty: countIn(round2(dayCount), unit), at, change: `${change}${later}`, settled: rest === 0 ? "yes" : "no" })
      : `${head}; this contract's ${countIn(round2(dayCount), unit)} there ${at}: ${change}${later}${rest === 0 ? ": it is settled" : ""}.`
  })

  const daysBefore = contractDays(before)
  const daysAfter = contractDays(after)
  const reshaped = before.endMonth !== after.endMonth || daysBefore !== daysAfter
  const cappedWithHours =
    daysAfter !== null && daysBefore !== null && daysAfter > daysBefore
      ? cells
          .filter((c) => c.yearMonth < from && c.capped && hoursToDays(hours.get(c.yearMonth) ?? 0) > c.billableDays)
          .map((c) => ({ yearMonth: c.yearMonth, hours: round2(hours.get(c.yearMonth) ?? 0), billableDays: c.billableDays }))
      : []
  if (cappedWithHours.length > 0) {
    warnings.push(
      s
        ? s("amend.warning.cappedHours", {
            list: cappedWithHours
              .map((c) => s("amend.warning.cappedItem", { month: mon(c.yearMonth), hours: c.hours, qty: countIn(c.billableDays, unit) }))
              .join(", "),
            unit,
            n: cappedWithHours.length,
            month: mon(cappedWithHours[0].yearMonth),
          })
        : cappedWithHours.map((c) => `${mon(c.yearMonth)} has ${c.hours} h logged but plans ${countIn(c.billableDays, unit)}`).join(", ") +
          `: if the added ${unitNoun(unit)} cover ${cappedWithHours.length > 1 ? "them" : "it"}, date the amendment from ${cappedWithHours[0].yearMonth}.`,
    )
  }

  const cappedAhead =
    reshaped && end ? cells.filter((c) => c.yearMonth >= currentMonth && c.yearMonth <= end && c.capped).map((c) => c.yearMonth) : []
  if (cappedAhead.length > 0) {
    warnings.push(
      s
        ? s("amend.warning.cappedAhead", { months: months(cappedAhead), n: cappedAhead.length, unit, first: mon(cappedAhead[0]) })
        : `The budget runs out before the end: ${months(cappedAhead)} ${cappedAhead.length > 1 ? "stay" : "stays"} capped. ` +
          `Add ${unitNoun(unit)} from ${cappedAhead[0]} if the contract includes them.`,
    )
  }
  const endCell = end ? cells.find((c) => c.yearMonth === end) : undefined
  const daysLeftAtEnd = reshaped && endCell && Number.isFinite(endCell.remainingDays) ? round2(endCell.remainingDays) : 0
  if (endCell && daysLeftAtEnd > 0) {
    warnings.push(
      s
        ? s("amend.warning.daysLeft", { qty: countIn(daysLeftAtEnd, unit), n: inContractUnit(daysLeftAtEnd, unit), month: mon(endCell.yearMonth), unit })
        : `${countIn(daysLeftAtEnd, unit)} of the budget ${inContractUnit(daysLeftAtEnd, unit) === 1 ? "is" : "are"} not billed by the Plan by ${mon(endCell.yearMonth)}, ` +
          `the last month. Extend the end, or plan more ${unitNoun(unit)} in the months before it.`,
    )
  }
  const oldEnd = before.endMonth
  const zeroRowsInExtension =
    end && oldEnd && end > oldEnd
      ? input.allocations
          .filter((a) => a.engagementId === after.id && a.days === 0 && a.yearMonth > oldEnd && a.yearMonth <= end)
          .map((a) => a.yearMonth)
          .sort()
      : []
  if (zeroRowsInExtension.length > 0) {
    warnings.push(
      s
        ? s("amend.warning.zeroRows", { months: zeroRowsInExtension.map(mon).join(", "), n: zeroRowsInExtension.length, unit })
        : `${zeroRowsInExtension.map(mon).join(", ")} ${zeroRowsInExtension.length > 1 ? "hold" : "holds"} 0 ${unitNoun(unit)} in the Plan, ` +
          `so the extension bills nothing there: set their ${unitNoun(unit)} in the Plan.`,
    )
  }

  // An extension dated before this month fills months already past with the default days:
  // revenue for months nobody may have worked, so it is named with its value.
  const storedMonths = new Set(input.allocations.filter((a) => a.engagementId === after.id).map((a) => a.yearMonth))
  const pastMonthsPlanned =
    end && oldEnd && end > oldEnd
      ? cells
          .filter((c) => c.yearMonth > oldEnd && c.yearMonth < currentMonth && c.billableDays > 0 && !storedMonths.has(c.yearMonth))
          .map((c) => ({ yearMonth: c.yearMonth, days: c.billableDays, value: round2(c.billableDays * c.dailyRate) }))
      : []
  if (pastMonthsPlanned.length > 0) {
    const many = pastMonthsPlanned.length > 1
    const planned = countIn(round2(pastMonthsPlanned.reduce((sum, c) => sum + c.days, 0)), unit)
    const worth = eurShort(round2(pastMonthsPlanned.reduce((sum, c) => sum + c.value, 0)))
    warnings.push(
      s
        ? s("amend.warning.pastMonths", { months: months(pastMonthsPlanned.map((c) => c.yearMonth)), n: pastMonthsPlanned.length, qty: planned, amount: worth })
        : `${months(pastMonthsPlanned.map((c) => c.yearMonth))} ${many ? "are past and now plan" : "is past and now plans"} ` +
          `${planned} by default (${worth}) in the Plan: ` +
          `if no work happened there, set ${many ? "them" : "it"} to 0 in the Plan, or make the renewal a new contract.`,
    )
  }

  return {
    invoicedRepriced,
    toInvoiceDelta: round2((now.toInvoice ?? 0) - (was.toInvoice ?? 0)),
    // A rise under a running invoice is still a top-up, told once its period ends.
    ...(provisionalDelta !== 0 && { provisionalDelta }),
    cappedAhead,
    cappedWithHours,
    daysLeftAtEnd,
    zeroRowsInExtension,
    pastMonthsPlanned,
    warnings,
  }
}

export type PlannedMonth = { yearMonth: string; days: number; value: number }

/**
 * The plan's billable days from currentMonth for `months` more months, burned
 * from the contract's start like the Clients card's "runs out" date. From allocations
 * only, never hours: always shown as "planned".
 */
export function plannedBilling(input: {
  engagement: Engagement
  allocations: Allocation[]
  currentMonth: string
  months: number
}): PlannedMonth[] {
  return resolveAllocationGrid({
    sources: toRevenueSources({
      engagements: [input.engagement],
      opportunities: [],
      clients: [],
      scenario: "committed",
    }),
    allocations: input.allocations,
    fromMonth: input.currentMonth,
    months: input.months + 1,
  })
    .filter((c) => c.billableDays > 0)
    .map((c) => ({ yearMonth: c.yearMonth, days: c.billableDays, value: round2(c.billableDays * c.dailyRate) }))
}

/**
 * Net invoiced per accrual month, 0-filled. Fed the billing months
 * ({yearMonth, amount: invoiced}), so an invoice covering several months draws
 * its shares, the way the rows reconcile. A month netted negative by a credit
 * note stays negative.
 */
export function invoicedByMonth(
  invoices: Pick<Invoice, "yearMonth" | "amount">[],
  months: string[],
): { yearMonth: string; amount: number }[] {
  return months.map((yearMonth) => ({
    yearMonth,
    amount: round2(invoices.reduce((sum, i) => (i.yearMonth === yearMonth ? sum + i.amount : sum), 0)),
  }))
}

// ─── Suggestions: what Record Invoice and get_unbilled propose ──────────────

/** One invoice the hours propose. Computed, never stored: the suggestion is the draft. */
export type InvoiceSuggestion = {
  clientId: string
  /** null = a single month. */
  fromMonth: string | null
  yearMonth: string
  /** Every month it covers, oldest first. One with no hours takes no share. */
  months: string[]
  hours: number
  /** Net: Σ unbilled of its months. */
  amount: number
  /** Σ suggestedVat month by month, so it matches get_unbilled's months to the cent. */
  vat: number
}

/**
 * What fromMonth..yearMonth leaves to invoice: net (Σ unbilled), VAT month by
 * month, and the VAT-liable share for an amount typed instead. The share weighs
 * by unbilled, then by logged, then the customer's contracts (1 when every one
 * carries VAT, else 0) for months with no hours.
 */
export function rangeSuggestion(
  billing: ClientBilling,
  fromMonth: string,
  yearMonth: string,
  engagements: Pick<Engagement, "clientId" | "vatApplicable">[] = [],
): { months: string[]; hours: number; logged: number; amount: number; vat: number; vatShare: number } {
  const months = periodMonths({ fromMonth, yearMonth })
  const rows = billing.months.filter((m) => months.includes(m.yearMonth))
  const sum = (f: (m: BillingMonth) => number) => round2(rows.reduce((s, m) => s + f(m), 0))
  const amount = sum((m) => m.unbilled)
  const logged = sum((m) => m.logged ?? 0)
  const own = engagements.filter((e) => e.clientId === billing.clientId)
  const vatShare =
    amount > 0
      ? sum((m) => m.unbilled * m.vatShare) / amount
      : logged > 0
        ? sum((m) => (m.logged ?? 0) * m.vatShare) / logged
        : own.length > 0 && own.every((e) => e.vatApplicable)
          ? 1
          : 0
  return {
    months,
    hours: sum((m) => m.hours ?? 0),
    logged,
    amount,
    vat: sum((m) => suggestedVat(m.unbilled, m.vatShare)),
    vatShare,
  }
}

/**
 * The invoices the hours propose, oldest first. Consecutive fully open months
 * (unbilled = logged: nothing invoiced, nothing covered by an advance) join one,
 * up to 12 months; a month with no row (no hours, no invoice) takes no share of
 * the spread, so it never breaks a run. Any other month with something unbilled
 * is its own: spread by hours, a longer invoice would land part of itself on a
 * month already paid for. They add up to max(0, toInvoice).
 */
export function invoiceSuggestions(billing: ClientBilling): InvoiceSuggestion[] {
  const runs: { from: string; to: string }[] = []
  let open: { from: string; to: string } | null = null
  for (const m of [...billing.months].reverse()) {
    const full = m.unbilled > 0 && m.unbilled === m.logged
    if (full && open && invoicePeriodError(open.from, m.yearMonth) === null) {
      open.to = m.yearMonth
      continue
    }
    open = null
    if (m.unbilled <= 0) continue
    const run = { from: m.yearMonth, to: m.yearMonth }
    runs.push(run)
    if (full) open = run
  }
  return runs.map(({ from, to }) => {
    const { months, hours, amount, vat } = rangeSuggestion(billing, from, to)
    return { clientId: billing.clientId, fromMonth: from < to ? from : null, yearMonth: to, months, hours, amount, vat }
  })
}

/**
 * The invoice already holding `number`, trimmed and case-insensitive, `exceptId`
 * aside, of the same kind (`credit`: a credit note): Fatture in Cloud may number
 * credit notes on their own. The one duplicate rule: the sheet's form and MCP create/update_invoice.
 * `year` ("2027") keeps it to that year's invoices: numbering restarts each one.
 * An invoice records no issue date, so its year is that of the month it bills.
 */
export function invoiceNumberTaken<T extends Pick<Invoice, "id" | "number" | "amount"> & { yearMonth?: string }>(
  invoices: T[],
  number: string,
  credit: boolean,
  exceptId?: string,
  year?: string,
): T | undefined {
  const key = number.trim().toLowerCase()
  return invoices.find((i) => i.id !== exceptId && i.amount < 0 === credit && i.number.trim().toLowerCase() === key && (!year || i.yearMonth?.startsWith(year)))
}

const YEAR = "\u0000y"
const COUNTER = "\u0000n"

/**
 * "INV-2026-0014" → its series "INV-\0y-\0n", year "2026", counter 14, width 4.
 * The year is the first 4-digit 19xx/20xx run, the counter the first other run.
 * null without a counter.
 */
function numberParts(number: string) {
  const s = number.trim()
  const runs = [...s.matchAll(/\d+/g)]
  const year = runs.find((r) => /^(?:19|20)\d\d$/.test(r[0]))
  const counter = runs.find((r) => r !== year)
  if (!counter) return null
  let template = s
  // Right to left, so the first slot does not shift the second's index.
  for (const r of [year, counter].flatMap((r) => (r ? [r] : [])).sort((a, b) => (b.index ?? 0) - (a.index ?? 0))) {
    const at = r.index ?? 0
    template = template.slice(0, at) + (r === year ? YEAR : COUNTER) + template.slice(at + r[0].length)
  }
  return {
    template,
    year: year?.[0] ?? null,
    counter: Number(counter[0]),
    width: counter[0].startsWith("0") ? counter[0].length : 1,
  }
}

/**
 * The next number in the company-wide series: invoices, or credit notes when
 * `credit`. The latest number of the series (by createdAt) sets the pattern;
 * the highest counter with that pattern in today's year, plus 1, skipping any
 * number taken. A pattern with a year restarts at 1 in a new year. "" with no
 * history. `after` is the number it follows ("Next after 17/2026"): null when
 * the series restarts.
 *
 * ponytail: a 2-digit year ("FPR 12/26") reads as a suffix and never rolls over,
 * and a counter that is itself 20xx reads as a year. The duplicate check catches
 * the collisions; parse a configured pattern if either shows up.
 */
export function suggestedInvoiceNumber(
  invoices: Pick<Invoice, "id" | "number" | "amount" | "createdAt">[],
  { credit = false, today }: { credit?: boolean; today: string },
): { number: string; after: string | null } {
  const latest = invoices
    .filter((i) => i.amount < 0 === credit)
    .reduce<(typeof invoices)[number] | null>(
      (a, i) => (a === null || i.createdAt.getTime() > a.createdAt.getTime() ? i : a),
      null,
    )
  const series = latest && numberParts(latest.number)
  if (!series) return { number: "", after: null }
  const year = today.slice(0, 4)
  const same = invoices.flatMap((i) => {
    const p = numberParts(i.number)
    return p && p.template === series.template && (series.year === null || p.year === year)
      ? [{ counter: p.counter, number: i.number }]
      : []
  })
  const top = same.reduce<(typeof same)[number] | null>((a, c) => (a === null || c.counter > a.counter ? c : a), null)
  const make = (n: number) =>
    series.template.replace(YEAR, year).replace(COUNTER, String(n).padStart(series.width, "0"))
  let n = (top?.counter ?? 0) + 1
  while (invoiceNumberTaken(invoices, make(n), credit)) n++
  return { number: make(n), after: top?.number ?? null }
}

/** suggestedInvoiceNumber's number alone: what get_unbilled proposes. */
export function nextInvoiceNumber(
  invoices: Pick<Invoice, "id" | "number" | "amount" | "createdAt">[],
  options: { credit?: boolean; today: string },
): string {
  return suggestedInvoiceNumber(invoices, options).number
}

/**
 * The due date the customer's last terms give `yearMonth`: as many months after
 * it as its latest invoice's due date fell after that invoice's month, on the
 * month's last day when that one was, else the same day (clamped). A late
 * recording counts from last month, never from a month long gone. null with no
 * history or a date already past: the field stays empty, never made-up terms.
 *
 * ponytail: terms inferred from the last invoice; a paymentTermsDays on Client
 * if the guess proves wrong often.
 */
export function suggestedDueDate(
  customerInvoices: Pick<Invoice, "number" | "amount" | "yearMonth" | "dueDate" | "createdAt">[],
  yearMonth: string,
  today: string,
): { date: string; basis: string; terms: { number: string; due: Date; yearMonth: string } } | null {
  const prev = customerInvoices
    .filter((i) => i.amount > 0 && i.dueDate)
    .reduce<(typeof customerInvoices)[number] | null>(
      // Recorded in the same instant (an import): the later month is the newer terms.
      (a, i) =>
        a === null || (i.createdAt.getTime() - a.createdAt.getTime() || i.yearMonth.localeCompare(a.yearMonth)) > 0
          ? i
          : a,
      null,
    )
  if (!prev?.dueDate) return null
  const due = prev.dueDate
  const terms = differenceInCalendarMonths(due, parseYearMonth(prev.yearMonth))
  const lastMonth = format(addMonths(parseYearMonth(today.slice(0, 7)), -1), "yyyy-MM")
  const month = addMonths(parseYearMonth(yearMonth > lastMonth ? yearMonth : lastMonth), terms)
  const date = isoDate(
    isLastDayOfMonth(due) ? lastDayOfMonth(month) : setDate(month, Math.min(due.getDate(), getDaysInMonth(month))),
  )
  if (date < today) return null
  return {
    date,
    basis: `Same terms as ${prev.number} (due ${format(due, "d MMM")} for ${formatYearMonth(prev.yearMonth, "MMM")}).`,
    // What `basis` is made of, for a form that words it in the app's language.
    terms: { number: prev.number, due, yearMonth: prev.yearMonth },
  }
}

/**
 * `label` is the English wording the MCP and the exports use; `credit`, `at` (the day it names) and `thisYear` (that day falls
 * in the year of `today`, so it drops it) let a page word the same state in the app's language.
 */
export type InvoiceStatus = {
  tone: "due" | "overdue" | "paid" | "credit" | "unpaid"
  label: string
  credit: boolean
  at: Date | null
  thisYear: boolean
}

/** The one wording for an invoice's state: the table, the sheet header and the month rows. */
export function invoiceStatus(invoice: Invoice, today: Date = new Date()): InvoiceStatus {
  const day = (d: Date) => format(d, d.getFullYear() === today.getFullYear() ? "d MMM" : "d MMM yyyy")
  const at = (d: Date | null) => ({ at: d, thisYear: d !== null && d.getFullYear() === today.getFullYear() })
  if (invoice.amount < 0) {
    return invoice.paidDate
      ? { tone: "paid", label: `Credit note · settled ${day(invoice.paidDate)}`, credit: true, ...at(invoice.paidDate) }
      : { tone: "credit", label: "Credit note · open", credit: true, ...at(null) }
  }
  if (invoice.paidDate) return { tone: "paid", label: `Paid ${day(invoice.paidDate)}`, credit: false, ...at(invoice.paidDate) }
  if (!invoice.dueDate) return { tone: "unpaid", label: "Unpaid", credit: false, ...at(null) }
  if (isInvoiceOverdue(invoice, today)) return { tone: "overdue", label: `Overdue · due ${day(invoice.dueDate)}`, credit: false, ...at(invoice.dueDate) }
  return { tone: "due", label: `Unpaid · due ${day(invoice.dueDate)}`, credit: false, ...at(invoice.dueDate) }
}

/**
 * The customer's credit notes sharing a month with `invoice`, settled or not:
 * what already corrects it, so a new credit note offers only the rest. [] for
 * a credit note itself.
 */
export function creditsOn(
  invoice: Invoice,
  invoices: Invoice[],
  engagements: Pick<Engagement, "id" | "clientId">[],
): Invoice[] {
  const clientId = invoiceClientId(invoice, engagements)
  if (invoice.amount < 0 || clientId === null) return []
  const months = new Set(periodMonths(invoice))
  return invoices.filter(
    (c) =>
      c.amount < 0 && invoiceClientId(c, engagements) === clientId && periodMonths(c).some((m) => months.has(m)),
  )
}

/**
 * The unpaid ones of creditsOn: usually deducted from the invoice's payment,
 * so Mark Paid offers them ticked. Never applied silently.
 */
export function openCredits(
  invoice: Invoice,
  invoices: Invoice[],
  engagements: Pick<Engagement, "id" | "clientId">[],
): Invoice[] {
  return creditsOn(invoice, invoices, engagements).filter((c) => !c.paidDate)
}
