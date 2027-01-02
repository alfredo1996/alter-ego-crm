/**
 * The company read tools in a deployment that leaves invoicing out: a left-out
 * module's parts are absent from what a tool says, not only from what it lists.
 */
import { setAppLanguage } from "@alter-ego/kernel/locale"
import { InMemoryTransport, McpServer } from "@modelcontextprotocol/server"
import { addMonths, subMonths, format } from "date-fns"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { registerCrmReadTools } from "@/lib/mcp/tools/crm-read"

const { off, reads, rows } = vi.hoisted(() => ({
  off: new Set<string>(),
  reads: [] as string[],
  rows: {} as Record<string, unknown[]>,
}))

vi.mock("@/modules", () => ({ isModuleOn: (id: string) => !off.has(id) }))
vi.mock("@/lib/backend/server-db", () => ({
  getServerDb: () => new Proxy({}, { get: (_t, name: string) => async () => (reads.push(name), rows[name] ?? []) }),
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
  reads.length = 0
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

// Through the SDK: the schema an assistant is shown and the validation it meets (#247).
describe("get_revenue says which figure it gives", () => {
  type Reply = { tools: { name: string; description: string; inputSchema: { required?: string[] } }[]; content: { text: string }[]; isError?: boolean }

  async function session() {
    const server = new McpServer({ name: "test", version: "0" }, { capabilities: { tools: {} } })
    registerCrmReadTools(server)
    const [client, serverSide] = InMemoryTransport.createLinkedPair()
    await server.connect(serverSide)
    let id = 0
    const request = (method: string, params: Record<string, unknown>) =>
      new Promise<Reply>((resolve) => {
        client.onmessage = (m) => resolve((m as unknown as { result: Reply }).result)
        void client.send({ jsonrpc: "2.0", id: ++id, method, params })
      })
    await client.start()
    await request("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "test", version: "0" } })
    return request
  }

  const revenue = async (input: Record<string, unknown>) => {
    const res = await (await session())("tools/call", { name: "get_revenue", arguments: input })
    return { isError: res.isError === true, text: res.content[0].text }
  }
  const answer = async (input: Record<string, unknown>) => JSON.parse((await revenue(input)).text)

  beforeEach(() => {
    vi.stubEnv("ALTER_EGO_USER_ID", "u1")
    // Planned: 10 days × €500 = €5,000. Invoiced for the month: €3,000 + €1,200.
    rows.getClients = [{ id: "c1", name: "Nordwind", isActive: true }]
    rows.getEngagements = [{ id: "k1", clientId: "c1", name: "Retainer", dailyRate: 500, vatApplicable: false, startMonth: null, endMonth: null, isActive: true }]
    rows.getAllocations = [{ engagementId: "k1", yearMonth: last, days: 10 }]
    const invoice = { clientId: "c1", fromMonth: null, yearMonth: last, vat: 0, paidDate: null }
    rows.getInvoices = [{ ...invoice, id: "i1", amount: 3000, paidDate: new Date(`${last}-20T00:00:00`) }, { ...invoice, id: "i2", amount: 1200 }]
  })
  afterEach(() => vi.unstubAllEnvs())

  it.each([
    [false, true],
    [true, false],
  ])("accounting off %s: basis is in the listed schema's required: %s", async (isOff, required) => {
    if (isOff) off.add("accounting")
    const { tools } = await (await session())("tools/list", {})
    const { description, inputSchema } = tools.find((t) => t.name === "get_revenue")!
    expect(inputSchema.required?.includes("basis")).toBe(required)
    // Each owner phrase sits under the value that answers it, and only where that value exists.
    if (isOff) expect(description).not.toMatch(/«quanto|get_quarters/)
    else {
      expect(description).toMatch(/'invoiced':.*«quanto ho fatturato.*'paid':.*«quanto ho incassato.*'accrued':/)
      expect(description).toMatch(/«quanto farò quest'anno\?»[^.]*get_quarters/)
    }
  })

  const refusal = (message: string) => `Input validation error: Invalid arguments for tool get_revenue: basis: ${message}`
  const oneOf =
    "basis must be one of: 'invoiced' = what was invoiced (the real invoices), 'paid' = money collected, " +
    "'accrued' = planned work from the plan, for months ahead."
  const onlyAccrued = "basis must be left out or be 'accrued' (planned work): this deployment does not run Accounting."

  it.each([
    [false, null, oneOf],
    [false, "competenza", oneOf],
    [true, null, onlyAccrued],
    [true, "competenza", onlyAccrued],
  ])("accounting off %s: refuses basis %s with what it may be", async (isOff, basis, message) => {
    if (isOff) off.add("accounting")
    expect(await revenue({ from: last, basis })).toEqual({ isError: true, text: refusal(message) })
  })

  it("refuses a call without basis, naming what each value means, and reads nothing", async () => {
    const res = await revenue({ from: last })
    expect(res).toEqual({
      isError: true,
      text: refusal(oneOf),
    })
    expect(reads).toEqual([])
  })

  it("gives the invoices as Invoiced and the plan as Planned work", async () => {
    const invoiced = await answer({ from: last, basis: "invoiced" })
    expect(invoiced.total).toBe(4200)
    expect(invoiced.summary).toBe(`Invoiced ${last}: €4200 net over 2 invoices (VAT €0).`)
    const paid = await answer({ from: last, basis: "paid" })
    expect(paid.summary).toBe(`Collected ${last}: €3000 net over 1 invoice (VAT €0).`)
    const weighted = await answer({ from: last, basis: "accrued", scenario: "weighted" })
    expect(weighted.summary).toBe(`Planned work ${last} (weighted): €5000.`)
    const accrued = await answer({ from: last, basis: "accrued" })
    expect(accrued.total).toBe(5000)
    expect(accrued.summary).toBe(`Planned work ${last} (committed): €5000.`)
  })

  it("answers with the plan, and says so, where accounting is off and basis is left out", async () => {
    off.add("accounting")
    expect(await answer({ from: last })).toMatchObject({ basis: "accrued", summary: `Planned work ${last} (committed): €5000.` })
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

describe("find_context", () => {
  const meeting = (i: number) => ({
    id: `m${String(i).padStart(2, "0")}`, clientId: "c1", date: "2026-03-01", text: Array(3).fill(`zz ${"word ".repeat(100)}`).join("\n"),
  })
  beforeEach(() => {
    rows.getClients = [{ id: "c1", name: "Nordwind", isActive: true }]
    for (const read of ["getEngagements", "getOpportunities", "getSolutions", "getTasks", "getJournal"]) rows[read] = []
    rows.getMeetings = Array.from({ length: 50 }, (_, i) => meeting(i))
  })

  it("stops a page before 30,000 characters and says where the next starts", async () => {
    const res = await call("find_context", { words: ["zz"], limit: 50 })
    const each = JSON.stringify(res.matches[0]).length
    expect(res.shown).toBe(Math.floor(30_000 / each))
    expect(res.shown).toBeLessThan(50)
    expect(res).toMatchObject({ total: 50, nextOffset: res.shown })
  })

  it("gives at least one match, however long", async () => {
    rows.getMeetings = []
    rows.getTasks = ["t1", "t2"].map((id) => ({ id, clientId: "c1", engagementId: null, title: `zz ${"x".repeat(40_000)}`, labels: [] }))
    expect(await call("find_context", { words: ["zz"] })).toMatchObject({ total: 2, shown: 1, nextOffset: 1 })
  })

  it("keeps to the limit", async () => {
    expect(await call("find_context", { words: ["zz"], limit: 4 })).toMatchObject({ total: 50, shown: 4, nextOffset: 4 })
  })

  it.each([
    [false, "notes on hours are in list_time, deadlines in list_deadlines, invoices in list_invoices."],
    [true, "notes on hours are in list_time, deadlines in list_deadlines."],
  ])("accounting off %s: says where else to look", async (isOff, tail) => {
    if (isOff) off.add("accounting")
    const { summary } = await call("find_context", { words: ["quantum"] })
    expect(summary.slice(summary.indexOf("notes on hours"))).toBe(tail)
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

// An invoice over several months is shared over them, as the pages do (#261). Today 15 November 2026.
describe("get_revenue invoiced shares an invoice over its months", () => {
  type Row = { key: string; revenue: number; vat: number; count: number }
  const invoice = (id: string, fromMonth: string | null, yearMonth: string, amount: number, vat: number) => ({
    id, number: id, clientId: "c1", fromMonth, yearMonth, amount, vat, paidDate: null, createdAt: new Date("2026-07-01"),
  })
  const revenue = (from: string, to: string, extra: Record<string, unknown> = {}) =>
    call("get_revenue", { from, to, basis: "invoiced", ...extra })

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] })
    vi.setSystemTime(new Date("2026-11-15T12:00:00"))
    rows.getClients = [{ id: "c1", name: "Nordwind" }]
    rows.getEngagements = [{ id: "k1", clientId: "c1", dailyRate: 500, startMonth: null, endMonth: null, isActive: true }]
    rows.getTimecards = []
    rows.getCompanyExpenses = []
    rows.getCompanyAccounts = []
    rows.getInvoices = [invoice("7/2026", "2026-09", "2026-10", 2000, 440)]
  })
  afterEach(() => vi.useRealTimers())

  it.each([
    ["2026-09", "2026-09", 1000, 220],
    ["2026-10", "2026-10", 1000, 220],
    ["2026-09", "2026-10", 2000, 440],
    ["2026-07", "2026-09", 1000, 220],
  ])("%s to %s: €%s", async (from, to, total, vat) => {
    expect(await revenue(from, to)).toMatchObject({ total, vat })
  })

  it("gives get_quarters' figure for every ended month, hours weighing one more", async () => {
    rows.getInvoices = [invoice("1/2026", "2026-07", "2026-10", 1000.01, 219.99), invoice("2/2026", null, "2026-08", 500, 110)]
    rows.getTimecards = [["2026-07-06", 8], ["2026-08-03", 24], ["2026-10-05", 5]].map(([date, hours]) => ({ engagementId: "k1", date, hours }))
    const byMonth: Row[] = (await revenue("2026-07", "2026-10")).rows
    const quarters: { months: { yearMonth: string; revenue: number }[] }[] = (await call("get_quarters", { year: 2026 })).quarters
    const pages = quarters.flatMap((q) => q.months).filter((m) => m.yearMonth >= "2026-07" && m.yearMonth <= "2026-10")
    expect(byMonth.map((r) => [r.key, r.revenue])).toEqual(pages.map((m) => [m.yearMonth, m.revenue]))
    // September has no hours: €0, and the invoice still counted.
    expect(byMonth[2]).toEqual({ key: "2026-09", revenue: 0, vat: 0, count: 1 })
  })

  it("splits across quarters and counts an invoice once in a row", async () => {
    rows.getInvoices = [invoice("1/2026", "2026-09", "2026-10", 2000, 440), invoice("2/2026", "2026-07", "2026-09", 300, 66)]
    expect((await revenue("2026-07", "2026-12", { groupBy: "quarter" })).rows).toEqual([
      { key: "2026-Q3", revenue: 1300, vat: 286, count: 2 },
      { key: "2026-Q4", revenue: 1000, vat: 220, count: 1 },
    ])
    const byClient = await revenue("2026-07", "2026-12", { groupBy: "client" })
    expect(byClient.rows).toEqual([{ key: "Nordwind", revenue: 2300, vat: 506, count: 2 }])
    expect(byClient.summary).toBe("Invoiced 2026-07–2026-12: €2300 net over 2 invoices (VAT €506).")
  })

  it.each([
    ["2026-09", "Invoiced 2026-09: €1000 net over 1 invoice (VAT €220). 7/2026 (Sep–Oct 2026) also covers months outside 2026-09: only its share is counted."],
    ["2026-10", "Invoiced 2026-10: €1300 net over 2 invoices (VAT €286). 7/2026 (Sep–Oct 2026), 8/2026 (Oct–Nov 2026) also cover months outside 2026-10: only their shares are counted."],
  ])("says so when an invoice reaches outside %s", async (month, summary) => {
    if (month === "2026-10") rows.getInvoices = [...rows.getInvoices, invoice("8/2026", "2026-10", "2026-11", 600, 132)]
    expect((await revenue(month, month)).summary).toBe(summary)
  })

  it("says nothing more when every invoice lies inside the window", async () => {
    expect((await revenue("2026-09", "2026-10")).summary).toBe("Invoiced 2026-09–2026-10: €2000 net over 1 invoice (VAT €440).")
  })

  // A closed contract, hours by date.
  const closed = (hours: [string, number][]) => {
    rows.getEngagements = [{ id: "k1", clientId: "c1", dailyRate: 500, startMonth: null, endMonth: "2026-10", isActive: false }]
    rows.getTimecards = hours.map(([date, n]) => ({ engagementId: "k1", date, hours: n }))
  }

  it("names an older invoice's client from its contract, and shares it by those hours", async () => {
    closed([["2026-09-07", 8], ["2026-10-05", 24]])
    rows.getInvoices = [{ ...invoice("7/2026", "2026-09", "2026-10", 2000, 440), clientId: null, engagementId: "k1" }]
    expect((await revenue("2026-09", "2026-09", { groupBy: "client" })).rows).toEqual([
      { key: "Nordwind", revenue: 500, vat: 110, count: 1 },
    ])
  })

  it("holds an even share for the current month, with hours in the ended one only", async () => {
    closed([["2026-10-05", 8]])
    rows.getInvoices = [invoice("7/2026", "2026-10", "2026-11", 2000, 440)]
    expect((await revenue("2026-10", "2026-11")).rows.map((r: Row) => [r.key, r.revenue])).toEqual([
      ["2026-10", 1000],
      ["2026-11", 1000],
    ])
  })

  it("leaves basis paid whole, in the payment month, even one the invoice covers", async () => {
    rows.getInvoices = [{ ...invoice("7/2026", "2026-09", "2026-10", 2000, 440), paidDate: new Date("2026-10-03T12:00:00") }]
    const res = await call("get_revenue", { from: "2026-10", basis: "paid" })
    expect(res.rows).toEqual([{ key: "2026-10", revenue: 2000, vat: 440, count: 1 }])
    expect(res.summary).toBe("Collected 2026-10: €2000 net over 1 invoice (VAT €440).")
    expect(reads).not.toContain("getTimecards")
  })

  it.each([
    ["every invoice covers one month", [invoice("1/2026", null, "2026-09", 100, 22)], false],
    ["the several-month one is outside the window", [invoice("1/2026", "2026-06", "2026-07", 100, 22)], false],
    ["one in the window covers several", [invoice("1/2026", "2026-09", "2026-10", 100, 22)], true],
  ])("reads the hours only when needed: %s", async (_name, invoices, read) => {
    rows.getInvoices = invoices
    await revenue("2026-09", "2026-09")
    expect(reads.includes("getTimecards")).toBe(read)
  })
})

// The year's sentence never adds what was invoiced to what is only planned without saying so (#260).
describe("get_quarters says what is invoiced and what is planned", () => {
  const invoice = (yearMonth: string, amount: number) => ({
    id: `${yearMonth}:${amount}`, clientId: "c1", fromMonth: null, yearMonth, amount, vat: 0, paidDate: null, createdAt: new Date("2026-01-01"),
  })
  const quarters = async (today: string, year: number) => {
    vi.setSystemTime(new Date(`${today}T12:00:00`))
    return (await call("get_quarters", { year })).summary as string
  }

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] })
    off.add("rent")
    rows.getClients = [{ id: "c1", name: "Nordwind", isActive: true }]
    rows.getEngagements = [{ id: "k1", clientId: "c1", dailyRate: 500.05, defaultDaysPerMonth: 0, contractedDays: null, startMonth: null, endMonth: null, isActive: true }]
    // 8 days × €500.05 = €4,000.40 planned in each of these months.
    rows.getAllocations = ["2026-12", "2027-01"].map((yearMonth) => ({ engagementId: "k1", yearMonth, days: 8 }))
    rows.getInvoices = [invoice("2026-03", 6200.1), invoice("2025-05", 900)]
    rows.getTimecards = []
    rows.getCompanyExpenses = []
    rows.getCompanyMovements = []
    rows.getLeases = []
    rows.getCollaborators = []
    rows.getAssignments = []
  })
  afterEach(() => {
    vi.useRealTimers()
    setAppLanguage("en")
  })

  const split = "2026: revenue €10,200.50, of which €6,200.10 invoiced to the end of November and €4,000.40 planned from December; " +
    "costs €0.00 (collaborators €0.00, other €0.00); net €10,200.50, of which €6,200.10 to the end of November and €4,000.40 planned. " +
    "Q1 closed, Q2 closed, Q3 closed, Q4 in-progress (revenue €0.00 invoiced to the end of November, €4,000.40 planned)."

  it.each([
    ["both kinds of month, on the last of December", "2026-12-31", 2026, split],
    ["a year all ended", "2026-12-31", 2025,
      "2025: revenue €900.00 invoiced, costs €0.00 (collaborators €0.00, other €0.00), net €900.00. Q1 closed, Q2 closed, Q3 closed, Q4 closed."],
    ["a year all ahead", "2026-12-31", 2027,
      "2027: revenue €4,000.40 planned, costs €0.00 (collaborators €0.00, other €0.00), net €4,000.40 planned. Q1 planned, Q2 planned, Q3 planned, Q4 planned."],
    ["the first of January", "2027-01-01", 2027,
      "2027: revenue €4,000.40 planned, costs €0.00 (collaborators €0.00, other €0.00), net €4,000.40 planned. Q1 in-progress (revenue €4,000.40 planned), Q2 planned, Q3 planned, Q4 planned."],
  ])("%s", async (_, today, year, summary) => {
    expect(await quarters(today, year)).toBe(summary)
  })

  it("answers in English with the app in Italian", async () => {
    setAppLanguage("it")
    expect(await quarters("2026-12-31", 2026)).toBe(split)
  })

  it("keeps a credit note's negative side true", async () => {
    rows.getInvoices = [invoice("2026-11", -200)]
    expect(await quarters("2026-12-31", 2026)).toBe(
      "2026: revenue €3,800.40, of which -€200.00 invoiced to the end of November and €4,000.40 planned from December; " +
        "costs €0.00 (collaborators €0.00, other €0.00); net €3,800.40, of which -€200.00 to the end of November and €4,000.40 planned. " +
        "Q1 closed, Q2 closed, Q3 closed, Q4 in-progress (revenue -€200.00 invoiced to the end of November, €4,000.40 planned).",
    )
  })

  // Months read off today, and the collaborators' gap still follows the quarters.
  it("names the months it splits at, mid-September, and still says who has not invoiced", async () => {
    rows.getInvoices = [invoice("2026-03", 6200.1), invoice("2026-07", 1000)]
    rows.getCollaborators = [{ id: "v1", name: "Studio Verdi", isActive: true, fee: { amount: 100, from: "2026-08", until: "2026-08", changes: [] } }]
    expect(await quarters("2026-09-15", 2026)).toBe(
      "2026: revenue €11,200.50, of which €7,200.10 invoiced to the end of August and €4,000.40 planned from September; " +
        "costs €0.00 (collaborators €0.00, other €0.00); net €11,200.50, of which €7,200.10 to the end of August and €4,000.40 planned. " +
        "Q1 closed, Q2 closed, Q3 in-progress (revenue €1,000.00 invoiced to the end of August, €0.00 planned), Q4 planned. " +
        "Collaborators not invoiced: Studio Verdi in 2026-08.",
    )
  })

  it("splits rent into received and expected, and counts it and the costs on their side of the net", async () => {
    off.delete("rent")
    // One cost in an ended month, one still in the plan.
    rows.getCompanyExpenses = [["2026-10-10", 150.25], ["2026-12-15", 300]].map(([date, amount]) => ({
      id: `e-${date}`, description: "Cost", amount, date: new Date(`${date}T12:00:00`), isRecurring: false, category: "other", files: [],
    }))
    rows.getLeases = [{ id: "l1", tenantId: "t1", property: "Via Esempio 1", room: null, rent: 600, contribution: 100, startDate: "2026-11-01", endDate: "2027-12-31", agreedMonths: {} }]
    rows.getCompanyMovements = [["rent", 600], ["contribution", 100]].map(([rentPart, amount]) => ({
      id: `p-${rentPart}`, kind: "income", direction: "in", amount, leaseId: "l1", rentMonth: "2026-11", rentPart, date: new Date("2026-11-05"), createdAt: new Date("2026-11-05"),
    }))
    // Rent is in the year's figures and never in the quarter's.
    expect(await quarters("2026-12-31", 2026)).toBe(
      "2026: revenue €10,200.50, of which €6,200.10 invoiced to the end of November and €4,000.40 planned from December; " +
        "rent €1,400.00, of which €700.00 received to the end of November and €700.00 expected; " +
        "costs €450.25 (collaborators €0.00, other €450.25); net €11,150.25, of which €6,749.85 to the end of November and €4,400.40 planned. " +
        "Q1 closed, Q2 closed, Q3 closed, Q4 in-progress (revenue €0.00 invoiced to the end of November, €4,000.40 planned).",
    )
    expect(await quarters("2026-12-31", 2025)).toContain("rent €0.00 received, ")
    expect(await quarters("2026-12-31", 2027)).toContain("rent €8,400.00 expected, ")
  })
})
