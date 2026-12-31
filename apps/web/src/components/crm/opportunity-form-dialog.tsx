"use client"

import { onlyChanged } from "@alter-ego/kernel/changes"
import { isoDate } from "@alter-ego/kernel/dates"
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
import { Form, FormField, FormItem, FormLabel, FormControl, FormMessage } from "@alter-ego/ui/ui/form"
import { Input } from "@alter-ego/ui/ui/input"
import { Label } from "@alter-ego/ui/ui/label"
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from "@alter-ego/ui/ui/select"
import { Switch } from "@alter-ego/ui/ui/switch"
import { Textarea } from "@alter-ego/ui/ui/textarea"
import { zodResolver } from "@hookform/resolvers/zod"
import { useTranslations } from "next-intl"
import { useEffect, useId, useMemo } from "react"
import { type Resolver, useForm, useWatch } from "react-hook-form"
import { type z } from "zod"

import { ClientCombobox } from "@/components/crm/client-combobox"
import { useAsOpened } from "@/hooks/use-as-opened"
import { useCrmMessages } from "@/lib/crm-messages"
import { contractUnit, fromContractUnit, toContractUnit } from "@/lib/engagements"
import { STAGE_PROBABILITY } from "@/lib/opportunities"
import { opportunitySchemas, type createOpportunitySchema } from "@/types/schemas"

import type { Client, Opportunity, OpportunityStage } from "@/types"

type FormValues = z.infer<typeof createOpportunitySchema>

/**
 * What the form holds and shows is in the deal's unit (€/h and hours a month on an hourly one);
 * what it stores is days. The resolver turns the one into the other, so onSubmit gets days.
 */
const toStored = (v: FormValues): FormValues => {
  const t = fromContractUnit({ unit: v.unit, rate: v.dailyRate, contracted: null, perMonth: v.estimatedDaysPerMonth })
  return { ...v, dailyRate: t.dailyRate, estimatedDaysPerMonth: t.defaultDaysPerMonth }
}
const toShown = (v: FormValues): FormValues => {
  const t = toContractUnit({ unit: v.unit, dailyRate: v.dailyRate, defaultDaysPerMonth: v.estimatedDaysPerMonth, contractedDays: null })
  return { ...v, dailyRate: t.rate, estimatedDaysPerMonth: t.perMonth }
}

const STAGES: OpportunityStage[] = ["lead", "proposal", "negotiation", "won", "lost"]

const EMPTY: FormValues = {
  clientId: "",
  title: "",
  stage: "lead",
  probability: STAGE_PROBABILITY.lead,
  unit: "day",
  dailyRate: 500,
  estimatedDaysPerMonth: 10,
  estimatedDurationMonths: 6,
  expectedStartMonth: null,
  vatApplicable: true,
  nextActionDate: null,
  nextActionNote: null,
  notes: null,
  lostReason: null,
}

interface Props {
  open: boolean
  onOpenChange: (open: boolean) => void
  opportunity?: Opportunity | null
  /** A new one starts on this client: the client page's New Opportunity. */
  defaultClientId?: string
  clients: Client[]
  onCreateClient: (name: string) => Promise<string>
  /** `changed`: what an edit writes, only the fields that differ from those the dialog opened with. */
  onSubmit: (values: FormValues, changed: Partial<FormValues>) => void
  isPending: boolean
  /** Where focus goes on close, for a dialog opened from a menu whose item is gone by then. */
  onCloseAutoFocus?: (event: Event) => void
}

export function OpportunityFormDialog({
  open,
  onOpenChange,
  opportunity,
  defaultClientId,
  clients,
  onCreateClient,
  onSubmit,
  isPending,
  onCloseAutoFocus,
}: Props) {
  const t = useTranslations()
  const messages = useCrmMessages()
  const schema = useMemo(() => opportunitySchemas(messages).create, [messages])
  const opened = useAsOpened(open, opportunity)
  const isEditing = !!opened
  const unitLabelId = useId()
  const form = useForm<FormValues>({
    resolver: (values, context, options) => (zodResolver(schema) as Resolver<FormValues>)(toStored(values), context, options),
    defaultValues: EMPTY,
  })
  const unit = useWatch({ control: form.control, name: "unit" }) ?? "day"
  const hourly = unit === "hour"
  const dailyRate = useWatch({ control: form.control, name: "dailyRate" })
  const perMonth = useWatch({ control: form.control, name: "estimatedDaysPerMonth" })
  const currentStage = useWatch({ control: form.control, name: "stage" })

  useEffect(() => {
    if (!open) return
    form.reset(
      toShown(
        opened
        ? {
            clientId: opened.clientId,
            title: opened.title,
            stage: opened.stage,
            probability: opened.probability,
            unit: contractUnit(opened),
            dailyRate: opened.dailyRate,
            estimatedDaysPerMonth: opened.estimatedDaysPerMonth,
            estimatedDurationMonths: opened.estimatedDurationMonths,
            expectedStartMonth: opened.expectedStartMonth,
            vatApplicable: opened.vatApplicable,
            nextActionDate: opened.nextActionDate,
            nextActionNote: opened.nextActionNote,
            notes: opened.notes,
            lostReason: opened.lostReason,
          }
        : { ...EMPTY, clientId: defaultClientId ?? "" },
      ),
    )
  }, [open, opened, defaultClientId, form])

  const submit = form.handleSubmit((values) => {
    // A stored record the schema refuses is compared as it is: what was corrected must still be written.
    const opening = toStored(form.formState.defaultValues as FormValues)
    onSubmit(values, onlyChanged((schema.safeParse(opening).data ?? opening) as FormValues, values))
  })

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="sm" onCloseAutoFocus={onCloseAutoFocus}>
        <DialogHeader>
          <DialogTitle>{isEditing ? t("pipeline.form.titleEdit") : t("pipeline.form.titleNew")}</DialogTitle>
          <DialogDescription>
            {t("pipeline.form.description")}
          </DialogDescription>
        </DialogHeader>
        <Form {...form}>
          <form onSubmit={submit} className="space-y-4">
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
              name="title"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t("pipeline.form.title")}</FormLabel>
                  <FormControl>
                    <Input placeholder={t("pipeline.form.titlePlaceholder")} {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <FormField
                control={form.control}
                name="stage"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t("pipeline.form.stage")}</FormLabel>
                    <Select
                      value={field.value}
                      onValueChange={(stage: OpportunityStage) => {
                        field.onChange(stage)
                        // Seed the odds from the stage; the user can still override.
                        form.setValue("probability", STAGE_PROBABILITY[stage])
                      }}
                    >
                      <FormControl>
                        <SelectTrigger>
                          <SelectValue />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        {STAGES.map((stage) => (
                          <SelectItem key={stage} value={stage}>
                            {t(`consulting.stage.${stage}`)}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="probability"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t("pipeline.form.probability")}</FormLabel>
                    <FormControl>
                      <Input
                        type="number"
                        min="0"
                        max="100"
                        {...field}
                        onChange={(e) => field.onChange(e.target.valueAsNumber || 0)}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </div>

            {/* Chosen when the deal is created; it stays in its unit after, and its contract follows it. */}
            {!isEditing && (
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
                      const stored = fromContractUnit({ unit, rate: dailyRate, contracted: null, perMonth })
                      const shown = toShown({ ...form.getValues(), unit: next, dailyRate: stored.dailyRate, estimatedDaysPerMonth: stored.defaultDaysPerMonth })
                      form.setValue("unit", next)
                      form.setValue("dailyRate", shown.dailyRate)
                      form.setValue("estimatedDaysPerMonth", shown.estimatedDaysPerMonth)
                    }}
                  />
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <FormField
                control={form.control}
                name="dailyRate"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{hourly ? t("pipeline.form.hourlyRate") : t("pipeline.form.dayRate")}</FormLabel>
                    <FormControl>
                      <Input
                        type="number"
                        min="0"
                        step="0.01"
                        {...field}
                        onChange={(e) => field.onChange(e.target.valueAsNumber || 0)}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="estimatedDaysPerMonth"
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
              <FormField
                control={form.control}
                name="estimatedDurationMonths"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t("pipeline.form.duration")}</FormLabel>
                    <FormControl>
                      <Input
                        type="number"
                        min="1"
                        max="120"
                        {...field}
                        onChange={(e) => field.onChange(e.target.valueAsNumber || 1)}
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
                name="expectedStartMonth"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t("pipeline.form.start")}</FormLabel>
                    <FormControl>
                      <Input
                        type="month"
                        value={field.value ?? ""}
                        onChange={(e) => field.onChange(e.target.value || null)}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="nextActionDate"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t("pipeline.form.nextAction")}</FormLabel>
                    <FormControl>
                      <Input
                        type="date"
                        value={field.value instanceof Date ? isoDate(field.value) : ""}
                        onChange={(e) =>
                          field.onChange(e.target.value ? new Date(e.target.value + "T00:00:00") : null)
                        }
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </div>

            <FormField
              control={form.control}
              name="nextActionNote"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t("pipeline.form.whatToDo")}</FormLabel>
                  <FormControl>
                    <Input
                      placeholder={t("pipeline.form.whatPlaceholder")}
                      value={field.value ?? ""}
                      onChange={(e) => field.onChange(e.target.value || null)}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            {/* Only meaningful once the deal is lost, and the pipeline row renders it. */}
            {currentStage === "lost" && (
              <FormField
                control={form.control}
                name="lostReason"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t("pipeline.form.whyLost")}</FormLabel>
                    <FormControl>
                      <Input
                        placeholder={t("pipeline.form.lostPlaceholder")}
                        value={field.value ?? ""}
                        onChange={(e) => field.onChange(e.target.value || null)}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            )}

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

            <FormField
              control={form.control}
              name="notes"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t("consulting.common.notes")}</FormLabel>
                  <FormControl>
                    <Textarea
                      rows={2}
                      value={field.value ?? ""}
                      onChange={(e) => field.onChange(e.target.value || null)}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
                {t("consulting.common.cancel")}
              </Button>
              <Button type="submit" disabled={isPending}>
                {isPending ? t("consulting.common.saving") : isEditing ? t("consulting.common.save") : t("pipeline.form.create")}
              </Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  )
}
