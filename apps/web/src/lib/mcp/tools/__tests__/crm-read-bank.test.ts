/**
 * get_plan gives the bank balance ahead, as the Projections page does. Invented names and figures only.
 *
 * The data set, today 15 March 2026, worked by hand:
 *   bank today  Main 10,000 + invoice paid into it 1,000 + 220 VAT = 11,220
 *               Second 2,000 + April's rent paid ahead (600 + 100) = 2,700     → 13,920
 *               (Later opens tomorrow: not open, not counted)
 *   each month  days × €500 + rent 700 − recurring cost 3,000, less rent already received for it
 *   April   4 d: 2,000 + 700 − 700 − 3,000 = −1,000 → 12,920
 *   May     2 d: 1,000 + 700       − 3,000 = −1,300 → 11,620
 *   June            0  + 700       − 3,000 = −2,300 →  9,320
 *   July            0  + 700       − 3,000 = −2,300 →  7,020
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { registerCrmReadTools } from "@/lib/mcp/tools/crm-read"

import type { McpServer } from "@modelcontextprotocol/server"

const { off, rows, reads } = vi.hoisted(() => ({
  off: new Set<string>(),
  rows: {} as Record<string, unknown>,
  reads: [] as string[],
}))

vi.mock("@/modules", () => ({ isModuleOn: (id: string) => !off.has(id) }))
vi.mock("@/lib/backend/server-db", () => ({
  getServerDb: () =>
    new Proxy({}, {
      get: (_t, name: string) => async () => {
        reads.push(name)
        return rows[name] ?? []
      },
    }),
}))

type Handler = (input: Record<string, unknown>, ctx: unknown) => Promise<{ content: { text: string }[] }>
const handlers = new Map<string, Handler>()
registerCrmReadTools({ registerTool: (name: string, _def: unknown, h: Handler) => void handlers.set(name, h) } as unknown as McpServer)

async function call(months = 5) {
  const res = await handlers.get("get_plan")!({ months }, { http: { authInfo: { extra: { userId: "u1" } } } })
  return JSON.parse(res.content[0].text)
}

const day = (d: string) => new Date(`${d}T12:00:00`)
const account = (id: string, openingBalance: number, opening: string) => ({ id, name: id, openingBalance, openingDate: day(opening) })
const payment = (part: "rent" | "contribution", amount: number) => ({
  id: `p-${part}`, kind: "income", direction: "in", amount, date: day("2026-03-10"), accountId: "Second",
  leaseId: "l1", rentMonth: "2026-04", rentPart: part, description: "April rent", createdAt: day("2026-03-10"),
})
const cost = (amount: number) => ({ id: "e1", isRecurring: true, amount, date: day("2026-01-01"), category: "other", description: "Office" })
const floor = (cashFloor: number | null) => (rows.getCompanySettings = { cashFloor })

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] })
  vi.setSystemTime(day("2026-03-15"))
  off.clear()
  reads.length = 0
  Object.assign(rows, {
    getClients: [{ id: "c1", name: "Example Client" }],
    getEngagements: [{ id: "g1", clientId: "c1", dailyRate: 500, defaultDaysPerMonth: 0, contractedDays: null, startMonth: null, isActive: true, amendments: [] }],
    getAllocations: [{ engagementId: "g1", yearMonth: "2026-04", days: 4 }, { engagementId: "g1", yearMonth: "2026-05", days: 2 }],
    getCompanyExpenses: [cost(3000)],
    getCompanyAccounts: [account("Main", 10000, "2026-01-01"), account("Second", 2000, "2026-02-01"), account("Later", 999999, "2026-03-16")],
    getInvoices: [{ id: "i1", clientId: "c1", engagementId: "g1", number: "1", yearMonth: "2026-01", amount: 1000, vat: 220, paidDate: day("2026-02-10"), paidAccountId: "Main", createdAt: day("2026-02-01") }],
    getCompanyMovements: [payment("rent", 600), payment("contribution", 100)],
    getCompanyLoans: [],
    getLeases: [{ id: "l1", tenantId: "t1", property: "Via Esempio 1", room: null, rent: 600, contribution: 100, startDate: "2026-02-01", endDate: "2028-12-31", agreedMonths: {} }],
  })
  floor(10000)
})
afterEach(() => vi.useRealTimers())

describe("get_plan's bank balance", () => {
  it("gives today's balance, each later month's and the first month under the floor", async () => {
    const res = await call()
    expect(res.months.map((m: { yearMonth: string; balance: number | null }) => [m.yearMonth, m.balance])).toEqual([
      ["2026-03", null], ["2026-04", 12920], ["2026-05", 11620], ["2026-06", 9320], ["2026-07", 7020],
    ])
    expect(res.bank).toEqual({ today: 13920, floor: 10000, firstUnderFloor: "2026-06", firstUnderZero: null })
    expect(res.summary).toBe(
      "Plan for 5 months, nothing overbooked. €13,920.00 in the bank today, €7,020.00 at the end of July 2026; first under the €10,000.00 floor at the end of June 2026.",
    )
  })

  it.each([
    ["already under the floor", 20000, 3000, { floor: 20000, firstUnderFloor: "today", firstUnderZero: null }, "; already under the €20,000.00 floor."],
    ["never under it", 5000, 3000, { floor: 5000, firstUnderFloor: null, firstUnderZero: null }, "July 2026."],
    ["no floor set", null, 3000, { floor: null, firstUnderFloor: null, firstUnderZero: null }, "July 2026."],
    // 9,000 a month: April 13,920 + 2,000 − 9,000 = 6,920; May 6,920 + 1,000 + 700 − 9,000 = −380.
    ["under zero", 5000, 9000, { floor: 5000, firstUnderFloor: "2026-05", firstUnderZero: "2026-05" }, "; first under zero at the end of May 2026; first under the €5,000.00 floor at the end of May 2026."],
  ])("%s", async (_name, set, monthly, bank, end) => {
    floor(set)
    rows.getCompanyExpenses = [cost(monthly)]
    const res = await call()
    expect(res.bank).toEqual({ today: 13920, ...bank })
    expect(res.summary.endsWith(end), res.summary).toBe(true)
  })

  it("says it starts under zero", async () => {
    rows.getCompanyAccounts = [account("Main", -20000, "2026-01-01")]
    const res = await call(1)
    expect(res.bank).toEqual({ today: -18780, floor: 10000, firstUnderFloor: "today", firstUnderZero: "today" })
    expect(res.summary).toBe("Plan for 1 month, nothing overbooked. -€18,780.00 in the bank today; already under zero; already under the €10,000.00 floor.")
  })

  // Costs 9,000: April 13,920 + 2,000 − 9,000 = 6,920; May + 1,000 + 700 − 9,000 = −380;
  // June and July, 20 d each: + 10,000 + 700 − 9,000 → 1,320, then 3,020.
  it("names the first month under, though the balance is back above later", async () => {
    floor(5000)
    rows.getCompanyExpenses = [cost(9000)]
    rows.getAllocations = [["2026-04", 4], ["2026-05", 2], ["2026-06", 20], ["2026-07", 20]].map(([yearMonth, days]) => ({ engagementId: "g1", yearMonth, days }))
    const res = await call()
    expect(res.months.map((m: { balance: number | null }) => m.balance)).toEqual([null, 6920, -380, 1320, 3020])
    expect(res.bank).toEqual({ today: 13920, floor: 5000, firstUnderFloor: "2026-05", firstUnderZero: "2026-05" })
    expect(res.summary).toBe(
      "Plan for 5 months, nothing overbooked. €13,920.00 in the bank today, €3,020.00 at the end of July 2026; first under zero at the end of May 2026; first under the €5,000.00 floor at the end of May 2026.",
    )
  })

  // Today −5,000 + 1,220 = −3,780, no costs: April + 2,000 = −1,780; May + 1,700 = −80; June + 700 = 620; July 1,320.
  it("says today for a balance that starts under zero and recovers", async () => {
    rows.getCompanyAccounts = [account("Main", -5000, "2026-01-01")]
    rows.getCompanyExpenses = []
    const res = await call()
    expect(res.months.map((m: { balance: number | null }) => m.balance)).toEqual([null, -1780, -80, 620, 1320])
    expect(res.bank).toEqual({ today: -3780, floor: 10000, firstUnderFloor: "today", firstUnderZero: "today" })
  })

  // April, 30 d on 22 weekdays: 13,920 + 15,000 + 700 − 700 − 3,000 = 25,920.
  it("puts the bank after an overbooking warning", async () => {
    rows.getAllocations = [{ engagementId: "g1", yearMonth: "2026-04", days: 30 }]
    const res = await call(2)
    expect(res.summary).toBe(
      "Plan for 2 months; WARNING: overbooked in 2026-04. €13,920.00 in the bank today, €25,920.00 at the end of April 2026.",
    )
  })

  it("has only today's figure for one month", async () => {
    floor(null)
    const res = await call(1)
    expect(res.months[0].balance).toBeNull()
    expect(res.summary).toBe("Plan for 1 month, nothing overbooked. €13,920.00 in the bank today.")
  })

  it.each([
    ["no account", []],
    ["an account that opens tomorrow", [account("Later", 500, "2026-03-16")]],
  ])("has no balance with %s, and says why", async (_name, accounts) => {
    rows.getCompanyAccounts = accounts
    const res = await call()
    expect(res).not.toHaveProperty("bank")
    expect(res.months[1]).not.toHaveProperty("balance")
    expect(res.summary).toBe("Plan for 5 months, nothing overbooked. No company account open yet: add one in the Cash Book.")
  })

  it("reads nothing of the bank with Accounting off, and says it needs the plugin", async () => {
    off.add("accounting")
    off.add("rent")
    const res = await call()
    expect(res).not.toHaveProperty("bank")
    expect(res.months[1]).not.toHaveProperty("balance")
    expect(res.summary).toBe("Plan for 5 months, nothing overbooked. The bank balance needs the Accounting plugin.")
    for (const read of ["getCompanyAccounts", "getCompanyMovements", "getCompanyLoans", "getInvoices", "getCompanySettings"]) expect(reads).not.toContain(read)
  })
})
