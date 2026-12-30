/** What an app invoice becomes in Fatture in Cloud. Pure: no token, no network, used by both sides. */
import { formatYearMonth } from "@alter-ego/kernel/dates"

import { creditsOn, invoiceClientId, periodMonths, type ClientBilling } from "@/lib/invoices"

import type { Engagement, Invoice } from "@/types"
import type { FicVatType } from "@/types/fic"

type Period = Pick<Invoice, "fromMonth" | "yearMonth">

const cents = (n: number) => Math.round(n * 100)

/**
 * An invoice as Fatture in Cloud reads it: a credit note (a negative one here) is a document type there, with
 * its signs flipped, so one whose VAT has the other sign stays wrong and is held. `|| 0`: never -0.
 */
export function positive<T extends Pick<Invoice, "amount" | "vat">>(invoice: T): T & { credit: boolean } {
  const credit = invoice.amount < 0
  return { ...invoice, amount: Math.abs(invoice.amount), vat: credit ? -invoice.vat || 0 : invoice.vat, credit }
}

/**
 * The invoices a credit note may correct: the customer's, those sharing a month with it first, then the others
 * (it may have been recorded for a later month), newest first in both. One is chosen only when it alone shares a month.
 */
export function creditOffers(credit: Invoice, invoices: Invoice[], engagements: Pick<Engagement, "id" | "clientId">[]) {
  const clientId = invoiceClientId(credit, engagements)
  const all = invoices
    .filter((i) => i.amount > 0 && clientId !== null && invoiceClientId(i, engagements) === clientId)
    .sort((a, b) => b.yearMonth.localeCompare(a.yearMonth) || b.createdAt.getTime() - a.createdAt.getTime())
  const covering = all.filter((i) => creditsOn(i, invoices, engagements).some((c) => c.id === credit.id))
  return { offers: [...covering, ...all.filter((i) => !covering.includes(i))], covering, chosen: covering.length === 1 ? covering[0].id : "" }
}

/** "December 2026", "October–December 2026": the period as the lines word it. */
export function periodWords(invoice: Period): string {
  const months = periodMonths(invoice)
  const last = formatYearMonth(invoice.yearMonth, "MMMM yyyy")
  if (months.length === 1) return last
  const sameYear = months[0].slice(0, 4) === invoice.yearMonth.slice(0, 4)
  return `${formatYearMonth(months[0], sameYear ? "MMMM" : "MMMM yyyy")}–${last}`
}

/**
 * One line per contract with hours in the covered months, each taking the share of the net its hours
 * value is of the total, the last one the remainder. One contract, or no hours: one line for it all.
 */
export function invoiceLines(
  invoice: Period & Pick<Invoice, "amount">,
  billing: Pick<ClientBilling, "months">,
  labels: { all: (period: string) => string; contract: (period: string, engagementId: string) => string },
): { name: string; net: number }[] {
  const covered = periodMonths(invoice)
  const value = new Map<string, number>()
  for (const month of billing.months) {
    if (!covered.includes(month.yearMonth)) continue
    for (const c of month.contracts) if (c.logged > 0) value.set(c.engagementId, (value.get(c.engagementId) ?? 0) + c.logged)
  }
  const period = periodWords(invoice)
  const total = [...value.values()].reduce((sum, v) => sum + v, 0)
  let rest = cents(invoice.amount)
  const lines = [...value].map(([id, v], k) => {
    const share = k === value.size - 1 ? rest : Math.round((cents(invoice.amount) * v) / total)
    rest -= share
    return { name: labels.contract(period, id), net: share / 100 }
  })
  return lines.length > 0 ? lines : [{ name: labels.all(period), net: invoice.amount }]
}

/** The number as Fatture in Cloud prints it: the number, then its numeration if there is one. */
export function printedNumber(document: { number: number; numeration?: string | null }): string {
  return `${document.number}${document.numeration ?? ""}`
}

/**
 * The VAT type to start the review at: the one whose rate is the invoice's VAT over its net, when that
 * is a whole rate. Never for 0%, whose nature the owner picks. Nothing is computed from the choice.
 */
export function matchVatType(invoice: Pick<Invoice, "amount" | "vat">, types: FicVatType[]): FicVatType | null {
  if (!invoice.vat || !invoice.amount) return null
  const rate = Math.round((invoice.vat / invoice.amount) * 100)
  if (Math.abs(Math.round(invoice.amount * rate) - cents(invoice.vat)) > 0) return null
  // The ordinary type of that rate before one with a nature (split payment and the like).
  const matches = types.filter((t) => t.value === rate).sort((a, b) => Number(!!a.eiType) - Number(!!b.eiType) || a.id - b.id)
  return matches[0] ?? null
}

/** The create request's body. It names no `number`: Fatture in Cloud assigns it. */
export function toIssuedDocument(input: {
  /** The Fatture in Cloud client, its details as read there: Fatture in Cloud doesn't fill them in. */
  client: { id: number } & Record<string, unknown>
  /** "YYYY-MM-DD". */
  date: string
  dueDate: string
  amount: number
  vat: number
  lines: { name: string; net: number }[]
  vatTypeId: number
  method: { id: number; ei_payment_method?: string | null; bank_iban?: string | null; bank_name?: string | null; bank_beneficiary?: string | null }
  accountId: number | null
  /** For a credit note, the invoice it corrects; its date is "YYYY-MM-DD". */
  corrects?: { number: string; date: string }
}) {
  const { method } = input
  const bank = Object.fromEntries(
    (["bank_iban", "bank_name", "bank_beneficiary"] as const).flatMap((k) => (method[k] ? [[k, method[k]]] : [])),
  )
  return {
    data: {
      type: input.corrects ? "credit_note" : "invoice",
      // Fatture in Cloud wants the customer marked for e-invoicing too.
      entity: { ...input.client, e_invoice: true },
      date: input.date,
      e_invoice: true,
      ei_data: {
        ...(method.ei_payment_method && { payment_method: method.ei_payment_method }),
        ...bank,
        ...(input.corrects && { invoice_number: input.corrects.number, invoice_date: input.corrects.date }),
      },
      payment_method: { id: method.id },
      items_list: input.lines.map((l) => ({ name: l.name, net_price: l.net, qty: 1, vat: { id: input.vatTypeId } })),
      payments_list: [
        {
          amount: (cents(input.amount) + cents(input.vat)) / 100,
          due_date: input.dueDate,
          status: "not_paid",
          ...(input.accountId !== null && { payment_account: { id: input.accountId } }),
        },
      ],
    },
    // The recorded total can be a cent or more off the document's own, which would refuse the create:
    // the instalment follows the document, and `amountMismatch` then holds the send.
    options: { fix_payments: true },
  }
}
