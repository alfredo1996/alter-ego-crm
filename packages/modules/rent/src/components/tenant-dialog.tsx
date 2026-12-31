"use client"

import { onlyChanged } from "@alter-ego/kernel/changes"
import { Button } from "@alter-ego/ui/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@alter-ego/ui/ui/dialog"
import { Input } from "@alter-ego/ui/ui/input"
import { useLocale, useTranslations } from "next-intl"
import { useId, useState } from "react"

import { tenantSchema } from "../schemas"
import { Field, fieldErrors, useSubmit } from "./form-kit"

import type { CreateTenantInput, Tenant } from "../types"
import type { AppLanguage } from "@alter-ego/kernel/locale"

interface Props {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Editing this tenant; null = a new one. */
  tenant: Tenant | null
  /** `changed`: what an edit writes, only the fields that differ from those the dialog opened with. */
  onSubmit: (input: CreateTenantInput, changed: Partial<CreateTenantInput>) => Promise<unknown>
}

export function TenantDialog({ open, onOpenChange, tenant, onSubmit }: Props) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="sm">{open && <TenantForm tenant={tenant} onClose={() => onOpenChange(false)} onSubmit={onSubmit} />}</DialogContent>
    </Dialog>
  )
}

// Mounted only while the dialog is open, so every opening starts from the tenant's stored values.
function TenantForm({ tenant, onClose, onSubmit }: { tenant: Tenant | null; onClose: () => void; onSubmit: Props["onSubmit"] }) {
  const id = useId()
  const t = useTranslations("rent")
  const language = useLocale() as AppLanguage
  const [v, setV] = useState({
    firstName: tenant?.firstName ?? "",
    surname: tenant?.surname ?? "",
    taxId: tenant?.taxId ?? "",
    street: tenant?.street ?? "",
    postcode: tenant?.postcode ?? "",
    city: tenant?.city ?? "",
    province: tenant?.province ?? "",
    country: tenant?.country ?? "",
  })
  const [errors, setErrors] = useState<Record<string, string>>({})
  const { busy, error, run } = useSubmit(onClose)
  // The form as the dialog opened on it: what an edit's Save compares with.
  const [openedWith] = useState(() => (tenant ? v : null))

  const input = (key: keyof typeof v, label: string, extra?: { hint?: string; placeholder?: string }) => (
    <Field id={`${id}-${key}`} label={label} hint={extra?.hint} error={errors[key]}>
      <Input
        id={`${id}-${key}`}
        value={v[key]}
        placeholder={extra?.placeholder}
        aria-invalid={!!errors[key]}
        aria-describedby={errors[key] ? `${id}-${key}-error` : extra?.hint ? `${id}-${key}-hint` : undefined}
        onChange={(e) => setV({ ...v, [key]: e.target.value })}
      />
    </Field>
  )

  const submit = (ev: React.FormEvent) => {
    ev.preventDefault()
    const parsed = tenantSchema(language).safeParse(v)
    if (!parsed.success) return setErrors(fieldErrors(parsed.error))
    setErrors({})
    // Compared as typed, not parsed: a stored tenant the schema refuses still hands on the correction alone.
    const typed = openedWith ? Object.keys(onlyChanged(openedWith, v)) : Object.keys(v)
    void run(() => onSubmit(parsed.data, Object.fromEntries(typed.map((k) => [k, parsed.data[k as keyof typeof v]]))))
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>{tenant ? t("tenant.edit") : t("tenant.new")}</DialogTitle>
        <DialogDescription>{t("tenant.description")}</DialogDescription>
      </DialogHeader>
      <form onSubmit={submit} className="space-y-4" noValidate>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {input("firstName", t("tenant.firstName"))}
          {input("surname", t("tenant.surname"))}
        </div>
        {input("taxId", t("tenant.taxId"), { hint: t("tenant.taxIdHint") })}
        <fieldset className="space-y-3">
          <legend className="mb-2 text-sm font-medium">{t("tenant.residence")}</legend>
          {input("street", t("tenant.street"))}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {input("postcode", t("tenant.postcode"))}
            {input("city", t("tenant.city"))}
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {input("province", t("tenant.province"), { placeholder: t("tenant.provincePlaceholder") })}
            {input("country", t("tenant.country"))}
          </div>
        </fieldset>
        {error && <p role="alert" className="text-sm text-danger">{error}</p>}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button type="submit" disabled={busy}>
            {busy ? t("common.saving") : t("common.save")}
          </Button>
        </DialogFooter>
      </form>
    </>
  )
}
