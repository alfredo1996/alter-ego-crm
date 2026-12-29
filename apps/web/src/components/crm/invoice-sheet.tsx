"use client"

import { formatDate, formatYearMonth, isoDate, parseYearMonth } from "@alter-ego/kernel/dates"
import { Badge } from "@alter-ego/ui/ui/badge"
import { Button } from "@alter-ego/ui/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@alter-ego/ui/ui/dropdown-menu"
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@alter-ego/ui/ui/form"
import { Input } from "@alter-ego/ui/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@alter-ego/ui/ui/select"
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "@alter-ego/ui/ui/sheet"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@alter-ego/ui/ui/table"
import { ToastAction } from "@alter-ego/ui/ui/toast"
import { toast } from "@alter-ego/ui/use-toast"
import { cn } from "@alter-ego/ui/utils"
import { zodResolver } from "@hookform/resolvers/zod"
import { addMonths, format, subMonths } from "date-fns"
import { MoreHorizontal } from "lucide-react"
import { useTranslations } from "next-intl"
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react"
import { useForm, useWatch, type RefCallBack } from "react-hook-form"


import { FillBand, FromFileTag, type BandAction } from "@/components/company-files/fill-band"
import { InvoiceFileSlot } from "@/components/company-files/invoice-file-slot"
import { readFill, refusalText } from "@/components/company-files/read-error"
import { uploadErrorText } from "@/components/company-files/upload-error"
import { ConfirmDeleteDialog } from "@/components/confirm-delete-dialog"
import { FicBlock } from "@/components/crm/fic-block"
import { StatusBadge } from "@/components/crm/invoice-table"
import { ClientLink, ContractLink } from "@/components/entity-link"
import { MoneyInput } from "@/components/money-input"
import { useLeaveGuard } from "@/components/use-leave-guard"
import { useClients } from "@/hooks/use-clients"
import { useCompanyAccounts } from "@/hooks/use-company-accounts"
import { draftChanges, FileUploadError, handOver, NO_FILE_CHANGE, newFill, useChangeFiles, writeWithInvoiceFiles, type FileDraft, type FileFill } from "@/hooks/use-company-files"
import { useEngagements } from "@/hooks/use-engagements"
import { useCreateInvoice, useDeleteInvoice, useInvoices, useUpdateInvoice } from "@/hooks/use-invoices"
import { useTimecards } from "@/hooks/use-timecards"
import { NON_CASH } from "@/lib/cash-book"
import { monthsFrom } from "@/lib/engagement-burndown"
import { engagementLabel } from "@/lib/engagements"
import { costRefusal, fileSide, invoiceDraft, type FileRefusal, type InvoiceDraft } from "@/lib/fattura-pa"
import { creditOffers } from "@/lib/fic/invoice"
import {
  clientBilling,
  coveringLabel,
  creditsOn,
  eurCents,
  invoiceClientId,
  invoiceNumberTaken,
  invoicePeriodLabel,
  invoicePeriodProblem,
  invoiceStatus,
  invoiceSuggestions,
  monthInProgress,
  outstanding,
  periodMonths,
  provisionalOf,
  rangeSuggestion,
  suggestedDueDate,
  suggestedInvoiceNumber,
  suggestedVat,
} from "@/lib/invoices"
import { IVA_RATE } from "@/lib/italian-tax"
import { english, type Translator } from "@/lib/translate"
import { z } from "@/lib/zod"

import type { BillingMonth, ClientBilling } from "@/lib/invoices"
import type { Client, CompanyAccount, Engagement, Invoice, Timecard, UpdateInvoiceInput } from "@/types"

/** The month just closed is the one being billed; typing it every time is noise. */
export function previousMonth(now: Date = new Date()): string {
  return format(subMonths(now, 1), "yyyy-MM")
}

/** The one month predicate: the schema and the guard must not drift apart. */
export function isYearMonth(value: string): boolean {
  return /^\d{4}-\d{2}$/.test(value)
}

/** An input's number, or null when it is empty or not a number. */
function money(text: string): number | null {
  const n = Number(text)
  return text.trim() === "" || !Number.isFinite(n) ? null : n
}

/** `+ 0` turns -0 into 0, which Intl would print as "-€0.00". */
const cents = (n: number) => Math.round(n * 100) / 100 + 0

/**
 * suggestedVat for a typed amount, as the input holds it: "0" for an empty or
 * unparseable one. A suggestion, never a rule: reverse charge types it down to 0.
 */
export function suggestVat(amount: string, vatShare: number): string {
  const parsed = money(amount)
  return String(parsed === null ? 0 : suggestedVat(parsed, vatShare))
}

/**
 * The suggested net as the parts that make it, over the months the balance
 * counts (closed, logged, not started mid-month): "Hours €13,300.00 + credit
 * notes €700.00 not yet re-invoiced = €14,000.00". null when it is the hours alone.
 */
export function amountParts(months: BillingMonth[], amount: number, currentMonth: string, t: Translator = english): string | null {
  const counted = months.filter((m) => m.logged !== null && m.yearMonth < currentMonth && !m.partlyLogged)
  const hours = cents(counted.reduce((s, m) => s + (m.logged ?? 0), 0))
  const invoiced = cents(counted.reduce((s, m) => s + m.invoiced, 0))
  const { amount: provisional, covering } = provisionalOf(counted)
  // Invoices of other months covering these (−), or these months' covering others (+).
  const carried = cents(amount - hours + invoiced + provisional)
  if (invoiced === 0 && carried === 0 && provisional === 0) return null
  return [
    t("invoices.sheet.parts.hours", { amount: eurCents(hours) }),
    invoiced > 0 && t("invoices.sheet.parts.otherInvoices", { amount: eurCents(invoiced) }),
    invoiced < 0 && t("invoices.sheet.parts.creditNotes", { amount: eurCents(-invoiced) }),
    carried < 0 && t("invoices.sheet.parts.covered", { amount: eurCents(-carried) }),
    carried > 0 && t("invoices.sheet.parts.beyond", { amount: eurCents(carried) }),
    provisional > 0 && t("invoices.sheet.parts.provisional", { amount: eurCents(provisional), numbers: covering.map((i) => i.number).join(", ") }),
    `= ${eurCents(amount)}`,
  ]
    .filter(Boolean)
    .join(" ")
}

/** What opens the sheet. Each new state starts a fresh form. */
export type InvoiceSheetState =
  /** `fill`: an XML the form opens filled in from (nothing is written until Save). `refused`: an XML handed over that fills nothing: the sheet opens on why. */
  | { kind: "record"; clientId: string | null; from?: string; to?: string; fill?: FileFill; refused?: FileFill }
  | { kind: "edit"; invoiceId: string }
  /** A new credit note correcting invoiceId. */
  | { kind: "credit"; invoiceId: string; fill?: FileFill }

/** What tells one opening of the sheet from the next: the state, with a file by its id (a File is not JSON). */
const stateKey = (state: InvoiceSheetState) =>
  JSON.stringify({ ...state, fill: "fill" in state ? state.fill?.id : undefined, refused: "refused" in state ? state.refused?.id : undefined })

/** Why Record Invoice fills nothing from a file: what both forms turn away, a credit note whose invoice is not the customer's, or an invoice received from a client. */
export type SheetRefusal = FileRefusal | { kind: "noOriginal" } | { kind: "received" }

/**
 * Where a read XML opens, the direction told first (the clients say which side the company is on):
 * a file issued to a client opens a credit note on the invoice that client holds and it corrects
 * (a TD04), or Record Invoice on that client; one whose customer is no client opens Record Invoice
 * on none (nothing is created). Refused: several invoices in a file, a TD04 that is not the company's
 * (a supplier's), an integration document, a TD04 whose invoice is not the customer's, and a file
 * whose supplier is a client, which is an invoice received from them.
 */
export function invoiceSheetFor(
  fill: FileFill,
  data: { clients: Client[]; invoices: Invoice[] },
): { state: InvoiceSheetState } | { refused: SheetRefusal } {
  const refusal = costRefusal(fill.invoice)
  if (refusal?.kind === "several") return { refused: refusal }
  const side = fileSide(fill.invoice, data.clients)
  const draft = invoiceDraft(fill.invoice, data)
  if (side.side === "received") {
    if (refusal) return { refused: refusal }
    if (side.supplierIsClient) return { refused: { kind: "received" } }
    return { state: { kind: "record", clientId: null, fill } }
  }
  if (draft.credit) return draft.corrects ? { state: { kind: "credit", invoiceId: draft.corrects.id, fill } } : { refused: { kind: "noOriginal" } }
  return { state: { kind: "record", clientId: draft.client?.id ?? null, fill } }
}

/** The form as its inputs hold it. amount and vat null = following the suggestion until typed over. */
export type InvoiceSheetValues = {
  clientId: string
  from: string
  to: string
  number: string
  amount: string | null
  vat: string | null
  dueDate: string
  paidDate: string
  /** The cash book account it was paid into; NON_CASH an offset, "" not recorded. */
  paidAccountId: string
}

/** What Save writes, the following fields resolved and the sign applied. */
export type InvoiceFields = {
  from: string
  to: string
  number: string
  amount: number
  vat: number
  /** "YYYY-MM-DD", "" = none. */
  dueDate: string
  paidDate: string
  /** "" = not recorded. */
  paidAccountId: string
}

const day = (value: string) => (value ? new Date(`${value}T00:00:00`) : null)
const dayKey = (d: Date | null | undefined) => (d ? isoDate(d) : "")

// A new invoice is never paid here: the account is written by invoiceUpdate, when it changed.
function invoiceInput(f: InvoiceFields): Required<Omit<UpdateInvoiceInput, "paidAccountId" | "files">> {
  return {
    number: f.number.trim(),
    // From == to is a single month: stored as null, like every writer does.
    fromMonth: f.from < f.to ? f.from : null,
    yearMonth: f.to,
    amount: f.amount,
    vat: f.vat,
    dueDate: day(f.dueDate),
    paidDate: day(f.paidDate),
  }
}

/** The invoice Save would store, for the previews only: never written. */
export function draftInvoice(f: InvoiceFields, clientId: string): Invoice {
  const now = new Date()
  return { id: "draft", userId: "", clientId, engagementId: null, ...invoiceInput(f), paidAccountId: null, files: [], createdAt: now, updatedAt: now }
}

/**
 * The single update Save writes: only the fields that changed, so one left
 * alone never overwrites what Claude wrote meanwhile (meetingUpdate's rule).
 */
export function invoiceUpdate(opened: Invoice, f: InvoiceFields): UpdateInvoiceInput {
  const next = invoiceInput(f)
  const input: UpdateInvoiceInput = {}
  if (next.number !== opened.number) input.number = next.number
  if (next.fromMonth !== opened.fromMonth) input.fromMonth = next.fromMonth
  if (next.yearMonth !== opened.yearMonth) input.yearMonth = next.yearMonth
  if (next.amount !== opened.amount) input.amount = next.amount
  if (next.vat !== opened.vat) input.vat = next.vat
  if (f.dueDate !== dayKey(opened.dueDate)) input.dueDate = next.dueDate
  if (f.paidDate !== dayKey(opened.paidDate)) input.paidDate = next.paidDate
  if (f.paidAccountId !== (opened.paidAccountId ?? "")) input.paidAccountId = f.paidAccountId || null
  return input
}

/** Header, a body that scrolls, and the footer pinned to the bottom edge (Components.dc's sheet). */
const CONTENT = "flex w-full flex-col gap-0 p-0 sm:max-w-xl"
const HEADER = "border-b border-hairline px-6 py-5 pr-14 text-left"
/** The account select's "none": Radix has no empty item value. */
const NOT_RECORDED = "not-recorded"
/** Label above on a phone, a label column on sm+. */
const ROW = "grid gap-1.5 space-y-0 sm:grid-cols-[10rem_1fr] sm:gap-x-4"
const LABEL = "sm:pt-2.5"

/** The side panel every invoice change goes through: record, edit and credit note. */
export function InvoiceSheet({
  userId,
  state,
  onStateChange,
}: {
  userId: string | undefined
  state: InvoiceSheetState | null
  /** null closes it; another state re-targets it (a customer picked, Issue Credit Note). */
  onStateChange: (state: InvoiceSheetState | null) => void
}) {
  const open = state !== null
  // Opened from state, not a SheetTrigger, so Radix has nothing to hand focus
  // back to: the sheet remembers what had it (a row's number, a Record button).
  const opener = useRef<HTMLElement | null>(null)
  const isOpen = useRef(open)
  useLayoutEffect(() => {
    isOpen.current = open
    if (open) opener.current = document.activeElement as HTMLElement | null
  }, [open])
  const restoreFocus = (e: Event) => {
    e.preventDefault()
    // A content swapped for another (loaded, re-targeted) is not a close.
    if (isOpen.current) return
    // Gone (a deleted row, a recorded Ready line): the Invoices list, where the change shows.
    // ponytail: a refetch landing after the close animation still drops focus; await it in the mutations if that shows.
    const back = opener.current?.isConnected ? opener.current : document.getElementById("invoices")
    back?.focus()
  }
  return (
    <Sheet open={open} onOpenChange={(next) => !next && onStateChange(null)}>
      {state && (
        <SheetBody
          key={stateKey(state)}
          userId={userId}
          state={state}
          onStateChange={onStateChange}
          restoreFocus={restoreFocus}
        />
      )}
    </Sheet>
  )
}

function Notice({
  title,
  description,
  restoreFocus,
}: {
  title: string
  description: string
  restoreFocus: (e: Event) => void
}) {
  return (
    <SheetContent side="right" className={CONTENT} onCloseAutoFocus={restoreFocus}>
      <SheetHeader className={HEADER}>
        <SheetTitle>{title}</SheetTitle>
        <SheetDescription>{description}</SheetDescription>
      </SheetHeader>
    </SheetContent>
  )
}

type Data = {
  clients: Client[]
  engagements: Engagement[]
  invoices: Invoice[]
  timecards: Timecard[]
  accounts: CompanyAccount[]
}

function SheetBody({
  userId,
  state,
  onStateChange,
  restoreFocus,
}: {
  userId: string | undefined
  state: InvoiceSheetState
  onStateChange: (state: InvoiceSheetState | null) => void
  restoreFocus: (e: Event) => void
}) {
  const { data: clients } = useClients(userId)
  const { data: engagements } = useEngagements(userId)
  const { data: invoices } = useInvoices(userId)
  const { data: timecards } = useTimecards(userId)
  const { data: accounts } = useCompanyAccounts(userId)
  const t = useTranslations()
  // The browser's day, fixed for this opening: hours after it are scheduled, not worked.
  const [today] = useState(() => isoDate(new Date()))

  if (!clients || !engagements || !invoices || !timecards || !accounts) {
    return <Notice title={t("invoices.sheet.loading")} description={t("invoices.sheet.loadingHint")} restoreFocus={restoreFocus} />
  }
  const target = state.kind === "record" ? null : (invoices.find((i) => i.id === state.invoiceId) ?? null)
  if (state.kind !== "record" && !target) {
    return <Notice title={t("invoices.sheet.notFound")} description={t("invoices.sheet.notFoundHint")} restoreFocus={restoreFocus} />
  }
  return (
    <InvoiceForm
      userId={userId}
      data={{ clients, engagements, invoices, timecards, accounts }}
      today={today}
      state={state}
      target={target}
      onStateChange={onStateChange}
      restoreFocus={restoreFocus}
    />
  )
}

/** The newest invoice by createdAt: of the invoices, or of the credit notes. */
function latest(invoices: Invoice[], credit: boolean): Invoice | null {
  return invoices
    .filter((i) => i.amount < 0 === credit)
    .reduce<Invoice | null>((a, i) => (a === null || i.createdAt > a.createdAt ? i : a), null)
}

/** The form's first values and the due-date basis it shows: the suggestion is the draft. */
function opening(input: {
  state: InvoiceSheetState
  target: Invoice | null
  credit: boolean
  clientId: string | null
  base: ClientBilling
  engagements: Engagement[]
  invoices: Invoice[]
  customerInvoices: Invoice[]
  /** A new credit note: what its invoice still bills once earlier credit notes are off. */
  creditLeft: number
  /** What the XML says, when the form opens from one. */
  draft: InvoiceDraft | null
  today: string
}): {
  values: InvoiceSheetValues
  due: ReturnType<typeof suggestedDueDate>
  /** The number the suggested one follows: "Next after 17/2026". */
  after: string | null
} {
  const { state, target, credit, base, engagements, invoices, customerInvoices, draft, today } = input
  const clientId = input.clientId ?? ""
  if (state.kind === "edit" && target) {
    const signed = (n: number) => String(credit ? Math.abs(n) : n)
    const from = periodMonths(target)[0]
    // Stored as the rule gives it (always, for a credit note's own ratio): it
    // follows the amount, so a corrected net never keeps the old VAT. Typed
    // otherwise (reverse charge on part): kept as stored.
    const follows =
      credit ||
      target.vat ===
        suggestedVat(target.amount, rangeSuggestion(base, from, target.yearMonth, engagements).vatShare)
    return {
      values: {
        clientId,
        from,
        to: target.yearMonth,
        number: target.number,
        amount: signed(target.amount),
        // A linked invoice shows the VAT as stored: nothing about it follows any more.
        vat: follows && !target.fic ? null : signed(target.vat),
        dueDate: dayKey(target.dueDate),
        paidDate: dayKey(target.paidDate),
        paidAccountId: target.paidAccountId ?? "",
      },
      due: null,
      after: null,
    }
  }
  if (state.kind === "credit" && target) {
    const next = suggestedInvoiceNumber(invoices, { credit: true, today })
    return {
      values: {
        clientId,
        from: periodMonths(target)[0],
        to: target.yearMonth,
        number: draft?.number ?? next.number,
        amount: draft ? draft.net : input.creditLeft > 0 ? String(input.creditLeft) : "",
        vat: draft ? draft.vat : null,
        dueDate: "",
        paidDate: "",
        paidAccountId: "",
      },
      due: null,
      after: draft ? null : next.after,
    }
  }
  const record = state.kind === "record" ? state : null
  const first = invoiceSuggestions(base)[0]
  // Last month, unless the customer's newest invoice already covers it: then the month after.
  const newest = latest(customerInvoices, false)
  const prev = previousMonth(parseYearMonth(today.slice(0, 7)))
  const manual =
    newest && newest.yearMonth >= prev ? format(addMonths(parseYearMonth(newest.yearMonth), 1), "yyyy-MM") : prev
  const from = record?.from ?? (first ? (first.fromMonth ?? first.yearMonth) : manual)
  const to = record?.to ?? (first ? first.yearMonth : manual)
  const due = input.clientId ? suggestedDueDate(customerInvoices, to, today) : null
  const next = input.clientId ? suggestedInvoiceNumber(invoices, { today }) : { number: "", after: null }
  return {
    values: {
      clientId,
      from,
      to,
      number: draft?.number ?? next.number,
      amount: draft ? draft.net : null,
      vat: draft ? draft.vat : null,
      dueDate: draft?.dueDate || (due?.date ?? ""),
      paidDate: "",
      paidAccountId: "",
    },
    // The file's own due date has no basis to name: the form says where it came from.
    due: draft?.dueDate ? null : due,
    after: draft ? null : next.after,
  }
}

/** A link-styled button inside a help line: "Use €6,500.00". */
function UseLink({ value, onClick }: { value: number; onClick: () => void }) {
  const t = useTranslations()
  return (
    <Button type="button" variant="link" className="h-auto p-0 text-[0.8rem]" onClick={onClick}>
      {t("invoices.sheet.use", { amount: eurCents(value) })}
    </Button>
  )
}

/** A run of fields under a 12px caps eyebrow over a hairline. */
/** A field's label, with the "From the file" tag under it when the XML filled the field. */
function FieldLabel({ fromFile, children }: { fromFile: boolean; children: ReactNode }) {
  if (!fromFile) return <FormLabel className={LABEL}>{children}</FormLabel>
  return (
    <div className={cn("flex flex-col items-start gap-1", LABEL)}>
      <FormLabel>{children}</FormLabel>
      <FromFileTag />
    </div>
  )
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-5">
      <h3 className="border-b border-hairline pb-2 text-xs font-semibold tracking-[0.08em] text-muted-foreground uppercase">
        {title}
      </h3>
      {children}
    </section>
  )
}

function InvoiceForm({
  userId,
  data,
  today,
  state,
  target,
  onStateChange,
  restoreFocus,
}: {
  userId: string | undefined
  data: Data
  today: string
  state: InvoiceSheetState
  /** The stored invoice being edited, or the one a new credit note corrects. */
  target: Invoice | null
  onStateChange: (state: InvoiceSheetState | null) => void
  restoreFocus: (e: Event) => void
}) {
  const { clients, engagements, timecards, invoices, accounts } = data
  const t = useTranslations()
  const createInvoice = useCreateInvoice(userId)
  const updateInvoice = useUpdateInvoice(userId)
  const changeFiles = useChangeFiles(userId)
  const deleteInvoice = useDeleteInvoice(userId)
  const [confirmDelete, setConfirmDelete] = useState(false)
  // The invoice file waits here until Save: Cancel uploads nothing.
  const fill = state.kind === "edit" ? undefined : state.fill
  // An XML dropped on the band is the form's first invoice file: it is uploaded on Save, like any picked file.
  const [fileDraft, setFileDraft] = useState<FileDraft>(() => (fill ? { picked: [fill.file], removed: [] } : NO_FILE_CHANGE))
  const [saving, setSaving] = useState(false)

  // The invoice as opened: a refetch or Claude's edit while the sheet is open
  // must not turn an untouched field into an "edit" that reverts it.
  const [opened] = useState(state.kind === "edit" ? target : null)
  // With a document in Fatture in Cloud, what it holds is changed there, not here.
  const locked = state.kind === "edit" && !!target?.fic
  const original = state.kind === "credit" ? target : null
  const credit = state.kind === "credit" || (opened !== null && opened.amount < 0)
  // A credit note's VAT keeps the ratio of the invoice it corrects, or its own when edited.
  const mirror = credit ? (original ?? opened) : null
  const clientId = state.kind === "record" ? state.clientId : target && invoiceClientId(target, engagements)
  const name = clients.find((c) => c.id === clientId)?.name ?? t("invoices.unknownCustomer")
  const kind = credit ? "credit" : "invoice"

  const billingOf = (list: Invoice[]) =>
    clientBilling({ clientId: clientId ?? "", engagements, timecards, invoices: list, today })
  // base: every invoice but the one being edited, so recording and editing share one path.
  const baseInvoices = useMemo(() => invoices.filter((i) => i.id !== opened?.id), [invoices, opened])
  const base = useMemo(
    () => clientBilling({ clientId: clientId ?? "", engagements, timecards, invoices: baseInvoices, today }),
    [clientId, engagements, timecards, baseInvoices, today],
  )
  const customerInvoices = invoices.filter((i) => invoiceClientId(i, engagements) === clientId)
  // Credit notes already on the original's months: a new one offers only what they leave.
  const earlier = original ? creditsOn(original, invoices, engagements) : []
  const creditedBefore = cents(earlier.reduce((s, c) => s + Math.abs(c.amount), 0))
  const creditLeft = original ? Math.max(0, cents(Math.abs(original.amount) - creditedBefore)) : 0
  // They stay when the opened invoice is deleted, so its confirm names them.
  const orphaned = opened ? creditsOn(opened, invoices, engagements) : []

  const draftOfFile = useMemo(() => (fill ? invoiceDraft(fill.invoice, { clients, invoices }) : null), [fill, clients, invoices])
  const [initial] = useState(() =>
    opening({
      state,
      target,
      credit,
      clientId,
      base,
      engagements,
      invoices,
      customerInvoices,
      creditLeft,
      draft: draftOfFile,
      today,
    }),
  )

  /** The values Save would write: a following field takes its suggestion. */
  const resolve = useMemo(() => {
    return (v: InvoiceSheetValues) => {
      const suggestion = rangeSuggestion(base, v.from, v.to, engagements)
      const amount =
        v.amount ??
        (mirror ? String(Math.abs(mirror.amount)) : suggestion.amount > 0 ? String(suggestion.amount) : "")
      const net = money(amount)
      const vatSuggested =
        net === null
          ? 0
          : mirror
            ? mirror.amount === 0
              ? 0
              : cents((Math.abs(mirror.vat) * net) / Math.abs(mirror.amount))
            : v.amount === null
              ? suggestion.vat
              : Number(suggestVat(amount, suggestion.vatShare))
      return { suggestion, amount, vat: v.vat ?? String(vatSuggested), vatSuggested }
    }
  }, [base, engagements, mirror])

  const needsClient = state.kind === "record" && clientId === null
  const schema = useMemo(
    () =>
      z
        .object({
          clientId: z.string(),
          from: z.string(),
          to: z.string(),
          number: z.string(),
          amount: z.string().nullable(),
          vat: z.string().nullable(),
          dueDate: z.string(),
          paidDate: z.string(),
          paidAccountId: z.string(),
        })
        .superRefine((v, ctx) => {
          const issue = (path: keyof InvoiceSheetValues, message: string) =>
            ctx.addIssue({ code: "custom", path: [path], message })
          if (needsClient) {
            if (!v.clientId) issue("clientId", t("invoices.sheet.errors.customer"))
            return
          }
          const problem = isYearMonth(v.from) && isYearMonth(v.to) ? invoicePeriodProblem(v.from, v.to) : "pick"
          if (problem) issue("from", t(`invoices.sheet.errors.period.${problem}`))

          const number = v.number.trim()
          // Only a number being set: one already stored never blocks a save of something else.
          const changed = !locked && number !== opened?.number.trim()
          const taken = number && changed ? invoiceNumberTaken(invoices, number, credit, opened?.id, v.to.slice(0, 4)) : undefined
          if (!number) issue("number", t("invoices.sheet.errors.numberEmpty"))
          else if (number.length > 50) issue("number", t("invoices.sheet.errors.numberLong"))
          else if (taken) {
            const owner = clients.find((c) => c.id === invoiceClientId(taken, engagements))?.name ?? t("invoices.sheet.anotherCustomer")
            issue("number", t("invoices.sheet.errors.numberTaken", { number, owner, period: invoicePeriodLabel(taken) }))
          }

          const { amount, vat } = resolve(v)
          const net = money(amount)
          if (credit && (net === null || net <= 0)) issue("amount", t("invoices.sheet.errors.creditAmount"))
          else if (net === null) issue("amount", t("invoices.sheet.errors.netAmount"))
          else if (net <= 0) issue("amount", t("invoices.sheet.errors.positiveAmount"))
          if (money(vat) === null) issue("vat", t("invoices.sheet.errors.vat"))
          if (v.paidDate > today) issue("paidDate", t("invoices.errors.futurePayment"))
        }),
    [needsClient, invoices, opened, engagements, clients, resolve, credit, locked, today, t],
  )

  const form = useForm<InvoiceSheetValues>({
    resolver: zodResolver(schema),
    defaultValues: initial.values,
    // The duplicate number shows as soon as he leaves the field.
    mode: "onTouched",
  })
  // A number the file fills is checked at once, not on Save.
  useEffect(() => {
    if (fill) void form.trigger("number")
    // Once, for the file the form opened on: a new file opens a new form.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const values: InvoiceSheetValues = { ...initial.values, ...useWatch({ control: form.control }) }
  const dirty = form.formState.isDirty || draftChanges(fileDraft)
  // Fatture in Cloud gave a number, or the link was cleared: the form takes the stored invoice's again.
  const documentId = opened ? target?.fic?.documentId : undefined
  const seenDocument = useRef(documentId)
  useEffect(() => {
    if (!target || seenDocument.current === documentId) return
    seenDocument.current = documentId
    form.resetField("number", { defaultValue: target.number })
    // A credit note's fields show positive amounts, as `initial` gives them.
    if (documentId) form.resetField("vat", { defaultValue: String(credit ? Math.abs(target.vat) : target.vat) })
  }, [documentId, target, credit, form])
  // The stored number: Fatture in Cloud may have given one since the sheet opened.
  const storedNumber = opened ? (target?.number ?? opened.number) : ""
  const { suggestion, amount, vat, vatSuggested } = resolve(values)
  const net = money(amount)
  const vatValue = money(vat)
  const sign = (n: number) => (credit ? -Math.abs(n) : n)
  const fields: InvoiceFields | null =
    net !== null && vatValue !== null
      ? { ...values, amount: cents(sign(net)), vat: cents(sign(vatValue)) }
      : null

  // ponytail: 3× clientBilling per keystroke is fine for one owner's data; useDeferredValue if it lags.
  // An opened invoice keeps its place in the order billing reads them in: re-dated, it would move money by itself.
  const draft = fields && clientId ? { ...draftInvoice(fields, clientId), ...(opened && { createdAt: opened.createdAt }) } : null
  const current = opened ? billingOf(invoices) : base
  const after = draft ? billingOf([...baseInvoices, draft]) : null
  const alone = draft ? billingOf([draft]) : null
  const covered = periodMonths({ fromMonth: values.from, yearMonth: values.to })
  const currentMonth = today.slice(0, 7)
  const parts = amountParts(
    base.months.filter((m) => covered.includes(m.yearMonth)),
    suggestion.amount,
    currentMonth,
    t,
  )
  // The month being worked is never suggested: with hours in it, "€0.00 not yet invoiced" would mislead.
  const working = base.months.find((m) => m.yearMonth === currentMonth && covered.includes(currentMonth))
  const workedSoFar = working?.hours ?? 0
  const inProgress = suggestion.amount === 0 && workedSoFar > 0
  const leftNow = monthInProgress(base, currentMonth).left
  const own = engagements.filter((e) => e.clientId === clientId)
  const toInvoice = (b: ClientBilling | null) => Math.max(0, b?.toInvoice ?? 0)
  const provisionalIn = (b: ClientBilling | null, months?: string[]) => provisionalOf((b?.months ?? []).filter((m) => !months || months.includes(m.yearMonth)))
  const provisionalNow = provisionalIn(current).amount
  const provisionalAfter = provisionalIn(after ?? current).amount
  // Worked and not to invoice yet: an amount up to here is not beyond the hours.
  const upToHours = cents(suggestion.amount + provisionalIn(base, covered).amount)
  // Ended months and one still running: what stays depends on how it spreads, which After saving works out.
  // Only what its share of the ended months passes their hours by is certain.
  const stillRunning = values.from < currentMonth && values.to >= currentMonth
  const endedShare = (alone?.months ?? []).reduce((sum, m) => sum + (covered.includes(m.yearMonth) && m.yearMonth < currentMonth ? m.invoiced : 0), 0)
  const more = credit || !net ? 0 : cents(stillRunning ? endedShare - upToHours : net - (inProgress ? leftNow : upToHours))
  const less = credit || !net || inProgress || stillRunning ? 0 : cents(suggestion.amount - net)
  const unpaidNow = outstanding(customerInvoices)
  const unpaidAfter = draft
    ? outstanding([...customerInvoices.filter((i) => i.id !== opened?.id), draft])
    : unpaidNow

  // Part of a longer invoice would land on a month already invoiced: say so, never block.
  const landsOn =
    covered.length > 1
      ? base.months.find(
          (m) =>
            covered.includes(m.yearMonth) &&
            m.yearMonth < currentMonth &&
            m.logged !== null &&
            m.unbilled < m.logged,
        )
      : undefined
  // Its one-click fix: start after the newest month already invoiced, when one is left.
  const startFrom = landsOn && covered.find((ym) => ym > landsOn.yearMonth)

  const already = t("invoices.sheet.creditHelp.already", { numbers: earlier.map((c) => c.number).join(", "), count: earlier.length })
  const creditHelp = !original
    ? t("invoices.sheet.creditHelp.plain")
    : earlier.length === 0
      ? t("invoices.sheet.creditHelp.all", { amount: eurCents(creditLeft), number: original.number })
      : creditLeft > 0
        ? t("invoices.sheet.creditHelp.rest", { amount: eurCents(creditLeft), number: original.number, already: `${already} ${eurCents(creditedBefore)}` })
        : t("invoices.sheet.creditHelp.full", { already, number: original.number })

  const vatShare = suggestion.vatShare
  const rate = IVA_RATE * 100
  const vatBadge = vatShare > 0.999 ? `${rate}%` : vatShare < 0.001 ? t("invoices.sheet.vat.none") : t("invoices.sheet.vat.onPart", { rate })
  const vatHelp = fill
    ? t("fill.invoice.vatHint")
    : mirror
    ? original
      ? t("invoices.sheet.vat.mirrors", { number: original.number })
      : t("invoices.sheet.vat.follows")
    : vatShare > 0.999
      ? t("invoices.sheet.vat.full", { rate })
      : vatShare < 0.001
        ? t("invoices.sheet.vat.noneHint")
        : t("invoices.sheet.vat.partHint", { rate })

  const year = today.slice(0, 4)
  const monthOptions = [
    ...new Set([
      ...monthsFrom(format(subMonths(parseYearMonth(currentMonth), 24), "yyyy-MM"), 28),
      // An old invoice's months, or a suggestion older than the window.
      ...periodMonths({ fromMonth: initial.values.from, yearMonth: initial.values.to }),
    ]),
  ]
    .sort()
    .reverse()

  const close = () => onStateChange(null)
  const pending = createInvoice.isPending || updateInvoice.isPending || saving

  /** The way to New Cost, opened on this file: a received invoice is a cost. */
  const addAsCost = (f: FileFill): BandAction => ({ label: t("fill.addAsCost"), href: "/costs", onClick: () => handOver("cost", f) })

  /** What the band says when Record Invoice turns a file away. */
  const refusalOf = (next: FileFill, refused: SheetRefusal): { title: string; text: string; action?: BandAction } => {
    if (refused.kind === "noOriginal") {
      const numbers = next.invoice.relatedInvoices.map((r) => r.number).join(", ")
      return { title: t("fill.invoice.noOriginalTitle"), text: t("fill.invoice.noOriginalText", { numbers: numbers || "—" }) }
    }
    if (refused.kind === "received") {
      return { title: t("fill.invoice.receivedTitle"), text: t("fill.invoice.receivedText", { name: next.invoice.supplier.name }), action: addAsCost(next) }
    }
    return refusalText(t, refused, next.invoice)
  }

  // Why the last file filled nothing; a file handed over and refused opens the sheet on this.
  const [refusal, setRefusal] = useState<{ title: string; text: string; action?: BandAction } | null>(() => {
    if (state.kind !== "record" || !state.refused) return null
    const opened = invoiceSheetFor(state.refused, { clients, invoices })
    return "refused" in opened ? refusalOf(state.refused, opened.refused) : null
  })

  /** The file chosen or dropped on the band: it fills this form, or says why it cannot. */
  async function fillFrom(file: File) {
    setRefusal(null)
    const read = await readFill(t, file)
    if ("refusal" in read) return setRefusal(read.refusal)
    const next = newFill(file, read.invoice)
    const opened = invoiceSheetFor(next, { clients, invoices })
    if ("state" in opened) return onStateChange(opened.state)
    setRefusal(refusalOf(next, opened.refused))
  }

  /** Clear: the form as it opens with no file; the customer stays when it was picked, and goes when the file picked it. */
  const clearFile = () =>
    onStateChange(
      state.kind === "credit"
        ? { kind: "record", clientId: null }
        : { kind: "record", clientId: draftOfFile?.client?.id === clientId ? null : clientId, from: state.kind === "record" ? state.from : undefined, to: state.kind === "record" ? state.to : undefined },
    )

  // The date the file gives for the invoice it corrects, not the credit note's own.
  const relatedDate = fill && original ? fill.invoice.relatedInvoices.find((r) => r.number.trim().toLowerCase() === original.number.trim().toLowerCase())?.date : undefined
  const originalDate = relatedDate ? formatDate(new Date(`${relatedDate}T00:00:00`), "d MMM yyyy") : ""
  const numberTaken = draftOfFile && !credit ? invoiceNumberTaken(invoices, draftOfFile.number, false, undefined, values.to.slice(0, 4)) : undefined
  const filledText = !fill
    ? ""
    : credit
      ? t("fill.invoice.credit", { original: original?.number ?? "", dated: originalDate ? "yes" : "no", date: originalDate })
      : needsClient
        ? t("fill.invoice.noMatch", { name: fill.invoice.customer.name })
        : numberTaken
          ? t("fill.invoice.taken", { number: numberTaken.number })
          : t("fill.invoice.filled")
  const band =
    state.kind === "edit" ? null : (
      <FillBand
        noun="invoice"
        disabled={pending}
        onFile={(file) => void fillFrom(file)}
        onClear={clearFile}
        refusal={refusal ?? undefined}
        filled={
          fill
            ? { name: fill.file.name, text: filledText, action: needsClient ? addAsCost(fill) : undefined }
            : undefined
        }
      />
    )
  const fromFile = fill !== undefined
  // The picker stays on a file's sheet, on the client the file names or on the one picked instead.
  const customerFromFile = state.kind === "record" && fill !== undefined && clientId !== null && draftOfFile?.client?.id === clientId
  const customerPicked = state.kind === "record" && fill !== undefined && clientId !== null

  const submit = form.handleSubmit(async (v) => {
    const { amount: a, vat: vatText } = resolve(v)
    const f: InvoiceFields = { ...v, amount: cents(sign(Number(a))), vat: cents(sign(Number(vatText))) }
    const number = f.number.trim()
    /** The record and its file, written in the order that never leaves a pointer to a missing object. */
    const save = async <T,>(write: (files: Invoice["files"] | undefined) => Promise<T>): Promise<{ value: T } | null> => {
      setSaving(true)
      try {
        return { value: await writeWithInvoiceFiles({ userId: userId ?? "", target: "invoice", rowId: opened?.id, draft: fileDraft, changeFiles, write }) }
      } catch (err) {
        // A rejected write has its app-wide error toast; a failed upload is said here. The sheet stays to retry.
        if (err instanceof FileUploadError) toast({ variant: "destructive", title: t("invoices.sheet.toast.notSaved", { kind }), description: uploadErrorText(t, err) })
        return null
      } finally {
        setSaving(false)
      }
    }
    if (opened) {
      const input = invoiceUpdate(opened, f)
      if (locked) {
        delete input.number
        delete input.fromMonth
        delete input.yearMonth
        delete input.amount
        delete input.vat
      }
      if (Object.keys(input).length === 0 && !draftChanges(fileDraft)) return close()
      // The files change on their own, as the row is at save time: only the fields go through this write.
      const done = await save(async () => {
        if (Object.keys(input).length > 0) await updateInvoice.mutateAsync({ id: opened.id, input })
      })
      if (!done) return
      close()
      toast({ title: t("invoices.sheet.toast.saved", { kind, number }) })
      return
    }
    if (!clientId) return
    const label = invoicePeriodLabel({ fromMonth: f.from < f.to ? f.from : null, yearMonth: f.to })
    const left = after ? rangeSuggestion(after, f.from, f.to).amount : 0
    const later = provisionalIn(after, covered)
    const rest = [
      left > 0 && t("invoices.sheet.toast.staysToInvoice", { amount: eurCents(left), period: label }),
      later.amount > 0 && `${t("invoices.provisional", { amount: eurCents(later.amount), covering: coveringLabel(later.covering) })}.`,
    ].filter(Boolean)
    const saved = await save((files) => createInvoice.mutateAsync({ clientId, ...invoiceInput(f), ...(files !== undefined && { files }) }))
    if (!saved) return
    const created = saved.value
    close()
    if (credit) return void toast({ title: t("invoices.sheet.toast.creditRecorded", { number }) })
    toast({
      title: t("invoices.sheet.toast.invoiceRecorded", {
        number,
        rest: rest.join(" ") || t("invoices.sheet.toast.nowInvoiced", { period: label }),
      }),
      action: (
        <ToastAction altText={t("accounting.undo")} onClick={() => deleteInvoice.mutate(created.id)}>
          {t("accounting.undo")}
        </ToastAction>
      ),
    })
  })

  function remove() {
    if (!opened) return
    deleteInvoice.mutate(opened.id, {
      onSuccess: () => {
        setConfirmDelete(false)
        close()
        toast({ title: t("invoices.sheet.toast.deleted", { kind, number: storedNumber }) })
      },
    })
  }

  const leave = useLeaveGuard(dirty, close)

  // Unsaved edits go only through Cancel or the close button, never a stray click beside the panel.
  const keepEdits = (e: Event) => {
    if (dirty) e.preventDefault()
  }

  const status = opened ? invoiceStatus(opened, new Date()) : null
  const title = opened
    ? t("invoices.sheet.titleOpened", { kind, number: storedNumber })
    : original
      ? t("invoices.sheet.titleCredit", { number: original.number })
      : t("invoices.sheet.titleRecord")
  const description = opened
    ? credit
      ? t("invoices.sheet.creditIntro", { name })
      : t("invoices.sheet.openedIntro", { name, period: invoicePeriodLabel(opened), date: formatDate(opened.createdAt, "d MMM yyyy") })
    : original
      ? t("invoices.sheet.creditIntro", { name })
      : clientId
        ? t("invoices.sheet.recordIntro", { name })
        : t("invoices.sheet.recordIntroPick")

  const customers = needsClient || customerPicked
    ? clients
        .map((c) => {
          const b = clientBilling({ clientId: c.id, engagements, timecards, invoices, today })
          return { client: c, toInvoice: toInvoice(b) }
        })
        .filter((r) => r.client.isActive || r.toInvoice > 0)
        .sort((a, b) => b.toInvoice - a.toInvoice || a.client.name.localeCompare(b.client.name))
    : []

  /** The customer picker: picking one re-opens the sheet on that client's suggestion, and on the file when one filled it. */
  const customerPicker = (field: { value: string; ref: RefCallBack }, hint: string) => (
    <div className="min-w-0 space-y-1.5">
      <Select value={field.value} onValueChange={(id) => onStateChange({ kind: "record", clientId: id, ...(fill && { fill }) })}>
        <FormControl>
          <SelectTrigger ref={field.ref}>
            <SelectValue placeholder={t("invoices.sheet.pickCustomer")} />
          </SelectTrigger>
        </FormControl>
        <SelectContent>
          {customers.map(({ client, toInvoice: amount }) => (
            <SelectItem key={client.id} value={client.id}>
              {client.name}
              {amount > 0 && ` · ${t("invoices.sheet.toInvoiceSuffix", { amount: eurCents(amount) })}`}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <FormDescription>{hint}</FormDescription>
      <FormMessage />
    </div>
  )

  const pickMonth = (onChange: (v: string) => void, v: string) => {
    onChange(v)
    // The amount follows the months: an old "enter the amount" error no longer holds.
    form.clearErrors(["amount", "vat"])
    void form.trigger("from")
  }

  const monthSelect = (field: { value: string; onChange: (v: string) => void; ref: RefCallBack }, end: "from" | "to") => {
    const trigger = (
      <SelectTrigger ref={field.ref} aria-label={t(end === "from" ? "invoices.sheet.from" : "invoices.sheet.to")} className="w-36">
        <SelectValue />
      </SelectTrigger>
    )
    return (
      <Select value={field.value} disabled={locked} onValueChange={(v) => pickMonth(field.onChange, v)}>
        {/* The visible label "Months covered" points at From; both keep their own name. */}
        {end === "from" ? <FormControl>{trigger}</FormControl> : trigger}
        <SelectContent>
          {monthOptions.map((m) => (
            <SelectItem key={m} value={m}>
              {formatYearMonth(m, "MMM yyyy")}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    )
  }

  return (
    <SheetContent
      side="right"
      className={CONTENT}
      onInteractOutside={keepEdits}
      onEscapeKeyDown={keepEdits}
      onCloseAutoFocus={restoreFocus}
      onClickCapture={leave.onClickCapture}
    >
      {leave.ask}
      <SheetHeader className={HEADER}>
        <div className="flex flex-wrap items-center gap-2">
          <SheetTitle>{title}</SheetTitle>
          {status && <StatusBadge status={status} />}
        </div>
        <SheetDescription>{description}</SheetDescription>
      </SheetHeader>

      <Form {...form}>
        {/* noValidate: every error is the form's own red line, never the browser's tooltip. */}
        <form noValidate className="flex min-h-0 flex-1 flex-col" onSubmit={submit}>
          <div className="flex flex-1 flex-col gap-7 overflow-y-auto px-6 py-5">
            {band}
            {needsClient ? (
              <FormField
                control={form.control}
                name="clientId"
                render={({ field }) => (
                  <FormItem className={ROW}>
                    <FormLabel className={LABEL}>{t("invoices.table.customer")}</FormLabel>
                    {customerPicker(
                      field,
                      fill
                        ? t("fill.invoice.customerNone", { vat: fill.invoice.customer.vat || "—", name: fill.invoice.customer.name })
                        : t("invoices.sheet.customersFirst"),
                    )}
                  </FormItem>
                )}
              />
            ) : (
              <>
                <Group title={state.kind !== "record" ? t("invoices.sheet.customerAndPeriod") : t("invoices.table.period")}>
                  {customerPicked ? (
                    <FormField
                      control={form.control}
                      name="clientId"
                      render={({ field }) => (
                        <FormItem className={ROW}>
                          <FieldLabel fromFile={customerFromFile}>{t("invoices.table.customer")}</FieldLabel>
                          {customerPicker(
                            field,
                            customerFromFile ? t("fill.invoice.customerHint", { vat: fill.invoice.customer.vat }) : t("fill.invoice.customerPicked", { name: fill.invoice.customer.name }),
                          )}
                        </FormItem>
                      )}
                    />
                  ) : (
                    state.kind !== "record" && (
                      <div className={ROW}>
                        <p className="text-sm font-medium">{t("invoices.table.customer")}</p>
                        <div className="min-w-0 space-y-1.5">
                          <p className="text-sm">
                            <ClientLink id={clientId}>{name}</ClientLink>
                          </p>
                          <p className="text-[0.8rem] text-muted-foreground">{t("invoices.sheet.customerFixed")}</p>
                        </div>
                      </div>
                    )
                  )}

                  <FormField
                    control={form.control}
                    name="from"
                    render={({ field }) => (
                      <FormItem className={ROW}>
                        <FormLabel className={LABEL}>{t("invoices.sheet.monthsCovered")}</FormLabel>
                        <div className="min-w-0 space-y-1.5">
                          <div className="flex flex-wrap items-center gap-2">
                            {monthSelect(field, "from")}
                            <span className="text-sm text-muted-foreground">{t("invoices.sheet.toWord")}</span>
                            <FormField control={form.control} name="to" render={({ field: to }) => monthSelect(to, "to")} />
                          </div>
                          <FormDescription>{locked ? t("invoices.fic.locked") : t("invoices.sheet.monthsHint")}</FormDescription>
                          <FormMessage />
                          {landsOn && !locked && (
                            <p className="text-[0.8rem] text-info-soft-foreground">
                              {t("invoices.sheet.landsOn", {
                                month: formatYearMonth(landsOn.yearMonth, "MMM yyyy"),
                                refs: landsOn.invoices.length > 0 ? ` (${landsOn.invoices.map((i) => i.number).join(", ")})` : "",
                              })}
                              {startFrom && (
                                <>
                                  {" "}
                                  <Button
                                    type="button"
                                    variant="link"
                                    className="h-auto p-0 text-[0.8rem] underline"
                                    onClick={() => pickMonth(field.onChange, startFrom)}
                                  >
                                    {t("invoices.sheet.startFrom", { month: formatYearMonth(startFrom, "MMM yyyy") })}
                                  </Button>
                                </>
                              )}
                            </p>
                          )}
                        </div>
                      </FormItem>
                    )}
                  />

                  <div className="space-y-1.5">
                    {/* One line per figure on a phone: Hours value goes, and Month takes what the figures
                        leave (w-full max-w-0), so a long contract name truncates instead of widening it. */}
                    <Table className="whitespace-nowrap text-xs">
                      <TableHeader>
                        <TableRow>
                          <TableHead className="h-8 w-full max-w-0">{t("invoices.sheet.month")}</TableHead>
                          <TableHead className="h-8 text-right">{t("invoices.sheet.hours")}</TableHead>
                          <TableHead className="hidden h-8 text-right sm:table-cell">{t("invoices.sheet.hoursValue")}</TableHead>
                          <TableHead className="h-8 text-right">{credit ? t("invoices.sheet.thisCredit") : t("invoices.sheet.thisInvoice")}</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {covered.map((ym) => {
                          const m = base.months.find((b) => b.yearMonth === ym)
                          const share = alone?.months.find((b) => b.yearMonth === ym)?.invoiced
                          const hours = m?.hours ?? 0
                          return (
                            <TableRow key={ym}>
                              <TableCell className="max-w-0 py-1.5 align-top">
                                {formatYearMonth(ym, "MMM yyyy")}
                                {own.length > 1 &&
                                  m?.contracts.map((l) => {
                                    const e = own.find((c) => c.id === l.engagementId)
                                    const label = e ? engagementLabel(e) : t("invoices.sheet.contract")
                                    return (
                                      <span key={l.engagementId} className="flex gap-1 text-muted-foreground">
                                        <span className="truncate" title={label}>
                                          <ContractLink id={e?.id}>{label}</ContractLink>
                                        </span>{" "}
                                        {l.hours} h · {eurCents(l.logged)}
                                      </span>
                                    )
                                  })}
                              </TableCell>
                              <TableCell className="py-1.5 text-right align-top tabular-nums">
                                {hours > 0 ? `${hours} h` : t("invoices.sheet.noHours")}
                              </TableCell>
                              <TableCell className="hidden py-1.5 text-right align-top tabular-nums sm:table-cell">
                                {hours > 0 && m?.logged != null ? eurCents(m.logged) : "—"}
                              </TableCell>
                              <TableCell className="py-1.5 text-right align-top tabular-nums">
                                {share === undefined ? "—" : eurCents(share)}
                              </TableCell>
                            </TableRow>
                          )
                        })}
                      </TableBody>
                    </Table>
                    {covered.length > 1 && (
                      <p className="text-[0.8rem] text-muted-foreground">
                        {t("invoices.sheet.splitHint")}
                      </p>
                    )}
                  </div>
                </Group>

                <Group title={t("invoices.sheet.amounts")}>
                  {locked && <p className="text-sm text-muted-foreground">{t("invoices.fic.locked")}</p>}
                  <FormField
                    control={form.control}
                    name="number"
                    render={({ field }) => (
                      <FormItem className={ROW}>
                        <FieldLabel fromFile={fromFile}>{credit ? t("invoices.sheet.creditNumber") : t("invoices.sheet.invoiceNumber")}</FieldLabel>
                        <div className="min-w-0 space-y-1.5">
                          <FormControl>
                            <Input
                              {...field}
                              disabled={locked}
                              placeholder={credit ? t("invoices.sheet.creditNumberExample", { year }) : t("invoices.sheet.invoiceNumberExample", { year })}
                              // Typing replaces the suggested number.
                              autoFocus={state.kind === "record"}
                              onFocus={state.kind === "record" ? (e) => e.currentTarget.select() : undefined}
                            />
                          </FormControl>
                          <FormDescription>
                            {initial.after && initial.values.number
                              ? t("invoices.sheet.numberNext", { after: initial.after })
                              : !opened && initial.values.number
                                ? t("invoices.sheet.numberCheck")
                                : t("invoices.sheet.numberPrinted", { kind })}
                          </FormDescription>
                          <FormMessage />
                        </div>
                      </FormItem>
                    )}
                  />

                  <FormField
                    control={form.control}
                    name="amount"
                    render={({ field }) => (
                      <FormItem className={ROW}>
                        <FieldLabel fromFile={fromFile}>{credit ? t("invoices.sheet.amountCredited") : t("invoices.sheet.netAmount")}</FieldLabel>
                        <div className="min-w-0 space-y-1.5">
                          <FormControl>
                            <MoneyInput
                              ref={field.ref}
                              name={field.name}
                              value={amount}
                              disabled={locked}
                              placeholder={t("invoices.sheet.amountExample")}
                              onBlur={field.onBlur}
                              onChange={(e) => field.onChange(e.target.value)}
                            />
                          </FormControl>
                          <FormDescription>
                            {credit ? (
                              creditHelp
                            ) : (
                              <>
                                {t("invoices.sheet.beforeVat")} {fromFile && `${t("fill.invoice.netHint")} `}
                                {parts ?? (inProgress ? (
                                  t(working?.invoiced ? "invoices.sheet.inProgressLeft" : "invoices.sheet.inProgress", {
                                    month: formatYearMonth(currentMonth, "MMMM"),
                                    hours: workedSoFar,
                                    amount: eurCents(leftNow),
                                  })
                                ) : (
                                  <>
                                    {opened
                                      ? t("invoices.sheet.notCovered", { amount: eurCents(suggestion.amount) })
                                      : t("invoices.sheet.notYetInvoiced", { amount: eurCents(suggestion.amount) })}
                                    {/* Hours only when they are what the figure is worth: no month partly invoiced. */}
                                    {suggestion.amount === suggestion.logged && ` (${suggestion.hours} h)`}
                                  </>
                                ))}
                                .
                                {values.amount !== null && suggestion.amount > 0 && net !== suggestion.amount && (
                                  <>
                                    {" "}
                                    <UseLink value={suggestion.amount} onClick={() => field.onChange(null)} />
                                  </>
                                )}
                              </>
                            )}
                          </FormDescription>
                          {(less > 0 || more > 0) && (
                            <p className="text-[0.8rem] text-muted-foreground">
                              {less > 0
                                ? t("invoices.sheet.lessThanHours", { amount: eurCents(less) })
                                : t("invoices.sheet.moreThanHours", { amount: eurCents(more) })}
                            </p>
                          )}
                          {original && net !== null && net > creditLeft && (
                            <p className="text-[0.8rem] text-info-soft-foreground">
                              {earlier.length === 0
                                ? t("invoices.sheet.moreThanNet", { number: original.number, amount: eurCents(creditLeft) })
                                : t("invoices.sheet.moreThanLeft", { number: original.number, amount: eurCents(creditLeft) })}
                            </p>
                          )}
                          <FormMessage />
                        </div>
                      </FormItem>
                    )}
                  />

                  <FormField
                    control={form.control}
                    name="vat"
                    render={({ field }) => (
                      <FormItem className={ROW}>
                        {/* self-start: a stretched grid cell would centre the label on the help text. */}
                        <div className={cn("flex flex-col items-start gap-1 self-start", LABEL)}>
                          <div className="flex items-center gap-2">
                            <FormLabel>{t("invoices.table.vat")}</FormLabel>
                            {!credit && <Badge variant="outline">{vatBadge}</Badge>}
                          </div>
                          {fromFile && <FromFileTag />}
                        </div>
                        <div className="min-w-0 space-y-1.5">
                          <FormControl>
                            <MoneyInput
                              ref={field.ref}
                              name={field.name}
                              value={vat}
                              disabled={locked}
                              onBlur={field.onBlur}
                              onChange={(e) => field.onChange(e.target.value)}
                            />
                          </FormControl>
                          <FormDescription>
                            {vatHelp}
                            {values.vat !== null && vatValue !== vatSuggested && (
                              <>
                                {" "}
                                {form.formState.dirtyFields.vat && `${t("invoices.sheet.vatChanged")} · `}
                                <UseLink value={vatSuggested} onClick={() => field.onChange(null)} />
                              </>
                            )}
                          </FormDescription>
                          <FormMessage />
                        </div>
                      </FormItem>
                    )}
                  />

                  <div className={ROW}>
                    <p className="text-sm font-medium">{credit ? t("invoices.sheet.backToCustomer") : t("invoices.sheet.totalInclVat")}</p>
                    <div className="min-w-0 space-y-1.5">
                      {/* Under the amounts it adds up; signed as the invoice list shows it. */}
                      <p className="pr-3 text-right font-semibold tabular-nums">
                        {net !== null && vatValue !== null ? eurCents(cents(sign(net + vatValue))) : "—"}
                      </p>
                      <p className="text-[0.8rem] text-muted-foreground">
                        {credit
                          ? t("invoices.sheet.creditTotalHint")
                          : t("invoices.sheet.totalHint")}
                      </p>
                    </div>
                  </div>
                </Group>

                {(!credit || opened) && (
                  <Group title={credit ? t("invoices.sheet.settlement") : t("invoices.sheet.payment")}>
                    {!credit && (
                      <FormField
                        control={form.control}
                        name="dueDate"
                        render={({ field }) => (
                          <FormItem className={ROW}>
                            <FieldLabel fromFile={fromFile && draftOfFile?.dueDate !== ""}>{t("invoices.sheet.dueDate")}</FieldLabel>
                            <div className="min-w-0 space-y-1.5">
                              <FormControl>
                                <Input type="date" className="w-44" {...field} />
                              </FormControl>
                              <FormDescription>
                                {fromFile && draftOfFile?.dueDate
                                  ? t("fill.invoice.dueHint")
                                  : initial.due
                                  ? t("invoices.sheet.dueBasis", {
                                      basis: t("invoices.sheet.dueTerms", {
                                        number: initial.due.terms.number,
                                        due: formatDate(initial.due.terms.due, "d MMM"),
                                        month: formatYearMonth(initial.due.terms.yearMonth, "MMM"),
                                      }),
                                    })
                                  : opened
                                    ? t("invoices.sheet.dueEmptyOpened")
                                    : t("invoices.sheet.dueEmpty")}
                              </FormDescription>
                              <FormMessage />
                            </div>
                          </FormItem>
                        )}
                      />
                    )}

                    {opened && (
                      <FormField
                        control={form.control}
                        name="paidDate"
                        render={({ field }) => (
                          <FormItem className={ROW}>
                            <FormLabel className={LABEL}>{credit ? t("invoices.settledOn") : t("invoices.paidOn")}</FormLabel>
                            <div className="min-w-0 space-y-1.5">
                              <div className="flex flex-wrap items-center gap-2">
                                <FormControl>
                                  <Input type="date" max={today} className="w-44" {...field} />
                                </FormControl>
                                <Button type="button" variant="outline" size="sm" onClick={() => field.onChange(today)}>
                                  {t("invoices.sheet.today")}
                                </Button>
                                <Button type="button" variant="ghost" size="sm" onClick={() => field.onChange("")}>
                                  {t("invoices.sheet.clear")}
                                </Button>
                              </div>
                              <FormDescription>
                                {credit ? t("invoices.sheet.settledHint") : t("invoices.sheet.paidHint")}
                              </FormDescription>
                              <FormMessage />
                            </div>
                          </FormItem>
                        )}
                      />
                    )}

                    {opened && accounts.length > 0 && (
                      <FormField
                        control={form.control}
                        name="paidAccountId"
                        render={({ field }) => (
                          <FormItem className={ROW}>
                            <FormLabel className={LABEL}>{credit ? t("invoices.sheet.refundedFrom") : t("invoices.sheet.intoAccount")}</FormLabel>
                            <div className="min-w-0 space-y-1.5">
                              <Select value={field.value || NOT_RECORDED} onValueChange={(v) => field.onChange(v === NOT_RECORDED ? "" : v)}>
                                <FormControl>
                                  <SelectTrigger className="w-full sm:w-64">
                                    <SelectValue />
                                  </SelectTrigger>
                                </FormControl>
                                <SelectContent>
                                  {accounts.map((a) => (
                                    <SelectItem key={a.id} value={a.id}>
                                      {a.name}
                                    </SelectItem>
                                  ))}
                                  <SelectItem value={NON_CASH}>{t("invoices.offset")}</SelectItem>
                                  <SelectItem value={NOT_RECORDED}>{t("invoices.sheet.notRecorded")}</SelectItem>
                                </SelectContent>
                              </Select>
                              <FormDescription>{t("invoices.sheet.accountHint")}</FormDescription>
                              <FormMessage />
                            </div>
                          </FormItem>
                        )}
                      />
                    )}
                  </Group>
                )}

                <Group title={t("invoices.sheet.files")}>
                  <InvoiceFileSlot stored={opened?.files ?? []} draft={fileDraft} onDraftChange={setFileDraft} noun="invoice" viewHref={opened ? `/invoices/${opened.id}/file` : undefined} unsaved={dirty} disabled={pending} />
                </Group>

                {target && opened && (
                  <FicBlock
                    invoice={target}
                    client={clients.find((c) => c.id === clientId) ?? null}
                    contractName={(id) => {
                      const contract = own.find((e) => e.id === id)
                      return contract ? engagementLabel(contract) : ""
                    }}
                    billing={base}
                    dirty={dirty}
                    offers={credit ? creditOffers(target, invoices, engagements) : null}
                  />
                )}

                <div className={cn(ROW, "rounded-lg bg-surface-subtle px-3 py-2.5")}>
                  <p className="text-sm font-medium">{t("invoices.sheet.afterSaving")}</p>
                  <p aria-live="polite" className="text-sm tabular-nums text-muted-foreground">
                    {toInvoice(current) === toInvoice(after ?? current) && provisionalNow === provisionalAfter && unpaidNow === unpaidAfter ? (
                      t("invoices.sheet.noChange")
                    ) : (
                      <>
                        {current.toInvoice !== null &&
                          `${t("invoices.sheet.toInvoiceChange", { from: eurCents(toInvoice(current)), to: eurCents(toInvoice(after ?? current)) })} · `}
                        {provisionalNow !== provisionalAfter &&
                          `${t("invoices.sheet.provisionalChange", { from: eurCents(provisionalNow), to: eurCents(provisionalAfter) })} · `}
                        {t("invoices.sheet.unpaidChange", { from: eurCents(unpaidNow), to: eurCents(unpaidAfter) })}
                      </>
                    )}
                  </p>
                </div>
              </>
            )}
          </div>

          <SheetFooter className="shrink-0 flex-row flex-wrap items-center gap-2 border-t border-hairline px-6 py-4 sm:justify-between sm:space-x-0">
            {/* Delete and Issue Credit Note, out of the way of Save: Delete is the menu's only red item. */}
            {opened && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button type="button" variant="ghost" size="icon-lg" aria-label={t("invoices.sheet.moreActions")}>
                    <MoreHorizontal aria-hidden />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start" side="top">
                  {!credit && (
                    <DropdownMenuItem onSelect={() => onStateChange({ kind: "credit", invoiceId: opened.id })}>
                      {t("invoices.sheet.issueCredit")}
                    </DropdownMenuItem>
                  )}
                  {!locked && (
                    <DropdownMenuItem variant="destructive" onSelect={() => setConfirmDelete(true)}>
                      {t("invoices.sheet.delete", { kind })}
                    </DropdownMenuItem>
                  )}
                </DropdownMenuContent>
              </DropdownMenu>
            )}
            <div className="ml-auto flex flex-wrap justify-end gap-2">
              <Button type="button" variant="outline" onClick={close}>
                {t("kit.cancel")}
              </Button>
              {/* Never silently disabled: a click shows every error and focuses the first. */}
              <Button type="submit" disabled={pending}>
                {pending
                  ? opened
                    ? t("kit.saving")
                    : t("invoices.sheet.recording")
                  : opened
                    ? t("invoices.sheet.save")
                    : credit
                      ? t("invoices.sheet.recordCredit")
                      : t("invoices.sheet.titleRecord")}
              </Button>
            </div>
          </SheetFooter>
        </form>
      </Form>

      {opened && (
        <ConfirmDeleteDialog
          open={confirmDelete}
          onOpenChange={setConfirmDelete}
          title={t("invoices.sheet.deleteTitle", { kind, number: storedNumber })}
          description={`${t("invoices.sheet.deleteBody", { kind })}${
            current.toInvoice !== null
              ? ` ${t("invoices.sheet.deleteEffect", { name, from: eurCents(toInvoice(current)), to: eurCents(toInvoice(base)) })}`
              : ""
          }${
            provisionalNow !== provisionalIn(base).amount
              ? ` ${t("invoices.sheet.provisionalChange", { from: eurCents(provisionalNow), to: eurCents(provisionalIn(base).amount) })}.`
              : ""
          }${
            orphaned.length
              ? ` ${t("invoices.sheet.deleteCredits", { name, numbers: orphaned.map((c) => c.number).join(", "), count: orphaned.length })}`
              : ""
          }`}
          confirmLabel={t("invoices.sheet.delete", { kind })}
          isPending={deleteInvoice.isPending}
          onConfirm={remove}
        />
      )}
    </SheetContent>
  )
}
