// @vitest-environment node
/** list_recurring_costs, add_recurring_cost and update_recurring_cost on the mock backend. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { __resetMockState } from "@/lib/backend/mock"
import { getServerDb } from "@/lib/backend/server-db"
import { registerRecurringCostTools } from "@/lib/mcp/tools/recurring-costs"
import { type z } from "@/lib/zod"

import type { McpServer } from "@modelcontextprotocol/server"


const USER = "user-1"

type Run = (input: unknown, ctx: unknown) => Promise<{ content: { text: string }[]; isError?: boolean }>
const registered = new Map<string, { schema: z.ZodType; run: Run }>()
registerRecurringCostTools({
  registerTool: (name: string, config: { inputSchema: z.ZodType }, run: Run) => void registered.set(name, { schema: config.inputSchema, run }),
} as unknown as McpServer)

async function call(name: string, input: Record<string, unknown>) {
  const tool = registered.get(name)!
  const result = await tool.run(tool.schema.parse(input), { http: { authInfo: { clientId: "test-client", extra: { userId: USER } } } })
  const payload = JSON.parse(result.content[0].text)
  return { isError: result.isError === true, payload, said: String(result.isError ? payload.error : payload.summary) }
}
const add = (input: Record<string, unknown> = {}) =>
  call("add_recurring_cost", { description: "Accountant", amount: 100, category: "accountant", date: "2027-01-15", ...input })
const update = (input: Record<string, unknown>) => call("update_recurring_cost", { cost: "Accountant", ...input })
const costs = () => getServerDb().getCompanyExpenses(USER)
const only = async () => (await costs())[0]

beforeEach(() => {
  __resetMockState()
  vi.useFakeTimers({ toFake: ["Date"] })
  vi.setSystemTime(new Date("2026-12-30T12:00:00"))
})
afterEach(() => vi.useRealTimers())

describe("add_recurring_cost", () => {
  it("writes what the form writes", async () => {
    await add({ description: "  Accountant ", vat: 22.004, everyMonths: 3, endMonth: "2028-12", priceChanges: [{ from: "2028-01", amount: 130 }, { from: "2027-06", amount: 110 }], documentRef: " ", costCentre: " Office ", notes: "Quarterly " })
    const { id, userId, createdAt, updatedAt, ...written } = (await only()) as unknown as Record<string, unknown>
    expect([typeof id, userId]).toEqual(["string", USER])
    void createdAt
    void updatedAt
    expect(written).toEqual({
      description: "Accountant", category: "accountant", amount: 100, vat: 22, date: new Date("2027-01-15T00:00:00"), isRecurring: true,
      recurrenceMonths: 3, accountId: null, paidByOwner: false, recurringExpenseId: null, documentRef: null, project: "Office", notes: "Quarterly",
      collaboratorId: null, engagementId: null, forMonth: null, endMonth: "2028-12",
      priceChanges: [{ from: "2027-06", amount: 110 }, { from: "2028-01", amount: 130 }], countedWhenPaid: true,
      dateEstimated: false, importRef: null, files: [], leaseId: null,
    })
  })

  it("defaults to monthly, no VAT, counted when paid, and says the next payments of a yearly one", async () => {
    await add()
    expect(await only()).toMatchObject({ recurrenceMonths: 1, vat: null, countedWhenPaid: true, endMonth: null, priceChanges: [] })
    const yearly = await add({ description: "Insurance", category: "insurance", everyMonths: 12 })
    expect(yearly.said).toContain("Next payments: Jan 2027, Jan 2028")
  })

  it.each([
    ["collaborators", { category: "collaborators" }, "Collaborators"],
    ["an end before the start", { endMonth: "2026-12" }, "The end is before the start"],
    ["two changes in one month", { priceChanges: [{ from: "2027-03", amount: 1 }, { from: "2027-03", amount: 2 }] }, "Two changes start in the same month"],
    ["a change before the start", { priceChanges: [{ from: "2027-01", amount: 1 }] }, "starts after the cost does"],
    ["a change after the end", { endMonth: "2027-06", priceChanges: [{ from: "2027-09", amount: 1 }] }, "falls after the end"],
  ])("refuses %s and writes nothing", async (_, input, words) => {
    const reply = await add(input)
    expect(reply.isError).toBe(true)
    expect(reply.said).toContain(words)
    expect(await costs()).toEqual([])
  })

  it.each([
    [{ date: "2027-02-30" }],
    [{ endMonth: "2027-13" }],
    [{ everyMonths: 61 }],
    [{ amount: 0 }],
    [{ total: 122 }],
    [{ description: "   " }],
  ])("does not take %o", (input) => {
    expect(registered.get("add_recurring_cost")!.schema.safeParse({ description: "x", amount: 1, category: "other", date: "2027-01-01", ...input }).success).toBe(false)
  })

  it("refuses a second running one of the same name, unless forced, but not after an ended one", async () => {
    await add({ description: "Caffè" })
    const again = await add({ description: " caffe " })
    expect(again.said).toContain("update_recurring_cost")
    expect(await costs()).toHaveLength(1)
    expect((await add({ description: "Caffè", force: true })).isError).toBe(false)
    await add({ description: "Old", date: "2025-01-01", endMonth: "2025-06" })
    expect((await add({ description: "Old" })).isError).toBe(false)
  })
})

describe("the first cost", () => {
  it("is not said to have been counted before", async () => {
    const { said } = await add({ everyMonths: 3 })
    expect(said).toContain("Next payments")
    expect(said).not.toContain("(was")
  })
})

describe("list_recurring_costs", () => {
  it("lists every one with its id, its price now and where it stands", async () => {
    await add({ date: "2026-10-05", priceChanges: [{ from: "2026-12", amount: 120 }] })
    await add({ description: "Old", date: "2025-01-01", endMonth: "2025-06" })
    const { payload } = await call("list_recurring_costs", {})
    expect(payload.costs).toHaveLength(2)
    expect(payload.costs[0]).toMatchObject({ description: "Accountant", amount: 100, priceNow: 120, ended: false, status: "Due" })
    expect(payload.costs[0].facts).toContain("Price €120.00 since Dec 2026")
    expect(payload.costs[0].id).toBe((await only()).id)
    expect(payload.costs[1]).toMatchObject({ description: "Old", ended: true, status: "Ended" })
  })
})

describe("update_recurring_cost", () => {
  beforeEach(async () => {
    await add({ priceChanges: [{ from: "2027-06", amount: 120 }], notes: "Studio", endMonth: "2028-12" })
  })

  it("previews, then writes only what was passed", async () => {
    const before = await only()
    const preview = await update({ amount: 110 })
    expect(preview.said).toContain("Preview, nothing changed yet")
    expect(preview.said).toContain("amount 100 → 110")
    expect(preview.said).toContain("past months included")
    expect(preview.said).toContain("priceChanges")
    // Jan to May 2027 at the start price, Jun to Nov at the change: December 2026 has not started.
    expect(preview.said).toContain("next 12 months: €1,220.00 → €1,270.00")
    expect(preview.said).not.toContain("No balance or total moves")
    expect(await only()).toEqual(before)
    await update({ cost: before.id, amount: 110, endMonth: null, notes: "", confirm: true })
    expect(await only()).toMatchObject({ amount: 110, endMonth: null, notes: null, priceChanges: [{ from: "2027-06", amount: 120 }], countedWhenPaid: true })
  })

  it("confirms by the id the preview gives, never by description", async () => {
    const { id } = await only()
    const preview = await update({ amount: 110 })
    expect(preview.said).toContain(`cost: "${id}"`)
    expect(preview.payload.arguments).toEqual({ cost: id, amount: 110, confirm: true })
    const byName = await update({ amount: 110, confirm: true })
    expect(byName.said).toContain("Preview first: call without confirm, then repeat the arguments it returns")
    expect((await only()).amount).toBe(100)
  })

  it.each([
    [{ description: "Bookkeeper" }, { description: "Bookkeeper" }],
    [{ amount: 90.004 }, { amount: 90 }],
    [{ vat: 19.8 }, { vat: 19.8 }],
    [{ category: "software" }, { category: "software" }],
    [{ date: "2027-02-01" }, { date: new Date("2027-02-01T00:00:00") }],
    [{ everyMonths: 2 }, { recurrenceMonths: 2 }],
    [{ endMonth: "2029-01" }, { endMonth: "2029-01" }],
    [{ priceChanges: [] }, { priceChanges: [] }],
    [{ countedInPaidMonths: false }, { countedWhenPaid: false }],
    [{ documentRef: "F-1" }, { documentRef: "F-1" }],
    [{ costCentre: "Office" }, { project: "Office" }],
    [{ notes: "Other" }, { notes: "Other" }],
  ])("writes %o", async (input, written) => {
    const { id } = await only()
    await update({ cost: id, ...input, confirm: true })
    expect(await only()).toMatchObject(written)
  })

  it("counts the payments linked to it in the 12 months", async () => {
    const { id } = await only()
    await getServerDb().createCompanyExpense(USER, { description: "Paid", category: "accountant", amount: 70, date: new Date("2027-01-20T00:00:00"), isRecurring: false, recurringExpenseId: id })
    // January is the 70 paid, not the estimate's 100.
    expect((await update({ amount: 110 })).said).toContain("next 12 months: €1,190.00 → €1,230.00")
  })

  it("ends the next payments with a full stop", async () => {
    expect((await update({ everyMonths: 3 })).said).toMatch(/\(was €[\d.,]+\)\. Confirm/)
  })

  it("names the price change it drops", async () => {
    const reply = await update({ priceChanges: [{ from: "2027-09", amount: 130 }] })
    expect(reply.said).toContain("Drops the change from 2027-06 (€120.00)")
    expect((await update({ priceChanges: [] })).said).toContain("Drops the change from 2027-06")
  })

  it.each([
    ["an end before the start", { endMonth: "2026-11" }, "The end is before the start"],
    ["two changes in one month", { priceChanges: [{ from: "2027-03", amount: 1 }, { from: "2027-03", amount: 2 }] }, "Two changes start in the same month"],
    ["a start after a change", { date: "2027-07-01" }, "starts after the cost does"],
    ["collaborators", { category: "collaborators" }, "Collaborators"],
    ["nothing to change", {}, "Nothing to change"],
  ])("refuses %s before the preview, writing nothing", async (_, input, words) => {
    const before = await only()
    for (const confirm of [false, true]) {
      const reply = await update({ cost: before.id, ...input, confirm })
      expect(reply.isError).toBe(true)
      expect(reply.said).toContain(words)
    }
    expect(await only()).toEqual(before)
  })

  it("gives the ids when several match, and never speaks of paysRecurring", async () => {
    await add({ description: "Accountant", force: true })
    const several = await update({ amount: 1 })
    for (const c of await costs()) expect(several.said).toContain(`id ${c.id}`)
    const none = await call("update_recurring_cost", { cost: "Hosting", amount: 1 })
    expect(none.said).toContain("No recurring cost matches")
    for (const r of [several, none]) expect(r.said).not.toContain("paysRecurring")
  })

  it("sends a one-off to update_expense", async () => {
    const one = await getServerDb().createCompanyExpense(USER, { description: "Chair", category: "other", amount: 50, date: new Date(), isRecurring: false })
    for (const cost of [one.id, "Chair"]) expect((await call("update_recurring_cost", { cost, amount: 1 })).said).toContain("update_expense")
  })
})
