/**
 * What Fatture in Cloud is asked to do for one of the app's invoices: the rules the `/api/fic/*` routes and the
 * MCP tools share, so no check is written twice. Server only. The caller has already checked the owner and the
 * token. Every answer is a typed value; a failed read throws the client's error. Create and send are each a
 * `prepare` (every read and check, no write to Fatture in Cloud) and a `do`, which prepares again, then writes.
 */
import { isoDateInRome } from "@alter-ego/kernel/dates"

import { getServerDb } from "@/lib/backend/server-db"
import { FicError, FicRateLimitError, FicRefusedError, ficCompany } from "@/lib/fic/client"
import {
  ficAboutOne,
  ficClientsByVat,
  ficCreateDocument,
  ficDocument,
  ficEiStatus,
  ficPaymentAccounts,
  ficPaymentMethods,
  ficRejection,
  ficSendEInvoice,
  ficUnanswered,
  ficVatTypes,
} from "@/lib/fic/documents"
import { positive, printedNumber, toIssuedDocument } from "@/lib/fic/invoice"
import { notIssued, sdiToRead, wentToSdi } from "@/lib/fic/sdi"
import { invoiceClientId } from "@/lib/invoices"

import type { Invoice, InvoiceFic } from "@/types"
import type { FicAmountMismatch, FicCreateBody, FicCreated, FicDocument, FicOptions, FicSent } from "@/types/fic"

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
 * The recorded net and VAT (as `positive` gives them) against Fatture in Cloud's: each that differs by more than a
 * cent, or that it gave none of, net first. A credit note's sign there is dropped: Fatture in Cloud doesn't
 * document the sign of its amounts. The total and the amount due are not compared: stamp duty and a withholding
 * added there move them.
 */
export function amountMismatch(
  { amount, vat, credit }: { amount: number; vat: number; credit: boolean },
  { amount_net, amount_vat }: { amount_net?: number | null; amount_vat?: number | null },
): FicAmountMismatch {
  return ([["net", amount, amount_net], ["vat", vat, amount_vat]] as const).flatMap(([what, recorded, there]) => {
    const fic = there == null ? null : credit ? Math.abs(there) : there
    const same = fic != null && Math.abs(Math.round(fic * 100) - Math.round(recorded * 100)) <= 1
    return same ? [] : [{ what, recorded, fic }]
  })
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

// ─── What the review needs ───────────────────────────────────────────────────

export async function ficReview(userId: string, invoiceId: string) {
  const found = await ficInvoice(userId, invoiceId)
  if (!found) return { state: "not_found" as const }
  const name = found.client?.name ?? ""
  const vatNumber = found.client?.vatNumber ?? null
  const { id } = await ficCompany()
  const matches = await ficClientsByVat(id, vatNumber)
  if (matches.length !== 1) return clientStop(matches, name, vatNumber)
  const [client] = matches

  const [vatTypes, methods, accounts] = await Promise.all([ficVatTypes(id), ficPaymentMethods(id), ficPaymentAccounts(id)])
  const options: Extract<FicOptions, { state: "ready" }> = {
    state: "ready",
    client: { name: client.name, vatNumber: vatNumber! },
    vatTypes,
    methods: methods.map((m) => ({ id: m.id, name: m.name, isDefault: !!m.is_default, defaultAccountId: m.default_payment_account?.id ?? null })),
    accounts,
  }
  return { state: "ready" as const, companyId: id, options }
}

// ─── Create ──────────────────────────────────────────────────────────────────

/**
 * What is being written by THIS process: a second create or send of the same invoice meanwhile (a client that
 * timed out and calls again) is refused. It does not cover another instance of the server, nor the stdio server,
 * nor a restart, nor a retry after the first call ended without an answer.
 * ponytail: a claim on the link in a transaction covers the other processes.
 */
const writing = new Set<string>()

async function once<T, B>(claim: string, busy: B, write: () => Promise<T>): Promise<T | B> {
  if (writing.has(claim)) return busy
  writing.add(claim)
  try {
    return await write()
  } finally {
    writing.delete(claim)
  }
}

/** The invoice to create, or why there is nothing to: asked before anything is read in Fatture in Cloud. */
export async function ficCreatable(userId: string, invoiceId: string) {
  const found = await ficInvoice(userId, invoiceId)
  if (!found) return { state: "not_found" as const }
  if (found.invoice.fic) return { state: "already_created" as const }
  return { state: "creatable" as const, ...found }
}

export async function ficPrepareCreate(userId: string, invoiceId: string, review: FicCreateBody) {
  const found = await ficCreatable(userId, invoiceId)
  if (found.state !== "creatable") return found
  const { invoice, client } = found
  const net = review.lines.reduce((sum, l) => sum + Math.round(l.net * 100), 0)
  if (net !== Math.round(invoice.amount * 100)) return { state: "lines_mismatch" as const }

  // Only a credit note corrects one: the row was turned round while the review was open.
  if (review.corrects && !invoice.credit) return { state: "not_a_credit" as const }
  // The invoice a credit note corrects: one of the same customer's, never another credit note.
  let original: NonNullable<Awaited<ReturnType<typeof ficInvoice>>>["invoice"] | null = null
  if (invoice.credit) {
    const other = review.corrects && (await ficInvoice(userId, review.corrects.invoiceId))
    if (!other || other.invoice.credit || !client || other.client?.id !== client.id) return { state: "not_correctable" as const }
    original = other.invoice
  }

  const { id: companyId } = await ficCompany()
  const matches = await ficClientsByVat(companyId, client?.vatNumber ?? null)
  if (matches.length !== 1) return clientStop(matches, client?.name ?? "", client?.vatNumber ?? null)
  const [ficClient] = matches
  const method = (await ficPaymentMethods(companyId)).find((m) => m.id === review.paymentMethodId)
  if (!method) return { state: "no_method" as const }

  let corrects: { number: string; date: string } | undefined
  if (original) {
    const { reason, number, date: theirs } = await creditable(companyId, original)
    if (reason) return { state: "nothing_to_credit" as const, reason, number }
    const date = theirs ?? review.corrects!.date
    if (!date) return { state: "no_date" as const, number }
    if (date > review.date) return { state: "after_credit" as const, number, date }
    corrects = { number, date }
  }

  const document = toIssuedDocument({
    client: ficClient,
    date: review.date,
    dueDate: invoice.dueDate ? isoDateInRome(invoice.dueDate) : review.date,
    amount: invoice.amount,
    vat: invoice.vat,
    lines: review.lines,
    vatTypeId: review.vatTypeId,
    method,
    accountId: review.paymentAccountId,
    corrects,
  })
  return { state: "ready" as const, invoice, client, companyId, original, corrects, document }
}

type CreateStop = Exclude<Awaited<ReturnType<typeof ficPrepareCreate>>, { state: "ready" }>
type Created = Extract<FicCreated, { state: "created" }>
export type FicCreateResult =
  | CreateStop
  | { state: "in_flight" }
  /** Fatture in Cloud may have it: no answer, or it was made and the link not stored. */
  | { state: "maybe_created"; documentId?: number; number?: string }
  | (Omit<Created, "fic"> & { fic: InvoiceFic })

/** Creates the e-invoice, links it, writes back the number it was given, and runs the checks a send would (a dry run). */
export function ficCreate(userId: string, invoiceId: string, review: FicCreateBody): Promise<FicCreateResult> {
  return once<FicCreateResult, FicCreateResult>(`create:${invoiceId}`, { state: "in_flight" }, async () => {
    const ready = await ficPrepareCreate(userId, invoiceId, review)
    if (ready.state !== "ready") return ready
    const { invoice, companyId, original } = ready

    let document
    try {
      document = await ficCreateDocument(companyId, ready.document)
    } catch (error) {
      // The document may exist, and a retry would make a second.
      if (ficUnanswered(error)) return { state: "maybe_created" }
      throw error
    }

    const fic = { documentId: document.id, companyId, createdAt: new Date(), sentAt: null, ...(original && { corrects: original.id }) }
    const number = printedNumber(document)
    try {
      await getServerDb().setInvoiceFic(userId, invoice.id, fic, number)
    } catch (error) {
      // The document exists but nothing says so here: a plain failure would invite a second one.
      console.error("[fic] link not stored", error instanceof Error ? error.name : typeof error)
      return { state: "maybe_created", documentId: document.id, number }
    }

    let checks: { passed: boolean; messages: string[] } = { passed: true, messages: [] }
    try {
      await ficSendEInvoice(companyId, document.id, true)
    } catch (error) {
      // The document exists and is linked: whatever stopped the checks is said, not thrown.
      if (!(error instanceof FicError)) throw error
      checks = { passed: false, messages: ficMessages(error) }
    }
    // What the document kept, not what was sent: without it the send is held.
    const { invoice_number, invoice_date } = (original && document.ei_data) || {}
    return {
      state: "created",
      fic,
      number,
      url: document.url ?? null,
      checks,
      amountMismatch: amountMismatch(invoice, document),
      corrects: invoice_number && invoice_date ? { number: invoice_number, date: invoice_date } : null,
    }
  })
}

// ─── Send ────────────────────────────────────────────────────────────────────

/** A send's answer as the page reads it, `fic` as stored. */
type Held = Exclude<FicSent, { state: "sent" | "already_sent" }>

export async function ficPrepareSend(userId: string, invoiceId: string) {
  const found = await ficInvoice(userId, invoiceId)
  if (!found) return { state: "not_found" as const }
  const { invoice, client } = found
  if (!invoice.fic) return { state: "not_created" as const }
  // A page that didn't know: the same answer as for one only noticed now.
  if (invoice.fic.sentAt) return { state: "already_sent" as const, fic: invoice.fic }

  const { id: companyId } = await ficCompany()
  if (otherCompany(invoice.fic, companyId)) return { state: "other_company" as const }
  const document = await ficDocument(companyId, invoice.fic.documentId)
  if (!document) {
    await getServerDb().setInvoiceFic(userId, invoice.id, null)
    return { state: "gone" as const }
  }
  // Sent from their site, or by a press of ours that got no answer.
  const noticed = await ficNotice(userId, invoice.id, companyId, invoice.fic, document.ei_status)
  if (noticed) return { state: "already_sent" as const, fic: noticed }
  const mismatch = amountMismatch(invoice, document)
  if (mismatch.length) return { state: "amount_mismatch" as const, amountMismatch: mismatch }
  if (invoice.credit) {
    if (!document.ei_data?.invoice_number || !document.ei_data.invoice_date) return { state: "no_reference" as const }
    // SDI may have rejected it, or it may have been deleted there, since the credit note was created.
    const original = (await getServerDb().getInvoices(userId)).find((i) => i.id === invoice.fic!.corrects)
    if (original) {
      const { reason, number } = await creditable(companyId, original)
      if (reason) return { state: "nothing_to_credit" as const, reason, number }
    }
  }
  return { state: "ready" as const, invoice, client, companyId, document, fic: invoice.fic }
}

export type FicSendResult =
  | Exclude<Awaited<ReturnType<typeof ficPrepareSend>>, { state: "ready" }>
  | Extract<Held, { state: "failed" }>
  | { state: "in_flight" }
  /** It left and nothing says what became of it. */
  | { state: "maybe_sent" }
  | { state: "sent"; fic: InvoiceFic; saved?: false }

/** Sends the created e-invoice to SDI. It can't be withdrawn, so it checks everything again first. */
export function ficSend(userId: string, invoiceId: string): Promise<FicSendResult> {
  return once<FicSendResult, FicSendResult>(`send:${invoiceId}`, { state: "in_flight" }, async () => {
    const ready = await ficPrepareSend(userId, invoiceId)
    if (ready.state !== "ready") return ready
    const { invoice, companyId, document } = ready
    try {
      await ficSendEInvoice(companyId, document.id, false)
    } catch (error) {
      // Not a failure to try again at once.
      if (ficUnanswered(error)) return { state: "maybe_sent" }
      const refused = error instanceof FicRefusedError || error instanceof FicRateLimitError
      if (!refused && error instanceof FicError && error.status !== null && error.status < 500) {
        return { state: "failed", messages: ficMessages(error) }
      }
      throw error
    }
    const fic = { ...ready.fic, sentAt: new Date() }
    try {
      await getServerDb().setInvoiceFic(userId, invoice.id, fic)
    } catch (error) {
      // SDI has it: say so, rather than leave Send offered on an error.
      console.error("[fic] send not stored", error instanceof Error ? error.name : typeof error)
      return { state: "sent", fic, saved: false }
    }
    return { state: "sent", fic }
  })
}

// ─── Read ────────────────────────────────────────────────────────────────────

/** `FicDocument` with its dates as dates: what the sheet reads of a linked document. */
export type FicLinked =
  | { state: "not_found" }
  | { state: "gone"; notIssued: Extract<FicDocument, { state: "gone" }>["notIssued"] }
  | { state: "other_company"; notIssued: Extract<FicDocument, { state: "gone" }>["notIssued"]; fic?: InvoiceFic }
  /** `status`: the live `ei_status`, for the connector's words; the route leaves it out. */
  | (Omit<Extract<FicDocument, { state: "linked" }>, "fic"> & { fic?: InvoiceFic; status: string | null })

/** The linked document; one deleted in Fatture in Cloud clears the link, one found sent is recorded so. */
export async function ficLinked(userId: string, invoiceId: string): Promise<FicLinked> {
  const found = await ficInvoice(userId, invoiceId)
  if (!found?.invoice.fic) return { state: "not_found" }
  const { invoice } = found
  const { id: companyId } = await ficCompany()
  // Another company's "not found" says nothing about this document: the link stays.
  if (otherCompany(invoice.fic!, companyId)) {
    return { state: "other_company", notIssued: notIssued(invoice.fic!), ...(invoice.fic!.sentAt && { fic: invoice.fic! }) }
  }
  const document = await ficDocument(companyId, invoice.fic!.documentId)
  if (!document) {
    // Read before the link goes: after that it looks recorded by hand.
    const reason = notIssued(invoice.fic!)
    await getServerDb().setInvoiceFic(userId, invoice.id, null)
    return { state: "gone", notIssued: reason }
  }
  // Sent already, as stored or as just noticed: the page may not know.
  const sent = invoice.fic!.sentAt ? invoice.fic : await ficNotice(userId, invoice.id, companyId, invoice.fic!, document.ei_status)
  const { invoice_number: number, invoice_date: date } = document.ei_data ?? {}
  return {
    state: "linked",
    status: document.ei_status ?? null,
    url: document.url ?? null,
    amountMismatch: amountMismatch(invoice, document),
    corrects: invoice.credit && number && date ? { number, date } : null,
    number: printedNumber(document),
    date: document.date ?? null,
    notIssued: notIssued(invoice.fic!, document.ei_status),
    ...(sent && { fic: sent }),
  }
}

/**
 * What SDI says of the sent invoices, read and stored on each: one at a time, `first` ahead. What was not read
 * keeps its last status and is listed in `unread`: one document's failure is passed over, any other stops there.
 * `stopped` is that other one, or the last when nothing at all was read: the caller says it, after what was written.
 */
export async function ficRefresh(userId: string, first?: string) {
  const db = getServerDb()
  const invoices = await db.getInvoices(userId)
  const now = new Date()
  const written: { id: string; fic: InvoiceFic | null }[] = []
  const unread: { id: string; error: FicError }[] = []
  let stopped: FicError | undefined
  // With nothing that could be read, not even the company is asked for.
  if (sdiToRead(invoices, now).length === 0) return { invoices, written, unread, stopped }
  const { id: companyId } = await ficCompany()
  for (const invoice of sdiToRead(invoices, now, companyId, first)) {
    const { documentId } = invoice.fic!
    // Gone in Fatture in Cloud: the link is cleared, as when its sheet finds it gone.
    let fic: InvoiceFic | null = null
    try {
      const status = await ficEiStatus(companyId, documentId)
      if (status !== null) {
        fic = { ...invoice.fic!, sdi: await ficSdi(companyId, documentId, status) }
      }
    } catch (error) {
      if (!(error instanceof FicError)) throw error
      unread.push({ id: invoice.id, error })
      if (ficAboutOne(error)) continue
      stopped = error
      break
    }
    await db.setInvoiceFic(userId, invoice.id, fic)
    written.push({ id: invoice.id, fic })
  }
  // Nothing read at all: the page must not say it was.
  if (written.length === 0) stopped ??= unread.at(-1)?.error
  return { invoices, written, unread, stopped }
}
