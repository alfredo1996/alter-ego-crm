// @vitest-environment node
/**
 * No tool drops an argument it does not know (#245). Every call here goes through the SDK's own listing and
 * validation, on the mock backend, over the tools that really register with every plugin on.
 */
import { InMemoryTransport, McpServer } from "@modelcontextprotocol/server"
import { beforeAll, beforeEach, describe, expect, it } from "vitest"

import { __resetMockState } from "@/lib/backend/mock"
import { getServerDb } from "@/lib/backend/server-db"
import { registerAllTools, WRITE_TOOL_NAMES } from "@/lib/mcp/plugins"
import { strictInput, strictTools } from "@/lib/mcp/strict-args"
import { z } from "@/lib/zod"
import { allToolNames } from "@/modules"

const USER = "user-1"

type Reply = { result?: { tools?: Tool[]; content?: { text: string }[]; isError?: boolean }; error?: { message: string } }
type Tool = { name: string; inputSchema: object }

const [client, transport] = InMemoryTransport.createLinkedPair()
const pending = new Map<number, (reply: Reply) => void>()
let next = 0

function request(method: string, params: object): Promise<Reply> {
  const id = ++next
  return new Promise((resolve) => {
    pending.set(id, resolve)
    void client.send({ jsonrpc: "2.0", id, method, params } as never, {
      authInfo: { token: "t", clientId: "test-client", scopes: [], extra: { userId: USER } },
    })
  })
}

async function call(name: string, input: object) {
  const { result, error } = await request("tools/call", { name, arguments: input })
  return { isError: error !== undefined || result?.isError === true, text: error?.message ?? result!.content![0].text }
}

let tools: Tool[]
beforeAll(async () => {
  const server = new McpServer({ name: "test", version: "0.0.0" })
  registerAllTools(server, new Set(allToolNames()))
  client.onmessage = (message) => {
    const reply = message as Reply & { id: number }
    pending.get(reply.id)?.(reply)
  }
  await server.connect(transport)
  await client.start()
  await request("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "test", version: "0" } })
  tools = (await request("tools/list", {})).result!.tools!
})

beforeEach(() => __resetMockState())

/** Every object a JSON Schema describes by its properties, however deep, that would take an unknown one. */
function open(node: unknown, path: string): string[] {
  if (typeof node !== "object" || node === null) return []
  const own = "properties" in node && (node as { additionalProperties?: unknown }).additionalProperties !== false ? [path] : []
  return [...own, ...Object.entries(node).flatMap(([key, value]) => open(value, `${path}.${key}`))]
}

describe("every registered tool", () => {
  it("is listed", () => {
    expect(tools.map((t) => t.name).sort()).toEqual(allToolNames().sort())
  })

  it("refuses an unknown argument and names it", async () => {
    const dropped: string[] = []
    for (const { name } of tools) {
      const reply = await call(name, { zz_unknown: 1 })
      if (!reply.isError || !new RegExp(`${name} takes no zz_unknown`).test(reply.text)) dropped.push(name)
    }
    expect(dropped).toEqual([])
  })

  it("takes no unknown key in an object inside an argument either", () => {
    expect(tools.flatMap((t) => open(t.inputSchema, t.name))).toEqual([])
  })
})

describe("the refusal", () => {
  it("stores no cost for add_expense with forMonth", async () => {
    const reply = await call("add_expense", { description: "Invoice GN 10", total: 1280, paidFrom: "owner", category: "other", forMonth: "2026-11" })
    expect(reply.text).toContain("add_expense takes no forMonth: nothing was written. It takes description, total, vat, ")
    expect(await getServerDb().getCompanyExpenses(USER)).toEqual([])
  })

  it("leaves the invoice unpaid for mark_invoice_paid with amount", async () => {
    const db = getServerDb()
    const { id } = await db.createClient(USER, { name: "Acme" })
    await db.createInvoice(USER, { clientId: id, number: "14", yearMonth: "2026-12", amount: 1440, vat: 22 })
    const reply = await call("mark_invoice_paid", { invoice: "14", amount: 1753.8 })
    expect(reply.text).toContain("mark_invoice_paid takes no amount: nothing was written. It takes invoice, paidDate, account, received.")
    expect((await db.getInvoices(USER))[0].paidDate).toBeNull()
  })

  it.each([
    ["list_clients", { zz: 1, yy: 2 }, "list_clients takes no zz, yy. It takes "],
    ["update_opportunity", { opportunity: "x", zz: 1 }, "Stage, probability and lostReason: move_opportunity."],
    ["add_recurring_cost", { zz: 1 }, "add_recurring_cost takes no zz: nothing was written. It takes description, "],
    [
      "update_engagement",
      { engagementId: "x", daysPerMonth: 8 },
      "The client of a contract is changed on the contract page. It takes engagementId, client, name, notes, appendNotes, active, endDate, " +
        "endMonth, reason, unit, dailyRate, startMonth, defaultDaysPerMonth, contractedDays, vatApplicable.",
    ],
    // A row's refusal names the argument, not the tool: each of these tools does take that name at the top.
    [
      "assign_collaborator",
      { month_days: [{ month: "2026-12", days: 1, contract: "x" }] },
      "month_days.0: an item of month_days takes no contract: nothing was written. It takes month, days.",
    ],
    [
      "add_recurring_cost",
      { priceChanges: [{ from: "2026-12", amount: 1, date: "x" }] },
      "priceChanges.0: an item of priceChanges takes no date: nothing was written. It takes from, amount.",
    ],
    ["update_solution", { entities: [{ name: "a", solution: "x" }] }, "entities.0: an item of entities takes no solution: nothing was written."],
  ])("answers %s %o in its words", async (name, input, words) => {
    expect((await call(name, input)).text).toContain(words)
  })

  // One tool per register function. Fatture in Cloud has no token here: its handler answers, so it is not the schema refusing.
  it.each([
    ["list_clients", {}, false],
    ["create_client", { name: "Nordwind" }, false],
    ["refresh_sdi_status", {}, true],
    ["list_recurring_costs", {}, false],
    ["get_rent", {}, false],
    ["list_accounts", {}, false],
  ])("lets %s %o through to its handler", async (name, input, isError) => {
    const reply = await call(name, input)
    expect(reply.isError).toBe(isError)
    expect(reply.text).not.toContain("Input validation error")
  })
})

describe("strictInput", () => {
  it("keeps a refinement, and leaves title, description and handler alone", () => {
    const schema = z.object({ a: z.number(), rows: z.array(z.object({ b: z.string() })).optional() }).refine((v) => v.a > 0, "a must be positive")
    const made: unknown[][] = []
    const handler = () => null
    const server = { registerTool: (...args: unknown[]) => void made.push(args) }
    strictTools(server, WRITE_TOOL_NAMES).registerTool("t", { title: "T", description: "D", inputSchema: schema }, handler)
    const [, config, passed] = made[0] as [string, { title: string; description: string; inputSchema: typeof schema }, unknown]
    expect([config.title, config.description, passed]).toEqual(["T", "D", handler])
    expect(config.inputSchema.safeParse({ a: -1 }).error!.issues[0].message).toBe("a must be positive")
    expect(config.inputSchema.safeParse({ a: 1, rows: [{ b: "x", c: 1 }] }).error!.issues[0].message).toBe("an item of rows takes no c. It takes b.")
  })

  it("names an object that is not in a list by its argument", () => {
    const made = strictInput("t", z.object({ range: z.object({ b: z.string() }).optional() }), false)
    expect(made.safeParse({ range: { b: "x", c: 1 } }).error!.issues[0].message).toBe("range takes no c. It takes b.")
  })

  it.each([
    ["no schema", undefined],
    ["a union", z.union([z.object({}), z.object({})])],
    ["a pipe", z.object({}).transform((v) => v)],
    ["a loose object", z.looseObject({})],
  ])("fails loudly on %s", (_, schema) => {
    expect(() => strictInput("t", schema, true)).toThrow("t: ")
  })

  it("says a tool without arguments takes none", () => {
    expect(strictInput("t", z.object({}), true).safeParse({ a: 1 }).error!.issues[0].message).toBe("t takes no a: nothing was written. It takes no arguments.")
  })
})
