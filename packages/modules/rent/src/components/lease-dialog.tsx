"use client"

import { onlyChanged } from "@alter-ego/kernel/changes"
import { eurShort } from "@alter-ego/kernel/currency"
import { Button } from "@alter-ego/ui/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@alter-ego/ui/ui/dialog"
import { Input } from "@alter-ego/ui/ui/input"
import { Label } from "@alter-ego/ui/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@alter-ego/ui/ui/select"
import { useLocale, useTranslations } from "next-intl"
import { useId, useState } from "react"

import { roomPart, tenantNotSet } from "../details"
import { canonicalProperty, sharingRoom } from "../lease"
import { withoutMonth } from "../rent"
import { leaseSchema } from "../schemas"
import { monthLabel, wordsOf } from "../words"
import { Field, fieldErrors, toAmount, useSubmit } from "./form-kit"
import { PropertyField } from "./property-field"

import type { AgreedChange } from "../hooks"
import type { PropertyChoice } from "./property-field"
import type { CreateLeaseInput, Lease, Tenant } from "../types"
import type { AppLanguage } from "@alter-ego/kernel/locale"

export const tenantName = (t: Pick<Tenant, "firstName" | "surname">) => `${t.firstName} ${t.surname}`

interface Props {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Editing this lease; null = a new one. */
  lease: Lease | null
  /** New only: the tenant already picked. */
  tenantId?: string
  tenants: Tenant[]
  /** Every lease, to say who already has a room. */
  leases: Lease[]
  properties: PropertyChoice[]
  /**
   * `changed`: what an edit writes, only the fields that differ from those the dialog opened with.
   * `agreed`: the months removed here; an edit hands them over instead of the map.
   */
  onSubmit: (input: CreateLeaseInput, changed: Partial<CreateLeaseInput>, agreed: AgreedChange) => Promise<unknown>
  /** Opens New Tenant; `picked` selects the tenant that gets created. */
  onNewTenant: (picked: (tenantId: string) => void) => void
  /** Opens the picked tenant to edit. */
  onEditTenant: (tenant: Tenant) => void
  /** Edit only: the two things done to a lease besides editing it. */
  onRenew: () => void
  onEndTenancy: () => void
  /** Edit only: where the lease stands, e.g. "Deposit held €2,000 · owed €0 · ends in 11 months". */
  standing?: string | null
}

export function LeaseDialog({ open, onOpenChange, ...rest }: Props) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        size="md"
        // Radix closes on Escape before the property list sees the key; while that list is open, Escape closes only the list.
        onEscapeKeyDown={(e) => document.activeElement?.getAttribute("aria-expanded") === "true" && e.preventDefault()}
      >{open && <LeaseForm {...rest} onClose={() => onOpenChange(false)} />}</DialogContent>
    </Dialog>
  )
}

// Mounted only while the dialog is open, so every opening starts from the lease's stored values.
function LeaseForm({ lease, tenantId, tenants, leases, properties, onSubmit, onNewTenant, onEditTenant, onRenew, onEndTenancy, standing, onClose }: Omit<Props, "open" | "onOpenChange"> & { onClose: () => void }) {
  const id = useId()
  const t = useTranslations("rent")
  const language = useLocale() as AppLanguage
  const { notSetWords } = wordsOf(t)
  const [v, setV] = useState({
    tenantId: lease?.tenantId ?? tenantId ?? "",
    property: lease?.property ?? "",
    room: lease?.room ?? "",
    rent: lease ? String(lease.rent) : "",
    contribution: lease?.contribution != null ? String(lease.contribution) : "",
    paidBy: lease?.paidBy ?? "",
    startDate: lease?.startDate ?? "",
    endDate: lease?.endDate ?? "",
  })
  const [agreed, setAgreed] = useState(lease?.agreedMonths ?? {})
  // The form and the lease as the dialog opened on them: what an edit's Save compares with.
  const [openedWith] = useState({ v, agreed, id: lease?.id })
  const [errors, setErrors] = useState<Record<string, string>>({})
  const { busy, error, run } = useSubmit(onClose)
  const set = (patch: Partial<typeof v>) => setV((old) => ({ ...old, ...patch }))
  const tenant = tenants.find((x) => x.id === v.tenantId)
  const tenantWords = tenant ? notSetWords(tenantNotSet(tenant)) : null
  // Said, never refused: two people can share a room.
  const sharing = sharingRoom(leases, v, lease?.id)
  const sharingNames = [...new Set(sharing.map((l) => tenants.find((x) => x.id === l.tenantId)).map((x) => (x ? tenantName(x) : t("common.unknownTenant"))))]
  const described = (key: string) => (errors[key] ? `${id}-${key}-error` : undefined)

  const text = (key: "room" | "paidBy" | "startDate" | "endDate", label: string, extra?: { hint?: string; placeholder?: string; type?: string }) => (
    <Field id={`${id}-${key}`} label={label} hint={extra?.hint} error={errors[key]}>
      <Input
        id={`${id}-${key}`}
        type={extra?.type}
        value={v[key]}
        placeholder={extra?.placeholder}
        aria-invalid={!!errors[key]}
        aria-describedby={described(key) ?? (extra?.hint ? `${id}-${key}-hint` : undefined)}
        onChange={(e) => set({ [key]: e.target.value })}
      />
    </Field>
  )
  const money = (key: "rent" | "contribution", label: string, placeholder?: string) => (
    <Field id={`${id}-${key}`} label={label} error={errors[key]}>
      <Input
        id={`${id}-${key}`}
        type="number"
        inputMode="decimal"
        min="0"
        step="any"
        value={v[key]}
        placeholder={placeholder}
        aria-invalid={!!errors[key]}
        aria-describedby={described(key)}
        onChange={(e) => set({ [key]: e.target.value })}
      />
    </Field>
  )

  /** What the form, holding these, writes; or why it cannot. */
  const parse = (fields: typeof v, agreedMonths: typeof agreed) => {
    const parsed = leaseSchema(language).safeParse({
      ...fields,
      agreedMonths,
      rent: toAmount(fields.rent),
      contribution: toAmount(fields.contribution),
    })
    if (!parsed.success) return parsed
    return { ...parsed, data: { ...parsed.data, property: canonicalProperty(parsed.data.property, properties.map((p) => p.name)) } }
  }

  const submit = (ev: React.FormEvent) => {
    ev.preventDefault()
    const parsed = parse(v, agreed)
    if (!parsed.success) return setErrors(fieldErrors(parsed.error))
    setErrors({})
    // Compared as typed, not parsed: a stored lease the schema refuses still hands on the correction alone.
    const typed = openedWith.id ? onlyChanged(openedWith.v, v) : parsed.data
    const removed = Object.fromEntries(Object.keys(openedWith.agreed).filter((m) => !(m in agreed)).map((m) => [m, null]))
    void run(() => onSubmit(parsed.data, Object.fromEntries(Object.keys(typed).map((k) => [k, parsed.data[k as keyof typeof parsed.data]])), removed))
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>{lease ? t("lease.edit") : t("lease.new")}</DialogTitle>
        <DialogDescription>
          {lease && tenant ? `${tenantName(tenant)}${roomPart(lease.room)} · ${lease.property}` : t("lease.description")}
        </DialogDescription>
      </DialogHeader>
      <form onSubmit={submit} className="space-y-4" noValidate>
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
            <Label htmlFor={`${id}-tenant`}>{t("lease.tenant")}</Label>
            <span className="flex flex-wrap gap-x-3 gap-y-1">
              {tenant && (
                <Button type="button" variant="link" size="sm" className="h-auto p-0" onClick={() => onEditTenant(tenant)}>
                  {t("lease.editTenant")}
                  {tenantWords && <span className="font-normal text-info-soft-foreground"> · {tenantWords}</span>}
                </Button>
              )}
              <Button type="button" variant="link" size="sm" className="h-auto p-0" onClick={() => onNewTenant((tenantId) => set({ tenantId }))}>
                {t("lease.newTenant")}
              </Button>
            </span>
          </div>
          {/* Radix reports "" while the value has no option yet (a tenant just created, before the list refetches). */}
          <Select value={v.tenantId} onValueChange={(tenantId) => tenantId && set({ tenantId })}>
            <SelectTrigger id={`${id}-tenant`} aria-invalid={!!errors.tenantId} aria-describedby={described("tenantId")}>
              <SelectValue placeholder={tenants.length ? t("lease.pickTenant") : t("lease.addTenantFirst")} />
            </SelectTrigger>
            <SelectContent>
              {tenants.map((x) => (
                <SelectItem key={x.id} value={x.id}>
                  {tenantName(x)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {errors.tenantId && <p id={`${id}-tenantId-error`} role="alert" className="text-sm text-danger">{errors.tenantId}</p>}
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field id={`${id}-property`} label={t("lease.property")} hint={t("lease.propertyHint")} error={errors.property}>
            <PropertyField
              id={`${id}-property`}
              value={v.property}
              onChange={(property) => set({ property })}
              properties={properties}
              invalid={!!errors.property}
              describedBy={described("property") ?? `${id}-property-hint`}
            />
          </Field>
          {text("room", t("lease.room"))}
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {money("rent", t("lease.rent"))}
          {money("contribution", t("lease.contribution"), t("lease.contributionPlaceholder"))}
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {text("startDate", t("lease.start"), { type: "date" })}
          {text("endDate", t("lease.end"), { type: "date" })}
        </div>
        {/* Always rendered, so a screen reader hears the words arrive. Empty, its margin collapses into the one above. */}
        <div role="status">
          {sharingNames.length > 0 && <p className="text-sm text-info-soft-foreground">{t("lease.roomTaken", { names: sharingNames.join(", ") })}</p>}
        </div>
        {text("paidBy", t("lease.paidBy"), { hint: t("lease.paidByHint"), placeholder: t("lease.paidByPlaceholder") })}

        {lease && (
          <section aria-label={t("lease.agreedMonths")} className="space-y-2">
            <h3 className="text-sm font-medium">{t("lease.agreedMonths")}</h3>
            {Object.keys(agreed).length === 0 ? (
              <p className="text-meta text-muted-foreground">{t("lease.noAgreed")}</p>
            ) : (
              <ul className="divide-y rounded-lg border text-sm">
                {Object.entries(agreed)
                  .sort(([a], [b]) => a.localeCompare(b))
                  .map(([m, a]) => (
                    <li key={m} className="flex items-center justify-between gap-3 px-3 py-2">
                      <span>
                        {t.rich("lease.agreedLine", { month: monthLabel(`${m}-01`), amount: eurShort(a.amount), standard: eurShort(lease.rent + (lease.contribution ?? 0)), b: (c) => <b>{c}</b> })}
                        {a.note && ` · ${a.note}`}
                      </span>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        aria-label={t("lease.removeAgreed", { month: monthLabel(`${m}-01`) })}
                        data-edit
                        onClick={() => setAgreed((old) => withoutMonth(old, m))}
                      >
                        {t("lease.remove")}
                      </Button>
                    </li>
                  ))}
              </ul>
            )}
          </section>
        )}

        {error && <p role="alert" className="text-sm text-danger">{error}</p>}
        {lease && standing && <p className="text-meta text-muted-foreground">{standing}</p>}
        <DialogFooter className="sm:justify-between">
          {lease ? (
            <span className="flex flex-col gap-2 sm:flex-row">
              <Button type="button" variant="outline" onClick={onRenew}>
                {t("lease.renew")}
              </Button>
              <Button type="button" variant="outline" onClick={onEndTenancy}>
                {t("lease.endTenancy")}
              </Button>
            </span>
          ) : (
            <span />
          )}
          <span className="flex flex-col-reverse gap-2 sm:flex-row">
            <Button type="button" variant="outline" onClick={onClose}>
              {t("common.cancel")}
            </Button>
            <Button type="submit" disabled={busy}>
              {busy ? t("common.saving") : t("common.save")}
            </Button>
          </span>
        </DialogFooter>
      </form>
    </>
  )
}
