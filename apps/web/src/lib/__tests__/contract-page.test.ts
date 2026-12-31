import { describe, expect, it } from "vitest"

import { marginTable } from "@/lib/assignments"
import { contractFigures } from "@/lib/contract-page"
import { toRevenueSources, computeBurnDown, resolveAllocationGrid } from "@/lib/engagement-burndown"
import { contractRemaining, contractUsage } from "@/lib/engagements"
import { clientBilling, contractBilling } from "@/lib/invoices"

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
    expect(f.due).toEqual([{ yearMonth: "2026-11", amount: 1820, clientAmount: 2495, days: 3.5, logged: 7 }])
    expect(f.invoiced).toBe(3900)
    expect(f.bills.map((b) => [b.invoice.number, b.part])).toEqual([["25/2026", 1820], ["21/2026", 2080]])
    expect(f.current).toEqual({ logged: 2, planned: 8, worked: 1040 })
    expect(f.months[0]).toMatchObject({ yearMonth: "2026-09", logged: 0 })
    expect(f.quarters.slice(0, 2).map((q) => [q.quarter, q.year, q.sum.logged, q.sum.invoiced])).toEqual([[3, 2026, 0, 0], [4, 2026, 13, 3900]])
    // The table has December and later at plan (the 90 days less the plan of three past months), "so far" above what was logged.
    expect(f.sum).toMatchObject({ logged: 13, planned: 90, value: 40040, cost: 6400, margin: 33640, invoiced: 3900, toInvoice: 1820 })
  })

  it.each([
    ["with no cap", RETAINER, { state: "active", total: null, left: null, toInvoice: 675, invoiced: 675, revenue: 1350, cost: 0 }],
    ["not started", FUTURE, { state: "future", total: 60, left: 60, toInvoice: 0, invoiced: 0, contractValue: 32400 }],
    ["closed", CLOSED, { state: "closed", total: 5, used: 1, left: 4, toInvoice: 500, invoiced: 0 }],
  ])("a contract %s", (_, engagement, expected) => {
    expect(figures(engagement)).toMatchObject(expected)
  })

  it("a month before the contract starts is not on it: no row, no invoice", () => {
    const april = [{ ...INVOICES[0], yearMonth: "2026-04" }]
    const f = figures(RETAINER, { engagements: [RETAINER], timecards: [], invoices: april })
    expect({ first: f.months[0].yearMonth, invoiced: f.invoiced, bills: f.bills }).toEqual({ first: "2026-10", invoiced: 0, bills: [] })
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
  })

  // In a quarter's last month and in its first one: the months after today are at plan on both.
  it.each([TODAY, "2026-10-05"])("on %s the quarter is the client card's margin table", (today) => {
    const sources = toRevenueSources({ engagements: ENGAGEMENTS, opportunities: [], clients: [], scenario: "committed" })
    const burn = computeBurnDown({ sources, allocations: [], fromMonth: today.slice(0, 7), months: 36 }).find((b) => b.sourceId === "e1")!
    const card = marginTable({
      engagement: GRAPH, assignments: ASSIGNMENTS, cells: new Map(burn.cells.map((c) => [c.yearMonth, c])), timecards: TIMECARDS,
      months: ["2026-10", "2026-11", "2026-12"], today,
    })
    const q4 = figures(GRAPH, { today }).quarters.find((q) => q.quarter === 4 && q.year === 2026)!.sum
    expect([q4.value, q4.cost, q4.margin]).toEqual([card.total.revenue, card.total.cost, card.total.margin])
  })

  it("splits a month nobody logged by the days each budget still allows", () => {
    // 10 d a month from October: a has 25 d, so 5 are left for December, against b's 10.
    const plan = { startMonth: "2026-10", defaultDaysPerMonth: 10, dailyRate: 500 }
    const both = [{ ...RETAINER, ...plan, id: "a", contractedDays: 25 }, { ...RETAINER, ...plan, id: "b" }]
    const invoices = [{ ...INVOICES[0], yearMonth: "2026-12", amount: 3000 }]
    expect(both.map((e) => figures(e, { engagements: both, timecards: [], invoices }).invoiced)).toEqual([1000, 2000])
  })

  it("with one contract, to invoice is exactly the client's", () => {
    const own = { engagements: [GRAPH], invoices: INVOICES.slice(0, 1) }
    const billing = clientBilling({ clientId: "c1", ...own, timecards: TIMECARDS, today: TODAY })
    expect(figures(GRAPH, own).toInvoice).toBe(billing.toInvoice)
  })

  it("a month in progress is never to invoice, and a future month is at plan", () => {
    const months = figures(GRAPH).months
    expect(months.find((m) => m.yearMonth === "2026-12")).toMatchObject({ toInvoice: 0, logged: 2, value: 4160 })
    expect(months.find((m) => m.yearMonth === "2027-01")).toMatchObject({ planned: 8, logged: 0, value: 4160, cost: 640, invoiced: 0 })
  })

  it("an hourly contract keeps an odd number of hours exact", () => {
    const hourly = { ...RETAINER, unit: "hour" as const }
    const f = figures(hourly, { engagements: [hourly], invoices: [], timecards: [{ ...TIMECARDS[0], engagementId: "e2", date: "2026-11-05", hours: 5 }] })
    const q4 = f.quarters.find((q) => q.quarter === 4)!.sum
    expect([f.due[0].days, f.months.find((m) => m.yearMonth === "2026-11")!.logged, q4.logged, f.sum.logged]).toEqual([0.625, 0.625, 0.625, 0.625])
  })

  it("with no start month no past plan is invented, whatever another client was billed", () => {
    const open = { ...GRAPH, startMonth: null, contractedDays: 20, defaultDaysPerMonth: 5, amendments: [] }
    const other = { ...INVOICES[0], id: "x", clientId: "c2", yearMonth: "2025-01" }
    for (const invoices of [[], [other]]) {
      const f = figures(open, { engagements: [open], invoices })
      expect(f.months[0]).toMatchObject({ yearMonth: "2026-10", planned: 0 })
      expect(f.sum.planned).toBe(20)
    }
  })

  it.each([
    ["an end month beyond three years", { contractedDays: null, endMonth: "2030-12" }, 250, "2030-12"],
    ["a budget and no end", { contractedDays: 300, endMonth: null }, 300, "2031-10"],
  ])("plans every month of a contract with %s", (_, terms, planned, last) => {
    const long = { ...RETAINER, ...terms, defaultDaysPerMonth: 5, startMonth: "2026-11" }
    const f = figures(long, { engagements: [long], timecards: [], invoices: [] })
    expect([f.sum.planned, f.months.at(-1)!.yearMonth]).toEqual([planned, last])
  })

  it("splits a month nobody logged between contracts with no start month by their default days", () => {
    const open = (id: string, defaultDaysPerMonth: number) => ({ ...RETAINER, id, defaultDaysPerMonth, startMonth: null })
    const engagements = [open("a", 4), open("b", 8)]
    const invoices = [{ ...INVOICES[0], yearMonth: "2026-11", amount: 1200 }]
    expect(engagements.map((e) => figures(e, { engagements, timecards: [], invoices }).invoiced)).toEqual([400, 800])
  })

  it("says no days where a credit note leaves more to invoice than was logged", () => {
    const credit = { ...INVOICES[0], id: "cn", yearMonth: "2026-11", amount: -500 }
    const f = figures(RETAINER, { engagements: [RETAINER], invoices: [credit] })
    expect(f.due).toEqual([{ yearMonth: "2026-11", amount: 1850, clientAmount: 1850, days: null, logged: 3 }])
  })

  it("prices a month and the contract at the amended rate", () => {
    const raised = { ...GRAPH, amendments: [{ from: "2026-11", dailyRate: 600, addedDays: null, lastDay: null, lastDayBefore: null, note: null }] }
    const f = figures(raised, { engagements: [raised], invoices: [] })
    expect(f.due.map((d) => [d.yearMonth, d.amount, d.days])).toEqual([["2026-10", 2080, 4], ["2026-11", 4200, 7]])
    expect(f.rate).toBe(600)
  })

  it("reads the rate of a contract not started from its start month", () => {
    const raised = { ...FUTURE, amendments: [{ from: "2027-02", dailyRate: 600, addedDays: null, lastDay: null, lastDayBefore: null, note: null }] }
    expect(figures(raised, { engagements: [raised] })).toMatchObject({ rate: 600, contractValue: 36000 })
  })
})

describe("contractBilling: a month's invoice between a client's contracts", () => {
  const at = new Date(2026, 0, 1)
  const contract = (id: string, defaultDaysPerMonth = 4) => ({ ...RETAINER, id, defaultDaysPerMonth, startMonth: "2026-10" })
  const worked = (id: string, hours: number, date = "2026-10-05") => ({ ...TIMECARDS[0], id, engagementId: id, date, hours })
  const bill = (yearMonth: string, amount: number, fromMonth: string | null = null) => ({ ...INVOICES[0], id: yearMonth, yearMonth, fromMonth, amount, createdAt: at })
  const split = (engagements: (typeof ENGAGEMENTS)[number][], timecards: (typeof TIMECARDS)[number][], invoices: (typeof INVOICES)[number][]) =>
    engagements.map((engagement) => {
      const planned = (id: string) => engagements.find((e) => e.id === id)!.defaultDaysPerMonth
      const { bills } = contractBilling({ engagement, engagements, timecards, invoices, planned, today: TODAY })
      return Math.round(bills.reduce((s, b) => s + b.part, 0) * 100) / 100
    })

  it.each([
    ["by what each logged", [contract("a"), contract("b")], [worked("a", 24), worked("b", 8)], [bill("2026-10", 4000)], [3000, 1000]],
    ["a period invoice over months without hours, to the only contract", [contract("a")], [worked("a", 16)], [bill("2026-12", 6000, "2026-10")], [6000]],
    ["a month nobody logged, by planned days, the last taking the remainder", [contract("a"), contract("b", 8)], [], [bill("2026-11", 1000)], [333.33, 666.67]],
    ["equal contracts without losing a cent", [contract("a"), contract("b"), contract("c")], [worked("a", 8), worked("b", 8), worked("c", 8)], [bill("2026-10", 1000)], [333.33, 333.33, 333.34]],
    ["the month under way by plan, not by who logged first", [contract("a"), contract("b")], [worked("a", 8, "2026-12-01")], [bill("2026-12", 5000)], [2500, 2500]],
    ["the month under way by the value planned, not the days", [contract("a"), { ...contract("b"), dailyRate: 900 }], [], [bill("2026-12", 3000)], [1000, 2000]],
    ["a past month nobody logged by the value planned", [contract("a"), { ...contract("b"), dailyRate: 900 }], [], [bill("2026-11", 3000)], [1000, 2000]],
    // Months in which no contract was running (#244): they belong to none, so the client alone holds them.
    ["nothing of a month before every contract starts", [{ ...contract("a"), startMonth: "2026-07" }, contract("b"), { ...contract("c"), startMonth: "2027-01" }], [], [bill("2026-04", 3000)], [0, 0, 0]],
    ["nothing of a month before the only contract starts", [contract("a")], [], [bill("2026-04", 1000)], [0]],
    ["all of its last month to a closed contract that ran", [{ ...contract("a"), isActive: false, endMonth: "2026-11" }], [], [bill("2026-11", 1000)], [1000]],
    ["nothing to a contract closed before it started", [contract("a"), { ...contract("b"), isActive: false }], [], [bill("2026-11", 1000)], [1000, 0]],
    ["only the covered months of a period invoice, 1,000 each for October and November", [contract("a"), contract("b")], [], [bill("2026-11", 4000, "2026-08")], [1000, 1000]],
    ["a month before the start still to the contract that logged it", [contract("a"), { ...contract("b"), startMonth: "2027-01" }], [worked("b", 8, "2026-04-06")], [bill("2026-04", 1000)], [0, 1000]],
    ["nothing to a contract only planned after its end", [{ ...contract("a"), endMonth: "2026-10" }], [], [bill("2026-11", 1000)], [0]],
    ["nothing of a credit note for a month nobody covers", [contract("a"), contract("b")], [], [bill("2026-04", -500)], [0, 0]],
  ])("splits %s", (_, engagements, timecards, invoices, expected) => {
    expect(split(engagements, timecards, invoices)).toEqual(expected)
  })

  // What is left to invoice comes from hours, so a contract holds it even outside its dates. The one exception is
  // a credit note on a month nobody worked or covers: the client page asks for it again, no contract does, and
  // contractBilling says how much that is.
  it.each([
    ["hours logged before the start", [worked("a", 8, "2026-04-06")], [], 450, 450, 0],
    ["a credit note on a month nobody covers", [worked("a", 8, "2026-04-06")], [bill("2026-04", 450), bill("2026-05", -500)], 500, 0, 500],
  ])("to invoice from %s", (_, timecards, invoices, ofClient, ofContract, ofNone) => {
    const engagement = contract("a")
    expect(clientBilling({ clientId: "c1", engagements: [engagement], timecards, invoices, today: TODAY }).toInvoice).toBe(ofClient)
    const { months, unassigned } = contractBilling({ engagement, engagements: [engagement], timecards, invoices, planned: () => 0, today: TODAY })
    expect(unassigned).toBe(ofNone)
    expect([...months.values()].reduce((s, m) => s + m.unbilled, 0)).toBe(ofContract)
  })
})
