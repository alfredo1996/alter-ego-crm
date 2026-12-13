"use client"

import { eur } from "@alter-ego/kernel/currency"
import { formatDate, formatYearMonth } from "@alter-ego/kernel/dates"
import { DataTableCard } from "@alter-ego/ui/page/data-table-card"
import { SectionHeader } from "@alter-ego/ui/page/section-header"
import { StatCard, StatStrip } from "@alter-ego/ui/page/stat-card"
import { StatusPill } from "@alter-ego/ui/page/status-pill"
import { Button } from "@alter-ego/ui/ui/button"
import { cn } from "@alter-ego/ui/utils"
import { useTranslations } from "next-intl"
import { Fragment, useState } from "react"

import { RunwayChart } from "@/components/plan/runway-chart"
import { SetFloorDialog } from "@/components/plan/set-floor-dialog"
import { say, type Translator } from "@/lib/translate"

import type { Runway } from "@/lib/runway"
import type { ReactNode } from "react"

/** The folded table opens with this many months (the approved mockup). */
const HEAD = 2
const month = (ym: string) => formatYearMonth(ym, "MMM yyyy")
const B = ({ children }: { children: ReactNode }) => <b className="font-semibold text-foreground">{children}</b>

const bold = { b: (chunks: ReactNode) => <B>{chunks}</B> }

/** The translator's rich call, loosely typed: the catalog's key union is too wide for tsc to check a tag message. */
type RichT = { rich: (key: string, values: Record<string, unknown>) => ReactNode }

function coveredUntil(r: Runway, t: ReturnType<typeof useTranslations>): { value: ReactNode; detail: ReactNode; negative?: boolean } {
  const s = say(t as unknown as Translator)
  const last = r.rows[r.rows.length - 1]?.yearMonth
  if (r.start < 0) {
    const below = s("plan.runway.below", { amount: eur(-r.start) })
    const value = s("plan.runway.notToday")
    if (!r.backAboveZero) return { value, negative: true, detail: s("plan.runway.staysBelow", { below, n: r.rows.length }) }
    return {
      value,
      negative: true,
      detail: (t as unknown as RichT).rich("plan.runway.backAbove", {
        ...bold,
        below,
        month: month(r.backAboveZero),
        until: r.thenUntil === "beyond" ? "beyond" : "until",
        to: month(r.thenUntil === "beyond" ? last! : r.thenUntil!),
      }),
    }
  }
  if (r.coveredUntil === "beyond") {
    return { value: s("plan.runway.beyond", { month: month(last!) }), detail: s("plan.runway.beyondDetail", { n: r.rows.length }) }
  }
  return {
    value: month(r.coveredUntil!),
    detail: (t as unknown as RichT).rich("plan.runway.thenRunsOut", { ...bold, month: month(r.runsOut!) }),
  }
}

function underFloor(r: Runway, t: ReturnType<typeof useTranslations>): { value: ReactNode; detail: ReactNode; small?: boolean } {
  const s = say(t as unknown as Translator)
  if (r.floor == null) return { value: s("plan.runway.noFloor"), small: true, detail: s("plan.runway.noFloorHint") }
  if (r.floorState === "never") return { value: s("plan.runway.never"), detail: s("plan.runway.neverDetail", { floor: eur(r.floor), n: r.rows.length }) }
  if (r.floorState === "will") {
    return { value: month(r.belowFloor!), detail: s("plan.runway.willDetail", { floor: eur(r.floor), balance: eur(r.belowFloorBalance!) }) }
  }
  return {
    value: s("plan.runway.now"),
    detail: r.backAboveFloor
      ? (t as unknown as RichT).rich("plan.runway.nowBack", {
          ...bold,
          start: eur(r.start),
          floor: eur(r.floor),
          back: month(r.backAboveFloor),
          again: r.belowFloorAgain ? month(r.belowFloorAgain) : "none",
        })
      : s("plan.runway.nowStays", { start: eur(r.start), floor: eur(r.floor), n: r.rows.length }),
  }
}

/** Starting below zero, back above it, then under it again: the month the money runs out the second time. */
const runsOutAgain = (r: Runway) =>
  r.thenUntil && r.thenUntil !== "beyond" ? (r.rows[r.rows.findIndex((x) => x.yearMonth === r.thenUntil) + 1]?.yearMonth ?? null) : null

/** The row indexes the folded table keeps: the first two, the last, and each crossing with the month either side. */
function foldedRows(r: Runway): number[] {
  const keep = new Set([...Array(Math.min(HEAD, r.rows.length)).keys(), r.rows.length - 1])
  for (const ym of [r.belowFloor, r.runsOut, runsOutAgain(r), r.backAboveZero, r.backAboveFloor, r.belowFloorAgain]) {
    const i = r.rows.findIndex((x) => x.yearMonth === ym)
    if (ym && i >= 0) [i - 1, i, i + 1].forEach((k) => k >= 0 && k < r.rows.length && keep.add(k))
  }
  return [...keep].sort((a, b) => a - b)
}

/**
 * How long the company's money lasts: the accounts' balance today plus the plan's net, month by month.
 * Cash flow only, before the owner's pay, VAT and taxes.
 */
export function RunwaySection({
  runway,
  horizon,
  scenarioLabel,
  today,
  accountCount,
  heldDeposits,
  onSaveFloor,
}: {
  runway: Runway
  /** The months the Plan looks ahead, this one included. */
  horizon: number
  scenarioLabel: string
  today: Date
  accountCount: number
  /** Tenants' deposits the company holds, inside the balance. */
  heldDeposits: number
  onSaveFloor: (floor: number | null) => Promise<unknown>
}) {
  const t = useTranslations()
  const [showAll, setShowAll] = useState(false)
  const [floorOpen, setFloorOpen] = useState(false)
  const covered = coveredUntil(runway, t)
  const floor = underFloor(runway, t)
  const shown = showAll ? runway.rows.map((_, i) => i) : foldedRows(runway)
  const again = runsOutAgain(runway)
  const th = "px-2 py-3 sm:px-4 text-[12.5px] font-medium text-muted-foreground"

  return (
    <section className="space-y-4 [&_h2]:scroll-mt-20">
      <SectionHeader
        id="runway"
        title={t("plan.runway.title")}
        description={t("plan.runway.description", { horizon, scenario: scenarioLabel })}
        actions={
          <Button variant="outline" onClick={() => setFloorOpen(true)}>
            {runway.floor == null ? (
              t("plan.runway.setFloor")
            ) : (
              <>
                {t("plan.runway.floor")} <span className="text-muted-foreground tabular-nums">{eur(runway.floor)}</span>
              </>
            )}
          </Button>
        }
      />

      <StatStrip
        aria-label={t("plan.runway.headline")}
        phoneDetail
        hero={
          <StatCard
            className="border-foreground sm:flex-[2_1_440px]"
            label={t("plan.runway.coveredUntil")}
            value={covered.value}
            tone={covered.negative ? "danger" : undefined}
            detail={covered.detail}
          />
        }
      >
        <StatCard
          label={t("plan.runway.moneyToday")}
          value={eur(runway.start)}
          tone={runway.start < 0 ? "danger" : undefined}
          detail={t("plan.runway.accounts", {
            n: accountCount,
            date: formatDate(today, "d MMM"),
            held: heldDeposits > 0 ? "yes" : "no",
            amount: eur(heldDeposits),
          })}
        />
        <StatCard
          label={t("plan.runway.underFloor")}
          value={<span className={cn(floor.small && "text-base")}>{floor.value}</span>}
          detail={floor.detail}
        />
      </StatStrip>

      <figure className="space-y-3 rounded-xl border bg-card p-5 shadow-xs">
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <h3 className="text-[17px] font-semibold tracking-tight">{t("plan.runway.balanceTitle")}</h3>
          <figcaption className="flex flex-wrap gap-x-4 gap-y-1 text-[12.5px] text-subtle-foreground">
            <span>{t("plan.runway.legendLine")}</span>
            {runway.floor != null && <span>{t("plan.runway.legendFloor", { amount: eur(runway.floor) })}</span>}
            {runway.floor != null && <span>{t("plan.runway.legendSquare")}</span>}
            <span>{t("plan.runway.legendCross")}</span>
          </figcaption>
        </div>
        <RunwayChart
          points={[{ yearMonth: null, balance: runway.start }, ...runway.rows.map((r) => ({ yearMonth: r.yearMonth, balance: r.balance }))]}
          floor={runway.floor}
        />
      </figure>

      <DataTableCard>
        <div className="overflow-x-auto">
          <table className="w-full text-sm tabular-nums">
            <caption className="sr-only">{t("plan.runway.caption")}</caption>
            <thead>
              <tr className="border-b">
                <th scope="col" className={cn(th, "text-left")}>{t("plan.runway.month")}</th>
                <th scope="col" className={cn(th, "text-right")}>{t("plan.runway.net")}</th>
                <th scope="col" className={cn(th, "text-right")}>{t("plan.runway.balance")}</th>
              </tr>
            </thead>
            <tbody>
              <tr className="border-b border-hairline bg-surface-subtle">
                <th scope="row" className="px-2 py-2.5 text-left font-normal sm:px-4">
                  <span className="flex flex-wrap items-center gap-x-3 gap-y-0.5">
                    <span className="font-medium">{t("plan.runway.today")}</span>
                    <span className="text-muted-foreground">{formatDate(today, "d MMM")}</span>
                  </span>
                </th>
                <td className="px-2 py-2.5 text-right text-muted-foreground sm:px-4">–</td>
                <td className={cn("whitespace-nowrap px-2 py-2.5 text-right font-medium sm:px-4", runway.start < 0 && "text-danger")}>{eur(runway.start)}</td>
              </tr>
              {shown.map((i, n) => {
                const row = runway.rows[i]
                return (
                  <Fragment key={row.yearMonth}>
                    {n > 0 && i - shown[n - 1] > 1 && (
                      <tr className="border-b border-hairline">
                        <td colSpan={3} className="px-2 py-2 text-center text-muted-foreground sm:px-4">
                          {t("plan.runway.gap", { from: month(runway.rows[shown[n - 1] + 1].yearMonth), to: month(runway.rows[i - 1].yearMonth) })}
                        </td>
                      </tr>
                    )}
                    <tr className="border-b border-hairline">
                      <th scope="row" className="px-2 py-2.5 text-left font-normal sm:px-4">
                        <span className="flex flex-wrap items-center gap-x-3 gap-y-0.5">
                          <span className="font-medium">
                            <span className="sm:hidden">{month(row.yearMonth)}</span>
                            <span className="max-sm:hidden">{formatYearMonth(row.yearMonth)}</span>
                          </span>
                          {row.yearMonth === runway.belowFloor && <StatusPill tone="warning">{t("plan.runway.pillFloor")}</StatusPill>}
                          {row.yearMonth === runway.belowFloorAgain && <StatusPill tone="warning">{t("plan.runway.pillFloorAgain")}</StatusPill>}
                          {row.yearMonth === runway.runsOut && <StatusPill tone="danger">{t("plan.runway.pillRunsOut")}</StatusPill>}
                          {row.yearMonth === again && <StatusPill tone="danger">{t("plan.runway.pillRunsOut")}</StatusPill>}
                          {row.yearMonth === runway.backAboveZero && <StatusPill tone="success">{t("plan.runway.pillBackZero")}</StatusPill>}
                          {row.yearMonth === runway.backAboveFloor && runway.floorState === "now" && (
                            <StatusPill tone="success">{t("plan.runway.pillBackFloor")}</StatusPill>
                          )}
                        </span>
                      </th>
                      <td className={cn("whitespace-nowrap px-2 py-2.5 text-right sm:px-4", row.net < 0 && "text-danger")}>{eur(row.net)}</td>
                      <td className={cn("whitespace-nowrap px-2 py-2.5 text-right font-medium sm:px-4", row.balance < 0 && "text-danger")}>{eur(row.balance)}</td>
                    </tr>
                  </Fragment>
                )
              })}
            </tbody>
          </table>
        </div>
      </DataTableCard>

      <div className="flex justify-center">
        <Button variant="outline" onClick={() => setShowAll((v) => !v)}>
          {showAll ? t("plan.runway.showFewer") : t("plan.runway.showMonths", { n: runway.rows.length })}
        </Button>
      </div>
      <p className="text-meta text-muted-foreground">
        {t("plan.runway.note")}
      </p>

      <SetFloorDialog open={floorOpen} onOpenChange={setFloorOpen} runway={runway} onSave={onSaveFloor} />
    </section>
  )
}
