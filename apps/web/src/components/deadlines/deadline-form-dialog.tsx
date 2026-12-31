"use client"

import { onlyChanged } from "@alter-ego/kernel/changes"
import { isoDate } from "@alter-ego/kernel/dates"
import { Button } from "@alter-ego/ui/ui/button"
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@alter-ego/ui/ui/dialog"
import { Form, FormField, FormItem, FormLabel, FormControl, FormMessage } from "@alter-ego/ui/ui/form"
import { Input } from "@alter-ego/ui/ui/input"
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from "@alter-ego/ui/ui/select"
import { Textarea } from "@alter-ego/ui/ui/textarea"
import { zodResolver } from "@hookform/resolvers/zod"
import { Trash2 } from "lucide-react"
import { useTranslations } from "next-intl"
import { useEffect, useMemo, useState } from "react"
import { useForm } from "react-hook-form"
import { type z } from "zod"

import { ConfirmDeleteDialog } from "@/components/confirm-delete-dialog"
import { useAsOpened } from "@/hooks/use-as-opened"
import { useCrmMessages } from "@/lib/crm-messages"
import { say } from "@/lib/translate"
import { deadlineSchemas } from "@/types/schemas"

import type { CompanyDeadline, CompanyDeadlineKind } from "@/types"

type FormValues = z.infer<ReturnType<typeof deadlineSchemas>["create"]>

/** A deadline's stored kind, as the catalog key of its word: the kind itself stays English in the data. */
export const KIND_LABELS: Record<CompanyDeadlineKind, string> = {
  tax: "deadlines.kind.tax",
  contract: "deadlines.kind.contract",
  admin: "deadlines.kind.admin",
  other: "deadlines.kind.other",
}

const KINDS: CompanyDeadlineKind[] = ["tax", "contract", "admin", "other"]

const EMPTY: FormValues = {
  title: "",
  date: new Date(),
  kind: "admin",
  amount: null,
  notes: null,
}

interface Props {
  open: boolean
  onOpenChange: (open: boolean) => void
  deadline?: CompanyDeadline | null
  /** `changed`: what an edit writes, only the fields that differ from those the dialog opened with. */
  onSubmit: (values: FormValues, changed: Partial<FormValues>) => void
  isPending: boolean
  /** Given when editing: the footer offers Delete Deadline, confirmed first. */
  onDelete?: () => void
  isDeleting?: boolean
}

/** New and Edit, with Delete in an edit's footer. Key it by the deadline, so a confirm left open never carries over. */
export function DeadlineFormDialog({ open, onOpenChange, deadline, onSubmit, isPending, onDelete, isDeleting = false }: Props) {
  const t = say(useTranslations())
  const messages = useCrmMessages()
  const schema = useMemo(() => deadlineSchemas(messages).create, [messages])
  const opened = useAsOpened(open, deadline)
  const isEditing = !!opened
  const [confirmDelete, setConfirmDelete] = useState(false)
  const form = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: EMPTY,
  })

  useEffect(() => {
    if (!open) return
    form.reset(
      opened
        ? {
            title: opened.title,
            date: opened.date,
            kind: opened.kind,
            amount: opened.amount,
            notes: opened.notes,
          }
        : { ...EMPTY, date: new Date() },
    )
  }, [open, opened, form])

  const submit = form.handleSubmit((values) => {
    // A stored record the schema refuses is compared as it is: what was corrected must still be written.
    const before = (schema.safeParse(form.formState.defaultValues).data ?? form.formState.defaultValues) as FormValues
    onSubmit(values, onlyChanged(before, values))
  })

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="sm">
        <DialogHeader>
          <DialogTitle>{isEditing ? t("deadlines.form.edit") : t("deadlines.form.new")}</DialogTitle>
        </DialogHeader>
        <Form {...form}>
          <form onSubmit={submit} className="space-y-4">
            <FormField
              control={form.control}
              name="title"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t("deadlines.form.due")}</FormLabel>
                  <FormControl>
                    <Input placeholder={t("deadlines.form.duePlaceholder")} {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <FormField
                control={form.control}
                name="date"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t("deadlines.form.date")}</FormLabel>
                    <FormControl>
                      <Input
                        type="date"
                        value={field.value instanceof Date ? isoDate(field.value) : ""}
                        onChange={(e) =>
                          field.onChange(e.target.value ? new Date(e.target.value + "T00:00:00") : new Date())
                        }
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="kind"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t("deadlines.form.type")}</FormLabel>
                    <Select value={field.value} onValueChange={field.onChange}>
                      <FormControl>
                        <SelectTrigger>
                          <SelectValue />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        {KINDS.map((kind) => (
                          <SelectItem key={kind} value={kind}>
                            {t(KIND_LABELS[kind])}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </div>

            <FormField
              control={form.control}
              name="amount"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t("deadlines.form.amount")}</FormLabel>
                  <FormControl>
                    <Input
                      type="number"
                      min="0"
                      step="0.01"
                      placeholder={t("deadlines.form.amountPlaceholder")}
                      value={field.value ?? ""}
                      onChange={(e) => field.onChange(e.target.valueAsNumber || null)}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            <FormField
              control={form.control}
              name="notes"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t("deadlines.form.notes")}</FormLabel>
                  <FormControl>
                    <Textarea
                      rows={2}
                      value={field.value ?? ""}
                      onChange={(e) => field.onChange(e.target.value || null)}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            <DialogFooter className="justify-between">
              {isEditing && onDelete && (
                <Button
                  type="button"
                  variant="ghost"
                  className="text-destructive hover:text-destructive"
                  onClick={() => setConfirmDelete(true)}
                >
                  <Trash2 className="h-4 w-4 sm:mr-2" />
                  <span className="max-sm:sr-only">{t("deadlines.form.delete")}</span>
                </Button>
              )}
              {/* ml-auto: wrapped onto its own line, the group still ends at the right. */}
              <div className="ml-auto flex flex-wrap justify-end gap-2">
                <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
                  {t("consulting.common.cancel")}
                </Button>
                <Button type="submit" disabled={isPending}>
                  {isPending ? t("consulting.common.saving") : isEditing ? t("consulting.common.save") : t("deadlines.form.add")}
                </Button>
              </div>
            </DialogFooter>
          </form>
        </Form>

        {deadline && onDelete && (
          <ConfirmDeleteDialog
            open={open && confirmDelete}
            onOpenChange={setConfirmDelete}
            title={t("deadlines.form.delete")}
            description={t("deadlines.form.deleteDescription", { title: deadline.title })}
            isPending={isDeleting}
            onConfirm={onDelete}
          />
        )}
      </DialogContent>
    </Dialog>
  )
}
