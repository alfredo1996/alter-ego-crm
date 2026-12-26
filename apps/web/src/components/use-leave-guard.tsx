"use client"

import { useTranslations } from "next-intl"
import { useState, type MouseEvent } from "react"

import { ConfirmDeleteDialog } from "@/components/confirm-delete-dialog"

/**
 * True while a confirmed click is replayed. One flag for every guard: with a dirty dialog on a dirty page, the one
 * answer passes them all, instead of each asking again in turn.
 */
let going = false

/**
 * A name's link (entity-link.tsx) inside a dialog leaves it without going through Cancel or the close button: with unsaved
 * edits it asks first. Put onClickCapture on the dialog's content and render `ask` inside it.
 * `onLeave` closes the dialog as the link is followed: it may lead to the page already open underneath.
 * A click that opens a new tab leaves the dialog where it is.
 */
export function useLeaveGuard(dirty: boolean, onLeave?: () => void) {
  const t = useTranslations()
  const [held, setHeld] = useState<HTMLAnchorElement | null>(null)

  function onClickCapture(e: MouseEvent) {
    const link = (e.target as Element).closest<HTMLAnchorElement>("a[data-entity-link]")
    if (!link || e.metaKey || e.ctrlKey || e.shiftKey) return
    // The click goes on to the link. Closing waits for it: on a real click React renders between the capture and the
    // bubble listeners, which would take the link out of the page before next/link hears it.
    if (!dirty || going) return void (onLeave && setTimeout(onLeave))
    e.preventDefault()
    e.stopPropagation()
    setHeld(link)
  }

  const ask = (
    <ConfirmDeleteDialog
      open={!!held}
      isPending={false}
      onOpenChange={(open) => !open && setHeld(null)}
      title={t("solutionPage.discard.title")}
      description={t("solutionPage.discard.description")}
      confirmLabel={t("solutionPage.discard.title")}
      cancelLabel={t("solutionPage.discard.keep")}
      onConfirm={() => {
        going = true
        held?.click()
        going = false
        setHeld(null)
      }}
    />
  )

  return { onClickCapture, ask }
}
