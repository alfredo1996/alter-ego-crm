import { formatYearMonth } from "@alter-ego/kernel/dates"
import { formatList } from "@alter-ego/kernel/locale"
import Link from "next/link"
import { useTranslations } from "next-intl"

import { PLAN_HREF } from "@/lib/timecards"

/** Says which months' hours still wait for Use (hoursWaiting), with the way there; nothing when none do. */
export function HoursWaiting({ months, currentMonth }: { months: string[]; currentMonth: string }) {
  const t = useTranslations()
  if (months.length === 0) return null
  // The year only where the month alone would mislead.
  const name = (ym: string) => formatYearMonth(ym, ym.slice(0, 4) === currentMonth.slice(0, 4) ? "MMMM" : "MMMM yyyy")
  const line = t("plan.waiting", { list: formatList(months.map(name)) })
  return (
    <p className="text-sm text-subtle-foreground">
      {line.charAt(0).toUpperCase() + line.slice(1)}{" "}
      <Link href={PLAN_HREF} className="font-medium underline underline-offset-4 pointer-coarse:-my-3.5 pointer-coarse:inline-block pointer-coarse:py-3.5">
        {t("projections.edit")}
      </Link>
    </p>
  )
}
