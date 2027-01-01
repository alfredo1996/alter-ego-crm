"use client"

import { EmptyPrompt } from "@alter-ego/ui/page/empty-prompt"
import { PageHeader } from "@alter-ego/ui/page/page-header"
import { pageState } from "@alter-ego/ui/page/page-state"
import { Button } from "@alter-ego/ui/ui/button"
import { useViewParams } from "@alter-ego/ui/use-view-params"
import { differenceInCalendarMonths, format, parseISO } from "date-fns"
import { ChevronLeft, ChevronRight, Plus } from "lucide-react"
import Link from "next/link"
import { useTranslations } from "next-intl"
import { useState, useSyncExternalStore } from "react"

import { CellDialog } from "../components/cell-dialog"
import { EndTenancyDialog } from "../components/end-tenancy-dialog"
import { LeaseDialog, tenantName } from "../components/lease-dialog"
import { PaymentDialog } from "../components/payment-dialog"
import { RenewDialog } from "../components/renew-dialog"
import { GridTable, MonthList } from "../components/rent-grid"
import { TenantDialog } from "../components/tenant-dialog"
import { leaseNotSet } from "../details"
import { useRent } from "../hooks"
import { groupByProperty, leasesInYear, trimProperty } from "../lease"
import { cellOf, depositOf, monthOf, monthsOfYear, owedFamilies, propertyGrid } from "../rent"
import { fullMonth, money, monthName, wordsOf } from "../words"

import type { RentAdapter, RentCashBook } from "../adapter"
import type { Figures } from "../components/rent-grid"
import type { GridRow, RentCost, RentMovement } from "../rent"
import type { Lease, Tenant } from "../types"

interface Props {
  db: RentAdapter & RentCashBook
  userId: string
  /** The cash book's rows, read by the app and handed in as plain data. */
  movements: RentMovement[]
  costs: RentCost[]
  accounts: { id: string; name: string }[]
  /** A house's income, costs and result for a year: the Cost Centres figures. */
  figures: (year: number, property: string) => Figures | null
  /** Where a year's Cost Centres figures live. */
  costCentresHref: (year: number) => string
  /** A payment row of a month: the app opens its cash book's movement. */
  /** `cell` is the month button the payment was reached from, for focus to return to. */
  onOpenPayment: (movementId: string, cell: HTMLElement) => void
  /**
   * End Tenancy with a deposit held: the app opens its cash book's Add Movement for giving it back,
   * filled in from this. Called after the lease's new end is saved.
   */
  onReturnDeposit: (back: DepositReturn) => void
  /** After Record Payment saved rows the app owns, so it can refresh them. */
  onCashBookChanged: () => void
  /** "yyyy-MM-dd"; the clock, overridable for tests. */
  today?: string
}

/** What the app needs to fill in Deposit Returned. `date` is "yyyy-MM-dd"; `accountId` is where the deposit came in, if known. */
export interface DepositReturn {
  leaseId: string
  amount: number
  date: string
  /** Whose deposit it is in the cash book: the name it came in under, else the tenant's. */
  counterparty: string
  property: string
  accountId?: string
}

type TenantDialogState = { tenant: Tenant | null; picked?: (tenantId: string) => void } | null
type Picked = { leaseId: string; month: string }

const PHONE = "(max-width: 639px)"
/** Whether the viewport is a phone (below sm): the grid gives way to one month at a time. */
function useIsPhone() {
  return useSyncExternalStore(
    (notify) => {
      const mq = window.matchMedia?.(PHONE)
      mq?.addEventListener("change", notify)
      return () => mq?.removeEventListener("change", notify)
    },
    () => window.matchMedia?.(PHONE).matches ?? false,
    () => false,
  )
}

const addMonths = (month: string, n: number) => format(new Date(Number(month.slice(0, 4)), Number(month.slice(5)) - 1 + n, 1), "yyyy-MM")

const pill = "inline-flex items-center gap-1 rounded-[10px] border p-[3px]"
const pillValue = "rounded-[7px] bg-foreground px-3.5 py-1.5 text-sm font-medium tabular-nums text-background"

/** The Rent page: who paid each month, by property, and the leases behind it. The app hands it the database, the user and the cash book's rows. */
export function RentPage({ db, userId, movements, costs, accounts, figures, costCentresHref, onOpenPayment, onReturnDeposit, onCashBookChanged, today = format(new Date(), "yyyy-MM-dd") }: Props) {
  const t = useTranslations("rent")
  const { roomsText } = wordsOf(t)
  const rent = useRent(db, userId)
  const phone = useIsPhone()
  // The month shown is in the address (this one left out), so Back returns to it.
  const [params, go] = useViewParams()
  const asked = params.get("month") ?? ""
  const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(asked) ? asked : monthOf(today)
  const setMonth = (next: string) => go({ month: next === monthOf(today) ? null : next })
  const year = Number(month.slice(0, 4))
  const [leaseDialog, setLeaseDialog] = useState<{ lease: Lease | null; tenantId?: string } | null>(null)
  const [tenantDialog, setTenantDialog] = useState<TenantDialogState>(null)
  const [renewing, setRenewing] = useState<Lease | null>(null)
  const [ending, setEnding] = useState<Lease | null>(null)
  const [opened, setOpened] = useState<(Picked & { button: HTMLElement }) | null>(null)
  const [paying, setPaying] = useState<Picked | null>(null)

  const waiting = pageState([rent.tenants, rent.leases])
  if (waiting) return waiting

  const tenants = rent.tenants.data ?? [] // pageState returned unless both have data
  const leases = rent.leases.data ?? []
  const tenantOf = (l: Lease) => tenants.find((x) => x.id === l.tenantId)
  const nameOf = (l: Lease) => {
    const found = tenantOf(l)
    return found ? tenantName(found) : t("common.unknownTenant")
  }
  const groups = groupByProperty(leasesInYear(leases, year)).map((g) => ({
    ...g,
    // Every lease of the house, not only the year's: Owed counts earlier years' debts.
    grid: propertyGrid({ leases: leases.filter((l) => trimProperty(l.property) === g.property), year, movements, costs, today }),
  }))
  // The houses that have leases, in any year: the New Lease list.
  const houses = groupByProperty(leases).map((g) => ({ name: g.property, leases: g.leases.length }))
  const rowName = (r: GridRow) => nameOf(r.lease)
  const notSetOf = (r: GridRow) => leaseNotSet(r.lease, tenantOf(r.lease))
  const leaseOf = (p: Picked | null) => leases.find((l) => l.id === p?.leaseId)
  const pick = (r: GridRow, m: string): Picked => ({ leaseId: r.cells[m]?.leaseId ?? r.lease.id, month: m })

  const thisMonth = monthOf(today)
  const rowOf = (l: Lease) => groups.flatMap((g) => g.grid.rows).find((r) => r.lease.tenantId === l.tenantId && r.room === l.room && trimProperty(r.lease.property) === trimProperty(l.property))
  const depositFor = (l: Lease) => depositOf(l, leases, movements)
  const standing = (l: Lease) => {
    const dep = depositFor(l)
    const left = differenceInCalendarMonths(parseISO(l.endDate), parseISO(today))
    const ends = left > 0 ? t("page.standing.endsIn", { n: left }) : left === 0 ? t("page.standing.endsThisMonth") : t("page.standing.endedAgo", { n: -left })
    return [dep && t("page.standing.deposit", { amount: money(dep.held) }), dep && t("page.standing.owed", { amount: money(rowOf(l)?.owed ?? 0) }), ends].filter(Boolean).join(" · ")
  }
  const cellsOf = (m: string) => groups.flatMap((g) => g.grid.rows.flatMap((r) => (r.cells[m] && r.cells[m].status !== "outside" ? [r.cells[m]] : [])))
  const sum = (cs: { due: number; paid: number }[], k: "due" | "paid") => Math.round(cs.reduce((s, c) => s + c[k], 0) * 100) / 100
  const nowCells = cellsOf(thisMonth)
  const shownCells = cellsOf(month)
  const leaseCount = groups.reduce((s, g) => s + g.leases.length, 0)
  const depositRows = groups.flatMap((g) => g.grid.rows).filter((r) => r.deposit != null)
  const depositTotal = Math.round(depositRows.reduce((t, r) => t + (r.deposit ?? 0), 0) * 100) / 100
  // Every house, every year: a departed tenant's debt counts here though no lease of theirs runs in the year shown.
  const owedTotal = Math.round(groupByProperty(leases).reduce((s, g) => s + owedFamilies({ leases: g.leases, movements, costs, today }).reduce((t, r) => t + r.owed, 0), 0) * 100) / 100

  const openedLease = leaseOf(opened)
  const payingLease = leaseOf(paying)
  const cellFor = (p: Picked, l: Lease) =>
    cellOf(l, p.month, { movements, costs }, today, leases.filter((x) => x.tenantId === l.tenantId && x.room === l.room && trimProperty(x.property) === trimProperty(l.property)))

  const bold = (c: React.ReactNode) => <b className="text-foreground">{c}</b>
  const owedLine = <span key="o">{t.rich("page.summary.owed", { amount: money(owedTotal), b: bold })}</span>
  // With no lease in the year shown, only the debts of earlier years are left to say.
  const lines = groups.length === 0
    ? [owedLine]
    : phone
    ? [
        <span key="p">{t.rich("page.summary.paidOfMonth", { paid: money(sum(shownCells, "paid")), due: money(sum(shownCells, "due")), b: bold })}</span>,
        owedLine,
      ]
    : [
        <span key="l">{t.rich("page.summary.leasesIn", { leases: leaseCount, properties: groups.length, b: bold })}</span>,
        ...(nowCells.length > 0
          ? [
              <span key="d">{t.rich("page.summary.dueMonthly", { amount: money(sum(nowCells, "due")), b: bold })}</span>,
              <span key="n">{t.rich("page.summary.monthPaid", { month: monthName(thisMonth), paid: money(sum(nowCells, "paid")), due: money(sum(nowCells, "due")), b: bold })}</span>,
            ]
          : []),
        owedLine,
        ...(depositRows.length > 0 ? [<span key="h">{t.rich("page.summary.deposits", { amount: money(depositTotal), b: bold })}</span>] : []),
      ]

  return (
    <div className="space-y-5">
      <PageHeader
        title={t("page.title")}
        subtitle={t("page.subtitle")}
        actions={
          <>
            <Button variant="outline" onClick={() => setTenantDialog({ tenant: null })}>
              {t("page.newTenant")}
            </Button>
            <Button onClick={() => setLeaseDialog({ lease: null })}>
              <Plus aria-hidden /> {t("page.newLease")}
            </Button>
          </>
        }
      />

      {phone ? (
        <div role="group" aria-label={t("page.nav.month")} className={pill}>
          <Button variant="ghost" size="icon" aria-label={t("page.nav.previousMonth")} onClick={() => setMonth(addMonths(month, -1))}>
            <ChevronLeft aria-hidden />
          </Button>
          <span aria-live="polite" className={pillValue}>
            {fullMonth(month)}
          </span>
          <Button variant="ghost" size="icon" aria-label={t("page.nav.nextMonth")} onClick={() => setMonth(addMonths(month, 1))}>
            <ChevronRight aria-hidden />
          </Button>
        </div>
      ) : (
        <div role="group" aria-label={t("page.nav.year")} className={pill}>
          <Button variant="ghost" size="icon" aria-label={t("page.nav.previousYear")} onClick={() => setMonth(addMonths(month, -12))}>
            <ChevronLeft aria-hidden />
          </Button>
          <span aria-live="polite" className={pillValue}>
            {year}
          </span>
          <Button variant="ghost" size="icon" aria-label={t("page.nav.nextYear")} onClick={() => setMonth(addMonths(month, 12))}>
            <ChevronRight aria-hidden />
          </Button>
        </div>
      )}

      {(groups.length > 0 || owedTotal > 0) && <p className="flex flex-wrap gap-x-5 gap-y-1 text-sm text-muted-foreground">{lines}</p>}

      {leases.length === 0 ? (
        <EmptyPrompt
          title={t("page.empty.title")}
          description={t("page.empty.description", { tenant: t("page.newTenant"), lease: t("page.newLease") })}
        />
      ) : groups.length === 0 ? (
        <EmptyPrompt variant="inline" title={t("page.empty.year", { year })} />
      ) : (
        groups.map((g, i) => {
          const f = figures(year, g.property)
          const hidden = g.grid.hiddenBefore
          const shared = { grid: g.grid, year, today, nameOf: rowName, notSetOf, onCell: (r: GridRow, m: string, button: HTMLElement) => setOpened({ ...pick(r, m), button }), onLease: (r: GridRow) => setLeaseDialog({ lease: r.lease }) }
          return (
            <section key={g.property} aria-labelledby={`house-${i}`} className="overflow-hidden rounded-xl border">
              <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-b px-5 py-4">
                <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
                  <h2 id={`house-${i}`} className="text-lg font-semibold">
                    {g.property}
                  </h2>
                  <span className="text-sm text-muted-foreground">
                    {t("page.house.leaseCount", { leases: g.leases.length, rooms: roomsText(g.leases) })}
                  </span>
                </div>
                <p className="text-sm text-muted-foreground">
                  {f &&
                    (phone ? (
                      <>{t.rich("page.house.resultPhone", { year, result: money(f.result), b: bold })} </>
                    ) : (
                      <>{t.rich("page.house.figures", { year, income: money(f.income), costs: money(f.costs), result: money(f.result), b: bold })} </>
                    ))}
                  <Link href={costCentresHref(year)} className="underline underline-offset-2 pointer-coarse:inline-flex pointer-coarse:min-h-11 pointer-coarse:items-center">
                    {t("page.house.costCentres")}
                  </Link>
                </p>
              </div>
              {phone ? <MonthList {...shared} month={month} /> : <GridTable {...shared} />}
              {!phone && hidden > 0 && g.grid.months.length > 0 && (
                <p className="border-t px-5 py-2 text-meta text-muted-foreground">
                  {hidden === 1 ? t("page.house.hiddenOne", { month: monthName(monthsOfYear(year)[0]) }) : t("page.house.hiddenMany", { from: monthName(monthsOfYear(year)[0]), to: monthName(monthsOfYear(year)[hidden - 1]) })}
                </p>
              )}
            </section>
          )
        })
      )}
      {groups.length > 0 && <p className="text-meta text-muted-foreground">{t("page.hint")}</p>}

      <LeaseDialog
        open={!!leaseDialog}
        onOpenChange={(open) => !open && setLeaseDialog(null)}
        lease={leaseDialog?.lease ?? null}
        tenantId={leaseDialog?.tenantId}
        tenants={tenants}
        leases={leases}
        properties={houses}
        onSubmit={async (input, changed, agreed) => {
          if (!leaseDialog?.lease) return rent.createLease.mutateAsync(input)
          if (Object.keys(changed).length + Object.keys(agreed).length > 0) await rent.updateLease.mutateAsync({ id: leaseDialog.lease.id, input: changed, agreed })
        }}
        onNewTenant={(picked) => setTenantDialog({ tenant: null, picked })}
        onEditTenant={(tenant) => setTenantDialog({ tenant })}
        onRenew={() => {
          setRenewing(leaseDialog?.lease ?? null)
          setLeaseDialog(null)
        }}
        standing={leaseDialog?.lease ? standing(leaseDialog.lease) : null}
        onEndTenancy={() => {
          setEnding(leaseDialog?.lease ?? null)
          setLeaseDialog(null)
        }}
      />
      <TenantDialog
        open={!!tenantDialog}
        onOpenChange={(open) => !open && setTenantDialog(null)}
        tenant={tenantDialog?.tenant ?? null}
        onSubmit={async (input, changed) => {
          if (tenantDialog?.tenant) {
            if (Object.keys(changed).length > 0) await rent.updateTenant.mutateAsync({ id: tenantDialog.tenant.id, input: changed })
            return
          }
          const created = await rent.createTenant.mutateAsync(input)
          // Opened from New Lease it picks the tenant there; from the header the lease is the next step,
          // and the only place a tenant without one shows.
          if (tenantDialog?.picked) tenantDialog.picked(created.id)
          else setLeaseDialog({ lease: null, tenantId: created.id })
        }}
      />
      {renewing && (
        <RenewDialog
          open
          onOpenChange={(open) => !open && setRenewing(null)}
          lease={renewing}
          tenant={nameOf(renewing)}
          onSubmit={(input) => rent.createLease.mutateAsync(input)}
        />
      )}
      {ending && (
        <EndTenancyDialog
          open
          onOpenChange={(open) => !open && setEnding(null)}
          lease={ending}
          tenant={nameOf(ending)}
          deposit={(() => {
            const dep = depositFor(ending)
            return dep && { held: dep.held, owed: rowOf(ending)?.owed ?? 0 }
          })()}
          onSubmit={async (lastDay) => {
            await rent.updateLease.mutateAsync({ id: ending.id, input: { endDate: lastDay } })
            const dep = depositFor(ending)
            // The new end is saved; cancelling the movement keeps it (the deposit stays held, to give back from the Cash Book).
            // A day still to come is not a day a movement can be dated: today, then.
            const date = lastDay < today ? lastDay : today
            if (dep && dep.held > 0) onReturnDeposit({ leaseId: ending.id, amount: dep.held, date, counterparty: dep.counterparty ?? nameOf(ending), property: ending.property, accountId: dep.accountId })
          }}
        />
      )}
      {opened && openedLease && (
        <CellDialog
          open
          onOpenChange={(open) => !open && setOpened(null)}
          lease={openedLease}
          tenant={nameOf(openedLease)}
          month={opened.month}
          cell={cellFor(opened, openedLease)}
          onSaveAgreed={(agreed) => rent.updateLease.mutateAsync({ id: cellFor(opened, openedLease).agreedOn ?? openedLease.id, input: {}, agreed })}
          onOpenPayment={(id) => {
            setOpened(null)
            onOpenPayment(id, opened.button)
          }}
          onRecordPayment={() => {
            setPaying(opened)
            setOpened(null)
          }}
        />
      )}
      {paying && payingLease && (
        <PaymentDialog
          open
          onOpenChange={(open) => !open && setPaying(null)}
          lease={payingLease}
          tenant={nameOf(payingLease)}
          month={paying.month}
          cellFor={(m) => cellFor({ leaseId: payingLease.id, month: m }, payingLease)}
          months={monthsOfYear(year)}
          accounts={accounts}
          today={today}
          userId={userId}
          db={db}
          onSaved={onCashBookChanged}
        />
      )}
    </div>
  )
}
