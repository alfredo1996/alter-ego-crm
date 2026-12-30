import { getServerDb } from "@/lib/backend/server-db"
import { ficCompany } from "@/lib/fic/client"
import { ficDocument } from "@/lib/fic/documents"
import { printedNumber } from "@/lib/fic/invoice"
import { ficCaller, ficFailure, ficInvoice, ficNotice, ficReply, otherCompany, vatMismatch } from "@/lib/fic/route"
import { notIssued } from "@/lib/fic/sdi"

export const runtime = "nodejs"

/** The linked document, read when the sheet opens; one deleted in Fatture in Cloud clears the link. Owner only. */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const userId = await ficCaller(request)
  if (typeof userId !== "string") return userId
  try {
    const found = await ficInvoice(userId, (await params).id)
    if (!found?.invoice.fic) return ficReply({ error: "not_found" }, 404)
    const { invoice } = found
    const { id: companyId } = await ficCompany()
    // Another company's "not found" says nothing about this document: the link stays.
    if (otherCompany(invoice.fic!, companyId)) {
      return ficReply({ state: "other_company", notIssued: notIssued(invoice.fic!), ...(invoice.fic!.sentAt && { fic: invoice.fic }) })
    }
    const document = await ficDocument(companyId, invoice.fic!.documentId)
    if (!document) {
      // Read before the link goes: after that it looks recorded by hand.
      const reason = notIssued(invoice.fic!)
      await getServerDb().setInvoiceFic(userId, invoice.id, null)
      return ficReply({ state: "gone", notIssued: reason })
    }
    // Sent already, as stored or as just noticed: the page may not know.
    const sent = invoice.fic!.sentAt ? invoice.fic : await ficNotice(userId, invoice.id, companyId, invoice.fic!, document.ei_status)
    const { invoice_number: number, invoice_date: date } = document.ei_data ?? {}
    return ficReply({
      state: "linked",
      url: document.url ?? null,
      vatMismatch: vatMismatch(invoice, document.amount_vat),
      corrects: invoice.credit && number && date ? { number, date } : null,
      number: printedNumber(document),
      date: document.date ?? null,
      notIssued: notIssued(invoice.fic!, document.ei_status),
      ...(sent && { fic: sent }),
    })
  } catch (error) {
    return ficFailure(error)
  }
}
