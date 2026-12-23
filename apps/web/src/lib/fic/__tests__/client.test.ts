import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { z } from "@/lib/zod"

import { FicRateLimitError, FicRefusedError, ficCompany, ficFetch } from "../client"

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
    ["a fetch that throws it", () => Promise.reject(new TypeError(`invalid header value "Bearer ${TOKEN}"`))],
    ["a body that is not JSON", () => Promise.resolve(answer(200, TOKEN))],
    ["a body of the wrong shape", () => Promise.resolve(answer(200, { data: { id: TOKEN } }))],
  ])("never puts the token in an error: %s", async (_, respond) => {
    fetchMock.mockImplementation(respond)
    const error = await failure()
    expect(`${error.message}\n${error.stack}\n${String(error.cause)}\n${JSON.stringify(error)}`).not.toContain(TOKEN)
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
