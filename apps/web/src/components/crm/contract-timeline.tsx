"use client"

import { decimal, eurShort } from "@alter-ego/kernel/currency"
import { formatYearMonth, isoDate } from "@alter-ego/kernel/dates"
import { EmptyPrompt } from "@alter-ego/ui/page/empty-prompt"
import { StatusDot } from "@alter-ego/ui/page/meta-row"
import { PageHeader } from "@alter-ego/ui/page/page-header"
import { pageState } from "@alter-ego/ui/page/page-state"
import { ProgressBar } from "@alter-ego/ui/page/progress"
import { StatCard, StatStrip } from "@alter-ego/ui/page/stat-card"
import { StatusPill } from "@alter-ego/ui/page/status-pill"
import { Button } from "@alter-ego/ui/ui/button"
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@alter-ego/ui/ui/sheet"
import { useViewParams } from "@alter-ego/ui/use-view-params"
import { cn } from "@alter-ego/ui/utils"
import { ChevronLeft, ChevronRight } from "lucide-react"
import Link from "next/link"
import { useTranslations } from "next-intl"
import { useCallback, useRef, useSyncExternalStore } from "react"

import { useAllocations } from "@/hooks/use-allocations"
import { useAuth } from "@/hooks/use-auth"
import { useClients } from "@/hooks/use-clients"
import { useEngagements } from "@/hooks/use-engagements"
import { useInvoices } from "@/hooks/use-invoices"
import { useMeetings } from "@/hooks/use-meetings"
import { useOpportunities } from "@/hooks/use-opportunities"
import { useSolutions } from "@/hooks/use-solutions"
import { useTimecards } from "@/hooks/use-timecards"
import {
  WINDOW_MONTHS,
  contractTimeline,
  groupByClient,
  quarterLabel,
  todayAt,
  windowFrom,
  windowLabel,
  type BarState,
  type TimelineBar,
} from "@/lib/contract-timeline"
import { monthsFrom } from "@/lib/engagement-burndown"
import { MEETING_HEALTH, formatMeetingDate, healthByContract } from "@/lib/meetings"
import { num } from "@/lib/timecards"
import { isModuleOn } from "@/modules"

import type { Translator } from "@/lib/translate"
import type { Meeting } from "@/types"

/** A bar's look, by state. The state is said in words beside it as well: colour is never the only cue. */
const BAR: Record<BarState, { track: string; fill: string; word: "active" | "full" | "ended" | "opportunity" }> = {
  active: { track: "border border-border-strong bg-surface-subtle", fill: "bg-foreground", word: "active" },
  full: { track: "border border-info bg-info-soft", fill: "bg-info", word: "full" },
  ended: { track: "border border-border bg-muted", fill: "bg-muted-foreground/50", word: "ended" },
  open: { track: "border border-dashed border-border-strong bg-surface-subtle", fill: "bg-subtle-foreground", word: "active" },
  opportunity: { track: "border-2 border-dashed border-info bg-info-soft", fill: "bg-transparent", word: "opportunity" },
}

const percent = (n: number) => `${Math.round(n * 100)}%`
/** A quantity of days, as the language counts them ("1 day", "2,5 giorni"). */
const days = (t: Translator, n: number) => t("contracts.days", { n: num(n) })
/** A number as the language writes it. */
const nf = (n: number) => decimal(num(n))

/** Under a bar's name: how far it is and what it belongs to. */
function barLine(t: Translator, b: TimelineBar): string {
  const road = b.solution
    ? b.solution.step
      ? t("contracts.line.step", { name: b.solution.name, number: b.solution.step.number })
      : b.solution.name
    : null
  const lead =
    b.kind === "opportunity"
      ? t("contracts.line.deal", { stage: t(`consulting.stage.${b.stage!}`), days: days(t, b.estimate ?? 0) })
      : b.total !== null
        ? t("contracts.line.capped", { used: nf(b.used), total: num(b.total) })
        : t("contracts.line.noCeiling", { n: num(b.used) })
  return road ? t("contracts.line.road", { lead, road }) : lead
}

const monthName = (ym: string) => formatYearMonth(ym, "MMM yyyy")

/** When a bar runs, in words; a bar with no end month says so. */
/** "Q3 2026" (the lib's label) as the language writes a quarter. */
const quarterText = (t: Translator, label: string) => {
  const [, q, year] = /^Q(\d) (\d+)$/.exec(label)!
  return t("contracts.quarters.short", { q, year })
}

function barWhen(t: Translator, b: TimelineBar): string {
  if (b.start && b.end) return t("contracts.when.range", { start: monthName(b.start), end: monthName(b.end) })
  if (b.start) return t("contracts.when.from", { start: monthName(b.start) })
  return b.end ? t("contracts.when.until", { end: monthName(b.end) }) : ""
}

/** The word after a bar: its fill, or its state. */
function afterWord(t: Translator, b: TimelineBar): string {
  if (b.state === "ended") return t("contracts.state.ended")
  if (b.state === "full") return t("contracts.after.full", { pct: percent(b.fill ?? 1) })
  if (b.state === "opportunity" || b.state === "open") return ""
  return b.fill === null ? "" : percent(b.fill)
}

/**
 * On first mount of the scroller, bring the Today label into view (a phone shows a fraction of the 760px
 * grid; a desktop fits it, so nothing moves). Jumps, never animates, so reduced motion needs no case of its own.
 */
function useScrollToToday() {
  return useCallback((scroller: HTMLElement | null) => {
    const label = scroller?.querySelector<HTMLElement>("[data-today]")
    if (!scroller || !label) return
    const at = label.getBoundingClientRect().left - scroller.getBoundingClientRect().left + scroller.scrollLeft
    scroller.scrollLeft = Math.max(0, at - scroller.clientWidth * 0.6)
  }, [])
}

const phoneQuery = "(max-width: 767px)"
function usePhone(): boolean {
  return useSyncExternalStore(
    (notify) => {
      const list = window.matchMedia?.(phoneQuery)
      list?.addEventListener("change", notify)
      return () => list?.removeEventListener("change", notify)
    },
    () => window.matchMedia?.(phoneQuery).matches ?? false,
    () => false,
  )
}

function Toggle({ pressed, onClick, children }: { pressed?: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <Button type="button" variant="outline" size="lg" aria-pressed={pressed} onClick={onClick} className="aria-pressed:border-border-strong aria-pressed:bg-accent">
      {children}
    </Button>
  )
}

function BarRow({ bar, selected, onPick, todayLeft, showClient }: { bar: TimelineBar; selected: boolean; onPick: (opener: HTMLElement) => void; todayLeft: number | null; showClient: boolean }) {
  const t = useTranslations()
  const look = BAR[bar.state]
  const line = barLine(t, bar)
  // A bar running to the window's edge has no room beside it: its figure is in the row line and the detail.
  const after = bar.toEdge ? "" : afterWord(t, bar)
  const open = bar.toEdge
  return (
    <div className="grid grid-cols-[168px_minmax(0,1fr)] border-t border-hairline sm:grid-cols-[280px_minmax(0,1fr)]">
      <div className="sticky left-0 z-10 flex min-w-0 flex-col justify-center gap-0.5 border-r border-hairline bg-card px-4 py-2.5 md:border-r-0">
        <span className="truncate text-sm font-medium">{bar.name}</span>
        <span className="truncate text-xs text-muted-foreground">{showClient ? `${bar.clientName} · ${line}` : line}</span>
      </div>
      <div className="relative h-14 bg-[repeating-linear-gradient(to_right,var(--color-border)_0_1px,transparent_1px_25%),repeating-linear-gradient(to_right,var(--color-hairline)_0_1px,transparent_1px_8.3333%)]">
        {todayLeft !== null && <span aria-hidden className="absolute inset-y-0 w-0.5 bg-danger" style={{ left: `${todayLeft * 100}%` }} />}
        <button
          type="button"
          aria-pressed={selected}
          aria-label={t("contracts.bar.label", { name: bar.name, client: bar.clientName, line, state: t(`contracts.state.${look.word}`), when: barWhen(t, bar) ? `, ${barWhen(t, bar)}` : "" })}
          onClick={(e) => onPick(e.currentTarget)}
          // The button is the row's height, so a thumb finds it; the visible bar is the span inside.
          className="group absolute inset-y-0 flex items-center outline-hidden"
          style={{ left: `${bar.left * 100}%`, width: `${bar.width * 100}%` }}
        >
          <span
            className={cn(
              "relative flex h-7 w-full items-center overflow-hidden rounded-[7px] text-xs font-semibold group-focus-visible:outline-2 group-focus-visible:outline-offset-2 group-focus-visible:outline-ring",
              look.track,
              selected && "ring-2 ring-info",
              bar.fromEdge && "rounded-l-none",
              open && "rounded-r-none",
            )}
          >
            {bar.kind === "contract" && bar.fill !== null && (
              <span aria-hidden className={cn("h-full", look.fill)} style={{ width: `${Math.min(bar.fill, 1) * 100}%` }} />
            )}
            {bar.kind === "opportunity" && <span className="absolute left-2.5 whitespace-nowrap text-info-soft-foreground">{t(`consulting.stage.${bar.stage!}`)}</span>}
          </span>
        </button>
        {after && (
          <span
            className="absolute top-[19px] ml-2 text-xs whitespace-nowrap text-subtle-foreground tabular-nums"
            style={{ left: `${(bar.left + bar.width) * 100}%` }}
          >
            {after}
          </span>
        )}
      </div>
    </div>
  )
}

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <>
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="min-w-0 [overflow-wrap:anywhere]">{children}</dd>
    </>
  )
}

/** One bar's detail: the facts, then its quarters, or what an unsigned deal is. */
function BarDetail({ bar, health, withInvoiced, sheet }: { bar: TimelineBar; health: Meeting | undefined; withInvoiced: boolean; sheet: boolean }) {
  const t = useTranslations()
  const opportunity = bar.kind === "opportunity"
  const light = health?.health ?? null
  const state = opportunity ? t(`consulting.stage.${bar.stage!}`) : t(`contracts.state.${BAR[bar.state].word}`)
  const left = bar.total !== null ? Math.max(0, bar.total - bar.used) : null
  return (
    <div className="grid min-w-0 gap-7 md:grid-cols-2">
      <div className="flex min-w-0 flex-col gap-3.5">
        <div className="flex flex-col gap-1.5">
          <span className="text-sm text-muted-foreground [overflow-wrap:anywhere]">{bar.clientName}</span>
          <div className="flex flex-wrap items-center gap-2.5">
            {sheet ? (
              <SheetTitle className="text-xl font-semibold [overflow-wrap:anywhere]">{bar.name}</SheetTitle>
            ) : (
              <h2 className="text-xl font-semibold [overflow-wrap:anywhere]">{bar.name}</h2>
            )}
            <StatusPill tone={opportunity ? "info" : bar.state === "ended" ? "neutral" : bar.state === "full" ? "warning" : "success"}>{state}</StatusPill>
          </div>
        </div>
        <dl className="grid grid-cols-[88px_minmax(0,1fr)] gap-x-3 gap-y-2 text-sm">
          <Fact label={t("contracts.detail.solution")}>
            {bar.solution ? (
              <Link href={`/solutions/${bar.solution.id}`} className="font-medium underline-offset-4 hover:underline">
                {bar.solution.step ? t("contracts.detail.solutionStep", { name: bar.solution.name, number: bar.solution.step.number, title: bar.solution.step.title }) : bar.solution.name}
              </Link>
            ) : (
              t("contracts.detail.none")
            )}
          </Fact>
          <Fact label={t("contracts.detail.health")}>
            {opportunity ? (
              t("contracts.detail.noContract")
            ) : light && health ? (
              <StatusDot tone={MEETING_HEALTH[light].tone}>
                {t("contracts.detail.lastCall", { health: t(`consulting.health.${light}`), date: formatMeetingDate(health.date, "d MMM") })}
              </StatusDot>
            ) : (
              <StatusDot outline>{t("contracts.detail.noCall")}</StatusDot>
            )}
          </Fact>
          <Fact label={opportunity ? t("contracts.detail.size") : t("contracts.detail.rate")}>
            <span className="tabular-nums">{opportunity ? days(t, bar.estimate ?? 0) : bar.rate}</span>
          </Fact>
        </dl>
        {!opportunity && bar.fill !== null && (
          <div className="flex flex-col gap-2">
            <div className="flex justify-between gap-3 text-[13px] text-subtle-foreground tabular-nums">
              <span>
                {bar.total !== null
                  ? t("contracts.detail.logged", { used: nf(bar.used), total: num(bar.total) }) + (left ? t("contracts.detail.left", { n: num(left) }) : "")
                  : t("contracts.detail.uncapped", { used: nf(bar.used), planned: num(bar.plannedToDate) })}
              </span>
              <span className="font-semibold text-foreground">{percent(bar.fill)}</span>
            </div>
            <ProgressBar value={bar.fill} tone={bar.state === "full" ? "warning" : "default"} label={t("contracts.detail.filled", { name: bar.name })} />
          </div>
        )}
        <div className="flex flex-wrap gap-2 pt-1">
          <Button asChild variant="outline" size="lg">
            <Link href={opportunity ? "/pipeline" : `/clients/${bar.clientId}`}>{opportunity ? t("contracts.detail.openOpportunity") : t("contracts.detail.openContract")}</Link>
          </Button>
          {bar.solution && (
            <Button asChild variant="outline" size="lg">
              <Link href={`/solutions/${bar.solution.id}`}>{t("contracts.detail.openSolution")}</Link>
            </Button>
          )}
        </div>
      </div>

      <div className="flex min-w-0 flex-col gap-2.5">
        {opportunity ? (
          <>
            <h3 className="text-xs font-semibold tracking-[0.04em] text-muted-foreground uppercase">{t("contracts.deal.title")}</h3>
            <p className="text-sm leading-relaxed">
              {t("contracts.deal.body", {
                when: bar.start && bar.end ? t("contracts.when.range", { start: monthName(bar.start), end: monthName(bar.end) }) : t("contracts.deal.soon"),
                days: days(t, bar.estimate ?? 0),
                road: bar.solution?.step ? "yes" : "no",
              })}
            </p>
            <Link href="/pipeline" className="text-sm font-medium underline-offset-4 hover:underline">
              {t("contracts.deal.open")}
            </Link>
          </>
        ) : (
          <>
            <h3 className="text-xs font-semibold tracking-[0.04em] text-muted-foreground uppercase">{t("contracts.quarters.title")}</h3>
            <div className="overflow-x-auto">
              <table className="w-full text-sm tabular-nums">
                <thead>
                  <tr className="text-xs text-muted-foreground">
                    <th scope="col" className="py-2 text-left font-normal">{t("contracts.quarters.quarter")}</th>
                    <th scope="col" className="py-2 text-right font-normal">{t("contracts.quarters.planned")}</th>
                    <th scope="col" className="py-2 text-right font-normal">{t("contracts.quarters.logged")}</th>
                    {withInvoiced && <th scope="col" className="py-2 text-right font-normal">{t("contracts.quarters.invoiced")}</th>}
                    <th scope="col" className="py-2 text-right font-normal">{t("contracts.quarters.fill")}</th>
                  </tr>
                </thead>
                <tbody>
                  {[...bar.quarters, bar.sum].map((q, i, all) => (
                    <tr key={q.label} className={cn("border-t border-hairline", i === all.length - 1 && "border-border-strong font-semibold")}>
                      <th scope="row" className="py-2.5 text-left font-[inherit]">{i === all.length - 1 ? t("contracts.quarters.total") : quarterText(t, q.label)}</th>
                      <td className="py-2.5 text-right">{nf(q.planned)}</td>
                      <td className="py-2.5 text-right">{nf(q.logged)}</td>
                      {withInvoiced && <td className="py-2.5 text-right">{eurShort(q.invoiced ?? 0)}</td>}
                      <td className="py-2.5 text-right">{q.fill === null ? "–" : percent(q.fill)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="text-[13px] leading-normal text-muted-foreground">
              {t("contracts.quarters.note", { invoiced: withInvoiced ? "yes" : "no" })}
            </p>
          </>
        )}
      </div>
    </div>
  )
}

/**
 * Contracts: every contract and open deal on one 12-month timeline, by client or by start. A bar's
 * position and state come from lib/contract-timeline; a click opens its detail below, or on a phone in a sheet.
 */
export function ContractTimeline() {
  const t = useTranslations()
  const { user } = useAuth()
  const hasInvoices = isModuleOn("accounting")
  const clientsQuery = useClients(user?.id)
  const engagementsQuery = useEngagements(user?.id)
  const opportunitiesQuery = useOpportunities(user?.id)
  const allocationsQuery = useAllocations(user?.id)
  const timecardsQuery = useTimecards(user?.id)
  const meetingsQuery = useMeetings(user?.id)
  const invoicesQuery = useInvoices(hasInvoices ? user?.id : undefined)
  const solutionsQuery = useSolutions(user?.id)
  // The period, the view and the pick are the address, so Back returns to them.
  const [params, go] = useViewParams()
  const period = params.get("period") ?? ""
  const shift = /^-?[1-9]\d{0,2}$/.test(period) ? Number(period) : 0
  const grouped = params.get("group") !== "0"
  const pipeline = params.get("pipeline") !== "0"
  const setShift = (next: number) => go({ period: next === 0 ? null : String(next) })
  const setPicked = (pick: string | null) => go({ pick })
  const opener = useRef<HTMLElement | null>(null)
  const phone = usePhone()
  const scrollToToday = useScrollToToday()

  const gate = pageState([
    clientsQuery, engagementsQuery, opportunitiesQuery, allocationsQuery, timecardsQuery, meetingsQuery,
    ...(hasInvoices ? [invoicesQuery] : []),
    solutionsQuery,
  ])
  if (gate) return gate

  const today = isoDate(new Date())
  const from = windowFrom(today, shift)
  const months = monthsFrom(from, WINDOW_MONTHS)
  const { bars: all, stats } = contractTimeline({
    t,
    today,
    from,
    clients: clientsQuery.data ?? [],
    engagements: engagementsQuery.data ?? [],
    opportunities: opportunitiesQuery.data ?? [],
    allocations: allocationsQuery.data ?? [],
    timecards: timecardsQuery.data ?? [],
    invoices: hasInvoices ? (invoicesQuery.data ?? []) : null,
    solutions: solutionsQuery.data ?? [],
  })
  const bars = pipeline ? all : all.filter((b) => b.kind === "contract")
  const health = healthByContract(meetingsQuery.data ?? [])
  const rows = bars
  // A bar that is not on screen is no pick: the phone's sheet must not open on another contract.
  const picked = rows.find((b) => b.id === params.get("pick"))?.id ?? null
  // No contract and no open deal anywhere: paging the window cannot help.
  const hasAnything = all.length > 0 || (engagementsQuery.data ?? []).length > 0 || stats.openDeals > 0
  // The detail follows the pick; with none, the first live contract, so the panel is never empty.
  const shown = rows.find((b) => b.id === picked) ?? rows.find((b) => b.state !== "ended" && b.kind === "contract") ?? rows[0]
  const todayLeft = todayAt(today, from)
  const nowQuarter = quarterLabel(today.slice(0, 7))
  const quarters = [0, 3, 6, 9].map((i) => quarterLabel(months[i]))

  const row = (b: TimelineBar, showClient: boolean) => (
    <BarRow key={b.id} bar={b} selected={(phone ? picked : shown?.id) === b.id} onPick={(el) => { opener.current = el; setPicked(b.id) }} todayLeft={todayLeft} showClient={showClient} />
  )
  const detail = shown && (
    <BarDetail
      bar={shown}
      health={health.get(shown.id)}
      withInvoiced={hasInvoices}
      sheet={phone}
    />
  )

  return (
    <div className="flex flex-col gap-6 sm:gap-7">
      <PageHeader
        title={t("contracts.title")}
        subtitle={t("contracts.subtitle")}
        actions={
          <>
            <div className="flex items-center rounded-lg border">
              <Button type="button" variant="ghost" size="icon-lg" aria-label={t("contracts.earlier")} onClick={() => setShift(shift - 1)}>
                <ChevronLeft aria-hidden />
              </Button>
              <span className="px-1.5 text-sm font-medium whitespace-nowrap">{windowLabel(from)}</span>
              <Button type="button" variant="ghost" size="icon-lg" aria-label={t("contracts.later")} onClick={() => setShift(shift + 1)}>
                <ChevronRight aria-hidden />
              </Button>
            </div>
            <Toggle pressed={grouped} onClick={() => go({ group: grouped ? "0" : null })}>
              {t("contracts.groupBy")}
            </Toggle>
            <Toggle onClick={() => go({ pipeline: pipeline ? "0" : null })}>
              {pipeline ? t("contracts.hidePipeline") : t("contracts.showPipeline")}
            </Toggle>
          </>
        }
      />

      <StatStrip aria-label={t("contracts.summary.label")}>
        <StatCard label={t("contracts.summary.active")} value={stats.active} />
        <StatCard label={t("contracts.summary.planned", { quarter: quarterText(t, stats.quarter) })} value={days(t, stats.planned)} />
        <StatCard label={t("contracts.summary.logged", { quarter: quarterText(t, stats.quarter) })} value={days(t, stats.logged)} />
        <StatCard label={t("contracts.summary.pipeline")} value={stats.openDeals === 0 ? t("contracts.summary.none") : `${stats.openDeals} · ${days(t, stats.dealDays)}`} />
      </StatStrip>

      {rows.length === 0 && !hasAnything ? (
        <EmptyPrompt
          title={t("contracts.empty.title")}
          description={t("contracts.empty.description")}
          action={
            <Button asChild variant="outline">
              <Link href="/clients">{t("contracts.empty.action")}</Link>
            </Button>
          }
        />
      ) : rows.length === 0 ? (
        <EmptyPrompt
          title={t("contracts.window.title")}
          description={t("contracts.window.description")}
        />
      ) : (
        <section aria-label={t("contracts.timeline.label")} className="overflow-hidden rounded-xl border bg-card shadow-xs">
          <div ref={scrollToToday} className="overflow-x-auto">
            <div className="min-w-[760px] lg:min-w-0">
              <div className="grid grid-cols-[168px_minmax(0,1fr)] bg-surface-subtle sm:grid-cols-[280px_minmax(0,1fr)]">
                <div className="sticky left-0 z-10 flex items-end bg-surface-subtle px-4 py-3 text-xs font-semibold tracking-[0.04em] text-muted-foreground">
                  <span className="uppercase">{t("contracts.timeline.contract")}</span>
                </div>
                <div className="relative">
                  <div className="grid grid-cols-4">
                    {quarters.map((q) => (
                      <span key={q} className={cn("border-l px-2.5 pt-2.5 pb-1 text-[13px] font-semibold", q === nowQuarter && "bg-muted")}>
                        {q === nowQuarter ? t("contracts.timeline.now", { quarter: quarterText(t, q) }) : quarterText(t, q)}
                      </span>
                    ))}
                  </div>
                  <div className="grid grid-cols-12 text-xs text-muted-foreground">
                    {months.map((m, i) => (
                      <span key={m} className={cn("border-l px-2.5 pt-0.5 pb-7", i % 3 !== 0 && "border-hairline")}>
                        {formatYearMonth(m, "MMM")}
                      </span>
                    ))}
                  </div>
                  {todayLeft !== null && (
                    <span
                      data-today
                      className="absolute bottom-0 -translate-x-1/2 rounded bg-destructive px-1.5 py-px text-[11px] font-semibold text-destructive-foreground"
                      style={{ left: `${todayLeft * 100}%` }}
                    >
                      {t("contracts.timeline.today")}
                    </span>
                  )}
                </div>
              </div>
              {grouped
                ? groupByClient(rows).map((g) => (
                    <div key={g.clientId}>
                      <div className="border-t border-hairline bg-surface-subtle">
                        <div className="sticky left-0 flex w-fit items-baseline gap-2 px-4 pt-2.5 pb-1.5">
                          <span className="text-[13px] font-semibold">{g.clientName}</span>
                          <span className="text-xs text-muted-foreground">{t("contracts.group.count", { n: g.bars.length })}</span>
                        </div>
                      </div>
                      {g.bars.map((b) => row(b, false))}
                    </div>
                  ))
                : rows.map((b) => row(b, true))}
            </div>
          </div>
          <ul className="flex flex-wrap gap-x-[18px] gap-y-2 border-t px-4 py-3 text-xs text-subtle-foreground">
            <li className="inline-flex items-center gap-1.5"><span aria-hidden className="h-2.5 w-[18px] rounded-[3px] bg-foreground" />{t("contracts.legend.logged")}</li>
            <li className="inline-flex items-center gap-1.5"><span aria-hidden className="h-2.5 w-[18px] rounded-[3px] border border-border-strong bg-surface-subtle" />{t("contracts.legend.left")}</li>
            <li className="inline-flex items-center gap-1.5"><span aria-hidden className="h-2.5 w-[18px] rounded-[3px] bg-info" />{t("contracts.legend.full")}</li>
            <li className="inline-flex items-center gap-1.5"><span aria-hidden className="h-2.5 w-[18px] rounded-[3px] bg-muted-foreground/50" />{t("contracts.legend.ended")}</li>
            {pipeline && <li className="inline-flex items-center gap-1.5"><span aria-hidden className="h-2.5 w-[18px] rounded-[3px] border-[1.5px] border-dashed border-info bg-info-soft" />{t("contracts.legend.deal")}</li>}
            <li className="inline-flex items-center gap-1.5"><span aria-hidden className="h-3 w-0.5 bg-danger" />{t("contracts.timeline.today")}</li>
          </ul>
        </section>
      )}

      {detail && !phone && (
        <section aria-label={t("contracts.detail.label")} className="rounded-xl border bg-card p-6 shadow-xs">
          {detail}
        </section>
      )}
      {detail && phone && (
        <Sheet open={picked !== null} onOpenChange={(open) => !open && setPicked(null)}>
          <SheetContent
            side="bottom"
            className="max-h-[85vh] overflow-y-auto"
            // The sheet has no trigger of its own, so focus goes back to the bar that opened it.
            onCloseAutoFocus={(event) => {
              event.preventDefault()
              opener.current?.focus()
            }}
          >
            <SheetDescription className="sr-only">{shown.clientName}</SheetDescription>
            {detail}
          </SheetContent>
        </Sheet>
      )}
    </div>
  )
}
