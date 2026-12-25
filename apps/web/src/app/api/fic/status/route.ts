import { FicRateLimitError, FicRefusedError, ficCheck, ficToken } from "@/lib/fic/client"
import { ficOwner, ficReply } from "@/lib/fic/route"

import type { FicStatus } from "@/types/fic"

export const runtime = "nodejs"

const reply = (body: FicStatus) => ficReply(body)

/** Whether Fatture in Cloud is connected, and to which company. Owner only. */
export async function GET(request: Request): Promise<Response> {
  const owner = await ficOwner(request)
  if (typeof owner !== "string") return owner
  if (!ficToken()) return reply({ state: "not_set_up" })

  try {
    return reply({ state: "connected", company: (await ficCheck()).name })
  } catch (error) {
    if (error instanceof FicRefusedError) {
      const { reason, scope, message } = error
      return reply({ state: "refused", reason, scope, message })
    }
    if (error instanceof FicRateLimitError) {
      const retry: Record<string, string> = error.retryAfter ? { "Retry-After": String(error.retryAfter) } : {}
      return ficReply({ error: "rate_limited" }, 429, retry)
    }
    return ficReply({ error: "unreachable" }, 502)
  }
}
