"use client"

import { StatusPill } from "@alter-ego/ui/page/status-pill"
import { Button } from "@alter-ego/ui/ui/button"
import Link from "next/link"
import { useTranslations } from "next-intl"

import { JournalLinks } from "@/components/crm/journal-links"
import { currentDecision, daysWaiting, previousEntry, replacementOf, threadState } from "@/lib/journal-threads"
import { MEETING_HEALTH } from "@/lib/meetings"
import { entryName } from "@/lib/solution-journal"

import type { DayItem } from "@/lib/day-by-day"
import type { JournalEntry } from "@/types"

/** A first line longer than this is not a title: it is cut, and the whole text follows. */
const TITLE_MAX = 120
/** Past this many characters, or lines, a text is folded to its first FOLD characters. */
const LONG = 200
const LONG_LINES = 4
const FOLD = 190

const cut = (text: string, at: number) => {
  const space = text.lastIndexOf(" ", at)
  return `${text.slice(0, space > 0 ? space : at)}…`
}

function titleAndBody(text: string): { title: string; body: string } {
  const [first, ...rest] = text.split("\n")
  return first.length > TITLE_MAX ? { title: cut(first, TITLE_MAX), body: text } : { title: first, body: rest.join("\n").trim() }
}

/** One entry or call of a day: kind, title, time, text, next step, what it continues and where it came from. */
export function DayEntry({ item, journal, contractId, today, open, full, onToggle, onEdit, onGo }: {
  item: DayItem
  /** The whole journal: threads and replaced decisions reach past this contract. */
  journal: JournalEntry[]
  contractId: string
  today: string
  open: boolean
  /** Show Full Texts is on: nothing is folded, and no entry has its own button. */
  full: boolean
  onToggle: () => void
  onEdit: () => void
  /** To the decision that stands, when it is on this contract. */
  onGo: (entry: JournalEntry) => void
}) {
  const t = useTranslations()
  const entry = item.type === "entry" ? item.entry : null
  const { title, body } = titleAndBody(entry ? entry.text : item.type === "call" ? item.meeting.text : "")
  const long = body.length > LONG || body.split("\n").length > LONG_LINES
  const folded = long && !full && !open
  const previous = entry && previousEntry(journal, entry)
  const standing = entry && replacementOf(journal, entry.id) ? currentDecision(journal, entry.id) : null
  const waiting = entry && threadState(journal, entry) === "open" ? daysWaiting(entry.date, today) : null

  const health = item.type === "call" ? item.meeting.health : null
  const pill =
    item.type === "call" ? (
      <StatusPill tone={health ? MEETING_HEALTH[health].tone : "neutral"}>
        {t("contractPage.day.call")}
        {health && ` · ${t(`consulting.health.${health}`)}`}
      </StatusPill>
    ) : (
      <StatusPill
        tone={item.entry.kind === "event" ? "info" : "neutral"}
        className={item.entry.kind === "decision" ? "bg-area-soft text-area-ink" : undefined}
      >
        {t(`journalDialog.kinds.${item.entry.kind}`)}
      </StatusPill>
    )

  return (
    <div id={`entry-${item.id}`} tabIndex={-1} className="flex min-w-0 scroll-mt-20 flex-col gap-1 [overflow-wrap:anywhere]">
      <div className="flex items-start gap-2.5">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2.5 gap-y-1 pointer-coarse:min-h-11">
          {pill}
          <h4 className="text-[15px] font-semibold">{title}</h4>
          {item.time && <span className="text-meta text-muted-foreground tabular-nums">{item.time}</span>}
          {waiting !== null && (
            <span className="rounded-full border border-area bg-area-soft px-2 py-0.5 text-xs font-semibold text-area-ink">
              {t("contractPage.day.openFor", { days: waiting })}
            </span>
          )}
        </div>
        <Button
          variant="ghost"
          size="sm"
          className="shrink-0 text-muted-foreground pointer-coarse:min-h-11 pointer-coarse:min-w-11"
          aria-label={t("contractPage.day.editName", { name: title })}
          onClick={onEdit}
        >
          {t("solutionPage.journal.editShort")}
        </Button>
      </div>
      {body && (
        <p className="max-w-[72ch] text-[15px] leading-relaxed whitespace-pre-line">{folded ? cut(body, FOLD).replace(/\n+/g, " ") : body}</p>
      )}
      {long && !full && (
        <Button variant="link" className="h-7 self-start px-0 font-semibold pointer-coarse:h-11" aria-expanded={open} onClick={onToggle}>
          {open ? t("contractPage.summary.less") : t("contractPage.summary.all")}
        </Button>
      )}
      {entry && entry.decisions.map((d, i) => (
        <p key={i} className="max-w-[72ch] text-[15px]">
          <span className="font-semibold">{t("journalDialog.decided")}:</span> {d}
        </p>
      ))}
      {entry?.next && (
        <p className="max-w-[72ch] text-[15px]">
          <span className="font-semibold">{t("solutionPage.journal.next")}</span> {entry.next}
        </p>
      )}
      {standing && (
        <p className="text-meta text-muted-foreground">
          {standing.engagementId === contractId ? (
            <Button variant="link" className="h-auto min-h-7 px-0 text-left whitespace-normal pointer-coarse:min-h-11" onClick={() => onGo(standing)}>
              {t("solutionPage.journal.replacedBy", { name: entryName(standing) })}
            </Button>
          ) : standing.solutionId ? (
            <Link href={`/solutions/${standing.solutionId}`} className="underline underline-offset-4">
              {t("solutionPage.journal.replacedBy", { name: entryName(standing) })}
            </Link>
          ) : (
            t("solutionPage.journal.replacedBy", { name: entryName(standing) })
          )}
        </p>
      )}
      {previous && <p className="text-meta text-muted-foreground">{t("solutionPage.journal.continues", { name: entryName(previous) })}</p>}
      {entry && <JournalLinks entry={entry} />}
    </div>
  )
}
