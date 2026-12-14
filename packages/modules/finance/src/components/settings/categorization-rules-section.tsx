"use client"

import { EmptyPrompt } from "@alter-ego/ui/page/empty-prompt"
import { TagChip } from "@alter-ego/ui/page/status-pill"
import { Button } from "@alter-ego/ui/ui/button"
import { Input } from "@alter-ego/ui/ui/input"
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from "@alter-ego/ui/ui/select"
import { Switch } from "@alter-ego/ui/ui/switch"
import { useToast } from "@alter-ego/ui/use-toast"
import { ArrowRight, Plus, RefreshCw, Trash2 } from "lucide-react"
import { useTranslations } from "next-intl"
import { useState } from "react"

import { useCategories } from "../../hooks/use-categories"
import { useCategoryName } from "../../hooks/use-category-name"
import { ConfirmDeleteDialog } from "../confirm-delete-dialog"
import { SettingsRow } from "./settings-section"
import {
  useCategorizationRules,
  useCreateCategorizationRule,
  useUpdateCategorizationRule,
  useDeleteCategorizationRule,
} from "../../hooks/use-categorization-rules"
import { useMerchantNormalization } from "../../hooks/use-merchant-normalization"
import { CategoryChip } from "../categories/category-chip"



interface CategorizationRulesSectionProps {
  userId: string | undefined
  /** How many transactions Re-normalize would visit, in its sentence. */
  /** Undefined while the count loads. */
  transactionCount?: number
}

export function CategorizationRulesSection({ userId, transactionCount }: CategorizationRulesSectionProps) {
  const t = useTranslations("finance.settings")
  const nameOf = useCategoryName()
  const { data: rules, isLoading: rulesLoading } = useCategorizationRules(userId)
  const { data: categories, isLoading: categoriesLoading } = useCategories(userId)
  const createRule = useCreateCategorizationRule(userId)
  const updateRule = useUpdateCategorizationRule(userId)
  const deleteRule = useDeleteCategorizationRule(userId)
  const { renormalize } = useMerchantNormalization(userId)
  const { toast } = useToast()

  const [pattern, setPattern] = useState("")
  const [categoryId, setCategoryId] = useState("")
  const [displayAs, setDisplayAs] = useState("")
  // One tap on the trash deleted the rule outright; it asks first now.
  const [deleting, setDeleting] = useState<{ id: string; pattern: string } | null>(null)

  async function handleAdd() {
    const trimmedPattern = pattern.trim()
    if (!trimmedPattern || !categoryId) return
    try {
      await createRule.mutateAsync({
        pattern: trimmedPattern,
        categoryId,
        displayAs: displayAs.trim() || undefined,
      })
      setPattern("")
      setCategoryId("")
      setDisplayAs("")
    } catch (err) {
      toast({
        title: t("rules.createFailed"),
        description: err instanceof Error ? err.message : t("common.unknownError"),
        variant: "destructive",
      })
    }
  }

  async function handleToggleActive(ruleId: string, currentValue: boolean) {
    try {
      await updateRule.mutateAsync({ id: ruleId, input: { isActive: !currentValue } })
    } catch (err) {
      toast({
        title: t("rules.updateFailed"),
        description: err instanceof Error ? err.message : t("common.unknownError"),
        variant: "destructive",
      })
    }
  }

  async function handleDelete(ruleId: string) {
    try {
      await deleteRule.mutateAsync(ruleId)
      setDeleting(null)
    } catch (err) {
      toast({
        title: t("rules.deleteFailed"),
        description: err instanceof Error ? err.message : t("common.unknownError"),
        variant: "destructive",
      })
    }
  }

  const categoryOf = (catId: string) => categories?.find((c) => c.id === catId)

  if (categoriesLoading) {
    return <p className="py-4 text-sm text-muted-foreground">{t("common.loading")}</p>
  }

  return (
    <SettingsRow label={t("rules.label")} heading stacked hint={t("rules.hint")}>
      {rulesLoading ? (
        <p className="text-sm text-muted-foreground">{t("common.loading")}</p>
      ) : rules && rules.length > 0 ? (
        <ul className="flex flex-col divide-y divide-hairline rounded-xl border border-hairline">
          {rules.map((rule) => (
            // A phone gives the pattern its own line, then the category and the controls.
            <li key={rule.id} className="flex min-h-[52px] flex-wrap items-center gap-x-3 gap-y-1 py-1 pr-1 pl-3.5 sm:flex-nowrap">
              <TagChip className="min-w-0 max-w-full shrink">
                <span className="truncate">{rule.pattern}</span>
              </TagChip>
              <ArrowRight aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
              <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 text-sm">
                <CategoryChip plain category={categoryOf(rule.categoryId) ?? { name: rule.categoryId, color: "#a3a3a3" }} />
                {rule.displayAs && <span className="text-[13px] text-muted-foreground">{t("rules.shownAs", { name: rule.displayAs })}</span>}
              </span>
              <div className="ml-auto flex shrink-0 items-center gap-1">
                <Switch
                  checked={rule.isActive}
                  onCheckedChange={() => handleToggleActive(rule.id, rule.isActive)}
                  disabled={updateRule.isPending}
                  aria-label={t("rules.toggle", { pattern: rule.pattern })}
                />
                <button
                  type="button"
                  onClick={() => setDeleting(rule)}
                  disabled={deleteRule.isPending}
                  className="inline-flex size-11 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:text-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
                  aria-label={t("rules.delete", { pattern: rule.pattern })}
                >
                  <Trash2 className="size-4" />
                </button>
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <EmptyPrompt variant="inline" title={t("rules.empty")} />
      )}

      {/* The add form: the pattern and the category are siblings. On a phone the pattern gets the
          full width (beside the category and Add it was 56 px), with the category under it. */}
      <div className="flex flex-col gap-2 rounded-xl bg-surface-subtle p-3.5">
        <span className="text-[13px] font-medium text-subtle-foreground">{t("rules.newRule")}</span>
        <div className="flex flex-wrap gap-2">
          <Input
            aria-label={t("rules.pattern")}
            placeholder={t("rules.patternPlaceholder")}
            value={pattern}
            onChange={(e) => setPattern(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") handleAdd()
            }}
            className="min-w-0 flex-[2_1_200px]"
          />
          <Select value={categoryId} onValueChange={setCategoryId}>
            <SelectTrigger aria-label={t("rules.category")} className="min-w-0 flex-[1_1_160px]">
              <SelectValue placeholder={t("rules.categoryPlaceholder")} />
            </SelectTrigger>
            <SelectContent>
              {(categories ?? []).map((cat) => (
                <SelectItem key={cat.id} value={cat.id}>
                  {nameOf(cat)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="flex gap-2">
          <Input
            aria-label={t("rules.displayAs")}
            placeholder={t("rules.displayAsPlaceholder")}
            value={displayAs}
            onChange={(e) => setDisplayAs(e.target.value)}
            className="min-w-0 flex-1"
          />
          <Button type="button" onClick={handleAdd} disabled={!pattern.trim() || !categoryId || createRule.isPending}>
            <Plus />
            {createRule.isPending ? t("rules.adding") : t("rules.add")}
          </Button>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2.5">
        <span className="text-[13px] text-muted-foreground">
          {transactionCount === undefined ? t("rules.applyHintLoading") : t("rules.applyHint", { count: transactionCount })}
        </span>
        <Button
          type="button"
          variant="outline"
          onClick={() => {
            renormalize.mutate(undefined, {
              onSuccess: (count) => {
                toast({
                  title: t("rules.renormalized"),
                  description: t("rules.renormalizedCount", { count }),
                })
              },
              onError: (err) => {
                toast({
                  title: t("rules.renormalizeFailed"),
                  description: err instanceof Error ? err.message : t("common.unknownError"),
                  variant: "destructive",
                })
              },
            })
          }}
          disabled={renormalize.isPending}
        >
          <RefreshCw className={renormalize.isPending ? "animate-spin" : ""} />
          {renormalize.isPending ? t("rules.renormalizing") : t("rules.renormalize")}
        </Button>
      </div>

      <ConfirmDeleteDialog
        open={!!deleting}
        onOpenChange={(open) => !open && setDeleting(null)}
        title={t("rules.deleteTitle")}
        description={t("rules.deleteDescription", { pattern: deleting?.pattern ?? "" })}
        confirmLabel={t("common.delete")}
        pendingLabel={t("common.deleting")}
        cancelLabel={t("common.cancel")}
        onConfirm={() => deleting && handleDelete(deleting.id)}
        isPending={deleteRule.isPending}
      />
    </SettingsRow>
  )
}
