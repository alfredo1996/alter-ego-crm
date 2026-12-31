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
import { useEffect, useId, useMemo, useState } from "react"
import { useForm, useWatch, type Control } from "react-hook-form"


import { defaultAccountId, rememberAccount } from "@/components/cash-book/last-account"
import { ConfirmDeleteDialog } from "@/components/confirm-delete-dialog"
import { MarkPaidForm } from "@/components/crm/invoice-table"
import { MoneyInput } from "@/components/money-input"
import { NO_RENT_LINK, RentLinkFields, type RentLink } from "@/components/rent/rent-link-fields"
import { useCreateCompanyExpense } from "@/hooks/use-company-expenses"
import { useCreateCompanyLoan } from "@/hooks/use-company-loans"
import {
  useCreateCompanyMovement,
  useDeleteCompanyMovement,
  useUpdateCompanyMovement,
} from "@/hooks/use-company-movements"
import {
  COST_CATEGORY_LABELS,
  costCentresOf,
  dayLabel,
  deposits,
  ownerLoanBalance,
  pickEstimate,
  round2,
  supplierDocuments,
} from "@/lib/cash-book"
import { invoiceFit, payHint, recurringMonth, recurringVat } from "@/lib/cash-book-recurring"
import { categoryText, kindText } from "@/lib/cash-words"
import { defaultCost, defaultLoan, defaultMovement, defaultTransfer, type DefaultLanguage } from "@/lib/default-description"
import { eurCents, invoiceClientId, invoiceTotal, openCredits } from "@/lib/invoices"
import { priceIn } from "@/lib/projection"
import { type Translator } from "@/lib/translate"
import { z } from "@/lib/zod"
import { companyExpenseCategorySchema, companyMovementKindSchema } from "@/types/schemas"

import type {
  Client,
  CompanyAccount,
  CompanyExpense,
  CompanyExpenseCategory,
  CompanyLoan,
  CompanyMovement,
  CompanyMovementKind,
  CreateCompanyMovementInput,
  Engagement,
  Invoice,
} from "@/types"

type Direction = "out" | "in" | "transfer"

/**
 * What each type writes, behind one dialog: "invoice" marks an invoice paid,
 * "cost" and "refund" are a cost on its account, "loan" a shareholder loan
 * (in) or its repayment (out). Every other type is a movement.
 */
type TypeValue = CompanyMovementKind | "invoice" | "cost" | "refund" | "loan"

/** What Add Movement opens on, besides a blank form: Pay on Owed & Held, and a bank statement's line in Check Balance. */
export type MovementPreset =
  | {
      direction: "out"
      type: "supplier_payment"
      expenseId: string
      amount: number
      documentRef: string | null
      project: string | null
    }
  | {
      /** Moving out (Rent module): giving a lease's deposit back. */
      direction: "out"
      type: "deposit_held"
      leaseId: string
      amount: number
      date: string
      accountId?: string
      counterparty: string
      project: string | null
    }
  | {
      /** A bank statement's line (Check Balance): the type is left to pick. */
      direction: "in" | "out"
      bankLine: true
      amount: number
      date: string
      description: string
      accountId: string
      /** The record Check Balance proposed this line pays: the form opens on its type and record. Nothing is saved before the owner does. */
      pays?: BankLinePays
    }

/** What a proposed bank line pays, with the reason the band gives. */
export type BankLinePays = { because: string } & (
  | { type: "invoice"; invoiceId: string }
  | { type: "supplier_payment"; expenseId: string }
  | { type: "cost"; estimateId: string }
)

const NONE = "none"

const presetKey = (p: MovementPreset) =>
  "bankLine" in p ? `bank-${p.accountId}-${p.date}-${p.direction}-${p.amount}-${p.description}-${p.pays ? ("invoiceId" in p.pays ? p.pays.invoiceId : "estimateId" in p.pays ? p.pays.estimateId : p.pays.expenseId) : ""}` : `pay-${"expenseId" in p ? p.expenseId : p.leaseId}`

type TypeOption = { value: TypeValue }
// ponytail: rare reversals (VAT refund, income reversed, capital returned) stay off the list until one happens.
const TYPES: Record<"out" | "in", TypeOption[]> = {
  out: [
    { value: "cost" },
    { value: "supplier_payment" },
    { value: "vat" },
    { value: "tax" },
    { value: "compensation" },
    { value: "deposit_held" },
    { value: "deposit_paid" },
    { value: "loan" },
  ],
  in: [
    { value: "invoice" },
    { value: "income" },
    { value: "client_income" },
    { value: "deposit_held" },
    { value: "deposit_paid" },
    { value: "loan" },
    { value: "capital" },
    { value: "refund" },
  ],
}
/** Each type's name (the ones the Cash Book rows use, said in the language) and its help. */
const TYPE_WORDS = {
  "out.cost": { label: "accounting.rowType.cost", help: "cashBook.movement.help.outCost" },
  "out.supplier_payment": { label: "accounting.kind.supplier_payment.out", help: "cashBook.movement.help.outSupplier" },
  "out.vat": { label: "accounting.kind.vat.out", help: "cashBook.movement.help.outVat" },
  "out.tax": { label: "accounting.kind.tax.out", help: "cashBook.movement.help.outTax" },
  "out.compensation": { label: "accounting.kind.compensation.out", help: "cashBook.movement.help.outPay" },
  "out.deposit_held": { label: "accounting.kind.deposit_held.out", help: "cashBook.movement.help.outDepositHeld" },
  "out.deposit_paid": { label: "accounting.kind.deposit_paid.out", help: "cashBook.movement.help.outDepositPaid" },
  "out.loan": { label: "accounting.rowType.loanRepayment", help: "cashBook.movement.help.outLoan" },
  "in.invoice": { label: "accounting.rowType.clientPayment", help: "cashBook.movement.help.inInvoice" },
  "in.income": { label: "accounting.kind.income.in", help: "cashBook.movement.help.inIncome" },
  "in.client_income": { label: "accounting.kind.client_income.in", help: "cashBook.movement.help.inClient" },
  "in.deposit_held": { label: "accounting.kind.deposit_held.in", help: "cashBook.movement.help.inDepositHeld" },
  "in.deposit_paid": { label: "accounting.kind.deposit_paid.in", help: "cashBook.movement.help.inDepositPaid" },
  "in.loan": { label: "accounting.rowType.loan", help: "cashBook.movement.help.inLoan" },
  "in.capital": { label: "accounting.kind.capital.in", help: "cashBook.movement.help.inCapital" },
  "in.refund": { label: "accounting.rowType.refund", help: "cashBook.movement.help.inRefund" },
} as const
const typeWords = (direction: "out" | "in", type: string) => TYPE_WORDS[`${direction}.${type}` as keyof typeof TYPE_WORDS] as (typeof TYPE_WORDS)[keyof typeof TYPE_WORDS] | undefined
const DIRECTIONS = [
  { value: "out", label: "cashBook.movement.out" },
  { value: "in", label: "cashBook.movement.in" },
  { value: "transfer", label: "accounting.kind.transfer.in" },
] as const satisfies { value: Direction; label: string }[]
type Values = {
  direction: Direction
  /** A TypeValue. */
  type: string
  invoiceId: string
  amount: string
  accountId: string
  toAccountId: string
  date: string
  description: string
  counterparty: string
  project: string
  documentRef: string
  notes: string
  /** Cost and Refund. */
  category: CompanyExpenseCategory
  vat: string
  estimateId: string
  /** Supplier Invoice Payment: the supplier invoice, a cost. */
  expenseId: string
}

/** A cost on its account, not a movement. */
const isCost = (d: Direction, t: string) => (d === "out" && t === "cost") || (d === "in" && t === "refund")

/** Who a row's deposit or income belongs to: asked on these only. */
/** Which rent fields a form shows: a payment into an account as Rent & Other Income, an offset as a Cost. */
const rentModeOf = (v: { direction: Direction; type: string }): "payment" | "offset" | "deposit" | null =>
  v.direction === "in" && v.type === "income"
    ? "payment"
    : v.direction === "out" && v.type === "cost"
      ? "offset"
      : v.type === "deposit_held" && (v.direction === "in" || v.direction === "out")
        ? "deposit"
        : null

const hasCounterparty = (d: Direction, t: string) => d !== "transfer" && (t === "deposit_held" || t === "deposit_paid" || t === "income")

const isDeposit = (t: string): t is "deposit_held" | "deposit_paid" => t === "deposit_held" || t === "deposit_paid"

const isKind = (type: string): type is CompanyMovementKind => companyMovementKindSchema.safeParse(type).success

/** What a movement saved with no description is called, in the language in use: the workbook's words under Italiano, the app's English otherwise. */
function typeLabel(lang: DefaultLanguage, direction: Direction, type: string): string {
  if (direction === "transfer") return defaultMovement(lang, "transfer", "out")
  if (type === "loan") return defaultLoan(lang, direction, true)
  return isKind(type) ? defaultMovement(lang, type, direction) : ""
}
/** The same name in the app's language, for the form. */
function typeText(t: Translator, direction: Direction, type: string): string {
  if (direction === "transfer") return t("accounting.kind.transfer.in")
  const words = typeWords(direction, type)
  return (words ? t(words.label) : null) ?? (isKind(type) ? kindText(t, type, direction) : "")
}
/** What a proposal fills in beyond the bank line's own day, account, amount and description. */
function paysValues(pays: BankLinePays | undefined, expenses: CompanyExpense[], day: string): Partial<Values> {
  if (!pays) return {}
  if (pays.type === "invoice") return { invoiceId: pays.invoiceId }
  const record = expenses.find((e) => e.id === (pays.type === "cost" ? pays.estimateId : pays.expenseId))
  if (pays.type === "supplier_payment") {
    return { expenseId: pays.expenseId, project: record?.project ?? "", documentRef: record?.documentRef ?? "" }
  }
  // The VAT of the month it stands for, at that month's price (the matching used the same).
  return { estimateId: pays.estimateId, vat: String(record ? recurringVat(record, recurringMonth(record, day)) : 0), ...(record && { category: record.category }) }
}
function valuesOf(m: CompanyMovement | null, accounts: CompanyAccount[], today: string, preset: MovementPreset | null, expenses: CompanyExpense[]): Values {
  const costFields = { category: "other" as const, vat: "0", estimateId: NONE, expenseId: "" }
  if (!m) {
    return {
      direction: "out", type: "cost", invoiceId: "", amount: "", accountId: defaultAccountId(accounts), toAccountId: "",
      date: today, description: "", counterparty: "", project: "", documentRef: "", notes: "", ...costFields,
      ...(preset && {
        direction: preset.direction,
        type: "bankLine" in preset ? (preset.pays?.type ?? (preset.direction === "in" ? "income" : "cost")) : preset.type,
        amount: String(preset.amount),
        ...("bankLine" in preset
          ? { date: preset.date, description: preset.description, accountId: preset.accountId, ...paysValues(preset.pays, expenses, preset.date) }
          : {
        project: preset.project ?? "",
        ...("expenseId" in preset
          ? { expenseId: preset.expenseId, documentRef: preset.documentRef ?? "" }
          : {
              date: preset.date,
              counterparty: preset.counterparty,
              ...(preset.accountId && accounts.some((a) => a.id === preset.accountId) && { accountId: preset.accountId }),
            }),
        }),
      }),
    }
  }
  return {
    ...costFields,
    expenseId: m.expenseId ?? "",
    direction: m.kind === "transfer" ? "transfer" : m.direction,
    type: m.kind,
    invoiceId: "",
    amount: String(m.amount),
    accountId: m.accountId,
    toAccountId: m.toAccountId ?? "",
    date: isoDate(m.date),
    description: m.description,
    counterparty: m.counterparty ?? "",
    project: m.project ?? "",
    documentRef: m.documentRef ?? "",
    notes: m.notes ?? "",
  }
}

/**
 * Add Movement, and the editor of a movement: Out, In or Transfer, one form.
 * Client Invoice Payment is Mark Paid, inside it. Save & Add Another keeps the
 * day, the account, the type and who paid: one bank transfer split in several rows.
 */
export function MovementDialog({
  userId,
  open,
  onOpenChange,
  onCloseAutoFocus,
  movement,
  preset = null,
  accounts,
  movements,
  expenses,
  loans,
  invoices,
  engagements,
  clients,
}: {
  userId: string | undefined
  open: boolean
  onOpenChange: (open: boolean) => void
  /** No DialogTrigger: the caller says where focus goes back to. */
  onCloseAutoFocus?: (event: Event) => void
  /** Editing this one; null adds. */
  movement: CompanyMovement | null
  /** A new one already filled in. */
  preset?: MovementPreset | null
  accounts: CompanyAccount[]
  /** Every movement: cost centres, deposits held, supplier payments. */
  movements: CompanyMovement[]
  /** Every cost: estimates, supplier invoices, the owner's card. */
  expenses: CompanyExpense[]
  loans: CompanyLoan[]
  invoices: Invoice[]
  engagements: Pick<Engagement, "id" | "clientId">[]
  clients: Pick<Client, "id" | "name">[]
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="md" onCloseAutoFocus={onCloseAutoFocus}>
        {/* Keyed: each opening starts from its movement, or from today. */}
        {open && (
          <MovementForm
            key={movement?.id ?? (preset ? presetKey(preset) : "new")}
            userId={userId}
            movement={movement}
            preset={preset}
            accounts={accounts}
            movements={movements}
            expenses={expenses}
            loans={loans}
            invoices={invoices}
            engagements={engagements}
            clients={clients}
            onClose={() => onOpenChange(false)}
          />
        )}
      </DialogContent>
    </Dialog>
  )
}

function MovementForm({
  userId,
  movement: current,
  preset,
  accounts,
  movements,
  expenses,
  loans,
  invoices,
  engagements,
  clients,
  onClose,
}: {
  userId: string | undefined
  movement: CompanyMovement | null
  preset: MovementPreset | null
  accounts: CompanyAccount[]
  movements: CompanyMovement[]
  expenses: CompanyExpense[]
  loans: CompanyLoan[]
  invoices: Invoice[]
  engagements: Pick<Engagement, "id" | "clientId">[]
  clients: Pick<Client, "id" | "name">[]
  onClose: () => void
}) {
  const t = useTranslations()
  const lang: DefaultLanguage = useLocale() === "it" ? "it" : "en"
  const createMovement = useCreateCompanyMovement(userId)
  const updateMovement = useUpdateCompanyMovement(userId)
  const deleteMovement = useDeleteCompanyMovement(userId)
  const createExpense = useCreateCompanyExpense(userId)
  const createLoan = useCreateCompanyLoan(userId)
  // The movement as the dialog opened on it: what Save compares with, whatever the list reads since.
  const [movement] = useState(current)
  const [today] = useState(() => isoDate(new Date()))
  const [confirmDelete, setConfirmDelete] = useState(false)
  // Rent module: the lease, month and part of a payment (or the lease and month of an offset cost).
  const [rentLink, setRentLink] = useState<RentLink>(
    movement?.leaseId
      ? { leaseId: movement.leaseId, month: movement.rentMonth ?? "", part: movement.rentPart ?? "rent" }
      : preset && "leaseId" in preset
        ? { ...NO_RENT_LINK, leaseId: preset.leaseId }
        : NO_RENT_LINK,
  )
  // Save & Add Another: said here, not in a toast that Esc would close first.
  const [added, setAdded] = useState<{ last: string; count: number; total: number } | null>(null)
  const markPaidTitle = useId()
  const listId = useId()
  const editing = movement !== null

  // Without the row being edited: what is held besides it.
  const held = useMemo(() => deposits(movements.filter((m) => m.id !== movement?.id)), [movements, movement])
  const projects = useMemo(() => costCentresOf(movements, expenses), [movements, expenses])
  // What each supplier invoice is owed besides the payment being edited.
  const bills = useMemo(
    () => supplierDocuments(expenses, movements.filter((m) => m.id !== movement?.id)).docs,
    [expenses, movements, movement],
  )
  const owner = ownerLoanBalance(loans, expenses).total
  const estimates = expenses.filter((e) => e.isRecurring)
  const openInvoices = invoices
    .filter((i) => !i.paidDate && i.amount > 0)
    .sort((a, b) => a.yearMonth.localeCompare(b.yearMonth) || a.number.localeCompare(b.number))
  const customer = (i: Invoice) => clients.find((c) => c.id === invoiceClientId(i, engagements))?.name ?? t("invoices.unknownCustomer")

  const schema = z
    .object({
      direction: z.enum(["out", "in", "transfer"]),
      type: z.string(),
      invoiceId: z.string(),
      amount: z.string(),
      accountId: z.string(),
      toAccountId: z.string(),
      date: z.string(),
      description: z.string().max(300, t("cashBook.movement.errors.max", { max: 300 })),
      counterparty: z.string().max(100, t("cashBook.movement.errors.max", { max: 100 })),
      project: z.string().max(60, t("cashBook.movement.errors.max", { max: 60 })),
      documentRef: z.string().max(100, t("cashBook.movement.errors.max", { max: 100 })),
      notes: z.string().max(1000, t("cashBook.movement.errors.max", { max: 1000 })),
      category: companyExpenseCategorySchema,
      vat: z.string(),
      estimateId: z.string(),
      expenseId: z.string(),
    })
    .superRefine((v, ctx) => {
      const issue = (path: keyof Values, message: string) => ctx.addIssue({ code: "custom", path: [path], message })
      const amount = Number(v.amount)
      if (v.amount.trim() === "" || !Number.isFinite(amount) || amount <= 0) issue("amount", t("cashBook.movement.errors.amount"))
      // A cost or a loan is saved as one, whose notes stop at 500.
      if ((isCost(v.direction, v.type) || (v.direction !== "transfer" && v.type === "loan")) && v.notes.trim().length > 500) {
        issue("notes", t("cashBook.movement.errors.max", { max: 500 }))
      }
      if (isCost(v.direction, v.type)) {
        const vat = Number(v.vat || 0)
        if (!Number.isFinite(vat) || vat < 0) issue("vat", t("cashBook.movement.errors.vat"))
        else if (amount > 0 && vat >= amount) issue("vat", t("cashBook.movement.errors.vatPart"))
      }
      if (v.direction === "out" && v.type === "supplier_payment") {
        const bill = bills.find((b) => b.expense.id === v.expenseId)
        if (!bill) issue("expenseId", t("cashBook.movement.errors.bill"))
        else if (amount > bill.owed) {
          issue("amount", t("cashBook.movement.errors.owed", { amount: eurCents(bill.owed), ref: bill.expense.documentRef ?? "" }))
        }
      }
      if (!v.accountId) issue("accountId", t("cashBook.movement.errors.account"))
      if (v.direction === "transfer") {
        if (!v.toAccountId) issue("toAccountId", t("cashBook.movement.errors.toAccount"))
        else if (v.toAccountId === v.accountId) issue("toAccountId", t("cashBook.movement.errors.otherAccount"))
      }
      if (!v.date) issue("date", t("cashBook.movement.errors.date"))
      else if (v.date > today) issue("date", t("cashBook.movement.errors.future"))
      if (v.direction !== "transfer" && v.type === "deposit_held" && !v.counterparty.trim()) {
        issue("counterparty", t("cashBook.movement.errors.whose"))
      }
    })

  const form = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: valuesOf(movement, accounts, today, preset, expenses),
  })
  const values = useWatch({ control: form.control }) as Values
  const { direction, type } = values
  const transfer = direction === "transfer"
  // An edit stays a movement: a cost, a loan or a payment is edited where it lives.
  const options = transfer ? [] : TYPES[direction].filter((o) => !editing || isKind(o.value))
  const cost = isCost(direction, type)
  const loan = !transfer && type === "loan"
  const supplierPayment = direction === "out" && type === "supplier_payment"
  const openBills = bills.filter((b) => b.owed > 0 || b.expense.id === values.expenseId)
  const bill = supplierPayment ? bills.find((b) => b.expense.id === values.expenseId) : undefined
  const suggestion = pickEstimate({ category: values.category, description: values.description }, estimates)
  const linked = estimates.find((e) => e.id === values.estimateId)
  const vatPart = Number(values.vat) || 0
  const total = Number(values.amount) || 0
  // An imported or chat-written kind not on the list still shows as itself.
  const shownOptions =
    transfer || !isKind(type) || options.some((o) => o.value === type)
      ? options
      : [...options, { value: type as TypeValue }]
  const typeHelp = (() => {
    const words = transfer ? undefined : typeWords(direction, type)
    return words ? t(words.help) : ""
  })()
  const invoice = type === "invoice" && direction === "in" ? openInvoices.find((i) => i.id === values.invoiceId) : undefined
  const who = values.counterparty.trim()
  const heldBy = isDeposit(type) && who ? held.find((d) => d.kind === type && d.counterparty.toLowerCase() === who.toLowerCase()) : undefined
  const accountName = (id: string) => accounts.find((a) => a.id === id)?.name ?? ""
  const accountLabel = (id: string) => accounts.find((a) => a.id === id)?.name ?? t("cashBook.movement.theAccount")
  // Giving back (or getting back) more than the book holds for that name.
  const backing = !transfer && ((type === "deposit_held" && direction === "out") || (type === "deposit_paid" && direction === "in"))
  const overReturn = backing && who !== "" && Number(values.amount) > (heldBy?.amount ?? 0)
  const whoHelp = (): string => {
    if (type === "income") return t("cashBook.movement.who.income")
    if (overReturn) {
      const what = type === "deposit_held" ? kindText(t, "deposit_held", "in") : kindText(t, "deposit_paid", "out")
      return heldBy
        ? t("cashBook.movement.who.less", { name: heldBy.counterparty, amount: eurCents(heldBy.amount) })
        : t("cashBook.movement.who.none", { name: who, what })
    }
    if (heldBy) return t(type === "deposit_held" ? "cashBook.movement.who.held" : "cashBook.movement.who.toGetBack", { name: heldBy.counterparty, amount: eurCents(heldBy.amount) })
    return type === "deposit_held" ? t("cashBook.movement.who.groupGive") : t("cashBook.movement.who.groupGet")
  }
  // A day before the account opened stays out of its balance: said before saving, not discovered after.
  const early = [accounts.find((a) => a.id === values.accountId), transfer ? accounts.find((a) => a.id === values.toAccountId) : undefined].find(
    (a) => a && values.date && values.date < isoDate(a.openingDate),
  )

  const setDirection = (d: Direction) => {
    form.setValue("direction", d)
    const allowed = d === "transfer" ? [] : TYPES[d].filter((o) => !editing || isKind(o.value))
    if (d !== "transfer" && !allowed.some((o) => o.value === form.getValues("type"))) form.setValue("type", allowed[0].value)
    form.clearErrors()
  }

  // A cost takes the one estimate it clearly pays, until a pick is made by hand.
  const picked = suggestion.picked?.id
  // A proposal already names the one it pays.
  const proposed = preset && "bankLine" in preset ? preset.pays : undefined
  useEffect(() => {
    if (form.getFieldState("estimateId").isDirty || proposed?.type === "cost") return
    form.setValue("estimateId", picked ?? NONE)
  }, [picked, form, proposed])

  const bankAmount = (inv: Invoice, amount: number) => {
    const fit = invoiceFit(inv, amount, invoices, engagements)
    return fit ? { defaultReceived: amount, settleCredits: fit.settleCredits } : {}
  }

  const pickBill = (id: string) => {
    const b = bills.find((x) => x.expense.id === id)
    if (!b) return
    if (!form.getValues("amount")) form.setValue("amount", String(b.owed))
    if (!form.getValues("project")) form.setValue("project", b.expense.project ?? "")
    if (!form.getValues("documentRef")) form.setValue("documentRef", b.expense.documentRef ?? "")
  }

  // ponytail: Save & Add Another keeps type and account; a payment, cost or loan has no edit mode here.
  async function write(v: Values): Promise<number> {
    const amount = round2(Number(v.amount))
    const date = new Date(`${v.date}T00:00:00`)
    const label = typeLabel(lang, v.direction, v.type)
    if (isCost(v.direction, v.type)) {
      const sign = v.type === "refund" ? -1 : 1
      const vat = round2(Number(v.vat || 0))
      await createExpense.mutateAsync({
        description: v.description.trim() || defaultCost(lang, v.category, v.type === "refund"),
        category: v.category,
        amount: round2(sign * (amount - vat)),
        vat: round2(sign * vat),
        date,
        isRecurring: false,
        accountId: v.accountId,
        recurringExpenseId: v.type === "cost" && v.estimateId !== NONE ? v.estimateId : null,
        documentRef: v.documentRef.trim() || null,
        project: v.project.trim() || null,
        notes: v.notes.trim() || null,
        ...(rentModeOf(v) === "offset" && rentLink.leaseId && { leaseId: rentLink.leaseId, forMonth: rentLink.month }),
      })
    } else if (v.direction !== "transfer" && v.type === "loan") {
      await createLoan.mutateAsync({
        direction: v.direction === "in" ? "to_company" : "from_company",
        amount,
        date,
        accountId: v.accountId,
        description: v.description.trim() || label,
        notes: v.notes.trim() || null,
      })
    } else if (movement) {
      // Any date edit makes the day a real one.
      const dateEdited = v.date !== isoDate(movement.date)
      await updateMovement.mutateAsync({ id: movement.id, input: { ...changedFrom(v), ...(dateEdited && { dateEstimated: false }) } })
    } else {
      await createMovement.mutateAsync(inputOf(v))
    }
    return amount
  }

  const inputOf = (v: Values, link: RentLink = rentLink): CreateCompanyMovementInput => {
    const label = typeLabel(lang, v.direction, v.type)
    return {
      kind: v.direction === "transfer" ? "transfer" : (v.type as CompanyMovementKind),
      direction: v.direction === "transfer" ? "out" : v.direction,
      amount: round2(Number(v.amount)),
      date: new Date(`${v.date}T00:00:00`),
      accountId: v.accountId,
      toAccountId: v.direction === "transfer" ? v.toAccountId : null,
      description:
        v.description.trim() || (v.direction === "transfer" ? defaultTransfer(lang, accountName(v.accountId), accountName(v.toAccountId)) : label),
      documentRef: v.documentRef.trim() || null,
      project: v.direction === "transfer" ? null : v.project.trim() || null,
      counterparty: hasCounterparty(v.direction, v.type) ? v.counterparty.trim() || null : null,
      notes: v.notes.trim() || null,
      ...(v.direction === "out" && v.type === "supplier_payment" && { expenseId: v.expenseId }),
      ...(rentModeOf(v) === "payment" && link.leaseId
        ? { leaseId: link.leaseId, rentMonth: link.month, rentPart: link.part }
        : rentModeOf(v) === "deposit" && link.leaseId
          ? { leaseId: link.leaseId, rentMonth: null, rentPart: null }
          : movement?.leaseId && { leaseId: null, rentMonth: null, rentPart: null }), // moved off the lease: unlink it
    }
  }

  /** An edit's write: only what differs from what the dialog opened with, fields checked together sent together. */
  function changedFrom(v: Values) {
    const link: RentLink = movement?.leaseId
      ? { leaseId: movement.leaseId, month: movement.rentMonth ?? "", part: movement.rentPart ?? "rent" }
      : NO_RENT_LINK
    // A group only where one field without the other is refused or contradicts itself; the rest travel alone.
    return onlyChanged(inputOf(form.formState.defaultValues as Values, link), inputOf(v), [
      // Refused: a transfer goes out, a supplier payment names its invoice; and a type belongs to its direction.
      ["kind", "direction", "expenseId"],
      // Contradiction: a month or a part of no lease.
      ["leaseId", "rentMonth", "rentPart"],
    ])
  }

  const save = (again: boolean) =>
    form.handleSubmit(async (v) => {
      // Nothing changed on an edit: no write, and no toast that says one happened.
      const changed = movement ? changedFrom(v) : null
      if (changed && Object.keys(changed).length === 0) return onClose()
      let amount: number
      try {
        amount = await write(v)
      } catch {
        // The MutationCache's onError has said why; the form stays to retry.
        return
      }
      const what = `${typeText(t, v.direction, v.type)} ${eurCents(amount)}`
      const where =
        v.direction === "transfer"
          ? t("cashBook.movement.whereTransfer", { from: accountLabel(v.accountId), to: accountLabel(v.toAccountId) })
          : t(v.direction === "in" ? "cashBook.movement.whereIn" : "cashBook.movement.whereOut", { account: accountLabel(v.accountId) })
      rememberAccount(v.accountId)
      if (!again) {
        // An edit states no amount or account: chat may have moved what this save did not write.
        toast({
          title: movement
            ? t("kit.savedNamed", { name: v.description.trim() || movement.description })
            : t("cashBook.movement.added", { what, where }),
        })
        return onClose()
      }
      setAdded((a) => ({ last: `${what} ${where}`, count: (a?.count ?? 0) + 1, total: round2((a?.total ?? 0) + amount) }))
      // Same day, account, type, project and payer: the next part of the same transfer.
      // keepFieldsRef: without it reset drops the fields, and setFocus finds none.
      form.reset(
        { ...v, amount: "", description: "", documentRef: "", notes: "", vat: "0", estimateId: NONE, expenseId: "" },
        { keepFieldsRef: true },
      )
      form.setFocus("amount")
    })

  const remove = () =>
    deleteMovement.mutate(movement!.id, {
      onSuccess: () => {
        setConfirmDelete(false)
        onClose()
        toast({ title: t("cashBook.movement.deleted", { description: movement!.description }) })
      },
    })

  const pending = createMovement.isPending || updateMovement.isPending || createExpense.isPending || createLoan.isPending

  return (
    <>
      <DialogHeader>
        <DialogTitle>{t(editing ? "cashBook.movement.editTitle" : "cashBook.movement.addTitle")}</DialogTitle>
        <DialogDescription>
          {t(editing ? "cashBook.movement.editDescription" : "cashBook.movement.addDescription")}
        </DialogDescription>
      </DialogHeader>
      {proposed && preset && "bankLine" in preset && (
        <div role="status" className="rounded-md border border-info/50 bg-info-soft px-3 py-2 text-sm text-info-soft-foreground">
          <p className="font-semibold">{t("cashBook.movement.fromBankLine", { date: dayLabel(preset.date) })}</p>
          <p>
            {t("cashBook.movement.bankLineBand", {
              description: preset.description,
              amount: eurCents(preset.amount),
              direction: preset.direction,
              account: accountLabel(preset.accountId),
              because: proposed.because,
              action: t(proposed.type === "invoice" ? "invoices.markPaid" : "cashBook.movement.save"),
            })}
          </p>
        </div>
      )}
      <Form {...form}>
        <form noValidate className="space-y-4" onSubmit={save(false)}>
          <div role="group" aria-label={t("cashBook.movement.direction")} className="grid grid-cols-3 gap-1 rounded-md bg-muted p-1">
            {DIRECTIONS.map((d) => (
              <button
                key={d.value}
                type="button"
                aria-pressed={direction === d.value}
                disabled={editing && (d.value === "transfer") !== transfer}
                onClick={() => setDirection(d.value)}
                className={cn(
                  "rounded-sm px-3 py-1.5 text-sm font-medium text-muted-foreground transition-colors disabled:opacity-40 pointer-coarse:min-h-11",
                  direction === d.value && "bg-background text-foreground shadow-sm",
                )}
              >
                {t(d.label)}
              </button>
            ))}
          </div>

          {!transfer && (
            <FormField
              control={form.control}
              name="type"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t("cashBook.movement.type")}</FormLabel>
                  {/* Radix reports "" for a value it has no item for: never a type. */}
                  <Select value={field.value} onValueChange={(v) => v && field.onChange(v)} disabled={editing && field.value === "invoice"}>
                    <FormControl>
                      <SelectTrigger ref={field.ref}>
                        <SelectValue />
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      {shownOptions
                        .filter((o) => !(editing && o.value === "invoice"))
                        .map((o) => (
                          <SelectItem key={o.value} value={o.value}>
                            {typeText(t, direction, o.value)}
                          </SelectItem>
                        ))}
                    </SelectContent>
                  </Select>
                  <FormDescription>{typeHelp}</FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />
          )}

          {type === "invoice" && direction === "in" ? (
            <FormField
              control={form.control}
              name="invoiceId"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t("cashBook.movement.invoice")}</FormLabel>
                  <Select value={field.value} onValueChange={field.onChange}>
                    <FormControl>
                      <SelectTrigger ref={field.ref}>
                        <SelectValue placeholder={t(openInvoices.length ? "cashBook.movement.pickInvoice" : "cashBook.movement.noInvoices")} />
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      {openInvoices.map((i) => (
                        <SelectItem key={i.id} value={i.id}>
                          {i.number} · {customer(i)} · {eurCents(invoiceTotal(i))}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <FormDescription>{t("cashBook.movement.invoiceHint")}</FormDescription>
                </FormItem>
              )}
            />
          ) : (
            <>
              <div className="grid gap-4 sm:grid-cols-2">
                <FormField
                  control={form.control}
                  name="amount"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{t(cost ? (type === "refund" ? "cashBook.movement.amountRefunded" : "cashBook.movement.amountPaid") : "cashBook.movement.amount")}</FormLabel>
                      <div className="relative">
                        <span aria-hidden className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-sm text-muted-foreground">
                          €
                        </span>
                        <FormControl>
                          <Input
                            {...field}
                            // Not on touch: the keyboard opened at once over Type, which comes first.
                            autoFocus={!window.matchMedia("(pointer: coarse)").matches}
                            type="number"
                            min="0"
                            step="0.01"
                            inputMode="decimal"
                            className="pl-7 text-right tabular-nums"
                          />
                        </FormControl>
                      </div>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="date"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{t("cashBook.movement.date")}</FormLabel>
                      <FormControl>
                        <Input type="date" max={today} {...field} />
                      </FormControl>
                      {early && (
                        <FormDescription className="text-info-soft-foreground">
                          {!transfer && isDeposit(type)
                            ? t("cashBook.movement.earlyDeposit", { name: early.name, date: dayLabel(isoDate(early.openingDate)) })
                            : t("cashBook.movement.early", { name: early.name, date: dayLabel(isoDate(early.openingDate)) })}
                        </FormDescription>
                      )}
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>

              {/* Under the amount that takes focus after Save & Add Another: in sight on a phone too. Mounted empty, so the first message is announced. */}
              <p role="status" className={added ? "rounded-md bg-muted px-3 py-2 text-sm" : "sr-only"}>
                {added &&
                  t("cashBook.movement.addedStatus", { last: added.last, n: added.count, total: eurCents(added.total) })}
              </p>

              <div className={cn("grid gap-4", transfer && "sm:grid-cols-2")}>
                <AccountField
                  control={form.control}
                  name="accountId"
                  label={t(!transfer && direction === "in" ? "cashBook.movement.intoAccount" : "cashBook.movement.fromAccount")}
                  accounts={accounts}
                />
                {transfer && <AccountField control={form.control} name="toAccountId" label={t("cashBook.movement.toAccount")} accounts={accounts} />}
              </div>
              {transfer && (
                <p className="text-sm text-muted-foreground">
                  {t("cashBook.movement.transferNote")}
                </p>
              )}

              {supplierPayment && (
                <FormField
                  control={form.control}
                  name="expenseId"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{t("cashBook.movement.supplierInvoice")}</FormLabel>
                      <Select
                        value={field.value}
                        onValueChange={(id) => {
                          if (!id) return
                          field.onChange(id)
                          pickBill(id)
                        }}
                      >
                        <FormControl>
                          <SelectTrigger ref={field.ref}>
                            <SelectValue placeholder={t(openBills.length ? "cashBook.movement.pickBill" : "cashBook.movement.noBill")} />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          {openBills.map((b) => (
                            <SelectItem key={b.expense.id} value={b.expense.id}>
                              {b.expense.documentRef} · {b.expense.description} · {t("cashBook.owed.suppliers.owed", { amount: eurCents(b.owed) })}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <FormDescription>
                        {bill
                          ? t("cashBook.movement.billHint", { total: eurCents(bill.total), paid: eurCents(bill.paid), owed: eurCents(Math.max(0, round2(bill.owed - total))) })
                          : openBills.length
                            ? t("cashBook.movement.billsOpen")
                            : t("cashBook.movement.billsNone")}
                      </FormDescription>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              )}

              {cost && (
                <>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <FormField
                      control={form.control}
                      name="category"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>{t("cashBook.movement.category")}</FormLabel>
                          <Select value={field.value} onValueChange={(c) => c && field.onChange(c)}>
                            <FormControl>
                              <SelectTrigger ref={field.ref}>
                                <SelectValue />
                              </SelectTrigger>
                            </FormControl>
                            <SelectContent>
                              {Object.entries(COST_CATEGORY_LABELS)
                                // A collaborator's invoice is recorded from Costs; one already filed there stays editable.
                                .filter(([value]) => value !== "collaborators" || field.value === "collaborators")
                                .map(([value]) => (
                                  <SelectItem key={value} value={value}>
                                    {categoryText(t, value as CompanyExpenseCategory)}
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
                      name="vat"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>{t("cashBook.movement.vatLabel")}</FormLabel>
                          <FormControl>
                            <MoneyInput {...field} min="0" />
                          </FormControl>
                          <FormDescription>{t("cashBook.movement.vatHint")}</FormDescription>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                  </div>
                  <p className="text-sm text-muted-foreground">
                    {t.rich(type === "refund" ? "cashBook.movement.lowered" : "cashBook.movement.onCosts", {
                      amount: eurCents(Math.max(0, round2(total - vatPart))),
                      vat: vatPart > 0 ? t("cashBook.movement.plusVat", { vat: eurCents(vatPart) }) : "",
                      b: (chunks) => <span className="font-medium text-foreground tabular-nums">{chunks}</span>,
                    })}
                  </p>
                  {type === "cost" && estimates.length > 0 && (
                    <FormField
                      control={form.control}
                      name="estimateId"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>{t("cashBook.movement.paysRecurring")}</FormLabel>
                          <Select value={field.value} onValueChange={(id) => id && field.onChange(id)}>
                            <FormControl>
                              <SelectTrigger ref={field.ref}>
                                <SelectValue />
                              </SelectTrigger>
                            </FormControl>
                            <SelectContent>
                              <SelectItem value={NONE}>{t("cashBook.movement.none")}</SelectItem>
                              {estimates.map((e) => (
                                <SelectItem key={e.id} value={e.id}>
                                  {e.description} · {eurCents(priceIn(e, values.date ? values.date.slice(0, 7) : isoDate(new Date()).slice(0, 7)))}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                          <FormDescription>
                            {linked
                              ? payHint(linked, values.date, t)
                              : suggestion.candidates.length > 0
                                ? t("cashBook.movement.doesItPay", { names: suggestion.candidates.map((e) => `"${e.description}"`).join(t("cashBook.movement.or")) })
                                : t("cashBook.movement.onlyRecurring")}
                          </FormDescription>
                        </FormItem>
                      )}
                    />
                  )}
                </>
              )}

              {loan && (
                <p
                  role="status"
                  className={cn(
                    "rounded-md bg-muted px-3 py-2 text-sm",
                    direction === "out" && total > Math.max(0, owner) && "bg-info/10 text-info-soft-foreground",
                  )}
                >
                  {direction === "out" && total > Math.max(0, owner)
                    ? t("cashBook.movement.loanOver", { owed: eurCents(Math.max(0, owner)) })
                    : t("cashBook.movement.loanOwes", { owed: eurCents(Math.max(0, owner)), after: total > 0 ? t("cashBook.movement.loanAfter", { after: eurCents(round2(owner + (direction === "in" ? total : -total))) }) : "" })}
                </p>
              )}

              {hasCounterparty(direction, type) && (
                <FormField
                  control={form.control}
                  name="counterparty"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>
                        {t(type === "income" ? "cashBook.movement.paidBy" : type === "deposit_held" ? "cashBook.movement.whoseDeposit" : "cashBook.movement.heldBy")}
                      </FormLabel>
                      <FormControl>
                        <Input placeholder={t(type === "deposit_paid" ? "cashBook.movement.landlord" : "cashBook.movement.room")} list={`${listId}-who`} {...field} />
                      </FormControl>
                      <datalist id={`${listId}-who`}>
                        {held.map((d) => (
                          <option key={`${d.kind}${d.counterparty}`} value={d.counterparty} />
                        ))}
                      </datalist>
                      <FormDescription className={cn(overReturn && "text-info-soft-foreground")}>{whoHelp()}</FormDescription>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              )}

              <FormField
                control={form.control}
                name="description"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t("cashBook.movement.description")}</FormLabel>
                    <FormControl>
                      <Input
                        placeholder={
                          transfer && values.accountId && values.toAccountId
                            ? defaultTransfer(lang, accountName(values.accountId), accountName(values.toAccountId))
                            : cost
                              ? defaultCost(lang, values.category, type === "refund")
                              : typeLabel(lang, direction, type)
                        }
                        {...field}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <div className={cn("grid gap-4", !transfer && !loan && "sm:grid-cols-2")}>
                {!transfer && !loan && (
                  <FormField
                    control={form.control}
                    name="project"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>{t("cashBook.movement.centre")}</FormLabel>
                        <FormControl>
                          <Input list={`${listId}-projects`} placeholder={t("cashBook.movement.centrePlaceholder")} {...field} />
                        </FormControl>
                        <datalist id={`${listId}-projects`}>
                          {projects.map((p) => (
                            <option key={p} value={p} />
                          ))}
                        </datalist>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                )}
                {!loan && (
                  <FormField
                    control={form.control}
                    name="documentRef"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>{t("cashBook.movement.document")}</FormLabel>
                        <FormControl>
                          <Input placeholder={t(cost ? "cashBook.movement.documentCost" : "cashBook.movement.documentOther")} {...field} />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                )}
              </div>

              {rentModeOf(values) && (
                <RentLinkFields
                  project={values.project}
                  mode={rentModeOf(values)!}
                  date={values.date}
                  value={rentLink}
                  onChange={setRentLink}
                  deposit={{ movements: movements.filter((m) => m.id !== movement?.id), direction: values.direction === "out" ? "out" : "in", amount: Number(values.amount) || 0 }}
                />
              )}

              <FormField
                control={form.control}
                name="notes"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t("cashBook.movement.notes")}</FormLabel>
                    <FormControl>
                      <Textarea rows={2} {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <DialogFooter className="justify-between">
                {editing && (
                  <Button
                    type="button"
                    variant="ghost"
                    className="text-destructive hover:text-destructive"
                    onClick={() => setConfirmDelete(true)}
                  >
                    <Trash2 className="h-4 w-4 sm:mr-2" />
                    <span className="max-sm:sr-only">{t("cashBook.accounts.delete")}</span>
                  </Button>
                )}
                <div className="ml-auto flex flex-wrap justify-end gap-2">
                  {/* A phone has no room for three buttons in one row: the X closes. */}
                  <Button type="button" variant="outline" className={cn(!editing && "max-sm:hidden")} onClick={onClose}>
                    {t("kit.cancel")}
                  </Button>
                  {/* A proposal is one line paying one record: nothing to add after it. */}
                  {!editing && !proposed && (
                    <Button type="button" variant="outline" disabled={pending} onClick={save(true)}>
                      {t("cashBook.movement.saveAnother")}
                    </Button>
                  )}
                  <Button type="submit" disabled={pending}>
                    {t(pending ? "cashBook.movement.saving" : "cashBook.movement.save")}
                  </Button>
                </div>
              </DialogFooter>
            </>
          )}
        </form>
      </Form>

      {invoice && (
        <div className="rounded-md border p-4">
          {/* Keyed: picking another invoice starts its own payment. */}
          <MarkPaidForm
            key={invoice.id}
            userId={userId}
            invoice={invoice}
            credits={openCredits(invoice, invoices, engagements)}
            accounts={accounts}
            titleId={markPaidTitle}
            // A bank line's own day and account, whichever invoice is picked; its amount only for one it fits.
            {...(preset && "bankLine" in preset ? { defaultPaidDate: preset.date, defaultAccount: preset.accountId, ...bankAmount(invoice, preset.amount) } : {})}
            onDone={onClose}
          />
        </div>
      )}

      {movement && (
        <ConfirmDeleteDialog
          open={confirmDelete}
          onOpenChange={setConfirmDelete}
          title={t("cashBook.movement.deleteTitle")}
          description={t("cashBook.movement.deleteDescription", { description: movement.description, amount: eurCents(movement.amount), date: dayLabel(isoDate(movement.date)) })}
          confirmLabel={t("cashBook.movement.deleteConfirm")}
          isPending={deleteMovement.isPending}
          onConfirm={remove}
        />
      )}
    </>
  )
}

function AccountField({
  control,
  name,
  label,
  accounts,
}: {
  control: Control<Values>
  name: "accountId" | "toAccountId"
  label: string
  accounts: CompanyAccount[]
}) {
  const t = useTranslations()
  return (
    <FormField
      control={control}
      name={name}
      render={({ field }) => (
        <FormItem>
          <FormLabel>{label}</FormLabel>
          <Select value={field.value} onValueChange={field.onChange}>
            <FormControl>
              <SelectTrigger ref={field.ref}>
                <SelectValue placeholder={t("cashBook.movement.pickAccount")} />
              </SelectTrigger>
            </FormControl>
            <SelectContent>
              {accounts.map((a) => (
                <SelectItem key={a.id} value={a.id}>
                  {a.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <FormMessage />
        </FormItem>
      )}
    />
  )
}
