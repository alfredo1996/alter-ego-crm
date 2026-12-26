import { formatDate, formatMonthYear, getCurrentMonthRange } from "@alter-ego/kernel/dates"
import { SignedAmount } from "@alter-ego/ui/page/signed-amount"
import { StatCard, StatStrip } from "@alter-ego/ui/page/stat-card"
import { subMonths } from "date-fns"
import Link from "next/link"
import { useTranslations } from "next-intl"
import { useId } from "react"

import { capitalize, percentOneDecimal } from "../../lib/language"
import { transactionsHref } from "../../lib/transactions-href"

import type { Currency, MonthlySummary } from "../../types"

interface MonthlySummaryCardProps {
  netWorth: number
  totalAssets: number
  totalLiabilities: number
  /** The last day of last month, and the net worth the newest snapshot on or before it holds. No snapshot: no change line. */
  lastMonthEnd?: Date
  /** undefined: still loading, the line's place is held so nothing below moves. null: no snapshot, no line. */
  lastMonthNetWorth?: number | null
  monthlyIncome: number
  monthlyExpenses: number
  /** A fraction of income: 0.59 is 59%. */
  monthlySavingsRate: number
  /** Last months' totals, to say how last month closed. */
  monthlySummary?: MonthlySummary[]
  format: (amount: number, currency?: Currency) => string
}

/** The four figures at the top: where you stand, what came in and went out this month, and how much of it you kept. */
export function MonthlySummaryCard({
  netWorth,
  totalAssets,
  totalLiabilities,
  lastMonthEnd,
  lastMonthNetWorth,
  monthlyIncome,
  monthlyExpenses,
  monthlySavingsRate,
  monthlySummary = [],
  format,
}: MonthlySummaryCardProps) {
  const t = useTranslations("finance")
  const now = new Date()
  const outLabel = useId()
  const outValue = useId()
  const last = subMonths(now, 1)
  const before = monthlySummary.find((m) => m.month === formatDate(last, "yyyy-MM"))
  const lastName = formatDate(last, "MMMM")
  // To the cent: balances drift by float error under increment(), which must not read "Up €0.00".
  const change = lastMonthNetWorth == null ? 0 : Math.round((netWorth - lastMonthNetWorth) * 100) / 100

  return (
    <StatStrip aria-label={t("dashboard.summary.glance", { month: capitalize(formatMonthYear(now)) })} phone="grid">
      <StatCard
        label={t("dashboard.summary.netWorth")}
        value={format(netWorth)}
        detail={t("dashboard.summary.assetsLiabilities", { assets: format(totalAssets), liabilities: format(totalLiabilities) })}
      >
        {lastMonthNetWorth !== null && lastMonthEnd && (
          <p data-slot="stat-detail" className="text-meta text-muted-foreground tabular-nums">
            {lastMonthNetWorth === undefined ? (
              <span aria-hidden>&nbsp;</span>
            ) : (
              <>
                {change === 0
                  ? t("dashboard.summary.noChange", { date: formatDate(lastMonthEnd, "d MMMM") })
                  : change > 0
                    ? t("dashboard.summary.up", { amount: format(change), date: formatDate(lastMonthEnd, "d MMMM") })
                    : t("dashboard.summary.down", { amount: format(-change), date: formatDate(lastMonthEnd, "d MMMM") })}
              </>
            )}
          </p>
        )}
      </StatCard>
      <StatCard
        label={t("dashboard.summary.in")}
        value={<SignedAmount amount={monthlyIncome} kind="in" format={(n) => format(n)} className="font-semibold" />}
        detail={before && t("dashboard.summary.inAllOf", { amount: format(before.income), month: lastName })}
      />
      <StatCard
        label={<span id={outLabel}>{t("dashboard.summary.out")}</span>}
        value={
          // Named by its label too: a bare amount says nothing as a link.
          <Link
            id={outValue}
            aria-labelledby={`${outLabel} ${outValue}`}
            href={transactionsHref({ type: "expense", range: getCurrentMonthRange(now) })}
            className="rounded-sm underline-offset-4 hover:underline pointer-coarse:inline-block pointer-coarse:-my-2 pointer-coarse:py-2"
          >
            <SignedAmount amount={monthlyExpenses} kind="out" format={(n) => format(n)} className="font-semibold" />
          </Link>
        }
        detail={before && t("dashboard.summary.inAllOf", { amount: format(before.expenses), month: lastName })}
      />
      <StatCard
        label={t("dashboard.summary.savingsRate")}
        // The backends give a fraction (0.59), not a percentage: printed as is it read 0.6%.
        value={percentOneDecimal(monthlySavingsRate * 100)}
        detail={before && before.income > 0 ? t("dashboard.summary.closedAt", { month: capitalize(lastName), rate: percentOneDecimal(((before.income - before.expenses) / before.income) * 100) }) : undefined}
      />
    </StatStrip>
  )
}
