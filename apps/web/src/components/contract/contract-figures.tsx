"use client"

import { eur, eurCents } from "@alter-ego/kernel/currency"
import { formatYearMonth } from "@alter-ego/kernel/dates"
import { StatCard } from "@alter-ego/ui/page/stat-card"
import { useTranslations } from "next-intl"

import { marginPct } from "@/lib/assignment-plan"
import { countIn, inContractUnit, isOverBudget, rateIn } from "@/lib/engagements"
import { coveringLabel } from "@/lib/invoices"

import type { ContractFigures } from "@/lib/contract-page"
import type { Engagement } from "@/types"

/** The four numbers beside the summary: which four depends on the cap and on whether it has started. */
export function ContractNumbersStrip({ engagement, figures, invoicing }: {
  engagement: Engagement
  figures: ContractFigures
  invoicing: boolean
}) {
  const t = useTranslations()
  const { state, total, unit, currentMonth, usage, runsOut, due, bills, provisional } = figures
  const month = (ym: string) => formatYearMonth(ym, "MMMM")
  const unpaid = bills.filter((b) => !b.invoice.paidDate && b.part > 0).length
  const noCap = t("contractPage.figures.noCap")

  return (
    // A 2×2 grid at every width; the values step down a size on a phone, and beside the summary.
    <section aria-label={t("contractPage.figures.label")} className="grid grid-cols-2 gap-3 max-sm:**:data-[slot=stat-value]:text-[20px] sm:gap-3.5 xl:**:data-[slot=stat-value]:text-[22px]">
      {total === null && state !== "future" ? (
        <StatCard
          label={t("contractPage.figures.worked", { month: month(currentMonth) })}
          value={countIn(figures.current.logged, unit)}
          detail={t("contractPage.figures.ofPlanned", { planned: countIn(figures.current.planned, unit) })}
        />
      ) : (
        <StatCard
          label={t("contractPage.figures.left", { unit })}
          value={total === null ? noCap : countIn(figures.left!, unit)}
          detail={
            total === null ? undefined
            : usage && isOverBudget(usage) ? t("contractCard.bar.over", { amount: countIn(usage.used - usage.total, unit) })
            : runsOut ? t("contractPage.figures.runsOut", { total: inContractUnit(total, unit), month: formatYearMonth(runsOut, "MMM yyyy") })
            : t("contractPage.figures.of", { total: inContractUnit(total, unit) })
          }
        />
      )}
      {invoicing && (
        <>
          <StatCard
            label={t("contractPage.figures.toInvoice")}
            value={eurCents(figures.toInvoice)}
            detail={
              state === "future" ? t("contractPage.state.future", { month: month(engagement.startMonth!) })
              : due.length ? t("contractPage.figures.net", { months: due.map((d) => month(d.yearMonth)).join(", ") })
              : provisional.amount > 0 ? t("invoices.provisional", { amount: eurCents(provisional.amount), covering: coveringLabel(provisional.covering) })
              : t("contractPage.figures.nothingDue")
            }
          />
          <StatCard
            label={t("contractPage.figures.invoiced")}
            value={eurCents(figures.invoiced)}
            detail={bills.length ? t("contractPage.figures.invoices", { n: bills.length, unpaid }) : t("contractPage.figures.noInvoices")}
          />
        </>
      )}
      {state === "future" ? (
        <StatCard
          label={t("contractPage.figures.value")}
          value={figures.contractValue === null ? noCap : eur(figures.contractValue)}
          detail={total !== null && !engagement.amendments?.length ? `${countIn(total, unit)} × ${rateIn(engagement.dailyRate, unit)}` : undefined}
        />
      ) : (
        <StatCard
          label={t("contractPage.figures.margin")}
          value={figures.revenue > 0 ? `${marginPct(figures.margin, figures.revenue)}%` : "—"}
          detail={t("contractPage.figures.marginOf", { margin: eurCents(figures.margin), revenue: eurCents(figures.revenue) })}
        />
      )}
    </section>
  )
}
