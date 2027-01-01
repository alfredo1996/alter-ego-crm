"use client"


import { laidOver, onlyChanged, same as unchanged } from "@alter-ego/kernel/changes"
import { decimal } from "@alter-ego/kernel/currency"
import { formatYearMonth } from "@alter-ego/kernel/dates"
import { ContentCard } from "@alter-ego/ui/page/content-card"
import { EmptyPrompt } from "@alter-ego/ui/page/empty-prompt"
import { InlineEditor } from "@alter-ego/ui/page/inline-editor"
import { MetaRow, StatusDot } from "@alter-ego/ui/page/meta-row"
import { OnThisPage } from "@alter-ego/ui/page/on-this-page"
import { PageHeader } from "@alter-ego/ui/page/page-header"
import { pageState } from "@alter-ego/ui/page/page-state"
import { ProgressBar, SegmentedProgress } from "@alter-ego/ui/page/progress"
import { SectionHeader } from "@alter-ego/ui/page/section-header"
import { StatusPill, TagList } from "@alter-ego/ui/page/status-pill"
import { Timeline } from "@alter-ego/ui/page/timeline"
import { useRecordTitle } from "@alter-ego/ui/record-title"
import { badgeVariants } from "@alter-ego/ui/ui/badge"
import { Button } from "@alter-ego/ui/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@alter-ego/ui/ui/dialog"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@alter-ego/ui/ui/dropdown-menu"
import { Input } from "@alter-ego/ui/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@alter-ego/ui/ui/select"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@alter-ego/ui/ui/tabs"
import { toast } from "@alter-ego/ui/use-toast"
import { lastAddress } from "@alter-ego/ui/use-view-params"
import { cn } from "@alter-ego/ui/utils"
import { format } from "date-fns"
import { Flag, MoreHorizontal, Pencil, Plus, Trash2, X } from "lucide-react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { useTranslations } from "next-intl"
import { Fragment, useEffect, useRef, useState, type ReactNode } from "react"
import { flushSync } from "react-dom"

import { ConfirmDeleteDialog } from "@/components/confirm-delete-dialog"
import { LogWorkDialog } from "@/components/crm/log-work-dialog"
import { PresentBanner, PresentButton } from "@/components/crm/present-controls"
import { SolutionFormDialog } from "@/components/crm/solution-form-dialog"
import { SolutionGraph } from "@/components/crm/solution-graph"
import { SolutionJournal } from "@/components/crm/solution-journal"
import { SolutionRoad } from "@/components/crm/solution-road"
import { StepDialog, type RoadWrite, type StepPayerOption } from "@/components/crm/step-dialog"
import { NewTaskForm, newTaskInitial } from "@/components/crm/task-board"
import { TaskDetailDialog } from "@/components/crm/task-detail-dialog"
import { ClientLink, ContractLink } from "@/components/entity-link"
import { useLeaveGuard } from "@/components/use-leave-guard"
import { useAuth } from "@/hooks/use-auth"
import { useClients } from "@/hooks/use-clients"
import { useEngagements } from "@/hooks/use-engagements"
import { useJournal } from "@/hooks/use-journal"
import { useMeetings } from "@/hooks/use-meetings"
import { useOpportunities } from "@/hooks/use-opportunities"
import { usePresent } from "@/hooks/use-present"
import { useDeleteSolution, useSolutions, useUpdateSolution } from "@/hooks/use-solutions"
import { useCreateTask, useTasks } from "@/hooks/use-tasks"
import { useTimecards } from "@/hooks/use-timecards"
import { useCrmMessages } from "@/lib/crm-messages"
import { contractUnit, countIn, engagementLabel, inContractUnit, isOverBudget } from "@/lib/engagements"
import { openThreads } from "@/lib/journal-threads"
import { MEETING_HEALTH, formatMeetingDate, healthByContract, sortMeetings } from "@/lib/meetings"
import { OPEN_STAGES, STAGE_TONE } from "@/lib/opportunities"
import { SOLUTION_STATUS, contractStateLabel, followStep, historyEntries, isStepLate, lineLabel, moveStep, nowStep, pipelineSteps, sectionsFor, solutionContractIds, shortDay, soleTitle, stepContract, stepUsage } from "@/lib/solutions"
import { isTaskOverdue, sortTasks } from "@/lib/tasks"
import { english, type Translator } from "@/lib/translate"
import {
  MAX_SOLUTION_ENTITIES,
  MAX_SOLUTION_RELATIONS,
  MAX_SOLUTION_STEPS,
  SOLUTION_SECTIONS,
  SOLUTION_SECTION_MAX,
  crmEnglish,
  solutionSchemas,
  type CrmMessages,
} from "@/types/schemas"

import type {
  Client,
  Engagement,
  JournalEntry,
  Meeting,
  Opportunity,
  Solution,
  SolutionStep,
  SolutionStepPayer,
  Task,
  Timecard,
  SolutionSectionKey,
  SolutionSections,
  UpdateSolutionInput,
} from "@/types"

/**
 * The data model as its inputs hold it: "" where the stored value is null, and
 * each relation end as its entity's row, not its name. A renamed entity keeps
 * its relations, and a name typed through another entity's on the way ("Order"
 * on the way to "OrderItem") can never capture them.
 */
export interface DataModelDraft {
  entities: { name: string; source: string; notes: string }[]
  /** An end is null while no entity is picked, or after the one picked is removed. */
  relations: { from: number | null; to: number | null; type: string }[]
}

export function dataModelDraft(solution: Pick<Solution, "entities" | "relations">): DataModelDraft {
  const row = (name: string) => {
    const i = solution.entities.findIndex((e) => e.name === name)
    return i < 0 ? null : i
  }
  return {
    entities: solution.entities.map((e) => ({ name: e.name, source: e.source ?? "", notes: e.notes ?? "" })),
    relations: solution.relations.map((r) => ({ from: row(r.from), to: row(r.to), type: r.type })),
  }
}

const same = (a: DataModelDraft, b: DataModelDraft) => JSON.stringify(a) === JSON.stringify(b)

/**
 * What Save Data Model writes: the entities and the relations together, parsed
 * by updateSolutionSchema, so each relation is checked against the entities it
 * will sit beside. The Firebase client adapter does not parse, so this is the
 * check: while it reports anything, nothing is written. Each message names its row.
 */
export function dataModelUpdate(
  draft: DataModelDraft,
  t: Translator = english,
  messages: CrmMessages = crmEnglish,
): { input: UpdateSolutionInput } | { errors: string[] } {
  const ends = draft.relations.flatMap((r, i) =>
    r.from !== null && r.to !== null ? [] : [t("solutionPage.model.pickEnds", { n: i + 1 })],
  )
  if (ends.length > 0) return { errors: ends }
  const name = (row: number | null) => (row === null ? "" : draft.entities[row].name)
  const parsed = solutionSchemas(messages).update.safeParse({
    entities: draft.entities.map((e) => ({ name: e.name, source: e.source.trim() || null, notes: e.notes.trim() || null })),
    relations: draft.relations.map((r) => ({ from: name(r.from), to: name(r.to), type: r.type })),
  })
  if (parsed.success) return { input: parsed.data }
  const row = { entities: "solutionPage.model.rowEntity", relations: "solutionPage.model.rowRelation" } as Record<PropertyKey, "solutionPage.model.rowEntity" | "solutionPage.model.rowRelation">
  return {
    errors: parsed.error.issues
      // An end is an entity's row, so its only fault is that entity's blank name, already reported on the entity.
      .filter(({ path }) => !(path[0] === "relations" && (path[2] === "from" || path[2] === "to")))
      .map(({ path: [list, i], message }) =>
        typeof i === "number" && row[list as PropertyKey] ? t(row[list as PropertyKey], { n: i + 1, message }) : message,
      ),
  }
}

/**
 * The edits from `base` to `draft` laid over the model stored now: entities by name, relations by
 * their ends and type. A relation left without one of its ends keeps its row, that end empty. An entity
 * edited here keeps what is stored in the fields left alone; a renamed one is a remove plus an add.
 */
function layModel(base: DataModelDraft, draft: DataModelDraft, stored: DataModelDraft): DataModelDraft {
  const named = (m: DataModelDraft) => {
    const name = (row: number | null) => (row === null ? null : m.entities[row].name)
    return m.relations.map((r) => ({ from: name(r.from), to: name(r.to), type: r.type }))
  }
  const byName = (m: DataModelDraft) => new Map(m.entities.map((e) => [e.name, e]))
  const was = byName(base)
  const is = byName(stored)
  const edited = draft.entities.map((e) => {
    const before = was.get(e.name)
    const now = is.get(e.name)
    return before && now && !unchanged(before, e) ? { ...now, ...onlyChanged(before, e) } : e
  })
  const entities = laidOver(base.entities, edited, stored.entities, (e) => e.name)
  const row = (name: string | null) => {
    const i = entities.findIndex((e) => e.name === name)
    return i < 0 ? null : i
  }
  const relations = laidOver(named(base), named(draft), named(stored), (r) => JSON.stringify(r))
  return { entities, relations: relations.map((r) => ({ from: row(r.from), to: row(r.to), type: r.type })) }
}

/** Entity i removed: a relation to it keeps its row with that end empty, refused on save until another is picked. */
export function removeEntity(draft: DataModelDraft, i: number): DataModelDraft {
  const end = (row: number | null) => (row === null || row === i ? null : row > i ? row - 1 : row)
  return {
    entities: draft.entities.filter((_, j) => j !== i),
    relations: draft.relations.map((r) => ({ ...r, from: end(r.from), to: end(r.to) })),
  }
}

/** A table cell's input. A phone hides the column headings, so there it carries its own. */
function Field({ label, className, children }: { label: string; className?: string; children: ReactNode }) {
  return (
    <div className={cn("grid min-w-0 gap-1", className)}>
      <span aria-hidden className="text-xs text-muted-foreground sm:hidden">
        {label}
      </span>
      {children}
    </div>
  )
}

/**
 * The page's reading order (Solution.dc): what pre-sales reads first, the data model in the middle. The MCP
 * interview asks in SOLUTION_SECTIONS' own order.
 */
const PAGE_ORDER: SolutionSectionKey[] = ["purpose", "kpis", "results", "model", "requirements", "sources", "architecture", "steps", "history"]
type Section = (typeof SOLUTION_SECTIONS)[number]
const SECTION = Object.fromEntries(SOLUTION_SECTIONS.map((s) => [s.key, s])) as Record<SolutionSectionKey, Section>
/** The sections an Advisory can take on request: Add Section. */
const ADDABLE: SolutionSectionKey[] = ["requirements", "sources", "model", "architecture"]
/** Side by side as cards (Solution.dc): what it measured beside what it delivered. */
const CARDS: SolutionSectionKey[] = ["kpis", "results"]
/** Working notes from before the journal: like it, never shown while presenting. */
const OWN_NOTES: SolutionSectionKey[] = ["steps", "history"]
/** The chips' labels on a phone, where the index's long ones crowd the row (solutionPage.short.*). */
const SHORT: SolutionSectionKey[] = ["purpose", "sources"]

const written = (s: Solution, key: SolutionSectionKey) => Boolean(s.sections[key]?.trim())

const PROSE = {
  // Purpose and Target: the lead paragraph.
  lead: { box: "gap-3", line: "text-[17px] leading-[1.6] tracking-[-0.005em] text-pretty sm:text-xl sm:leading-[1.55]" },
  // KPIs and Results: a row per line, hairlines between.
  rows: { box: "", line: "border-t border-hairline py-2.5 text-[14.5px] leading-normal text-foreground/80" },
  text: { box: "max-w-[68ch] gap-2", line: "text-[15.5px] leading-[1.65]" },
  // Modelling choices, inside the data model card.
  small: { box: "gap-2", line: "text-[15px] leading-[1.65]" },
}

/** Plain text as the page shows it: a paragraph per line, a leading "Label:" in bold. Never Markdown. */
function Prose({ text, variant }: { text: string; variant: keyof typeof PROSE }) {
  return (
    <div className={cn("flex flex-col text-foreground/90", PROSE[variant].box)}>
      {text
        .split("\n")
        .filter((line) => line.trim())
        .map((line, i) => {
          const label = lineLabel(line)
          return (
            <p key={i} className={cn("whitespace-pre-wrap [overflow-wrap:anywhere]", PROSE[variant].line)}>
              {label ? (
                <>
                  <strong className="font-semibold text-foreground">{label}</strong>
                  {line.slice(label.length)}
                </>
              ) : (
                line
              )}
            </p>
          )
        })}
    </div>
  )
}

/**
 * One solution's page, /solutions/[id]: its header, how much is written, the nine sections each saved on its
 * own, and the data model. The page is the only place a solution is deleted: chat can create and update.
 */
export function SolutionPage({ id }: { id: string }) {
  const t = useTranslations()
  const { user } = useAuth()
  const solutionsQuery = useSolutions(user?.id)
  const clientsQuery = useClients(user?.id)
  const engagementsQuery = useEngagements(user?.id)
  const meetingsQuery = useMeetings(user?.id)
  const opportunitiesQuery = useOpportunities(user?.id)
  const timecardsQuery = useTimecards(user?.id)
  const tasksQuery = useTasks(user?.id)
  const journalQuery = useJournal(user?.id)
  useRecordTitle(solutionsQuery.data?.find((s) => s.id === id)?.name)
  const gate = pageState([solutionsQuery, clientsQuery, engagementsQuery, meetingsQuery, opportunitiesQuery, timecardsQuery, tasksQuery, journalQuery])
  if (gate) return gate

  const solutions = solutionsQuery.data ?? []
  const solution = solutions.find((s) => s.id === id)
  if (!solution) {
    return (
      <PageHeader
        size="detail"
        back={{ href: "/solutions", label: t("solutions.title") }}
        title={t("solutionPage.notFound.title")}
        subtitle={t("solutionPage.notFound.subtitle")}
      />
    )
  }
  return (
    <SolutionBody
      key={solution.id}
      solution={solution}
      solutions={solutions}
      userId={user?.id}
      clients={clientsQuery.data ?? []}
      engagements={engagementsQuery.data ?? []}
      meetings={meetingsQuery.data ?? []}
      opportunities={opportunitiesQuery.data ?? []}
      timecards={timecardsQuery.data ?? []}
      tasks={tasksQuery.data ?? []}
      journal={journalQuery.data ?? []}
    />
  )
}

function SolutionBody({
  solution,
  solutions,
  userId,
  clients,
  engagements,
  meetings,
  opportunities,
  timecards,
  tasks,
  journal,
}: {
  solution: Solution
  solutions: Solution[]
  userId: string | undefined
  clients: Client[]
  engagements: Engagement[]
  meetings: Meeting[]
  opportunities: Opportunity[]
  timecards: Timecard[]
  tasks: Task[]
  journal: JournalEntry[]
}) {
  const t = useTranslations()
  const messages = useCrmMessages()
  const router = useRouter()
  const { present, href } = usePresent()
  const update = useUpdateSolution(userId)
  const remove = useDeleteSolution(userId)
  /** The sections open for editing, with their text so far; a section absent here shows as text. */
  const [drafts, setDrafts] = useState<Partial<Record<SolutionSectionKey, string>>>({})
  /** The text each editor opened with: Unsaved changes is the draft against it, so History's line for today alone is no change. */
  const [opened, setOpened] = useState<Partial<Record<SolutionSectionKey, string>>>({})
  /** Each save running or failed, by section ("model" for the data model): saves overlap, each keeps its own outcome. */
  const [saves, setSaves] = useState<Partial<Record<SolutionSectionKey | "model" | "road", "saving" | "failed">>>({})
  const stored = dataModelDraft(solution)
  const [model, setModel] = useState(stored)
  /** The stored data model the draft started from: Unsaved changes is the draft against it, never against a refetch. */
  const [base, setBase] = useState(stored)
  const [modelErrors, setModelErrors] = useState<string[]>([])
  /** The draft a Save laid over a changed model: said until the next edit makes another. */
  const [askedModel, setAskedModel] = useState<DataModelDraft | null>(null)
  // An empty model has no graph to show: it opens on its first table.
  const [tab, setTab] = useState(solution.entities.length > 0 ? "graph" : "entities")
  const [editing, setEditing] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [leaving, setLeaving] = useState(false)
  /** Sections an Advisory took on through Add Section. */
  const [added, setAdded] = useState<SolutionSectionKey[]>([])
  /** Edit Step's step ("new" = Add Step) and its opening, so a draft never outlives it. */
  const [stepEdit, setStepEdit] = useState<{ index: number | "new"; session: number } | null>(null)
  /** The step Delete Step was pressed on, where it was and `sole` (followStep); `changed`: the road moved under the confirm. */
  const [deletingStep, setDeletingStep] = useState<{ step: SolutionStep; index: number; sole: boolean; changed?: boolean } | null>(null)
  /** Which delete confirm is open: one closed while its write read the road writes nothing. */
  const deleteAsk = useRef(0)
  const [openTaskId, setOpenTaskId] = useState<string | null>(null)
  const [addingTask, setAddingTask] = useState(false)
  const createTask = useCreateTask(userId)
  /** Log Work's entry ("new" files one) and its opening, so a draft never outlives it. */
  const [logging, setLogging] = useState<{ entry: JournalEntry | "new"; session: number } | null>(null)
  const openLog = (entry: JournalEntry | "new") => setLogging((l) => ({ entry, session: (l?.session ?? 0) + 1 }))
  const moreButton = useRef<HTMLButtonElement>(null)

  // Another writer (a second tab, chat) changed the data model: an untouched
  // draft follows it, so Save Data Model never writes back a stale copy.
  if (!same(base, stored) && same(model, base)) {
    setBase(stored)
    setModel(stored)
  }

  const client = clients.find((c) => c.id === solution.clientId)
  const contract = engagements.find((e) => e.id === solution.engagementId)
  const health = contract && healthByContract(meetings).get(contract.id)
  const lastMeeting = contract && sortMeetings(meetings.filter((m) => m.engagementId === contract.id))[0]
  const edited = solution.updatedAt.getTime() > solution.createdAt.getTime()
  // The kind's own sections count; Steps and History show only while they hold text, an Advisory's others once added or written.
  const kindKeys = sectionsFor(solution.kind, t).map((x) => x.key)
  const labelOf = (key: SolutionSectionKey) =>
    solution.kind === "advisory" && key === "results" ? t("solutionPage.section.resultsAdvisory") : t(`solutionPage.section.${key}.label`)
  const questionOf = (key: SolutionSectionKey) => t(`solutionPage.section.${key}.question`)
  const modelPresent = solution.entities.length > 0 || solution.relations.length > 0
  const shown = (key: SolutionSectionKey) =>
    kindKeys.includes(key) || written(solution, key) || added.includes(key) || drafts[key] !== undefined || (key === "model" && modelPresent)
  const SECTIONS = PAGE_ORDER.filter(shown).map((key) => ({ ...SECTION[key], label: labelOf(key) }))
  // Presenting, a section with nothing written is not drawn, nor the owner's notes: the Sections nav lists only those that are.
  const rendered = (key: SolutionSectionKey) =>
    !present || (key === "model" ? solution.entities.length > 0 : !OWN_NOTES.includes(key) && written(solution, key))
  const missing = PAGE_ORDER.filter((key) => kindKeys.includes(key) && !written(solution, key)).map((key) => ({ ...SECTION[key], label: labelOf(key) }))
  const filled = kindKeys.length - missing.length
  const addable = ADDABLE.filter((key) => !shown(key))
  const today = format(new Date(), "yyyy-MM-dd")
  const now = nowStep(solution.steps)
  const nowIndex = now ? solution.steps.indexOf(now) : -1
  const nowPayer = now && stepContract(now, opportunities)
  const nowContract = nowPayer?.type === "contract" ? engagements.find((e) => e.id === nowPayer.id) : undefined
  // The Now card falls back to the solution's own contract, as the list's days do; the road never does.
  const cardContract = nowContract ?? (present ? undefined : contract)
  const cardUsage = cardContract && stepUsage(cardContract, timecards, today)
  const cardHealth = cardContract && healthByContract(meetings).get(cardContract.id)
  const cardCall = cardContract && sortMeetings(meetings.filter((m) => m.engagementId === cardContract.id))[0]
  const cardUnit = cardContract ? contractUnit(cardContract) : "day"
  const cardLine = cardUsage ? t("solutionPage.now.used", { unit: cardUnit, used: decimal(inContractUnit(cardUsage.used, cardUnit)), total: countIn(cardUsage.total, cardUnit) }) : null
  const cardTasks = cardContract ? sortTasks(tasks.filter((x) => !x.isDone && x.engagementId === cardContract.id)) : []
  const cardDays = present ? null : cardUsage ? (
    <div className="flex flex-col gap-1.5">
      <p className="text-sm font-medium tabular-nums">{cardLine}</p>
      <ProgressBar value={cardUsage.used / cardUsage.total} tone={isOverBudget(cardUsage) ? "danger" : "default"} label={t("solutionPage.now.barLabel", { unit: cardUnit })} />
    </div>
  ) : (
    <p className="text-sm font-medium">{t("solutionPage.now.tm")}</p>
  )
  const cardContractLine = cardContract && (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
      <span>
        {t.rich(nowContract ? "solutionPage.now.contract" : "solutionPage.now.solutionContract", {
          rest: () => (
            <>
              {!present && (
                <>
                  <ContractLink id={cardContract.id}>{engagementLabel(cardContract)}</ContractLink>
                  {" · "}
                </>
              )}
              {contractStateLabel(cardContract, t).toLowerCase()}
            </>
          ),
        })}
        {cardCall && t("solutionPage.now.lastCall", { date: formatMeetingDate(cardCall.date) })}
      </span>
      {cardHealth?.health && <StatusDot tone={MEETING_HEALTH[cardHealth.health].tone}>{t(`consulting.health.${cardHealth.health}`)}</StatusDot>}
    </div>
  )
  const late = !present && !!now && isStepLate(solution.status, now, today)
  // The whole journal: an entry picked up from elsewhere is no longer open.
  const leftOpen = present ? undefined : openThreads(journal, today).filter(({ entry }) => entry.solutionId === solution.id && entry.date <= today).at(-1)
  const pipeline = pipelineSteps(solution.steps, opportunities)
  /** Entries on no contract go with the solution (lib/journal-threads). */
  const onlyHere = journal.filter((e) => e.solutionId === solution.id && !e.engagementId).length
  const onContracts = journal.filter((e) => e.solutionId === solution.id && e.engagementId).length
  /** The solution's own contract and the contracts its steps follow: their meetings are the Journal's calls. */
  const journalContracts = solutionContractIds(solution, opportunities)
  /** The client's contracts and open opportunities: what a step can be paid by. */
  const payers: StepPayerOption[] = [
    ...engagements
      .filter((e) => e.clientId === solution.clientId)
      .map((e) => ({ type: "contract" as const, id: e.id, label: t("solutionPage.page.payerContract", { name: engagementLabel(e), state: contractStateLabel(e, t).toLowerCase() }) })),
    ...opportunities
      .filter((o) => o.clientId === solution.clientId && (OPEN_STAGES as readonly string[]).includes(o.stage))
      .map((o) => ({ type: "opportunity" as const, id: o.id, label: t("solutionPage.page.payerOpportunity", { title: o.title, stage: t(`consulting.stage.${o.stage}`) }) })),
  ]
  /** Paid by for a payer the client does not list as open: a won opportunity reads as the contract it became. */
  const payerLabel = (p: SolutionStepPayer) => {
    const o = p.type === "opportunity" ? opportunities.find((x) => x.id === p.id) : undefined
    const won = o?.engagementId ? engagements.find((e) => e.id === o.engagementId) : undefined
    if (won) return t("solutionPage.page.payerWon", { name: engagementLabel(won) })
    return o ? t("solutionPage.page.payerOpportunity", { title: o.title, stage: t(`consulting.stage.${o.stage}`) }) : t("solutionPage.page.payerGone")
  }
  const changed = (key: SolutionSectionKey) => drafts[key] !== undefined && drafts[key] !== opened[key]
  const modelChanged = !same(model, base)
  const dirty = modelChanged || SOLUTION_SECTIONS.some(({ key }) => changed(key))

  // A reload or a closed tab with unsaved edits asks first; the breadcrumb and a name's link ask through Discard Changes.
  // ponytail: the sidebar's links leave without asking; a router guard if lost edits get reported.
  useEffect(() => {
    if (!dirty) return
    const keep = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener("beforeunload", keep)
    return () => window.removeEventListener("beforeunload", keep)
  }, [dirty])
  // Names in the task dialog bubble here too: its own guard covers only the task's fields.
  const leave = useLeaveGuard(dirty)

  /** Closes a section's editor. Focus in it, or dropped (a disabled Save drops it), goes to its Write/Edit button, not the page's top. */
  function closeEditor(key: SolutionSectionKey) {
    const active = document.activeElement
    const inside = document.getElementById(`solution-editor-${key}`)?.contains(active)
    flushSync(() =>
      setDrafts((d) => {
        const next = { ...d }
        delete next[key]
        return next
      }),
    )
    if (!active || active === document.body || inside) document.getElementById(`solution-edit-${key}`)?.focus()
  }

  /**
   * Writes one part beside any other save still running. False when it failed, null when `input`,
   * worked out on the stored solution, had nothing to write.
   */
  async function write(key: SolutionSectionKey | "model" | "road", input: UpdateSolutionInput | ((stored: Solution) => UpdateSolutionInput | null)) {
    setSaves((s) => ({ ...s, [key]: "saving" }))
    try {
      const written = await update.mutateAsync({ id: solution.id, input })
      setSaves((s) => ({ ...s, [key]: undefined }))
      return written ? true : null
    } catch {
      setSaves((s) => ({ ...s, [key]: "failed" }))
      return false
    }
  }

  async function saveSection(key: SolutionSectionKey) {
    // History's line for today, left without words, is not an entry.
    const text = key === "history" ? (drafts[key] ?? "").replace(/(^|\n)\d{4}-\d{2}-\d{2}\s*$/, "") : (drafts[key] ?? "")
    // Only this section: the other eight, and whatever chat wrote to them, stay as stored.
    const sections: Partial<SolutionSections> = { [key]: text.trim() ? text : null }
    if (await write(key, { sections })) closeEditor(key)
  }

  /**
   * Writes the road, only if the stored steps are still `shown`: chat writing anything else of the
   * solution is no reason to ask. Steps were parsed by saveStep; a reorder or a delete changes none.
   */
  async function writeRoad(shown: SolutionStep[], steps: SolutionStep[], stillOpen: () => boolean = () => true): Promise<RoadWrite> {
    let changed = false as boolean
    const written = await write("road", (stored) => {
      if (!stillOpen()) return null
      changed = !unchanged(stored.steps, shown)
      return changed ? null : { steps }
    })
    if (written === false) return "failed"
    return written ? "saved" : changed ? "changed" : "closed"
  }

  async function saveRoad(shown: SolutionStep[], steps: SolutionStep[], stillOpen: () => boolean) {
    const result = await writeRoad(shown, steps, stillOpen)
    if (result === "saved") setStepEdit(null)
    return result
  }

  async function moveTo(from: number, to: number) {
    // A second write built from the stale road would undo the first.
    if (from === to || saves.road === "saving") return
    if ((await writeRoad(solution.steps, moveStep(solution.steps, from, to))) === "changed") toast({ title: t("solutionPage.road.notMoved") })
  }

  function closeDelete() {
    deleteAsk.current++
    setDeletingStep(null)
  }

  async function deleteStep(at: number) {
    const asked = deleteAsk.current
    const result = await writeRoad(
      solution.steps,
      solution.steps.filter((_, i) => i !== at),
      () => deleteAsk.current === asked,
    )
    if (deleteAsk.current !== asked) return
    if (result === "changed") return setDeletingStep((d) => d && { ...d, changed: true })
    closeDelete()
    if (result === "saved") setStepEdit(null)
  }

  async function saveModel() {
    // What is wrong now wins over "it changed" from the last Save.
    setAskedModel(null)
    const result = dataModelUpdate(model, t, messages)
    if ("errors" in result) return setModelErrors(result.errors)
    setModelErrors([])
    let moved = null as DataModelDraft | null
    const written = await write("model", (current) => {
      const now = dataModelDraft(current)
      if (same(now, base)) return result.input
      // An untouched draft just follows (above); an edited one is laid over what is stored, and asks.
      if (!same(model, base)) moved = now
      return null
    })
    if (written === false) return setModelErrors([t("consulting.meeting.saveFailed")])
    if (moved) {
      const theirs = moved
      let both = null as DataModelDraft | null
      // Over the latest draft, what was typed while it read included; flushed, so that draft is the one marked.
      flushSync(() => {
        setBase(theirs)
        setModel((m) => (both = layModel(base, m, theirs)))
      })
      return setAskedModel(both)
    }
    if (!written) return
    const saved = dataModelDraft({ entities: result.input.entities ?? [], relations: result.input.relations ?? [] })
    setBase(saved)
    // An edit made while it saved stays, and stays unsaved.
    setModel((m) => (same(m, model) ? saved : m))
  }

  /** Rows are keyed by position: removing one, the next takes its place and focus. Removing the last, focus goes up a row, or to Add. */
  function removeRow(list: "entity" | "relation", i: number, rows: number, next: (m: DataModelDraft) => DataModelDraft) {
    flushSync(() => setModel(next))
    if (i === rows - 1) document.getElementById(i > 0 ? `solution-${list}-remove-${i - 1}` : `solution-add-${list}`)?.focus()
  }

  const savingModel = saves.model === "saving"
  const modelAlerts = askedModel === model ? [t("solutionPage.model.changed")] : modelErrors
  const deleteAt = deletingStep ? followStep(solution.steps, deletingStep.step, deletingStep.index, deletingStep.sole) : -1
  if (deletingStep && deleteAt !== -1) {
    const step = solution.steps[deleteAt]
    const sole = soleTitle(solution.steps, step.title)
    if (deleteAt !== deletingStep.index || sole !== deletingStep.sole || !unchanged(step, deletingStep.step)) {
      setDeletingStep({ ...deletingStep, step, index: deleteAt, sole })
    }
  }
  // Not while this delete's own write is landing.
  const deleteGone = !!deletingStep && deleteAt === -1 && saves.road !== "saving"
  const setEntity = (i: number, patch: Partial<DataModelDraft["entities"][number]>) =>
    setModel((m) => ({ ...m, entities: m.entities.map((e, j) => (j === i ? { ...e, ...patch } : e)) }))
  const setRelation = (i: number, patch: Partial<DataModelDraft["relations"][number]>) =>
    setModel((m) => ({ ...m, relations: m.relations.map((r, j) => (j === i ? { ...r, ...patch } : r)) }))
  /** An entity to pick, by its row; empty again when that entity is removed. */
  const endSelect = (i: number, end: "from" | "to", label: string) => {
    const value = model.relations[i][end]
    return (
      <Select value={value === null ? "" : String(value)} onValueChange={(v) => setRelation(i, { [end]: Number(v) })}>
        <SelectTrigger aria-label={t("solutionPage.model.relationEnd", { n: i + 1, end: label })}>
          <SelectValue placeholder={label} />
        </SelectTrigger>
        <SelectContent>
          {model.entities.map((e, j) => (
            <SelectItem key={j} value={String(j)}>
              {e.name.trim() || t("solutionPage.model.unnamed", { n: j + 1 })}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    )
  }

  const openEditor = (key: SolutionSectionKey, text: string) => {
    setDrafts((d) => ({ ...d, [key]: text }))
    setOpened((o) => ({ ...o, [key]: text }))
  }

  /** A section's editor: `name` is what its Save saves, `labelId` the heading that names its textbox. */
  const editor = (key: SolutionSectionKey, name: string = labelOf(key), labelId = `solution-section-${key}`) => (
    <InlineEditor
      id={`solution-editor-${key}`}
      labelledBy={labelId}
      question={questionOf(key)}
      value={drafts[key] ?? ""}
      onChange={(value) => setDrafts((d) => ({ ...d, [key]: value }))}
      maxLength={SOLUTION_SECTION_MAX}
      hint={key === "history" ? t("solutionPage.hint.history") : t("solutionPage.hint.prose")}
      saveLabel={t("solutionPage.page.save", { name })}
      saving={saves[key] === "saving"}
      error={saves[key] === "failed" ? t("consulting.meeting.saveFailed") : null}
      onSave={() => saveSection(key)}
      onCancel={() => closeEditor(key)}
    />
  )

  const unsaved = (key: SolutionSectionKey) => !present && changed(key) && <StatusPill tone="warning">{t("solutionPage.page.unsaved")}</StatusPill>

  /** A written section's pencil. History's way in is Add an Entry: the editor opens with a line for today under the rest. */
  const editButton = (key: SolutionSectionKey, label: string, className?: string) =>
    present ? null : key === "history" ? (
      <Button
        id="solution-edit-history"
        variant="ghost"
        size="lg"
        className="-mr-2 px-2 text-foreground/80 sm:mr-0 sm:px-3"
        aria-label={t("solutionPage.page.addEntry")}
        onClick={() => openEditor("history", `${(solution.sections.history ?? "").trimEnd()}\n${format(new Date(), "yyyy-MM-dd")} `)}
      >
        <Plus aria-hidden />
        {/* One flex item: the button's gap would split the words. */}
        <span>
          {t("solutionPage.page.addShort")}<span className="max-sm:hidden">{t("solutionPage.page.addLong")}</span>
        </span>
      </Button>
    ) : (
      <Button
        id={`solution-edit-${key}`}
        variant="ghost"
        size="icon-lg"
        className={cn("text-muted-foreground", className)}
        aria-label={t("solutionPage.page.editSection", { label })}
        onClick={() => openEditor(key, solution.sections[key] ?? "")}
      >
        <Pencil aria-hidden />
      </Button>
    )

  /** One section, the data model aside: a dashed prompt while empty, else its heading over its text or its editor. */
  function block(key: SolutionSectionKey) {
    const question = questionOf(key)
    const label = labelOf(key)
    const headingId = `solution-section-${key}`
    const text = solution.sections[key] ?? ""
    // Reached by Back with an editor open: the saved text shows, and the draft waits for Stop.
    const open = !present && drafts[key] !== undefined
    const card = CARDS.includes(key)
    if (!rendered(key)) return null
    if (!open && !text.trim()) {
      return (
        <section key={key} id={key} aria-labelledby={headingId} className="scroll-mt-20">
          <EmptyPrompt
            titleId={headingId}
            title={label}
            description={
              card ? (
                <>
                  {question}
                  <span className="mt-1.5 block text-meta text-muted-foreground">{t(`solutionPage.notWritten.${key as "kpis" | "results"}`)}</span>
                </>
              ) : (
                question
              )
            }
            action={
              <Button
                id={`solution-edit-${key}`}
                variant={key === "results" ? "default" : "outline"}
                size="lg"
                className="shrink-0"
                onClick={() => openEditor(key, "")}
              >
                {t("solutionPage.page.write", { label })}
              </Button>
            }
            className={card ? "h-full justify-center" : "sm:flex-row sm:items-center sm:justify-between"}
          />
        </section>
      )
    }
    const header = (
      <SectionHeader
        id={headingId}
        title={label}
        variant={key === "purpose" ? "eyebrow" : card ? "card" : "section"}
        description={unsaved(key)}
        actions={!open && editButton(key, label, card ? "-my-2.5 -mr-2.5" : undefined)}
      />
    )
    const entries = key === "history" && !open ? historyEntries(text) : null
    const body = open ? (
      editor(key)
    ) : entries ? (
      <Timeline
        phoneLimit={3}
        items={entries.map((e, i) => ({
          key: String(i),
          date: e.date,
          content: <span className="whitespace-pre-line">{e.text}</span>,
          outline: i === entries.length - 1,
        }))}
      />
    ) : (
      <Prose text={text} variant={key === "purpose" ? "lead" : card ? "rows" : "text"} />
    )
    return card ? (
      <ContentCard
        key={key}
        as="section"
        id={key}
        labelledBy={headingId}
        // Editing, it takes the row: the editor wants the width.
        className={cn("flex scroll-mt-20 flex-col gap-3.5", open && "col-span-full")}
      >
        {header}
        {body}
      </ContentCard>
    ) : (
      <section key={key} id={key} aria-labelledby={headingId} className="flex scroll-mt-20 flex-col gap-3">
        {header}
        {body}
      </section>
    )
  }

  const more = (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button ref={moreButton} variant="outline" size="icon-lg" className="max-sm:border-transparent" aria-label={t("solutionPage.page.more")}>
          <MoreHorizontal aria-hidden />
        </Button>
      </DropdownMenuTrigger>
      {/* The dialogs these open say where focus goes back to. */}
      <DropdownMenuContent align="end" onCloseAutoFocus={(e) => e.preventDefault()}>
        {/* A phone has no room for Edit Details beside the title: it lives here. */}
        <DropdownMenuItem className="sm:hidden" onClick={() => setEditing(true)}>
          <Pencil aria-hidden /> {t("solutionPage.page.editDetails")}
        </DropdownMenuItem>
        <DropdownMenuItem variant="destructive" onClick={() => setConfirmDelete(true)}>
          <Trash2 aria-hidden /> {t("solutionPage.page.deleteSolution")}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )

  /** Presenting: the saved model's graph alone, with no tables to edit. */
  const presentModel = (
    <ContentCard as="section" id="model" labelledBy="solution-section-model" className="flex scroll-mt-20 flex-col gap-4 rounded-2xl">
      <h2 id="solution-section-model" className="text-[17px] font-semibold tracking-tight">
        {t("solutionPage.model.title")}
      </h2>
      <div className="rounded-xl border border-hairline bg-surface-subtle p-2">
        <SolutionGraph entities={solution.entities} relations={solution.relations} />
      </div>
    </ContentCard>
  )

  const dataModel = (
    <ContentCard
      key="model"
      as="section"
      id="model"
      labelledBy="solution-section-model"
      className="flex scroll-mt-20 flex-col gap-[18px] rounded-2xl"
    >
      <Tabs value={tab} onValueChange={setTab} className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-1">
            <h2 id="solution-section-model" className="text-[17px] font-semibold tracking-tight">
              {t("solutionPage.model.title")}
            </h2>
            <span className="text-meta text-muted-foreground">
              {t("solutions.card.entities", { n: solution.entities.length })} · {t("solutions.card.relations", { n: solution.relations.length })}
            </span>
          </div>
          <TabsList aria-label={t("solutionPage.model.view")} className="max-sm:grid max-sm:w-full max-sm:grid-cols-3">
            <TabsTrigger value="graph">{t("solutionPage.model.graph")}</TabsTrigger>
            <TabsTrigger value="entities">{t("solutionPage.model.entities")}</TabsTrigger>
            <TabsTrigger value="relations">{t("solutionPage.model.relations")}</TabsTrigger>
          </TabsList>
        </div>

        {/* Mounted while hidden: a table keeps the focus targets Remove hands on, the graph its size. */}
        <TabsContent value="graph" forceMount className="mt-0 data-[state=inactive]:hidden">
          {solution.entities.length > 0 ? (
            <div className="flex flex-col gap-1.5">
              {/* The saved model: the tables are the draft, the record and what a screen reader reads. */}
              <div className="rounded-xl border border-hairline bg-surface-subtle p-2">
                <SolutionGraph entities={solution.entities} relations={solution.relations} />
              </div>
              {modelChanged && <p className="text-xs text-muted-foreground">{t("solutionPage.model.graphSaved")}</p>}
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">{t("solutionPage.model.empty")}</p>
          )}
        </TabsContent>

        {/* The tables and their Save, which stays pinned to the screen's bottom while they are on it. */}
        <div className="flex flex-col gap-4">
          <TabsContent value="entities" forceMount className="mt-0 space-y-2 data-[state=inactive]:hidden">
            <div className="flex items-center justify-between gap-2">
              <p className="text-sm text-muted-foreground tabular-nums">
                {model.entities.length} / {MAX_SOLUTION_ENTITIES}
              </p>
              <Button
                id="solution-add-entity"
                variant="outline"
                size="sm"
                disabled={model.entities.length >= MAX_SOLUTION_ENTITIES}
                onClick={() => setModel((m) => ({ ...m, entities: [...m.entities, { name: "", source: "", notes: "" }] }))}
              >
                <Plus aria-hidden /> {t("solutionPage.model.addEntity")}
              </Button>
            </div>
            {model.entities.length === 0 ? (
              <p className="text-sm text-muted-foreground">{t("solutionPage.model.noEntities")}</p>
            ) : (
              <>
                <div aria-hidden className="hidden grid-cols-[repeat(3,minmax(0,1fr))_2.25rem] gap-2 text-xs text-muted-foreground sm:grid">
                  <span>{t("solutionPage.model.name")}</span>
                  <span>{t("solutionPage.model.source")}</span>
                  <span>{t("solutionPage.model.notes")}</span>
                </div>
                {/* A phone has a card per entity: the name beside Remove, then source and notes full width. */}
                {model.entities.map((e, i) => (
                  <div
                    key={i}
                    className="grid grid-cols-[minmax(0,1fr)_auto] gap-2 rounded-md border p-2 sm:grid-cols-[repeat(3,minmax(0,1fr))_auto] sm:border-0 sm:p-0"
                  >
                    <Field label={t("solutionPage.model.name")}>
                      <Input
                        aria-label={t("solutionPage.model.entityName", { n: i + 1 })}
                        placeholder={t("solutionPage.model.name")}
                        maxLength={100}
                        value={e.name}
                        onChange={(ev) => setEntity(i, { name: ev.target.value })}
                      />
                    </Field>
                    <Field label={t("solutionPage.model.source")} className="max-sm:col-span-2">
                      <Input
                        aria-label={t("solutionPage.model.entitySource", { n: i + 1 })}
                        placeholder={t("solutionPage.model.sourcePlaceholder")}
                        maxLength={200}
                        value={e.source}
                        onChange={(ev) => setEntity(i, { source: ev.target.value })}
                      />
                    </Field>
                    <Field label={t("solutionPage.model.notes")} className="max-sm:col-span-2">
                      <Input
                        aria-label={t("solutionPage.model.entityNotes", { n: i + 1 })}
                        placeholder={t("solutionPage.model.notes")}
                        maxLength={1000}
                        value={e.notes}
                        onChange={(ev) => setEntity(i, { notes: ev.target.value })}
                      />
                    </Field>
                    <Button
                      id={`solution-entity-remove-${i}`}
                      variant="ghost"
                      size="icon"
                      className="self-end max-sm:col-start-2 max-sm:row-start-1"
                      aria-label={t("solutionPage.model.removeEntity", { n: i + 1 })}
                      onClick={() => removeRow("entity", i, model.entities.length, (m) => removeEntity(m, i))}
                    >
                      <X aria-hidden />
                    </Button>
                  </div>
                ))}
              </>
            )}
          </TabsContent>

          <TabsContent value="relations" forceMount className="mt-0 space-y-2 data-[state=inactive]:hidden">
            <div className="flex items-center justify-between gap-2">
              <p className="text-sm text-muted-foreground tabular-nums">
                {model.relations.length} / {MAX_SOLUTION_RELATIONS}
              </p>
              <Button
                id="solution-add-relation"
                variant="outline"
                size="sm"
                disabled={model.relations.length >= MAX_SOLUTION_RELATIONS || model.entities.length === 0}
                onClick={() => setModel((m) => ({ ...m, relations: [...m.relations, { from: null, to: null, type: "" }] }))}
              >
                <Plus aria-hidden /> {t("solutionPage.model.addRelation")}
              </Button>
            </div>
            {model.relations.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                {model.entities.length === 0 ? t("solutionPage.model.addEntityFirst") : t("solutionPage.model.noRelations")}
              </p>
            ) : (
              <>
                <div aria-hidden className="hidden grid-cols-[repeat(3,minmax(0,1fr))_2.25rem] gap-2 text-xs text-muted-foreground sm:grid">
                  <span>{t("solutionPage.model.from")}</span>
                  <span>{t("solutionPage.model.to")}</span>
                  <span>{t("solutionPage.model.type")}</span>
                </div>
                {/* A phone has From and To side by side beside Remove, then the type full width. */}
                {model.relations.map((r, i) => (
                  <div
                    key={i}
                    className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] gap-2 rounded-md border p-2 sm:grid-cols-[repeat(3,minmax(0,1fr))_auto] sm:border-0 sm:p-0"
                  >
                    <Field label={t("solutionPage.model.from")}>{endSelect(i, "from", t("solutionPage.model.from"))}</Field>
                    <Field label={t("solutionPage.model.to")}>{endSelect(i, "to", t("solutionPage.model.to"))}</Field>
                    <Field label={t("solutionPage.model.type")} className="max-sm:col-span-full">
                      <Input
                        aria-label={t("solutionPage.model.relationType", { n: i + 1 })}
                        placeholder={t("solutionPage.model.typePlaceholder")}
                        maxLength={60}
                        value={r.type}
                        onChange={(ev) => setRelation(i, { type: ev.target.value })}
                      />
                    </Field>
                    <Button
                      id={`solution-relation-remove-${i}`}
                      variant="ghost"
                      size="icon"
                      className="self-end max-sm:col-start-3 max-sm:row-start-1"
                      aria-label={t("solutionPage.model.removeRelation", { n: i + 1 })}
                      onClick={() =>
                        removeRow("relation", i, model.relations.length, (m) => ({
                          ...m,
                          relations: m.relations.filter((_, j) => j !== i),
                        }))
                      }
                    >
                      <X aria-hidden />
                    </Button>
                  </div>
                ))}
              </>
            )}
          </TabsContent>

          {modelAlerts.length > 0 && (
            <ul role="alert" className="space-y-1 text-sm text-destructive">
              {modelAlerts.map((m, i) => (
                <li key={i}>{m}</li>
              ))}
            </ul>
          )}

          {/* Saves both tables together. Pinned inside the page's scroll: a long data model keeps Save in reach. */}
          {(tab !== "graph" || modelChanged) && (
            <div className="sticky bottom-0 z-10 mx-[calc(var(--card-padding)*-1)] flex flex-wrap items-center justify-end gap-2 border-y border-hairline bg-card px-(--card-padding) py-3">
              {modelChanged && <span className="mr-auto text-xs text-info-soft-foreground">{t("solutionPage.page.unsaved")}</span>}
              <Button disabled={savingModel} onClick={saveModel}>
                {savingModel ? t("consulting.common.saving") : t("solutionPage.model.save")}
              </Button>
            </div>
          )}
        </div>
      </Tabs>

      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
          <div className="flex flex-wrap items-center gap-2.5">
            {/* The Data Model section's prose, named apart from the card: its Save is not Save Data Model. */}
            <p id="solution-modelling-choices" className="text-xs font-semibold tracking-[0.08em] text-muted-foreground uppercase">
              {t("solutionPage.page.modelling")}
            </p>
            {unsaved("model")}
          </div>
          {drafts.model === undefined && written(solution, "model") && editButton("model", t("solutionPage.page.modellingTitle"), "-my-2.5 -mr-2.5")}
        </div>
        {drafts.model !== undefined ? (
          editor("model", t("solutionPage.page.modellingTitle"), "solution-modelling-choices")
        ) : written(solution, "model") ? (
          <Prose text={solution.sections.model ?? ""} variant="small" />
        ) : (
          <EmptyPrompt
            variant="inline"
            title={questionOf("model")}
            action={
              <Button id="solution-edit-model" variant="outline" size="sm" onClick={() => openEditor("model", "")}>
                {t("solutionPage.page.writeModelling")}
              </Button>
            }
          />
        )}
      </div>
    </ContentCard>
  )

  // Back to the list as it was left: its filters, presenting if this page is.
  const back = href(lastAddress("/solutions"))

  return (
    <div className="flex flex-col gap-6 sm:gap-7" onClickCapture={leave.onClickCapture}>
      {leave.ask}
      {present && <PresentBanner />}
      <PageHeader
        size="detail"
        back={{
          href: back,
          label: t("solutions.title"),
          current: client?.name ?? t("solutions.unknownClient"),
          onNavigate: (e) => {
            if (!dirty) return
            e.preventDefault()
            setLeaving(true)
          },
        }}
        pills={
          <>
            <StatusPill tone={SOLUTION_STATUS[solution.status].tone}>{t(`solutions.status.${solution.status}`)}</StatusPill>
            <span className={cn(badgeVariants({ variant: "outline" }), "font-normal")}>{t(`solutions.kind.${solution.kind === "advisory" ? "advisory" : "product"}`)}</span>
            {solution.domain && (
              <span className={cn(badgeVariants({ variant: "outline" }), "font-normal [overflow-wrap:anywhere]")}>{solution.domain}</span>
            )}
          </>
        }
        title={solution.name}
        meta={
          <>
            <MetaRow className="[overflow-wrap:anywhere]">
              <ClientLink id={present ? null : client?.id}>{client?.name ?? t("solutions.unknownClient")}</ClientLink>
              {contract ? (
                <StatusDot tone={health ? MEETING_HEALTH[health.health!].tone : contract.isActive ? "success" : "neutral"}>
                  <span>
                    {present ? null : (
                      <>
                        <ContractLink id={contract.id}>{engagementLabel(contract)}</ContractLink>
                        {" · "}
                      </>
                    )}
                    {health ? t("solutionPage.page.healthOn", { health: t(`consulting.health.${health.health!}`).toLowerCase(), date: formatMeetingDate(health.date) }) : contractStateLabel(contract, t)}
                  </span>
                </StatusDot>
              ) : (
                <StatusDot outline>{contractStateLabel(undefined, t)}</StatusDot>
              )}
              <span className="text-muted-foreground">
                {lastMeeting && t("solutionPage.page.lastMeeting", { day: shortDay(new Date(`${lastMeeting.date}T00:00:00`)) })}
                {edited ? t("solutions.card.updated", { day: shortDay(solution.updatedAt) }) : t("solutions.card.created", { day: shortDay(solution.createdAt) })}
              </span>
            </MetaRow>
            {solution.stack.length > 0 && <TagList items={solution.stack} />}
          </>
        }
        actions={
          present ? undefined : (
            <>
              <PresentButton blockedBy={Object.keys(drafts).length > 0 || modelChanged ? t("solutionPage.page.blocked") : undefined} />
              <Button variant="outline" size="lg" aria-haspopup="dialog" onClick={() => setAddingTask(true)}>
                <Plus aria-hidden /> {t("clientPage.addTask")}
              </Button>
              <Button variant="outline" size="lg" onClick={() => openLog("new")}>
                <Plus aria-hidden /> {t("solutionPage.page.logWork")}
              </Button>
              <Button variant="outline" size="lg" className="max-sm:hidden" onClick={() => setEditing(true)}>
                <Pencil aria-hidden /> {t("solutionPage.page.editDetails")}
              </Button>
            </>
          )
        }
        more={present ? undefined : more}
      />

      {solution.target && (
        <ContentCard as="section" labelledBy="solution-target" className="flex items-start gap-3">
          <Flag aria-hidden className="mt-1 size-5 shrink-0 text-muted-foreground" />
          <div className="flex min-w-0 flex-col gap-1">
            <h2 id="solution-target" className="text-xs font-semibold tracking-[0.08em] text-muted-foreground uppercase">
              {t("solutionPage.page.target")}
            </h2>
            <p className="text-[17px] leading-[1.5] [overflow-wrap:anywhere]">{solution.target}</p>
          </div>
        </ContentCard>
      )}

      {saves.road === "failed" && (
        <p role="alert" className="text-sm text-destructive">
          {t("solutionPage.page.roadFailed")}
        </p>
      )}
      <SolutionRoad
        steps={solution.steps}
        target={solution.target}
        nowLine={nowContract ? cardLine : null}
        late={late}
        busy={saves.road === "saving"}
        engagements={engagements}
        opportunities={opportunities}
        canAdd={solution.steps.length < MAX_SOLUTION_STEPS}
        readOnly={present}
        onOpen={(index) => setStepEdit({ index, session: Date.now() })}
        onAdd={() => setStepEdit({ index: "new", session: Date.now() })}
        onMove={moveTo}
      />

      {/* The Now card and the pipeline side by side on a desktop. */}
      <div className={cn("grid gap-6", now && pipeline.length > 0 && "lg:grid-cols-2 lg:items-start")}>
      {now && (
        <ContentCard as="section" labelledBy="solution-now" className="flex flex-col gap-4">
          <div className="flex flex-col gap-1">
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-xs font-semibold tracking-[0.08em] text-info-soft-foreground uppercase">{t("solutionPage.now.eyebrow", { n: nowIndex + 1 })}</p>
              {late && <StatusPill tone="danger">{t("solutionPage.late")}</StatusPill>}
            </div>
            <h2 id="solution-now" className="text-lg font-semibold [overflow-wrap:anywhere]">
              {now.title}
            </h2>
            {now.goal && <p className="text-[15px] leading-[1.6] [overflow-wrap:anywhere]">{now.goal}</p>}
          </div>
          {leftOpen && (
            <div className="flex flex-col gap-1">
              <p className="text-xs font-semibold tracking-[0.08em] text-muted-foreground uppercase">{t("solutionPage.now.leftOpen")}</p>
              <p className="text-sm font-medium [overflow-wrap:anywhere]">{leftOpen.entry.next}</p>
              <p className="text-sm text-muted-foreground tabular-nums">
                {shortDay(new Date(`${leftOpen.entry.date}T00:00:00`))} · {t("solutionPage.now.waiting", { days: leftOpen.days })}
              </p>
            </div>
          )}
          {!present && !nowContract && (
            <p className="text-sm">
              {t(
                nowPayer?.type === "contract" ? "solutionPage.road.contractGone"
                : !nowPayer ? "solutionPage.now.nobody"
                : opportunities.some((o) => o.id === nowPayer.id) ? "solutionPage.now.noContract"
                : "solutionPage.road.opportunityGone",
              )}
            </p>
          )}
          {cardContract && (
            <>
              {/* Another contract than the step's is named first, so its days are not read as the step's. */}
              <div className="flex flex-col gap-1.5">
                {!nowContract && cardContractLine}
                {cardDays}
                {nowContract && cardContractLine}
              </div>
              <div className="flex flex-col gap-2">
                <p className="text-xs font-semibold tracking-[0.08em] text-muted-foreground uppercase">{t("solutionPage.now.openTasks")}</p>
                {cardTasks.length === 0 ? (
                  <p className="text-sm">{t("solutionPage.now.noTasks")}</p>
                ) : (
                  <ul className="flex flex-col gap-1.5 text-sm">
                    {cardTasks.slice(0, 5).map((task) => (
                      <li key={task.id} className="flex justify-between gap-3">
                        {present ? (
                          <span className="min-w-0 [overflow-wrap:anywhere]">{task.title}</span>
                        ) : (
                          <button
                            type="button"
                            aria-haspopup="dialog"
                            onClick={() => setOpenTaskId(task.id)}
                            className="min-w-0 rounded-sm text-left underline-offset-4 [overflow-wrap:anywhere] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:-my-3 pointer-coarse:py-3"
                          >
                            {task.title}
                          </button>
                        )}
                        {task.dueDate && (
                          <span className="flex shrink-0 items-center gap-2 self-start tabular-nums">
                            {!present && isTaskOverdue(task) && <StatusPill tone="danger">{t("tasks.card.overdue")}</StatusPill>}
                            {shortDay(task.dueDate)}
                          </span>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
                <Link href={`/tasks?client=${solution.clientId}&contract=${cardContract.id}`} className="inline-flex min-h-11 items-center self-start text-sm font-medium underline underline-offset-2">
                  {t("solutionPage.now.openInTasks")}
                </Link>
              </div>
            </>
          )}
        </ContentCard>
      )}

      {pipeline.length > 0 && (
        <section aria-labelledby="solution-pipeline" className="flex flex-col gap-3">
          <SectionHeader id="solution-pipeline" variant="card" title={t("solutionPage.pipeline.title")} description={pipeline.length} />
          <ul className="flex flex-col gap-2">
            {pipeline.map(({ number, step, opportunity }) => {
              const full = opportunities.find((o) => o.id === opportunity.id)!
              return (
                <li key={number} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 rounded-xl border bg-card p-4">
                  <div className="flex min-w-0 flex-col gap-0.5">
                    <span className="text-[15px] font-medium [overflow-wrap:anywhere]">
                      {number}. {step.title}
                    </span>
                    {step.goal && <span className="text-sm text-muted-foreground [overflow-wrap:anywhere]">{step.goal}</span>}
                  </div>
                  <div className="flex items-center gap-3 text-sm">
                    <StatusPill tone={STAGE_TONE[full.stage]}>{t(`consulting.stage.${full.stage}`)}</StatusPill>
                    {!present && (
                      <span className="tabular-nums">{countIn(full.estimatedDaysPerMonth * full.estimatedDurationMonths, full.unit ?? "day")}</span>
                    )}
                  </div>
                </li>
              )
            })}
          </ul>
          <p className="text-sm text-muted-foreground">
            {t("solutionPage.pipeline.explain")}{" "}
            <Link href={`/pipeline?client=${solution.clientId}`} className="underline underline-offset-2">
              {t("solutionPage.pipeline.open")}
            </Link>
          </p>
        </section>
      )}
      </div>

      {!present && (
        <SolutionJournal
          solution={solution}
          entries={journal}
          meetings={meetings}
          contractIds={journalContracts}
          engagements={engagements}
          userId={userId}
          today={today}
          onEdit={openLog}
        />
      )}

      <h2 className="-mb-2 text-xl font-semibold tracking-tight">{t("solutionPage.page.whatWeKnow")}</h2>

      {/* How much is written: on a desktop a quiet bar with the missing sections' links, on a phone a line over full-width segments. */}
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-[13.5px] sm:rounded-xl sm:border sm:border-hairline sm:bg-sidebar sm:px-[18px] sm:py-3.5 sm:text-sm">
        <span className="font-medium">
          {t("solutions.card.sectionsWritten", { filled, total: kindKeys.length })}
        </span>
        <SegmentedProgress size="banner" done={filled} total={kindKeys.length} className="max-sm:order-last max-sm:basis-full" />
        {missing.length > 0 && !present && (
          <>
            <span className="text-subtle-foreground max-sm:hidden">
              {t("solutionPage.page.stillToWrite")}{" "}
              {missing.map(({ key, label }, i) => (
                <Fragment key={key}>
                  {i > 0 && ", "}
                  <a href={`#${key}`} className="text-foreground underline underline-offset-2 hover:decoration-2">
                    {label}
                  </a>
                </Fragment>
              ))}
            </span>
            <a href={`#${missing[0].key}`} className="-my-3 ml-auto inline-flex py-3 text-subtle-foreground underline underline-offset-2 sm:hidden">
              {t("solutionPage.page.stillToWriteN", { n: missing.length })}
            </a>
          </>
        )}
      </div>

      <div className="flex flex-col gap-6 lg:flex-row lg:gap-12">
        <OnThisPage
          aria-label={t("solutionPage.page.sections")}
          items={SECTIONS.filter(({ key }) => rendered(key)).map(({ key, label }) => ({
            id: key,
            label,
            short: SHORT.includes(key) ? t(`solutionPage.short.${key as "purpose" | "sources"}`) : undefined,
            state: written(solution, key) ? "done" : "empty",
          }))}
        />
        {/* PAGE_ORDER, with KPIs and Results side by side (one under the other on a phone). */}
        <div className="flex min-w-0 max-w-[800px] flex-1 flex-col gap-8 sm:gap-11">
          {block("purpose")}
          <div className="grid grid-cols-[repeat(auto-fit,minmax(min(280px,100%),1fr))] gap-4">
            {block("kpis")}
            {block("results")}
          </div>
          {shown("model") && rendered("model") && (present ? presentModel : dataModel)}
          {(["requirements", "sources", "architecture", "steps", "history"] as const).filter(shown).map((key) => block(key))}
          {addable.length > 0 && !present && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" size="lg" className="self-start">
                  <Plus aria-hidden /> {t("solutionPage.page.addSection")}
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start">
                {addable.map((key) => (
                  <DropdownMenuItem
                    key={key}
                    onClick={() => {
                      setAdded((a) => [...a, key])
                      if (key === "model") setTab("entities")
                      else openEditor(key, "")
                    }}
                  >
                    {labelOf(key)}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>
      </div>

      <LogWorkDialog
        entry={logging?.entry ?? null}
        session={logging?.session ?? 0}
        solution={solution}
        entries={journal}
        engagements={engagements.filter((e) => e.clientId === solution.clientId)}
        userId={userId}
        today={today}
        onClose={() => setLogging(null)}
      />
      <StepDialog
        index={stepEdit?.index ?? null}
        session={stepEdit?.session ?? 0}
        steps={solution.steps}
        solutionName={solution.name}
        payers={payers}
        payerLabel={payerLabel}
        busy={saves.road === "saving"}
        today={today}
        onSave={saveRoad}
        onMove={moveTo}
        onDelete={(step, index, sole) => setDeletingStep({ step, index, sole })}
        onClose={() => setStepEdit(null)}
      />
      <Dialog open={addingTask} onOpenChange={setAddingTask}>
        <DialogContent size="sm">
          <DialogHeader>
            <DialogTitle>{t("clientPage.newTask")}</DialogTitle>
            <DialogDescription>{t("clientPage.newTaskHint")}</DialogDescription>
          </DialogHeader>
          <NewTaskForm
            clients={clients}
            engagements={engagements}
            initial={newTaskInitial(clients, engagements, solution.clientId, (cardContract ?? contract)?.id ?? "")}
            isPending={createTask.isPending}
            onCancel={() => setAddingTask(false)}
            onSubmit={(input) => createTask.mutate(input, { onSuccess: () => setAddingTask(false) })}
          />
        </DialogContent>
      </Dialog>
      <TaskDetailDialog
        userId={userId}
        task={tasks.find((x) => x.id === openTaskId) ?? null}
        clients={clients}
        engagements={engagements}
        allLabels={[...new Set(tasks.flatMap((x) => x.labels))].sort()}
        onClose={() => setOpenTaskId(null)}
      />
      <ConfirmDeleteDialog
        open={deletingStep !== null}
        onOpenChange={(o) => !o && closeDelete()}
        title={t("solutionPage.deleteStep.title")}
        description={
          deleteGone ? (
            <span role="alert">{t("solutionPage.road.stepGone")}</span>
          ) : (
            <>
              {deletingStep?.changed && (
                <span role="alert">{`${t("solutionPage.road.changed")} ${t("solutionPage.road.confirmAgain")}`} </span>
              )}
              {deletingStep && t("solutionPage.deleteStep.description", { title: deletingStep.step.title, month: formatYearMonth(deletingStep.step.fromMonth, "MMM yyyy") })}
            </>
          )
        }
        confirmLabel={t("solutionPage.deleteStep.title")}
        isPending={saves.road === "saving"}
        onConfirm={
          deleteAt === -1
            ? undefined
            : (event) => {
                // Stays open until the road read says it is the one shown.
                event.preventDefault()
                void deleteStep(deleteAt)
              }
        }
      />
      <SolutionFormDialog
        open={editing}
        solution={solution}
        solutions={solutions}
        clientId={null}
        userId={userId}
        clients={clients}
        engagements={engagements}
        onClose={() => setEditing(false)}
        onCreated={() => {}}
        returnFocus={moreButton}
      />
      <ConfirmDeleteDialog
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        title={t("solutionPage.page.deleteSolution")}
        description={[
          t("solutionPage.deleteSolution.description", { name: solution.name }),
          ...(onlyHere > 0 ? [t("solutionPage.deleteSolution.journal", { n: onlyHere })] : []),
          ...(onContracts > 0 ? [t("solutionPage.deleteSolution.kept", { n: onContracts })] : []),
        ].join(" ")}
        confirmLabel={t("solutionPage.page.deleteSolution")}
        isPending={remove.isPending}
        onCloseAutoFocus={(e) => {
          e.preventDefault()
          moreButton.current?.focus()
        }}
        onConfirm={() =>
          remove.mutate(solution.id, {
            onSuccess: () => {
              router.push("/solutions")
              toast({ title: t("solutionPage.deleteSolution.toast", { name: solution.name }) })
            },
          })
        }
      />
      <ConfirmDeleteDialog
        open={leaving}
        onOpenChange={setLeaving}
        title={t("solutionPage.discard.title")}
        description={t("solutionPage.discard.description")}
        confirmLabel={t("solutionPage.discard.title")}
        cancelLabel={t("solutionPage.discard.keep")}
        isPending={false}
        onConfirm={() => router.push(back)}
      />
    </div>
  )
}
