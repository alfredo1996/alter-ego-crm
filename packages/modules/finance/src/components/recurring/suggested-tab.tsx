"use client"

import { formatDate } from "@alter-ego/kernel/dates"
import { ContentCard } from "@alter-ego/ui/page/content-card"
import { EmptyPrompt } from "@alter-ego/ui/page/empty-prompt"
import { SignedAmount } from "@alter-ego/ui/page/signed-amount"
import { StatusPill, TagChip } from "@alter-ego/ui/page/status-pill"
import { Button } from "@alter-ego/ui/ui/button"
import { Check } from "lucide-react"
import { useTranslations } from "next-intl"
import { useState } from "react"

import { MarkAsRecurringDialog } from "./mark-as-recurring-dialog"
import { useAccounts } from "../../hooks/use-accounts"
import { useCadence } from "../../hooks/use-cadence"
import { useCategories } from "../../hooks/use-categories"
import { useCurrency } from "../../hooks/use-currency"
import { useCreateDismissedSubscriptionPattern } from "../../hooks/use-dismissed-subscriptions"
import { useAuth } from "../../host"
import { CategoryChip } from "../categories/category-chip"

import type { SuspectedSubscription, Transaction } from "../../types"

/** "Seen 4 times, always on the 6th": the day only when a monthly charge never moved. */
function seenLine(sub: SuspectedSubscription, dates: Date[], t: (key: "recurring.suggested.seen" | "recurring.suggested.seenOn", values: { count: number; day?: number }) => string) {
  const days = new Set(dates.map((d) => d.getDate()))
  return sub.cadence === "monthly" && days.size === 1
    ? t("recurring.suggested.seenOn", { count: sub.observationCount, day: [...days][0]! })
    : t("recurring.suggested.seen", { count: sub.observationCount })
}

interface SuggestedTabProps {
  data: SuspectedSubscription[]
  transactions: Transaction[]
}

/** Repeating charges no rule covers yet (what Reports used to list as suspected subscriptions). */
export function SuggestedTab({ data, transactions }: SuggestedTabProps) {
  const t = useTranslations("finance")
  const cadence = useCadence()
  const { user } = useAuth()
  const { format } = useCurrency()
  const { data: accounts } = useAccounts(user?.id)
  const { data: categories } = useCategories(user?.id)
  const dismiss = useCreateDismissedSubscriptionPattern(user?.id)
  const [marking, setMarking] = useState<SuspectedSubscription | null>(null)

  if (data.length === 0) {
    return <EmptyPrompt title={t("recurring.suggested.emptyTitle")} description={t("recurring.suggested.emptyBody")} />
  }
  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm leading-relaxed text-subtle-foreground">
        {t("recurring.suggested.intro")}
      </p>
      <div className="grid gap-3 lg:grid-cols-2 lg:gap-4">
        {data.map((sub) => {
          const dates = transactions
            .filter((t) => sub.transactionIds.includes(t.id))
            .map((t) => t.date)
            .sort((a, b) => a.getTime() - b.getTime())
          const category = categories?.find((c) => c.id === sub.suggestedCategoryId)
          const account = accounts?.find((a) => a.id === sub.accountId)?.name
          const titleId = `suggested-${sub.id}`
          const note = (s: SuspectedSubscription) => ({
            cadence: cadence.name(s.cadence).toLowerCase(),
            date: formatDate(s.suggestedStartDate, "d MMM"),
            d: (chunks: React.ReactNode) => <span className="font-mono text-[12.5px]">{chunks}</span>,
          })
          return (
            <ContentCard key={sub.id} labelledBy={titleId} className="flex flex-col gap-3 max-sm:p-[18px]">
              <div className="flex items-baseline justify-between gap-3">
                <h2 id={titleId} className="text-[17px] font-semibold tracking-tight capitalize">
                  {sub.merchantName}
                </h2>
                <SignedAmount amount={sub.estimatedAmount} kind="out" format={(v) => format(v, sub.currency)} className="text-base" />
              </div>
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5 text-meta text-subtle-foreground">
                <TagChip>{cadence.name(sub.cadence)}</TagChip>
                {category && <CategoryChip category={category} plain />}
                {category && account && <span aria-hidden>·</span>}
                {account && <span>{account}</span>}
                {sub.looksCancelled && <StatusPill tone="warning">{t("recurring.suggested.cancelled")}</StatusPill>}
                {sub.confidence === "low" && <StatusPill>{t("recurring.suggested.lowConfidence")}</StatusPill>}
              </div>
              <div className="flex flex-col gap-2">
                <p className="text-[13px] text-foreground/80">{seenLine(sub, dates, t)}</p>
                <ul aria-label={t("recurring.suggested.datesSeen")} className="flex flex-wrap gap-1.5">
                  {dates.map((d) => (
                    <li key={d.getTime()}>
                      <TagChip>{formatDate(d, "d MMM")}</TagChip>
                    </li>
                  ))}
                </ul>
              </div>
              <hr className="border-hairline" />
              <p className="text-[13px] leading-normal text-foreground/80">
                {account
                  ? t.rich("recurring.suggested.noteFrom", { ...note(sub), account })
                  : t.rich("recurring.suggested.note", note(sub))}
              </p>
              <div className="flex gap-2">
                <Button variant="outline" size="lg" className="flex-1" onClick={() => setMarking(sub)} aria-label={t("recurring.suggested.confirmAria", { name: sub.merchantName })} aria-haspopup="dialog">
                  <Check /> {t("recurring.suggested.confirm")}
                </Button>
                <Button
                  variant="ghost"
                  size="lg"
                  className="flex-1 text-subtle-foreground"
                  onClick={() => dismiss.mutate({ patternKey: sub.id })}
                  disabled={dismiss.isPending}
                  aria-label={t("recurring.suggested.dismissAria", { name: sub.merchantName })}
                >
                  {t("recurring.suggested.dismiss")}
                </Button>
              </div>
            </ContentCard>
          )
        })}
      </div>
      {/* Mounted per choice: the dialog fills its fields once, from the subscription it is born with. */}
      {marking && <MarkAsRecurringDialog key={marking.id} subscription={marking} onClose={() => setMarking(null)} />}
    </div>
  )
}
