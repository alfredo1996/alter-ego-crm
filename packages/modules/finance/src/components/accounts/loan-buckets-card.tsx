"use client"

import { Card, CardContent, CardHeader, CardTitle } from "@alter-ego/ui/ui/card"
import { cn } from "@alter-ego/ui/utils"
import Link from "next/link"
import { useTranslations } from "next-intl"
import { useMemo } from "react"

import { loanBuckets } from "../../lib/loan-buckets"


import type { LoanBucket } from "../../lib/loan-buckets"
import type { Account, Currency, Transaction } from "../../types"

/**
 * Who owes what on a loan account, one row per person, read off the
 * description ("Soldi Alice"). Nothing on any other account type.
 */
export function LoanBucketsCard({
  account,
  transactions,
  format,
}: {
  account: Pick<Account, "id" | "type" | "currency">
  transactions: Transaction[]
  format: (amount: number, currency?: Currency) => string
}) {
  const t = useTranslations("finance")
  const buckets = useMemo(() => loanBuckets(transactions, account.id), [transactions, account.id])
  if (account.type !== "loan" || buckets.length === 0) return null

  const open = buckets.filter((b) => b.balance !== 0)
  const settled = buckets.filter((b) => b.balance === 0)
  // A bucket runs both ways: above 0 they owe you, below 0 you owe them.
  const owedToYou = open.reduce((s, b) => s + Math.max(0, b.balance), 0)
  const youOwe = open.reduce((s, b) => s + Math.max(0, -b.balance), 0)
  const money = (n: number) => format(n, account.currency)
  const totals = [owedToYou > 0 && t("accounts.loans.owedToYou", { amount: money(owedToYou) }), youOwe > 0 && t("accounts.loans.youOwe", { amount: money(youOwe) })]
    .filter(Boolean)
    .join(" · ")
  const row = (b: LoanBucket) => (
    <li key={b.key} className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 py-2">
      <Link
        href={`/transactions?accountId=${account.id}&search=${encodeURIComponent(b.name)}`}
        className="min-w-0 truncate font-medium hover:underline pointer-coarse:-my-2 pointer-coarse:py-2"
      >
        {b.name || t("accounts.loans.unnamed")}
      </Link>
      <span className={cn("shrink-0 tabular-nums", b.balance < 0 && "text-muted-foreground")}>{money(b.balance)}</span>
      <span className="basis-full text-xs text-muted-foreground tabular-nums">
        {b.balance < 0
          ? t("accounts.loans.borrowed", { repaid: money(b.repaid), lent: money(b.lent) })
          : t("accounts.loans.lent", { lent: money(b.lent), repaid: money(b.repaid) })}
      </span>
    </li>
  )

  return (
    <Card>
      <CardHeader className="flex flex-row items-baseline justify-between gap-3 pb-2">
        <CardTitle className="text-base">{t("accounts.loans.title")}</CardTitle>
        <span className="text-sm text-muted-foreground tabular-nums">{totals}</span>
      </CardHeader>
      <CardContent>
        <ul className="divide-y text-sm">{open.map(row)}</ul>
        {settled.length > 0 && (
          <details className="mt-2 text-sm">
            <summary className="cursor-pointer text-muted-foreground">{t("accounts.loans.settled", { count: settled.length })}</summary>
            <ul className="divide-y">{settled.map(row)}</ul>
          </details>
        )}
      </CardContent>
    </Card>
  )
}
