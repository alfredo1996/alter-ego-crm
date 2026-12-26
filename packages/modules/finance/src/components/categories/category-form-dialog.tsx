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
import {
  Form,
  FormField,
  FormItem,
  FormLabel,
  FormControl,
  FormMessage,
} from "@alter-ego/ui/ui/form"
import { Input } from "@alter-ego/ui/ui/input"
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from "@alter-ego/ui/ui/select"
import { useTranslations } from "next-intl"
import { useEffect } from "react"
import { useForm } from "react-hook-form"

import { useFinanceLabels } from "../../hooks/use-finance-labels"
import { useFormResolver } from "../../hooks/use-form-resolver"
import { CATEGORY_GROUPS } from "../../lib/options"
import { createCategorySchema, NAME_MAX, type CategoryFormValues } from "../../schemas"

import type { Category } from "../../types"

const presetColors = [
  "#22c55e", "#3b82f6", "#6366f1", "#d946ef", "#06b6d4",
  "#ec4899", "#8b5cf6", "#f43f5e", "#14b8a6", "#ef4444",
  "#10b981", "#6b7280",
]

interface CategoryFormDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  category?: Category | null
  onSubmit: (values: CategoryFormValues) => void
  isPending: boolean
  /** The names already in use, the edited category's own left out. */
  takenNames?: string[]
}

export function CategoryFormDialog({
  open,
  onOpenChange,
  category,
  onSubmit,
  isPending,
  takenNames = [],
}: CategoryFormDialogProps) {
  const t = useTranslations("finance")
  const labels = useFinanceLabels()
  const isEditing = !!category
  const form = useForm<CategoryFormValues>({
    resolver: useFormResolver(createCategorySchema),
    defaultValues: {
      name: "",
      group: "other",
      icon: "HelpCircle",
      color: "#6b7280",
    },
  })

  useEffect(() => {
    if (open) {
      if (category) {
        form.reset({
          name: category.name,
          group: category.group,
          icon: category.icon,
          color: category.color,
        })
      } else {
        form.reset({
          name: "",
          group: "other",
          icon: "HelpCircle",
          color: "#6b7280",
        })
      }
    }
  }, [open, category, form])

  function submit(values: CategoryFormValues) {
    const name = values.name.trim().toLowerCase()
    // A name left as it was is not a new duplicate: the icon or colour of an old one can still change.
    if (name !== category?.name.trim().toLowerCase() && takenNames.some((taken) => taken.trim().toLowerCase() === name)) {
      form.setError("name", { message: t("categories.form.nameTaken") })
    } else {
      onSubmit(values)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="sm">
        <DialogHeader>
          <DialogTitle>{isEditing ? t("categories.form.editTitle") : t("categories.form.newTitle")}</DialogTitle>
          <DialogDescription>
            {isEditing ? t("categories.form.editDescription") : t("categories.form.newDescription")}
          </DialogDescription>
        </DialogHeader>
        <Form {...form}>
          <form onSubmit={form.handleSubmit(submit)} className="space-y-4">
            <FormField
              control={form.control}
              name="name"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t("categories.form.name")}</FormLabel>
                  <FormControl>
                    <Input placeholder={t("categories.form.namePlaceholder")} maxLength={NAME_MAX} {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="group"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t("categories.form.group")}</FormLabel>
                  <Select onValueChange={field.onChange} value={field.value}>
                    <FormControl>
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      {CATEGORY_GROUPS.map((opt) => (
                        <SelectItem key={opt.value} value={opt.value}>
                          {labels.categoryGroup(opt.value)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="color"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t("categories.form.color")}</FormLabel>
                  <div className="flex items-center gap-2">
                    <div className="flex flex-wrap gap-1.5">
                      {presetColors.map((color) => (
                        <button
                          key={color}
                          type="button"
                          onClick={() => field.onChange(color)}
                          className="h-6 w-6 rounded-full border-2 transition-transform hover:scale-110 pointer-coarse:size-11"
                          style={{
                            backgroundColor: color,
                            borderColor: field.value === color ? "currentColor" : "transparent",
                          }}
                          aria-label={t("categories.form.pickColor", { color })}
                          aria-pressed={field.value === color}
                        />
                      ))}
                    </div>
                    <FormControl>
                      <Input type="color" className="h-9 w-14 shrink-0 cursor-pointer p-1 pointer-coarse:h-11" {...field} />
                    </FormControl>
                  </div>
                  <FormMessage />
                </FormItem>
              )}
            />
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
                {t("common.cancel")}
              </Button>
              <Button type="submit" disabled={isPending}>
                {isPending ? t("common.saving") : isEditing ? t("common.saveChanges") : t("categories.form.create")}
              </Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  )
}
