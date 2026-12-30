import { getServerDb } from "@/lib/backend/server-db"
import { FicError, FicRateLimitError, FicRefusedError, ficCompany } from "@/lib/fic/client"
import { ficDocument, ficSendEInvoice, ficUnanswered } from "@/lib/fic/documents"
import { creditable, ficCaller, ficFailure, ficInvoice, ficMessages, ficNotice, ficReply, otherCompany, vatMismatch } from "@/lib/fic/route"

export const runtime = "nodejs"

/**
 * Sends the created e-invoice to SDI. It can't be withdrawn, so it checks the document again first, and for a
 * credit note the invoice it corrects. Owner only.
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const userId = await ficCaller(request)
  if (typeof userId !== "string") return userId
  try {
    const found = await ficInvoice(userId, (await params).id)
    if (!found) return ficReply({ error: "not_found" }, 404)
    const { invoice } = found
    if (!invoice.fic) return ficReply({ error: "not_created" }, 409)
    // A page that didn't know: the same answer as for one only noticed now.
    if (invoice.fic.sentAt) return ficReply({ state: "already_sent", fic: invoice.fic })

    const { id: companyId } = await ficCompany()
    if (otherCompany(invoice.fic, companyId)) return ficReply({ state: "other_company" })
    const document = await ficDocument(companyId, invoice.fic.documentId)
    if (!document) {
      await getServerDb().setInvoiceFic(userId, invoice.id, null)
      return ficReply({ state: "gone" })
    }
    // Sent from their site, or by a press of ours that got no answer.
    const noticed = await ficNotice(userId, invoice.id, companyId, invoice.fic, document.ei_status)
    if (noticed) return ficReply({ state: "already_sent", fic: noticed })
    const mismatch = vatMismatch(invoice, document.amount_vat)
    if (mismatch) return ficReply({ state: "vat_mismatch", vatMismatch: mismatch })
    if (invoice.credit) {
      if (!document.ei_data?.invoice_number || !document.ei_data.invoice_date) return ficReply({ state: "no_reference" })
      // SDI may have rejected it, or it may have been deleted there, since the credit note was created.
      const original = (await getServerDb().getInvoices(userId)).find((i) => i.id === invoice.fic!.corrects)
      if (original) {
        const { reason, number } = await creditable(companyId, original)
        if (reason) return ficReply({ state: "nothing_to_credit", reason, number })
      }
    }

    // ponytail: two tabs pressing in the same second could both send; one owner and a disabled button. A claim on
    // the link, written in a transaction before the call, if that shows.
    try {
      await ficSendEInvoice(companyId, document.id, false)
    } catch (error) {
      // It left and nothing says what became of it: not a failure to try again at once.
      if (ficUnanswered(error)) return ficReply({ error: "maybe_sent" }, 502)
      const refused = error instanceof FicRefusedError || error instanceof FicRateLimitError
      if (!refused && error instanceof FicError && error.status !== null && error.status < 500) {
        return ficReply({ state: "failed", messages: ficMessages(error) })
      }
      throw error
    }
    const fic = { ...invoice.fic, sentAt: new Date() }
    try {
      await getServerDb().setInvoiceFic(userId, invoice.id, fic)
    } catch (error) {
      // SDI has it: say so, rather than leave Send offered on an error.
      console.error("[fic] send not stored", error instanceof Error ? error.name : typeof error)
      return ficReply({ state: "sent", fic, saved: false })
    }
    return ficReply({ state: "sent", fic })
  } catch (error) {
    return ficFailure(error)
  }
}
