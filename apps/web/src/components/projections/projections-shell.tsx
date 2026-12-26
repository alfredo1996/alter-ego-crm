"use client"

import { eur } from "@alter-ego/kernel/currency"
import { formatYearMonth, isoDate, parseYearMonth } from "@alter-ego/kernel/dates"
import { DataTableCard } from "@alter-ego/ui/page/data-table-card"
import { PageHeader } from "@alter-ego/ui/page/page-header"
import { pageState } from "@alter-ego/ui/page/page-state"
import { SegmentedButtons } from "@alter-ego/ui/page/segmented-buttons"
import { StatCard } from "@alter-ego/ui/page/stat-card"
import { Button } from "@alter-ego/ui/ui/button"
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@alter-ego/ui/ui/sheet"
import { useViewParams } from "@alter-ego/ui/use-view-params"
import { cn } from "@alter-ego/ui/utils"
import { differenceInCalendarMonths, format } from "date-fns"
import { Pencil } from "lucide-react"
import Link from "next/link"
import { useTranslations } from "next-intl"
import { useMemo, useState } from "react"

import { PlanGrid } from "@/components/plan/plan-grid"
import { ProjectionChart } from "@/components/plan/projection-chart"
import { RunwayChart } from "@/components/plan/runway-chart"
import { SetFloorDialog } from "@/components/plan/set-floor-dialog"
import { ContractsSection } from "@/components/projections/contracts-section"
import { useAllocations, useApplyHours } from "@/hooks/use-allocations"
import { useAssignments, useSetAssignmentMonthDays } from "@/hooks/use-assignments"
import { useAuth } from "@/hooks/use-auth"
import { useCapacityDocs, useSetTimeOff } from "@/hooks/use-capacity"
import { useClients } from "@/hooks/use-clients"
import { useCollaborators } from "@/hooks/use-collaborators"
import { useCompanyAccounts } from "@/hooks/use-company-accounts"
import { useCompanyExpenses } from "@/hooks/use-company-expenses"
import { useCompanyLoans } from "@/hooks/use-company-loans"
import { useCompanyMovements } from "@/hooks/use-company-movements"
import { useCompanySettings, useSetCashFloor } from "@/hooks/use-company-settings"
import { useEngagements } from "@/hooks/use-engagements"
import { useInvoices } from "@/hooks/use-invoices"
import { useOpenFromQuery } from "@/hooks/use-open-from-query"
import { useOpportunities } from "@/hooks/use-opportunities"
import { useRentByMonth } from "@/hooks/use-rent-by-month"
import { useTimecards } from "@/hooks/use-timecards"
import { capacityForMonths } from "@/lib/capacity"
import { balancesAt, bookRows, round2 } from "@/lib/cash-book"
import { feeChangeEvents } from "@/lib/collaborators"
import { monthsFrom, toRevenueSources } from "@/lib/engagement-burndown"
import { contractEndDate, engagementLabel } from "@/lib/engagements"
import { buildProjection } from "@/lib/projection"
import { billingFallsOff, editPlanFrom, horizonTotals, plannableSources } from "@/lib/projections"
import { buildRunway } from "@/lib/runway"
import { monthHours, planCells, WHOLE_PLAN_MONTHS } from "@/lib/timecards"
import { say, sentenceCase } from "@/lib/translate"
import { isModuleOn } from "@/modules"

import type { ContractRow } from "@/components/projections/contracts-section"

/** What Edit Plan holds: the two months just closed (whose hours can go in the plan) and the year ahead. */
const GRID_MONTHS_AHEAD = 12
/** The longest horizon; the projection is built once for it and sliced. */
const HORIZONS = ["3", "6", "12"] as const

export function ProjectionsShell() {
  const tr = useTranslations()
  const t = say(tr)
  const { user } = useAuth()
  const clientsQuery = useClients(user?.id)
  const engagementsQuery = useEngagements(user?.id)
  const opportunitiesQuery = useOpportunities(user?.id)
  const allocationsQuery = useAllocations(user?.id)
  // Costs, invoices and the accounts belong to Accounting: without it none is read, and there is no Balance.
  const hasAccounting = isModuleOn("accounting")
  const cashUser = hasAccounting ? user?.id : undefined
  const companyExpensesQuery = useCompanyExpenses(cashUser)
  const collaboratorsQuery = useCollaborators(user?.id)
  const assignmentsQuery = useAssignments(user?.id)
  const setAssignmentDays = useSetAssignmentMonthDays(user?.id)
  const timecardsQuery = useTimecards(user?.id)
  const invoicesQuery = useInvoices(cashUser)
  // The cash side loads on its own: the rest of the page does not wait for it.
  const accountsQuery = useCompanyAccounts(cashUser)
  const movementsQuery = useCompanyMovements(cashUser)
  const loansQuery = useCompanyLoans(cashUser)
  const settingsQuery = useCompanySettings(cashUser)
  const setCashFloor = useSetCashFloor(user?.id)
  const { data: accounts = [] } = accountsQuery
  const { data: movements = [] } = movementsQuery
  const { data: loans = [] } = loansQuery
  const { data: clients = [] } = clientsQuery
  const { data: engagements = [] } = engagementsQuery
  const { data: opportunities = [] } = opportunitiesQuery
  const { data: allocations = [] } = allocationsQuery
  const { data: companyExpenses = [] } = companyExpensesQuery
  const { data: collaborators = [] } = collaboratorsQuery
  const { data: assignments = [] } = assignmentsQuery
  const { data: timecards = [] } = timecardsQuery
  const { data: invoices = [] } = invoicesQuery

  const { apply: applyHours, change: changeDays, undo, clearUndo, setMonthDays } = useApplyHours(user?.id)

  const [params, go] = useViewParams()
  const horizon = HORIZONS.find((h) => h === params.get("months")) ?? "6"
  const scenario = params.get("count") === "weighted" ? "weighted" : "committed"
  const detail = params.get("by") === "month"
  const [editing, setEditing] = useState(false)
  const [floorOpen, setFloorOpen] = useState(false)
  const months = Number(horizon)

  const now = new Date()
  const fromMonth = format(now, "yyyy-MM")
  const today = isoDate(now)
  const firstMonth = editPlanFrom(fromMonth)
  const gridMonths = differenceInCalendarMonths(parseYearMonth(fromMonth), parseYearMonth(firstMonth)) + GRID_MONTHS_AHEAD
  const lastMonth = monthsFrom(firstMonth, gridMonths).at(-1)!
  const capacityQuery = useCapacityDocs(user?.id, firstMonth, lastMonth)
  const setTimeOff = useSetTimeOff(user?.id)
  const { data: capacityDocs = [] } = capacityQuery

  // Rent: plain numbers from a host hook (nothing is read with the plugin off), never an import of Rent.
  const rent = useRentByMonth(user?.id, useMemo(() => monthsFrom(fromMonth, Number(HORIZONS.at(-1))), [fromMonth]))

  // One engine run for the longest horizon; the switch and the horizon only slice and add up what it returns.
  const timeline = useMemo(
    () =>
      buildProjection({
        sources: toRevenueSources({ engagements, opportunities, clients, scenario, t: tr }),
        allocations,
        fromMonth,
        months: Number(HORIZONS.at(-1)),
        companyExpenses,
        collaborators,
        assignments,
        rent: rent.expected,
      }),
    [engagements, opportunities, clients, scenario, allocations, fromMonth, companyExpenses, collaborators, assignments, rent.expected, tr],
  )
  const shown = useMemo(() => timeline.slice(0, months), [timeline, months])
  const total = horizonTotals(shown)
  const falls = billingFallsOff(shown)

  // Edit Plan's grid: light, and apart from the projection, which never reads hours.
  const grid = useMemo(() => {
    const byId = new Map(engagements.map((e) => [e.id, e]))
    const sources = toRevenueSources({ engagements, opportunities: [], clients, scenario: "committed", t: tr })
    return {
      rows: plannableSources(sources, allocations, firstMonth)
        .map((source) => {
          const e = byId.get(source.id)
          return {
            source,
            label: `${source.clientName} · ${e ? engagementLabel(e) : ""}`,
            name: (e && engagementLabel(e)) || source.clientName,
            clientId: e?.clientId,
            end: e ? contractEndDate(e) : null,
          }
        })
        .sort((a, b) => a.label.localeCompare(b.label)),
      cells: planCells(engagements, allocations, fromMonth, WHOLE_PLAN_MONTHS),
    }
  }, [engagements, clients, allocations, fromMonth, firstMonth, tr])
  const capacity = useMemo(
    () => capacityForMonths({ engagements, allocations, capacityDocs, from: firstMonth, months: gridMonths, collaborators, assignments }),
    [engagements, allocations, capacityDocs, firstMonth, gridMonths, collaborators, assignments],
  )
  const hours = useMemo(() => monthHours(timecards, today), [timecards, today])

  // The Contracts rows are the grid's rows less the contracts that ended before this month: the grid keeps those two months for their hours.
  const contractRows: ContractRow[] = grid.rows
    .filter(({ source }) => plannableSources([source], allocations, fromMonth).length > 0)
    .map(({ source, name, clientId }) => {
      // As far as "to plan" looks: the whole walk, which stops billing where the budget runs out.
      // ponytail: with no budget there is no last month, so it looks at a year.
      const yearEnd = monthsFrom(fromMonth, 12).at(-1)!
      const planned = [...grid.cells.values()].filter((c) => c.sourceId === source.id && c.billableDays > 0 && (source.budgetDays !== null || c.yearMonth <= yearEnd)).map((c) => c.yearMonth)
      return {
        id: source.id,
        name,
        clientId,
        client: source.clientName,
        lastPlanned: planned.sort().at(-1) ?? null,
        unit: source.unit,
        input: {
          engagement: { id: source.id, contractedDays: source.budgetDays, amendments: source.amendments },
          timecards,
          cells: [...grid.cells.values()].filter((c) => c.sourceId === source.id),
          allocations,
        },
      }
    })

  // Money today is what the Cash Book shows: every company account open today, VAT included.
  const cash = useMemo(() => {
    const { counted } = bookRows({ accounts, invoices, expenses: companyExpenses, loans, movements, clients, engagements })
    const balances = balancesAt(accounts, counted, today)
    return {
      start: round2([...balances.values()].reduce((s, v) => s + v, 0)),
      accountCount: balances.size,
    }
  }, [accounts, invoices, companyExpenses, loans, movements, clients, engagements, today])
  const cashFloor = settingsQuery.data?.cashFloor ?? null
  const runway = useMemo(() => buildRunway({ start: cash.start, floor: cashFloor, timeline: shown, rentReceived: rent.received }), [cash.start, cashFloor, shown, rent.received])
  const cashQueries = [accountsQuery, movementsQuery, loansQuery, invoicesQuery, settingsQuery, ...rent.queries]
  const cashReady = hasAccounting && cash.accountCount > 0 && !cashQueries.some((q) => q.isLoading || q.isError)
  const endBalance = runway.rows.at(-1)

  // Hours and a contract's page link here to change the plan: /projections?edit=1.
  useOpenFromQuery(
    engagementsQuery.isSuccess,
    (edit) => {
      if (edit === "1") setEditing(true)
    },
    "edit",
    () => go({ edit: null }),
  )
  const gate = pageState([
    clientsQuery,
    engagementsQuery,
    opportunitiesQuery,
    allocationsQuery,
    ...(hasAccounting ? [companyExpensesQuery] : []),
    ...rent.queries,
    collaboratorsQuery,
    assignmentsQuery,
    timecardsQuery,
  ])
  if (gate) return gate

  // Within a year the month alone says which: "end of May", "falls off in October".
  const month = (ym: string) => formatYearMonth(ym, "MMMM")
  // The runway's rule, said in the card: today's balance already holds this month, so only later months are added.
  const balanceDetail = () => {
    const from = { start: eur(runway.start), now: month(fromMonth) }
    if (runway.floor == null) return t("projections.balance.noFloor", from)
    if (runway.floorState === "now") return t("projections.balance.underNow", { ...from, floor: eur(runway.floor) })
    if (runway.floorState === "will") return t("projections.balance.underFrom", { ...from, floor: eur(runway.floor), month: month(runway.belowFloor!) })
    return t("projections.balance.above", { ...from, floor: eur(runway.floor) })
  }
  const balanceByMonth = new Map(runway.rows.map((r) => [r.yearMonth, r.balance]))
  // Rent is a line only where a lease runs in the shown months; paid ahead, it is already in today's balance (the runway says so).
  const showRent = total.rent > 0
  const paidAhead = runway.rows.flatMap((row) => {
    const m = shown.find((x) => x.yearMonth === row.yearMonth)!
    const paid = Math.min(rent.received[m.yearMonth] ?? 0, m.rent)
    return paid > 0 ? [{ m, paid, adds: row.net }] : []
  })
  // Phone: 6px padding and 13px type, so Month, Billed, Rent, Net and Balance fit a 375px card with five-digit sums
  // on Linux fonts too (ponytail: six-digit sums in every column would run off; hide Billed on a phone then).
  const th = "px-1.5 py-3 sm:px-4 text-[12.5px] font-medium text-muted-foreground"

  return (
    <div className="space-y-8">
      <PageHeader
        title={t("projections.title")}
        subtitle={t("projections.subtitle")}
        actions={
          <>
            <SegmentedButtons
              aria-label={t("projections.horizon")}
              value={horizon}
              onChange={(h) => go({ months: h === "6" ? null : h })}
              options={HORIZONS.map((h) => ({ value: h, label: t("projections.months", { n: Number(h) }) }))}
            />
            <SegmentedButtons
              aria-label={t("plan.projection.whatToCount")}
              value={scenario}
              onChange={(s) => go({ count: s === "weighted" ? s : null })}
              options={[
                { value: "committed", label: t("plan.projection.committed") },
                { value: "weighted", label: t("plan.projection.weighted") },
              ]}
            />
            <Button onClick={() => setEditing(true)}>
              <Pencil aria-hidden className="size-4" />
              {t("projections.edit")}
            </Button>
          </>
        }
      />

      <section aria-label={t("projections.summary")} className="flex flex-col gap-3 sm:flex-row sm:items-stretch">
        <StatCard
          label={t("projections.net.label", { n: months })}
          value={eur(total.net)}
          tone={total.net < 0 ? "danger" : undefined}
          detail={t(showRent ? "projections.net.detailRent" : "projections.net.detail", { billed: eur(total.billed), rent: eur(total.rent), collaborators: eur(total.collaborators), other: eur(total.other) })}
        />
        {hasAccounting && (
          <StatCard
            label={cashReady && endBalance ? t("projections.balance.label", { month: month(endBalance.yearMonth) }) : t("projections.balance.title")}
            value={cashReady && endBalance ? eur(endBalance.balance) : "–"}
            tone={cashReady && (runway.floorState === "now" || runway.floorState === "will" || (endBalance?.balance ?? 0) < 0) ? "danger" : undefined}
            detail={
              cashQueries.some((q) => q.isError) ? (
                t("projections.balance.error")
              ) : cashQueries.some((q) => q.isLoading) ? (
                t("projections.balance.loading")
              ) : cash.accountCount === 0 ? (
                tr.rich("projections.balance.noAccounts", {
                  link: (chunks) => (
                    <Link href="/cash-book" className="underline underline-offset-2">
                      {chunks}
                    </Link>
                  ),
                })
              ) : (
                balanceDetail()
              )
            }
          />
        )}
        <StatCard
          label={t("projections.falls.label")}
          value={falls ? sentenceCase(month(falls.yearMonth)) : t("projections.falls.none")}
          detail={
            falls
              ? t("projections.falls.detail", { planned: eur(falls.planned), peak: eur(falls.peak), month: month(falls.peakMonth) })
              : t("projections.falls.holds", { month: month(shown.at(-1)?.yearMonth ?? fromMonth) })
          }
        />
      </section>

      <div className="grid gap-4 lg:grid-cols-2">
        <ProjectionChart timeline={shown} />
        {cashReady && (
          <figure className="space-y-3 rounded-xl border bg-card p-5 shadow-xs">
            <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
              <h2 className="text-[17px] font-semibold tracking-tight">{t("projections.balance.title")}</h2>
              <Button variant="outline" size="sm" onClick={() => setFloorOpen(true)}>
                {runway.floor == null ? (
                  t("plan.runway.setFloor")
                ) : (
                  <>
                    {t("plan.runway.floor")} <span className="text-muted-foreground tabular-nums">{eur(runway.floor)}</span>
                  </>
                )}
              </Button>
            </div>
            <p className="text-meta text-muted-foreground">{t("projections.balance.subtitle")}</p>
            <figcaption className="flex flex-wrap gap-x-4 gap-y-1 text-[12.5px] text-subtle-foreground">
              <span>{t("plan.runway.legendLine")}</span>
              {runway.floor != null && <span>{t("plan.runway.legendFloor", { amount: eur(runway.floor) })}</span>}
              {runway.floor != null && <span>{t("plan.runway.legendSquare")}</span>}
              <span>{t("plan.runway.legendCross")}</span>
            </figcaption>
            <RunwayChart
              points={[{ yearMonth: null, balance: runway.start }, ...runway.rows.map((r) => ({ yearMonth: r.yearMonth, balance: r.balance }))]}
              floor={runway.floor}
            />
          </figure>
        )}
      </div>
      {cashReady && <SetFloorDialog open={floorOpen} onOpenChange={setFloorOpen} runway={runway} onSave={(floor) => setCashFloor.mutateAsync(floor)} />}

      <ContractsSection rows={contractRows} today={today} />

      <section className="space-y-4">
        <h2 className="border-b border-hairline pb-2 text-lg font-semibold tracking-tight sm:text-xl">
          <button
            type="button"
            aria-expanded={detail}
            onClick={() => go({ by: detail ? null : "month" })}
            className="flex w-full items-baseline gap-3 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:min-h-11"
          >
            {t("projections.byMonth.title")}
            <span className="text-meta font-normal text-muted-foreground">{detail ? t("projections.byMonth.hide") : t("projections.byMonth.show", { n: months })}</span>
          </button>
        </h2>
        {detail && (
          <>
            <DataTableCard>
              <div className="overflow-x-auto">
                <table className="w-full text-sm tabular-nums max-sm:text-[13px]">
                  <caption className="sr-only">{t(showRent ? "projections.byMonth.captionRent" : "projections.byMonth.caption")}</caption>
                  <thead>
                    <tr className="border-b">
                      <th scope="col" className={cn(th, "text-left")}>{t("plan.projection.month")}</th>
                      <th scope="col" className={cn(th, "text-right")}>{t("projections.byMonth.billed")}</th>
                      {showRent && <th scope="col" className={cn(th, "text-right")}>{t("projections.byMonth.rent")}</th>}
                      <th scope="col" className={cn(th, "text-right max-sm:hidden")}>{t("plan.projection.collaborators")}</th>
                      <th scope="col" className={cn(th, "text-right max-sm:hidden")}>{t("plan.projection.otherCosts")}</th>
                      <th scope="col" className={cn(th, "text-right")}>{t("plan.projection.net")}</th>
                      {cashReady && <th scope="col" className={cn(th, "text-right")}>{t("projections.balance.title")}</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {shown.map((m) => {
                      const net = m.revenue + m.rent - m.costs
                      const fees = feeChangeEvents(collaborators, m.yearMonth)
                      return (
                        <tr key={m.yearMonth} className="border-b border-hairline">
                          <th scope="row" className="px-1.5 py-2.5 text-left font-normal sm:px-4">
                            <span className="flex flex-wrap items-center gap-x-3 gap-y-0.5">
                              <span className="font-medium">{formatYearMonth(m.yearMonth, "MMM yyyy")}</span>
                              {fees.map((f) => (
                                <span key={`${f.kind}-${f.name}`} className="inline-flex items-center gap-1.5 text-xs text-info-soft-foreground">
                                  <span aria-hidden className="size-1.5 rounded-full bg-info" />
                                  {f.kind === "changes" ? t("plan.projection.feeChanges") : t("plan.projection.feeStops")}
                                  <span className="text-muted-foreground max-sm:hidden">{f.name}</span>
                                </span>
                              ))}
                            </span>
                          </th>
                          <td className="whitespace-nowrap px-1.5 py-2.5 text-right sm:px-4">{eur(m.revenue)}</td>
                          {showRent && <td className="whitespace-nowrap px-1.5 py-2.5 text-right sm:px-4">{eur(m.rent)}</td>}
                          <td className="whitespace-nowrap px-1.5 py-2.5 text-right text-subtle-foreground max-sm:hidden sm:px-4">{eur(m.collaborators)}</td>
                          <td className="whitespace-nowrap px-1.5 py-2.5 text-right text-subtle-foreground max-sm:hidden sm:px-4">{eur(m.otherCosts)}</td>
                          <td className={cn("whitespace-nowrap px-1.5 py-2.5 text-right font-medium sm:px-4", net < 0 && "text-danger")}>{eur(net)}</td>
                          {cashReady && (
                            // The current month is already inside today's balance (buildRunway starts after it).
                            <td className="whitespace-nowrap px-1.5 py-2.5 text-right sm:px-4">
                              {balanceByMonth.has(m.yearMonth) ? eur(balanceByMonth.get(m.yearMonth)!) : "–"}
                            </td>
                          )}
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            </DataTableCard>
            {cashReady && paidAhead.length > 0 && (
              <p className="text-meta text-muted-foreground">
                {paidAhead
                  .map(({ m, paid, adds }) =>
                    t("projections.byMonth.paidAhead", { month: month(m.yearMonth), paid: eur(paid), due: eur(m.rent), adds: eur(adds), net: eur(m.revenue + m.rent - m.costs) }),
                  )
                  .join(" ")}
              </p>
            )}
            <p className="text-meta text-muted-foreground">{t("plan.projection.note")}</p>
          </>
        )}
      </section>

      {/* The sheet is Radix-portaled but this component stays mounted, so a cell typed into saves on blur and the page behind updates. */}
      <Sheet open={editing} onOpenChange={setEditing}>
        <SheetContent
          closeLabel={t("nav.close")}
          // Escape in a cell cancels the cell (PlanGrid); Radix would also close the sheet and the draft with it.
          onEscapeKeyDown={(e) => {
            if ((e.target as HTMLElement).closest("input")) e.preventDefault()
          }}
          className="flex w-full flex-col gap-0 overflow-y-auto p-4 sm:max-w-5xl sm:p-6"
        >
          <SheetTitle className="mb-4 text-lg font-semibold">{t("projections.edit")}</SheetTitle>
          <SheetDescription className="sr-only">{t("projections.editHint")}</SheetDescription>
          <PlanGrid
            rows={grid.rows}
            cells={grid.cells}
            allocations={allocations}
            hours={hours}
            timecards={timecards}
            months={monthsFrom(firstMonth, gridMonths)}
            today={today}
            pending={setMonthDays.isPending}
            onSet={(engagementId, yearMonth, days) => void changeDays({ engagementId, yearMonth, days }, t("projections.saved"))}
            onUse={applyHours}
            assignments={assignments.flatMap((a) => {
              const c = collaborators.find((x) => x.id === a.collaboratorId)
              return c?.isActive ? [{ assignment: a, name: c.name }] : []
            })}
            onSetAssignment={(assignmentId, yearMonth, days) => {
              clearUndo()
              setAssignmentDays.mutate({ assignmentId, yearMonth, days })
            }}
            // Time off is a side read: a slow or failed one leaves the grid up, without Your time.
            capacity={capacityQuery.isSuccess ? capacity : undefined}
            onSetTimeOff={(yearMonth, daysOff) => {
              clearUndo()
              setTimeOff.mutate({ yearMonth, daysOff })
            }}
          />
          <div className="mt-4 flex items-center justify-between gap-3 border-t pt-4 text-sm">
            <p className="flex flex-wrap gap-x-5 gap-y-1">
              <span>
                <span className="text-muted-foreground">{t("projections.net.label", { n: months })} </span>
                <strong className="tabular-nums">{eur(total.net)}</strong>
              </span>
              {cashReady && endBalance && (
                <span>
                  <span className="text-muted-foreground">{t("projections.balance.label", { month: month(endBalance.yearMonth) })} </span>
                  <strong className="tabular-nums">{eur(endBalance.balance)}</strong>
                </span>
              )}
            </p>
            <div className="flex items-center gap-2">
              {undo && (
                <Button variant="outline" onClick={undo}>
                  {t("accounting.undo")}
                </Button>
              )}
              <Button onClick={() => setEditing(false)}>{t("projections.done")}</Button>
            </div>
          </div>
        </SheetContent>
      </Sheet>
    </div>
  )
}
