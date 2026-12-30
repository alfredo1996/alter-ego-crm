/** What every `/api/fic/*` route does: the owner check, the answers, the invoice it is about. */
import { getServerDb } from "@/lib/backend/server-db"
import { FicError, FicRateLimitError, FicRefusedError, ficToken } from "@/lib/fic/client"
import { ficDocument, ficRejection } from "@/lib/fic/documents"
import { positive, printedNumber } from "@/lib/fic/invoice"
import { notIssued, wentToSdi } from "@/lib/fic/sdi"
import { getAdminAuth } from "@/lib/firebase-admin-client"
import { invoiceClientId } from "@/lib/invoices"
import { isOwner } from "@/lib/owner-uid"
import { isModuleOn } from "@/modules"

import type { Invoice, InvoiceFic } from "@/types"

export const ficReply = (body: object, status = 200, headers: Record<string, string> = {}) =>
  Response.json(body, { status, headers: { ...headers, "Cache-Control": "no-store" } })

/**
 * The owner's uid, or the answer to give instead. Owner only, by the Firebase ID token in the
 * Authorization header: the deployment has one Fatture in Cloud token, the owner's.
 */
export async function ficOwner(request: Request): Promise<string | Response> {
  if (!isModuleOn("accounting")) return ficReply({ error: "not_found" }, 404)
  const idToken = request.headers.get("authorization")?.match(/^Bearer (.+)$/i)?.[1]
  if (!idToken) return ficReply({ error: "unauthorized" }, 401)
  let userId: string
  try {
    userId = (await getAdminAuth().verifyIdToken(idToken)).uid
  } catch {
    return ficReply({ error: "unauthorized" }, 401)
  }
  return isOwner(userId) ? userId : ficReply({ error: "forbidden" }, 403)
}

/** `ficOwner`, plus a token to call with. */
export async function ficCaller(request: Request): Promise<string | Response> {
  const owner = await ficOwner(request)
  if (typeof owner !== "string" || ficToken()) return owner
  return ficReply({ error: "not_set_up" }, 409)
}

/** A failed call, as the page reads it: a refusal and Fatture in Cloud's own words are passed on. */
export function ficFailure(error: unknown): Response {
  if (error instanceof FicRefusedError) {
    const { reason, scope, message } = error
    return ficReply({ error: "refused", reason, scope, message }, 422)
  }
  if (error instanceof FicRateLimitError) {
    return ficReply({ error: "rate_limited" }, 429, error.retryAfter ? { "Retry-After": String(error.retryAfter) } : {})
  }
  if (error instanceof FicError && error.status !== null && error.status >= 400 && error.status < 500) {
    return ficReply({ error: "fic", messages: ficMessages(error) }, 422)
  }
  if (error instanceof FicError) return ficReply({ error: "unreachable" }, 502)
  console.error("[fic]", error instanceof Error ? error.name : typeof error)
  return ficReply({ error: "internal" }, 500)
}

/** Every line Fatture in Cloud said, or the error's own when it said nothing. */
export function ficMessages(error: FicError): string[] {
  const said = [error.apiMessage, ...error.details].filter((m): m is string => !!m)
  return said.length > 0 ? [...new Set(said)] : [error.message]
}

/**
 * The invoice the route is about, its customer included; null when there is none, or its amount is 0. A credit
 * note comes positive and says so (`credit`): every route reads it through here, so none deals with signs.
 */
export async function ficInvoice(userId: string, invoiceId: string) {
  const db = getServerDb()
  const invoice = (await db.getInvoices(userId)).find((i) => i.id === invoiceId)
  if (!invoice || invoice.amount === 0) return null
  const [clients, engagements] = await Promise.all([db.getClients(userId), db.getEngagements(userId)])
  const clientId = invoiceClientId(invoice, engagements)
  return { invoice: positive(invoice), client: clients.find((c) => c.id === clientId) ?? null }
}

/** The answer that stops a review: no client there has the VAT number, or more than one does. */
export function clientStop(matches: { name: string }[], name: string, vatNumber: string | null) {
  return { state: "client_missing" as const, name, vatNumber, ...(matches.length > 1 && { duplicates: matches.map((m) => m.name) }) }
}

/** Whether the link names a company that is not the connected one. */
export const otherCompany = (fic: InvoiceFic, companyId: number) => fic.companyId !== undefined && fic.companyId !== companyId

/**
 * May this invoice be credited, and as what: why SDI never issued it (null: it did), and the number and date
 * the credit note names. Fatture in Cloud's when it is linked in the connected company and still there; one
 * deleted there, or another company's, is judged by what is stored.
 */
export async function creditable(companyId: number, original: Invoice) {
  const { fic } = original
  const theirs = fic && !otherCompany(fic, companyId) ? await ficDocument(companyId, fic.documentId) : null
  return {
    reason: fic ? notIssued(fic, theirs?.ei_status) : null,
    number: theirs ? printedNumber(theirs) : original.number,
    date: theirs?.date ?? null,
  }
}

/**
 * The recorded VAT (as `positive` gives it) against Fatture in Cloud's, when they differ by more than a cent or it
 * gave none. A credit note's sign there is dropped: Fatture in Cloud doesn't document the sign of its `amount_vat`.
 */
export function vatMismatch({ vat: recorded, credit }: { vat: number; credit: boolean }, amountVat: number | null | undefined) {
  const fic = amountVat == null ? null : credit ? Math.abs(amountVat) : amountVat
  const same = fic != null && Math.abs(Math.round(fic * 100) - Math.round(recorded * 100)) <= 1
  return same ? null : { recorded, fic }
}

/** The status just read, as stored: a discarded one with SDI's reason. */
export async function ficSdi(companyId: number, documentId: number, status: string) {
  const why = status === "discarded" ? await ficRejection(companyId, documentId) : { reason: null, code: null, date: null }
  return { status, ...why, checkedAt: new Date() }
}

/**
 * Records a send the app only noticed: the document went to SDI and the link has no day. Gives the link as it
 * now stands, or null when there is nothing to notice. The document went, so nothing that fails here hides it.
 */
export async function ficNotice(userId: string, invoiceId: string, companyId: number, fic: InvoiceFic, status: string | null | undefined): Promise<InvoiceFic | null> {
  if (fic.sentAt || !wentToSdi(status)) return null
  // SDI's reason is a second call: without it the status is stored all the same, and the refresh reads it again.
  const sdi = await ficSdi(companyId, fic.documentId, status!).catch((error: unknown) => {
    if (!(error instanceof FicError)) throw error
    return { status: status!, reason: null, code: null, date: null, checkedAt: new Date() }
  })
  const noticed: InvoiceFic = { ...fic, sentAt: new Date(), noticed: true, sdi }
  try {
    const db = getServerDb()
    // ponytail: the app's own send can still land between this read and the write; a transaction if that shows.
    const now = (await db.getInvoices(userId)).find((i) => i.id === invoiceId)?.fic
    // Unlinked or linked to another document meanwhile: nothing is written there. The one read did go, so it is
    // still said: a send must not follow.
    if (now?.documentId !== fic.documentId) return noticed
    // The app's own send got there first: its day stands.
    if (now.sentAt) return now
    await db.setInvoiceFic(userId, invoiceId, noticed)
  } catch (error) {
    console.error("[fic] send not stored", error instanceof Error ? error.name : typeof error)
  }
  return noticed
}
