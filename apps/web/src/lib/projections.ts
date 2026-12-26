/**
 * The pure half of the Projections page. Every figure comes from the engines (buildProjection,
 * buildRunway, contractRemaining); this only reads their output.
 */

import { parseYearMonth } from "@alter-ego/kernel/dates"
import { format, subMonths } from "date-fns"

import { isOverBudget } from "@/lib/engagements"

import type { RevenueSource } from "@/lib/engagement-burndown"
import type { ContractRemaining } from "@/lib/engagements"
import type { ProjectionMonth } from "@/lib/projection"
import type { Allocation } from "@/types"

/**
 * Edit Plan's first month: the two before this one stay in the grid for their hours. An older
 * month's Use is on Month End only.
 */
export const editPlanFrom = (currentMonth: string): string => format(subMonths(parseYearMonth(currentMonth), 2), "yyyy-MM")

/**
 * The plan's contract rows. A contract ended before `fromMonth` with no days typed from then
 * on would sit there as a row of zeros for good: closed contracts stay in the engine
 * for their past (#156), not on the page that plans the future.
 */
export function plannableSources(sources: RevenueSource[], allocations: Allocation[], fromMonth: string): RevenueSource[] {
  return sources.filter(
    (s) =>
      !s.endMonth ||
      s.endMonth >= fromMonth ||
      allocations.some((a) => a.engagementId === s.id && a.yearMonth >= fromMonth && a.days > 0),
  )
}

/** The months shown, added up: what the cards say. */
export function horizonTotals(months: ProjectionMonth[]) {
  const sum = (pick: (m: ProjectionMonth) => number) => months.reduce((t, m) => t + pick(m), 0)
  const billed = sum((m) => m.revenue)
  const rent = sum((m) => m.rent)
  const costs = sum((m) => m.costs)
  return { billed, rent, collaborators: sum((m) => m.collaborators), other: sum((m) => m.otherCosts), costs, net: billed + rent - costs }
}

/** The month billing drops under this share of its peak, after the peak. */
const FALLS_OFF_BELOW = 0.25

/**
 * The first month after the horizon's billing peak whose billing is under a quarter of the peak
 * (exactly a quarter is not under), or null: nothing billed, the peak is the last month, or it holds.
 * Of two equal peaks the first counts.
 */
export function billingFallsOff(months: ProjectionMonth[]) {
  const peak = months.reduce<ProjectionMonth | null>((top, m) => (!top || m.revenue > top.revenue ? m : top), null)
  if (!peak) return null
  const fell = months.find((m) => m.yearMonth > peak.yearMonth && m.revenue < peak.revenue * FALLS_OFF_BELOW)
  return fell ? { yearMonth: fell.yearMonth, planned: fell.revenue, peak: peak.revenue, peakMonth: peak.yearMonth } : null
}

export type ContractState = "no-cap" | "ok" | "over-plan" | "over-budget"

/** One rule for the row's red line and the "need attention" count. Unrounded, like the lines themselves. */
export function contractState(r: ContractRemaining): ContractState {
  if (!r.cap) return "no-cap"
  if (isOverBudget({ total: r.total, used: r.worked })) return "over-budget"
  return r.notPlanned < -0.005 ? "over-plan" : "ok"
}

/** How many contracts are over plan or over budget. */
export const needAttention = (rows: ContractRemaining[]) => rows.filter((r) => contractState(r).startsWith("over")).length
