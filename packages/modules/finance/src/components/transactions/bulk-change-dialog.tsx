"use client"


import { Button } from "@alter-ego/ui/ui/button"
import { Calendar } from "@alter-ego/ui/ui/calendar"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@alter-ego/ui/ui/dialog"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@alter-ego/ui/ui/select"
import { useTranslations } from "next-intl"
import { useState } from "react"

import type { Account } from "../../types"

interface BulkChangeDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  mode: "account" | "date"
  accounts: Account[]
  count: number
  onConfirm: (value: string | Date) => void
  isPending: boolean
}

export function BulkChangeDialog({
  open,
  onOpenChange,
  mode,
  accounts,
  count,
  onConfirm,
  isPending,
}: BulkChangeDialogProps) {
  const t = useTranslations("finance")
  const [selectedAccountId, setSelectedAccountId] = useState("")
  const [selectedDate, setSelectedDate] = useState<Date | undefined>(undefined)

  function handleConfirm() {
    if (mode === "account" && selectedAccountId) {
      onConfirm(selectedAccountId)
    } else if (mode === "date" && selectedDate) {
      onConfirm(selectedDate)
    }
  }

  const isValid = mode === "account" ? !!selectedAccountId : !!selectedDate

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            {mode === "account" ? t("transactions.bulk.changeAccount") : t("transactions.bulk.changeDate")}
          </DialogTitle>
          <DialogDescription>
            {t("transactions.bulk.applyTo", { count })}
          </DialogDescription>
        </DialogHeader>

        {mode === "account" ? (
          <Select value={selectedAccountId} onValueChange={setSelectedAccountId}>
            <SelectTrigger>
              <SelectValue placeholder={t("transactions.bulk.selectAccount")} />
            </SelectTrigger>
            <SelectContent>
              {accounts.map((a) => (
                <SelectItem key={a.id} value={a.id}>
                  {a.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        ) : (
          <div className="flex justify-center">
            <Calendar
              mode="single"
              selected={selectedDate}
              onSelect={setSelectedDate}
            />
          </div>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            {t("common.cancel")}
          </Button>
          <Button disabled={!isValid || isPending} onClick={handleConfirm}>
            {isPending ? t("transactions.bulk.applying") : t("transactions.bulk.apply")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
