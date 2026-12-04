"use client"

import { formatYearMonth } from "@alter-ego/kernel/dates"
import { ContentCard } from "@alter-ego/ui/page/content-card"
import { SectionHeader } from "@alter-ego/ui/page/section-header"
import { SegmentedButtons } from "@alter-ego/ui/page/segmented-buttons"
import { StatCard, StatStrip } from "@alter-ego/ui/page/stat-card"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@alter-ego/ui/ui/table"
import { cn } from "@alter-ego/ui/utils"
import { useId, useMemo, useState } from "react"

import { CostsChart, shortMonths } from "@/components/cash-book/summary-charts"
import { COST_CATEGORY_LABELS, costsByMonth, round2, UNTAGGED } from "@/lib/cash-book"
import { eurCents } from "@/lib/invoices"

import type { CostsMonth } from "@/lib/cash-book"
import type { CompanyExpense, CompanyExpenseCategory, CompanyMovement } from "@/types"

type By = "category" | "centre"
const MONEY = "text-right tabular-nums whitespace-nowrap"
/** The first column stays put while the months scroll sideways on a phone. */
const STICKY = "sticky left-0 z-10 bg-card"

/**
 * The company's spending pace: every cost on its date, month by month, with the
 * average month and the fixed part; taxes and pay on a line apart. Shown only
 * when the period spans more than one month.
 */
export function CostsByMonthCard({
  data,
  from,
  to,
  accountId,
  today,
}: {
  data: { expenses: CompanyExpense[]; movements: CompanyMovement[] }
  from: string
  to: string
  accountId: string | null
  /** "yyyy-MM-dd". */
  today: string
}) {
  const id = useId()
  const [by, setBy] = useState<By>("category")
  const { months, average, running } = useMemo(() => costsByMonth(data, from, to, accountId, today), [data, from, to, accountId, today])
  if (from.slice(0, 7) === to.slice(0, 7) || months.length === 0) return null

  const labels = shortMonths(months.map((m) => m.ym))
  const head = months.map((m, i) => (m.ym === running?.ym ? `${labels[i]}*` : labels[i]))
  const avgNames = average ? shortMonths(average.yms) : []
  const avgDetail = average
    ? `the last ${average.yms.length === 1 ? "complete month" : `${average.yms.length} complete months`}, ${avgNames.length > 1 ? `${avgNames[0]}–${avgNames[avgNames.length - 1]}` : avgNames[0]}`
    : null

  // One row per category or cost centre, biggest total first.
  const get = (m: CostsMonth, key: string) => (by === "category" ? m.byCategory[key as CompanyExpenseCategory] : m.byCentre[key]) ?? 0
  const keys = [...new Set(months.flatMap((m) => Object.keys(by === "category" ? m.byCategory : m.byCentre)))]
  const total = (key: string) => round2(months.reduce((t, m) => t + get(m, key), 0))
  const rows = keys
    .map((key) => ({
      key,
      label: by === "category" ? COST_CATEGORY_LABELS[key as CompanyExpenseCategory] : key === UNTAGGED ? "No cost centre" : key,
      cells: months.map((m) => get(m, key)),
      total: total(key),
      avg: average ? ((by === "category" ? average.byCategory : average.byCentre) as Record<string, number>)[key] ?? 0 : null,
    }))
    .sort((a, b) => b.total - a.total || a.label.localeCompare(b.label))
  const closing = [
    { label: "Total Costs", cells: months.map((m) => m.total), avg: average?.total ?? null, strong: true },
    { label: "of which fixed", cells: months.map((m) => m.fixed), avg: average?.fixed ?? null, strong: false },
    { label: "of which one-off", cells: months.map((m) => m.oneOff), avg: average?.oneOff ?? null, strong: false },
  ].map((r) => ({ ...r, total: round2(r.cells.reduce((t, v) => t + v, 0)) }))
  const cell = (v: number) => (v === 0 ? "–" : eurCents(v))

  return (
    <ContentCard as="section" labelledBy={id} className="flex min-w-0 flex-col gap-4">
      <SectionHeader
        variant="card"
        id={id}
        title="Costs by Month"
        description="Every cost on its date, VAT included: paid from an account, with your personal card, or still owed. Taxes and pay sit apart."
        actions={
          <SegmentedButtons
            aria-label="Group costs by"
            value={by}
            onChange={setBy}
            options={[
              { value: "category", label: "By Category" },
              { value: "centre", label: "By Cost Centre" },
            ]}
          />
        }
      />
      {(average || running) && (
        <StatStrip aria-label="Costs figures" phone="grid">
          {average && <StatCard label="Average Month" value={eurCents(average.total)} detail={avgDetail} />}
          {running && (
            <StatCard
              label={`${formatYearMonth(running.ym, "MMMM")} So Far`}
              value={eurCents(running.total)}
              detail={`${running.day} of ${running.days} days`}
            />
          )}
          {average && <StatCard label="Fixed" value={eurCents(average.fixed)} detail="a month, recurring costs" />}
          {average && <StatCard label="One-off" value={eurCents(average.oneOff)} detail="a month, the rest" />}
        </StatStrip>
      )}
      <CostsChart months={months} average={average?.total ?? null} runningYm={running?.ym ?? null} />
      <Table className="text-xs sm:text-sm" aria-label={`Costs by month, by ${by === "category" ? "category" : "cost centre"}`}>
        <TableHeader>
          <TableRow>
            <TableHead className={STICKY}>{by === "category" ? "Category" : "Cost Centre"}</TableHead>
            {head.map((h) => (
              <TableHead key={h} className="text-right whitespace-nowrap">
                {h}
              </TableHead>
            ))}
            <TableHead className="text-right whitespace-nowrap">Total</TableHead>
            <TableHead className="text-right whitespace-nowrap">Avg 3 Months</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {[...rows.map((r) => ({ ...r, strong: false })), ...closing].map((r, i) => (
            <TableRow key={r.label} className={cn(r.strong && "border-t-2 font-medium", i >= rows.length && !r.strong && "text-muted-foreground")}>
              <TableCell className={cn(STICKY, "max-w-40 sm:max-w-none")}>{r.label}</TableCell>
              {r.cells.map((v, j) => (
                <TableCell key={months[j].ym} className={MONEY}>
                  {cell(v)}
                </TableCell>
              ))}
              <TableCell className={cn(MONEY, "font-medium")}>{eurCents(r.total)}</TableCell>
              <TableCell className={MONEY}>{r.avg === null ? "–" : cell(r.avg)}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      <p className="text-meta text-muted-foreground">
        {running && "* so far. "}Left out: shareholder loan repayments, deposits paid and held, and transfers.
      </p>
    </ContentCard>
  )
}
