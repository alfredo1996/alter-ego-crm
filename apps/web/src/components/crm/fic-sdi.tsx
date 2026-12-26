"use client"

import { dateLocale, formatDate } from "@alter-ego/kernel/dates"
import { StatusPill } from "@alter-ego/ui/page/status-pill"
import { cn } from "@alter-ego/ui/utils"
import { formatDistanceToNow } from "date-fns"
import { RotateCw } from "lucide-react"
import { useTranslations } from "next-intl"
import { useEffect, useState } from "react"

import { sdiLabel } from "@/lib/fic/sdi"

import type { Invoice } from "@/types"

/** Where an invoice stands with SDI, in words: what Fatture in Cloud said last, or why there is nothing to say. */
export function SdiChip({ invoice, className }: { invoice: Invoice; className?: string }) {
  const t = useTranslations()
  const fic = invoice.fic
  // Sent and not read yet: SDI has said nothing.
  const sentAt = fic?.sentAt
  const label = sentAt ? sdiLabel(fic.sdi?.status ?? "pending") : null
  // Only "Sent" says when; dated as the paid line beside it.
  const date = sentAt ? formatDate(sentAt, sentAt.getFullYear() === new Date().getFullYear() ? "d MMM" : "d MMM yyyy") : ""
  const status = label ? t(label.key, { date }) : ""
  const text = !fic ? t("invoices.sdi.byHand") : !label ? t("invoices.sdi.status.notSent") : label.bare ? status : t("invoices.sdi.chip", { status })
  return (
    <StatusPill tone={label?.tone} className={cn("self-start text-left font-medium whitespace-normal", className)}>
      {text}
    </StatusPill>
  )
}

/** When the statuses on screen were read, or that they couldn't be and how old they are. */
export function SdiReadLine({ refresh, invoices }: { refresh: { error: unknown; dataUpdatedAt: number }; invoices: Invoice[] }) {
  const t = useTranslations()
  // The page stays open: "… ago" is said again each minute.
  const [, setMinute] = useState(0)
  useEffect(() => {
    const timer = setInterval(() => setMinute((m) => m + 1), 60_000)
    return () => clearInterval(timer)
  }, [])
  let text: string
  if (refresh.error) {
    const last = Math.max(0, ...invoices.map((i) => i.fic?.sdi?.checkedAt.getTime() ?? 0))
    text = last ? t("invoices.sdi.unreachable", { time: formatDate(new Date(last), "d MMM, HH:mm") }) : t("invoices.sdi.unreachableNever")
  } else if (refresh.dataUpdatedAt) {
    const ago = formatDistanceToNow(refresh.dataUpdatedAt, { addSuffix: true, locale: dateLocale() })
    text = t("invoices.sdi.readAt", { ago })
  } else return null
  return (
    <p role="status" className="flex items-center gap-2 text-meta text-muted-foreground">
      <RotateCw aria-hidden className="size-3.5 shrink-0" />
      {text}
    </p>
  )
}
