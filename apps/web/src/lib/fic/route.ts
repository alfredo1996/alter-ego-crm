/** What every `/api/fic/*` route does at its edges: who is calling, and the answer as a Response. */
import { ficMessages } from "@/lib/fic/actions"
import { FicError, FicRateLimitError, FicRefusedError, ficToken } from "@/lib/fic/client"
import { getAdminAuth } from "@/lib/firebase-admin-client"
import { isOwner } from "@/lib/owner-uid"
import { isModuleOn } from "@/modules"

export const ficReply = (body: object, status = 200, headers: Record<string, string> = {}) =>
  Response.json(body, { status, headers: { ...headers, "Cache-Control": "no-store" } })

/**
 * The owner's uid, or the answer to give instead. Owner only, by the Firebase ID token in the
 * Authorization header: the deployment has one Fatture in Cloud token, the owner's.
 */
export async function ficOwner(request: Request): Promise<string | Response> {
  if (!isModuleOn("accounting")) return ficReply({ error: "not_found" }, 404)
  const idToken = request.headers.get("authorization")?.match(/^Bearer (.+)$/i)?.[1]
  if (!idToken) return ficReply({ error: "unauthorized" }, 401)
  let userId: string
  try {
    userId = (await getAdminAuth().verifyIdToken(idToken)).uid
  } catch {
    return ficReply({ error: "unauthorized" }, 401)
  }
  return isOwner(userId) ? userId : ficReply({ error: "forbidden" }, 403)
}

/** `ficOwner`, plus a token to call with. */
export async function ficCaller(request: Request): Promise<string | Response> {
  const owner = await ficOwner(request)
  if (typeof owner !== "string" || ficToken()) return owner
  return ficReply({ error: "not_set_up" }, 409)
}

/** A failed call, as the page reads it: a refusal and Fatture in Cloud's own words are passed on. */
export function ficFailure(error: unknown): Response {
  if (error instanceof FicRefusedError) {
    const { reason, scope, message } = error
    return ficReply({ error: "refused", reason, scope, message }, 422)
  }
  if (error instanceof FicRateLimitError) {
    return ficReply({ error: "rate_limited" }, 429, error.retryAfter ? { "Retry-After": String(error.retryAfter) } : {})
  }
  if (error instanceof FicError && error.status !== null && error.status >= 400 && error.status < 500) {
    return ficReply({ error: "fic", messages: ficMessages(error) }, 422)
  }
  if (error instanceof FicError) return ficReply({ error: "unreachable" }, 502)
  console.error("[fic]", error instanceof Error ? error.name : typeof error)
  return ficReply({ error: "internal" }, 500)
}
