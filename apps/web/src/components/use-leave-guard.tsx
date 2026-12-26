"use client"

import { useTranslations } from "next-intl"
import { useRef, useState, type MouseEvent } from "react"

import { ConfirmDeleteDialog } from "@/components/confirm-delete-dialog"

/**
 * A name's link (entity-link.tsx) inside a dialog leaves it without going through Cancel or the close button: with unsaved
 * edits it asks first. Put onClickCapture on the dialog's content and render `ask` inside it.
 * A click that opens a new tab leaves the dialog where it is, so it does not ask.
 */
export function useLeaveGuard(dirty: boolean) {
  const t = useTranslations()
  const [held, setHeld] = useState<HTMLAnchorElement | null>(null)
  const going = useRef(false)

  function onClickCapture(e: MouseEvent) {
    const link = (e.target as Element).closest<HTMLAnchorElement>("a[data-entity-link]")
    if (!dirty || going.current || !link || e.metaKey || e.ctrlKey || e.shiftKey) return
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
        going.current = true
        held?.click()
        going.current = false
        setHeld(null)
      }}
    />
  )

  return { onClickCapture, ask }
}
