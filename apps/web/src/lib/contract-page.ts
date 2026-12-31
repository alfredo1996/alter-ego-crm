/**
 * One contract's figures for its own page. No second computation: days are contractUsage over the same
 * burn-down the client page runs, value and collaborators' cost are marginTable's, and the invoices are
 * clientBilling's split by contract (contractBilling).
 */
import { formatYearMonth, parseYearMonth } from "@alter-ego/kernel/dates"
import { differenceInCalendarMonths } from "date-fns"

import { liveAssignments, onContract } from "@/lib/assignment-plan"
import { loggedDays, marginTable } from "@/lib/assignments"
import { computeBurnDown, monthsFrom, rateAt, toRevenueSources, walkGrid } from "@/lib/engagement-burndown"
import { contractDays, contractRemaining, contractUnit, contractUsage, inContractUnit, isRunning, planGap, runOutMonth, unitNoun } from "@/lib/engagements"
import { contractBilling, monthRun, provisionalOf } from "@/lib/invoices"
import { plannableSources } from "@/lib/projections"
import { planCells, WHOLE_PLAN_MONTHS } from "@/lib/timecards"
import { english, say, type Translator } from "@/lib/translate"

import type { Allocation, Assignment, Collaborator, Engagement, Invoice, Timecard } from "@/types"

/** As on the client page: long enough to see most contracts run out. */
const HORIZON_MONTHS = 36
/** A contract with no cap and no end is shown this far ahead. */
const OPEN_MONTHS_AHEAD = 6

const round2 = (n: number) => Math.round(n * 100) / 100 + 0

type Priced = { dailyRate?: number; vatApplicable?: boolean; defaultDaysPerMonth?: number; contractedDays?: number | null }

/**
 * What a change of terms reprices, in the Edit dialog's words, which update_engagement replies with
 * too: every month since the start the plan holds, so only on a started contract. `before` and `after`
 * are in one unit, the form's or the stored days. "chat" (stored days) comes after the write, so it
 * says how to get the past months back.
 */
export function repriceWarnings(
  { engagement, before, after, allocations, currentMonth }: {
    engagement: Pick<Engagement, "id" | "unit" | "amendments">
    before: Priced
    after: Priced & { startMonth?: string | null; endMonth?: string | null }
    allocations: Allocation[]
    currentMonth: string
  },
  t: Translator = english,
  via: "app" | "chat" = "app",
): string[] {
  const own = allocations.filter((a) => a.engagementId === engagement.id)
  const anchor = after.startMonth ?? own.map((a) => a.yearMonth).sort()[0]
  if (!anchor || anchor > currentMonth) return []
  // The past months Days/month still prices: no stored row (never confirmed with Use), up to the end.
  const unconfirmed = monthsFrom(anchor, differenceInCalendarMonths(parseYearMonth(currentMonth), parseYearMonth(anchor))).filter(
    (m) => (!after.endMonth || m <= after.endMonth) && !own.some((a) => a.yearMonth === m),
  )
  const startsBefore = after.startMonth ? (engagement.amendments ?? []).filter((a) => a.from < after.startMonth!) : []
  const signed = before.contractedDays ?? null
  const contracted = after.contractedDays ?? null
  const tr = say(t)
  return [
    after.dailyRate !== before.dailyRate && tr("contractForm.warn.rate"),
    after.vatApplicable !== before.vatApplicable && tr("contractForm.warn.vat"),
    after.defaultDaysPerMonth !== before.defaultDaysPerMonth &&
      unconfirmed.length > 0 &&
      (via === "app"
        ? tr("contractForm.warn.unconfirmed", { months: monthRun(unconfirmed) })
        : `Changed every past month not confirmed with Use: ${monthRun(unconfirmed)}. To keep them as they were, set ` +
          `${inContractUnit(before.defaultDaysPerMonth ?? 0, contractUnit(engagement))} ${unitNoun(contractUnit(engagement))}/month again, ` +
          "confirm them in Edit Plan on Projections, then change it."),
    contracted !== signed &&
      (contracted === null || (signed !== null && contracted > signed)
        ? tr("contractForm.warn.raise")
        : tr("contractForm.warn.lower", { noun: unitNoun(contractUnit(engagement)) })),
    startsBefore.length > 0 &&
      tr("contractForm.warn.start", { months: startsBefore.map((a) => formatYearMonth(a.from, "MMM yyyy")).join(", "), n: startsBefore.length }),
  ].filter((w): w is string => !!w)
}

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

/** `fits` false: the quarter's value and margin are left out, see sumFits. */
export type ContractQuarterLine = { year: number; quarter: number; months: ContractMonthLine[]; sum: ContractFiguresLine; fits: boolean }

export type ContractState = "active" | "future" | "ended" | "closed"

const sumOf = (lines: ContractFiguresLine[]): ContractFiguresLine => {
  // Days stay unrounded: they are rounded once, when shown in the contract's unit.
  const days = (f: (l: ContractFiguresLine) => number) => lines.reduce((s, l) => s + f(l), 0)
  const money = (f: (l: ContractFiguresLine) => number) => round2(days(f))
  return {
    planned: days((l) => l.planned), logged: days((l) => l.logged), value: money((l) => l.value), cost: money((l) => l.cost),
    margin: money((l) => l.margin), invoiced: money((l) => l.invoiced), toInvoice: money((l) => l.toInvoice),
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
  // The client page's burn-down: from this month, so both have the same plan ahead (runOut below says when this page names the month).
  const burn = computeBurnDown({ sources: source, allocations, fromMonth: currentMonth, months: HORIZON_MONTHS })[0]

  // The table's plan: the same walk, with an anchored contract's past months, run past the horizon so a
  // long contract shows every month. A contract with no start month and no stored row has no past plan.
  const grid = walkGrid({ sources, allocations, fromMonth: currentMonth, months: WHOLE_PLAN_MONTHS })
  const planned = new Map(grid.map((c) => [`${c.sourceId}:${c.yearMonth}`, c]))
  const ahead = grid.filter((c) => c.sourceId === e.id && c.yearMonth >= currentMonth)
  const plannedIn = (ym: string) => planned.get(`${e.id}:${ym}`)?.billableDays ?? 0

  const billing = contractBilling({
    engagement: e, engagements, timecards: input.timecards, invoices: input.invoices, today,
    // Splitting an invoice needs a weight: with no plan for a month, a contract with no start month
    // counts its default days, which no other data can move.
    planned: (id, ym) =>
      planned.get(`${id}:${ym}`)?.billableDays ?? sources.find((s) => s.id === id && !s.startMonth)?.daysPerMonth ?? 0,
  })

  const total = contractDays(e)
  const usage = contractUsage({ engagement: e, timecards: input.timecards, cells: burn?.cells ?? [], today })
  const used = loggedDays(worked, e.id)
  const state: ContractState = !e.isActive
    ? "closed"
    : !isRunning(e, today)
      ? "ended"
      : e.startMonth !== null && e.startMonth > currentMonth
        ? "future"
        : "active"

  // From the first month anything says something about the contract to the last one.
  const logged = own.map((t) => t.date.slice(0, 7))
  const billed = [...billing.months].filter(([, m]) => m.invoiced !== 0 || m.unbilled !== 0 || m.provisional !== 0).map(([ym]) => ym)
  const stored = allocations.filter((a) => a.engagementId === e.id && a.days > 0).map((a) => a.yearMonth)
  const starts = [...(e.startMonth ? [e.startMonth] : []), ...logged, ...billed, ...stored].sort()
  const first = starts[0] ?? currentMonth
  const openEnded = total === null && e.endMonth === null && e.isActive
  const ends = [
    first,
    ...logged,
    ...billed,
    ...(e.endMonth ? [e.endMonth] : []),
    ...(openEnded ? [monthsFrom(currentMonth > first ? currentMonth : first, OPEN_MONTHS_AHEAD + 1).at(-1)!] : ahead.filter((c) => c.billableDays > 0).map((c) => c.yearMonth)),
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
  // The table's months are the client page's margin table: ended months as logged, from this one on at plan.
  const table = byMonth(
    marginTable({
      engagement: e, assignments: assigned, live: onContract(liveAssignments(input.assignments, input.collaborators), e.id),
      cells: new Map(ahead.map((c) => [c.yearMonth, c])), timecards: input.timecards, months: all, today,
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

  // Hours past the plan not yet in it are counted twice, by the month and by the plan ahead (ended months
  // count as logged, this month on at plan): then the value and margin could pass what the contract is worth.
  const fits = (lines: ContractMonthLine[]) =>
    total === null || lines.reduce((s, m) => s + (m.yearMonth < currentMonth ? m.logged : m.planned), 0) <= Math.max(total, used) + 0.005

  const quarters: ContractQuarterLine[] = []
  for (const line of months) {
    const year = Number(line.yearMonth.slice(0, 4))
    const quarter = Math.ceil(Number(line.yearMonth.slice(5)) / 3) as 1 | 2 | 3 | 4
    let q = quarters.at(-1)
    if (!q || q.year !== year || q.quarter !== quarter) {
      quarters.push((q = { year, quarter, months: [], sum: sumOf([]), fits: true }))
    }
    q.months.push(line)
    q.sum = sumOf(q.months)
    q.fits = fits(q.months)
  }
  const sum = sumOf(months)

  // What is not planned yet is billed at the newest rate.
  const plannedAll = (burn?.cells ?? []).reduce((s, c) => s + c.billableDays, 0)
  const contractValue =
    total === null
      ? null
      : round2((burn?.cells ?? []).reduce((s, c) => s + c.billableDays * c.dailyRate, 0) + Math.max(0, total - plannedAll) * rateAt(e, "9999-12"))

  // The rate the contract bills at: today's, or its start month's when it has not started.
  const rate = rateAt(e, e.startMonth !== null && e.startMonth > currentMonth ? e.startMonth : currentMonth)

  // Days with no month, or planned past what is left: Projections' own figure, on the cells it reads. A closed
  // contract, or one Projections no longer lists, has no plan to fill.
  const remaining =
    state !== "closed" && plannableSources(source, allocations, currentMonth).length
      ? contractRemaining({ engagement: e, timecards: input.timecards, cells: [...planCells([e], allocations, currentMonth, WHOLE_PLAN_MONTHS).values()], allocations, today })
      : null
  const gap = remaining?.cap ? planGap(remaining) : 0
  // The run-out month the page says, and the connector: none while days have no month, and none still to
  // come on a closed contract or with no day left to spend.
  const left = usage?.left ?? 0
  const runsOut = runOutMonth(usage, burn?.exhaustionMonth ?? null)
  const runOut =
    runsOut === null || gap > 0 || (runsOut >= currentMonth && (state === "closed" || left <= 0.005))
      ? null
      : { month: runsOut, past: runsOut < currentMonth }

  // "All in the plan" also needs the months shown from now on to hold what is left: an open-ended contract's
  // past months burn at plan until confirmed, so Hours can have nothing to plan while these months hold less.
  const loggedNow = loggedDays(worked, e.id, undefined, { from: `${currentMonth}-01`, to: `${currentMonth}-31` })
  const held = ahead.reduce((s, c) => s + Math.max(0, c.billableDays - (c.yearMonth === currentMonth ? loggedNow : 0)), 0)
  const allPlanned = gap === 0 && left > 0 && runOut !== null && !runOut.past && held >= left - 0.005

  return {
    currentMonth,
    rate,
    unit: contractUnit(e),
    state,
    total,
    used,
    left: usage?.left ?? null,
    usage,
    runsOut,
    runOut,
    gap,
    allPlanned,
    months,
    quarters,
    sum,
    // With no start month the plan ahead spends the whole budget again: beside hours already logged, the
    // total's plan, value and margin could pass what the contract is worth.
    sumHasPlan: e.startMonth !== null || own.length === 0,
    sumFits: fits(months),
    revenue: round2([...soFar.values()].reduce((s, r) => s + r.revenue, 0)),
    cost: round2([...soFar.values()].reduce((s, r) => s + r.cost, 0)),
    margin: round2([...soFar.values()].reduce((s, r) => s + r.margin, 0)),
    toInvoice: sum.toInvoice,
    invoiced: sum.invoiced,
    bills: billing.bills,
    /** What the client still has to invoice that no contract holds: not in toInvoice, and the client is not all invoiced. */
    unassigned: billing.unassigned,
    /** This contract's part of what running invoices can still cover: not in toInvoice. */
    provisional: provisionalOf([...billing.months.values()]),
    /** The ended months still holding something of this contract's, oldest first. */
    due: months
      .filter((m) => m.toInvoice > 0)
      .map((m) => ({
        yearMonth: m.yearMonth,
        amount: m.toInvoice,
        clientAmount: billing.months.get(m.yearMonth)!.clientUnbilled,
        // null when a credit note leaves more to invoice than was logged (a cent is rounding).
        days: m.toInvoice > m.logged * rateAt(e, m.yearMonth) + 0.01 ? null : m.toInvoice / rateAt(e, m.yearMonth),
        logged: m.logged,
      })),
    /** This month: days so far and planned, and what the days so far are worth. */
    current: {
      logged: loggedNow,
      planned: plannedIn(currentMonth),
      worked: soFar.get(currentMonth)?.revenue ?? 0,
    },
    contractValue,
  }
}

export type ContractFigures = ReturnType<typeof contractFigures>
