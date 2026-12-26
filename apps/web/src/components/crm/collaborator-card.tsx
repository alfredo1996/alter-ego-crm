"use client"

import { eur } from "@alter-ego/kernel/currency"
import { formatYearMonth } from "@alter-ego/kernel/dates"
import { ContentCard } from "@alter-ego/ui/page/content-card"
import { StatusPill } from "@alter-ego/ui/page/status-pill"
import { Button } from "@alter-ego/ui/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@alter-ego/ui/ui/dropdown-menu"
import { cn } from "@alter-ego/ui/utils"
import { MoreHorizontal, Pencil, Trash2 } from "lucide-react"
import Link from "next/link"
import { useTranslations } from "next-intl"
import { Fragment, useRef } from "react"

import { AssignmentMeter } from "@/components/crm/assignment-meter"
import { ClientLink, ContractLink } from "@/components/entity-link"
import { quarterCost, quarterNote, summarizeFee } from "@/lib/collaborators"
import { contractUnit, rateIn } from "@/lib/engagements"
import { engagementLabel } from "@/lib/engagements"
import { english, type Translator } from "@/lib/translate"


import type { AssignmentUsage } from "@/lib/assignments"
import type { QuarterBlock } from "@/lib/collaborator-invoices"
import type { Assignment, Collaborator, CollaboratorFee, Engagement } from "@/types"

const mon = (m: string) => formatYearMonth(m, "MMM yyyy")
const LINK = "inline-flex items-center underline underline-offset-4 pointer-coarse:min-h-11 focus-visible:ring-2 focus-visible:ring-ring"

export interface QuarterRef {
  year: number
  q: 1 | 2 | 3 | 4
}

/** "€2,400 a month since Jan 2026 · €2,600 from Mar 2027 · no end": the fee today, its next change, its end. */
export function feeLine(fee: CollaboratorFee | null, currentMonth: string, t: Translator = english): string {
  if (!fee) return t("collaborators.fee.none")
  const { today, next, ends } = summarizeFee(fee, currentMonth)
  if (currentMonth < fee.from) return [t("collaborators.fee.from", { amount: eur(fee.amount), from: mon(fee.from) }), ...(ends ? [t("collaborators.fee.ends", { until: mon(ends) })] : [])].join(" · ")
  if (ends && ends < currentMonth) return t("collaborators.fee.endedLine", { amount: eur(fee.changes.at(-1)?.amount ?? fee.amount), until: mon(ends) })
  const started = [...fee.changes].reverse().find((c) => c.from <= currentMonth)?.from ?? fee.from
  const parts = [t(started < currentMonth ? "collaborators.fee.since" : "collaborators.fee.from", { amount: eur(today), from: mon(started) })]
  if (next) parts.push(t("collaborators.fee.next", { amount: eur(next.amount), from: mon(next.from) }))
  parts.push(ends ? t("collaborators.fee.ends", { until: mon(ends) }) : t("collaborators.fee.noEnd"))
  return parts.join(" · ")
}

function Figure({ label, value, detail }: { label: string; value: string; detail: string }) {
  return (
    <div className="flex min-w-0 flex-col items-start gap-1">
      <span className="text-[12.5px] text-muted-foreground">{label}</span>
      <span className="text-[19px] leading-tight font-semibold tracking-[-0.01em] tabular-nums sm:text-xl">{value}</span>
      <span className="text-meta text-subtle-foreground">{detail}</span>
    </div>
  )
}

/** One contract the collaborator is on: the assignment, its contract's name, and what it has used. */
export interface OnContract {
  assignment: Assignment
  engagement: Engagement
  client: string
  name: string
  usage: AssignmentUsage
}

/** Planned variable cost and days in a quarter, from their assignments. */
export interface VariablePlan {
  cost: number
  days: number
}

/** The card's invoiced against plan: the latest quarter with ended months, a line per month and a pill. */
function InvoicedBlock({ collaborator: c, block, earlier }: { collaborator: Collaborator; block: QuarterBlock; earlier?: QuarterBlock | null }) {
  const t = useTranslations()
  const short = (ym: string) => formatYearMonth(ym, "MMM")
  // The Costs page is Accounting's: a link, so this card imports none of it.
  const addCost = (m: QuarterBlock["months"][number], label: string) => (
    <Link
      href={`/costs?${new URLSearchParams({ collaborator: c.id, month: m.yearMonth, amount: String(m.gap) })}`}
      className={cn(LINK, "text-info-soft-foreground")}
      aria-label={t("collaborators.invoiced.add", { value: label, name: c.name, month: mon(m.yearMonth) })}
    >
      {label}
    </Link>
  )
  return (
    <div role="group" aria-label={t("collaborators.invoiced.aria")} className="space-y-2 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5">
        <p className="tabular-nums">
          {t.rich("collaborators.invoiced.line", {
            title: block.title,
            invoiced: eur(block.invoiced),
            plan: eur(block.plan),
            num: (chunks) => <span className="font-medium">{chunks}</span>,
          })}
        </p>
        <StatusPill tone={block.missing.length ? "warning" : "success"}>
          {block.missing.length ? t("collaborators.invoiced.missing", { n: block.missing.length, months: block.missing.map(short).join(", ") }) : t("collaborators.invoiced.all")}
        </StatusPill>
      </div>
      <ul className="space-y-1 tabular-nums text-subtle-foreground">
        {block.months.map((m) => {
          const figures = m.gap > 0 ? t("collaborators.invoiced.of", { invoiced: m.invoiced > 0 ? eur(m.invoiced) : "—", plan: eur(m.plan) }) : `${eur(m.invoiced)} ✓`
          return (
            <li key={m.yearMonth} className="flex justify-between gap-3">
              <span>
                {short(m.yearMonth)}
                {m.invoices.map((i, n) => (
                  <Fragment key={i.id}>
                    {n ? ", " : " · "}
                    <Link href={`/costs?open=${i.id}`} className={LINK} aria-label={t("collaborators.invoiced.open", { ref: i.ref || eur(i.amount) })}>
                      {i.ref || eur(i.amount)}
                    </Link>
                  </Fragment>
                ))}
                {m.days > 0 ? ` · ${t("consulting.common.quantity", { unit: "day", n: m.days })}` : ""}
              </span>
              {m.gap > 0 ? addCost(m, figures) : <span>{figures}</span>}
            </li>
          )
        })}
      </ul>
      {earlier && (
        <p className="tabular-nums text-info-soft-foreground">
          {t.rich("collaborators.invoiced.earlier", {
            title: earlier.title,
            gap: eur(earlier.gap),
            months: () =>
              earlier.months
                .filter((m) => m.gap > 0)
                .map((m, n) => (
                  <Fragment key={m.yearMonth}>
                    {n ? ", " : ""}
                    {addCost(m, short(m.yearMonth))}
                  </Fragment>
                )),
          })}
        </p>
      )}
    </div>
  )
}

interface Props {
  collaborator: Collaborator
  onContracts?: OnContract[]
  /** Their variable cost this quarter and next; the fixed fee is added to each figure. */
  variable?: { thisQuarter: VariablePlan; nextQuarter: VariablePlan }
  /** What they invoiced against the plan in the latest quarter with ended months; null = nothing planned or invoiced. */
  invoiced?: QuarterBlock | null
  /** The quarter before it, while it still has months not invoiced. */
  earlier?: QuarterBlock | null
  currentMonth: string
  thisQuarter: QuarterRef
  nextQuarter: QuarterRef
  onEdit: (from: HTMLElement | null) => void
  onDelete: (from: HTMLElement | null) => void
}

/** A collaborator: who and what kind, the fee today, and its fixed cost this quarter and next. */
export function CollaboratorCard({ collaborator: c, onContracts = [], variable, invoiced, earlier, currentMonth, thisQuarter, nextQuarter, onEdit, onDelete }: Props) {
  const t = useTranslations()
  const more = useRef<HTMLButtonElement>(null)
  const titleId = `collaborator-${c.id}`
  // The mockup's inactive card swaps Next quarter for its Notes, which then are not repeated below.
  const notesInPlace = !c.isActive && !!c.notes
    const total = (r: QuarterRef, v?: VariablePlan) => quarterCost(c, r.year, r.q) + (c.isActive ? (v?.cost ?? 0) : 0)
  const detail = (r: QuarterRef, v?: VariablePlan) =>
    t("collaborators.card.quarterDetail", {
      q: r.q,
      year: r.year,
      note: c.isActive && v && v.days > 0 ? t("collaborators.card.daysPlanned", { n: Number(v.days.toFixed(2)) }) : quarterNote(c, r.year, r.q, t),
    })
  return (
    <ContentCard labelledBy={titleId} className="flex min-w-0 flex-col gap-3 sm:gap-3.5">
      <div className="flex min-h-7 items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 id={titleId} className="text-lg leading-snug font-semibold tracking-[-0.01em] [overflow-wrap:anywhere] sm:text-[19px]">
            {c.name}
          </h2>
          <p className="text-meta text-muted-foreground">{t(`collaborators.type.${c.type}`)}</p>
        </div>
        <span className="flex shrink-0 items-center gap-1">
          <StatusPill tone={c.isActive ? "success" : "neutral"}>{t(c.isActive ? "consulting.clientStatus.active" : "consulting.clientStatus.inactive")}</StatusPill>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button ref={more} variant="ghost" size="icon" className="-my-1 -mr-2.5 pointer-coarse:-my-2" aria-label={t("collaborators.card.more", { name: c.name })}>
                <MoreHorizontal aria-hidden />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onSelect={() => onEdit(more.current)}>
                <Pencil aria-hidden /> {t("collaborators.card.edit")}
              </DropdownMenuItem>
              <DropdownMenuItem variant="destructive" onSelect={() => onDelete(more.current)}>
                <Trash2 aria-hidden /> {t("collaborators.card.delete")}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </span>
      </div>

      <p className="text-sm leading-[1.45] text-subtle-foreground tabular-nums [overflow-wrap:anywhere]">{feeLine(c.fee, currentMonth, t)}</p>

      {onContracts.map((o) => (
        <div key={o.assignment.id} className="space-y-1.5 text-sm">
          <p className="leading-[1.45] text-subtle-foreground tabular-nums [overflow-wrap:anywhere]">
            {t.rich("collaborators.card.onContract", {
              who: () => (
                <>
                  <ClientLink id={o.engagement.clientId} className="pointer-coarse:my-0 pointer-coarse:py-1">{o.client}</ClientLink> · <ContractLink id={o.engagement.id} className="pointer-coarse:my-0 pointer-coarse:py-1">{engagementLabel(o.engagement)}</ContractLink>
                </>
              ),
              rate: rateIn(o.assignment.dailyRate, contractUnit(o.engagement)),
              from: mon(o.assignment.from),
              until: o.assignment.until ? mon(o.assignment.until) : t("collaborators.card.contractEnd"),
            })}
          </p>
          <AssignmentMeter label={t("collaborators.card.meterLabel", { unit: contractUnit(o.engagement), name: o.name })} usage={o.usage} unit={contractUnit(o.engagement)} />
        </div>
      ))}

      <div className="grid grid-cols-2 gap-3 border-y border-hairline py-3 sm:gap-4 sm:py-3.5">
        <Figure label={t("collaborators.card.thisQuarter")} value={eur(total(thisQuarter, variable?.thisQuarter))} detail={detail(thisQuarter, variable?.thisQuarter)} />
        {notesInPlace ? (
          <div className="flex min-w-0 flex-col items-start gap-1">
            <span className="text-[12.5px] text-muted-foreground">{t("collaborators.card.notes")}</span>
            <span className="text-sm leading-[1.45] text-subtle-foreground [overflow-wrap:anywhere]">{c.notes}</span>
          </div>
        ) : (
          <Figure label={t("collaborators.card.nextQuarter")} value={eur(total(nextQuarter, variable?.nextQuarter))} detail={detail(nextQuarter, variable?.nextQuarter)} />
        )}
      </div>

      {invoiced && <InvoicedBlock collaborator={c} block={invoiced} earlier={earlier} />}

      {c.notes && !notesInPlace && <p className="text-meta leading-relaxed text-muted-foreground [overflow-wrap:anywhere]">{c.notes}</p>}
    </ContentCard>
  )
}
