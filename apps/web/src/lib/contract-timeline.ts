/**
 * Every contract and open deal on one 12-month timeline: where each bar sits, what state it is in and how
 * full it is. No second computation: planned days are the Plan's own grid (resolveAllocationGrid) and logged
 * days are the timecards up to today. One contract's figures by quarter are lib/contract-page's.
 */
import { formatYearMonth, parseYearMonth, quarterMonths } from "@alter-ego/kernel/dates"
import { addMonths, differenceInCalendarMonths, format, getDaysInMonth } from "date-fns"

import { monthsFrom, resolveAllocationGrid, toRevenueSources, walkGrid } from "@/lib/engagement-burndown"
import { contractDays, engagementLabel, hoursToDays, isRunning } from "@/lib/engagements"
import { OPEN_STAGES } from "@/lib/opportunities"
import { stepContract } from "@/lib/solutions"
import { english, say, type Translator } from "@/lib/translate"

import type { Allocation, Client, Engagement, Opportunity, Solution, Timecard } from "@/types"

export const WINDOW_MONTHS = 12
/** A contract this full or fuller is drawn "nearly full". */
export const NEARLY_FULL = 0.9

const round2 = (n: number) => Math.round(n * 100) / 100 + 0

/** The window's first month: the first month of the previous quarter, moved by whole quarters. */
export function windowFrom(today: string, shiftQuarters = 0): string {
  const month = parseYearMonth(today.slice(0, 7))
  const quarterStart = addMonths(month, -(month.getMonth() % 3))
  return format(addMonths(quarterStart, -3 + 3 * shiftQuarters), "yyyy-MM")
}

/** "Jul 2026 – Jun 2027". */
export function windowLabel(from: string): string {
  const last = monthsFrom(from, WINDOW_MONTHS).at(-1)!
  return `${formatYearMonth(from, "MMM yyyy")} – ${formatYearMonth(last, "MMM yyyy")}`
}

/** Where today falls in the window, 0–1; null when it is outside. */
export function todayAt(today: string, from: string): number | null {
  const index = monthsFrom(from, WINDOW_MONTHS).indexOf(today.slice(0, 7))
  if (index < 0) return null
  const day = Number(today.slice(8, 10))
  return (index + (day - 1) / getDaysInMonth(parseYearMonth(today.slice(0, 7)))) / WINDOW_MONTHS
}

export interface Span {
  /** 0–1 along the window. */
  left: number
  width: number
  /** Began before the window / runs past it or has no end. */
  fromEdge: boolean
  toEdge: boolean
}

/**
 * A bar's place in the window. No start = already running (the left edge); no end = to the right edge.
 * null when it lies wholly outside the window.
 */
export function barSpan(start: string | null, end: string | null, months: string[]): Span | null {
  const first = months[0]
  const last = months[months.length - 1]
  if ((start !== null && start > last) || (end !== null && end < first)) return null
  const from = start === null || start < first ? first : start
  const to = end === null || end > last ? last : end
  const left = months.indexOf(from) / months.length
  const width = (months.indexOf(to) - months.indexOf(from) + 1) / months.length
  return { left, width, fromEdge: start === null || start < first, toEdge: end === null || end > last }
}

export type BarState = "active" | "full" | "ended" | "open" | "opportunity"

export interface TimelineBar extends Span {
  id: string
  kind: "contract" | "opportunity"
  clientId: string
  clientName: string
  name: string
  state: BarState
  /** Contract: its first month ("YYYY-MM"), or null. Opportunity: its expected start. */
  start: string | null
  end: string | null
  /** Days logged up to today, all time. */
  used: number
  /** Days it is contracted for, amendments included; null = no ceiling. */
  total: number | null
  /** Logged of contracted; with no ceiling, logged of planned to date, all time. null when unknowable. */
  fill: number | null
  /** Days planned from its first planned or logged month up to and including this month (a contract with no ceiling). */
  plannedToDate: number
  /** An opportunity: its stage (the stored value; the page words it) and its estimate in days. */
  stage: Opportunity["stage"] | null
  estimate: number | null
  /** The solution and step this bar pays for. */
  solution: { id: string; name: string; step: { number: number; title: string } | null } | null
}

export interface TimelineStats {
  active: number
  /** "Q4 2026": the quarter today is in. */
  quarter: string
  planned: number
  logged: number
  openDeals: number
  dealDays: number
}

export interface TimelineInput {
  /** The words for a client that is gone; none = English, for the MCP and the helpers. */
  t?: Translator
  /** "YYYY-MM-DD". */
  today: string
  /** The window's first month. */
  from: string
  clients: Pick<Client, "id" | "name">[]
  engagements: Engagement[]
  opportunities: Opportunity[]
  allocations: Allocation[]
  timecards: Pick<Timecard, "engagementId" | "date" | "hours">[]
  solutions: Solution[]
}

/** "Q4 2026". */
export const quarterLabel = (ym: string) => quarterOf(ym).label

function quarterOf(ym: string) {
  const year = Number(ym.slice(0, 4))
  const q = (Math.floor((Number(ym.slice(5, 7)) - 1) / 3) + 1) as 1 | 2 | 3 | 4
  return { year, q, label: `Q${q} ${year}`, months: quarterMonths(year, q) }
}

/** The solution and step a contract or deal pays for; else the solution written on the contract. */
export function solutionFor(
  payer: { type: "contract" | "opportunity"; id: string },
  solutions: Solution[],
  opportunities: Opportunity[],
): TimelineBar["solution"] {
  const paid = solutions.flatMap((s) =>
    s.steps.flatMap((x, i) => {
      const p = stepContract(x, opportunities)
      return p?.type === payer.type && p.id === payer.id ? [{ s, i, state: x.state }] : []
    }),
  )
  // Of the steps it pays, in any solution: the Now one, else the first not done, else the last.
  const hit = paid.find((x) => x.state === "now") ?? paid.find((x) => x.state !== "done") ?? paid.at(-1)
  if (hit) return { id: hit.s.id, name: hit.s.name, step: { number: hit.i + 1, title: hit.s.steps[hit.i].title } }
  const own = payer.type === "contract" && solutions.find((s) => s.engagementId === payer.id)
  return own ? { id: own.id, name: own.name, step: null } : null
}

export function contractTimeline(input: TimelineInput): { bars: TimelineBar[]; stats: TimelineStats } {
  const { today, engagements, opportunities } = input
  const months = monthsFrom(input.from, WINDOW_MONTHS)
  const thisQuarter = quarterOf(today.slice(0, 7))
  const clientName = new Map(input.clients.map((c) => [c.id, c.name]))
  const unknownClient = say(input.t ?? english)("deadlines.item.unknownClient")

  // Hours up to today, as clientBilling counts them.
  const hoursBy = new Map<string, number>()
  const firstLogged = new Map<string, string>()
  const lastLogged = new Map<string, string>()
  for (const t of input.timecards) {
    if (t.date > today) continue
    const key = `${t.engagementId}:${t.date.slice(0, 7)}`
    hoursBy.set(key, (hoursBy.get(key) ?? 0) + t.hours)
    const ym = t.date.slice(0, 7)
    if (ym < (firstLogged.get(t.engagementId) ?? "9")) firstLogged.set(t.engagementId, ym)
    if (ym > (lastLogged.get(t.engagementId) ?? "")) lastLogged.set(t.engagementId, ym)
  }
  // The Plan's grid as the Plan burns it: never past a contract's budget.
  // A contract with no ceiling fills up to today, so this grid reaches back to each contract's first month.
  const firstAlloc = new Map<string, string>()
  for (const a of input.allocations) if (a.yearMonth < (firstAlloc.get(a.engagementId) ?? "9")) firstAlloc.set(a.engagementId, a.yearMonth)
  const firstMonth = (e: Engagement, logged: string | undefined): string | null =>
    [e.startMonth, logged, firstAlloc.get(e.id)].filter((x): x is string => !!x).sort()[0] ?? null
  const gridFrom = [thisQuarter.months[0], ...engagements.map((e) => firstMonth(e, firstLogged.get(e.id)) ?? "9")].sort()[0]
  const sources = toRevenueSources({ engagements, opportunities: [], clients: [], scenario: "committed" })
  const walk = (fromMonth: string, count: number) =>
    new Map(
      resolveAllocationGrid({ sources, allocations: input.allocations, fromMonth, months: count }).map((c) => [`${c.sourceId}:${c.yearMonth}`, c.billableDays]),
    )
  const planned = walk(gridFrom, differenceInCalendarMonths(parseYearMonth(thisQuarter.months[2]), parseYearMonth(gridFrom)) + 1)
  // The quarter walked from this month, as Edit Plan's cells and get_capacity: a contract with a start still has
  // the quarter's earlier months, one with none spends no budget on them (#155).
  const currentMonth = today.slice(0, 7)
  const quarter = new Map(
    walkGrid({ sources, allocations: input.allocations, fromMonth: currentMonth, months: differenceInCalendarMonths(parseYearMonth(thisQuarter.months[2]), parseYearMonth(currentMonth)) + 1 })
      .map((c) => [`${c.sourceId}:${c.yearMonth}`, c.billableDays]),
  )

  const loggedIn = (id: string, ms: string[]) => hoursToDays(ms.reduce((s, ym) => s + (hoursBy.get(`${id}:${ym}`) ?? 0), 0))
  const plannedIn = (id: string, ms: string[]) => ms.reduce((s, ym) => s + (planned.get(`${id}:${ym}`) ?? 0), 0)

  const bars: TimelineBar[] = []
  let active = 0
  let thisPlanned = 0
  let thisLogged = 0
  for (const e of engagements) {
    const all = [...hoursBy.keys()].filter((k) => k.startsWith(`${e.id}:`))
    const used = hoursToDays(all.reduce((s, k) => s + hoursBy.get(k)!, 0))
    const total = contractDays(e)
    const ended = !isRunning(e, today)
    if (!ended) active += 1
    thisPlanned += thisQuarter.months.reduce((s, ym) => s + (quarter.get(`${e.id}:${ym}`) ?? 0), 0)
    thisLogged += loggedIn(e.id, thisQuarter.months)

    // Closed without an end month or an hour: it never ran, so it has no place on a timeline (the Plan leaves it out too).
    if (!e.isActive && e.endMonth === null && !lastLogged.has(e.id)) continue
    const start = e.startMonth ?? firstLogged.get(e.id) ?? null
    // A closed contract with no end month stops at its last hour.
    const end = e.endMonth ?? (!e.isActive ? (lastLogged.get(e.id) ?? start) : null)
    const span = barSpan(start, end, months)
    if (!span) continue
    // Planned to date counts the whole current month: the ceiling of what could be logged by today (no day-proration helper exists).
    const first = firstMonth(e, firstLogged.get(e.id))
    const plannedToDate = first === null ? 0 : round2(plannedIn(e.id, monthsFrom(first, Math.max(0, differenceInCalendarMonths(parseYearMonth(today.slice(0, 7)), parseYearMonth(first)) + 1))))
    const fill = total !== null ? (total > 0 ? used / total : null) : plannedToDate > 0 ? used / plannedToDate : null
    const state: BarState = ended ? "ended" : fill !== null && total !== null && fill >= NEARLY_FULL ? "full" : e.endMonth === null ? "open" : "active"
    bars.push({
      ...span, id: e.id, kind: "contract", clientId: e.clientId, clientName: clientName.get(e.clientId) ?? unknownClient,
      name: engagementLabel(e), state, start, end, used, total, fill, plannedToDate, stage: null, estimate: null,
      solution: solutionFor({ type: "contract", id: e.id }, input.solutions, opportunities),
    })
  }

  let openDeals = 0
  let dealDays = 0
  for (const o of opportunities) {
    if (!(OPEN_STAGES as readonly string[]).includes(o.stage)) continue
    const estimate = o.estimatedDaysPerMonth * o.estimatedDurationMonths
    openDeals += 1
    dealDays += estimate
    const start = o.expectedStartMonth ?? today.slice(0, 7)
    const end = format(addMonths(parseYearMonth(start), Math.max(1, o.estimatedDurationMonths) - 1), "yyyy-MM")
    const span = barSpan(start, end, months)
    if (!span) continue
    bars.push({
      ...span, id: o.id, kind: "opportunity", clientId: o.clientId, clientName: clientName.get(o.clientId) ?? unknownClient,
      name: o.title, state: "opportunity", start, end, used: 0, total: null, fill: null, plannedToDate: 0, stage: o.stage, estimate,
      solution: solutionFor({ type: "opportunity", id: o.id }, input.solutions, opportunities),
    })
  }

  bars.sort((a, b) => (a.start ?? "").localeCompare(b.start ?? "") || a.name.localeCompare(b.name))
  return { bars, stats: { active, quarter: thisQuarter.label, planned: round2(thisPlanned), logged: round2(thisLogged), openDeals, dealDays: round2(dealDays) } }
}

/** The bars under their client, clients by name, each client's bars in the order given. */
export function groupByClient(bars: TimelineBar[]): { clientId: string; clientName: string; bars: TimelineBar[] }[] {
  const groups = new Map<string, { clientId: string; clientName: string; bars: TimelineBar[] }>()
  for (const b of bars) {
    const g = groups.get(b.clientId) ?? { clientId: b.clientId, clientName: b.clientName, bars: [] }
    g.bars.push(b)
    groups.set(b.clientId, g)
  }
  return [...groups.values()].sort((a, b) => a.clientName.localeCompare(b.clientName))
}
