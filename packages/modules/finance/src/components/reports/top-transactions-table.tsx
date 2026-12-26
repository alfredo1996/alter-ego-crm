"use client"

import { formatDate as fmtDate, type DateRange } from "@alter-ego/kernel/dates"
import { DataTableCard } from "@alter-ego/ui/page/data-table-card"
import { SectionHeader } from "@alter-ego/ui/page/section-header"
import { SignedAmount } from "@alter-ego/ui/page/signed-amount"
import { Button } from "@alter-ego/ui/ui/button"
import { ChevronRight } from "lucide-react"
import Link from "next/link"
import { useTranslations } from "next-intl"
import { useState } from "react"

import { percentOneDecimal } from "../../lib/language"
import { transactionsHref } from "../../lib/transactions-href"
import { CategoryChip } from "../categories/category-chip"

import type { ReportFilters } from "../../hooks/use-reports"
import type { Account, Category, Currency, Transaction } from "../../types"

interface TopTransactionsTableProps {
  /** Largest first; the report holds at most 15. */
  transactions: Transaction[]
  categories: Category[]
  accounts: Pick<Account, "id" | "name">[]
  format: (amount: number, currency?: Currency) => string
  /** "October 2026". */
  period: string
  /** The report's dates and filters: "Open in Transactions" opens the same expenses. */
  range: DateRange
  filters?: ReportFilters
  /** Everything spent in the period: what the shown rows are a share of. */
  totalExpenses: number
}

const FIRST = 10
/** What the report returns: a list this long may be cut short. */
const CAP = 15

/** "Top Expenses": the largest ten, a table that stays a table on a phone; the rest on request. */
export function TopTransactionsTable({ transactions, categories, accounts, format, period, range, filters, totalExpenses }: TopTransactionsTableProps) {
  const t = useTranslations("finance")
  const [all, setAll] = useState(false)
  if (transactions.length === 0) return null

  // Transactions filters on one account and one category: with several chosen it shows them all.
  const only = (ids?: string[]) => (ids?.length === 1 ? ids[0] : undefined)
  const href = transactionsHref({ categoryId: only(filters?.categoryIds), accountId: only(filters?.accountIds), type: "expense", range })

  const categoryMap = new Map(categories.map((c) => [c.id, c]))
  const accountMap = new Map(accounts.map((a) => [a.id, a.name]))
  const n = transactions.length
  const rows = all ? transactions : transactions.slice(0, FIRST)
  const sum = rows.reduce((s, t) => s + t.amount, 0)
  const share = totalExpenses > 0 ? percentOneDecimal((sum / totalExpenses) * 100) : percentOneDecimal(0)
  // The report stops at 15: at that length there may be more, so the list is "the 15 largest", not "all".
  const lead =
    rows.length < n
      ? n >= CAP
        ? t("reports.top.topOfLargest", { shown: rows.length, n })
        : t("reports.top.topOfAll", { shown: rows.length, n })
      : n >= CAP
        ? t("reports.top.largest", { n })
        : t("reports.top.all", { n })

  return (
    <DataTableCard id="top" role="region" aria-labelledby="top-title" className="scroll-mt-20">
      <div className="p-(--card-padding) pb-3">
        <SectionHeader
          variant="card"
          id="top-title"
          title={t("reports.sections.top")}
          description={t("reports.top.description", { period })}
          actions={
            <Link href={href} className="inline-flex min-h-11 items-center gap-1 rounded-lg px-2 text-sm text-subtle-foreground hover:text-foreground">
              {t("reports.top.open")}
              <ChevronRight aria-hidden className="size-3.5" />
            </Link>
          }
        />
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-y border-hairline text-xs font-semibold tracking-[0.08em] text-muted-foreground uppercase">
              <th scope="col" className="hidden py-2 pr-4 pl-[22px] text-left font-semibold sm:table-cell">{t("common.date")}</th>
              <th scope="col" className="py-2 pr-4 pl-[18px] text-left font-semibold sm:pl-0">
                <span className="sm:hidden">{t("reports.top.expense")}</span>
                <span className="max-sm:hidden">{t("common.description")}</span>
              </th>
              <th scope="col" className="hidden py-2 pr-4 text-left font-semibold sm:table-cell">{t("common.category")}</th>
              <th scope="col" className="py-2 pr-[18px] text-right font-semibold">{t("common.amount")}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((tx) => {
              const cat = tx.categoryId ? categoryMap.get(tx.categoryId) : null
              return (
                <tr key={tx.id} className="border-b border-hairline last:border-b-0">
                  <td className="hidden py-3 pr-4 whitespace-nowrap text-subtle-foreground tabular-nums sm:table-cell">{fmtDate(tx.date, "d MMM")}</td>
                  {/* A phone drops the Date and Category columns into a line under the description, which
                      takes what the Amount leaves (w-full max-w-0) instead of a fixed 200 px. */}
                  <td className="w-full max-w-0 py-3 pr-4 pl-[18px] sm:w-auto sm:max-w-[260px] sm:pl-0">
                    <span className="block truncate font-medium">{tx.description}</span>
                    <span className="block truncate text-[13px] text-muted-foreground">
                      <span className="sm:hidden">
                        {fmtDate(tx.date, "d MMM")} · <CategoryChip category={cat} plain />
                      </span>
                      <span className="max-sm:hidden">{accountMap.get(tx.accountId)}</span>
                    </span>
                  </td>
                  <td className="hidden py-3 pr-4 sm:table-cell">
                    <CategoryChip category={cat} />
                  </td>
                  <td className="py-3 pr-[18px] text-right whitespace-nowrap">
                    <SignedAmount amount={tx.amount} kind="out" format={(v) => format(v, tx.currency)} />
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-t border-hairline px-(--card-padding) py-2 text-[13px] text-subtle-foreground tabular-nums">
        <span>{t("reports.top.summary", { lead, sum: format(sum), share, period })}</span>
        {n > FIRST && (
          <Button variant="ghost" size="sm" className="pointer-coarse:min-h-11" onClick={() => setAll((v) => !v)}>
            {all ? t("reports.top.fewer") : t("reports.top.showAll", { n })}
          </Button>
        )}
      </div>
    </DataTableCard>
  )
}
