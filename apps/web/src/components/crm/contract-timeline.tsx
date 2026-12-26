"use client"

import { decimal } from "@alter-ego/kernel/currency"
import { formatYearMonth, isoDate } from "@alter-ego/kernel/dates"
import { EmptyPrompt } from "@alter-ego/ui/page/empty-prompt"
import { PageHeader } from "@alter-ego/ui/page/page-header"
import { pageState } from "@alter-ego/ui/page/page-state"
import { StatCard, StatStrip } from "@alter-ego/ui/page/stat-card"
import { Button } from "@alter-ego/ui/ui/button"
import { useViewParams } from "@alter-ego/ui/use-view-params"
import { cn } from "@alter-ego/ui/utils"
import { ChevronLeft, ChevronRight } from "lucide-react"
import Link from "next/link"
import { useTranslations } from "next-intl"
import { useCallback } from "react"

import { ClientLink, ContractLink } from "@/components/entity-link"
import { useAllocations } from "@/hooks/use-allocations"
import { useAuth } from "@/hooks/use-auth"
import { useClients } from "@/hooks/use-clients"
import { useEngagements } from "@/hooks/use-engagements"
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
import { num } from "@/lib/timecards"

import type { Translator } from "@/lib/translate"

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

function Toggle({ pressed, onClick, children }: { pressed?: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <Button type="button" variant="outline" size="lg" aria-pressed={pressed} onClick={onClick} className="aria-pressed:border-border-strong aria-pressed:bg-accent">
      {children}
    </Button>
  )
}

function BarRow({ bar, todayLeft, showClient }: { bar: TimelineBar; todayLeft: number | null; showClient: boolean }) {
  const t = useTranslations()
  const look = BAR[bar.state]
  const line = barLine(t, bar)
  // A bar running to the window's edge has no room beside it: its figure is in the row line.
  const after = bar.toEdge ? "" : afterWord(t, bar)
  const open = bar.toEdge
  // A contract has a page of its own; a deal is worked in the pipeline.
  const href = bar.kind === "contract" ? `/contracts/${bar.id}` : `/pipeline?client=${bar.clientId}&deal=${bar.id}`
  return (
    <div className="grid grid-cols-[168px_minmax(0,1fr)] border-t border-hairline sm:grid-cols-[280px_minmax(0,1fr)]">
      <div className="sticky left-0 z-10 flex min-w-0 flex-col justify-center gap-0.5 border-r border-hairline bg-card px-4 py-2.5 md:border-r-0">
        {bar.kind === "contract" ? (
          <ContractLink id={bar.id} className="block truncate text-sm font-medium pointer-coarse:my-0 pointer-coarse:py-1">
            {bar.name}
          </ContractLink>
        ) : (
          <Link href={href} className="block truncate rounded-sm text-sm font-medium underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:py-1">
            {bar.name}
          </Link>
        )}
        <span className="truncate text-xs text-muted-foreground">
          {showClient && (
            <>
              <ClientLink id={bar.clientId}>{bar.clientName}</ClientLink> ·{" "}
            </>
          )}
          {line}
        </span>
      </div>
      <div className="relative h-14 bg-[repeating-linear-gradient(to_right,var(--color-border)_0_1px,transparent_1px_25%),repeating-linear-gradient(to_right,var(--color-hairline)_0_1px,transparent_1px_8.3333%)]">
        {todayLeft !== null && <span aria-hidden className="absolute inset-y-0 w-0.5 bg-danger" style={{ left: `${todayLeft * 100}%` }} />}
        <Link
          href={href}
          aria-label={t("contracts.bar.label", { name: bar.name, client: bar.clientName, line, state: t(`contracts.state.${look.word}`), when: barWhen(t, bar) ? `, ${barWhen(t, bar)}` : "" })}
          // The link is the row's height, so a thumb finds it; the visible bar is the span inside.
          className="group absolute inset-y-0 flex items-center outline-hidden"
          style={{ left: `${bar.left * 100}%`, width: `${bar.width * 100}%` }}
        >
          <span
            className={cn(
              "relative flex h-7 w-full items-center overflow-hidden rounded-[7px] text-xs font-semibold group-focus-visible:outline-2 group-focus-visible:outline-offset-2 group-focus-visible:outline-ring",
              look.track,
              bar.fromEdge && "rounded-l-none",
              open && "rounded-r-none",
            )}
          >
            {bar.kind === "contract" && bar.fill !== null && (
              <span aria-hidden className={cn("h-full", look.fill)} style={{ width: `${Math.min(bar.fill, 1) * 100}%` }} />
            )}
            {bar.kind === "opportunity" && <span className="absolute left-2.5 whitespace-nowrap text-info-soft-foreground">{t(`consulting.stage.${bar.stage!}`)}</span>}
          </span>
        </Link>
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

/**
 * Contracts: every contract and open deal on one 12-month timeline, by client or by start. A bar's
 * position and state come from lib/contract-timeline; a contract opens its own page, a deal the pipeline.
 */
export function ContractTimeline() {
  const t = useTranslations()
  /** "1 contract · 2 deals": a deal is not counted as a contract. */
  const counts = (bars: TimelineBar[]) => {
    const deals = bars.filter((b) => b.kind === "opportunity").length
    return [bars.length > deals && t("contracts.group.count", { n: bars.length - deals }), deals > 0 && t("contracts.group.deals", { n: deals })].filter(Boolean).join(" · ")
  }
  const { user } = useAuth()
  const clientsQuery = useClients(user?.id)
  const engagementsQuery = useEngagements(user?.id)
  const opportunitiesQuery = useOpportunities(user?.id)
  const allocationsQuery = useAllocations(user?.id)
  const timecardsQuery = useTimecards(user?.id)
  const solutionsQuery = useSolutions(user?.id)
  // The period and the view are the address, so Back returns to them.
  const [params, go] = useViewParams()
  const period = params.get("period") ?? ""
  const shift = /^-?[1-9]\d{0,2}$/.test(period) ? Number(period) : 0
  const grouped = params.get("group") !== "0"
  const pipeline = params.get("pipeline") !== "0"
  const setShift = (next: number) => go({ period: next === 0 ? null : String(next) })
  const scrollToToday = useScrollToToday()

  const gate = pageState([
    clientsQuery, engagementsQuery, opportunitiesQuery, allocationsQuery, timecardsQuery,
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
    solutions: solutionsQuery.data ?? [],
  })
  const bars = pipeline ? all : all.filter((b) => b.kind === "contract")
  const rows = bars
  // No contract and no open deal anywhere: paging the window cannot help.
  const hasAnything = all.length > 0 || (engagementsQuery.data ?? []).length > 0 || stats.openDeals > 0
  const todayLeft = todayAt(today, from)
  const nowQuarter = quarterLabel(today.slice(0, 7))
  const quarters = [0, 3, 6, 9].map((i) => quarterLabel(months[i]))

  const row = (b: TimelineBar, showClient: boolean) => <BarRow key={b.id} bar={b} todayLeft={todayLeft} showClient={showClient} />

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
                          <ClientLink id={g.clientId} className="text-[13px] font-semibold">{g.clientName}</ClientLink>
                          <span className="text-xs text-muted-foreground">{counts(g.bars)}</span>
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

    </div>
  )
}
