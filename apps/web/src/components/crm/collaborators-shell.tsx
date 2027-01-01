"use client"

import { laidOver, onlyChanged } from "@alter-ego/kernel/changes"
import { eur } from "@alter-ego/kernel/currency"
import { EmptyPrompt } from "@alter-ego/ui/page/empty-prompt"
import { MetaRow } from "@alter-ego/ui/page/meta-row"
import { PageHeader } from "@alter-ego/ui/page/page-header"
import { pageState } from "@alter-ego/ui/page/page-state"
import { StatusTabs } from "@alter-ego/ui/page/status-tabs"
import { Button } from "@alter-ego/ui/ui/button"
import { useViewParams } from "@alter-ego/ui/use-view-params"
import { format } from "date-fns"
import { Plus } from "lucide-react"
import { useTranslations } from "next-intl"
import { useRef, useState } from "react"

import { ConfirmDeleteDialog } from "@/components/confirm-delete-dialog"
import { CollaboratorCard, type OnContract } from "@/components/crm/collaborator-card"
import { CollaboratorFormDialog } from "@/components/crm/collaborator-form-dialog"
import { useAllocations } from "@/hooks/use-allocations"
import { useAssignments } from "@/hooks/use-assignments"
import { useAuth } from "@/hooks/use-auth"
import { useClients } from "@/hooks/use-clients"
import {
  useCollaborators,
  useCreateCollaborator,
  useDeleteCollaborator,
  useUpdateCollaborator,
} from "@/hooks/use-collaborators"
import { useCompanyExpenses } from "@/hooks/use-company-expenses"
import { useEngagements } from "@/hooks/use-engagements"
import { useOpportunities } from "@/hooks/use-opportunities"
import { useTimecards } from "@/hooks/use-timecards"
import { countedIn, liveAssignments, onContract } from "@/lib/assignment-plan"
import { assignmentUsage } from "@/lib/assignments"
import { earlierGapBlock, lastQuarterBlock } from "@/lib/collaborator-invoices"
import { monthlyFees, plannedQuarter } from "@/lib/collaborators"
import { useCrmMessages } from "@/lib/crm-messages"
import { toRevenueSources } from "@/lib/engagement-burndown"
import { engagementLabel } from "@/lib/engagements"
import { buildProjection } from "@/lib/projection"
import { planCells } from "@/lib/timecards"
import { isModuleOn } from "@/modules"
import { MAX_FEE_CHANGES, collaboratorSchemas } from "@/types/schemas"

import type { Collaborator, CollaboratorFee } from "@/types"

type Filter = "all" | "active" | "inactive"
const PLAN_MONTHS = 12

function quarterOf(date: Date): { year: number; q: 1 | 2 | 3 | 4 } {
  return { year: date.getFullYear(), q: (Math.floor(date.getMonth() / 3) + 1) as 1 | 2 | 3 | 4 }
}

/** The Collaborators page: a strip of what the fixed fees cost, All / Active / Inactive, one card each. */
export function CollaboratorsShell() {
  const t = useTranslations()
  const messages = useCrmMessages()
  const { user } = useAuth()
  const collaboratorsQuery = useCollaborators(user?.id)
  // The dialog's preview: the Plan's net with this fee in it, from the Plan's own inputs.
  const clientsQuery = useClients(user?.id)
  const engagementsQuery = useEngagements(user?.id)
  const opportunitiesQuery = useOpportunities(user?.id)
  const allocationsQuery = useAllocations(user?.id)
  const hasAccounting = isModuleOn("accounting")
  const expensesQuery = useCompanyExpenses(hasAccounting ? user?.id : undefined)
  const assignmentsQuery = useAssignments(user?.id)
  const timecardsQuery = useTimecards(user?.id)
  const { data: collaborators = [] } = collaboratorsQuery
  const { data: clients = [] } = clientsQuery
  const { data: engagements = [] } = engagementsQuery
  const { data: opportunities = [] } = opportunitiesQuery
  const { data: allocations = [] } = allocationsQuery
  const { data: expenses = [] } = expensesQuery
  const { data: assignments = [] } = assignmentsQuery
  const { data: timecards = [] } = timecardsQuery

  const createCollaborator = useCreateCollaborator(user?.id)
  const updateCollaborator = useUpdateCollaborator(user?.id)
  const deleteCollaborator = useDeleteCollaborator(user?.id)
  const [formOpen, setFormOpen] = useState(false)
  const [editing, setEditing] = useState<Collaborator | null>(null)
  const [deleting, setDeleting] = useState<Collaborator | null>(null)
  const [params, go] = useViewParams()
  const filter: Filter = (["active", "inactive"] as const).find((s) => s === params.get("status")) ?? "all"
  // No DialogTrigger: focus goes back by hand to the button that opened a dialog (a card's More).
  const opener = useRef<HTMLElement | null>(null)
  const restoreFocus = (event: Event) => {
    if (!opener.current?.isConnected) return
    event.preventDefault()
    opener.current.focus()
  }

  /** Which opening of the form is on screen: a save that reads first writes nothing once it has closed. */
  const session = useRef(0)
  const setShown = (next: boolean) => {
    if (!next) session.current++
    setFormOpen(next)
  }

  /**
   * The fee is stored whole. What the dialog changed of it is applied to the fee as stored now: its
   * amount and months one by one, its changes by month. Checked again as a whole, on that record.
   */
  const feeOnStored = (opened: CollaboratorFee | null, edited: CollaboratorFee, stored: CollaboratorFee | null): CollaboratorFee => {
    // Switched on here: nothing was opened with, so all of it is the page's, and chat's changes stay.
    if (!opened) return checked({ ...edited, changes: merged([], edited.changes, stored?.changes ?? []) })
    if (!stored) throw new Error(t("collaborators.form.feeRemoved"))
    const { changes: before, ...was } = opened
    const { changes: after, ...is } = edited
    return checked({ ...stored, ...onlyChanged(was, is), changes: merged(before, after, stored.changes) })
  }
  const merged = (...lists: [CollaboratorFee["changes"], CollaboratorFee["changes"], CollaboratorFee["changes"]]) =>
    laidOver(...lists, (c) => c.from).sort((a, b) => a.from.localeCompare(b.from))
  const checked = (fee: CollaboratorFee) => {
    if (fee.changes.length > MAX_FEE_CHANGES) throw new Error(t("collaborators.form.tooManyChanges", { max: MAX_FEE_CHANGES }))
    const parsed = collaboratorSchemas(messages).fee.safeParse(fee)
    // The form checked its own values: this comes from what changed meanwhile, which it does not show.
    if (!parsed.success) throw new Error(t("lists.changedRefused", { reason: parsed.error.issues[0].message.replace(/\.?$/, ".") }))
    return parsed.data
  }

  const gate = pageState([collaboratorsQuery, clientsQuery, engagementsQuery, opportunitiesQuery, allocationsQuery, ...(hasAccounting ? [expensesQuery] : []), assignmentsQuery, timecardsQuery])
  if (gate) return gate

  const now = new Date()
  const currentMonth = format(now, "yyyy-MM")
  const thisQuarter = quarterOf(now)
  const nextQuarter = quarterOf(new Date(now.getFullYear(), now.getMonth() + 3, 1))
  const active = collaborators.filter((c) => c.isActive)
  const shown = filter === "all" ? collaborators : collaborators.filter((c) => c.isActive === (filter === "active"))

  /** The Plan's net, next 12 months, committed contracts only, with the draft in place of what is stored. */
  const planNet = (draft: { isActive: boolean; fee: CollaboratorFee | null }) => {
    const others = collaborators.filter((c) => c.id !== editing?.id)
    const me = { ...(editing ?? { id: "draft", userId: "", name: "", type: "company" as const, notes: null, createdAt: now, updatedAt: now }), ...draft }
    const months = buildProjection({
      sources: toRevenueSources({ engagements, opportunities, clients, scenario: "committed" }),
      allocations,
      fromMonth: currentMonth,
      months: PLAN_MONTHS,
      companyExpenses: expenses,
      collaborators: [...others, me],
      assignments,
    })
    return months.reduce((sum, m) => sum + m.revenue - m.costs, 0)
  }

  const today = format(now, "yyyy-MM-dd")
  const cells = planCells(engagements, allocations, currentMonth)
  const live = liveAssignments(assignments, collaborators)
  const onContracts = (c: Collaborator): OnContract[] =>
    assignments.flatMap((a) => {
      const e = engagements.find((x) => x.id === a.engagementId)
      if (a.collaboratorId !== c.id || !e) return []
      const client = clients.find((x) => x.id === e.clientId)?.name
      return [{ assignment: a, engagement: e, client: client ?? "", name: `${client ?? ""} · ${engagementLabel(e)}`, usage: assignmentUsage(a, e, timecards, today, countedIn(a, onContract(live, e.id), cells, currentMonth)) }]
    })
  const planned = (c: Collaborator) => {
    const of = (r: { year: number; q: 1 | 2 | 3 | 4 }) => plannedQuarter(c, { assignments, live, cells }, r)
    return { thisQuarter: of(thisQuarter), nextQuarter: of(nextQuarter) }
  }

  // Without Accounting the costs are not read, so "nothing invoiced" would be false: no blocks at all.
  const invoiced = new Map(hasAccounting ? collaborators.map((c) => [c.id, lastQuarterBlock(c, { assignments, timecards, expenses, today }, t)]) : [])
  const earlier = new Map(hasAccounting ? collaborators.map((c) => [c.id, earlierGapBlock(c, { assignments, timecards, expenses, today }, t)]) : [])
  const notInvoiced = [...invoiced.values(), ...earlier.values()].reduce((s, b) => s + (b?.gap ?? 0), 0)

  // The backend refuses to delete someone with days logged: say so first, and offer Inactive.
  const hasDays = !!deleting && timecards.some((c) => c.collaboratorId === deleting.id)

  const open = (c: Collaborator | null, from: HTMLElement | null) => {
    opener.current = from
    session.current++
    setEditing(c)
    setFormOpen(true)
  }

  return (
    <div className="flex flex-col gap-6 sm:gap-7">
      <PageHeader
        title={t("collaborators.title")}
        subtitle={
          <>
            <span className="max-sm:hidden">{t("collaborators.subtitleDesktop")}</span>
            <span className="sm:hidden">{t("collaborators.subtitleMobile")}</span>
          </>
        }
        actions={
          <Button size="lg" aria-haspopup="dialog" aria-label={t("collaborators.new")} onClick={(ev) => open(null, ev.currentTarget)}>
            <Plus aria-hidden />
            <span aria-hidden className="max-sm:hidden">{t("collaborators.new")}</span>
            <span aria-hidden className="sm:hidden">{t("collaborators.newShort")}</span>
          </Button>
        }
      />

      {collaborators.length === 0 ? (
        <EmptyPrompt title={t("collaborators.empty.title")} description={t("collaborators.empty.description")} />
      ) : (
        <>
          <div className="rounded-xl border border-hairline bg-sidebar px-4 py-3.5 sm:px-[18px]">
            <MetaRow className="gap-x-7 gap-y-2 text-foreground max-sm:flex-col max-sm:items-start">
              <span className="font-medium">{t("collaborators.strip.active", { n: active.length })}</span>
              <span className="tabular-nums text-subtle-foreground max-sm:hidden">
                {t.rich("collaborators.strip.fees", { amount: eur(monthlyFees(collaborators, currentMonth)), num: (chunks) => <span className="text-foreground">{chunks}</span> })}
              </span>
              <span className="tabular-nums text-subtle-foreground">
                {t.rich("collaborators.strip.quarter", {
                  amount: eur(active.reduce((s, c) => s + planned(c).thisQuarter.total, 0)),
                  num: (chunks) => <span className="text-foreground">{chunks}</span>,
                })}
                <span className="max-sm:hidden">{t("collaborators.strip.quarterOf", { q: thisQuarter.q, year: thisQuarter.year })}</span>
              </span>
              {notInvoiced > 0 && (
                <span className="tabular-nums font-medium text-info-soft-foreground">{t("collaborators.strip.notInvoiced", { amount: eur(notInvoiced) })}</span>
              )}
            </MetaRow>
          </div>

          <StatusTabs
            aria-label={t("collaborators.tabs.aria")}
            value={filter}
            onValueChange={(v) => go({ status: v === "all" ? null : v })}
            items={[
              { value: "all", label: t("collaborators.tabs.all"), count: collaborators.length },
              { value: "active", label: t("collaborators.tabs.active"), count: active.length },
              { value: "inactive", label: t("collaborators.tabs.inactive"), count: collaborators.length - active.length },
            ]}
          >
            <div className="grid grid-cols-[repeat(auto-fill,minmax(min(420px,100%),1fr))] gap-3 sm:gap-5">
              {shown.map((c) => (
                <CollaboratorCard
                  key={c.id}
                  collaborator={c}
                  onContracts={onContracts(c)}
                  planned={planned(c)}
                  invoiced={invoiced.get(c.id)}
                  earlier={earlier.get(c.id)}
                  currentMonth={currentMonth}
                  thisQuarter={thisQuarter}
                  nextQuarter={nextQuarter}
                  onEdit={(from) => open(c, from)}
                  onDelete={(from) => {
                    opener.current = from
                    setDeleting(c)
                  }}
                />
              ))}
            </div>
          </StatusTabs>
        </>
      )}

      <CollaboratorFormDialog
        open={formOpen}
        onOpenChange={setShown}
        onCloseAutoFocus={restoreFocus}
        collaborator={editing}
        isPending={createCollaborator.isPending || updateCollaborator.isPending}
        planNet={planNet}
        onDelete={editing ? () => { setShown(false); setDeleting(editing) } : undefined}
        onSubmit={(values, changed) => {
          if (editing) {
            if (Object.keys(changed).length === 0) return setFormOpen(false)
            const at = session.current
            const { fee } = changed
            // Switched off writes null, whatever the stored fee holds.
            const input = fee
              ? (stored: Collaborator) => (session.current === at ? { ...changed, fee: feeOnStored(editing.fee, fee, stored.fee) } : null)
              : changed
            updateCollaborator.mutate({ id: editing.id, input }, { onSuccess: (written) => written && setShown(false) })
          }
          // Stays open on the new record: On Contracts needs its id.
          else createCollaborator.mutate(values, { onSuccess: setEditing })
        }}
      />

      <ConfirmDeleteDialog
        open={!!deleting}
        onOpenChange={(o) => !o && setDeleting(null)}
        onCloseAutoFocus={restoreFocus}
        title={t("collaborators.delete.title")}
        description={deleting ? t(hasDays ? "collaborators.delete.hasDays" : "collaborators.delete.description", { name: deleting.name, active: deleting.isActive ? "yes" : "no" }) : ""}
        isPending={deleteCollaborator.isPending || updateCollaborator.isPending}
        confirmLabel={hasDays ? t("collaborators.delete.makeInactive") : undefined}
        pendingLabel={hasDays ? t("consulting.common.saving") : undefined}
        cancelLabel={hasDays && !deleting?.isActive ? t("amend.ok") : undefined}
        onConfirm={
          !deleting || (hasDays && !deleting.isActive)
            ? undefined
            : () => {
                const done = { onSuccess: () => setDeleting(null) }
                if (hasDays) updateCollaborator.mutate({ id: deleting.id, input: { isActive: false } }, done)
                else deleteCollaborator.mutate(deleting.id, done)
              }
        }
      />
    </div>
  )
}
