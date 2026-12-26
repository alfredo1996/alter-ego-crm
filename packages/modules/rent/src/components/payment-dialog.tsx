"use client"

import { eurShort } from "@alter-ego/kernel/currency"
import { Button } from "@alter-ego/ui/ui/button"
import { Checkbox } from "@alter-ego/ui/ui/checkbox"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@alter-ego/ui/ui/dialog"
import { Input } from "@alter-ego/ui/ui/input"
import { Label } from "@alter-ego/ui/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@alter-ego/ui/ui/select"
import { toast } from "@alter-ego/ui/use-toast"
import { parseISO } from "date-fns"
import { useLocale, useTranslations } from "next-intl"
import { useId, useState } from "react"

import { roomPart } from "../details"
import { paymentDescription, runsIn, splitPayment } from "../rent"
import { fullMonth, monthPhrase, wordsOf } from "../words"
import { Field, toAmount, useSubmit } from "./form-kit"

import type { RentCashBook } from "../adapter"
import type { Cell } from "../rent"
import type { Lease } from "../types"
import type { AppLanguage } from "@alter-ego/kernel/locale"

export interface PaymentDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  lease: Lease
  tenant: string
  month: string
  /** The month as a cell, for the amounts a month asks for. */
  cellFor: (month: string) => Cell
  /** Every month the lease runs in, for the For Month list. */
  months: string[]
  accounts: { id: string; name: string }[]
  today: string
  userId: string
  db: RentCashBook
  /** After the rows are saved, so the app can refresh the cash book. */
  onSaved: () => void
}

export function PaymentDialog({ open, onOpenChange, ...rest }: PaymentDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="md">{open && <PaymentForm {...rest} onClose={() => onOpenChange(false)} />}</DialogContent>
    </Dialog>
  )
}

function PaymentForm({ lease, tenant, month: opened, cellFor, months, accounts, today, userId, db, onSaved, onClose }: Omit<PaymentDialogProps, "open" | "onOpenChange"> & { onClose: () => void }) {
  const id = useId()
  const t = useTranslations("rent")
  const { list } = wordsOf(t)
  // What is saved is worded in the language in use, with the prima nota workbook's Italian words; never translated afterwards.
  const language = useLocale() as AppLanguage
  // An agreed month asks for one amount; a part-paid month asks for what is left.
  const amountsOf = (month: string) => {
    const cell = cellFor(month)
    const one = cell.agreed || cell.paid > 0
    return { rent: String(one ? Math.max(0, cell.due - cell.paid) : lease.rent), contribution: String(one ? 0 : (lease.contribution ?? 0)) }
  }
  const [v, setV] = useState({
    month: opened,
    accountId: accounts[0]?.id ?? "",
    date: today,
    ...amountsOf(opened),
    offsetOn: false,
    offset: "",
    what: "",
    invoice: "",
  })
  const [errors, setErrors] = useState<Record<string, string>>({})
  // Set once some rows are saved and others not: saving again would write the first ones twice.
  const [partial, setPartial] = useState(false)
  const set = (patch: Partial<typeof v>) => setV((old) => ({ ...old, ...patch }))

  const rent = toAmount(v.rent) ?? 0
  const contribution = toAmount(v.contribution) ?? 0
  const offset = v.offsetOn ? (toAmount(v.offset) ?? 0) : 0
  const total = Math.round((rent + contribution) * 100) / 100
  const { busy, error, run } = useSubmit(() => {
    toast({ title: t("payment.recorded", { amount: eurShort(total), tenant, month: fullMonth(v.month) }) })
    onSaved()
    onClose()
  })

  const submit = (ev: React.FormEvent) => {
    ev.preventDefault()
    const found: Record<string, string> = {}
    if (!v.accountId) found.accountId = t("payment.errors.account")
    if (!/^\d{4}-\d{2}-\d{2}$/.test(v.date)) found.date = t("payment.errors.date")
    if (!(rent >= 0)) found.rent = t("payment.errors.rentNegative")
    if (!(contribution >= 0)) found.contribution = t("payment.errors.contributionNegative")
    if (!(total > 0)) found.rent = t("payment.errors.amount")
    if (v.offsetOn) {
      if (!(offset > 0)) found.offset = t("payment.errors.offsetAmount")
      else if (offset > total) found.offset = t("payment.errors.offsetTooBig")
      if (!v.what.trim()) found.what = t("payment.errors.what")
    }
    setErrors(found)
    if (Object.keys(found).length) return

    const date = parseISO(v.date)
    const invoice = v.invoice.trim() || null
    void run(async () => {
      const saved: string[] = []
      try {
        for (const p of splitPayment({ rent, contribution })) {
          await db.createCompanyMovement(userId, {
            kind: "income",
            direction: "in",
            amount: p.amount,
            date,
            accountId: v.accountId,
            description: paymentDescription(p.part, v.month, lease.room, language),
            documentRef: invoice,
            project: lease.property,
            counterparty: lease.paidBy,
            leaseId: lease.id,
            rentMonth: v.month,
            rentPart: p.part,
          })
          saved.push(p.part)
        }
        if (offset > 0) {
          await db.createCompanyExpense(userId, {
            description: t("payment.offsetCost", { what: v.what.trim(), tenant }),
            category: "other",
            amount: offset,
            vat: 0,
            date,
            accountId: v.accountId,
            project: lease.property,
            leaseId: lease.id,
            forMonth: v.month,
          })
        }
      } catch (err) {
        if (saved.length === 0) throw err
        onSaved()
        setPartial(true)
        const names: Record<string, string> = { rent: t("payment.partRentName"), contribution: t("payment.partContributionName"), offset: t("payment.partOffsetName") }
        const name = (part: string) => names[part]
        const left = [...splitPayment({ rent, contribution }).map((p) => p.part).filter((p) => !saved.includes(p)), ...(offset > 0 ? ["offset"] : [])]
        throw new Error(t("payment.partial", { count: saved.length, leftCount: left.length, saved: list(saved.map(name)), left: list(left.map(name)), reason: err instanceof Error ? err.message : t("payment.reasonFallback") }))
      }
    })
  }

  const money = (key: "rent" | "contribution", label: string) => (
    <Field id={`${id}-${key}`} label={label} error={errors[key]}>
      <Input
        id={`${id}-${key}`}
        type="number"
        inputMode="decimal"
        min="0"
        step="any"
        value={v[key]}
        aria-invalid={!!errors[key]}
        aria-describedby={errors[key] ? `${id}-${key}-error` : undefined}
        onChange={(e) => set({ [key]: e.target.value })}
      />
    </Field>
  )

  return (
    <>
      <DialogHeader>
        <DialogTitle>{t("payment.title")}</DialogTitle>
        <DialogDescription>
          {tenant}{roomPart(lease.room)} · {lease.property}
        </DialogDescription>
      </DialogHeader>
      <form onSubmit={submit} className="space-y-4" noValidate>
        <div className="space-y-2">
          <Label htmlFor={`${id}-month`}>{t("payment.forMonth")}</Label>
          <Select value={v.month} onValueChange={(month) => month && set({ month, ...amountsOf(month) })}>
            <SelectTrigger id={`${id}-month`}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {months.filter((m) => runsIn(lease, m)).map((m) => (
                <SelectItem key={m} value={m}>
                  {fullMonth(m)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <p className="text-meta text-muted-foreground">{t("payment.forMonthHint")}</p>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor={`${id}-account`}>{t("payment.account")}</Label>
            <Select value={v.accountId} onValueChange={(accountId) => accountId && set({ accountId })}>
              <SelectTrigger id={`${id}-account`} aria-invalid={!!errors.accountId}>
                <SelectValue placeholder={accounts.length ? t("payment.pickAccount") : t("payment.noAccount")} />
              </SelectTrigger>
              <SelectContent>
                {accounts.map((a) => (
                  <SelectItem key={a.id} value={a.id}>
                    {a.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {errors.accountId && <p role="alert" className="text-sm text-danger">{errors.accountId}</p>}
          </div>
          <Field id={`${id}-date`} label={t("payment.date")} error={errors.date}>
            <Input id={`${id}-date`} type="date" value={v.date} aria-invalid={!!errors.date} onChange={(e) => set({ date: e.target.value })} />
          </Field>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {money("rent", t("payment.rent"))}
          {money("contribution", t("payment.contribution"))}
        </div>

        <div className="space-y-3 rounded-lg border p-3">
          <div className="flex items-center gap-2">
            <Checkbox id={`${id}-offon`} checked={v.offsetOn} onCheckedChange={(c) => set({ offsetOn: c === true })} />
            <Label htmlFor={`${id}-offon`}>{t("payment.offsetOn")}</Label>
          </div>
          {v.offsetOn && (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field id={`${id}-offset`} label={t("payment.offsetAmount")} error={errors.offset}>
                <Input id={`${id}-offset`} type="number" inputMode="decimal" min="0" step="any" value={v.offset} aria-invalid={!!errors.offset} onChange={(e) => set({ offset: e.target.value })} />
              </Field>
              <Field id={`${id}-what`} label={t("payment.what")} error={errors.what}>
                <Input id={`${id}-what`} value={v.what} aria-invalid={!!errors.what} onChange={(e) => set({ what: e.target.value })} />
              </Field>
            </div>
          )}
          <p className="text-meta text-muted-foreground">{t("payment.offsetHint", { property: lease.property })}</p>
        </div>

        <Field id={`${id}-invoice`} label={t("payment.invoice")} hint={t("payment.invoiceHint")}>
          <Input id={`${id}-invoice`} value={v.invoice} placeholder={t("payment.invoicePlaceholder")} aria-describedby={`${id}-invoice-hint`} onChange={(e) => set({ invoice: e.target.value })} />
        </Field>

        <div className="rounded-lg bg-muted p-3 text-sm" aria-live="polite">
          <p>
            {offset > 0
              ? t.rich("payment.bankOffset", { net: eurShort(total - offset), rent: eurShort(rent), contribution: eurShort(contribution), offset: eurShort(offset), b: (c) => <b>{c}</b> })
              : t.rich("payment.bank", { total: eurShort(total), b: (c) => <b>{c}</b> })}
          </p>
          <p className="text-meta text-muted-foreground">
            {t("payment.saves", {
              parts: list(splitPayment({ rent, contribution }).map((p) => ({ rent: t("payment.partRent", { amount: eurShort(p.amount) }), contribution: t("payment.partContribution", { amount: eurShort(p.amount) }) })[p.part])) || t("payment.nothingYet"),
              kind: t("payment.kind"),
              cost: offset > 0 ? t("payment.andCost", { amount: eurShort(offset) }) : "",
              month: monthPhrase(v.month),
              property: lease.property,
            })}
          </p>
        </div>

        {error && <p role="alert" className="text-sm text-danger">{error}</p>}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button type="submit" disabled={busy || partial}>
            {busy ? t("common.saving") : t("payment.submit")}
          </Button>
        </DialogFooter>
      </form>
    </>
  )
}
