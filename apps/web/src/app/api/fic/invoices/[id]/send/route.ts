import { getServerDb } from "@/lib/backend/server-db"
import { FicError, FicRateLimitError, FicRefusedError, ficCompany } from "@/lib/fic/client"
import { ficDocument, ficSendEInvoice } from "@/lib/fic/documents"
import { ficCaller, ficFailure, ficInvoice, ficMessages, ficReply, otherCompany, vatMismatch } from "@/lib/fic/route"

export const runtime = "nodejs"

/** Sends the created e-invoice to SDI. It can't be withdrawn, so it checks the document again first. Owner only. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const userId = await ficCaller(request)
  if (typeof userId !== "string") return userId
  try {
    const found = await ficInvoice(userId, (await params).id)
    if (!found) return ficReply({ error: "not_found" }, 404)
    const { invoice } = found
    if (!invoice.fic) return ficReply({ error: "not_created" }, 409)
    if (invoice.fic.sentAt) return ficReply({ error: "already_sent" }, 409)

    const { id: companyId } = await ficCompany()
    if (otherCompany(invoice.fic, companyId)) return ficReply({ state: "other_company" })
    const document = await ficDocument(companyId, invoice.fic.documentId)
    if (!document) {
      await getServerDb().setInvoiceFic(userId, invoice.id, null)
      return ficReply({ state: "gone" })
    }
    const mismatch = vatMismatch(invoice.vat, document.amount_vat)
    if (mismatch) return ficReply({ state: "vat_mismatch", vatMismatch: mismatch })

    try {
      await ficSendEInvoice(companyId, document.id, false)
    } catch (error) {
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
