// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { __resetMockState } from "@/lib/backend/mock"
import { getServerDb } from "@/lib/backend/server-db"
import { uploadPageState } from "@/lib/upload-page"
import { newUploadToken, uploadIdOf } from "@/lib/uploads"

import type { UploadRecord } from "@/lib/backend/types"

const USER = "user-1"
const NOW = new Date("2026-11-23T10:00:00.000Z")

async function link(over: Partial<UploadRecord> = {}, rowId = "c1") {
  const token = newUploadToken()
  const id = uploadIdOf(token)
  await getServerDb().createUpload({
    id, userId: USER, target: "cost", rowId, name: "IT01_0003.pdf", kind: "pdf", declaredSize: null, declaredSha256: null, replace: false,
    status: "pending", createdAt: NOW, expiresAt: new Date(NOW.getTime() + 15 * 60_000), file: null, sha256: null, ...over,
  })
  return { token, id }
}

beforeEach(() => {
  __resetMockState()
  vi.useFakeTimers({ toFake: ["Date"] })
  vi.setSystemTime(NOW)
})
afterEach(() => vi.useRealTimers())

describe("uploadPageState", () => {
  it("a pending link for a cost says what the file is for, and leaves the status alone", async () => {
    const cost = await getServerDb().createCompanyExpense(USER, { description: "Office Chair", category: "other", amount: 123.4, vat: 27.15, date: new Date("2026-11-20T00:00:00.000Z") })
    const { token, id } = await link({}, cost.id)
    vi.setSystemTime(new Date(NOW.getTime() + 60_000))
    expect(await uploadPageState(token)).toEqual({
      state: "ready", target: "cost", label: "Office Chair", amount: 123.4, vat: 27.15, date: "2026-11-20T00:00:00.000Z",
      name: "IT01_0003.pdf", kind: "pdf", maxBytes: 10 * 1024 * 1024, declaredSize: null, received: false, minutesLeft: 14,
    })
    expect((await getServerDb().getUpload(id))!.status).toBe("pending")
  })

  it("an invoice link names the invoice and its month", async () => {
    const [client] = await Promise.all([getServerDb().createClient(USER, { name: "Acme" } as never)])
    const inv = await getServerDb().createInvoice(USER, { clientId: client.id, number: "14/2026", yearMonth: "2026-10", amount: 500, vat: 110 } as never)
    const { token } = await link({ target: "invoice", name: "a.xml", kind: "xml", declaredSize: 2048 }, inv.id)
    expect(await uploadPageState(token)).toMatchObject({ state: "ready", target: "invoice", label: "14/2026", amount: 500, vat: 110, maxBytes: 2048, declaredSize: 2048 })
  })

  it("a link whose file arrived still reads as ready, flagged received, until it expires", async () => {
    const cost = await getServerDb().createCompanyExpense(USER, { description: "Office Chair", category: "other", amount: 1, date: NOW })
    const { token } = await link({ status: "received" }, cost.id)
    expect(await uploadPageState(token)).toMatchObject({ state: "ready", received: true })
  })

  it.each([
    ["unknown", async () => newUploadToken()],
    ["malformed", async () => "short"],
    ["expired", async () => (await link({ expiresAt: new Date(NOW.getTime() - 1) })).token],
    ["used", async () => (await link({ status: "completed" })).token],
    ["on a row that is gone", async () => (await link()).token],
  ])("a %s link is no longer valid", async (_label, make) => {
    expect(await uploadPageState(await make())).toEqual({ state: "invalid" })
  })
})
