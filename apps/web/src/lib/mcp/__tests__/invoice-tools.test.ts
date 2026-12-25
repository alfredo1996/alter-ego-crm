// @vitest-environment node
/**
 * create_invoice, update_invoice and delete_invoice on the mock backend: what a Fatture in Cloud link locks,
 * and the duplicate number rule, which holds within a year.
 */
import { beforeEach, describe, expect, it } from "vitest"

import { __resetMockState } from "@/lib/backend/mock"
import { getServerDb } from "@/lib/backend/server-db"
import { registerCrmWriteTools } from "@/lib/mcp/tools/crm-write"
import { type z } from "@/lib/zod"

import type { McpServer } from "@modelcontextprotocol/server"

const USER = "user-1"

type Run = (input: unknown, ctx: unknown) => Promise<{ content: { text: string }[]; isError?: boolean }>
const registered = new Map<string, { schema: z.ZodType; run: Run }>()
registerCrmWriteTools({
  registerTool: (name: string, config: { inputSchema: z.ZodType }, run: Run) => void registered.set(name, { schema: config.inputSchema, run }),
} as unknown as McpServer)

async function call(name: string, input: Record<string, unknown>) {
  const tool = registered.get(name)!
  const result = await tool.run(tool.schema.parse(input), { http: { authInfo: { clientId: "test-client", extra: { userId: USER } } } })
  return { isError: result.isError === true, text: result.content[0].text }
}

const db = () => getServerDb()
const stored = async (number: string) => (await db().getInvoices(USER)).filter((i) => i.number === number)
let id: string

beforeEach(async () => {
  __resetMockState()
  const client = await db().createClient(USER, { name: "Acme" })
  id = (await db().createInvoice(USER, { clientId: client.id, number: "14", yearMonth: "2026-12", amount: 100, vat: 22 })).id
})

describe("an invoice in Fatture in Cloud", () => {
  beforeEach(async () => {
    await db().setInvoiceFic(USER, id, { documentId: 901, companyId: 1, createdAt: new Date(), sentAt: null })
  })

  it.each([
    ["update_invoice", { number: "15" }],
    ["update_invoice", { fromMonth: "2026-11" }],
    ["update_invoice", { yearMonth: "2026-11" }],
    ["update_invoice", { amount: 101 }],
    ["update_invoice", { vat: 23 }],
    ["delete_invoice", {}],
  ])("is refused by %s %o", async (tool, change) => {
    const before = await db().getInvoices(USER)
    const reply = await call(tool, { invoice: "14", ...change, confirm: true })
    expect(reply.isError).toBe(true)
    expect(reply.text).toContain("In Fatture in Cloud: change it there.")
    expect(await db().getInvoices(USER)).toEqual(before)
  })

  it("can still be marked paid", async () => {
    expect((await call("mark_invoice_paid", { invoice: "14", paidDate: "2027-01-20" })).isError).toBe(false)
    expect((await call("update_invoice", { invoice: "14", paidDate: null, confirm: true })).isError).toBe(false)
  })
})

describe("the duplicate number rule", () => {
  const record = (yearMonth: string) => call("create_invoice", { client: "Acme", number: "14", yearMonth, amount: 100, vat: 22 })

  it("refuses a number twice in a year and takes it again the next", async () => {
    expect((await record("2026-01")).text).toContain("already exists")
    expect((await record("2027-01")).isError).toBe(false)
    expect(await stored("14")).toHaveLength(2)
    // Its own unchanged number never stops an edit.
    expect((await call("update_invoice", { invoice: id, number: "14", amount: 200, confirm: true })).isError).toBe(false)
  })
})
