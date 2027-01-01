"use client"

import { laidOver, onlyChanged } from "@alter-ego/kernel/changes"
import { eur } from "@alter-ego/kernel/currency"
import { formatDate, formatYearMonth, isoDate } from "@alter-ego/kernel/dates"
import { SegmentedButtons } from "@alter-ego/ui/page/segmented-buttons"
import { Button } from "@alter-ego/ui/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@alter-ego/ui/ui/dialog"
import { Form, FormControl, FormDescription, FormField, FormItem, FormLabel, FormMessage } from "@alter-ego/ui/ui/form"
import { Input } from "@alter-ego/ui/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@alter-ego/ui/ui/select"
import { Switch } from "@alter-ego/ui/ui/switch"
import { Textarea } from "@alter-ego/ui/ui/textarea"
import { toast } from "@alter-ego/ui/use-toast"
import { cn } from "@alter-ego/ui/utils"
import { zodResolver } from "@hookform/resolvers/zod"
import { useTranslations } from "next-intl"
import { useEffect, useId, useMemo, useState } from "react"
import { useForm, useWatch } from "react-hook-form"

import { defaultAccountId, rememberAccount } from "@/components/cash-book/last-account"
import { FillBand, FromFileTag, type BandAction } from "@/components/company-files/fill-band"
import { InvoiceFileSlot } from "@/components/company-files/invoice-file-slot"
import { readFill, refusalText } from "@/components/company-files/read-error"
import { uploadErrorText } from "@/components/company-files/upload-error"
import { MoneyInput } from "@/components/money-input"
import { NO_RENT_LINK, RentLinkFields, type RentLink } from "@/components/rent/rent-link-fields"
import { useAssignments } from "@/hooks/use-assignments"
import { useClients } from "@/hooks/use-clients"
import { useCollaborators } from "@/hooks/use-collaborators"
import { useCreateCompanyExpense, useUpdateCompanyExpense } from "@/hooks/use-company-expenses"
import { draftChanges, FileUploadError, handOver, newFill, NO_FILE_CHANGE, useChangeFiles, writeWithInvoiceFiles, type FileDraft, type FileFill } from "@/hooks/use-company-files"
import { useEngagements } from "@/hooks/use-engagements"
import { useMounted } from "@/hooks/use-mounted"
import { useTimecards } from "@/hooks/use-timecards"
import { COST_CATEGORY_LABELS, pickEstimate, round2 } from "@/lib/cash-book"
import { nextPaymentsLine, payHint } from "@/lib/cash-book-recurring"
import { categoryText } from "@/lib/cash-words"
import { collaboratorMonth } from "@/lib/collaborator-invoices"
import { byActiveThenName } from "@/lib/collaborators"
import { engagementLabel } from "@/lib/engagements"
import { costDraft, costRefusal, duplicateCost, fileSide, type CostDraft } from "@/lib/fattura-pa"
import { eurCents } from "@/lib/invoices"
import { priceIn } from "@/lib/projection"
import { type Translator } from "@/lib/translate"
import { z } from "@/lib/zod"
import { companyExpenseCategorySchema } from "@/types/schemas"

import { MAX_CHANGES, PriceChangesField } from "./price-changes-field"

import type { CompanyAccount, CompanyExpense, CompanyExpenseCategory, CompanyMovement, CreateCompanyExpenseInput, FeeChange, UpdateCompanyExpenseInput } from "@/types"

/** Paid From: the owner's own card, or not paid yet (a supplier invoice); else an account id. */
export const OWNER = "owner"
export const UNPAID = "unpaid"
const NONE = "none"

type Values = {
  description: string
  category: CompanyExpenseCategory
  amount: string
  vat: string
  date: string
  paidFrom: string
  refund: boolean
  isRecurring: boolean
  recurrenceMonths: string
  recurringExpenseId: string
  documentRef: string
  project: string
  notes: string
  /** NONE, or a collaborator's id: the invoice is theirs. */
  collaboratorId: string
  /** NONE = a fixed fee, else the contract's id. */
  engagementId: string
  /** "YYYY-MM": the month of work the invoice pays. */
  forMonth: string
  /** Recurring only. "YYYY-MM" the last month the Plan counts it, or "" for no end. */
  endMonth: string
  /** Recurring only: counted whole in the months it is paid, or a share of it every month. */
  timing: Timing
}

type Timing = "paid" | "spread"

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/

/** What a link may fill a new cost with: a collaborator's month of work and what it costs. */
export const costPresetSchema = z.object({
  collaboratorId: z.string().min(1),
  forMonth: z.string().regex(MONTH),
  amount: z.coerce.number().positive(),
})

/**
 * What the dialog opens on: a cost to edit, a new recurring cost, or a payment
 * of an estimate. Month End dates a payment on the month's last day, and links
 * a cost to an estimate by opening it with that estimate picked.
 */
export type CostDialogState =
  /**
   * `fill`: an XML the form opens filled in from (its file joins Invoice Files; nothing is written until
   * Add Cost). `refused`: an XML handed over that this form cannot fill: it opens on why.
   * `onSaved`: what Import Invoices does once a cost is added, given the files it was added with,
   * to take their rows out of the list. It stays with the dialog when the band re-targets or clears.
   */
  | { kind: "new"; fill?: FileFill; refused?: FileFill; onSaved?: (files: File[]) => void; preset?: z.infer<typeof costPresetSchema> }
  | { kind: "recurring" }
  | { kind: "pay"; estimate: CompanyExpense; date?: string }
  | { kind: "edit"; expense: CompanyExpense; estimateId?: string }

/** The line under How the Plan Counts It: which months carry the cost. */
function timingHint(t: Translator, v: Values, amount: number): string {
  const every = Number(v.recurrenceMonths)
  if (v.timing === "spread") {
    return amount ? t("costs.form.spreadAmount", { amount: eurCents(round2(amount / every)) }) : t("costs.form.spreadPlain", { every })
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v.date) || 12 % every !== 0) return t("costs.form.paidMonths")
  const names = Array.from({ length: 12 / every }, (_, i) => new Date(2000, Number(v.date.slice(5, 7)) - 1 + i * every, 1))
    .sort((a, b) => a.getMonth() - b.getMonth())
    .map((m) => formatDate(m, "MMM"))
  const list = names.length === 1 ? names[0] : t("costs.form.listAnd", { head: names.slice(0, -1).join(", "), last: names[names.length - 1] })
  return t("costs.form.paidList", { has: amount ? "yes" : "no", amount: eurCents(amount), list })
}

/** A blank estimate for the preview line to start from: only what the Plan reads is set per keystroke. */
const DRAFT_ESTIMATE: CompanyExpense = {
  id: "draft", userId: "", description: "", category: "other", amount: 0, date: new Date(0), isRecurring: true, recurrenceMonths: 1,
  notes: null, accountId: null, paidByOwner: false, vat: null, documentRef: null, project: null, recurringExpenseId: null,
  dateEstimated: false, importRef: null, collaboratorId: null, engagementId: null, forMonth: null, files: [], createdAt: new Date(0), updatedAt: new Date(0),
}

/** "every month", "every 3 months". */
export const everyLabel = (t: Translator, months: number | null) => t("costs.every", { months: !months || months <= 1 ? 1 : months })

/** What a link's preset says besides the amount. */
const linked = (p?: z.infer<typeof costPresetSchema>) =>
  p && { category: "collaborators" as const, collaboratorId: p.collaboratorId, forMonth: p.forMonth }

function valuesOf(state: CostDialogState, accounts: CompanyAccount[], expenses: CompanyExpense[], today: string, draft: CostDraft | null): Values {
  const blank: Values = {
    description: "", category: "other", amount: "", vat: "0", date: today,
    paidFrom: defaultAccountId(accounts) || (accounts.length === 0 ? UNPAID : ""), refund: false,
    isRecurring: false, recurrenceMonths: "1", recurringExpenseId: NONE, documentRef: "", project: "", notes: "",
    collaboratorId: NONE, engagementId: NONE, forMonth: today.slice(0, 7), endMonth: "", timing: "spread",
  }
  // A supplier invoice read from an XML: not paid from an account, its number in Document, so it shows in You Owe Suppliers.
  if (state.kind === "new" && draft) {
    return { ...blank, description: draft.description, category: draft.category, amount: draft.amount, vat: draft.vat, date: draft.date, paidFrom: UNPAID, documentRef: draft.documentRef, notes: draft.notes, ...linked(state.preset) }
  }
  if (state.kind === "new") return state.preset ? { ...blank, ...linked(state.preset), amount: String(state.preset.amount) } : blank
  // A new estimate counts whole in its payment months; one stored without the field stays spread until the owner picks.
  if (state.kind === "recurring") return { ...blank, isRecurring: true, paidFrom: UNPAID, timing: "paid" }
  if (state.kind === "pay") {
    const e = state.estimate
    return {
      ...blank,
      description: e.description, category: e.category, amount: String(priceIn(e, (state.date ?? today).slice(0, 7))), vat: String(e.vat ?? 0),
      date: state.date ?? today, recurringExpenseId: e.id, project: e.project ?? "",
    }
  }
  const e = state.expense
  return {
    description: e.description,
    category: e.category,
    amount: String(Math.abs(e.amount)),
    // Not stated (written before costs had VAT): left empty, and kept so.
    vat: e.vat === null ? "" : String(Math.abs(e.vat)),
    date: isoDate(e.date),
    paidFrom: e.accountId ?? (e.paidByOwner ? OWNER : UNPAID),
    refund: e.amount < 0,
    isRecurring: e.isRecurring,
    recurrenceMonths: String(e.recurrenceMonths ?? 1),
    // An estimate deleted since: the link names nothing, and goes on save.
    recurringExpenseId:
      state.estimateId ?? (expenses.some((x) => x.id === e.recurringExpenseId && x.isRecurring) ? e.recurringExpenseId! : NONE),
    documentRef: e.documentRef ?? "",
    project: e.project ?? "",
    notes: e.notes ?? "",
    collaboratorId: e.collaboratorId ?? NONE,
    engagementId: e.engagementId ?? NONE,
    forMonth: e.forMonth ?? isoDate(e.date).slice(0, 7),
    endMonth: e.endMonth ?? "",
    timing: e.countedWhenPaid ? "paid" : "spread",
  }
}

/**
 * A company cost, one entry for both the Plan and the Cash Book: paid from a
 * company account (a row in its balance), with the owner's personal card (the
 * SRL owes it to the owner), or not paid yet (a supplier invoice paid later by
 * Supplier Invoice Payments). A recurring cost is an estimate for the Plan; each
 * real payment of it is a cost of its own that stands for it.
 */
export function CompanyExpenseFormDialog({
  userId,
  state,
  onClose,
  onStateChange,
  onImport,
  onOpenCost,
  onCloseAutoFocus,
  accounts,
  expenses,
  movements,
  costCentres,
}: {
  userId: string | undefined
  /** null: closed. */
  state: CostDialogState | null
  onClose: () => void
  /** A file dropped on the band re-targets the dialog on it (and Clear takes it off again). */
  onStateChange?: (state: CostDialogState) => void
  /** Opens Import Invoices, for several files at once. */
  onImport?: () => void
  /** Opens a cost the form says is recorded already. */
  onOpenCost?: (expense: CompanyExpense) => void
  onCloseAutoFocus?: (event: Event) => void
  accounts: CompanyAccount[]
  /** Every cost: the recurring estimates a payment may stand for. */
  expenses: CompanyExpense[]
  /** Every movement: a supplier invoice with payments stays one. */
  movements: CompanyMovement[]
  /** The cost centres in use, offered as you type. */
  costCentres: string[]
}) {
  return (
    <Dialog open={state !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent size="md" onCloseAutoFocus={onCloseAutoFocus}>
        {state && (
          <CostForm
            key={state.kind === "edit" ? state.expense.id : state.kind === "pay" ? `pay-${state.estimate.id}` : state.kind === "new" ? `new-${state.fill?.id ?? 0}-${state.refused?.id ?? 0}` : state.kind}
            userId={userId}
            state={state}
            accounts={accounts}
            expenses={expenses}
            paidInCashBook={state.kind === "edit" && movements.some((m) => m.expenseId === state.expense.id)}
            costCentres={costCentres}
            onClose={onClose}
            onStateChange={onStateChange}
            onImport={onImport}
            onOpenCost={onOpenCost}
          />
        )}
      </DialogContent>
    </Dialog>
  )
}

function CostForm({
  userId,
  state,
  accounts,
  expenses,
  paidInCashBook,
  costCentres,
  onClose,
  onStateChange,
  onImport,
  onOpenCost,
}: {
  userId: string | undefined
  state: CostDialogState
  onStateChange?: (state: CostDialogState) => void
  onImport?: () => void
  onOpenCost?: (expense: CompanyExpense) => void
  accounts: CompanyAccount[]
  expenses: CompanyExpense[]
  /** A supplier invoice Supplier Invoice Payments point at: it stays Not Paid Yet, with its document (BILL_HAS_PAYMENTS). */
  paidInCashBook: boolean
  costCentres: string[]
  onClose: () => void
}) {
  const t = useTranslations()
  const createExpense = useCreateCompanyExpense(userId)
  const updateExpense = useUpdateCompanyExpense(userId)
  const changeFiles = useChangeFiles(userId)
  const mounted = useMounted()
  const { data: collaborators = [] } = useCollaborators(userId)
  const { data: assignments = [] } = useAssignments(userId)
  const { data: engagements = [] } = useEngagements(userId)
  const { data: clients = [], isSuccess: clientsKnown } = useClients(userId)
  const { data: timecards = [] } = useTimecards(userId)
  const [today] = useState(() => isoDate(new Date()))
  const listId = useId()
  // A recurring cost's dated price changes live beside the form: a list with its own Add Change pair.
  const [priceChanges, setPriceChanges] = useState<FeeChange[]>(() => (state.kind === "edit" ? (state.expense.priceChanges ?? []) : []))
  const [changeDraft, setChangeDraft] = useState(false)
  // The invoice file waits here until Save: Cancel uploads nothing.
  const fill = state.kind === "new" ? state.fill : undefined
  const draftOfFile = useMemo(() => (fill ? { ...costDraft(fill.invoice, { expenses, t }), ...(fill.category && { category: fill.category }) } : null), [fill, expenses, t])
  const [fileDraft, setFileDraft] = useState<FileDraft>(() => (fill ? { picked: [fill.file], removed: [] } : NO_FILE_CHANGE))
  // Why the last file filled nothing; a file handed over and refused opens the form on this.
  const [refusal, setRefusal] = useState<{ title: string; text: string; action?: BandAction } | null>(() => {
    const refused = state.kind === "new" ? state.refused : undefined
    const why = refused && costRefusal(refused.invoice)
    return refused && why ? refusalText(t, why, refused.invoice) : null
  })
  const [saving, setSaving] = useState(false)
  const [changeError, setChangeError] = useState<string | undefined>()
  // The cost as the dialog opened on it: what Save compares with, whatever the list reads since.
  const [editing] = useState(() => (state.kind === "edit" ? state.expense : null))
  // Rent module: a cost netted against a lease's rent for a month (an offset).
  const [rentLink, setRentLink] = useState<RentLink>(
    editing?.leaseId ? { leaseId: editing.leaseId, month: editing.forMonth ?? "", part: "rent" } : NO_RENT_LINK,
  )

  // "Not Paid Yet" promises a debt, and only a document makes one (isSupplierDocument). Not asked where nobody
  // chose it: with no company account it is what the form opens on, and a cost already stored that way stays editable.
  const storedUnpaid = editing !== null && !editing.isRecurring && !editing.accountId && !editing.paidByOwner && !editing.documentRef
  const needsDocument = (v: Pick<Values, "isRecurring" | "paidFrom">) =>
    !v.isRecurring && v.paidFrom === UNPAID && accounts.length > 0 && !storedUnpaid

  const schema = z
    .object({
      description: z.string().trim().min(1, t("costs.form.describe")).max(300, t("costs.under", { n: 300 })),
      category: companyExpenseCategorySchema,
      amount: z.string(),
      vat: z.string(),
      date: z.string().min(1, t("costs.form.enterDate")),
      paidFrom: z.string(),
      refund: z.boolean(),
      isRecurring: z.boolean(),
      recurrenceMonths: z.string(),
      recurringExpenseId: z.string(),
      documentRef: z.string().max(100, t("costs.under", { n: 100 })),
      project: z.string().max(60, t("costs.under", { n: 60 })),
      notes: z.string().max(500, t("costs.under", { n: 500 })),
      collaboratorId: z.string(),
      engagementId: z.string(),
      forMonth: z.string(),
      endMonth: z.string(),
      timing: z.enum(["paid", "spread"]),
    })
    .superRefine((v, ctx) => {
      const issue = (path: keyof Values, message: string) => ctx.addIssue({ code: "custom", path: [path], message })
      const amount = Number(v.amount)
      if (v.amount.trim() === "" || !Number.isFinite(amount) || amount <= 0) issue("amount", t("costs.enterAmount"))
      const vat = Number(v.vat)
      if (v.vat.trim() !== "" && (!Number.isFinite(vat) || vat < 0)) issue("vat", t("costs.form.enterVat"))
      if (v.isRecurring) {
        const every = Number(v.recurrenceMonths)
        if (!Number.isInteger(every) || every < 1 || every > 60) issue("recurrenceMonths", t("costs.form.enterMonths"))
        const start = v.date.slice(0, 7)
        if (v.endMonth && !MONTH.test(v.endMonth)) issue("endMonth", t("costs.form.enterEnd"))
        else if (v.endMonth && start && v.endMonth < start) issue("endMonth", t("costs.form.endBeforeStart"))
        else if (priceChanges.some((c) => v.endMonth && c.from > v.endMonth)) issue("endMonth", t("costs.form.changeAfterEnd"))
        if (priceChanges.some((c) => start && c.from <= start)) issue("date", t("costs.form.changeBeforeStart"))
      } else if (!v.paidFrom) {
        issue("paidFrom", t("costs.form.sayPaid"))
      }
      if (!v.isRecurring && v.category === "collaborators" && v.collaboratorId === NONE) {
        issue("collaboratorId", t("costs.form.chooseCollaborator"))
      }
      if (!v.isRecurring && v.collaboratorId !== NONE && !MONTH.test(v.forMonth)) issue("forMonth", t("costs.form.enterForMonth"))
      if (paidInCashBook && !v.documentRef.trim()) issue("documentRef", t("costs.form.keepDocument"))
      else if (needsDocument(v) && !v.documentRef.trim()) issue("documentRef", t("costs.form.needDocument"))
    })

  const form = useForm<Values>({ resolver: zodResolver(schema), defaultValues: valuesOf(state, accounts, expenses, today, draftOfFile) })
  const v = useWatch({ control: form.control }) as Values
  const account = accounts.find((a) => a.id === v.paidFrom)
  const paidFromAccount = !v.isRecurring && account !== undefined
  const refund = paidFromAccount && v.refund
  const estimates = expenses.filter((e) => e.isRecurring && e.id !== editing?.id)
  const suggestion = pickEstimate({ category: v.category, description: v.description }, estimates)
  const linked = estimates.find((e) => e.id === v.recurringExpenseId)
  const amount = Number(v.amount) || 0
  const vat = Number(v.vat) || 0
  // The price each estimate asks in the month this payment is dated in.
  const payMonth = /^\d{4}-\d{2}/.test(v.date) ? v.date.slice(0, 7) : today.slice(0, 7)
  // The estimate as the form stands, for the preview line: the same helpers the Plan counts with.
  const draft: CompanyExpense = {
    ...(editing ?? DRAFT_ESTIMATE),
    isRecurring: true,
    amount,
    recurrenceMonths: Number(v.recurrenceMonths) || 1,
    date: new Date(`${/^\d{4}-\d{2}-\d{2}$/.test(v.date) ? v.date : today}T00:00:00`),
    endMonth: MONTH.test(v.endMonth) ? v.endMonth : null,
    priceChanges,
    countedWhenPaid: v.timing === "paid",
  }
  const preview = v.isRecurring && amount > 0 ? nextPaymentsLine(draft, expenses, today.slice(0, 7), t) : null

  // Collaborator invoices: one-off costs only. Contract lists theirs; For Month follows the Date until set by hand.
  // A stored month other than the date's was set by hand; one that matches it still follows a new date.
  // A month from a link is as good as typed.
  const [monthByHand, setMonthByHand] = useState(
    (state.kind === "new" && !!state.preset) || (editing?.forMonth != null && editing.forMonth !== isoDate(editing.date).slice(0, 7)),
  )
  const asksCollaborator = !v.isRecurring && (collaborators.length > 0 || v.collaboratorId !== NONE || v.category === "collaborators")
  const pickable = collaborators.filter((c) => c.isActive || c.id === v.collaboratorId).sort(byActiveThenName)
  const contractsOf = (collaboratorId: string) =>
    assignments
      .filter((a) => a.collaboratorId === collaboratorId)
      .flatMap((a) => {
        const e = engagements.find((x) => x.id === a.engagementId)
        return e ? [{ id: e.id, name: `${clients.find((c) => c.id === e.clientId)?.name ?? ""} · ${engagementLabel(e)}` }] : []
      })
  const collaborator = collaborators.find((c) => c.id === v.collaboratorId)
  // A linked collaborator takes their only contract, as one picked by hand does, once the assignments are in.
  const preset = state.kind === "new" ? state.preset : undefined
  const theirs = preset ? contractsOf(preset.collaboratorId) : []
  const onlyContract = theirs.length === 1 ? theirs[0].id : undefined
  useEffect(() => {
    if (!onlyContract || form.getValues("collaboratorId") !== preset?.collaboratorId) return
    form.setValue("engagementId", onlyContract)
  }, [onlyContract, preset?.collaboratorId, form])
  useEffect(() => {
    if (!monthByHand && /^\d{4}-\d{2}-\d{2}$/.test(v.date)) form.setValue("forMonth", v.date.slice(0, 7))
  }, [v.date, monthByHand, form])
  const planHint = () => {
    if (!collaborator || !MONTH.test(v.forMonth)) return t("costs.form.forMonthHint")
    const plan = collaboratorMonth(collaborator, { assignments, timecards, expenses: [], yearMonth: v.forMonth }).plan
    return t("costs.form.forMonthPlan", { month: formatYearMonth(v.forMonth, "MMMM"), has: plan > 0 ? "yes" : "no", plan: eur(plan) })
  }

  // A new cost takes the one estimate it clearly pays, until a pick is made by hand.
  const picked = suggestion.picked?.id
  useEffect(() => {
    if (state.kind !== "new" || form.getFieldState("recurringExpenseId").isDirty) return
    form.setValue("recurringExpenseId", picked ?? NONE)
  }, [picked, state.kind, form])

  /** The file chosen or dropped on the band: it fills this form, or says why it cannot. */
  async function fillFrom(file: File) {
    setRefusal(null)
    const read = await readFill(t, file)
    if ("refusal" in read) return setRefusal(read.refusal)
    const next = newFill(file, read.invoice)
    const side = fileSide(read.invoice, clients)
    const why = costRefusal(read.invoice)
    // Several invoices in one file are turned away whichever side it is on; a credit note or an integration document only when received.
    if (why && (why.kind === "several" || side.side === "received")) return setRefusal(refusalText(t, why, read.invoice))
    const onSaved = state.kind === "new" ? state.onSaved : undefined
    if (side.side === "received") return onStateChange?.({ kind: "new", fill: next, onSaved, preset })
    // An invoice the company issued is income: it fills nothing here, and the way to Record Invoice is one click.
    setRefusal({
      title: t("fill.cost.issuedTitle"),
      text: t("fill.cost.issuedText", { name: read.invoice.customer.name }),
      action: { label: t("fill.recordAsInvoice"), href: "/invoices", onClick: () => handOver("invoice", next) },
    })
  }

  const taken = state.kind === "new" && !v.isRecurring ? duplicateCost(expenses, { documentRef: v.documentRef, amount: v.amount }) : undefined
  const inFile = fill?.invoice
  const natura = inFile?.summary.find((s) => s.natura !== "")?.natura
  const country = inFile?.supplier.country ?? ""
  const quoted = inFile !== undefined && (inFile.withholding.length > 0 || inFile.pensionFunds.length > 0 || inFile.stampDuty !== "")
  const supplierName = inFile?.supplier.name.trim().toLowerCase()
  const lastOfSupplier = supplierName === undefined ? undefined : expenses.find((e) => e.description.trim().toLowerCase() === supplierName)
  const fromFile = fill !== undefined && !v.isRecurring
  /** A label with the "From the file" tag beside it when the XML filled the field. */
  const tagged = (label: string, show = fromFile) =>
    show ? (
      <div className="flex flex-wrap items-center gap-2">
        <FormLabel>{label}</FormLabel>
        <FromFileTag />
      </div>
    ) : (
      <FormLabel>{label}</FormLabel>
    )
  /** What the form, holding these, writes. */
  function inputOf(values: Values, rentLink: RentLink, priceChanges: FeeChange[]): CreateCompanyExpenseInput {
    const recurring = values.isRecurring
    const fromAccount = !recurring && accounts.some((a) => a.id === values.paidFrom)
    const sign = fromAccount && values.refund ? -1 : 1
    const linked = !recurring && values.collaboratorId !== NONE
    const offsetting = !recurring && !linked && rentLink.leaseId !== ""
    return {
      description: values.description.trim(),
      category: values.category,
      amount: round2(sign * Number(values.amount)),
      vat: values.vat.trim() === "" ? null : round2(sign * Number(values.vat)),
      date: new Date(`${values.date}T00:00:00`),
      isRecurring: recurring,
      recurrenceMonths: recurring ? Number(values.recurrenceMonths) : null,
      accountId: fromAccount ? values.paidFrom : null,
      paidByOwner: !recurring && values.paidFrom === OWNER,
      // A refund pays no estimate: it lowers the costs.
      recurringExpenseId: !recurring && sign > 0 && values.recurringExpenseId !== NONE ? values.recurringExpenseId : null,
      documentRef: values.documentRef.trim() || null,
      project: values.project.trim() || null,
      notes: values.notes.trim() || null,
      collaboratorId: linked ? values.collaboratorId : null,
      engagementId: linked && values.engagementId !== NONE ? values.engagementId : null,
      forMonth: linked ? values.forMonth : offsetting ? rentLink.month : null,
      ...(offsetting ? { leaseId: rentLink.leaseId } : editing?.leaseId ? { leaseId: null } : {}), // moved off the lease: unlink it
      // Always sent with a recurring cost: an edit that touches none of them writes back what it opened with,
      // so a stored estimate (no field) stays spread until the owner picks the other timing.
      ...(recurring && { endMonth: values.endMonth || null, priceChanges, countedWhenPaid: values.timing === "paid" }),
    }
  }

  /** An edit's write: only what differs from what the dialog opened with, fields checked together sent together. */
  function changedFrom(opened: CompanyExpense, input: CreateCompanyExpenseInput) {
    const before = inputOf(
      form.formState.defaultValues as Values,
      opened.leaseId ? { leaseId: opened.leaseId, month: opened.forMonth ?? "", part: "rent" } : NO_RENT_LINK,
      opened.priceChanges ?? [],
    )
    // Month End opens with its estimate already picked: that is a change. A deleted estimate dropped on opening is
    // not one, since chat may have relinked the cost meanwhile.
    if (state.kind === "edit" && state.estimateId) before.recurringExpenseId = opened.recurringExpenseId
    // A group only where one field without the other is refused or contradicts itself; the rest travel alone.
    // Refused: a recurring estimate with a payment or a link. Only a switch: chat may have just paid a one-off.
    const switched: (keyof CreateCompanyExpenseInput)[][] =
      input.isRecurring === before.isRecurring ? [] : [["isRecurring", "accountId", "paidByOwner", "recurringExpenseId"]]
    return onlyChanged(before, input, [
      ["amount", "vat"], // refused: VAT has the sign of the amount
      ["accountId", "paidByOwner"], // refused: paid from an account or by the owner, not both
      ...switched,
      ["collaboratorId", "engagementId", "forMonth"], // contradiction: a contract or a month of work with no one, or another's
      ["leaseId", "forMonth"], // contradiction: a rent offset with no month
    ])
  }

  /**
   * A recurring cost's price changes are stored whole, and are checked against its start and end: chat
   * may have added one meanwhile, so an edit of any of the three is applied to the cost as stored now.
   */
  function onStored(opened: CompanyExpense, update: UpdateCompanyExpenseInput) {
    const listed = ["priceChanges", "endMonth", "date"].some((key) => key in update)
    // A one-off holds no price changes to lose.
    if (!listed || !opened.isRecurring) return update
    return (stored: CompanyExpense) => {
      if (!mounted.current) return null
      if (!(update.isRecurring ?? stored.isRecurring)) return update
      const prices = update.priceChanges
        ? laidOver(opened.priceChanges ?? [], update.priceChanges, stored.priceChanges ?? [], (c) => c.from).sort((a, b) => a.from.localeCompare(b.from))
        : (stored.priceChanges ?? [])
      const start = isoDate(update.date ?? stored.date).slice(0, 7)
      const end = update.endMonth !== undefined ? update.endMonth : stored.endMonth
      // The form checked its own values: a refusal here comes from what changed meanwhile, which it does not show.
      const refuse = (reason: string) => {
        throw new Error(t("lists.changedRefused", { reason }))
      }
      if (end && end < start) refuse(t("costs.form.endBeforeStart"))
      if (end && prices.some((c) => c.from > end)) refuse(t("costs.form.changeAfterEnd"))
      if (prices.some((c) => c.from <= start)) refuse(t("costs.form.changeBeforeStart"))
      if (prices.length > MAX_CHANGES) refuse(t("costs.changes.atMost", { max: MAX_CHANGES }))
      return update.priceChanges ? { ...update, priceChanges: prices } : update
    }
  }

  const save = form.handleSubmit(async (values) => {
    const recurring = values.isRecurring
    // A change typed into the inline pair and not kept would be lost silently.
    if (recurring && changeDraft) return setChangeError(t("costs.form.saveChangeFirst"))
    const input = inputOf(values, rentLink, priceChanges)
    const changed = editing ? changedFrom(editing, input) : null
    // An estimate is no invoice: it keeps no file, so switching a cost to one removes every file it holds.
    const draft = recurring ? { picked: [], removed: (editing?.files ?? []).map((f) => f.path) } : fileDraft
    if (changed && Object.keys(changed).length === 0 && !draftChanges(draft)) return onClose()
    setSaving(true)
    try {
      await writeWithInvoiceFiles({
        userId: userId ?? "",
        target: "cost",
        rowId: editing?.id,
        changeFiles,
        draft,
        write: async (files) => {
          const withFile = files === undefined ? {} : { files }
          if (editing) {
            // Any date edit makes the day a real one.
            const dateEdited = values.date !== isoDate(editing.date)
            const update = { ...changed, ...withFile, ...(dateEdited && { dateEstimated: false }) }
            if (Object.keys(update).length === 0) return
            // Closed while it read: the files must not change either.
            if (!(await updateExpense.mutateAsync({ id: editing.id, input: onStored(editing, update) }))) throw new Error("closed")
          } else {
            await createExpense.mutateAsync({ ...input, ...withFile })
          }
        },
      })
    } catch (err) {
      // A rejected write has its app-wide error toast; a failed upload is said here. The form stays to retry.
      if (err instanceof FileUploadError) toast({ variant: "destructive", title: t("costs.form.notSaved"), description: uploadErrorText(t, err) })
      return
    } finally {
      setSaving(false)
    }
    if (input.accountId) rememberAccount(input.accountId)
    if (state.kind === "new") state.onSaved?.(fileDraft.picked)
    // An edit states no amount or account: chat may have moved what this save did not write.
    toast({
      title: editing
        ? t("kit.savedNamed", { name: input.description })
        : t("costs.form.savedToast", { description: input.description, outcome: outcome(input) }),
    })
    onClose()
  })

  /** Where the cost went, said once it is saved. */
  function outcome(input: CreateCompanyExpenseInput): string {
    const total = eurCents(Math.abs(input.amount + (input.vat ?? 0)))
    if (input.isRecurring) return t("costs.form.outcomeRecurring", { amount: eurCents(input.amount), every: everyLabel(t, input.recurrenceMonths ?? 1) })
    if (input.accountId) {
      return t("costs.form.outcomeAccount", { total, refund: input.amount < 0 ? "yes" : "no", account: accounts.find((a) => a.id === input.accountId)?.name ?? "" })
    }
    if (input.paidByOwner) return t("costs.form.outcomeCard", { total })
    return input.documentRef ? t("costs.form.outcomeSupplier", { total }) : t("costs.form.outcomePlan", { total })
  }

  const title = {
    new: t("costs.form.titleNew"),
    recurring: t("costs.form.titleRecurring"),
    pay: t("costs.recordPayment"),
    edit: editing?.isRecurring ? t("costs.form.titleEditRecurring") : t("costs.form.titleEdit"),
  }[state.kind]
  const submit = {
    new: t("costs.form.submitNew"),
    recurring: t("costs.form.submitRecurring"),
    pay: t("costs.recordPayment"),
    edit: t("costs.form.submitEdit"),
  }[state.kind]
  const pending = createExpense.isPending || updateExpense.isPending || saving

  const band =
    state.kind === "new" && !v.isRecurring ? (
      <FillBand
        noun="cost"
        disabled={pending || !clientsKnown}
        onFile={(file) => void fillFrom(file)}
        onClear={() => onStateChange?.({ kind: "new", onSaved: state.kind === "new" ? state.onSaved : undefined, preset })}
        onImport={onImport}
        refusal={refusal ?? undefined}
        filled={fill ? { name: fill.file.name, text: t("fill.cost.filled") } : undefined}
      />
    ) : null

  const paidFromHelp = () => {
    if (paidInCashBook) return t("costs.form.helpPaidInBook")
    if (account) return t("costs.form.helpAccount", { refund: refund ? "yes" : "no", account: account.name })
    if (v.paidFrom === OWNER) return t("costs.form.helpCard")
    if (v.paidFrom === UNPAID) return v.documentRef.trim() ? t("costs.form.helpUnpaidDoc") : t("costs.form.helpUnpaid")
    return accounts.length === 0 ? t("costs.form.helpNoAccounts") : t("costs.form.helpWhichAccount")
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>{title}</DialogTitle>
        <DialogDescription>
          {state.kind === "pay"
            ? t("costs.form.descPay", { name: state.estimate.description })
            : v.isRecurring
              ? t("costs.form.descRecurring")
              : editing
                ? t("costs.form.descEdit")
                : t("costs.form.descNew")}
        </DialogDescription>
      </DialogHeader>
      <Form {...form}>
        <form noValidate onSubmit={save} className="space-y-4">
          {band}
          {taken && (
            <div role="status" className="space-y-1 rounded-[10px] border bg-info-soft p-3 text-sm text-info-soft-foreground">
              <p className="font-medium">{t("fill.cost.dupTitle")}</p>
              <p className="text-[0.8rem] leading-relaxed">
                {t("fill.cost.dupText", { document: taken.documentRef ?? "", amount: eurCents(Math.abs(taken.amount)), name: taken.description, date: formatDate(taken.date, "d MMM yyyy") })}{" "}
                {onOpenCost && (
                  <Button type="button" variant="link" className="h-auto p-0 text-[0.8rem]" onClick={() => onOpenCost(taken)}>
                    {t("fill.cost.openCost")}
                  </Button>
                )}
              </p>
            </div>
          )}
          <FormField
            control={form.control}
            name="description"
            render={({ field }) => (
              <FormItem>
                {tagged(t("costs.form.description"))}
                <FormControl>
                  <Input autoFocus={!fill} placeholder={t("costs.form.descriptionExample")} {...field} />
                </FormControl>
                {fromFile && <FormDescription>{t("fill.cost.supplierHint")}</FormDescription>}
                <FormMessage />
              </FormItem>
            )}
          />
          {/* The amount straight after the description: it was the sixth field, below the fold on a phone. */}
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField
              control={form.control}
              name="amount"
              render={({ field }) => (
                <FormItem>
                  {tagged(v.isRecurring ? t("costs.form.amountEach") : refund ? t("costs.form.amountRefunded") : t("costs.form.amountBeforeVat"))}
                  <FormControl>
                    <MoneyInput {...field} min="0" />
                  </FormControl>
                  <FormDescription>{fromFile && inFile && inFile.pensionFunds.length > 0 ? t("fill.cost.amountPension") : t("costs.form.amountHint")}</FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="vat"
              render={({ field }) => (
                <FormItem>
                  {tagged(t("costs.form.vat"))}
                  <FormControl>
                    <MoneyInput {...field} min="0" placeholder={t("costs.form.vatNotStated")} />
                  </FormControl>
                  <FormDescription className={cn(fromFile && (natura || (country !== "" && country !== "IT")) && "font-medium text-foreground")}>
                    {!fromFile
                      ? t("costs.form.vatHint")
                      : natura
                        ? t("fill.cost.vatNatura", { natura })
                        : country !== "" && country !== "IT"
                          ? t("fill.cost.vatForeign", { country })
                          : `${t("fill.cost.vatStated")} ${t("costs.form.vatHint")}`}
                  </FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />
          </div>
          <p className="text-sm">
            {refund ? t("costs.form.totalRefunded") : v.isRecurring ? t("costs.form.totalEach") : t("costs.form.totalPaid")}:{" "}
            <span className="font-medium tabular-nums">{eurCents(round2(amount + vat))}</span>
          </p>

          <div className="grid gap-4 sm:grid-cols-2">
            <FormField
              control={form.control}
              name="category"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t("costs.form.category")}</FormLabel>
                  <Select value={field.value} onValueChange={(c) => c && field.onChange(c)}>
                    <FormControl>
                      <SelectTrigger ref={field.ref}>
                        <SelectValue />
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      {(Object.keys(COST_CATEGORY_LABELS) as CompanyExpenseCategory[])
                        .filter((value) => value !== "collaborators" || !v.isRecurring)
                        .map((value) => (
                          <SelectItem key={value} value={value}>
                            {categoryText(t, value)}
                          </SelectItem>
                        ))}
                    </SelectContent>
                  </Select>
                  {fromFile && inFile && !fill?.category && (
                    <FormDescription>
                      {lastOfSupplier
                        ? t("fill.cost.categoryKnown", { name: inFile.supplier.name, category: categoryText(t, lastOfSupplier.category) })
                        : t("fill.cost.categoryNew", { name: inFile.supplier.name })}
                    </FormDescription>
                  )}
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="date"
              render={({ field }) => (
                <FormItem>
                  {tagged(v.isRecurring ? t("costs.form.startsOn") : t("costs.form.date"))}
                  <FormControl>
                    <Input type="date" {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
          </div>

          {asksCollaborator && (
            <FormField
              control={form.control}
              name="collaboratorId"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t("costs.form.collaborator")}</FormLabel>
                  <Select
                    value={field.value}
                    onValueChange={(id) => {
                      if (!id) return
                      field.onChange(id)
                      if (id === NONE) return form.setValue("engagementId", NONE)
                      // Picking one makes it their invoice; the contract is theirs when they are on exactly one.
                      form.setValue("category", "collaborators")
                      const mine = contractsOf(id)
                      form.setValue("engagementId", mine.length === 1 ? mine[0].id : NONE)
                    }}
                  >
                    <FormControl>
                      <SelectTrigger ref={field.ref}>
                        <SelectValue />
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      <SelectItem value={NONE}>{t("costs.form.none")}</SelectItem>
                      {pickable.map((c) => (
                        <SelectItem key={c.id} value={c.id}>
                          {c.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <FormMessage />
                </FormItem>
              )}
            />
          )}

          {asksCollaborator && v.collaboratorId !== NONE && (
            <div className="grid gap-4 sm:grid-cols-2">
              <FormField
                control={form.control}
                name="engagementId"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t("costs.form.contract")}</FormLabel>
                    <Select value={field.value} onValueChange={(id) => id && field.onChange(id)}>
                      <FormControl>
                        <SelectTrigger ref={field.ref}>
                          <SelectValue />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        <SelectItem value={NONE}>{t("costs.form.noneFixedFee")}</SelectItem>
                        {contractsOf(v.collaboratorId).map((c) => (
                          <SelectItem key={c.id} value={c.id}>
                            {c.name}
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
                name="forMonth"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t("costs.form.forMonth")}</FormLabel>
                    <FormControl>
                      <Input
                        type="month"
                        {...field}
                        onChange={(e) => {
                          setMonthByHand(true)
                          field.onChange(e)
                        }}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <p className="text-sm text-muted-foreground sm:col-span-2">{planHint()}</p>
            </div>
          )}

          {!v.isRecurring && (
            <FormField
              control={form.control}
              name="paidFrom"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t("costs.form.paidFrom")}</FormLabel>
                  <Select value={field.value} onValueChange={(p) => p && field.onChange(p)} disabled={paidInCashBook}>
                    <FormControl>
                      <SelectTrigger ref={field.ref}>
                        <SelectValue placeholder={t("costs.form.paidFromPlaceholder")} />
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      {accounts.map((a) => (
                        <SelectItem key={a.id} value={a.id}>
                          {a.name}
                        </SelectItem>
                      ))}
                      <SelectItem value={OWNER}>{t("costs.form.ownerCard")}</SelectItem>
                      <SelectItem value={UNPAID}>{t("costs.notPaidYet")}</SelectItem>
                    </SelectContent>
                  </Select>
                  <FormDescription>{paidFromHelp()}</FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />
          )}

          {paidFromAccount && (
            <FormField
              control={form.control}
              name="refund"
              render={({ field }) => (
                <FormItem className="flex items-center justify-between gap-3 rounded-lg border p-3">
                  <div className="space-y-0.5">
                    <FormLabel>{t("costs.refund")}</FormLabel>
                    <FormDescription>{t("costs.form.refundHint")}</FormDescription>
                  </div>
                  <FormControl>
                    <Switch checked={field.value} onCheckedChange={field.onChange} />
                  </FormControl>
                </FormItem>
              )}
            />
          )}

          {v.isRecurring ? (
            <>
              <FormField
                control={form.control}
                name="recurrenceMonths"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t("costs.form.everyMonths")}</FormLabel>
                    <FormControl>
                      <Input type="number" min="1" max="60" {...field} />
                    </FormControl>
                    <FormDescription>{t("costs.form.everyHint")}</FormDescription>
                    <FormMessage />
                  </FormItem>
                )}
              />
              {Number(v.recurrenceMonths) > 1 && (
                <div className="space-y-2">
                  <span id={`${listId}-timing`} className="text-sm font-medium">
                    {t("costs.form.timing")}
                  </span>
                  <div>
                    <SegmentedButtons
                      aria-labelledby={`${listId}-timing`}
                      value={v.timing}
                      options={[
                        { value: "paid", label: t("costs.form.timingPaid") },
                        { value: "spread", label: t("costs.form.timingSpread") },
                      ]}
                      onChange={(timing) => form.setValue("timing", timing, { shouldDirty: true })}
                    />
                  </div>
                  <p className="text-meta text-muted-foreground">{timingHint(t, v, amount)}</p>
                </div>
              )}
              <FormField
                control={form.control}
                name="endMonth"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t("costs.form.endsAfter")}</FormLabel>
                    <FormControl>
                      <Input type="month" {...field} />
                    </FormControl>
                    <FormDescription>{t("costs.form.endsHint")}</FormDescription>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <PriceChangesField
                changes={priceChanges}
                onChange={setPriceChanges}
                start={v.date.slice(0, 7)}
                end={MONTH.test(v.endMonth) ? v.endMonth : ""}
                onDraft={(dirty) => {
                  setChangeDraft(dirty)
                  setChangeError(undefined)
                }}
                error={changeError}
              />
              {preview && (
                <p className="rounded-lg bg-muted px-3 py-2 text-meta text-muted-foreground" aria-live="polite">
                  {preview}
                </p>
              )}
            </>
          ) : (
            estimates.length > 0 &&
            !refund && (
              <FormField
                control={form.control}
                name="recurringExpenseId"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t("costs.form.paysRecurring")}</FormLabel>
                    <Select value={field.value} onValueChange={(id) => id && field.onChange(id)}>
                      <FormControl>
                        <SelectTrigger ref={field.ref}>
                          <SelectValue />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        <SelectItem value={NONE}>{t("costs.form.none")}</SelectItem>
                        {estimates.map((e) => (
                          <SelectItem key={e.id} value={e.id}>
                            {e.description} · {eurCents(priceIn(e, payMonth))} {everyLabel(t, e.recurrenceMonths)}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <FormDescription>
                      {linked
                        ? payHint(linked, v.date, t)
                        : suggestion.candidates.length > 0
                          ? t("costs.form.doesItPay", { names: suggestion.candidates.map((e) => `"${e.description}"`).join(t("costs.form.or")) })
                          : t("costs.form.onlyRecurring")}
                    </FormDescription>
                  </FormItem>
                )}
              />
            )
          )}

          <div className="grid gap-4 sm:grid-cols-2">
            <FormField
              control={form.control}
              name="documentRef"
              render={({ field }) => (
                <FormItem>
                  {tagged(paidInCashBook || needsDocument(v) ? t("costs.form.document") : t("costs.form.documentOptional"))}
                  <FormControl>
                    <Input placeholder={t("costs.form.documentExample")} {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="project"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t("costs.form.centre")}</FormLabel>
                  <FormControl>
                    <Input list={`${listId}-centres`} placeholder={t("costs.form.centreExample")} {...field} />
                  </FormControl>
                  <datalist id={`${listId}-centres`}>
                    {costCentres.map((c) => (
                      <option key={c} value={c} />
                    ))}
                  </datalist>
                  <FormMessage />
                </FormItem>
              )}
            />
          </div>

          {!v.isRecurring && (
            <div className="space-y-2">
              <span className="text-sm font-medium leading-none">{t("costs.form.invoiceFiles")}</span>
              <InvoiceFileSlot
                stored={editing?.files ?? []}
                draft={fileDraft}
                onDraftChange={setFileDraft}
                noun="cost"
                viewHref={editing ? `/costs/${editing.id}/file` : undefined}
                unsaved={form.formState.isDirty || draftChanges(fileDraft)}
                disabled={pending}
                hint={t("costs.form.fileHint")}
              />
            </div>
          )}

          {!editing?.isRecurring && !paidInCashBook && v.paidFrom === UNPAID && v.recurringExpenseId === NONE && state.kind !== "pay" && (
            <FormField
              control={form.control}
              name="isRecurring"
              render={({ field }) => (
                <FormItem className="flex items-center justify-between gap-3 rounded-lg border p-3">
                  <div className="space-y-0.5">
                    <FormLabel>{t("costs.form.estimate")}</FormLabel>
                    <FormDescription>{t("costs.form.estimateHint")}</FormDescription>
                    {v.isRecurring && editing && editing.files.length > 0 && (
                      <p role="status" className="text-xs text-info-soft-foreground">
                        {t("costs.form.filesRemoved", { count: editing.files.length })}
                      </p>
                    )}
                  </div>
                  <FormControl>
                    <Switch
                      checked={field.value}
                      onCheckedChange={(on) => {
                        field.onChange(on)
                        // An estimate has no collaborator to name: Collaborators is for a one-off invoice.
                        if (on && v.category === "collaborators") form.setValue("category", "other")
                      }}
                    />
                  </FormControl>
                </FormItem>
              )}
            />
          )}

          {!v.isRecurring && v.collaboratorId === NONE && (
            <RentLinkFields project={v.project} mode="offset" date={v.date} value={rentLink} onChange={setRentLink} />
          )}

          <FormField
            control={form.control}
            name="notes"
            render={({ field }) => (
              <FormItem>
                {tagged(t("costs.form.notes"), fromFile && draftOfFile?.notes !== "")}
                <FormControl>
                  <Textarea rows={2} {...field} />
                </FormControl>
                {fromFile && draftOfFile?.notes !== "" && <FormDescription>{quoted ? t("fill.cost.notesQuoted") : t("fill.cost.notesDue")}</FormDescription>}
                <FormMessage />
              </FormItem>
            )}
          />

          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              {t("kit.cancel")}
            </Button>
            <Button type="submit" disabled={pending}>
              {pending ? t("kit.saving") : submit}
            </Button>
          </DialogFooter>
        </form>
      </Form>
    </>
  )
}
