"use client"


import { formatDate } from "@alter-ego/kernel/dates"
import { EmptyPrompt } from "@alter-ego/ui/page/empty-prompt"
import { FilterBar, FilterSelect } from "@alter-ego/ui/page/filter-bar"
import { PageHeader } from "@alter-ego/ui/page/page-header"
import { pageState } from "@alter-ego/ui/page/page-state"
import { SectionHeader } from "@alter-ego/ui/page/section-header"
import { StatCard, StatStrip } from "@alter-ego/ui/page/stat-card"
import { StatusPill } from "@alter-ego/ui/page/status-pill"
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@alter-ego/ui/ui/alert-dialog"
import { Button } from "@alter-ego/ui/ui/button"
import { toast } from "@alter-ego/ui/use-toast"
import { useViewParams } from "@alter-ego/ui/use-view-params"
import { format } from "date-fns"
import { AlertTriangle, ArrowRight, FileUp, Plus } from "lucide-react"
import Link from "next/link"
import { useTranslations } from "next-intl"
import { useEffect, useMemo, useRef, useState } from "react"

import { ClientLink, ContractLink } from "@/components/entity-link"
import { useAuth } from "@/hooks/use-auth"
import { useClients } from "@/hooks/use-clients"
import { useCollaborators } from "@/hooks/use-collaborators"
import { useCompanyAccounts } from "@/hooks/use-company-accounts"
import { useCompanyExpenses, useDeleteCompanyExpense } from "@/hooks/use-company-expenses"
import { useHandover } from "@/hooks/use-company-files"
import { useCompanyLoans, useDeleteCompanyLoan } from "@/hooks/use-company-loans"
import { useCompanyMovements } from "@/hooks/use-company-movements"
import { useEngagements } from "@/hooks/use-engagements"
import { useOpenFromQuery } from "@/hooks/use-open-from-query"
import { costCentresOf, ownerLoanBalance, round2, supplierDocuments } from "@/lib/cash-book"
import { categoryText } from "@/lib/cash-words"
import { invoiceLine } from "@/lib/collaborator-invoices"
import { engagementLabel } from "@/lib/engagements"
import { costRefusal } from "@/lib/fattura-pa"
import { readImport } from "@/lib/invoice-files-zip"
import { eurCents } from "@/lib/invoices"
import { perMonthIn } from "@/lib/projection"

import { CompanyExpenseFormDialog, costPresetSchema, type CostDialogState } from "./company-expense-form-dialog"
import { CostTable } from "./cost-table"
import { ImportInvoicesDialog, type ImportBatch } from "./import-invoices-dialog"
import { LoanFormDialog } from "./loan-form-dialog"
import { LoansSection } from "./loans-section"
import { RecurringCards } from "./recurring-cards"

import type { CompanyExpense, CompanyExpenseCategory, CompanyLoan, CompanyLoanDirection } from "@/types"

const sum = (values: number[]) => round2(values.reduce((s, v) => s + v, 0))
const OWNER = "owner"
const OWED = "owed"
const LINK = "inline-flex items-center gap-1 pointer-coarse:min-h-11 text-foreground underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-ring"

export function CompanyExpensesShell() {
  const t = useTranslations()
  const { user } = useAuth()
  const expensesQuery = useCompanyExpenses(user?.id)
  const loansQuery = useCompanyLoans(user?.id)
  const accountsQuery = useCompanyAccounts(user?.id)
  const movementsQuery = useCompanyMovements(user?.id)
  const { data: expenses = [] } = expensesQuery
  const { data: loans = [] } = loansQuery
  const { data: accounts = [] } = accountsQuery
  const { data: movements = [] } = movementsQuery
  const collaboratorsQuery = useCollaborators(user?.id)
  const { data: collaborators = [] } = collaboratorsQuery
  const { data: engagements = [] } = useEngagements(user?.id)
  const { data: clients = [], isSuccess: clientsKnown } = useClients(user?.id)
  const deleteExpense = useDeleteCompanyExpense(user?.id)
  const deleteLoan = useDeleteCompanyLoan(user?.id)

  const [cost, setCost] = useState<CostDialogState | null>(null)
  // Back from a cost's file lands on that cost.
  useOpenFromQuery(expensesQuery.isSuccess, (id) => {
    const expense = expenses.find((e) => e.id === id)
    if (expense) setCost({ kind: "edit", expense })
  })
  // A missing month on the Collaborators page: New Cost with its collaborator, month and amount.
  useOpenFromQuery(
    expensesQuery.isSuccess && collaboratorsQuery.isSuccess,
    (collaboratorId, query) => {
      const preset = costPresetSchema.safeParse({ collaboratorId, forMonth: query.get("month"), amount: query.get("amount") })
      // A collaborator deleted since the link was made opens nothing.
      if (preset.success && collaborators.some((c) => c.id === collaboratorId)) setCost({ kind: "new", preset: preset.data })
    },
    "collaborator",
  )
  // Import Invoices: the files read, and whether New Cost is open on one of its rows (the list waits behind it).
  const [batch, setBatch] = useState<ImportBatch | null>(null)
  const [importEditing, setImportEditing] = useState(false)
  const batches = useRef(0)
  const picker = useRef<HTMLInputElement>(null)
  // A file the Invoices page left for New Cost (Add It as a Cost).
  useHandover("cost", expensesQuery.isSuccess, (fill) => setCost(costRefusal(fill.invoice) ? { kind: "new", refused: fill } : { kind: "new", fill }))
  const [loanDialog, setLoanDialog] = useState<{ loan: CompanyLoan | null; direction: CompanyLoanDirection } | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<CompanyExpense | null>(null)
  const [deleteLoanTarget, setDeleteLoanTarget] = useState<CompanyLoan | null>(null)
  const [search, setSearch] = useState("")
  // The filters are the address, so Back returns to the same list.
  const [params, go] = useViewParams()
  // No DialogTrigger: focus goes back to the button that opened a dialog.
  const opener = useRef<HTMLElement | null>(null)
  const remember = (from?: HTMLElement | null) => {
    opener.current = from ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null)
  }
  const openCost = (state: CostDialogState, from?: HTMLElement | null) => {
    remember(from)
    setCost(state)
  }
  /** Several files, or a zip: read in the browser, then listed for review. Nothing is written. */
  async function importFiles(picked: File[]) {
    try {
      const { rows, apart } = await readImport(picked, { clients, expenses, t })
      if (rows.length === 0 && apart.length === 0) throw new Error("no invoices")
      setCost(null)
      setImportEditing(false)
      setBatch({ id: ++batches.current, zip: picked.length === 1 && /\.zip$/i.test(picked[0]!.name) ? picked[0]!.name : null, rows, apart })
    } catch {
      toast({ variant: "destructive", title: t("fill.import.noInvoices"), description: t("fill.import.noInvoicesText") })
    }
  }
  const restoreFocus = (event: Event) => {
    if (opener.current?.isConnected) {
      event.preventDefault()
      opener.current.focus()
    }
  }

  const owed = useMemo(() => supplierDocuments(expenses, movements), [expenses, movements])
  const owner = useMemo(() => ownerLoanBalance(loans, expenses), [loans, expenses])
  const oneOff = expenses.filter((e) => !e.isRecurring)
  const estimates = expenses.filter((e) => e.isRecurring)
  const totalOneOff = sum(oneOff.map((e) => e.amount))
  // A year of each estimate, plus the one-off costs that pay none: a payment of an estimate is inside it,
  // unless that estimate was deleted since.
  const annualized = sum([
    ...estimates.map((e) => perMonthIn(e, format(new Date(), "yyyy-MM")) * 12),
    ...oneOff.filter((e) => !expenses.some((x) => x.id === e.recurringExpenseId && x.isRecurring)).map((e) => e.amount),
  ])
  const accountName = (id: string | null) => accounts.find((a) => a.id === id)?.name ?? null

  // Page-wide, not per list: the summary cards read "€0" until the data lands.
  const gate = pageState([expensesQuery, loansQuery, accountsQuery, movementsQuery])
  const owedDocs = owed.docs.filter((d) => d.owed > 0)
  const categories = [...new Set(oneOff.map((e) => e.category))]
  const centres = [...new Set(oneOff.map((e) => e.project).filter((p): p is string => !!p))].sort()
  const paidOptions = [
    ...accounts.map((a) => ({ value: a.id, label: a.name })),
    ...(oneOff.some((e) => e.paidByOwner) ? [{ value: OWNER, label: t("costs.loans.yourCard") }] : []),
    ...(owedDocs.length > 0 ? [{ value: OWED, label: t("costs.shell.owedToSupplier") }] : []),
  ]
  // A value no option has (an old link, a deleted account) is no filter.
  const known = (key: string, values: string[]) => values.find((v) => v === params.get(key)) ?? null
  const category = known("category", categories)
  const centre = known("centre", centres)
  const paidFilter = known("paid", paidOptions.map((o) => o.value))
  // It leaves the address too: the select says All, so All could not clear it, and the next such cost would bring it
  // back. Not from a list still loading: a cached one may not hold yet the cost a link names.
  const settled = !gate && ![expensesQuery, accountsQuery, movementsQuery].some((q) => q.isFetching)
  const gone = settled ? Object.entries({ category, centre, paid: paidFilter }).filter(([key, v]) => v === null && params.has(key)).map(([key]) => key).join() : ""
  useEffect(() => {
    if (gone) go(Object.fromEntries(gone.split(",").map((key) => [key, null])))
  }, [gone, go])
  if (gate) return gate

  const today = new Date()
  /** A collaborator invoice's line (invoiceLine), its client and contract as links where the contract is still there. */
  const linkOf = (e: CompanyExpense) => {
    const contract = engagements.find((x) => x.id === e.engagementId)
    const client = clients.find((c) => c.id === contract?.clientId)
    // NUL marks where the contract's names go in the sentence.
    const [before, after] = invoiceLine(e, collaborators, contract ? () => "\0" : () => null, t)?.split("\0") ?? [null]
    if (!contract || after === undefined) return before
    return (
      <>
        {before}
        <ClientLink id={client?.id} className="pointer-coarse:my-0 pointer-coarse:py-1">{client?.name ?? ""}</ClientLink> · <ContractLink id={contract.id} className="pointer-coarse:my-0 pointer-coarse:py-1">{engagementLabel(contract)}</ContractLink>
        {after}
      </>
    )
  }
  const estimateOf = (e: CompanyExpense) => expenses.find((x) => x.id === e.recurringExpenseId && x.isRecurring)
  const paidFrom = (e: CompanyExpense) => {
    if (e.accountId) return { node: accountName(e.accountId) ?? t("costs.shell.accountGone") }
    if (e.paidByOwner) return { node: <StatusPill tone="info">{t("costs.loans.yourCard")}</StatusPill> }
    const doc = owed.docs.find((d) => d.expense.id === e.id)
    if (!doc) return { node: <span className="text-muted-foreground">{t("costs.shell.notFromAccount")}</span> }
    if (doc.owed <= 0) return { node: t("costs.shell.paidBySupplierPayments") }
    const last = movements
      .filter((m) => m.kind === "supplier_payment" && m.direction === "out" && m.expenseId === e.id)
      .sort((a, b) => b.date.getTime() - a.date.getTime())[0]
    return {
      node: <StatusPill tone="warning">{t("costs.shell.owed", { amount: eurCents(doc.owed) })}</StatusPill>,
      sub: doc.paid > 0 && last ? t("costs.shell.paidOn", { amount: eurCents(doc.paid), day: format(last.date, "dd/MM") }) : undefined,
    }
  }

  const needle = search.trim().toLowerCase()
  const matching = oneOff.filter(
    (e) =>
      (!needle || [e.description, e.documentRef, e.project].some((s) => s?.toLowerCase().includes(needle))) &&
      (category === null || e.category === category) &&
      (centre === null || e.project === centre) &&
      (paidFilter === null ||
        (paidFilter === OWNER ? e.paidByOwner : paidFilter === OWED ? owedDocs.some((d) => d.expense.id === e.id) : e.accountId === paidFilter)),
  )
  const filters = [category, centre, paidFilter].filter((f) => f !== null).length
  const showAll = () => {
    setSearch("")
    go({ category: null, centre: null, paid: null })
  }
  const first = oneOff.length ? oneOff.reduce((a, b) => (a.date < b.date ? a : b)).date : null
  const since = first ? formatDate(first, first.getFullYear() === today.getFullYear() ? "MMMM" : "MMM yyyy") : null

  return (
    <div className="flex flex-col gap-6 sm:gap-7">
      <PageHeader
        title={t("costs.shell.title")}
        subtitle={t("costs.shell.subtitle")}
        actions={
          <>
            <input
              ref={picker}
              type="file"
              multiple
              className="sr-only"
              tabIndex={-1}
              aria-label={t("fill.import.chooseLabel")}
              // Before the clients are known every issued invoice would read as a cost.
              disabled={!clientsKnown}
              accept=".xml,.p7m,.pdf,.zip,application/xml,text/xml,application/pdf,application/zip"
              onChange={(e) => {
                const picked = Array.from(e.target.files ?? [])
                e.target.value = "" // The same files can be chosen again.
                if (picked.length > 0) void importFiles(picked)
              }}
            />
            <Button size="lg" variant="outline" disabled={!clientsKnown} onClick={() => picker.current?.click()}>
              <FileUp aria-hidden /> {t("fill.import.title")}
            </Button>
            <Button size="lg" variant="outline" onClick={(ev) => openCost({ kind: "recurring" }, ev.currentTarget)}>
              <Plus aria-hidden /> {t("costs.form.submitRecurring")}
            </Button>
            <Button size="lg" onClick={(ev) => openCost({ kind: "new" }, ev.currentTarget)}>
              <Plus aria-hidden /> {t("costs.form.submitNew")}
            </Button>
          </>
        }
      />
      <CompanyExpenseFormDialog
        userId={user?.id}
        state={cost}
        onClose={() => {
          setCost(null)
          setImportEditing(false)
        }}
        onStateChange={setCost}
        onImport={() => picker.current?.click()}
        onOpenCost={(expense) => setCost({ kind: "edit", expense })}
        onCloseAutoFocus={restoreFocus}
        accounts={accounts}
        expenses={expenses}
        movements={movements}
        costCentres={costCentresOf(expenses, movements)}
      />
      <ImportInvoicesDialog
        userId={user?.id}
        batch={batch}
        expenses={expenses}
        hidden={importEditing}
        onClose={() => setBatch(null)}
        onEdit={(fill, saved) => {
          setImportEditing(true)
          openCost({ kind: "new", fill, onSaved: saved })
        }}
      />
      <LoanFormDialog
        userId={user?.id}
        open={loanDialog !== null}
        onOpenChange={(open) => !open && setLoanDialog(null)}
        onCloseAutoFocus={restoreFocus}
        loan={loanDialog?.loan ?? null}
        direction={loanDialog?.direction ?? "to_company"}
        accounts={accounts}
        loans={loans}
        expenses={expenses}
      />

      <StatStrip>
        <StatCard
          label={t("costs.shell.oneOff")}
          value={eurCents(totalOneOff)}
          detail={since ? t("costs.shell.oneOffSince", { count: oneOff.length, since }) : t("costs.shell.netOfVat")}
        />
        <StatCard label={t("costs.shell.annualized")} value={eurCents(annualized)} detail={t("costs.shell.annualizedHint")} />
        <StatCard
          label={t("costs.shell.youOwe")}
          value={
            <>
              {eurCents(owed.owed)}
              <Link href="/cash-book?tab=owed" className={`${LINK} pointer-coarse:min-w-11 pointer-coarse:justify-center sm:hidden`} aria-label={t("costs.shell.openOwed")}>
                <ArrowRight aria-hidden className="size-4" />
              </Link>
            </>
          }
          detail={
            <>
              {owedDocs.length > 0 ? t("costs.shell.unpaidInvoices", { count: owedDocs.length }) : t("costs.shell.supplierInvoices")}{" "}
              <Link href="/cash-book?tab=owed" className={LINK}>
                {t("costs.shell.owedHeld")} <ArrowRight aria-hidden className="size-3.5" />
              </Link>
            </>
          }
        />
        <StatCard
          label={t("costs.loans.srlOwesTitle")}
          tone={owner.total < 0 ? "warning" : undefined}
          value={
            <>
              {eurCents(Math.max(0, owner.total))}
              <a href="#shareholder-loan" className={`${LINK} pointer-coarse:min-w-11 pointer-coarse:justify-center sm:hidden`} aria-label={t("costs.shell.goToLoan")}>
                <ArrowRight aria-hidden className="size-4" />
              </a>
            </>
          }
          detail={
            owner.total < 0 ? (
              <span className="flex gap-1">
                <AlertTriangle aria-hidden className="mt-0.5 size-3.5 shrink-0" />
                {t("costs.loans.over", { amount: eurCents(-owner.total) })}
              </span>
            ) : (
              <>
                {t("costs.shell.loanComma")}{" "}
                <a href="#shareholder-loan" className={LINK}>
                  {t("costs.shell.below")} <ArrowRight aria-hidden className="size-3.5 rotate-90" />
                </a>
              </>
            )
          }
        />
      </StatStrip>
      {/* The strip hides each detail on a phone; a warning is not left to colour alone. */}
      {owner.total < 0 && (
        <p className="flex gap-1.5 text-meta text-info-soft-foreground sm:hidden">
          <AlertTriangle aria-hidden className="mt-0.5 size-3.5 shrink-0" />
          {t("costs.loans.over", { amount: eurCents(-owner.total) })}
        </p>
      )}

      {estimates.length > 0 && (
        <RecurringCards
          estimates={estimates}
          expenses={expenses}
          today={today}
          onPay={(estimate, from) => openCost({ kind: "pay", estimate }, from)}
          onEdit={(expense, from) => openCost({ kind: "edit", expense }, from)}
          onDelete={setDeleteTarget}
        />
      )}

      <section aria-labelledby="one-off-title" className="flex flex-col gap-4">
        <SectionHeader id="one-off-title" title={t("costs.shell.oneOff")} description={t("costs.shell.oneOffHint")} />
        {oneOff.length === 0 ? (
          <EmptyPrompt
            variant="inline"
            title={
              expenses.length === 0
                ? t("costs.shell.emptyNone")
                : t("costs.shell.emptyNoOneOff")
            }
          />
        ) : (
          <>
            <FilterBar
              search={{ label: t("costs.shell.search"), placeholder: t("costs.shell.searchPlaceholder"), value: search, onChange: setSearch }}
              sheet={{ active: filters }}
            >
              <FilterSelect
                label={t("costs.form.category")}
                allLabel={t("costs.shell.allCategories")}
                value={category}
                options={categories.map((c) => ({ value: c, label: categoryText(t, c as CompanyExpenseCategory) }))}
                onValueChange={(v) => go({ category: v })}
              />
              {centres.length > 0 && (
                <FilterSelect
                  label={t("costs.shell.centre")}
                  allLabel={t("costs.shell.allCentres")}
                  value={centre}
                  options={centres.map((c) => ({ value: c, label: c }))}
                  onValueChange={(v) => go({ centre: v })}
                />
              )}
              <FilterSelect
                label={t("costs.form.paidFrom")}
                allLabel={t("costs.shell.anywhere")}
                value={paidFilter}
                options={paidOptions}
                onValueChange={(v) => go({ paid: v })}
              />
            </FilterBar>
            <CostTable
              costs={matching}
              estimateOf={estimateOf}
              paidFrom={paidFrom}
              linkOf={linkOf}
              onEdit={(expense, from) => openCost({ kind: "edit", expense }, from)}
              onDelete={setDeleteTarget}
              empty={
                <EmptyPrompt
                  variant="inline"
                  title={t("costs.shell.noMatch")}
                  action={
                    <Button variant="outline" onClick={showAll}>
                      {t("costs.shell.showAll")}
                    </Button>
                  }
                />
              }
            />
          </>
        )}
      </section>

      <LoansSection
        loans={loans}
        expenses={expenses}
        owner={owner}
        accountName={accountName}
        today={today}
        onLend={(direction, from) => {
          remember(from)
          setLoanDialog({ loan: null, direction })
        }}
        onEditLoan={(loan, from) => {
          remember(from)
          setLoanDialog({ loan, direction: loan.direction })
        }}
        onDeleteLoan={setDeleteLoanTarget}
        onOpenCost={(expense, from) => openCost({ kind: "edit", expense }, from)}
      />

      <AlertDialog open={!!deleteTarget} onOpenChange={(open) => { if (!open) setDeleteTarget(null) }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("costs.shell.deleteCost")}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("costs.shell.deleteCostText", { name: deleteTarget?.description ?? "", account: deleteTarget?.accountId ? "yes" : "no" })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("kit.cancel")}</AlertDialogCancel>
            <AlertDialogAction className="bg-destructive text-destructive-foreground hover:bg-destructive/90" onClick={() => {
              if (deleteTarget) deleteExpense.mutate(deleteTarget.id, { onSuccess: () => {
                setDeleteTarget(null)
                toast({ title: t("costs.loan.deleted", { name: deleteTarget.description }) })
              } })
            }}>{t("costs.loan.delete")}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={!!deleteLoanTarget} onOpenChange={(open) => { if (!open) setDeleteLoanTarget(null) }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("costs.shell.deleteLoan")}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("costs.shell.deleteLoanText", { name: deleteLoanTarget?.description ?? "", amount: eurCents(deleteLoanTarget?.amount ?? 0) })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("kit.cancel")}</AlertDialogCancel>
            <AlertDialogAction className="bg-destructive text-destructive-foreground hover:bg-destructive/90" onClick={() => {
              if (deleteLoanTarget) deleteLoan.mutate(deleteLoanTarget.id, { onSuccess: () => {
                setDeleteLoanTarget(null)
                toast({ title: t("costs.loan.deleted", { name: deleteLoanTarget.description }) })
              } })
            }}>{t("costs.loan.delete")}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
