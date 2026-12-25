import { getServerDb } from "@/lib/backend/server-db"
import { ficCompany } from "@/lib/fic/client"
import { ficEiStatus, ficRejection } from "@/lib/fic/documents"
import { ficCaller, ficFailure, ficReply } from "@/lib/fic/route"
import { sdiToRead } from "@/lib/fic/sdi"

import type { InvoiceFic } from "@/types"

export const runtime = "nodejs"

/**
 * What SDI says of the sent invoices, read when Invoices or a sent one's sheet opens, and stored on each.
 * One at a time; a failure stops there, and what was not read keeps its last status. Owner only.
 */
export async function POST(request: Request): Promise<Response> {
  const userId = await ficCaller(request)
  if (typeof userId !== "string") return userId
  try {
    const db = getServerDb()
    const invoices = await db.getInvoices(userId)
    // With nothing sent, not even the company is asked for.
    if (!invoices.some((i) => i.fic?.sentAt)) return ficReply({ invoices: [] })
    const { id: companyId } = await ficCompany()
    const written: { id: string; fic: InvoiceFic | null }[] = []
    for (const invoice of sdiToRead(invoices, new Date(), companyId)) {
      const { documentId } = invoice.fic!
      const status = await ficEiStatus(companyId, documentId)
      // Gone in Fatture in Cloud: the link is cleared, as when its sheet finds it gone.
      let fic: InvoiceFic | null = null
      if (status !== null) {
        const why = status === "discarded" ? await ficRejection(companyId, documentId) : { reason: null, code: null, date: null }
        fic = { ...invoice.fic!, sdi: { status, ...why, checkedAt: new Date() } }
      }
      await db.setInvoiceFic(userId, invoice.id, fic)
      written.push({ id: invoice.id, fic })
    }
    return ficReply({ invoices: written })
  } catch (error) {
    return ficFailure(error)
  }
}
