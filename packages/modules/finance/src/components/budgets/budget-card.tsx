"use client"


import { ProgressBar } from "@alter-ego/ui/page/progress"
import { StatusPill } from "@alter-ego/ui/page/status-pill"
import { Button } from "@alter-ego/ui/ui/button"
import { Card } from "@alter-ego/ui/ui/card"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@alter-ego/ui/ui/dropdown-menu"
import { endOfMonth, endOfYear } from "date-fns"
import { MoreHorizontal, Pencil, Trash2 } from "lucide-react"
import Link from "next/link"
import { useTranslations } from "next-intl"
import { useId } from "react"

import { getBudgetStatus, periodStartFor } from "../../lib/budgets"
import { transactionsHref } from "../../lib/transactions-href"
import { CategoryChip } from "../categories/category-chip"

import type { BudgetWithSpending, Category, Currency } from "../../types"

interface BudgetCardProps {
  budget: BudgetWithSpending
  categories: Category[]
  format: (amount: number, currency?: Currency) => string
  onEdit: (budget: BudgetWithSpending) => void
  onDelete: (budget: BudgetWithSpending) => void
}

/**
 * A thin mapping of `getBudgetStatus`, the rule the dashboard widget and the MCP tool share, so a
 * budget spent to exactly its limit, or spent at all against a limit of zero, reads "Over" everywhere.
 */
export function budgetState(budget: Pick<BudgetWithSpending, "spent" | "effectiveAmount">): "over" | "near" | "ok" {
  const status = getBudgetStatus(budget)
  return status === "danger" ? "over" : status === "warning" ? "near" : "ok"
}

/** "Over by €10.00"; spent to exactly the limit there is no amount to name: "Over limit". `t` is the finance translator. */
export function overLabel(
  b: Pick<BudgetWithSpending, "spent" | "effectiveAmount" | "currency">,
  format: BudgetCardProps["format"],
  t: (key: "budgets.card.overBy" | "budgets.card.overLimit", values?: { amount: string }) => string,
): string {
  return b.spent > b.effectiveAmount ? t("budgets.card.overBy", { amount: format(b.spent - b.effectiveAmount, b.currency) }) : t("budgets.card.overLimit")
}

export function BudgetCard({ budget, categories, format, onEdit, onDelete }: BudgetCardProps) {
  const id = useId()
  const t = useTranslations("finance")
  const category = budget.categoryId ? categories.find((c) => c.id === budget.categoryId) : null
  // A category that only repeats the name adds nothing; a budget on no category covers all expenses.
  const showCategory = !category || category.name.trim().toLowerCase() !== budget.name.trim().toLowerCase()
  const state = budgetState(budget)
  const used = Math.round(budget.percentage)
  // What `spent` adds up: the running period's expenses, of its category or of all.
  const now = new Date()
  const href = transactionsHref({
    categoryId: budget.categoryId ?? undefined,
    type: "expense",
    range: { from: periodStartFor(budget, now), to: budget.period === "yearly" ? endOfYear(now) : endOfMonth(now) },
  })

  return (
    <Card role="article" aria-labelledby={id} className="flex flex-col gap-3.5 p-5 sm:p-[22px]">
      <div className="flex min-h-6 items-center justify-between gap-3">
        <span className="flex min-w-0 items-center gap-1.5 text-[13px] text-muted-foreground">
          <span>{budget.period === "yearly" ? t("budgets.card.yearly") : t("budgets.card.monthly")}</span>
          {showCategory && (
            <>
              <span aria-hidden>·</span>
              {category ? <CategoryChip category={category} plain /> : t("budgets.card.all")}
            </>
          )}
        </span>
        <span className="flex shrink-0 items-center gap-0.5">
          {state === "over" ? (
            <StatusPill tone="danger">{overLabel(budget, format, t)}</StatusPill>
          ) : state === "near" ? (
            <StatusPill tone="warning">{t("budgets.card.near")}</StatusPill>
          ) : (
            <StatusPill tone="success">{t("budgets.card.ok")}</StatusPill>
          )}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              {/* -my-2.5 -mr-3: a 44px target that adds no height and sits flush with the card's edge. */}
              <Button variant="ghost" size="icon-lg" className="-my-2.5 -mr-3 text-subtle-foreground" aria-label={t("budgets.card.actions", { name: budget.name })}>
                <MoreHorizontal className="size-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onClick={() => onEdit(budget)}>
                <Pencil className="mr-2 h-4 w-4" />
                {t("common.edit")}
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => onDelete(budget)} variant="destructive">
                <Trash2 className="mr-2 h-4 w-4" />
                {t("common.delete")}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </span>
      </div>
      <h2 id={id} className="text-[19px] font-semibold tracking-tight">
        {/* A 44px target on touch that adds no height. */}
        <Link href={href} className="block truncate rounded-sm underline-offset-4 hover:underline pointer-coarse:-my-2 pointer-coarse:py-2">
          {budget.name}
        </Link>
      </h2>
      <p className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 tabular-nums">
        <span className="text-2xl font-semibold leading-tight tracking-tight">{format(budget.spent, budget.currency)}</span>
        <span className="text-sm text-muted-foreground">{t("budgets.card.of", { total: format(budget.effectiveAmount, budget.currency) })}</span>
      </p>
      <ProgressBar
        value={budget.percentage / 100}
        tone={state === "over" ? "danger" : state === "near" ? "warning" : "default"}
        label={budget.spent === 0 ? t("budgets.card.labelNothing", { name: budget.name }) : t("budgets.card.labelPct", { name: budget.name, used })}
      />
      <div className="mt-auto flex flex-wrap justify-between gap-x-4 gap-y-1 border-t border-hairline pt-3.5 text-[13px] text-subtle-foreground tabular-nums">
        <span>
          {state === "over" ? t("budgets.card.noneLeft") : t("budgets.card.left", { amount: format(budget.remaining, budget.currency) })}
          {budget.rolloverAmount !== 0 && (
            <>
              {" · "}
              {t("budgets.card.rolledOver", { amount: `${budget.rolloverAmount > 0 ? "+" : "−"}${format(Math.abs(budget.rolloverAmount), budget.currency)}` })}
            </>
          )}
        </span>
        <span>{budget.spent === 0 ? t("budgets.card.nothingYet") : t("budgets.card.usedPct", { used })}</span>
      </div>
    </Card>
  )
}
