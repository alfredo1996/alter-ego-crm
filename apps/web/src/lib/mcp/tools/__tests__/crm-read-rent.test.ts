/**
 * get_plan and get_quarters count the rent a lease asks for, and the rent received for an ended month, as the
 * Projections page does; with Rent left out they answer as before. Invented tenants and figures only.
 */
import { format, subMonths } from "date-fns"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { registerCrmReadTools } from "@/lib/mcp/tools/crm-read"

import type { McpServer } from "@modelcontextprotocol/server"

const { off, rows, reads } = vi.hoisted(() => ({
  off: new Set<string>(),
  rows: {} as Record<string, unknown[]>,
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

type Handler = (input: Record<string, unknown>, ctx: unknown) => Promise<{ content: { text: string }[]; isError?: boolean }>
const handlers = new Map<string, Handler>()
registerCrmReadTools({ registerTool: (name: string, _def: unknown, h: Handler) => void handlers.set(name, h) } as unknown as McpServer)

async function call(tool: string, input: Record<string, unknown> = {}) {
  const res = await handlers.get(tool)!(input, { http: { authInfo: { extra: { userId: "u1" } } } })
  return { ...JSON.parse(res.content[0].text), isError: res.isError }
}

const now = new Date()
const here = format(now, "yyyy-MM")
const last = format(subMonths(now, 1), "yyyy-MM")
const lease = {
  id: "l1", tenantId: "t1", property: "Via Esempio 1", room: null, rent: 600, contribution: 100,
  startDate: `${last}-01`, endDate: `${now.getFullYear() + 2}-12-31`, agreedMonths: {},
}
const payment = (part: "rent" | "contribution", amount: number) => ({
  id: `p-${part}`, kind: "income", direction: "in", amount, leaseId: "l1", rentMonth: last, rentPart: part,
  // Dated this month, covering last month: the rent counts where it was due.
  date: now, createdAt: now,
})

beforeEach(() => {
  off.clear()
  reads.length = 0
  rows.getLeases = [lease]
  rows.getInvoices = []
  rows.getCompanyMovements = [payment("rent", 600), payment("contribution", 100)]
})

describe("get_plan with rent", () => {
  it("gives each month its rent, keeps revenue to the contracts and counts rent in the net", async () => {
    const res = await call("get_plan", { months: 3 })
    expect(res.months.map((m: { rent: number }) => m.rent)).toEqual([700, 700, 700])
    expect(res.months.map((m: { revenue: number }) => m.revenue)).toEqual([0, 0, 0])
    expect(res.months.map((m: { net: number }) => m.net)).toEqual([700, 700, 700])
    expect(res.totals).toMatchObject({ revenue: 0, rent: 2100, net: 2100 })
  })

  it("answers as before with Rent left out, and reads no lease", async () => {
    off.add("rent")
    const res = await call("get_plan", { months: 3 })
    expect(res.months[0]).not.toHaveProperty("rent")
    expect(res.totals).toEqual({ revenue: 0, collaborators: 0, other: 0, costs: 0, net: 0 })
    expect(reads).not.toContain("getLeases")
  })
})

describe("get_quarters with rent", () => {
  const year = Number(last.slice(0, 4))
  const monthOf = (res: { quarters: { months: { yearMonth: string; rent?: number; net: number }[] }[] }, ym: string) =>
    res.quarters.flatMap((q) => q.months).find((m) => m.yearMonth === ym)!

  it("adds the rent received to an ended month by the month it covers, and the rent expected to this one", async () => {
    const res = await call("get_quarters", { year })
    expect(monthOf(res, last)).toMatchObject({ rent: 700, net: 700 })
    // This month has the 700 expected, not that plus the 700 paid in it for last month.
    if (here.startsWith(String(year))) expect(monthOf(res, here)).toMatchObject({ rent: 700, net: 700 })
    expect(res.totals.rent).toBeGreaterThanOrEqual(700)
  })

  it("keeps a lease payment with a document reference out of revenue: the invoice is the revenue, the payment the rent", async () => {
    rows.getInvoices = [{ id: "i1", clientId: null, engagementId: null, yearMonth: last, fromMonth: null, amount: 1000, vat: 220, createdAt: now }]
    rows.getCompanyMovements = [{ ...payment("rent", 600), documentRef: "14/26" }, { ...payment("contribution", 100), documentRef: "14/26" }]
    expect(monthOf(await call("get_quarters", { year }), last)).toMatchObject({ revenue: 1000, rent: 700 })
  })

  it("answers as before with Rent left out", async () => {
    off.add("rent")
    const res = await call("get_quarters", { year })
    expect(monthOf(res, last)).not.toHaveProperty("rent")
    expect(monthOf(res, last).net).toBe(0)
    expect(reads).not.toContain("getLeases")
  })
})
