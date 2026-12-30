// @vitest-environment node
/** What the routes answer while another call is writing: the page's sentences for these say to check there first. */
import { describe, expect, it, vi } from "vitest"

import { POST as create } from "../[id]/create/route"
import { POST as send } from "../[id]/send/route"

vi.mock("@/lib/fic/route", async (original) => ({ ...(await original<object>()), ficCaller: async () => "owner" }))
vi.mock("@/lib/fic/actions", async (original) => ({
  ...(await original<object>()),
  ficCreate: async () => ({ state: "in_flight" }),
  ficSend: async () => ({ state: "in_flight" }),
}))

describe("a write already under way", () => {
  it.each([
    [create, "maybe_created"],
    [send, "maybe_sent"],
  ])("answers as one that may have happened", async (route, error) => {
    const body = JSON.stringify({ date: "2026-12-31", lines: [{ name: "x", net: 1 }], vatTypeId: 0, paymentMethodId: 1, paymentAccountId: null })
    const res = await route(new Request("http://localhost/api/fic", { method: "POST", body }), { params: Promise.resolve({ id: "i" }) })
    expect([res.status, await res.json()]).toEqual([502, { error }])
  })
})
