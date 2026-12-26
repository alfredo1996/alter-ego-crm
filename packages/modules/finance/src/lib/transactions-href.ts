import { isoDate, type DateRange } from "@alter-ego/kernel/dates"
import { endOfMonth, endOfYear } from "date-fns"

import { periodStartFor } from "./budgets"

import type { Budget, TransactionType } from "../types"

interface TransactionsLink {
  categoryId?: string
  accountId?: string
  type?: TransactionType
  range?: DateRange
}

/**
 * The address of the list behind a figure, in the parameters the Transactions page reads.
 *
 * ponytail: the list can differ from the figure in two cases (#167): Dashboard and budget figures have no
 * end date, so a future-dated expense counts but is not listed; report-excluded rows are listed but do
 * not count. Bounding the figures, or an "exclude" filter in Transactions, closes them.
 */
export function transactionsHref({ categoryId, accountId, type, range }: TransactionsLink): string {
  const params = new URLSearchParams()
  // The spending breakdowns file a transaction with no category under this key; no transaction carries it.
  if (categoryId === "uncategorized") params.set("uncategorized", "true")
  else if (categoryId) params.set("categoryId", categoryId)
  if (accountId) params.set("accountId", accountId)
  if (type) params.set("type", type)
  if (range) {
    params.set("dateFrom", isoDate(range.from))
    params.set("dateTo", isoDate(range.to))
  }
  return `/transactions?${params}`
}

/** What a budget's `spent` adds up: the running period's expenses, of its category or of all. */
export function budgetTransactionsHref(budget: Budget, now = new Date()): string {
  return transactionsHref({
    categoryId: budget.categoryId ?? undefined,
    type: "expense",
    range: { from: periodStartFor(budget, now), to: budget.period === "yearly" ? endOfYear(now) : endOfMonth(now) },
  })
}
