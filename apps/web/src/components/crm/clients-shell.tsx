"use client"

import { isoDate } from "@alter-ego/kernel/dates"
import { formatList } from "@alter-ego/kernel/locale"
import { EmptyPrompt } from "@alter-ego/ui/page/empty-prompt"
import { FilterBar } from "@alter-ego/ui/page/filter-bar"
import { MetaRow, StatusDot } from "@alter-ego/ui/page/meta-row"
import { PageHeader } from "@alter-ego/ui/page/page-header"
import { pageState } from "@alter-ego/ui/page/page-state"
import { StatusTabs } from "@alter-ego/ui/page/status-tabs"
import { Button } from "@alter-ego/ui/ui/button"
import { useViewParams } from "@alter-ego/ui/use-view-params"
import { format } from "date-fns"
import { Plus } from "lucide-react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { useTranslations } from "next-intl"
import { useMemo, useRef, useState } from "react"

import { ConfirmDeleteDialog } from "@/components/confirm-delete-dialog"
import { ClientCard, clientStatus, monthlyAtPlan } from "@/components/crm/client-card"
import { ClientFormDialog } from "@/components/crm/client-form-dialog"
import { useContractActions } from "@/components/crm/contract-card"
import { useAllocations } from "@/hooks/use-allocations"
import { useAuth } from "@/hooks/use-auth"
import {
  useClients,
  useCreateClient,
  useDeleteClient,
  useUpdateClient,
} from "@/hooks/use-clients"
import { useEngagements } from "@/hooks/use-engagements"
import { useInvoices } from "@/hooks/use-invoices"
import { useJournal } from "@/hooks/use-journal"
import { useMeetings } from "@/hooks/use-meetings"
import { useOpportunities } from "@/hooks/use-opportunities"
import { useSolutions } from "@/hooks/use-solutions"
import { useTasks } from "@/hooks/use-tasks"
import { useTimecards } from "@/hooks/use-timecards"
import { computeBurnDown, toRevenueSources } from "@/lib/engagement-burndown"
import { isRunning } from "@/lib/engagements"
import { contractUsage, runOutMonth } from "@/lib/engagements"
import { clientDeletionBlock, eurCents, invoiceClientId, isInvoiceOverdue, outstanding } from "@/lib/invoices"
import { sortMeetings } from "@/lib/meetings"
import { closestToSigning, isOpen } from "@/lib/opportunities"
import { taskClientId } from "@/lib/tasks"
import { isModuleOn } from "@/modules"

import type { Translator } from "@/lib/translate"
import type { Client } from "@/types"

/** Long enough to see most contracts run out; short enough to stay meaningful. */
const HORIZON_MONTHS = 36
/** The Status tabs' "no filter"; `?status=` holds the others. */
const ALL = "all"
const STATUSES = ["active", "prospect", "inactive"] as const


/** Said before the delete is asked for: why it will be refused, and the invoices that refuse it. */
export function ClientDeletionRefusal({ block }: { block: NonNullable<ReturnType<typeof clientDeletionBlock>> }) {
  const t = useTranslations("clients.delete")
  return (
    <>
      {block.reason === "cash" ? t("hasCash") : t("hasFic")}
      {block.invoices.map((i) =>
        // /invoices is Accounting's: without it the number is named, with nowhere to go.
        isModuleOn("accounting") ? (
          <Link key={i.id} href={`/invoices?open=${i.id}`} className="mr-3 inline-flex items-center text-foreground underline underline-offset-4 pointer-coarse:min-h-11">
            {t("invoice", { number: i.number })}
          </Link>
        ) : (
          <span key={i.id} className="mr-3 inline-block text-foreground">
            {t("invoice", { number: i.number })}
          </span>
        ),
      )}
    </>
  )
}

/**
 * Deleting a client takes its contracts, opportunities, allocations, tasks,
 * verbali, solutions and invoices with it — the one path that still deletes invoices. That
 * is a lot of data behind one button, so the dialog counts it out instead of
 * describing the cascade in the abstract.
 */
export function describeClientDeletion(
  t: Translator,
  name: string,
  contracts: number,
  opportunities: number,
  tasks: number,
  meetings: number,
  invoices = 0,
  solutions = 0,
  /** The journal entries on no solution: the others are counted with their solution. */
  entries = 0,
) {
  if (!contracts && !opportunities && !tasks && !meetings && !invoices && !solutions && !entries) {
    return t("clients.delete.nothing", { name })
  }
  const parts: string[] = []
  if (contracts) parts.push(t("clients.delete.contracts", { n: contracts }))
  if (opportunities) parts.push(t("clients.delete.opportunities", { n: opportunities }))
  if (tasks) parts.push(t("clients.delete.tasks", { n: tasks }))
  if (meetings) parts.push(t("clients.delete.meetings", { n: meetings }))
  if (invoices) parts.push(t("clients.delete.invoices", { n: invoices }))
  if (solutions) parts.push(t("clients.delete.solutions", { n: solutions }))
  if (entries) parts.push(t("clients.delete.journal", { n: entries }))
  const allocations = contracts ? t("clients.delete.allocations") : ""
  // Tasks, verbali and solutions carry no revenue, so only contracts or opportunities cost the plan.
  const plan = contracts || opportunities ? t("clients.delete.plan") : ""
  return t("clients.delete.along", { name, parts: formatList(parts), allocations, plan })
}

/**
 * The Clients page (Clients.dc): a line on where the work stands, then a catalog of clients,
 * searched and narrowed by status (`?status=`). Each card leads to the client's page, where its
 * contracts, tasks, meetings and invoices are worked on; here only New Contract, and Edit and
 * Delete on a card.
 */
export function ClientsShell() {
  const t = useTranslations()
  const { user } = useAuth()
  const [params, go] = useViewParams()
  const router = useRouter()
  const clientsQuery = useClients(user?.id)
  const engagementsQuery = useEngagements(user?.id)
  const opportunitiesQuery = useOpportunities(user?.id)
  // The burn-down: when a card's contract runs out.
  const allocationsQuery = useAllocations(user?.id)
  const tasksQuery = useTasks(user?.id)
  // Each card's Unpaid and the delete dialog's count; waited for so the figures do not pop in.
  const invoicesQuery = useInvoices(user?.id)
  // Waited for too: each card's last-meeting line must not pop in after the page.
  const meetingsQuery = useMeetings(user?.id)
  // Waited for too: each card's Solutions link and the delete dialog's count read it.
  const solutionsQuery = useSolutions(user?.id)
  // Waited for too: the delete dialog's count reads it.
  const journalQuery = useJournal(user?.id)
  // The client page reads the same collection, once, and it shares this cache entry.
  const timecardsQuery = useTimecards(user?.id)
  const { data: clients = [] } = clientsQuery
  const { data: engagements = [] } = engagementsQuery
  const { data: opportunities = [] } = opportunitiesQuery
  const { data: allocations = [] } = allocationsQuery
  const { data: tasks = [] } = tasksQuery
  const { data: invoices = [] } = invoicesQuery
  const { data: meetings = [] } = meetingsQuery
  const { data: solutions = [] } = solutionsQuery
  const { data: journal = [] } = journalQuery
  const { data: timecards = [] } = timecardsQuery

  const createClient = useCreateClient(user?.id)
  const updateClient = useUpdateClient(user?.id)
  const deleteClient = useDeleteClient(user?.id)
  const [clientFormOpen, setClientFormOpen] = useState(false)
  const [editingClient, setEditingClient] = useState<Client | null>(null)
  const [deletingClient, setDeletingClient] = useState<Client | null>(null)
  const [search, setSearch] = useState("")
  // No DialogTrigger on the client dialogs, and a menu item is gone by the time its dialog
  // closes: focus goes back by hand to the button that opened one (a card's More).
  const opener = useRef<HTMLElement | null>(null)
  const restoreFocus = (event: Event) => {
    if (!opener.current?.isConnected) return
    event.preventDefault()
    opener.current.focus()
  }

  // Same resolver the plan uses, so a client card and the projection can never
  // disagree about when a budget runs out.
  const burnDownById = useMemo(() => {
    const sources = toRevenueSources({
      engagements,
      opportunities: [],
      clients,
      scenario: "committed",
    })
    const burnDowns = computeBurnDown({
      sources,
      allocations,
      fromMonth: format(new Date(), "yyyy-MM"),
      months: HORIZON_MONTHS,
    })
    return new Map(burnDowns.map((b) => [b.sourceId, b]))
  }, [engagements, allocations, clients])
  // New Contract, from the header. After the memo: the compiler cannot tell a hook leaves its arguments alone.
  const contracts = useContractActions({ userId: user?.id, clients, engagements, allocations, invoices, onCreated: (id) => router.push(`/contracts/${id}`) })

  const gate = pageState([
    clientsQuery,
    engagementsQuery,
    opportunitiesQuery,
    allocationsQuery,
    tasksQuery,
    invoicesQuery,
    meetingsQuery,
    solutionsQuery,
    journalQuery,
    timecardsQuery,
  ])
  if (gate) return gate

  const currentMonth = format(new Date(), "yyyy-MM")
  const today = format(new Date(), "yyyy-MM-dd")
  const statusParam = params.get("status")
  const tab = STATUSES.find((s) => s === statusParam) ?? ALL
  const setTab = (value: string) => go({ status: value === ALL ? null : value })

  const invoicesOf = (id: string) => invoices.filter((i) => invoiceClientId(i, engagements) === id)
  const openTasks = tasks.filter((task) => !task.isDone)
  const refused = deletingClient ? clientDeletionBlock(invoicesOf(deletingClient.id)) : null
  // The line on top counts the whole book; the search and the tabs narrow the cards only.
  const active = engagements.filter((e) => isRunning(e, isoDate(new Date())))
  // Summed per client, as each card's Unpaid: a credit note nets within its own client.
  const owed = clients.reduce((sum, c) => sum + outstanding(invoicesOf(c.id)), 0)
  const overdue = invoices.filter((i) => isInvoiceOverdue(i)).length

  const q = search.trim().toLowerCase()
  const matching = clients
    .filter((c) => !q || [c.name, c.vatNumber, c.contactName, c.email].some((f) => f?.toLowerCase().includes(q)))
    .map((c) => ({ client: c, status: clientStatus(c, engagements) }))
  const shown = tab === ALL ? matching : matching.filter((m) => m.status === tab)

  const newClient = (from: HTMLElement) => {
    contracts.cancel()
    opener.current = from
    setEditingClient(null)
    setClientFormOpen(true)
  }

  return (
    <div className="flex flex-col gap-6 sm:gap-7">
      <PageHeader
        title={t("clients.title")}
        subtitle={isModuleOn("accounting") ? t("clients.subtitle") : t("clients.subtitleNoInvoices")}
        actions={
          <>
            <Button size="lg" variant="outline" aria-haspopup="dialog" onClick={(ev) => contracts.newContract(ev.currentTarget)}>
              <Plus aria-hidden />
              {t("clients.newContract")}
            </Button>
            <Button size="lg" aria-haspopup="dialog" onClick={(ev) => newClient(ev.currentTarget)}>
              <Plus aria-hidden />
              {t("clients.newClient")}
            </Button>
          </>
        }
      />

      {clients.length === 0 ? (
        <EmptyPrompt title={t("clients.empty.title")} description={t("clients.empty.description")} />
      ) : (
        <>
          {/* Where the work stands, in one line: contracts, money, tasks. */}
          <div className="rounded-xl border border-hairline bg-sidebar px-4 py-3.5 sm:px-[18px]">
            <MetaRow className="gap-x-7 gap-y-2 text-foreground max-sm:flex-col max-sm:items-start">
              {/* Two facts on a desktop; one line, joined by "·", on a phone (Clients-phone.dc). */}
              <span className="sm:contents">
                {active.length === 0 ? (
                  <span className="font-medium">{t("clients.summary.noActive")}</span>
                ) : (
                  <>
                    <span className="font-medium">{t("clients.summary.active", { n: active.length })}</span>
                    <span className="tabular-nums text-subtle-foreground">
                      <span className="sm:hidden">{" · "}</span>
                      <span className="text-foreground">
                        {eurCents(active.reduce((sum, e) => sum + monthlyAtPlan(e, currentMonth), 0))}
                      </span>{" "}
                      {t("clients.summary.atPlan")}
                    </span>
                  </>
                )}
              </span>
              {isModuleOn("accounting") && (
                <StatusDot tone={overdue ? "danger" : owed ? "warning" : "success"}>
                  {owed === 0 && overdue === 0 ? (
                    t("clients.summary.nothingOwed")
                  ) : (
                    <span className="text-subtle-foreground">
                      {t.rich("clients.summary.unpaid", {
                        amount: eurCents(owed),
                        late: overdue ? t("clients.summary.overdue", { n: overdue }) : t("clients.summary.nothingOverdue"),
                        num: (chunks) => <span className="tabular-nums text-foreground">{chunks}</span>,
                        link: (chunks) => (
                          <Link
                            href="/invoices"
                            className="rounded-sm text-foreground underline underline-offset-4 hover:decoration-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:-my-3 pointer-coarse:py-3"
                          >
                            {chunks}
                          </Link>
                        ),
                      })}
                    </span>
                  )}
                </StatusDot>
              )}
              <span className="text-subtle-foreground">
                {t("clients.summary.openTasks", { n: openTasks.length })}
                {/* The phone board says whose. */}
                <span className="sm:hidden">
                  {" "}
                  {t("clients.summary.acrossClients", { n: new Set(openTasks.map((task) => taskClientId(task, engagements))).size })}
                </span>
              </span>
            </MetaRow>
          </div>

          <FilterBar
            search={{
              label: t("clients.search.label"),
              // Clients-phone.dc's copy: the desktop board's "…contact or email…" is cut off on a phone.
              placeholder: t("clients.search.placeholder"),
              value: search,
              onChange: setSearch,
            }}
          />

          <StatusTabs
            aria-label={t("clients.tabs.label")}
            value={tab}
            onValueChange={setTab}
            items={[
              { value: ALL, label: t("clients.tabs.all"), count: matching.length },
              ...STATUSES.map((s) => ({ value: s, label: t(`clients.tabs.${s}`), count: matching.filter((m) => m.status === s).length })),
            ]}
          >
            {shown.length === 0 ? (
              <EmptyPrompt
                variant="inline"
                title={t("clients.noMatch")}
                action={
                  <Button
                    variant="outline"
                    onClick={() => {
                      setSearch("")
                      setTab(ALL)
                    }}
                  >
                    {t("consulting.common.showAll")}
                  </Button>
                }
              />
            ) : (
              <div className="grid grid-cols-[repeat(auto-fill,minmax(min(420px,100%),1fr))] gap-3 sm:gap-5">
                {shown.map(({ client, status }) => (
                  <ClientCard
                    key={client.id}
                    client={client}
                    status={status}
                    contracts={engagements.filter((e) => e.clientId === client.id)}
                    invoices={invoicesOf(client.id)}
                    deals={opportunities.filter((o) => o.clientId === client.id && isOpen(o)).sort(closestToSigning)}
                    openTasks={openTasks.filter((task) => taskClientId(task, engagements) === client.id)}
                    meetings={sortMeetings(meetings.filter((m) => m.clientId === client.id))}
                    solutions={solutions.filter((x) => x.clientId === client.id).length}
                    exhaustionMonth={(id) => {
                      // Worked past the budget: the client page says so and names no month, and so does this.
                      const usage = engagements.find((e) => e.id === id)
                      const u = usage && contractUsage({ engagement: usage, timecards, cells: [], today })
                      return runOutMonth(u, burnDownById.get(id)?.exhaustionMonth ?? null)
                    }}
                    onEdit={(from) => {
                      contracts.cancel()
                      opener.current = from
                      setEditingClient(client)
                      setClientFormOpen(true)
                    }}
                    onDelete={(from) => {
                      contracts.cancel()
                      opener.current = from
                      setDeletingClient(client)
                    }}
                  />
                ))}
              </div>
            )}
          </StatusTabs>
        </>
      )}

      <ClientFormDialog
        open={clientFormOpen}
        onOpenChange={setClientFormOpen}
        onCloseAutoFocus={restoreFocus}
        client={editingClient}
        isPending={createClient.isPending || updateClient.isPending}
        onSubmit={(values, changed) => {
          if (editingClient) {
            if (Object.keys(changed).length === 0) return setClientFormOpen(false)
            updateClient.mutate(
              { id: editingClient.id, input: changed },
              { onSuccess: () => setClientFormOpen(false) },
            )
          } else {
            createClient.mutate(values, {
              onSuccess: (created) => {
                setClientFormOpen(false)
                router.push(`/clients/${created.id}`)
              },
            })
          }
        }}
      />

      {contracts.dialogs}

      <ConfirmDeleteDialog
        open={!!deletingClient}
        onOpenChange={(open) => !open && setDeletingClient(null)}
        onCloseAutoFocus={restoreFocus}
        title={t("clients.delete.title")}
        description={
          refused ? (
            <ClientDeletionRefusal block={refused} />
          ) : deletingClient
            ? describeClientDeletion(
                t,
                deletingClient.name,
                engagements.filter((e) => e.clientId === deletingClient.id).length,
                opportunities.filter((o) => o.clientId === deletingClient.id).length,
                tasks.filter((task) => taskClientId(task, engagements) === deletingClient.id).length,
                meetings.filter((m) => m.clientId === deletingClient.id).length,
                invoicesOf(deletingClient.id).length,
                solutions.filter((x) => x.clientId === deletingClient.id).length,
                journal.filter((j) => j.clientId === deletingClient.id && !j.solutionId).length,
              )
            : ""
        }
        isPending={deleteClient.isPending}
        cancelLabel={refused ? t("amend.ok") : undefined}
        onConfirm={
          refused
            ? undefined
            : () => {
                if (deletingClient) deleteClient.mutate(deletingClient.id, { onSuccess: () => setDeletingClient(null) })
              }
        }
      />
    </div>
  )
}
