import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { act, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { FicSection } from "../fic-section"

vi.mock("@/hooks/use-auth", () => ({ useAuth: () => ({ getIdToken: async () => "id-token" }) }))

const fetchMock = vi.fn()
const answer = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  fetchMock.mockImplementation(async () => new Response(JSON.stringify(body), { status, headers }))

beforeEach(() => {
  fetchMock.mockReset()
  vi.stubGlobal("fetch", fetchMock)
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

function show() {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <FicSection />
    </QueryClientProvider>,
  )
}
const text = () => document.body.textContent
const check = () => screen.queryByRole("button", { name: "Check Connection" })

describe("FicSection", () => {
  it("shows Connected with the company and when it was checked, and Check Connection asks again", async () => {
    answer({ state: "connected", company: "Lumen Data S.r.l." })
    show()

    expect(await screen.findByText("Lumen Data S.r.l.")).toBeInTheDocument()
    expect(screen.getByText("Connected")).toBeInTheDocument()
    expect(text()).toContain("Checked less than a minute ago. Invoices go to this company's e-invoices.")
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(fetchMock).toHaveBeenCalledWith("/api/fic/status", { headers: { authorization: "Bearer id-token" } })

    answer({ state: "connected", company: "Renamed S.r.l." })
    fireEvent.click(check()!)
    expect(await screen.findByText("Renamed S.r.l.")).toBeInTheDocument()
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it("shows Not set up with the secret's name and the guide, and no button", async () => {
    answer({ state: "not_set_up" })
    show()

    expect(await screen.findByText("Not set up")).toBeInTheDocument()
    expect(screen.getByText("FIC_ACCESS_TOKEN").tagName).toBe("CODE")
    expect(screen.getByRole("link", { name: "Setup guide in the docs" })).toHaveAttribute("href", "/en/docs/deployment/fatture-in-cloud")
    expect(check()).toBeNull()
  })

  it.each([
    [{ reason: "token" }, "Token refused", "it may have been revoked or mistyped"],
    [{ reason: "scope", scope: "settings:r" }, "Token refused", "it is missing the scope settings:r. Add it to the app in Fatture in Cloud (Settings, Connected Applications, Manage), then check again."],
    [{ reason: "forbidden", message: "License expired." }, "Token refused", "Fatture in Cloud refused the request: License expired."],
    [{ reason: "several_companies" }, "Not connected", "The token sees several companies. Set FIC_COMPANY_ID"],
    [{ reason: "unknown_company" }, "Not connected", "doesn't see the company set in FIC_COMPANY_ID"],
    [{ reason: "no_company" }, "Not connected", "The token sees no company."],
  ])("says why it is refused: %o", async (refusal, chip, sentence) => {
    answer({ state: "refused", ...refusal })
    show()

    expect(await screen.findByText(chip)).toBeInTheDocument()
    expect(text()).toContain(sentence)
    expect(check()).toBeEnabled()
    expect(screen.queryByText("Connected")).toBeNull()
  })

  const unreachable = "Couldn't reach Fatture in Cloud. Try again in a few minutes."
  const limited = "Fatture in Cloud is limiting requests. Try again"
  it.each<[number, Record<string, string>, unknown, string]>([
    [401, {}, { error: "unauthorized" }, "Your sign-in couldn't be verified. Sign out and sign in again."],
    [403, {}, { error: "forbidden" }, "Only the owner can check this connection."],
    [429, { "Retry-After": "90" }, { error: "rate_limited" }, `${limited} in 2 minutes.`],
    [429, { "Retry-After": "30" }, { error: "rate_limited" }, `${limited} in 1 minute.`],
    [429, {}, { error: "rate_limited" }, `${limited} in a few minutes.`],
    [502, {}, { error: "unreachable" }, unreachable],
    // An answer of a shape the row doesn't know is a failed check, not an empty refusal.
    [200, {}, { state: "refused", reason: "moon_phase" }, unreachable],
  ])("says why the check failed: %i %o", async (status, headers, body, sentence) => {
    answer(body, status, headers)
    show()

    expect(await screen.findByText(sentence)).toBeInTheDocument()
    expect(check()).toBeEnabled()
    expect(screen.queryByText("Not set up")).toBeNull()
    expect(screen.queryByText("Token refused")).toBeNull()
    expect(screen.queryByText("Not connected")).toBeNull()
  })

  it("keeps the time since the check current, and stops counting once gone", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    answer({ state: "connected", company: "Lumen Data S.r.l." })
    const { unmount } = show()
    await screen.findByText("Connected")

    await act(() => vi.advanceTimersByTimeAsync(5 * 60_000))
    expect(text()).toContain("Checked 5 minutes ago.")
    expect(fetchMock).toHaveBeenCalledTimes(1)

    const clear = vi.spyOn(globalThis, "clearInterval")
    unmount()
    expect(clear).toHaveBeenCalled()
    clear.mockRestore()
  })
})
