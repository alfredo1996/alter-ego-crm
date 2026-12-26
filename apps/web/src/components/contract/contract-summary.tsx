"use client"

import { formatDate, isoDate } from "@alter-ego/kernel/dates"
import { ContentCard } from "@alter-ego/ui/page/content-card"
import { SectionHeader } from "@alter-ego/ui/page/section-header"
import { Button } from "@alter-ego/ui/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@alter-ego/ui/ui/dialog"
import { Textarea } from "@alter-ego/ui/ui/textarea"
import { addDays } from "date-fns"
import { useTranslations } from "next-intl"
import { useRef, useState } from "react"
import { flushSync } from "react-dom"

import { useUpdateEngagement } from "@/hooks/use-engagements"
import { loggedDays } from "@/lib/assignments"
import { contractUnit, countIn } from "@/lib/engagements"
import { MAX_SUMMARY, updateEngagementSchema } from "@/types/schemas"

import type { Engagement, Timecard } from "@/types"

/** Folded, a summary shows its first two paragraphs, or this many characters of them. */
const FOLD_PARAGRAPHS = 2
const FOLD_CHARS = 600

function folded(text: string): string {
  const head = text.split(/\n\s*\n/).slice(0, FOLD_PARAGRAPHS).join("\n\n")
  if (head.length <= FOLD_CHARS) return head
  const space = head.lastIndexOf(" ", FOLD_CHARS)
  return `${head.slice(0, space > 0 ? space : FOLD_CHARS)}…`
}

/** The contract's summary (`notes`): read folded, written in a dialog. */
export function ContractSummary({ userId, engagement, timecards, today }: {
  userId: string | undefined
  engagement: Engagement
  timecards: Timecard[]
  today: string
}) {
  const t = useTranslations()
  const update = useUpdateEngagement(userId)
  const [open, setOpen] = useState(false)
  // null = the dialog is closed.
  const [draft, setDraft] = useState<string | null>(null)
  const opener = useRef<HTMLButtonElement>(null)
  // The text the dialog opened with: chat may write a newer one while it is open.
  const opened = useRef("")
  const text = engagement.notes?.trim() ? engagement.notes.trim() : null
  const short = text === null ? "" : folded(text)
  const long = short !== (text ?? "")
  const at = engagement.summaryUpdatedAt ?? null
  const since = at ? loggedDays(timecards, engagement.id, undefined, { from: isoDate(addDays(at, 1)), to: today }) : 0
  // As the meeting and task dialogs: a click beside, or Escape, keeps what was typed.
  const keepEdits = (e: Event) => {
    if (draft !== opened.current) e.preventDefault()
  }
  const tooLong = draft !== null && !updateEngagementSchema.safeParse({ notes: draft }).success

  return (
    <ContentCard labelledBy="summary-title" className="flex min-w-0 scroll-mt-20 flex-col gap-3">
      <SectionHeader
        id="summary-title"
        variant="card"
        title={t("contractPage.summary.title")}
        actions={
          <Button ref={opener} variant="ghost" className="-mr-3 pointer-coarse:min-h-11" onClick={() => setDraft((opened.current = engagement.notes ?? ""))}>
            {text ? t("contractPage.summary.edit") : t("contractPage.summary.write")}
          </Button>
        }
      />
      {text ? (
        <p className="text-[15px] leading-relaxed whitespace-pre-line [overflow-wrap:anywhere]">{long && !open ? short : text}</p>
      ) : (
        <p className="text-sm text-muted-foreground">{t("contractPage.summary.empty")}</p>
      )}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
        {long && (
          <Button variant="link" className="h-8 px-0 font-semibold pointer-coarse:h-11" aria-expanded={open}
            onClick={(e) => {
              const button = e.currentTarget
              flushSync(() => setOpen(!open))
              // Folding shortens the page above the reader: bring them back to the card.
              if (open) button.closest("article")?.scrollIntoView?.({ block: "nearest" })
            }}
          >
            {open ? t("contractPage.summary.less") : t("contractPage.summary.all")}
          </Button>
        )}
        {text && at && (
          <span className="text-meta text-muted-foreground">
            {t("contractPage.summary.updated", { date: formatDate(at, "d MMM yyyy") })}
            {since > 0 && ` · ${t("contractPage.summary.since", { days: countIn(since, contractUnit(engagement)) })}`}
          </span>
        )}
      </div>

      <Dialog open={draft !== null} onOpenChange={(o) => !o && setDraft(null)}>
        <DialogContent
          onInteractOutside={keepEdits}
          onEscapeKeyDown={keepEdits}
          onCloseAutoFocus={(e) => {
            e.preventDefault()
            opener.current?.focus()
          }}
        >
          <DialogHeader>
            <DialogTitle>{text ? t("contractPage.summary.editTitle") : t("contractPage.summary.write")}</DialogTitle>
            <DialogDescription>{t("contractPage.summary.hint")}</DialogDescription>
          </DialogHeader>
          <form
            className="flex flex-col gap-3"
            onSubmit={(e) => {
              e.preventDefault()
              if (tooLong) return
              if (draft === opened.current) return setDraft(null)
              update.mutate({ id: engagement.id, input: { notes: draft!.trim() ? draft : null } }, { onSuccess: () => setDraft(null) })
            }}
          >
            <Textarea
              aria-label={t("contractPage.summary.title")}
              aria-invalid={tooLong || undefined}
              rows={12}
              className="max-h-[50vh] text-base sm:text-sm"
              value={draft ?? ""}
              onChange={(e) => setDraft(e.target.value)}
            />
            <p className={tooLong ? "text-meta text-destructive" : "text-meta text-muted-foreground"} role={tooLong ? "alert" : undefined}>
              {t(tooLong ? "contractPage.summary.tooLong" : "contractPage.summary.count", { n: (draft ?? "").length, max: MAX_SUMMARY })}
            </p>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setDraft(null)}>
                {t("contractPage.summary.cancel")}
              </Button>
              <Button type="submit" disabled={tooLong || update.isPending}>
                {t("contractPage.summary.save")}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </ContentCard>
  )
}
