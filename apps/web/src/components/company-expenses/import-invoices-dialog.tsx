"use client"

import { formatDate } from "@alter-ego/kernel/dates"
import { SegmentedButtons } from "@alter-ego/ui/page/segmented-buttons"
import { Button } from "@alter-ego/ui/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@alter-ego/ui/ui/dialog"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@alter-ego/ui/ui/select"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@alter-ego/ui/ui/table"
import { toast } from "@alter-ego/ui/use-toast"
import Link from "next/link"
import { useTranslations } from "next-intl"
import { useState } from "react"

import { readErrorText } from "@/components/company-files/read-error"
import { uploadErrorText } from "@/components/company-files/upload-error"
import { useCreateCompanyExpense } from "@/hooks/use-company-expenses"
import { FileUploadError, handOver, newFill, useChangeFiles, writeWithInvoiceFiles, type FileFill } from "@/hooks/use-company-files"
import { COST_CATEGORY_LABELS, round2 } from "@/lib/cash-book"
import { categoryText } from "@/lib/cash-words"
import { sumStated } from "@/lib/fattura-pa"
import { type ImportApart, type ImportRow } from "@/lib/invoice-files-zip"
import { eurCents } from "@/lib/invoices"

import type { CompanyExpenseCategory, CreateCompanyExpenseInput } from "@/types"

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
  hidden,
  onClose,
  onEdit,
}: {
  userId: string | undefined
  /** null: closed. */
  batch: ImportBatch | null
  /** New Cost is open on a row: the list waits, with its choices, behind it. */
  hidden: boolean
  onClose: () => void
  /** Opens New Cost on a row; `saved` takes the row out of the list once that cost is added. */
  onEdit: (fill: FileFill, saved: () => void) => void
}) {
  return (
    <Dialog open={batch !== null && !hidden} onOpenChange={(open) => !open && onClose()}>
      {/* The list, and its choices, live above the content: a closed dialog under New Cost keeps them. */}
      {batch && <ImportList key={batch.id} userId={userId} batch={batch} onClose={onClose} onEdit={onEdit} />}
    </Dialog>
  )
}

function ImportList({
  userId,
  batch,
  onClose,
  onEdit,
}: {
  userId: string | undefined
  batch: ImportBatch
  onClose: () => void
  onEdit: (fill: FileFill, saved: () => void) => void
}) {
  const t = useTranslations()
  const createExpense = useCreateCompanyExpense(userId)
  const changeFiles = useChangeFiles(userId)
  const [choices, setChoices] = useState<Record<number, Choice>>({})
  const [categories, setCategories] = useState<Record<number, CompanyExpenseCategory>>({})
  /** The rows added, one by one or by Edit: they leave the list. */
  const [added, setAdded] = useState<number[]>([])
  const [saving, setSaving] = useState(false)

  const rows = batch.rows.flatMap((row, i) => (added.includes(i) ? [] : [{ row, i }]))
  const choiceOf = (i: number): Choice => choices[i] ?? (batch.rows[i]!.duplicate ? "skip" : "add")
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

  const noteOf = (row: ImportRow) =>
    row.duplicate
      ? t("fill.import.duplicateNote", { date: formatDate(row.duplicate.date, "d MMM") })
      : row.draft.vat === "0.00" && row.invoice.supplier.country !== "" && row.invoice.supplier.country !== "IT" && row.invoice.summary.every((s) => s.natura === "")
        ? t("fill.import.foreignNote")
        : row.invoice.withholding.length > 0 || row.invoice.pensionFunds.length > 0 || row.invoice.stampDuty !== ""
          ? t("fill.import.quotedNote")
          : ""

  const choose = (i: number, choice: Choice) => setChoices((c) => ({ ...c, [i]: choice }))
  const edit = ({ row, i }: { row: ImportRow; i: number }) => onEdit(newFill(row.file, row.invoice, categoryOf(i)), () => setAdded((a) => [...a, i]))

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

  return (
    <DialogContent
      size="2xl"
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
                  <TableRow key={r.i}>
                    <TableCell>{addSkip(r)}</TableCell>
                    <TableCell className="max-w-56">
                      <div className="font-medium [overflow-wrap:anywhere]">{r.row.draft.description}</div>
                      <div className="text-xs text-muted-foreground [overflow-wrap:anywhere]">{r.row.file.name}</div>
                      {noteOf(r.row) && <div className="text-xs text-muted-foreground">{noteOf(r.row)}</div>}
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
              <li key={r.i} className="space-y-3 rounded-xl border p-3">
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
                {noteOf(r.row) && <p className="text-xs text-muted-foreground">{noteOf(r.row)}</p>}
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
            {batch.apart.map((a) => (
              <li key={a.file.name} className="flex flex-wrap items-center justify-between gap-2 p-3">
                <div className="min-w-0 flex-1 basis-56">
                  <p className="text-sm font-medium [overflow-wrap:anywhere]">{a.file.name}</p>
                  <p className="text-xs text-muted-foreground">
                    {a.kind === "issued"
                      ? t("fill.import.apartIssued", { number: a.invoice.number, customer: a.client.name })
                      : a.error.code === "pdf"
                        ? t("fill.import.apartPdf")
                        : t("files.viewer.fileError", { message: readErrorText(t, a.error) })}
                  </p>
                </div>
                {a.kind === "issued" && (
                  <Button asChild variant="outline" size="sm" className="max-sm:w-full">
                    <Link href="/invoices" onClick={() => handOver("invoice", newFill(a.file, a.invoice))}>
                      {t("fill.recordAsInvoice")}
                    </Link>
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      <DialogFooter className="items-center gap-2 sm:justify-between">
        <p className="text-sm text-muted-foreground">
          {adding.length > 0 ? t("fill.import.totals", { net: eurCents(Number(net)), vat: eurCents(Number(vat)) }) : t("fill.import.nothing")}
        </p>
        <div className="flex flex-wrap justify-end gap-2 max-sm:w-full">
          <Button type="button" variant="outline" className="max-sm:flex-1" onClick={onClose}>
            {t("kit.cancel")}
          </Button>
          <Button type="button" className="max-sm:flex-1" disabled={adding.length === 0 || saving} onClick={() => void addAll()}>
            {saving ? t("fill.import.adding") : t("fill.import.submit", { count: adding.length })}
          </Button>
        </div>
      </DialogFooter>
    </DialogContent>
  )
}
