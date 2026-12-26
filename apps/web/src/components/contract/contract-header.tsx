"use client"

import { formatDate, formatYearMonth } from "@alter-ego/kernel/dates"
import { StatusDot } from "@alter-ego/ui/page/meta-row"
import { PageHeader } from "@alter-ego/ui/page/page-header"
import { StatusPill } from "@alter-ego/ui/page/status-pill"
import { Button } from "@alter-ego/ui/ui/button"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@alter-ego/ui/ui/dropdown-menu"
import { Loader2, MoreHorizontal, Pencil, Plus, RotateCcw, Trash2, XCircle } from "lucide-react"
import Link from "next/link"
import { useTranslations } from "next-intl"
import { useRef, type ComponentProps } from "react"

import { countIn, engagementLabel, rateIn } from "@/lib/engagements"

import { monthName } from "./contract-figures"

import type { ContractActions } from "@/components/crm/contract-card"
import type { ContractFigures } from "@/lib/contract-page"
import type { Client, Engagement, Opportunity } from "@/types"

export type Signal = { key: string; href: string; tone?: ComponentProps<typeof StatusDot>["tone"]; text: string }

const PILL = { active: "success", future: "info", ended: "neutral", closed: "neutral" } as const

/** Breadcrumb, state, name, client and terms, the actions, then the signals that apply. */
export function ContractHeader({ engagement, client, opportunity, figures, actions, signals, onAdd }: {
  engagement: Engagement
  client: Client | undefined
  /** The won deal it came from. */
  opportunity: Opportunity | undefined
  figures: ContractFigures
  actions: ContractActions
  signals: Signal[]
  /** Opens Day by Day's form. */
  onAdd: () => void
}) {
  const t = useTranslations()
  const more = useRef<HTMLButtonElement>(null)
  const name = engagementLabel(engagement)
  const status = actions.status(engagement.id)
  const amending = status?.status === "loading" && status.action === "amend"
  const busy = status?.status === "loading" && !amending
  const month = (ym: string) => formatYearMonth(ym, "MMM yyyy")
  const { state, unit, runsOut } = figures
  const start = engagement.startMonth
  const end = engagement.endMonth ?? runsOut
  const rate = t("contractPage.header.rate", {
    days: countIn(engagement.defaultDaysPerMonth, unit),
    rate: rateIn(figures.rate, unit),
  })
  const when =
    start && end ? t("contracts.when.range", { start: month(start), end: month(end) })
    : start ? t("contractPage.header.since", { month: month(start) })
    : end ? t("contracts.when.until", { end: month(end) })
    : null
  const signed = opportunity?.closedAt
    ? t("contractPage.header.signed", { date: formatDate(opportunity.closedAt, "d MMM yyyy") })
    : figures.total === null
      ? t("contractPage.header.noCap")
      : t("contractPage.header.added", { date: formatDate(engagement.createdAt, "d MMM yyyy") })

  const stateWord = {
    active: t("contractPage.state.active"),
    future: start ? t("contractPage.state.future", { month: monthName(start, figures.currentMonth) }) : "",
    ended: t("contractPage.state.ended"),
    closed: t("contractPage.state.closed"),
  }

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        size="detail"
        back={{ href: "/contracts", label: t("contracts.title"), current: name }}
        pills={
          <>
            <StatusPill tone={PILL[state]}>
              {stateWord[state]}
            </StatusPill>
            <span className="text-meta text-muted-foreground">{signed}</span>
          </>
        }
        title={name}
        meta={
          <p className="text-sm text-subtle-foreground [overflow-wrap:anywhere]">
            {client ? (
              <Link href={`/clients/${client.id}`} className="font-medium text-foreground underline underline-offset-4 hover:decoration-2">
                {client.name}
              </Link>
            ) : (
              t("deadlines.item.unknownClient")
            )}
            {" · "}
            {[rate, when].filter(Boolean).join(" · ")}
          </p>
        }
        actions={
          <>
            <Button size="lg" onClick={onAdd}>
              <Plus aria-hidden /> {t("contractPage.day.add")}
            </Button>
            <Button variant="outline" size="lg" aria-busy={amending || undefined} onClick={(e) => actions.ask("amend", engagement, e.currentTarget)}>
              {amending && <Loader2 aria-hidden className="animate-spin" />}
              {t("contractCard.amend")}
            </Button>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button ref={more} variant="outline" size="icon-lg" aria-label={t("contractCard.more", { name })} aria-busy={busy || undefined}>
                  {busy ? <Loader2 aria-hidden className="animate-spin" /> : <MoreHorizontal aria-hidden />}
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onSelect={() => actions.ask("edit", engagement, more.current)}>
                  <Pencil aria-hidden /> {t("contractCard.edit")}
                </DropdownMenuItem>
                {engagement.isActive ? (
                  <DropdownMenuItem onSelect={() => actions.ask("close", engagement, more.current)}>
                    <XCircle aria-hidden /> {t("contractCard.close")}
                  </DropdownMenuItem>
                ) : (
                  <DropdownMenuItem onSelect={() => actions.ask("reopen", engagement, more.current)}>
                    <RotateCcw aria-hidden /> {t("contractPage.header.reopen")}
                  </DropdownMenuItem>
                )}
                <DropdownMenuItem variant="destructive" onSelect={() => actions.ask("delete", engagement, more.current)}>
                  <Trash2 aria-hidden /> {t("contractCard.deleteContract")}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </>
        }
      />
      {status?.status === "failed" && (
        <p role="alert" className="text-sm text-destructive">
          {t("contractCard.failed")}
        </p>
      )}
      {signals.length > 0 && (
        <ul aria-label={t("contractPage.signals.label")} className="flex flex-wrap gap-x-6 gap-y-1 rounded-xl border border-hairline bg-sidebar px-[18px] py-2 text-sm">
          {signals.map((s) => (
            <li key={s.key}>
              <Link href={s.href} className="inline-flex min-h-8 items-center underline-offset-4 hover:underline pointer-coarse:min-h-11">
                <StatusDot tone={s.tone ?? "neutral"}>{s.text}</StatusDot>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
