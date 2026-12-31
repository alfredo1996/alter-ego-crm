"use client"


import { onlyChanged } from "@alter-ego/kernel/changes"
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
import { Switch } from "@alter-ego/ui/ui/switch"
import { Textarea } from "@alter-ego/ui/ui/textarea"
import { zodResolver } from "@hookform/resolvers/zod"
import { useTranslations } from "next-intl"
import { useEffect, useMemo } from "react"
import { useForm, type Resolver } from "react-hook-form"
import { type z } from "zod"

import { useAsOpened } from "@/hooks/use-as-opened"
import { useCrmMessages } from "@/lib/crm-messages"
import { clientSchemas, type createClientSchema } from "@/types/schemas"

import type { Client } from "@/types"

type FormValues = z.infer<typeof createClientSchema> & { isActive?: boolean }

const EMPTY: FormValues = {
  name: "",
  vatNumber: null,
  email: null,
  contactName: null,
  contactPhone: null,
  notes: null,
}

interface Props {
  open: boolean
  onOpenChange: (open: boolean) => void
  client?: Client | null
  /** `changed`: what an edit writes, only the fields that differ from those the dialog opened with. */
  onSubmit: (values: FormValues, changed: Partial<FormValues>) => void
  isPending: boolean
  /** Where focus goes on close: a menu item that opened it is gone by then. */
  onCloseAutoFocus?: (event: Event) => void
}

export function ClientFormDialog({ open, onOpenChange, client, onSubmit, isPending, onCloseAutoFocus }: Props) {
  const t = useTranslations("clients.form")
  const tc = useTranslations("consulting.common")
  const messages = useCrmMessages()
  const opened = useAsOpened(open, client)
  const isEditing = !!opened
  // Only the update schema keeps isActive: the create one would strip it.
  const schema = useMemo(() => clientSchemas(messages)[isEditing ? "update" : "create"], [messages, isEditing])
  const form = useForm<FormValues>({
    resolver: zodResolver(schema) as Resolver<FormValues>,
    defaultValues: EMPTY,
  })

  useEffect(() => {
    if (!open) return
    form.reset(
      opened
        ? {
            name: opened.name,
            vatNumber: opened.vatNumber,
            email: opened.email,
            contactName: opened.contactName,
            contactPhone: opened.contactPhone,
            notes: opened.notes,
            isActive: opened.isActive,
          }
        : EMPTY,
    )
  }, [open, opened, form])

  const submit = form.handleSubmit((values) => {
    // A stored record the schema refuses is compared as it is: what was corrected must still be written.
    const before = (schema.safeParse(form.formState.defaultValues).data ?? form.formState.defaultValues) as FormValues
    onSubmit(values, onlyChanged(before, values))
  })

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="sm" onCloseAutoFocus={onCloseAutoFocus}>
        <DialogHeader>
          <DialogTitle>{isEditing ? t("titleEdit") : t("titleNew")}</DialogTitle>
        </DialogHeader>
        <Form {...form}>
          <form onSubmit={submit} className="space-y-4">
            <FormField
              control={form.control}
              name="name"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t("name")}</FormLabel>
                  <FormControl>
                    <Input placeholder={t("namePlaceholder")} {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <FormField
                control={form.control}
                name="vatNumber"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t("vat")}</FormLabel>
                    <FormControl>
                      <Input
                        placeholder="IT01234567890"
                        value={field.value ?? ""}
                        onChange={(e) => field.onChange(e.target.value || null)}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="email"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t("email")}</FormLabel>
                    <FormControl>
                      <Input
                        type="email"
                        placeholder="accounts@…"
                        value={field.value ?? ""}
                        onChange={(e) => field.onChange(e.target.value || null)}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </div>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <FormField
                control={form.control}
                name="contactName"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t("contact")}</FormLabel>
                    <FormControl>
                      <Input
                        placeholder={t("contactPlaceholder")}
                        value={field.value ?? ""}
                        onChange={(e) => field.onChange(e.target.value || null)}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="contactPhone"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t("phone")}</FormLabel>
                    <FormControl>
                      <Input
                        type="tel"
                        placeholder="+39 …"
                        value={field.value ?? ""}
                        onChange={(e) => field.onChange(e.target.value || null)}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </div>
            <FormField
              control={form.control}
              name="notes"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{tc("notes")}</FormLabel>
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
            {isEditing && (
              <FormField
                control={form.control}
                name="isActive"
                render={({ field }) => (
                  <FormItem className="flex items-center justify-between gap-3 space-y-0">
                    <FormLabel>{t("active")}</FormLabel>
                    <FormControl>
                      <Switch checked={field.value ?? true} onCheckedChange={field.onChange} />
                    </FormControl>
                  </FormItem>
                )}
              />
            )}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
                {tc("cancel")}
              </Button>
              <Button type="submit" disabled={isPending}>
                {isPending ? tc("saving") : isEditing ? tc("save") : t("create")}
              </Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  )
}
