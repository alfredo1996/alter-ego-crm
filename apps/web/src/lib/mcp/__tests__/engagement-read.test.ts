// @vitest-environment node
/** get_engagement with Accounting left out, on the mock backend (the emulator suite runs every plugin on). */
import { afterEach, describe, expect, it, vi } from "vitest"

import { type z } from "@/lib/zod"

import type { McpServer } from "@modelcontextprotocol/server"

type Run = (input: unknown, ctx: unknown) => Promise<{ content: { text: string }[] }>

afterEach(() => vi.unstubAllEnvs())

type Read = { days: { planned: number | null; runsOut: string | null; notPlanned: number }; money: object; months: { value: number }[]; summary: string }

/** The tool on a fresh mock backend with these plugins, and one contract with a day logged in January 2020. */
async function read(plugins: string, startMonth: string | null, terms: object = {}, worked: [string, number][] = [["2020-01-07", 8]], invoices: object[] = []) {
  vi.stubEnv("NEXT_PUBLIC_PLUGINS", plugins)
  vi.resetModules()
  const { getServerDb } = await import("@/lib/backend/server-db")
  const { registerCrmReadTools } = await import("@/lib/mcp/tools/crm-read")
  const tools = new Map<string, { schema: z.ZodType; run: Run }>()
  registerCrmReadTools({
    registerTool: (name: string, config: { inputSchema: z.ZodType }, run: Run) => void tools.set(name, { schema: config.inputSchema, run }),
  } as unknown as McpServer)
  const db = getServerDb()
  const client = await db.createClient("user-1", { name: "Nordwind" })
  const { id } = await db.createEngagement("user-1", { clientId: client.id, dailyRate: 500, vatApplicable: true, defaultDaysPerMonth: 5, startMonth, contractedDays: 10, ...terms })
  for (const [date, hours] of worked) await db.setTimecard("user-1", { engagementId: id, date, hours })
  for (const i of invoices) await db.createInvoice("user-1", { clientId: client.id, engagementId: null, vat: 0, dueDate: null, paidDate: null, ...i } as never)

  const tool = tools.get("get_engagement")!
  const reply = await tool.run(tool.schema.parse({ engagementId: id }), { http: { authInfo: { clientId: "test", extra: { userId: "user-1" } } } })
  return JSON.parse(reply.content[0].text) as Read
}

describe("get_engagement on the mock backend", () => {
  it("with Accounting off says nothing about invoicing, month by month included", async () => {
    const payload = await read("consulting", "2020-01")
    expect(Object.keys(payload.money)).toEqual(["revenue", "cost", "margin"])
    expect(Object.keys(payload.months[0])).toEqual(["yearMonth", "planned", "logged", "value", "cost", "margin"])
  })

  it("says the days with no month, and no run-out month beside them, as the page does", async () => {
    vi.useFakeTimers({ toFake: ["Date"] })
    vi.setSystemTime(new Date("2026-12-16T12:00:00"))
    try {
      const worked: [string, number][] = [["2026-09-01", 16], ["2026-10-01", 16], ["2026-11-02", 16], ["2026-12-01", 8]]
      const { days } = await read("consulting", "2026-09", { contractedDays: 20, endMonth: "2026-12" }, worked)
      expect(days).toMatchObject({ runsOut: null, notPlanned: 9 })
    } finally {
      vi.useRealTimers()
    }
  })

  it("names what a running invoice can still cover, in get_unbilled's words", async () => {
    vi.useFakeTimers({ toFake: ["Date"] })
    vi.setSystemTime(new Date("2026-12-16T12:00:00"))
    try {
      // €1,000 worked in November, €1,000 invoiced over November and December: €500 can still move back.
      const invoices = [{ number: "5/2026", fromMonth: "2026-11", yearMonth: "2026-12", amount: 1000 }]
      const reply = await read("consulting,accounting", "2026-11", {}, [["2026-11-02", 16]], invoices)
      expect(reply.money).toMatchObject({ toInvoice: 0, provisional: 500, provisionalFrom: ["5/2026"] })
      expect(reply.summary).toContain("Provisional, not to invoice yet: €500.00 to come from 5/2026 (Nov–Dec 2026), final once December 2026 ends.")
    } finally {
      vi.useRealTimers()
    }
  })

  it("lists no invoice and no month from before any contract was running", async () => {
    vi.useFakeTimers({ toFake: ["Date"] })
    vi.setSystemTime(new Date("2026-12-16T12:00:00"))
    try {
      const invoices = [{ number: "1/2026", fromMonth: null, yearMonth: "2026-04", amount: 3000 }]
      const reply = await read("consulting,accounting", "2026-10", {}, [], invoices)
      expect(reply).toMatchObject({ invoices: [], money: { invoiced: 0 } })
      expect(reply.months[0]).toMatchObject({ yearMonth: "2026-10", invoiced: 0 })
    } finally {
      vi.useRealTimers()
    }
  })

  it("with no start month and hours logged, says no planned total, as the page's dash; the months ahead have their value", async () => {
    const payload = await read("consulting,accounting", null)
    expect(payload.days.planned).toBeNull()
    expect(payload.months.at(-1)!.value).toBeGreaterThan(0)
  })
})
