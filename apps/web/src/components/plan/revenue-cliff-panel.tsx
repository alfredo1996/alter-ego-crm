"use client"

import { eur } from "@alter-ego/kernel/currency"
import { formatYearMonth, parseYearMonth } from "@alter-ego/kernel/dates"
import { ContentCard } from "@alter-ego/ui/page/content-card"
import { format, subMonths } from "date-fns"
import { ArrowRight, TrendingDown } from "lucide-react"
import { useTranslations } from "next-intl"
import { Fragment } from "react"

import { sentenceCase } from "@/lib/translate"


import type { RevenueCliff } from "@/lib/engagement-burndown"

interface Props {
  cliffs: RevenueCliff[]
  /** What the weighted pipeline would put back in the first cliff's month, per month. */
  pipelineRecovery: number;
  /** What the month before the first cliff really bills (the projection's row), or null when the timeline has no such month. */
  levelBefore: number | null;
}

/**
 * Which month the billing drops, by how much, what is left, and what the pipeline could put back:
 * a headline and the steps down (Plan.dc, "When billing drops"). The first cliff month is the first
 * month at zero, so it is the month the loss starts, not the month the budget was used up.
 */
export function RevenueCliffPanel({
  cliffs,
  pipelineRecovery,
  levelBefore,
}: Props) {
  const t = useTranslations()
  if (cliffs.length === 0) {
    return <p className="text-sm text-muted-foreground">{t("plan.cliff.none")}</p>
  }

  const [first] = cliffs
  const names = (c: RevenueCliff) => c.sources.map((s) => s.clientName).join(", ")
  const before = sentenceCase(formatYearMonth(format(subMonths(parseYearMonth(first.yearMonth), 1), "yyyy-MM")))
  const steps = [
    ...(levelBefore === null
      ? []
      : [
          {
            key: "before",
            month: before,
            level: levelBefore,
            detail: t("plan.cliff.before"),
          },
        ]),
    ...cliffs.map((c) => ({
      key: c.yearMonth,
      month: sentenceCase(formatYearMonth(c.yearMonth)),
      level: c.grossRemainingPerMonth,
      detail: t("plan.cliff.step", { amount: eur(c.grossLostPerMonth), names: names(c) }),
    })),
  ]

  return (
    <ContentCard as="section" variant="warning" aria-label={t("plan.cliff.label")} className="space-y-4">
      <div className="flex items-start gap-3">
        <TrendingDown aria-hidden className="mt-0.5 size-5 shrink-0" />
        <div className="space-y-1">
          <p className="text-[17px] font-semibold tracking-tight">
            {t("plan.cliff.headline", { month: formatYearMonth(first.yearMonth), amount: eur(first.grossLostPerMonth) })}
          </p>
          <p className="text-sm text-subtle-foreground">
            {t("plan.cliff.stopsFor", { names: names(first) })}
            {pipelineRecovery > 0 && t("plan.cliff.recover", { amount: eur(pipelineRecovery) })}
          </p>
        </div>
      </div>
      <ol className="flex flex-wrap items-stretch gap-2.5 sm:ml-8">
        {steps.map((step, i) => (
          <Fragment key={step.key}>
            {i > 0 && <li aria-hidden className="hidden items-center text-muted-foreground sm:flex"><ArrowRight className="size-4" /></li>}
            <li className="flex min-w-48 flex-1 flex-col gap-0.5 rounded-[10px] border border-warning/25 bg-card px-3.5 py-3 text-card-foreground">
              <span className="text-[12.5px] text-muted-foreground">{step.month}</span>
              <span className="text-lg font-semibold tracking-tight tabular-nums">{t("plan.cliff.level", { amount: eur(step.level) })}</span>
              <span className="text-[12.5px] text-subtle-foreground tabular-nums">{step.detail}</span>
            </li>
          </Fragment>
        ))}
      </ol>
    </ContentCard>
  )
}
