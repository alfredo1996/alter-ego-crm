import { isoDate } from "@alter-ego/kernel/dates"
import { endOfISOWeek, format, startOfISOWeek } from "date-fns"


import { liveAssignments, onContract } from "@/lib/assignment-plan"
import { getServerDb } from "@/lib/backend/server-db"
import {
  COST_CATEGORY_LABELS,
  UNTAGGED,
  balancesAt,
  bookRows,
  cashToday,
  clientsOwe,
  costCentreTotals,
  deposits,
  isSupplierDocument,
  monthEnd,
  monthEnds,
  monthSheet,
  ownerLoanBalance,
  resultLabel,
  rowTypeLabel,
  statementCheck,
  statementLabel,
  supplierDocuments,
  toChase,
} from "@/lib/cash-book"
import { monthlyFees, plannedQuarter } from "@/lib/collaborators"
import { contractFigures } from "@/lib/contract-page"
import { solutionFor } from "@/lib/contract-timeline"
import { computeBurnDown, rateAt, toRevenueSources } from "@/lib/engagement-burndown"
import { contractEndDate, contractUnit, contractUsage, engagementLabel, hoursToDays, inContractUnit, isRunning, runOutMonth, termsMonth, toContractUnit } from "@/lib/engagements"
import { sdiLabel, sdiStatus } from "@/lib/fic/sdi"
import {
  clientBilling,
  coveredUntil,
  coveringLabel,
  provisionalOf,
  eurCents,
  invoiceClientId,
  invoicePeriodLabel,
  invoiceShares,
  invoiceStatus,
  invoiceTotal,
  isInvoiceOverdue,
  periodMonths,
  sortInvoices,
  suggestedVat,
} from "@/lib/invoices"
import { IVA_RATE } from "@/lib/italian-tax"
import { byMoment, openThreads } from "@/lib/journal-threads"
import { money, monthInput, toolError, userIdOf } from "@/lib/mcp/tools/context"
import { formatYearMonth } from "@/lib/mcp/tools/english"
import { CONTEXT_KINDS, findContext, type ContextKind } from "@/lib/mcp/tools/find-context"
import {
  ToolInputError,
  entryCard,
  findEntry,
  unfiledNote,
  foldText,
  openThreadsOf,
  monthShift,
  monthSpan,
  normalizeMonth,
  ok,
  resolveDateWindow,
  round2,
  deadlineCard,
} from "@/lib/mcp/tools/helpers"
import {
  amendmentView,
  assignmentTerms,
  capacityForMonths,
  collaboratorCard,
  contractStatus,
  contractTerms,
  groupInvoices,
  groupRevenue,
  groupTimecards,
  invoiceDrafts,
  meetingCard,
  monthEndNext,
  monthToClose,
  opportunityTerms,
  planProjection,
  planTotals,
  plural,
  resolveClient,
  resolveCollaborator,
  resolveCompanyAccount,
  resolveContract,
  shortened,
  filesOf,
  resolveEngagement,
  resolveSolution,
  revenueCells,
  solutionCard,
  targetEngagement,
} from "@/lib/mcp/tools/helpers"
import { registerGetFile } from "@/lib/mcp/tools/invoice-files"
import { planRent } from "@/lib/mcp/tools/rent-plan"
import { sortMeetings } from "@/lib/meetings"
import { BLOCKING, NOT_NEEDED, STEP_INFO, monthEndChecklist, monthEndFloor, openMonths, stepsOn } from "@/lib/month-end"
import {
  isActionOverdue,
  isOpen,
  monthlyValue,
  OPEN_STAGES,
  STAGE_LABELS,
  weightedMonthlyValue,
  weightedPipelineMonthly,
} from "@/lib/opportunities"
import { margin as quarterMargin, quarterRows, type QuarterRow, type Totals, type YearTotals } from "@/lib/quarters"
import { buildRunway } from "@/lib/runway"
import { filterSolutions, sectionsFor, solutionContractIds } from "@/lib/solutions"
import { isTaskOverdue, normalizeLabels, sortTasks, statusOf, taskClientId } from "@/lib/tasks"
import { hoursAction, hoursRoom, monthHours, monthPlanDays, planCells, refusalMessage } from "@/lib/timecards"
import { english } from "@/lib/translate"
import { z } from "@/lib/zod"
import { isModuleOn } from "@/modules"
import { companyDeadlineKindSchema, setTimecardSchema, SOLUTION_SECTIONS, solutionSectionKeySchema, solutionStatusSchema } from "@/types/schemas"

import type { CashRow } from "@/lib/cash-book"
import type { StepKey } from "@/lib/month-end"
import type { Collaborator, Invoice, InvoiceFic, MeetingHealth, Opportunity } from "@/types"
import type { McpServer } from "@modelcontextprotocol/server"

/** How many journal entries get_solution returns. */
const JOURNAL_LATEST = 10

/** What one list_work reply holds at most: past this it stops and says how to get the rest. */
const WORK_REPLY_CHARS = 30_000
const WORK_HOUR_ROWS = 60

/** find_context's kinds, one and many. */
const CONTEXT_NOUNS: Record<ContextKind, [one: string, many: string]> = {
  client: ["client", "clients"],
  contract: ["contract", "contracts"],
  deal: ["deal", "deals"],
  solution: ["solution", "solutions"],
  call: ["call", "calls"],
  task: ["task", "tasks"],
  journal: ["journal entry", "journal entries"],
}

/** The day it was sent to SDI, when the app knows it: one only noticed has none. */
const sentDay = ({ sentAt, noticed }: InvoiceFic) => (sentAt && !noticed ? isoDate(sentAt) : null)

/** What running invoices can still cover, as get_unbilled and get_engagement say it. */
function toCome(amount: number, covering: Invoice[]): string {
  const by = covering.map((i) => `${i.number} (${invoicePeriodLabel(i)})`).join(", ")
  return `${eurCents(amount)} to come from ${by}, final once ${formatYearMonth(coveredUntil(covering))} ends`
}

/** How many worked days get_engagement returns; list_time has them all. */
const ENGAGEMENT_LAST_DAYS = 10

/** "2026-08" for today — every UI grid originates at the current month. */
const currentMonth = () => format(new Date(), "yyyy-MM")

const dayInput = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD")

/** Worst first: red, yellow, no status, green. */
const HEALTH_RANK = { red: 0, yellow: 1, none: 2, green: 3 } as const
const healthRank = (h: MeetingHealth | null) => HEALTH_RANK[h ?? "none"]

function opportunityCard(o: Opportunity) {
  return {
    id: o.id,
    title: o.title,
    stage: o.stage,
    stageLabel: STAGE_LABELS[o.stage],
    probability: o.probability,
    ...opportunityTerms(o),
    estimatedDurationMonths: o.estimatedDurationMonths,
    monthlyValue: monthlyValue(o),
    weightedMonthlyValue: weightedMonthlyValue(o),
    nextActionDate: o.nextActionDate ? isoDate(o.nextActionDate) : null,
    nextActionNote: o.nextActionNote,
    actionOverdue: isActionOverdue(o, new Date()),
  }
}

// get_quarters' first sentences. A year or quarter that holds both ended and planned months says which part of
// revenue, rent and net is which: read out as one, the plan passes for invoices (#260). English whatever the app speaks.
function quartersSentence(rows: QuarterRow[], total: YearTotals, soFar: Totals, withRent: boolean): string {
  const money = (n: number) => eurCents(n, "en")
  const months = rows.flatMap((r) => r.months)
  const lastEnded = months.findLast((m) => m.source === "invoiced")?.yearMonth
  const firstPlanned = months.find((m) => m.source === "plan")?.yearMonth
  const both = lastEnded && firstPlanned
  const until = both ? `to the end of ${formatYearMonth(lastEnded, "MMMM")}` : ""
  const figure = (all: number, ended: number, done: string, ahead: string, from = "") =>
    both
      ? `${money(all)}, of which ${money(ended)} ${done ? `${done} ` : ""}${until} and ${money(round2(all - ended))} ${ahead}${from}`
      : `${money(all)}${lastEnded ? (done && ` ${done}`) : ` ${ahead}`}`
  const year = [
    `revenue ${figure(total.revenue, soFar.revenue, "invoiced", "planned", both ? ` from ${formatYearMonth(firstPlanned, "MMMM")}` : "")}`,
    ...(withRent ? [`rent ${figure(total.rent, soFar.rent, "received", "expected")}`] : []),
    `costs ${money(total.costs)} (collaborators ${money(total.collaborators)}, other ${money(total.otherCosts)})`,
    `net ${figure(total.net, soFar.net, "", "planned")}`,
  ].join(both ? "; " : ", ")
  const quarters = rows.map((r) => {
    if (r.status !== "in-progress") return `Q${r.quarter} ${r.status}`
    const ended = r.months.filter((m) => m.source === "invoiced")
    const invoiced = round2(ended.reduce((s, m) => s + m.revenue, 0))
    const done = ended.length ? `${money(invoiced)} invoiced ${until}, ` : ""
    return `Q${r.quarter} ${r.status} (revenue ${done}${money(round2(r.revenue - invoiced))} planned)`
  })
  return `${year}. ${quarters.join(", ")}`
}

export function registerCrmReadTools(server: McpServer): void {
  const db = getServerDb
  registerGetFile(server)

  server.registerTool(
    "list_clients",
    {
      title: "List Clients",
      description:
        "Lists CRM clients with their monthly contract value (€/month from active engagements, at the day rate " +
        "in force this month, or at the start month's for a contract not started yet) and " +
        "open opportunity count. Use to find a client's exact name/id before other calls, or to answer " +
        "'which clients do I have?'.",
      inputSchema: z.object({ includeArchived: z.boolean().optional() }),
    },
    async ({ includeArchived }, ctx) => {
      try {
        const userId = userIdOf(ctx)
        const thisMonth = currentMonth()
        const [clients, engagements, opportunities] = await Promise.all([
          db().getClients(userId, { activeOnly: !includeArchived }),
          db().getEngagements(userId, { activeOnly: true }),
          db().getOpportunities(userId, { openOnly: true }),
        ])
        const rows = clients.map((c) => ({
          id: c.id,
          name: c.name,
          vatNumber: c.vatNumber,
          email: c.email,
          isActive: c.isActive,
          // clients-shell.tsx formula, deliberately unrounded: the rate in force this month
          activeMonthly: engagements
            .filter((e) => e.clientId === c.id && isRunning(e, isoDate(new Date())))
            .reduce((s, e) => s + e.defaultDaysPerMonth * rateAt(e, termsMonth(e, thisMonth)), 0),
          openOpportunities: opportunities.filter((o) => o.clientId === c.id).length,
        }))
        return ok({ summary: `${plural(rows.length, "client", "clients")}.`, clients: rows })
      } catch (e) {
        return toolError(e)
      }
    }
  )

  server.registerTool(
    "get_engagement",
    {
      title: "Contract Overview",
      description:
        "How one contract is going, whole, in one call: «raccontami il contratto Nordwind», «a che punto è Product " +
        "Graph?». Its summary (notes), terms and amendments, the collaborators on it with their rate and days a month, days used, planned and left, value and money by month, " +
        "the last days worked and who worked them, open tasks, months to invoice and invoices, the solution with the " +
        "step it is on and the step this contract pays, and the last call with the contract's health. The figures " +
        "are the contract page's own: revenue, cost and margin are so far; in months, ended ones are valued as " +
        "logged, the current one and those after it at plan; days.planned is null when a contract has no start " +
        "month and has hours, since its plan starts over from this month; days.notPlanned is the days left with no " +
        "month, negative when the plan holds more than is left; in monthsToInvoice amount is this " +
        "contract's part and clientAmount what the client's invoice for that month would hold; an invoice's month " +
        "in which no contract of the client ran or logged hours is on no contract, only on the client; " +
        "contractValue is there only before the contract starts. " +
        "Days read in hours on an hourly contract (unit says which); money is net of VAT, in EUR. Long texts come " +
        "shortened, with their length; fullSummary true returns the whole summary. engagementId takes the " +
        "contract's id or name, closed contracts too; client narrows the search, and alone is enough when the " +
        "client has a single contract. A name that fits several lists them. openThreads are its journal entries " +
        "still waiting on their next step, with the days waited; list_work reads the journal.",
      inputSchema: z.object({
        client: z.string().min(1).optional(),
        engagementId: z.string().min(1).optional(),
        fullSummary: z.boolean().optional(),
      }),
    },
    async (input, ctx) => {
      try {
        const userId = userIdOf(ctx)
        const accounting = isModuleOn("accounting")
        const [clients, engagements, timecards, invoices, allocations, assignments, collaborators, tasks, meetings, solutions, opportunities, journal] =
          await Promise.all([
            db().getClients(userId),
            db().getEngagements(userId),
            db().getTimecards(userId),
            accounting ? db().getInvoices(userId) : Promise.resolve([]),
            db().getAllocations(userId),
            db().getAssignments(userId),
            db().getCollaborators(userId),
            db().getTasks(userId),
            db().getMeetings(userId),
            db().getSolutions(userId),
            db().getOpportunities(userId),
            db().getJournal(userId),
          ])
        const e = resolveContract(clients, engagements, input)
        const today = isoDate(new Date())
        // Every number below is contractFigures', which the contract's page draws: nothing is computed here.
        const f = contractFigures({ engagement: e, engagements, timecards, invoices, allocations, assignments, collaborators, today })
        const inUnit = (days: number) => inContractUnit(days, f.unit)
        const orNull = (days: number | null) => (days === null ? null : inUnit(days))
        const client = clients.find((c) => c.id === e.clientId)?.name ?? e.clientId
        const status = contractStatus(meetings)(e.id)
        const last = sortMeetings(meetings.filter((m) => m.engagementId === e.id))[0]
        const who = (id: string | null) => (id ? (collaborators.find((c) => c.id === id)?.name ?? id) : "you")
        const lastDays = timecards
          .filter((t) => t.engagementId === e.id && t.date <= today)
          .sort((a, b) => b.date.localeCompare(a.date) || who(a.collaboratorId).localeCompare(who(b.collaboratorId)))
          .slice(0, ENGAGEMENT_LAST_DAYS)
          .map((t) => ({ date: t.date, who: who(t.collaboratorId), hours: t.hours, notes: shortened(t.notes, "list_time returns it whole") }))
        const openTasks = sortTasks(tasks.filter((t) => t.engagementId === e.id && !t.isDone)).map((t) => ({
          id: t.id,
          title: t.title,
          status: statusOf(t),
          dueDate: t.dueDate ? isoDate(t.dueDate) : null,
          notes: shortened(t.notes, "list_tasks returns it whole"),
        }))
        const used = f.total === null ? `${inUnit(f.used)} ${f.unit}s used, no cap` : `${inUnit(f.used)} of ${inUnit(f.total)} ${f.unit}s used`
        const pick = solutionFor({ type: "contract", id: e.id }, solutions, opportunities)
        const solution = solutions.find((s) => s.id === pick?.id)
        const nowStep = solution && solutionCard(solution, clients, engagements, opportunities).nowStep
        const threads = openThreadsOf(journal, today, (j) => j.engagementId === e.id)
        const unfiled = unfiledNote(openThreads(journal, today).map((t) => t.entry), e.id, solutions, opportunities, "more open")
        return ok({
          openThreads: threads.openThreads,
          summary:
            `${engagementLabel(e)} (${client}): ${f.state}, ${used}.` +
            (status.health ? ` Health ${status.health} since ${status.healthAsOf}.` : "") +
            (accounting && f.toInvoice > 0 ? ` To invoice: ${money(f.toInvoice, "EUR")}.` : "") +
            (accounting && f.provisional.amount > 0 ? ` Provisional, not to invoice yet: ${toCome(f.provisional.amount, f.provisional.covering)}.` : "") +
            (openTasks.length ? ` ${plural(openTasks.length, "open task", "open tasks")}.` : "") +
            threads.said +
            unfiled,
          engagement: {
            id: e.id,
            name: e.name,
            label: engagementLabel(e),
            client,
            clientId: e.clientId,
            state: f.state,
            vatApplicable: e.vatApplicable,
            startMonth: e.startMonth,
            endMonth: e.endMonth,
            lastDay: contractEndDate(e),
            ...contractTerms(e, today.slice(0, 7)),
          },
          amendments: (e.amendments ?? []).map((a) => amendmentView(a, f.unit)),
          notes: {
            text: input.fullSummary ? e.notes : shortened(e.notes, "get_engagement fullSummary true"),
            length: e.notes?.length ?? 0,
            updatedAt: e.summaryUpdatedAt ? isoDate(e.summaryUpdatedAt) : null,
          },
          days: { unit: f.unit, total: orNull(f.total), used: inUnit(f.used), left: orNull(f.left), planned: f.sumHasPlan ? inUnit(f.sum.planned) : null, runsOut: f.runOut?.month ?? null, notPlanned: inUnit(f.gap) },
          money: {
            // As on the page: once work has started, the figure prices worked days at the newest rate.
            ...(f.state === "future" && { contractValue: f.contractValue }),
            revenue: f.revenue,
            cost: f.cost,
            margin: f.margin,
            ...(accounting && { invoiced: f.invoiced, toInvoice: f.toInvoice }),
            ...(accounting && f.provisional.amount > 0 && { provisional: f.provisional.amount, provisionalFrom: f.provisional.covering.map((i) => i.number) }),
          },
          months: f.months.map(({ invoiced, toInvoice, ...m }) => ({
            ...m,
            planned: inUnit(m.planned),
            logged: inUnit(m.logged),
            ...(accounting && { invoiced, toInvoice }),
          })),
          lastDays,
          openTasks,
          ...(accounting && {
            monthsToInvoice: f.due.map((m) => ({ ...m, days: orNull(m.days), logged: inUnit(m.logged) })),
            invoices: f.bills.map(({ invoice, part }) => ({
              number: invoice.number,
              period: invoicePeriodLabel(invoice),
              amount: invoice.amount,
              part,
              status: invoiceStatus(invoice).label,
            })),
          }),
          solution: solution
            ? {
                id: solution.id,
                name: solution.name,
                status: solution.status,
                nowStep: nowStep ? { number: nowStep.number, title: nowStep.title } : null,
                paysStep: pick!.step,
              }
            : null,
          collaborators: onContract(assignments, e.id).flatMap((a) => {
            const name = collaborators.find((c) => c.id === a.collaboratorId)?.name
            if (!name) return []
            return [{ name, ...assignmentTerms(f.unit, a), from: a.from, until: a.until }]
          }),
          lastMeeting: last
            ? { ...meetingCard(last, clients, engagements), text: shortened(last.text, `list_meetings with meeting "${last.id}" returns it whole`) }
            : null,
          health: status.health ? { health: status.health, asOf: status.healthAsOf } : null,
        })
      } catch (e) {
        return toolError(e)
      }
    }
  )

  server.registerTool(
    "list_collaborators",
    {
      title: "List Collaborators",
      description:
        "Who works with the owner and what they cost, with the Collaborators page's figures. «chi lavora con me e quanto " +
        "mi costa?», «quanto pago Giulia al mese?». Each one: the fixed fee with its dated changes, feeThisMonth, the " +
        "contracts they are assigned to and the planned cost this quarter and next. Money is net of VAT. contracts reads " +
        "in the contract's unit (hours on an hourly one; otherMonths = months with their own figure) and keeps past ones: " +
        "read until (null = to the contract's end), contractEnds and contractActive. planned is the plan, not what was " +
        "invoiced (get_quarters has, for ended months, what collaborators invoiced in total and who has not; list_time the " +
        "hours): total = fee + work; days are 8 hours each, on hourly contracts too, and never pass the days the contract " +
        "bills, which everyone on it shares, first assigned first. On a contract with no start month the months already " +
        "gone may be left out. An inactive one costs 0. collaborator takes a name or id, inactive ones too; " +
        "includeInactive adds them to the list. To change them: update_collaborator, assign_collaborator.",
      inputSchema: z.object({
        collaborator: z.string().min(1).optional(),
        includeInactive: z.boolean().optional(),
      }),
    },
    async ({ collaborator, includeInactive }, ctx) => {
      try {
        const userId = userIdOf(ctx)
        const [collaborators, assignments, engagements, clients, allocations] = await Promise.all([
          db().getCollaborators(userId),
          db().getAssignments(userId),
          db().getEngagements(userId),
          db().getClients(userId),
          db().getAllocations(userId),
        ])
        const month = currentMonth()
        const shown = collaborator
          ? [resolveCollaborator(collaborators, collaborator)]
          : collaborators.filter((c) => includeInactive || c.isActive)
        // As the page loads them: every contract and allocation, and everyone's assignments, who share the days a contract bills.
        const cells = planCells(engagements, allocations, month)
        const live = liveAssignments(assignments, collaborators)
        const year = Number(month.slice(0, 4))
        const q = Math.ceil(Number(month.slice(5, 7)) / 3) as 1 | 2 | 3 | 4
        const thisQuarter = { year, q }
        const nextQuarter = q === 4 ? { year: year + 1, q: 1 as const } : { year, q: (q + 1) as 2 | 3 | 4 }
        const planned = (c: Collaborator, r: typeof thisQuarter) => ({
          quarter: `${r.year}-Q${r.q}`,
          ...plannedQuarter(c, { assignments, live, cells }, r),
        })
        const rows = shown.map((c) => ({
          ...collaboratorCard(c),
          feeThisMonth: monthlyFees([c], month),
          contracts: assignments.flatMap((a) => {
            const e = engagements.find((x) => x.id === a.engagementId)
            if (a.collaboratorId !== c.id || !e) return []
            const unit = contractUnit(e)
            const otherMonths = Object.entries(a.monthDays)
              .filter(([m]) => m >= a.from && (!a.until || m <= a.until))
              .sort(([x], [y]) => x.localeCompare(y))
              .map(([m, days]) => [m, toContractUnit({ unit, dailyRate: a.dailyRate, defaultDaysPerMonth: days, contractedDays: null }).perMonth])
            return [{
              engagementId: e.id,
              client: clients.find((x) => x.id === e.clientId)?.name ?? "",
              contract: engagementLabel(e),
              unit,
              ...assignmentTerms(unit, a),
              from: a.from,
              until: a.until,
              contractEnds: contractEndDate(e),
              contractActive: e.isActive,
              ...(otherMonths.length ? { otherMonths: Object.fromEntries(otherMonths) } : {}),
            }]
          }),
          planned: { thisQuarter: planned(c, thisQuarter), nextQuarter: planned(c, nextQuarter) },
        }))

        const on = rows.filter((r) => r.active)
        const totals = {
          feeThisMonth: monthlyFees(shown, month),
          thisQuarter: round2(on.reduce((s, r) => s + r.planned.thisQuarter.total, 0)),
          nextQuarter: round2(on.reduce((s, r) => s + r.planned.nextQuarter.total, 0)),
        }
        const hidden = collaborator ? 0 : collaborators.length - rows.length
        const hiddenNote = hidden ? ` ${hidden} inactive not listed (includeInactive true shows them).` : ""
        const summary = rows.length
          ? `${plural(rows.length, "collaborator", "collaborators")}: ${rows.map((r) => `${r.name}${r.active ? "" : " (inactive)"}`).join(", ")}. ` +
            `Fixed fees this month ${eurCents(totals.feeThisMonth)}; planned ${eurCents(totals.thisQuarter)} in ${thisQuarter.year}-Q${thisQuarter.q} ` +
            `and ${eurCents(totals.nextQuarter)} in ${nextQuarter.year}-Q${nextQuarter.q}.${hiddenNote}`
          : collaborators.length
            ? `No active collaborators.${hiddenNote}`
            : "No collaborators yet."
        return ok({ summary, collaborators: rows, ...(rows.length > 1 ? { totals } : {}) })
      } catch (e) {
        return toolError(e)
      }
    }
  )

  server.registerTool(
    "get_client",
    {
      title: "Client Details",
      description:
        "Everything about one client before a call: contracts (with name, rate, contracted-days budget, " +
        "end month, lastDay — the last day hours can be logged — and exhaustion month: null once the days worked pass the budget), open opportunities, and recent explicit month allocations. " +
        "Each contract carries its status (health green/yellow/red, from its latest meeting that " +
        "states one; healthAsOf is the day it was stated) and lastMeetingDate; list_meetings has the " +
        "calls. dailyRate and contractedDays are the signed terms; rateNow is the day rate in force this month (the start month's before the contract starts), " +
        "budgetDays the signed days plus every amendment's, and amendments (when there are any) lists the dated " +
        "changes as recorded (from, dailyRate, addedDays, lastDay, note): what each addendum said. " +
        "A contract signed in hours (unit \"hour\") says hourlyRate, defaultHoursPerMonth, contractedHours and " +
        "budgetHours instead, its rateNow is €/h, and its amendments say hourlyRate and addedHours. " +
        "Accepts the client's name or id; archived clients are found too, marked (archived). A long contract summary (notes) comes shortened, with its length: " +
        "get_engagement fullSummary true returns it whole.",
      inputSchema: z.object({
        client: z.string().min(1),
        allocationMonths: z.number().int().min(1).max(24).optional(),
      }),
    },
    async ({ client: query, allocationMonths = 6 }, ctx) => {
      try {
        const userId = userIdOf(ctx)
        const from = currentMonth()
        // Every row, as the Clients card loads them: the burn-down walks each
        // contract from its start (#155), and the recent list takes its own slice.
        const [clients, engagements, opportunities, allocations, meetings, timecards] = await Promise.all([
          db().getClients(userId),
          db().getEngagements(userId),
          db().getOpportunities(userId),
          db().getAllocations(userId),
          db().getMeetings(userId),
          db().getTimecards(userId),
        ])
        const today = isoDate(new Date())
        const client = resolveClient(clients, query, true)
        const own = engagements.filter((e) => e.clientId === client.id)
        const ownIds = new Set(own.map((e) => e.id))
        const status = contractStatus(meetings)
        // Only the lights that need attention, on active contracts: a closed one shows no chip either.
        const alarms = (["red", "yellow"] as const)
          .map((h) => [h, own.filter((e) => e.isActive && status(e.id).health === h).length] as const)
          .filter(([, n]) => n > 0)
          .map(([h, n]) => `${n} ${h}`)

        // The burn-down month, then hidden once a contract is worked past its budget, as every screen does (runOutMonth).
        const sources = toRevenueSources({ engagements, opportunities: [], clients, scenario: "committed" })
        const burn = new Map(
          computeBurnDown({ sources, allocations, fromMonth: from, months: 36 }).map((b) => [
            b.sourceId,
            b.exhaustionMonth,
          ])
        )

        return ok({
          summary: `${client.name}${client.isActive ? "" : " (archived)"}: ${plural(own.filter((e) => isRunning(e, today)).length, "active contract", "active contracts")}${
            alarms.length ? ` (${alarms.join(", ")})` : ""
          }, ${plural(
            opportunities.filter((o) => o.clientId === client.id && isOpen(o)).length,
            "open opportunity",
            "open opportunities"
          )}.`,
          client: {
            id: client.id,
            name: client.name,
            vatNumber: client.vatNumber,
            email: client.email,
            contactName: client.contactName,
            contactPhone: client.contactPhone,
            notes: client.notes,
            isActive: client.isActive,
          },
          engagements: own.map((e) => ({
            id: e.id,
            name: e.name,
            isActive: e.isActive,
            ...contractTerms(e, from),
            startMonth: e.startMonth,
            endMonth: e.endMonth,
            // The last day hours can be logged, so the model never works out month ends.
            lastDay: contractEndDate(e),
            vatApplicable: e.vatApplicable,
            exhaustionMonth: runOutMonth(contractUsage({ engagement: e, timecards, cells: [], today }), burn.get(e.id) ?? null),
            notes: shortened(e.notes, "get_engagement fullSummary true"),
            ...(e.amendments?.length ? { amendments: e.amendments.map((a) => amendmentView(a, contractUnit(e))) } : {}),
            ...status(e.id),
          })),
          openOpportunities: opportunities
            .filter((o) => o.clientId === client.id && isOpen(o))
            .map(opportunityCard),
          recentAllocations: allocations
            .filter(
              (a) =>
                ownIds.has(a.engagementId) &&
                a.yearMonth <= from &&
                a.yearMonth >= monthShift(from, -(allocationMonths - 1))
            )
            .map((a) => ({ engagementId: a.engagementId, yearMonth: a.yearMonth, days: a.days })),
        })
      } catch (e) {
        return toolError(e)
      }
    }
  )

  server.registerTool(
    "get_pipeline",
    {
      title: "Sales Pipeline",
      description:
        "The sales pipeline grouped by stage (lead → proposal → negotiation, plus closed deals), with " +
        "per-opportunity monthly and probability-weighted values, start month, VAT and notes. Total mirrors the pipeline page KPI.",
      inputSchema: z.object({}),
    },
    async (_input, ctx) => {
      try {
        const userId = userIdOf(ctx)
        const [opportunities, clients] = await Promise.all([
          db().getOpportunities(userId),
          db().getClients(userId),
        ])
        const nameById = new Map(clients.map((c) => [c.id, c.name]))
        const card = (o: Opportunity) => ({
          clientName: nameById.get(o.clientId) ?? "Unknown client",
          ...opportunityCard(o),
          // Only here: update_opportunity changes them, and rewriting the notes starts from the whole text.
          expectedStartMonth: o.expectedStartMonth ?? null,
          notes: o.notes ?? null,
          vatApplicable: o.vatApplicable,
        })

        return ok({
          summary: `Weighted pipeline: €${weightedPipelineMonthly(opportunities)}/month over ${plural(
            opportunities.filter(isOpen).length,
            "open opportunity",
            "open opportunities"
          )}.`,
          weightedMonthlyTotal: weightedPipelineMonthly(opportunities),
          stages: OPEN_STAGES.map((stage) => ({
            stage,
            label: STAGE_LABELS[stage],
            opportunities: opportunities.filter((o) => o.stage === stage).map(card),
          })),
          closed: opportunities
            .filter((o) => o.stage === "won" || o.stage === "lost")
            .map((o) => ({
              ...card(o),
              lostReason: o.lostReason,
              closedAt: o.closedAt?.toISOString() ?? null,
            })),
        })
      } catch (e) {
        return toolError(e)
      }
    }
  )

  // Planned and invoiced differ for past months too, so where both exist the caller says which (#247):
  // required in the schema, so the assistant sees it before it calls.
  const accounting = isModuleOn("accounting")
  const basisValues = z.enum(["accrued", "invoiced", "paid"], {
    // One wording for a missing and a wrong value; it never offers a value that would then be refused.
    error: accounting
      ? "basis must be one of: 'invoiced' = what was invoiced (the real invoices), 'paid' = money collected, " +
        "'accrued' = planned work from the plan, for months ahead."
      : "basis must be left out or be 'accrued' (planned work): this deployment does not run Accounting.",
  })
  const planned =
    "allocated days (hours ÷ 8 on an hourly contract) × the daily rate in force that month, the same engine as " +
    "Projections; a row says plannedHours and billableHours when every contract in it is hourly, plannedDays " +
    "and billableDays otherwise"

  server.registerTool(
    "get_revenue",
    {
      title: "Revenue by Period",
      description:
        "Revenue for an explicit month window, grouped by month, quarter, or client. " +
        "Convert month and quarter names in any language to YYYY-MM yourself. " +
        (accounting
          ? "basis is required and picks the question. 'invoiced': what was invoiced, «quanto ho fatturato nel Q2?» → " +
            "from 2026-04, to 2026-06: real invoices by their accrual month «competenza» (one covering several months " +
            "is shared over them by the value of the hours logged in each ended month, evenly with none, as the " +
            "pages do; the share of one still running moves until its last month ends). 'paid': what was collected, «quanto ho incassato»: only " +
            "invoices actually collected, keyed on the payment month (cash). 'accrued': planned work, for months " +
            `ahead ('how much will I make in October?'), never what was invoiced: by accrual month, ${planned}. ` +
            "A year or quarter partly ended («quanto farò quest'anno?»): use get_quarters, invoices for the " +
            "ended months, the plan after. One client's figure is groupBy 'client' and that client's row. "
          : "basis: 'accrued' (planned work, the default and the only one where the deployment does not run " +
            `Accounting): by accrual month «competenza», ${planned}. `) +
        "rows carry the net amount «imponibile» as " +
        "revenue with VAT apart. scenario 'committed' = signed contracts only; 'weighted' adds open " +
        "pipeline at probability and only applies to 'accrued'. Note: a closed contract still counts up " +
        "to its end month.",
      inputSchema: z.object({
        from: monthInput,
        to: monthInput.optional(),
        groupBy: z.enum(["month", "quarter", "client"]).optional(),
        scenario: z.enum(["committed", "weighted"]).optional(),
        basis: accounting ? basisValues : basisValues.optional(),
      }),
    },
    async (input, ctx) => {
      try {
        const userId = userIdOf(ctx)
        // Months first: a malformed month is a date error whatever the basis is.
        const from = normalizeMonth(input.from)
        const to = normalizeMonth(input.to ?? input.from)
        if (monthSpan(from, to) > 36) {
          throw new ToolInputError("Window too wide: at most 36 months.")
        }
        const basis = input.basis ?? "accrued"
        const groupBy = input.groupBy ?? "month"
        const window = to !== from ? `${from}–${to}` : from

        if (basis !== "accrued") {
          if (!isModuleOn("accounting")) {
            throw new ToolInputError(`Basis '${basis}' needs the Accounting plugin, which this deployment does not run. Ask for basis 'accrued'.`)
          }
          // Erroring beats ignoring the flag: a weighted invoice is nonsense, and
          // a silently-dropped scenario would answer a question nobody asked.
          if (input.scenario === "weighted") {
            throw new ToolInputError(
              `scenario 'weighted' applies only to basis 'accrued': issued invoices are not weighted ` +
                `by probability. Ask for basis '${basis}' without a scenario, or basis 'accrued'.`
            )
          }
          const [invoices, engagements, clients] = await Promise.all([
            db().getInvoices(userId),
            db().getEngagements(userId),
            db().getClients(userId),
          ])
          const nameById = new Map(clients.map((c) => [c.id, c.name]))
          // 'invoiced' takes each month's share of the invoices that touch the window (competenza);
          // 'paid' keys on the cash month and drops what has not been collected instead of counting it as zero.
          const inWindow = (ym: string) => ym >= from && ym <= to
          const touching = basis === "invoiced" ? invoices.filter((i) => periodMonths(i).some(inWindow)) : []
          // The hours weigh only an invoice over several months: no second list otherwise.
          const timecards = touching.some((i) => periodMonths(i).length > 1) ? await db().getTimecards(userId) : []
          const parts =
            basis === "invoiced"
              ? invoiceShares({ invoices: touching, engagements, timecards, today: isoDate(new Date()) })
              : invoices.flatMap((i) =>
                  i.paidDate ? [{ invoice: i, yearMonth: format(i.paidDate, "yyyy-MM"), amount: i.amount, vat: i.vat }] : []
                )
          const items = parts
            .filter((p) => inWindow(p.yearMonth))
            .map((p) => ({
              invoiceId: p.invoice.id,
              yearMonth: p.yearMonth,
              clientName: nameById.get(invoiceClientId(p.invoice, engagements) ?? "") ?? "Unknown client",
              amount: p.amount,
              vat: p.vat,
            }))
          const outside = touching.filter((i) => !periodMonths(i).every(inWindow))
          const rows = groupInvoices(items, groupBy)
          const total = round2(rows.reduce((s, r) => s + r.revenue, 0))
          const vat = round2(rows.reduce((s, r) => s + r.vat, 0))
          return ok({
            summary:
              `${basis === "paid" ? "Collected" : "Invoiced"} ${window}: €${total} net ` +
              `over ${plural(new Set(items.map((i) => i.invoiceId)).size, "invoice", "invoices")} (VAT €${vat}).` +
              (outside.length
                ? ` ${coveringLabel(outside)} also ${outside.length === 1 ? "covers" : "cover"} months outside ${window}: ` +
                  `only ${outside.length === 1 ? "its share is" : "their shares are"} counted.`
                : ""),
            basis,
            scenario: null,
            from,
            to,
            groupBy,
            rows,
            total,
            vat,
          })
        }

        const scenario = input.scenario ?? "committed"
        // Every contract: toRevenueSources keeps a closed one for the months up to its
        // end, so closing a contract does not rewrite a quarter already billed. Every
        // allocation row: a budget burns from the contract's start, not from `from`.
        const [engagements, opportunities, clients, allocations] = await Promise.all([
          db().getEngagements(userId),
          scenario === "weighted"
            ? db().getOpportunities(userId, { openOnly: true })
            : Promise.resolve([]),
          db().getClients(userId),
          db().getAllocations(userId),
        ])
        const sources = toRevenueSources({ engagements, opportunities, clients, scenario })
        const hourlyIds = new Set([...engagements, ...opportunities].filter((s) => contractUnit(s) === "hour").map((s) => s.id))
        const rows = groupRevenue(revenueCells({ sources, allocations, from, to }), groupBy, (id) => hourlyIds.has(id))
        const total = round2(rows.reduce((s, r) => s + r.revenue, 0))

        return ok({
          summary: `Planned work ${window} (${scenario}): €${total}.`,
          basis,
          scenario,
          from,
          to,
          groupBy,
          rows,
          total,
        })
      } catch (e) {
        return toolError(e)
      }
    }
  )

  server.registerTool(
    "list_invoices",
    {
      title: "List Invoices",
      description:
        "Lists issued invoices — unpaid first, soonest due first, with an overdue flag and the total " +
        "owed (net amount «imponibile» + VAT as charged). Answers «chi non mi ha pagato?» → unpaidOnly, " +
        "or 'which invoices did I send Acme?' → client. yearMonth filters on the accrual month " +
        "«competenza», not the issue date. A negative amount is a credit note «nota di credito», not an error. " +
        "Invoices belong to a client, not a contract. fromMonth, when set, is the first accrual month of an " +
        "invoice covering several, and yearMonth (which the filter reads) is the last; null = one month. " +
        "sdi is where the invoice stands with SDI as last read (null = not created in Fatture in Cloud from here; " +
        "checkedAt gives its age; refresh_sdi_status reads it again, as the Invoices page does when it opens, while it can still change; " +
        "sentAt is null for a send the app only noticed). " +
        "One not sent, in error or rejected by SDI is not issued yet, so say what it needs (send_to_sdi sends one never sent), not only that it is unpaid.",
      inputSchema: z.object({
        client: z.string().min(1).optional(),
        unpaidOnly: z.boolean().optional(),
        yearMonth: monthInput.optional(),
      }),
    },
    async (input, ctx) => {
      try {
        const userId = userIdOf(ctx)
        const [invoices, engagements, clients] = await Promise.all([
          db().getInvoices(userId),
          db().getEngagements(userId),
          db().getClients(userId),
        ])
        const nameById = new Map(clients.map((c) => [c.id, c.name]))

        let pool = invoices
        if (input.client) {
          const client = resolveClient(clients, input.client)
          pool = pool.filter((i) => invoiceClientId(i, engagements) === client.id)
        }
        if (input.unpaidOnly) pool = pool.filter((i) => i.paidDate == null)
        if (input.yearMonth) {
          const yearMonth = normalizeMonth(input.yearMonth)
          pool = pool.filter((i) => i.yearMonth === yearMonth)
        }

        const today = new Date()
        const rows = sortInvoices(pool).map((i) => ({
          id: i.id,
          number: i.number,
          client: nameById.get(invoiceClientId(i, engagements) ?? "") ?? null,
          clientId: invoiceClientId(i, engagements),
          fromMonth: i.fromMonth,
          yearMonth: i.yearMonth,
          amount: i.amount,
          vat: i.vat,
          total: invoiceTotal(i),
          dueDate: i.dueDate ? isoDate(i.dueDate) : null,
          paidDate: i.paidDate ? isoDate(i.paidDate) : null,
          overdue: isInvoiceOverdue(i, today),
          files: filesOf(i.files),
          sdi: i.fic
            ? {
                // The page's words, from its own catalog.
                status: english(sdiLabel(sdiStatus(i.fic)).key, { date: sentDay(i.fic) ?? "" }).trim(),
                sentAt: sentDay(i.fic),
                reason: i.fic.sdi?.reason ?? null,
                code: i.fic.sdi?.code ?? null,
                checkedAt: i.fic.sdi?.checkedAt.toISOString() ?? null,
              }
            : null,
        }))
        const overdue = rows.filter((r) => r.overdue)
        const overdueTotal = round2(overdue.reduce((s, r) => s + r.total, 0))
        const toFix = pool.filter((i) => i.fic && sdiLabel(sdiStatus(i.fic)).tone === "danger").length
        return ok({
          summary:
            `${rows.length} ${input.unpaidOnly ? "unpaid " : ""}${rows.length === 1 ? "invoice" : "invoices"}` +
            (overdue.length ? `, ${overdue.length} overdue (€${overdueTotal})` : "") +
            (toFix ? `, ${toFix} to fix in Fatture in Cloud.` : "."),
          invoices: rows,
        })
      } catch (e) {
        return toolError(e)
      }
    }
  )

  server.registerTool(
    "get_unbilled",
    {
      title: "Left to Invoice",
      description:
        "What is still to invoice from the hours log_time recorded, per client: an invoice bills the client, and " +
        "one invoice a month covers the hours of all its contracts. For each client and accrual month " +
        "«competenza»: hours, days (8 h each), logged = Σ of each contract's days × its daily rate in force that month (net " +
        "«imponibile»; contracts lists those lines), invoiced = net already invoiced for that month (credit notes " +
        "subtract), left = logged − invoiced, unbilled = what the month still holds of the balance once a month " +
        "invoiced ahead (one invoice for several months) has covered the oldest ones. An invoice covering several " +
        "months (fromMonth–yearMonth) is spread over them by the value logged in each ended month, evenly when " +
        "none is, and the current month and later take an even share each (so an advance never covers older " +
        "months); " +
        "months before the client's first hours never count, and invoiceNumbers names it on each of its months. " +
        "toInvoice is the client's " +
        "balance over ended months since its hours were first logged, Σ unbilled when positive — the same " +
        "figure as the Invoices page. partlyLogged marks the client's first logged month when its hours start " +
        "part-way: its negative left is unlogged days, not money ahead. Answers «cosa devo ancora fatturare a " +
        "Dunder?» → client 'Dunder'; 'what do I invoice this month?' → no arguments, which lists only clients " +
        "with something to invoice. engagementId (a contract's id or name) answers for that contract's client. " +
        "Before create_invoice offer a client's suggestions: one invoice per run of fully open months, with the " +
        "next number and the customer's usual due date, as the Invoices page proposes. Confirm the number with " +
        "the owner. Never use left, and never more than toInvoice in total. " +
        "The current month is partial ('current': true), not in toInvoice and never unbilled. A client with " +
        "hoursLogged false was never logged: say so rather than calling it invoiced; notLogged names the active " +
        "contracts with no hours. Hours dated after today (scheduled with log_time) count from their day on. " +
        "provisional: what an invoice still running into this month may yet cover, not to invoice until its period ends. " +
        "Months not yet worked: get_plan. Unpaid invoices: list_invoices unpaidOnly.",
      inputSchema: z.object({
        client: z.string().min(1).optional(),
        engagementId: z.string().min(1).optional(),
      }),
    },
    async (input, ctx) => {
      try {
        const userId = userIdOf(ctx)
        const [engagements, clients, timecards, invoices] = await Promise.all([
          // Every contract, not only active ones: a closed contract's hours can still be unbilled.
          db().getEngagements(userId),
          db().getClients(userId),
          db().getTimecards(userId),
          db().getInvoices(userId),
        ])
        let scope = clients
        if (input.client) scope = [resolveClient(clients, input.client)]
        if (input.engagementId) {
          const contract = resolveEngagement(
            engagements.filter((e) => scope.some((c) => c.id === e.clientId)),
            clients,
            input.engagementId
          )
          scope = clients.filter((c) => c.id === contract.clientId)
        }
        const filtered = Boolean(input.client || input.engagementId)

        const today = isoDate(new Date())
        const cm = today.slice(0, 7)
        const contractById = new Map(engagements.map((e) => [e.id, e]))
        // Same function and inputs as the Invoices page, so chat and UI agree to the cent.
        const billed = scope.map((client) => ({
          client,
          b: clientBilling({ clientId: client.id, engagements, timecards, invoices, today }),
        }))
        // From the lines, not the timecards: hours scheduled after today do not count as logged yet.
        const notLogged = billed.flatMap(({ client, b }) => {
          const logged = new Set(b.months.flatMap((m) => m.contracts.map((l) => l.engagementId)))
          return engagements
            .filter((e) => e.clientId === client.id && e.isActive && !logged.has(e.id))
            .map((e) => `${client.name} · ${engagementLabel(e)}`)
        })
        const listed = billed
          .filter(({ b }) => filtered || (b.toInvoice ?? 0) > 0 || (b.thisMonth ?? 0) > 0 || provisionalOf(b.months).amount > 0)
          .sort((x, y) => (y.b.toInvoice ?? 0) - (x.b.toInvoice ?? 0))
        const vatShares = new Map<string, number[]>()
        // Numbered in turn across clients, so two suggestions never share a number.
        const drafts = invoiceDrafts({ invoices, engagements, billed: billed.map(({ b }) => b), today })
        // Not to invoice yet: what a running invoice can still move back, in Month End's words.
        const provisional = billed.flatMap(({ client, b }) => {
          const { amount, covering } = provisionalOf(b.months)
          if (amount === 0) return []
          return [`${client.name}: ${toCome(amount, covering)}`]
        })
        const result = listed.map(({ client, b }) => ({
          client: client.name,
          clientId: client.id,
          hoursLogged: b.loggedSince !== null,
          loggedSince: b.loggedSince,
          toInvoice: b.toInvoice,
          ...(provisionalOf(b.months).amount > 0 && { provisional: provisionalOf(b.months).amount }),
          thisMonth: b.thisMonth,
          // The page's Ready to Invoice rows, word for word; none when nothing is owed.
          ...((b.toInvoice ?? 0) > 0 ? { suggestions: drafts.get(client.id) ?? [] } : {}),
          // Untracked rows (left null) and settled ended months say nothing to invoice.
          months: b.months.flatMap((m) => {
            if (m.hours === null || m.left === null || (m.left === 0 && m.yearMonth !== cm)) return []
            if (m.unbilled > 0) vatShares.set(client.id, [...(vatShares.get(client.id) ?? []), m.vatShare])
            return [
              {
                yearMonth: m.yearMonth,
                hours: m.hours,
                days: hoursToDays(m.hours),
                logged: m.logged,
                invoiced: m.invoiced,
                left: m.left,
                unbilled: m.unbilled,
                ...(m.provisional > 0 && { provisional: m.provisional, provisionalFrom: m.covering.map((i) => i.number) }),
                partlyLogged: m.partlyLogged,
                invoiceNumbers: m.invoices.map((i) => i.number),
                suggestedVat: suggestedVat(m.unbilled, m.vatShare),
                current: m.yearMonth === cm,
                contracts: m.contracts.map((l) => {
                  const e = contractById.get(l.engagementId)
                  return {
                    contract: e ? engagementLabel(e) : l.engagementId,
                    engagementId: l.engagementId,
                    // The rate in force that month: the line's own, not the signed one.
                    dailyRate: l.dailyRate,
                    hours: l.hours,
                    days: hoursToDays(l.hours),
                    logged: l.logged,
                  }
                }),
              },
            ]
          }),
        }))

        const owed = result.filter((c) => (c.toInvoice ?? 0) > 0)
        const total = round2(owed.reduce((s, c) => s + (c.toInvoice ?? 0), 0))
        const soFar = round2(listed.reduce((s, { b }) => s + (b.thisMonth ?? 0), 0))
        const soFarDays = round2(hoursToDays(listed.reduce((s, { b }) => s + (b.thisMonthHours ?? 0), 0)))
        const shares = owed.flatMap((c) => vatShares.get(c.clientId) ?? [])
        const vatRate = `${Math.round(IVA_RATE * 100)}%`
        const sentences = [
          total > 0
            ? `${eurCents(total)} net to invoice on ${plural(owed.length, "client", "clients")} — ` +
              owed
                .map(
                  (c) =>
                    `${c.client}: ` +
                    (c.suggestions ?? []).map((s) => `${invoicePeriodLabel(s)} ${eurCents(s.amount)}`).join(", ")
                )
                .join("; ") +
              "."
            : "Nothing left to invoice from logged hours.",
          provisional.length > 0 && `Provisional, not to invoice yet: ${provisional.join("; ")}.`,
          soFar > 0 && `This month so far ${eurCents(soFar)} (${soFarDays} d).`,
          total > 0 &&
            (shares.every((v) => v === 1)
              ? `VAT ${vatRate} applies.`
              : shares.every((v) => v === 0)
                ? "No VAT on these hours."
                : `VAT ${vatRate} on the VAT-liable contracts only: use suggestedVat.`),
          notLogged.length > 0 && `No hours logged yet on ${notLogged.join(", ")}.`,
        ]

        return ok({ summary: sentences.filter(Boolean).join(" "), total, clients: result, notLogged })
      } catch (e) {
        return toolError(e)
      }
    }
  )

  server.registerTool(
    "list_deadlines",
    {
      title: "List Deadlines",
      description:
        "Lists the deadlines you typed in yourself — the accountant's fee, an F24 the accountant gave you, a contract " +
        "renewal, a bank formality — soonest first, with an overdue flag. Answers 'what deadlines do I have?'. NOTE: " +
        "this is only the stored list, and the app computes no taxes: an F24 is here only if it was stored. Invoice due " +
        "dates, pipeline follow-ups and budget exhaustion are computed and never stored here: " +
        "invoice due dates are list_invoices, follow-ups get_pipeline, a contract's budget exhaustion get_client. " +
        "Whether a month that has ended is closed, its deadlines included: get_month_end. Done deadlines stay " +
        "hidden unless includeDone.",
      inputSchema: z.object({
        kind: companyDeadlineKindSchema.optional(),
        includeDone: z.boolean().optional(),
      }),
    },
    async (input, ctx) => {
      try {
        const userId = userIdOf(ctx)
        const deadlines = await db().getCompanyDeadlines(userId)

        let pool = deadlines
        if (input.kind) pool = pool.filter((d) => d.kind === input.kind)
        if (!input.includeDone) pool = pool.filter((d) => !d.isDone)

        const today = isoDate(new Date())
        const rows = pool
          .map(deadlineCard)
          // Open before done, then soonest first — the same order the Deadlines page uses.
          .sort((a, b) => Number(a.isDone) - Number(b.isDone) || a.date.localeCompare(b.date))
          .map((r) => ({ ...r, overdue: !r.isDone && r.date < today }))

        const overdue = rows.filter((r) => r.overdue).length
        return ok({
          summary:
            `${rows.length} ${input.includeDone ? "" : "open "}${rows.length === 1 ? "deadline" : "deadlines"}` +
            (overdue ? `, ${overdue} overdue.` : "."),
          deadlines: rows,
        })
      } catch (e) {
        return toolError(e)
      }
    }
  )

  server.registerTool(
    "get_plan",
    {
      title: "Monthly Plan",
      description:
        "The next months' plan exactly as Edit Plan, on the Projections page, shows it: per month, each contract's planned " +
        "and billable days, the budget the plan has not used up by the end of that month (remainingDays, null = no budget; later months' planned days are still in it) and " +
        "revenue (billable days × the daily rate in force that month; a contract signed in hours says plannedHours, billableHours and remainingHours), plus capacity (available days, time off, overbooking flag). " +
        "Also per month the costs, split into collaborators (their fixed fees and planned days × rate) and other " +
        "(the Costs page), with the net (revenue plus rent less costs), and the totals over the window; net of VAT, committed " +
        "contracts only, no taxes. With the Rent plugin each month also has rent: what the leases running in it ask for, its own line, never part of revenue (rent is counted the same whatever the contracts). Capacity counts the owner's own days: the collaborators' days on a contract are not his. " +
        "With the Accounting plugin and a company account open today, also the bank ahead, as that page's Balance with Committed selected: bank (today's balance, its floor, firstUnderFloor and firstUnderZero: first time under: \"today\", a month or null; may recover later, so read each balance) " +
        "and each later month's end balance (null this month). Pay, loan repayments, VAT and taxes are not subtracted, so a balance overstates what is free. " +
        "Use for 'how do the next months look?', 'how much will be in the bank in March?' or before committing new work.",
      inputSchema: z.object({ months: z.number().int().min(1).max(24).optional() }),
    },
    async ({ months = 12 }, ctx) => {
      try {
        const userId = userIdOf(ctx)
        const from = currentMonth()
        const to = monthShift(from, months - 1)
        // Every contract and every allocation row, as get_revenue: the engine and
        // capacityForMonths pick the months they need.
        const [engagements, clients, allocations, capacityDocs, expenses, collaborators, assignments] = await Promise.all([
          db().getEngagements(userId),
          db().getClients(userId),
          db().getAllocations(userId),
          db().getCapacityDocs(userId, { from, to }),
          db().getCompanyExpenses(userId),
          db().getCollaborators(userId),
          db().getAssignments(userId),
        ])
        const sources = toRevenueSources({ engagements, opportunities: [], clients, scenario: "committed" })
        const cells = revenueCells({ sources, allocations, from, to })
        const capacity = capacityForMonths({ engagements, allocations, capacityDocs, from, months, collaborators, assignments })
        // The Projection the Projections page reads: its collaborators / other costs / costs, one engine.
        const rent = await planRent(userId, Array.from({ length: months }, (_, i) => monthShift(from, i)))
        const projection = planProjection({ engagements, clients, allocations, expenses, collaborators, assignments, rent: rent?.expected }, from, months)
        // The bank ahead is the Projections page's own rule (#208): null without Accounting or an account open today.
        const accounting = isModuleOn("accounting")
        let runway: ReturnType<typeof buildRunway> | null = null
        if (accounting) {
          const [accounts, invoices, loans, movements, { cashFloor }] = await Promise.all([
            db().getCompanyAccounts(userId),
            db().getInvoices(userId),
            db().getCompanyLoans(userId),
            db().getCompanyMovements(userId),
            db().getCompanySettings(userId),
          ])
          const cash = cashToday({ accounts, invoices, expenses, loans, movements, clients, engagements }, isoDate(new Date()))
          if (cash.accountCount > 0) runway = buildRunway({ start: cash.start, floor: cashFloor, timeline: projection, rentReceived: rent?.received })
        }
        const balanceOf = new Map(runway?.rows.map((r) => [r.yearMonth, r.balance]))
        const bank = runway && {
          today: runway.start,
          floor: runway.floor,
          firstUnderFloor: runway.floorState === "now" ? "today" : runway.belowFloor,
          firstUnderZero: runway.start < 0 ? "today" : runway.runsOut,
        }
        const costsOf = new Map(projection.map((p) => [p.yearMonth, p]))

        const unitOf = new Map(engagements.map((e) => [e.id, contractUnit(e)]))
        const monthsOut = capacity.map((cap) => {
          const monthCells = cells.filter((c) => c.yearMonth === cap.yearMonth && c.plannedDays > 0)
          return {
            yearMonth: cap.yearMonth,
            lines: monthCells.map((c) => ({
              engagementId: c.sourceId,
              clientName: c.clientName,
              ...(unitOf.get(c.sourceId) === "hour"
                ? {
                    unit: "hour",
                    plannedHours: inContractUnit(c.plannedDays, "hour"),
                    billableHours: inContractUnit(c.billableDays, "hour"),
                    remainingHours: Number.isFinite(c.remainingDays) ? inContractUnit(c.remainingDays, "hour") : null,
                  }
                : {
                    plannedDays: c.plannedDays,
                    billableDays: c.billableDays,
                    remainingDays: Number.isFinite(c.remainingDays) ? c.remainingDays : null,
                  }),
              revenue: round2(c.billableDays * c.weight * c.dailyRate),
              capped: c.capped,
            })),
            revenue: round2(
              monthCells.reduce((s, c) => s + round2(c.billableDays * c.weight * c.dailyRate), 0)
            ),
            costs: {
              collaborators: costsOf.get(cap.yearMonth)?.collaborators ?? 0,
              other: costsOf.get(cap.yearMonth)?.otherCosts ?? 0,
              total: costsOf.get(cap.yearMonth)?.costs ?? 0,
            },
            // Rent is its own line, there only with the Rent plugin: revenue stays the contracts' billing.
            ...(rent ? { rent: costsOf.get(cap.yearMonth)?.rent ?? 0 } : {}),
            net: round2((costsOf.get(cap.yearMonth)?.revenue ?? 0) + (costsOf.get(cap.yearMonth)?.rent ?? 0) - (costsOf.get(cap.yearMonth)?.costs ?? 0)),
            ...(bank ? { balance: balanceOf.get(cap.yearMonth) ?? null } : {}),
            capacity: cap,
          }
        })
        const under = (first: string | null, what: string) => first && (first === "today" ? `already ${what}` : `first ${what} at the end of ${formatYearMonth(first)}`)
        const end = runway?.rows.at(-1)
        const bankLine = bank
          ? [
              `${eurCents(bank.today)} in the bank today` + (end ? `, ${eurCents(end.balance)} at the end of ${formatYearMonth(end.yearMonth)}` : ""),
              under(bank.firstUnderZero, "under zero"),
              under(bank.firstUnderFloor, `under the ${eurCents(bank.floor ?? 0)} floor`),
            ].filter(Boolean).join("; ") + "."
          : accounting
            ? "No company account open yet: add one in the Cash Book."
            : "The bank balance needs the Accounting plugin."
        const { revenue, rent: rentTotal, collaborators: collaboratorsCost, otherCosts, costs, net } = planTotals(projection)
        const overbooked = capacity.filter((c) => c.overbooked).map((c) => c.yearMonth)
        return ok({
          summary:
            (overbooked.length > 0
              ? `Plan for ${plural(months, "month", "months")}; WARNING: overbooked in ${overbooked.join(", ")}.`
              : `Plan for ${plural(months, "month", "months")}, nothing overbooked.`) + ` ${bankLine}`,
          from,
          ...(bank ? { bank } : {}),
          months: monthsOut,
          totals: { revenue, ...(rent ? { rent: rentTotal } : {}), collaborators: collaboratorsCost, other: otherCosts, costs, net },
        })
      } catch (e) {
        return toolError(e)
      }
    }
  )

  server.registerTool(
    "get_quarters",
    {
      title: "Quarters",
      description:
        "Revenue, costs and net per calendar quarter and month. A month that " +
        "has ended counts what happened (source invoiced): revenue invoiced for it, collaborators' invoices counted by the " +
        "month of work they pay (For Month, so an invoice dated the next month still counts in its own), other costs by " +
        "date, and the collaborators' plan beside their invoices (fixed fee in force plus the days logged × rate) with the " +
        "gaps naming who has plan that no invoice covers. The current month and later come from the plan (source plan, " +
        "committed contracts only). With the Rent plugin each month also has rent, its own line beside revenue: the rent received for an " +
        "ended month (by the month it covers), the rent the leases ask for in the current and later ones. " +
        "Costs split into collaborators and other; net = revenue plus rent less costs; margin = net over " +
        "revenue plus rent in whole percent (null with neither). status: closed (all three months ended), in-progress or planned. " +
        "The summary splits the year into what was invoiced and what is planned: never read the two out as one. " +
        "Net of VAT, cash flow only, no taxes. Defaults to this year. «come va il trimestre?» «come chiude l'anno?»",
      inputSchema: z.object({ year: z.number().int().min(2000).max(2100).optional() }),
    },
    async ({ year }, ctx) => {
      try {
        const userId = userIdOf(ctx)
        const today = isoDate(new Date())
        const thisMonth = today.slice(0, 7)
        const y = year ?? Number(thisMonth.slice(0, 4))
        const [engagements, clients, allocations, expenses, collaborators, assignments, invoices, timecards] = await Promise.all([
          db().getEngagements(userId),
          db().getClients(userId),
          db().getAllocations(userId),
          db().getCompanyExpenses(userId),
          db().getCollaborators(userId),
          db().getAssignments(userId),
          db().getInvoices(userId),
          db().getTimecards(userId),
        ])
        // The plan from this month to the year's end (nothing is read from it for a year that has ended).
        const planned = `${y}-12` < thisMonth ? 1 : Math.min(60, monthSpan(thisMonth, `${y}-12`))
        // The months the plan runs plus the year's own: expected rent for the first, rent received for the ended ones.
        const rent = await planRent(userId, [...new Set([...Array.from({ length: planned }, (_, i) => monthShift(thisMonth, i)), ...Array.from({ length: 12 }, (_, i) => monthShift(`${y}-01`, i))])])
        const plan = planProjection({ engagements, clients, allocations, expenses, collaborators, assignments, rent: rent?.expected }, thisMonth, planned)
        const { rows, year: total, soFar } = quarterRows({ year: y, today, invoices, engagements, timecards, expenses, plan, collaborators, assignments, rentReceived: rent?.received })
        const shape = (t: { revenue: number; rent: number; collaborators: number; otherCosts: number; costs: number; net: number }) => ({
          revenue: t.revenue,
          ...(rent ? { rent: t.rent } : {}),
          costs: { collaborators: t.collaborators, other: t.otherCosts, total: t.costs },
          net: t.net,
          margin: quarterMargin(t),
        })
        const quarters = rows.map((r) => ({
          quarter: r.quarter,
          status: r.status,
          ...shape(r),
          // A closed quarter: what the collaborators' plan says, to set beside what they invoiced.
          collaboratorsPlan: r.plan,
          notInvoiced: r.notInvoiced,
          months: r.months.map((m) => ({
            yearMonth: m.yearMonth,
            source: m.source,
            revenue: m.revenue,
            ...(rent ? { rent: m.rent } : {}),
            collaborators: m.collaborators,
            otherCosts: m.otherCosts,
            costs: m.costs,
            net: round2(m.revenue + m.rent - m.costs),
            collaboratorsPlan: m.plan,
            missing: m.missing,
          })),
        }))
        const gaps = rows.flatMap((r) => r.months.flatMap((m) => m.missing.map((x) => `${x.name} in ${m.yearMonth}`)))
        return ok({
          summary:
            `${y}: ${quartersSentence(rows, total, soFar, !!rent)}` +
            (gaps.length ? `. Collaborators not invoiced: ${gaps.join(", ")}.` : "."),
          year: y,
          quarters,
          totals: shape(total),
          soFar: { revenue: soFar.revenue, ...(rent ? { rent: soFar.rent } : {}), costs: soFar.costs, net: soFar.net },
        })
      } catch (e) {
        return toolError(e)
      }
    }
  )

  server.registerTool(
    "get_capacity",
    {
      title: "Capacity and Time Off",
      description:
        "Available vs allocated days per month: shows time off (vacation, training), remaining free days " +
        "and overbooked months. Allocated days are the plan's: the days recorded for the month, " +
        "otherwise the contract default while its budget and end month last, less the days the active collaborators " +
        "take on those contracts (only the owner's own days load the owner). Use for 'how free am I " +
        "in September?' or before blocking vacation.",
      inputSchema: z.object({
        from: monthInput.optional(),
        months: z.number().int().min(1).max(24).optional(),
      }),
    },
    async (input, ctx) => {
      try {
        const userId = userIdOf(ctx)
        const from = input.from ? normalizeMonth(input.from) : currentMonth()
        const months = input.months ?? 6
        const to = monthShift(from, months - 1)
        // Every contract and every row, as get_plan: the budget burns from each contract's
        // start, so capacity needs the rows before `from`.
        const [engagements, allocations, capacityDocs, collaborators, assignments] = await Promise.all([
          db().getEngagements(userId),
          db().getAllocations(userId),
          db().getCapacityDocs(userId, { from, to }),
          db().getCollaborators(userId),
          db().getAssignments(userId),
        ])
        const capacity = capacityForMonths({ engagements, allocations, capacityDocs, from, months, collaborators, assignments })
        const free = capacity.reduce((s, c) => s + Math.max(0, c.remaining), 0)
        return ok({
          summary: `${plural(free, "free day", "free days")} over ${plural(months, "month", "months")} from ${from}.`,
          months: capacity,
        })
      } catch (e) {
        return toolError(e)
      }
    }
  )

  server.registerTool(
    "list_tasks",
    {
      title: "List Tasks",
      description:
        "Lists to-dos with their board column (status todo / doing / done), client and contract, open first " +
        "and soonest due first, with an overdue flag: 'what do I have to do?', 'what is there to do for " +
        "Acme?', 'what is in progress on Cloud migration?', «cosa è in ritardo?» → overdueOnly. A task " +
        "belongs to a client and optionally to one of its contracts: a client-level task has engagementId " +
        "and engagementLabel null. client filters to one client, its client-level tasks included; " +
        "engagementId to one contract by id or name (within the client when both are given), which leaves " +
        "client-level tasks out; status keeps one column and overrides includeDone; overdueOnly keeps the " +
        "late ones. Rows carry their labels; label keeps the tasks carrying that label, ignoring case " +
        "('what is labelled invoice?', 'the tasks labelled urgent'). Done tasks stay hidden unless " +
        "includeDone. The engagements array describes every contract the rows point at.",
      inputSchema: z.object({
        client: z.string().min(1).optional(),
        engagementId: z.string().min(1).optional(),
        status: z.enum(["todo", "doing", "done"]).optional(),
        overdueOnly: z.boolean().optional(),
        includeDone: z.boolean().optional(),
        label: z.string().min(1).max(100).optional(),
      }),
    },
    async (input, ctx) => {
      try {
        const userId = userIdOf(ctx)
        const [tasks, engagements, clients] = await Promise.all([
          db().getTasks(userId),
          db().getEngagements(userId),
          db().getClients(userId),
        ])
        const clientNameById = new Map(clients.map((c) => [c.id, c.name]))
        const engagementById = new Map(engagements.map((e) => [e.id, e]))
        const clientName = (clientId: string | null) => clientNameById.get(clientId ?? "") ?? null

        let pool = tasks
        const client = input.client ? resolveClient(clients, input.client) : null
        if (input.engagementId) {
          const scope = client ? engagements.filter((e) => e.clientId === client.id) : engagements
          const engagement = resolveEngagement(scope, clients, input.engagementId)
          pool = pool.filter((t) => t.engagementId === engagement.id)
        } else if (client) {
          pool = pool.filter((t) => taskClientId(t, engagements) === client.id)
        }
        const today = new Date()
        if (input.status) pool = pool.filter((t) => statusOf(t) === input.status)
        else if (!input.includeDone) pool = pool.filter((t) => !t.isDone)
        if (input.overdueOnly) pool = pool.filter((t) => isTaskOverdue(t, today))
        if (input.label !== undefined) {
          // Normalized as a stored label is, so " Fattura  cliente" finds "fattura cliente".
          const wanted = normalizeLabels([input.label])[0]?.toLowerCase()
          pool = pool.filter((t) => t.labels.some((l) => l.toLowerCase() === wanted))
        }

        const rows = sortTasks(pool).map((t) => {
          const e = t.engagementId ? engagementById.get(t.engagementId) : undefined
          const clientId = taskClientId(t, engagements)
          return {
            id: t.id,
            title: t.title,
            status: statusOf(t),
            clientId,
            client: clientName(clientId),
            engagementId: t.engagementId,
            engagementLabel: e ? engagementLabel(e) : null,
            dueDate: t.dueDate ? isoDate(t.dueDate) : null,
            overdue: isTaskOverdue(t, today),
            isDone: t.isDone,
            labels: t.labels,
            notes: t.notes,
          }
        })
        const shown = [...new Set(rows.map((r) => r.engagementId))]
          .map((id) => (id ? engagementById.get(id) : undefined))
          .filter((e) => e !== undefined)
          .map((e) => ({
            id: e.id,
            name: e.name,
            label: engagementLabel(e),
            client: clientName(e.clientId),
            dailyRate: e.dailyRate,
            startMonth: e.startMonth,
          }))

        const tally = { todo: 0, doing: 0, done: 0 }
        for (const r of rows) tally[r.status]++
        const overdue = rows.filter((r) => r.overdue).length
        const parts = [
          tally.todo && `${tally.todo} to do`,
          tally.doing && `${tally.doing} in progress`,
          tally.done && `${tally.done} done`,
          overdue && `${overdue} overdue`,
        ].filter(Boolean)
        return ok({
          summary: rows.length ? `${plural(rows.length, "task", "tasks")}: ${parts.join(", ")}.` : "No tasks.",
          tasks: rows,
          engagements: shown,
        })
      } catch (e) {
        return toolError(e)
      }
    }
  )

  server.registerTool(
    "list_time",
    {
      title: "Hours Worked",
      description:
        "Hours worked, from the timecards log_time writes, with days at 8 hours each: " +
        "«quante ore ho fatto questa settimana?» → no arguments (the current week, Monday to Sunday); 'how " +
        "many hours on Dunder in September?' → from 2026-09. from/to take YYYY-MM-DD or YYYY-MM, at most " +
        "12 months. groupBy day (default, with each day's notes), week (ISO, '2026-W39') or month; rows are " +
        "always split by contract, and byContract totals each one. client filters to one client; " +
        "engagementId to one contract by id or name (within the client when both are given). Month rows add " +
        "storedPlannedDays, the days the plan stores for that month (null = the contract default applies). " +
        "useDays is what Use in Edit Plan would write for that contract-month (null = nothing to use): offer " +
        "log_allocation mode 'set' with it. Hours dated after " +
        "today (Europe/Rome) are scheduled, not worked: they come apart in scheduled (hours, days, rows), " +
        "never in total, byContract or rows. Each row says who worked it (who: \"you\" for the owner, else the " +
        "collaborator's name); total and byContract count everyone, byPerson says how much is whose: answer «le " +
        "mie ore» from you. storedPlannedDays and useDays are the contract-month's for everyone, repeated on " +
        "each person's row: count them once. Actuals; scheduled days apart; the forecast is get_plan.",
      inputSchema: z.object({
        from: monthInput.optional(),
        to: monthInput.optional(),
        client: z.string().min(1).optional(),
        engagementId: z.string().min(1).optional(),
        groupBy: z.enum(["day", "week", "month"]).optional(),
      }),
    },
    async (input, ctx) => {
      try {
        const userId = userIdOf(ctx)
        if (input.to && !input.from) {
          throw new ToolInputError("to needs from as well.")
        }
        const now = new Date()
        const window = input.from
          ? resolveDateWindow({ from: input.from, to: input.to })
          : { from: startOfISOWeek(now), to: endOfISOWeek(now) }
        const from = isoDate(window.from)
        const to = isoDate(window.to)
        // A year of days split by contract is already a few hundred rows: past that the
        // reply stops being readable, so a longer question is asked in pieces.
        if (monthSpan(from.slice(0, 7), to.slice(0, 7)) > 12) {
          throw new ToolInputError("Window too wide: at most 12 months per call. Split the period.")
        }
        const groupBy = input.groupBy ?? "day"
        const [timecards, engagements, clients, allocations, collaborators] = await Promise.all([
          db().getTimecards(userId),
          // Every contract, not only active ones: a closed contract's hours were still worked.
          db().getEngagements(userId),
          db().getClients(userId),
          // Every row, not the window's: the plan's walk starts each budget at its anchor.
          groupBy === "month" ? db().getAllocations(userId) : Promise.resolve([]),
          db().getCollaborators(userId),
        ])
        const whoOf = (id: string | null) => (id === null ? "you" : (collaborators.find((c) => c.id === id)?.name ?? id))
        /** The cards split by person, the owner first. */
        const byWorker = (cards: typeof timecards) => {
          const groups = new Map<string | null, typeof timecards>()
          for (const t of cards) groups.set(t.collaboratorId ?? null, [...(groups.get(t.collaboratorId ?? null) ?? []), t])
          return [...groups].sort(([a], [b]) => (a === null ? -1 : b === null ? 1 : whoOf(a).localeCompare(whoOf(b))))
        }

        let pool = timecards.filter((t) => t.date >= from && t.date <= to)
        if (input.client || input.engagementId) {
          let scope = engagements
          if (input.client) {
            const client = resolveClient(clients, input.client)
            scope = scope.filter((e) => e.clientId === client.id)
          }
          if (input.engagementId) scope = [resolveEngagement(scope, clients, input.engagementId)]
          const ids = new Set(scope.map((e) => e.id))
          pool = pool.filter((t) => ids.has(t.engagementId))
        }

        const engagementById = new Map(engagements.map((e) => [e.id, e]))
        const clientNameById = new Map(clients.map((c) => [c.id, c.name]))
        const describe = (engagementId: string) => {
          const e = engagementById.get(engagementId)
          return {
            engagementId,
            contract: e ? engagementLabel(e) : null,
            client: (e && clientNameById.get(e.clientId)) ?? null,
          }
        }
        const planned = new Map(allocations.map((a) => [`${a.engagementId}:${a.yearMonth}`, a.days]))
        const notes = new Map(pool.map((t) => [`${t.engagementId}:${t.date}:${t.collaboratorId ?? ""}`, t.notes]))
        const today = isoDate(now)
        // Use in Edit Plan, by the same rule. It acts on whole months, so it reads every
        // timecard, not only the window's or the filter's.
        const cells = groupBy === "month" ? planCells(engagements, allocations, today.slice(0, 7)) : null
        const hoursOf = cells && monthHours(timecards, today)
        // Edit Plan passes the month's time off to Use, so list_time does too.
        const daysOffOf = new Map<string, number>()
        if (hoursOf) {
          const months = [...hoursOf.covered.keys()].sort()
          if (months.length > 0) {
            const docs = await db().getCapacityDocs(userId, { from: months[0], to: months[months.length - 1] })
            for (const d of docs) daysOffOf.set(d.yearMonth, d.daysOff)
          }
        }
        const useDays = (engagementId: string, yearMonth: string) => {
          const key = `${engagementId}:${yearMonth}`
          const month = hoursOf?.byCell.get(key)
          if (!cells || !hoursOf || !month) return null
          const e = engagementById.get(engagementId)
          const action = hoursAction({
            yearMonth,
            today,
            end: e ? contractEndDate(e) : null,
            planned: cells.get(key)?.plannedDays ?? null,
            days: month.days,
            covered: hoursOf.covered.get(yearMonth) ?? 0,
            daysOff: daysOffOf.get(yearMonth) ?? 0,
          })
          return action === "use" ? month.days : null
        }
        const toRows = (cards: typeof pool) =>
          byWorker(cards)
            .flatMap(([who, theirs]) => groupTimecards(theirs, groupBy).map((r) => ({ ...r, who })))
            // Stable: within a period and contract the owner stays first.
            .sort((a, b) => a.key.localeCompare(b.key) || a.engagementId.localeCompare(b.engagementId))
            .map((r) => ({
              period: r.key,
              ...describe(r.engagementId),
              who: whoOf(r.who),
              hours: r.hours,
              days: r.days,
              ...(groupBy === "day" && { notes: notes.get(`${r.engagementId}:${r.key}:${r.who ?? ""}`) ?? null }),
              ...(groupBy === "month" && {
                storedPlannedDays: planned.get(`${r.engagementId}:${r.key}`) ?? null,
                useDays: useDays(r.engagementId, r.key),
              }),
            }))
        // Hours after today are scheduled with log_time, not worked: every existing field stays actuals.
        const ahead = pool.filter((t) => t.date > today)
        const rows = toRows(pool.filter((t) => t.date <= today))
        const aheadRows = toRows(ahead)
        const aheadHours = round2(ahead.reduce((s, t) => s + t.hours, 0))

        const perContract = new Map<string, number>()
        for (const r of rows) perContract.set(r.engagementId, (perContract.get(r.engagementId) ?? 0) + r.hours)
        const byContract = Array.from(perContract, ([engagementId, hours]) => ({
          ...describe(engagementId),
          hours: round2(hours),
          days: hoursToDays(round2(hours)),
        })).sort((a, b) => b.hours - a.hours)
        const hours = round2(rows.reduce((s, r) => s + r.hours, 0))

        const byPerson = byWorker(pool.filter((t) => t.date <= today)).map(([who, theirs]) => {
          const worked = round2(theirs.reduce((s, t) => s + t.hours, 0))
          return { who: whoOf(who), hours: worked, days: round2(hoursToDays(worked)) }
        })
        // Said only when somebody else's hours are in the total.
        const split = byPerson.some((p) => p.who !== "you")
          ? ` ${byPerson.map((p) => `${plural(p.hours, "hour", "hours")} ${p.who === "you" ? "yours" : `${p.who}'s`}`).join(", ")}.`
          : ""
        const scheduled = plural(aheadHours, "hour", "hours")
        return ok({
          summary: rows.length
            ? `${plural(hours, "hour", "hours")} = ${plural(round2(hoursToDays(hours)), "day", "days")} from ${from} to ${to}, on ` +
              `${plural(byContract.length, "contract", "contracts")}.` +
              split +
              (ahead.length ? ` Plus ${scheduled} scheduled after today.` : "")
            : ahead.length
              ? `No hours worked from ${from} to ${to}; ${scheduled} scheduled.`
              : `No hours logged from ${from} to ${to}.`,
          from,
          to,
          groupBy,
          total: { hours, days: hoursToDays(hours) },
          byContract,
          byPerson,
          rows,
          ...(ahead.length > 0 && { scheduled: { hours: aheadHours, days: hoursToDays(aheadHours), rows: aheadRows } }),
        })
      } catch (e) {
        return toolError(e)
      }
    }
  )

  server.registerTool(
    "get_hours_left",
    {
      title: "Hours Left",
      description:
        "The room for hours on one contract on one day, before log_time: «quante ore posso ancora mettere oggi su " +
        "Dunder?» → client 'Dunder'. Takes log_time's own inputs (client, engagementId as id or name, date, default " +
        "today in Europe/Rome), so one set of arguments goes to both. It answers for the owner's hours only: " +
        "log_time's collaborator does not apply here. Replies with the day on the client (logged, left, " +
        "of 8: other clients' hours that day count only on them), the contract's free days and hours, the hours already " +
        "scheduled counted as taken (null with no contracted days), the month's planned days with this contract's hours and what is left (null with no plan; past " +
        "it is only a warning), the most that can be added and which limit binds (day, contract or date), and the reason " +
        "when the date takes no hours. Computed by the functions log_time enforces: hours at most `most` pass, one " +
        "more is refused. hours is the day's TOTAL on the contract, so to add to stored hours, log_time takes " +
        "day.onThisContract + the addition with replace: true. Hourly contracts read in hours (planned and left in hours, no day fields).",
      inputSchema: z.object({
        client: z.string().min(1).optional(),
        engagementId: z.string().optional(),
        date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD").optional(),
      }),
    },
    async (input, ctx) => {
      try {
        const userId = userIdOf(ctx)
        const today = isoDate(new Date())
        const date = input.date ?? today
        if (!setTimecardSchema.shape.date.safeParse(date).success) {
          throw new ToolInputError(`Invalid date: "${date}" does not exist.`)
        }
        const yearMonth = date.slice(0, 7)
        const [clients, engagements, timecards, allocations] = await Promise.all([
          db().getClients(userId),
          db().getEngagements(userId),
          db().getTimecards(userId),
          db().getAllocations(userId, { from: yearMonth, to: yearMonth }),
        ])
        const engagement = targetEngagement(engagements, clients, input)
        const clientName = (id: string) => clients.find((c) => c.id === id)?.name ?? id
        const room = hoursRoom({
          timecards,
          engagements,
          engagement,
          date,
          today,
          plannedDays: monthPlanDays(engagement, allocations, yearMonth, today.slice(0, 7)),
        })
        const otherClients = room.otherClients.map((o) => ({ client: clientName(o.clientId), hours: o.hours }))

        const hourly = room.unit === "hour"
        const left = (days: number | null, hours: number | null) =>
          hours === null ? null : hourly ? `${hours} h left` : `${plural(round2(days ?? 0), "day", "days")} left (${hours} h)`
        // "Left" is the days not worked yet, on every page; the hours already scheduled are not free either.
        const free = (days: number | null, hours: number) =>
          hourly ? `${hours} h free` : `${plural(round2(days ?? 0), "day", "days")} free (${hours} h)`
        const when = date === today ? "Today" : date
        const client = clientName(engagement.clientId)
        const monthName = format(new Date(`${date}T00:00:00`), "MMMM")
        const { day, contractLeft, month } = room
        const monthLine =
          month.leftHours === null
            ? `${monthName} plan: none for this contract.`
            : month.leftHours < 0
              ? `${monthName} plan: ${round2(-month.leftHours)} h past it (a warning, not a refusal).`
              : `${monthName} plan: ${left(month.leftDays, month.leftHours)}.`
        const summary = [
          `${when} on ${client}: ${day.logged === 0 ? "nothing yet" : `${day.logged} h logged`}, ${day.left} h left of ${day.of}.`,
          ...(otherClients.length > 0
            ? [`Your ${otherClients.map((o) => `${o.hours} h on ${o.client}`).join(", ")} ${date === today ? "today" : "that day"} count only there.`]
            : []),
          contractLeft.hoursLeft === null
            ? "Contract: no contracted days."
            : `Contract: ${free(contractLeft.daysLeft, contractLeft.hoursLeft)}, counting the hours already scheduled.`,
          monthLine,
          room.refusal
            ? `${refusalMessage[room.refusal]} No hours can be added.`
            : `At most ${room.most} h can be added (${room.binds === "day" ? `the ${day.of}-hour day` : "the contract's days"}).`,
        ].join(" ")
        return ok({
          summary,
          client,
          engagementId: engagement.id,
          contract: engagementLabel(engagement),
          date,
          ...room,
          otherClients, // by name, over room's by id
        })
      } catch (e) {
        return toolError(e)
      }
    }
  )

  server.registerTool(
    "list_meetings",
    {
      title: "Meetings and Status",
      description:
        "The story of the calls (meetings), newest first, plus the status of each contract in " +
        "scope: health green, yellow or red («verde/giallo/rosso» → green/yellow/red) from its latest " +
        "meeting that states one, null = no status. A «progetto» is a contract. 'how are the projects " +
        "going?' → no filters; read contracts, worst first (red, yellow, no status, green). " +
        "«cosa è in rosso?» → health 'red', which keeps the contracts at that light now and the meetings " +
        "that stated it. 'how did the last call with Acme go?' → client 'Acme', limit 1. 'the history of " +
        "the Dunder project' → engagementId 'Dunder' (id or name, closed contracts too): its calls. What was " +
        "built, and its History section, is the solution catalog: get_solution / update_solution. 'what did we " +
        "discuss with Acme in September?' → client + from/to (YYYY-MM-DD, inclusive). client includes its " +
        "client-level meetings (engagementId null); without engagementId the contracts are the active ones " +
        "in scope. limit defaults to 10; total counts every match. Texts come whole until the reply is long, " +
        "then shortened with their length: meeting (a meeting's id) returns that one whole. healthAsOf is when " +
        "the status was last stated: if it is old, say so rather than presenting it as current.",
      inputSchema: z.object({
        client: z.string().min(1).optional(),
        engagementId: z.string().min(1).optional(),
        from: dayInput.optional(),
        to: dayInput.optional(),
        health: z.enum(["green", "yellow", "red"]).optional(),
        limit: z.number().int().min(1).max(50).optional(),
        meeting: z.string().min(1).optional(),
      }),
    },
    async (input, ctx) => {
      try {
        const userId = userIdOf(ctx)
        const [meetings, engagements, clients] = await Promise.all([
          db().getMeetings(userId),
          // Every contract: a closed one's history is still asked about by name.
          db().getEngagements(userId),
          db().getClients(userId),
        ])
        if (input.meeting) {
          const found = meetings.find((m) => m.id === input.meeting)
          if (!found) throw new ToolInputError(`No meeting has the id "${input.meeting}". list_meetings gives them.`)
          return ok({ summary: `The meeting of ${found.date}.`, meeting: meetingCard(found, clients, engagements) })
        }
        const client = input.client ? resolveClient(clients, input.client) : null
        const scope = client ? engagements.filter((e) => e.clientId === client.id) : engagements
        const contract = input.engagementId ? resolveEngagement(scope, clients, input.engagementId) : null

        const matches = sortMeetings(
          meetings.filter(
            (m) =>
              (contract ? m.engagementId === contract.id : !client || m.clientId === client.id) &&
              (!input.from || m.date >= input.from) &&
              (!input.to || m.date <= input.to) &&
              (!input.health || m.health === input.health)
          )
        )
        const limit = input.limit ?? 10
        // The newest texts come whole; past what a reply holds, the rest come shortened.
        let read = 0

        // The current status reads every verbale, never just the window: it is today's light.
        const status = contractStatus(meetings)
        const clientName = new Map(clients.map((c) => [c.id, c.name]))
        const contracts = (contract ? [contract] : scope.filter((e) => e.isActive))
          .map((e) => ({
            engagementId: e.id,
            engagementLabel: engagementLabel(e),
            clientId: e.clientId,
            client: clientName.get(e.clientId) ?? null,
            isActive: e.isActive,
            ...status(e.id),
          }))
          .filter((r) => !input.health || r.health === input.health)
          // Oldest assessment first within a light: the stalest one is the one to ask about.
          .sort((a, b) => healthRank(a.health) - healthRank(b.health) || (a.healthAsOf ?? "").localeCompare(b.healthAsOf ?? ""))

        const shown =
          matches.length <= limit ? "" : limit === 1 ? ", showing the latest" : `, showing the latest ${limit}`
        const name = contract ? engagementLabel(contract) : client?.name
        let summary: string
        if (name) {
          const head = matches.length
            ? `${name}: ${plural(matches.length, "meeting", "meetings")} from ${matches.at(-1)!.date} to ${matches[0].date}${shown}.`
            : `No meetings for ${name}.`
          // One contract in scope is the name already said: "Status: …", not the name twice.
          const lines = contracts.map(
            (r) =>
              `${contract ? "Status" : r.engagementLabel}: ` +
              `${r.health ? `${r.health} since ${r.healthAsOf}` : "no status"}.`
          )
          summary = [head, ...lines].join(" ")
        } else {
          // Counted as the pages count: not the ones past their last day, listed below until closed.
          const today = isoDate(new Date())
          const running = new Set(scope.filter((e) => isRunning(e, today)).map((e) => e.id))
          const counted = contracts.filter((r) => running.has(r.engagementId))
          const counts = (["red", "yellow", "green", null] as const)
            .map((h) => [h, counted.filter((r) => r.health === h).length] as const)
            .filter(([, n]) => n > 0)
            .map(([h, n]) => (h ? `${n} ${h}` : `${n} with no status`))
          summary =
            `${plural(counted.length, "active contract", "active contracts")}${counts.length ? `: ${counts.join(", ")}` : ""}. ` +
            (matches.length ? `${plural(matches.length, "meeting", "meetings")}${shown}.` : "No meetings.")
        }

        return ok({
          summary,
          total: matches.length,
          meetings: matches.slice(0, limit).map((m) => {
            const card = meetingCard(m, clients, engagements)
            read += card.text.length
            return read > WORK_REPLY_CHARS ? { ...card, text: shortened(card.text, `list_meetings with meeting "${m.id}" returns it whole`)! } : card
          }),
          contracts,
        })
      } catch (e) {
        return toolError(e)
      }
    }
  )

  // ─── Cash book ─────────────────────────────────────────────────────────────

  server.registerTool(
    "get_cash_book",
    {
      title: "Cash Book",
      description:
        "The company's cash book «prima nota», over the company (SRL) bank accounts only: each company account's " +
        "balance today and its last bank check, the period's money in and out (transfers between company accounts " +
        "excluded), and the deposits that are not really the company's: tenants' deposits to give back, deposits paid " +
        "to get back. Also what clients owe, what is owed " +
        "to suppliers, what the SRL owes the owner (shareholder loans and personal-card costs, less repayments), " +
        "income, costs and the gain or loss per cost centre, and what is left To Chase. Answers «quanto ho in banca?», " +
        "«com'è andato ottobre?» (period 2026-10) and «prima nota di settembre». " +
        "period is a month (YYYY-MM, default this month) or a year (YYYY); account narrows " +
        "the period, its cost centres and its rows to one company account; costCentre narrows the rows and cost " +
        "centres to one (Untagged for rows with none), with no all-centres total. Balances and the money held are " +
        "company-wide, whatever the filters. The same numbers as the Cash Book page. Each row and each of " +
        "otherEntries (the period's entries that reach no balance: costs paid with the owner's card, supplier " +
        "invoices, shareholder loans through no account, rows dated before their account opened or on an unknown " +
        "account) carries its source and id: what update_movement, update_expense, update_loan and their delete_* " +
        "take, or delete_invoice and update_invoice for an invoice. imported marks a row from the prima nota workbook.",
      inputSchema: z.object({
        period: z.string().regex(/^\d{4}(-\d{2})?$/, "Use YYYY-MM or YYYY").optional(),
        account: z.string().min(1).optional(),
        costCentre: z.string().trim().min(1).max(60).optional(),
        limit: z.number().int().min(1).max(200).optional(),
      }),
    },
    async (input, ctx) => {
      try {
        const userId = userIdOf(ctx)
        const [accounts, movements, invoices, expenses, loans, clients, engagements] = await Promise.all([
          db().getCompanyAccounts(userId),
          db().getCompanyMovements(userId),
          db().getInvoices(userId),
          db().getCompanyExpenses(userId),
          db().getCompanyLoans(userId),
          db().getClients(userId),
          db().getEngagements(userId),
        ])
        if (accounts.length === 0) {
          return ok({
            summary:
              "No company account yet: add the company's bank accounts in the Cash Book, or import the prima nota workbook there.",
            accounts: [],
          })
        }
        // "Today" is Rome's: both server entry points pin TZ (pinServerTimeZone).
        const today = isoDate(new Date())
        const period = input.period ?? today.slice(0, 7)
        const year = period.length === 4
        if (!year) normalizeMonth(period)
        const account = input.account ? resolveCompanyAccount(accounts, input.account) : null
        const accountId = account?.id ?? null
        const name = (id: string | null) => accounts.find((a) => a.id === id)?.name ?? "Unknown account"
        const add = (values: number[]) => round2(values.reduce((s, v) => s + v, 0))

        // The page's own read model, step by step: cashRows → splitRows → the rest.
        const { rows, counted } = bookRows({ accounts, invoices, expenses, loans, movements, clients, engagements })
        // The files an invoice or a cost row keeps; a loan or a movement has none.
        const fileOf = (source: string, id: string) =>
          filesOf(source === "invoice" ? invoices.find((i) => i.id === id)?.files : source === "expense" ? expenses.find((e) => e.id === id)?.files : undefined)
        const balances = balancesAt(accounts, counted, today)

        // A month is its sheet; a year, each month the Months tab lists, up to this one.
        const months = year
          ? monthEnds(accounts, counted, Number(period), today.slice(0, 7), accountId).map((m) => m.ym)
          : [period]
        const sheets = months.map((ym) => ({ ym, sheet: monthSheet(accounts, counted, ym, accountId) }))
        const periodIn = add(sheets.map((s) => s.sheet.in))
        const periodOut = add(sheets.map((s) => s.sheet.out))
        const from = year ? `${period}-01-01` : `${period}-01`
        const to = year ? `${period}-12-31` : monthEnd(period)
        const centre = input.costCentre?.toLowerCase()
        const inCentre = (r: CashRow) =>
          centre === undefined || (r.kind !== "transfer" && (r.project?.trim() || UNTAGGED).toLowerCase() === centre)
        const lines = sheets.flatMap((s) => s.sheet.lines).filter((l) => inCentre(l.row))
        const byKind = new Map<string, { type: string; in: number; out: number }>()
        for (const { row, moved } of lines) {
          if (moved) continue
          const k = byKind.get(rowTypeLabel(row)) ?? { type: rowTypeLabel(row), in: 0, out: 0 }
          if (row.delta > 0) k.in = round2(k.in + row.delta)
          else k.out = round2(k.out - row.delta)
          byKind.set(k.type, k)
        }
        const limit = input.limit ?? 50
        // What the sheet never shows: the period's rows that reach no balance, and the costs no account paid.
        const inPeriod = (day: string) => day >= from && day <= to
        const countedRows = new Set(counted)
        const opened = new Set(accounts.map((a) => a.id))
        const otherEntries = [
          ...rows
            .filter((r) => !countedRows.has(r) && inPeriod(r.day) && (accountId === null || r.accountId === accountId) && inCentre(r))
            .map((r) => ({
              date: r.day,
              account: name(r.accountId),
              type: rowTypeLabel(r),
              kind: r.kind,
              description: r.description,
              documentRef: r.documentRef,
              costCentre: r.project,
              amount: r.delta,
              why: opened.has(r.accountId) ? "dated before the account opened" : "on an unknown account",
              source: r.source,
              files: fileOf(r.source, r.sourceId),
              id: r.sourceId,
              ...(r.importRef ? { imported: true } : {}),
            })),
          // Under one account none of these went through it.
          ...(accountId === null
            ? expenses
                .filter(
                  (e) =>
                    !e.isRecurring && e.accountId === null && inPeriod(isoDate(e.date)) &&
                    (centre === undefined || (e.project?.trim() || UNTAGGED).toLowerCase() === centre),
                )
                .map((e) => ({
                  date: isoDate(e.date),
                  paidBy: e.paidByOwner ? "owner's card" : isSupplierDocument(e) ? "supplier invoice" : "not paid from an account",
                  type: `Cost: ${COST_CATEGORY_LABELS[e.category]}`,
                  kind: "cost",
                  description: e.description,
                  documentRef: e.documentRef,
                  costCentre: e.project,
                  amount: -round2(e.amount + (e.vat ?? 0)),
                  source: "expense",
                  files: filesOf(e.files),
                  id: e.id,
                  ...(e.importRef ? { imported: true } : {}),
                }))
            : []),
          // A shareholder loan through no account (the loan dialog allows one): in SRL Owes You, in no balance.
          ...(accountId === null && (centre === undefined || centre === UNTAGGED.toLowerCase())
            ? loans
                .filter((l) => !l.accountId && inPeriod(isoDate(l.date)))
                .map((l) => ({
                  date: isoDate(l.date),
                  paidBy: "no account",
                  type: l.direction === "to_company" ? "Shareholder Loan" : "Shareholder Loan Repayment",
                  kind: "loan",
                  description: l.description,
                  documentRef: null,
                  costCentre: null,
                  amount: l.direction === "to_company" ? l.amount : -l.amount,
                  source: "loan",
                  id: l.id,
                  ...(l.importRef ? { imported: true } : {}),
                }))
            : []),
        ].sort((a, b) => a.date.localeCompare(b.date))

        // Company-wide, as the page's tiles: they don't follow the account chip.
        const total = add([...balances.values()])
        const held = deposits(movements)
        const toGiveBack = add(held.filter((d) => d.kind === "deposit_held").map((d) => d.amount))
        const toGetBack = add(held.filter((d) => d.kind === "deposit_paid").map((d) => d.amount))
        const owner = ownerLoanBalance(loans, expenses)
        const bills = supplierDocuments(expenses, movements)
        const centres = costCentreTotals({ invoices, expenses, loans, movements }, from, to, accountId)
        const chase = toChase({ accounts, rows, invoices, expenses }).filter(
          (c) => accountId === null || ("row" in c ? c.row.accountId === accountId : "accountId" in c ? c.accountId === accountId : true),
        )
        const chaseCount = (kind: (typeof chase)[number]["kind"]) => chase.filter((c) => c.kind === kind).length

        const accountCards = accounts.map((a) => {
          const check = statementCheck(a, counted)
          return {
            id: a.id,
            name: a.name,
            // null: it opens later.
            balance: balances.get(a.id) ?? null,
            openedOn: isoDate(a.openingDate),
            lastCheck: statementLabel(check, eurCents),
            statement:
              check.status === "not_checked"
                ? null
                : { date: check.day, bank: check.bank, book: check.book, difference: check.difference, status: check.status },
          }
        })
        const periodLabel = year ? period : formatYearMonth(period)
        const scope = account ? ` on ${account.name}` : ""
        const warnings = [
          owner.total < 0 ? `The SRL has paid you ${eurCents(-owner.total)} more than it owed: check the repayments.` : null,
          chaseCount("negative") > 0 ? "A company account goes below zero on some day: see toChase." : null,
        ].filter(Boolean)

        return ok({
          summary:
            `Company accounts today: ${accountCards
              .map((a) => `${a.name} ${a.balance === null ? `opens ${a.openedOn}` : eurCents(a.balance)} (${a.lastCheck})`)
              .join(" · ")}. ` +
            `Total ${eurCents(total)}, deposits to give back ${eurCents(toGiveBack)}. ` +
            `${periodLabel}${scope}: in ${eurCents(periodIn)}, out ${eurCents(periodOut)}, net ${eurCents(round2(periodIn - periodOut))} ` +
            "(transfers between company accounts excluded)." +
            (warnings.length ? ` ${warnings.join(" ")}` : ""),
          today,
          accounts: accountCards,
          period: {
            period,
            from,
            to,
            account: account?.name ?? null,
            in: periodIn,
            out: periodOut,
            net: round2(periodIn - periodOut),
            ...(accountId ? { transfersNet: add(sheets.map((s) => s.sheet.transfers)) } : {}),
            opening: sheets[0]?.sheet.opening ?? null,
            closing: sheets.at(-1)?.sheet.closing ?? null,
            ...(year
              ? { months: sheets.map(({ ym, sheet }) => ({ month: ym, in: sheet.in, out: sheet.out, net: sheet.net, closing: sheet.closing })) }
              : {}),
            byType: [...byKind.values()],
          },
          figures: {
            total,
            depositsToGiveBack: toGiveBack,
            depositsHeld: held.filter((d) => d.kind === "deposit_held").map((d) => ({ counterparty: d.counterparty, amount: d.amount })),
            depositsToGetBack: toGetBack,
            depositsPaid: held.filter((d) => d.kind === "deposit_paid").map((d) => ({ counterparty: d.counterparty, amount: d.amount })),
            clientsOwe: clientsOwe(invoices, engagements),
            suppliersOwed: bills.owed,
            supplierInvoices: bills.docs
              .filter((d) => d.owed > 0)
              .map((d) => ({ id: d.expense.id, documentRef: d.expense.documentRef, description: d.expense.description, total: d.total, paid: d.paid, owed: d.owed })),
            srlOwesYou: Math.max(0, owner.total),
            ownerLoans: owner,
          },
          costCentres: centres.centres
            .filter((c) => centre === undefined || c.name.toLowerCase() === centre)
            .map((c) => ({ ...c, label: resultLabel(c.result, eurCents) })),
          // Every centre's sum: left out under a filter, as the export leaves out its Total line.
          ...(centre === undefined ? { costCentreTotal: { ...centres.total, label: resultLabel(centres.total.result, eurCents) } } : {}),
          loansInPeriod: centres.loans,
          toChase: {
            total: chase.length,
            negativeBalance: chaseCount("negative"),
            invoicesPaidWithNoAccount: chaseCount("no_account"),
            costsWithNoDocument: chaseCount("no_document"),
            estimatedDates: chaseCount("estimated"),
            beforeOpening: chaseCount("before_opening"),
            unknownAccount: chaseCount("unassigned"),
          },
          rowsTotal: lines.length,
          rows: lines.slice(-limit).map(({ row, moved, endOfDay }) => ({
            date: row.day,
            account: name(row.accountId),
            ...(row.otherAccountId ? { otherAccount: name(row.otherAccountId) } : {}),
            type: rowTypeLabel(row),
            kind: row.kind,
            description: row.description,
            documentRef: row.documentRef,
            costCentre: row.project,
            counterparty: row.counterparty,
            // A transfer between two company accounts moves no total: its amount alone.
            in: moved ? null : row.delta > 0 ? row.delta : 0,
            out: moved ? null : row.delta < 0 ? -row.delta : 0,
            ...(moved ? { transferred: -row.delta } : {}),
            endOfDay,
            dateEstimated: row.dateEstimated,
            source: row.source,
            files: fileOf(row.source, row.sourceId),
            id: row.sourceId,
            ...(row.importRef ? { imported: true } : {}),
          })),
          otherEntries: otherEntries.slice(-limit),
        })
      } catch (e) {
        return toolError(e)
      }
    }
  )

  // ─── Month End ─────────────────────────────────────────────────────────────

  server.registerTool(
    "get_month_end",
    {
      title: "Month End",
      description:
        "Whether a month that has ended is closed, step by step: the same checklist as the Month End page. " +
        "«chiudiamo settembre», «cosa manca per chiudere il mese?», «ho chiuso agosto?». About a month, never a " +
        "contract: closing a contract is update_engagement. month is YYYY-MM, or an English month name meaning its " +
        "most recent ended occurrence (December asked in January is last year's; translate an Italian name first); " +
        "none = the last month that has ended (Europe/Rome). The current month and later ones are refused: their " +
        "hours and invoices are still open. Closed is computed, never stored: a later edit to the month opens it " +
        "again, and alsoOpen lists the earlier months still open with their steps to do. The steps, in the order to " +
        "work them: Hours, Invoices (every month up to this one), Waiting for Payment, Supplier Invoices Owed, " +
        "Recurring Costs, Invoice Files, Bank, To Chase, Deadlines. Hours, Invoices, Bank, To Chase and Deadlines block (todo); the " +
        "other four are amber reminders (check) and never block. Invoice Files lists the month's one-off costs and issued invoices that have no file attached; each item's next names attach_file (a small file or an https url) and create_upload_url + complete_upload (a larger one) with its target and id. Bank: a matching check on the last day or later " +
        "counts, a later one labelled 'after month end'. A step with nothing to check is na, and notNeeded says why. " +
        "Each open item carries next: the tool to call with the arguments the data holds (ask the owner for the " +
        "rest, and confirm an invoice number with them), or app where only the web app can fix it; two items with " +
        "the same draft are one invoice. A provisional month (invoice_provisional) has no next: nothing to record " +
        "until the invoice covering it ends. A To Chase item names its entry in record (invoice, expense, movement or loan) " +
        "and ref; a balance below zero has no record: ref is the account and month the month it went below. Work top to bottom, then " +
        "call get_month_end again to confirm the month is closed. A step lists at most 50 items; more counts the rest.",
      inputSchema: z.object({ month: z.string().trim().min(1).max(20).optional() }),
    },
    async (input, ctx) => {
      try {
        const userId = userIdOf(ctx)
        // "Today" is Rome's: both server entry points pin TZ (pinServerTimeZone).
        const today = isoDate(new Date())
        const month = monthToClose(input.month, today)
        // Everything the Month End page loads, unfiltered: the steps read every month up to this one.
        const [engagements, clients, allocations, timecards, invoices, accounts, movements, expenses, loans, deadlines] =
          await Promise.all([
            db().getEngagements(userId),
            db().getClients(userId),
            db().getAllocations(userId),
            db().getTimecards(userId),
            db().getInvoices(userId),
            db().getCompanyAccounts(userId),
            db().getCompanyMovements(userId),
            db().getCompanyExpenses(userId),
            db().getCompanyLoans(userId),
            db().getCompanyDeadlines(userId),
          ])
        const data = { engagements, clients, allocations, timecards, invoices, accounts, movements, expenses, loans, deadlines }
        const floor = monthEndFloor(data)
        if (floor === null) {
          throw new ToolInputError(
            "Nothing to close yet: a month can be closed once it has hours logged or a company account in the Cash Book."
          )
        }
        if (month < floor) {
          throw new ToolInputError(`${month} is before the first month with data (${floor}): nothing to close there.`)
        }

        const checklist = monthEndChecklist(data, month, today, isModuleOn)
        const next = monthEndNext(checklist, data, today)
        const titles = (keys: StepKey[]) => keys.map((k) => STEP_INFO[k].title)
        // ponytail: one more checklist per earlier open month, for its steps; fine for a few, memoise if it slows.
        const alsoOpen = openMonths(data, today, isModuleOn)
          .filter((m) => m < month)
          .map((m) => ({ month: m, todo: titles(monthEndChecklist(data, m, today, isModuleOn).todo) }))
        // A left-out module's steps are not in the checklist the owner sees, so they are not in the reminders either.
        const stepOrder = stepsOn(isModuleOn).order
        const open = (k: StepKey) => (stepOrder.includes(k) ? checklist.steps[k].items.filter((i) => i.status !== "done").length : 0)
        // The page's verdict, "Also open" and amber lines.
        const amber = [
          open("waiting") > 0 && `${plural(open("waiting"), "invoice", "invoices")} waiting for payment`,
          open("suppliers") > 0 && `${plural(open("suppliers"), "supplier invoice", "supplier invoices")} still owed`,
          open("recurring") > 0 && `${plural(open("recurring"), "recurring cost", "recurring costs")} not paid`,
          open("files") > 0 && `${plural(open("files"), "invoice file", "invoice files")} missing`,
        ].filter(Boolean)
        const name = formatYearMonth(month)
        const summary = [
          checklist.closed
            ? `${name} is closed: every required step is done.`
            : `${name}: ${plural(checklist.todo.length, "step", "steps")} to do (${titles(checklist.todo).join(", ")}).`,
          alsoOpen.length > 0 &&
            `Also open: ${plural(alsoOpen.length, "earlier month", "earlier months")} (oldest: ${formatYearMonth(alsoOpen[alsoOpen.length - 1].month)}).`,
          amber.length > 0 && `${amber.join(" · ")}.`,
        ]
          .filter(Boolean)
          .join(" ")

        return ok({
          summary,
          month,
          end: checklist.end,
          closed: checklist.closed,
          todo: checklist.todo,
          alsoOpen,
          steps: stepOrder.map((key) => {
            const { status, items } = checklist.steps[key]
            const count = (s: string) => items.filter((i) => i.status === s).length
            // ponytail: a first close after the prima nota import can hold hundreds of To Chase rows; the app lists them all.
            const shown = items.slice(0, 50)
            return {
              step: key,
              title: STEP_INFO[key].title,
              blocking: BLOCKING.includes(key),
              status,
              // The page's line under the title: why there is nothing to check, else what done means.
              ...(status === "na" ? { notNeeded: NOT_NEEDED[key] } : { done: STEP_INFO[key].done }),
              toDo: count("todo"),
              toCheck: count("check"),
              checked: count("done"),
              items: shown.map((i) => (next.has(i) ? { ...i, next: next.get(i) } : i)),
              ...(items.length > shown.length && { more: items.length - shown.length }),
            }
          }),
        })
      } catch (e) {
        return toolError(e)
      }
    }
  )

  // ─── Solutions ─────────────────────────────────────────────────────────────

  server.registerTool(
    "find_context",
    {
      title: "Find Anywhere",
      description:
        "Finds words in clients, contracts, deals, solutions, calls, tasks and the journal, " +
        "closed and archived too. Send several, synonyms and word starts of ONE thing (no general words like " +
        "client or contract), in Italian AND in English: a record matches with any of them. Phrases are taken as " +
        "written; words up to three letters match only whole. Pass client when working for one client, so " +
        "another's text stays out of their document. Matches show lines, not records; linked are one step " +
        "away, not matches. Read one whole with get_client, get_pipeline, get_engagement, get_solution, " +
        "list_meetings with meeting, list_tasks with includeDone, list_work with entry. Not searched: notes on " +
        "hours, deadlines, collaborators, invoices, cash, personal finance. No amounts. «dove abbiamo parlato di " +
        "dettatura?», «cosa abbiamo con Umbrella?»",
      inputSchema: z.object({
        words: z.array(z.string().trim().min(2).max(60)).min(1).max(20),
        client: z.string().min(1).optional(),
        offset: z.number().int().min(0).optional(),
        limit: z.number().int().min(1).max(50).optional(),
      }),
    },
    async (input, ctx) => {
      try {
        const userId = userIdOf(ctx)
        // ponytail: every record is read at each question, as list_work does; an index when it is slow, some thousands of entries.
        const [clients, engagements, opportunities, solutions, meetings, tasks, journal] = await Promise.all([
          db().getClients(userId),
          db().getEngagements(userId),
          db().getOpportunities(userId),
          db().getSolutions(userId),
          db().getMeetings(userId),
          db().getTasks(userId),
          db().getJournal(userId),
        ])
        const client = input.client ? resolveClient(clients, input.client, true) : null
        const { words, missing, searched, found, matches } = findContext(
          { clients, engagements, opportunities, solutions, meetings, tasks, journal },
          { words: input.words, clientId: client?.id },
        )

        const offset = input.offset ?? 0
        const page: typeof matches = []
        let size = 0
        for (const match of matches.slice(offset, offset + (input.limit ?? 20))) {
          size += JSON.stringify(match).length
          if (page.length && size > WORK_REPLY_CHARS) break
          page.push(match)
        }
        const nextOffset = offset + page.length < matches.length ? offset + page.length : null

        const kinds = (counts: Partial<Record<ContextKind, number>>) =>
          CONTEXT_KINDS.flatMap((k) => (counts[k] === undefined ? [] : plural(counts[k], ...CONTEXT_NOUNS[k]))).join(", ")
        const where = `${kinds(searched)}${client ? ` of ${client.name}` : ""}`
        const quoted = (list: string[]) => list.map((w) => `"${w}"`).join(", ")
        const count =
          page.length === matches.length
            ? plural(matches.length, "record matches", "records match")
            : `${page.length} of ${matches.length} matching records`
        return ok({
          summary: matches.length
            ? `${count} (${kinds(found)}).` +
              (nextOffset !== null ? ` More: call again with offset ${nextOffset}.` : "") +
              ` Searched ${where}${missing.length ? `; nothing for ${quoted(missing)}` : ""}.`
            : `Nothing found for ${quoted(words)} in ${where}. That is not proof it never happened: try synonyms, in Italian ` +
              `and in English; notes on hours are in list_time, deadlines in list_deadlines` +
              `${isModuleOn("accounting") ? ", invoices in list_invoices" : ""}.`,
          words,
          searched,
          found,
          total: matches.length,
          shown: page.length,
          offset,
          nextOffset,
          matches: page,
        })
      } catch (e) {
        return toolError(e)
      }
    }
  )

  server.registerTool(
    "list_solutions",
    {
      title: "List Solutions",
      description:
        "The solution catalog: what was built, or proposed, for each client, documented for reuse in pre-sales. A " +
        "solution is the work itself, not its contract (get_client) nor its calls (list_meetings). One row per " +
        "solution, the most recently updated first: name, client, contract (contractState Pre-sales while there is " +
        "none), the solution's own status (proposed, building, delivered, retired), kind (product or advisory), " +
        "target (the end state it leads to), steps (the road: number, title, state done/now/next/later, months, what " +
        "pays for it, goal, outcome) with nowStep, stack, purpose (the first line of its Purpose and Target section) " +
        "and missingSections, the sections its kind asks for that are not written yet. «cosa abbiamo fatto " +
        "con Neo4j?» → stack 'neo4j' (one technology, any case); «le soluzioni per Acme» → client; 'have we built " +
        "anything for recommendations?' → query, matched in the name, domain, stack and every section's text. " +
        "status keeps one status. get_solution reads one whole; find_context searches calls, tasks, contracts and the rest at once.",
      inputSchema: z.object({
        client: z.string().min(1).optional(),
        status: solutionStatusSchema.optional(),
        stack: z.string().trim().min(1).max(40).optional(),
        query: z.string().trim().min(1).max(200).optional(),
      }),
    },
    async (input, ctx) => {
      try {
        const userId = userIdOf(ctx)
        const [solutions, clients, engagements, opportunities] = await Promise.all([
          db().getSolutions(userId),
          db().getClients(userId),
          db().getEngagements(userId),
          db().getOpportunities(userId),
        ])
        // Archived clients too: the catalog outlives the client.
        const client = input.client ? resolveClient(clients, input.client, true) : null
        const stack = input.stack?.toLowerCase() ?? null
        const rows = filterSolutions(solutions, { client: client?.id ?? null, status: input.status ?? null, stack, q: input.query ?? null })
          .map((s) => ({ ...solutionCard(s, clients, engagements, opportunities), purpose: s.sections.purpose?.trim().split("\n")[0] || null }))
        const filters = [
          client && `client ${client.name}`,
          input.status && `status ${input.status}`,
          stack && `stack ${stack}`,
          input.query && `"${input.query}"`,
        ].filter(Boolean)
        const scope = filters.length ? ` ${filters.join(", ")}` : ""
        return ok({
          summary: rows.length
            ? `${plural(rows.length, "solution", "solutions")}${scope && ` for${scope}`}.`
            : solutions.length
              ? `No solution matches${scope} (${solutions.length} in the catalog).`
              : "No solutions yet: create_solution documents one.",
          solutions: rows,
        })
      } catch (e) {
        return toolError(e)
      }
    }
  )

  server.registerTool(
    "get_solution",
    {
      title: "Solution Details",
      description:
        "One solution of the catalog, whole: name, client, contract, status, kind (product or advisory), target, " +
        "the road of steps and the Now step, domain, stack; the nine sections in order with their text (null = not " +
        "written yet; Steps and History hold older text, the road replaces them); the data model as entities (each with its source, the " +
        "client's system or dataset it comes from, and notes) and relations (from, type, to); and missingSections. " +
        "With a contract, also its health (green/yellow/red) as of contractHealthAsOf and the date of its last " +
        "meeting, read from the meetings as list_meetings reports them; left out in pre-sales or before a first " +
        "meeting. «raccontami il knowledge graph di Acme» → solution 'knowledge graph' (a name, part of one, or the " +
        "id), client 'Acme', which narrows it when two clients have one by that name; list_solutions finds the " +
        "names. sections returns only those, by key (purpose, requirements, kpis, sources, model, " +
        "architecture, steps, history, results): 'the history of the knowledge graph' → sections ['history']; " +
        "the calls of its contract are list_meetings. journal is its latest entries, newest first, as list_work gives " +
        "them (replacedBy marks a decision that no longer stands, long texts come shortened), and is left out when " +
        "sections is given without 'journal'; openThreads are the ones still waiting on their next step, with the days " +
        "waited; list_work reads all of them, log_work files one.",
      inputSchema: z.object({
        solution: z.string().trim().min(1),
        client: z.string().min(1).optional(),
        sections: z.array(z.enum([...solutionSectionKeySchema.options, "journal"])).min(1).optional(),
      }),
    },
    async (input, ctx) => {
      try {
        const userId = userIdOf(ctx)
        const [solutions, clients, engagements, meetings, opportunities] = await Promise.all([
          db().getSolutions(userId),
          db().getClients(userId),
          db().getEngagements(userId),
          db().getMeetings(userId),
          db().getOpportunities(userId),
        ])
        const client = input.client ? resolveClient(clients, input.client, true) : null
        const s = resolveSolution(solutions, clients, input.solution, client?.id)
        const whole = await db().getJournal(userId)
        const threads = openThreadsOf(whole, isoDate(new Date()), (e) => e.solutionId === s.id)
        const journal = whole
          .filter((e) => e.solutionId === s.id)
          .sort((a, b) => byMoment(b, a))
          .slice(0, JOURNAL_LATEST)
        const card = solutionCard(s, clients, engagements, opportunities)
        // Read from the verbali, as get_client does: the catalog never copies the contract's status.
        const status = s.engagementId ? contractStatus(meetings)(s.engagementId) : null
        const met = status?.lastMeetingDate ? status : null
        const wanted = new Set<string>(input.sections ?? [...SOLUTION_SECTIONS.map((x) => x.key), "journal"])
        const asked = sectionsFor(s.kind).length
        const written = asked - card.missingSections.length
        return ok({
          summary:
            `${s.name} (${card.client}, ${card.contract ? `contract ${card.contract}` : "pre-sales"}): ${s.kind}, ${s.status}, ` +
            `${written} of ${asked} sections written.` +
            (card.nowStep ? ` Now: step ${card.nowStep.number}, ${card.nowStep.title}.` : "") +
            (met ? ` Contract ${met.health ? `${met.health} since ${met.healthAsOf}` : "with no status"}, last meeting ${met.lastMeetingDate}.` : "") +
            threads.said,
          openThreads: threads.openThreads,
          solution: {
            ...card,
            ...(met && { contractHealth: met.health, contractHealthAsOf: met.healthAsOf, lastMeetingDate: met.lastMeetingDate }),
          },
          sections: SOLUTION_SECTIONS.filter(({ key }) => wanted.has(key)).map(({ key, label }) => ({
            key,
            label: sectionsFor(s.kind).find((x) => x.key === key)?.label ?? label,
            text: s.sections[key]?.trim() ? s.sections[key] : null,
          })),
          entities: s.entities,
          relations: s.relations,
          missingSections: card.missingSections,
          ...(wanted.has("journal") && {
            journal: journal.map((e) => entryCard(e, { journal: whole, clients, engagements, solutions }, isoDate(new Date()))),
          }),
        })
      } catch (e) {
        return toolError(e)
      }
    }
  )

  server.registerTool(
    "list_work",
    {
      title: "Journal",
      description:
        "The journal across every project: work sessions, decisions and events, with the hours logged on the same days " +
        "and who worked them. «cosa abbiamo fatto questa settimana?» → from Monday, to today; 'what is still open on " +
        "Acme?' → open true, client 'Acme'. Filters combine: client, solution, engagementId (the contract's id or name), " +
        "from and to (YYYY-MM-DD or YYYY-MM), kind, search (all its words, case and accents ignored), open (only entries " +
        "whose next step nothing has picked up yet, with the days waited). Newest first, open ones the longest waiting " +
        "first; order 'oldest' or 'newest' says otherwise. A page is at most limit entries (20, up to 50) and may stop " +
        "earlier to stay readable: total, shown and nextOffset say what is left. Long texts come shortened, with their " +
        "length; entry (an id, or words that fit one) returns that one whole. Hours cover from..to, else the days " +
        "shown, and are left out under kind, search or open without dates. Scheduled hours are not counted. " +
        "Calls are not here: list_meetings has them; notes on hours are in list_time; find_context searches calls, tasks, contracts and the rest at once.",
      inputSchema: z.object({
        entry: z.string().trim().min(1).optional(),
        client: z.string().min(1).optional(),
        solution: z.string().trim().min(1).optional(),
        engagementId: z.string().min(1).optional(),
        from: monthInput.optional(),
        to: monthInput.optional(),
        kind: z.enum(["work", "decision", "event"]).optional(),
        search: z.string().trim().min(1).max(200).optional(),
        open: z.boolean().optional(),
        order: z.enum(["newest", "oldest"]).optional(),
        offset: z.number().int().min(0).optional(),
        limit: z.number().int().min(1).max(50).optional(),
      }),
    },
    async (input, ctx) => {
      try {
        const userId = userIdOf(ctx)
        const [journal, clients, engagements, solutions, opportunities, timecards, collaborators] = await Promise.all([
          db().getJournal(userId),
          db().getClients(userId),
          db().getEngagements(userId),
          db().getSolutions(userId),
          db().getOpportunities(userId),
          db().getTimecards(userId),
          db().getCollaborators(userId),
        ])
        const book = { journal, clients, engagements, solutions }
        const today = isoDate(new Date())
        if (input.entry) {
          const found = findEntry(journal, book, input.entry, today)
          return ok({ summary: `The entry of ${found.date}.`, entry: entryCard(found, book, today, true) })
        }

        const client = input.client ? resolveClient(clients, input.client, true) : null
        const solution = input.solution ? resolveSolution(solutions, clients, input.solution, client?.id) : null
        const contract = input.engagementId
          ? resolveEngagement(client ? engagements.filter((e) => e.clientId === client.id) : engagements, clients, input.engagementId)
          : null
        const from = input.from ? isoDate(resolveDateWindow({ from: input.from }).from) : ""
        const to = input.to ? isoDate(resolveDateWindow({ from: input.to }).to) : ""
        if (from && to && from > to) throw new ToolInputError(`Invalid range: "${input.from}" is after "${input.to}".`)
        const inWindow = (date: string) => date >= from && (!to || date <= to)

        const words = input.search ? foldText(input.search).split(/\s+/) : []
        const pool = input.open ? openThreads(journal, today).map((t) => t.entry) : [...journal]
        const matching = pool.filter((e) => {
          if (client && e.clientId !== client.id) return false
          if (solution && e.solutionId !== solution.id) return false
          if (!inWindow(e.date) || (input.kind && e.kind !== input.kind)) return false
          const hay = foldText([e.text, ...e.decisions, ...e.links, e.next, e.source].join(" "))
          return words.every((w) => hay.includes(w))
        })
        const found = contract ? matching.filter((e) => e.engagementId === contract.id) : matching
        const order = input.order ?? (input.open ? "oldest" : "newest")
        found.sort((a, b) => (order === "oldest" ? byMoment(a, b) : byMoment(b, a)))

        const offset = input.offset ?? 0
        const entries: ReturnType<typeof entryCard>[] = []
        let size = 0
        for (const e of found.slice(offset, offset + (input.limit ?? 20))) {
          const card = entryCard(e, book, today)
          size += JSON.stringify(card).length
          if (entries.length && size > WORK_REPLY_CHARS) break
          entries.push(card)
        }
        const nextOffset = offset + entries.length < found.length ? offset + entries.length : null

        const dated = !!(from || to)
        const paying = solution && solutionContractIds(solution, opportunities)
        let hours = null
        let counted = ""
        if (dated || !(input.kind || input.search || input.open)) {
          // A solution's hours are those of its contract and of the contracts that pay its steps.
          const scope = new Map(
            engagements
              .filter((e) => (!client || e.clientId === client.id) && (!contract || e.id === contract.id) && (!paying || paying.includes(e.id)))
              .map((e) => [e.id, e]),
          )
          // A solution's hours are not those of its entries' contracts: name the ones counted.
          if (solution) counted = ` on ${[...scope.values()].map(engagementLabel).sort().join(", ") || "no contract"}`
          const days = new Set(entries.map((e) => e.date))
          const cards = timecards
            .filter((t) => scope.has(t.engagementId) && t.date <= today && (dated ? inWindow(t.date) : days.has(t.date)))
            .sort((a, b) => (order === "oldest" ? a.date.localeCompare(b.date) : b.date.localeCompare(a.date)))
          const who = (id: string | null | undefined) => (id ? (collaborators.find((c) => c.id === id)?.name ?? id) : "you")
          const byPerson = new Map<string, number>()
          for (const t of cards) byPerson.set(who(t.collaboratorId), round2((byPerson.get(who(t.collaboratorId)) ?? 0) + t.hours))
          hours = {
            total: round2(cards.reduce((s, t) => s + t.hours, 0)),
            byPerson: [...byPerson].map(([name, worked]) => ({ who: name, hours: worked })),
            rows: cards.slice(0, WORK_HOUR_ROWS).map((t) => {
              const e = scope.get(t.engagementId)!
              return {
                date: t.date,
                client: clients.find((c) => c.id === e.clientId)?.name ?? null,
                contract: engagementLabel(e),
                who: who(t.collaboratorId),
                hours: t.hours,
              }
            }),
            ...(cards.length > WORK_HOUR_ROWS && { rowsLeftOut: cards.length - WORK_HOUR_ROWS }),
          }
        }

        const count = entries.length === found.length ? plural(found.length, "entry", "entries") : `${entries.length} of ${found.length} entries`
        return ok({
          summary:
            `${count}, ${order} first.` +
            (nextOffset !== null ? ` More: call again with offset ${nextOffset}.` : "") +
            (hours ? ` ${plural(hours.total, "hour", "hours")} logged ${dated ? "in the period" : "on these days"}${counted}.` : "") +
            (contract ? unfiledNote(matching, contract.id, solutions, opportunities, input.open ? "more open" : "more") : ""),
          total: found.length,
          shown: entries.length,
          offset,
          nextOffset,
          order,
          entries,
          hours,
        })
      } catch (e) {
        return toolError(e)
      }
    }
  )
}
