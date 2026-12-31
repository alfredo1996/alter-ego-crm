// @vitest-environment node
/**
 * create_invoice, update_invoice, delete_invoice and list_invoices on the mock backend: what a Fatture in Cloud link locks,
 * the duplicate number rule, which holds within a year, and the provisional amount an edit's preview names.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { getBackend } from "@/lib/backend"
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

// Today is 1 October 2026. Lumon is €700 a day, September 160 h = €14,000.
describe("the warnings create_invoice gives, as the invoice form does", () => {
  let lumon: string
  let contract: string
  const record = async (input: Record<string, unknown>) => {
    const reply = await call("create_invoice", { client: "Lumon", number: "20", yearMonth: "2026-09", amount: 14000, vat: 0, dueDate: "2026-10-31", ...input })
    return String(JSON.parse(reply.text).summary)
  }
  const said = (net: number) => `Invoice 20 for Lumon: €${net} (net €${net}, VAT €0), accrual month 2026-09`
  const earlier = (yearMonth: string, due: string) =>
    db().createInvoice(USER, { clientId: lumon, number: "7", yearMonth, amount: 100, vat: 0, dueDate: new Date(`${due}T00:00:00`) })

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ["Date"] })
    vi.setSystemTime(new Date(2026, 9, 1, 12))
    lumon = (await db().createClient(USER, { name: "Lumon" })).id
    contract = (await db().createEngagement(USER, { clientId: lumon, dailyRate: 700, vatApplicable: false, defaultDaysPerMonth: 10 })).id
  })
  afterEach(() => vi.useRealTimers())

  const hours = () => db().setTimecard(USER, { engagementId: contract, date: "2026-09-15", hours: 160 })

  it.each([
    [15000, " €1,000.00 more than the hours of Sep 2026: counts as invoiced beyond the hours."],
    [14000, ""],
    [13000, ""],
  ])("says what %d is beyond the hours", async (amount, warning) => {
    await hours()
    expect(await record({ amount })).toBe(`${said(amount)}, due 2026-10-31.${warning}`)
    expect(await stored("20")).toHaveLength(1)
  })

  // The invoice form's own test data: 18/2026 runs Sep–Oct, €4,000 of September is provisional, and the form says €500.00 past it.
  it.each([
    [4000, ""],
    [4500, " €500.00 more than the hours of Sep 2026: counts as invoiced beyond the hours."],
  ])("counts the invoices already there: %d", async (amount, warning) => {
    await hours()
    await db().createInvoice(USER, { clientId: lumon, number: "18", fromMonth: "2026-09", yearMonth: "2026-10", amount: 20000, vat: 0 })
    expect(await record({ amount })).toBe(`${said(amount)}, due 2026-10-31.${warning}`)
  })

  it("says all of it for a client with no hours, as the form does", async () => {
    expect(await record({ amount: 9000 })).toBe(`${said(9000)}, due 2026-10-31. €9,000.00 more than the hours of Sep 2026: counts as invoiced beyond the hours.`)
  })

  const none = " No due date: it never shows as overdue."

  it.each([
    ["names the date the form would fill in", "2026-08", "2026-09-30", ` The form would suggest 2026-10-31. Same terms as 7 (due 30 Sep for Aug).`],
    // Due in its own month: from September that is 30 September, gone by.
    ["names none when that date is past", "2026-01", "2026-01-31", ""],
    ["names none with no earlier invoice", null, "", ""],
  ])("with no due date it %s", async (_, month, due, suggestion) => {
    await hours()
    if (month) await earlier(month, due)
    expect(await record({ dueDate: undefined })).toBe(`${said(14000)}.${none}${suggestion}`)
    expect((await stored("20"))[0].dueDate).toBeNull()
  })

  it("gives a credit note neither warning", async () => {
    await earlier("2026-08", "2026-09-30")
    expect(await record({ amount: -500, dueDate: undefined })).toBe(`Invoice 20 for Lumon: €-500 (net €-500, VAT €0), accrual month 2026-09.`)
  })
})

describe("add_expense with a document and amount already on Costs", () => {
  const costs = async () => (await db().getCompanyExpenses(USER)).length
  const add = (input: Record<string, unknown>) =>
    call("add_expense", { description: "Hosting again", total: 122, vat: 22, date: "2026-09-20", documentRef: " hz 77 ", category: "other", paysRecurring: "none", ...input })
  const onCosts = (over: Partial<Parameters<ReturnType<typeof db>["createCompanyExpense"]>[1]> = {}) =>
    db().createCompanyExpense(USER, {
      description: "Hosting", category: "other", amount: 100, vat: 22, date: new Date(2026, 8, 1), isRecurring: false, paidByOwner: true, documentRef: "HZ 77", ...over,
    })

  beforeEach(async () => {
    await getBackend().db.createCompanyAccount(USER, { name: "Main Bank", openingBalance: 1000, openingDate: new Date(2026, 0, 1) })
  })

  it.each([
    ["from a company account", { paidFrom: "Main Bank" }],
    ["on the owner's card", { paidFrom: "owner" }],
    ["not paid yet", { paidFrom: "not_paid" }],
    ["as a refund, as the cost form warns", { paidFrom: "Main Bank", refund: true }],
  ])("is refused %s, and passes with force", async (_, how) => {
    const first = await onCosts()
    const reply = await add(how)
    expect(said(reply)).toBe(
      `Already on Costs: "Hosting", €100.00 before VAT on 01/09/2026, document HZ 77 (expense ${first.id}). Pass force: true if it really is a second one.`,
    )
    expect(await costs()).toBe(1)
    expect((await add({ ...how, force: true })).isError).toBe(false)
    expect(await costs()).toBe(2)
  })

  it.each<[string, Record<string, unknown>, Parameters<typeof onCosts>[0]]>([
    ["the amount differs", { total: 123 }, {}],
    ["the new one has no document", { documentRef: "" }, {}],
    ["the first has no document", {}, { documentRef: null }],
    ["the first is a recurring estimate", {}, { isRecurring: true, recurrenceMonths: 1, paidByOwner: false }],
  ])("passes when %s", async (_, input, first) => {
    await onCosts(first)
    expect((await add({ paidFrom: "Main Bank", ...input })).isError).toBe(false)
    expect(await costs()).toBe(2)
  })

  it("names the day of a supplier invoice still to pay", async () => {
    await onCosts({ paidByOwner: false })
    expect(said(await add({ paidFrom: "not_paid" }))).toBe(
      'Supplier invoice "HZ 77" is already on Costs (Hosting, 01/09/2026, €122.00 still owed). To record paying it, pass supplierInvoice "HZ 77"; if this is another cost, pass force: true.',
    )
  })
})
