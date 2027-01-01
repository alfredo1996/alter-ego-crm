"use client"

import { formatYearMonth } from "@alter-ego/kernel/dates"
import { Button } from "@alter-ego/ui/ui/button"
import { Input } from "@alter-ego/ui/ui/input"
import { Label } from "@alter-ego/ui/ui/label"
import { Plus } from "lucide-react"
import { useTranslations } from "next-intl"
import { useId, useState } from "react"

import { MoneyInput } from "@/components/money-input"
import { eurCents } from "@/lib/invoices"

import type { FeeChange } from "@/types"

export const MAX_CHANGES = 24
const mon = (yearMonth: string) => formatYearMonth(yearMonth, "MMM yyyy")

/**
 * A recurring cost's dated price changes, in the shape of a collaborator's fee changes: the list, Add Change, and
 * an inline pair (month, new price) kept with Save Change. `onDraft` says a pair is typed and not kept, so the
 * dialog can refuse to save and lose it silently.
 */
export function PriceChangesField({
  changes,
  onChange,
  start,
  end,
  onDraft,
  error,
}: {
  changes: FeeChange[]
  onChange: (next: FeeChange[]) => void
  /** "YYYY-MM": the month the cost starts; a change falls after it. */
  start: string
  /** "YYYY-MM", or "" for no end; a change falls on or before it. */
  end: string
  onDraft: (dirty: boolean) => void
  error?: string
}) {
  const t = useTranslations()
  const id = useId()
  const [adding, setAdding] = useState(false)
  const [from, setFrom] = useState("")
  const [amount, setAmount] = useState("")
  const [problem, setProblem] = useState<string | null>(null)

  const close = () => {
    setAdding(false)
    setFrom("")
    setAmount("")
    setProblem(null)
    onDraft(false)
  }
  const keep = () => {
    const price = Number(amount)
    const found = !/^\d{4}-(0[1-9]|1[0-2])$/.test(from)
      ? t("costs.changes.pickMonth")
      : !Number.isFinite(price) || price <= 0
        ? t("costs.changes.enterPrice")
        : start && from <= start
          ? t("costs.changes.afterStart")
          : end && from > end
            ? t("costs.changes.afterEnd")
            : changes.some((c) => c.from === from)
              ? t("costs.changes.sameMonth")
              : changes.length >= MAX_CHANGES
                ? t("costs.changes.atMost", { max: MAX_CHANGES })
                : null
    if (found) return setProblem(found)
    onChange([...changes, { from, amount: price }].sort((a, b) => a.from.localeCompare(b.from)))
    close()
  }
  const typing = (setter: (v: string) => void) => (e: { target: { value: string } }) => {
    setter(e.target.value)
    onDraft(true)
  }
  const shown = problem ?? error

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-3">
        <span className="text-sm font-medium">{t("costs.changes.title")}</span>
        {!adding && (
          <Button type="button" variant="ghost" size="sm" onClick={() => setAdding(true)}>
            <Plus aria-hidden /> {t("costs.changes.add")}
          </Button>
        )}
      </div>
      {changes.length > 0 && (
        <ul className="space-y-1.5">
          {changes.map((c) => (
            <li key={c.from} className="flex items-center gap-3 rounded-md bg-muted px-3 py-2 text-sm">
              <span className="font-medium">{t("costs.changes.from", { month: mon(c.from) })}</span>
              <span className="flex-1 tabular-nums">{t("costs.changes.eachTime", { amount: eurCents(c.amount) })}</span>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                aria-label={t("costs.changes.removeFrom", { month: mon(c.from) })}
                data-edit
                onClick={() => onChange(changes.filter((x) => x !== c))}
              >
                {t("costs.changes.remove")}
              </Button>
            </li>
          ))}
        </ul>
      )}
      {adding && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
          <div className="space-y-2">
            <Label htmlFor={`${id}-from`}>{t("costs.changes.changeFrom")}</Label>
            <Input id={`${id}-from`} type="month" value={from} aria-invalid={!!shown} aria-describedby={shown ? `${id}-error` : undefined} onChange={typing(setFrom)} />
          </div>
          <div className="space-y-2">
            <Label htmlFor={`${id}-amount`}>{t("costs.changes.newAmount")}</Label>
            <MoneyInput id={`${id}-amount`} min="0" value={amount} aria-invalid={!!shown} aria-describedby={shown ? `${id}-error` : undefined} onChange={typing(setAmount)} />
          </div>
          <div className="flex gap-2">
            <Button type="button" variant="outline" onClick={keep}>
              {t("costs.changes.save")}
            </Button>
            <Button type="button" variant="ghost" onClick={close}>
              {t("costs.changes.cancel")}
            </Button>
          </div>
        </div>
      )}
      {shown && (
        <p id={`${id}-error`} role="alert" className="text-sm text-danger">
          {shown}
        </p>
      )}
      <p className="text-meta text-muted-foreground">{t("costs.changes.hint")}</p>
    </div>
  )
}
