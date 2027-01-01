/** What Edit and Close Contract are checked on: at Save, on the record the form holds and on the stored one (#276). */
import { formatDate, isoDate } from "@alter-ego/kernel/dates"
import { parseISO } from "date-fns"

import {
  allocationsAfterEnd,
  closingEndDate,
  contractEndDate,
  contractUnit,
  endBeforeAmendmentError,
  timecardsAfterEnd,
  uncappedError,
} from "@/lib/engagements"
import { say } from "@/lib/translate"
import { type createEngagementSchema, type CrmMessages, engagementSchemas } from "@/types/schemas"

import type { Translator } from "@/lib/translate"
import type { Allocation, Engagement, Timecard } from "@/types"
import type { z } from "zod"

// isActive exists on edit only: a new contract is always active.
export type ContractValues = z.infer<typeof createEngagementSchema> & { isActive?: boolean }

/** A stored contract as the form holds it, before it is shown in the contract's unit. */
export const fieldsOf = (e: Engagement): ContractValues => ({
  clientId: e.clientId,
  name: e.name,
  opportunityId: e.opportunityId,
  unit: contractUnit(e),
  dailyRate: e.dailyRate,
  vatApplicable: e.vatApplicable,
  contractedDays: e.contractedDays,
  defaultDaysPerMonth: e.defaultDaysPerMonth,
  startMonth: e.startMonth,
  endMonth: e.endMonth,
  endDate: e.endDate,
  isActive: e.isActive,
  notes: e.notes,
})

/**
 * Why `changed` (in days) cannot be saved on `contract`: each field of an edit may be right on its own
 * and wrong beside what chat wrote meanwhile. `timecards` locks the rate once the contract has hours.
 */
export function editRefusal(
  contract: Engagement,
  changed: Partial<ContractValues>,
  timecards: Timecard[],
  messages: CrmMessages,
  t: Translator,
) {
  const next = { ...fieldsOf(contract), ...changed }
  return {
    rateLocked: changed.dailyRate !== undefined && timecards.some((c) => c.engagementId === contract.id),
    // Added days need a budget to add to, as update_engagement says.
    uncapped: next.contractedDays === null ? uncappedError(contract, null, "app", t) : null,
    stranded: endBeforeAmendmentError(contract, next.endMonth ?? null, "app", t),
    invalid: !engagementSchemas(messages).update.safeParse(next).success,
    // Closing with no last day drops the contract from past months too: only one not started takes none.
    unended:
      contract.isActive && next.isActive === false && !next.endMonth &&
      closingEndDate({ startMonth: next.startMonth ?? null, endMonth: null, endDate: null }, isoDate(new Date())) !== null,
  }
}

export const refuses = (why: ReturnType<typeof editRefusal>) => Object.values(why).some(Boolean)

/** Whether the contract is closed and when it ends, said when an end typed in the window goes over it. */
export function storedEndSentence(contract: Engagement, t: Translator): string {
  const lastDay = contractEndDate(contract)
  return say(t)("contractForm.storedEnd", {
    state: contract.isActive ? (lastDay ? "ends" : "open") : lastDay ? "closed" : "other",
    date: lastDay ? formatDate(parseISO(lastDay), "d MMM yyyy") : "",
  })
}

/**
 * What a contract ending on `lastDay` leaves behind, as its warnings say: hours dated after it (closed
 * with no end, every one: "" is before any day) and days planned after its month.
 */
export function leftAfter(
  engagementId: string,
  lastDay: string | null,
  closed: boolean,
  timecards: Timecard[],
  allocations: Allocation[],
) {
  return {
    hours: lastDay || closed ? timecardsAfterEnd(timecards, engagementId, lastDay ?? "") : [],
    days: lastDay ? allocationsAfterEnd(allocations, engagementId, lastDay.slice(0, 7)) : [],
  }
}

/** The same rows twice, whatever order they were read in. */
export const leftKey = ({ hours, days }: ReturnType<typeof leftAfter>) =>
  JSON.stringify([
    hours.map((c) => `${c.date} ${c.collaboratorId ?? ""} ${c.hours}`).sort(),
    days.map((a) => `${a.yearMonth} ${a.days}`),
  ])
