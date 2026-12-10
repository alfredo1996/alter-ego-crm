import { cn } from "@alter-ego/ui/utils"
import { useTranslations } from "next-intl"

import { contractRemaining, formatContractQuantity, inContractUnit, isOverBudget, unitMark } from "@/lib/engagements"

import type { ContractUnit } from "@/types"

type Input = Parameters<typeof contractRemaining>[0]

/**
 * Two lines under a contract's name: what is left of its budget and what the plan does not cover yet,
 * or, with no budget, what has been worked. Both lines always take their room (h-8, w-40: a figure growing never widens a column), so a figure
 * changing while typing never resizes or moves the table.
 */
export function ContractRemainingLines({ unit, id, ...input }: Input & { unit: ContractUnit | null | undefined; id?: string }) {
  const t = useTranslations()
  const r = contractRemaining(input)
  const u = { unit }
  const mark = unitMark(unit ?? "day")
  // Unrounded days: below half a hundredth the figure shows 0, not "over plan".
  const over = r.cap && r.notPlanned < -0.005
  const overBudget = r.cap && isOverBudget({ total: r.total, used: r.worked })
  return (
    <div id={id} className="h-8 w-40 max-w-full overflow-hidden text-ellipsis whitespace-nowrap text-xs leading-4 text-muted-foreground">
      {r.cap ? (
        <>
          {overBudget ? (
            <div>
              {t.rich("plan.remaining.overBudget", {
                b: (chunks) => <span className="font-medium text-danger">{chunks}</span>,
                qty: formatContractQuantity(u, r.worked - r.total),
                total: inContractUnit(r.total, unit ?? "day"),
              })}
            </div>
          ) : (
            <div>
              {t.rich("plan.remaining.left", {
                b: (chunks) => <span className="font-medium text-foreground">{chunks}</span>,
                qty: formatContractQuantity(u, r.left),
                total: inContractUnit(r.total, unit ?? "day"),
              })}
            </div>
          )}
          <div className={cn(over && "font-medium text-danger")}>
            {over
              ? t("plan.remaining.overPlan", { qty: formatContractQuantity(u, Math.abs(r.notPlanned)) })
              : t("plan.remaining.notPlanned", { qty: formatContractQuantity(u, Math.abs(r.notPlanned)) })}
          </div>
        </>
      ) : (
        <div>
          {t("plan.remaining.noCap", { n: inContractUnit(r.worked, unit ?? "day"), mark })}
        </div>
      )}
    </div>
  )
}
