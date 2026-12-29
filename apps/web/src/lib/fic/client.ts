/**
 * The one client of the Fatture in Cloud API (v2). Server only: import it from route handlers, never from a
 * component or a hook, because it reads the token. The token goes into the Authorization header and nowhere
 * else: no error here carries it, and nothing is logged.
 */
import { z } from "@/lib/zod"

import type { FicRefusal } from "@/types/fic"

const BASE_URL = "https://api-v2.fattureincloud.it"

export class FicError extends Error {
  /** Each problem a refused write or a failed e-invoice check listed, the token cut out. */
  details: string[] = []

  constructor(
    message: string,
    /** The HTTP status, null when no answer came back. */
    readonly status: number | null = null,
    /** What the API itself said of the error (a 422's validation message), with the token cut out. */
    readonly apiMessage: string | null = null,
  ) {
    super(message)
  }
}

export class FicRefusedError extends FicError {
  constructor(
    message: string,
    readonly reason: FicRefusal,
    readonly scope?: string,
    status: number | null = null,
    apiMessage: string | null = null,
  ) {
    super(message, status, apiMessage)
  }
}

export class FicRateLimitError extends FicError {
  constructor(
    /** Seconds, from `Retry-After`. */
    readonly retryAfter: number | null,
    status: number,
    apiMessage: string | null = null,
  ) {
    super("Fatture in Cloud is rate limiting requests", status, apiMessage)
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

  const headers = new Headers(init.headers)
  try {
    headers.set("authorization", `Bearer ${token}`)
  } catch {
    // The cause quotes the value, so it is dropped.
    throw new FicRefusedError("The token is not a valid header value", "token")
  }

  const timeout = AbortSignal.timeout(10_000)
  const signal = init.signal ? AbortSignal.any([init.signal, timeout]) : timeout
  let res: Response
  let body: unknown
  try {
    res = await fetch(`${BASE_URL}${path}`, { ...init, headers, cache: "no-store", signal })
    body = await res.json().catch(() => null)
  } catch {
    // The cause is dropped on purpose: a bad header value is quoted in it, token and all.
    throw new FicError("Fatture in Cloud can't be reached")
  }

  if (!res.ok) {
    const error = failure(res, body, token)
    error.details = problems(body).map((m) => m.replaceAll(token, "[token]"))
    throw error
  }
  const parsed = schema.safeParse(body)
  if (!parsed.success) throw new FicError("Fatture in Cloud answered in an unexpected shape", res.status)
  return parsed.data
}

// A failed check or write lists its problems as `error.validation_result` (strings, or field → messages) or `extra.errors`.
const listed = z.object({
  error: z.object({ validation_result: z.unknown() }).partial().optional().catch(undefined),
  extra: z.object({ errors: z.unknown() }).partial().optional().catch(undefined),
})

function problems(body: unknown): string[] {
  const { data } = listed.safeParse(body)
  const strings = (value: unknown): string[] =>
    typeof value === "string" ? [value] : value && typeof value === "object" ? Object.values(value).flatMap(strings) : []
  return [...strings(data?.error?.validation_result), ...strings(data?.extra?.errors)]
}

function failure(res: Response, body: unknown, token: string): FicError {
  const { status } = res
  const parsed = errorBody.safeParse(body)
  const said = parsed.success
    ? (parsed.data.error_description ?? (typeof parsed.data.error === "string" ? parsed.data.error : parsed.data.error.message))
    : null
  const apiMessage = said?.replaceAll(token, "[token]") ?? null

  const retryAfter = res.headers.get("retry-after")
  // 429 is the 5-minute limit; a 403 with Retry-After is the hourly or monthly quota, not a refusal.
  if (status === 429 || (status === 403 && retryAfter)) return new FicRateLimitError(retryAfter ? Number(retryAfter) : null, status, apiMessage)
  if (status !== 401 && status !== 403) return new FicError(`Fatture in Cloud answered ${status}`, status, apiMessage)

  const message = apiMessage ?? "Refused"
  if (status === 401) return new FicRefusedError(message, "token", undefined, status, apiMessage)
  const scope = message.match(/\b[a-z_]+(?:\.[a-z_]+)?:[ra]\b/)?.[0]
  return new FicRefusedError(message, scope ? "scope" : "forbidden", scope, status, apiMessage)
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

// One cheap read for each scope the app reads with. Writing invoices can't be tried without writing one, so
// write permission is only checked by the first create; the invoice and credit note reads are named after the `:a`
// scopes the setup asks for, since those are the ones to grant. The payment method and account lists need no scope, so the VAT types stand for
// `settings:r`.
const PROBES = [
  ["entity.clients:r", "entities/clients?fields=id&per_page=1"],
  ["issued_documents.invoices:a", "issued_documents?type=invoice&fields=id&per_page=1"],
  ["issued_documents.credit_notes:a", "issued_documents?type=credit_note&fields=id&per_page=1"],
  ["settings:r", "info/vat_types?fieldset=basic"],
] as const

const list = z.object({ data: z.array(z.unknown()) })

/** `ficCompany`, then the reads, in order: the first one refused names its scope and the rest are not made. */
export async function ficCheck(): Promise<{ id: number; name: string }> {
  const company = await ficCompany()
  for (const [scope, path] of PROBES) {
    try {
      await ficFetch(`/c/${company.id}/${path}`, list)
    } catch (error) {
      // The API does not always name the scope; the read that was refused does.
      if (error instanceof FicRefusedError && error.status === 403) {
        throw new FicRefusedError(error.message, "scope", scope, error.status, error.apiMessage)
      }
      throw error
    }
  }
  return company
}
