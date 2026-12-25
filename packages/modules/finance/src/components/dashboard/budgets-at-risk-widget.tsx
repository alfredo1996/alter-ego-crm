"use client"

import { daysLeftInMonth, formatDate } from "@alter-ego/kernel/dates"
import { ProgressBar } from "@alter-ego/ui/page/progress"
import { StatusPill } from "@alter-ego/ui/page/status-pill"
import Link from "next/link"
import { useTranslations } from "next-intl"


import { DashboardCard } from "./dashboard-card"
import { byUrgency, getBudgetStatus } from "../../lib/budgets"
import { budgetTransactionsHref } from "../../lib/transactions-href"

import type { BudgetWithSpending, Currency } from "../../types"

interface BudgetsAtRiskWidgetProps {
  budgets: BudgetWithSpending[]
  format: (amount: number, currency?: Currency) => string
  className?: string
}

const ROWS = 5

/** The five budgets nearest their limit, one line and one bar each; the rest are on the Budgets page. */
export function BudgetsAtRiskWidget({ budgets, format, className }: BudgetsAtRiskWidgetProps) {
  const t = useTranslations("finance")
  if (budgets.length === 0) return null

  const now = new Date()
  const daysLeft = daysLeftInMonth(now)
  const shown = [...budgets].sort(byUrgency).slice(0, ROWS)
  const near = budgets.filter((b) => getBudgetStatus(b) !== "ok").length
  const currency = budgets[0].currency
  const oneCurrency = budgets.every((b) => b.currency === currency)

  return (
    <DashboardCard
      id="budgets-title"
      title={t("dashboard.budgets.title")}
      description={t("dashboard.budgets.daysLeft", { days: daysLeft, month: formatDate(now, "MMMM") })}
      href="/budgets"
      viewAll={t("dashboard.budgets.viewAll")}
      className={className}
      footer={
        <>
          <span>
            {t("dashboard.budgets.count", { count: budgets.length, near })}
          </span>
          {oneCurrency && (
            <span>
              {t("dashboard.budgets.spent", {
                spent: format(budgets.reduce((sum, b) => sum + b.spent, 0), currency),
                total: format(budgets.reduce((sum, b) => sum + b.effectiveAmount, 0), currency),
              })}
            </span>
          )}
        </>
      }
    >
      <ul className="flex flex-col gap-3.5">
        {shown.map((budget) => {
          const status = getBudgetStatus(budget)
          return (
            <li key={budget.id} className="flex flex-col gap-[7px]">
              <div className="flex items-center justify-between gap-2.5">
                <span className="inline-flex min-w-0 items-center gap-2 text-sm font-medium">
                  <Link href={budgetTransactionsHref(budget, now)} className="truncate rounded-sm underline-offset-4 hover:underline pointer-coarse:-my-3 pointer-coarse:py-3">
                    {budget.name}
                  </Link>
                  {status === "danger" && <StatusPill tone="danger">{t("dashboard.budgets.over")}</StatusPill>}
                  {status === "warning" && <StatusPill tone="warning">{t("dashboard.budgets.near")}</StatusPill>}
                </span>
                <span className="shrink-0 text-[13px] text-muted-foreground tabular-nums">
                  {t("common.of", { amount: format(budget.spent, budget.currency), total: format(budget.effectiveAmount, budget.currency) })}
                </span>
              </div>
              <ProgressBar
                label={budget.name}
                value={budget.percentage / 100}
                tone={status === "ok" ? "default" : status}
              />
            </li>
          )
        })}
      </ul>
    </DashboardCard>
  )
}
