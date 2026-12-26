"use client"

import { isoDate } from "@alter-ego/kernel/dates"
import { Badge } from "@alter-ego/ui/ui/badge"
import { Button } from "@alter-ego/ui/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@alter-ego/ui/ui/dialog"
import { Input } from "@alter-ego/ui/ui/input"
import { Label } from "@alter-ego/ui/ui/label"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@alter-ego/ui/ui/select"
import { isLastDayOfMonth } from "date-fns"
import { useTranslations } from "next-intl"
import { useState } from "react"

import { useAccounts } from "../../hooks/use-accounts"
import { useCadence } from "../../hooks/use-cadence"
import { useCategories } from "../../hooks/use-categories"
import { useCurrency } from "../../hooks/use-currency"
import { useCreateRecurring } from "../../hooks/use-recurring"
import { useAuth } from "../../host"
import { CategoryChip } from "../categories/category-chip"

import type { RecurringFrequency, SuspectedSubscription } from "../../types"

interface MarkAsRecurringDialogProps {
  subscription: SuspectedSubscription | null
  onClose: () => void
}

export function MarkAsRecurringDialog({ subscription, onClose }: MarkAsRecurringDialogProps) {
  const t = useTranslations("finance")
  const cadence = useCadence()
  const { user } = useAuth()
  const { defaultCurrency } = useCurrency()
  const { data: accounts = [] } = useAccounts(user?.id)
  const { data: categories = [] } = useCategories(user?.id)
  const createRecurring = useCreateRecurring(user?.id)

  const [accountId, setAccountId] = useState(subscription?.accountId ?? "")
  const [amount, setAmount] = useState(subscription?.estimatedAmount.toFixed(2) ?? "")
  const [categoryId, setCategoryId] = useState(subscription?.suggestedCategoryId ?? "")
  const [frequency, setFrequency] = useState<RecurringFrequency>(
    subscription?.cadence ?? "monthly",
  )
  const [startDate, setStartDate] = useState(
    subscription?.suggestedStartDate
      ? isoDate(subscription.suggestedStartDate)
      : isoDate(new Date()),
  )

  // Reset when subscription changes
  const key = subscription?.id ?? "none"

  function handleSubmit() {
    if (!user || !subscription || !accountId) return
    const parsedAmount = parseFloat(amount)
    if (isNaN(parsedAmount) || parsedAmount <= 0) return

    // A rule keeps the day of its start date. A suggested date that a short month cut (28 February for the
    // 31st) is only the first one due: the rule starts on the charge that shows the real day.
    const due = new Date(startDate + "T12:00:00")
    const cut =
      startDate === isoDate(subscription.suggestedStartDate) &&
      isLastDayOfMonth(due) &&
      subscription.anchorDate.getDate() > due.getDate()

    createRecurring.mutate(
      {
        accountId,
        type: "expense",
        amount: parsedAmount,
        currency: subscription.currency ?? defaultCurrency,
        description: subscription.merchantName,
        categoryId: categoryId || null,
        frequency,
        interval: 1,
        startDate: cut ? subscription.anchorDate : due,
        nextDueDate: due,
      },
      { onSuccess: onClose },
    )
  }

  const expenseCategories = categories.filter(
    (c) => c.group !== "income" && c.group !== "savings",
  )

  return (
    <Dialog open={!!subscription} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-sm" key={key}>
        <DialogHeader>
          <DialogTitle>{t("recurring.mark.title")}</DialogTitle>
          <DialogDescription>
            {t.rich("recurring.mark.detected", {
              name: subscription?.merchantName ?? "",
              cadence: subscription ? cadence.name(subscription.cadence).toLowerCase() : "",
              b: (chunks) => <Badge variant="secondary">{chunks}</Badge>,
            })}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label>{t("recurring.mark.account")}</Label>
            <Select value={accountId} onValueChange={setAccountId}>
              <SelectTrigger>
                <SelectValue placeholder={t("recurring.mark.selectAccount")} />
              </SelectTrigger>
              <SelectContent>
                {accounts
                  .filter((a) => !a.isArchived)
                  .map((a) => (
                    <SelectItem key={a.id} value={a.id}>
                      {a.name}
                    </SelectItem>
                  ))}
              </SelectContent>
            </Select>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label>{t("common.amount")}</Label>
              <Input
                type="number"
                step="0.01"
                min="0.01"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label>{t("recurring.mark.frequency")}</Label>
              <Select value={frequency} onValueChange={(v) => setFrequency(v as RecurringFrequency)}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="weekly">{cadence.name("weekly")}</SelectItem>
                  <SelectItem value="monthly">{cadence.name("monthly")}</SelectItem>
                  <SelectItem value="yearly">{cadence.name("yearly")}</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="space-y-1.5">
            <Label>{t("common.category")}</Label>
            {/* "none", not "": Radix Select throws on an item with an empty value. */}
            <Select value={categoryId || "none"} onValueChange={(v) => setCategoryId(v === "none" ? "" : v)}>
              <SelectTrigger>
                <SelectValue placeholder={t("recurring.mark.none")} />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="none">{t("recurring.mark.none")}</SelectItem>
                {expenseCategories.map((c) => (
                  <SelectItem key={c.id} value={c.id}>
                    <CategoryChip category={c} plain />
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1.5">
            <Label>{t("recurring.mark.due")}</Label>
            <Input
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
            />
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button
            onClick={handleSubmit}
            disabled={!accountId || createRecurring.isPending}
          >
            {createRecurring.isPending ? t("recurring.mark.creating") : t("recurring.mark.create")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
