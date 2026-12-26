"use client"

import { formatDate, formatYearMonth, isoDate, parseYearMonth } from "@alter-ego/kernel/dates"
import { ContentCard } from "@alter-ego/ui/page/content-card"
import { EmptyPrompt } from "@alter-ego/ui/page/empty-prompt"
import { StatusDot } from "@alter-ego/ui/page/meta-row"
import { MonthStepper } from "@alter-ego/ui/page/month-stepper"
import { OnThisPage } from "@alter-ego/ui/page/on-this-page"
import { PageHeader } from "@alter-ego/ui/page/page-header"
import { pageState } from "@alter-ego/ui/page/page-state"
import { SegmentedProgress } from "@alter-ego/ui/page/progress"
import { StatusPill } from "@alter-ego/ui/page/status-pill"
import { Button } from "@alter-ego/ui/ui/button"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@alter-ego/ui/ui/dropdown-menu"
import { ToastAction } from "@alter-ego/ui/ui/toast"
import { toast } from "@alter-ego/ui/use-toast"
import { useViewParams } from "@alter-ego/ui/use-view-params"
import { cn } from "@alter-ego/ui/utils"
import { addMonths, format, parseISO, startOfMonth } from "date-fns"
import { AlertCircle, AlertTriangle, CheckCircle2, ChevronDown, Download, FileArchive, MoreHorizontal, Paperclip } from "lucide-react"
import Link from "next/link"
import { useTranslations } from "next-intl"
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react"

import { CheckBalanceDialog } from "@/components/cash-book/check-balance-dialog"
import { ExportDialog } from "@/components/cash-book/export-dialog"
import { MovementDialog, type MovementPreset } from "@/components/cash-book/movement-dialog"
import { payPreset, recordDialog } from "@/components/cash-book/record-dialog"
import { CompanyExpenseFormDialog, type CostDialogState } from "@/components/company-expenses/company-expense-form-dialog"
import { LoanFormDialog } from "@/components/company-expenses/loan-form-dialog"
import { uploadErrorText } from "@/components/company-files/upload-error"
import { InvoiceSheet, type InvoiceSheetState } from "@/components/crm/invoice-sheet"
import { MarkPaid, statusText } from "@/components/crm/invoice-table"
import { useAllocations, useApplyHours } from "@/hooks/use-allocations"
import { useAuth } from "@/hooks/use-auth"
import { useClients } from "@/hooks/use-clients"
import { useCollaborators } from "@/hooks/use-collaborators"
import { useCompanyAccounts } from "@/hooks/use-company-accounts"
import { useCompanyDeadlines, useUpdateCompanyDeadline } from "@/hooks/use-company-deadlines"
import { useCompanyExpenses } from "@/hooks/use-company-expenses"
import { downloadInvoiceFile, FileUploadError, saveBlob, useChangeFiles, writeWithInvoiceFiles } from "@/hooks/use-company-files"
import { useCompanyLoans } from "@/hooks/use-company-loans"
import { useCompanyMovements } from "@/hooks/use-company-movements"
import { useEngagements } from "@/hooks/use-engagements"
import { useInvoices } from "@/hooks/use-invoices"
import { useTimecards } from "@/hooks/use-timecards"
import { buildPackage, buildPrimaNota, packageWorkbookRange } from "@/lib/accountant-package"
import { bookRows, costCentresOf, dayLabel, monthEnd, supplierDocuments, type ChaseItem } from "@/lib/cash-book"
import { sinceText, statementText } from "@/lib/cash-words"
import { contractUnit, engagementLabel, formatContractQuantity } from "@/lib/engagements"
import { INVOICE_FILE_NAME_MAX, invoiceFileProblem } from "@/lib/invoice-files"
import { invoiceClientId } from "@/lib/invoices"
import { monthEndChecklist, monthEndFloor, notNeededText, openMonths, stepInfo, stepsOn } from "@/lib/month-end"
import { XLSX_TYPE } from "@/lib/prima-nota-workbook-write"
import { shiftDays, weekMonday } from "@/lib/timecards"
import { isModuleOn } from "@/modules"

import type { ItemStatus, MonthEndItem, MonthEndStep, MonthEndWords, StepKey, StepStatus } from "@/lib/month-end"
import type { CompanyLoan, CompanyMovement, Invoice } from "@/types"

const shift = (ym: string, n: number) => format(addMonths(parseYearMonth(ym), n), "yyyy-MM")
const YEAR_MONTH = /^\d{4}-(0[1-9]|1[0-2])$/

/** The Plan's ?week= for a month: its first Monday, so the week shown is the month's own. */
const firstMonday = (ym: string) => weekMonday(shiftDays(`${ym}-01`, 6), new Date())

/** A step's state: its pill, its tone (the pill, the index mark, the progress segment) and its word for a screen reader. */
const STATUS = {
  done: { label: "monthEnd.status.done", tone: "success", word: "monthEnd.status.doneWord" },
  todo: { label: "monthEnd.status.todo", tone: "danger", word: "monthEnd.status.todoWord" },
  check: { label: "monthEnd.status.check", tone: "warning", word: "monthEnd.status.checkWord" },
  na: { label: "monthEnd.status.na", tone: "neutral", word: "monthEnd.status.naWord" },
} as const satisfies Record<StepStatus, { label: string; tone: "success" | "danger" | "warning" | "neutral"; word: string }>

/** A refused file's words, as the invoice file slot has them. */
const REFUSED = { type: "files.refused.type", name: "files.refused.name", size: "files.refused.size" } as const

const ITEM_ICON = {
  todo: { Icon: AlertCircle, className: "text-danger", label: "monthEnd.item.srTodo" },
  check: { Icon: AlertTriangle, className: "text-info-soft-foreground", label: "monthEnd.item.srCheck" },
  done: { Icon: CheckCircle2, className: "text-success", label: "monthEnd.item.srDone" },
} as const satisfies Record<ItemStatus, { Icon: typeof AlertCircle; className: string; label: string }>


/** The words of each To Chase fix, the Cash Book's own; a balance below zero is a link. */
const CHASE_ACTION = {
  negative: "monthEnd.openCashBook",
  no_account: "cashBook.chase.noAccount.action",
  no_document: "cashBook.chase.noDocument.action",
  estimated: "cashBook.chase.estimated.action",
  before_opening: "cashBook.chase.open",
  unassigned: "cashBook.chase.open",
} as const satisfies Record<ChaseItem["kind"], string>

/**
 * Month End: one place to close the month just ended, instead of going round
 * Plan, Invoices, Cash Book, Deadlines and Costs. Every step is computed from
 * the data those pages keep (lib/month-end), so nothing here is saved: a change
 * to a closed month opens it again, and "Also open" says so. Each fix opens the
 * window those pages use, dated in the month where the date decides it (a
 * payment, a bank check), and the page recomputes once it is saved. What has no
 * window of its own links to the screen that fixes it.
 */
export function MonthEndShell() {
  const t = useTranslations()
  const { user } = useAuth()
  const engagementsQuery = useEngagements(user?.id)
  const clientsQuery = useClients(user?.id)
  const allocationsQuery = useAllocations(user?.id)
  const timecardsQuery = useTimecards(user?.id)
  const invoicesQuery = useInvoices(user?.id)
  const accountsQuery = useCompanyAccounts(user?.id)
  const movementsQuery = useCompanyMovements(user?.id)
  const expensesQuery = useCompanyExpenses(user?.id)
  const loansQuery = useCompanyLoans(user?.id)
  const deadlinesQuery = useCompanyDeadlines(user?.id)
  const { data: engagements = [] } = engagementsQuery
  const allLoaded = [invoicesQuery, expensesQuery, movementsQuery, clientsQuery, engagementsQuery].every((q) => q.isSuccess)
  const { data: clients = [] } = clientsQuery
  const { data: collaborators = [] } = useCollaborators(user?.id)
  const { data: allocations = [] } = allocationsQuery
  const { data: timecards = [] } = timecardsQuery
  const { data: invoices = [] } = invoicesQuery
  const { data: accounts = [] } = accountsQuery
  const { data: movements = [] } = movementsQuery
  const { data: expenses = [] } = expensesQuery
  const { data: loans = [] } = loansQuery
  const { data: deadlines = [] } = deadlinesQuery

  const { apply: applyHours, setMonthDays } = useApplyHours(user?.id)
  const updateDeadline = useUpdateCompanyDeadline(user?.id)
  const changeFiles = useChangeFiles(user?.id)

  const [params, setView] = useViewParams()
  const asked = params.get("month")
  const [today] = useState(() => isoDate(new Date()))
  const [exporting, setExporting] = useState(false)
  /** Download Package is building the zip. */
  const [busy, setBusy] = useState(false)
  const [attaching, setAttaching] = useState<string | null>(null)
  /** The Invoice Files item whose Attach File opened the chooser. */
  const attachTo = useRef<MonthEndItem | null>(null)
  const chooser = useRef<HTMLInputElement>(null)
  /** Where Export hands focus back: Other Periods, or the phone's More menu it was picked from. */
  const exportOpener = useRef<HTMLElement | null>(null)
  const moreButton = useRef<HTMLButtonElement>(null)
  const [sheet, setSheet] = useState<InvoiceSheetState | null>(null)
  const [cost, setCost] = useState<CostDialogState | null>(null)
  const [loan, setLoan] = useState<CompanyLoan | null>(null)
  /** A To Chase movement to edit, or a supplier payment to add. */
  const [moving, setMoving] = useState<{ movement: CompanyMovement | null; preset: MovementPreset | null } | null>(null)
  /** The account Check Balance is open on. */
  const [checking, setChecking] = useState<string | null>(null)
  /** A bank line sent to Add Movement, which opens over Check Balance so the statement stays loaded. */
  const [bankLine, setBankLine] = useState<MovementPreset | null>(null)
  /** Where a dialog hands focus back: what opened it, or its step once the fix took the item away. */
  const checkContent = useRef<HTMLDivElement>(null)
  const back = useRef<{ el: Element | null; step: StepKey }>({ el: null, step: "hours" })

  const data = useMemo(
    () => ({ engagements, clients, allocations, timecards, invoices, accounts, movements, expenses, loans, deadlines }),
    [engagements, clients, allocations, timecards, invoices, accounts, movements, expenses, loans, deadlines],
  )
  const lastMonth = shift(today.slice(0, 7), -1)
  const floor = monthEndFloor(data)
  const closable = floor !== null && floor <= lastMonth
  const first = floor ?? lastMonth
  // Never past last month, never before the first month with data.
  const wanted = asked && YEAR_MONTH.test(asked) && asked < lastMonth ? asked : lastMonth
  const month = wanted < first ? first : wanted

  // The sentences the other pages word (a bank check, an invoice's state, the rows since a check), in this page's language.
  const words = useMemo<MonthEndWords>(
    () => ({ t, statement: (c) => statementText(t, c), status: (s) => statusText(t, s), since: (s, day) => sinceText(t, s, day) }),
    [t],
  )
  const view = useMemo(
    () => (closable ? { checklist: monthEndChecklist(data, month, today, isModuleOn, words), open: openMonths(data, today, isModuleOn, words) } : null),
    [closable, data, month, today, words],
  )
  const book = useMemo(() => bookRows(data), [data])
  // A fix whose window closes on its own (Mark Paid), or whose list lands after the window closed (a new
  // invoice or payment), takes its item away once focus is back on it: the step takes it then.
  useEffect(() => {
    const { el, step } = back.current
    if (el && !el.isConnected && document.activeElement === document.body) {
      back.current.el = null
      document.getElementById(step)?.focus()
    }
  }, [view])

  const gate = pageState([
    engagementsQuery,
    clientsQuery,
    allocationsQuery,
    timecardsQuery,
    invoicesQuery,
    accountsQuery,
    movementsQuery,
    expensesQuery,
    loansQuery,
    deadlinesQuery,
  ])
  if (gate) return gate

  // The month lives in the URL only: Month End in the sidebar (bare /month-end) shows last month again.
  const go = (ym: string) => setView({ month: ym })
  const customerOf = (i: Invoice) => clients.find((c) => c.id === invoiceClientId(i, engagements))?.name ?? null
  const exportData = { accounts, rows: book.rows, invoices, expenses, loans, movements, collaborators }
  const costCentres = costCentresOf(movements, expenses)
  // Month End's workbook is the year to date, as the package's: the accountant's file grows month by month.
  const download = async () => {
    setBusy(true)
    try {
      const sel = { from: `${month}-01`, to: monthEnd(month), accountId: null }
      const range = packageWorkbookRange(accounts, sel, exportData)
      const year = month.slice(0, 4)
      const out = await buildPrimaNota(exportData, { ...range, accountId: null }, customerOf, undefined, { from: `${year}-01-01`, to: `${year}-12-31` })
      saveBlob(new Blob([out.bytes as BlobPart], { type: XLSX_TYPE }), out.name)
      toast({ title: t("monthEnd.exported", { rows: out.rows, from: dayLabel(range.from), to: dayLabel(range.to) }) })
    } catch (err) {
      toast({ variant: "destructive", title: t("monthEnd.primaNotaFailed"), description: err instanceof Error ? err.message : t("monthEnd.unknownError") })
    } finally {
      setBusy(false)
    }
  }

  const downloadPackage = async () => {
    setBusy(true)
    try {
      const out = await buildPackage(
        exportData,
        { from: `${month}-01`, to: monthEnd(month), accountId: null },
        customerOf,
        async (f) => new Uint8Array(await (await downloadInvoiceFile(f)).arrayBuffer()),
      )
      const gap = out.missing > 0 ? t("monthEnd.packageGap", { missing: out.missing }) : ""
      saveBlob(new Blob([out.bytes as BlobPart], { type: "application/zip" }), out.name)
      toast({ title: t("monthEnd.packageSaved", { name: out.name }), description: t("monthEnd.packageDescription", { rows: out.rows, files: out.files, gap }) })
    } catch (err) {
      toast({ variant: "destructive", title: t("monthEnd.packageFailed"), description: err instanceof Error ? err.message : t("monthEnd.unknownError") })
    } finally {
      setBusy(false)
    }
  }

  const openExport = (from: HTMLElement | null) => {
    exportOpener.current = from
    setExporting(true)
  }
  const canExport = closable && accounts.length > 0
  const header = (meta?: ReactNode) => (
    <PageHeader
      title={t("monthEnd.title")}
      subtitle={t("monthEnd.subtitle")}
      meta={meta}
      actions={
        closable && (
          <>
            {canExport && (
              <Button size="lg" variant="outline" className="max-sm:hidden" disabled={busy} onClick={() => void download()}>
                <Download aria-hidden /> {t("monthEnd.downloadExcel")}
              </Button>
            )}
            <Button size="lg" variant="outline" className="max-sm:hidden" disabled={busy} onClick={() => void downloadPackage()}>
              <FileArchive aria-hidden /> {t("monthEnd.downloadPackage")}
            </Button>
            {canExport && (
              <Button size="lg" variant="outline" className="max-sm:hidden" aria-haspopup="dialog" onClick={(e) => openExport(e.currentTarget)}>
                {t("monthEnd.otherPeriods")}
              </Button>
            )}
          </>
        )
      }
      // A phone keeps both in a More menu beside the title (MonthEnd-phone.dc).
      more={
        closable && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button ref={moreButton} variant="ghost" size="icon-lg" aria-label={t("monthEnd.more")} className="sm:hidden">
                <MoreHorizontal aria-hidden />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {canExport && <DropdownMenuItem disabled={busy} onSelect={() => void download()}>{t("monthEnd.downloadExcel")}</DropdownMenuItem>}
              <DropdownMenuItem disabled={busy} onSelect={() => void downloadPackage()}>
                {t("monthEnd.downloadPackage")}
              </DropdownMenuItem>
              {canExport && <DropdownMenuItem onSelect={() => openExport(moreButton.current)}>{t("monthEnd.otherPeriods")}</DropdownMenuItem>}
            </DropdownMenuContent>
          </DropdownMenu>
        )
      }
    />
  )

  if (!view) {
    return (
      <div className="flex flex-col gap-3.5 sm:gap-7">
        {header()}
        <EmptyPrompt
          variant="inline"
          title={
            floor === null
              ? t("monthEnd.nothingToClose")
              : t("monthEnd.nothingYet", { month: formatYearMonth(floor), date: formatDate(parseYearMonth(shift(floor, 1)), "d MMMM yyyy") })
          }
        />
      </div>
    )
  }

  const { checklist, open } = view
  /** The steps of the modules this deployment runs: a left-out module's steps are not on the page. */
  const { order: STEPS, blocking: REQUIRED } = stepsOn(isModuleOn)
  const name = formatYearMonth(month)
  const earlier = open.filter((m) => m < month)
  const count = (key: StepKey) => checklist.steps[key].items.filter((i) => i.status !== "done").length
  /** A pill to each step the legend counts as a reminder: Invoices too, when all it holds is to check. */
  const reminders = (
    [
      ["invoices", t("monthEnd.reminder.invoices", { count: count("invoices") })],
      ["waiting", t("monthEnd.reminder.waiting", { count: count("waiting") })],
      ["suppliers", t("monthEnd.reminder.suppliers", { count: count("suppliers") })],
      ["recurring", t("monthEnd.reminder.recurring", { count: count("recurring") })],
      ["files", t("monthEnd.reminder.files", { count: count("files") })],
    ] as [StepKey, string][]
  ).filter(([key]) => STEPS.includes(key) && checklist.steps[key].status === "check")
  const statuses = STEPS.map((key) => checklist.steps[key].status)
  const tally = (status: StepStatus) => statuses.filter((s) => s === status).length
  const now = parseISO(today)

  /** A fix done, its item gone with the button that had focus: the step takes it. */
  const settle = (step: StepKey) => {
    if (document.activeElement === document.body) document.getElementById(step)?.focus()
  }
  const restoreFocus = (event: Event) => {
    event.preventDefault()
    const { el, step } = back.current
    ;(el instanceof HTMLElement && el.isConnected ? el : document.getElementById(step))?.focus()
  }
  const contract = (id: string | null) => {
    const e = engagements.find((x) => x.id === id)
    return e ? `${clients.find((c) => c.id === e.clientId)?.name ?? t("monthEnd.unknownClient")} · ${engagementLabel(e)}` : t("monthEnd.contract")
  }
  const use = (writes: { engagementId: string; yearMonth: string; days: number }[], title: string) =>
    void applyHours(writes, title).then((written) => written && settle("hours"))
  const uses = checklist.steps.hours.items.flatMap((i) =>
    i.kind === "hours_use" && i.ref && i.days !== undefined ? [{ engagementId: i.ref, yearMonth: month, days: i.days }] : [],
  )
  /** Attach File in place: the slot's own upload-then-point order, for the chosen item (one file a pick). */
  const attach = async (item: MonthEndItem, file: File) => {
    const problem = invoiceFileProblem(file)
    if (problem) {
      return toast({ variant: "destructive", title: t("monthEnd.fileNotAttached"), description: t(REFUSED[problem], { name: file.name, max: INVOICE_FILE_NAME_MAX }) })
    }
    setAttaching(item.ref!)
    try {
      await writeWithInvoiceFiles({
        userId: user?.id ?? "",
        target: item.kind === "file_cost" ? "cost" : "invoice",
        rowId: item.ref!,
        draft: { picked: [file], removed: [] },
        changeFiles,
        // Only the files change: the row as it is now takes the new one at the end.
        write: async () => undefined,
      })
    } catch (err) {
      // A rejected write has its app-wide error toast; a failed upload is said here.
      if (err instanceof FileUploadError) toast({ variant: "destructive", title: t("monthEnd.fileNotAttached"), description: uploadErrorText(t, err) })
      return
    } finally {
      setAttaching(null)
    }
    toast({ title: t("monthEnd.attached", { name: file.name }) })
    settle("files")
  }
  const markDone = async (id: string) => {
    const title = deadlines.find((x) => x.id === id)?.title
    try {
      await updateDeadline.mutateAsync({ id, input: { isDone: true } })
    } catch {
      return // The app-wide error toast says why.
    }
    settle("deadlines")
    toast({
      title: t("monthEnd.deadlineDone", { title: title ?? "" }),
      action: (
        <ToastAction altText={t("monthEnd.undo")} onClick={() => updateDeadline.mutate({ id, input: { isDone: false } })}>
          {t("monthEnd.undo")}
        </ToastAction>
      ),
    })
  }

  /** An item's own actions, and the way to its contract: the line's words are one built string. */
  const actionsOf = (item: MonthEndItem, step: StepKey, describedBy: string): ReactNode => {
    const own = ownActions(item, step, describedBy)
    // Set Start Month is already the way to its contract.
    if (item.kind === "hours_outside" || !isModuleOn("consulting") || !engagements.some((e) => e.id === item.ref)) return own
    return (
      <>
        {own}
        <Button asChild variant="ghost" size="sm" aria-describedby={describedBy}>
          <Link href={`/contracts/${item.ref}`}>{t("consulting.common.openContract")}</Link>
        </Button>
      </>
    )
  }
  /**
   * The item's buttons: the fix in place where a window for it exists, else a
   * link to the screen that fixes it. Each is described by the item's text, so
   * two "Mark Paid" in a step say which invoice they are about.
   */
  const ownActions = (item: MonthEndItem, step: StepKey, describedBy: string): ReactNode => {
    const button = (label: string, onClick: () => void, disabled = false) => (
      <Button type="button" variant="outline" size="sm" disabled={disabled} onClick={onClick} aria-describedby={describedBy}>
        {label}
      </Button>
    )
    const dialog = (label: string, open: () => void) =>
      button(label, () => {
        back.current = { el: document.activeElement, step }
        open()
      })
    const link = (label: string, href: string) => (
      <Button asChild variant="outline" size="sm" aria-describedby={describedBy}>
        <Link href={href}>{label}</Link>
      </Button>
    )
    /** Dated and placed on the bank check the invoice would explain, when the Bank names it; else today. */
    const markPaid = (invoiceId: string, label: (number: string, credit: boolean) => string) => {
      const invoice = invoices.find((i) => i.id === invoiceId)
      return (
        invoice && (
          <MarkPaid
            key={invoiceId}
            userId={user?.id}
            invoice={invoice}
            invoices={invoices}
            engagements={engagements}
            defaultPaidDate={item.suspects?.paidOn}
            defaultAccount={item.suspects?.accountId}
          >
            <Button
              type="button"
              variant="outline"
              size="sm"
              // Its popup wraps it in a div: the div stretches in the row's actions, the button with it.
              className="max-sm:w-full"
              aria-describedby={describedBy}
              onClick={(e) => {
                back.current = { el: e.currentTarget, step }
              }}
            >
              {label(invoice.number, invoice.amount < 0)}
            </Button>
          </MarkPaid>
        )
      )
    }
    // The month's first week, on the contract the item names.
    const week = `/hours?week=${firstMonday(month)}&contract=${item.ref}`
    const pending = setMonthDays.isPending
    switch (item.kind) {
      case "hours_use": {
        const days = item.days ?? 0
        const amount = formatContractQuantity(engagements.find((x) => x.id === item.ref) ?? {}, days)
        const title = t("monthEnd.usedTitle", { amount, contract: contract(item.ref), name })
        return button(t("monthEnd.useAmount", { amount }), () => use([{ engagementId: item.ref!, yearMonth: month, days }], title), pending)
      }
      case "hours_missing": {
        const title = t("monthEnd.noWorkTitle", {
          contract: contract(item.ref),
          name,
          zero: t("monthEnd.item.zero", { unit: contractUnit(engagements.find((x) => x.id === item.ref) ?? {}) }),
        })
        return (
          <>
            {link(t("monthEnd.logHours"), week)}
            {button(t("monthEnd.noWork"), () => use([{ engagementId: item.ref!, yearMonth: month, days: 0 }], title), pending)}
          </>
        )
      }
      case "hours_over":
        return link(t("monthEnd.fixHours"), week)
      case "hours_outside":
        return link(t("monthEnd.setStartMonth"), `/contracts/${item.ref}`)
      case "invoice_open":
        return item.period && dialog(t("monthEnd.recordInvoice"), () => setSheet({ kind: "record", clientId: item.ref, ...item.period }))
      case "invoice_misdated":
        return item.invoiceId && dialog(t("monthEnd.editPeriod"), () => setSheet({ kind: "edit", invoiceId: item.invoiceId! }))
      case "invoice_provisional":
      case "invoice_credited":
        return link(t("monthEnd.openClient"), `/clients/${item.ref}#billing`)
      case "waiting":
        return markPaid(item.ref!, (_, credit) => (credit ? t("monthEnd.settle") : t("monthEnd.markPaid")))
      case "supplier": {
        // With no company account there is nothing to pay from.
        if (accounts.length === 0) return link(t("monthEnd.openCosts"), "/costs")
        const bill = supplierDocuments(expenses, movements).docs.find((b) => b.expense.id === item.ref)
        return bill && dialog(t("cashBook.owed.suppliers.pay"), () => setMoving({ movement: null, preset: payPreset(bill) }))
      }
      case "recurring": {
        const estimate = expenses.find((e) => e.id === item.ref)
        const unlinked = expenses.find((e) => e.id === item.link)
        const late = expenses.find((e) => e.id === item.late)
        return (
          estimate && (
            <>
              {unlinked && dialog(t("monthEnd.link"), () => setCost({ kind: "edit", expense: unlinked, estimateId: estimate.id }))}
              {late && dialog(t("monthEnd.editDate"), () => setCost({ kind: "edit", expense: late }))}
              {dialog(t("costs.recordPayment"), () => setCost({ kind: "pay", estimate, date: checklist.end }))}
            </>
          )
        )
      }
      case "bank_open":
        return (
          <>
            {/* A later check that doesn't match is fixed in its rows: a check on the month end would not be saved over it. */}
            {item.month
              ? link(t("monthEnd.openCashBook"), `/cash-book?tab=movements&month=${item.month}`)
              : dialog(t("monthEnd.checkBalance"), () => setChecking(item.ref))}
            {item.suspects?.invoiceIds.map((id) => markPaid(id, (number) => t("monthEnd.markNumberPaid", { number })))}
          </>
        )
      case "file_cost":
      case "file_invoice":
        return (
          item.status === "check" && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={attaching !== null}
              aria-describedby={describedBy}
              onClick={(e) => {
                attachTo.current = item
                back.current = { el: e.currentTarget, step }
                chooser.current?.click()
              }}
            >
              <Paperclip aria-hidden className="size-4" /> {attaching === item.ref ? t("monthEnd.attaching") : t("monthEnd.attachFile")}
            </Button>
          )
        )
      case "chase": {
        const { record, ref } = item
        if (!record) return link(t("monthEnd.openCashBook"), `/cash-book?tab=movements&month=${item.month}&account=${ref}`)
        // The Cash Book's own words for the fix.
        const label = t(CHASE_ACTION[item.chase!])
        return dialog(label, () => {
          const next = recordDialog(record, ref!, { expenses, loans, movements })
          if (next?.kind === "invoice") setSheet(next.state)
          else if (next?.kind === "cost") setCost(next.state)
          else if (next?.kind === "loan") setLoan(next.loan)
          else if (next) setMoving({ movement: next.movement, preset: null })
        })
      }
      case "deadline":
        return button(t("monthEnd.markDone"), () => void markDone(item.ref!), updateDeadline.isPending)
      default:
        return null
    }
  }

  return (
    <div className="flex flex-col gap-3.5 sm:gap-7">
      <ExportDialog
        open={exporting}
        onOpenChange={setExporting}
        onCloseAutoFocus={(event) => {
          event.preventDefault()
          exportOpener.current?.focus()
        }}
        data={exportData}
        today={today}
        accountId={null}
        month={month}
        mode="package"
        customerOf={customerOf}
      />
      <input
        ref={chooser}
        type="file"
        className="sr-only"
        tabIndex={-1}
        aria-label={t("monthEnd.chooseFile")}
        accept=".xml,.p7m,.pdf,application/xml,text/xml,application/pdf"
        onChange={(e) => {
          const file = e.target.files?.[0]
          e.target.value = "" // The same file can be chosen again.
          if (file && attachTo.current) void attach(attachTo.current, file)
        }}
      />
      <InvoiceSheet userId={user?.id} state={sheet} onStateChange={setSheet} />
      <CheckBalanceDialog
        userId={user?.id}
        open={checking !== null}
        onOpenChange={(open) => !open && setChecking(null)}
        onCloseAutoFocus={restoreFocus}
        accounts={accounts.filter((a) => a.id === checking)}
        counted={book.counted}
        day={checklist.end}
        onAddLine={setBankLine}
        // Only once every list has arrived: "No unpaid invoice" must not say so of a list still loading or failed.
        openItems={allLoaded ? { invoices, expenses, movements, clients, engagements } : undefined}
        contentRef={checkContent}
      />
      <MovementDialog
        userId={user?.id}
        open={bankLine !== null || moving !== null}
        onOpenChange={(open) => !open && (bankLine ? setBankLine(null) : setMoving(null))}
        movement={moving?.movement ?? null}
        preset={bankLine ?? moving?.preset ?? null}
        onCloseAutoFocus={(event) => {
          // Opened over Check Balance (still open): focus goes back into that.
          if (checking === null) return restoreFocus(event)
          event.preventDefault()
          checkContent.current?.focus()
        }}
        accounts={accounts}
        movements={movements}
        expenses={expenses}
        loans={loans}
        invoices={invoices}
        engagements={engagements}
        clients={clients}
      />
      <CompanyExpenseFormDialog
        userId={user?.id}
        state={cost}
        onClose={() => setCost(null)}
        onCloseAutoFocus={restoreFocus}
        accounts={accounts}
        expenses={expenses}
        movements={movements}
        costCentres={costCentres}
      />
      <LoanFormDialog
        userId={user?.id}
        open={loan !== null}
        onOpenChange={(open) => !open && setLoan(null)}
        onCloseAutoFocus={restoreFocus}
        loan={loan}
        direction="to_company"
        accounts={accounts}
        loans={loans}
        expenses={expenses}
      />
      {header(
        <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-2">
          <MonthStepper
            className="max-sm:flex-1"
            label={name}
            prev={month > first ? () => go(shift(month, -1)) : undefined}
            next={month < lastMonth ? () => go(shift(month, 1)) : undefined}
          />
          <StatusPill tone={checklist.closed ? "success" : "warning"}>{checklist.closed ? t("monthEnd.closed") : t("monthEnd.open")}</StatusPill>
          <span className="text-meta text-muted-foreground max-sm:hidden">
            {t("monthEnd.ended", { end: formatDate(parseISO(checklist.end), "d MMM"), month: formatDate(now, "MMMM"), from: formatDate(addMonths(startOfMonth(now), 1), "d MMM") })}
          </span>
        </div>,
      )}

      {/* The sentences stay word for word (tests and habit read them); the colour moved to the progress. */}
      <ContentCard as="section" labelledBy="verdict" className="flex flex-col gap-3.5 sm:gap-[18px] sm:p-6">
        <div className="flex flex-col gap-1.5 sm:gap-2">
          <h2 id="verdict" className="text-xs font-semibold uppercase tracking-[0.08em] text-muted-foreground">
            {t("monthEnd.verdict")}
          </h2>
          <p className="text-[17px] leading-[1.35] font-semibold tracking-[-0.01em] sm:text-[19px]">
            {checklist.closed
              ? t("monthEnd.verdictClosed", { name })
              : t("monthEnd.verdictOpen", { name, count: checklist.todo.length, titles: checklist.todo.map((k) => stepInfo(t, k).title).join(", ") })}
          </p>
        </div>
        <div className="flex flex-col gap-2 sm:gap-2.5">
          {/* A phone puts the legend under the segments. */}
          <div className="flex flex-wrap items-baseline justify-between gap-x-5 gap-y-2 max-sm:contents">
            <p className="text-[13.5px] font-medium sm:text-sm">
              {t("monthEnd.stepsDone", { done: REQUIRED.length - checklist.todo.length, total: REQUIRED.length })}
            </p>
            <p className="flex flex-wrap gap-x-3.5 gap-y-1 text-[12.5px] text-subtle-foreground max-sm:order-last sm:gap-x-4 sm:gap-y-1.5 sm:text-meta">
              {tally("todo") > 0 && <StatusDot tone="danger">{t("monthEnd.tallyTodo", { n: tally("todo") })}</StatusDot>}
              {tally("check") > 0 && (
                <StatusDot tone="warning">
                  {/* One span: the dot's gap would split the words. */}
                  <span>
                    {t("monthEnd.tallyReminders", { count: tally("check") })}
                    <span className="max-sm:hidden"> {t("monthEnd.toCheck")}</span>
                  </span>
                </StatusDot>
              )}
              {tally("done") > 0 && <StatusDot tone="success">{t("monthEnd.tallyDone", { n: tally("done") })}</StatusDot>}
              {tally("na") > 0 && <StatusDot outline>{t("monthEnd.tallyNa", { n: tally("na") })}</StatusDot>}
            </p>
          </div>
          <SegmentedProgress
            size="bar"
            tones={statuses.map((status) => STATUS[status].tone)}
            label={t("monthEnd.stepsInOrder", { list: STEPS.map((key, i) => `${stepInfo(t, key).title} ${t(STATUS[statuses[i]].word)}`).join(", ") })}
          />
        </div>
        {(checklist.todo.length > 0 || reminders.length > 0 || earlier.length > 0) && (
          <>
            <div className="h-px bg-hairline" />
            <div className="flex flex-col gap-2.5 text-sm text-subtle-foreground sm:gap-3">
              {checklist.todo.length > 0 && (
                <p className="flex flex-wrap items-center gap-x-3 gap-y-2">
                  <span className="sm:min-w-[88px]">
                    {t("monthEnd.stillToDo")}<span className="sm:hidden">:</span>
                  </span>
                  {checklist.todo.map((key) => (
                    <a
                      key={key}
                      href={`#${key}`}
                      className="rounded-sm font-medium text-foreground underline underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      {stepInfo(t, key).title}
                    </a>
                  ))}
                </p>
              )}
              {reminders.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                  <span className="max-sm:hidden sm:min-w-[92px]">{t("monthEnd.reminders")}</span>
                  {reminders.map(([key, text]) => (
                    <a
                      key={key}
                      href={`#${key}`}
                      className="inline-flex min-h-8 items-center rounded-full bg-info-soft px-2.5 text-[12.5px] font-semibold text-info-soft-foreground transition-colors hover:bg-info-soft/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 motion-reduce:transition-none sm:min-h-7"
                    >
                      {text}
                    </a>
                  ))}
                </div>
              )}
              {earlier.length > 0 && (
                <p className="text-[13px] text-muted-foreground sm:text-[13.5px]">
                  {t("monthEnd.alsoOpen", { count: earlier.length })}{" "}
                  <button
                    type="button"
                    className="font-medium text-foreground underline underline-offset-4 pointer-coarse:-my-3 pointer-coarse:py-3"
                    onClick={() => go(earlier[earlier.length - 1])}
                  >
                    {formatYearMonth(earlier[earlier.length - 1])}
                  </button>
                  )
                </p>
              )}
            </div>
          </>
        )}
      </ContentCard>

      {/* Two columns, like Solution.dc: the steps' index (chips on a phone), then the steps. */}
      <div className="flex flex-col gap-3.5 lg:flex-row lg:gap-12">
        {/* Keyed by month like the steps: it watches their sections, and starts again at the first. */}
        <OnThisPage
          key={month}
          aria-label={t("monthEnd.steps")}
          title={t("monthEnd.steps")}
          footer={t("monthEnd.orderNote")}
          items={STEPS.map((key, i) => ({
            id: key,
            label: stepInfo(t, key).title,
            short: key === "suppliers" ? t("monthEnd.supplierShort") : undefined,
            status: { tone: STATUS[statuses[i]].tone, label: t(STATUS[statuses[i]].word) },
          }))}
        />
        <ol aria-label={t("monthEnd.listLabel")} className="flex min-w-0 flex-1 flex-col gap-2.5 sm:gap-3">
          {STEPS.map((key, i) => (
            // Keyed by month too: another month starts with what was checked folded again.
            <StepCard
              key={`${month}:${key}`}
              n={i + 1}
              stepKey={key}
              step={checklist.steps[key]}
              actionsOf={actionsOf}
              extra={
                key === "hours" &&
                uses.length > 1 && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="ml-auto"
                    disabled={setMonthDays.isPending}
                    onClick={() => use(uses, t("monthEnd.hoursUsedOn", { count: uses.length, name }))}
                  >
                    {t("monthEnd.useAll", { count: uses.length })}
                  </Button>
                )
              }
            />
          ))}
        </ol>
      </div>
      <p className="text-meta text-muted-foreground lg:hidden">{t("monthEnd.orderNote")}</p>
    </div>
  )
}

/**
 * One step, focusable by its key as id: a dialog hands focus back to it once the fix took the item away.
 * An open step is a card: what done means, the open items with their actions, what was checked folded.
 * A done or not-needed step folds to one row, still a section named by its h2 (MonthEnd.dc).
 */
function StepCard({
  n,
  stepKey,
  step,
  actionsOf,
  extra,
}: {
  /** Its place in the closing order. */
  n: number
  stepKey: StepKey
  step: MonthEndStep
  actionsOf: (item: MonthEndItem, step: StepKey, describedBy: string) => ReactNode
  /** Beside the pill: Hours' Use All. */
  extra?: ReactNode
}) {
  const t = useTranslations()
  const info = stepInfo(t, stepKey)
  const status = STATUS[step.status]
  const open = step.items.filter((i) => i.status !== "done")
  const checked = step.items.filter((i) => i.status === "done")
  const id = `step-${stepKey}`
  const textId = `${useId()}-item`
  const head = (
    <>
      <span aria-hidden className="font-mono text-xs text-muted-foreground tabular-nums sm:text-[12.5px]">
        {String(n).padStart(2, "0")}
      </span>
      <h2 id={id} className={cn("font-semibold", open.length > 0 ? "text-base tracking-tight sm:text-[17px]" : "text-[15px]")}>
        {info.title}
      </h2>
      <StatusPill tone={status.tone}>{t(status.label)}</StatusPill>
    </>
  )
  const section = { id: stepKey, tabIndex: -1, labelledBy: id }
  const focus = "scroll-mt-20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"

  if (open.length === 0) {
    const count = "text-meta text-muted-foreground"
    return (
      <li>
        <ContentCard
          as="section"
          {...section}
          padding="none"
          className={cn(
            "flex flex-wrap items-center gap-x-2.5 gap-y-1.5 py-2.5 pr-3 pl-[18px] shadow-none sm:min-h-[58px] sm:gap-x-3 sm:gap-y-2 sm:pr-[18px] sm:pl-[22px]",
            focus,
          )}
        >
          {head}
          {step.status === "na" ? (
            <span className={count}>{notNeededText(t, stepKey) ?? info.done}</span>
          ) : checked.length > 0 ? (
            <>
              <span className={cn(count, "max-sm:hidden")}>{t("monthEnd.checkedN", { n: checked.length })}</span>
              {/* Opened, the fold takes the row's width, its summary still on the right. */}
              <Fold
                className="ml-auto open:basis-full open:text-right"
                summary={
                  <>
                    <span className="sm:hidden">{t("monthEnd.checkedN", { n: checked.length })}</span>
                    <span className="max-sm:hidden">{t("monthEnd.whatWasChecked", { n: checked.length })}</span>
                  </>
                }
              >
                <p className="text-subtle-foreground">{info.done}</p>
                <Checked items={checked} />
              </Fold>
            </>
          ) : (
            <>
              <span className={cn(count, "max-sm:ml-auto")}>{t("monthEnd.nothingToDo")}</span>
              <Fold className="ml-auto open:basis-full open:text-right max-sm:hidden" summary={t("monthEnd.whatItChecks")}>
                <p className="text-subtle-foreground">{info.done}</p>
              </Fold>
            </>
          )}
        </ContentCard>
      </li>
    )
  }

  // A blocking item and a sky one can share a step (Invoices): each is counted as what it is.
  const todo = open.filter((i) => i.status === "todo").length
  const toCheck = open.length - todo
  return (
    <li>
      <ContentCard as="section" {...section} className={cn("flex flex-col gap-3 sm:gap-3.5", focus)}>
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5 sm:gap-x-3 sm:gap-y-2">
          {head}
          <span className="text-meta text-muted-foreground">
            {[todo > 0 && t("monthEnd.tallyTodo", { n: todo }), toCheck > 0 && t("monthEnd.nToCheck", { n: toCheck })].filter(Boolean).join(" · ")}
          </span>
          {extra}
        </div>
        <p className="text-[13.5px] leading-[1.55] text-subtle-foreground sm:text-sm">{info.done}</p>
        <ul>
          {open.map((item, k) => (
            <ItemRow key={k} item={item} textId={`${textId}-${k}`} actions={actionsOf(item, stepKey, `${textId}-${k}`)} />
          ))}
        </ul>
        {checked.length > 0 && (
          <Fold className="border-t border-hairline pt-2.5 sm:pt-3" summary={t("monthEnd.whatWasChecked", { n: checked.length })}>
            <Checked items={checked} />
          </Fold>
        )}
      </ContentCard>
    </li>
  )
}

/** A native disclosure whose summary is a 44 px target on a touch screen. */
function Fold({ summary, className, children }: { summary: ReactNode; className?: string; children: ReactNode }) {
  return (
    <details className={cn("group text-[13.5px] leading-normal", className)}>
      <summary className="inline-flex min-h-9 cursor-pointer list-none items-center gap-1.5 rounded-md text-subtle-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none pointer-coarse:min-h-11 [&::-webkit-details-marker]:hidden">
        {summary}
        <ChevronDown aria-hidden className="size-3.5 transition-transform group-open:rotate-180 motion-reduce:transition-none" />
      </summary>
      <div className="flex flex-col gap-2 pt-1.5 pb-2 text-left">{children}</div>
    </details>
  )
}

/** What was checked: one line each, done said in words too. */
function Checked({ items }: { items: MonthEndItem[] }) {
  const t = useTranslations()
  return (
    <ul className="flex flex-col gap-2 text-subtle-foreground">
      {items.map((item, k) => (
        <li key={k} className="flex items-start gap-2.5">
          <CheckCircle2 aria-hidden className="mt-[3px] size-3.5 shrink-0 text-success" />
          <div className="min-w-0">
            <p className="break-words">
              <span className="sr-only">{t("monthEnd.item.srDone")}</span>
              {item.text}
            </p>
            {item.detail && <p className="text-meta break-words text-muted-foreground">{item.detail}</p>}
          </div>
        </li>
      ))}
    </ul>
  )
}

/** An open item: its icon (said in words too), text and detail, then its actions, under them on a phone. */
function ItemRow({ item, textId, actions }: { item: MonthEndItem; textId: string; actions: ReactNode }) {
  const t = useTranslations()
  const { Icon, className, label } = ITEM_ICON[item.status]
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-3 border-t border-hairline py-3 last:pb-0 sm:py-3.5">
      <div className="flex min-w-0 flex-[1_1_360px] gap-2.5 sm:gap-3">
        <Icon aria-hidden className={cn("mt-0.5 size-4 shrink-0", className)} />
        <div className="flex min-w-0 flex-col gap-[3px]">
          <p id={textId} className="text-[14.5px] font-medium break-words">
            <span className="sr-only">{t(label)}</span>
            {item.text}
          </p>
          {item.detail && <p className="text-meta leading-normal break-words text-subtle-foreground">{item.detail}</p>}
        </div>
      </div>
      {actions && <div className="flex flex-wrap gap-2 max-sm:w-full max-sm:*:flex-1">{actions}</div>}
    </li>
  )
}
