"use client"

import { isoDate } from "@alter-ego/kernel/dates"
import { OnThisPage } from "@alter-ego/ui/page/on-this-page"
import { pageState } from "@alter-ego/ui/page/page-state"
import { useRecordTitle } from "@alter-ego/ui/record-title"
import { Button } from "@alter-ego/ui/ui/button"
import { useViewParams } from "@alter-ego/ui/use-view-params"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { useTranslations } from "next-intl"
import { useEffect, useRef } from "react"

import { ContractBillingSection } from "@/components/contract/contract-billing"
import { ContractNumbersStrip, monthName } from "@/components/contract/contract-figures"
import { ContractHeader, type Signal } from "@/components/contract/contract-header"
import { ContractNumbers } from "@/components/contract/contract-numbers"
import { ContractSolution, solutionOf } from "@/components/contract/contract-solution"
import { ContractSummary } from "@/components/contract/contract-summary"
import { ContractTasks } from "@/components/contract/contract-tasks"
import { ContractTerms } from "@/components/contract/contract-terms"
import { DayByDay, type DayByDayHandle } from "@/components/contract/day-by-day"
import { useContractActions } from "@/components/crm/contract-card"
import { HoursWaiting } from "@/components/plan/hours-waiting"
import { useAllocations } from "@/hooks/use-allocations"
import { useAssignments } from "@/hooks/use-assignments"
import { useAuth } from "@/hooks/use-auth"
import { useClients } from "@/hooks/use-clients"
import { useCollaborators } from "@/hooks/use-collaborators"
import { useEngagements } from "@/hooks/use-engagements"
import { useInvoices } from "@/hooks/use-invoices"
import { useJournal } from "@/hooks/use-journal"
import { useMeetings } from "@/hooks/use-meetings"
import { useOpportunities } from "@/hooks/use-opportunities"
import { useSolutions } from "@/hooks/use-solutions"
import { useTasks } from "@/hooks/use-tasks"
import { useTimecards } from "@/hooks/use-timecards"
import { contractFigures } from "@/lib/contract-page"
import { dayByDay, shownMonth } from "@/lib/day-by-day"
import { engagementLabel } from "@/lib/engagements"
import { openThreads } from "@/lib/journal-threads"
import { MEETING_HEALTH, formatMeetingDate, healthByContract } from "@/lib/meetings"
import { unfiledOn } from "@/lib/solutions"
import { isTaskOverdue, sortTasks } from "@/lib/tasks"
import { hoursWaiting } from "@/lib/timecards"
import { isModuleOn } from "@/modules"

/** One contract's own page. The figures come from lib/contract-page; each section has a file of its own. */
export function ContractPage({ contractId }: { contractId: string }) {
  const t = useTranslations()
  const router = useRouter()
  const { user } = useAuth()
  const userId = user?.id
  const invoicing = isModuleOn("accounting")
  const clientsQuery = useClients(userId)
  const engagementsQuery = useEngagements(userId)
  const invoicesQuery = useInvoices(invoicing ? userId : undefined)
  const allocationsQuery = useAllocations(userId)
  const timecardsQuery = useTimecards(userId)
  const assignmentsQuery = useAssignments(userId)
  const collaboratorsQuery = useCollaborators(userId)
  const solutionsQuery = useSolutions(userId)
  const opportunitiesQuery = useOpportunities(userId)
  const tasksQuery = useTasks(userId)
  const meetingsQuery = useMeetings(userId)
  // The whole journal, read once: threads and replaced decisions reach past this contract.
  const journalQuery = useJournal(userId)
  const [params] = useViewParams()
  const day = useRef<DayByDayHandle>(null)
  const clients = clientsQuery.data ?? []
  const engagements = engagementsQuery.data ?? []
  const invoices = invoicing ? (invoicesQuery.data ?? []) : []
  const allocations = allocationsQuery.data ?? []
  const contracts = useContractActions({ userId, clients, engagements, allocations, invoices, onDeleted: () => router.push("/contracts") })

  const named = engagements.find((e) => e.id === contractId)
  useRecordTitle(named && engagementLabel(named))

  const gate = pageState([
    clientsQuery, engagementsQuery, ...(invoicing ? [invoicesQuery] : []), allocationsQuery, timecardsQuery,
    assignmentsQuery, collaboratorsQuery, solutionsQuery, opportunitiesQuery, tasksQuery, meetingsQuery, journalQuery,
  ])
  const loaded = gate === null
  useEffect(() => {
    // The sections are not there while the spinner stands in for them: scroll to the hash once they are.
    if (loaded && location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView()
  }, [loaded])
  if (gate) return gate

  const engagement = engagements.find((e) => e.id === contractId)
  if (!engagement) {
    return (
      <div className="py-16 text-center">
        <p className="text-muted-foreground">{t("contractPage.notFound")}</p>
        <Button asChild variant="link" className="mt-2">
          <Link href="/contracts">{t("contractPage.back")}</Link>
        </Button>
      </div>
    )
  }

  const today = isoDate(new Date())
  const timecards = timecardsQuery.data ?? []
  const assignments = assignmentsQuery.data ?? []
  const opportunities = opportunitiesQuery.data ?? []
  const tasks = tasksQuery.data ?? []
  const solutions = solutionsQuery.data ?? []
  const client = clients.find((c) => c.id === engagement.clientId)
  const opportunity = opportunities.find((o) => o.id === engagement.opportunityId)
  const figures = contractFigures({ engagement, engagements, timecards, invoices, allocations, assignments, collaborators: collaboratorsQuery.data ?? [], today })

  const journal = journalQuery.data ?? []
  const meetings = meetingsQuery.data ?? []
  const threads = openThreads(journal, today).filter((x) => x.entry.engagementId === engagement.id)
  const collaborators = collaboratorsQuery.data ?? []
  const solution = solutionOf(engagement.id, solutions, opportunities)
  const meetingsHref = `/clients/${engagement.clientId}#meetings`
  const call = healthByContract(meetings).get(engagement.id)
  const open = sortTasks(tasks.filter((k) => k.engagementId === engagement.id && !k.isDone))
  const overdue = open.filter((k) => isTaskOverdue(k))
  const shortDate = (d: Date) => formatMeetingDate(isoDate(d), "d MMM")
  const days = dayByDay({ engagementId: engagement.id, entries: journal, meetings, timecards, collaborators })
  const openMonth = shownMonth(params.get("month"), days, figures).month
  const signals: Signal[] = []
  if (figures.state === "future") {
    signals.push({ key: "start", href: "#terms", text: t("contractPage.state.future", { month: monthName(engagement.startMonth!, figures.currentMonth) }) })
  }
  if (engagement.isActive && client) {
    signals.push(
      call?.health
        ? {
            key: "call",
            href: "#day",
            tone: MEETING_HEALTH[call.health].tone,
            text: t("contractPage.signals.call", { health: t(`consulting.health.${call.health}`), date: formatMeetingDate(call.date, "d MMM") }),
          }
        : { key: "call", href: meetingsHref, text: t("contractPage.signals.noCall") },
    )
  }
  if (overdue.length) {
    signals.push({ key: "overdue", href: "#tasks", tone: "danger", text: t("contractPage.signals.overdue", { n: overdue.length, date: shortDate(overdue[0].dueDate!) }) })
  } else if (open.length) {
    signals.push({ key: "tasks", href: "#tasks", text: t("contractPage.signals.open", { n: open.length, due: open[0].dueDate ? shortDate(open[0].dueDate) : "none" }) })
  }
  if (invoicing && figures.due.length) {
    signals.push({ key: "due", href: "#billing", tone: "warning", text: t("contractPage.signals.due", { n: figures.due.length }) })
  } else if (invoicing && figures.bills.length && figures.provisional.amount === 0 && figures.unassigned === 0) {
    signals.push({ key: "billed", href: "#billing", tone: "success", text: t("contractPage.signals.allInvoiced") })
  }

  if (threads.length) {
    signals.push({ key: "threads", href: "#day", tone: "info", text: t("contractPage.signals.thread", { n: threads.length, days: threads[0].days }) })
  }

  // The page's sections, in order.
  const sections = [
    {
      id: "day",
      label: t("contractPage.day.title"),
      count: journal.filter((x) => x.engagementId === engagement.id).length + meetings.filter((m) => m.engagementId === engagement.id).length || undefined,
      node: (
        <DayByDay
          ref={day}
          userId={userId}
          engagement={engagement}
          today={today}
          client={client}
          figures={figures}
          meetings={meetings}
          unfiled={unfiledOn(journal, engagement.id, solutions, opportunities)}
          journal={journal}
          solutionId={solution?.clientId === engagement.clientId ? solution.id : null}
          timecards={timecards}
          engagements={engagements}
          allocations={allocations}
          assignments={assignments}
          collaborators={collaborators}
        />
      ),
    },
    { id: "numbers", label: t("contractPage.numbers.title"), node: <ContractNumbers figures={figures} invoicing={invoicing} openMonth={openMonth} onMonth={(ym) => day.current?.showMonth(ym)} /> },
    ...(invoicing
      ? [{
          id: "billing",
          label: t("clientPage.sec.billing"),
          count: figures.bills.length || undefined,
          node: <ContractBillingSection userId={userId} engagement={engagement} engagements={engagements} figures={figures} invoices={invoices} />,
        }]
      : []),
    {
      id: "solution",
      label: t("contractPage.solution.title"),
      // With no solution there is no section, so no entry either: the link to create one stays.
      listed: !!solutionOf(engagement.id, solutions, opportunities),
      node: <ContractSolution userId={userId} engagement={engagement} solutions={solutions} clients={clients} engagements={engagements} opportunities={opportunities} />,
    },
    {
      id: "tasks",
      label: t("nav.item.tasks"),
      count: open.length || undefined,
      node: <ContractTasks userId={userId} engagement={engagement} clients={clients} engagements={engagements} tasks={tasks} />,
    },
    {
      id: "terms",
      label: t("contractPage.terms.title"),
      node: <ContractTerms engagement={engagement} figures={figures} assignments={assignments} collaborators={collaboratorsQuery.data ?? []} opportunity={opportunity} />,
    },
  ]

  return (
    // Keyed by the contract: the folds and the open quarter start over on another one.
    <div key={engagement.id} className="flex flex-col gap-6">
      <ContractHeader engagement={engagement} client={client} opportunity={opportunity} figures={figures} actions={contracts.actions} signals={signals} onAdd={() => day.current?.add()} />
      <div className="grid items-start gap-3.5 xl:grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)]">
        <ContractSummary userId={userId} engagement={engagement} timecards={timecards} today={today} />
        <ContractNumbersStrip engagement={engagement} figures={figures} invoicing={invoicing} />
      </div>
      <HoursWaiting {...hoursWaiting({ engagement, allocations, timecards, today })} currentMonth={figures.currentMonth} />
      {/* Summary beside figures, and the index beside the sections, from xl: below it the app sidebar leaves too little. */}
      <div className="flex flex-col gap-6 xl:flex-row xl:gap-12">
        <OnThisPage
          aria-label={t("clientPage.sections")}
          className="lg:max-xl:hidden"
          items={sections.filter((s) => !("listed" in s) || s.listed).map(({ id, label, ...s }) => ({ id, label, count: "count" in s ? s.count : undefined }))}
        />
        <div className="flex min-w-0 flex-1 flex-col gap-6">
          {sections.map((s) => (
            <div key={s.id}>{s.node}</div>
          ))}
        </div>
      </div>
      {contracts.dialogs}
    </div>
  )
}
