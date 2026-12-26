"use client"

import { formatDate, formatYearMonth, isoDate, parseYearMonth } from "@alter-ego/kernel/dates"
import { FiltersSheet } from "@alter-ego/ui/filters-sheet"
import { ContentCard } from "@alter-ego/ui/page/content-card"
import { EmptyPrompt } from "@alter-ego/ui/page/empty-prompt"
import { FilterBar, FilterSelect } from "@alter-ego/ui/page/filter-bar"
import { MonthStepper } from "@alter-ego/ui/page/month-stepper"
import { PageHeader } from "@alter-ego/ui/page/page-header"
import { pageState } from "@alter-ego/ui/page/page-state"
import { SignedAmount } from "@alter-ego/ui/page/signed-amount"
import { StatusPill, type Tone } from "@alter-ego/ui/page/status-pill"
import { Button } from "@alter-ego/ui/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@alter-ego/ui/ui/dropdown-menu"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@alter-ego/ui/ui/tabs"
import { useViewParams } from "@alter-ego/ui/use-view-params"
import { cn } from "@alter-ego/ui/utils"
import { addMonths, format, parseISO } from "date-fns"
import { AlertTriangle, ArrowRight, CircleCheck, MoreHorizontal, Plus } from "lucide-react"
import { useTranslations } from "next-intl"
import { useId, useMemo, useRef, useState } from "react"

import { AccountsDialog } from "@/components/cash-book/accounts-dialog"
import { CheckBalanceDialog } from "@/components/cash-book/check-balance-dialog"
import { CostCentresTab } from "@/components/cash-book/cost-centres-tab"
import { ExportDialog } from "@/components/cash-book/export-dialog"
import { ImportDialog } from "@/components/cash-book/import-dialog"
import { MovementDialog, type MovementPreset } from "@/components/cash-book/movement-dialog"
import {
  filterCount,
  MovementFilterFields,
  MovementsTab,
  NO_FILTERS,
  type MovementFilters,
} from "@/components/cash-book/movements-tab"
import { OwedHeldTab } from "@/components/cash-book/owed-held-tab"
import { SummaryTab } from "@/components/cash-book/summary-tab"
import { UndoImportDialog } from "@/components/cash-book/undo-import-dialog"
import { CompanyExpenseFormDialog, type CostDialogState } from "@/components/company-expenses/company-expense-form-dialog"
import { LoanFormDialog } from "@/components/company-expenses/loan-form-dialog"
import { InvoiceSheet, type InvoiceSheetState } from "@/components/crm/invoice-sheet"
import { useAssignments } from "@/hooks/use-assignments"
import { useAuth } from "@/hooks/use-auth"
import { useClients } from "@/hooks/use-clients"
import { useCollaborators } from "@/hooks/use-collaborators"
import { useCompanyAccounts } from "@/hooks/use-company-accounts"
import { useCompanyExpenses } from "@/hooks/use-company-expenses"
import { useCompanyLoans } from "@/hooks/use-company-loans"
import { useCompanyMovements } from "@/hooks/use-company-movements"
import { useEngagements } from "@/hooks/use-engagements"
import { useInvoices } from "@/hooks/use-invoices"
import {
  accountInUse,
  balancesAt,
  bookRows,
  clientsOwe,
  costCentresOf,
  dayLabel,
  deposits,
  monthSheet,
  negativeDays,
  ownerLoanBalance,
  round2,
  supplierDocuments,
  statementCheck,
  toChase,
} from "@/lib/cash-book"
import { statementText } from "@/lib/cash-words"
import { eurCents, invoiceClientId } from "@/lib/invoices"
import { importedRecords } from "@/lib/prima-nota"

import type { CashRow, ChaseItem, StatementCheck } from "@/lib/cash-book"
import type { CompanyAccount, CompanyExpense, CompanyLoan, CompanyMovement, Invoice } from "@/types"

type Dialog =
  | { kind: "movement"; movement: CompanyMovement | null; preset?: MovementPreset }
  | { kind: "cost"; state: CostDialogState }
  | { kind: "loan"; loan: CompanyLoan }
  | { kind: "accounts" }
  | { kind: "check" }
  | { kind: "export" }
  | { kind: "import" }
  | { kind: "undo" }
  | null

const sum = (values: number[]) => round2(values.reduce((s, v) => s + v, 0))

const TABS = ["movements", "summary", "centres", "owed", "chase"]
const YEAR_MONTH = /^20\d{2}-(0[1-9]|1[0-2])$/

/**
 * The company's cash book: each account's balance and whether it matches the
 * bank, the money that is not really the company's, and the month as a sheet.
 * Nothing is stored here but movements: invoices paid into an account and costs
 * paid from one are read where they live, so every page agrees.
 */
export function CashBookShell() {
  const t = useTranslations()
  const { user } = useAuth()
  const accountsQuery = useCompanyAccounts(user?.id)
  const movementsQuery = useCompanyMovements(user?.id)
  const invoicesQuery = useInvoices(user?.id)
  const expensesQuery = useCompanyExpenses(user?.id)
  const loansQuery = useCompanyLoans(user?.id)
  const clientsQuery = useClients(user?.id)
  const engagementsQuery = useEngagements(user?.id)
  const { data: collaborators = [] } = useCollaborators(user?.id)
  const { data: assignments = [] } = useAssignments(user?.id)
  const { data: accounts = [] } = accountsQuery
  const { data: movements = [] } = movementsQuery
  const { data: invoices = [] } = invoicesQuery
  const { data: expenses = [] } = expensesQuery
  const { data: loans = [] } = loansQuery
  const { data: clients = [] } = clientsQuery
  const { data: engagements = [] } = engagementsQuery
  const allLoaded = [invoicesQuery, expensesQuery, movementsQuery, clientsQuery, engagementsQuery].every((q) => q.isSuccess)

  const [today] = useState(() => isoDate(new Date()))
  // The view is the address: a link (Month End's) and Back land on it, and anything unknown is the default.
  const [params, go] = useViewParams()
  const askedMonth = params.get("month")
  const ym = askedMonth && YEAR_MONTH.test(askedMonth) ? askedMonth : today.slice(0, 7)
  const accountId = params.get("account")
  const tab = TABS.find((name) => name === params.get("tab")) ?? "movements"
  const monthParam = (month: string) => (month === today.slice(0, 7) ? null : month)
  const tabParam = (next: string) => (next === "movements" ? null : next)
  const setYm = (month: string) => go({ month: monthParam(month) })
  const setTab = (next: string) => go({ tab: tabParam(next) })
  const [filters, setFilters] = useState<MovementFilters>(NO_FILTERS)
  const ids = useId()
  const [dialog, setDialog] = useState<Dialog>(null)
  const [sheet, setSheet] = useState<InvoiceSheetState | null>(null)
  // Add to Cash Book on a bank line: Add Movement opens over Check Balance, which keeps the statement.
  const [bankLine, setBankLine] = useState<MovementPreset | null>(null)
  // No DialogTrigger on these dialogs: focus goes back to what opened one, else to Add Movement.
  const opener = useRef<HTMLElement | null>(null)
  const checkContent = useRef<HTMLDivElement>(null)
  const addButton = useRef<HTMLButtonElement>(null)
  const moreButton = useRef<HTMLButtonElement>(null)
  const movementsTab = useRef<HTMLButtonElement>(null)
  const owedTab = useRef<HTMLButtonElement>(null)
  const openDialog = (next: NonNullable<Dialog>, from?: HTMLElement | null) => {
    opener.current = from ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null)
    setDialog(next)
  }
  const restoreFocus = (event: Event) => {
    event.preventDefault()
    const back = opener.current
    ;(back && back !== document.body && back.isConnected ? back : addButton.current)?.focus()
  }
  // The clicked month, item or figure goes with its tab: the tab takes focus.
  const show = (next: "movements" | "owed", month = ym) => {
    go({ tab: tabParam(next), month: monthParam(month) })
    ;(next === "owed" ? owedTab : movementsTab).current?.focus()
  }

  const data = useMemo(() => ({ invoices, expenses, loans, movements }), [invoices, expenses, loans, movements])
  const importData = useMemo(
    () => ({ accounts, invoices, expenses, loans, movements, clients, clientOf: (i: Invoice) => invoiceClientId(i, engagements), collaborators, assignments }),
    [accounts, invoices, expenses, loans, movements, clients, engagements, collaborators, assignments],
  )
  const { rows, counted } = useMemo(
    () => bookRows({ accounts, invoices, expenses, loans, movements, clients, engagements }),
    [accounts, invoices, expenses, loans, movements, clients, engagements],
  )

  const gate = pageState([
    accountsQuery,
    movementsQuery,
    invoicesQuery,
    expensesQuery,
    loansQuery,
    clientsQuery,
    engagementsQuery,
  ])
  if (gate) return gate

  // A chip left on a deleted account falls back to every account.
  const scope = accounts.some((a) => a.id === accountId) ? accountId : null
  const openRow = (row: CashRow) => {
    if (row.source === "invoice") return setSheet({ kind: "edit", invoiceId: row.sourceId })
    if (row.source === "expense") {
      const expense = expenses.find((e) => e.id === row.sourceId)
      return expense && openDialog({ kind: "cost", state: { kind: "edit", expense } })
    }
    if (row.source === "loan") {
      const loan = loans.find((l) => l.id === row.sourceId)
      return loan && openDialog({ kind: "loan", loan })
    }
    openDialog({ kind: "movement", movement: movements.find((m) => m.id === row.sourceId) ?? null })
  }
  const costCentres = costCentresOf(movements, expenses)
  const chase = toChase({ accounts, rows, invoices, expenses }).filter(
    (c) => scope === null || ("row" in c ? c.row.accountId === scope : "accountId" in c ? c.accountId === scope : true),
  )

  const dialogs = (
    <>
      <MovementDialog
        userId={user?.id}
        open={dialog?.kind === "movement" || bankLine !== null}
        onOpenChange={(open) => !open && (bankLine ? setBankLine(null) : setDialog(null))}
        onCloseAutoFocus={(event) => {
          // Opened over Check Balance (still open): focus goes back into it, not to what opened that.
          if (dialog?.kind !== "check") return restoreFocus(event)
          event.preventDefault()
          checkContent.current?.focus()
        }}
        movement={dialog?.kind === "movement" ? dialog.movement : null}
        preset={bankLine ?? (dialog?.kind === "movement" ? dialog.preset : null)}
        accounts={accounts}
        movements={movements}
        expenses={expenses}
        loans={loans}
        invoices={invoices}
        engagements={engagements}
        clients={clients}
      />
      <AccountsDialog
        userId={user?.id}
        open={dialog?.kind === "accounts"}
        onOpenChange={(open) => !open && setDialog(null)}
        onCloseAutoFocus={restoreFocus}
        accounts={accounts}
        inUse={(id) => accountInUse(id, { invoices, expenses, loans, movements })}
      />
      <CheckBalanceDialog
        userId={user?.id}
        open={dialog?.kind === "check"}
        onOpenChange={(open) => !open && setDialog(null)}
        onCloseAutoFocus={restoreFocus}
        accounts={accounts}
        counted={counted}
        onAddLine={setBankLine}
        // Only once every list has arrived: "No unpaid invoice" must not say so of a list still loading or failed.
        openItems={allLoaded ? { invoices, expenses, movements, clients, engagements } : undefined}
        contentRef={checkContent}
      />
      <CompanyExpenseFormDialog
        userId={user?.id}
        state={dialog?.kind === "cost" ? dialog.state : null}
        onClose={() => setDialog(null)}
        onCloseAutoFocus={restoreFocus}
        accounts={accounts}
        expenses={expenses}
        movements={movements}
        costCentres={costCentres}
      />
      <LoanFormDialog
        userId={user?.id}
        open={dialog?.kind === "loan"}
        onOpenChange={(open) => !open && setDialog(null)}
        onCloseAutoFocus={restoreFocus}
        loan={dialog?.kind === "loan" ? dialog.loan : null}
        direction="to_company"
        accounts={accounts}
        loans={loans}
        expenses={expenses}
      />
      <ExportDialog
        open={dialog?.kind === "export"}
        onOpenChange={(open) => !open && setDialog(null)}
        onCloseAutoFocus={restoreFocus}
        data={{ accounts, rows, ...data, collaborators }}
        today={today}
        accountId={scope}
        customerOf={(i) => clients.find((c) => c.id === invoiceClientId(i, engagements))?.name ?? null}
      />
      <ImportDialog
        userId={user?.id}
        open={dialog?.kind === "import"}
        onOpenChange={(open) => !open && setDialog(null)}
        onCloseAutoFocus={restoreFocus}
        data={importData}
        onUndo={() => setDialog({ kind: "undo" })}
        onImported={(day) => setYm(day.slice(0, 7))}
      />
      <UndoImportDialog
        userId={user?.id}
        open={dialog?.kind === "undo"}
        onOpenChange={(open) => !open && setDialog(null)}
        onCloseAutoFocus={restoreFocus}
        data={importData}
      />
      <InvoiceSheet userId={user?.id} state={sheet} onStateChange={setSheet} />
    </>
  )
  const imported = Object.values(importedRecords(importData)).some((list) => list.length > 0)

  // Hidden on a phone, where the first movement must show on the first screen (CashBook-phone.dc has none).
  // PageHeader's meta slot, not its subtitle: display none there, so no gap is left for it either.
  const intro = <p className="hidden text-sm text-muted-foreground sm:block sm:text-[15px]">{t("cashBook.shell.intro")}</p>

  // The dialogs come first in both branches: adding the first account swaps the
  // branch, and a dialog that moved in the tree would remount, losing focus.
  if (accounts.length === 0) {
    return (
      <div className="space-y-6">
        {dialogs}
        <PageHeader title={t("cashBook.title")} meta={intro} />
        <section className="space-y-3 rounded-lg border p-6">
          <h2 className="font-medium">{t("cashBook.shell.startTitle")}</h2>
          <p className="text-sm text-muted-foreground">
            {t("cashBook.shell.startText")}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => openDialog({ kind: "accounts" })}>
              <Plus className="mr-1 h-4 w-4" /> {t("cashBook.shell.addFirst")}
            </Button>
            <Button variant="outline" onClick={() => openDialog({ kind: "import" })}>
              {t("cashBook.shell.import")}
            </Button>
          </div>
          <p className="text-sm text-muted-foreground">
            {t("cashBook.shell.importHint")}
          </p>
        </section>
      </div>
    )
  }

  const balances = balancesAt(accounts, counted, today)
  const total = sum([...balances.values()])
  const suppliersOwed = supplierDocuments(expenses, movements).owed
  const owner = ownerLoanBalance(loans, expenses)
  const toGiveBack = sum(deposits(movements).filter((d) => d.kind === "deposit_held").map((d) => d.amount))
  const negatives = negativeDays(accounts, counted)
  const owed = clientsOwe(invoices, engagements)
  const ledger = monthSheet(accounts, counted, ym, scope)
  // In − Out of this month so far, every account: what the balance moved since the 1st (CashBook.dc).
  const sinceFirst = ym === today.slice(0, 7) && scope === null ? ledger.net : monthSheet(accounts, counted, today.slice(0, 7), null).net

  const figures = [
    { key: "clients", label: t("cashBook.shell.clientsOwe"), value: owed },
    { key: "suppliers", label: t("cashBook.shell.suppliersOwed"), value: suppliersOwed },
    // Below zero the SRL has paid you more than it owed: €0.00, and the warning under the line says why.
    { key: "srl", label: t("cashBook.shell.srlOwes"), value: Math.max(owner.total, 0) },
    { key: "deposits", label: t("cashBook.shell.deposits"), value: toGiveBack },
  ]
  const searching = filters.query.trim() !== ""
  const accountFilter = (
    <FilterSelect
      label={t("cashBook.shell.account")}
      allLabel={t("cashBook.shell.allAccounts")}
      value={scope}
      options={accounts.map((a) => ({ value: a.id, label: a.name }))}
      onValueChange={(id) => go({ account: id })}
    />
  )
  const search = (
    // 14 px from sm up, so "Search movements…" fits beside the five views; touch keeps 16 px (the Input's guard: no zoom on focus).
    <FilterBar
      className="min-w-0 sm:flex-[1_1_160px] sm:[&_input]:text-sm"
      search={{
        value: filters.query,
        onChange: (query) => setFilters({ ...filters, query }),
        label: t("cashBook.shell.search"),
        placeholder: t("cashBook.shell.searchPlaceholder"),
      }}
    />
  )

  return (
    <div className="flex flex-col gap-3 sm:gap-7">
      {dialogs}
      <PageHeader
        title={t("cashBook.title")}
        meta={intro}
        actions={
          <>
            {/* A 44 px "+" on a phone, beside More, so both share the title's row. */}
            <Button
              ref={addButton}
              size="lg"
              aria-label={t("cashBook.movement.addTitle")}
              className="max-sm:w-11 max-sm:px-0"
              onClick={() => openDialog({ kind: "movement", movement: null })}
            >
              <Plus aria-hidden />
              <span className="hidden sm:inline">{t("cashBook.movement.addTitle")}</span>
            </Button>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button ref={moreButton} size="icon-lg" variant="outline" aria-label={t("cashBook.shell.more")} title={t("cashBook.shell.moreTitle")}>
                  <MoreHorizontal aria-hidden />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onSelect={() => openDialog({ kind: "check" }, moreButton.current)}>{t("cashBook.check.title")}</DropdownMenuItem>
                <DropdownMenuItem onSelect={() => openDialog({ kind: "accounts" }, moreButton.current)}>{t("cashBook.shell.accounts")}</DropdownMenuItem>
                <DropdownMenuItem onSelect={() => openDialog({ kind: "export" }, moreButton.current)}>{t("cashBook.export.title")}</DropdownMenuItem>
                <DropdownMenuItem onSelect={() => openDialog({ kind: "import" }, moreButton.current)}>{t("cashBook.shell.import")}</DropdownMenuItem>
                {imported && (
                  <DropdownMenuItem onSelect={() => openDialog({ kind: "undo" }, moreButton.current)}>{t("cashBook.undo.title")}</DropdownMenuItem>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          </>
        }
      />

      <div className="flex flex-col gap-3 sm:gap-4">
        <BalanceHero
          accounts={accounts}
          balances={balances}
          total={total}
          sinceFirst={sinceFirst}
          today={today}
          check={(a) => statementCheck(a, counted)}
          negative={(a) => negatives.find((n) => n.accountId === a.id)?.day ?? null}
          onCheck={(from) => openDialog({ kind: "check" }, from)}
        />

        {/* Owed & Held in one line: the figures that are not the company's money, or not yet. Their detail is the tab. */}
        <section
          aria-label={t("cashBook.shell.summary")}
          className="grid grid-cols-2 gap-x-4 gap-y-0.5 rounded-xl border border-hairline bg-sidebar px-4 py-1.5 sm:flex sm:flex-wrap sm:items-center sm:gap-x-10 sm:gap-y-3.5 sm:px-[22px] sm:py-3.5"
        >
          <h2 className="text-xs font-semibold tracking-[0.08em] text-muted-foreground uppercase max-sm:sr-only">{t("cashBook.shell.owedHeld")}</h2>
          {figures.map((f) => (
            <article key={f.key} aria-labelledby={`${ids}-${f.key}`} className="flex min-h-[46px] flex-col justify-center gap-px sm:min-h-0 sm:gap-0.5">
              <p id={`${ids}-${f.key}`} className="text-[12.5px] text-muted-foreground sm:text-meta">
                {f.label}
              </p>
              <p className="text-[15.5px] font-semibold tabular-nums sm:text-base">{eurCents(f.value)}</p>
            </article>
          ))}
          <Button variant="ghost" size="lg" className="ml-auto px-2 font-normal text-subtle-foreground max-sm:hidden" onClick={() => show("owed")}>
            {t("cashBook.shell.seeOwed")} <ArrowRight aria-hidden />
          </Button>
          {owner.total < 0 && (
            <p className="col-span-2 flex gap-1.5 py-2 text-meta text-info-soft-foreground sm:basis-full sm:py-0">
              <AlertTriangle aria-hidden className="mt-0.5 size-3.5 shrink-0" />
              {t("cashBook.shell.overpaid", { amount: eurCents(-owner.total) })}
            </p>
          )}
        </section>
      </div>

      <Tabs value={tab} onValueChange={setTab} className="flex flex-col gap-3 sm:gap-4">
        {/* One toolbar (CashBook.dc): the month, the account, the search and the views. A phone keeps the month
            and folds the account, the search and the ledger's filters into its Filters sheet. */}
        <div className="flex flex-col gap-2.5 sm:flex-row sm:flex-wrap sm:items-center">
          <div className="flex gap-2">
            <MonthStepper
              label={formatYearMonth(ym)}
              prev={() => setYm(shift(ym, -1))}
              next={() => setYm(shift(ym, 1))}
              className="max-sm:flex-1"
            />
            <FiltersSheet
              active={(scope === null ? 0 : 1) + (tab === "movements" ? filterCount(filters) + (searching ? 1 : 0) : 0)}
              className="h-11 sm:hidden"
            >
              {accountFilter}
              {tab === "movements" && (
                <>
                  {search}
                  <MovementFilterFields sheet={ledger} filters={filters} onChange={setFilters} />
                </>
              )}
            </FiltersSheet>
          </div>
          <div className="hidden sm:contents">
            {accountFilter}
            {/* The search reads the ledger only. */}
            {tab === "movements" && search}
          </div>
          {/* A segmented track from sm up; on a phone a row of pills that scrolls sideways, the page never does. */}
          <TabsList
            aria-label={t("cashBook.shell.views")}
            className="max-w-full justify-start overflow-x-auto sm:ml-auto max-sm:-mx-4 max-sm:-my-1 max-sm:flex max-sm:max-w-none max-sm:gap-2 max-sm:rounded-none max-sm:bg-transparent max-sm:px-4 max-sm:py-1 max-sm:[scrollbar-width:none]"
          >
            <TabsTrigger ref={movementsTab} value="movements" className={VIEW}>
              {t("cashBook.movements.title")}
            </TabsTrigger>
            <TabsTrigger value="summary" className={VIEW}>
              {t("cashBook.shell.summary")}
            </TabsTrigger>
            <TabsTrigger value="centres" className={VIEW}>
              {t("cashBook.shell.centres")}
            </TabsTrigger>
            <TabsTrigger ref={owedTab} value="owed" className={VIEW}>
              {t("cashBook.shell.owedTab")}
            </TabsTrigger>
            <TabsTrigger value="chase" className={cn(VIEW, "group gap-1.5")}>
              {t("cashBook.shell.chase")}
              {chase.length > 0 && (
                <>
                  {" "}
                  <span className="rounded-full bg-danger-soft px-1.5 font-semibold tabular-nums text-danger-soft-foreground">
                    {chase.length}
                  </span>
                </>
              )}
            </TabsTrigger>
          </TabsList>
        </div>
        <TabsContent value="movements" className="mt-0">
          <MovementsTab
            accounts={accounts}
            sheet={ledger}
            ym={ym}
            today={today}
            accountId={scope}
            filters={filters}
            onFilters={setFilters}
            onOpen={openRow}
          />
        </TabsContent>
        <TabsContent value="summary" className="mt-0">
          <SummaryTab
            accounts={accounts}
            counted={counted}
            data={data}
            today={today}
            ym={ym}
            onMonth={setYm}
            onShowMonth={(month) => show("movements", month)}
            accountId={scope}
          />
        </TabsContent>
        <TabsContent value="centres" className="mt-0">
          <CostCentresTab data={data} ym={ym} accountId={scope} accountName={accounts.find((a) => a.id === scope)?.name ?? null} />
        </TabsContent>
        <TabsContent value="owed" className="mt-0">
          <OwedHeldTab
            invoices={invoices}
            engagements={engagements}
            clients={clients}
            expenses={expenses}
            loans={loans}
            movements={movements}
            onPay={(bill) =>
              openDialog({
                kind: "movement",
                movement: null,
                preset: {
                  direction: "out",
                  type: "supplier_payment",
                  expenseId: bill.expense.id,
                  amount: bill.owed,
                  documentRef: bill.expense.documentRef,
                  project: bill.expense.project,
                },
              })
            }
          />
        </TabsContent>
        <TabsContent value="chase" className="mt-0">
          <ChaseTab
            items={chase}
            accounts={accounts}
            onRow={openRow}
            onInvoice={(invoiceId) => setSheet({ kind: "edit", invoiceId })}
            onCost={(expense) => openDialog({ kind: "cost", state: { kind: "edit", expense } })}
            onMonth={(day) => show("movements", day.slice(0, 7))}
          />
        </TabsContent>
      </Tabs>
    </div>
  )
}

const shift = (ym: string, months: number) => format(addMonths(parseYearMonth(ym), months), "yyyy-MM")

/** A view tab: the shadcn segment from sm up (12 px sides, CashBook.dc), a pill on a phone (CashBook-phone.dc). */
const VIEW =
  "shrink-0 sm:px-3 max-sm:min-h-11 max-sm:rounded-full max-sm:border max-sm:bg-background max-sm:px-4 max-sm:text-sm max-sm:font-normal max-sm:text-subtle-foreground max-sm:data-[state=active]:border-primary max-sm:data-[state=active]:bg-primary max-sm:data-[state=active]:font-medium max-sm:data-[state=active]:text-primary-foreground max-sm:data-[state=active]:shadow-none"

/** Each account's share of the total, in the account's own colour (--acc-1 to --acc-4, as in the charts). */
const SHARE = ["bg-acc-1", "bg-acc-2", "bg-acc-3", "bg-acc-4"]

const CHECK_PILL = {
  matches: { tone: "success", label: "cashBook.shell.pill.matches" },
  missing_in: { tone: "warning", label: "cashBook.shell.pill.differs" },
  missing_out: { tone: "warning", label: "cashBook.shell.pill.differs" },
  not_checked: { tone: "info", label: "cashBook.check.notChecked" },
} as const satisfies Record<StatementCheck["status"], { tone: Tone; label: string }>

/** "14 Oct", with the year when it is not this one. */
const shortDay = (day: string, today: string) => formatDate(parseISO(day), day.slice(0, 4) === today.slice(0, 4) ? "d MMM" : "d MMM yyyy")

/**
 * The balance today (CashBook.dc): the total, what it moved since the 1st, each account's share
 * as a bar, and one row per account with its balance and whether it matches the bank.
 */
function BalanceHero({
  accounts,
  balances,
  total,
  sinceFirst,
  today,
  check,
  negative,
  onCheck,
}: {
  accounts: CompanyAccount[]
  balances: Map<string, number>
  total: number
  sinceFirst: number
  today: string
  check: (account: CompanyAccount) => StatementCheck
  /** The first day the account's balance goes below zero, or null. */
  negative: (account: CompanyAccount) => string | null
  onCheck: (from: HTMLElement) => void
}) {
  const t = useTranslations()
  const share = (a: CompanyAccount) => Math.max(balances.get(a.id) ?? 0, 0)
  const positive = sum(accounts.map(share))
  return (
    <ContentCard
      as="section"
      aria-label={t("cashBook.shell.accounts")}
      padding="none"
      className="flex flex-col gap-2 px-[18px] py-3.5 sm:gap-6 sm:p-6 lg:flex-row lg:gap-10"
    >
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2 [grid-template-areas:'title_since'_'total_total'_'bar_bar'] sm:grid-cols-1 sm:gap-y-2.5 sm:[grid-template-areas:'title'_'total'_'since'_'bar'] lg:flex-[1_1_300px] lg:content-center">
        <h2 className="text-xs font-semibold tracking-[0.08em] text-muted-foreground uppercase [grid-area:title]">{t("cashBook.shell.balanceToday")}</h2>
        <p className="text-[34px] leading-[1.1] font-semibold tracking-[-0.03em] tabular-nums [grid-area:total] sm:text-[44px] sm:leading-[1.05]">
          {eurCents(total)}
        </p>
        <p className="text-meta text-subtle-foreground [grid-area:since] sm:text-sm">
          <SignedAmount amount={sinceFirst} format={eurCents} /> {t("cashBook.shell.since", { date: shortDay(`${today.slice(0, 7)}-01`, today) })}
          <span className="max-sm:hidden">, {t("cashBook.shell.accountCount", { n: accounts.length })}</span>
        </p>
        {accounts.length > 1 && positive > 0 && (
          <div aria-hidden className="my-0.5 flex h-1.5 gap-[3px] [grid-area:bar] sm:mt-1.5 sm:mb-0">
            {accounts.map((a, k) => (
              <span key={a.id} className={cn("rounded-[3px]", SHARE[k % SHARE.length])} style={{ width: `${(share(a) / positive) * 100}%` }} />
            ))}
          </div>
        )}
      </div>
      <div className="flex flex-col divide-y divide-hairline lg:flex-[1_1_460px] lg:justify-center lg:border-l lg:border-hairline lg:pl-10">
        {accounts.map((a, k) => {
          const c = check(a)
          const pill = CHECK_PILL[c.status]
          const below = negative(a)
          return (
            <article
              key={a.id}
              aria-labelledby={`cash-account-${a.id}`}
              className="grid grid-cols-[auto_auto_minmax(0,1fr)_auto] items-center gap-x-2 gap-y-1 py-2 [grid-template-areas:'sw_name_name_amt'_'._pill_detail_detail'] first:pt-1.5 last:pb-0 sm:gap-x-3.5 sm:gap-y-1.5 sm:py-4 sm:[grid-template-areas:'sw_name_pill_amt'_'sw_detail_detail_amt'] sm:first:pt-1 sm:last:pb-1"
            >
              <span aria-hidden className={cn("size-[9px] rounded-[3px] [grid-area:sw] sm:size-2.5", SHARE[k % SHARE.length])} />
              <p id={`cash-account-${a.id}`} className="min-w-0 text-[15px] font-medium [overflow-wrap:anywhere] [grid-area:name]">
                {a.name}
              </p>
              <StatusPill tone={pill.tone} className="justify-self-start [grid-area:pill]">
                {t(pill.label)}
              </StatusPill>
              <div className="min-w-0 text-meta text-muted-foreground [grid-area:detail]">
                <p>
                  {c.status === "matches"
                    ? t("cashBook.shell.checked", { date: shortDay(c.day, today) })
                    : c.status === "not_checked"
                      ? t("cashBook.shell.noBalance")
                      : statementText(t, c)}
                  {c.status !== "matches" && (
                    <span className="max-sm:hidden">
                      {" · "}
                      <button
                        type="button"
                        className="rounded-sm text-foreground underline underline-offset-4 hover:text-subtle-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                        onClick={(e) => onCheck(e.currentTarget)}
                      >
                        {t("cashBook.check.title")}
                      </button>
                    </span>
                  )}
                </p>
                {below && <p className="text-danger-soft-foreground">{t("cashBook.shell.below", { date: dayLabel(below) })}</p>}
              </div>
              <p className="text-right text-base font-semibold tracking-[-0.01em] whitespace-nowrap tabular-nums [grid-area:amt] sm:text-lg">
                {eurCents(balances.get(a.id) ?? 0)}
              </p>
            </article>
          )
        })}
      </div>
    </ContentCard>
  )
}

/** What each To Chase item is, in a word: the sentence under it says why. */
const CHASE_PILL = {
  negative: { tone: "danger", label: "cashBook.chase.pill.negative" },
  no_account: { tone: "warning", label: "cashBook.chase.pill.noAccount" },
  no_document: { tone: "warning", label: "cashBook.movements.noDocument" },
  estimated: { tone: "warning", label: "cashBook.movements.dateEstimatedShort" },
  before_opening: { tone: "warning", label: "cashBook.chase.pill.beforeOpening" },
  unassigned: { tone: "danger", label: "cashBook.chase.pill.unassigned" },
} as const satisfies Record<ChaseItem["kind"], { tone: Tone; label: string }>

/** What to fix before the book can be trusted, each with where to fix it. */
function ChaseTab({
  items,
  accounts,
  onRow,
  onInvoice,
  onCost,
  onMonth,
}: {
  items: ChaseItem[]
  accounts: CompanyAccount[]
  onRow: (row: CashRow) => void
  onInvoice: (invoiceId: string) => void
  onCost: (expense: CompanyExpense) => void
  onMonth: (day: string) => void
}) {
  const t = useTranslations()
  if (items.length === 0) {
    return (
      <EmptyPrompt
        title={
          <span className="flex items-center gap-2">
            <CircleCheck aria-hidden className="size-5 shrink-0 text-success" />
            {t("cashBook.chase.nothing")}
          </span>
        }
        description={t("cashBook.chase.nothingHint")}
      />
    )
  }
  const name = (id: string) => accounts.find((a) => a.id === id)?.name ?? t("cashBook.chase.goneAccount")
  const describe = (item: ChaseItem): { what: string; why: string; action: string; go: () => void } => {
    switch (item.kind) {
      case "negative":
        return {
          what: t("cashBook.chase.negative.what", { name: name(item.accountId), date: dayLabel(item.day), balance: eurCents(item.balance) }),
          why: t("cashBook.chase.negative.why"),
          action: t("cashBook.chase.negative.action"),
          go: () => onMonth(item.day),
        }
      case "no_account":
        return {
          what: t("cashBook.chase.noAccount.what", { number: item.invoice.number, date: dayLabel(isoDate(item.invoice.paidDate!)) }),
          why: t("cashBook.chase.noAccount.why"),
          action: t("cashBook.chase.noAccount.action"),
          go: () => onInvoice(item.invoice.id),
        }
      case "no_document":
        return {
          what: t("cashBook.chase.noDocument.what", { description: item.expense.description, date: dayLabel(isoDate(item.expense.date)) }),
          why: t("cashBook.chase.noDocument.why"),
          action: t("cashBook.chase.noDocument.action"),
          go: () => onCost(item.expense),
        }
      case "estimated":
        return {
          what: t("cashBook.chase.estimated.what", { description: item.row.description, date: dayLabel(item.row.day) }),
          why: t("cashBook.chase.estimated.why"),
          action: t("cashBook.chase.estimated.action"),
          go: () => onRow(item.row),
        }
      case "before_opening":
        return {
          what: `${item.row.description}, ${dayLabel(item.row.day)}`,
          why: t("cashBook.chase.beforeOpening.why", { name: name(item.row.accountId) }),
          action: t("cashBook.chase.open"),
          go: () => onRow(item.row),
        }
      case "unassigned":
        return {
          what: `${item.row.description}, ${dayLabel(item.row.day)}`,
          why: t("cashBook.chase.unassigned.why"),
          action: t("cashBook.chase.open"),
          go: () => onRow(item.row),
        }
    }
  }
  return (
    <ContentCard as="div" padding="none">
      <ul className="divide-y divide-hairline">
        {items.map((item, k) => {
          const d = describe(item)
          const pill = CHASE_PILL[item.kind]
          return (
            <li key={k} className="flex flex-col gap-3 px-[18px] py-4 sm:flex-row sm:items-start sm:justify-between sm:px-[22px]">
              <div className="flex min-w-0 flex-1 flex-col gap-1">
                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                  <p className="font-medium [overflow-wrap:anywhere]">{d.what}</p>
                  <StatusPill tone={pill.tone}>{t(pill.label)}</StatusPill>
                </div>
                <p className="text-meta text-muted-foreground">{d.why}</p>
              </div>
              <Button variant="outline" size="sm" className="self-start" onClick={d.go}>
                {d.action}
              </Button>
            </li>
          )
        })}
      </ul>
    </ContentCard>
  )
}
