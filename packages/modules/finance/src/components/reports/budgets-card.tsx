
import { ContentCard } from "@alter-ego/ui/page/content-card"
import { ProgressBar } from "@alter-ego/ui/page/progress"
import { SectionHeader } from "@alter-ego/ui/page/section-header"
import { StatusPill } from "@alter-ego/ui/page/status-pill"
import { ChevronRight } from "lucide-react"
import Link from "next/link"
import { useTranslations } from "next-intl"

import { byUrgency } from "../../lib/budgets"
import { budgetTransactionsHref } from "../../lib/transactions-href"
import { budgetState, overLabel } from "../budgets/budget-card"

import type { BudgetWithSpending, Currency } from "../../types"

interface BudgetsCardProps {
  budgets: BudgetWithSpending[]
  /** The total adds only the budgets in this currency: mixed ones are not one sum. */
  currency: Currency
  format: (amount: number, currency?: Currency) => string
}

/** "Budgets This Period": every budget as a bar, the fullest first. The Budgets page has the detail. */
export function BudgetsCard({ budgets, currency, format }: BudgetsCardProps) {
  const t = useTranslations("finance")
  const sorted = [...budgets].sort(byUrgency)
  const count = (state: ReturnType<typeof budgetState>) => budgets.filter((b) => budgetState(b) === state).length
  const near = count("near")
  const over = count("over")
  const same = budgets.filter((b) => b.currency === currency)
  const spent = same.reduce((sum, b) => sum + b.spent, 0)
  const limit = same.reduce((sum, b) => sum + b.effectiveAmount, 0)

  return (
    <ContentCard as="section" id="budgets" labelledBy="budgets-title" className="flex min-w-0 scroll-mt-20 flex-col gap-5">
      <SectionHeader
        variant="card"
        id="budgets-title"
        title={t("reports.budgets.title")}
        actions={
          <Link href="/budgets" className="inline-flex min-h-11 items-center gap-1 rounded-lg px-2 text-sm text-subtle-foreground hover:text-foreground">
            {t("reports.budgets.open")}
            <ChevronRight aria-hidden className="size-3.5" />
          </Link>
        }
      />
      <ul className="flex flex-col gap-4">
        {sorted.map((b) => {
          const state = budgetState(b)
          const used = Math.round(b.percentage)
          return (
            <li key={b.id} className="flex flex-col gap-2">
              <div className="flex items-baseline justify-between gap-3 text-sm">
                <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                  <Link href={budgetTransactionsHref(b)} className="rounded-sm font-medium underline-offset-4 hover:underline pointer-coarse:-my-3 pointer-coarse:py-3">
                    {b.name}
                  </Link>
                  {state === "over" ? (
                    <StatusPill tone="danger">{overLabel(b, format, t)}</StatusPill>
                  ) : state === "near" ? (
                    <StatusPill tone="warning">{t("budgets.card.near")}</StatusPill>
                  ) : null}
                </span>
                <span className="shrink-0 text-subtle-foreground tabular-nums">
                  {format(b.spent, b.currency)} {t("budgets.card.of", { total: format(b.effectiveAmount, b.currency) })}
                </span>
              </div>
              <ProgressBar
                value={b.percentage / 100}
                tone={state === "over" ? "danger" : state === "near" ? "warning" : "default"}
                label={b.spent === 0 ? t("budgets.card.labelNothing", { name: b.name }) : t("budgets.card.labelPct", { name: b.name, used })}
              />
            </li>
          )
        })}
      </ul>
      <div className="flex flex-wrap justify-between gap-x-4 gap-y-1 border-t border-hairline pt-3.5 text-[13px] text-subtle-foreground tabular-nums">
        <span>
          {t("reports.budgets.count", { count: budgets.length })}
          {near > 0 && t("reports.budgets.near", { count: near })}
          {over > 0 && t("reports.budgets.over", { count: over })}
        </span>
        {same.length > 0 && (
          <span>
            {t("reports.budgets.total", { spent: format(spent, currency), limit: format(limit, currency) })}
          </span>
        )}
      </div>
    </ContentCard>
  )
}
