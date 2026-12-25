import { getServerDb } from "@/lib/backend/server-db"
import { ficCompany } from "@/lib/fic/client"
import { ficAboutOne, ficEiStatus, ficRejection } from "@/lib/fic/documents"
import { ficCaller, ficFailure, ficReply } from "@/lib/fic/route"
import { sdiToRead } from "@/lib/fic/sdi"
import { ficRefreshBodySchema } from "@/types/fic"

import type { InvoiceFic } from "@/types"

export const runtime = "nodejs"

/**
 * What SDI says of the sent invoices, read when Invoices or a sent one's sheet opens, and stored on each.
 * One at a time, the sheet's own first. What was not read keeps its last status: one document's failure is
 * passed over, any other stops there. Owner only.
 */
export async function POST(request: Request): Promise<Response> {
  const userId = await ficCaller(request)
  if (typeof userId !== "string") return userId
  const body = ficRefreshBodySchema.safeParse(await request.json().catch(() => ({})))
  if (!body.success) return ficReply({ error: "invalid" }, 400)
  try {
    const db = getServerDb()
    const invoices = await db.getInvoices(userId)
    const now = new Date()
    // With nothing that could be read, not even the company is asked for.
    if (sdiToRead(invoices, now).length === 0) return ficReply({ invoices: [] })
    const { id: companyId } = await ficCompany()
    const written: { id: string; fic: InvoiceFic | null }[] = []
    let failed: unknown
    for (const invoice of sdiToRead(invoices, now, companyId, body.data.invoiceId)) {
      const { documentId } = invoice.fic!
      // Gone in Fatture in Cloud: the link is cleared, as when its sheet finds it gone.
      let fic: InvoiceFic | null = null
      try {
        const status = await ficEiStatus(companyId, documentId)
        if (status !== null) {
          const why = status === "discarded" ? await ficRejection(companyId, documentId) : { reason: null, code: null, date: null }
          fic = { ...invoice.fic!, sdi: { status, ...why, checkedAt: new Date() } }
        }
      } catch (error) {
        if (!ficAboutOne(error)) throw error
        failed = error
        continue
      }
      await db.setInvoiceFic(userId, invoice.id, fic)
      written.push({ id: invoice.id, fic })
    }
    // Nothing read at all: the page must not say it was.
    if (failed && written.length === 0) throw failed
    return ficReply({ invoices: written })
  } catch (error) {
    return ficFailure(error)
  }
}
