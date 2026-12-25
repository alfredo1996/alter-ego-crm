import { isoDate, type DateRange } from "@alter-ego/kernel/dates"

import type { TransactionType } from "../types"

interface TransactionsLink {
  categoryId?: string
  accountId?: string
  type?: TransactionType
  range?: DateRange
}

/** The address of the list behind a figure, in the parameters the Transactions page reads. */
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
