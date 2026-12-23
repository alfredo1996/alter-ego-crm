/**
 * The one client of the Fatture in Cloud API (v2). Server only: import it from route handlers, never from a
 * component or a hook, because it reads the token. The token goes into the Authorization header and nowhere
 * else: no error here carries it, and nothing is logged.
 */
import { z } from "@/lib/zod"

import type { FicRefusal } from "@/types/fic"

const BASE_URL = "https://api-v2.fattureincloud.it"

export class FicError extends Error {}

export class FicRefusedError extends FicError {
  constructor(
    message: string,
    readonly reason: FicRefusal,
    readonly scope?: string,
  ) {
    super(message)
  }
}

export class FicRateLimitError extends FicError {
  /** Seconds, from `Retry-After`. */
  constructor(readonly retryAfter: number | null) {
    super("Fatture in Cloud is rate limiting requests")
  }
}

export const ficToken = (): string => process.env.FIC_ACCESS_TOKEN?.trim() ?? ""

// An API error is `{ error: { message } }`; an authentication one `{ error, error_description }`.
const errorBody = z.object({
  error: z.union([z.object({ message: z.string() }), z.string()]),
  error_description: z.string().optional(),
})

/** Calls the API and parses the answer with `schema`. It never retries. */
export async function ficFetch<T>(path: string, schema: z.ZodType<T>, init: RequestInit = {}): Promise<T> {
  const token = ficToken()
  if (!token) throw new FicError("FIC_ACCESS_TOKEN is not set")

  let res: Response
  let body: unknown
  try {
    const headers = new Headers(init.headers)
    headers.set("authorization", `Bearer ${token}`)
    res = await fetch(`${BASE_URL}${path}`, { ...init, headers, cache: "no-store", signal: AbortSignal.timeout(10_000) })
    body = await res.json().catch(() => null)
  } catch {
    // The cause is dropped on purpose: a bad header value is quoted in it, token and all.
    throw new FicError("Fatture in Cloud can't be reached")
  }

  if (!res.ok) throw failure(res, body, token)
  const parsed = schema.safeParse(body)
  if (!parsed.success) throw new FicError("Fatture in Cloud answered in an unexpected shape")
  return parsed.data
}

function failure(res: Response, body: unknown, token: string): FicError {
  const retryAfter = res.headers.get("retry-after")
  // 429 is the 5-minute limit; a 403 with Retry-After is the hourly or monthly quota, not a refusal.
  if (res.status === 429 || (res.status === 403 && retryAfter)) return new FicRateLimitError(retryAfter ? Number(retryAfter) : null)
  if (res.status !== 401 && res.status !== 403) return new FicError(`Fatture in Cloud answered ${res.status}`)

  const parsed = errorBody.safeParse(body)
  const said = parsed.success
    ? (parsed.data.error_description ?? (typeof parsed.data.error === "string" ? parsed.data.error : parsed.data.error.message))
    : "Refused"
  const message = said.replaceAll(token, "[token]")
  if (res.status === 401) return new FicRefusedError(message, "token")
  const scope = message.match(/\b[a-z_]+(?:\.[a-z_]+)?:[ra]\b/)?.[0]
  return new FicRefusedError(message, scope ? "scope" : "forbidden", scope)
}

const userCompanies = z.object({
  data: z.object({ companies: z.array(z.object({ id: z.number().int(), name: z.string() })) }),
})

/**
 * The company this deployment invoices for: the only one the token sees, or the one `FIC_COMPANY_ID` names.
 * Its id is the `company_id` of every other call.
 */
export async function ficCompany(): Promise<{ id: number; name: string }> {
  const { companies } = (await ficFetch("/user/companies", userCompanies)).data
  const wanted = process.env.FIC_COMPANY_ID?.trim()
  if (companies.length === 0) throw new FicRefusedError("The token sees no company", "no_company")
  if (wanted) {
    const match = companies.find((c) => String(c.id) === wanted)
    if (!match) throw new FicRefusedError("FIC_COMPANY_ID is not among the token's companies", "unknown_company")
    return match
  }
  if (companies.length > 1) throw new FicRefusedError("The token sees several companies", "several_companies")
  return companies[0]
}
