"use client"

import { formatDate, formatYearMonth } from "@alter-ego/kernel/dates"
import { parseISO } from "date-fns"
import { useTranslations } from "next-intl"

import { Section } from "@/components/contract/section"
import { amendmentTerms } from "@/components/crm/amend-contract-dialog"
import { onContract } from "@/lib/assignment-plan"
import { rateAt } from "@/lib/engagement-burndown"
import { countIn, rateIn } from "@/lib/engagements"

import type { ContractFigures } from "@/lib/contract-page"
import type { Assignment, Collaborator, Engagement, Opportunity } from "@/types"

/** What was signed, and what changed since. */
export function ContractTerms({ engagement, figures, assignments, collaborators, opportunity }: {
  engagement: Engagement
  figures: ContractFigures
  assignments: Assignment[]
  collaborators: Collaborator[]
  opportunity: Opportunity | undefined
}) {
  const t = useTranslations()
  const { unit, total, currentMonth } = figures
  const month = (ym: string) => formatYearMonth(ym, "MMMM yyyy")
  const notSet = t("contractPage.terms.notSet")
  const people = onContract(assignments, engagement.id).flatMap((a) => {
    const c = collaborators.find((x) => x.id === a.collaboratorId)
    return c ? [`${c.name} · ${rateIn(a.dailyRate, unit)}`] : []
  })
  const changes = (engagement.amendments ?? []).map((a) => `${t("contractPage.terms.from", { month: month(a.from) })}: ${amendmentTerms(a, unit, t)}`)
  const rows: [string, string[]][] = [
    [t("contractPage.terms.budget"), [total === null ? t("contractPage.figures.noCap") : countIn(total, unit)]],
    [t("contractPage.terms.rate"), [rateIn(rateAt(engagement, currentMonth), unit) + (engagement.vatApplicable ? t("contractPage.terms.vat") : "")]],
    [t("contractPage.terms.plan"), [t("contractPage.terms.perMonth", { days: countIn(engagement.defaultDaysPerMonth, unit) })]],
    [t("contractPage.terms.start"), [engagement.startMonth ? month(engagement.startMonth) : notSet]],
    [
      t("contractPage.terms.lastDay"),
      [engagement.endDate ? formatDate(parseISO(engagement.endDate), "d MMM yyyy") : engagement.endMonth ? month(engagement.endMonth) : notSet],
    ],
    [t("contractPage.terms.collaborators"), people.length ? people : [t("contractPage.terms.nobody")]],
    [t("contractPage.terms.changes"), changes.length ? changes : [t("contractPage.terms.noChanges")]],
  ]
  if (opportunity) {
    const won = opportunity.closedAt ? formatDate(opportunity.closedAt, "d MMM yyyy") : null
    rows.push([t("contractPage.terms.wonFrom"), [[opportunity.title, won].filter(Boolean).join(", ")]])
  }
  return (
    <Section id="terms" title={t("contractPage.terms.title")} description={t("contractPage.terms.desc")}>
      <dl className="grid gap-x-8 sm:grid-cols-2">
        {rows.map(([label, values]) => (
          <div key={label} className="flex justify-between gap-4 border-t border-hairline py-2.5 text-sm">
            <dt className="text-muted-foreground">{label}</dt>
            <dd className="min-w-0 text-right [overflow-wrap:anywhere]">
              {values.map((v, i) => <span key={i} className="block">{v}</span>)}
            </dd>
          </div>
        ))}
      </dl>
    </Section>
  )
}
