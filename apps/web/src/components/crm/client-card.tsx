"use client"

import { formatYearMonth, isoDate } from "@alter-ego/kernel/dates"
import { ContentCard, stretchedLink } from "@alter-ego/ui/page/content-card"
import { StatusDot } from "@alter-ego/ui/page/meta-row"
import { StatusPill } from "@alter-ego/ui/page/status-pill"
import { Button } from "@alter-ego/ui/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@alter-ego/ui/ui/dropdown-menu"
import { cn } from "@alter-ego/ui/utils"
import { format } from "date-fns"
import { MoreHorizontal, Pencil, Trash2 } from "lucide-react"
import Link from "next/link"
import { useTranslations } from "next-intl"
import { useRef } from "react"


import { ContractLink } from "@/components/entity-link"
import { rateAt } from "@/lib/engagement-burndown"
import { currentRateLabel, engagementLabel, isRunning, termsMonth } from "@/lib/engagements"
import { eurCents, isInvoiceOverdue, outstanding } from "@/lib/invoices"
import { MEETING_HEALTH } from "@/lib/meetings"
import { nextFollowUp, weightedMonthlyValue } from "@/lib/opportunities"
import { shortDay } from "@/lib/solutions"
import { isTaskOverdue } from "@/lib/tasks"
import { isModuleOn } from "@/modules"

import type { Client, Engagement, Invoice, Meeting, Opportunity, Task } from "@/types"
import type { Tone } from "@alter-ego/ui/page/status-pill"
import type { ReactNode } from "react"

export type ClientStatus = "active" | "prospect" | "inactive"

/** Each status's pill tone. Its words are the catalog's `consulting.clientStatus.*`. */
export const CLIENT_STATUS: Record<ClientStatus, { tone: Tone }> = {
  active: { tone: "success" },
  prospect: { tone: "info" },
  inactive: { tone: "neutral" },
}

/**
 * Inactive by its own flag; otherwise active while it has an active contract, and a prospect with
 * none, closed ones included (the MCP's rule, crm-write.ts). The catalog and the client's page share it.
 */
export function clientStatus(client: Pick<Client, "id" | "isActive">, engagements: Pick<Engagement, "clientId" | "isActive">[]): ClientStatus {
  if (!client.isActive) return "inactive"
  return engagements.some((e) => e.clientId === client.id && e.isActive) ? "active" : "prospect"
}

/** A contract's € a month at plan: the rate in force this month (list_clients' formula). */
export const monthlyAtPlan = (e: Engagement, yearMonth: string) => e.defaultDaysPerMonth * rateAt(e, termsMonth(e, yearMonth))

const day = (date: string) => shortDay(new Date(`${date}T00:00:00`))
/** Above the stretched title link: a link or button inside the card stays its own target. */
const ABOVE = "relative z-10"
const LINK = "rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card"

/** One of the card's two figures: label, value, then a line or a pill. A link when it leads somewhere. */
function Figure({ label, value, detail, href, "aria-label": name }: { label: string; value: ReactNode; detail: ReactNode; href?: string; "aria-label"?: string }) {
  const body = (
    <>
      <span className="text-[12.5px] text-muted-foreground">{label}</span>
      <span className="text-[19px] leading-tight font-semibold tracking-[-0.01em] tabular-nums sm:text-xl">{value}</span>
      <span className="text-meta text-subtle-foreground">{detail}</span>
    </>
  )
  const box = "flex min-w-0 flex-col items-start gap-1 [overflow-wrap:anywhere]"
  return href ? (
    <Link href={href} aria-label={name} className={cn(box, ABOVE, LINK, "hover:[&>span:nth-child(2)]:underline")}>
      {body}
    </Link>
  ) : (
    <div className={box}>{body}</div>
  )
}

interface ClientCardProps {
  client: Client
  status: ClientStatus
  /** The client's own records: contracts (any), invoices, open deals, open tasks and meetings. */
  contracts: Engagement[]
  invoices: Invoice[]
  deals: Opportunity[]
  openTasks: Task[]
  meetings: Meeting[]
  solutions: number
  /** The plan's burn-down: the month a contract's days run out, if they do. */
  exhaustionMonth: (engagementId: string) => string | null
  onEdit: (from: HTMLElement | null) => void
  onDelete: (from: HTMLElement | null) => void
}

/**
 * A client in the catalog (Clients.dc): who you talk to and its state, the name (the link to its
 * page, stretched over the card), the last meeting's light, the main contract, then two figures:
 * what it brings a month and what it owes, or for a prospect its deals and next step. Contracts,
 * tasks and meetings are worked on the client's page; Edit and Delete wait behind More.
 */
export function ClientCard({
  client,
  status,
  contracts,
  invoices,
  deals,
  openTasks,
  meetings,
  solutions,
  exhaustionMonth,
  onEdit,
  onDelete,
}: ClientCardProps) {
  const t = useTranslations()
  const more = useRef<HTMLButtonElement>(null)
  const titleId = `client-${client.id}`
  const currentMonth = format(new Date(), "yyyy-MM")
  const active = contracts
    .filter((e) => isRunning(e, isoDate(new Date())))
    .sort((a, b) => monthlyAtPlan(b, currentMonth) - monthlyAtPlan(a, currentMonth))
  const main = active[0]
  const last = meetings[0]
  // A left-out module's figures and links are not on the card: its routes redirect.
  const hasInvoicing = isModuleOn("accounting")
  const owed = outstanding(invoices)
  const overdue = invoices.filter((i) => isInvoiceOverdue(i)).sort((a, b) => a.dueDate!.getTime() - b.dueDate!.getTime())
  const due = invoices
    .filter((i) => !i.paidDate && i.amount > 0 && i.dueDate)
    .sort((a, b) => a.dueDate!.getTime() - b.dueDate!.getTime())[0]?.dueDate
  const lateTask = openTasks.filter((t) => isTaskOverdue(t)).sort((a, b) => a.dueDate!.getTime() - b.dueDate!.getTime())[0]
  const next = nextFollowUp(deals)
  const top = deals[0]
  const runsOut = main ? exhaustionMonth(main.id) : null

  const unpaid = (
    <Figure
      label={t("invoices.stat.unpaid")}
      value={eurCents(owed)}
      href={`/clients/${client.id}#invoices`}
      aria-label={
        overdue.length > 0
          ? t("clients.card.unpaidOverdueName", { amount: eurCents(owed), n: overdue.length })
          : owed > 0
            ? due
              ? t("clients.card.unpaidDueName", { amount: eurCents(owed), date: shortDay(due) })
              : t("clients.card.unpaidName", { amount: eurCents(owed) })
            : t("clients.card.nothingUnpaidName")
      }
      detail={
        overdue.length > 0 ? (
          <StatusPill tone="danger">{t("invoices.status.overdue", { date: shortDay(overdue[0].dueDate!) })}</StatusPill>
        ) : owed > 0 ? (
          <StatusPill tone="warning">{due ? t("clients.card.dueOn", { date: shortDay(due) }) : t("clients.card.notDue")}</StatusPill>
        ) : invoices.length > 0 ? (
          <StatusPill tone="success">{t("clients.card.allPaid")}</StatusPill>
        ) : (
          <StatusPill>{t("clients.card.nothingInvoiced")}</StatusPill>
        )
      }
    />
  )

  return (
    <ContentCard
      labelledBy={titleId}
      className="flex min-w-0 flex-col gap-3 transition-colors hover:border-border-strong motion-reduce:transition-none sm:gap-3.5"
    >
      <div className="flex min-h-7 items-center justify-between gap-3">
        <span className="min-w-0 text-meta text-muted-foreground [overflow-wrap:anywhere]">{client.contactName || client.email}</span>
        <span className="flex shrink-0 items-center gap-1">
          <StatusPill tone={CLIENT_STATUS[status].tone}>{t(`consulting.clientStatus.${status}`)}</StatusPill>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                ref={more}
                variant="ghost"
                size="icon"
                className={cn(ABOVE, "-my-1 -mr-2.5 pointer-coarse:-my-2")}
                aria-label={t("clients.card.more", { name: client.name })}
              >
                <MoreHorizontal aria-hidden />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onSelect={() => onEdit(more.current)}>
                <Pencil aria-hidden /> {t("clients.card.edit")}
              </DropdownMenuItem>
              <DropdownMenuItem variant="destructive" onSelect={() => onDelete(more.current)}>
                <Trash2 aria-hidden /> {t("clients.card.delete")}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </span>
      </div>

      {/* Still the h2, and the card's name: tests find a client by it. */}
      <h2 className="text-lg leading-snug font-semibold tracking-[-0.01em] sm:text-[19px]">
        <Link id={titleId} href={`/clients/${client.id}`} className={cn(stretchedLink, LINK, "[overflow-wrap:anywhere]")}>
          {client.name}
        </Link>
      </h2>

      <p className="text-sm text-subtle-foreground">
        {!last ? (
          <StatusDot outline>{t("clients.card.noMeetings")}</StatusDot>
        ) : last.health ? (
          <StatusDot tone={MEETING_HEALTH[last.health].tone}>
            <span>
              {t.rich("clients.card.lastMeeting", {
                health: t(`consulting.health.${last.health}`).toLowerCase(),
                date: day(last.date),
                mono: (chunks) => <span className="font-mono text-meta">{chunks}</span>,
              })}
            </span>
          </StatusDot>
        ) : (
          <StatusDot outline>
            <span>
              {t.rich("clients.card.lastMeetingNoHealth", {
                date: day(last.date),
                mono: (chunks) => <span className="font-mono text-meta">{chunks}</span>,
              })}
            </span>
          </StatusDot>
        )}
      </p>

      <p className="text-sm leading-[1.45] text-subtle-foreground tabular-nums [overflow-wrap:anywhere]">
        {main ? (
          <>
            <ContractLink id={main.id} className="z-10 font-medium text-foreground">{engagementLabel(main)}</ContractLink>
            {/* An unnamed contract's title is its signed rate: said again only once the rate has moved. */}
            {(main.name?.trim() || rateAt(main, termsMonth(main, currentMonth)) !== main.dailyRate) && ` · ${currentRateLabel(main, currentMonth)}`}
            {" · "}
            {runsOut
              ? t(runsOut < currentMonth ? "clients.card.ranOut" : "clients.card.runsOut", { month: formatYearMonth(runsOut, "MMM yyyy") })
              : main.endMonth
                ? t("clients.card.ends", { month: formatYearMonth(main.endMonth, "MMM yyyy") })
                : t("clients.card.noEnd")}
            {active.length > 1 && ` · ${t("clients.card.moreContracts", { n: active.length - 1 })}`}
          </>
        ) : (
          <>
            {contracts.length > 0 ? t("clients.card.noActiveContract") : t("clients.card.noContract")}
            {deals.length > 0 && ` · ${t("clients.card.dealsInPipeline", { n: deals.length })}`}
          </>
        )}
      </p>

      <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)] gap-3 border-y border-hairline py-3 sm:grid-cols-2 sm:gap-4 sm:py-3.5">
        {main ? (
          <Figure label={t("clients.card.monthly")} value={eurCents(active.reduce((sum, e) => sum + monthlyAtPlan(e, currentMonth), 0))} detail={t("clients.summary.active", { n: active.length })} />
        ) : (
          <Figure
            label={t("clients.card.weighted")}
            href={deals.length > 0 ? `/pipeline?client=${client.id}` : undefined}
            value={
              <>
                {eurCents(deals.reduce((sum, o) => sum + weightedMonthlyValue(o), 0))}
                <span className="text-meta font-normal tracking-normal text-subtle-foreground">{t("consulting.common.perMonth")}</span>
              </>
            }
            detail={top ? t("clients.card.topDeal", { title: top.title, stage: t(`consulting.stage.${top.stage}`), p: top.probability }) : t("clients.card.noDeals")}
          />
        )}
        {hasInvoicing && (main || invoices.length > 0) ? (
          unpaid
        ) : (
          <Figure
            label={t("clients.card.nextStep")}
            value={next?.nextActionDate ? shortDay(next.nextActionDate) : t("consulting.common.none")}
            detail={next ? next.nextActionNote || t("clients.card.followUp") : t("clients.card.noFollowUp")}
          />
        )}
      </div>

      {/* Running text, not flex: the separators keep their spaces for a screen reader and a copy. */}
      <p className="text-meta leading-relaxed text-muted-foreground">
        {openTasks.length > 0 ? t("clients.summary.openTasks", { n: openTasks.length }) : t("clients.card.noOpenTasks")}
        {lateTask && (
          <>
            {" "}
            <StatusPill tone="danger" className="align-middle">
              {t("clients.card.overdueSince", { date: shortDay(lateTask.dueDate!) })}
            </StatusPill>
          </>
        )}
        {" · "}
        {solutions > 0 ? (
          // Edited on /solutions, filtered to this client.
          <Link
            href={`/solutions?client=${client.id}`}
            className={cn(ABOVE, LINK, "text-subtle-foreground underline underline-offset-4 hover:text-foreground pointer-coarse:-my-3 pointer-coarse:py-3")}
          >
            {t("clients.card.solutions", { n: solutions })}
          </Link>
        ) : (
          t("clients.card.noSolutions")
        )}
        {main ? top && ` · ${t("clients.card.openDeal", { title: top.title, p: top.probability })}` : hasInvoicing && invoices.length === 0 && ` · ${t("clients.card.nothingInvoiced")}`}
      </p>
    </ContentCard>
  )
}
