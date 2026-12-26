"use client"

import { formatYearMonth } from "@alter-ego/kernel/dates"
import { ContentCard } from "@alter-ego/ui/page/content-card"
import { SectionHeader } from "@alter-ego/ui/page/section-header"
import { Badge } from "@alter-ego/ui/ui/badge"
import { cn } from "@alter-ego/ui/utils"
import { useTranslations } from "next-intl"

import { ClientLink, ContractLink } from "@/components/entity-link"
import { ContractRemainingLines } from "@/components/plan/contract-remaining"
import { contractRemaining } from "@/lib/engagements"
import { needAttention } from "@/lib/projections"

import type { ContractUnit } from "@/types"
import type { ComponentProps } from "react"

type LinesInput = ComponentProps<typeof ContractRemainingLines>

export interface ContractRow {
  id: string
  name: string
  clientId: string | undefined
  client: string
  /** The last month with days planned, "YYYY-MM", or null. */
  lastPlanned: string | null
  unit: ContractUnit | null | undefined
  /** What contractRemaining reads: the same input the two lines use. */
  input: Omit<LinesInput, "unit" | "id" | "today">
}

const GRID = "sm:grid sm:grid-cols-[minmax(0,1.3fr)_minmax(0,1.6fr)_10rem_6rem] sm:items-center sm:gap-x-6"

/** Spent, planned and still to plan of a contract's days; a marker where the budget ends once the plan goes past it. */
function BudgetBar({ spent, planned, budget }: { spent: number; planned: number; budget: number }) {
  const total = Math.max(budget, spent + planned) || 1
  const pct = (n: number) => `${Math.min(100, (n / total) * 100)}%`
  return (
    <div aria-hidden className="relative h-2.5 overflow-hidden rounded-full bg-muted">
      <div className="absolute inset-y-0 left-0 bg-primary" style={{ width: pct(spent) }} />
      <div className="absolute inset-y-0 bg-primary/40" style={{ left: pct(spent), width: pct(planned) }} />
      {spent + planned > budget + 0.005 && <div className="absolute inset-y-0 w-0.5 bg-danger" style={{ left: `min(${pct(budget)}, calc(100% - 2px))` }} />}
    </div>
  )
}

/** One row per active contract: its budget bar, #129's lines and the last month it is planned. */
export function ContractsSection({ rows, today }: { rows: ContractRow[]; today: string }) {
  const t = useTranslations()
  const remaining = rows.map((row) => contractRemaining({ ...row.input, today }))
  const attention = needAttention(remaining)
  const th = "text-[12.5px] font-medium text-muted-foreground"

  return (
    <section className="space-y-4">
      <SectionHeader
        title={t("projections.contracts.title")}
        actions={attention > 0 ? <Badge variant="danger">{t("projections.contracts.attention", { n: attention })}</Badge> : undefined}
      />
      {rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t("projections.contracts.empty")}</p>
      ) : (
        <ContentCard as="div" padding="none">
          <div aria-hidden className={cn(th, GRID, "border-b px-5 py-3 max-sm:hidden")}>
            <span>{t("projections.contracts.contract")}</span>
            <span>{t("projections.contracts.budget")}</span>
            <span>{t("projections.contracts.days")}</span>
            <span>{t("projections.contracts.last")}</span>
          </div>
          <ul>
            {rows.map((row, i) => {
              const r = remaining[i]
              return (
                <li key={row.id} className={cn(GRID, "flex flex-col gap-2 border-b border-hairline px-5 py-4 last:border-0 sm:py-3")}>
                  <div className="min-w-0">
                    <ContractLink id={row.id} className="block truncate font-medium pointer-coarse:my-0">{row.name}</ContractLink>
                    <ClientLink id={row.clientId} className="block truncate text-xs text-muted-foreground pointer-coarse:my-0">{row.client}</ClientLink>
                  </div>
                  {r.cap ? <BudgetBar spent={r.worked} planned={r.plannedAhead} budget={r.total} /> : <span aria-hidden className="max-sm:hidden" />}
                  <ContractRemainingLines unit={row.unit} {...row.input} today={today} />
                  <p className="text-xs text-muted-foreground sm:text-sm">
                    <span className="sm:hidden">
                      {row.lastPlanned ? t("projections.contracts.to", { month: formatYearMonth(row.lastPlanned, "MMM yyyy") }) : t("projections.contracts.nothing")}
                    </span>
                    <span className="max-sm:hidden">{row.lastPlanned ? formatYearMonth(row.lastPlanned, "MMM yyyy") : "–"}</span>
                  </p>
                </li>
              )
            })}
          </ul>
        </ContentCard>
      )}
      <p className="flex flex-wrap gap-x-4 gap-y-1 text-[12.5px] text-subtle-foreground">
        <span className="inline-flex items-center gap-1.5">
          <span aria-hidden className="size-[9px] rounded-[2px] bg-primary" />
          {t("projections.contracts.spent")}
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span aria-hidden className="size-[9px] rounded-[2px] bg-primary/40" />
          {t("projections.contracts.planned")}
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span aria-hidden className="size-[9px] rounded-[2px] bg-muted" />
          {t("projections.contracts.toPlan")}
        </span>
        <span>{t("projections.contracts.marker")}</span>
      </p>
    </section>
  )
}
