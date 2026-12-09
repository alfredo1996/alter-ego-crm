"use client"

import { formatYearMonth, isoDate } from "@alter-ego/kernel/dates"
import { Button } from "@alter-ego/ui/ui/button"
import { Checkbox } from "@alter-ego/ui/ui/checkbox"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@alter-ego/ui/ui/dialog"
import { Input } from "@alter-ego/ui/ui/input"
import { Label } from "@alter-ego/ui/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@alter-ego/ui/ui/select"
import { cn } from "@alter-ego/ui/utils"
import { useQueryClient } from "@tanstack/react-query"
import { AlertTriangle, CheckCircle2, Plus, Trash2 } from "lucide-react"
import { useLocale, useTranslations } from "next-intl"
import { useEffect, useMemo, useState } from "react"

import { ConfirmDeleteDialog } from "@/components/confirm-delete-dialog"
import { MoneyInput } from "@/components/money-input"
import { getBackend } from "@/lib/backend"
import { NON_CASH, dayLabel, round2 } from "@/lib/cash-book"
import { type DefaultLanguage } from "@/lib/default-description"
import { downloadCsv } from "@/lib/export"
import { eurCents } from "@/lib/invoices"
import {
  IN_KINDS,
  NO_CHOICES,
  OUT_KINDS,
  PrimaNotaError,
  bookAsLabel,
  detect,
  importedRecords,
  planImport,
} from "@/lib/prima-nota"
import { type Translator } from "@/lib/translate"
import { XlsxError, readXlsx } from "@/lib/xlsx"

import type { DatabaseAdapter } from "@/lib/backend"
import type { AppData, BookAs, Choices, Decision, ImportPlan, Part, ReviewItem, Workbook, Write } from "@/lib/prima-nota"
import type { ReactNode } from "react"

/** The queries the import writes to: refreshed once, at the end, not after each of a few hundred writes. */
export const IMPORT_QUERY_KEYS = ["companyAccounts", "companyMovements", "companyExpenses", "companyLoans", "invoices"]

/** The words of each code a workbook can fail with (XlsxError, PrimaNotaError): the page says it in the language. */
const ERRORS = {
  afterSaldo: "cashBook.import.errors.afterSaldo",
  badSheet: "cashBook.import.errors.badSheet",
  compression: "cashBook.import.errors.compression",
  date1904: "cashBook.import.errors.date1904",
  encrypted: "cashBook.import.errors.encrypted",
  entriesDamaged: "cashBook.import.errors.entriesDamaged",
  manyAccountRows: "cashBook.import.errors.manyAccountRows",
  monthColumn: "cashBook.import.errors.monthColumn",
  noAccountRow: "cashBook.import.errors.noAccountRow",
  noCentre: "cashBook.import.errors.noCentre",
  noLegs: "cashBook.import.errors.noLegs",
  noMonth: "cashBook.import.errors.noMonth",
  noSaldo: "cashBook.import.errors.noSaldo",
  noUscita: "cashBook.import.errors.noUscita",
  noWorkbook: "cashBook.import.errors.noWorkbook",
  notXlsx: "cashBook.import.errors.notXlsx",
  orphanSaldo: "cashBook.import.errors.orphanSaldo",
  saldoColumn: "cashBook.import.errors.saldoColumn",
  saldoDate: "cashBook.import.errors.saldoDate",
  saldoEmpty: "cashBook.import.errors.saldoEmpty",
  saldoName: "cashBook.import.errors.saldoName",
  saldoNumber: "cashBook.import.errors.saldoNumber",
  sheetMissing: "cashBook.import.errors.sheetMissing",
  tooLarge: "cashBook.import.errors.tooLarge",
  twoSheets: "cashBook.import.errors.twoSheets",
  zipDamaged: "cashBook.import.errors.zipDamaged",
} as const

const GOOD = "text-green-700 dark:text-green-400"
const WARN = "text-amber-700 dark:text-amber-400"

type Phase =
  /** previous: the workbook Change File left, whose decisions carry over to the rows that did not change. */
  | { phase: "pick"; error: string | null; previous?: Workbook }
  | { phase: "reading" }
  | { phase: "review"; name: string; workbook: Workbook }
  | { phase: "writing"; name: string; plan: ImportPlan; done: number }
  | { phase: "done" | "failed"; name: string; plan: ImportPlan; done: number; error: string | null }

/**
 * Import Excel: the prima nota workbook into the Cash Book, once (§4 of the
 * plan). The file is read in the browser and never uploaded. The owner sees
 * what will happen, decides the rows the workbook alone can't settle, sees the
 * check against the Saldo sheet, and only then writes, one record at a time.
 */
export function ImportDialog({
  userId,
  open,
  onOpenChange,
  onCloseAutoFocus,
  data,
  onUndo,
  onImported,
}: {
  userId: string | undefined
  open: boolean
  onOpenChange: (open: boolean) => void
  onCloseAutoFocus?: (event: Event) => void
  data: AppData
  /** Opens Undo Import in its place. */
  onUndo: () => void
  /** Every write went in: the Saldo day ("yyyy-MM-dd"), so the page can show the month the workbook ends on. */
  onImported?: (saldoDay: string) => void
}) {
  const t = useTranslations()
  const [busy, setBusy] = useState(false)
  // Decisions taken and not imported: closing asks first, so Esc or a stray X doesn't throw them away.
  const [decided, setDecided] = useState(0)
  const [confirming, setConfirming] = useState(false)
  const close = () => {
    if (busy) return
    if (decided > 0) setConfirming(true)
    else onOpenChange(false)
  }
  return (
    <>
      <Dialog open={open} onOpenChange={(next) => (next ? onOpenChange(true) : close())}>
        {/* Full screen on a phone: the review runs to several screens, and the gutters only took width from it. */}
        <DialogContent
          size="xl"
          className="max-sm:h-dvh max-sm:max-h-dvh max-sm:w-full max-sm:max-w-none max-sm:rounded-none max-sm:border-0"
          onCloseAutoFocus={onCloseAutoFocus}
          // A click beside it must not throw away the decisions taken.
          onInteractOutside={(e) => e.preventDefault()}
          onEscapeKeyDown={(e) => {
            if (!busy && decided === 0) return
            e.preventDefault()
            close()
          }}
        >
          {open && (
            <ImportFlow
              userId={userId}
              data={data}
              onBusy={setBusy}
              onDecided={setDecided}
              onClose={close}
              onUndo={() => {
                setDecided(0)
                onUndo()
              }}
              onImported={onImported}
            />
          )}
        </DialogContent>
      </Dialog>
      <ConfirmDeleteDialog
        open={confirming}
        onOpenChange={setConfirming}
        title={t("cashBook.import.discard.title")}
        description={t("cashBook.import.discard.description", { n: decided })}
        isPending={false}
        confirmLabel={t("cashBook.import.discard.confirm")}
        cancelLabel={t("cashBook.import.discard.keep")}
        onConfirm={() => {
          setConfirming(false)
          setDecided(0)
          onOpenChange(false)
        }}
      />
    </>
  )
}

/** How many things the owner decided: review rows, overlaps kept, estimate ticks. */
const decisionCount = (c: Choices) => Object.keys(c.decisions).length + c.keep.length + Object.keys(c.estimates).length

/**
 * The decisions that still apply to a workbook chosen again: a row's decision carries over when the row at that
 * place reads the same (description, money, document, note); anything else starts over.
 */
function carry(choices: Choices, before: Workbook | undefined, after: Workbook): Choices {
  if (!before) return NO_CHOICES
  const key = (wb: Workbook, ref: string) => {
    const r = wb.rows.find((x) => x.ref === ref)
    return r ? JSON.stringify([r.description, r.legs, r.credit, r.debit, r.documentRef, r.notes]) : null
  }
  const decisions = Object.fromEntries(
    Object.entries(choices.decisions).filter(([id]) => {
      const ref = id.split("#")[0]
      return id.startsWith("invoice:") || (key(before, ref) !== null && key(before, ref) === key(after, ref))
    }),
  )
  return { ...choices, decisions }
}

function ImportFlow({
  userId,
  data,
  onBusy,
  onDecided,
  onClose,
  onUndo,
  onImported,
}: {
  userId: string | undefined
  data: AppData
  onBusy: (busy: boolean) => void
  onDecided: (count: number) => void
  onClose: () => void
  onUndo: () => void
  onImported?: (saldoDay: string) => void
}) {
  const t = useTranslations()
  const lang: DefaultLanguage = useLocale() === "it" ? "it" : "en"
  const queryClient = useQueryClient()
  const [state, setState] = useState<Phase>({ phase: "pick", error: null })
  const [choices, setChoices] = useState<Choices>(NO_CHOICES)
  const workbook = state.phase === "review" ? state.workbook : null
  const plan = useMemo(() => (workbook ? planImport(workbook, data, choices, t, lang) : null), [workbook, data, choices, t, lang])
  const imported = importedRecords(data)
  const alreadyRecords = imported.expenses.length + imported.loans.length + imported.movements.length
  const alreadyIn = imported.accounts.length + alreadyRecords
  const previous = state.phase === "pick" ? state.previous : undefined
  const decided = state.phase === "review" || previous ? decisionCount(choices) : 0
  useEffect(() => onDecided(decided), [decided, onDecided])

  async function read(file: File) {
    setState({ phase: "reading" })
    try {
      const book = await readXlsx(await file.arrayBuffer())
      const workbook = detect(book.sheets)
      setChoices((c) => carry(c, previous, workbook))
      setState({ phase: "review", name: file.name, workbook })
    } catch (e) {
      // The message names sheet, row and column, never a cell: nothing else is shown or logged.
      const error = e instanceof XlsxError || e instanceof PrimaNotaError ? t(ERRORS[e.code as keyof typeof ERRORS] ?? "cashBook.import.unreadable", e.params) : t("cashBook.import.unreadable")
      setState({ phase: "pick", error, previous })
    }
  }

  const download = (name: string, plan: ImportPlan, status: string) =>
    downloadCsv(reportText(t, name, plan, status), `prima-nota-import-report_${isoDate(new Date())}.txt`, "text/plain;charset=utf-8;")

  async function run(name: string, frozen: ImportPlan) {
    // The rows it replaces are deleted for good: their data is saved before anything is written.
    if (frozen.overlaps.some((o) => o.replace)) download(name, frozen, t("cashBook.import.plan.report.saved", { n: frozen.writes.length }))
    onBusy(true)
    setState({ phase: "writing", name, plan: frozen, done: 0 })
    const ids = new Map<string, string>()
    let done = 0
    let error: string | null = null
    try {
      for (const w of frozen.writes) {
        await write(getBackend().db, userId!, w, ids)
        done++
        setState({ phase: "writing", name, plan: frozen, done })
      }
    } catch (e) {
      error = e instanceof Error ? e.message : t("cashBook.import.failed.refused")
    }
    await Promise.all(IMPORT_QUERY_KEYS.map((key) => queryClient.invalidateQueries({ queryKey: [key] })))
    onBusy(false)
    setState({ phase: error ? "failed" : "done", name, plan: frozen, done, error })
    setChoices(NO_CHOICES)
    if (!error) onImported?.(frozen.workbook.saldoDay)
  }

  const decide = (id: string, d: Decision | null) =>
    setChoices((c) => {
      const decisions = { ...c.decisions }
      if (d) decisions[id] = d
      else delete decisions[id]
      return { ...c, decisions }
    })

  if (state.phase === "writing") {
    const total = state.plan.writes.length
    return (
      <>
        <Header intro={false} t={t} />
        <div className="space-y-3 py-6">
          <p className="font-medium" aria-live="polite">
            {t("cashBook.import.writing.progress", { done: state.done, total })}
          </p>
          <Progress value={state.done} max={total} label={t("cashBook.import.writing.label")} />
          <p className="text-sm text-muted-foreground">{t("cashBook.import.writing.keepOpen")}</p>
        </div>
      </>
    )
  }

  if (state.phase === "done" || state.phase === "failed") {
    const failed = state.phase === "failed"
    const replaced = state.plan.overlaps.some((o) => o.replace)
    const report = () =>
      download(
        state.name,
        state.plan,
        t("cashBook.import.plan.report.written", { done: state.done, total: state.plan.writes.length, day: dayLabel(isoDate(new Date())) }) +
          (state.error ? t("cashBook.import.plan.report.stopped", { error: state.error }) : ""),
      )
    return (
      <>
        <Header intro={false} t={t} />
        <div className="space-y-4">
          {failed ? (
            <div role="alert" className="space-y-1 rounded-md border border-destructive/50 bg-destructive/5 p-3 text-sm">
              <p className="font-medium text-destructive">
                {t("cashBook.import.failed.title", { done: state.done, total: state.plan.writes.length })}
              </p>
              <p>{state.error}</p>
              <p className="text-muted-foreground">{t("cashBook.import.failed.tagged")}</p>
            </div>
          ) : (
            <div className="space-y-2">
              <p className={cn("flex items-center gap-2 font-medium", GOOD)}>
                <CheckCircle2 aria-hidden className="h-5 w-5 shrink-0" /> {t("cashBook.import.done.title", { n: state.done })}
              </p>
              <ul className="space-y-1 text-sm">
                {state.plan.check.accounts.map((a) => (
                  <li key={a.name}>
                    {t("cashBook.import.done.matches", { name: a.name, amount: eurCents(a.bank), day: dayLabel(a.day) })}
                  </li>
                ))}
              </ul>
              <p className="text-sm text-muted-foreground">{t("cashBook.import.done.retired", { replaced: replaced ? "yes" : "no" })}</p>
            </div>
          )}
        </div>
        <DialogFooter className="gap-2">
          {failed && (
            <Button variant="outline" onClick={onUndo}>
              {t("cashBook.import.undo")}
            </Button>
          )}
          <Button variant="outline" onClick={onClose}>
            {t("cashBook.import.close")}
          </Button>
          <Button onClick={report}>{t("cashBook.import.report")}</Button>
        </DialogFooter>
      </>
    )
  }

  if (state.phase !== "review" || !plan) {
    return (
      <>
        <Header intro t={t} />
        <div className="space-y-4 text-sm">
          {alreadyIn > 0 ? (
            <div role="status" className="space-y-2 rounded-md border border-amber-500/50 bg-amber-500/5 p-3">
              <p className={cn("flex items-center gap-2 font-medium", WARN)}>
                <AlertTriangle aria-hidden className="h-4 w-4 shrink-0" /> {t("cashBook.import.already.title")}
              </p>
              <p>{t("cashBook.import.already.body", { records: alreadyRecords, accounts: imported.accounts.length })}</p>
              <Button variant="outline" size="sm" onClick={onUndo}>
                {t("cashBook.import.undo")}
              </Button>
            </div>
          ) : (
            <ol className="list-decimal space-y-1 pl-5 text-muted-foreground">
              <li>{t("cashBook.import.steps.1")}</li>
              <li>{t("cashBook.import.steps.2")}</li>
              <li>{t("cashBook.import.steps.3")}</li>
              <li>{t("cashBook.import.steps.4")}</li>
              <li>{t("cashBook.import.steps.5")}</li>
            </ol>
          )}
          <div className="space-y-2">
            <Label htmlFor="import-file">{t("cashBook.import.workbook")}</Label>
            <Input
              id="import-file"
              type="file"
              accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              disabled={alreadyIn > 0 || state.phase === "reading"}
              onChange={(e) => {
                const file = e.target.files?.[0]
                if (file) void read(file)
              }}
            />
            {state.phase === "reading" && <p aria-live="polite">{t("cashBook.import.reading")}</p>}
            {previous && decided > 0 && (
              <p className="text-muted-foreground">{t("cashBook.import.carry")}</p>
            )}
            {state.phase === "pick" && state.error && (
              <p role="alert" className="text-destructive">
                {state.error}
              </p>
            )}
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            {t("cashBook.import.cancel")}
          </Button>
        </DialogFooter>
      </>
    )
  }

  const undecided = plan.review.filter((i) => !i.decision)
  const ready = plan.blockers.length === 0 && plan.unresolved.length === 0 && plan.check.ok
  const waiting = [
    plan.blockers.length > 0 && t("cashBook.import.waiting.fix"),
    plan.unresolved.length > 0 && t("cashBook.import.waiting.decide", { n: plan.unresolved.length }),
    plan.blockers.length === 0 && !plan.check.ok && t("cashBook.import.waiting.match"),
  ].filter(Boolean)
  const status = ready ? t("cashBook.import.status.ready", { n: plan.writes.length }) : t("cashBook.import.status.off", { what: waiting.join(t("cashBook.import.status.and")) })
  const wb = state.workbook
  const months = wb.sheets.map((s) => s.ym)

  return (
    <>
      <Header intro t={t} />
      <div className="min-w-0 space-y-6 text-sm">
        <Section title={t("cashBook.import.file.title")}>
          <p>
            {t("cashBook.import.file.summary", {
              name: state.name,
              rows: plan.counts.rows,
              sheets: wb.sheets.length,
              from: formatYearMonth(months[0]),
              to: formatYearMonth(months.at(-1)!),
              day: dayLabel(wb.saldoDay),
            })}
          </p>
          <p className="text-muted-foreground">
            {t("cashBook.import.file.perSheet", { list: plan.counts.perSheet.map((s) => `${s.sheet} ${s.rows}`).join(" · ") })}
            {wb.empty.length > 0 && t("cashBook.import.file.empty", { n: wb.empty.length })}
          </p>
          <p className="rounded-md bg-muted px-3 py-2">
            <span className="font-medium">{t("cashBook.import.file.willDo")}</span>
            {willDo(plan, t)}
          </p>
          <ul aria-label={t("cashBook.import.file.accounts")} className="grid gap-2 sm:grid-cols-2">
            {plan.counts.byAccount.map((a, k) => {
              const matched = plan.accounts[k]?.matched
              return (
                <li key={a.name} className="rounded-md border p-3">
                  <p className="font-medium">{a.name}</p>
                  <p className="tabular-nums text-muted-foreground">
                    {t("cashBook.import.file.rows", { rows: a.rows, inAmount: eurCents(a.in), outAmount: eurCents(a.out) })}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {matched ? t("cashBook.import.file.used") : t("cashBook.import.file.new", { amount: eurCents(0), day: dayLabel(wb.openingDay) })}
                  </p>
                </li>
              )
            })}
          </ul>
          <Kinds title={t("cashBook.import.file.written")} kinds={plan.counts.byKind.filter((k) => k.written)} />
          <Kinds title={t("cashBook.import.file.reported")} kinds={plan.counts.byKind.filter((k) => !k.written)} />
          {plan.counts.splitRows > 0 && (
            <p className="text-muted-foreground">{t("cashBook.import.file.split", { n: plan.counts.splitRows })}</p>
          )}
          {plan.counts.estimatedDates > 0 && (
            <p className="text-muted-foreground">{t("cashBook.import.file.dates", { n: plan.counts.estimatedDates })}</p>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" size="sm" onClick={() => download(state.name, plan, t("cashBook.import.plan.report.notYet"))}>
              {t("cashBook.import.report")}
            </Button>
            <span className="text-muted-foreground">{t("cashBook.import.file.reportHint")}</span>
          </div>
        </Section>

        {plan.review.length > 0 && (
          <Section
            title={t("cashBook.import.review.title", { n: plan.review.length })}
            action={
              <Button
                variant="outline"
                size="sm"
                disabled={undecided.length === 0}
                onClick={() =>
                  setChoices((c) => ({
                    ...c,
                    decisions: { ...Object.fromEntries(undecided.map((i) => [i.id, start(i, i.suggested)])), ...c.decisions },
                  }))
                }
              >
                {t("cashBook.import.review.acceptAll")}
              </Button>
            }
          >
            <p className="text-muted-foreground">
              {t("cashBook.import.review.intro", { done: plan.review.length - plan.unresolved.length, total: plan.review.length })}
            </p>
            <ul className="space-y-3">
              {plan.review.map((item) => (
                <ReviewCard key={item.id} item={item} t={t} onDecide={(d) => decide(item.id, d)} />
              ))}
            </ul>
          </Section>
        )}

        {plan.collaboratorRows.length > 0 && (
          <Section title={t("cashBook.import.collab.title")}>
            <p className="text-muted-foreground">
              {t("cashBook.import.collab.intro")}
            </p>
            <ul className="space-y-3">
              {plan.collaboratorRows.map((r) => (
                <li key={r.ref} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
                  <span className="min-w-0">
                    {r.description}
                    <span className="block text-meta text-muted-foreground">
                      {t("cashBook.import.collab.who", { where: r.where, name: r.name })}
                    </span>
                  </span>
                  <Input
                    type="month"
                    aria-label={t("cashBook.import.collab.forMonth", { description: r.description })}
                    value={r.forMonth}
                    className="w-44"
                    onChange={(e) => {
                      const forMonth = e.target.value
                      if (forMonth) setChoices((c) => ({ ...c, forMonths: { ...c.forMonths, [r.ref]: forMonth } }))
                    }}
                  />
                </li>
              ))}
            </ul>
          </Section>
        )}

        {(plan.overlaps.length > 0 || plan.estimates.length > 0) && (
          <Section title={t("cashBook.import.overlap.title")}>
            {plan.overlaps.length > 0 && (
              <div className="space-y-2">
                <p className="text-muted-foreground">
                  {t("cashBook.import.overlap.intro")}
                </p>
                <ul className="space-y-2">
                  {plan.overlaps.map((o) => (
                    <li key={o.id} className="grid gap-2 rounded-md border p-3 sm:grid-cols-[1fr_1fr_auto] sm:items-center">
                      <div className="min-w-0">
                        <p className="text-xs text-muted-foreground">{t("cashBook.import.overlap.inApp")}</p>
                        <p className="font-medium [overflow-wrap:anywhere]">{o.existing.description}</p>
                        <p className="tabular-nums text-muted-foreground">
                          {dayLabel(o.existing.day)} · {eurCents(o.existing.amount)}
                        </p>
                        <p className="text-xs text-muted-foreground [overflow-wrap:anywhere]">{o.existing.details.join(" · ")}</p>
                      </div>
                      <div className="min-w-0">
                        <p className="text-xs text-muted-foreground">{t("cashBook.import.overlap.inWorkbook", { where: o.imported.where })}</p>
                        <p className="font-medium [overflow-wrap:anywhere]">{o.imported.description}</p>
                        <p className="tabular-nums text-muted-foreground">
                          {o.imported.dateEstimated ? t("cashBook.import.overlap.estimated", { day: dayLabel(o.imported.day) }) : dayLabel(o.imported.day)} ·{" "}
                          {eurCents(o.imported.amount)}
                        </p>
                        {o.imported.appDay && (
                          <p className="text-xs text-muted-foreground">{t("cashBook.import.overlap.keeps", { day: dayLabel(o.imported.appDay) })}</p>
                        )}
                      </div>
                      <Select
                        value={o.replace ? "replace" : "keep"}
                        onValueChange={(v) =>
                          setChoices((c) => ({ ...c, keep: v === "keep" ? [...c.keep, o.id] : c.keep.filter((id) => id !== o.id) }))
                        }
                      >
                        <SelectTrigger aria-label={t("cashBook.import.overlap.choice", { description: o.existing.description })} className="sm:w-64">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="replace">{t("cashBook.import.overlap.replace")}</SelectItem>
                          <SelectItem value="keep">{t("cashBook.import.overlap.keep")}</SelectItem>
                        </SelectContent>
                      </Select>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {plan.estimates.length > 0 && (
              <div className="space-y-2">
                <p className="text-muted-foreground">
                  {t("cashBook.import.estimates.intro")}
                </p>
                <ul className="space-y-2">
                  {plan.estimates.map((e) => {
                    const set = (patch: Partial<Choices["estimates"][string]>) =>
                      setChoices((c) => {
                        const was = c.estimates[e.key] ?? { link: e.sure, moveStart: e.startsEarly }
                        return { ...c, estimates: { ...c.estimates, [e.key]: { ...was, ...patch } } }
                      })
                    return (
                      <li key={e.key} className="space-y-2 rounded-md border p-3">
                        <p className="font-medium">
                          {t("cashBook.import.estimates.line", { name: e.estimate.description, payments: e.payments, total: eurCents(e.total) })}
                        </p>
                        {!e.sure && (
                          <p className="text-muted-foreground [overflow-wrap:anywhere]">
                            {t("cashBook.import.estimates.share", { payments: e.payments, sample: e.sample })}
                          </p>
                        )}
                        <Tick id={`link-${e.key}`} checked={e.link} onChange={(link) => set({ link })}>
                          {t("cashBook.import.estimates.link")}
                        </Tick>
                        {e.startsEarly && (
                          <Tick id={`start-${e.key}`} checked={e.moveStart} disabled={!e.link} onChange={(moveStart) => set({ moveStart })}>
                            {t("cashBook.import.estimates.start", { day: dayLabel(wb.openingDay), from: dayLabel(isoDate(e.estimate.date)) })}
                          </Tick>
                        )}
                      </li>
                    )
                  })}
                </ul>
              </div>
            )}
          </Section>
        )}

        <Section title={t("cashBook.import.check.title")}>
          <p className="text-muted-foreground">
            {t("cashBook.import.check.intro")}
          </p>
          <ul aria-label={t("cashBook.import.check.list")} className="space-y-1">
            {plan.check.accounts.map((a) => (
              <li key={a.name} className={cn("flex items-start gap-2 font-medium", a.ok ? GOOD : WARN)}>
                {a.ok ? <CheckCircle2 aria-hidden className="mt-0.5 h-4 w-4 shrink-0" /> : <AlertTriangle aria-hidden className="mt-0.5 h-4 w-4 shrink-0" />}
                <span className="min-w-0">{a.label}</span>
              </li>
            ))}
            {plan.check.problems.map((p) => (
              <li key={p} className={cn("flex items-start gap-2", WARN)}>
                <AlertTriangle aria-hidden className="mt-0.5 h-4 w-4 shrink-0" />
                <span className="min-w-0 [overflow-wrap:anywhere]">{p}</span>
              </li>
            ))}
          </ul>
          {!plan.check.ok && plan.blockers.length === 0 && (
            <p>{t("cashBook.import.check.off")}</p>
          )}
          {plan.blockers.length > 0 && (
            <ul role="alert" className="space-y-1 rounded-md border border-destructive/50 bg-destructive/5 p-3 text-destructive">
              {plan.blockers.map((b) => (
                <li key={b} className="[overflow-wrap:anywhere]">
                  {b}
                </li>
              ))}
            </ul>
          )}
        </Section>
      </div>
      {/* Sticky: Import and why it is off stay in sight however far the list scrolls; on a phone the reason reads first. */}
      <div className="sticky -bottom-6 z-10 -mx-6 -mb-6 flex flex-col gap-3 border-t bg-background px-6 py-4 sm:flex-row sm:items-center sm:justify-between">
        <p role="status" className={cn("text-sm", ready ? GOOD : "text-muted-foreground")}>
          {status}
        </p>
        <div className="grid shrink-0 grid-cols-2 gap-2 sm:flex">
          <Button variant="outline" onClick={onClose}>
            {t("cashBook.import.cancel")}
          </Button>
          <Button variant="outline" onClick={() => setState({ phase: "pick", error: null, previous: wb })}>
            {t("cashBook.import.changeFile")}
          </Button>
          <Button className="order-first col-span-2 sm:order-none" disabled={!ready} onClick={() => void run(state.name, plan)}>
            {t("cashBook.import.import")}
          </Button>
        </div>
      </div>
    </>
  )
}

function Kinds({ title, kinds }: { title: string; kinds: { label: string; count: number }[] }) {
  if (kinds.length === 0) return null
  return (
    <div>
      <p className="font-medium">{title}</p>
      <ul aria-label={title} className="mt-1 grid gap-x-6 sm:grid-cols-2">
        {kinds.map((k) => (
          <li key={k.label} className="flex justify-between gap-3 border-b border-dashed py-1">
            <span className="min-w-0">{k.label}</span>
            <span className="tabular-nums">{k.count}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}

/** The writes in one plain sentence. */
function willDo(plan: ImportPlan, t: Translator): string {
  const n = (op: Write["op"], test: (w: Write) => boolean = () => true) => plan.writes.filter((w) => w.op === op && test(w)).length
  const created = n("create_account")
  const matched = n("update_account")
  const records = n("expense") + n("loan") + n("movement")
  const paid = n("update_invoice", (w) => w.op === "update_invoice" && !!w.input.paidAccountId && w.input.paidAccountId !== NON_CASH) + n("create_invoice")
  const settled = n("update_invoice", (w) => w.op === "update_invoice" && w.input.paidAccountId === NON_CASH)
  const deleted = n("delete_expense") + n("delete_loan")
  const estimates = n("update_estimate")
  const parts = [
    created && t("cashBook.import.will.create", { n: created }),
    matched && t("cashBook.import.will.use", { n: matched }),
    t("cashBook.import.will.write", { n: records }),
    paid && t("cashBook.import.will.paid", { n: paid }),
    settled && t("cashBook.import.will.settled", { n: settled }),
    deleted && t("cashBook.import.will.deleted", { n: deleted }),
    estimates && t("cashBook.import.will.estimates", { n: estimates }),
  ].filter(Boolean) as string[]
  // "a, b and c": the last two joined by the language's "and".
  const list = parts.length > 1 ? `${parts.slice(0, -1).join(", ")}${t("cashBook.import.status.and")}${parts.at(-1)}` : parts[0]
  return `${list.charAt(0).toUpperCase()}${list.slice(1)}.`
}

/** intro: the promise before Import is pressed; after it, the screen says what happened. */
function Header({ intro, t }: { intro: boolean; t: Translator }) {
  return (
    <DialogHeader>
      <DialogTitle>{t("cashBook.import.title")}</DialogTitle>
      <DialogDescription>{t(intro ? "cashBook.import.intro" : "cashBook.import.after")}</DialogDescription>
    </DialogHeader>
  )
}

function Section({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section aria-label={title} className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-1">
        <h3 className="font-semibold">{title}</h3>
        {action}
      </div>
      {children}
    </section>
  )
}

function Tick({ id, checked, disabled, onChange, children }: { id: string; checked: boolean; disabled?: boolean; onChange: (v: boolean) => void; children: ReactNode }) {
  return (
    <div className="flex items-start gap-2">
      <Checkbox id={id} checked={checked} disabled={disabled} onCheckedChange={(v) => onChange(v === true)} className="mt-0.5" />
      <Label htmlFor={id} className="font-normal leading-snug">
        {children}
      </Label>
    </div>
  )
}

export function Progress({ value, max, label }: { value: number; max: number; label: string }) {
  const pct = max > 0 ? Math.round((value / max) * 100) : 0
  return (
    <div role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={max} aria-valuenow={value} className="h-2 w-full rounded-full bg-muted">
      <div className="h-2 rounded-full bg-primary transition-all" style={{ width: `${pct}%` }} />
    </div>
  )
}

/** A decision for this option, filled from what the workbook suggests. */
function start(item: ReviewItem, option: string): Decision {
  const amount = item.amount ?? 0
  let parts: Part[] | undefined
  if (option === "split") {
    parts = (item.parts ?? []).map((p) => ({ ...p }))
    if (parts.length < 2) parts.push({ as: amount >= 0 ? "income" : "cost", amount: 0, description: "" })
  }
  return {
    option,
    parts,
    clientId: item.invoice?.clientId ?? undefined,
    amount: item.invoice?.amount,
    vat: item.invoice?.vat,
    gross: item.gross ?? undefined,
    invoiceId: item.invoiceId ?? (item.openInvoices?.length === 1 ? item.openInvoices[0].id : undefined),
  }
}

function ReviewCard({ item, t, onDecide }: { item: ReviewItem; t: Translator; onDecide: (d: Decision | null) => void }) {
  const d = item.decision
  const amount = item.amount ?? 0
  const label = (o: { id: string; label: string }) => (o.id === item.suggested ? t("cashBook.import.card.suggested", { label: o.label }) : o.label)
  return (
    <li className={cn("space-y-2 rounded-md border p-3", d && !item.problem && "border-green-600/40")}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <p className="font-medium [overflow-wrap:anywhere]">{item.what}</p>
          <p className="text-xs text-muted-foreground">
            {[item.where, item.account, item.day && dayLabel(item.day)].filter(Boolean).join(" · ")}
          </p>
        </div>
        {item.amount !== null && <p className={cn("font-medium tabular-nums", amount > 0 && GOOD)}>{eurCents(amount)}</p>}
      </div>
      <p className="text-muted-foreground">{item.why}</p>
      <Select value={d?.option ?? ""} onValueChange={(option) => onDecide(start(item, option))}>
        <SelectTrigger aria-label={t("cashBook.import.card.whatIs", { where: item.where })} className="w-full sm:w-96">
          <SelectValue placeholder={t("cashBook.import.card.choose")} />
        </SelectTrigger>
        <SelectContent>
          {item.options.map((o) => (
            <SelectItem key={o.id} value={o.id}>
              {label(o)}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {d?.option === "split" && <SplitEditor amount={amount} parts={d.parts ?? []} t={t} onChange={(parts) => onDecide({ ...d, parts })} />}
      {(d?.option === "create_invoice" || d?.option === "platform_invoice") && (
        <div className="grid gap-3 sm:grid-cols-3">
          <div className="space-y-1">
            <Label htmlFor={`${item.id}-client`}>{t("cashBook.import.card.client")}</Label>
            <Select value={d.clientId ?? ""} onValueChange={(clientId) => onDecide({ ...d, clientId })}>
              <SelectTrigger id={`${item.id}-client`}>
                <SelectValue placeholder={t("cashBook.import.card.pickClient")} />
              </SelectTrigger>
              <SelectContent>
                {(item.clients ?? []).map((c) => (
                  <SelectItem key={c.id} value={c.id}>
                    {c.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          {d.option === "create_invoice" ? (
            <>
              <Amount id={`${item.id}-amount`} label={t("cashBook.import.card.net")} value={d.amount} onChange={(v) => onDecide({ ...d, amount: v })} />
              <Amount id={`${item.id}-vat`} label={t("cashBook.import.card.vat")} value={d.vat} onChange={(v) => onDecide({ ...d, vat: v })} />
              <p className="text-muted-foreground sm:col-span-3">
                {t("cashBook.import.card.invoice", { number: item.invoice?.number ?? "", total: eurCents(round2((d.amount ?? 0) + (d.vat ?? 0))) })}
              </p>
            </>
          ) : (
            <>
              <Amount id={`${item.id}-gross`} label={t("cashBook.import.card.gross")} value={d.gross} onChange={(v) => onDecide({ ...d, gross: v })} />
              <p className="self-end pb-2 text-muted-foreground">
                {t("cashBook.import.card.commission", { amount: eurCents(Math.max(0, round2((d.gross ?? 0) - amount))) })}
              </p>
            </>
          )}
        </div>
      )}
      {d?.option === "platform_existing" && (
        <div className="space-y-1">
          <Label htmlFor={`${item.id}-invoice`}>{t("cashBook.import.card.invoiceItPays")}</Label>
          <Select value={d.invoiceId ?? ""} onValueChange={(invoiceId) => onDecide({ ...d, invoiceId })}>
            <SelectTrigger id={`${item.id}-invoice`} className="w-full sm:w-96">
              <SelectValue placeholder={t("cashBook.import.card.pickInvoice")} />
            </SelectTrigger>
            <SelectContent>
              {(item.openInvoices ?? []).map((i) => (
                <SelectItem key={i.id} value={i.id}>
                  {i.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}
      {item.problem && <p className="text-destructive">{item.problem}</p>}
    </li>
  )
}

function Amount({ id, label, value, onChange }: { id: string; label: string; value: number | undefined; onChange: (v: number | undefined) => void }) {
  const [text, setText] = useState(value === undefined ? "" : String(value))
  return (
    <div className="space-y-1">
      <Label htmlFor={id}>{label}</Label>
      <MoneyInput
        id={id}
        value={text}
        onChange={(e) => {
          setText(e.target.value)
          const n = Number(e.target.value)
          onChange(e.target.value.trim() === "" || !Number.isFinite(n) ? undefined : round2(n))
        }}
      />
    </div>
  )
}

/** The parts of one bank amount, signed: money in positive, money out (a refund deducted) negative. */
function SplitEditor({ amount, parts, t, onChange }: { amount: number; parts: Part[]; t: Translator; onChange: (parts: Part[]) => void }) {
  const [texts, setTexts] = useState(() => parts.map((p) => (p.amount === 0 ? "" : String(p.amount))))
  const total = round2(parts.reduce((t, p) => t + (Number.isFinite(p.amount) ? p.amount : 0), 0))
  const kinds = (value: number) => (value < 0 || (value === 0 && amount < 0) ? OUT_KINDS : IN_KINDS)
  const set = (k: number, patch: Partial<Part>) => onChange(parts.map((p, n) => (n === k ? { ...p, ...patch } : p)))
  return (
    <fieldset className="space-y-3 rounded-md border p-3">
      <legend className="px-1 font-medium">{t("cashBook.import.parts.title")}</legend>
      {/* On a phone: type, then amount and remove, then description; one row each part from sm. */}
      {parts.map((p, k) => (
        <div key={k} className="grid grid-cols-[minmax(0,1fr)_auto] gap-2 sm:grid-cols-[minmax(0,13rem)_8rem_minmax(0,1fr)_auto] sm:items-center">
          <Select value={p.as} onValueChange={(as) => set(k, { as: as as BookAs })}>
            <SelectTrigger aria-label={t("cashBook.import.parts.what", { n: k + 1 })} className="col-span-2 sm:col-span-1">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {kinds(p.amount).map((as) => (
                <SelectItem key={as} value={as}>
                  {bookAsLabel(as, p.amount || amount, t)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <MoneyInput
            aria-label={t("cashBook.import.parts.amount", { n: k + 1 })}
            value={texts[k] ?? ""}
            onChange={(e) => {
              const text = e.target.value
              setTexts((t) => t.map((x, n) => (n === k ? text : x)))
              const value = text.trim() === "" ? 0 : Number(text)
              // A sign the type can't have switches it: money out is a cost, money in income.
              const as = kinds(value).includes(p.as) ? p.as : kinds(value)[0]
              set(k, { amount: Number.isFinite(value) ? round2(value) : Number.NaN, as })
            }}
          />
          <Input
            aria-label={t("cashBook.import.parts.description", { n: k + 1 })}
            placeholder={t("cashBook.import.parts.descriptionPlaceholder")}
            className="order-last col-span-2 sm:order-none sm:col-span-1"
            value={p.description}
            onChange={(e) => set(k, { description: e.target.value })}
          />
          <Button
            variant="ghost"
            size="icon"
            aria-label={t("cashBook.import.parts.remove", { n: k + 1 })}
            disabled={parts.length <= 2}
            onClick={() => {
              setTexts((t) => t.filter((_x, n) => n !== k))
              onChange(parts.filter((_p, n) => n !== k))
            }}
          >
            <Trash2 className="h-4 w-4" />
          </Button>
        </div>
      ))}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button
          variant="outline"
          size="sm"
          onClick={() => {
            setTexts((t) => [...t, ""])
            onChange([...parts, { as: amount >= 0 ? "income" : "cost", amount: 0, description: "" }])
          }}
        >
          <Plus className="mr-1 h-4 w-4" /> {t("cashBook.import.parts.add")}
        </Button>
        <p className={cn("tabular-nums", total === amount ? GOOD : WARN)}>
          {t("cashBook.import.parts.total", { total: eurCents(total), amount: eurCents(amount) })}
        </p>
      </div>
    </fieldset>
  )
}

/** One write, with the ids the earlier ones got: an account, a supplier invoice. */
async function write(db: DatabaseAdapter, userId: string, w: Write, ids: Map<string, string>) {
  const id = <T,>(v: T): T => (typeof v === "string" ? ((ids.get(v) ?? v) as T) : v)
  switch (w.op) {
    case "create_account":
      ids.set(w.key, (await db.createCompanyAccount(userId, w.input)).id)
      return
    case "update_account":
      await db.updateCompanyAccount(userId, w.id, w.input)
      return
    case "delete_expense":
      return db.deleteCompanyExpense(userId, w.id)
    case "delete_loan":
      return db.deleteCompanyLoan(userId, w.id)
    case "expense":
      ids.set(w.key, (await db.createCompanyExpense(userId, { ...w.input, accountId: id(w.input.accountId) })).id)
      return
    case "loan":
      await db.createCompanyLoan(userId, { ...w.input, accountId: id(w.input.accountId) })
      return
    case "movement":
      await db.createCompanyMovement(userId, {
        ...w.input,
        accountId: id(w.input.accountId),
        toAccountId: id(w.input.toAccountId),
        expenseId: id(w.input.expenseId),
      })
      return
    case "create_invoice":
      await db.createInvoice(userId, { ...w.input, paidAccountId: id(w.input.paidAccountId) })
      return
    case "update_invoice":
      await db.updateInvoice(userId, w.id, { ...w.input, ...(w.input.paidAccountId !== undefined && { paidAccountId: id(w.input.paidAccountId) }) })
      return
    case "update_estimate":
      await db.updateCompanyExpense(userId, w.id, w.input)
  }
}

/** The report the owner keeps: where the import stands, the check, then each section of the plan's. */
function reportText(t: Translator, name: string, plan: ImportPlan, status: string): string {
  return [
    t("cashBook.import.plan.report.title"),
    t("cashBook.import.plan.report.file", { name }),
    status,
    "",
    t("cashBook.import.plan.report.check"),
    ...plan.check.accounts.map((a) => `- ${a.label}`),
    "",
    plan.report,
    "",
  ].join("\n")
}
