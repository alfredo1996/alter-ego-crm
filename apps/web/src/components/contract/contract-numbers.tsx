"use client"

import { decimal, eur } from "@alter-ego/kernel/currency"
import { formatYearMonth } from "@alter-ego/kernel/dates"
import { Button } from "@alter-ego/ui/ui/button"
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@alter-ego/ui/ui/table"
import { cn } from "@alter-ego/ui/utils"
import { ChevronDown, ChevronRight } from "lucide-react"
import Link from "next/link"
import { useTranslations } from "next-intl"
import { useState } from "react"

import { Section } from "@/components/contract/section"
import { marginPct } from "@/lib/assignment-plan"
import { inContractUnit } from "@/lib/engagements"
import { PLAN_HREF } from "@/lib/timecards"

import type { ContractFigures, ContractFiguresLine } from "@/lib/contract-page"

const DASH = "–"
// Tight: eight columns beside On This Page at 1280 px.
const CELL = "px-1 sm:px-1.5 text-right tabular-nums whitespace-nowrap"
/** A phone keeps days, invoiced and to invoice. */
const WIDE = "max-sm:hidden"

/** The table by quarter, each quarter opening its months, with a total. */
export function ContractNumbers({ figures, invoicing, openMonth, onMonth }: {
  figures: ContractFigures
  invoicing: boolean
  /** The month Day by Day has open: marked here, its quarter unfolded. */
  openMonth: string
  /** A month opens its days in Day by Day. */
  onMonth: (yearMonth: string) => void
}) {
  const t = useTranslations()
  const { quarters, currentMonth, unit, sum, sumHasPlan, sumFits, state } = figures
  const keyOf = (q: { year: number; quarter: number }) => `${q.year}-${q.quarter}`
  const quarterOf = (ym: string) => quarters.find((q) => q.months.some((m) => m.yearMonth === ym))
  const [open, setOpen] = useState<Set<string>>(() => {
    const now = quarterOf(currentMonth) ?? quarters[0]
    return new Set([now, quarterOf(openMonth)].filter((q) => !!q).map(keyOf))
  })
  // Picked in Day by Day's bar, a month's quarter unfolds; it can be folded again.
  const [seen, setSeen] = useState(openMonth)
  if (seen !== openMonth) {
    setSeen(openMonth)
    const q = quarterOf(openMonth)
    if (q) setOpen((s) => new Set([...s, keyOf(q)]))
  }
  const days = (n: number) => decimal(inContractUnit(n, unit))
  const money = (n: number) => (n === 0 ? DASH : eur(n))
  // The month being worked says so instead of an amount.
  const inProgress = (ym: string) => ym === currentMonth && (state === "active" || figures.current.logged > 0)

  // hasPlan false leaves a dash for the plan and what it is worth, worth false for the money only: see sumHasPlan and sumFits.
  const cells = (line: ContractFiguresLine, future: boolean, month?: string, hasPlan = true, worth = hasPlan) => {
    const planned = hasPlan ? days(line.planned) : DASH
    return (
      <>
        <TableCell className={cn(CELL, WIDE)}>{planned}</TableCell>
        <TableCell className={cn(CELL, WIDE)}>{future ? DASH : days(line.logged)}</TableCell>
        <TableCell className={cn(CELL, "sm:hidden")}>{`${future ? DASH : days(line.logged)}/${planned}`}</TableCell>
        <TableCell className={cn(CELL, WIDE)}>{worth ? money(line.value) : DASH}</TableCell>
        <TableCell className={cn(CELL, WIDE)}>{worth ? money(line.cost) : DASH}</TableCell>
        <TableCell className={cn(CELL, WIDE)}>
          {worth && line.value > 0 ? (
            <>
              {eur(line.margin)}
              <span className="block text-xs font-normal text-muted-foreground">{marginPct(line.margin, line.value)}%</span>
            </>
          ) : (
            DASH
          )}
        </TableCell>
        {invoicing && (
          <>
            <TableCell className={CELL}>{money(line.invoiced)}</TableCell>
            <TableCell className={CELL}>
              {month && inProgress(month) ? (
                <>
                  <span className="max-sm:hidden">{t("contractPage.numbers.inProgress")}</span>
                  <span className="sm:hidden">{t("contractPage.numbers.open")}</span>
                </>
              ) : (
                money(line.toInvoice)
              )}
            </TableCell>
          </>
        )}
      </>
    )
  }
  const head = (label: string, className?: string) => <TableHead scope="col" className={cn("px-1 text-right tracking-normal normal-case sm:px-1.5", className)}>{label}</TableHead>

  return (
    <Section
      id="numbers"
      title={t("contractPage.numbers.title")}
      description={
        <>
          {t("contractPage.numbers.desc")}
          {/* A phone drops the value columns this is about. */}
          {quarters.some((q) => q.months.some((m) => m.yearMonth >= currentMonth)) && (
            <span className="max-sm:hidden"> {t("contractPage.numbers.atPlan")}</span>
          )}
        </>
      }
      actions={
        <Button asChild variant="ghost" className="-mr-3 pointer-coarse:min-h-11">
          <Link href={PLAN_HREF}>{t("projections.edit")}</Link>
        </Button>
      }
    >
      <Table className="text-[13px]">
        <caption className="sr-only">{t("contractPage.numbers.caption")}</caption>
        <TableHeader>
          <TableRow>
            <TableHead scope="col" className="px-1 tracking-normal normal-case sm:px-1.5">{t("contractPage.numbers.month")}</TableHead>
            {head(t("contractPage.numbers.planned"), WIDE)}
            {head(t("contractPage.numbers.logged"), WIDE)}
            {head(t("contractPage.numbers.days"), "sm:hidden")}
            {head(t("contractPage.numbers.value"), WIDE)}
            {head(t("contractPage.numbers.collaborators"), WIDE)}
            {head(t("contractPage.numbers.margin"), WIDE)}
            {invoicing && head(t("contractPage.numbers.invoiced"))}
            {invoicing && head(t("contractPage.numbers.toInvoice"))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {quarters.flatMap((q) => {
            const key = keyOf(q)
            const on = open.has(key)
            const Icon = on ? ChevronDown : ChevronRight
            return [
              <TableRow key={key} className="font-semibold">
                <th scope="row" className="px-1 text-left">
                  <button
                    type="button"
                    aria-expanded={on}
                    className="flex min-h-9 items-center gap-1 whitespace-nowrap pointer-coarse:min-h-11"
                    onClick={() => setOpen((s) => new Set(on ? [...s].filter((k) => k !== key) : [...s, key]))}
                  >
                    <Icon aria-hidden className="size-4" />
                    {t("contracts.quarters.short", { q: q.quarter, year: q.year })}
                  </button>
                </th>
                {cells(q.sum, q.months[0].yearMonth > currentMonth, undefined, true, q.fits)}
              </TableRow>,
              ...(on
                ? q.months.map((m) => (
                    <TableRow key={m.yearMonth} className={cn(m.yearMonth === openMonth && "bg-area-soft")}>
                      <th scope="row" className="pr-1 pl-5 text-left font-normal whitespace-nowrap">
                        <a
                          href="#day"
                          aria-current={m.yearMonth === openMonth ? "true" : undefined}
                          className="inline-flex min-h-7 items-center underline underline-offset-4 pointer-coarse:min-h-11"
                          onClick={(e) => {
                            e.preventDefault()
                            onMonth(m.yearMonth)
                          }}
                        >
                          <span className="max-sm:hidden">{formatYearMonth(m.yearMonth, "MMMM")}</span>
                          <span className="sm:hidden">{formatYearMonth(m.yearMonth, "MMM")}</span>
                        </a>
                      </th>
                      {cells(m, m.yearMonth > currentMonth, m.yearMonth)}
                    </TableRow>
                  ))
                : []),
            ]
          })}
        </TableBody>
        <TableFooter>
          <TableRow>
            <th scope="row" className="px-1 py-2 text-left">{t("contractPage.numbers.total")}</th>
            {cells(sum, false, undefined, sumHasPlan, sumHasPlan && sumFits)}
          </TableRow>
        </TableFooter>
      </Table>
    </Section>
  )
}
