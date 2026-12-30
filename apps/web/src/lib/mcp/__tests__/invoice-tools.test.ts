// @vitest-environment node
/**
 * create_invoice, update_invoice, delete_invoice and list_invoices on the mock backend: what a Fatture in Cloud link locks,
 * the duplicate number rule, which holds within a year, and the provisional amount an edit's preview names.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { __resetMockState } from "@/lib/backend/mock"
import { getServerDb } from "@/lib/backend/server-db"
import { registerCrmReadTools } from "@/lib/mcp/tools/crm-read"
import { registerCrmWriteTools } from "@/lib/mcp/tools/crm-write"
import { type z } from "@/lib/zod"

import type { McpServer } from "@modelcontextprotocol/server"

const USER = "user-1"

type Run = (input: unknown, ctx: unknown) => Promise<{ content: { text: string }[]; isError?: boolean }>
const registered = new Map<string, { schema: z.ZodType; run: Run }>()
const server = {
  registerTool: (name: string, config: { inputSchema: z.ZodType }, run: Run) => void registered.set(name, { schema: config.inputSchema, run }),
} as unknown as McpServer
registerCrmReadTools(server)
registerCrmWriteTools(server)

async function call(name: string, input: Record<string, unknown>) {
  const tool = registered.get(name)!
  const result = await tool.run(tool.schema.parse(input), { http: { authInfo: { clientId: "test-client", extra: { userId: USER } } } })
  return { isError: result.isError === true, text: result.content[0].text }
}

const said = ({ text }: { text: string }) => String(JSON.parse(text).error)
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

  it.each([
    ["sent", "Sent"],
    ["discarded", "Rejected by SDI · fix it in Fatture in Cloud"],
  ])("lists a %s one whose sending was only noticed with no day", async (status, words) => {
    const sdi = { status, reason: null, code: null, date: null, checkedAt: new Date() }
    await db().setInvoiceFic(USER, id, { documentId: 901, companyId: 1, createdAt: new Date(), sentAt: new Date(), noticed: true, sdi })
    const { text } = await call("list_invoices", {})
    expect(JSON.parse(text).invoices[0].sdi).toMatchObject({ status: words, sentAt: null })
  })

  it("lists a sent one with the day the app sent it", async () => {
    const sentAt = new Date("2026-12-20T11:00:00.000Z")
    await db().setInvoiceFic(USER, id, { documentId: 901, companyId: 1, createdAt: new Date("2026-12-01T11:00:00.000Z"), sentAt })
    const { text } = await call("list_invoices", {})
    expect(JSON.parse(text).invoices[0].sdi).toMatchObject({ sentAt: "2026-12-20" })
  })

  it("can still be marked paid", async () => {
    expect((await call("mark_invoice_paid", { invoice: "14", paidDate: "2027-01-20" })).isError).toBe(false)
    expect((await call("update_invoice", { invoice: "14", paidDate: null, confirm: true })).isError).toBe(false)
  })
})

describe("a credit note with an invoice's number", () => {
  let note: string
  beforeEach(async () => {
    const [{ clientId }] = await db().getInvoices(USER)
    note = (await db().createInvoice(USER, { clientId: clientId!, number: "R15", yearMonth: "2026-12", amount: -40, vat: 0 })).id
  })

  it("is named a credit note when it is refused", async () => {
    const again = await call("create_invoice", { client: "Acme", number: "R15", yearMonth: "2026-12", amount: -1, vat: 0 })
    expect(said(again)).toContain('A credit note numbered "R15" already exists.')
    await db().createInvoice(USER, { clientId: "c", number: "R16", yearMonth: "2026-12", amount: -1, vat: 0 })
    const renamed = await call("update_invoice", { invoice: "R15", number: "R16" })
    expect(said(renamed)).toContain('A credit note numbered "R16" already exists.')
    await db().setInvoiceFic(USER, note, { documentId: 902, companyId: 1, createdAt: new Date(), sentAt: null })
    const locked = await call("update_invoice", { invoice: "R15", amount: -41 })
    expect(said(locked)).toContain("Credit note R15's months, number, net and VAT are locked.")
    const gone = await call("delete_invoice", { invoice: "R15", confirm: true })
    expect(said(gone)).toContain("Credit note R15 can't be deleted.")
  })

  it("claims no bank fee booked on the invoice of that number", async () => {
    await db().createCompanyExpense(USER, { description: "Bank fee on invoice R15", category: "bank_fees", amount: 2, date: new Date() } as never)
    const reply = await call("delete_invoice", { invoice: note })
    expect(reply.isError).toBe(false)
    expect(reply.text).not.toContain("bank fee")
  })
})

describe("the preview of an edit that only moves what is provisional", () => {
  beforeEach(() => void vi.useFakeTimers({ toFake: ["Date"], now: new Date(2026, 11, 16, 12) }))
  afterEach(() => void vi.useRealTimers())

  it("names it, never 'No balance or total moves'", async () => {
    const beta = await db().createClient(USER, { name: "Beta" })
    const contract = await db().createEngagement(USER, {
      clientId: beta.id, name: "Retainer", dailyRate: 500, vatApplicable: false, defaultDaysPerMonth: 10, startMonth: "2026-11",
    } as never)
    for (const day of ["02", "03", "04", "05", "06", "09", "10", "11", "12", "13"]) {
      await db().setTimecard(USER, { engagementId: contract.id, date: `2026-11-${day}`, hours: 8 } as never)
    }
    await db().createInvoice(USER, { clientId: beta.id, number: "5/2026", yearMonth: "2026-11", amount: 3000, vat: 0 })
    // €5,000 worked, €3,000 invoiced. Over November and December half of it can still move back.
    const { text } = await call("update_invoice", { invoice: "5/2026", fromMonth: "2026-11", yearMonth: "2026-12" })
    expect(JSON.parse(text).summary).toContain("Provisional for Beta €0.00 → €1,500.00")
    expect(text).not.toContain("No balance or total moves")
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
