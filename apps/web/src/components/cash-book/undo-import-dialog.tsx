"use client"


import { Button } from "@alter-ego/ui/ui/button"
import { Checkbox } from "@alter-ego/ui/ui/checkbox"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@alter-ego/ui/ui/dialog"
import { Label } from "@alter-ego/ui/ui/label"
import { toast } from "@alter-ego/ui/use-toast"
import { useQueryClient } from "@tanstack/react-query"
import { useTranslations } from "next-intl"
import { useState } from "react"

import { IMPORT_QUERY_KEYS, Progress } from "@/components/cash-book/import-dialog"
import { getBackend } from "@/lib/backend"
import { dayLabel } from "@/lib/cash-book"
import { planUndo } from "@/lib/prima-nota"

import type { DatabaseAdapter } from "@/lib/backend"
import type { AppData, UndoStep } from "@/lib/prima-nota"

const LIST = 8


/**
 * Undo Import: removes what the workbook import created, found by its importRef,
 * so it works after a reload or a half-finished import. Rows changed since are
 * listed and kept unless the owner ticks them too.
 */
export function UndoImportDialog({
  userId,
  open,
  onOpenChange,
  onCloseAutoFocus,
  data,
}: {
  userId: string | undefined
  open: boolean
  onOpenChange: (open: boolean) => void
  onCloseAutoFocus?: (event: Event) => void
  data: Pick<AppData, "accounts" | "invoices" | "expenses" | "loans" | "movements">
}) {
  const t = useTranslations()
  const queryClient = useQueryClient()
  const [deleteEdited, setDeleteEdited] = useState(false)
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const undo = planUndo(data, deleteEdited)
  const { counts, edited, keptAccounts, invoiceNumbers, stays } = undo
  const busy = progress !== null && error === null

  async function run() {
    const steps = undo.steps
    setError(null)
    setProgress({ done: 0, total: steps.length })
    let done = 0
    try {
      for (const step of steps) {
        await apply(getBackend().db, userId!, step)
        setProgress({ done: ++done, total: steps.length })
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : t("cashBook.undo.refused"))
    }
    await Promise.all(IMPORT_QUERY_KEYS.map((key) => queryClient.invalidateQueries({ queryKey: [key] })))
    if (done === steps.length) {
      toast({ title: t("cashBook.undo.done", { summary: undone }) })
      setProgress(null)
      onOpenChange(false)
    }
  }

  const records = counts.costs + counts.loans + counts.movements
  const undone = [
    t("cashBook.undo.undone.records", { n: records }),
    counts.invoices && t("cashBook.undo.undone.invoices", { n: counts.invoices }),
    counts.accounts && t("cashBook.undo.undone.accounts", { n: counts.accounts }),
  ]
    .filter(Boolean)
    .join(", ")
  const kept = [
    stays.createdInvoices && t("cashBook.undo.kept.createdInvoices", { n: stays.createdInvoices }),
    stays.settled && t("cashBook.undo.kept.settled", { n: stays.settled }),
    stays.unpaid && t("cashBook.undo.kept.unpaid", { n: stays.unpaid }),
    stays.estimates && t("cashBook.undo.kept.estimates", { n: stays.estimates }),
  ].filter(Boolean)
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (busy) return
        setProgress(null)
        setError(null)
        onOpenChange(next)
      }}
    >
      <DialogContent size="md" onCloseAutoFocus={onCloseAutoFocus} onEscapeKeyDown={(e) => busy && e.preventDefault()} onInteractOutside={(e) => e.preventDefault()}>
        <DialogHeader>
          <DialogTitle>{t("cashBook.undo.title")}</DialogTitle>
          <DialogDescription>{t("cashBook.undo.description")}</DialogDescription>
        </DialogHeader>
        <ul className="list-disc space-y-1 pl-5 text-sm">
          <li>
            {records > 0
              ? t("cashBook.undo.deletesDetail", {
                  records: t("cashBook.undo.n.records", { n: records }),
                  detail: [
                    counts.costs && t("cashBook.undo.n.costs", { n: counts.costs }),
                    counts.loans && t("cashBook.undo.n.loans", { n: counts.loans }),
                    counts.movements && t("cashBook.undo.n.movements", { n: counts.movements }),
                  ]
                    .filter(Boolean)
                    .join(", "),
                })
              : t("cashBook.undo.deletes", { records: t("cashBook.undo.n.records", { n: records }) })}
          </li>
          {counts.invoices > 0 && (
            <li className="[overflow-wrap:anywhere]">
              {t("cashBook.undo.invoicesLose", {
                n: counts.invoices,
                list: invoiceNumbers.slice(0, LIST).join(", ") + (invoiceNumbers.length > LIST ? t("cashBook.undo.andMore", { n: invoiceNumbers.length - LIST }) : ""),
              })}
            </li>
          )}
          {counts.accounts > 0 && (
            <li>
              {t("cashBook.undo.accountsDeleted", { n: counts.accounts })}
            </li>
          )}
          {keptAccounts.length > 0 && (
            <li>
              {t("cashBook.undo.keeps", { n: keptAccounts.length, names: keptAccounts.join(t("cashBook.undo.and")) })}
            </li>
          )}
          {kept.length > 0 && <li>{t("cashBook.undo.stays", { list: kept.join("; ") })}</li>}
          <li className="text-muted-foreground">
            {t("cashBook.undo.replaced")}
          </li>
        </ul>
        {edited.length > 0 && (
          <div className="space-y-2 rounded-md border border-amber-500/50 bg-amber-500/5 p-3 text-sm">
            <p className="font-medium">{t("cashBook.undo.changed")}</p>
            <ul className="space-y-0.5">
              {edited.slice(0, LIST).map((e) => (
                <li key={e.id} className="[overflow-wrap:anywhere]">
                  {e.description}, {dayLabel(e.day)}
                </li>
              ))}
              {edited.length > LIST && <li className="text-muted-foreground">{t("cashBook.undo.andMoreRows", { n: edited.length - LIST })}</li>}
            </ul>
            <div className="flex items-start gap-2">
              <Checkbox id="undo-edited" checked={deleteEdited} disabled={busy} onCheckedChange={(v) => setDeleteEdited(v === true)} className="mt-0.5" />
              <Label htmlFor="undo-edited" className="font-normal leading-snug">
                {t("cashBook.undo.alsoDelete", { n: edited.length })}
              </Label>
            </div>
          </div>
        )}
        {progress && (
          <div className="space-y-2 text-sm">
            <p aria-live="polite">
              {t("cashBook.undo.progress", { done: progress.done, total: progress.total })}
            </p>
            <Progress value={progress.done} max={progress.total} label={t("cashBook.undo.progressLabel")} />
          </div>
        )}
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {t("cashBook.undo.stopped", { error })}
          </p>
        )}
        <DialogFooter className="gap-2">
          <Button variant="outline" disabled={busy} onClick={() => onOpenChange(false)}>
            {t("kit.cancel")}
          </Button>
          <Button variant="destructive" disabled={busy || undo.steps.length === 0} onClick={() => void run()}>
            {error ? t("cashBook.undo.tryAgain") : t("cashBook.undo.title")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

async function apply(db: DatabaseAdapter, userId: string, step: UndoStep) {
  switch (step.op) {
    case "delete_movement":
      return db.deleteCompanyMovement(userId, step.id)
    case "delete_loan":
      return db.deleteCompanyLoan(userId, step.id)
    case "delete_expense":
      return db.deleteCompanyExpense(userId, step.id)
    case "clear_invoice":
      await db.updateInvoice(userId, step.id, { paidAccountId: null })
      return
    case "delete_account":
      return db.deleteCompanyAccount(userId, step.id)
  }
}
