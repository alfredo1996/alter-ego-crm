/**
 * Fatture in Cloud's `ei_status`, in the app's words. The one place that reads its values, after its table:
 * https://developers.fattureincloud.it/docs/guides/e-invoice-management/
 */
import type { Invoice, InvoiceFic } from "@/types"

type Tone = "success" | "info" | "danger" | "neutral"
// Written out, so the catalog check sees each key used.
const WORDS = {
  waiting: "invoices.sdi.status.waiting",
  sent: "invoices.sdi.status.sent",
  notDelivered: "invoices.sdi.status.notDelivered",
  rejected: "invoices.sdi.status.rejected",
  error: "invoices.sdi.status.error",
  missing: "invoices.sdi.status.missing",
  notSent: "invoices.sdi.status.notSent",
  accepted: "invoices.sdi.status.accepted",
  customerRejected: "invoices.sdi.status.customerRejected",
  noResponse: "invoices.sdi.status.noResponse",
  unknown: "invoices.sdi.status.unknown",
} as const

// `final`: SDI and the customer have said all they will, so it is not read again. The table marks none; these are
// its outcomes with nothing left to do. A `rejected` or `manual_rejected` one is to be corrected, so like
// `discarded` it may be sent again; `no_response` may still be answered; the rest are on their way or ask for a new
// try. `sent` says only "The invoice was sent", so a discard or an answer may still follow: it is read for SENT_FOR_MS.
// ponytail: it reads "Sent", not "Delivered", until a real invoice shows what Fatture in Cloud does.
const STATUS: Record<string, [keyof typeof WORDS, Tone, final?: true]> = {
  attempt: ["waiting", "info"],
  pending: ["waiting", "info"],
  processing: ["waiting", "info"],
  sent: ["sent", "success"],
  not_delivered: ["notDelivered", "info", true],
  discarded: ["rejected", "danger"],
  error: ["error", "danger"],
  missing: ["missing", "danger"],
  not_sent: ["notSent", "neutral"],
  accepted: ["accepted", "success", true],
  manual_accepted: ["accepted", "success", true],
  rejected: ["customerRejected", "danger"],
  manual_rejected: ["customerRejected", "danger"],
  no_response: ["noResponse", "info"],
}

export function sdiLabel(status: string) {
  const [word, tone, final = false] = Object.hasOwn(STATUS, status) ? STATUS[status] : (["unknown", "neutral"] as const)
  return {
    key: WORDS[word],
    tone,
    final,
    /** Said whole, without "SDI · " in front. */
    bare: word === "rejected" || word === "notSent",
  }
}

/** Where a document created there stands: not sent, or what SDI said last (sent and never read = waiting). */
export const sdiStatus = ({ sentAt, sdi }: InvoiceFic) => (sentAt ? (sdi?.status ?? "pending") : "not_sent")

const neverReached = (status: string) => status === "not_sent" || status === "error" || status === "missing"

/** Whether a live `ei_status` says the document already went to SDI, rejected or not. An unknown word doesn't. */
export const wentToSdi = (status: string | null | undefined) => !!status && Object.hasOwn(STATUS, status) && !neverReached(status)

/**
 * Why an invoice SDI never issued can't be credited, or null: `live` is Fatture in Cloud's `ei_status` read now,
 * else what is stored here stands. Waiting or an unknown word counts as issued.
 */
export function notIssued(fic: InvoiceFic, live?: string | null): "rejected" | "not_sent" | null {
  const status = live ?? sdiStatus(fic)
  if (status === "discarded") return "rejected"
  return neverReached(status) ? "not_sent" : null
}

const FRESH_MS = 5 * 60 * 1000
/** How long after it was sent a `sent` one is read again. */
const SENT_FOR_MS = 15 * 24 * 60 * 60 * 1000
const MOST = 40

/**
 * The sent invoices to ask about: still able to change, not just read, in the connected company (any, when none
 * is given), `first` ahead of the rest and then the newest.
 */
export function sdiToRead(invoices: Invoice[], now: Date, companyId?: number, first?: string): Invoice[] {
  return invoices
    .filter(({ fic }) => {
      if (!fic?.sentAt || (companyId !== undefined && fic.companyId !== undefined && fic.companyId !== companyId)) return false
      if (!fic.sdi) return true
      if (sdiLabel(fic.sdi.status).final || (fic.sdi.status === "sent" && now.getTime() - fic.sentAt.getTime() >= SENT_FOR_MS)) return false
      return now.getTime() - fic.sdi.checkedAt.getTime() >= FRESH_MS
    })
    .sort((a, b) => Number(b.id === first) - Number(a.id === first) || b.fic!.sentAt!.getTime() - a.fic!.sentAt!.getTime())
    .slice(0, MOST)
}
