import { ficRefresh } from "@/lib/fic/actions"
import { ficCaller, ficFailure, ficReply } from "@/lib/fic/route"
import { ficRefreshBodySchema } from "@/types/fic"

export const runtime = "nodejs"

/** What SDI says of the sent invoices, read when Invoices or a sent one's sheet opens, the sheet's own first. Owner only. */
export async function POST(request: Request): Promise<Response> {
  const userId = await ficCaller(request)
  if (typeof userId !== "string") return userId
  const body = ficRefreshBodySchema.safeParse(await request.json().catch(() => ({})))
  if (!body.success) return ficReply({ error: "invalid" }, 400)
  try {
    const { written, stopped } = await ficRefresh(userId, body.data.invoiceId)
    if (stopped) throw stopped
    return ficReply({ invoices: written })
  } catch (error) {
    return ficFailure(error)
  }
}
