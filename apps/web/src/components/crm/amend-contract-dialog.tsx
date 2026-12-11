"use client"

import { decimal, eurShort } from "@alter-ego/kernel/currency"
import { formatDate, formatYearMonth, isoDate } from "@alter-ego/kernel/dates"
import { Button } from "@alter-ego/ui/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@alter-ego/ui/ui/dialog"
import { Input } from "@alter-ego/ui/ui/input"
import { Label } from "@alter-ego/ui/ui/label"
import { addDays, parseISO } from "date-fns"
import { useTranslations } from "next-intl"
import { useId, useRef, useState, type ReactNode } from "react"

import { ConfirmDeleteDialog } from "@/components/confirm-delete-dialog"
import { computeBurnDown, monthsFrom, rateAt, toRevenueSources } from "@/lib/engagement-burndown"
import {
  amendContract,
  contractDays,
  contractUsage,
  contractEndDate,
  contractUnit,
  countIn,
  engagementLabel,
  fromContractUnit,
  inContractUnit,
  rateIn,
  runOutMonth,
  toContractUnit,
} from "@/lib/engagements"
import { amendmentEffects, monthRun } from "@/lib/invoices"
import { english, say, type Translator } from "@/lib/translate"

import type { Allocation, ContractAmendment, ContractUnit, Engagement, Invoice, Timecard, UpdateEngagementInput } from "@/types"

const HEADING = "text-xs font-medium uppercase tracking-wide text-muted-foreground"
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/
const mon = (ym: string) => formatYearMonth(ym, "MMM yyyy")
const day = (iso: string) => formatDate(parseISO(iso), "d MMM yyyy")

/** "€800/day · +40 days · until 31 Jan 2027 · Addendum 2": one history row, and a merge's before and after. Told in the contract's unit. */
export function amendmentTerms(a: ContractAmendment, unit: ContractUnit = "day", t: Translator = english): string {
  return [
    a.dailyRate !== null ? rateIn(a.dailyRate, unit) : null,
    a.addedDays !== null ? `+${countIn(a.addedDays, unit)}` : null,
    a.lastDay ? say(t)("amend.untilDay", { date: day(a.lastDay) }) : null,
    a.note,
  ]
    .filter(Boolean)
    .join(" · ")
}

interface Props {
  /** The contract to amend; null keeps the dialog closed. */
  engagement: Engagement | null
  clientName: string
  onOpenChange: (open: boolean) => void
  /** Every contract, allocation, invoice and timecard: amendmentEffects reads the client's billing and the walk. */
  engagements: Engagement[]
  allocations: Allocation[]
  invoices: Invoice[]
  timecards: Pick<Timecard, "engagementId" | "date" | "hours">[]
  isPending: boolean
  /** One updateEngagement with amendContract's changes; onSuccess after it lands. */
  onSubmit: (changes: UpdateEngagementInput, onSuccess: () => void) => void
  /** No DialogTrigger: the caller puts focus back on the button that opened it. */
  onCloseAutoFocus?: (event: Event) => void
}

/**
 * Same work, new terms from a month on: a new day rate, more days, a later end. The
 * rules and the preview's warnings are amend_contract's (amendContract, amendmentEffects), so the
 * app and chat refuse and warn alike; given the dialog's translator they say it in the dialog's words.
 */
export function AmendContractDialog({ engagement, onOpenChange, ...rest }: Props) {
  return (
    <Dialog open={!!engagement} onOpenChange={onOpenChange}>
      {/* Keyed: every opening starts from empty fields. */}
      {engagement && <AmendForm key={engagement.id} engagement={engagement} onOpenChange={onOpenChange} {...rest} />}
    </Dialog>
  )
}

function Field({ label, help, children }: { label: string; help: ReactNode; children: (ids: { id: string; describedBy: string }) => ReactNode }) {
  const id = useId()
  return (
    <div className="grid gap-1.5 sm:grid-cols-[9rem_1fr] sm:gap-x-4">
      <Label htmlFor={id} className="sm:pt-2.5">
        {label}
      </Label>
      <div className="min-w-0 space-y-1.5">
        {children({ id, describedBy: `${id}-help` })}
        <p id={`${id}-help`} className="text-[0.8rem] text-muted-foreground">
          {help}
        </p>
      </div>
    </div>
  )
}

function AmendForm({
  engagement: e,
  clientName,
  onOpenChange,
  engagements,
  allocations,
  invoices,
  timecards,
  isPending,
  onSubmit,
  onCloseAutoFocus,
}: Omit<Props, "engagement"> & { engagement: Engagement }) {
  const t = useTranslations()
  const today = isoDate(new Date())
  const currentMonth = today.slice(0, 7)
  const nextMonth = monthsFrom(currentMonth, 2)[1]
  const ids = useId()
  // null: never touched, so From shows the default. "": cleared, the default again with the field left empty to retype.
  const [from, setFrom] = useState<string | null>(null)
  const [rate, setRate] = useState("")
  const [days, setDays] = useState("")
  const [lastDay, setLastDay] = useState("")
  const [note, setNote] = useState("")
  const [removing, setRemoving] = useState<ContractAmendment | null>(null)
  // No trigger for the Remove confirm either: its row's button on Cancel, the History heading once the row is gone.
  const removeFocus = useRef<HTMLElement | null>(null)
  const historyHeading = useRef<HTMLHeadingElement>(null)

  const list = e.amendments ?? []
  const end = contractEndDate(e)
  const afterEnd = end ? monthsFrom(end.slice(0, 7), 2)[1] : null
  // Next month, or the start of a contract not begun yet: amendContract refuses any month before it.
  const firstMonth = e.startMonth && e.startMonth > nextMonth ? e.startMonth : nextMonth
  const timeAndMaterials = e.contractedDays === null
  const unit = contractUnit(e)
  // Typed in the contract's unit, written in days.
  const shownRate = (dailyRate: number) => toContractUnit({ dailyRate, contractedDays: null, defaultDaysPerMonth: 0, unit }).rate
  const num = (s: string) => (s.trim() === "" ? undefined : Number(s))
  const typedRate = num(rate)
  const typedDays = num(days)
  const input = {
    // With only a new end, amendContract's own default: the renewal starts after the current end.
    from: from || (lastDay ? undefined : firstMonth),
    dailyRate: typedRate === undefined ? undefined : fromContractUnit({ unit, rate: typedRate, contracted: null, perMonth: 0 }).dailyRate,
    addDays: timeAndMaterials || typedDays === undefined ? undefined : fromContractUnit({ unit, rate: 1, contracted: typedDays, perMonth: 0 }).contractedDays!,
    lastDay: end && lastDay ? lastDay : undefined,
    note: note.trim() || undefined,
  }
  const empty = input.dailyRate === undefined && input.addDays === undefined && input.lastDay === undefined
  const context = { today, allocations, t }
  const result = empty ? null : amendContract(e, input, context)
  const ok = result && "changes" in result ? result : null
  // Only a whole month is shown in words: a browser without a month picker hands over what is typed so far.
  const shownFrom =
    ok?.entry?.from ?? (input.from && MONTH.test(input.from) ? input.from : lastDay && afterEnd ? afterEnd : firstMonth)
  const followsEnd = !from && !!lastDay && !!ok?.entry
  // A rate or days typed pins From where it shows, so a New End Date typed next never moves them.
  const pinFrom = () => {
    if (from === null) setFrom(shownFrom)
  }

  const effectsOf = (after: Engagement, at: string) =>
    amendmentEffects({ before: e, after, from: at, engagements, allocations, timecards, invoices, today, t })
  const after = ok ? { ...e, ...ok.changes } : null
  const effects = ok?.entry && after ? effectsOf(after, ok.entry.from) : null
  const repriced = effects?.invoicedRepriced ?? []
  const lastRepriced = repriced.at(-1)?.yearMonth
  // The outcome in one sentence, beside the button that confirms it: amendmentEffects' lines carry the detail.
  const repricedTotal = Math.round(repriced.reduce((sum, r) => sum + r.delta, 0) * 100) / 100
  const summary = lastRepriced
    ? t("amend.summary", {
        run: monthRun(repriced.map((r) => r.yearMonth)),
        dir: repricedTotal === 0 ? "zero" : repricedTotal > 0 ? "more" : "less",
        amount: eurShort(Math.abs(repricedTotal)),
      })
    : null

  // The live preview: the amended contract through the resolver the Clients row and the Plan use.
  let preview = ""
  if (ok?.entry && after) {
    const burn = computeBurnDown({
      sources: toRevenueSources({ engagements: [after], opportunities: [], clients: [], scenario: "committed" }),
      allocations,
      fromMonth: currentMonth,
      months: 36,
    })[0]
    const total = contractDays(after)
    const usage = contractUsage({ engagement: after, timecards, cells: [], today })
    const runOut = runOutMonth(usage, burn?.exhaustionMonth ?? null)
    const lastNow = contractEndDate(after)
    preview = [
      t("amend.preview.from", { month: mon(ok.entry.from), rate: rateIn(rateAt(after, ok.entry.from), unit) }),
      total === null
        ? t("amend.tm")
        : `${countIn(total, unit)}${total !== after.contractedDays ? ` (${inContractUnit(after.contractedDays ?? 0, unit)} + ${inContractUnit(total - (after.contractedDays ?? 0), unit)})` : ""}`,
      // Used stays what it is: an amendment moves the budget, not the hours. Past it, nothing runs out.
      runOut && t(runOut < currentMonth ? "amend.preview.ranOut" : "amend.preview.runsOut", { month: mon(runOut) }),
      lastNow && t("amend.preview.ends", { date: day(lastNow) }),
    ]
      .filter(Boolean)
      .join(" · ")
  }

  const removal = removing ? amendContract(e, { from: removing.from, remove: true }, context) : null
  const removalOk = removal && "changes" in removal ? removal : null
  const afterRemoval = removalOk ? { ...e, ...removalOk.changes } : null
  const removalEffects = afterRemoval && removing ? effectsOf(afterRemoval, removing.from) : null
  const endBack = afterRemoval && removalOk?.changes.endDate !== undefined ? contractEndDate(afterRemoval) : null
  const refused = removing && removal && "error" in removal ? removal.error : null

  const signedEnd = list.find((a) => a.lastDay)?.lastDayBefore ?? end
  const signed = [
    rateIn(e.dailyRate, unit),
    e.contractedDays === null ? t("amend.tm") : countIn(e.contractedDays, unit),
    e.startMonth && t("amend.fromMonth", { month: mon(e.startMonth) }),
    signedEnd && t("amend.untilDay", { date: day(signedEnd) }),
  ]
    .filter(Boolean)
    .join(" · ")

  return (
    <DialogContent size="lg" className="gap-5" onCloseAutoFocus={onCloseAutoFocus}>
      <DialogHeader className="pr-6 text-left">
        <DialogTitle>{t("amend.title")}</DialogTitle>
        <DialogDescription>
          {t("amend.description", { client: clientName, name: engagementLabel(e), unit })}
        </DialogDescription>
      </DialogHeader>

      <section aria-label={t("amend.history")} className="space-y-1.5">
        <h3 ref={historyHeading} tabIndex={-1} className={HEADING}>
          {t("amend.history")}
        </h3>
        <ol className="divide-y rounded-md border text-sm">
          <li className="px-3 py-2">
            <span className="font-medium">{t("amend.signed")}</span> <span className="text-muted-foreground">· {signed}</span>
          </li>
          {list.map((a) => (
            <li key={a.from} className="flex items-center justify-between gap-2 py-1 pl-3 pr-1">
              <span className="min-w-0 py-1">
                <span className="font-medium">{mon(a.from)}</span>{" "}
                <span className="text-muted-foreground">· {amendmentTerms(a, unit, t)}</span>
              </span>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="shrink-0"
                aria-label={t("amend.removeName", { month: mon(a.from) })}
                // Off while a write lands: the list it would rewrite is the one before it.
                disabled={isPending}
                onClick={(ev) => {
                  removeFocus.current = ev.currentTarget
                  setRemoving(a)
                }}
              >
                {t("amend.removeRow")}
              </Button>
            </li>
          ))}
        </ol>
        {list.length === 0 && <p className="text-[0.8rem] text-muted-foreground">{t("amend.none")}</p>}
      </section>

      <form
        noValidate
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault()
          if (ok) onSubmit(ok.changes, () => onOpenChange(false))
        }}
      >
        <h3 className={HEADING}>{t("amend.new")}</h3>
        <Field
          label={t("amend.from")}
          help={
            t("amend.fromHelp", { month: mon(shownFrom) }) +
            (followsEnd ? t("amend.fromFollows", { month: mon(shownFrom), afterEnd: shownFrom === afterEnd ? "yes" : "no" }) : "")
          }
        >
          {({ id, describedBy }) => (
            <Input
              id={id}
              aria-describedby={describedBy}
              type="month"
              // First, not a history row's Remove: Radix would focus that.
              autoFocus
              className="w-44"
              min={e.startMonth ?? undefined}
              value={from ?? shownFrom}
              onChange={(ev) => setFrom(ev.target.value)}
            />
          )}
        </Field>
        <Field
          label={t("amend.rate", { unit })}
          help={t("amend.rateHelp", { rate: rateIn(rateAt(e, shownFrom), unit), month: mon(shownFrom) })}
        >
          {({ id, describedBy }) => (
            <Input
              id={id}
              aria-describedby={describedBy}
              type="number"
              inputMode="decimal"
              min="0"
              step="0.01"
              className="w-44"
              placeholder={decimal(shownRate(rateAt(e, shownFrom)))}
              value={rate}
              onChange={(ev) => {
                pinFrom()
                setRate(ev.target.value)
              }}
            />
          )}
        </Field>
        <Field
          label={t("amend.add", { unit })}
          help={
            timeAndMaterials
              ? t("amend.addTm")
              : t("amend.addHelp", { count: countIn(contractDays(e) ?? 0, unit), month: mon(shownFrom) }) +
                (end && !lastDay ? t("amend.addFit", { date: day(end) }) : "")
          }
        >
          {({ id, describedBy }) => (
            <Input
              id={id}
              aria-describedby={describedBy}
              type="number"
              inputMode="decimal"
              min="0"
              step="0.5"
              className="w-44"
              disabled={timeAndMaterials}
              placeholder={timeAndMaterials ? undefined : t("amend.addPlaceholder", { unit })}
              value={timeAndMaterials ? "" : days}
              onChange={(ev) => {
                pinFrom()
                setDays(ev.target.value)
              }}
            />
          )}
        </Field>
        <Field
          label={t("amend.end")}
          help={end ? t("amend.endHelp", { date: day(end) }) : t("amend.endNone")}
        >
          {({ id, describedBy }) => (
            <Input
              id={id}
              aria-describedby={describedBy}
              type="date"
              className="w-44"
              disabled={!end}
              min={end ? isoDate(addDays(parseISO(end), 1)) : undefined}
              value={end ? lastDay : ""}
              onChange={(ev) => setLastDay(ev.target.value)}
            />
          )}
        </Field>
        <Field label={t("amend.note")} help={t("amend.noteHelp")}>
          {({ id, describedBy }) => (
            <Input
              id={id}
              aria-describedby={describedBy}
              maxLength={200}
              placeholder={t("amend.notePlaceholder")}
              value={note}
              onChange={(ev) => setNote(ev.target.value)}
            />
          )}
        </Field>

        <div aria-live="polite" className="space-y-1 rounded-md border bg-muted/40 px-3 py-2 text-sm">
          {empty ? (
            <p className="text-muted-foreground">{t("amend.empty", { unit })}</p>
          ) : result && "error" in result ? (
            <p role="alert" className="text-destructive">
              {result.error}
            </p>
          ) : (
            <>
              <p className="font-medium">{preview}</p>
              {ok?.before && ok.entry && (
                <p className="text-[0.8rem] text-muted-foreground">
                  {t("amend.reads", { month: mon(ok.entry.from), now: amendmentTerms(ok.entry, unit, t), was: amendmentTerms(ok.before, unit, t) })}
                </p>
              )}
              {ok?.changes.isActive && <p className="text-[0.8rem] text-muted-foreground">{t("amend.reopened")}</p>}
            </>
          )}
        </div>

        {effects && effects.warnings.length > 0 && (
          <ul
            id={`${ids}-warnings`}
            className="space-y-1.5 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-[0.8rem] text-amber-800 dark:border-amber-500/40 dark:bg-amber-950/40 dark:text-amber-300"
          >
            {effects.warnings.map((w) => (
              <li key={w}>{w}</li>
            ))}
            {lastRepriced && (
              <li className="font-medium">{t("amend.leaveAlone", { month: mon(monthsFrom(lastRepriced, 2)[1]) })}</li>
            )}
          </ul>
        )}

        {/* Pinned to the bottom with its question: on a phone the € outcome is read before the click. */}
        <div className="sticky -bottom-6 -mx-6 -mb-6 space-y-3 border-t bg-background px-6 py-4">
          {summary && (
            <p id={`${ids}-summary`} className="text-[0.8rem] font-medium text-amber-800 dark:text-amber-300">
              {summary}
            </p>
          )}
          {/* Not DialogFooter: this wrapper already pins the row and its summary. */}
          <div className="flex flex-wrap justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              {t("consulting.common.cancel")}
            </Button>
            {/* The label is the confirmation: an invoiced month's price moves only on this click. */}
            <Button
              type="submit"
              disabled={!ok || isPending}
              aria-describedby={summary ? `${ids}-summary ${ids}-warnings` : undefined}
            >
              {isPending ? t("consulting.common.saving") : lastRepriced ? t("amend.saveReprice") : t("amend.save")}
            </Button>
          </div>
        </div>
      </form>

      <ConfirmDeleteDialog
        open={!!removing}
        onOpenChange={(open) => !open && setRemoving(null)}
        title={refused && removing ? t("amend.cantRemove", { month: mon(removing.from) }) : t("amend.removeTitle")}
        description={
          !removing || !afterRemoval
            ? (refused ?? "")
            : [
                t("amend.remove.removes", { month: mon(removing.from), terms: amendmentTerms(removing, unit, t) }),
                removing.dailyRate !== null
                  ? t("amend.remove.rate", { month: mon(removing.from), rate: rateIn(rateAt(afterRemoval, removing.from), unit) })
                  : null,
                endBack ? t("amend.remove.end", { date: day(endBack) }) : null,
                removalEffects?.invoicedRepriced.length ? null : t("amend.remove.noChange"),
                ...(removalEffects?.warnings ?? []),
              ]
                .filter(Boolean)
                .join(" ")
        }
        isPending={isPending}
        confirmLabel={t("amend.removeTitle")}
        pendingLabel={t("amend.removing")}
        cancelLabel={refused ? t("amend.ok") : t("consulting.common.cancel")}
        onCloseAutoFocus={(ev) => {
          ev.preventDefault()
          removeFocus.current?.focus()
        }}
        onConfirm={
          removalOk
            ? () => {
                removeFocus.current = historyHeading.current
                onSubmit(removalOk.changes, () => setRemoving(null))
              }
            : undefined
        }
      />
    </DialogContent>
  )
}
