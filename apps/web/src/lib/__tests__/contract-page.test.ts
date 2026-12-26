import { describe, expect, it } from "vitest"

import { marginTable } from "@/lib/assignments"
import { contractFigures } from "@/lib/contract-page"
import { toRevenueSources, computeBurnDown, resolveAllocationGrid } from "@/lib/engagement-burndown"
import { contractRemaining, contractUsage } from "@/lib/engagements"
import { clientBilling } from "@/lib/invoices"

import { ASSIGNMENTS, CLOSED, COLLABORATORS, ENGAGEMENTS, FUTURE, GRAPH, INVOICES, RETAINER, TIMECARDS, TODAY } from "./contract-fixtures"

const figures = (engagement: (typeof ENGAGEMENTS)[number], over: Partial<Parameters<typeof contractFigures>[0]> = {}) =>
  contractFigures({
    engagement, engagements: ENGAGEMENTS, timecards: TIMECARDS, invoices: INVOICES, allocations: [], assignments: ASSIGNMENTS,
    collaborators: COLLABORATORS, today: TODAY, ...over,
  })

describe("contractFigures", () => {
  it("a capped contract with an amendment and a collaborator", () => {
    const f = figures(GRAPH)
    expect(f).toMatchObject({ state: "active", total: 90, used: 13, left: 77 })
    // October 2,080 + November 3,640 + December so far 1,040; the collaborator's two days cost 640.
    expect({ revenue: f.revenue, cost: f.cost }).toEqual({ revenue: 6760, cost: 640 })
    // November's invoice goes to Graph by what it logged that month: 3,640 of 4,990.
    expect(f.toInvoice).toBe(1820)
    expect(f.due).toEqual([{ yearMonth: "2026-11", amount: 1820, days: 3.5, logged: 7 }])
    expect(f.invoiced).toBe(3900)
    expect(f.bills.map((b) => [b.invoice.number, b.part])).toEqual([["25/2026", 1820], ["21/2026", 2080]])
    expect(f.current).toEqual({ logged: 2, planned: 8, worked: 1040 })
    expect(f.months[0]).toMatchObject({ yearMonth: "2026-09", logged: 0 })
    expect(f.quarters.slice(0, 2).map((q) => [q.quarter, q.year, q.sum.logged, q.sum.invoiced])).toEqual([[3, 2026, 0, 0], [4, 2026, 13, 3900]])
    // The table has December at plan (8 days, the collaborator's 2), "so far" above has its 2 logged days.
    expect(f.sum).toMatchObject({ logged: 13, value: 9880, cost: 1280, margin: 8600, invoiced: 3900, toInvoice: 1820 })
  })

  it.each([
    ["with no cap", RETAINER, { state: "active", total: null, left: null, toInvoice: 675, invoiced: 675, revenue: 1350, cost: 0 }],
    ["not started", FUTURE, { state: "future", total: 60, left: 60, toInvoice: 0, invoiced: 0, contractValue: 32400 }],
    ["closed", CLOSED, { state: "closed", total: 5, used: 1, left: 4, toInvoice: 500, invoiced: 0 }],
  ])("a contract %s", (_, engagement, expected) => {
    expect(figures(engagement)).toMatchObject(expected)
  })

  it("the contracts' parts add up to what the client page and Invoices say", () => {
    const billing = clientBilling({ clientId: "c1", engagements: ENGAGEMENTS, timecards: TIMECARDS, invoices: INVOICES, today: TODAY })
    const all = ENGAGEMENTS.map((e) => figures(e))
    expect(all.reduce((s, f) => s + f.toInvoice, 0)).toBe(billing.toInvoice)
    expect(all.reduce((s, f) => s + f.invoiced, 0)).toBe(INVOICES.reduce((s, i) => s + i.amount, 0))
  })

  it("days left and margin are the client card's and Projections' own", () => {
    const f = figures(GRAPH)
    const sources = toRevenueSources({ engagements: ENGAGEMENTS, opportunities: [], clients: [], scenario: "committed" })
    const burn = computeBurnDown({ sources, allocations: [], fromMonth: "2026-12", months: 36 }).find((b) => b.sourceId === "e1")!
    expect(f.left).toBe(contractUsage({ engagement: GRAPH, timecards: TIMECARDS, cells: burn.cells, today: TODAY })!.left)
    const cells = resolveAllocationGrid({ sources, allocations: [], fromMonth: "2026-12", months: 12 }).filter((c) => c.sourceId === "e1")
    const remaining = contractRemaining({ engagement: GRAPH, timecards: TIMECARDS, cells, today: TODAY })
    expect(remaining.cap && remaining.total - remaining.worked).toBe(f.left)
    // The client card's margin table for the quarter, this month at plan.
    const card = marginTable({
      engagement: GRAPH, assignments: ASSIGNMENTS, cells: new Map(burn.cells.map((c) => [c.yearMonth, c])), timecards: TIMECARDS,
      months: ["2026-10", "2026-11", "2026-12"], today: TODAY,
    })
    const q4 = f.quarters.find((q) => q.quarter === 4 && q.year === 2026)!.sum
    expect([q4.value, q4.cost, q4.margin]).toEqual([card.total.revenue, card.total.cost, card.total.margin])
  })

  it("with one contract, to invoice is exactly the client's", () => {
    const own = { engagements: [GRAPH], invoices: INVOICES.slice(0, 1) }
    const billing = clientBilling({ clientId: "c1", ...own, timecards: TIMECARDS, today: TODAY })
    expect(figures(GRAPH, own).toInvoice).toBe(billing.toInvoice)
  })

  it("a month in progress is never to invoice, and a future month has no figures", () => {
    const months = figures(GRAPH).months
    expect(months.find((m) => m.yearMonth === "2026-12")).toMatchObject({ toInvoice: 0, logged: 2, value: 4160 })
    expect(months.find((m) => m.yearMonth === "2027-01")).toMatchObject({ planned: 8, logged: 0, value: 0, cost: 0 })
  })
})
