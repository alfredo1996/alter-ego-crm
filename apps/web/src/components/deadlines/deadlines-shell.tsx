"use client"

import { formatDate } from "@alter-ego/kernel/dates"
import { ContentCard } from "@alter-ego/ui/page/content-card"
import { EmptyPrompt } from "@alter-ego/ui/page/empty-prompt"
import { FilterBar, FilterSelect } from "@alter-ego/ui/page/filter-bar"
import { PageHeader } from "@alter-ego/ui/page/page-header"
import { pageState } from "@alter-ego/ui/page/page-state"
import { SignedAmount } from "@alter-ego/ui/page/signed-amount"
import { StatusPill, TagChip } from "@alter-ego/ui/page/status-pill"
import { Button } from "@alter-ego/ui/ui/button"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@alter-ego/ui/ui/tabs"
import { ToastAction } from "@alter-ego/ui/ui/toast"
import { toast } from "@alter-ego/ui/use-toast"
import { useViewParams } from "@alter-ego/ui/use-view-params"
import { cn } from "@alter-ego/ui/utils"
import { isValid, parseISO } from "date-fns"
import { ArrowRight, Check, ChevronDown, CircleCheck, Plus, Undo2 } from "lucide-react"
import Link from "next/link"
import { useTranslations } from "next-intl"
import { useId, useMemo, useRef, useState, type ComponentProps, type ReactNode } from "react"
import { flushSync } from "react-dom"

import { InvoiceSheet, type InvoiceSheetState } from "@/components/crm/invoice-sheet"
import { MarkPaid } from "@/components/crm/invoice-table"
import { TaskDetailDialog } from "@/components/crm/task-detail-dialog"
import { CalendarMonth, SOURCES } from "@/components/deadlines/calendar-month"
import { DeadlineFormDialog, KIND_LABELS } from "@/components/deadlines/deadline-form-dialog"
import { ClientLink } from "@/components/entity-link"
import { useAllocations } from "@/hooks/use-allocations"
import { useAuth } from "@/hooks/use-auth"
import { useClients } from "@/hooks/use-clients"
import {
  useCompanyDeadlines,
  useCreateCompanyDeadline,
  useDeleteCompanyDeadline,
  useUpdateCompanyDeadline,
} from "@/hooks/use-company-deadlines"
import { useEngagements } from "@/hooks/use-engagements"
import { useInvoices, useUpdateInvoice } from "@/hooks/use-invoices"
import { useOpportunities } from "@/hooks/use-opportunities"
import { useTasks, useUpdateTask } from "@/hooks/use-tasks"
import { useTimecards } from "@/hooks/use-timecards"
import { buildCompanyCalendar, groupByPeriod, nextDays, overdueItems, overdueSummary } from "@/lib/company-calendar"
import { computeBurnDown, toRevenueSources } from "@/lib/engagement-burndown"
import { contractUsage, runOutMonth } from "@/lib/engagements"
import { eurCents, invoiceClientId } from "@/lib/invoices"
import { taskClientId } from "@/lib/tasks"
import { say, sentenceCase } from "@/lib/translate"
import { isModuleOn } from "@/modules"

import type { CalendarItem, CalendarItemSource } from "@/lib/company-calendar"
import type { CompanyDeadline } from "@/types"

/** Far enough ahead to see a contract running out. */
const HORIZON_MONTHS = 24

/** Done shows this many, the most recent, until Show All Done. */
const DONE_SHOWN = 3

/** A non-manual row's chip; your own deadlines show their kind (Tax, Admin…). */
const SOURCE_CHIP: Record<Exclude<CalendarItemSource, "manual">, string> = {
  crm: "deadlines.chip.crm",
  invoice: "deadlines.chip.invoice",
  task: "deadlines.chip.task",
  milestone: "deadlines.chip.milestone",
}

const EYEBROW = "text-xs font-semibold uppercase tracking-[0.08em] text-muted-foreground"

/**
 * Brings the selected day into view. Out here, not inline: React re-runs a callback ref
 * whose identity changes, so an inline one scrolled back to the day on every render.
 */
const scrollIntoView = (el: HTMLElement | null) => el?.scrollIntoView?.({ block: "nearest", behavior: "smooth" })

const day = (iso: string) => new Date(`${iso}T00:00:00`)

export function DeadlinesShell() {
  const tr = useTranslations()
  const t = say(tr)
  const { user } = useAuth()
  const deadlinesQuery = useCompanyDeadlines(user?.id)
  const engagementsQuery = useEngagements(user?.id)
  const opportunitiesQuery = useOpportunities(user?.id)
  const clientsQuery = useClients(user?.id)
  const allocationsQuery = useAllocations(user?.id)
  const invoicesQuery = useInvoices(user?.id)
  const tasksQuery = useTasks(user?.id)
  const timecardsQuery = useTimecards(user?.id)
  const { data: deadlines = [] } = deadlinesQuery
  const { data: engagements = [] } = engagementsQuery
  const { data: opportunities = [] } = opportunitiesQuery
  const { data: clients = [] } = clientsQuery
  const { data: allocations = [] } = allocationsQuery
  // Accounting left out: the invoices stay unread by the list, so no row, Mark Paid, sheet or figure of theirs exists.
  const hasInvoicing = isModuleOn("accounting")
  const invoices = useMemo(() => (hasInvoicing ? (invoicesQuery.data ?? []) : []), [hasInvoicing, invoicesQuery.data])
  const { data: tasks = [] } = tasksQuery
  const { data: timecards = [] } = timecardsQuery

  const createDeadline = useCreateCompanyDeadline(user?.id)
  const updateDeadline = useUpdateCompanyDeadline(user?.id)
  const deleteDeadline = useDeleteCompanyDeadline(user?.id)
  const updateInvoice = useUpdateInvoice(user?.id)
  const updateTask = useUpdateTask(user?.id)

  const [formOpen, setFormOpen] = useState(false)
  const [editing, setEditing] = useState<CompanyDeadline | null>(null)
  const [openTaskId, setOpenTaskId] = useState<string | null>(null)
  const [invoiceSheet, setInvoiceSheet] = useState<InvoiceSheetState | null>(null)
  // The view, the source and the picked day are the address, so Back returns to them.
  const [params, go] = useViewParams()
  const view = params.get("view") === "calendar" ? "calendar" : "list"
  const source = Object.keys(SOURCES).find((s) => s === params.get("source") && (hasInvoicing || s !== "invoice")) ?? null
  const asked = params.get("day") ?? ""
  const selectedDate = /^\d{4}-\d{2}-\d{2}$/.test(asked) && isValid(parseISO(asked)) ? asked : null
  const [search, setSearch] = useState("")
  const [allDone, setAllDone] = useState(false)
  const toOverdue = useRef(false)
  // The overdue section's ref, and called for one already there: Radix mounts the list after the view has changed.
  const showOverdue = (section: HTMLElement | null) => {
    if (!section || !toOverdue.current) return
    toOverdue.current = false
    section.focus({ preventScroll: true })
    section.scrollIntoView()
  }
  const id = useId()

  const today = formatDate(new Date(), "yyyy-MM-dd", "en")
  const fromMonth = today.slice(0, 7)

  const items = useMemo(() => {
    const sources = toRevenueSources({
      engagements,
      opportunities,
      clients,
      scenario: "committed",
      t: tr,
    })

    return buildCompanyCalendar({
      deadlines,
      opportunities,
      // A contract worked past its budget has no run-out month (the same rule as the Plan and the MCP tools).
      burnDowns: computeBurnDown({ sources, allocations, fromMonth, months: HORIZON_MONTHS }).map((b) => {
        const engagement = engagements.find((e) => e.id === b.sourceId)
        const usage = engagement && contractUsage({ engagement, timecards, cells: [], today })
        return { ...b, exhaustionMonth: runOutMonth(usage, b.exhaustionMonth) }
      }),
      invoices,
      tasks,
      engagements,
      clients,
      today,
      t: tr,
    })
  }, [
    engagements,
    opportunities,
    clients,
    allocations,
    deadlines,
    invoices,
    tasks,
    timecards,
    fromMonth,
    today,
    tr,
  ])

  function toggleDone(item: CalendarItem) {
    // Paid is a date, not a flag: an unpaid invoice's tick opens Mark Paid (see markPaidFor);
    // Mark Unpaid on a paid one clears its date, and Undo puts that date back.
    if (item.invoiceId) {
      const invoice = invoices.find((i) => i.id === item.invoiceId)
      const paidDate = invoice?.paidDate
      if (!invoice || !paidDate) return
      updateInvoice.mutate(
        { id: invoice.id, input: { paidDate: null } },
        {
          onSuccess: () =>
            toast({
              title: t("deadlines.page.invoiceUnpaid", { number: invoice.number }),
              action: (
                <ToastAction
                  altText={t("accounting.undo")}
                  onClick={() => updateInvoice.mutate({ id: invoice.id, input: { paidDate } })}
                >
                  {t("accounting.undo")}
                </ToastAction>
              ),
            }),
        },
      )
      return
    }
    // Mark Done can file an older row behind Show All Done, so it says so and offers Undo.
    const toggle = (wasDone: boolean, set: (isDone: boolean, onSuccess?: () => void) => void) =>
      set(
        !wasDone,
        wasDone
          ? undefined
          : () =>
              toast({
                title: t("deadlines.page.markedDone", { label: item.label }),
                action: (
                  <ToastAction altText={t("accounting.undo")} onClick={() => set(false)}>
                    {t("accounting.undo")}
                  </ToastAction>
                ),
              }),
      )
    if (item.taskId) {
      const task = tasks.find((t) => t.id === item.taskId)
      if (!task) return
      toggle(task.isDone, (isDone, onSuccess) => updateTask.mutate({ id: task.id, input: { isDone } }, { onSuccess }))
      return
    }
    if (!item.deadlineId) return
    const stored = deadlines.find((d) => d.id === item.deadlineId)
    if (!stored) return
    toggle(stored.isDone, (isDone, onSuccess) => updateDeadline.mutate({ id: stored.id, input: { isDone } }, { onSuccess }))
  }

  /** An unpaid invoice's tick is the same Mark Paid as on /invoices: a date, and its credit notes. */
  const markPaidFor = (item: CalendarItem): MarkPaidProps | undefined => {
    const invoice = item.isDone ? undefined : invoices.find((i) => i.id === item.invoiceId)
    return invoice && { userId: user?.id, invoice, invoices, engagements }
  }

  /** Your own deadlines, tasks and invoices open in their dialog; follow-ups and budgets are derived. */
  const openerFor = (item: CalendarItem): (() => void) | undefined => {
    const stored = deadlines.find((d) => d.id === item.deadlineId)
    if (stored)
      return () => {
        setEditing(stored)
        setFormOpen(true)
      }
    if (item.taskId) return () => setOpenTaskId(item.taskId!)
    if (item.invoiceId) return () => setInvoiceSheet({ kind: "edit", invoiceId: item.invoiceId! })
    return undefined
  }

  /** The client an item's detail names: an invoice's, a task's or a follow-up's. */
  const clientOf = (item: CalendarItem) => {
    const invoice = invoices.find((i) => i.id === item.invoiceId)
    const task = tasks.find((k) => k.id === item.taskId)
    const id = item.clientId ?? (invoice ? invoiceClientId(invoice, engagements) : task ? taskClientId(task, engagements) : null)
    return clients.find((c) => c.id === id)
  }

  const rowFor = (item: CalendarItem, key: string) => (
    <Row
      key={key}
      item={item}
      today={today}
      onOpen={openerFor(item)}
      onToggle={() => toggleDone(item)}
      markPaid={markPaidFor(item)}
      client={clientOf(item)}
      paidOn={item.isDone ? invoices.find((i) => i.id === item.invoiceId)?.paidDate : undefined}
    />
  )

  // The list is derived from all eight: one missing drops its rows.
  const gate = pageState([
    deadlinesQuery,
    engagementsQuery,
    opportunitiesQuery,
    clientsQuery,
    allocationsQuery,
    invoicesQuery,
    tasksQuery,
    timecardsQuery,
  ])
  if (gate) return gate

  // The strip sums everything; the search and the Source filter narrow the list and the calendar.
  const next = nextDays(items, today, 30, { invoices, engagements })
  const q = search.trim().toLowerCase()
  const shown = items.filter(
    (i) => (!source || i.source === source) && (!q || `${i.label} ${i.detail}`.toLowerCase().includes(q)),
  )
  const groups = groupByPeriod(shown, today, tr)
  const dayItems = selectedDate ? shown.filter((i) => i.date === selectedDate) : []
  const clearFilters = () => {
    setSearch("")
    go({ source: null })
  }
  const noMatch = (
    <EmptyPrompt
      variant="inline"
      title={t("deadlines.page.noMatch")}
      action={
        <Button variant="outline" onClick={clearFilters}>
          {t("consulting.common.showAll")}
        </Button>
      }
    />
  )

  return (
    <div className="flex flex-col gap-6 sm:gap-7">
      <PageHeader
        title={t("deadlines.page.title")}
        subtitle={hasInvoicing ? t("deadlines.page.subtitleInvoices") : t("deadlines.page.subtitle")}
        actions={
          <Button
            size="lg"
            aria-haspopup="dialog"
            onClick={() => {
              setEditing(null)
              setFormOpen(true)
            }}
          >
            <Plus className="mr-2 h-4 w-4" />
            {t("deadlines.page.new")}
          </Button>
        }
      />

      <Tabs value={view} onValueChange={(v) => go({ view: v === "list" ? null : v })} className="flex flex-col gap-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:gap-2.5">
          <FilterBar
            className="min-w-0 sm:flex-[1_1_480px]"
            search={{ value: search, onChange: setSearch, label: t("deadlines.page.search"), placeholder: t("deadlines.page.searchPlaceholder") }}
            sheet={{ active: source ? 1 : 0 }}
          >
            <FilterSelect
              label={t("deadlines.page.source")}
              value={source}
              allLabel={t("deadlines.page.allSources")}
              options={Object.entries(SOURCES)
                .filter(([value]) => hasInvoicing || value !== "invoice")
                .map(([value, s]) => ({ value, label: t(s.label) }))}
              onValueChange={(s) => go({ source: s })}
            />
          </FilterBar>
          <TabsList aria-label={t("deadlines.page.view")} className="grid grid-cols-2 sm:inline-flex">
            <TabsTrigger value="list">{t("deadlines.page.list")}</TabsTrigger>
            <TabsTrigger value="calendar">{t("deadlines.page.calendar")}</TabsTrigger>
          </TabsList>
        </div>

        {items.length > 0 && (
          <NextDaysStrip
            id={`${id}-next`}
            today={today}
            next={next}
            overdue={overdueItems(items, today)}
            // The strip shows on both views and counts past the filters: the link first brings
            // back the list and every row.
            onOverdue={() => {
              flushSync(() => setSearch(""))
              toOverdue.current = true
              // Behind a source filter the page can be too short to scroll that far: the section's inline ref is new
              // on every render, so it is called again on the commit that brings every row back.
              if (view === "list" && !source) showOverdue(document.getElementById("overdue"))
              else go({ view: null, source: null })
            }}
          />
        )}

        <TabsContent value="list" className="mt-3">
          {items.length === 0 ? (
            <EmptyPrompt
              title={t("deadlines.page.emptyTitle")}
              description={t("deadlines.page.emptyDescription", { invoice: hasInvoicing ? "yes" : "no" })}
            />
          ) : groups.length === 0 ? (
            noMatch
          ) : (
            // Clip, not hidden: a hidden card is a scroll container, which swallows the Overdue group's scroll margin.
            <ContentCard as="div" padding="none" className="overflow-clip">
              {groups.map((group, index) => {
                const headingId = `${id}-${group.key}`
                const done = group.key === "done"
                const rows = done && !allDone ? group.items.slice(0, DONE_SHOWN) : group.items
                return (
                  <section
                    key={group.key}
                    id={group.key === "overdue" ? "overdue" : undefined}
                    ref={group.key === "overdue" ? showOverdue : undefined}
                    tabIndex={group.key === "overdue" ? -1 : undefined}
                    aria-labelledby={headingId}
                    className="scroll-mt-20"
                  >
                    <div
                      className={cn(
                        "flex items-baseline gap-2.5 bg-muted/50 px-3.5 py-2 sm:px-[22px] sm:py-2.5",
                        index > 0 && "border-t border-hairline",
                      )}
                    >
                      <h2 id={headingId} className={EYEBROW}>
                        {group.title}
                      </h2>
                      <span className="font-mono text-xs text-muted-foreground">{group.items.length}</span>
                      <span className="ml-auto text-meta text-muted-foreground">{group.range}</span>
                    </div>
                    <ul>{rows.map((item, i) => rowFor(item, `${group.key}-${item.date}-${i}`))}</ul>
                    {rows.length < group.items.length && (
                      <div className="border-t border-hairline px-3.5 sm:px-[22px]">
                        <Button
                          variant="ghost"
                          className="-ml-3 h-11 gap-1.5 text-subtle-foreground"
                          onClick={(e) => {
                            // The button goes with the click: focus moves to the first row it brought.
                            const section = e.currentTarget.closest("section")
                            flushSync(() => setAllDone(true))
                            const first = `li:nth-child(${DONE_SHOWN + 1})`
                            section?.querySelector<HTMLElement>(`${first} button, ${first} a`)?.focus()
                          }}
                        >
                          {t("deadlines.page.showAllDone", { n: group.items.length })}
                          <ChevronDown aria-hidden className="size-3.5" />
                        </Button>
                      </div>
                    )}
                  </section>
                )
              })}
            </ContentCard>
          )}
        </TabsContent>

        <TabsContent value="calendar" className="mt-3 flex flex-col gap-6">
          <CalendarMonth items={shown} today={today} selectedDate={selectedDate} onSelectDate={(d) => go({ day: d })} />

          {selectedDate && (
            // Below the month on a phone: tapping a day seemed to do nothing. A new key per day re-runs the ref.
            <section key={selectedDate} ref={scrollIntoView} aria-labelledby={`${id}-day`} className="flex flex-col gap-3">
              <h2 id={`${id}-day`} className="text-lg font-semibold tracking-tight">
                {sentenceCase(formatDate(day(selectedDate), "EEEE d MMMM yyyy"))}
              </h2>
              {dayItems.length === 0 ? (
                <EmptyPrompt variant="inline" title={t("deadlines.page.nothingDay")} />
              ) : (
                <ContentCard as="div" padding="none" className="overflow-hidden">
                  <ul className="[&>li:first-child]:border-t-0">
                    {dayItems.map((item, i) => rowFor(item, `day-${item.date}-${i}`))}
                  </ul>
                </ContentCard>
              )}
            </section>
          )}
        </TabsContent>
      </Tabs>

      <p className="-mt-2 text-meta text-muted-foreground">
        {t("deadlines.page.footer", { invoice: hasInvoicing ? "yes" : "no" })}
      </p>

      <DeadlineFormDialog
        key={editing?.id ?? "new"}
        open={formOpen}
        onOpenChange={setFormOpen}
        deadline={editing}
        isPending={createDeadline.isPending || updateDeadline.isPending}
        onSubmit={(values, changed) => {
          if (editing) {
            if (Object.keys(changed).length === 0) return setFormOpen(false)
            updateDeadline.mutate({ id: editing.id, input: changed }, { onSuccess: () => setFormOpen(false) })
          } else {
            createDeadline.mutate(values, { onSuccess: () => setFormOpen(false) })
          }
        }}
        isDeleting={deleteDeadline.isPending}
        onDelete={
          editing ? () => deleteDeadline.mutate(editing.id, { onSuccess: () => setFormOpen(false) }) : undefined
        }
      />

      <TaskDetailDialog
        userId={user?.id}
        task={tasks.find((t) => t.id === openTaskId) ?? null}
        clients={clients}
        engagements={engagements}
        allLabels={[...new Set(tasks.flatMap((t) => t.labels))].sort()}
        onClose={() => setOpenTaskId(null)}
      />

      {hasInvoicing && <InvoiceSheet userId={user?.id} state={invoiceSheet} onStateChange={setInvoiceSheet} />}
    </div>
  )
}

function NextDaysStrip({
  id,
  today,
  next,
  overdue,
  onOverdue,
}: {
  id: string
  today: string
  next: ReturnType<typeof nextDays>
  overdue: CalendarItem[]
  onOverdue: () => void
}) {
  const tr = useTranslations()
  const t = say(tr)
  const hasInvoicing = isModuleOn("accounting")
  const short = (iso: string) => formatDate(day(iso), "d MMM")
  const deadlines = (n: number) =>
    tr.rich("deadlines.strip.ofYour", { n, hide: (chunks) => <span className="max-sm:hidden">{chunks}</span> })
  const overdueFigure = (
    <>
      <span className="text-meta text-muted-foreground">{t("deadlines.strip.overdue")}</span>
      <span className="text-[15.5px] font-semibold tabular-nums sm:text-base">{next.overdue}</span>
      <span className="text-xs text-muted-foreground">{overdueSummary(overdue, tr)}</span>
    </>
  )
  return (
    <section
      aria-labelledby={id}
      className="flex flex-col gap-2 rounded-xl border border-hairline bg-muted/50 px-3.5 py-3 sm:flex-row sm:flex-wrap sm:items-center sm:gap-x-11 sm:gap-y-3.5 sm:px-[22px] sm:py-3.5"
    >
      <div className="flex items-baseline justify-between gap-2 sm:contents">
        <h2 id={id} className={EYEBROW}>
          {t("deadlines.strip.title")}
        </h2>
        <span className="text-meta text-muted-foreground sm:order-last sm:ml-auto">
          <span className="sm:hidden">{t("deadlines.strip.to", { date: short(next.to) })}</span>
          <span className="max-sm:hidden">
            {short(today)} – {short(next.to)}
          </span>
        </span>
      </div>
      <div className={cn("grid gap-3 sm:contents", hasInvoicing ? "grid-cols-3" : "grid-cols-2")}>
        {hasInvoicing && (
          <Figure label={t("deadlines.strip.toCollect")} detail={next.collect.count ? t("deadlines.noun.invoice", { n: next.collect.count }) : t("deadlines.noun.nothingDue")}>
            <SignedAmount amount={next.collect.total} format={eurCents} />
          </Figure>
        )}
        <Figure label={t("deadlines.strip.toPay")} detail={next.pay.count ? deadlines(next.pay.count) : t("deadlines.noun.nothingDue")}>
          <SignedAmount amount={next.pay.total} kind="out" format={eurCents} />
        </Figure>
        {next.overdue > 0 ? (
          <a
            href="#overdue"
            // No native jump: its history entry has no state of Next's, so Back to it would not change the page.
            onClick={(e) => {
              e.preventDefault()
              onOverdue()
            }}
            className="flex min-w-0 flex-col gap-0.5 rounded-md hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {overdueFigure}
          </a>
        ) : (
          <div className="flex min-w-0 flex-col gap-0.5">{overdueFigure}</div>
        )}
      </div>
    </section>
  )
}

function Figure({ label, detail, children }: { label: string; detail: ReactNode; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5">
      <span className="text-meta text-muted-foreground">{label}</span>
      <span className="text-[15.5px] font-semibold sm:text-base">{children}</span>
      <span className="text-xs text-muted-foreground">{detail}</span>
    </div>
  )
}

type MarkPaidProps = Omit<ComponentProps<typeof MarkPaid>, "children">

interface RowProps {
  item: CalendarItem
  /** Whose it is, when the detail names them: the name becomes a link. */
  client: { id: string; name: string } | undefined
  today: string
  /** Opens the item's own dialog: given for your deadlines, tasks and invoices. */
  onOpen?: () => void
  /** Mark Done, Reopen, Mark Unpaid. */
  onToggle: () => void
  /** Given for an unpaid invoice: its tick opens Mark Paid instead of toggling. */
  markPaid?: MarkPaidProps
  /** A paid invoice's day, for its "Paid 9 Oct" pill. */
  paidOn?: Date | null
}

/** The outline tick: "✓ Mark Done" with a mouse, a 44 px circled check on a phone. */
const TICK = "h-9 gap-1.5 px-3 text-[13px] max-sm:-mt-1 max-sm:-mr-1.5 max-sm:size-11 max-sm:rounded-[10px] max-sm:px-0"
/** Reopen, Mark Unpaid, Open Deal: quiet, the same box. */
const QUIET =
  "h-9 gap-1.5 px-3 text-[13px] text-subtle-foreground max-sm:-mt-1 max-sm:-mr-1.5 max-sm:size-11 max-sm:rounded-[10px] max-sm:px-0 max-sm:text-muted-foreground"

/**
 * One hairline row. On a phone the date block, the title with its meta and amount, and a 44 px
 * action sit side by side; from sm up the amount and the action get their own columns, so every
 * row's actions line up. Named by its title: tests find a row by it.
 */
function Row({ item, client, today, onOpen, onToggle, markPaid, paidOn }: RowProps) {
  const t = say(useTranslations())
  const titleId = useId()
  // Where the detail names the client: at its end, or before "from the plan".
  const at = client ? item.detail.lastIndexOf(client.name) : -1
  const overdue = !item.isDone && item.date < today
  const date = day(item.date)
  // An invoice brings money in (a credit note takes it back); your own deadline is money out.
  const amount = item.amount === null ? null : item.source === "invoice" ? item.amount : -item.amount
  const title = "text-[15px] leading-[1.4] font-medium [overflow-wrap:anywhere]"
  const label = (text: string) => <span className="max-sm:sr-only">{text}</span>

  let action: ReactNode
  if (item.source === "crm" || item.source === "milestone") {
    const [href, text] =
      item.source === "crm"
        ? [`/pipeline?client=${item.clientId}&deal=${item.opportunityId}`, t("deadlines.row.openDeal")]
        : item.engagementId
          ? [`/contracts/${item.engagementId}`, t("consulting.common.openContract")]
          : ["/projections", t("deadlines.row.openProjections")]
    action = (
      <Button asChild variant="ghost" className={QUIET}>
        <Link href={href} aria-describedby={titleId}>
          {label(text)}
          <ArrowRight aria-hidden className="size-4" />
        </Link>
      </Button>
    )
  } else if (markPaid) {
    action = (
      <MarkPaid {...markPaid}>
        <Button variant="outline" aria-haspopup="dialog" aria-describedby={titleId} className={TICK}>
          <Check aria-hidden className="size-[15px] max-sm:hidden" />
          <CircleCheck aria-hidden className="size-5 sm:hidden" />
          {label(t("invoices.markPaid"))}
        </Button>
      </MarkPaid>
    )
  } else if (item.isDone) {
    action = (
      <Button variant="ghost" aria-describedby={titleId} className={QUIET} onClick={onToggle}>
        <Undo2 aria-hidden className="size-4 sm:hidden" />
        {label(item.invoiceId ? t("deadlines.row.markUnpaid") : t("deadlines.row.reopen"))}
      </Button>
    )
  } else {
    action = (
      <Button variant="outline" aria-describedby={titleId} className={TICK} onClick={onToggle}>
        <Check aria-hidden className="size-[15px] max-sm:hidden" />
        <CircleCheck aria-hidden className="size-5 sm:hidden" />
        {label(t("monthEnd.markDone"))}
      </Button>
    )
  }

  return (
    <li
      aria-labelledby={titleId}
      className="grid grid-cols-[44px_minmax(0,1fr)_auto] items-start gap-x-3 border-t border-hairline px-3.5 py-3 sm:grid-cols-[52px_minmax(0,1fr)_128px_168px] sm:items-center sm:gap-x-[18px] sm:px-[22px] sm:py-3.5"
    >
      <span className="row-span-2 flex h-12 flex-col items-center justify-center gap-px rounded-[10px] border border-hairline bg-surface-subtle font-mono sm:row-span-1 sm:h-[52px]">
        <span aria-hidden className="text-[10.5px] leading-3 tracking-[0.04em] text-muted-foreground uppercase">
          {formatDate(date, "MMM")}
        </span>
        <span aria-hidden className="text-base leading-5 font-medium sm:text-lg">
          {formatDate(date, "d")}
        </span>
        {item.date.slice(0, 4) !== today.slice(0, 4) && (
          <span aria-hidden className="text-[10px] leading-3 text-muted-foreground">
            {formatDate(date, "yyyy")}
          </span>
        )}
        <span className="sr-only">{formatDate(date, "d MMMM yyyy")}</span>
      </span>

      <div className="col-start-2 flex min-w-0 flex-col gap-1.5">
        {onOpen ? (
          <button
            id={titleId}
            type="button"
            aria-haspopup="dialog"
            onClick={onOpen}
            className={cn(
              title,
              "self-start rounded-sm text-left pointer-coarse:min-h-11 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
            )}
          >
            {item.label}
          </button>
        ) : (
          <span id={titleId} className={title}>
            {item.label}
          </span>
        )}
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5 text-meta text-subtle-foreground">
          {overdue && <StatusPill tone="danger">{t("deadlines.row.overdue")}</StatusPill>}
          {item.isDone && (
            <StatusPill tone="success">
              {/* The year only when it is not this one, as the invoice badges write it. */}
              {paidOn ? t("deadlines.row.paid", { date: formatDate(paidOn, paidOn.getFullYear() === day(today).getFullYear() ? "d MMM" : "d MMM yyyy") }) : t("deadlines.row.done")}
            </StatusPill>
          )}
          <TagChip>{t(item.source === "manual" ? KIND_LABELS[item.kind] : SOURCE_CHIP[item.source])}</TagChip>
          <span className="min-w-0 [overflow-wrap:anywhere]">
            {client && at >= 0 ? (
              <>
                {item.detail.slice(0, at)}
                <ClientLink id={client.id}>{client.name}</ClientLink>
                {item.detail.slice(at + client.name.length)}
              </>
            ) : (
              item.detail
            )}
          </span>
        </div>
      </div>

      {amount !== null && (
        <SignedAmount
          amount={amount}
          format={eurCents}
          className="col-start-2 row-start-2 mt-1.5 text-[15px] sm:col-start-3 sm:row-start-1 sm:mt-0 sm:text-right"
        />
      )}

      <div className="col-start-3 row-span-2 row-start-1 flex justify-end sm:col-start-4 sm:row-span-1">{action}</div>
    </li>
  )
}
