"use client"

import { isoDate } from "@alter-ego/kernel/dates"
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
import { Sparkles, Check, Split, Trash2 } from "lucide-react"
import { useTranslations } from "next-intl"
import { useEffect, useState } from "react"
import { useForm, useWatch } from "react-hook-form"

import { CategoryCombobox } from "./category-combobox"
import { SplitEditor } from "./split-editor"
import { useCategorySuggestion } from "../../hooks/use-category-suggestion"
import { useFormResolver } from "../../hooks/use-form-resolver"
import { useMerchantNormalization } from "../../hooks/use-merchant-normalization"
import { useDescriptionSuggestions } from "../../hooks/use-transactions"
import { useAuth } from "../../host"
import { splitProblem } from "../../lib/splits"
import { DESCRIPTION_MAX, NOTES_MAX, transactionFormSchema, type TransactionFormValues } from "../../schemas"
import { CategoryChip } from "../categories/category-chip"

import type { Transaction, TransactionSplit, Account, Category } from "../../types"


interface TransactionFormDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  transaction?: Transaction | null
  accounts: Account[]
  categories: Category[]
  onSubmit: (values: TransactionFormValues) => void
  isPending: boolean
  /** Edit mode only: a Delete in the footer, handed the transaction being edited. */
  onDelete?: (transaction: Transaction) => void
  /** Adding only: the account the form opens on, when it is one a transaction can go on (an account's own page). */
  defaultAccountId?: string
}

/** The accounts the pickers offer: open ones, plus the archived one a transaction being edited already sits on. */
export function pickableAccounts(accounts: Account[], transaction?: Transaction | null): Account[] {
  return accounts.filter(
    (a) => !a.isArchived || a.id === transaction?.accountId || a.id === transaction?.transferToAccountId,
  )
}

export function TransactionFormDialog({
  open,
  onOpenChange,
  transaction,
  accounts,
  categories,
  onSubmit,
  isPending,
  onDelete,
  defaultAccountId,
}: TransactionFormDialogProps) {
  const t = useTranslations("finance")
  const resolver = useFormResolver(transactionFormSchema)
  const isEditing = !!transaction
  const pickable = pickableAccounts(accounts, transaction)
  const { user } = useAuth()
  const { normalize } = useMerchantNormalization(user?.id)
  const { data: descriptionSuggestions } = useDescriptionSuggestions(user?.id)
  const [splitMode, setSplitMode] = useState(false)
  const [splits, setSplits] = useState<TransactionSplit[]>([])
  const [splitsRefused, setSplitsRefused] = useState(false)

  const form = useForm<TransactionFormValues>({
    resolver,
    defaultValues: {
      type: "expense",
      amount: 0,
      description: "",
      accountId: "",
      date: new Date(),
      notes: "",
      status: "cleared",
    },
  })

  const transactionType = useWatch({ control: form.control, name: "type" })
  const description = useWatch({ control: form.control, name: "description" })
  const amount = useWatch({ control: form.control, name: "amount" })

  const { suggestedCategoryId, clearSuggestion } = useCategorySuggestion(
    description,
    transactionType,
    categories,
    user?.id,
  )

  useEffect(() => {
    if (open) {
      if (transaction) {
        form.reset({
          type: transaction.type,
          amount: transaction.amount,
          description: transaction.description,
          accountId: transaction.accountId,
          categoryId: transaction.categoryId ?? undefined,
          date: transaction.date,
          notes: transaction.notes ?? "",
          status: transaction.status ?? "cleared",
          transferToAccountId: transaction.transferToAccountId ?? undefined,
        })
        if (transaction.splits.length > 0) {
          // The split state is reset with the form each time the dialog opens; the
          // rule reports only this first setState of the effect. Moving the reset
          // into render (the prev-value pattern) is the fix, left for its own change.
          // eslint-disable-next-line react-hooks/set-state-in-effect
          setSplitMode(true)
          setSplits(transaction.splits)
        } else {
          setSplitMode(false)
          setSplits([])
        }
      } else {
        form.reset({
          type: "expense",
          amount: 0,
          description: "",
          accountId: (pickable.find((a) => a.id === defaultAccountId) ?? pickable[0])?.id ?? "",
          date: new Date(),
          notes: "",
          status: "cleared",
        })
        setSplitMode(false)
        setSplits([])
      }
      setSplitsRefused(false)
      clearSuggestion()
    }
  }, [open, transaction, accounts, form]) // eslint-disable-line react-hooks/exhaustive-deps

  // Said after a refused save, and gone as soon as the rows are fixed.
  const problem = splitsRefused && splits.length > 0 ? splitProblem(amount || 0, splits) : null

  const suggestedCategory = suggestedCategoryId
    ? categories.find((c) => c.id === suggestedCategoryId)
    : null

  const currentCategoryId = useWatch({ control: form.control, name: "categoryId" })
  const showSuggestion =
    suggestedCategory !== undefined &&
    suggestedCategory !== null &&
    currentCategoryId !== suggestedCategoryId

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="sm" className="max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{isEditing ? t("transactions.form.editTitle") : t("transactions.form.newTitle")}</DialogTitle>
          <DialogDescription>
            {isEditing ? t("transactions.form.editDescription") : t("transactions.form.newDescription")}
          </DialogDescription>
        </DialogHeader>
        <Form {...form}>
          <form onSubmit={form.handleSubmit((values) => {
              // A transfer has no category, so rows left from before the type changed are not saved.
            if (values.type !== "transfer" && splitMode && splits.length > 0) {
              if (splitProblem(values.amount, splits)) return setSplitsRefused(true)
              onSubmit({ ...values, categoryId: undefined, splits })
            } else {
              onSubmit({ ...values, splits: [] })
            }
          })} className="space-y-4">
            <FormField
              control={form.control}
              name="type"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t("common.type")}</FormLabel>
                  <Select onValueChange={field.onChange} value={field.value}>
                    <FormControl>
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      <SelectItem value="expense">{t("transactions.form.expense")}</SelectItem>
                      <SelectItem value="income">{t("transactions.form.income")}</SelectItem>
                      <SelectItem value="transfer">{t("transactions.form.transfer")}</SelectItem>
                    </SelectContent>
                  </Select>
                  <FormMessage />
                </FormItem>
              )}
            />
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <FormField
                control={form.control}
                name="amount"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t("common.amount")}</FormLabel>
                    <FormControl>
                      <Input
                        type="number"
                        step="0.01"
                        min="0"
                        placeholder={t("common.amountPlaceholder")}
                        {...field}
                        onChange={(e) => field.onChange(e.target.valueAsNumber || 0)}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="date"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t("common.date")}</FormLabel>
                    <FormControl>
                      <Input
                        type="date"
                        value={field.value ? isoDate(new Date(field.value)) : ""}
                        onChange={(e) => field.onChange(new Date(e.target.value + "T00:00:00"))}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </div>
            <FormField
              control={form.control}
              name="description"
              render={({ field }) => {
                const normalized = field.value ? normalize(field.value) : ""
                const willNormalize = field.value && normalized !== field.value
                return (
                  <FormItem>
                    <FormLabel>{t("common.description")}</FormLabel>
                    {/* The Input has to be FormControl's only child: FormControl is a
                        Slot, and a fragment gives it nothing to put the generated id
                        on — which left the visible label tied to no control at all. */}
                    <FormControl>
                      <Input placeholder={t("transactions.form.descriptionPlaceholder")} list="desc-suggestions" maxLength={DESCRIPTION_MAX} {...field} />
                    </FormControl>
                    <datalist id="desc-suggestions">
                      {descriptionSuggestions?.map((d) => (
                        <option key={d} value={d} />
                      ))}
                    </datalist>
                    {willNormalize && (
                      <p className="text-xs text-muted-foreground">
                        {t("transactions.form.willSaveAs")} <span className="font-medium">{normalized}</span>
                      </p>
                    )}
                    {/* What the bank or import said, which the read-only detail dialog used to show. */}
                    {transaction?.rawDescription && transaction.rawDescription !== transaction.description && (
                      <p className="text-xs text-muted-foreground">
                        {t("transactions.form.original")} <span className="font-medium">{transaction.rawDescription}</span>
                      </p>
                    )}
                    <FormMessage />
                  </FormItem>
                )
              }}
            />
            <FormField
              control={form.control}
              name="accountId"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{transactionType === "transfer" ? t("transactions.form.fromAccount") : t("transactions.filters.account")}</FormLabel>
                  <Select onValueChange={field.onChange} value={field.value}>
                    <FormControl>
                      <SelectTrigger>
                        <SelectValue placeholder={t("transactions.form.selectAccount")} />
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      {pickable.map((account) => (
                        <SelectItem key={account.id} value={account.id}>
                          {account.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <FormMessage />
                </FormItem>
              )}
            />
            {transactionType === "transfer" ? (
              <FormField
                control={form.control}
                name="transferToAccountId"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t("transactions.form.toAccount")}</FormLabel>
                    <Select onValueChange={field.onChange} value={field.value ?? ""}>
                      <FormControl>
                        <SelectTrigger>
                          <SelectValue placeholder={t("transactions.form.selectDestination")} />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        {pickable.map((account) => (
                          <SelectItem key={account.id} value={account.id}>
                            {account.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <FormMessage />
                  </FormItem>
                )}
              />
            ) : splitMode ? (
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-medium">{t("transactions.form.categorySplit")}</span>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      setSplitMode(false)
                      setSplits([])
                      setSplitsRefused(false)
                    }}
                  >
                    {t("transactions.form.singleCategory")}
                  </Button>
                </div>
                <SplitEditor
                  splits={splits}
                  totalAmount={amount || 0}
                  onChange={setSplits}
                  error={problem && (problem === "row" ? t("transactions.splitEditor.rowError") : t("transactions.splitEditor.totalError"))}
                  categories={
                    transactionType === "income"
                      ? categories.filter((c) => c.group === "income")
                      : categories.filter((c) => c.group !== "income")
                  }
                />
              </div>
            ) : (
              <FormField
                control={form.control}
                name="categoryId"
                render={({ field }) => {
                  const filteredCats = transactionType === "income"
                    ? categories.filter((c) => c.group === "income")
                    : categories.filter((c) => c.group !== "income")
                  return (
                    <FormItem>
                      <div className="flex items-center justify-between">
                        <FormLabel>{t("common.category")}</FormLabel>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="h-auto px-2 py-0.5 text-xs"
                          onClick={() => setSplitMode(true)}
                        >
                          <Split className="mr-1 h-3 w-3" />
                          {t("transactions.form.split")}
                        </Button>
                      </div>
                      <FormControl>
                        <CategoryCombobox
                          categories={filteredCats}
                          value={field.value}
                          onChange={(id) => field.onChange(id ?? undefined)}
                        />
                      </FormControl>
                      {showSuggestion && (
                        <button
                          type="button"
                          onClick={() => {
                            form.setValue("categoryId", suggestedCategory!.id)
                            clearSuggestion()
                          }}
                          className="flex items-center gap-1.5 rounded-full border border-dashed border-primary/50 bg-primary/5 px-2.5 py-0.5 text-xs text-primary transition-colors hover:bg-primary/10"
                        >
                          <Sparkles className="h-3 w-3" />
                          <span>{t("transactions.form.suggested")}</span>
                          <CategoryChip category={suggestedCategory} plain />
                          <Check className="h-3 w-3" />
                        </button>
                      )}
                      <FormMessage />
                    </FormItem>
                  )
                }}
              />
            )}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <FormField
                control={form.control}
                name="notes"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t("transactions.form.notes")}</FormLabel>
                    <FormControl>
                      <Input placeholder={t("transactions.form.notesPlaceholder")} maxLength={NOTES_MAX} {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="status"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t("transactions.form.status")}</FormLabel>
                    <Select onValueChange={field.onChange} value={field.value ?? "cleared"}>
                      <FormControl>
                        <SelectTrigger>
                          <SelectValue />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        <SelectItem value="pending">{t("transactions.status.pending")}</SelectItem>
                        <SelectItem value="cleared">{t("transactions.status.cleared")}</SelectItem>
                        <SelectItem value="reconciled">{t("transactions.status.reconciled")}</SelectItem>
                      </SelectContent>
                    </Select>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </div>
            <DialogFooter>
              {/* Delete on the left, away from the thumb; Save, the usual action, last. */}
              {transaction && onDelete && (
                <Button type="button" variant="destructive" className="mr-auto max-sm:w-11 max-sm:px-0" onClick={() => onDelete(transaction)}>
                  <Trash2 aria-hidden />
                  {/* An icon on a phone: with the label, Save wrapped onto a second row. */}
                  <span className="max-sm:sr-only">{t("common.delete")}</span>
                </Button>
              )}
              <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
                {t("common.cancel")}
              </Button>
              <Button type="submit" disabled={isPending}>
                {isPending ? t("common.saving") : isEditing ? t("common.saveChanges") : t("transactions.form.add")}
              </Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  )
}
