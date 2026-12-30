/**
 * The Plan's recurring costs over the connector: list, add and change them, writing what the Costs form writes.
 * Deleting one stays in the app; ending one is `endMonth`.
 */
import { formatYearMonth, isoDate } from "@alter-ego/kernel/dates"

import { getServerDb } from "@/lib/backend/server-db"
import { COST_CATEGORY_LABELS } from "@/lib/cash-book"
import { estimateFacts, nextPaymentsLine, recurringStatus } from "@/lib/cash-book-recurring"
import { eurCents } from "@/lib/invoices"
import { toolError, userIdOf } from "@/lib/mcp/tools/context"
import { audited, previewOrApply } from "@/lib/mcp/tools/crm-write"
import { costCentreLabel, countsWhenPaid, foldText, monthShift, ok, recurringCounted, recurringPrice, resolveEstimate, round2, ToolInputError } from "@/lib/mcp/tools/helpers"
import { english } from "@/lib/translate"
import { z } from "@/lib/zod"
import { companyExpenseCategorySchema, createCompanyExpenseSchema } from "@/types/schemas"

import type { CompanyExpense } from "@/types"
import type { McpServer } from "@modelcontextprotocol/server"

export const RECURRING_WRITE_TOOLS = new Set(["add_recurring_cost", "update_recurring_cost"])

const thisMonth = () => isoDate(new Date()).slice(0, 7)
const monthWords = (ym: string) => formatYearMonth(ym, "MMM yyyy", "en")

const month = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "A month is YYYY-MM")
const day = z.iso.date("Invalid date: use YYYY-MM-DD")

const fields = {
  description: z.string().trim().min(1).max(300),
  /** Each time, before VAT: the form's own field. */
  amount: z.number().positive().finite(),
  vat: z.number().min(0).finite(),
  category: companyExpenseCategorySchema,
  date: day,
  everyMonths: z.number().int().min(1).max(60),
  endMonth: month,
  priceChanges: z.array(z.strictObject({ from: month, amount: z.number() })).max(24),
  countedInPaidMonths: z.boolean(),
  documentRef: z.string().trim().max(100),
  costCentre: z.string().trim().max(60),
  notes: z.string().trim().max(500),
}

const addInput = z.strictObject({
  description: fields.description,
  amount: fields.amount,
  vat: fields.vat.optional(),
  category: fields.category,
  date: fields.date,
  everyMonths: fields.everyMonths.optional(),
  endMonth: fields.endMonth.optional(),
  priceChanges: fields.priceChanges.optional(),
  countedInPaidMonths: fields.countedInPaidMonths.optional(),
  documentRef: fields.documentRef.optional(),
  costCentre: fields.costCentre.optional(),
  notes: fields.notes.optional(),
  force: z.boolean().optional(),
})

const updateInput = z.strictObject({
  cost: z.string().trim().min(1),
  description: fields.description.optional(),
  amount: fields.amount.optional(),
  vat: fields.vat.optional(),
  category: fields.category.optional(),
  date: fields.date.optional(),
  everyMonths: fields.everyMonths.optional(),
  endMonth: fields.endMonth.nullable().optional(),
  priceChanges: fields.priceChanges.optional(),
  countedInPaidMonths: fields.countedInPaidMonths.optional(),
  documentRef: fields.documentRef.optional(),
  costCentre: fields.costCentre.optional(),
  notes: fields.notes.optional(),
  confirm: z.boolean().optional(),
})

const every = (e: CompanyExpense) => e.recurrenceMonths ?? 1
const changesOf = (e: Pick<CompanyExpense, "priceChanges">) => e.priceChanges ?? []
const sorted = (changes: { from: string; amount: number }[]) => [...changes].sort((a, b) => a.from.localeCompare(b.from))
const changeWords = (c: { from: string; amount: number }) => `${c.from} (${eurCents(c.amount)})`

function noCollaborators(category: string): void {
  if (category === "collaborators") {
    throw new ToolInputError("Collaborators is not a category of a recurring cost: their fees are on the Collaborators page. Nothing was written.")
  }
}

/** The shared schema, which firestore.rules mirrors, in its own words. */
function valid(value: z.input<typeof createCompanyExpenseSchema>) {
  const parsed = createCompanyExpenseSchema.safeParse(value)
  if (parsed.success) return parsed.data
  throw new ToolInputError(`${parsed.error.issues.map((i) => i.message).join("; ")}. Nothing was written.`)
}

/** "Accountant €100.00 every 3 months from 2027-01-15, until 2028-12" */
const costLine = (e: CompanyExpense) =>
  `${e.description} ${eurCents(e.amount)} ${every(e) === 1 ? "a month" : `every ${every(e)} months`} from ${isoDate(e.date)}${e.endMonth ? `, until ${e.endMonth}` : ""}`

const card = (e: CompanyExpense) => ({
  description: e.description,
  category: e.category,
  amount: e.amount,
  vat: e.vat,
  everyMonths: every(e),
  date: isoDate(e.date),
  endMonth: e.endMonth ?? null,
  priceChanges: changesOf(e).map(changeWords).join(", ") || null,
  countedInPaidMonths: e.countedWhenPaid === true,
  documentRef: e.documentRef,
  costCentre: e.project,
  notes: e.notes,
})

/** What the Plan counts for this cost in each of the next 12 months, the payments linked to it included (projection's own rule). */
function planOf(cost: CompanyExpense, expenses: CompanyExpense[]) {
  const rows = [cost, ...expenses.filter((x) => !x.isRecurring && x.recurringExpenseId === cost.id)]
  return Array.from({ length: 12 }, (_, k) => {
    const ym = monthShift(thisMonth(), k)
    return { month: ym, amount: recurringCounted(rows, ym) }
  })
}
const total = (plan: { amount: number }[]) => round2(plan.reduce((sum, m) => sum + m.amount, 0))

/** The page's card: its pill, and the facts under the amount. */
function cardWords(e: CompanyExpense, expenses: CompanyExpense[]) {
  const today = new Date()
  const s = recurringStatus(e, expenses, today)
  const months = every(e)
  const status =
    s.state === "ended"
      ? english("costs.recurring.ended")
      : s.state === "due"
        ? english("costs.recurring.due")
        : s.state === "upcoming"
          ? english("costs.recurring.starts", { month: monthWords(isoDate(e.date).slice(0, 7)) })
          : months === 1 && s.state === "paid"
            ? english("costs.recurring.paidFor", { month: formatYearMonth(s.paidFor, "MMM", "en") })
            : months === 12
              ? english("costs.recurring.yearly")
              : months === 3
                ? english("costs.recurring.quarterly")
                : english("costs.recurring.everyN", { months })
  const next = s.state === "ended" || "last" in s ? null : isoDate(s.next)
  return { status, ended: s.state === "ended", nextPayment: next, facts: estimateFacts(e, today) }
}

/** By id or description, among the recurring ones. */
function recurring(expenses: CompanyExpense[], query: string): CompanyExpense {
  const byId = expenses.find((e) => e.id === query)
  const oneOff = byId ?? (expenses.some((e) => e.isRecurring && foldText(e.description).includes(foldText(query))) ? undefined : expenses.find((e) => foldText(e.description) === foldText(query)))
  if (oneOff && !oneOff.isRecurring) {
    throw new ToolInputError(`"${oneOff.description}" is a one-off cost, not a recurring one: update_expense changes it (id ${oneOff.id}).`)
  }
  return resolveEstimate(expenses.filter((e) => e.isRecurring), query, { forPayment: false })
}

async function addCost(userId: string, input: z.infer<typeof addInput>) {
  const db = getServerDb()
  const [expenses, movements] = await Promise.all([db.getCompanyExpenses(userId), db.getCompanyMovements(userId)])
  noCollaborators(input.category)
  const running = expenses.find(
    (e) => e.isRecurring && (!e.endMonth || e.endMonth >= thisMonth()) && foldText(e.description.trim()) === foldText(input.description),
  )
  if (running && !input.force) {
    throw new ToolInputError(
      `"${running.description}" is already a running recurring cost (${costLine(running)}, id ${running.id}): update_recurring_cost changes it. ` +
        "Pass force: true if this really is a second one.",
    )
  }
  const centre = costCentreLabel(input.costCentre, { expenses, movements })
  // Field by field what the Costs form writes for a recurring cost.
  const set = valid({
    description: input.description,
    category: input.category,
    amount: round2(input.amount),
    vat: input.vat === undefined ? null : round2(input.vat),
    date: new Date(`${input.date}T00:00:00`),
    isRecurring: true,
    recurrenceMonths: input.everyMonths ?? 1,
    accountId: null,
    paidByOwner: false,
    recurringExpenseId: null,
    documentRef: input.documentRef || null,
    project: centre.label,
    notes: input.notes || null,
    collaboratorId: null,
    engagementId: null,
    forMonth: null,
    endMonth: input.endMonth ?? null,
    priceChanges: sorted(input.priceChanges ?? []),
    countedWhenPaid: input.countedInPaidMonths ?? true,
  })
  const created = await db.createCompanyExpense(userId, set)
  // Against the costs before it: a new one "was" nothing.
  const next = nextPaymentsLine(created, expenses, thisMonth())
  return {
    payload: {
      summary:
        `Added the recurring cost ${costLine(created)} (${COST_CATEGORY_LABELS[created.category]}). ` +
        `The Plan counts ${eurCents(total(planOf(created, expenses)))} for it over the next 12 months.` +
        `${next ? ` ${next}.` : ""}${centre.isNew ? ` ${centre.label} is a new cost centre.` : ""}`,
      id: created.id,
      cost: card(created),
    },
    documentIds: [created.id],
  }
}

async function updateCost(userId: string, input: z.infer<typeof updateInput>) {
  const { cost, confirm, ...changes } = input
  if (Object.values(changes).every((v) => v === undefined)) {
    throw new ToolInputError(`Nothing to change: pass any of ${Object.keys(fields).join(", ")}.`)
  }
  const db = getServerDb()
  const [expenses, movements] = await Promise.all([db.getCompanyExpenses(userId), db.getCompanyMovements(userId)])
  // A confirm takes the id its preview gave: a description may by now name another one.
  if (confirm && !expenses.some((x) => x.id === cost)) {
    throw new ToolInputError("Preview first: call without confirm, then repeat the arguments it returns. Nothing was written.")
  }
  const e = recurring(expenses, cost)
  const centre = changes.costCentre === undefined ? null : costCentreLabel(changes.costCentre, { expenses, movements })
  // Only what was passed, "" clearing a text.
  const patch = {
    ...(changes.description !== undefined && { description: changes.description }),
    ...(changes.category !== undefined && { category: changes.category }),
    ...(changes.amount !== undefined && { amount: round2(changes.amount) }),
    ...(changes.vat !== undefined && { vat: round2(changes.vat) }),
    ...(changes.date !== undefined && { date: new Date(`${changes.date}T00:00:00`) }),
    ...(changes.everyMonths !== undefined && { recurrenceMonths: changes.everyMonths }),
    ...(changes.endMonth !== undefined && { endMonth: changes.endMonth }),
    ...(changes.priceChanges !== undefined && { priceChanges: sorted(changes.priceChanges) }),
    ...(changes.countedInPaidMonths !== undefined && { countedWhenPaid: changes.countedInPaidMonths }),
    ...(changes.documentRef !== undefined && { documentRef: changes.documentRef || null }),
    ...(centre && { project: centre.label }),
    ...(changes.notes !== undefined && { notes: changes.notes || null }),
  }
  if (patch.category) noCollaborators(patch.category)
  const updated: CompanyExpense = { ...e, ...patch }
  // The merged cost, so a preview never promises what the write refuses.
  valid(updated)

  const before = planOf(e, expenses)
  const after = planOf(updated, expenses)
  const moved = after.flatMap((m, k) => (m.amount === before[k].amount ? [] : [`${monthWords(m.month)} ${eurCents(before[k].amount)} → ${eurCents(m.amount)}`]))
  const kept = new Set(changesOf(updated).map((c) => c.from))
  const dropped = changesOf(e).filter((c) => !kept.has(c.from))
  const line = countsWhenPaid(updated) ? nextPaymentsLine(updated, expenses, thisMonth()) : null
  const notes = [
    patch.amount !== undefined && patch.amount !== e.amount
      ? "amount changes the price from the start, past months included: for a new price from a month on, pass priceChanges instead."
      : null,
    dropped.length ? `Drops the ${dropped.length === 1 ? "change" : "changes"} from ${dropped.map(changeWords).join(", ")}.` : null,
    line && (line.endsWith(".") ? line : `${line}.`),
    centre?.isNew ? `${centre.label} is a new cost centre.` : null,
    confirm ? null : `Confirm with cost: "${e.id}", not the description.`,
  ].filter((n): n is string => !!n)
  const result = await previewOrApply(userId, confirm, {
    action: `edit the recurring cost ${costLine(e)} → ${costLine(updated)}`,
    done: `Updated the recurring cost ${costLine(updated)}`,
    before: card(e),
    after: card(updated),
    figures: [{ figure: "Plan, next 12 months", before: total(before), after: total(after) }],
    moves: ` The Plan counts it, next 12 months: ${eurCents(total(before))} → ${eurCents(total(after))}.${moved.length ? ` Month by month: ${moved.join(", ")}.` : " No month changes."}`,
    notes,
    touched: [],
    id: e.id,
    write: () => db.updateCompanyExpense(userId, e.id, patch),
  })
  if (confirm) return result
  return { ...result, payload: { ...(result.payload as object), arguments: { ...changes, cost: e.id, confirm: true } } }
}

export function registerRecurringCostTools(server: McpServer): void {
  server.registerTool(
    "list_recurring_costs",
    {
      title: "List Recurring Costs",
      description:
        "Every recurring cost of the Plan, ended ones too, with its id, amount each time before VAT, how often, first day, " +
        "last month, price changes, how the Plan counts it, price now and where it stands: «quali costi ricorrenti ho?». " +
        "It is how to find the id update_recurring_cost and paysRecurring take.",
      inputSchema: z.strictObject({}),
    },
    async (_input, ctx) => {
      try {
        const expenses = await getServerDb().getCompanyExpenses(userIdOf(ctx))
        const costs = expenses
          .filter((e) => e.isRecurring)
          .map((e) => ({ id: e.id, ...card(e), priceChanges: changesOf(e), priceNow: recurringPrice(e, thisMonth()), ...cardWords(e, expenses) }))
          .sort((a, b) => Number(a.ended) - Number(b.ended) || a.description.localeCompare(b.description))
        const ended = costs.filter((c) => c.ended).length
        return ok({ summary: `${costs.length} recurring ${costs.length === 1 ? "cost" : "costs"}${ended ? `, ${ended} ended` : ""}.`, costs })
      } catch (e) {
        return toolError(e)
      }
    },
  )

  server.registerTool(
    "add_recurring_cost",
    {
      title: "Add Recurring Cost",
      description:
        "Adds a recurring cost to the Plan, as the Costs form does: «l'affitto è 1.500 al mese da gennaio». amount is each " +
        "time BEFORE VAT (not the total, unlike add_expense) and vat the recoverable VAT on top; date is the first payment; " +
        "everyMonths 1 to 60 (default 1); endMonth the last month; priceChanges [{from: YYYY-MM, amount}] the new prices; " +
        "countedInPaidMonths (default true, \"In the Months It Is Paid\"; false spreads it); no collaborators category. A " +
        "running one of the same description is refused: update_recurring_cost changes it, or force true.",
      inputSchema: addInput,
    },
    async (input, ctx) => audited(ctx, "add_recurring_cost", input, (userId) => addCost(userId, input)),
  )

  server.registerTool(
    "update_recurring_cost",
    {
      title: "Edit Recurring Cost",
      description:
        "Changes a recurring cost, by id or description, or ends it with endMonth: «il commercialista passa a 200 da marzo» " +
        "→ priceChanges. priceChanges is the WHOLE list ([] removes all); amount changes the price from the start, past " +
        "months too; endMonth null removes the end; \"\" clears a text. Preview first: without confirm nothing changes and " +
        "the reply says what the Plan counts before and after; show it and only once the owner agrees call again with " +
        "the arguments it returns (cost by id, confirm: true). list_recurring_costs gives the ids; deleting one stays in the app.",
      inputSchema: updateInput,
    },
    async (input, ctx) => audited(ctx, "update_recurring_cost", input, (userId) => updateCost(userId, input), !input.confirm),
  )
}
