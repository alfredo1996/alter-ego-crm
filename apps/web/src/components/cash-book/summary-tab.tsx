"use client"

import { percent } from "@alter-ego/kernel/currency"
import { formatYearMonth, isoDate, parseYearMonth } from "@alter-ego/kernel/dates"
import { ContentCard } from "@alter-ego/ui/page/content-card"
import { DataTableCard } from "@alter-ego/ui/page/data-table-card"
import { SectionHeader } from "@alter-ego/ui/page/section-header"
import { SignedAmount } from "@alter-ego/ui/page/signed-amount"
import { StatCard, StatStrip } from "@alter-ego/ui/page/stat-card"
import { Button } from "@alter-ego/ui/ui/button"
import { Input } from "@alter-ego/ui/ui/input"
import { Label } from "@alter-ego/ui/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@alter-ego/ui/ui/select"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@alter-ego/ui/ui/table"
import { cn } from "@alter-ego/ui/utils"
import { addMonths, format } from "date-fns"
import { ChevronRight } from "lucide-react"
import { useTranslations } from "next-intl"
import { useId, useState } from "react"

import { CostsByMonthCard } from "@/components/cash-book/costs-by-month-card"
import { IN_TONE, OUT_TONE } from "@/components/cash-book/movements-tab"
import { BalancesChart, InOutChart, seriesOf, shortMonths } from "@/components/cash-book/summary-charts"
import { dayLabel, monthEnd, monthEnds, round2 } from "@/lib/cash-book"
import { cashFlowSummary } from "@/lib/cash-flow-summary"
import { categoryText, centreText, rowTypeText } from "@/lib/cash-words"
import { eurCents } from "@/lib/invoices"

import type { BalancePoint } from "@/components/cash-book/summary-charts"
import type { CashRow } from "@/lib/cash-book"
import type { FlowGroup } from "@/lib/cash-flow-summary"
import type { CompanyAccount, CompanyExpense, CompanyLoan, CompanyMovement, Invoice } from "@/types"
import type { ReactNode } from "react"

type Period = "this_month" | "month" | "this_year" | "year" | "range"
const PERIODS = [
  { value: "this_month", label: "cashBook.summary.period.thisMonth" },
  { value: "month", label: "cashBook.summary.period.month" },
  { value: "this_year", label: "cashBook.summary.period.thisYear" },
  { value: "year", label: "cashBook.summary.period.year" },
  { value: "range", label: "cashBook.summary.period.range" },
] as const satisfies { value: Period; label: string }[]
const MONEY = "text-right tabular-nums whitespace-nowrap"
const share = (n: number) => (n > 0 && n < 0.005 ? "<1%" : percent(n))
const sumOf = (balances: Map<string, number | null>) => round2([...balances.values()].reduce<number>((t, v) => t + (v ?? 0), 0))
const shift = (ym: string, months: number) => format(addMonths(parseYearMonth(ym), months), "yyyy-MM")

/**
 * The company's cash flow at a glance: what came in and went out, month by
 * month, where it went, where it came from, how it was paid and how the
 * balances moved, then the year month by month (the old Months tab, CashBook.dc
 * has five views). Every figure is the Movements and Cost Centres tabs' own. No
 * tax figure: an F24 paid is money out like any other.
 */
export function SummaryTab({
  accounts,
  counted,
  data,
  today,
  ym,
  onMonth,
  onShowMonth,
  accountId,
}: {
  accounts: CompanyAccount[]
  /** Rows that reach a balance (splitRows). */
  counted: CashRow[]
  data: { invoices: Invoice[]; expenses: CompanyExpense[]; loans: CompanyLoan[]; movements: CompanyMovement[] }
  /** "yyyy-MM-dd". */
  today: string
  /** The page's month: A Month shows it, so the arrows above move it. */
  ym: string
  onMonth: (ym: string) => void
  /** A month opened from the Months card: its Movements. */
  onShowMonth: (ym: string) => void
  /** One account, or null for every account. */
  accountId: string | null
}) {
  const t = useTranslations()
  const balanceCell = (v: number | null | undefined) => (v === null || v === undefined ? t("cashBook.summary.notOpen") : eurCents(v))
  const thisMonth = today.slice(0, 7)
  const thisYear = today.slice(0, 4)
  // As the Export dialog: from the book's first month (or the page's, if earlier) to this one,
  // or to the page's month if the arrows went past it, so the select always names it.
  const first = [...accounts.map((a) => isoDate(a.openingDate).slice(0, 7)), ...counted.map((r) => r.day.slice(0, 7)), ym].sort()[0]
  const months: string[] = []
  for (let m = [thisMonth, ym].sort()[1]; m >= first && months.length < 240; m = shift(m, -1)) months.push(m)
  const years = [...new Set(months.map((m) => m.slice(0, 4)))]

  const [mode, setMode] = useState<"month" | "year" | "range">("month")
  const [year, setYear] = useState(ym.slice(0, 4))
  const [from, setFrom] = useState(`${thisMonth}-01`)
  const [to, setTo] = useState(today)
  // The arrows above the tabs move the page's month: the Summary follows them into A Month, never ignores them.
  const [shownYm, setShownYm] = useState(ym)
  if (ym !== shownYm) {
    setShownYm(ym)
    setMode("month")
  }
  const period: Period =
    mode === "month" ? (ym === thisMonth ? "this_month" : "month") : mode === "year" ? (year === thisYear ? "this_year" : "year") : "range"
  const choose = (p: Period) => {
    // "A Month" from this month opens on the last one, as the Export dialog does; "A Year" likewise.
    if (p === "this_month") onMonth(thisMonth)
    if (p === "month" && ym === thisMonth) onMonth(months.find((m) => m < thisMonth) ?? thisMonth)
    if (p === "this_year") setYear(thisYear)
    if (p === "year" && year === thisYear) setYear(years.find((y) => y < thisYear) ?? thisYear)
    setMode(p === "this_month" || p === "month" ? "month" : p === "range" ? "range" : "year")
  }

  const range =
    mode === "month"
      ? { from: `${ym}-01`, to: monthEnd(ym) }
      : mode === "year"
        ? { from: `${year}-01-01`, to: `${year}-12-31` }
        : { from, to }
  const valid = Boolean(range.from && range.to && range.from <= range.to)
  const s = valid
    ? cashFlowSummary({ accounts, counted, ...data }, { ...range, accountId }, today, {
        rowType: (r) => rowTypeText(t, r),
        supplierType: (refund, category) => t(refund ? "cashBook.summary.supplierRefund" : "cashBook.summary.supplierInvoice", { category: categoryText(t, category) }),
      })
    : null
  const accountName = accounts.find((a) => a.id === accountId)?.name ?? null
  const scope = accountId === null ? accounts : accounts.filter((a) => a.id === accountId)
  // Colour follows the account, never its place in the filter.
  const series = scope.map((a) => ({ id: a.id, name: a.name, series: seriesOf(accounts.indexOf(a)) }))
  const name = (id: string) => accounts.find((a) => a.id === id)?.name ?? t("cashBook.summary.unknownAccount")
  const soFar = range.to >= today && range.from <= today
  const monthName = (m: string) => `${formatYearMonth(m)}${m === thisMonth ? ` ${t("cashBook.summary.soFar")}` : ""}`
  const short = shortMonths((s?.months ?? []).map((m) => m.ym))
  const points: BalancePoint[] = s?.start
    ? [
        { key: "start", label: t("cashBook.summary.start"), name: t("cashBook.summary.startOn", { date: dayLabel(s.start.day) }), ends: s.start.balances },
        ...s.months.map((m, i) => ({
          key: m.ym,
          label: short[i],
          // A range ending mid-month: the balance is that day's, and says so.
          name: range.to < monthEnd(m.ym) ? t("cashBook.summary.endOn", { date: dayLabel(range.to) }) : t("cashBook.summary.endOf", { month: monthName(m.ym) }),
          ends: m.ends,
        })),
      ]
    : []

  const net =
    s && s.net > 0
      ? t("cashBook.summary.netIn", { amount: eurCents(s.net) })
      : s && s.net < 0
        ? t("cashBook.summary.netOut", { amount: eurCents(-s.net) })
        : t("cashBook.summary.netEven")

  return (
    <div className="flex flex-col gap-5 sm:gap-6">
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-end gap-3">
          <Field label={t("cashBook.summary.periodLabel")} id="summary-period">
            <Select value={period} onValueChange={(p) => p && choose(p as Period)}>
              <SelectTrigger id="summary-period" className="h-11 w-full text-sm sm:w-64">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {PERIODS.map((p) => (
                  <SelectItem key={p.value} value={p.value}>
                    {p.value === "this_month" ? t(p.label, { when: formatYearMonth(thisMonth) }) : p.value === "this_year" ? t(p.label, { when: thisYear }) : t(p.label, { when: "" })}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          {period === "month" && (
            <Field label={t("cashBook.summary.month")} id="summary-month">
              <Select value={ym} onValueChange={(m) => m && onMonth(m)}>
                <SelectTrigger id="summary-month" className="h-11 w-full text-sm sm:w-48">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {months.map((m) => (
                    <SelectItem key={m} value={m}>
                      {formatYearMonth(m)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
          )}
          {period === "year" && (
            <Field label={t("cashBook.summary.yearLabel")} id="summary-year">
              <Select value={year} onValueChange={(y) => y && setYear(y)}>
                <SelectTrigger id="summary-year" className="h-11 w-full text-sm sm:w-32">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {years.map((y) => (
                    <SelectItem key={y} value={y}>
                      {y}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
          )}
          {period === "range" && (
            <>
              <Field label={t("cashBook.summary.from")} id="summary-from">
                <Input id="summary-from" type="date" className="h-11" value={from} onChange={(e) => setFrom(e.target.value)} />
              </Field>
              <Field label={t("cashBook.summary.to")} id="summary-to">
                <Input id="summary-to" type="date" className="h-11" value={to} onChange={(e) => setTo(e.target.value)} />
              </Field>
            </>
          )}
        </div>
        {s ? (
          <p className="text-meta text-subtle-foreground">
            {t("cashBook.summary.scope", { scope: accountName ?? t("cashBook.summary.everyAccount"), from: dayLabel(range.from), to: dayLabel(range.to), soFar: soFar ? ` ${t("cashBook.summary.soFar")}` : "" })}
          </p>
        ) : (
          <p role="status" className="text-sm text-muted-foreground">
            {t("cashBook.summary.pickDates")}
          </p>
        )}
      </div>

      {s &&
        (s.months.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            {range.from > today
              ? t("cashBook.summary.notStarted")
              : t("cashBook.summary.noAccount", { from: dayLabel(range.from), to: dayLabel(range.to) })}
          </p>
        ) : (
          <>
            <StatStrip aria-label={t("cashBook.summary.totals")}>
              <StatCard
                label={t("cashBook.summary.moneyIn")}
                value={<SignedAmount amount={s.in} kind="in" format={eurCents} className="font-semibold" />}
                detail={accountName ? t("cashBook.summary.inOne", { account: accountName }) : t("cashBook.summary.inAll")}
              />
              <StatCard
                label={t("cashBook.summary.moneyOut")}
                value={<SignedAmount amount={s.out} kind="out" format={eurCents} className="font-semibold" />}
                detail={accountName ? t("cashBook.summary.outOne", { account: accountName }) : t("cashBook.summary.outAll")}
              />
              <StatCard label={t("cashBook.summary.net")} value={<SignedAmount amount={s.net} format={eurCents} className="font-semibold" />} detail={net} />
              {s.transfers !== 0 && (
                <StatCard
                  label={t("cashBook.summary.transfers")}
                  value={<span className="text-muted-foreground">{eurCents(s.transfers)}</span>}
                  detail={t(s.transfers > 0 ? "cashBook.summary.transfersIn" : "cashBook.summary.transfersOut")}
                />
              )}
            </StatStrip>

            <ChartCard
              title={t("cashBook.summary.byMonth")}
              chart={<InOutChart months={s.months} />}
              table={
                // Smaller type, and a first column that wraps, on a phone: the Net column sat out of view in the table's scroll.
                <Table className="text-xs sm:text-sm">
                  <TableHeader>
                    <TableRow>
                      <TableHead>{t("cashBook.summary.month")}</TableHead>
                      <TableHead className="text-right">{t("cashBook.summary.in")}</TableHead>
                      <TableHead className="text-right">{t("cashBook.summary.out")}</TableHead>
                      <TableHead className="text-right">{t("cashBook.summary.net")}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {s.months.map((m) => (
                      <TableRow key={m.ym}>
                        <TableCell className="sm:whitespace-nowrap">{monthName(m.ym)}</TableCell>
                        <TableCell className={cn(MONEY, m.in > 0 && IN_TONE)}>{eurCents(m.in)}</TableCell>
                        <TableCell className={cn(MONEY, m.out > 0 && OUT_TONE)}>{eurCents(m.out)}</TableCell>
                        <TableCell className={MONEY}>
                          <SignedAmount amount={m.net} format={eurCents} className="font-normal" />
                        </TableCell>
                      </TableRow>
                    ))}
                    <TableRow className="font-medium">
                      <TableCell>{t("cashBook.summary.total")}</TableCell>
                      <TableCell className={cn(MONEY, s.in > 0 && IN_TONE)}>{eurCents(s.in)}</TableCell>
                      <TableCell className={cn(MONEY, s.out > 0 && OUT_TONE)}>{eurCents(s.out)}</TableCell>
                      <TableCell className={MONEY}>
                        <SignedAmount amount={s.net} format={eurCents} />
                      </TableCell>
                    </TableRow>
                  </TableBody>
                </Table>
              }
            />

            <CostsByMonthCard data={data} accounts={accounts} from={range.from} to={range.to} accountId={accountId} today={today} />

            <ChartCard
              title={t("cashBook.summary.balances")}
              chart={<BalancesChart points={points} accounts={series} />}
              table={
                <Table className="text-xs sm:text-sm">
                  <TableHeader>
                    <TableRow>
                      <TableHead>{t("cashBook.summary.day")}</TableHead>
                      {scope.map((a) => (
                        <TableHead key={a.id} className="text-right">
                          {a.name}
                        </TableHead>
                      ))}
                      {scope.length > 1 && <TableHead className="text-right">{t("cashBook.summary.total")}</TableHead>}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {points.map((p) => (
                      <TableRow key={p.key}>
                        <TableCell className="sm:whitespace-nowrap">{p.name}</TableCell>
                        {scope.map((a) => (
                          <TableCell key={a.id} className={MONEY}>
                            {balanceCell(p.ends.get(a.id))}
                          </TableCell>
                        ))}
                        {scope.length > 1 && <TableCell className={cn(MONEY, "font-medium")}>{eurCents(sumOf(p.ends))}</TableCell>}
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              }
            />

            <div className="grid gap-5 lg:grid-cols-2">
              <Section title={t("cashBook.summary.went")}>
                <Groups groups={s.spending} empty={t("cashBook.summary.nothingOut")} bar="bg-money-out" />
                {s.depositsOut.length > 0 && (
                  <Apart title={t("cashBook.summary.depositsApart")} help={t("cashBook.summary.depositsOutHelp")}>
                    <Groups groups={s.depositsOut} bar="bg-border-strong" />
                  </Apart>
                )}
                <TotalLine label={t("cashBook.summary.moneyOut")} value={s.out} />
              </Section>

              <Section title={t("cashBook.summary.came")}>
                <Groups groups={s.income} empty={t("cashBook.summary.nothingIn")} bar="bg-money-in" />
                {s.depositsIn.length > 0 && (
                  <Apart title={t("cashBook.summary.depositsApart")} help={t("cashBook.summary.depositsInHelp")}>
                    <Groups groups={s.depositsIn} bar="bg-border-strong" />
                  </Apart>
                )}
                <TotalLine label={t("cashBook.summary.moneyIn")} value={s.in} />
              </Section>

              <Section title={t("cashBook.summary.paid")}>
                <h3 className="text-meta font-medium text-subtle-foreground">{t("cashBook.summary.moved")}</h3>
                {s.byAccount.length === 0 ? (
                  <p className="text-sm text-muted-foreground">{t("cashBook.summary.noneLeft")}</p>
                ) : (
                  <ul className="space-y-2 text-sm">
                    {s.byAccount.map((a) => (
                      <li key={a.accountId}>
                        <Line label={t("cashBook.summary.outOf", { name: name(a.accountId) })} value={eurCents(a.out)} />
                        {a.transfersOut > 0 && (
                          <p className="text-meta text-muted-foreground">{t("cashBook.summary.alsoMoved", { amount: eurCents(a.transfersOut) })}</p>
                        )}
                        {a.transfersIn > 0 && (
                          <p className="text-meta text-muted-foreground">{t("cashBook.summary.received", { amount: eurCents(a.transfersIn) })}</p>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
                <h3 className="border-t border-hairline pt-3 text-meta font-medium text-subtle-foreground">{t("cashBook.summary.movedNone")}</h3>
                {s.offBank ? (
                  <ul className="space-y-2 text-sm">
                    <li>
                      <Line label={t("cashBook.summary.card")} value={eurCents(s.offBank.ownerCard.amount)} />
                      <p className="text-meta text-muted-foreground">
                        {s.offBank.ownerCard.count === 0
                          ? t("cashBook.summary.cardNone")
                          : t("cashBook.summary.cardSome", { n: s.offBank.ownerCard.count })}
                      </p>
                    </li>
                    <li>
                      <Line label={t("cashBook.summary.supplierOwed")} value={eurCents(s.offBank.supplierOwed.amount)} />
                      <p className="text-meta text-muted-foreground">
                        {s.offBank.supplierOwed.count === 0
                          ? t("cashBook.summary.supplierAllPaid")
                          : t("cashBook.summary.supplierStillOwed", {
                              n: s.offBank.supplierOwed.count,
                              when: range.to >= today ? t("cashBook.summary.whenToday") : t("cashBook.summary.whenOn", { date: dayLabel(range.to) }),
                            })}
                      </p>
                    </li>
                    {s.offBank.noAccount.count > 0 && (
                      <li>
                        <Line label={t("cashBook.summary.noAccountLabel")} value={eurCents(s.offBank.noAccount.amount)} />
                        <p className="text-meta text-muted-foreground">
                          {t("cashBook.summary.noAccountText", { n: s.offBank.noAccount.count })}
                        </p>
                      </li>
                    )}
                  </ul>
                ) : (
                  <p className="text-sm text-muted-foreground">
                    {t("cashBook.summary.offBankHint")}
                  </p>
                )}
              </Section>

              <Section title={t("cashBook.summary.byCentre")}>
                {s.costCentres.length === 0 ? (
                  <p className="text-sm text-muted-foreground">{t("cashBook.summary.nothingOut")}</p>
                ) : (
                  <Groups
                    groups={s.costCentres.map((c) => ({ label: centreText(t, c.name), amount: c.amount, share: c.share, count: null }))}
                    bar="bg-money-out"
                  />
                )}
              </Section>
            </div>

            <Section title={t("cashBook.summary.biggest")}>
              {s.topCosts.length === 0 ? (
                <p className="text-sm text-muted-foreground">{t("cashBook.summary.noCost")}</p>
              ) : (
                <ol className="divide-y divide-hairline text-sm">
                  {s.topCosts.map((p) => (
                    <li key={p.name} className="py-2 first:pt-0 last:pb-0">
                      <Line label={t("cashBook.summary.topLine", { name: p.name, n: p.count })} value={eurCents(p.amount)} />
                    </li>
                  ))}
                </ol>
              )}
            </Section>
          </>
        ))}

      {/* The year the period ends in, as the totals above: A Year's own, a range's last day's, the page month's. */}
      <MonthsCard
        accounts={accounts}
        counted={counted}
        year={Number((range.to || ym).slice(0, 4))}
        today={today}
        accountId={accountId}
        onMonth={onShowMonth}
      />

      {/* The help each card used to carry, in one place: the cards keep only their figures. */}
      <details className="group rounded-xl border border-hairline bg-sidebar px-[18px] py-1 text-sm sm:px-[22px]">
        <summary className="-mx-1 flex min-h-11 cursor-pointer list-none items-center gap-1.5 rounded-md px-1 font-medium text-subtle-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none [&::-webkit-details-marker]:hidden">
          <ChevronRight aria-hidden className="size-4 transition-transform group-open:rotate-90 motion-reduce:transition-none" />
          {t("cashBook.summary.how")}
        </summary>
        <ul className="flex max-w-[68ch] list-disc flex-col gap-1.5 pb-3.5 pl-5 text-subtle-foreground">
          <li>{t("cashBook.summary.help.inOut")}</li>
          <li>{t("cashBook.summary.help.taxes")}</li>
          <li>{t("cashBook.summary.help.byMonth")}</li>
          <li>{t("cashBook.summary.help.balances")}</li>
          <li>{t("cashBook.summary.help.flows")}</li>
          <li>{t("cashBook.summary.help.paid")}</li>
          <li>{t("cashBook.summary.help.centres", { untagged: t("accounting.untagged") })}</li>
          <li>{t("cashBook.summary.help.biggest")}</li>
          <li>{t("cashBook.summary.help.months")}</li>
        </ul>
      </details>
    </div>
  )
}

function Field({ label, id, children }: { label: string; id: string; children: ReactNode }) {
  return (
    <div className="w-full space-y-2 sm:w-auto">
      <Label htmlFor={id}>{label}</Label>
      {children}
    </div>
  )
}

/** A card of figures: its title names the region. */
function Section({ title, children }: { title: string; children: ReactNode }) {
  const id = useId()
  return (
    <ContentCard as="section" labelledBy={id} className="flex min-w-0 flex-col gap-3">
      <SectionHeader variant="card" id={id} title={title} />
      {children}
    </ContentCard>
  )
}

/** A chart with its figures one click away, as a table. */
function ChartCard({ title, chart, table }: { title: string; chart: ReactNode; table: ReactNode }) {
  const t = useTranslations()
  const id = useId()
  const [asTable, setAsTable] = useState(false)
  return (
    <ContentCard as="section" labelledBy={id} className="flex min-w-0 flex-col gap-4">
      <SectionHeader
        variant="card"
        id={id}
        title={title}
        actions={
          <Button variant="outline" size="sm" onClick={() => setAsTable(!asTable)}>
            {t(asTable ? "cashBook.summary.showChart" : "cashBook.summary.showTable")}
          </Button>
        }
      />
      {asTable ? table : chart}
    </ContentCard>
  )
}

function Groups({ groups, empty, bar }: { groups: (Omit<FlowGroup, "count"> & { count: number | null })[]; empty?: string; bar: string }) {
  const t = useTranslations()
  if (groups.length === 0) return <p className="text-sm text-muted-foreground">{empty}</p>
  return (
    <ul className="space-y-2">
      {groups.map((g) => (
        <li key={g.label} className="text-sm">
          <Line
            label={
              <>
                {g.label}
                {g.count !== null && <span className="text-muted-foreground"> · {t("cashBook.summary.rows", { n: g.count })}</span>}
              </>
            }
            value={
              <>
                {eurCents(g.amount)} <span className="inline-block w-9 text-muted-foreground">{share(g.share)}</span>
              </>
            }
          />
          <div aria-hidden className="mt-1.5 h-1.5 rounded-[3px] bg-muted">
            <div className={cn("h-full rounded-[3px]", bar)} style={{ width: `${Math.max(0, Math.min(100, g.share * 100))}%` }} />
          </div>
        </li>
      ))}
    </ul>
  )
}

function Line({ label, value }: { label: ReactNode; value: ReactNode }) {
  return (
    <div className="flex justify-between gap-3">
      <span className="min-w-0 [overflow-wrap:anywhere]">{label}</span>
      <span className="shrink-0 text-right tabular-nums">{value}</span>
    </div>
  )
}

function Apart({ title, help, children }: { title: string; help: string; children: ReactNode }) {
  return (
    <div className="space-y-2 border-t border-hairline pt-3">
      <h3 className="text-meta font-medium text-subtle-foreground">{title}</h3>
      <p className="text-meta text-muted-foreground">{help}</p>
      {children}
    </div>
  )
}

function TotalLine({ label, value }: { label: string; value: number }) {
  return (
    <div className="mt-auto border-t pt-2.5 text-sm font-medium">
      <Line label={label} value={eurCents(value)} />
    </div>
  )
}

/** The Verifica sheet, the old Months tab: each month of the year's In, Out, Net and every account's end balance. */
function MonthsCard({
  accounts,
  counted,
  year,
  today,
  accountId,
  onMonth,
}: {
  accounts: CompanyAccount[]
  counted: CashRow[]
  year: number
  today: string
  accountId: string | null
  onMonth: (ym: string) => void
}) {
  const t = useTranslations()
  const id = useId()
  const scope = accountId === null ? accounts : accounts.filter((a) => a.id === accountId)
  const months = monthEnds(accounts, counted, year, today.slice(0, 7), accountId)
  // This month has not ended: its balances are today's.
  const monthName = (ym: string) => `${formatYearMonth(ym, "MMMM")}${ym === today.slice(0, 7) ? ` ${t("cashBook.summary.soFar")}` : ""}`
  const endDay = (ym: string) => dayLabel(ym === today.slice(0, 7) ? today : monthEnd(ym)).slice(0, 5)
  return (
    <DataTableCard role="region" aria-labelledby={id}>
      <SectionHeader
        variant="card"
        id={id}
        title={t("cashBook.summary.months")}
        description={t("cashBook.summary.monthsHint", { year })}
        className="px-[18px] py-3.5 sm:px-[22px]"
      />
      {months.length === 0 ? (
        <p className="border-t border-hairline px-[18px] py-4 text-sm text-muted-foreground sm:px-[22px]">
          {t("cashBook.summary.noMonth", { year })}
        </p>
      ) : (
        <>
          {/* A phone gets one row per month that names every balance: the balances, which the check is about, never go off screen. */}
          <ul className="divide-y divide-hairline border-t border-hairline sm:hidden">
            {months.map((m) => (
              <li key={m.ym}>
                <button
                  type="button"
                  className="flex w-full flex-col gap-1 px-[18px] py-3 text-left text-sm transition-colors hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring motion-reduce:transition-none"
                  onClick={() => onMonth(m.ym)}
                >
                  <span className="flex justify-between gap-3 font-medium">
                    <span>{monthName(m.ym)}</span>
                    <span className="tabular-nums">
                      {t("cashBook.summary.net")} <SignedAmount amount={m.net} format={eurCents} />
                    </span>
                  </span>
                  <span className="block text-meta text-muted-foreground tabular-nums">
                    {t("cashBook.summary.inOutLine", { in: eurCents(m.in), out: eurCents(m.out) })}
                  </span>
                  {scope.map((a) => {
                    const end = m.ends.get(a.id)
                    return (
                      <span key={a.id} className="flex justify-between gap-3 text-subtle-foreground">
                        <span className="min-w-0">
                          {a.name}, {endDay(m.ym)}
                        </span>
                        <span className="shrink-0 tabular-nums">{end === null || end === undefined ? t("cashBook.summary.notOpen") : eurCents(end)}</span>
                      </span>
                    )
                  })}
                  {scope.length > 1 && (
                    <span className="flex justify-between gap-3 border-t border-hairline pt-1 font-medium">
                      <span>{t("cashBook.summary.total")}</span>
                      <span className="tabular-nums">{eurCents(m.total)}</span>
                    </span>
                  )}
                </button>
              </li>
            ))}
          </ul>
          <Table className="max-sm:hidden">
            <TableHeader>
              <TableRow className="border-t border-t-hairline">
                <TableHead>{t("cashBook.summary.month")}</TableHead>
                <TableHead className="text-right">{t("cashBook.summary.in")}</TableHead>
                <TableHead className="text-right">{t("cashBook.summary.out")}</TableHead>
                <TableHead className="text-right">{t("cashBook.summary.net")}</TableHead>
                {scope.map((a) => (
                  <TableHead key={a.id} className="text-right">
                    {a.name}
                  </TableHead>
                ))}
                {scope.length > 1 && <TableHead className="text-right">{t("cashBook.summary.total")}</TableHead>}
              </TableRow>
            </TableHeader>
            <TableBody>
              {months.map((m) => (
                <TableRow key={m.ym} className="cursor-pointer" onClick={() => onMonth(m.ym)}>
                  <TableCell className="whitespace-nowrap">
                    {/* No handler of its own: Enter clicks it and the click reaches the row. */}
                    <button type="button" className="font-medium underline-offset-4 hover:underline">
                      {monthName(m.ym)}
                    </button>
                  </TableCell>
                  <TableCell className={cn(MONEY, m.in > 0 && IN_TONE)}>{eurCents(m.in)}</TableCell>
                  <TableCell className={cn(MONEY, m.out > 0 && OUT_TONE)}>{eurCents(m.out)}</TableCell>
                  <TableCell className={MONEY}>
                    <SignedAmount amount={m.net} format={eurCents} className="font-normal" />
                  </TableCell>
                  {scope.map((a) => {
                    const end = m.ends.get(a.id)
                    return (
                      <TableCell key={a.id} className={MONEY}>
                        {end === null || end === undefined ? "—" : eurCents(end)}
                      </TableCell>
                    )
                  })}
                  {scope.length > 1 && <TableCell className={cn(MONEY, "font-medium")}>{eurCents(m.total)}</TableCell>}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </>
      )}
    </DataTableCard>
  )
}
