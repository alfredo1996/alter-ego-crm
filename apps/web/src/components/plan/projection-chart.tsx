"use client"

import { eur } from "@alter-ego/kernel/currency"
import { formatYearMonth } from "@alter-ego/kernel/dates"
import { useTranslations } from "next-intl"

import { useElementWidth } from "@/hooks/use-element-width"

import { abbreviate } from "./axis-money"

import type { ProjectionMonth } from "@/lib/projection"

const PAD = { top: 16, right: 16, bottom: 30, left: 44 }
/** Drawn at the container's width, so 11 px text stays 11 px on a phone; this until measured. */
const DEFAULT_W = 700
const CHART_H = 180
/** Room for one month label ("09") and a gap, in px. */
const LABEL_ROOM = 28

/** The smallest tidy step (1, 2, 2.5, 4, 5 × 10ⁿ) that three of cover `max`: ticks at €4k, €8k, €12k, not €3,527. */
function tickStep(max: number): number {
  const base = 10 ** Math.floor(Math.log10(max / 3))
  return base * [1, 2, 2.5, 4, 5, 10].find((m) => base * m * 3 >= max)!
}

interface ProjectionChartProps {
  timeline: ProjectionMonth[]
}

/**
 * One bar a month: Billed, the rent due stacked on it when any month has rent, and a narrower Net bar in front (rent
 * included). A losing month's Net hangs below the axis in the danger colour. Up to 6 months each bar carries its Net.
 */
export function ProjectionChart({ timeline }: ProjectionChartProps) {
  const t = useTranslations()
  const [measure, width] = useElementWidth<HTMLDivElement>()

  if (timeline.length === 0) {
    return (
      <div className="flex h-48 items-center justify-center rounded-xl border text-sm text-muted-foreground">
        {t("plan.chart.empty")}
      </div>
    )
  }

  // No month with rent due: no band and no legend item (Rent on, but nothing due, draws nothing of it).
  const hasRent = timeline.some((m) => m.rent > 0)
  const nets = timeline.map((m) => m.revenue + m.rent - m.costs)
  const step = tickStep(Math.max(...timeline.map((m) => m.revenue + m.rent), 1))
  const maxValue = step * 3
  // A losing month needs room below the axis: whole steps down to the worst Net.
  const minValue = -Math.ceil(-Math.min(0, ...nets) / step) * step
  const span = maxValue - minValue

  const totalW = Math.round(width) || DEFAULT_W
  const CHART_W = totalW - PAD.left - PAD.right
  const totalH = PAD.top + CHART_H + PAD.bottom
  // As many month labels as the width holds: every k-th month.
  const labelStep = Math.ceil(timeline.length / Math.max(1, Math.floor(CHART_W / LABEL_ROOM)))

  const toY = (v: number) => PAD.top + CHART_H - ((v - minValue) / span) * CHART_H
  const slot = CHART_W / timeline.length
  const barW = Math.min(40, slot * 0.62)
  const toX = (i: number) => PAD.left + (i + 0.5) * slot
  // ponytail: a net figure over each bar up to 6 months (the mockup's rule); at 44 px a slot on a phone "€10.4k" in 11 px just fits.
  const labelled = timeline.length <= 6
  const ticks = Array.from({ length: maxValue / step - minValue / step + 1 }, (_, i) => minValue + i * step)
  const bars = timeline.map((month, i) => {
    const net = nets[i]
    const top = month.revenue + month.rent
    return { month, net, x: toX(i) - barW / 2, base: toY(0), billedTop: toY(month.revenue), rentTop: toY(top), netTop: toY(Math.max(net, 0)), netBottom: toY(Math.min(net, 0)), labelY: toY(Math.max(top, net, 0)) - 4 }
  })

  return (
    <figure className="space-y-3 rounded-xl border bg-card p-5 shadow-xs">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 className="text-[17px] font-semibold tracking-tight">{t("plan.chart.title")}</h2>
        <figcaption className="flex flex-wrap gap-x-4 gap-y-1 text-[12.5px] text-subtle-foreground">
          <span className="inline-flex items-center gap-1.5">
            <span aria-hidden className="size-[9px] rounded-[2px] bg-border-strong" />
            {t("plan.chart.billed")}
          </span>
          {hasRent && (
            <span className="inline-flex items-center gap-1.5">
              <span aria-hidden className="size-[9px] rounded-[2px] bg-rent" />
              {t("plan.chart.rent")}
            </span>
          )}
          <span className="inline-flex items-center gap-1.5">
            <span aria-hidden className="size-[9px] rounded-[2px] bg-primary" />
            {t(hasRent ? "plan.chart.netRent" : "plan.chart.net")}
          </span>
        </figcaption>
      </div>
      <p className="text-meta text-muted-foreground">{t(hasRent ? "projections.moneyAhead.subtitleRent" : "projections.moneyAhead.subtitle")}</p>

      <div ref={measure}>
        <svg viewBox={`0 0 ${totalW} ${totalH}`} className="block w-full" style={{ height: totalH }}>
          {ticks.map((v) => (
            <g key={v}>
              <line
                x1={PAD.left}
                y1={toY(v)}
                x2={PAD.left + CHART_W}
                y2={toY(v)}
                strokeWidth={v === 0 ? 1 : 0.5}
                strokeDasharray={v !== 0 ? "4 4" : undefined}
                className="stroke-border"
              />
              <text x={PAD.left - 8} y={toY(v) + 4} textAnchor="end" className="fill-muted-foreground text-[11px]">
                {abbreviate(v)}
              </text>
            </g>
          ))}

          {bars.map((b, i) => (
            <g key={b.month.yearMonth}>
              <title>
                {hasRent
                  ? t("plan.chart.barRent", { month: formatYearMonth(b.month.yearMonth, "MMM yyyy"), gross: eur(b.month.revenue), rent: eur(b.month.rent), costs: eur(b.month.costs), net: eur(b.net) })
                  : t("plan.chart.bar", { month: formatYearMonth(b.month.yearMonth, "MMM yyyy"), gross: eur(b.month.revenue), costs: eur(b.month.costs), net: eur(b.net) })}
              </title>
              <rect x={b.x} y={b.billedTop} width={barW} height={Math.max(0, b.base - b.billedTop)} rx={2} className="fill-border-strong" />
              {hasRent && <rect x={b.x} y={b.rentTop} width={barW} height={Math.max(0, b.billedTop - b.rentTop)} rx={2} className="fill-rent" />}
              {b.net < 0 ? (
                <rect x={b.x + barW * 0.2} y={b.base} width={barW * 0.6} height={Math.max(0, b.netBottom - b.base)} rx={2} className="fill-danger" />
              ) : (
                <rect x={b.x + barW * 0.2} y={b.netTop} width={barW * 0.6} height={Math.max(0, b.base - b.netTop)} rx={2} className="fill-primary" />
              )}
              {labelled && (
                <text x={b.x + barW / 2} y={b.labelY} textAnchor="middle" className="fill-foreground text-[11px] font-medium">
                  {abbreviate(b.net)}
                </text>
              )}
              {i % labelStep === 0 && (
                <text x={b.x + barW / 2} y={totalH - 14} textAnchor="middle" className="fill-muted-foreground text-[11px]">
                  {b.month.yearMonth.slice(5)}
                </text>
              )}
            </g>
          ))}

          {/* Year labels at January */}
          {bars
            .filter((b) => b.month.yearMonth.endsWith("-01"))
            .map((b) => (
              <text
                key={b.month.yearMonth}
                x={b.x + barW / 2}
                y={totalH - 1}
                textAnchor="middle"
                className="fill-muted-foreground text-[11px] font-medium"
              >
                {b.month.yearMonth.slice(0, 4)}
              </text>
            ))}
        </svg>
      </div>
    </figure>
  )
}
