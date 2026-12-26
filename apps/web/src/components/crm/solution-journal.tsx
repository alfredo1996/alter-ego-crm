"use client"

import { SectionHeader } from "@alter-ego/ui/page/section-header"
import { Timeline, type TimelineItem } from "@alter-ego/ui/page/timeline"
import { Button } from "@alter-ego/ui/ui/button"
import { cn } from "@alter-ego/ui/utils"
import Link from "next/link"
import { useTranslations } from "next-intl"
import { useState } from "react"

import { ConfirmDeleteDialog } from "@/components/confirm-delete-dialog"
import { ContractLink } from "@/components/entity-link"
import { useDeleteJournalEntry } from "@/hooks/use-journal"
import { engagementLabel } from "@/lib/engagements"
import { previousEntry, replacementOf, threadState } from "@/lib/journal-threads"
import { MEETING_HEALTH } from "@/lib/meetings"
import {
  JOURNAL_FILTERS,
  entryName,
  isWebLink,
  journalItems,
  stepNumberOf,
  type JournalFilter,
  type JournalItem,
} from "@/lib/solution-journal"
import { shortDay } from "@/lib/solutions"

import type { Translator } from "@/lib/translate"
import type { Engagement, JournalEntry, Meeting, Solution } from "@/types"

const PAGE = 10

const dayLabel = (date: string, today: string, t: Translator) =>
  date === today ? t("solutionPage.journal.today") : shortDay(new Date(`${date}T00:00:00`))

interface Props {
  solution: Solution
  entries: JournalEntry[]
  meetings: Meeting[]
  /** The contracts its steps follow: their meetings are the calls. */
  contractIds: string[]
  /** Every contract, to name the one an entry is on. */
  engagements: Engagement[]
  userId: string | undefined
  today: string
  onEdit: (entry: JournalEntry) => void
  /** Presenting: no Edit and no Delete. */
  readOnly?: boolean
}

/** The Journal: work sessions, decisions, events, the calls of its contracts and its Done steps, newest first. */
export function SolutionJournal({ solution, entries, meetings, contractIds, engagements, userId, today, onEdit, readOnly }: Props) {
  const t = useTranslations()
  const [filter, setFilter] = useState<JournalFilter>("all")
  const [shown, setShown] = useState(PAGE)
  const [deleting, setDeleting] = useState<JournalEntry | null>(null)
  const remove = useDeleteJournalEntry(userId)
  const all = journalItems({ entries, meetings, steps: solution.steps, solutionId: solution.id, contractIds }, filter)
  const stepChip = (title: string | null) => {
    if (title === null) return null
    const n = stepNumberOf(solution.steps, title)
    return (
      <span className="rounded-md border border-hairline px-1.5 py-0.5 text-xs text-muted-foreground [overflow-wrap:anywhere]">
        {n ? t("solutionPage.journal.stepChip", { n }) : title}
      </span>
    )
  }

  const head = (label: string, chip?: React.ReactNode, entry?: JournalEntry) => {
    // Never presenting: a contract with no name is labelled by its rate.
    const contract = !readOnly && entry?.engagementId ? engagements.find((e) => e.id === entry.engagementId) : undefined
    return (
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm font-semibold">{label}</span>
        {entry?.time && <span className="text-xs text-muted-foreground tabular-nums">{entry.time}</span>}
        {chip}
        {contract && (
          <ContractLink id={contract.id} className="text-xs text-muted-foreground [overflow-wrap:anywhere]">
            {engagementLabel(contract)}
          </ContractLink>
        )}
      </div>
    )
  }

  const note = (text: string) => <p className="text-sm text-muted-foreground [overflow-wrap:anywhere]">{text}</p>

  /** What it continues and, on a decision, what it replaces or was replaced by. */
  const links = (entry: JournalEntry) => {
    const previous = previousEntry(entries, entry)
    const replaced = entries.find((e) => e.id === entry.replaces && e.id !== entry.id)
    const replacement = replacementOf(entries, entry.id)
    return (
      <>
        {previous && note(t("solutionPage.journal.continues", { name: entryName(previous) }))}
        {replaced && note(t("solutionPage.journal.replaces", { name: entryName(replaced) }))}
        {replacement && note(t("solutionPage.journal.replacedBy", { name: entryName(replacement) }))}
      </>
    )
  }

  /** The next step, with whether it still waits. */
  const next = (entry: JournalEntry) =>
    entry.next && (
      <p className="text-[15px] [overflow-wrap:anywhere]">
        <span className="font-medium">{t("solutionPage.journal.next")}</span> {entry.next}{" "}
        <span className="inline-block rounded-md border border-hairline px-1.5 py-0.5 text-xs whitespace-nowrap text-muted-foreground">
          {t(threadState(entries, entry) === "pickedUp" ? "solutionPage.journal.pickedUp" : "solutionPage.journal.open")}
        </span>
      </p>
    )

  const deleteTitle = {
    work: t("solutionPage.journal.deleteSession"),
    decision: t("solutionPage.journal.deleteDecision"),
    event: t("solutionPage.journal.deleteEvent"),
  }[deleting?.kind ?? "work"]

  const line = (item: JournalItem): Omit<TimelineItem, "key" | "date"> => {
    if (item.type === "work" || item.type === "event") {
      const { entry } = item
      return {
        content: (
          <div className="flex min-w-0 flex-col gap-1.5">
            {head(t(item.type === "event" ? "solutionPage.journal.event" : "solutionPage.journal.workSession"), stepChip(entry.stepTitle), entry)}
            {links(entry)}
            <p className="text-[15px] leading-relaxed whitespace-pre-line [overflow-wrap:anywhere]">{entry.text}</p>
            {next(entry)}
            {(entry.links.length > 0 || entry.source) && (
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
                {entry.links.map((l, i) =>
                  isWebLink(l) ? (
                    <a key={i} href={l} target="_blank" rel="noopener noreferrer" className="text-foreground underline underline-offset-2 [overflow-wrap:anywhere]">
                      {l}
                    </a>
                  ) : (
                    <span key={i} className="text-foreground [overflow-wrap:anywhere]">
                      {l}
                    </span>
                  ),
                )}
                {entry.source && <span>{t("solutionPage.journal.filedFrom", { source: entry.source })}</span>}
              </div>
            )}
          </div>
        ),
        actions: entryActions(entry, item.type === "event" ? "event" : "session"),
      }
    }
    if (item.type === "decision") {
      const own = item.entry.kind === "decision"
      return {
        content: (
          <div className="flex min-w-0 flex-col gap-1.5">
            {head(
              t("solutionPage.journal.decision"),
              <>
                {stepChip(item.stepTitle)}
                {own && replacementOf(entries, item.entry.id) && (
                  <span className="rounded-md border border-hairline px-1.5 py-0.5 text-xs text-muted-foreground">{t("solutionPage.journal.replaced")}</span>
                )}
              </>,
              item.entry,
            )}
            {own && links(item.entry)}
            <p className="text-[15px] leading-relaxed whitespace-pre-line [overflow-wrap:anywhere]">{item.text}</p>
            {own && next(item.entry)}
            {own && item.entry.source && <span className="text-sm text-muted-foreground">{t("solutionPage.journal.filedFrom", { source: item.entry.source })}</span>}
          </div>
        ),
        actions: own ? entryActions(item.entry, "decision") : undefined,
      }
    }
    if (item.type === "call") {
      const { meeting } = item
      const [title, ...rest] = meeting.text.split("\n")
      return {
        tone: meeting.health ? MEETING_HEALTH[meeting.health].tone : undefined,
        content: (
          <div className="flex min-w-0 flex-col gap-1.5">
            {head(t("solutionPage.journal.call", { title }), meeting.health ? <span className="text-xs text-muted-foreground">{t(`consulting.health.${meeting.health}`)}</span> : null)}
            {rest.join("\n").trim() && <p className="text-[15px] leading-relaxed whitespace-pre-line [overflow-wrap:anywhere]">{rest.join("\n").trim()}</p>}
            {readOnly ? (
              <span className="text-sm text-muted-foreground">{t("solutionPage.journal.fromMeetings")}</span>
            ) : (
              <Link data-entity-link href={`/clients/${solution.clientId}#meetings`} className="self-start rounded-sm text-sm text-muted-foreground underline underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:-my-3 pointer-coarse:py-3">
                {t("solutionPage.journal.fromMeetings")}
              </Link>
            )}
          </div>
        ),
      }
    }
    return {
      content: (
        <div className="flex min-w-0 flex-col gap-1.5">
          {head(t("solutionPage.journal.stepDone", { number: item.number, title: item.step.title }))}
          {item.step.outcome && <p className="text-[15px] leading-relaxed [overflow-wrap:anywhere]">{item.step.outcome}</p>}
        </div>
      ),
    }
  }

  function entryActions(entry: JournalEntry, what: string) {
    if (readOnly) return null
    const name = entryName(entry)
    return (
      <div className="flex gap-1">
        <Button variant="ghost" size="sm" aria-label={t("solutionPage.journal.edit", { what, name })} onClick={() => onEdit(entry)}>
          {t("solutionPage.journal.editShort")}
        </Button>
        <Button variant="ghost" size="sm" className="text-destructive" aria-label={t("solutionPage.journal.delete", { what, name })} onClick={() => setDeleting(entry)}>
          {t("solutionPage.journal.deleteShort")}
        </Button>
      </div>
    )
  }

  const items: TimelineItem[] = all.slice(0, shown).map((item) => ({ key: item.id, date: dayLabel(item.date, today, t), ...line(item) }))

  return (
    <section aria-labelledby="journal" className="flex flex-col gap-4">
      <SectionHeader id="journal" title={t("solutionPage.journal.title")} description={t("solutionPage.journal.description")} />
      <div role="group" aria-label={t("solutionPage.journal.show")} className="flex flex-wrap gap-2">
        {JOURNAL_FILTERS.map((f) => (
          <Button
            key={f}
            type="button"
            size="sm"
            variant={filter === f ? "default" : "outline"}
            aria-pressed={filter === f}
            className={cn("rounded-full")}
            onClick={() => {
              setFilter(f)
              setShown(PAGE)
            }}
          >
            {t(`solutionPage.journal.filter.${f}`)}
          </Button>
        ))}
      </div>
      {items.length === 0 ? (
        <p className="text-sm text-muted-foreground">{readOnly && filter === "all" ? t("solutionPage.journal.nothing") : t(`solutionPage.journal.empty.${filter}`)}</p>
      ) : (
        <Timeline items={items} />
      )}
      {all.length > shown && (
        <Button variant="outline" className="self-start" onClick={() => setShown((n) => n + PAGE)}>
          {t("solutionPage.journal.older")}
        </Button>
      )}
      <ConfirmDeleteDialog
        open={deleting !== null}
        onOpenChange={(o) => !o && setDeleting(null)}
        title={deleteTitle}
        description={t("solutionPage.journal.deleteDescription", { date: deleting?.date ?? "" })}
        confirmLabel={deleteTitle}
        isPending={remove.isPending}
        onConfirm={() => {
          const id = deleting!.id
          setDeleting(null)
          remove.mutate(id)
        }}
      />
    </section>
  )
}
