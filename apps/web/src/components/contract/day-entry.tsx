"use client"

import { StatusPill } from "@alter-ego/ui/page/status-pill"
import { Button } from "@alter-ego/ui/ui/button"
import Link from "next/link"
import { useTranslations } from "next-intl"

import { JournalLinks } from "@/components/crm/journal-links"
import { foldText, titleAndBody, type DayItem } from "@/lib/day-by-day"
import { currentDecision, daysWaiting, previousEntry, replacementOf, threadState } from "@/lib/journal-threads"
import { MEETING_HEALTH } from "@/lib/meetings"
import { entryName } from "@/lib/solution-journal"

import type { JournalEntry } from "@/types"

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
  const fold = foldText(body)
  const long = fold !== null
  const previous = entry && previousEntry(journal, entry)
  const replaced = entry && journal.find((x) => x.id === entry.replaces && x.id !== entry.id)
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
          // Out of the title row's height on a mouse; a finger keeps its 44 px.
          className="shrink-0 text-muted-foreground pointer-fine:-my-1.5 pointer-coarse:min-h-11 pointer-coarse:min-w-11"
          aria-label={t("contractPage.day.editName", { name: title })}
          onClick={onEdit}
        >
          {t("solutionPage.journal.editShort")}
        </Button>
      </div>
      {body && (
        <p className="max-w-[72ch] text-[15px] leading-relaxed whitespace-pre-line">{long && !full && !open ? fold : body}</p>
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
          {threadState(journal, entry) === "pickedUp" && (
            <>
              {" "}
              <span className="inline-block rounded-md border border-hairline px-1.5 py-0.5 text-xs whitespace-nowrap text-muted-foreground">
                {t("solutionPage.journal.pickedUp")}
              </span>
            </>
          )}
        </p>
      )}
      {replaced && <p className="text-meta text-muted-foreground">{t("solutionPage.journal.replaces", { name: entryName(replaced) })}</p>}
      {standing && (
        <p className="text-meta text-muted-foreground">
          {standing.engagementId === contractId ? (
            <Button variant="link" className="h-auto min-h-7 px-0 text-left whitespace-normal pointer-coarse:min-h-11" onClick={() => onGo(standing)}>
              {t("solutionPage.journal.replacedBy", { name: entryName(standing) })}
            </Button>
          ) : standing.solutionId ? (
            <Link href={`/solutions/${standing.solutionId}`} className="inline-flex items-center underline underline-offset-4 pointer-coarse:min-h-11">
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
