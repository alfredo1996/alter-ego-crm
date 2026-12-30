import { ficSend, type FicSendResult } from "@/lib/fic/actions"
import { ficCaller, ficFailure, ficReply } from "@/lib/fic/route"

export const runtime = "nodejs"

/** Sends the created e-invoice to SDI. It can't be withdrawn, so everything is checked again first. Owner only. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const userId = await ficCaller(request)
  if (typeof userId !== "string") return userId
  try {
    return reply(await ficSend(userId, (await params).id))
  } catch (error) {
    return ficFailure(error)
  }
}

function reply(result: FicSendResult): Response {
  switch (result.state) {
    case "not_found":
      return ficReply({ error: "not_found" }, 404)
    case "not_created":
      return ficReply({ error: "not_created" }, 409)
    // The page's sentence says to check there first, which is right while the other call is under way.
    case "in_flight":
    case "maybe_sent":
      return ficReply({ error: "maybe_sent" }, 502)
    case "sent":
    case "already_sent":
    case "other_company":
    case "failed":
    case "amount_mismatch":
    case "gone":
    case "no_reference":
    case "nothing_to_credit":
      return ficReply(result)
  }
}
