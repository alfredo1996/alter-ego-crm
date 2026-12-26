/**
 * One client with four contracts, made-up data, for the contract page's figures. On 20 December 2026:
 * "Graph" is capped (80 + 10 days) with a collaborator, "Retainer" has no cap, "Phase 2" starts in February,
 * "Pilot" is closed. November's invoice covers half of what Graph and Retainer logged that month.
 */
import type { Assignment, Collaborator, Engagement, Invoice, Timecard } from "@/types"

export const TODAY = "2026-12-20"
const at = new Date(2026, 0, 1)

const contract = (id: string, name: string, over: Partial<Engagement>): Engagement => ({
  id, userId: "u1", clientId: "c1", name, opportunityId: null, dailyRate: 500, vatApplicable: true, contractedDays: null,
  defaultDaysPerMonth: 5, startMonth: null, endMonth: null, endDate: null, isActive: true, notes: null, amendments: [],
  createdAt: at, updatedAt: at, ...over,
})

export const GRAPH = contract("e1", "Graph", {
  dailyRate: 520, contractedDays: 80, defaultDaysPerMonth: 8, startMonth: "2026-09",
  amendments: [{ from: "2026-11", dailyRate: null, addedDays: 10, lastDay: null, lastDayBefore: null, note: null }],
})
export const RETAINER = contract("e2", "Retainer", { dailyRate: 450, defaultDaysPerMonth: 10, startMonth: "2026-10" })
export const FUTURE = contract("e3", "Phase 2", { dailyRate: 540, contractedDays: 60, defaultDaysPerMonth: 10, startMonth: "2027-02", endMonth: "2027-07" })
export const CLOSED = contract("e4", "Pilot", { startMonth: "2026-09", endMonth: "2026-09", endDate: "2026-09-30", isActive: false, contractedDays: 5 })
export const ENGAGEMENTS = [GRAPH, RETAINER, FUTURE, CLOSED]

const hours = (engagementId: string, date: string, h: number, collaboratorId: string | null = null): Timecard => ({
  id: `${engagementId}_${date}_${collaboratorId}`, userId: "u1", engagementId, date, hours: h, collaboratorId, notes: null,
  createdAt: at, updatedAt: at,
})
export const TIMECARDS: Timecard[] = [
  hours("e4", "2026-09-07", 8),
  hours("e1", "2026-10-06", 32),
  hours("e1", "2026-11-03", 40),
  hours("e1", "2026-11-05", 16, "g1"),
  hours("e2", "2026-11-10", 24),
  hours("e1", "2026-12-02", 16),
  // Scheduled: after today, so not worked yet.
  hours("e1", "2026-12-30", 8),
]

export const COLLABORATORS = [{ id: "g1", userId: "u1", name: "Gina Grey", isActive: true, createdAt: at, updatedAt: at }] as unknown as Collaborator[]

export const ASSIGNMENTS: Assignment[] = [
  { id: "g1_e1", userId: "u1", collaboratorId: "g1", engagementId: "e1", dailyRate: 320, defaultDays: 2, from: "2026-10", until: null, monthDays: {}, createdAt: at, updatedAt: at },
]

const invoice = (id: string, yearMonth: string, amount: number, paidDate: Date | null): Invoice =>
  ({ id, userId: "u1", clientId: "c1", engagementId: null, number: id, yearMonth, fromMonth: null, amount, vat: 0, paidDate, dueDate: null, createdAt: at, updatedAt: at }) as unknown as Invoice
export const INVOICES = [invoice("21/2026", "2026-10", 2080, new Date(2026, 10, 29)), invoice("25/2026", "2026-11", 2495, null)]
