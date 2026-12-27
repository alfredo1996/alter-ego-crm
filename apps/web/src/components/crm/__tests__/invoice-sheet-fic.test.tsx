/** The invoice sheet's Fatture in Cloud block: the review, the missing-client stop, the created step, the locked fields. */
import { Toaster } from "@alter-ego/ui/ui/toaster"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { InvoiceSheet } from "../invoice-sheet"

import type { Invoice } from "@/types"

const at = new Date(2026, 11, 31)
const contract = (id: string, name: string) => ({
  id, userId: "u1", clientId: "c1", name, opportunityId: null, dailyRate: 500, vatApplicable: true, contractedDays: null,
  defaultDaysPerMonth: 10, startMonth: null, endMonth: null, endDate: null, isActive: true, notes: null, createdAt: at, updatedAt: at,
})
const hours = (engagementId: string, h: number) => ({ id: engagementId, userId: "u1", engagementId, date: "2026-11-10", hours: h, notes: null, createdAt: at, updatedAt: at })
const invoice: Invoice = {
  id: "i1", userId: "u1", clientId: "c1", engagementId: null, number: "14/2026", fromMonth: null, yearMonth: "2026-11", amount: 5000, vat: 1100,
  dueDate: new Date(2027, 0, 30), paidDate: null, paidAccountId: null, files: [], createdAt: at, updatedAt: at,
}
const data: Record<string, unknown[]> = {}

vi.mock("@/lib/backend", () => ({
  getBackend: () => ({ db: new Proxy({}, { get: (_db, method) => () => Promise.resolve(data[String(method)] ?? []) }), files: {} }),
}))
vi.mock("@/hooks/use-auth", () => ({ useAuth: () => ({ getIdToken: async () => "id-token" }) }))

const ready = {
  state: "ready",
  client: { name: "Nordwind Retail", vatNumber: "IT01234567890" },
  vatTypes: [{ id: 0, value: 22, description: "", eiType: null }],
  methods: [{ id: 4, name: "Bank transfer", isDefault: true, defaultAccountId: 7 }],
  accounts: [{ id: 7, name: "Main Account" }],
}
const link = { documentId: 901, createdAt: "2026-12-31T10:00:00.000Z", sentAt: null }
const created = { state: "created", fic: link, number: "14", url: "https://fic.test/d", checks: { passed: true, messages: [] }, vatMismatch: null }

let answers: Record<string, unknown>
const calls: string[] = []
beforeEach(() => {
  calls.length = 0
  localStorage.clear()
  Object.assign(data, {
    getClients: [{ id: "c1", userId: "u1", name: "Nordwind Retail", vatNumber: "IT01234567890", isActive: true, createdAt: at, updatedAt: at }],
    getEngagements: [contract("e1", "Data platform"), contract("e2", "Graph dashboards")],
    getTimecards: [hours("e1", 64), hours("e2", 16)],
    getInvoices: [invoice],
  })
  answers = { status: { state: "connected", company: "Lumen Data" }, options: ready, create: created, send: { state: "sent", fic: { ...link, sentAt: "2026-12-31T11:00:00.000Z" } }, refresh: { invoices: [] }, i1: { state: "linked", url: "https://fic.test/d", vatMismatch: null } }
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    calls.push(`${init?.method ?? "GET"} ${url}`)
    const key = url.split("?")[0].split("/").pop()!
    return new Response(JSON.stringify(answers[key]))
  }))
})
afterEach(() => vi.unstubAllGlobals())

const newClient = () => new QueryClient({ defaultOptions: { queries: { retry: false } } })
async function open(over: Partial<Invoice> = {}, client = newClient()) {
  data.getInvoices = [{ ...invoice, ...over }]
  render(
    <QueryClientProvider client={client}>
      <InvoiceSheet userId="u1" state={{ kind: "edit", invoiceId: "i1" }} onStateChange={() => {}} />
      <Toaster />
    </QueryClientProvider>,
  )
  return screen.findByRole("region", { name: "Fatture in Cloud" })
}
const click = async (name: string, within_: HTMLElement = document.body) => fireEvent.click(await within(within_).findByRole("button", { name }))
const dialog = () => screen.findByRole("dialog", { name: "Send to Fatture in Cloud" })

describe("Invoice sheet: Fatture in Cloud", () => {
  it("fills the review from the invoice, and creating offers Send to SDI and locks the amounts", async () => {
    const block = await open()
    await click("Send to Fatture in Cloud", block)
    const review = await dialog()
    expect(await within(review).findByLabelText("Line 1 description")).toHaveValue("Consulting services, November 2026: Data platform")
    expect(within(review).getByLabelText("Line 2 description")).toHaveValue("Consulting services, November 2026: Graph dashboards")
    expect(within(review).getByText("€4,000.00")).toBeInTheDocument()
    expect(within(review).getByText("€1,000.00")).toBeInTheDocument()
    expect(within(review).getByText("Assigned by Fatture in Cloud")).toBeInTheDocument()
    expect(within(review).getByRole("combobox", { name: "VAT" })).toHaveTextContent("22%")
    expect(within(review).getByRole("combobox", { name: "Payment" })).toHaveTextContent("Bank transfer to Main Account")
    expect(within(review).getByText("€6,100.00")).toBeInTheDocument()
    expect(calls.filter((c) => c.startsWith("POST"))).toEqual([])

    await click("Create in Fatture in Cloud", review)
    expect(await within(review).findByText("Created in Fatture in Cloud as number 14. The e-invoice checks passed.")).toBeInTheDocument()
    expect(within(review).getByRole("button", { name: "Send to SDI" })).toBeInTheDocument()
    expect(within(review).getByText("Once SDI has it, it can't be withdrawn. A mistake after that is fixed with a credit note.")).toBeInTheDocument()

    // The sheet behind reads the number Fatture in Cloud gave, and it is no longer his to change.
    expect(screen.getByLabelText("Invoice number")).toHaveValue("14")
    expect(screen.getByLabelText("Invoice number")).toBeDisabled()

    await click("Send to SDI", review)
    expect(await within(block).findByText(/^Sent to SDI on /)).toBeInTheDocument()
  })

  it.each([
    ["IT01234567890", "No client there has VAT number IT01234567890."],
    [null, "Nordwind Retail has no VAT number in the app."],
  ])("stops on a missing client (%s) with no way to create", async (vatNumber, text) => {
    answers.options = { state: "client_missing", name: "Nordwind Retail", vatNumber }
    await click("Send to Fatture in Cloud", await open())
    const stop = await dialog()
    expect(await within(stop).findByRole("alert")).toHaveTextContent(text)
    expect(within(stop).getByRole("button", { name: "Try Again" })).toBeInTheDocument()
    expect(within(stop).queryByRole("button", { name: "Create in Fatture in Cloud" })).toBeNull()
  })

  it("shows the checks' messages and offers no send when they fail", async () => {
    answers.create = { ...created, checks: { passed: false, messages: ["CAP missing"] } }
    await click("Send to Fatture in Cloud", await open())
    const review = await dialog()
    await click("Create in Fatture in Cloud", review)
    expect(await within(review).findByText("CAP missing")).toBeInTheDocument()
    expect(within(review).getByRole("link", { name: "View PDF" })).toHaveAttribute("href", "https://fic.test/d")
    expect(within(review).getByRole("link", { name: "Open Fatture in Cloud" })).toHaveAttribute("href", "https://secure.fattureincloud.it/")
    expect(within(review).getByText("Look for number 14 there.")).toBeInTheDocument()
    expect(within(review).queryByRole("button", { name: "Send to SDI" })).toBeNull()
  })

  it("locks a created invoice's months, number, net and VAT", async () => {
    const block = await open({ number: "14", fic: { documentId: 901, createdAt: at, sentAt: null } })
    expect(await within(block).findByText("In Fatture in Cloud, not sent.")).toBeInTheDocument()
    expect(await within(block).findByRole("button", { name: "Send to SDI" })).toBeInTheDocument()
    const sheet = screen.getByRole("dialog")
    for (const name of ["Invoice number", "Net amount", "VAT"]) expect(within(sheet).getByLabelText(name)).toBeDisabled()
    for (const name of ["From", "To"]) expect(within(sheet).getByRole("combobox", { name })).toBeDisabled()
    expect(within(sheet).getByLabelText("Due date")).toBeEnabled()
    expect(within(sheet).getAllByText("In Fatture in Cloud: change it there.")).toHaveLength(2)
  })

  it("links a created invoice's PDF and the web app, and offers no Delete", async () => {
    const block = await open({ number: "14", fic: { documentId: 901, createdAt: at, sentAt: null } })
    expect(await within(block).findByRole("link", { name: "View PDF" })).toHaveAttribute("href", "https://fic.test/d")
    expect(within(block).getByRole("link", { name: "Open Fatture in Cloud" })).toHaveAttribute("href", "https://secure.fattureincloud.it/")
    expect(within(block).getByText("Look for number 14 there.")).toBeInTheDocument()
    fireEvent.pointerDown(within(screen.getByRole("dialog")).getByRole("button", { name: "More actions" }), { button: 0, ctrlKey: false })
    expect(await screen.findByRole("menuitem", { name: "Issue Credit Note" })).toBeInTheDocument()
    expect(screen.queryByRole("menuitem", { name: /Delete/ })).toBeNull()
  })

  it("says the invoice is another company's and offers no create", async () => {
    answers.i1 = { state: "other_company" }
    const block = await open({ fic: { documentId: 901, companyId: 2, createdAt: at, sentAt: null } })
    expect(await within(block).findByText(/created in another Fatture in Cloud company/)).toBeInTheDocument()
    expect(within(block).queryByRole("button")).toBeNull()
  })

  it("names the clients that share the VAT number and offers no create", async () => {
    answers.options = { state: "client_missing", name: "Nordwind Retail", vatNumber: "IT01234567890", duplicates: ["Nordwind", "Nordwind Srl"] }
    await click("Send to Fatture in Cloud", await open())
    const stop = await dialog()
    expect(await within(stop).findByRole("alert")).toHaveTextContent("Nordwind, Nordwind Srl have VAT number IT01234567890. Merge them in Fatture in Cloud, then try again.")
    expect(within(stop).queryByRole("button", { name: "Create in Fatture in Cloud" })).toBeNull()
  })

  it("says when the instalment falls with no due date recorded", async () => {
    await click("Send to Fatture in Cloud", await open({ dueDate: null }))
    const review = await dialog()
    fireEvent.change(await within(review).findByLabelText("Invoice date"), { target: { value: "2026-12-31" } })
    expect(within(review).getByText(/due on the invoice date, 31 Dec 2026/)).toBeInTheDocument()
    await click("Create in Fatture in Cloud", review)
    expect(await within(review).findByText("€6,100.00 incl. VAT 22% · due 31 Dec 2026")).toBeInTheDocument()
  })

  it("says a send it couldn't record was sent, and offers no second one", async () => {
    answers.send = { state: "sent", saved: false, fic: { ...link, sentAt: "2026-12-31T11:00:00.000Z" } }
    await click("Send to Fatture in Cloud", await open())
    const review = await dialog()
    await click("Create in Fatture in Cloud", review)
    await click("Send to SDI", review)
    expect(await within(review).findByRole("alert")).toHaveTextContent("Sent to SDI, but the app couldn't record it. Reload the page.")
    expect(screen.queryByRole("button", { name: "Send to SDI" })).toBeNull()
  })

  it("asks for the connection once across sheets opened in a row", async () => {
    const client = newClient()
    // Older than the app's own minute of freshness.
    client.setQueryDefaults(["fic-status"], { staleTime: 0 })
    await within(await open({}, client)).findByRole("button", { name: "Send to Fatture in Cloud" })
    cleanup()
    await within(await open({}, client)).findByRole("button", { name: "Send to Fatture in Cloud" })
    expect(calls.filter((c) => c.includes("/status"))).toHaveLength(1)
  })

  it("shows both VATs and offers no send when they differ", async () => {
    answers.i1 = { state: "linked", url: null, vatMismatch: { recorded: 1100, fic: 1000 } }
    const block = await open({ fic: { documentId: 901, createdAt: at, sentAt: null } })
    expect(await within(block).findByText(/€1,100.00 here, €1,000.00 in Fatture in Cloud/)).toBeInTheDocument()
    expect(within(block).queryByRole("button", { name: "Send to SDI" })).toBeNull()
  })

  it("calls a paid one never sent recorded by hand, sending it second", async () => {
    const block = await open({ paidDate: new Date(2026, 10, 20) })
    const send = await within(block).findByRole("button", { name: "Send to Fatture in Cloud" })
    expect(send).toHaveClass("border-input", "bg-background")
    expect(block).toHaveTextContent("Recorded by hand, not sent from here")
    expect(block).not.toHaveTextContent("Not sent yet")
  })

  it("is back to not sent when the document is gone there", async () => {
    answers.i1 = { state: "gone" }
    const block = await open({ fic: { documentId: 901, createdAt: at, sentAt: null } })
    expect(await within(block).findByRole("button", { name: "Send to Fatture in Cloud" })).toBeInTheDocument()
    expect(within(screen.getByRole("dialog")).getByLabelText("Net amount")).toBeEnabled()
  })

  it("shows a rejected one's code, reason and date, asked again when the sheet opens", async () => {
    const sdi = { status: "discarded", reason: "Invalid VAT number", code: "00305", date: "2026-12-16", checkedAt: at }
    const block = await open({ number: "14", fic: { documentId: 901, createdAt: at, sentAt: at, sdi } })
    expect(within(block).getByText("Rejected by SDI")).toBeInTheDocument()
    expect(within(block).getByText("16 Dec 2026")).toBeInTheDocument()
    expect(within(block).getByText("Code 00305: Invalid VAT number")).toBeInTheDocument()
    expect(within(block).getByText("Correct it in Fatture in Cloud and send it again there. The status here follows by itself; the invoice still counts as unpaid.")).toBeInTheDocument()
    expect(within(block).getByRole("link", { name: "Open in Fatture in Cloud" })).toHaveAttribute("href", "https://secure.fattureincloud.it/")
    expect(within(block).getByText("Look for number 14 there.")).toBeInTheDocument()
    await vi.waitFor(() => expect(calls).toContain("POST /api/fic/refresh"))
    expect(vi.mocked(fetch).mock.calls.find(([url]) => url === "/api/fic/refresh")?.[1]?.body).toBe('{"invoiceId":"i1"}')
  })

  it("shows a sent one's status, and the last one when the refresh fails", async () => {
    answers.refresh = undefined
    const sdi = { status: "sent", reason: null, code: null, date: null, checkedAt: at }
    const block = await open({ number: "14", fic: { documentId: 901, createdAt: at, sentAt: at, sdi } })
    expect(within(block).getByText("SDI · Sent 31 Dec")).toBeInTheDocument()
    expect(await within(block).findByText("Couldn't reach Fatture in Cloud: showing the status of 31 Dec, 00:00")).toBeInTheDocument()
  })

  it("links to Settings and offers no button when not connected", async () => {
    answers.status = { state: "not_set_up" }
    const block = await open()
    expect(await within(block).findByRole("link", { name: "Open Settings" })).toHaveAttribute("href", "/settings")
    expect(within(block).queryByRole("button")).toBeNull()
  })
})
