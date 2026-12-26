"use client"


import { formatDate, getCurrentMonthRange } from "@alter-ego/kernel/dates"
import { FilterBar } from "@alter-ego/ui/page/filter-bar"
import { PageHeader } from "@alter-ego/ui/page/page-header"
import { StatusTabs } from "@alter-ego/ui/page/status-tabs"
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogCancel,
  AlertDialogAction,
} from "@alter-ego/ui/ui/alert-dialog"
import { Button } from "@alter-ego/ui/ui/button"
import { Card, CardContent } from "@alter-ego/ui/ui/card"
import { Skeleton } from "@alter-ego/ui/ui/skeleton"
import { Plus, AlertCircle } from "lucide-react"
import { useTranslations } from "next-intl"
import { useMemo, useState } from "react"

import { CategoryFormDialog } from "./category-form-dialog"
import { CategoryList } from "./category-list"
import {
  useCategories,
  useCreateCategory,
  useUpdateCategory,
  useDeleteCategory,
} from "../../hooks/use-categories"
import { useCategoryName } from "../../hooks/use-category-name"
import { useCurrency } from "../../hooks/use-currency"
import { useDashboard } from "../../hooks/use-dashboard"
import { useAuth } from "../../host"
import { categoryGroups, kindCounts, type CategoryKind } from "../../lib/category-groups"

import type { CategoryFormValues } from "../../schemas"
import type { Category } from "../../types"

export function CategoriesShell() {
  const t = useTranslations("finance")
  const nameOf = useCategoryName()
  const { user } = useAuth()
  const { data: categories, isPending, isError, error, refetch } = useCategories(user?.id)

  // Spend never blocks the list: without it the cards just show no amounts.
  const { data: dashboard } = useDashboard(user?.id)
  const { format } = useCurrency()
  const spend = useMemo(
    () => (dashboard ? new Map(dashboard.categorySpending.map((s) => [s.categoryId, s.amount])) : undefined),
    [dashboard]
  )
  const [query, setQuery] = useState("")
  const [kind, setKind] = useState<CategoryKind>("all")

  const createCategory = useCreateCategory(user?.id)
  const updateCategory = useUpdateCategory(user?.id)
  const deleteCategory = useDeleteCategory(user?.id)

  const [formOpen, setFormOpen] = useState(false)
  const [editingCategory, setEditingCategory] = useState<Category | null>(null)
  const [deletingCategory, setDeletingCategory] = useState<Category | null>(null)

  function handleCreate() {
    setEditingCategory(null)
    setFormOpen(true)
  }

  function handleEdit(category: Category) {
    setEditingCategory(category)
    setFormOpen(true)
  }

  function handleFormSubmit(values: CategoryFormValues) {
    if (editingCategory) {
      updateCategory.mutate(
        { categoryId: editingCategory.id, input: values },
        { onSuccess: () => setFormOpen(false) }
      )
    } else {
      createCategory.mutate(values, {
        onSuccess: () => setFormOpen(false),
      })
    }
  }

  function handleDeleteConfirm() {
    if (!deletingCategory) return
    deleteCategory.mutate(deletingCategory.id, {
      onSuccess: () => setDeletingCategory(null),
    })
  }

  if (isPending) {
    return (
      <div>
        <div className="mb-6 flex items-center justify-between">
          <Skeleton className="h-8 w-36" />
          <Skeleton className="h-11 w-36" />
        </div>
        <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,300px),1fr))] gap-3 sm:gap-5">
          {Array.from({ length: 3 }).map((_, i) => (
            <Skeleton key={i} className="h-64 rounded-xl" />
          ))}
        </div>
      </div>
    )
  }

  if (isError && !categories) {
    return (
      <div>
        <PageHeader className="mb-6" title={t("categories.title")} />
        <Card>
          <CardContent className="flex flex-col items-center gap-4 p-8">
            <AlertCircle className="h-10 w-10 text-destructive" />
            <p className="text-sm text-muted-foreground">
              {error instanceof Error ? error.message : t("categories.loadFailed")}
            </p>
            <Button variant="outline" onClick={() => refetch()}>
              {t("common.tryAgain")}
            </Button>
          </CardContent>
        </Card>
      </div>
    )
  }

  const all = categories ?? []
  const counts = kindCounts(all)
  const groups = categoryGroups(all, { query, kind, spend, nameOf })
  const used = all.filter((c) => spend?.get(c.id)).length
  // Money out is a minus in the text colour, as everywhere (plan §0.5).
  const formatOut = (amount: number) => `−${format(amount)}`

  return (
    <div>
      <PageHeader
        className="mb-6"
        title={t("categories.title")}
        subtitle={all.length > 0 && t("categories.subtitle", { count: all.length, groups: new Set(all.map((c) => c.group)).size })}
        actions={
          <Button size="lg" onClick={handleCreate}>
            <Plus className="h-4 w-4" />
            {t("categories.new")}
          </Button>
        }
      />

      {all.length === 0 ? (
        <div className="py-12 text-center">
          <p className="text-muted-foreground">{t("categories.empty")}</p>
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          <FilterBar
            search={{ value: query, onChange: setQuery, label: t("categories.search"), placeholder: t("categories.searchPlaceholder", { count: all.length }) }}
          />
          <StatusTabs
            items={[
              { value: "all", label: t("categories.tabAll"), count: counts.all },
              { value: "income", label: t("categories.tabIncome"), count: counts.income },
              { value: "expenses", label: t("categories.tabExpenses"), count: counts.expenses },
            ]}
            value={kind}
            onValueChange={(v) => setKind(v as CategoryKind)}
            aria-label={t("categories.kind")}
            toolbar={
              dashboard && (
                <p className="text-[13px] text-muted-foreground">
                  {t.rich("categories.toolbar", {
                    month: formatDate(new Date(), "MMMM"),
                    count: used,
                    amount: formatOut(dashboard.monthlyExpenses),
                    u: (chunks) => <span className="text-foreground">{chunks}</span>,
                    m: (chunks) => <span className="font-medium text-foreground tabular-nums">{chunks}</span>,
                  })}
                </p>
              )
            }
          >
            {groups.length === 0 ? (
              <p className="py-12 text-center text-muted-foreground">{t("categories.noMatch", { query: query.trim() })}</p>
            ) : (
              <CategoryList groups={groups} spend={spend} range={getCurrentMonthRange()} formatOut={formatOut} onEdit={handleEdit} onDelete={setDeletingCategory} onReset={(c) => deleteCategory.mutate(c.id)} />
            )}
          </StatusTabs>
        </div>
      )}

      <CategoryFormDialog
        open={formOpen}
        onOpenChange={setFormOpen}
        category={editingCategory}
        onSubmit={handleFormSubmit}
        isPending={createCategory.isPending || updateCategory.isPending}
        // Both names of a built-in one: as stored and as shown in the app's language.
        takenNames={(categories ?? []).filter((c) => c.id !== editingCategory?.id).flatMap((c) => [c.name, nameOf(c)])}
      />

      <AlertDialog
        open={!!deletingCategory}
        onOpenChange={(open) => !open && setDeletingCategory(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("categories.delete.title")}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("categories.delete.description", { name: deletingCategory?.name ?? "" })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleteCategory.isPending}>{t("common.cancel")}</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDeleteConfirm}
              disabled={deleteCategory.isPending}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {deleteCategory.isPending ? t("common.deleting") : t("common.delete")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
