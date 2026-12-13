"use client"

import { formatDate } from "@alter-ego/kernel/dates"
import { ProgressBar } from "@alter-ego/ui/page/progress"
import { useTranslations } from "next-intl"

import { DashboardCard } from "./dashboard-card"

import type { Currency, SavingsGoalWithProgress } from "../../types"

interface SavingsGoalsWidgetProps {
  goals: SavingsGoalWithProgress[]
  format: (amount: number, currency?: Currency) => string
  className?: string
}

const ROWS = 3

/** The goals still being saved for, the closest to done first. */
export function SavingsGoalsWidget({ goals, format, className }: SavingsGoalsWidgetProps) {
  const t = useTranslations("finance")
  const active = goals.filter((g) => !g.isCompleted).sort((a, b) => b.percentage - a.percentage)
  if (active.length === 0) return null

  const currency = active[0].currency
  const oneCurrency = active.every((g) => g.currency === currency)

  return (
    <DashboardCard
      id="goals-title"
      title={t("dashboard.goals.title")}
      description={
        oneCurrency
          ? t("dashboard.goals.saved", {
              current: format(active.reduce((s, g) => s + g.currentAmount, 0), currency),
              target: format(active.reduce((s, g) => s + g.targetAmount, 0), currency),
            })
          : t("dashboard.goals.inProgress", { count: active.length })
      }
      href="/goals"
      viewAll={t("dashboard.goals.viewAll")}
      className={className}
    >
      <ul className="flex flex-col gap-3.5">
        {active.slice(0, ROWS).map((goal) => (
          <li key={goal.id} className="flex flex-col gap-[7px]">
            <div className="flex items-center justify-between gap-2.5">
              <span className="truncate text-sm font-medium">{goal.name}</span>
              <span className="shrink-0 text-[13px] text-muted-foreground tabular-nums">{goal.percentage.toFixed(0)}%</span>
            </div>
            <ProgressBar label={goal.name} value={goal.percentage / 100} />
            <span className="text-[12.5px] text-muted-foreground tabular-nums">
              {t("common.of", { amount: format(goal.currentAmount, goal.currency), total: format(goal.targetAmount, goal.currency) })}
              {goal.targetDate && ` · ${t("dashboard.goals.by", { date: formatDate(goal.targetDate, "MMMM yyyy") })}`}
            </span>
          </li>
        ))}
      </ul>
    </DashboardCard>
  )
}
