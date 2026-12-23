import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { fireEvent, render, screen } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { FicSection } from "../fic-section"

vi.mock("@/hooks/use-auth", () => ({ useAuth: () => ({ getIdToken: async () => "id-token" }) }))

const fetchMock = vi.fn()
const answer = (body: unknown, status = 200) => fetchMock.mockImplementation(async () => new Response(JSON.stringify(body), { status }))

beforeEach(() => {
  fetchMock.mockReset()
  vi.stubGlobal("fetch", fetchMock)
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
    [{ reason: "scope", scope: "settings:r" }, "Token refused", "it is missing the scope settings:r."],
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

  it.each([429, 502])("says Fatture in Cloud can't be reached when the route answers %i", async (status) => {
    answer({ error: "unreachable" }, status)
    show()

    expect(await screen.findByText("Couldn't reach Fatture in Cloud. Try again in a few minutes.")).toBeInTheDocument()
    expect(check()).toBeEnabled()
    expect(screen.queryByText("Not set up")).toBeNull()
  })
})
