"use client"

import { formatDate, isoDate } from "@alter-ego/kernel/dates"
import { DataTableCard } from "@alter-ego/ui/page/data-table-card"
import { EmptyPrompt } from "@alter-ego/ui/page/empty-prompt"
import { PageHeader } from "@alter-ego/ui/page/page-header"
import { SignedAmount } from "@alter-ego/ui/page/signed-amount"
import { StatCard, StatStrip } from "@alter-ego/ui/page/stat-card"
import { StatusTabs } from "@alter-ego/ui/page/status-tabs"
import { Button } from "@alter-ego/ui/ui/button"
import { Card, CardContent } from "@alter-ego/ui/ui/card"
import { Skeleton } from "@alter-ego/ui/ui/skeleton"
import { cn } from "@alter-ego/ui/utils"
import { Plus, AlertCircle } from "lucide-react"
import { useSearchParams } from "next/navigation"
import { useTranslations } from "next-intl"
import { useState, useEffect } from "react"
import { type z } from "zod"

import { ConfirmDeleteDialog } from "../confirm-delete-dialog"
import { RecurringFormDialog } from "./recurring-form-dialog"
import { RULE_GRID, RecurringRow } from "./recurring-row"
import { SuggestedTab } from "./suggested-tab"
import { useAccounts } from "../../hooks/use-accounts"
import { useCategories } from "../../hooks/use-categories"
import { useCurrency } from "../../hooks/use-currency"
import {
  useRecurring,
  useCreateRecurring,
  useUpdateRecurring,
  useDeleteRecurring,
  useGenerateDue,
} from "../../hooks/use-recurring"
import { useSuspectedSubscriptions } from "../../hooks/use-suspected-subscriptions"
import { useAuth } from "../../host"
import { summarizeRecurring } from "../../lib/recurring-summary"
import { type createRecurringTransactionSchema } from "../../schemas"

import type { RecurringTransaction } from "../../types"

type TabId = "active" | "loans" | "paused" | "suggested"
type FormValues = z.infer<typeof createRecurringTransactionSchema>

export function RecurringShell() {
  const t = useTranslations("finance")
  const { user } = useAuth()
  const { format, defaultCurrency } = useCurrency()

  const { data: rules, isPending, isError, refetch } = useRecurring(user?.id)
  const { data: accounts } = useAccounts(user?.id)
  const { data: categories } = useCategories(user?.id)

  const createRule = useCreateRecurring(user?.id)
  const updateRule = useUpdateRecurring(user?.id)
  const deleteRule = useDeleteRecurring(user?.id)
  const generateDue = useGenerateDue(user?.id)

  const [formOpen, setFormOpen] = useState(false)
  const [editingRule, setEditingRule] = useState<RecurringTransaction | null>(null)
  const [deletingRule, setDeletingRule] = useState<RecurringTransaction | null>(null)
  const [historyId, setHistoryId] = useState<string | null>(null)
  // Reports' link opens the page on ?tab=suggested.
  const [tab, setTab] = useState<TabId>(useSearchParams().get("tab") === "suggested" ? "suggested" : "active")
  // The 13-month expense read behind Suggested is the heavy one: it starts when the tab is
  // first opened, and the count shows from then on. Until then the tab has no count.
  const [suggestedOpened, setSuggestedOpened] = useState(tab === "suggested")
  const suggestions = useSuspectedSubscriptions(suggestedOpened)

  // Generate due transactions once per day
  useEffect(() => {
    if (!user?.id) return
    const today = isoDate(new Date())
    const key = `alter-ego-generate-due-${today}`
    if (localStorage.getItem(key)) return
    generateDue.mutate(undefined, {
      onSuccess: () => localStorage.setItem(key, "1"),
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id])

  function handleCreate() {
    setEditingRule(null)
    setFormOpen(true)
  }

  function handleEdit(rule: RecurringTransaction) {
    setEditingRule(rule)
    setFormOpen(true)
  }

  function handleToggle(rule: RecurringTransaction) {
    updateRule.mutate({ id: rule.id, input: { isActive: !rule.isActive } })
  }

  function handleFormSubmit(values: FormValues) {
    if (editingRule) {
      updateRule.mutate(
        { id: editingRule.id, input: values },
        { onSuccess: () => setFormOpen(false) }
      )
    } else {
      createRule.mutate(values, { onSuccess: () => setFormOpen(false) })
    }
  }

  function handleDeleteConfirm() {
    if (!deletingRule) return
    deleteRule.mutate(deletingRule.id, {
      onSuccess: () => setDeletingRule(null),
    })
  }

  if (isPending) {
    return (
      <div>
        <div className="mb-6 flex items-center justify-between">
          <Skeleton className="h-8 w-48" />
          <Skeleton className="h-11 w-40" />
        </div>
        <Skeleton className="mb-6 h-28 w-full rounded-xl" />
        <Skeleton className="h-80 w-full rounded-xl" />
      </div>
    )
  }

  if (isError && !rules) {
    return (
      <div>
        <PageHeader className="mb-6" title={t("recurring.title")} />
        <Card>
          <CardContent className="flex flex-col items-center gap-4 p-8">
            <AlertCircle className="h-10 w-10 text-destructive" />
            <p className="text-sm text-muted-foreground">{t("recurring.loadFailed")}</p>
            <Button variant="outline" onClick={() => refetch()}>
              {t("common.tryAgain")}
            </Button>
          </CardContent>
        </Card>
      </div>
    )
  }

  // Next due first, so the soonest charge heads each tab.
  const all = [...(rules ?? [])].sort((a, b) => a.nextDueDate.getTime() - b.nextDueDate.getTime())
  const byTab: Record<Exclude<TabId, "suggested">, RecurringTransaction[]> = {
    active: all.filter((r) => r.isActive && r.loanMeta === null),
    loans: all.filter((r) => r.isActive && r.loanMeta !== null),
    paused: all.filter((r) => !r.isActive),
  }
  const running = all.filter((r) => r.isActive)
  const soonest = running[0]
  const summary = summarizeRecurring(all)
  const left = summary.monthlyIn.total - summary.monthlyOut.total
  const tabs = [
    { value: "active", label: t("recurring.tabs.active"), count: byTab.active.length },
    // Only when there is a loan: a tab nobody can use is noise.
    ...(byTab.loans.length > 0 ? [{ value: "loans", label: t("recurring.tabs.loans"), count: byTab.loans.length }] : []),
    { value: "paused", label: t("recurring.tabs.paused"), count: byTab.paused.length },
    {
      value: "suggested",
      label: t("recurring.tabs.suggested"),
      count: suggestedOpened && !suggestions.isLoading ? suggestions.data.length : undefined,
    },
  ]
  // The tab that emptied (the last loan deleted) falls back to Active.
  const shown: TabId = tabs.some((x) => x.value === tab) ? tab : "active"
  const visible = shown === "suggested" ? [] : byTab[shown]
  const accountName = (id: string) => accounts?.find((a) => a.id === id)?.name

  return (
    <div className="flex flex-col gap-6 sm:gap-7">
      <PageHeader
        title={t("recurring.title")}
        subtitle={
          soonest
            ? t("recurring.subtitle", { count: running.length, description: soonest.description, date: formatDate(soonest.nextDueDate, "d MMM") })
            : t("recurring.nothing")
        }
        actions={
          <Button size="lg" onClick={handleCreate}>
            <Plus />
            {t("recurring.new")}
          </Button>
        }
      />

      {running.length > 0 && (
        <StatStrip aria-label={t("recurring.strip.label")}>
          <StatCard
            label={t("recurring.strip.in")}
            value={<SignedAmount amount={summary.monthlyIn.total} kind="in" format={format} className="font-semibold" />}
            detail={summary.monthlyIn.names.length > 2 ? t("recurring.strip.rules", { count: summary.monthlyIn.names.length }) : summary.monthlyIn.names.join(", ")}
          />
          <StatCard
            label={t("recurring.strip.out")}
            value={<SignedAmount amount={summary.monthlyOut.total} kind="out" format={format} className="font-semibold" />}
            detail={otherLine(summary, format, t)}
          />
          <StatCard label={t("recurring.strip.left")} value={format(left)} detail={t("recurring.strip.leftDetail")} />
        </StatStrip>
      )}

      <StatusTabs items={tabs} value={shown} onValueChange={(v) => {
          setTab(v as TabId)
          if (v === "suggested") setSuggestedOpened(true)
        }} aria-label={t("recurring.tabs.status")}>
        {shown === "suggested" ? (
          suggestions.isLoading ? (
            <Skeleton className="h-60 w-full rounded-xl" />
          ) : (
            <SuggestedTab data={suggestions.data} transactions={suggestions.transactions} />
          )
        ) : visible.length === 0 ? (
          shown === "active" && all.length === 0 ? (
            <EmptyPrompt
              title={t("recurring.empty.title")}
              description={t("recurring.empty.description")}
              action={
                <Button onClick={handleCreate}>
                  <Plus />
                  {t("recurring.empty.action")}
                </Button>
              }
            />
          ) : (
            <EmptyPrompt title={shown === "active" ? t("recurring.empty.active") : shown === "loans" ? t("recurring.empty.loans") : t("recurring.empty.paused")} />
          )
        ) : (
          <DataTableCard>
            <div aria-hidden className={cn(RULE_GRID, "bg-surface-subtle py-2.5 text-xs font-semibold tracking-[0.08em] text-muted-foreground uppercase max-sm:hidden sm:pl-[22px] sm:pr-[22px]")}>
              <span>{t("recurring.columns.rule")}</span>
              <span>{t("recurring.columns.repeats")}</span>
              <span>{t("recurring.columns.next")}</span>
              <span className="text-right">{t("recurring.columns.amount")}</span>
              <span className="w-[182px]" />
            </div>
            <ul>
              {visible.map((rule) => (
                <RecurringRow
                  key={rule.id}
                  rule={rule}
                  categories={categories ?? []}
                  accountName={accountName(rule.accountId)}
                  format={format}
                  historyOpen={historyId === rule.id}
                  onEdit={handleEdit}
                  onDelete={setDeletingRule}
                  onToggle={handleToggle}
                  onHistory={(r) => setHistoryId(historyId === r.id ? null : r.id)}
                />
              ))}
            </ul>
          </DataTableCard>
        )}
      </StatusTabs>

      <RecurringFormDialog
        open={formOpen}
        onOpenChange={setFormOpen}
        rule={editingRule}
        accounts={accounts ?? []}
        categories={categories ?? []}
        defaultCurrency={defaultCurrency}
        onSubmit={handleFormSubmit}
        isPending={createRule.isPending || updateRule.isPending}
      />

      <ConfirmDeleteDialog
        open={!!deletingRule}
        onOpenChange={(open) => !open && setDeletingRule(null)}
        title={t("recurring.delete.title")}
        description={t("recurring.delete.description", { name: deletingRule?.description ?? "" })}
        onConfirm={handleDeleteConfirm}
        isPending={deleteRule.isPending}
        confirmLabel={t("recurring.delete.confirm")}
      />
    </div>
  )
}

/** "5 rules, plus −€480.00 a year for Car insurance": what the monthly figure leaves out. */
function otherLine(
  s: ReturnType<typeof summarizeRecurring>,
  format: (n: number) => string,
  t: (key: "recurring.strip.rules" | "recurring.strip.yearly" | "recurring.strip.other", values: Record<string, string | number>) => string,
) {
  const rules = t("recurring.strip.rules", { count: s.monthlyOut.count })
  if (!s.other || s.other.out === 0) return rules
  if (s.other.yearlyOnly) return t("recurring.strip.yearly", { rules, amount: format(s.other.out), names: s.other.names.join(", ") })
  return t("recurring.strip.other", { rules, count: s.other.names.length })
}
