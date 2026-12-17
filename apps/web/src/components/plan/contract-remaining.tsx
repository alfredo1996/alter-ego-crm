import { decimal } from "@alter-ego/kernel/currency"
import { cn } from "@alter-ego/ui/utils"
import { useTranslations } from "next-intl"

import { contractRemaining, formatContractQuantity, inContractUnit, isOverBudget, unitMark } from "@/lib/engagements"

import type { ContractUnit } from "@/types"

type Input = Parameters<typeof contractRemaining>[0]

const box = "h-8 w-40 max-w-full overflow-hidden whitespace-nowrap text-xs leading-4 text-muted-foreground"

/**
 * Two lines under a contract's name: what is left of its budget after the days spent and the plan ahead, and how those split,
 * or, with no budget, what has been worked. Both lines always take their room (h-8, w-40: a figure growing never widens a column), so a figure
 * changing while typing never resizes or moves the table.
 */
export function ContractRemainingLines({ unit, id, ...input }: Input & { unit: ContractUnit | null | undefined; id?: string }) {
  const t = useTranslations()
  const r = contractRemaining(input)
  const u = { unit }
  const mark = unitMark(unit ?? "day")
  const n = (days: number) => decimal(inContractUnit(days, unit ?? "day")) // no unit mark on line 2: line 1 carries it
  // Unrounded days: below half a hundredth the figure shows 0, not "over plan".
  const over = r.cap && r.notPlanned < -0.005
  const overBudget = r.cap && isOverBudget({ total: r.total, used: r.worked })
  if (!r.cap) {
    return (
      <div id={id} className={box}>
        <div>{t("plan.remaining.noCap", { n: inContractUnit(r.worked, unit ?? "day"), mark })}</div>
      </div>
    )
  }
  const key = overBudget ? "plan.remaining.overBudget" : over ? "plan.remaining.overPlan" : "plan.remaining.left"
  const args = { qty: formatContractQuantity(u, overBudget ? r.worked - r.total : Math.abs(r.notPlanned)), total: inContractUnit(r.total, unit ?? "day") }
  const first = t.markup(key, { ...args, b: (chunks) => chunks })
  const split = t("plan.remaining.spent", { unit: unit ?? "day", spent: n(r.worked), planned: n(r.plannedAhead) })
  return (
    <div id={id} className={box}>
      <div className="truncate" title={first}>
        {t.rich(key, { ...args, b: (chunks) => <span className={cn("font-medium", overBudget || over ? "text-danger" : "text-foreground")}>{chunks}</span> })}
      </div>
      <div className="truncate" title={split}>
        {split}
      </div>
    </div>
  )
}
