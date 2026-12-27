import { describe, expect, it } from "vitest"

import {
  barSpan,
  contractTimeline,
  groupByClient,
  todayAt,
  windowFrom,
  windowLabel,
  type TimelineInput,
} from "../contract-timeline"
import { monthsFrom } from "../engagement-burndown"

import type { Allocation, Client, Engagement, Opportunity, Solution, Timecard } from "@/types"

const at = new Date(2026, 0, 1)
const client = (id: string, name: string) => ({ id, name }) as Client
const contract = (o: Partial<Engagement> & Pick<Engagement, "id">): Engagement => ({
  userId: "u", clientId: "c1", name: o.id, opportunityId: null, dailyRate: 1000, vatApplicable: true, contractedDays: null,
  defaultDaysPerMonth: 4, startMonth: null, endMonth: null, endDate: null, isActive: true, notes: null, createdAt: at, updatedAt: at, ...o,
})
const opportunity = (o: Partial<Opportunity> & Pick<Opportunity, "id">): Opportunity => ({
  userId: "u", clientId: "c1", title: o.id, stage: "proposal", probability: 50, dailyRate: 800, estimatedDaysPerMonth: 5,
  estimatedDurationMonths: 2, expectedStartMonth: "2027-01", vatApplicable: true, nextActionDate: null, nextActionNote: null,
  notes: null, lostReason: null, closedAt: null, engagementId: null, createdAt: at, updatedAt: at, ...o,
})
const hours = (engagementId: string, date: string, h: number) => ({ engagementId, date, hours: h }) as Timecard

// Today is 2026-11-13, so the window is Jul 2026 – Jun 2027.
const TODAY = "2026-11-13"
const FROM = "2026-07"
const input = (o: Partial<TimelineInput> = {}): TimelineInput => ({
  today: TODAY, from: FROM, clients: [client("c1", "Alpine"), client("c2", "Brenta")], engagements: [], opportunities: [],
  allocations: [], timecards: [], solutions: [], ...o,
})
const bar = (o: Partial<TimelineInput>, id: string) => contractTimeline(input(o)).bars.find((b) => b.id === id)!

describe("the window", () => {
  it.each([
    ["2026-11-13", 0, "2026-07"],
    ["2026-07-01", 0, "2026-04"],
    ["2026-01-31", 0, "2025-10"],
    ["2026-11-13", 1, "2026-10"],
    ["2026-11-13", -1, "2026-04"],
  ])("today %s shifted %i quarters starts in %s", (today, shift, from) => expect(windowFrom(today, shift)).toBe(from))

  it("reads Jul 2026 – Jun 2027", () => expect(windowLabel("2026-07")).toBe("Jul 2026 – Jun 2027"))

  it("puts Today a day-fraction into its month", () => {
    // November is month 4 of 12; the 13th is 12 days into 30.
    expect(todayAt("2026-11-13", "2026-07")).toBeCloseTo((4 + 12 / 30) / 12, 10)
    expect(todayAt("2027-08-01", "2026-07")).toBeNull()
  })
})

describe("barSpan", () => {
  const months = monthsFrom(FROM, 12)
  it("a July–December contract sits at 0% and spans 50%", () =>
    expect(barSpan("2026-07", "2026-12", months)).toEqual({ left: 0, width: 0.5, fromEdge: false, toEdge: false }))
  it("no end runs to the window's edge", () =>
    expect(barSpan("2026-10", null, months)).toEqual({ left: 0.25, width: 0.75, fromEdge: false, toEdge: true }))
  it("clips what began before the window and ends after it", () =>
    expect(barSpan("2026-01", "2028-01", months)).toEqual({ left: 0, width: 1, fromEdge: true, toEdge: true }))
  it("no start reads as already running", () => expect(barSpan(null, "2026-09", months)?.width).toBe(0.25))
  it.each([["2025-01", "2026-06"], ["2027-07", null]])("is not drawn outside the window (%s – %s)", (s, e) =>
    expect(barSpan(s, e, months)).toBeNull())
})

describe("a contract's state and fill", () => {
  const e = (o: Partial<Engagement> = {}) => contract({ id: "e1", startMonth: "2026-07", endMonth: "2026-12", contractedDays: 10, ...o })
  const logged = (days: number) => [hours("e1", "2026-10-05", days * 8)]

  it("90% of its days logged is nearly full", () => {
    const b = bar({ engagements: [e()], timecards: logged(9) }, "e1")
    expect(b).toMatchObject({ state: "full", used: 9, total: 10, fill: 0.9 })
  })
  it("just under 90% is active", () => expect(bar({ engagements: [e()], timecards: logged(8.5) }, "e1").state).toBe("active"))
  it("past its end month it is ended, even at 100%", () => {
    const b = bar({ engagements: [e({ endMonth: "2026-09" })], timecards: logged(10) }, "e1")
    expect(b).toMatchObject({ state: "ended", fill: 1 })
  })
  it("a closed contract is ended", () => expect(bar({ engagements: [e({ isActive: false })] }, "e1").state).toBe("ended"))
  it("with no end month it is open, drawn to the edge", () => {
    const b = bar({ engagements: [e({ endMonth: null, contractedDays: null })] }, "e1")
    expect(b).toMatchObject({ state: "open", left: 0, width: 1, total: null })
  })
  it("counts amendments in the days it is contracted for", () => {
    const amended = e({ amendments: [{ from: "2026-09", addedDays: 10, dailyRate: null }] as Engagement["amendments"] })
    expect(bar({ engagements: [amended], timecards: logged(9) }, "e1")).toMatchObject({ total: 20, fill: 0.45 })
  })
  it("leaves out a contract that lies wholly outside the window", () =>
    expect(contractTimeline(input({ engagements: [e({ startMonth: "2025-01", endMonth: "2025-06" })] })).bars).toEqual([]))
})

describe("a contract with no ceiling fills up to today", () => {
  const open = (o: Partial<Engagement> = {}) => contract({ id: "e1", startMonth: "2026-06", endMonth: null, contractedDays: null, defaultDaysPerMonth: 10, ...o })
  // Jun..Nov planned 10 a month = 60 days to date; 32 days logged.
  const cards = [hours("e1", "2026-06-10", 12 * 8), hours("e1", "2026-09-10", 20 * 8)]
  it("is logged over planned to date, all time", () => {
    const b = bar({ engagements: [open()], timecards: cards }, "e1")
    expect(b).toMatchObject({ used: 32, plannedToDate: 60 })
    expect(b.fill).toBeCloseTo(32 / 60)
  })
  it("reads planned to date from the Plan's grid, not from the default", () => {
    // A stored row for 2026-08 replaces that month's 10 days with 0: 50 days to date, not 60.
    const allocations = [{ id: "a", userId: "u", engagementId: "e1", yearMonth: "2026-08", days: 0, createdAt: at, updatedAt: at }] as Allocation[]
    const b = bar({ engagements: [open()], allocations, timecards: cards }, "e1")
    expect(b.plannedToDate).toBe(50)
    expect(b.fill).toBeCloseTo(32 / 50)
  })
  it("does not move with Earlier or Later", () => {
    const fills = ["2026-01", "2026-07", "2027-01"].map((from) => bar({ from, engagements: [open()], timecards: cards }, "e1").fill)
    expect(fills).toEqual([fills[0], fills[0], fills[0]])
    expect(fills[0]).toBeCloseTo(32 / 60)
  })
  it("a contract with a cap keeps logged of contracted, whatever the Plan says to date", () => {
    const allocations = [{ id: "a", userId: "u", engagementId: "e1", yearMonth: "2026-08", days: 0, createdAt: at, updatedAt: at }] as Allocation[]
    const b = bar({ engagements: [open({ contractedDays: 100 })], allocations, timecards: cards }, "e1")
    expect(b).toMatchObject({ total: 100, plannedToDate: 50, fill: 0.32 })
  })
})

describe("what the timeline leaves out or counts differently", () => {
  it("leaves out a closed contract with no end month and no hours, in any window", () => {
    const dead = contract({ id: "d", isActive: false })
    const closedEarly = contract({ id: "x", isActive: false, startMonth: "2027-02" })
    for (const from of ["2026-07", "2020-01"]) expect(contractTimeline(input({ from, engagements: [dead, closedEarly] })).bars).toEqual([])
  })
  it("reads an hourly contract's cap in days and marks it nearly full", () => {
    const h = contract({ id: "h", startMonth: "2026-09", endMonth: "2026-12", contractedDays: 10, unit: "hour", dailyRate: 800 } as Partial<Engagement> & { id: string })
    const b = bar({ engagements: [h], timecards: [hours("h", "2026-10-05", 76)] }, "h")
    expect(b).toMatchObject({ state: "full", used: 9.5, total: 10, fill: 0.95 })
  })
  it("counts a long contract's days all time, whatever the window", () => {
    const long = contract({ id: "l", startMonth: "2025-01", endMonth: "2027-12", defaultDaysPerMonth: 2 })
    const b = bar({ engagements: [long], timecards: [hours("l", "2025-03-05", 80), hours("l", "2026-10-05", 8)] }, "l")
    expect(b.used).toBe(11)
  })
})

describe("opportunities", () => {
  it("draw from the expected start for the estimated months, with their stage", () => {
    const b = bar({ opportunities: [opportunity({ id: "o1" })] }, "o1")
    expect(b).toMatchObject({ kind: "opportunity", state: "opportunity", left: 0.5, width: 2 / 12, stage: "proposal", estimate: 10 })
  })
  it("leave out won and lost deals", () =>
    expect(contractTimeline(input({ opportunities: [opportunity({ id: "w", stage: "won" }), opportunity({ id: "l", stage: "lost" })] })).bars).toEqual([]))
})

describe("the solution a bar pays for", () => {
  const solution = (o: Partial<Solution>) => ({ id: "s1", name: "Guest 360", engagementId: null, steps: [], ...o }) as unknown as Solution
  const step = (title: string, paidBy: Solution["steps"][number]["paidBy"]) => ({ title, state: "now", paidBy }) as Solution["steps"][number]

  it("names the solution and the step, following a won opportunity to its contract", () => {
    const solutions = [solution({ steps: [step("Proof", null), step("MVP", { type: "opportunity", id: "o1" })] })]
    const won = opportunity({ id: "o1", stage: "won", engagementId: "e1" })
    const b = bar({ engagements: [contract({ id: "e1", startMonth: "2026-09", endMonth: "2026-12" })], opportunities: [won], solutions }, "e1")
    expect(b.solution).toEqual({ id: "s1", name: "Guest 360", step: { number: 2, title: "MVP" } })
  })
  it.each([
    ["the Now step over the first not done", ["next", "now"], 2],
    ["else the first not done", ["done", "next", "later"], 2],
    ["else the last", ["done", "done"], 2],
  ])("a contract paying for several steps names %s", (_, states, number) => {
    const paid = { type: "contract", id: "e1" } as const
    const steps = states.map((state, i) => ({ ...step(`Step ${i + 1}`, paid), state: state as Solution["steps"][number]["state"] }))
    const b = bar({ engagements: [contract({ id: "e1", startMonth: "2026-09", endMonth: "2026-12" })], solutions: [solution({ steps })] }, "e1")
    expect(b.solution?.step).toEqual({ number, title: `Step ${number}` })
  })
  it("names the Now step of a later solution over a finished one", () => {
    const paid = { type: "contract", id: "e1" } as const
    const solutions = [
      solution({ id: "old", name: "Old", steps: [{ ...step("Done long ago", paid), state: "done" }] }),
      solution({ id: "new", name: "Current", steps: [step("Under way", paid)] }),
    ]
    const b = bar({ engagements: [contract({ id: "e1", startMonth: "2026-09", endMonth: "2026-12" })], solutions }, "e1")
    expect(b.solution).toEqual({ id: "new", name: "Current", step: { number: 1, title: "Under way" } })
  })
  it("names an open opportunity's step too", () => {
    const solutions = [solution({ steps: [step("Card", { type: "opportunity", id: "o1" })] })]
    expect(bar({ opportunities: [opportunity({ id: "o1" })], solutions }, "o1").solution?.step).toEqual({ number: 1, title: "Card" })
  })
  it("falls back to the solution's own contract, with no step", () => {
    const solutions = [solution({ engagementId: "e1" })]
    expect(bar({ engagements: [contract({ id: "e1", startMonth: "2026-09", endMonth: "2026-12" })], solutions }, "e1").solution).toEqual({ id: "s1", name: "Guest 360", step: null })
  })
})

describe("the stat cards and the rows", () => {
  const es = [
    contract({ id: "e1", startMonth: "2026-10", endMonth: "2026-12", defaultDaysPerMonth: 5 }),
    contract({ id: "e2", clientId: "c2", startMonth: "2026-05", endMonth: "2026-08" }),
    contract({ id: "e3", clientId: "c2", startMonth: "2026-08", endMonth: null, defaultDaysPerMonth: 2 }),
  ]
  const timecards = [hours("e1", "2026-10-05", 40), hours("e3", "2026-11-05", 8), hours("e3", "2026-08-05", 8)]
  const opportunities = [opportunity({ id: "o1" }), opportunity({ id: "o2", clientId: "c2", estimatedDaysPerMonth: 10, estimatedDurationMonths: 3 })]

  it("counts the contracts that are not ended, this quarter's planned and logged days, and the open deals", () => {
    const { stats } = contractTimeline(input({ engagements: es, timecards, opportunities }))
    expect(stats).toEqual({ active: 2, quarter: "Q4 2026", planned: 5 * 3 + 2 * 3, logged: 6, openDeals: 2, dealDays: 40 })
  })
  it("never plans a quarter past a contract's budget", () => {
    // 10 d a month over Oct–Dec, 20 contracted.
    const e = contract({ id: "e1", startMonth: "2026-10", endMonth: "2026-12", defaultDaysPerMonth: 10, contractedDays: 20 })
    expect(contractTimeline(input({ engagements: [e] })).stats.planned).toBe(20)
  })
  // No start month and no stored row: the budget starts this month, as Edit Plan's cells do, so October has nothing.
  const unanchored = contract({ id: "u", contractedDays: 80, defaultDaysPerMonth: 10 })
  const older = contract({ id: "o", startMonth: "2025-01", endMonth: "2025-12" })
  it.each([
    ["with an hour logged long before it", [unanchored], [hours("u", "2026-01-12", 8)]],
    ["beside a contract that started long before", [unanchored, older], []],
  ])("plans the quarter of a capped contract with no start %s from this month on", (_, engagements, timecards) => {
    expect(contractTimeline(input({ engagements, timecards })).stats.planned).toBe(20)
  })
  it("keeps this quarter's figures when the window has moved on", () => {
    const { stats } = contractTimeline(input({ from: "2027-01", engagements: es, timecards, opportunities }))
    expect(stats).toMatchObject({ quarter: "Q4 2026", planned: 21, logged: 6 })
  })
  it("groups by client name and lists by start when not grouped", () => {
    const { bars } = contractTimeline(input({ engagements: es, opportunities }))
    expect(bars.map((b) => b.id)).toEqual(["e2", "e3", "e1", "o1", "o2"])
    expect(groupByClient(bars).map((g) => [g.clientName, g.bars.map((b) => b.id)])).toEqual([
      ["Alpine", ["e1", "o1"]],
      ["Brenta", ["e2", "e3", "o2"]],
    ])
  })
})
