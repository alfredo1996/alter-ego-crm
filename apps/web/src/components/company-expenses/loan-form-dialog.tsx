"use client"

import { onlyChanged } from "@alter-ego/kernel/changes"
import { isoDate } from "@alter-ego/kernel/dates"
import { Button } from "@alter-ego/ui/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@alter-ego/ui/ui/dialog"
import { Form, FormControl, FormDescription, FormField, FormItem, FormLabel, FormMessage } from "@alter-ego/ui/ui/form"
import { Input } from "@alter-ego/ui/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@alter-ego/ui/ui/select"
import { Textarea } from "@alter-ego/ui/ui/textarea"
import { toast } from "@alter-ego/ui/use-toast"
import { cn } from "@alter-ego/ui/utils"
import { zodResolver } from "@hookform/resolvers/zod"
import { Trash2 } from "lucide-react"
import { useLocale, useTranslations } from "next-intl"
import { useState } from "react"
import { useForm, useWatch } from "react-hook-form"


import { defaultAccountId, rememberAccount } from "@/components/cash-book/last-account"
import { ConfirmDeleteDialog } from "@/components/confirm-delete-dialog"
import { useCreateCompanyLoan, useDeleteCompanyLoan, useUpdateCompanyLoan } from "@/hooks/use-company-loans"
import { dayLabel, ownerLoanBalance, round2 } from "@/lib/cash-book"
import { defaultLoan, type DefaultLanguage } from "@/lib/default-description"
import { eurCents } from "@/lib/invoices"
import { type Translator } from "@/lib/translate"
import { z } from "@/lib/zod"

import type { CompanyAccount, CompanyExpense, CompanyLoan, CompanyLoanDirection, CreateCompanyLoanInput } from "@/types"

/** A loan written before the cash book, or with no account set up yet. */
const NO_ACCOUNT = "none"

/** The two actions' names (the dialog's direction buttons, and the section's). */
export const loanActionText = (t: Translator, direction: CompanyLoanDirection): string =>
  direction === "to_company" ? t("costs.loan.lend") : t("costs.loan.repay")

type Values = { direction: CompanyLoanDirection; amount: string; date: string; accountId: string; description: string; notes: string }

/**
 * A shareholder loan, dated and through an account: money the owner lends the
 * company, or the company pays back (loans, and costs the owner paid by card).
 * Never a withdrawal: in an SRL money reaches the owner only for a reason.
 */
export function LoanFormDialog({
  userId,
  open,
  onOpenChange,
  onCloseAutoFocus,
  loan,
  direction,
  accounts,
  loans,
  expenses,
}: {
  userId: string | undefined
  open: boolean
  onOpenChange: (open: boolean) => void
  onCloseAutoFocus?: (event: Event) => void
  /** Editing this one; null adds one going `direction`. */
  loan: CompanyLoan | null
  direction: CompanyLoanDirection
  accounts: CompanyAccount[]
  /** Every loan and cost: what the SRL owes the owner besides this one. */
  loans: CompanyLoan[]
  expenses: CompanyExpense[]
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="md" onCloseAutoFocus={onCloseAutoFocus}>
        {open && (
          <LoanForm
            key={loan?.id ?? direction}
            userId={userId}
            loan={loan}
            direction={direction}
            accounts={accounts}
            owedBefore={ownerLoanBalance(loans.filter((l) => l.id !== loan?.id), expenses).total}
            onClose={() => onOpenChange(false)}
          />
        )}
      </DialogContent>
    </Dialog>
  )
}

function LoanForm({
  userId,
  loan: current,
  direction,
  accounts,
  owedBefore,
  onClose,
}: {
  userId: string | undefined
  loan: CompanyLoan | null
  direction: CompanyLoanDirection
  accounts: CompanyAccount[]
  owedBefore: number
  onClose: () => void
}) {
  const t = useTranslations()
  const lang: DefaultLanguage = useLocale() === "it" ? "it" : "en"
  // The loan as the dialog opened on it: what Save compares with, whatever the list reads since.
  const [loan] = useState(current)
  const createLoan = useCreateCompanyLoan(userId)
  const updateLoan = useUpdateCompanyLoan(userId)
  const deleteLoan = useDeleteCompanyLoan(userId)
  const [today] = useState(() => isoDate(new Date()))
  const [confirmDelete, setConfirmDelete] = useState(false)
  // No account to pick: none set up yet, or a loan written before the cash book.
  const allowNone = accounts.length === 0 || (loan !== null && loan.accountId === null)

  const schema = z
    .object({
      direction: z.enum(["to_company", "from_company"]),
      amount: z.string(),
      date: z.string(),
      accountId: z.string(),
      description: z.string().max(300, t("costs.under", { n: 300 })),
      notes: z.string().max(500, t("costs.under", { n: 500 })),
    })
    .superRefine((v, ctx) => {
      const amount = Number(v.amount)
      if (v.amount.trim() === "" || !Number.isFinite(amount) || amount <= 0) {
        ctx.addIssue({ code: "custom", path: ["amount"], message: t("costs.enterAmount") })
      }
      if (!v.date) ctx.addIssue({ code: "custom", path: ["date"], message: t("costs.loan.enterDay") })
      if (!v.accountId) ctx.addIssue({ code: "custom", path: ["accountId"], message: t("costs.loan.pickAccount") })
    })

  const form = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: loan
      ? {
          direction: loan.direction,
          amount: String(loan.amount),
          date: isoDate(loan.date),
          accountId: loan.accountId ?? NO_ACCOUNT,
          description: loan.description,
          notes: loan.notes ?? "",
        }
      : {
          direction,
          amount: "",
          date: today,
          accountId: defaultAccountId(accounts) || (accounts.length === 0 ? NO_ACCOUNT : ""),
          description: "",
          notes: "",
        },
  })
  const values = useWatch({ control: form.control }) as Values
  const repay = values.direction === "from_company"
  const amount = Number(values.amount) || 0
  const after = round2(owedBefore + (repay ? -amount : amount))

  /** What the form, holding these, writes. */
  function inputOf(v: Values): CreateCompanyLoanInput {
    return {
      direction: v.direction,
      amount: round2(Number(v.amount)),
      date: new Date(`${v.date}T00:00:00`),
      accountId: v.accountId === NO_ACCOUNT ? null : v.accountId,
      description: v.description.trim() || defaultLoan(lang, v.direction === "to_company" ? "in" : "out"),
      notes: v.notes.trim() || null,
    }
  }

  const save = form.handleSubmit(async (v) => {
    const input = inputOf(v)
    const changed = loan ? onlyChanged(inputOf(form.formState.defaultValues as Values), input) : null
    if (changed && Object.keys(changed).length === 0) return onClose()
    try {
      if (loan) {
        // Any date edit makes the day a real one.
        const dateEdited = v.date !== isoDate(loan.date)
        await updateLoan.mutateAsync({ id: loan.id, input: { ...changed, ...(dateEdited && { dateEstimated: false }) } })
      } else {
        await createLoan.mutateAsync(input)
      }
    } catch {
      return // The app-wide error toast says why; the form stays to retry.
    }
    if (input.accountId) rememberAccount(input.accountId)
    // An amount this save did not write may no longer be the stored one: it is not said.
    toast({
      title: changed && !("amount" in changed)
        ? t("kit.savedNamed", { name: input.description })
        : t("costs.loan.savedToast", {
            edited: loan ? "yes" : "no",
            kind: input.direction === "to_company" ? "lend" : "repay",
            amount: eurCents(input.amount),
            owed: eurCents(Math.max(0, after)),
          }),
    })
    onClose()
  })

  const pending = createLoan.isPending || updateLoan.isPending
  const accountName = accounts.find((a) => a.id === values.accountId)?.name

  return (
    <>
      <DialogHeader>
        <DialogTitle>{loan ? t("costs.loan.titleEdit") : loanActionText(t, direction)}</DialogTitle>
        <DialogDescription>
          {repay
            ? t("costs.loan.descRepay")
            : t("costs.loan.descLend")}
        </DialogDescription>
      </DialogHeader>
      <Form {...form}>
        <form noValidate className="space-y-4" onSubmit={save}>
          <div role="group" aria-label={t("costs.loan.direction")} className="grid grid-cols-2 gap-1 rounded-md bg-muted p-1">
            {(["to_company", "from_company"] as const).map((d) => (
              <button
                key={d}
                type="button"
                aria-pressed={values.direction === d}
                onClick={() => form.setValue("direction", d)}
                className={cn(
                  "rounded-sm px-3 py-1.5 text-sm font-medium text-muted-foreground transition-colors",
                  values.direction === d && "bg-background text-foreground shadow-sm",
                )}
              >
                {loanActionText(t, d)}
              </button>
            ))}
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <FormField
              control={form.control}
              name="amount"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t("costs.table.amount")}</FormLabel>
                  <FormControl>
                    <Input {...field} autoFocus type="number" min="0" step="0.01" inputMode="decimal" className="text-right tabular-nums" />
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
                  <FormLabel>{t("costs.form.date")}</FormLabel>
                  <FormControl>
                    <Input type="date" {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
          </div>

          <FormField
            control={form.control}
            name="accountId"
            render={({ field }) => (
              <FormItem>
                <FormLabel>{repay ? t("costs.loan.fromAccount") : t("costs.loan.intoAccount")}</FormLabel>
                <Select value={field.value} onValueChange={(v) => v && field.onChange(v)}>
                  <FormControl>
                    <SelectTrigger ref={field.ref}>
                      <SelectValue placeholder={t("costs.loan.pickPlaceholder")} />
                    </SelectTrigger>
                  </FormControl>
                  <SelectContent>
                    {accounts.map((a) => (
                      <SelectItem key={a.id} value={a.id}>
                        {a.name}
                      </SelectItem>
                    ))}
                    {allowNone && <SelectItem value={NO_ACCOUNT}>{t("costs.loan.noAccount")}</SelectItem>}
                  </SelectContent>
                </Select>
                <FormDescription>
                  {field.value === NO_ACCOUNT
                    ? accounts.length === 0
                      ? t("costs.loan.helpNoAccounts")
                      : t("costs.loan.helpNotInBalance")
                    : accountName
                      ? t("costs.loan.helpIn", { account: accountName, has: values.date ? "yes" : "no", day: values.date ? dayLabel(values.date) : "" })
                      : t("costs.loan.helpAccount")}
                </FormDescription>
                <FormMessage />
              </FormItem>
            )}
          />

          <p
            role="status"
            className={cn("rounded-md bg-muted px-3 py-2 text-sm", repay && after < 0 && "bg-info/10 text-info-soft-foreground")}
          >
            {repay && after < 0
              ? t("costs.loan.over", { owed: eurCents(Math.max(0, owedBefore)), over: eurCents(-after) })
              : t("costs.loan.owes", { has: amount > 0 ? "yes" : "no", owed: eurCents(Math.max(0, owedBefore)), after: eurCents(after) })}
          </p>

          <FormField
            control={form.control}
            name="description"
            render={({ field }) => (
              <FormItem>
                <FormLabel>{t("costs.loan.descriptionOptional")}</FormLabel>
                <FormControl>
                  <Input placeholder={defaultLoan(lang, values.direction === "to_company" ? "in" : "out")} {...field} />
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
                <FormLabel>{t("costs.form.notes")}</FormLabel>
                <FormControl>
                  <Textarea rows={2} {...field} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />

          <DialogFooter className="justify-between">
            {loan && (
              <Button type="button" variant="ghost" className="text-destructive hover:text-destructive" onClick={() => setConfirmDelete(true)}>
                <Trash2 className="h-4 w-4 sm:mr-2" />
                <span className="max-sm:sr-only">{t("costs.loan.delete")}</span>
              </Button>
            )}
            <div className="ml-auto flex flex-wrap justify-end gap-2">
              <Button type="button" variant="outline" onClick={onClose}>
                {t("kit.cancel")}
              </Button>
              <Button type="submit" disabled={pending}>
                {pending ? t("kit.saving") : loan ? t("costs.form.submitEdit") : repay ? t("costs.loan.submitRepay") : t("costs.loan.submitLend")}
              </Button>
            </div>
          </DialogFooter>
        </form>
      </Form>
      {loan && (
        <ConfirmDeleteDialog
          open={confirmDelete}
          onOpenChange={setConfirmDelete}
          title={t("costs.loan.deleteTitle")}
          description={t("costs.loan.deleteText", {
            description: loan.description,
            amount: eurCents(loan.amount),
            day: dayLabel(isoDate(loan.date)),
            account: loan.accountId ? "yes" : "no",
          })}
          confirmLabel={t("costs.loan.deleteConfirm")}
          isPending={deleteLoan.isPending}
          onConfirm={() =>
            deleteLoan.mutate(loan.id, {
              onSuccess: () => {
                setConfirmDelete(false)
                onClose()
                toast({ title: t("costs.loan.deleted", { name: loan.description }) })
              },
            })
          }
        />
      )}
    </>
  )
}
