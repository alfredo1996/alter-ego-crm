import { ficLinked } from "@/lib/fic/actions"
import { ficCaller, ficFailure, ficReply } from "@/lib/fic/route"

export const runtime = "nodejs"

/** The linked document, read when the sheet opens; one deleted in Fatture in Cloud clears the link. Owner only. */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const userId = await ficCaller(request)
  if (typeof userId !== "string") return userId
  try {
    const linked = await ficLinked(userId, (await params).id)
    if (linked.state === "not_found") return ficReply({ error: "not_found" }, 404)
    // `status` is the connector's: not part of what the page reads.
    return ficReply(linked.state === "linked" ? { ...linked, status: undefined } : linked)
  } catch (error) {
    return ficFailure(error)
  }
}
