"use client"

import { decimal } from "@alter-ego/kernel/currency"
import { formatDate, formatYearMonth, isoDate } from "@alter-ego/kernel/dates"
import { ContentCard } from "@alter-ego/ui/page/content-card"
import { StatusPill } from "@alter-ego/ui/page/status-pill"
import { Button } from "@alter-ego/ui/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@alter-ego/ui/ui/dropdown-menu"
import { cn } from "@alter-ego/ui/utils"
import { useQueryClient } from "@tanstack/react-query"
import { format, parseISO } from "date-fns"
import { Clock, Loader2, MoreHorizontal, Pencil, Trash2 } from "lucide-react"
import Link from "next/link"
import { useTranslations } from "next-intl"
import { useId, useRef, useState, type RefObject } from "react"

import { ConfirmDeleteDialog } from "@/components/confirm-delete-dialog"
import { AmendContractDialog, sameContract } from "@/components/crm/amend-contract-dialog"
import { ContractMarginTable, MarginPill, type ContractMargin } from "@/components/crm/contract-margin"
import { EngagementFormDialog } from "@/components/crm/engagement-form-dialog"
import { ContractLink, toastContractCreated } from "@/components/entity-link"
import { HoursWaiting } from "@/components/plan/hours-waiting"
import { useCreateClient } from "@/hooks/use-clients"
import { useCreateEngagement, useDeleteEngagement, useUpdateEngagement } from "@/hooks/use-engagements"
import { fetchJournal, useJournal } from "@/hooks/use-journal"
import { fetchTimecards, useTimecards } from "@/hooks/use-timecards"
import { getBackend } from "@/lib/backend"
import { leftAfter, leftKey } from "@/lib/contract-edit"
import { rateAt } from "@/lib/engagement-burndown"
import {
  closingEndDate,
  contractDays,
  contractEndDate,
  contractUnit,
  countIn,
  endBeforeAmendmentError,
  endFields,
  engagementLabel,
  currentRateLabel,
  hoursToDays,
  inContractUnit,
  isOverBudget,
  isRunning,
  rateIn,
  rateSteps,
  termsMonth,
  runOutMonth,
  unitMark,
  unitNoun,
} from "@/lib/engagements"
import { eurCents } from "@/lib/invoices"
import { MEETING_HEALTH, formatMeetingDate } from "@/lib/meetings"
import { weekMonday } from "@/lib/timecards"
import { say, sentenceCase, type Translator } from "@/lib/translate"
import { isModuleOn } from "@/modules"

import type { EngagementBurnDown } from "@/lib/engagement-burndown"
import type { ContractUsage } from "@/lib/engagements"
import type { BillingLine, PlannedMonth } from "@/lib/invoices"
import type { hoursWaiting } from "@/lib/timecards"
import type { Allocation, Client, ContractUnit, Engagement, Invoice, Meeting, Timecard } from "@/types"

export type ContractAction = "edit" | "amend" | "delete" | "close" | "reopen"

/** What a card needs of the shared dialogs: open one, and whether its own is on its way or failed. */
export interface ContractActions {
  ask: (action: ContractAction, engagement: Engagement, opener: HTMLElement | null) => void
  status: (engagementId: string) => { action: ContractAction; status: "loading" | "failed" } | undefined
}

/**
 * The contract dialogs (New, Edit, Amend, Delete or Close), one set per page. Edit, Amend and Delete
 * open only once the hours and invoices are fetched anew: hours lock the rate, forbid a delete and,
 * with the invoices, decide what an amendment reprices, and chat may have just written either.
 * Meanwhile the card's button spins; a failure shows in the card. Focus goes back to the button
 * that opened a dialog, or to the More button when a menu item did (the item is gone by then).
 */
export function useContractActions({
  userId,
  clients,
  engagements,
  allocations,
  invoices,
  fallbackFocus,
  onDeleted,
  onCreated,
}: {
  userId: string | undefined
  clients: Client[]
  engagements: Engagement[]
  allocations: Allocation[]
  invoices: Invoice[]
  /** Where focus goes when the opener is gone (a closed contract folds away with its buttons). */
  fallbackFocus?: RefObject<HTMLElement | null>
  /** The contract's own page leaves once it is gone. */
  onDeleted?: () => void
  /** Where the Clients list goes with a contract it just created; without it the page stays and offers the way. */
  onCreated?: (id: string) => void
}) {
  const createClient = useCreateClient(userId)
  const createEngagement = useCreateEngagement(userId)
  const updateEngagement = useUpdateEngagement(userId)
  const deleteEngagement = useDeleteEngagement(userId)
  const queryClient = useQueryClient()
  const t = useTranslations()

  // New Contract; Edit opens through `asked`. editingEngagement outlives the dialog, so its title holds while it fades.
  const [engagementFormOpen, setEngagementFormOpen] = useState(false)
  const [editingEngagement, setEditingEngagement] = useState<Engagement | null>(null)
  // A new contract from a client's page starts on that client.
  const [prefill, setPrefill] = useState<{ clientId: string } | null>(null)
  const [asked, setAsked] = useState<{
    action: ContractAction
    engagement: Engagement
    /** Which click: a slower answer to an earlier one never opens or fails this one. */
    ask: number
    status: "loading" | "open" | "failed"
  } | null>(null)
  // No DialogTrigger on these dialogs: focus goes back to the button that opened one by hand.
  const opener = useRef<HTMLElement | null>(null)
  const asks = useRef(0)
  const restoreFocus = (event: Event) => {
    event.preventDefault()
    if (opener.current?.isConnected) opener.current.focus()
    else fallbackFocus?.current?.focus()
  }
  const shown = (action: ContractAction) => (asked?.status === "open" && asked.action === action ? asked.engagement : null)
  // Close Contract opens the same dialog as Delete, in its Close mode. By id: as the list reads now.
  const deletingEngagement = engagements.find((e) => e.id === (shown("delete") ?? shown("close"))?.id) ?? null
  /** What a close found, so nothing was written: the contract, and the rows its warning is about. */
  const [changedOnClose, setChangedOnClose] = useState<{ contract: Engagement; left: string; contractChanged: boolean } | null>(null)
  // By id: after a Remove the dialog stays open on the contract as it now reads.
  const amending = engagements.find((e) => e.id === shown("amend")?.id) ?? null
  // Only the dialogs read the hours (past a new end, the rate lock, a delete, a reprice); a page that
  // never shows them never waits for them. The client page has them already, from the same query.
  const { data: timecards = [] } = useTimecards(asked || editingEngagement ? userId : undefined)
  const { data: journal = [] } = useJournal(asked ? userId : undefined)

  function ask(action: ContractAction, engagement: Engagement, from: HTMLElement | null) {
    if (!userId) return
    opener.current = from
    if (action === "edit" || action === "reopen") setEditingEngagement(engagement)
    const ask = ++asks.current
    setChangedOnClose(null)
    const settle = (status: "open" | "failed") => setAsked((cur) => (cur?.ask === ask ? { ...cur, status } : cur))
    setAsked({ action, engagement, ask, status: "loading" })
    Promise.all([
      fetchTimecards(queryClient, userId),
      fetchJournal(queryClient, userId),
      queryClient.refetchQueries({ queryKey: ["invoices", userId] }, { throwOnError: true }),
    ]).then(
      () => settle("open"),
      () => settle("failed"),
    )
  }

  function newContract(from: HTMLElement | null, clientId?: string) {
    opener.current = from
    setAsked(null)
    setEditingEngagement(null)
    setPrefill(clientId ? { clientId } : null)
    setEngagementFormOpen(true)
  }

  /**
   * A list read again past the cache. A refused read is an empty list: one the page holds
   * rows of was not read, so it throws. That holds even when chat deleted the last row: taking an empty
   * list for real would hide "already invoiced". Reloading, as the sentence asks, clears it.
   */
  async function reread<T>(held: readonly unknown[], read: () => Promise<T[]>): Promise<T[]> {
    const rows = await read().catch(() => null)
    if (!rows || (held.length > 0 && rows.length === 0)) throw new Error(t("lists.unread"))
    return rows
  }
  const rereadHours = () => reread(timecards, () => getBackend().db.getTimecards(userId!))
  const rereadPlan = () => reread(allocations, () => getBackend().db.getAllocations(userId!))
  /**
   * Puts what was read in the cache, once all of one save's reads succeeded: a list shown after
   * another failed would be what the next click compares with, and it would write without asking.
   */
  function cache(lists: Record<string, unknown[] | null>) {
    for (const [name, rows] of Object.entries(lists)) if (rows) queryClient.setQueryData([name, userId], rows)
  }

  async function handleCreateClient(name: string): Promise<string> {
    const created = await createClient.mutateAsync({ name })
    return created.id
  }

  // A contract with hours is closed, never deleted: its hours are what the invoices are checked
  // against. The dialog has three modes: Delete (no hours), Close (hours, active), explain (hours, closed).
  const deletingHours = deletingEngagement
    ? Math.round(
        timecards.filter((c) => c.engagementId === deletingEngagement.id).reduce((h, c) => h + c.hours, 0) * 100,
      ) / 100
    : 0
  const closing = !!deletingEngagement?.isActive && (deletingHours > 0 || asked?.action === "close")
  // Chat closed it under Close Contract: asked to close never turns into Delete. Not while our own close lands.
  const closedMeanwhile = asked?.action === "close" && !!deletingEngagement && !deletingEngagement.isActive && !updateEngagement.isPending
  // Entries on no solution go with the contract (lib/journal-threads).
  const onlyHere = journal.filter((e) => e.engagementId === deletingEngagement?.id && !e.solutionId).length
  const hoursSentence = deletingEngagement
    ? t("contractCard.delete.hours", { name: engagementLabel(deletingEngagement), hours: deletingHours })
    : ""
  // What a closed contract keeps still counts, as the form and update_engagement warn: hours past
  // its last day bill once their day passes (no last day: all of them), plan rows past its month stay revenue.
  const lastDay =
    !deletingEngagement || (deletingHours === 0 && !closing)
      ? null
      : closing
        ? closingEndDate(deletingEngagement, isoDate(new Date()))
        : contractEndDate(deletingEngagement)
  // Refused, as Edit and update_engagement refuse it: closing today must not strand a later amendment.
  const closeError = closing ? endBeforeAmendmentError(deletingEngagement, lastDay?.slice(0, 7) ?? null, "app", t) : null
  const leftBy = (hours: Timecard[], plan: Allocation[]) =>
    deletingEngagement
      ? leftAfter(deletingEngagement.id, lastDay, closing || deletingHours > 0, hours, plan)
      : { hours: [], days: [] }
  const { hours: lateHours, days: lateDays } = leftBy(timecards, allocations)
  const lateTotal = Math.round(lateHours.reduce((h, c) => h + c.hours, 0) * 100) / 100
  // Said once what is on screen is what the read found; "confirm again" only with a button to confirm.
  const closeAgain =
    changedOnClose && deletingEngagement && sameContract(changedOnClose.contract, deletingEngagement) &&
    // A changed contract ends elsewhere, and its rows with it: only an unchanged one is matched on them.
    (changedOnClose.contractChanged || changedOnClose.left === leftKey({ hours: lateHours, days: lateDays }))
      ? [
          t(changedOnClose.contractChanged ? "amend.changed" : "contractForm.lateChanged"),
          ...(closing && !closeError ? [t("contractCard.closeAgain")] : []),
        ].join(" ")
      : null
  const leftoverSentence =
    (lateHours.length > 0
      ? t("contractCard.delete.lateHours", {
          last: lastDay ? "yes" : "no",
          total: lateTotal,
          range: [...new Set([lateHours[0], lateHours.at(-1)!].map((c) => formatDate(parseISO(c.date), "d MMM")))].join(" – "),
          deletable: lateTotal === deletingHours ? "yes" : "no",
        })
      : "") +
    (lateDays.length > 0
      ? t("contractCard.delete.lateDays", {
          unit: contractUnit(deletingEngagement!),
          n: inContractUnit(lateDays.reduce((d, a) => d + a.days, 0), contractUnit(deletingEngagement!)),
          month: formatYearMonth(lastDay!.slice(0, 7), "MMM yyyy"),
        })
      : "")

  const dialogs = (
    <>
      <p aria-live="polite" className="sr-only">
        {asked?.status === "loading" ? t("contractCard.loadingHours") : ""}
      </p>

      <EngagementFormDialog
        open={engagementFormOpen || !!shown("edit") || !!shown("reopen")}
        reopen={asked?.action === "reopen"}
        onOpenChange={(open) => {
          if (open) return
          setEngagementFormOpen(false)
          asks.current++
          setAsked(null)
        }}
        onCloseAutoFocus={restoreFocus}
        // As the list has it now: the dialog keeps what it opened with, and sends the client of today.
        engagement={engagements.find((e) => e.id === editingEngagement?.id) ?? editingEngagement}
        prefill={prefill}
        allocations={allocations}
        timecards={timecards}
        clients={clients}
        onCreateClient={handleCreateClient}
        // Only for its own contract: a cancelled save of another one may still be landing.
        isPending={createEngagement.isPending || (updateEngagement.isPending && updateEngagement.variables?.id === editingEngagement?.id)}
        onReread={async ({ hours, plan }) => {
          const [read, planned] = await Promise.all([hours ? rereadHours() : null, plan ? rereadPlan() : null])
          cache({ timecards: read, allocations: planned })
          return { timecards: read ?? timecards, allocations: planned ?? allocations }
        }}
        onSubmit={(values, save) => {
          if (editingEngagement) {
            const at = asks.current
            updateEngagement.mutate(
              { id: editingEngagement.id, input: (stored) => save!(stored, () => asks.current === at) },
              // Nothing written: the window stays. Closed since: another one may be open by now.
              { onSuccess: (written) => written && asks.current === at && setAsked(null) },
            )
          } else {
            createEngagement.mutate(values, {
              onSuccess: (created) => {
                setEngagementFormOpen(false)
                if (onCreated) onCreated(created.id)
                else toastContractCreated(t, created.id)
              },
            })
          }
        }}
      />

      <AmendContractDialog
        engagement={amending}
        clientName={clients.find((c) => c.id === amending?.clientId)?.name ?? ""}
        onOpenChange={(open) => !open && setAsked(null)}
        onCloseAutoFocus={restoreFocus}
        engagements={engagements}
        allocations={allocations}
        invoices={invoices}
        timecards={timecards}
        isPending={updateEngagement.isPending}
        onReread={() => {
          const { db } = getBackend()
          return Promise.all([
            reread(engagements, () => db.getEngagements(userId!)),
            rereadPlan(),
            isModuleOn("accounting") ? reread(invoices, () => db.getInvoices(userId!)) : null,
            rereadHours(),
          ]).then(
            ([contracts, plan, billed, hours]) => {
              cache({ engagements: contracts, allocations: plan, invoices: billed, timecards: hours })
              return { engagements: contracts, allocations: plan, invoices: billed ?? [], timecards: hours }
            },
            () => null,
          )
        }}
        onSubmit={(input, onSuccess) => amending && updateEngagement.mutate({ id: amending.id, input }, { onSuccess })}
      />

      {/* Opens once the hours are in: never offer Delete on data that has not loaded. */}
      <ConfirmDeleteDialog
        open={!!deletingEngagement}
        onOpenChange={(open) => {
          if (open) return
          asks.current++
          setAsked(null)
        }}
        onCloseAutoFocus={restoreFocus}
        title={closing || closedMeanwhile ? t("contractCard.close") : t("contractCard.deleteContract")}
        description={
          closedMeanwhile ? <span role="alert">{t("contractCard.closedMeanwhile")}</span> : <>
          {closeAgain && <span role="alert">{closeAgain} </span>}
          {deletingHours === 0 && !closing
            ? [t("contractCard.delete.leaves"), ...(onlyHere > 0 ? [t("contractCard.delete.journal", { n: onlyHere })] : [])].join(" ")
            // Asked to close: nothing about deleting. A Delete turned into a Close says why.
            : asked?.action === "close"
              ? closeError ?? t("contractPage.closeHint", { name: engagementLabel(deletingEngagement!), leftover: leftoverSentence })
            : closeError
              ? `${hoursSentence} ${closeError}`
            : closing
              ? t("contractCard.delete.closeIt", { sentence: hoursSentence, leftover: leftoverSentence })
              : t("contractCard.delete.closedAlready", { sentence: hoursSentence, leftover: leftoverSentence })}
          </>
        }
        isPending={deleteEngagement.isPending || updateEngagement.isPending}
        confirmLabel={closing ? t("contractCard.close") : undefined}
        pendingLabel={closing ? t("contractCard.closing") : undefined}
        onConfirm={
          !deletingEngagement || closedMeanwhile ? undefined
          : deletingHours === 0 && !closing ? () =>
              deleteEngagement.mutate(deletingEngagement.id, {
                onSuccess: () => {
                  setAsked(null)
                  onDeleted?.()
                },
                // Hours logged since the click: the adapter refused. The action has closed the
                // dialog, so fetch them again and reopen it, as Close.
                onError: () => ask("delete", deletingEngagement, opener.current),
              })
          : closing && !closeError ? (event) => {
              // Stays open until the read says the contract is the one shown.
              event.preventDefault()
              const at = asks.current
              let found: typeof changedOnClose = null
              setChangedOnClose(null)
              updateEngagement.mutate(
                {
                  id: deletingEngagement.id,
                  input: async (stored) => {
                    const [hours, plan] = await Promise.all([rereadHours(), rereadPlan()])
                    cache({ timecards: hours, allocations: plan })
                    // Cancelled while it read.
                    if (asks.current !== at) return null
                    const contractChanged = !sameContract(deletingEngagement, stored)
                    const left = leftKey(leftBy(hours, plan))
                    if (contractChanged || left !== leftKey(leftBy(timecards, allocations))) {
                      found = { contract: stored, left, contractChanged }
                      return null
                    }
                    // The same close as update_engagement, so the page and chat end a contract alike.
                    return { isActive: false, ...endFields(closingEndDate(stored, isoDate(new Date()))) }
                  },
                },
                // Cancelled since: another contract's window may be open by now.
                { onSuccess: (written) => asks.current === at && (written ? setAsked(null) : setChangedOnClose(found)) },
              )
            }
          : undefined
        }
      />
    </>
  )

  const actions: ContractActions = {
    ask,
    status: (engagementId) =>
      asked && asked.status !== "open" && asked.engagement.id === engagementId
        ? { action: asked.action, status: asked.status }
        : undefined,
  }
  return { actions, newContract, cancel: () => setAsked(null), dialogs }
}

/**
 * The Hours week for one contract: this one, or else the first week of a contract
 * that has not started, or the last week of one past its end and not closed.
 */
function logTimeHref(engagement: Engagement): string {
  const { id, startMonth } = engagement
  const now = new Date()
  const end = contractEndDate(engagement)
  const day =
    startMonth && startMonth > isoDate(now).slice(0, 7) ? `${startMonth}-01`
    : end && end < weekMonday(null, now) ? end
    : null
  return `/hours?${day ? `week=${weekMonday(day, now)}&` : ""}contract=${id}`
}

/**
 * The days line under the name: "8 days/month × €520 · 80 days · runs out Apr 2027", then each later
 * refill and the newest rate. One text node: tests and people read it as one sentence.
 */
function metaLine(t: Translator, engagement: Engagement, exhaustionMonth: string | null, currentMonth: string, runsOut: string | null): string {
  const s = say(t)
  const total = contractDays(engagement)
  const signed = engagement.contractedDays ?? 0
  const unit = contractUnit(engagement)
  const q = (n: number) => inContractUnit(n, unit)
  const budget = total === null ? "" : `${countIn(total, unit)}${total !== signed ? ` (${q(signed)} + ${q(total - signed)})` : ""}`
  const month = termsMonth(engagement, currentMonth)
  const nextRate = rateSteps(engagement.amendments).find((step) => step.from > month)
  // Days dated after the budget ran out: the "ran out" is not the end.
  const refills = exhaustionMonth
    ? (engagement.amendments ?? []).filter((a) => a.addedDays !== null && a.from > exhaustionMonth)
    : []
  return [
    // An unnamed contract's title is its signed rate: said again only once the rate has moved.
    (engagement.name?.trim() || rateAt(engagement, month) !== engagement.dailyRate) && currentRateLabel(engagement, currentMonth),
    total === null
      ? s("contractCard.meta.timeAndMaterials")
      : runsOut
        ? s(runsOut < currentMonth ? "contractCard.meta.ranOut" : "contractCard.meta.runsOut", { budget, month: formatYearMonth(runsOut, "MMM yyyy") })
        : s("contractCard.meta.contracted", { budget }),
    ...refills.map((a) => s("contractCard.meta.refill", { days: countIn(a.addedDays!, unit), month: formatYearMonth(a.from, "MMM yyyy") })),
    nextRate && s("contractCard.meta.rateFrom", { rate: rateIn(nextRate.dailyRate, unit), month: formatYearMonth(nextRate.from, "MMM yyyy") }),
  ]
    .filter(Boolean)
    .join(" · ")
}


/**
 * The contract's days as one bar: a block per month, as wide as its days, dark for the days used and
 * light for the days the plan still holds. Decorative, with the same story as its label.
 */
function DaysBar({
  usage,
  unit,
  exhaustionMonth,
  currentMonth,
}: {
  usage: ContractUsage
  unit: ContractUnit
  exhaustionMonth: string | null
  currentMonth: string
}) {
  const t = useTranslations()
  const { total, used, left, months } = usage
  if (months.length === 0) return null
  // The bar is told in the contract's unit: an hourly one counts hours, never days.
  const q = (n: number) => inContractUnit(n, unit)
  const short = unitMark(unit)
  const noun = unitNoun(unit)
  const blockDays = (m: (typeof months)[number]) => Math.max(m.used, m.planned)
  const past = months.filter((m) => m.yearMonth < currentMonth)
  const now = months.find((m) => m.yearMonth === currentMonth)
  const ahead = months.filter((m) => m.yearMonth > currentMonth)
  const month = (ym: string) => formatYearMonth(ym, "MMMM")
  const ranOut = exhaustionMonth !== null && exhaustionMonth < currentMonth
  const overBudget = isOverBudget(usage)
  const label = [
    t("contractCard.bar.label", { unit }),
    (past.length > 0 || now) &&
      t("contractCard.bar.used", {
        list: [
          ...past.map((m) => `${month(m.yearMonth)} ${q(m.used)}`),
          ...(now ? [t("contractCard.bar.usedNow", { month: month(now.yearMonth), used: q(now.used), planned: q(now.planned) })] : []),
        ].join(", "),
      }),
    ahead.length > 0 && t("contractCard.bar.planned", { list: ahead.map((m) => `${month(m.yearMonth)} ${q(m.planned)}`).join(", ") }),
    exhaustionMonth && t("contractCard.bar.exhausted", { past: ranOut ? "yes" : "no", unit, total: q(total), noun, month: formatYearMonth(exhaustionMonth, "MMMM yyyy") }),
  ]
    .filter(Boolean)
    .join(" ")
  const first = months[0].yearMonth
  const last = months.at(-1)!.yearMonth
  return (
    <div className="flex flex-col gap-2.5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 text-sm">
        <p>
          <span className="font-semibold tabular-nums">
            {unit === "hour" ? t("contractCard.bar.usedHours", { used: q(used), total: q(total) }) : t("contractCard.bar.usedDays", { used: q(used), total: q(total) })}
          </span>
          <span className="text-subtle-foreground tabular-nums"> · {total ? Math.round((used / total) * 100) : 0}%</span>
        </p>
        <p className="text-subtle-foreground tabular-nums">
          {overBudget ? (
            <span className="font-medium text-danger">
              {t("contractCard.bar.over", { amount: countIn(used - total, unit) })}
            </span>
          ) : (
            t("contractCard.bar.left", { amount: countIn(left, unit) })
          )}
          {exhaustionMonth &&
            t.rich(ranOut ? "contractCard.bar.ranOut" : "contractCard.bar.runsOut", {
              month: formatYearMonth(exhaustionMonth, "MMM yyyy"),
              num: (chunks) => <span className="font-semibold text-foreground">{chunks}</span>,
            })}
        </p>
      </div>
      <div role="img" aria-label={label} className="flex flex-col gap-1.5">
        <div aria-hidden className="flex gap-1">
          {months.map((m) => {
            const width = blockDays(m)
            const fill = width ? Math.min(m.used / width, 1) : 0
            return (
              <span
                key={m.yearMonth}
                className={cn("h-2.5 min-w-1 rounded-[3px]", fill === 1 ? "bg-primary" : "bg-border")}
                style={{
                  flex: `${width} 1 0%`,
                  ...(fill > 0 && fill < 1 && {
                    background: `linear-gradient(90deg, hsl(var(--primary)) ${fill * 100}%, hsl(var(--border)) 0)`,
                  }),
                }}
              />
            )
          })}
        </div>
        {/* A label under each block from sm up; a phone has room for the two ends only. */}
        <div aria-hidden className="hidden gap-1 font-mono text-[11px] leading-4 text-muted-foreground sm:flex">
          {months.map((m) => {
            const strong = m.yearMonth === currentMonth || m.yearMonth === exhaustionMonth
            return (
              <span key={m.yearMonth} className={cn("min-w-1 truncate", strong && "font-semibold text-foreground")} style={{ flex: `${blockDays(m)} 1 0%` }}>
                {formatYearMonth(m.yearMonth, "MMM")}
                <br />
                {m.yearMonth === currentMonth ? t("contractCard.bar.ofNow", { used: q(m.used), planned: q(m.planned) }) : `${q(m.yearMonth < currentMonth ? m.used : m.planned)} ${short}`}
              </span>
            )
          })}
        </div>
        <div aria-hidden className="flex justify-between font-mono text-[11px] text-muted-foreground sm:hidden">
          <span>{formatYearMonth(first, "MMM yyyy")}</span>
          {last !== first && <span className="font-semibold text-foreground">{formatYearMonth(last, "MMM yyyy")}</span>}
        </div>
      </div>
      <p aria-hidden className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-subtle-foreground">
        <span className="inline-flex items-center gap-1.5">
          <span className="size-2.5 rounded-[2px] bg-primary" />
          {t("contractCard.bar.legendUsed")}
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="size-2.5 rounded-[2px] bg-border" />
          {t("contractCard.bar.legendPlanned")}
        </span>
        <span className="text-muted-foreground">
          <span className="max-sm:hidden">
            {t("contractCard.bar.range", { first: formatYearMonth(first, "MMM yyyy"), last: formatYearMonth(last, "MMM yyyy") })}
          </span>
          {t("contractCard.bar.blocks")}
          <span className="max-sm:hidden">{t("contractCard.bar.width", { noun })}</span>
        </span>
      </p>
    </div>
  )
}

interface ContractCardProps {
  engagement: Engagement
  /** The plan's burn-down: when its days run out. */
  burn: EngagementBurnDown | undefined
  /** Its newest verbale that states a light. A closed contract shows none. */
  health: Meeting | undefined
  /** Days used and planned month by month: only a page that reads the hours has them. */
  usage?: ContractUsage | null
  /** The current month's hours and the plan's next months, from the client page. */
  progress?: { line: BillingLine | undefined; planned: PlannedMonth[] }
  /** Ended months whose hours still wait for Use (hoursWaiting). */
  waiting?: ReturnType<typeof hoursWaiting>
  /** Only a contract with a collaborator on it: this quarter's margin and who used what. */
  margin?: ContractMargin
  actions: ContractActions
  /** With hours logged, Delete closes it instead: the menu says so. */
  hasHours?: boolean
}

/**
 * A contract (Client.dc): its name with its light, the days line, the days bar, and this month
 * against the plan. Log Time and Amend Contract in sight; Edit and Delete behind More.
 */
export function ContractCard({ engagement, burn, health, usage, progress, waiting = { plan: [], monthEnd: [] }, margin, hasHours, actions }: ContractCardProps) {
  const t = useTranslations()
  const titleId = useId()
  const more = useRef<HTMLButtonElement>(null)
  const currentMonth = format(new Date(), "yyyy-MM")
  const label = engagementLabel(engagement)
  const state = actions.status(engagement.id)
  const loading = (action: ContractAction) => state?.status === "loading" && state.action === action
  const lastDay = contractEndDate(engagement)
  const light = engagement.isActive && health?.health ? health : undefined
  // Worked past the budget, "runs out" is no longer news: the card says "over budget" instead.
  const exhaustionMonth = burn?.exhaustionMonth ?? null
  const runsOut = runOutMonth(usage, exhaustionMonth)
  const now = progress?.planned.find((p) => p.yearMonth === currentMonth)
  const upcoming = progress?.planned.filter((p) => p.yearMonth > currentMonth) ?? []
  const hours = progress?.line?.hours ?? 0
  const unit = contractUnit(engagement)
  const short = unitMark(unit)

  return (
    <ContentCard labelledBy={titleId} className="flex min-w-0 flex-col gap-4">
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-3">
        <div className="flex min-w-0 flex-col gap-1">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5">
            <h3 id={titleId} className="text-lg leading-snug font-semibold tracking-[-0.01em] [overflow-wrap:anywhere] sm:text-[19px]">
              <ContractLink id={engagement.id}>{label}</ContractLink>
            </h3>
            {!engagement.isActive && (
              <StatusPill>
                {lastDay ? t("contractCard.closedEnded", { date: formatDate(parseISO(lastDay), "d MMM yyyy") }) : t("contractCard.closed")}
              </StatusPill>
            )}
            {engagement.isActive && !isRunning(engagement, isoDate(new Date())) && <StatusPill>{t("contracts.state.ended")}</StatusPill>}
            {margin && <MarginPill margin={margin.total} quarter={margin.quarter} />}
            {light?.health && (
              <span title={t("contractCard.healthTitle", { date: formatMeetingDate(light.date) })}>
                <StatusPill tone={MEETING_HEALTH[light.health].tone}>
                  {t(`consulting.health.${light.health}`)} · {formatMeetingDate(light.date, "d MMM")}
                </StatusPill>
              </span>
            )}
          </div>
          <p className="text-sm text-subtle-foreground [overflow-wrap:anywhere]">{metaLine(t, engagement, exhaustionMonth, currentMonth, runsOut)}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {engagement.isActive && (
            <Button asChild variant="outline" size="lg" className="px-3.5">
              <Link href={logTimeHref(engagement)}>
                <Clock aria-hidden />
                {t("contractCard.logTime")}
              </Link>
            </Button>
          )}
          <Button
            variant="outline"
            size="lg"
            className="px-3.5"
            // Not disabled: a disabled button drops the keyboard focus to the page.
            aria-busy={loading("amend") || undefined}
            onClick={(ev) => actions.ask("amend", engagement, ev.currentTarget)}
          >
            {loading("amend") && <Loader2 aria-hidden className="animate-spin" />}
            {t("contractCard.amend")}
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                ref={more}
                variant="ghost"
                size="icon-lg"
                aria-label={t("contractCard.more", { name: label })}
                aria-busy={loading("edit") || loading("delete") || undefined}
              >
                {loading("edit") || loading("delete") ? <Loader2 aria-hidden className="animate-spin" /> : <MoreHorizontal aria-hidden />}
              </Button>
            </DropdownMenuTrigger>
            {/* The menu hands focus back to More while the hours load (or fail); a dialog that opens takes it, and gives it back to More. */}
            <DropdownMenuContent align="end">
              <DropdownMenuItem onSelect={() => actions.ask("edit", engagement, more.current)}>
                <Pencil aria-hidden /> {t("contractCard.edit")}
              </DropdownMenuItem>
              <DropdownMenuItem variant="destructive" onSelect={() => actions.ask("delete", engagement, more.current)}>
                <Trash2 aria-hidden /> {t(hasHours && engagement.isActive ? "contractCard.close" : "contractCard.deleteContract")}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      {usage && <DaysBar usage={usage} unit={unit} exhaustionMonth={runsOut} currentMonth={currentMonth} />}

      <HoursWaiting {...waiting} currentMonth={currentMonth} />

      {margin && <ContractMarginTable margin={margin} />}

      {progress && (progress.line || now || upcoming.length > 0) && (
        <div className="flex flex-col gap-1 border-t border-hairline pt-4 text-sm">
          {(progress.line || now) && (
            <p>
              {sentenceCase(
                t("contractCard.progress.line", { month: formatYearMonth(currentMonth, "MMMM"), hours }) +
                  (unit === "day" ? ` · ${decimal(hoursToDays(hours))} ${short}` : "") +
                  (now ? t("contractCard.progress.planned", { planned: inContractUnit(now.days, unit), mark: short }) : ""),
              )}
            </p>
          )}
          {upcoming.length > 0 && (
            <p className="text-subtle-foreground">
              {t("contractCard.progress.upcoming", {
                list: upcoming.map((p) => `${formatYearMonth(p.yearMonth, "MMM")} ${decimal(inContractUnit(p.days, unit))} ${short}`).join(" · "),
                amount: eurCents(upcoming.reduce((sum, p) => sum + p.value, 0)),
              })}
            </p>
          )}
        </div>
      )}

      {state?.status === "failed" && (
        <p role="alert" className="text-sm text-destructive">
          {t("contractCard.failed")}
        </p>
      )}
    </ContentCard>
  )
}
