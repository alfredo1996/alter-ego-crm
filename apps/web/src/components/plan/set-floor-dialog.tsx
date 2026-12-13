"use client"

import { eur } from "@alter-ego/kernel/currency"
import { formatYearMonth } from "@alter-ego/kernel/dates"
import { Button } from "@alter-ego/ui/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@alter-ego/ui/ui/dialog"
import { Input } from "@alter-ego/ui/ui/input"
import { Label } from "@alter-ego/ui/ui/label"
import { useTranslations } from "next-intl"
import { useState } from "react"

import { withFloor } from "@/lib/runway"
import { say, type Translator } from "@/lib/translate"

import type { Runway } from "@/lib/runway"

const month = (ym: string) => formatYearMonth(ym, "MMM yyyy")

/** What the typed floor would show, in a sentence: null while the field is empty or not a floor. */
function previewOf(runway: Runway, floor: number, t: Translator): string {
  const s = say(t)
  const r = withFloor(runway, floor)
  const under =
    r.floorState === "now"
      ? s("plan.floor.underNow")
      : r.belowFloor
        ? s("plan.floor.underFrom", { month: month(r.belowFloor), balance: eur(r.belowFloorBalance!) })
        : s("plan.floor.underNever")
  const out = r.runsOut ? s("plan.floor.runsOut", { month: month(r.runsOut) }) : ""
  return s("plan.floor.preview", { under, out })
}

/** The floor is one amount, saved for the company. Empty removes it. */
export function SetFloorDialog({
  open,
  onOpenChange,
  runway,
  onSave,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  runway: Runway
  onSave: (floor: number | null) => Promise<unknown>
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="sm">
        {open && <FloorForm runway={runway} onSave={onSave} onClose={() => onOpenChange(false)} />}
      </DialogContent>
    </Dialog>
  )
}

function FloorForm({ runway, onSave, onClose }: { runway: Runway; onSave: (floor: number | null) => Promise<unknown>; onClose: () => void }) {
  const t = useTranslations()
  const [typed, setTyped] = useState(runway.floor == null ? "" : String(runway.floor))
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const empty = typed.trim() === ""
  const amount = Number(typed)
  const valid = empty || (Number.isFinite(amount) && amount >= 0)

  const save = async (floor: number | null) => {
    setSaving(true)
    try {
      await onSave(floor)
      onClose()
    } catch {
      setError(t("plan.floor.saveError"))
    } finally {
      setSaving(false)
    }
  }

  const submit = () => {
    if (!valid) return setError(t("plan.floor.invalid"))
    void save(empty ? null : amount)
  }

  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault()
        submit()
      }}
    >
      <DialogHeader>
        <DialogTitle>{t("plan.floor.title")}</DialogTitle>
        <DialogDescription>
          {t("plan.floor.description")}
        </DialogDescription>
      </DialogHeader>
      <div className="space-y-1.5">
        <Label htmlFor="runway-floor">{t("plan.floor.label")}</Label>
        <Input
          id="runway-floor"
          type="number"
          step="0.01"
          inputMode="decimal"
          className="text-right tabular-nums"
          value={typed}
          onChange={(e) => {
            setError(null)
            setTyped(e.target.value)
          }}
        />
        <p className="text-meta text-muted-foreground">{t("plan.floor.hint")}</p>
      </div>
      {/* Always mounted: a live region that arrives with its text is often not read. */}
      <div aria-live="polite" className="text-sm text-subtle-foreground">
        {!empty && valid && previewOf(runway, amount, t)}
      </div>
      {error && (
        <p role="alert" className="text-sm font-medium text-destructive">
          {error}
        </p>
      )}
      <DialogFooter className="gap-2 sm:justify-between">
        {runway.floor != null ? (
          <Button type="button" variant="ghost" className="text-danger" disabled={saving} onClick={() => void save(null)}>
            {t("plan.floor.remove")}
          </Button>
        ) : (
          <span />
        )}
        <div className="flex gap-2 max-sm:flex-col-reverse">
          <Button type="button" variant="outline" onClick={onClose}>
            {t("consulting.common.cancel")}
          </Button>
          <Button type="button" disabled={saving} onClick={submit}>
            {t("consulting.common.save")}
          </Button>
        </div>
      </DialogFooter>
    </form>
  )
}
