"use client"

import { formatYearMonth } from "@alter-ego/kernel/dates"
import { ContentCard } from "@alter-ego/ui/page/content-card"
import { SegmentedButtons } from "@alter-ego/ui/page/segmented-buttons"
import { StatCard, StatStrip } from "@alter-ego/ui/page/stat-card"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@alter-ego/ui/ui/table"
import { cn } from "@alter-ego/ui/utils"
import { useTranslations } from "next-intl"
import { useId, useMemo, useState } from "react"

import { categoryText, centreText } from "@/components/cash-book/cash-words"
import { CostsChart, shortMonths } from "@/components/cash-book/summary-charts"
import { costsByMonth, round2 } from "@/lib/cash-book"
import { eurCents } from "@/lib/invoices"

import type { CostsMonth } from "@/lib/cash-book"
import type { CompanyAccount, CompanyExpense, CompanyExpenseCategory, CompanyMovement } from "@/types"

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
  accounts,
  from,
  to,
  accountId,
  today,
}: {
  data: { expenses: CompanyExpense[]; movements: CompanyMovement[] }
  accounts: CompanyAccount[]
  from: string
  to: string
  accountId: string | null
  /** "yyyy-MM-dd". */
  today: string
}) {
  const t = useTranslations()
  const id = useId()
  const [by, setBy] = useState<By>("category")
  const { months, average, running } = useMemo(() => costsByMonth({ ...data, accounts }, from, to, accountId, today), [data, accounts, from, to, accountId, today])
  if (from.slice(0, 7) === to.slice(0, 7) || months.length === 0) return null

  const labels = shortMonths(months.map((m) => m.ym))
  const head = months.map((m, i) => (m.ym === running?.ym ? `${labels[i]}*` : labels[i]))
  const avgNames = average ? shortMonths(average.yms) : []
  const avgDetail = average
    ? t("cashBook.byMonth.avgDetail", { n: average.yms.length, names: avgNames.length > 1 ? `${avgNames[0]}–${avgNames[avgNames.length - 1]}` : avgNames[0] })
    : null

  // One row per category or cost centre, biggest total first.
  const get = (m: CostsMonth, key: string) => (by === "category" ? m.byCategory[key as CompanyExpenseCategory] : m.byCentre[key]) ?? 0
  const keys = [...new Set(months.flatMap((m) => Object.keys(by === "category" ? m.byCategory : m.byCentre)))]
  const total = (key: string) => round2(months.reduce((t, m) => t + get(m, key), 0))
  const rows = keys
    .map((key) => ({
      key,
      label: by === "category" ? categoryText(t, key as CompanyExpenseCategory) : centreText(t, key),
      cells: months.map((m) => get(m, key)),
      total: total(key),
      avg: average ? ((by === "category" ? average.byCategory : average.byCentre) as Record<string, number>)[key] ?? 0 : null,
    }))
    .sort((a, b) => b.total - a.total || a.label.localeCompare(b.label))
  const closing = [
    { label: t("cashBook.byMonth.totalCosts"), cells: months.map((m) => m.total), avg: average?.total ?? null, strong: true },
    { label: t("cashBook.byMonth.fixedRow"), cells: months.map((m) => m.fixed), avg: average?.fixed ?? null, strong: false },
    { label: t("cashBook.byMonth.oneOffRow"), cells: months.map((m) => m.oneOff), avg: average?.oneOff ?? null, strong: false },
  ].map((r) => ({ ...r, total: round2(r.cells.reduce((t, v) => t + v, 0)) }))
  const cell = (v: number) => (v === 0 ? "–" : eurCents(v))
  const avgHead = t("cashBook.byMonth.avgHead", { n: average?.yms.length ?? 3 })
  // The running month's column is shaded, the Total column has a rule on its left, zeros are muted.
  const SO = "bg-muted/40"
  const RULE = "border-l border-hairline"

  return (
    <ContentCard as="section" labelledBy={id} className="flex min-w-0 flex-col gap-4">
      {/* Title and description on the left, the toggle on the right; stacked on a phone. */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0 space-y-1">
          <h2 id={id} className="text-[17px] font-semibold tracking-tight">
            {t("cashBook.byMonth.title")}
          </h2>
          <p className="text-meta text-muted-foreground">{t("cashBook.byMonth.description")}</p>
        </div>
        <SegmentedButtons
          aria-label={t("cashBook.byMonth.groupBy")}
          value={by}
          onChange={setBy}
          options={[
            { value: "category", label: t("cashBook.byMonth.byCategory") },
            { value: "centre", label: t("cashBook.byMonth.byCentre") },
          ]}
        />
      </div>
      {(average || running) && (
        <StatStrip aria-label={t("cashBook.byMonth.figures")} phone="grid">
          {average && <StatCard label={t("cashBook.byMonth.average")} value={eurCents(average.total)} detail={avgDetail} />}
          {running && (
            <StatCard
              label={t("cashBook.byMonth.soFarLabel", { month: formatYearMonth(running.ym, "MMMM") })}
              value={eurCents(running.total)}
              detail={t("cashBook.byMonth.dayOf", { day: running.day, days: running.days })}
            />
          )}
          {average && <StatCard label={t("cashBook.byMonth.fixed")} value={eurCents(average.fixed)} detail={t("cashBook.byMonth.fixedDetail")} />}
          {average && <StatCard label={t("cashBook.byMonth.oneOff")} value={eurCents(average.oneOff)} detail={t("cashBook.byMonth.oneOffDetail")} />}
        </StatStrip>
      )}
      <CostsChart months={months} average={average?.total ?? null} averageMonths={average?.yms.length ?? 0} runningYm={running?.ym ?? null} />
      <Table className="text-xs sm:text-sm" aria-label={t(by === "category" ? "cashBook.byMonth.tableByCategory" : "cashBook.byMonth.tableByCentre")}>
        <TableHeader>
          <TableRow>
            <TableHead className={STICKY}>{t(by === "category" ? "cashBook.byMonth.category" : "cashBook.byMonth.centre")}</TableHead>
            {head.map((h, i) => (
              <TableHead key={h} className={cn("text-right whitespace-nowrap", months[i].ym === running?.ym && SO)}>
                {h}
              </TableHead>
            ))}
            <TableHead className={cn("text-right whitespace-nowrap", RULE)}>{t("cashBook.byMonth.total")}</TableHead>
            <TableHead className="text-right whitespace-nowrap">{avgHead}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {[...rows.map((r) => ({ ...r, strong: false })), ...closing].map((r, i) => (
            <TableRow key={r.label} className={cn(r.strong && "border-t-2 font-medium", i >= rows.length && !r.strong && "text-muted-foreground")}>
              <TableCell className={cn(STICKY, "max-w-40 sm:max-w-none")}>{r.label}</TableCell>
              {r.cells.map((v, j) => (
                <TableCell key={months[j].ym} className={cn(MONEY, v === 0 && "text-muted-foreground", months[j].ym === running?.ym && SO)}>
                  {cell(v)}
                </TableCell>
              ))}
              <TableCell className={cn(MONEY, RULE, "font-medium")}>{eurCents(r.total)}</TableCell>
              <TableCell className={cn(MONEY, r.avg === null && "text-muted-foreground")}>{r.avg === null ? "–" : cell(r.avg)}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      <p className="text-meta text-muted-foreground">
        {running && `${t("cashBook.byMonth.soFar")} `}
        {t("cashBook.byMonth.leftOut")}
      </p>
    </ContentCard>
  )
}
