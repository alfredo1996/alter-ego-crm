// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { z } from "@/lib/zod"

import { FicRateLimitError, FicRefusedError, type FicError, ficCheck, ficCompany, ficFetch } from "../client"

const TOKEN = "a/synthetic-token.do-not-leak"
const schema = z.object({ data: z.object({ id: z.number() }) })
const fetchMock = vi.fn()

const answer = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(typeof body === "string" ? body : JSON.stringify(body), { status, headers })

beforeEach(() => {
  fetchMock.mockReset()
  vi.stubGlobal("fetch", fetchMock)
  vi.stubEnv("FIC_ACCESS_TOKEN", TOKEN)
  vi.stubEnv("FIC_COMPANY_ID", "")
})
afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

const failure = () => ficFetch("/user/companies", schema).then(
  () => { throw new Error("expected a failure") },
  (e: Error) => e,
)

describe("ficFetch", () => {
  it("sends the bearer token to the API and returns the parsed body", async () => {
    // A secret pasted with its newline is still the token.
    vi.stubEnv("FIC_ACCESS_TOKEN", `${TOKEN}\n`)
    fetchMock.mockResolvedValue(answer(200, { data: { id: 7 } }))

    await expect(ficFetch("/user/companies", schema)).resolves.toEqual({ data: { id: 7 } })
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe("https://api-v2.fattureincloud.it/user/companies")
    expect(new Headers(init.headers).get("authorization")).toBe(`Bearer ${TOKEN}`)
  })

  it("never caches, and gives up after 10 seconds", async () => {
    const timeout = vi.spyOn(AbortSignal, "timeout")
    fetchMock.mockResolvedValue(answer(200, { data: { id: 7 } }))
    await ficFetch("/user/companies", schema)

    const { cache, signal } = fetchMock.mock.calls[0][1]
    expect(cache).toBe("no-store")
    expect(signal).toBeInstanceOf(AbortSignal)
    expect(timeout).toHaveBeenCalledWith(10_000)
    timeout.mockRestore()
  })

  it.each(["caller", "timeout"])("aborts on the %s's signal when the caller passes one", async (which) => {
    const controllers = { caller: new AbortController(), timeout: new AbortController() }
    const timeout = vi.spyOn(AbortSignal, "timeout").mockReturnValue(controllers.timeout.signal)
    fetchMock.mockResolvedValue(answer(200, { data: { id: 7 } }))
    await ficFetch("/user/companies", schema, { signal: controllers.caller.signal })

    const { signal } = fetchMock.mock.calls[0][1]
    expect(signal.aborted).toBe(false)
    controllers[which as keyof typeof controllers].abort()
    expect(signal.aborted).toBe(true)
    timeout.mockRestore()
  })

  it.each([
    [422, { error: { message: "The vat type is required." } }, "The vat type is required."],
    [404, {}, null],
  ])("keeps the status %i and the API's own message", async (status, body, apiMessage) => {
    fetchMock.mockResolvedValue(answer(status, body))
    const error = (await failure()) as FicError
    expect([error.message, error.status, error.apiMessage]).toEqual([`Fatture in Cloud answered ${status}`, status, apiMessage])
  })

  it("has no status when the API can't be reached", async () => {
    fetchMock.mockRejectedValue(new TypeError("fetch failed"))
    expect(((await failure()) as FicError).status).toBeNull()
  })

  it("refuses a token that is not a valid header value, without sending or quoting it", async () => {
    vi.stubEnv("FIC_ACCESS_TOKEN", "a/synthetic\nbroken-token")
    const error = (await failure()) as FicRefusedError
    expect(error).toBeInstanceOf(FicRefusedError)
    expect([error.reason, error.message]).toEqual(["token", "The token is not a valid header value"])
    expect(`${error.stack}\n${String(error.cause)}\n${JSON.stringify(error)}`).not.toMatch(/synthetic|broken-token/)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it.each([
    [429, { "Retry-After": "30" }, 30],
    [403, { "Retry-After": "3600" }, 3600],
    [429, {}, null],
  ])("turns %i with %o into a rate-limit error, without retrying", async (status, headers, retryAfter) => {
    fetchMock.mockResolvedValue(answer(status, { error: { message: "Too many requests." } }, headers))
    const error = await failure()
    expect(error).toBeInstanceOf(FicRateLimitError)
    expect((error as FicRateLimitError).retryAfter).toBe(retryAfter)
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it.each([
    [401, { error: "invalid_token", error_description: "The token is not valid." }, "token", undefined],
    [403, { error: { message: "Missing scope entity.clients:r for this request." } }, "scope", "entity.clients:r"],
    [403, { error: { message: "License expired.", code: "LICENSE_EXPIRED" } }, "forbidden", undefined],
  ])("turns %i into refused (%#)", async (status, body, reason, scope) => {
    fetchMock.mockResolvedValue(answer(status, body))
    const error = (await failure()) as FicRefusedError
    expect(error).toBeInstanceOf(FicRefusedError)
    expect([error.reason, error.scope]).toEqual([reason, scope])
  })

  it("keeps the server's message of a refusal", async () => {
    fetchMock.mockResolvedValue(answer(403, { error: { message: "License expired." } }))
    expect((await failure()).message).toBe("License expired.")
  })

  it("throws when the answer fails its schema", async () => {
    fetchMock.mockResolvedValue(answer(200, { data: { id: "seven" } }))
    expect((await failure()).message).toBe("Fatture in Cloud answered in an unexpected shape")
  })

  it.each([
    ["a refusal that echoes it", () => Promise.resolve(answer(403, { error: { message: `bad ${TOKEN}` } }))],
    ["a server error that echoes it", () => Promise.resolve(answer(500, { error: { message: `bad ${TOKEN}` } }))],
    ["a validation error that echoes it", () => Promise.resolve(answer(422, { error: { message: `bad ${TOKEN}` } }))],
    ["a fetch that throws it", () => Promise.reject(new TypeError(`invalid header value "Bearer ${TOKEN}"`))],
    ["a body that is not JSON", () => Promise.resolve(answer(200, TOKEN))],
    ["a body of the wrong shape", () => Promise.resolve(answer(200, { data: { id: TOKEN } }))],
  ])("never puts the token in an error: %s", async (_, respond) => {
    fetchMock.mockImplementation(respond)
    const error = await failure()
    expect(`${(error as FicError).apiMessage}\n${error.message}\n${error.stack}\n${String(error.cause)}\n${JSON.stringify(error)}`).not.toContain(TOKEN)
  })
})

describe("ficCompany", () => {
  const lumen = { id: 11, name: "Lumen Data S.r.l.", type: "company" }
  const other = { id: 22, name: "Second Sample S.r.l." }
  const companies = (...list: object[]) => fetchMock.mockResolvedValue(answer(200, { data: { companies: list } }))

  it.each([
    ["the only company", "", [lumen], 11],
    ["the one FIC_COMPANY_ID names", "22", [lumen, other], 22],
  ])("picks %s", async (_, env, list, id) => {
    vi.stubEnv("FIC_COMPANY_ID", env)
    companies(...list)
    await expect(ficCompany()).resolves.toEqual(list.map(({ id, name }) => ({ id, name })).find((c) => c.id === id))
    expect(fetchMock.mock.calls[0][0]).toBe("https://api-v2.fattureincloud.it/user/companies")
  })

  it.each([
    ["several and no FIC_COMPANY_ID", "", [lumen, other], "several_companies"],
    ["an id that isn't among them", "33", [lumen, other], "unknown_company"],
    ["an id that isn't the only one", "33", [lumen], "unknown_company"],
    ["no company", "", [], "no_company"],
  ])("refuses %s", async (_, env, list, reason) => {
    vi.stubEnv("FIC_COMPANY_ID", env)
    companies(...list)
    await expect(ficCompany()).rejects.toMatchObject({ reason })
  })
})

describe("ficCheck", () => {
  const company = { id: 11, name: "Lumen Data S.r.l." }
  const PROBES = [
    ["entity.clients:r", "/c/11/entities/clients?fields=id&per_page=1"],
    ["issued_documents.invoices:a", "/c/11/issued_documents?type=invoice&fields=id&per_page=1"],
    ["issued_documents.credit_notes:a", "/c/11/issued_documents?type=credit_note&fields=id&per_page=1"],
    ["settings:r", "/c/11/info/vat_types?fieldset=basic"],
  ]
  const paths = () => fetchMock.mock.calls.map(([url]) => String(url).replace("https://api-v2.fattureincloud.it", ""))
  /** The company list and every probe answer well, except the path given. */
  const api = (bad?: string, response = () => answer(403, {})) =>
    fetchMock.mockImplementation(async (url: string) => {
      const path = url.replace("https://api-v2.fattureincloud.it", "")
      if (path === bad) return response()
      return answer(200, path === "/user/companies" ? { data: { companies: [company] } } : { data: [] })
    })

  it("reads once per scope, one after another, then answers the company", async () => {
    api()
    await expect(ficCheck()).resolves.toEqual(company)
    expect(paths()).toEqual(["/user/companies", ...PROBES.map(([, path]) => path)])
  })

  it("does not start a probe before the previous one has answered", async () => {
    api(PROBES[0][1], () => new Promise(() => {}) as never)
    void ficCheck()
    await new Promise((resolve) => setTimeout(resolve, 10))
    expect(paths()).toEqual(["/user/companies", PROBES[0][1]])
  })

  it.each(PROBES.map(([scope, path], i) => [scope, path, i]))("names %s when its read is refused, and stops there", async (scope, path, i) => {
    api(path as string)
    await expect(ficCheck()).rejects.toMatchObject({ reason: "scope", scope, status: 403 })
    expect(paths()).toHaveLength((i as number) + 2)
  })

  it.each([
    ["a 401", () => answer(401, {}), { reason: "token" }],
    ["a quota 403", () => answer(403, {}, { "Retry-After": "3600" }), { retryAfter: 3600 }],
    ["a 429", () => answer(429, {}), { retryAfter: null }],
  ])("keeps %s on a probe what it is", async (_, response, expected) => {
    api(PROBES[0][1], response)
    const error = await ficCheck().catch((e) => e)
    expect(error).toMatchObject(expected)
    expect(error.scope).toBeUndefined()
  })
})
