import { FicRateLimitError, FicRefusedError, ficCompany, ficToken } from "@/lib/fic/client"
import { getAdminAuth } from "@/lib/firebase-admin-client"
import { isOwner } from "@/lib/owner-uid"
import { isModuleOn } from "@/modules"

import type { FicStatus } from "@/types/fic"

export const runtime = "nodejs"

const reply = (body: FicStatus | { error: string }, status = 200, headers: Record<string, string> = {}) =>
  Response.json(body, { status, headers: { ...headers, "Cache-Control": "no-store" } })

/**
 * Whether Fatture in Cloud is connected, and to which company. Owner only, by the Firebase ID token in the
 * Authorization header: the deployment has one Fatture in Cloud token, the owner's.
 */
export async function GET(request: Request): Promise<Response> {
  if (!isModuleOn("accounting")) return reply({ error: "not_found" }, 404)
  const idToken = request.headers.get("authorization")?.match(/^Bearer (.+)$/i)?.[1]
  if (!idToken) return reply({ error: "unauthorized" }, 401)

  let userId: string
  try {
    userId = (await getAdminAuth().verifyIdToken(idToken)).uid
  } catch {
    return reply({ error: "unauthorized" }, 401)
  }
  if (!isOwner(userId)) return reply({ error: "forbidden" }, 403)
  if (!ficToken()) return reply({ state: "not_set_up" })

  try {
    return reply({ state: "connected", company: (await ficCompany()).name })
  } catch (error) {
    if (error instanceof FicRefusedError) {
      const { reason, scope, message } = error
      return reply({ state: "refused", reason, scope, message })
    }
    if (error instanceof FicRateLimitError) {
      const retry: Record<string, string> = error.retryAfter ? { "Retry-After": String(error.retryAfter) } : {}
      return reply({ error: "rate_limited" }, 429, retry)
    }
    return reply({ error: "unreachable" }, 502)
  }
}
