import { decimal } from "@alter-ego/kernel/currency"
import { cn } from "@alter-ego/ui/utils"
import { useTranslations } from "next-intl"

import { contractRemaining, formatContractQuantity, inContractUnit, isOverBudget, unitMark } from "@/lib/engagements"

import type { ContractUnit } from "@/types"

type Input = Parameters<typeof contractRemaining>[0]

const box = "h-12 w-40 max-w-full overflow-hidden whitespace-nowrap text-xs leading-4 text-muted-foreground"

/**
 * The lines under a contract's name: the days of its budget not worked yet, how those spent and planned split, and,
 * when there are any, the days with no month ("to plan") or what the plan holds past the budget ("over plan"). With
 * no budget, what has been worked. The box always takes three lines' room (h-12, w-40: a figure growing never widens
 * a column), so a figure changing while typing never resizes or moves the table.
 */
export function ContractRemainingLines({ unit, id, ...input }: Input & { unit: ContractUnit | null | undefined; id?: string }) {
  const t = useTranslations()
  const r = contractRemaining(input)
  const u = { unit }
  const mark = unitMark(unit ?? "day")
  const n = (days: number) => decimal(inContractUnit(days, unit ?? "day")) // no unit mark on line 2: line 1 carries it
  if (!r.cap) {
    return (
      <div id={id} className={box}>
        <div>{t("plan.remaining.noCap", { n: inContractUnit(r.worked, unit ?? "day"), mark })}</div>
      </div>
    )
  }
  const overBudget = isOverBudget({ total: r.total, used: r.worked })
  // Unrounded days: below half a hundredth neither is said.
  const third = r.notPlanned > 0.005 ? "plan.remaining.toPlan" : r.notPlanned < -0.005 && !overBudget ? "plan.remaining.overPlan" : null
  const line = (key: "plan.remaining.left" | "plan.remaining.overBudget" | "plan.remaining.toPlan" | "plan.remaining.overPlan", days: number) => {
    const args = { unit: unit ?? "day", qty: formatContractQuantity(u, days), total: inContractUnit(r.total, unit ?? "day") }
    const text = t.markup(key, { ...args, b: (chunks) => chunks })
    const danger = key === "plan.remaining.overBudget" || key === "plan.remaining.overPlan"
    return (
      <div className="truncate" title={text}>
        {t.rich(key, { ...args, b: (chunks) => <span className={cn("font-medium", danger ? "text-danger" : "text-foreground")}>{chunks}</span> })}
      </div>
    )
  }
  const split = t("plan.remaining.spent", { unit: unit ?? "day", spent: n(r.worked), planned: n(r.plannedAhead) })
  return (
    <div id={id} className={box}>
      {overBudget ? line("plan.remaining.overBudget", r.worked - r.total) : line("plan.remaining.left", Math.max(0, r.total - r.worked))}
      <div className="truncate" title={split}>
        {split}
      </div>
      {third && line(third, Math.abs(r.notPlanned))}
    </div>
  )
}
