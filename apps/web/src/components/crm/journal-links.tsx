"use client"

import { useTranslations } from "next-intl"

import { isWebLink } from "@/lib/solution-journal"

import type { JournalEntry } from "@/types"

/** An entry's links (a web address opens, anything else is text) and where it was filed from. */
export function JournalLinks({ entry }: { entry: Pick<JournalEntry, "links" | "source"> }) {
  const t = useTranslations()
  if (entry.links.length === 0 && !entry.source) return null
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
      {entry.links.map((l, i) =>
        isWebLink(l) ? (
          <a key={i} href={l} target="_blank" rel="noopener noreferrer" className="inline-flex items-center text-foreground underline underline-offset-2 [overflow-wrap:anywhere] pointer-coarse:min-h-11">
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
  )
}
