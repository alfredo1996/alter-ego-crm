import { formatYearMonth } from "@alter-ego/kernel/dates"
import { formatList } from "@alter-ego/kernel/locale"
import Link from "next/link"
import { useTranslations } from "next-intl"

import { PLAN_HREF, type hoursWaiting } from "@/lib/timecards"
import { isModuleOn } from "@/modules"

/**
 * Says which months' hours still wait for Use (hoursWaiting), with the way there; nothing when none do.
 * Month End is Accounting's: with it off, the older months have nowhere to go and are not named.
 */
export function HoursWaiting({ plan, monthEnd, currentMonth }: ReturnType<typeof hoursWaiting> & { currentMonth: string }) {
  const t = useTranslations()
  // The year only where the month alone would mislead.
  const name = (ym: string) => formatYearMonth(ym, ym.slice(0, 4) === currentMonth.slice(0, 4) ? "MMMM" : "MMMM yyyy")
  const note = (months: string[], href: string, label: string) => {
    const line = t("plan.waiting", { list: formatList(months.map(name)) })
    return (
      <p className="text-sm text-subtle-foreground">
        {line.charAt(0).toUpperCase() + line.slice(1)}{" "}
        <Link href={href} className="font-medium underline underline-offset-4 pointer-coarse:-my-3.5 pointer-coarse:inline-block pointer-coarse:py-3.5">
          {label}
        </Link>
      </p>
    )
  }
  return (
    <>
      {plan.length > 0 && note(plan, PLAN_HREF, t("projections.edit"))}
      {/* The oldest first: once it is used, the line links to the next. */}
      {monthEnd.length > 0 && isModuleOn("accounting") && note(monthEnd, `/month-end?month=${monthEnd[0]}`, t("monthEnd.title"))}
    </>
  )
}
