/**
 * One contract's figures for its own page. No second computation: days are contractUsage over the same
 * burn-down the client page runs, value and collaborators' cost are marginTable's, and the invoices are
 * clientBilling's split by contract (contractBilling).
 */
import { liveAssignments, onContract } from "@/lib/assignment-plan"
import { loggedDays, marginTable } from "@/lib/assignments"
import { computeBurnDown, monthsFrom, rateAt, resolveAllocationGrid, toRevenueSources } from "@/lib/engagement-burndown"
import { contractDays, contractEndDate, contractUnit, contractUsage, runOutMonth } from "@/lib/engagements"
import { contractBilling } from "@/lib/invoices"

import type { Allocation, Assignment, Collaborator, Engagement, Invoice, Timecard } from "@/types"

/** As on the client page: long enough to see most contracts run out. */
const HORIZON_MONTHS = 36
/** A contract with no cap and no end is shown this far ahead. */
const OPEN_MONTHS_AHEAD = 6

const round2 = (n: number) => Math.round(n * 100) / 100 + 0

/** A month, a quarter or the whole contract. Days are unrounded, money is net. */
export type ContractFiguresLine = {
  planned: number
  logged: number
  value: number
  cost: number
  margin: number
  invoiced: number
  toInvoice: number
}

export type ContractMonthLine = ContractFiguresLine & { yearMonth: string }

export type ContractQuarterLine = { year: number; quarter: number; months: ContractMonthLine[]; sum: ContractFiguresLine }

export type ContractState = "active" | "future" | "ended" | "closed"

const sumOf = (lines: ContractFiguresLine[]): ContractFiguresLine => {
  const sum = (f: (l: ContractFiguresLine) => number) => round2(lines.reduce((s, l) => s + f(l), 0))
  return {
    planned: sum((l) => l.planned), logged: sum((l) => l.logged), value: sum((l) => l.value), cost: sum((l) => l.cost),
    margin: sum((l) => l.margin), invoiced: sum((l) => l.invoiced), toInvoice: sum((l) => l.toInvoice),
  }
}

const nextMonth = (ym: string) => monthsFrom(ym, 2)[1]

export function contractFigures(input: {
  engagement: Engagement
  /** Every contract: the client's invoices are split over its own. */
  engagements: Engagement[]
  timecards: Timecard[]
  /** [] with Accounting off. */
  invoices: Invoice[]
  allocations: Allocation[]
  assignments: Assignment[]
  /** A collaborator no longer active is planned on no month, as on the client page. */
  collaborators: Collaborator[]
  /** "YYYY-MM-DD". */
  today: string
}) {
  const { engagement: e, engagements, allocations, today } = input
  const currentMonth = today.slice(0, 7)
  const worked = input.timecards.filter((t) => t.date <= today)
  const own = worked.filter((t) => t.engagementId === e.id)
  const sources = toRevenueSources({ engagements: engagements.filter((x) => x.clientId === e.clientId), opportunities: [], clients: [], scenario: "committed" })
  const source = sources.filter((s) => s.id === e.id)
  // The client page's burn-down: from this month, so both say the same "runs out" and the same plan ahead.
  const burn = computeBurnDown({ sources: source, allocations, fromMonth: currentMonth, months: HORIZON_MONTHS })[0]

  // The plan of past months, for every contract of the client: an invoice with no hours is split by it.
  const earliest = [
    currentMonth,
    ...engagements.flatMap((x) => (x.clientId === e.clientId && x.startMonth ? [x.startMonth] : [])),
    ...allocations.map((a) => a.yearMonth),
    ...input.invoices.map((i) => i.fromMonth ?? i.yearMonth),
    ...worked.map((t) => t.date.slice(0, 7)),
  ].sort()[0]
  const pastMonths = monthsFrom(earliest, 600).indexOf(currentMonth)
  const past = resolveAllocationGrid({ sources, allocations, fromMonth: earliest, months: pastMonths + HORIZON_MONTHS })
  const planned = new Map(past.map((c) => [`${c.sourceId}:${c.yearMonth}`, c.billableDays]))
  const ahead = new Map((burn?.cells ?? []).map((c) => [c.yearMonth, c.billableDays]))
  const plannedIn = (ym: string) => (ym < currentMonth ? planned.get(`${e.id}:${ym}`) : ahead.get(ym)) ?? 0

  const billing = contractBilling({
    engagement: e, engagements, timecards: input.timecards, invoices: input.invoices, today,
    planned: (id, ym) => planned.get(`${id}:${ym}`) ?? 0,
  })

  const total = contractDays(e)
  const usage = contractUsage({ engagement: e, timecards: input.timecards, cells: burn?.cells ?? [], today })
  const used = loggedDays(worked, e.id)
  const endDate = contractEndDate(e)
  const state: ContractState = !e.isActive
    ? "closed"
    : endDate !== null && endDate < today
      ? "ended"
      : e.startMonth !== null && e.startMonth > currentMonth
        ? "future"
        : "active"

  // From the first month anything says something about the contract to the last one.
  const logged = own.map((t) => t.date.slice(0, 7))
  const billed = [...billing.months].filter(([, m]) => m.invoiced !== 0 || m.unbilled !== 0).map(([ym]) => ym)
  const stored = allocations.filter((a) => a.engagementId === e.id && a.days > 0).map((a) => a.yearMonth)
  const starts = [...(e.startMonth ? [e.startMonth] : []), ...logged, ...billed, ...stored].sort()
  const first = starts[0] ?? currentMonth
  const openEnded = total === null && e.endMonth === null && e.isActive
  const ends = [
    first,
    ...logged,
    ...billed,
    ...(e.endMonth ? [e.endMonth] : []),
    ...(openEnded ? [monthsFrom(currentMonth > first ? currentMonth : first, OPEN_MONTHS_AHEAD + 1).at(-1)!] : [...ahead].filter(([, d]) => d > 0).map(([ym]) => ym)),
  ].sort()
  const last = ends.at(-1)!

  const workedMonths: string[] = []
  const all: string[] = []
  for (let ym = first; ym <= last; ym = nextMonth(ym)) {
    all.push(ym)
    if (ym <= currentMonth) workedMonths.push(ym)
  }
  const assigned = onContract(input.assignments, e.id)
  const byMonth = (table: ReturnType<typeof marginTable>) => new Map(table.rows.map((r) => [r.yearMonth, r]))
  // The table's months are the client page's margin table: ended months as logged, this one at plan.
  const table = byMonth(
    marginTable({
      engagement: e, assignments: assigned, live: onContract(liveAssignments(input.assignments, input.collaborators), e.id),
      cells: new Map((burn?.cells ?? []).map((c) => [c.yearMonth, c])), timecards: input.timecards, months: workedMonths, today,
    }),
  )
  // "So far" is what was worked: marginTable counts a month's logged days once it has ended, so it is
  // read as of the month after, over the hours up to today.
  const soFar = byMonth(
    marginTable({
      engagement: e, assignments: assigned, cells: new Map(), timecards: worked,
      months: workedMonths, today: `${nextMonth(currentMonth)}-01`,
    }),
  )

  const months: ContractMonthLine[] = all.map((yearMonth) => {
    const m = table.get(yearMonth)
    return {
      yearMonth,
      planned: plannedIn(yearMonth),
      logged: loggedDays(worked, e.id, undefined, { from: `${yearMonth}-01`, to: `${yearMonth}-31` }),
      value: m?.revenue ?? 0,
      cost: m?.cost ?? 0,
      margin: m?.margin ?? 0,
      invoiced: billing.months.get(yearMonth)?.invoiced ?? 0,
      toInvoice: billing.months.get(yearMonth)?.unbilled ?? 0,
    }
  })

  const quarters: ContractQuarterLine[] = []
  for (const line of months) {
    const year = Number(line.yearMonth.slice(0, 4))
    const quarter = Math.ceil(Number(line.yearMonth.slice(5)) / 3) as 1 | 2 | 3 | 4
    let q = quarters.at(-1)
    if (!q || q.year !== year || q.quarter !== quarter) {
      quarters.push((q = { year, quarter, months: [], sum: sumOf([]) }))
    }
    q.months.push(line)
    q.sum = sumOf(q.months)
  }
  const sum = sumOf(months)

  // What is not planned yet is billed at the newest rate.
  const plannedAll = [...ahead.values()].reduce((s, d) => s + d, 0)
  const contractValue =
    total === null
      ? null
      : round2((burn?.cells ?? []).reduce((s, c) => s + c.billableDays * c.dailyRate, 0) + Math.max(0, total - plannedAll) * rateAt(e, "9999-12"))

  return {
    currentMonth,
    unit: contractUnit(e),
    state,
    total,
    used,
    left: usage?.left ?? null,
    usage,
    runsOut: runOutMonth(usage, burn?.exhaustionMonth ?? null),
    months,
    quarters,
    sum,
    revenue: round2([...soFar.values()].reduce((s, r) => s + r.revenue, 0)),
    cost: round2([...soFar.values()].reduce((s, r) => s + r.cost, 0)),
    margin: round2([...soFar.values()].reduce((s, r) => s + r.margin, 0)),
    toInvoice: sum.toInvoice,
    invoiced: sum.invoiced,
    bills: billing.bills,
    /** The ended months still holding something of this contract's, oldest first. */
    due: months
      .filter((m) => m.toInvoice > 0)
      .map((m) => ({ yearMonth: m.yearMonth, amount: m.toInvoice, days: round2(m.toInvoice / rateAt(e, m.yearMonth)), logged: m.logged })),
    /** This month: days so far and planned, and what the days so far are worth. */
    current: {
      logged: loggedDays(worked, e.id, undefined, { from: `${currentMonth}-01`, to: `${currentMonth}-31` }),
      planned: plannedIn(currentMonth),
      worked: soFar.get(currentMonth)?.revenue ?? 0,
    },
    contractValue,
  }
}

export type ContractFigures = ReturnType<typeof contractFigures>
