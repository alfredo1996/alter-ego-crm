"use client"

// ponytail: a copy of apps/web/src/components/confirm-delete-dialog.tsx, which the app still uses; the package cannot import the app. Keep the two in step.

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

interface ConfirmDeleteDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: string
  description: string
  /** Omitted = nothing to confirm: the dialog only explains, with Cancel alone. */
  onConfirm?: () => void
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
  const t = useTranslations("finance.common")
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent onCloseAutoFocus={onCloseAutoFocus}>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{description}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={isPending}>{cancelLabel ?? t("cancel")}</AlertDialogCancel>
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
