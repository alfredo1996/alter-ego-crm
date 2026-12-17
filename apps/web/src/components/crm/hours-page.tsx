"use client"

import { PageHeader } from "@alter-ego/ui/page/page-header"
import { useTranslations } from "next-intl"

import { TimecardWeek } from "@/components/crm/timecard-week"

export function HoursPage() {
  const t = useTranslations()
  return (
    <div className="space-y-8">
      <PageHeader title={t("hoursPage.title")} subtitle={t("hoursPage.subtitle")} />
      <TimecardWeek />
    </div>
  )
}
