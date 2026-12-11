// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import UploadPage, { metadata } from "@/app/upload/[token]/page"
import { __resetMockState } from "@/lib/backend/mock"
import { getServerDb } from "@/lib/backend/server-db"
import { newUploadToken, uploadIdOf } from "@/lib/uploads"

import type * as Modules from "@/modules"

const plugin = vi.hoisted(() => ({ off: false }))
vi.mock("@/modules", async (orig) => {
  const real = await orig<typeof Modules>()
  return { ...real, enabledToolNames: () => (plugin.off ? new Set<string>() : real.enabledToolNames()) }
})
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND")
  },
}))

const NOW = new Date("2026-11-23T10:00:00.000Z")

beforeEach(() => {
  plugin.off = false
  __resetMockState()
  vi.useFakeTimers({ toFake: ["Date"] })
  vi.setSystemTime(NOW)
})
afterEach(() => vi.useRealTimers())

async function link() {
  const cost = await getServerDb().createCompanyExpense("u1", { description: "Chair", category: "other", amount: 10, date: NOW })
  const token = newUploadToken()
  const id = uploadIdOf(token)
  await getServerDb().createUpload({
    id, userId: "u1", target: "cost", rowId: cost.id, name: "a.pdf", kind: "pdf", declaredSize: null, declaredSha256: null, replace: false,
    status: "pending", createdAt: NOW, expiresAt: new Date(NOW.getTime() + 15 * 60_000), file: null, sha256: null,
  })
  return { token, id }
}

describe("/upload/<token>", () => {
  it("is a 404 when the plugin that owns invoice files is off", async () => {
    const { token } = await link()
    plugin.off = true
    await expect(UploadPage({ params: Promise.resolve({ token }) })).rejects.toThrow("NEXT_NOT_FOUND")
  })

  it("renders the link's state and leaves the upload pending", async () => {
    const { token, id } = await link()
    const page = await UploadPage({ params: Promise.resolve({ token }) })
    const view = (page as { props: { view: unknown } }).props.view
    expect(view).toMatchObject({ state: "ready", label: "Chair" })
    expect((await getServerDb().getUpload(id))!.status).toBe("pending")
  })

  it("keeps the token out of the Referer and out of search engines", () => {
    expect(metadata).toMatchObject({ referrer: "no-referrer", robots: { index: false, follow: false } })
  })
})
