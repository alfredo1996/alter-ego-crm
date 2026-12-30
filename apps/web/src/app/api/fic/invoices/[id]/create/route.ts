import { ficCreate, type FicCreateResult } from "@/lib/fic/actions"
import { ficCaller, ficFailure, ficReply } from "@/lib/fic/route"
import { ficCreateBodySchema } from "@/types/fic"

export const runtime = "nodejs"

/**
 * Creates the e-invoice in Fatture in Cloud. Nothing reaches SDI here. Owner only. A credit note names the
 * invoice it corrects, which is checked again: the page is not trusted on it.
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const userId = await ficCaller(request)
  if (typeof userId !== "string") return userId
  const body = ficCreateBodySchema.safeParse(await request.json().catch(() => null))
  if (!body.success) return ficReply({ error: "invalid" }, 400)
  try {
    return reply(await ficCreate(userId, (await params).id, body.data))
  } catch (error) {
    return ficFailure(error)
  }
}

function reply(result: FicCreateResult): Response {
  switch (result.state) {
    case "created":
    case "client_missing":
      return ficReply(result)
    case "already_created":
      return ficReply({ error: "already_created" }, 409)
    case "nothing_to_credit":
      return ficReply({ error: "nothing_to_credit", reason: result.reason }, 409)
    // The page's sentence says to check there first, which is right while the other call is under way.
    case "in_flight":
      return ficReply({ error: "maybe_created" }, 502)
    case "maybe_created":
      return ficReply({ error: "maybe_created", documentId: result.documentId, number: result.number }, 502)
    case "not_found":
    case "lines_mismatch":
    case "not_a_credit":
    case "not_correctable":
    case "no_method":
    case "no_date":
    case "after_credit":
      return ficReply({ error: "invalid" }, 400)
  }
}
