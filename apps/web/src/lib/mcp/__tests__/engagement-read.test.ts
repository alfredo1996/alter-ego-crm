// @vitest-environment node
/** get_engagement with Accounting left out, on the mock backend (the emulator suite runs every plugin on). */
import { afterEach, describe, expect, it, vi } from "vitest"

import { type z } from "@/lib/zod"

import type { McpServer } from "@modelcontextprotocol/server"

type Run = (input: unknown, ctx: unknown) => Promise<{ content: { text: string }[] }>

afterEach(() => vi.unstubAllEnvs())

describe("get_engagement with Accounting off", () => {
  it("says nothing about invoicing, month by month included", async () => {
    vi.stubEnv("NEXT_PUBLIC_PLUGINS", "consulting")
    vi.resetModules()
    const { getServerDb } = await import("@/lib/backend/server-db")
    const { registerCrmReadTools } = await import("@/lib/mcp/tools/crm-read")
    const tools = new Map<string, { schema: z.ZodType; run: Run }>()
    registerCrmReadTools({
      registerTool: (name: string, config: { inputSchema: z.ZodType }, run: Run) => void tools.set(name, { schema: config.inputSchema, run }),
    } as unknown as McpServer)
    const db = getServerDb()
    const client = await db.createClient("user-1", { name: "Nordwind" })
    const { id } = await db.createEngagement("user-1", { clientId: client.id, dailyRate: 500, vatApplicable: true, defaultDaysPerMonth: 5, startMonth: "2020-01" })
    await db.setTimecard("user-1", { engagementId: id, date: "2020-01-07", hours: 8 })

    const tool = tools.get("get_engagement")!
    const reply = await tool.run(tool.schema.parse({ engagementId: id }), { http: { authInfo: { clientId: "test", extra: { userId: "user-1" } } } })
    const payload = JSON.parse(reply.content[0].text) as { money: object; months: object[] }
    expect(Object.keys(payload.money)).toEqual(["revenue", "cost", "margin"])
    expect(Object.keys(payload.months[0])).toEqual(["yearMonth", "planned", "logged", "value", "cost", "margin"])
  })
})
