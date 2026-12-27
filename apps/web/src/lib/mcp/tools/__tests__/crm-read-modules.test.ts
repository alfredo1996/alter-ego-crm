/**
 * The company read tools in a deployment that leaves invoicing out: a left-out
 * module's parts are absent from what a tool says, not only from what it lists.
 */
import { setAppLanguage } from "@alter-ego/kernel/locale"
import { addMonths, subMonths, format } from "date-fns"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { registerCrmReadTools } from "@/lib/mcp/tools/crm-read"

import type { McpServer } from "@modelcontextprotocol/server"

const { off, rows } = vi.hoisted(() => ({
  off: new Set<string>(),
  rows: {} as Record<string, unknown[]>,
}))

vi.mock("@/modules", () => ({ isModuleOn: (id: string) => !off.has(id) }))
vi.mock("@/lib/backend/server-db", () => ({
  getServerDb: () => new Proxy({}, { get: (_t, name: string) => async () => rows[name] ?? [] }),
}))

type Handler = (input: Record<string, unknown>, ctx: unknown) => Promise<{ content: { text: string }[]; isError?: boolean }>
const handlers = new Map<string, Handler>()
registerCrmReadTools({ registerTool: (name: string, _def: unknown, h: Handler) => void handlers.set(name, h) } as unknown as McpServer)

async function call(tool: string, input: Record<string, unknown> = {}) {
  const res = await handlers.get(tool)!(input, { http: { authInfo: { extra: { userId: "u1" } } } })
  return { ...JSON.parse(res.content[0].text), isError: res.isError }
}

const last = format(subMonths(new Date(), 1), "yyyy-MM")

beforeEach(() => {
  off.clear()
  rows.getCompanyAccounts = [{ id: "a1", name: "Bank", openingBalance: 0, openingDate: new Date(`${last}-01T00:00:00`), statementBalance: null, statementDate: null }]
  rows.getCompanyExpenses = [
    { id: "e1", description: "Laptop", amount: 900, date: new Date(`${last}-10T00:00:00`), isRecurring: false, accountId: "a1", files: [] },
  ]
  rows.getInvoices = []
})

describe("get_revenue without accounting", () => {
  it.each(["invoiced", "paid"])("refuses basis %s with a sentence naming the plugin", async (basis) => {
    off.add("accounting")
    const res = await call("get_revenue", { from: last, basis })
    expect(res.isError).toBe(true)
    expect(res.error).toBe(`Basis '${basis}' needs the Accounting plugin, which this deployment does not run. Ask for basis 'accrued'.`)
  })

  it("still answers the contract basis", async () => {
    off.add("accounting")
    expect((await call("get_revenue", { from: last })).isError).toBeUndefined()
  })
})

// The MCP layer answers in English whatever language the app shows (#88): the kernel's global language is
// the app's, so the tools pass "en" themselves.
describe("the replies stay English when the app is Italian", () => {
  afterEach(() => setAppLanguage("en"))

  it("names the month of get_month_end in English", async () => {
    setAppLanguage("it")
    const res = await call("get_month_end", { month: last })
    expect(res.summary).toMatch(new RegExp(`^${format(subMonths(new Date(), 1), "MMMM yyyy")}`))
  })
})

describe("get_unbilled under an invoice still running", () => {
  it("calls it provisional, from which invoice, and suggests no second one", async () => {
    const thisMonth = format(new Date(), "yyyy-MM")
    rows.getClients = [{ id: "c1", name: "Nordwind", isActive: true }]
    rows.getEngagements = [{ id: "k1", clientId: "c1", name: "Retainer", dailyRate: 500, vatApplicable: false, startMonth: null, endMonth: null, isActive: true }]
    rows.getTimecards = [{ engagementId: "k1", date: `${last}-10`, hours: 80 }]
    // €5,000 over last month and this one: an even share each, so €2,500 can still move back.
    rows.getInvoices = [{ id: "i1", clientId: "c1", number: "5/2026", fromMonth: last, yearMonth: thisMonth, amount: 5000, vat: 0, createdAt: new Date() }]
    const res = await call("get_unbilled")
    expect(res.total).toBe(0)
    expect(res.clients).toHaveLength(1)
    expect(res.clients[0]).toMatchObject({ toInvoice: 0, provisional: 2500 })
    expect(res.clients[0].months.find((m: { yearMonth: string }) => m.yearMonth === last)).toMatchObject({ yearMonth: last, unbilled: 0, provisional: 2500, provisionalFrom: ["5/2026"] })
    expect(res.clients[0]).not.toHaveProperty("suggestions")
    expect(res.summary).toMatch(/Provisional, not to invoice yet: Nordwind: €2,500\.00 to come from 5\/2026 \(.+\), final once \w+ \d{4} ends\./)
  })
})

describe("list_clients and a contract past its last day", () => {
  it("leaves it out of activeMonthly", async () => {
    rows.getClients = [{ id: "c1", name: "Nordwind", isActive: true }]
    const k = { clientId: "c1", dailyRate: 500, startMonth: null, endDate: null, isActive: true }
    rows.getEngagements = [
      { ...k, id: "k1", defaultDaysPerMonth: 4, endMonth: null },
      { ...k, id: "k2", defaultDaysPerMonth: 5, endMonth: last },
    ]
    rows.getOpportunities = []
    expect((await call("list_clients")).clients[0].activeMonthly).toBe(2000)
  })
})

describe("a contract past its last day or not started yet", () => {
  beforeEach(() => {
    rows.getClients = [{ id: "c1", name: "Nordwind", isActive: true }]
    rows.getOpportunities = []
    rows.getMeetings = []
    rows.getAllocations = []
    rows.getTimecards = []
  })
  const k = { id: "k1", clientId: "c1", name: "Retainer", dailyRate: 500, defaultDaysPerMonth: 6, startMonth: null, endDate: null, endMonth: null, isActive: true }

  it.each([
    ["get_client", { client: "Nordwind" }, "Nordwind: 0 active contracts, 0 open opportunities."],
    ["list_meetings", {}, "0 active contracts. No meetings."],
  ])("%s does not count it as active", async (tool, input, summary) => {
    rows.getEngagements = [{ ...k, endMonth: last }]
    expect((await call(tool, input)).summary).toBe(summary)
  })

  it("list_clients prices one that starts later at its start month's rate", async () => {
    const start = format(addMonths(new Date(), 2), "yyyy-MM")
    rows.getEngagements = [{ ...k, startMonth: start, amendments: [{ from: start, dailyRate: 550, addedDays: null }] }]
    expect((await call("list_clients")).clients[0].activeMonthly).toBe(3300)
  })
})
