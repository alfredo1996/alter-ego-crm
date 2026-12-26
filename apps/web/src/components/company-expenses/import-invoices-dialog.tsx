"use client"

import { formatDate } from "@alter-ego/kernel/dates"
import { formatList } from "@alter-ego/kernel/locale"
import { SegmentedButtons } from "@alter-ego/ui/page/segmented-buttons"
import { Button } from "@alter-ego/ui/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@alter-ego/ui/ui/dialog"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@alter-ego/ui/ui/select"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@alter-ego/ui/ui/table"
import { toast } from "@alter-ego/ui/use-toast"
import { cn } from "@alter-ego/ui/utils"
import Link from "next/link"
import { useTranslations } from "next-intl"
import { useState } from "react"

import { handOffClick } from "@/components/company-files/fill-band"
import { readErrorText, refusedFileText } from "@/components/company-files/read-error"
import { uploadErrorText } from "@/components/company-files/upload-error"
import { useCreateCompanyExpense } from "@/hooks/use-company-expenses"
import { FileUploadError, handOver, newFill, useChangeFiles, writeWithInvoiceFiles, type FileFill } from "@/hooks/use-company-files"
import { COST_CATEGORY_LABELS, round2 } from "@/lib/cash-book"
import { categoryText } from "@/lib/cash-words"
import { duplicateCost, quotedItems, sumStated } from "@/lib/fattura-pa"
import { type ImportApart, type ImportRow } from "@/lib/invoice-files-zip"
import { eurCents } from "@/lib/invoices"
import { sentenceCase } from "@/lib/translate"

import type { CompanyExpense, CompanyExpenseCategory, CreateCompanyExpenseInput } from "@/types"

/** What Import Invoices opens on: the files read, and where they came from. */
export interface ImportBatch {
  /** One per opening, so a new batch starts a new list. */
  id: number
  /** The zip's name, when the files came from one. */
  zip: string | null
  rows: ImportRow[]
  apart: ImportApart[]
}

type Choice = "add" | "skip"

/** A received invoice as a cost: not paid from an account, so it shows in You Owe Suppliers. Nothing is computed. */
function costInput(row: ImportRow, category: CompanyExpenseCategory): CreateCompanyExpenseInput {
  const d = row.draft
  return {
    description: d.description.trim(),
    category,
    amount: round2(Number(d.amount)),
    vat: round2(Number(d.vat)),
    date: new Date(`${d.date}T00:00:00`),
    isRecurring: false,
    recurrenceMonths: null,
    accountId: null,
    paidByOwner: false,
    recurringExpenseId: null,
    documentRef: d.documentRef.trim() || null,
    project: null,
    notes: d.notes.trim() || null,
    collaboratorId: null,
    engagementId: null,
    forMonth: null,
  }
}

/**
 * Import Invoices: one row per received invoice read from several files or the cassetto fiscale's zip,
 * each Add or Skip with its category and an Edit that opens New Cost filled with that row. Nothing is
 * written until the footer button: then the costs go one after another, and a failure stops there.
 */
export function ImportInvoicesDialog({
  userId,
  batch,
  expenses,
  hidden,
  onClose,
  onEdit,
}: {
  userId: string | undefined
  /** null: closed. */
  batch: ImportBatch | null
  /** Every cost as it is now: a row is a duplicate of one added a moment ago, by Edit or by the list. */
  expenses: CompanyExpense[]
  /** New Cost is open on a row: the list waits, with its choices, behind it. */
  hidden: boolean
  onClose: () => void
  /** Opens New Cost on a row; `saved` takes the rows of the files that cost was added with out of the list. */
  onEdit: (fill: FileFill, saved: (files: File[]) => void) => void
}) {
  // The list, and its choices, live above the dialog's content: a closed dialog under New Cost keeps them.
  return batch && <ImportList key={batch.id} userId={userId} batch={batch} expenses={expenses} hidden={hidden} onClose={onClose} onEdit={onEdit} />
}

function ImportList({
  userId,
  batch,
  expenses,
  hidden,
  onClose,
  onEdit,
}: {
  userId: string | undefined
  batch: ImportBatch
  expenses: CompanyExpense[]
  hidden: boolean
  onClose: () => void
  onEdit: (fill: FileFill, saved: (files: File[]) => void) => void
}) {
  const t = useTranslations()
  const createExpense = useCreateCompanyExpense(userId)
  const changeFiles = useChangeFiles(userId)
  const [choices, setChoices] = useState<Record<number, Choice>>({})
  const [categories, setCategories] = useState<Record<number, CompanyExpenseCategory>>({})
  /** The rows added, one by one or by Edit: they leave the list. */
  const [added, setAdded] = useState<number[]>([])
  const [saving, setSaving] = useState(false)
  /** The apart row whose Record It as an Invoice asked first, while costs are still to add. */
  const [leaving, setLeaving] = useState<number | null>(null)

  const rows = batch.rows.flatMap((row, i) => (added.includes(i) ? [] : [{ row, i }]))
  /** A cost recorded already (live: one added a moment ago counts), or a row above that is still in the list. */
  const dupOf = (row: ImportRow) => duplicateCost(expenses, row.draft)
  const repeatOf = (row: ImportRow) => (row.repeat && !added.includes(batch.rows.indexOf(row.repeat)) ? row.repeat : undefined)
  const choiceOf = (i: number): Choice => choices[i] ?? (dupOf(batch.rows[i]!) || repeatOf(batch.rows[i]!) ? "skip" : "add")
  const categoryOf = (i: number) => categories[i] ?? batch.rows[i]!.draft.category
  const adding = rows.filter(({ i }) => choiceOf(i) === "add")
  const net = sumStated(adding.map(({ row }) => row.draft.amount))
  const vat = sumStated(adding.map(({ row }) => row.draft.vat))

  async function addAll() {
    setSaving(true)
    let done = 0
    for (const { row, i } of adding) {
      try {
        await writeWithInvoiceFiles({
          userId: userId ?? "",
          target: "cost",
          draft: { picked: [row.file], removed: [] },
          changeFiles,
          write: (files) => createExpense.mutateAsync({ ...costInput(row, categoryOf(i)), ...(files !== undefined && { files }) }),
        })
      } catch (err) {
        // Stop here: the rows not yet written stay in the list, and the file that failed is named.
        setSaving(false)
        toast({
          variant: "destructive",
          title: t("fill.import.failedTitle", { name: row.file.name }),
          description: err instanceof FileUploadError ? uploadErrorText(t, err) : t("fill.import.failedText"),
        })
        return
      }
      done++
      setAdded((a) => [...a, i])
    }
    setSaving(false)
    toast({ title: t("fill.import.added", { count: done }) })
    onClose()
  }

  /** The line under a row, and whether it warns: a duplicate does, in red and in words. */
  const noteOf = (row: ImportRow): { text: string; warn: boolean } | null => {
    const dup = dupOf(row)
    if (dup) return { text: t("fill.import.duplicateNote", { date: formatDate(dup.date, "d MMM") }), warn: true }
    const repeat = repeatOf(row)
    if (repeat) return { text: t("fill.import.repeatNote", { file: repeat.file.name }), warn: true }
    if (row.draft.vat === "0.00" && row.invoice.supplier.country !== "" && row.invoice.supplier.country !== "IT" && row.invoice.summary.every((s) => s.natura === "")) {
      return { text: t("fill.import.foreignNote"), warn: false }
    }
    const quoted = quotedItems(row.invoice, t)
    return quoted.length > 0 ? { text: t("fill.import.quotedNote", { items: sentenceCase(formatList(quoted)), count: quoted.length }), warn: false } : null
  }
  const note = (row: ImportRow, className: string) => {
    const n = noteOf(row)
    return n && <div className={cn(className, n.warn ? "text-destructive" : "text-muted-foreground")}>{n.text}</div>
  }

  /** The line under a file the list cannot add: why. */
  const apartText = (a: ImportApart) => {
    switch (a.kind) {
      case "issued":
        return t("fill.import.apartIssued", { number: a.invoice.number, customer: a.client.name })
      case "refused":
        if (a.refusal.kind === "several") return t("fill.import.apartSeveral", { count: a.refusal.count })
        return a.refusal.kind === "credit"
          ? t("fill.import.apartCredit", { name: a.invoice.supplier.name, number: a.invoice.number })
          : t("fill.import.apartIntegration", { number: a.invoice.number })
      case "problem":
        return refusedFileText(t, a.file, a.problem)
      case "unreadable":
        return a.error.code === "pdf" ? t("fill.import.apartPdf") : t("files.viewer.fileError", { message: readErrorText(t, a.error) })
    }
  }

  const choose = (i: number, choice: Choice) => setChoices((c) => ({ ...c, [i]: choice }))
  // Added by Edit: the rows of the files that cost was saved with leave the list (the same file dropped again counts).
  const edit = ({ row, i }: { row: ImportRow; i: number }) =>
    onEdit(newFill(row.file, row.invoice, categoryOf(i)), (files) =>
      setAdded((a) => [...a, ...batch.rows.flatMap((r, j) => (!a.includes(j) && files.some((f) => f.name === r.file.name && f.size === r.file.size) ? [j] : []))]),
    )

  const categoryPicker = ({ row, i }: { row: ImportRow; i: number }) => (
    <Select value={categoryOf(i)} onValueChange={(c) => setCategories((m) => ({ ...m, [i]: c as CompanyExpenseCategory }))}>
      <SelectTrigger aria-label={t("fill.import.categoryLabel", { supplier: row.draft.description, document: row.draft.documentRef })} className="w-full sm:w-44">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {(Object.keys(COST_CATEGORY_LABELS) as CompanyExpenseCategory[]).map((value) => (
          <SelectItem key={value} value={value}>
            {categoryText(t, value)}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
  const addSkip = ({ row, i }: { row: ImportRow; i: number }) => (
    <SegmentedButtons
      aria-label={t("fill.import.groupLabel", { supplier: row.draft.description, document: row.draft.documentRef })}
      value={choiceOf(i)}
      options={[
        { value: "add", label: t("fill.import.add") },
        { value: "skip", label: t("fill.import.skip") },
      ]}
      onChange={(c) => choose(i, c)}
    />
  )

  // The choices outlive the dialog's content (Edit hides it), and the guard of DialogContent does not:
  // back on the list, the list itself holds the dialog open.
  const touched = added.length > 0 || Object.keys(choices).length > 0 || Object.keys(categories).length > 0
  const keep = (e: Event) => {
    if (touched) e.preventDefault()
  }

  return (
    // Not closable while the costs are being written: the loop would go on behind a closed list.
    <Dialog open={!hidden} onOpenChange={(open) => !open && !saving && onClose()}>
    <DialogContent
      size="2xl"
      onInteractOutside={keep}
      onEscapeKeyDown={keep}
      className="max-sm:left-0 max-sm:top-0 max-sm:h-dvh max-sm:max-h-none max-sm:w-screen max-sm:max-w-none max-sm:translate-x-0 max-sm:translate-y-0 max-sm:rounded-none"
    >
      <DialogHeader>
        <DialogTitle>{t("fill.import.title")}</DialogTitle>
        <DialogDescription>
          {t("fill.import.description", { count: batch.rows.length + batch.apart.length, zip: batch.zip ? "yes" : "no", source: batch.zip ?? "" })}
        </DialogDescription>
      </DialogHeader>

      <div className="flex flex-wrap gap-2 text-sm text-muted-foreground" aria-live="polite">
        <span>{t("fill.import.toAdd", { count: adding.length })}</span>
        <span aria-hidden>·</span>
        <span>{t("fill.import.skipped", { count: rows.length - adding.length })}</span>
        {batch.apart.length > 0 && (
          <>
            <span aria-hidden>·</span>
            <span>{t("fill.import.apart", { count: batch.apart.length })}</span>
          </>
        )}
      </div>

      {/* A disabled fieldset turns every choice, category and Edit in the list off while it is written. */}
      <fieldset disabled={saving} className="min-w-0 space-y-4 border-0 p-0">
      {rows.length > 0 && (
        <>
          <div className="hidden sm:block">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t("fill.import.colAdd")}</TableHead>
                  <TableHead>{t("fill.import.colSupplier")}</TableHead>
                  <TableHead>{t("fill.import.colDocument")}</TableHead>
                  <TableHead>{t("fill.import.colDate")}</TableHead>
                  <TableHead className="text-right">{t("fill.import.colNet")}</TableHead>
                  <TableHead className="text-right">{t("fill.import.colVat")}</TableHead>
                  <TableHead>{t("fill.import.colCategory")}</TableHead>
                  <TableHead>
                    <span className="sr-only">{t("fill.import.colEdit")}</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((r) => (
                  <TableRow key={r.i} className={cn(choiceOf(r.i) === "skip" && "opacity-60")}>
                    <TableCell>{addSkip(r)}</TableCell>
                    <TableCell className="max-w-56">
                      <div className="font-medium [overflow-wrap:anywhere]">{r.row.draft.description}</div>
                      <div className="text-xs text-muted-foreground [overflow-wrap:anywhere]">{r.row.file.name}</div>
                      {note(r.row, "text-xs")}
                    </TableCell>
                    <TableCell>{r.row.draft.documentRef}</TableCell>
                    <TableCell className="whitespace-nowrap">{formatDate(new Date(`${r.row.draft.date}T00:00:00`), "d MMM")}</TableCell>
                    <TableCell className="text-right tabular-nums">{eurCents(Number(r.row.draft.amount))}</TableCell>
                    <TableCell className="text-right tabular-nums">{eurCents(Number(r.row.draft.vat))}</TableCell>
                    <TableCell>{categoryPicker(r)}</TableCell>
                    <TableCell>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        aria-label={t("fill.import.editLabel", { supplier: r.row.draft.description, document: r.row.draft.documentRef })}
                        onClick={() => edit(r)}
                      >
                        {t("fill.import.edit")}
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          <ul className="space-y-3 sm:hidden">
            {rows.map((r) => (
              <li key={r.i} className={cn("space-y-3 rounded-xl border p-3", choiceOf(r.i) === "skip" && "opacity-60")}>
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-medium [overflow-wrap:anywhere]">{r.row.draft.description}</p>
                    <p className="text-xs text-muted-foreground">
                      {r.row.draft.documentRef} · {formatDate(new Date(`${r.row.draft.date}T00:00:00`), "d MMM")}
                    </p>
                  </div>
                  <div className="text-right tabular-nums">
                    <p className="font-medium">{eurCents(Number(r.row.draft.amount))}</p>
                    <p className="text-xs text-muted-foreground">+ {t("fill.import.colVat")} {eurCents(Number(r.row.draft.vat))}</p>
                  </div>
                </div>
                {note(r.row, "text-xs")}
                {categoryPicker(r)}
                <div className="flex items-center justify-between gap-2">
                  {addSkip(r)}
                  <Button
                    type="button"
                    variant="outline"
                    aria-label={t("fill.import.editLabel", { supplier: r.row.draft.description, document: r.row.draft.documentRef })}
                    onClick={() => edit(r)}
                  >
                    {t("fill.import.edit")}
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        </>
      )}

      {batch.apart.length > 0 && (
        <section aria-labelledby="import-apart" className="space-y-2">
          <h3 id="import-apart" className="text-sm font-semibold">
            {t("fill.import.apartTitle")}
          </h3>
          <ul className="divide-y rounded-xl border">
            {batch.apart.map((a, n) => (
              <li key={n} className="flex flex-wrap items-center justify-between gap-2 p-3">
                <div className="min-w-0 flex-1 basis-56">
                  <p className="text-sm font-medium [overflow-wrap:anywhere]">{a.file.name}</p>
                  <p className="text-xs text-muted-foreground">{apartText(a)}</p>
                  {leaving === n && a.kind === "issued" && <p className="mt-1 text-xs font-medium">{t("fill.import.leaveText", { count: adding.length })}</p>}
                </div>
                {a.kind === "issued" && (
                  <div className="flex flex-wrap gap-2 max-sm:w-full">
                    {leaving === n && (
                      <Button type="button" variant="outline" size="sm" className="max-sm:flex-1" onClick={() => setLeaving(null)}>
                        {t("fill.import.stay")}
                      </Button>
                    )}
                    <Button asChild variant="outline" size="sm" className="max-sm:flex-1">
                      <Link
                        href="/invoices"
                        onClick={(e) => {
                          // Leaving drops the list: ask once while costs are still to add.
                          if (adding.length > 0 && leaving !== n) {
                            e.preventDefault()
                            setLeaving(n)
                            return
                          }
                          handOffClick(() => handOver("invoice", newFill(a.file, a.invoice)))(e)
                        }}
                      >
                        {leaving === n ? t("fill.import.leave") : t("fill.recordAsInvoice")}
                      </Link>
                    </Button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
      </fieldset>

      <DialogFooter className="items-center gap-2 sm:justify-between">
        <p className="text-sm text-muted-foreground">
          {adding.length > 0 ? t("fill.import.totals", { net: eurCents(Number(net)), vat: eurCents(Number(vat)) }) : t("fill.import.nothing")}
        </p>
        <div className="flex flex-wrap justify-end gap-2 max-sm:w-full">
          <Button type="button" variant="outline" className="max-sm:flex-1" disabled={saving} onClick={onClose}>
            {t("kit.cancel")}
          </Button>
          <Button type="button" className="max-sm:flex-1" disabled={adding.length === 0 || saving} onClick={() => void addAll()}>
            {saving ? t("fill.import.adding") : t("fill.import.submit", { count: adding.length })}
          </Button>
        </div>
      </DialogFooter>
    </DialogContent>
    </Dialog>
  )
}
