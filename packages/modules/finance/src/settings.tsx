"use client"

import { SegmentedButtons } from "@alter-ego/ui/page/segmented-buttons"
import { StatusPill } from "@alter-ego/ui/page/status-pill"
import { Button } from "@alter-ego/ui/ui/button"
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from "@alter-ego/ui/ui/select"
import { useToast } from "@alter-ego/ui/use-toast"
import { cn } from "@alter-ego/ui/utils"
import { ArrowRight, Trash2 } from "lucide-react"
import Link from "next/link"
import { useTranslations } from "next-intl"
import { useState } from "react"

import { ConfirmDeleteDialog } from "./components/confirm-delete-dialog"
import { CategorizationRulesSection } from "./components/settings/categorization-rules-section"
import { DataExportSection } from "./components/settings/data-export-section"
import { SettingsRow, SettingsSection } from "./components/settings/settings-section"
import { TagsSection } from "./components/settings/tags-section"
import { useDeleteAllAccountData } from "./hooks/use-accounts"
import { useCategories, useDeleteAllCategories } from "./hooks/use-categories"
import { useTransactions, useDeleteAllTransactions } from "./hooks/use-transactions"
import { useAuth } from "./host"
import { currencyOptionsShort, localeOptions } from "./lib/options"
import { useFinanceSettingsStore } from "./stores/finance-settings-store"
import { useImportStore } from "./stores/import-store"

import type { Currency } from "./types"

const MAIN_CURRENCIES: Currency[] = ["EUR", "USD", "GBP"]
const CURRENCY_SYMBOL: Record<string, string> = { EUR: "€", USD: "$", GBP: "£" }

/** The Preferences rows finance owns: currency and locale. The host puts them in its Preferences section. */
export function FinancePreferenceRows() {
  const t = useTranslations("finance.settings")
  const { defaultCurrency, locale, setDefaultCurrency, setLocale } = useFinanceSettingsStore()

  const isOtherCurrency = !MAIN_CURRENCIES.includes(defaultCurrency)
  const today = new Date()
  const formatHint = t("format.hint", {
    date: today.toLocaleDateString(locale, { day: "numeric", month: "short", year: "numeric" }),
    amount: new Intl.NumberFormat(locale, { style: "currency", currency: defaultCurrency }).format(1488.93),
  })

  return (
    <>
      <SettingsRow label={t("currency.label")} labelId="currency-label" hint={t("currency.hint")}>
        <SegmentedButtons
          aria-labelledby="currency-label"
          value={isOtherCurrency ? "" : defaultCurrency}
          onChange={(value) => setDefaultCurrency(value as Currency)}
          options={MAIN_CURRENCIES.map((c) => ({ value: c as string, label: c, icon: <span aria-hidden>{CURRENCY_SYMBOL[c]}</span> }))}
          trailing={
            <Select value={isOtherCurrency ? defaultCurrency : ""} onValueChange={(value) => setDefaultCurrency(value as Currency)}>
              <SelectTrigger
                aria-label={t("currency.other")}
                className={cn(
                  "h-auto min-h-[38px] w-auto gap-1 rounded-lg border-0 px-3 py-0 text-[13px] shadow-none pointer-coarse:min-h-11",
                  isOtherCurrency ? "bg-background font-medium shadow-xs" : "bg-transparent text-subtle-foreground data-[placeholder]:text-subtle-foreground",
                )}
              >
                <SelectValue placeholder={t("currency.otherPlaceholder")} />
              </SelectTrigger>
              <SelectContent>
                {currencyOptionsShort
                  .filter((o) => !MAIN_CURRENCIES.includes(o.value))
                  .map((o) => (
                    <SelectItem key={o.value} value={o.value}>
                      {o.value}
                    </SelectItem>
                  ))}
              </SelectContent>
            </Select>
          }
        />
      </SettingsRow>
      <SettingsRow label={t("format.label")} htmlFor="locale" hint={formatHint}>
        <Select value={locale} onValueChange={setLocale}>
          <SelectTrigger id="locale" className="w-full sm:w-56">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {localeOptions.map((opt) => (
              <SelectItem key={opt.value} value={opt.value}>
                {opt.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </SettingsRow>
    </>
  )
}

/**
 * Finance's sections of the settings page: Categories & Tags, Data (the export; the host's own rows
 * go in as children, after it) and the Danger Zone. Rendered inside the host's column of sections.
 */
export function FinanceSettings({ children }: { children?: React.ReactNode }) {
  const t = useTranslations("finance.settings")
  const { user } = useAuth()
  const { toast } = useToast()
  // Only the total is shown; one row keeps the read to a count, not the whole ledger.
  const { data: txResult, isLoading: txLoading } = useTransactions(user?.id, { limit: 1 })
  const transactionCount = txResult?.total ?? 0

  const deleteAllTransactions = useDeleteAllTransactions(user?.id)
  const [deleteAllOpen, setDeleteAllOpen] = useState(false)

  const deleteAllAccountData = useDeleteAllAccountData(user?.id)
  const [wipeOpen, setWipeOpen] = useState(false)
  // One background job at a time: a running import or wipe owns the progress indicator.
  const backgroundBusy = useImportStore((s) => s.active !== null)

  const { data: categories, isLoading: categoriesLoading } = useCategories(user?.id)
  const customCategoryCount = categories?.filter((c) => !c.isDefault || c.userId !== null).length ?? 0
  const deleteAllCategories = useDeleteAllCategories(user?.id)
  const [resetCategoriesOpen, setResetCategoriesOpen] = useState(false)

  // The dialog's own defaults are English; its other users move to keys with their pages (#95).
  const dialogLabels = { confirmLabel: t("common.delete"), pendingLabel: t("common.deleting"), cancelLabel: t("common.cancel") }

  return (
    <>
      <SettingsSection id="sorting" title={t("sorting.title")} description={t("sorting.description")}>
        <SettingsRow label={t("sorting.categories")} hint={t("sorting.categoriesHint")}>
          <Button variant="outline" size="lg" asChild>
            <Link href="/categories">
              {t("sorting.openCategories")}
              <ArrowRight />
            </Link>
          </Button>
        </SettingsRow>
        <TagsSection userId={user?.id} />
        <CategorizationRulesSection userId={user?.id} transactionCount={txLoading ? undefined : transactionCount} />
      </SettingsSection>

      <SettingsSection id="data" title={t("data.title")} description={t("data.description")}>
        <DataExportSection />
        {children}
      </SettingsSection>

      <SettingsSection id="danger" title={t("danger.title")} description={t("danger.description")} danger>
        <SettingsRow
          label={t("danger.transactions.label")}
          hint={txLoading ? t("danger.transactions.hintLoading") : t("danger.transactions.hint", { count: transactionCount })}
        >
          {!txLoading && transactionCount === 0 ? (
            <StatusPill>{t("danger.transactions.nothing")}</StatusPill>
          ) : (
            <Button variant="outline-destructive" size="lg" disabled={txLoading} onClick={() => setDeleteAllOpen(true)}>
              <Trash2 />
              {txLoading ? t("danger.transactions.button") : t("danger.transactions.buttonCount", { count: transactionCount })}
            </Button>
          )}
        </SettingsRow>
        <SettingsRow
          label={t("danger.wipe.label")}
          hint={t("danger.wipe.hint")}
        >
          <Button variant="outline-destructive" size="lg" disabled={backgroundBusy} onClick={() => setWipeOpen(true)}>
            <Trash2 />
            {t("danger.wipe.button")}
          </Button>
        </SettingsRow>
        <SettingsRow label={t("danger.categories.label")} hint={t("danger.categories.hint")}>
          {!categoriesLoading && customCategoryCount === 0 ? (
            <StatusPill>{t("danger.categories.nothing")}</StatusPill>
          ) : (
            <Button variant="outline-destructive" size="lg" disabled={categoriesLoading} onClick={() => setResetCategoriesOpen(true)}>
              <Trash2 />
              {categoriesLoading ? t("danger.categories.button") : t("danger.categories.buttonCount", { count: customCategoryCount })}
            </Button>
          )}
        </SettingsRow>
      </SettingsSection>

      <ConfirmDeleteDialog
        open={deleteAllOpen}
        onOpenChange={setDeleteAllOpen}
        title={t("danger.transactions.label")}
        description={t("danger.transactions.description", { count: transactionCount })}
        {...dialogLabels}
        onConfirm={() => {
          deleteAllTransactions.mutate(undefined, {
            onSuccess: () => {
              setDeleteAllOpen(false)
              toast({ title: t("danger.transactions.deleted") })
            },
          })
        }}
        isPending={deleteAllTransactions.isPending}
      />

      <ConfirmDeleteDialog
        open={wipeOpen}
        onOpenChange={setWipeOpen}
        title={t("danger.wipe.title")}
        description={t("danger.wipe.description")}
        {...dialogLabels}
        confirmLabel={t("danger.wipe.confirm")}
        onConfirm={() => {
          setWipeOpen(false)
          deleteAllAccountData.mutate()
        }}
        isPending={false}
      />

      <ConfirmDeleteDialog
        open={resetCategoriesOpen}
        onOpenChange={setResetCategoriesOpen}
        title={t("danger.categories.button")}
        description={t("danger.categories.description", { count: customCategoryCount })}
        {...dialogLabels}
        onConfirm={() => {
          deleteAllCategories.mutate(undefined, {
            onSuccess: () => {
              setResetCategoriesOpen(false)
              toast({ title: t("danger.categories.reset") })
            },
          })
        }}
        isPending={deleteAllCategories.isPending}
      />
    </>
  )
}
