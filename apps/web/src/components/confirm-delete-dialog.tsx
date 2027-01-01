"use client"

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@alter-ego/ui/ui/alert-dialog"
import { useTranslations } from "next-intl"
import { useEffect, useRef } from "react"

interface ConfirmDeleteDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: string
  description: React.ReactNode
  /** Omitted = nothing to confirm: the dialog only explains, with Cancel alone. */
  /** The dialog closes on the click unless the handler prevents it. */
  onConfirm?: (event: React.MouseEvent) => void
  isPending: boolean
  confirmLabel?: string
  pendingLabel?: string
  /** "OK" when there is nothing to confirm: Cancel reads odd with nothing to cancel. */
  cancelLabel?: string
  /** No AlertDialogTrigger: the caller says where focus goes back to. */
  onCloseAutoFocus?: (event: Event) => void
}

export function ConfirmDeleteDialog({
  open,
  onOpenChange,
  title,
  description,
  onConfirm,
  isPending,
  confirmLabel,
  pendingLabel,
  cancelLabel,
  onCloseAutoFocus,
}: ConfirmDeleteDialogProps) {
  const t = useTranslations("confirmDelete")
  // The confirm button can go while the dialog is open: focus moves to the one that is left.
  const cancel = useRef<HTMLButtonElement>(null)
  const onlyExplains = !onConfirm && !isPending
  useEffect(() => {
    if (open && onlyExplains) cancel.current?.focus()
  }, [open, onlyExplains])
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent onCloseAutoFocus={onCloseAutoFocus}>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{description}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel ref={cancel} disabled={isPending}>{cancelLabel ?? t("cancel")}</AlertDialogCancel>
          {onConfirm && (
            <AlertDialogAction
              onClick={onConfirm}
              disabled={isPending}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {isPending ? (pendingLabel ?? t("deleting")) : (confirmLabel ?? t("delete"))}
            </AlertDialogAction>
          )}
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
