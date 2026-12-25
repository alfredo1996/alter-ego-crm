/**
 * Fatture in Cloud's `ei_status`, in the app's words. The one place that reads its values, after its table:
 * https://developers.fattureincloud.it/docs/guides/e-invoice-management/
 */
import type { Invoice } from "@/types"

type Tone = "success" | "info" | "danger" | "neutral"
// Written out, so the catalog check sees each key used.
const WORDS = {
  waiting: "invoices.sdi.status.waiting",
  delivered: "invoices.sdi.status.delivered",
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
// its outcomes with nothing left to do. A `rejected` one "must be corrected", so like `discarded` it may be sent
// again; `no_response` may still be answered; the rest are on their way or ask for a new try.
const STATUS: Record<string, [keyof typeof WORDS, Tone, final?: true]> = {
  attempt: ["waiting", "info"],
  pending: ["waiting", "info"],
  processing: ["waiting", "info"],
  sent: ["delivered", "success", true],
  not_delivered: ["notDelivered", "info", true],
  discarded: ["rejected", "danger"],
  error: ["error", "danger"],
  missing: ["missing", "danger"],
  not_sent: ["notSent", "neutral"],
  accepted: ["accepted", "success", true],
  manual_accepted: ["accepted", "success", true],
  rejected: ["customerRejected", "danger"],
  manual_rejected: ["customerRejected", "danger", true],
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

const FRESH_MS = 5 * 60 * 1000
const MOST = 40

/** The sent invoices to ask about: still able to change, not just read, in the connected company, newest first. */
export function sdiToRead(invoices: Invoice[], now: Date, companyId: number): Invoice[] {
  return invoices
    .filter(({ fic }) => {
      if (!fic?.sentAt || (fic.companyId !== undefined && fic.companyId !== companyId)) return false
      return !fic.sdi || (!sdiLabel(fic.sdi.status).final && now.getTime() - fic.sdi.checkedAt.getTime() >= FRESH_MS)
    })
    .sort((a, b) => b.fic!.sentAt!.getTime() - a.fic!.sentAt!.getTime())
    .slice(0, MOST)
}
