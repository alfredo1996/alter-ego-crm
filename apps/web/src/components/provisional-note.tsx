"use client"

import { eurCents } from "@alter-ego/kernel/currency"
import { formatYearMonth } from "@alter-ego/kernel/dates"
import { useTranslations } from "next-intl"

import { coveredUntil, coveringLabel } from "@/lib/invoices"

import type { Invoice } from "@/types"

/**
 * What a running invoice can still cover, in the words Month End uses: the client page, the contract
 * page and Invoices show it instead of offering to invoice it again. Nothing when there is none.
 */
export function ProvisionalNote({ provisional, name }: { provisional: { amount: number; covering: Invoice[] }; name?: string }) {
  const t = useTranslations()
  const { amount, covering } = provisional
  if (amount <= 0) return null
  return (
    <p className="text-sm tabular-nums">
      {name && `${name}. `}
      {t("invoices.provisional", { amount: eurCents(amount), covering: coveringLabel(covering) })}
      <span className="block text-meta text-subtle-foreground">
        {t("monthEnd.item.provisionalDetail", { runsTo: formatYearMonth(coveredUntil(covering)) })}
      </span>
    </p>
  )
}
