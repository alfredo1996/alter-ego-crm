"use client"


import { Button } from "@alter-ego/ui/ui/button"
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@alter-ego/ui/ui/dialog"
import { Input } from "@alter-ego/ui/ui/input"
import { Label } from "@alter-ego/ui/ui/label"
import { useTranslations } from "next-intl"
import { useState } from "react"

import type { SavingsGoalWithProgress, Currency } from "../../types"

interface AddFundsDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  goal: SavingsGoalWithProgress | null
  format: (amount: number, currency?: Currency) => string
  onConfirm: (goalId: string, newAmount: number, isCompleted: boolean) => void
  isPending: boolean
}

export function AddFundsDialog({
  open,
  onOpenChange,
  goal,
  format,
  onConfirm,
  isPending,
}: AddFundsDialogProps) {
  const t = useTranslations("finance")
  const [amount, setAmount] = useState("")

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!goal) return
    const value = parseFloat(amount)
    if (!value || value <= 0) return
    const newTotal = goal.currentAmount + value
    const isCompleted = newTotal >= goal.targetAmount
    onConfirm(goal.id, newTotal, isCompleted)
    setAmount("")
  }

  return (
    <Dialog open={open} onOpenChange={(v) => { onOpenChange(v); if (!v) setAmount("") }}>
      <DialogContent size="sm">
        <DialogHeader>
          <DialogTitle>{t("goals.funds.title")}</DialogTitle>
          <DialogDescription>
            {goal
              ? t("goals.funds.description", { name: goal.name, current: format(goal.currentAmount, goal.currency), target: format(goal.targetAmount, goal.currency) })
              : t("goals.funds.generic")}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="add-funds-amount">{t("common.amount")}</Label>
            <Input
              id="add-funds-amount"
              type="number"
              step="0.01"
              min="0.01"
              placeholder={t("common.amountPlaceholder")}
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              autoFocus
            />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              {t("common.cancel")}
            </Button>
            <Button type="submit" disabled={isPending || !amount || parseFloat(amount) <= 0}>
              {isPending ? t("common.saving") : t("goals.funds.submit")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
