"use client"

import { eur } from "@alter-ego/kernel/currency"
import { formatYearMonth, isoDate } from "@alter-ego/kernel/dates"
import { DataTableCard } from "@alter-ego/ui/page/data-table-card"
import { MonthStepper } from "@alter-ego/ui/page/month-stepper"
import { SectionHeader } from "@alter-ego/ui/page/section-header"
import { StatCard } from "@alter-ego/ui/page/stat-card"
import { StatusPill } from "@alter-ego/ui/page/status-pill"
import { cn } from "@alter-ego/ui/utils"
import { ChevronRight } from "lucide-react"
import { useTranslations } from "next-intl"
import { Fragment, useState } from "react"

import { periodMonths } from "@/lib/invoices"
import { margin, quarterRows } from "@/lib/quarters"
import { say } from "@/lib/translate"

import type { ProjectionMonth } from "@/lib/projection"
import type { QuarterMonth, QuarterRow, Totals } from "@/lib/quarters"
import type { Assignment, Collaborator, CompanyExpense, Invoice } from "@/types"

type Billing = Pick<Parameters<typeof quarterRows>[0], "engagements" | "timecards">

const STATUS = {
  closed: { label: "plan.quarters.closed", tone: "neutral" },
  "in-progress": { label: "plan.quarters.inProgress", tone: "warning" },
  planned: { label: "plan.quarters.planned", tone: "neutral" },
} as const

/** Where a month's figure comes from. */
const SOURCE = { invoiced: "plan.quarters.sourceInvoiced", plan: "plan.quarters.sourcePlan" } as const

/** "Jan–Mar", "gen–mar": the quarter's first and last month, in the language. */
const quarterSpan = (year: number, q: number) =>
  `${formatYearMonth(`${year}-${String(q * 3 - 2).padStart(2, "0")}`, "MMM")}–${formatYearMonth(`${year}-${String(q * 3).padStart(2, "0")}`, "MMM")}`

const pct = (t: Totals) => {
  const m = margin(t)
  return m === null ? "–" : `${m}%`
}

/**
 * Under a Collaborators figure: the plan to set beside what was invoiced. Warning tone when invoices
 * are missing, neutral when over; `who` (a month row) names the missing ones.
 */
function PlanNote({ plan, invoiced, missing, who, atPlan }: { plan: number | null; invoiced: number; missing: number; who?: string; atPlan?: boolean }) {
  const t = say(useTranslations())
  const note = "block text-meta font-normal"
  // A quarter in progress mixes months invoiced with months at plan: say the figure is partly plan.
  if (!plan) return atPlan ? <span className={cn(note, "text-muted-foreground")}>{t("plan.quarters.planWord")}</span> : null
  if (missing > 0) return <span className={cn(note, "text-warning-soft-foreground")}>{t("plan.quarters.planAmount", { amount: eur(plan), who: who || "none" })}</span>
  if (invoiced > plan) return <span className={cn(note, "text-muted-foreground")}>{t("plan.quarters.overPlan", { amount: eur(invoiced - plan) })}</span>
  return <span className={cn(note, "text-muted-foreground")}>{t("plan.quarters.planOk", { amount: eur(plan) })}</span>
}

const missingWho = (m: QuarterMonth, t: ReturnType<typeof say>) => m.missing.map((x) => t("plan.quarters.missing", { name: x.name, amount: eur(x.amount) })).join(", ")

const netClass = (t: Totals) => cn("font-medium", t.net < 0 && "text-danger")

interface QuartersSectionProps extends Billing {
  today: Date
  invoices: Invoice[]
  expenses: CompanyExpense[]
  /** For the ended months' invoiced against plan. */
  collaborators?: Collaborator[]
  assignments?: Assignment[]
  /** The timeline the Projection shows, from this month on. */
  plan: ProjectionMonth[]
  /** The Projection counts the weighted pipeline: say so. */
  weighted?: boolean
}

/** Revenue, costs and net per quarter: ended months as invoiced and spent, the rest at plan. */
export function QuartersSection({ today, invoices, engagements, timecards, expenses, plan, weighted, collaborators, assignments }: QuartersSectionProps) {
  const t = say(useTranslations())
  const thisYear = today.getFullYear()
  // An invoice's first month, not its last: a Dec-Jan one puts a share on the earlier year.
  const earliest = Math.min(thisYear, ...invoices.map((i) => Number(periodMonths(i)[0].slice(0, 4))), ...expenses.flatMap((e) => [e.date.getFullYear(), ...(e.forMonth ? [Number(e.forMonth.slice(0, 4))] : [])]))
  const [year, setYear] = useState(thisYear)
  // The table and the phone cards open independently; the phone opens this quarter's card.
  const [open, setOpen] = useState<Set<number>>(new Set())
  const [cardsOpen, setCardsOpen] = useState<Set<number>>(new Set([Math.floor(today.getMonth() / 3) + 1]))
  const toggler = (set: (f: (prev: Set<number>) => Set<number>) => void) => (q: number) =>
    set((prev) => {
      const next = new Set(prev)
      if (!next.delete(q)) next.add(q)
      return next
    })
  const toggle = toggler(setOpen)

  const { rows, year: total, soFar } = quarterRows({ year, today: isoDate(today), invoices, engagements, timecards, expenses, plan, collaborators, assignments })
  const empty = total.revenue === 0 && total.costs === 0
  const focus = rows.find((r) => r.status === "in-progress") ?? rows.find((r) => r.status === "planned") ?? rows[3]
  const yearClosed = rows.every((r) => r.status === "closed")
  // On a phone the quarter in progress leads, then the newest first.
  const cards = [...rows].reverse().sort((a, b) => Number(b === focus) - Number(a === focus))
  const th = "px-2 py-3 sm:px-4 text-[12.5px] font-medium text-muted-foreground"
  const monthLabel = (m: QuarterMonth) => (
    <>
      {formatYearMonth(m.yearMonth, "MMMM")}
      <span className="text-muted-foreground"> · {t(SOURCE[m.source])}</span>
    </>
  )

  return (
    <section className="space-y-4 [&_h2]:scroll-mt-20">
      <SectionHeader
        id="quarters"
        title={t("plan.quarters.title")}
        description={t("plan.quarters.description", { year: String(year), weighted: weighted ? "yes" : "no" })}
        actions={
          <MonthStepper
            groupLabel={t("plan.quarters.year")}
            label={year}
            prevLabel={t("plan.quarters.prevYear")}
            nextLabel={t("plan.quarters.nextYear")}
            prev={year > earliest ? () => setYear(year - 1) : undefined}
            next={year < thisYear + 1 ? () => setYear(year + 1) : undefined}
          />
        }
      />

      <div role="region" aria-label={t("plan.quarters.region", { year: String(year) })} className="flex flex-col gap-3 sm:flex-row sm:items-stretch">
        <StatCard
          label={t("plan.quarters.statLabel", { q: focus.quarter, status: t(STATUS[focus.status].label).toLowerCase() })}
          value={eur(focus.net)}
          tone={focus.net < 0 ? "danger" : undefined}
          detail={focus.status === "closed" ? t("plan.quarters.detailClosed") : focus.status === "planned" ? t("plan.quarters.detailPlanned") : t("plan.quarters.detailProgress")}
        />
        <StatCard label={t("plan.quarters.soFar")} value={eur(soFar.net)} tone={soFar.net < 0 ? "danger" : undefined} detail={t("plan.quarters.soFarDetail")} />
        <StatCard
          label={yearClosed ? t("plan.quarters.year") : t("plan.quarters.yearAtPlan")}
          value={eur(total.net)}
          tone={total.net < 0 ? "danger" : undefined}
          detail={t("plan.quarters.yearDetail", { margin: margin(total) === null ? "none" : "some", pct: pct(total), revenue: eur(total.revenue) })}
        />
      </div>

      {empty ? (
        <p className="text-sm text-muted-foreground">{t("plan.quarters.empty", { year: String(year) })}</p>
      ) : (
        <>
          <DataTableCard className="max-lg:hidden">
            <div className="overflow-x-auto">
            <table className="w-full text-sm tabular-nums">
              <caption className="sr-only">{t("plan.quarters.caption", { year: String(year) })}</caption>
              <thead>
                <tr className="border-b">
                  <th scope="col" className={cn(th, "text-left")}>{t("plan.quarters.quarter")}</th>
                  <th scope="col" className={cn(th, "text-right")}>{t("plan.quarters.revenue")}</th>
                  <th scope="col" className={cn(th, "text-right")}>{t("plan.quarters.collaborators")}</th>
                  <th scope="col" className={cn(th, "text-right")}>{t("plan.quarters.otherCosts")}</th>
                  <th scope="col" className={cn(th, "text-right")}>{t("plan.quarters.net")}</th>
                  <th scope="col" className={cn(th, "text-right")}>{t("plan.quarters.margin")}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <Fragment key={r.quarter}>
                    <tr className="border-b border-hairline">
                      <th scope="row" className="px-2 py-2.5 text-left font-normal sm:px-4">
                        <button
                          type="button"
                          aria-expanded={open.has(r.quarter)}
                          onClick={() => toggle(r.quarter)}
                          className="flex min-h-9 items-center pointer-coarse:min-h-11 gap-2 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          <ChevronRight aria-hidden className={cn("size-4 text-muted-foreground transition-transform", open.has(r.quarter) && "rotate-90")} />
                          <span className="font-medium">{t("plan.quarters.q", { q: r.quarter })}</span>
                          <span className="text-muted-foreground">{quarterSpan(year, r.quarter)}</span>
                          <StatusPill tone={STATUS[r.status].tone}>{t(STATUS[r.status].label)}</StatusPill>
                          {r.notInvoiced > 0 && <StatusPill tone="warning">{t("plan.quarters.notInvoiced", { amount: eur(r.notInvoiced) })}</StatusPill>}
                        </button>
                      </th>
                      <td className="whitespace-nowrap px-2 py-2.5 text-right sm:px-4">{eur(r.revenue)}</td>
                      <td className="whitespace-nowrap px-2 py-2.5 text-right text-subtle-foreground sm:px-4">
                        {eur(r.collaborators)}
                        <PlanNote plan={r.plan} invoiced={r.collaborators} missing={r.notInvoiced} atPlan={r.status === "in-progress"} />
                      </td>
                      <td className="whitespace-nowrap px-2 py-2.5 text-right text-subtle-foreground sm:px-4">{eur(r.otherCosts)}</td>
                      <td className={cn("whitespace-nowrap px-2 py-2.5 text-right sm:px-4", netClass(r))}>{eur(r.net)}</td>
                      <td className="whitespace-nowrap px-2 py-2.5 text-right sm:px-4">{pct(r)}</td>
                    </tr>
                    {open.has(r.quarter) &&
                      r.months.map((m) => {
                        const mt = { revenue: m.revenue, costs: m.costs, net: m.revenue - m.costs }
                        return (
                          <tr key={m.yearMonth} className="border-b border-hairline bg-surface-subtle text-subtle-foreground">
                            <th scope="row" className="py-2 pl-10 pr-2 text-left font-normal sm:pr-4">{monthLabel(m)}</th>
                            <td className="whitespace-nowrap px-2 py-2 text-right sm:px-4">{eur(m.revenue)}</td>
                            <td className="whitespace-nowrap px-2 py-2 text-right sm:px-4">
                              {eur(m.collaborators)}
                              <PlanNote plan={m.plan} invoiced={m.collaborators} missing={m.missing.length} who={missingWho(m, t)} />
                            </td>
                            <td className="whitespace-nowrap px-2 py-2 text-right sm:px-4">{eur(m.otherCosts)}</td>
                            <td className={cn("whitespace-nowrap px-2 py-2 text-right sm:px-4", mt.net < 0 && "text-danger")}>{eur(mt.net)}</td>
                            <td className="whitespace-nowrap px-2 py-2 text-right sm:px-4">{pct(mt)}</td>
                          </tr>
                        )
                      })}
                  </Fragment>
                ))}
              </tbody>
              <tfoot>
                <tr className="bg-surface-subtle font-medium">
                  <th scope="row" className="px-2 py-3 text-left font-medium sm:px-4">{year}</th>
                  <td className="whitespace-nowrap px-2 py-3 text-right sm:px-4">{eur(total.revenue)}</td>
                  <td className="whitespace-nowrap px-2 py-3 text-right sm:px-4">{eur(total.collaborators)}</td>
                  <td className="whitespace-nowrap px-2 py-3 text-right sm:px-4">{eur(total.otherCosts)}</td>
                  <td className={cn("whitespace-nowrap px-2 py-3 text-right sm:px-4", total.net < 0 && "text-danger")}>{eur(total.net)}</td>
                  <td className="whitespace-nowrap px-2 py-3 text-right sm:px-4">{pct(total)}</td>
                </tr>
              </tfoot>
            </table>
            </div>
          </DataTableCard>

          <ul aria-label={t("plan.quarters.title")} className="space-y-3 lg:hidden">
            {cards.map((r) => (
              <QuarterCard key={r.quarter} row={r} year={year} open={cardsOpen.has(r.quarter)} onToggle={() => toggler(setCardsOpen)(r.quarter)} monthLabel={monthLabel} />
            ))}
          </ul>
        </>
      )}

      <p className="text-meta text-muted-foreground">
        {t("plan.quarters.note")}
      </p>
    </section>
  )
}

function QuarterCard({ row: r, year, open, onToggle, monthLabel }: { row: QuarterRow; year: number; open: boolean; onToggle: () => void; monthLabel: (m: QuarterMonth) => React.ReactNode }) {
  const t = say(useTranslations())
  const line = (label: string, value: string, className?: string) => (
    <div className={cn("flex justify-between gap-3 py-1", className)}>
      <span className="text-muted-foreground">{label}</span>
      <span className="tabular-nums">{value}</span>
    </div>
  )
  return (
    <li className="rounded-xl border bg-card px-[18px] py-3 text-sm shadow-xs">
      <button type="button" aria-expanded={open} onClick={onToggle} className="flex min-h-11 w-full items-center justify-between gap-3 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
        <span className="flex items-center gap-2">
          <ChevronRight aria-hidden className={cn("size-4 text-muted-foreground transition-transform", open && "rotate-90")} />
          <span className="font-medium">{t("plan.quarters.q", { q: r.quarter })} · {quarterSpan(year, r.quarter)}</span>
        </span>
        <span className="flex flex-wrap items-center justify-end gap-1">
          <StatusPill tone={STATUS[r.status].tone}>{t(STATUS[r.status].label)}</StatusPill>
          {r.notInvoiced > 0 && <StatusPill tone="warning">{t("plan.quarters.notInvoiced", { amount: eur(r.notInvoiced) })}</StatusPill>}
        </span>
      </button>
      <p className={cn("py-1 text-base tabular-nums", netClass(r))}>{t("plan.quarters.cardNet", { amount: eur(r.net) })}</p>
      {line(t("plan.quarters.revenue"), eur(r.revenue))}
      {line(t("plan.quarters.collaborators"), eur(r.collaborators))}
      <PlanNote plan={r.plan} invoiced={r.collaborators} missing={r.notInvoiced} atPlan={r.status === "in-progress"} />
      {line(t("plan.quarters.otherCosts"), eur(r.otherCosts))}
      {line(t("plan.quarters.margin"), pct(r))}
      {open && (
        <ul className="mt-2 space-y-2 border-t border-hairline pt-2 text-subtle-foreground">
          {r.months.map((m) => (
            <li key={m.yearMonth}>
              <p>{monthLabel(m)}</p>
              <p className={cn("tabular-nums", m.revenue - m.costs < 0 && "text-danger")}>{t("plan.quarters.cardNet", { amount: eur(m.revenue - m.costs) })}</p>
              {line(t("plan.quarters.revenue"), eur(m.revenue))}
              {line(t("plan.quarters.collaborators"), eur(m.collaborators))}
              <PlanNote plan={m.plan} invoiced={m.collaborators} missing={m.missing.length} who={missingWho(m, t)} />
              {line(t("plan.quarters.otherCosts"), eur(m.otherCosts))}
            </li>
          ))}
        </ul>
      )}
    </li>
  )
}
