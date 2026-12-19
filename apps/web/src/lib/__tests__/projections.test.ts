import { describe, expect, it } from "vitest"

import { billingFallsOff, horizonTotals, needAttention, plannableSources } from "../projections"

import type { RevenueSource } from "@/lib/engagement-burndown"
import type { ProjectionMonth } from "@/lib/projection"
import type { Allocation } from "@/types"

const month = (yearMonth: string, revenue: number, costs = 0, collaborators = 0): ProjectionMonth => ({
  yearMonth,
  lines: [],
  revenue,
  costs,
  collaborators,
  otherCosts: costs - collaborators,
  rent: 0,
})
const series = (...revenues: number[]) => revenues.map((r, i) => month(`2027-${String(i + 1).padStart(2, "0")}`, r))

describe("billingFallsOff", () => {
  it("has nothing to say when nothing is billed", () => {
    expect(billingFallsOff(series(0, 0, 0))).toBeNull()
    expect(billingFallsOff([])).toBeNull()
  })

  it("has no later month to fall in when the peak is the last one", () => {
    expect(billingFallsOff(series(1000, 4000, 9000))).toBeNull()
  })

  it("does not fire at exactly a quarter of the peak", () => {
    expect(billingFallsOff(series(8000, 2000, 2000))).toBeNull()
  })

  it("names the first month under a quarter of the peak, and the peak it fell from", () => {
    expect(billingFallsOff(series(4000, 8000, 5000, 1999, 0))).toEqual({
      yearMonth: "2027-04",
      planned: 1999,
      peak: 8000,
      peakMonth: "2027-02",
    })
  })

  it("reads the first of two equal peaks", () => {
    expect(billingFallsOff(series(8000, 8000, 100))?.peakMonth).toBe("2027-01")
  })
})

describe("horizonTotals", () => {
  const timeline = [month("2027-01", 10000, 3000, 2000), month("2027-02", 6000, 1500, 500), month("2027-03", 9000, 1000, 0)]

  it("adds up the months it is given, and no more", () => {
    expect(horizonTotals(timeline.slice(0, 2))).toEqual({ billed: 16000, rent: 0, collaborators: 2500, other: 2000, costs: 4500, net: 11500 })
    expect(horizonTotals(timeline)).toEqual({ billed: 25000, rent: 0, collaborators: 2500, other: 3000, costs: 5500, net: 19500 })
  })
})

describe("rent in the cards", () => {
  const withRent = (m: ProjectionMonth, rent: number) => ({ ...m, rent })

  it("adds rent to net and reports it apart from billed", () => {
    const t = horizonTotals([withRent(month("2027-01", 10000, 3000, 2000), 1800), withRent(month("2027-02", 6000, 1500, 500), 600)])
    expect(t).toEqual({ billed: 16000, rent: 2400, collaborators: 2500, other: 2000, costs: 4500, net: 13900 })
  })

  it("lets billing fall off whatever the rent is", () => {
    const rented = series(8000, 100, 100).map((m) => withRent(m, 9000))
    expect(billingFallsOff(rented)).toMatchObject({ yearMonth: "2027-02", planned: 100, peak: 8000 })
  })
})

describe("needAttention", () => {
  const capped = (total: number, worked: number, notPlanned: number) => ({ cap: true as const, total, worked, plannedAhead: 0, notPlanned })

  it("counts the contracts over plan and over budget, not the ones left with room or with no cap", () => {
    const rows = [
      capped(40, 28, 3), // days left
      capped(40, 30, -5), // planned past what is left: over plan
      capped(12, 12.5, -3), // worked past the budget
      capped(12, 12.004, 0), // rounding, not an overrun
      { cap: false as const, worked: 31 },
    ]
    expect(needAttention(rows)).toBe(2)
  })
})

const source = (id: string, endMonth: string | null) =>
  ({ kind: "engagement", id, clientName: id, dailyRate: 500, vatApplicable: true, daysPerMonth: 10,
    startMonth: null, endMonth, budgetDays: null, weight: 1 }) as RevenueSource
const row = (engagementId: string, yearMonth: string, days: number) =>
  ({ id: `${engagementId}-${yearMonth}`, engagementId, yearMonth, days }) as Allocation

// A contract closed through the dialog must not stay on the plan as a row of zeros (#156).
describe("plannableSources", () => {
  it("keeps open-ended contracts and those ending this month or later", () => {
    const sources = [source("open", null), source("now", "2026-09"), source("later", "2026-12")]
    expect(plannableSources(sources, [], "2026-09").map((s) => s.id)).toEqual(["open", "now", "later"])
  })

  it("drops a contract ended before the grid, unless days are typed from the grid's first month", () => {
    const sources = [source("ended", "2026-06"), source("stale", "2026-06"), source("zeroed", "2026-06")]
    const allocations = [
      row("ended", "2026-05", 8), // before the grid: its past, not the plan's
      row("stale", "2026-10", 5), // still bills, so it must stay visible and editable
      row("zeroed", "2026-10", 0), // already cleared
    ]
    expect(plannableSources(sources, allocations, "2026-09").map((s) => s.id)).toEqual(["stale"])
  })
})
