"use client"

import { onlyChanged, same } from "@alter-ego/kernel/changes"
import { eurShort } from "@alter-ego/kernel/currency"
import { formatDate, formatYearMonth, isoDate, parseYearMonth } from "@alter-ego/kernel/dates"
import { SegmentedButtons } from "@alter-ego/ui/page/segmented-buttons"
import { Button } from "@alter-ego/ui/ui/button"
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@alter-ego/ui/ui/dialog"
import { Form, FormControl, FormDescription, FormField, FormItem, FormLabel, FormMessage } from "@alter-ego/ui/ui/form"
import { Input } from "@alter-ego/ui/ui/input"
import { Label } from "@alter-ego/ui/ui/label"
import { Switch } from "@alter-ego/ui/ui/switch"
import { Textarea } from "@alter-ego/ui/ui/textarea"
import { cn } from "@alter-ego/ui/utils"
import { zodResolver } from "@hookform/resolvers/zod"
import { addMonths, differenceInCalendarMonths, format, parseISO } from "date-fns"
import { useTranslations } from "next-intl"
import { useEffect, useId, useMemo, useRef, useState } from "react"
import { type Resolver, useForm, useWatch } from "react-hook-form"

import { ClientCombobox } from "@/components/crm/client-combobox"
import { useAsOpened } from "@/hooks/use-as-opened"
import {
  type ContractValues as FormValues,
  editRefusal,
  fieldsOf,
  leftAfter,
  leftKey,
  refuses,
  storedEndSentence,
} from "@/lib/contract-edit"
import { repriceWarnings } from "@/lib/contract-page"
import { useCrmMessages } from "@/lib/crm-messages"
import {
  closingEndDate,
  contractDays,
  contractEndDate,
  endBeforeAmendmentError,
  endFields,
  fromContractUnit,
  inContractUnit,
  rateSteps,
  toContractUnit,
  unitNoun,
} from "@/lib/engagements"
import { engagementSchemas } from "@/types/schemas"

import type { Allocation, Client, Engagement, Timecard } from "@/types"

/**
 * What the form holds and shows is in the contract's unit (€/h and hours on an hourly one);
 * what it stores is days. The resolver turns the one into the other, so onSubmit gets days.
 */
type Terms = Pick<FormValues, "unit" | "dailyRate" | "contractedDays" | "defaultDaysPerMonth">
const toStored = <T extends Terms>(v: T): T => {
  const c = fromContractUnit({ unit: v.unit, rate: v.dailyRate, contracted: v.contractedDays ?? null, perMonth: v.defaultDaysPerMonth })
  return { ...v, ...c, contractedDays: v.contractedDays === undefined ? undefined : c.contractedDays }
}
const toShown = <T extends Terms>(v: T): T => {
  const c = toContractUnit({ ...v, contractedDays: v.contractedDays ?? null })
  return { ...v, dailyRate: c.rate, defaultDaysPerMonth: c.perMonth, contractedDays: v.contractedDays === undefined ? undefined : c.contracted }
}

const EMPTY: FormValues = {
  clientId: "",
  name: null,
  opportunityId: null,
  unit: "day",
  dailyRate: 500,
  vatApplicable: true,
  contractedDays: null,
  defaultDaysPerMonth: 10,
  startMonth: null,
  notes: null,
}

/** `stillOpen` is asked once everything is read: a window closed meanwhile writes nothing. */
export type SaveEdit = (stored: Engagement, stillOpen: () => boolean) => Promise<Partial<FormValues> | null>

interface Props {
  open: boolean
  onOpenChange: (open: boolean) => void
  engagement?: Engagement | null
  /** Every allocation: the dialog warns about this contract's days stored past its end. */
  allocations?: Allocation[]
  /** Every timecard: the dialog warns about this contract's hours logged past its end. */
  timecards?: Timecard[]
  /** Prefill for a contract being created from a won opportunity. */
  prefill?: Partial<FormValues> | null
  /** Opens with Active already on, as the switch would leave it: nothing is written until Save. */
  reopen?: boolean
  clients: Client[]
  onCreateClient: (name: string) => Promise<string>
  /**
   * `save`, on an edit: the fields that differ from those the dialog opened with, checked on the
   * contract as it is stored at this moment. It resolves to what to write, or null.
   */
  onSubmit: (values: FormValues, save?: SaveEdit) => void
  /** Reads the hours and the plan again, for an edit that is checked on them; throws when one is refused. */
  onReread?: (want: { hours: boolean; plan: boolean }) => Promise<{ timecards: Timecard[]; allocations: Allocation[] }>
  isPending: boolean
  /** No DialogTrigger: the caller puts focus back on the button that opened it. */
  onCloseAutoFocus?: (event: Event) => void
}

export function EngagementFormDialog({
  open,
  onOpenChange,
  engagement: current,
  allocations = [],
  timecards = [],
  prefill,
  reopen = false,
  clients,
  onCreateClient,
  onSubmit,
  onReread,
  isPending,
  onCloseAutoFocus,
}: Props) {
  const t = useTranslations()
  const messages = useCrmMessages()
  const schemas = useMemo(() => engagementSchemas(messages), [messages])
  const asOpened = useAsOpened(open, current)
  // A save that wrote nothing moves the window onto the contract as stored; the form keeps what was typed.
  const [moved, setMoved] = useState<Engagement | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  if (!open && (moved || notice)) {
    setMoved(null)
    setNotice(null)
  }
  const engagement = moved ?? asOpened
  const isEditing = !!engagement
  const unitLabelId = useId()
  const isConversion = !isEditing && !!prefill?.opportunityId
  // The update schema keeps isActive, which the create schema would strip on the way
  // out. The cast: TS cannot infer one resolver type from a union of two schemas.
  const stored = zodResolver(isEditing ? schemas.update : schemas.create) as Resolver<FormValues>
  const form = useForm<FormValues>({
    resolver: (values, context, options) => stored(toStored(values), context, options),
    defaultValues: EMPTY,
  })
  const unit = useWatch({ control: form.control, name: "unit" }) ?? "day"
  const hourly = unit === "hour"
  const noun = unitNoun(unit)
  const isActive = useWatch({ control: form.control, name: "isActive" }) ?? true
  const endMonth = useWatch({ control: form.control, name: "endMonth" })
  const endDate = useWatch({ control: form.control, name: "endDate" })
  const startMonth = useWatch({ control: form.control, name: "startMonth" })
  const dailyRate = useWatch({ control: form.control, name: "dailyRate" })
  const vatApplicable = useWatch({ control: form.control, name: "vatApplicable" })
  const contractedDays = useWatch({ control: form.control, name: "contractedDays" }) ?? null
  const daysPerMonth = useWatch({ control: form.control, name: "defaultDaysPerMonth" })
  const today = isoDate(new Date())
  // A day typed in End date stays; one the Active switch or Reopen wrote is worked out again.
  const typedEnd = useRef(false)
  // Saving disables the fields, and a disabled one loses the focus: where it goes once that is over.
  const focusAfter = useRef<{ focus: () => void } | null>(null)
  const formRef = useRef<HTMLFormElement>(null)
  // Closing a contract that has not started leaves it with no end: any month would bill.
  const notStarted = !!startMonth && startMonth > today.slice(0, 7)
  const end = contractEndDate({ endMonth: endMonth ?? null, endDate: endDate ?? null })
  const left = engagement ? leftAfter(engagement.id, end, !isActive, timecards, allocations) : { hours: [], days: [] }
  const { days: afterEnd, hours: hoursAfterEnd } = left

  // Owner decision (2026-10-07), as update_engagement: once hours exist the signed rate is what
  // invoiced months were priced at, so a new one is an amendment from a month on.
  const rateLocked = !!engagement && timecards.some((c) => c.engagementId === engagement.id)
  const amendments = engagement?.amendments ?? []
  const addedDays = contractDays({ contractedDays: 0, amendments }) ?? 0
  const addedShown = inContractUnit(addedDays, unit)
  const mon = (ym: string) => formatYearMonth(ym, "MMM yyyy")
  // Refused, as Close and update_engagement refuse it: by the amendments the list has now, against the
  // list's own end while the window's is untouched, or a contract chat extended would be warned about.
  const endLeft = !!engagement && end === contractEndDate(engagement) && isActive === engagement.isActive
  const endsBeforeError = endBeforeAmendmentError(current ?? { amendments }, (endLeft ? current?.endMonth : endMonth) ?? null, "app", t)
  // Against the values the form opened with: before the reset lands they equal the empty form's, so nothing flashes.
  const opened = form.formState.defaultValues
  const repriceList = engagement
    ? repriceWarnings(
        {
          engagement,
          before: { ...opened, contractedDays: opened?.contractedDays },
          after: { dailyRate, vatApplicable, defaultDaysPerMonth: daysPerMonth, contractedDays, startMonth, endMonth },
          allocations,
          currentMonth: today.slice(0, 7),
        },
        t,
      )
    : []

  /** The stored contract as the form compares with it: one the schema refuses is compared as it is. */
  function openingOf(e: Engagement): FormValues {
    const opening = toStored(toShown(fieldsOf(e)))
    return (schemas.update.safeParse(opening).data ?? opening) as FormValues
  }

  /**
   * Moves the window onto `stored`: a field left alone takes what it holds now, one typed here stays, and
   * what refuses the edit shows under its field. Answers whether something still does.
   */
  async function showStored(stored: Engagement, changed: Partial<FormValues>, why: ReturnType<typeof editRefusal>) {
    const shown = form.getValues()
    // It goes along with a typed end (onlyChanged's group), which is not a wish to reopen what chat closed.
    const activeTouched = shown.isActive !== engagement!.isActive
    setMoved(stored)
    // Reset, then typed over: the defaults stay the stored values, which the repricing warnings compare with.
    form.reset(toShown(fieldsOf(stored)), { keepIsSubmitted: true })
    for (const key of Object.keys(changed) as (keyof FormValues)[]) {
      // A locked rate shows the signed one, whatever was typed.
      if (key === "dailyRate" && why.rateLocked) continue
      if (key === "isActive" && !activeTouched) continue
      form.setValue(key, shown[key])
    }
    // An end nobody typed came from the switch or Reopen: worked out again on the stored contract.
    if ("endMonth" in changed && !typedEnd.current) setEnd(endOn(shown.isActive!, stored, form.getValues("startMonth")))
    const valid = await form.trigger()
    if (why.uncapped) form.setError("contractedDays", { message: why.uncapped })
    const stranded = endBeforeAmendmentError(stored, form.getValues("endMonth") ?? null, "app", t)
    if (stranded) focusAfter.current = { focus: () => form.setFocus("endDate") }
    return !valid || !!why.uncapped || !!stranded
  }

  function saveOnStored(changed: Partial<FormValues>): SaveEdit {
    const base = engagement!
    // endMonth is there whenever any of the three is (onlyChanged's group).
    const endTyped = "endMonth" in changed
    const lastDayOf = (v: FormValues) => contractEndDate({ endMonth: v.endMonth ?? null, endDate: v.endDate ?? null })
    const leftBy = (v: FormValues, hours: Timecard[], plan: Allocation[]) =>
      leftKey(leftAfter(base.id, lastDayOf(v), v.isActive === false, hours, plan))
    const three = (v: Partial<FormValues>) => [v.endMonth ?? null, v.endDate ?? null, v.isActive]

    return async (stored, stillOpen) => {
      const read = await onReread!({ hours: endTyped || changed.dailyRate !== undefined, plan: endTyped })
      if (!stillOpen()) return null
      const now = fieldsOf(stored)
      const next = { ...now, ...changed }
      const why = editRefusal(stored, changed, read.timecards, messages, t)
      // Someone else's end or close, which this edit would take back without having shown it.
      const overwrites = endTyped && !same(three(now), three(fieldsOf(base))) && !same(three(now), three(next))
      const leftChanged = endTyped && leftBy(next, timecards, allocations) !== leftBy(next, read.timecards, read.allocations)
      // The client goes on every save, since saving again is what finishes a journal move that failed
      // (updateEngagement). Left alone, it is the contract's client as it is now, never the one opened with.
      if (!refuses(why) && !overwrites && !leftChanged) return { ...changed, clientId: changed.clientId ?? stored.clientId }

      const stillRefused = await showStored(stored, changed, why)
      setNotice(
        [
          why.rateLocked ? t("contractForm.rateLockedMeanwhile") : refuses(why) || overwrites ? t("amend.changed") : t("contractForm.lateChanged"),
          overwrites && storedEndSentence(stored, t),
          !stillRefused && t("solutionPage.road.saveAgain"),
        ].filter(Boolean).join(" "),
      )
      return null
    }
  }

  function submit(values: FormValues) {
    setNotice(null)
    // Locked, the field shows the signed rate whatever was typed before hours arrived: that is what is sent.
    const input = rateLocked && engagement ? { ...values, dailyRate: engagement.dailyRate } : values
    if (!engagement) {
      focusAfter.current = document.activeElement as HTMLElement
      return onSubmit(input)
    }
    // Compared with the stored contract, not with the form's opening values: Reopen opens already changed.
    // A stored contract the schema refuses is compared as it is: what was corrected must still be written.
    // Contradiction: closed with an end to come, or open past a closed one. The start travels alone.
    const changed = onlyChanged(openingOf(engagement), input, [["endMonth", "endDate", "isActive"]])
    if (rateLocked) delete changed.dailyRate
    // On the contract as the list has it now: what refused the last save may be gone since.
    const why = editRefusal(current ?? engagement, changed, timecards, messages, t)
    if (why.uncapped) return form.setError("contractedDays", { message: why.uncapped })
    if (why.stranded) return form.setFocus("endDate")
    focusAfter.current = document.activeElement as HTMLElement
    onSubmit(input, saveOnStored(changed))
  }

  function setEnd(fields: Pick<Engagement, "endMonth" | "endDate">) {
    form.setValue("endMonth", fields.endMonth)
    form.setValue("endDate", fields.endDate)
  }

  // Switching back to how the contract was when the dialog opened restores its end,
  // so off-and-on cannot wipe a planned end. A real change computes one: closing ends
  // today, never moves an end already past (closingEndDate), and reopening clears it.
  function endOn(on: boolean, of = engagement, start = startMonth): Pick<Engagement, "endMonth" | "endDate"> {
    if (!of || on === of.isActive) {
      return { endMonth: of?.endMonth ?? null, endDate: of?.endDate ?? null }
    }
    if (on) return endFields(null)
    return endFields(
      closingEndDate({ startMonth: start ?? null, endMonth: of.endMonth, endDate: of.endDate }, today),
    )
  }

  // On the contract as opened: a newer one taken by a save keeps what was typed (showStored).
  useEffect(() => {
    if (!open) return
    typedEnd.current = false
    focusAfter.current = null
    form.reset(
      toShown(
        asOpened
          ? { ...fieldsOf(asOpened), ...(reopen && { isActive: true, ...endFields(null) }) }
          : // This month unless prefilled: a contract with no start plans days in past months.
            { ...EMPTY, startMonth: format(new Date(), "yyyy-MM"), ...prefill, unit: prefill?.unit ?? "day" },
      ),
    )
  }, [open, asOpened, prefill, reopen, form])

  useEffect(() => {
    if (isPending || !open) return
    const refused = formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')
    if (focusAfter.current) (refused ?? focusAfter.current).focus()
    focusAfter.current = null
  }, [isPending, open])

  // A message about the last click does not outlive the next change.
  useEffect(() => {
    return form.subscribe({ formState: { values: true }, callback: () => setNotice(null) })
  }, [form])

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="sm" onCloseAutoFocus={onCloseAutoFocus}>
        <DialogHeader>
          <DialogTitle>
            {isEditing ? t("contractForm.titleEdit") : isConversion ? t("contractForm.titleCreate") : t("contractForm.titleNew")}
          </DialogTitle>
          <DialogDescription>
            {isConversion
              ? t("contractForm.descConversion", { noun })
              : isEditing
                ? t("contractForm.descEdit")
                : t("contractForm.descNew", { unit })}
          </DialogDescription>
        </DialogHeader>
        <Form {...form}>
          <form ref={formRef} onSubmit={(e) => void form.handleSubmit(submit)(e)} className="space-y-4">
            {/* Nothing can be typed while it saves: it would be dropped, or mixed with what is stored. */}
            <fieldset disabled={isPending} className="min-w-0 space-y-4">
              <FormField
                control={form.control}
                name="clientId"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t("consulting.common.client")}</FormLabel>
                    <FormControl>
                      <ClientCombobox
                        clients={clients}
                        value={field.value || null}
                        onChange={field.onChange}
                        onCreate={onCreateClient}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="name"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t("contractForm.name")}</FormLabel>
                    <FormControl>
                      <Input
                        placeholder={t("contractForm.namePlaceholder")}
                        maxLength={120}
                        value={field.value ?? ""}
                        onChange={(e) => field.onChange(e.target.value.trim() === "" ? null : e.target.value)}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              {/* Chosen when the contract is created: it follows the deal on a conversion, and an existing
                  contract stays in its unit (converting one would reprice its hours and invoices). */}
              {!isEditing && !isConversion && (
                <div className="space-y-2">
                  <Label id={unitLabelId}>{t("pipeline.form.unit")}</Label>
                  <div>
                    <SegmentedButtons
                      aria-labelledby={unitLabelId}
                      value={unit}
                      options={[
                        { value: "hour", label: t("pipeline.form.hours") },
                        { value: "day", label: t("pipeline.form.days") },
                      ]}
                      onChange={(next) => {
                        // The numbers change with the unit, not their meaning: €500/day, 10 days is €62.5/h, 80 h.
                        const c = fromContractUnit({ unit, rate: dailyRate, contracted: contractedDays, perMonth: daysPerMonth })
                        const shown = toShown({ unit: next, dailyRate: c.dailyRate, contractedDays: c.contractedDays, defaultDaysPerMonth: c.defaultDaysPerMonth })
                        form.setValue("unit", next)
                        form.setValue("dailyRate", shown.dailyRate)
                        form.setValue("defaultDaysPerMonth", shown.defaultDaysPerMonth)
                        form.setValue("contractedDays", shown.contractedDays)
                      }}
                    />
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <FormField
                  control={form.control}
                  name="dailyRate"
                  render={({ field }) => (
                    <FormItem className={cn(rateLocked && "sm:col-span-2")}>
                      <FormLabel>{hourly ? t("pipeline.form.hourlyRate") : t("pipeline.form.dayRate")}</FormLabel>
                      <FormControl>
                        {rateLocked && engagement ? (
                          <Input readOnly className="bg-muted/40" value={t("contractForm.signedRate", { unit, rate: eurShort(toContractUnit(engagement).rate) })} />
                        ) : (
                          <Input
                            type="number"
                            min="0"
                            step="0.01"
                            {...field}
                            onChange={(e) => field.onChange(e.target.valueAsNumber || 0)}
                          />
                        )}
                      </FormControl>
                      {rateLocked && (
                        // The amended rates as text, not in the input: on a phone they would be cut off.
                        <FormDescription>
                          {rateSteps(amendments).length > 0 &&
                            t("contractForm.amended", {
                              list: rateSteps(amendments)
                                .map((r) => t("contractCard.meta.rateFrom", { rate: eurShort(toContractUnit({ ...r, unit, contractedDays: null, defaultDaysPerMonth: 0 }).rate), month: mon(r.from) }))
                                .join(" · "),
                            })}
                          {t("contractForm.lockedHelp")}
                        </FormDescription>
                      )}
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="defaultDaysPerMonth"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{hourly ? t("pipeline.form.hoursMonth") : t("pipeline.form.daysMonth")}</FormLabel>
                      <FormControl>
                        <Input
                          type="number"
                          min="0"
                          max={hourly ? 31 * 8 : 31}
                          step="0.5"
                          {...field}
                          onChange={(e) => field.onChange(e.target.valueAsNumber || 0)}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <FormField
                  control={form.control}
                  name="contractedDays"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{isEditing ? t("contractForm.signedLabel", { unit }) : t("contractForm.contractedLabel", { unit })}</FormLabel>
                      <FormControl>
                        <Input
                          type="number"
                          min="1"
                          placeholder={t("contractForm.contractedPlaceholder")}
                          value={field.value ?? ""}
                          onChange={(e) => field.onChange(e.target.valueAsNumber || null)}
                        />
                      </FormControl>
                      {addedDays > 0 && (
                        <FormDescription>
                          {t("contractForm.fromAmendments", { added: addedShown, total: field.value != null ? String(field.value + addedShown) : "none" })}
                        </FormDescription>
                      )}
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="startMonth"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{t("contractForm.start")}</FormLabel>
                      <FormControl>
                        <Input
                          type="month"
                          value={field.value ?? ""}
                          onChange={(e) => {
                            const next = e.target.value || null
                            // A conversion's End follows its Start while it still spans the deal's
                            // duration, as convert_to_engagement recomputes it from a new start (#154).
                            // Only while it is a month: a day typed in End date is the user's.
                            if (isConversion && !endDate && prefill?.startMonth && prefill.endMonth && field.value && next) {
                              const span = differenceInCalendarMonths(parseYearMonth(prefill.endMonth), parseYearMonth(prefill.startMonth))
                              const endFor = (start: string) => format(addMonths(parseYearMonth(start), span), "yyyy-MM")
                              if (endMonth === endFor(field.value)) form.setValue("endMonth", endFor(next))
                            }
                            field.onChange(next)
                          }}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>

              <FormField
                control={form.control}
                name="vatApplicable"
                render={({ field }) => (
                  <FormItem className="flex items-center justify-between rounded-lg border p-3">
                    <div className="space-y-0.5">
                      <FormLabel>{t("pipeline.form.vat")}</FormLabel>
                      <p className="text-xs text-muted-foreground">{t("pipeline.form.vatHint")}</p>
                    </div>
                    <FormControl>
                      <Switch checked={field.value} onCheckedChange={field.onChange} />
                    </FormControl>
                  </FormItem>
                )}
              />

              {isEditing && (
                <FormField
                  control={form.control}
                  name="isActive"
                  render={({ field }) => (
                    <FormItem className="flex items-center justify-between rounded-lg border p-3">
                      <div className="space-y-0.5">
                        <FormLabel>{t("contractForm.active")}</FormLabel>
                        <p className="text-xs text-muted-foreground">
                          {t("contractForm.activeHint")}
                        </p>
                      </div>
                      <FormControl>
                        <Switch
                          checked={field.value ?? true}
                          onCheckedChange={(on) => {
                            field.onChange(on)
                            typedEnd.current = false
                            setEnd(endOn(on))
                          }}
                        />
                      </FormControl>
                    </FormItem>
                  )}
                />
              )}

              {/* Always on a new contract: a conversion prefills the end (#154), and it must stay
                  visible to correct and to show an end-before-start error. On edit, for a closed
                  contract or a planned end set over MCP. */}
              {(!isEditing || !isActive || endMonth) && (
                <FormField
                  control={form.control}
                  name="endDate"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{t("contractForm.endDate")}</FormLabel>
                      <FormControl>
                        {/* Required when closing a running contract: without one it would drop out of past months too.
                            A contract ended by month (legacy, a conversion) shows that month's last day. */}
                        <Input
                          ref={field.ref}
                          type="date"
                          min={startMonth ? `${startMonth}-01` : undefined}
                          required={!isActive && !!engagement?.isActive && !notStarted}
                          value={end ?? ""}
                          onChange={(e) => {
                            typedEnd.current = true
                            setEnd(endFields(e.target.value || null))
                          }}
                        />
                      </FormControl>
                      {endsBeforeError && (
                        <FormDescription className="font-medium text-destructive">{endsBeforeError}</FormDescription>
                      )}
                      {!isActive && !end && (
                        <p className="text-xs text-muted-foreground">
                          {t("contractForm.noEnd")}
                        </p>
                      )}
                      {afterEnd.length > 0 && (
                        <p className="text-xs text-info-soft-foreground">
                          {t("contractForm.afterEnd", {
                            unit,
                            n: inContractUnit(afterEnd.reduce((sum, a) => sum + a.days, 0), unit),
                            months: afterEnd.map((a) => formatYearMonth(a.yearMonth, "MMM yyyy")).join(", "),
                          })}
                        </p>
                      )}
                      {hoursAfterEnd.length > 0 && (
                        <p className="text-xs text-info-soft-foreground">
                          {t("contractForm.hoursAfterEnd", {
                            hours: Number(hoursAfterEnd.reduce((sum, c) => sum + c.hours, 0).toFixed(2)),
                            end: end ? "yes" : "no",
                            range: [...new Set([hoursAfterEnd[0], hoursAfterEnd.at(-1)!].map((c) => formatDate(parseISO(c.date), "d MMM")))].join(" – "),
                          })}
                        </p>
                      )}
                      <FormMessage />
                    </FormItem>
                  )}
                />
              )}

              <FormField
                control={form.control}
                name="notes"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t("contractForm.summary")}</FormLabel>
                    <FormControl>
                      <Textarea
                        rows={2}
                        className="max-h-48"
                        value={field.value ?? ""}
                        onChange={(e) => field.onChange(e.target.value || null)}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </fieldset>

            {repriceList.length > 0 && (
              <ul className="space-y-1 text-xs text-info-soft-foreground">
                {repriceList.map((w) => (
                  <li key={w}>{w}</li>
                ))}
              </ul>
            )}

            {notice && (
              <p role="alert" className="text-sm text-destructive">
                {notice}
              </p>
            )}

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
                {t("consulting.common.cancel")}
              </Button>
              <Button type="submit" disabled={isPending}>
                {isPending ? t("consulting.common.saving") : isEditing ? t("consulting.common.save") : t("contractForm.create")}
              </Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  )
}
