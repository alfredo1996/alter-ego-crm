"use client"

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
import { useEffect, useId, useMemo } from "react"
import { type Resolver, useForm, useWatch } from "react-hook-form"
import { type z } from "zod"

import { ClientCombobox } from "@/components/crm/client-combobox"
import { useCrmMessages } from "@/lib/crm-messages"
import { monthsFrom } from "@/lib/engagement-burndown"
import {
  allocationsAfterEnd,
  closingEndDate,
  contractDays,
  contractUnit,
  contractEndDate,
  endBeforeAmendmentError,
  endFields,
  fromContractUnit,
  inContractUnit,
  rateSteps,
  timecardsAfterEnd,
  toContractUnit,
  unitNoun,
} from "@/lib/engagements"
import { monthRun } from "@/lib/invoices"
import { type createEngagementSchema, engagementSchemas } from "@/types/schemas"

import type { Allocation, Client, Engagement, Timecard } from "@/types"

// isActive exists on edit only: a new contract is always active.
type FormValues = z.infer<typeof createEngagementSchema> & { isActive?: boolean }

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
  onSubmit: (values: FormValues) => void
  isPending: boolean
  /** No DialogTrigger: the caller puts focus back on the button that opened it. */
  onCloseAutoFocus?: (event: Event) => void
}

export function EngagementFormDialog({
  open,
  onOpenChange,
  engagement,
  allocations = [],
  timecards = [],
  prefill,
  reopen = false,
  clients,
  onCreateClient,
  onSubmit,
  isPending,
  onCloseAutoFocus,
}: Props) {
  const t = useTranslations()
  const messages = useCrmMessages()
  const schemas = useMemo(() => engagementSchemas(messages), [messages])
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
  const currentMonth = today.slice(0, 7)
  // Closing a contract that has not started leaves it with no end: any month would bill.
  const notStarted = !!startMonth && startMonth > today.slice(0, 7)
  const end = contractEndDate({ endMonth: endMonth ?? null, endDate: endDate ?? null })
  const afterEnd = engagement && endMonth ? allocationsAfterEnd(allocations, engagement.id, endMonth) : []
  // Closed with no end, the contract takes no hours at all: every one it holds is late ("" is before any day).
  const hoursAfterEnd =
    engagement && (end || !isActive) ? timecardsAfterEnd(timecards, engagement.id, end ?? "") : []

  // Owner decision (2026-10-07), as update_engagement: once hours exist the signed rate is what
  // invoiced months were priced at, so a new one is an amendment from a month on.
  const rateLocked = !!engagement && timecards.some((c) => c.engagementId === engagement.id)
  const amendments = engagement?.amendments ?? []
  const addedDays = contractDays({ contractedDays: 0, amendments }) ?? 0
  const addedShown = inContractUnit(addedDays, unit)
  // What changing a term reprices: every month since the start the plan holds, so only on a started contract.
  const own = engagement ? allocations.filter((a) => a.engagementId === engagement.id) : []
  const anchor = startMonth ?? own.map((a) => a.yearMonth).sort()[0]
  const started = !!engagement && !!anchor && anchor <= currentMonth
  // The past months Days/month still prices: no stored row (never confirmed with Use), up to the end.
  const unconfirmed = started
    ? monthsFrom(anchor, differenceInCalendarMonths(parseYearMonth(currentMonth), parseYearMonth(anchor))).filter(
        (m) => (!endMonth || m <= endMonth) && !own.some((a) => a.yearMonth === m),
      )
    : []
  const mon = (ym: string) => formatYearMonth(ym, "MMM yyyy")
  const startsBefore = startMonth ? amendments.filter((a) => a.from < startMonth) : []
  // Refused, as Close and update_engagement refuse it.
  const endsBeforeError = endBeforeAmendmentError({ amendments }, endMonth ?? null, "app", t)
  // Against the values the form opened with: before the reset lands they equal the empty form's, so nothing flashes.
  const opened = form.formState.defaultValues
  const signedDays = opened?.contractedDays ?? null
  const repriceWarnings = !engagement || !started
    ? []
    : [
        dailyRate !== opened?.dailyRate && t("contractForm.warn.rate"),
        vatApplicable !== opened?.vatApplicable && t("contractForm.warn.vat"),
        daysPerMonth !== opened?.defaultDaysPerMonth &&
          unconfirmed.length > 0 &&
          t("contractForm.warn.unconfirmed", { months: monthRun(unconfirmed) }),
        contractedDays !== signedDays &&
          (contractedDays === null || (signedDays !== null && contractedDays > signedDays)
            ? t("contractForm.warn.raise")
            : t("contractForm.warn.lower", { noun })),
        startsBefore.length > 0 &&
          t("contractForm.warn.start", { months: startsBefore.map((a) => mon(a.from)).join(", "), n: startsBefore.length }),
      ].filter((w): w is string => !!w)

  function submit(values: FormValues) {
    // Added days need a budget to add to: amendContract never adds them to time and materials either.
    if (values.contractedDays === null && addedDays > 0) {
      form.setError("contractedDays", {
        message: t("contractForm.cannotBeTm", { added: addedShown, noun }),
      })
      return
    }
    if (endsBeforeError) {
      form.setFocus("endDate")
      return
    }
    // Locked, the field shows the signed rate whatever was typed before hours arrived: that is what is sent.
    const input = rateLocked && engagement ? { ...values, dailyRate: engagement.dailyRate } : values
    // The summary is also written over chat: one left as the form opened with it is not sent back.
    if (engagement && input.notes === opened?.notes) delete input.notes
    onSubmit(input)
  }

  function setEnd(fields: Pick<Engagement, "endMonth" | "endDate">) {
    form.setValue("endMonth", fields.endMonth)
    form.setValue("endDate", fields.endDate)
  }

  // Switching back to how the contract was when the dialog opened restores its end,
  // so off-and-on cannot wipe a planned end. A real change computes one: closing ends
  // today, never moves an end already past (closingEndDate), and reopening clears it.
  function endOn(on: boolean): Pick<Engagement, "endMonth" | "endDate"> {
    if (!engagement || on === engagement.isActive) {
      return { endMonth: engagement?.endMonth ?? null, endDate: engagement?.endDate ?? null }
    }
    if (on) return endFields(null)
    return endFields(
      closingEndDate({ startMonth: startMonth ?? null, endMonth: engagement.endMonth, endDate: engagement.endDate }, today),
    )
  }

  useEffect(() => {
    if (!open) return
    form.reset(
      toShown(
        engagement
          ? {
              clientId: engagement.clientId,
              name: engagement.name,
              opportunityId: engagement.opportunityId,
              unit: contractUnit(engagement),
              dailyRate: engagement.dailyRate,
              vatApplicable: engagement.vatApplicable,
              contractedDays: engagement.contractedDays,
              defaultDaysPerMonth: engagement.defaultDaysPerMonth,
              startMonth: engagement.startMonth,
              endMonth: engagement.endMonth,
              endDate: engagement.endDate,
              isActive: engagement.isActive,
              notes: engagement.notes,
              ...(reopen && { isActive: true, ...endFields(null) }),
            }
          : // This month unless prefilled: a contract with no start plans days in past months.
            { ...EMPTY, startMonth: format(new Date(), "yyyy-MM"), ...prefill, unit: prefill?.unit ?? "day" },
      ),
    )
  }, [open, engagement, prefill, reopen, form])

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
          {/* ponytail: the form re-sends endMonth/endDate, so an end extended over chat while it is open
              is put back on Save. Accepted for a single owner; send only the dirty fields if that bites. The
              summary is the exception: submit drops it when unchanged. */}
          <form onSubmit={form.handleSubmit(submit)} className="space-y-4">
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
                        onChange={(e) => setEnd(endFields(e.target.value || null))}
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

            {repriceWarnings.length > 0 && (
              <ul className="space-y-1 text-xs text-info-soft-foreground">
                {repriceWarnings.map((w) => (
                  <li key={w}>{w}</li>
                ))}
              </ul>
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
