// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { GET } from "../route"

const verifyIdToken = vi.fn()
vi.mock("@/lib/firebase-admin-client", () => ({ getAdminAuth: () => ({ verifyIdToken }) }))
vi.mock("@/lib/owner-uid", () => ({ isOwner: (uid: string) => uid === "owner" }))
const modules = vi.hoisted(() => ({ accounting: true }))
vi.mock("@/modules", () => ({ isModuleOn: (id: string) => id !== "accounting" || modules.accounting }))

const fetchMock = vi.fn()
const companies = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  fetchMock.mockImplementation(async () => new Response(JSON.stringify(body), { status, headers }))

beforeEach(() => {
  modules.accounting = true
  verifyIdToken.mockReset().mockResolvedValue({ uid: "owner" })
  fetchMock.mockReset()
  vi.stubGlobal("fetch", fetchMock)
  vi.stubEnv("FIC_ACCESS_TOKEN", "a/synthetic-token")
  vi.stubEnv("FIC_COMPANY_ID", "")
})
afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

async function get(authorization: string | null = "Bearer id-token") {
  const res = await GET(new Request("http://localhost/api/fic/status", { headers: authorization ? { authorization } : {} }))
  expect(res.headers.get("cache-control")).toBe("no-store")
  return { status: res.status, body: await res.json(), res }
}

describe("GET /api/fic/status", () => {
  it("answers 401 without an ID token or with one that doesn't verify", async () => {
    expect((await get(null)).status).toBe(401)
    verifyIdToken.mockRejectedValue(new Error("expired"))
    expect((await get()).status).toBe(401)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it("answers 403 to a signed-in user who isn't the owner", async () => {
    verifyIdToken.mockResolvedValue({ uid: "someone-else" })
    expect((await get()).status).toBe(403)
    expect(verifyIdToken).toHaveBeenCalledWith("id-token")
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it("is not there with Accounting off", async () => {
    modules.accounting = false
    expect((await get()).status).toBe(404)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it.each(["", "  \n"])("answers not_set_up without the secret (%j)", async (token) => {
    vi.stubEnv("FIC_ACCESS_TOKEN", token)
    expect((await get()).body).toEqual({ state: "not_set_up" })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  const connected = (probe: () => Response) =>
    fetchMock.mockImplementation(async (url: string) =>
      url.endsWith("/user/companies") ? Response.json({ data: { companies: [{ id: 11, name: "Lumen Data S.r.l." }] } }) : probe(),
    )

  it("answers refused, naming the scope, when a test read is refused", async () => {
    connected(() => new Response("{}", { status: 403 }))
    expect((await get()).body).toMatchObject({ state: "refused", reason: "scope", scope: "entity.clients:r" })
  })

  it("refuses a token without the credit note permission, naming it", async () => {
    fetchMock.mockImplementation(async (url: string) => {
      if (url.endsWith("/user/companies")) return Response.json({ data: { companies: [{ id: 11, name: "Lumen Data S.r.l." }] } })
      return url.includes("type=credit_note") ? new Response("{}", { status: 403 }) : Response.json({ data: [] })
    })
    expect((await get()).body).toMatchObject({ state: "refused", reason: "scope", scope: "issued_documents.credit_notes:a" })
  })

  it("answers connected with the company's name", async () => {
    connected(() => Response.json({ data: [] }))
    expect((await get()).body).toEqual({ state: "connected", company: "Lumen Data S.r.l." })
  })

  it.each([
    [401, {}, { state: "refused", reason: "token" }],
    [403, { error: { message: "Missing scope settings:r." } }, { state: "refused", reason: "scope", scope: "settings:r", message: "Missing scope settings:r." }],
    [200, { data: { companies: [] } }, { state: "refused", reason: "no_company" }],
  ])("answers refused (%i, %o)", async (status, body, expected) => {
    companies(status, body)
    const answer = await get()
    expect(answer.status).toBe(200)
    expect(answer.body).toMatchObject(expected)
  })

  it("passes a rate limit on as 429 with Retry-After", async () => {
    companies(429, {}, { "Retry-After": "30" })
    const { status, res } = await get()
    expect([status, res.headers.get("retry-after")]).toEqual([429, "30"])
  })

  it("answers 502, not a state, when Fatture in Cloud can't be reached", async () => {
    fetchMock.mockRejectedValue(new TypeError("fetch failed"))
    const { status, body } = await get()
    expect([status, body]).toEqual([502, { error: "unreachable" }])
  })
})
