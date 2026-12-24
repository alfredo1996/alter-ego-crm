import { isoDateInRome } from "@alter-ego/kernel/dates"

import { getServerDb } from "@/lib/backend/server-db"
import { FicError, FicRefusedError, ficCompany } from "@/lib/fic/client"
import { ficClientsByVat, ficCreateDocument, ficPaymentMethods, ficSendEInvoice } from "@/lib/fic/documents"
import { printedNumber, toIssuedDocument } from "@/lib/fic/invoice"
import { clientStop, ficCaller, ficFailure, ficInvoice, ficMessages, ficReply, vatMismatch } from "@/lib/fic/route"
import { ficCreateBodySchema } from "@/types/fic"

export const runtime = "nodejs"

/**
 * Creates the e-invoice in Fatture in Cloud, links it, writes back the number it was given, and runs the
 * checks a send would (a dry run). Nothing reaches SDI here. Owner only.
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const userId = await ficCaller(request)
  if (typeof userId !== "string") return userId
  const body = ficCreateBodySchema.safeParse(await request.json().catch(() => null))
  if (!body.success) return ficReply({ error: "invalid" }, 400)
  const review = body.data
  try {
    const found = await ficInvoice(userId, (await params).id)
    if (!found) return ficReply({ error: "invalid" }, 400)
    const { invoice, client } = found
    // ponytail: two creates at once could both pass; one owner and a disabled button. A transaction if that shows.
    if (invoice.fic) return ficReply({ error: "already_created" }, 409)
    const net = review.lines.reduce((sum, l) => sum + Math.round(l.net * 100), 0)
    if (net !== Math.round(invoice.amount * 100)) return ficReply({ error: "invalid" }, 400)

    const { id: companyId } = await ficCompany()
    const matches = await ficClientsByVat(companyId, client?.vatNumber ?? null)
    if (matches.length !== 1) return ficReply(clientStop(matches, client?.name ?? "", client?.vatNumber ?? null))
    const [ficClient] = matches
    const method = (await ficPaymentMethods(companyId)).find((m) => m.id === review.paymentMethodId)
    if (!method) return ficReply({ error: "invalid" }, 400)

    let document
    try {
      document = await ficCreateDocument(
        companyId,
        toIssuedDocument({
          client: ficClient,
          date: review.date,
          dueDate: invoice.dueDate ? isoDateInRome(invoice.dueDate) : review.date,
          amount: invoice.amount,
          vat: invoice.vat,
          lines: review.lines,
          vatTypeId: review.vatTypeId,
          method,
          accountId: review.paymentAccountId,
        }),
      )
    } catch (error) {
      // No answer, a server error or one we can't read: the document may exist, and a retry would make a second.
      if (error instanceof FicError && !(error instanceof FicRefusedError) && (error.status === null || error.status < 400 || error.status >= 500)) {
        return ficReply({ error: "maybe_created" }, 502)
      }
      throw error
    }

    const fic = { documentId: document.id, companyId, createdAt: new Date(), sentAt: null }
    const number = printedNumber(document)
    try {
      await getServerDb().setInvoiceFic(userId, invoice.id, fic, number)
    } catch (error) {
      // The document exists but nothing says so here: a plain failure would invite a second one.
      console.error("[fic] link not stored", error instanceof Error ? error.name : typeof error)
      return ficReply({ error: "maybe_created", documentId: document.id, number }, 502)
    }

    let checks: { passed: boolean; messages: string[] } = { passed: true, messages: [] }
    try {
      await ficSendEInvoice(companyId, document.id, true)
    } catch (error) {
      // The document exists and is linked: whatever stopped the checks is said, not thrown.
      if (!(error instanceof FicError)) throw error
      checks = { passed: false, messages: ficMessages(error) }
    }
    return ficReply({ state: "created", fic, number, url: document.url ?? null, checks, vatMismatch: vatMismatch(invoice.vat, document.amount_vat) })
  } catch (error) {
    return ficFailure(error)
  }
}
