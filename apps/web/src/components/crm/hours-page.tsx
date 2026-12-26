"use client"

import { PageHeader } from "@alter-ego/ui/page/page-header"
import Link from "next/link"
import { useTranslations } from "next-intl"

import { TimecardWeek } from "@/components/crm/timecard-week"
import { PLAN_HREF } from "@/lib/timecards"

export function HoursPage() {
  const t = useTranslations()
  return (
    <div className="space-y-8">
      <PageHeader title={t("hoursPage.title")} subtitle={t.rich("hoursPage.subtitle", {
          link: (chunks) => (
            <Link href={PLAN_HREF} className="font-medium text-foreground underline underline-offset-4 pointer-coarse:-my-3 pointer-coarse:inline-block pointer-coarse:py-3">
              {chunks}
            </Link>
          ),
        })} />
      <TimecardWeek />
    </div>
  )
}
