/** The invoice sheet's Fatture in Cloud block: the review, the missing-client stop, the created step, the locked fields. */
import { readFileSync } from "node:fs"

import { setAppLanguage } from "@alter-ego/kernel/locale"
import { Toaster } from "@alter-ego/ui/ui/toaster"
import { onlineManager, QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { LocaleProvider } from "@/components/locale-provider"
import { useSettingsStore } from "@/stores/settings-store"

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
/** The stored files by path, as their text. */
const stored: Record<string, string> = {}
/** Answers, by the URL's last part, that come with a status, or are still to come. */
let failing: Record<string, number> = {}
let waiting: Record<string, Promise<void>> = {}

vi.mock("@/lib/backend", () => ({
  getBackend: () => ({ db: new Proxy({}, { get: (_db, method) => () => Promise.resolve(data[String(method)] ?? []) }),
    files: { download: async ({ path }: { path: string }) => ({ arrayBuffer: async () => new TextEncoder().encode(stored[path]).buffer }) },
  }),
}))
const getIdToken = vi.fn(async () => "id-token")
vi.mock("@/hooks/use-auth", () => ({ useAuth: () => ({ getIdToken }) }))

const ready = {
  state: "ready",
  client: { name: "Nordwind Retail", vatNumber: "IT01234567890" },
  vatTypes: [{ id: 0, value: 22, description: "", eiType: null }],
  methods: [{ id: 4, name: "Bank transfer", isDefault: true, defaultAccountId: 7 }],
  accounts: [{ id: 7, name: "Main Account" }],
}
const link = { documentId: 901, createdAt: "2026-12-31T10:00:00.000Z", sentAt: null }
const created = { state: "created", fic: link, number: "14", url: "https://fic.test/d", checks: { passed: true, messages: [] }, amountMismatch: [] }

let answers: Record<string, unknown>
const calls: string[] = []
beforeEach(() => {
  // The fixtures are dated 2026, and another year is written out ("31 Dec 2026").
  vi.useFakeTimers({ toFake: ["Date"] })
  vi.setSystemTime(at)
  calls.length = 0
  getIdToken.mockReset().mockResolvedValue("id-token")
  failing = {}
  waiting = {}
  localStorage.clear()
  Object.assign(data, {
    getClients: [{ id: "c1", userId: "u1", name: "Nordwind Retail", vatNumber: "IT01234567890", isActive: true, createdAt: at, updatedAt: at }],
    getEngagements: [contract("e1", "Data platform"), contract("e2", "Graph dashboards")],
    getTimecards: [hours("e1", 64), hours("e2", 16)],
    getInvoices: [invoice],
  })
  answers = { status: { state: "connected", company: "Lumen Data" }, options: ready, create: created, send: { state: "sent", fic: { ...link, sentAt: "2026-12-31T11:00:00.000Z" } }, refresh: { invoices: [] }, i1: { state: "linked", url: "https://fic.test/d", amountMismatch: [] } }
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    calls.push(`${init?.method ?? "GET"} ${url}`)
    const key = url.split("?")[0].split("/").pop()!
    await waiting[key]
    return new Response(JSON.stringify(answers[key]), { status: failing[key] ?? 200 })
  }))
})
afterEach(() => {
  vi.useRealTimers()
  // Before the fetch stub goes: a page still mounted would read again, from the network.
  cleanup()
  vi.unstubAllGlobals()
  useSettingsStore.setState({ language: "en" })
  setAppLanguage("en")
})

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
    expect(within(review).queryByText(/is larger than invoice/)).toBeNull()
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
    expect(review).toHaveAccessibleDescription("It is in Fatture in Cloud.")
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
    answers.i1 = { state: "linked", url: null, amountMismatch: [{ what: "vat", recorded: 1100, fic: 1000 }] }
    const block = await open({ fic: { documentId: 901, createdAt: at, sentAt: null } })
    expect(await within(block).findByText(/€1,100.00 here, €1,000.00 in Fatture in Cloud/)).toBeInTheDocument()
    expect(within(block).queryByRole("button", { name: "Send to SDI" })).toBeNull()
  })

  it.each([
    [4000, "Net differs: €5,000.00 here, €4,000.00 in Fatture in Cloud. Correct it there before sending."],
    [null, "Net differs: €5,000.00 here, none given in Fatture in Cloud. Correct it there before sending."],
  ])("shows both nets (%s there) and offers no send", async (there, line) => {
    answers.i1 = { state: "linked", url: null, amountMismatch: [{ what: "net", recorded: 5000, fic: there }] }
    const block = await open({ fic: { documentId: 901, createdAt: at, sentAt: null } })
    expect(await within(block).findByRole("alert")).toHaveTextContent(line)
    expect(within(block).queryByRole("button", { name: "Send to SDI" })).toBeNull()
  })

  const differing = [{ what: "net", recorded: 5000, fic: 4000 }, { what: "vat", recorded: 1100, fic: 880 }]
  const lines = [/^Net differs: €5,000\.00 here, €4,000\.00/, /^VAT differs: €1,100\.00 here, €880\.00/]

  it("says the amounts differ once created, a line for each, and offers no send", async () => {
    answers.create = { ...created, amountMismatch: differing }
    waiting.i1 = new Promise(() => {})
    await click("Send to Fatture in Cloud", await open())
    const review = await dialog()
    await click("Create in Fatture in Cloud", review)
    expect(await within(review).findByText("Created in Fatture in Cloud as number 14. Its amounts differ from the invoice's.")).toBeInTheDocument()
    expect(within(review).getAllByRole("alert").map((a) => a.textContent)).toEqual(lines.map((l) => expect.stringMatching(l)))
    expect(within(review).queryByRole("button", { name: "Send to SDI" })).toBeNull()

    // The sheet behind knows it from the create, with the read of the document still to come.
    fireEvent.keyDown(review, { key: "Escape" })
    const block = await screen.findByRole("region", { name: "Fatture in Cloud" })
    await vi.waitFor(() => expect(within(block).getAllByRole("alert").map((a) => a.textContent)).toEqual(lines.map((l) => expect.stringMatching(l))))
    expect(within(block).queryByRole("button", { name: "Send to SDI" })).toBeNull()
  })

  it("says both on a held send", async () => {
    answers.send = { state: "amount_mismatch", amountMismatch: differing }
    const block = await open()
    await click("Send to Fatture in Cloud", block)
    const review = await dialog()
    await click("Create in Fatture in Cloud", review)
    await within(review).findByRole("button", { name: "Send to SDI" })
    // Changed there since it was created.
    answers.i1 = { state: "linked", url: null, amountMismatch: differing }
    await click("Send to SDI", review)
    await vi.waitFor(() => expect(within(review).getAllByRole("alert").map((a) => a.textContent)).toEqual(lines.map((l) => expect.stringMatching(l))))
    // The sheet behind reads the document again.
    await vi.waitFor(() => expect(within(block).getAllByRole("alert", { hidden: true }).map((a) => a.textContent)).toEqual(lines.map((l) => expect.stringMatching(l))))
    expect(within(block).queryByRole("button", { name: "Send to SDI", hidden: true })).toBeNull()
  })

  it.each([
    ["net", 5000, "Imponibile diverso: 5.000,00 € qui, non indicato in Fatture in Cloud. Correggilo lì prima di inviare."],
    ["vat", 1100, "IVA diversa: 1.100,00 € qui, non indicata in Fatture in Cloud. Correggila lì prima di inviare."],
  ])("says in Italian that no %s was given there", async (what, recorded, line) => {
    useSettingsStore.setState({ language: "it" })
    answers.i1 = { state: "linked", url: null, amountMismatch: [{ what, recorded, fic: null }] }
    data.getInvoices = [{ ...invoice, fic: { documentId: 901, createdAt: at, sentAt: null } }]
    render(
      <LocaleProvider>
        <QueryClientProvider client={newClient()}>
          <InvoiceSheet userId="u1" state={{ kind: "edit", invoiceId: "i1" }} onStateChange={() => {}} />
        </QueryClientProvider>
      </LocaleProvider>,
    )
    expect((await screen.findByRole("alert")).textContent!.replace(/\s/g, " ")).toBe(line)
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

  const noticedSdi = { status: "sent", reason: null, code: null, date: null, checkedAt: at }
  const noticedLine = /^Fatture in Cloud had already sent it, or was sending it, when the app looked on 31 Dec 2026\.$/

  it("says of a send it only noticed when it noticed, with no sending day and no Send", async () => {
    const block = await open({ number: "14", fic: { documentId: 901, createdAt: at, sentAt: at, noticed: true, sdi: noticedSdi } })
    expect(within(block).getByText(noticedLine)).toBeInTheDocument()
    expect(within(block).getByText("SDI · Sent", { normalizer: (s) => s })).toBeInTheDocument()
    expect(within(block).queryByText(/Sent to SDI on/)).toBeNull()
    expect(within(block).queryByRole("button", { name: "Send to SDI" })).toBeNull()
  })

  it("shows a noticed rejected one as one sent from here", async () => {
    const sdi = { status: "discarded", reason: "Invalid VAT number", code: "00305", date: "2026-12-16", checkedAt: at }
    const block = await open({ number: "14", fic: { documentId: 901, createdAt: at, sentAt: at, noticed: true, sdi } })
    expect(within(block).getByText("Rejected by SDI")).toBeInTheDocument()
    expect(within(block).getByText("Code 00305: Invalid VAT number")).toBeInTheDocument()
    expect(within(block).queryByRole("button", { name: "Send to SDI" })).toBeNull()
  })

  it("records what opening the sheet found already sent", async () => {
    const fic = { ...link, sentAt: "2026-12-31T11:00:00.000Z", noticed: true, sdi: { ...noticedSdi, checkedAt: at.toISOString() } }
    answers.i1 = { state: "linked", url: null, amountMismatch: [], fic }
    const block = await open({ number: "14", fic: { documentId: 901, createdAt: at, sentAt: null } })
    expect(await within(block).findByText(noticedLine)).toBeInTheDocument()
    expect(within(block).queryByRole("button", { name: "Send to SDI" })).toBeNull()
  })

  it("closes on a send that had already gone, saying nothing was sent", async () => {
    answers.send = { state: "already_sent", fic: { ...link, sentAt: "2026-12-31T11:00:00.000Z", noticed: true } }
    const block = await open({ number: "14", fic: { documentId: 901, createdAt: at, sentAt: null } })
    await click("Send to SDI", block)
    await click("Send to SDI", await dialog())
    expect(await screen.findByText("Fatture in Cloud had already sent 14, or was sending it. Nothing was sent now.")).toBeInTheDocument()
    expect(await within(block).findByText(noticedLine)).toBeInTheDocument()
    expect(screen.queryByRole("dialog", { name: "Send to Fatture in Cloud" })).toBeNull()
  })

  const creates = () => calls.filter((c) => c.endsWith("/create"))

  it.each([
    ["the route says it may have been created", () => { answers.create = { error: "maybe_created" }; failing.create = 502 }],
    ["the fetch fails", () => { waiting.create = Promise.reject(new TypeError("Failed to fetch")); waiting.create.catch(() => {}) }],
    ["the answer can't be read", () => { answers.create = undefined; failing.create = 504 }],
    ["a 200 doesn't parse", () => { answers.create = { state: "who knows" } }],
  ])("offers no second create when %s, until reopened", async (_name, lose) => {
    lose()
    const block = await open()
    await click("Send to Fatture in Cloud", block)
    const review = await dialog()
    await click("Create in Fatture in Cloud", review)
    expect(await within(review).findByText(/it may have been created/)).toBeInTheDocument()
    const button = within(review).getByRole("button", { name: "Create in Fatture in Cloud" })
    expect(button).toBeDisabled()
    fireEvent.click(button)
    expect(creates()).toHaveLength(1)
    await click("Cancel", review)
    await click("Send to Fatture in Cloud", block)
    expect(await within(await dialog()).findByRole("button", { name: "Create in Fatture in Cloud" })).toBeEnabled()
  })

  const sends = () => calls.filter((c) => c.endsWith("/send"))
  const notSent = { number: "14", fic: { documentId: 901, createdAt: at, sentAt: null } }
  /** A request that answers only when `release` is called. */
  const hold = (key: string) => {
    let release = () => {}
    waiting[key] = new Promise<void>((resolve) => (release = resolve))
    return () => release()
  }
  async function confirmSend() {
    const block = await open(notSent)
    await click("Send to SDI", block)
    return { block, box: await dialog() }
  }
  function leave(box: HTMLElement) {
    fireEvent.keyDown(box, { key: "Escape" })
    fireEvent.click(within(box).getByRole("button", { name: "Close" }))
  }

  it("can't be left while a send is running", async () => {
    const release = hold("send")
    const { box } = await confirmSend()
    await click("Send to SDI", box)
    const notNow = within(box).getByRole("button", { name: "Not Now" })
    await vi.waitFor(() => expect(notNow).toBeDisabled())
    expect(within(box).getByRole("button", { name: "Sending..." })).toBeDisabled()
    expect(within(box).queryByText("Not now keeps it in Fatture in Cloud, unsent.")).toBeNull()
    fireEvent.click(notNow)
    leave(box)
    expect(screen.getByRole("dialog", { name: "Send to Fatture in Cloud" })).toBeInTheDocument()
    expect(sends()).toHaveLength(1)
    await act(async () => release())
  })

  it("can't be left while a create is running", async () => {
    const release = hold("create")
    await click("Send to Fatture in Cloud", await open())
    const box = await dialog()
    await click("Create in Fatture in Cloud", box)
    const cancel = within(box).getByRole("button", { name: "Cancel" })
    await vi.waitFor(() => expect(cancel).toBeDisabled())
    expect(within(box).getByRole("button", { name: "Creating..." })).toBeDisabled()
    fireEvent.click(cancel)
    leave(box)
    expect(screen.getByRole("dialog", { name: "Send to Fatture in Cloud" })).toBeInTheDocument()
    expect(creates()).toHaveLength(1)
    await act(async () => release())
  })

  it("fails a send with no connection at once, and never sends it later", async () => {
    const { box } = await confirmSend()
    act(() => onlineManager.setOnline(false))
    try {
      waiting.send = Promise.reject(new TypeError("Failed to fetch"))
      waiting.send.catch(() => {})
      await click("Send to SDI", box)
      expect(await within(box).findByRole("alert")).toHaveTextContent("didn't confirm the sending")
      delete waiting.send
    } finally {
      act(() => onlineManager.setOnline(true))
    }
    await act(async () => {})
    expect(sends()).toHaveLength(1)
  })

  const maybeSent = "Fatture in Cloud didn't confirm the sending. Check there before trying again: the invoice may have gone to SDI."

  it.each([
    ["the route says it may have gone", () => { answers.send = { error: "maybe_sent" }; failing.send = 502 }],
    ["the fetch fails", () => { waiting.send = Promise.reject(new TypeError("Failed to fetch")); waiting.send.catch(() => {}) }],
  ])("says so and offers no second send when %s, reading the document again", async (_name, lose) => {
    lose()
    const { block, box } = await confirmSend()
    const reads = () => calls.filter((c) => c === "GET /api/fic/invoices/i1").length
    const before = reads()
    await click("Send to SDI", box)
    expect(await within(box).findByRole("alert")).toHaveTextContent(maybeSent)
    expect(within(box).queryByText("Not now keeps it in Fatture in Cloud, unsent.")).toBeNull()
    expect(box).toHaveAccessibleDescription("It is in Fatture in Cloud.")
    const button = within(box).getByRole("button", { name: "Send to SDI" })
    expect(button).toBeDisabled()
    fireEvent.click(button)
    expect(sends()).toHaveLength(1)
    await vi.waitFor(() => expect(reads()).toBe(before + 1))
    await click("Not Now", box)
    await click("Send to SDI", block)
    expect(within(await dialog()).getByRole("button", { name: "Send to SDI" })).toBeEnabled()
  })

  it.each([
    ["had gone", { state: "linked", url: null, amountMismatch: [], fic: { ...link, sentAt: "2026-12-31T11:00:00.000Z", noticed: true } }],
    ["was deleted there", { state: "gone" }],
  ])("keeps saying it may have gone when the read finds it %s", async (_name, found) => {
    answers.send = { error: "maybe_sent" }
    failing.send = 502
    const { block, box } = await confirmSend()
    answers.i1 = found
    await click("Send to SDI", box)
    await within(block).findByText(found.state === "gone" ? /^Not sent yet\./ : noticedLine)
    expect(within(box).getByRole("alert")).toHaveTextContent(maybeSent)
    expect(within(box).getByRole("button", { name: "Send to SDI" })).toBeDisabled()
  })

  it.each(["create", "send"])("says nothing may have happened when no sign-in token could be had for the %s", async (step) => {
    if (step === "send") {
      const { box } = await confirmSend()
      getIdToken.mockRejectedValueOnce(new Error("auth/network-request-failed"))
      await click("Send to SDI", box)
      expect(await within(box).findByRole("alert")).toHaveTextContent("Something went wrong")
      expect(within(box).getByRole("button", { name: "Send to SDI" })).toBeEnabled()
      return
    }
    await click("Send to Fatture in Cloud", await open())
    const box = await dialog()
    await within(box).findByRole("button", { name: "Create in Fatture in Cloud" })
    getIdToken.mockRejectedValueOnce(new Error("auth/network-request-failed"))
    await click("Create in Fatture in Cloud", box)
    expect(await within(box).findByRole("alert")).toHaveTextContent("Something went wrong")
    expect(within(box).getByRole("button", { name: "Create in Fatture in Cloud" })).toBeEnabled()
  })

  it("reads the invoices again after a create that may have happened, and still offers none", async () => {
    answers.create = { error: "maybe_created" }
    failing.create = 502
    const client = newClient()
    const block = await open({}, client)
    await click("Send to Fatture in Cloud", block)
    const box = await dialog()
    await within(box).findByRole("button", { name: "Create in Fatture in Cloud" })
    // The link was stored: the list comes back with it.
    data.getInvoices = [{ ...invoice, ...notSent }]
    await click("Create in Fatture in Cloud", box)
    expect(await within(block).findByText("In Fatture in Cloud, not sent.")).toBeInTheDocument()
    expect(within(box).getByText(/it may have been created/)).toBeInTheDocument()
    expect(within(box).getByRole("button", { name: "Create in Fatture in Cloud" })).toBeDisabled()
  })

  it("keeps the newer SDI status on screen when the document's answer carries an older one", async () => {
    const older = { ...noticedSdi, status: "attempt", checkedAt: at.toISOString() }
    const release = hold("i1")
    const block = await open({ number: "14", fic: { documentId: 901, createdAt: at, sentAt: at, sdi: { ...noticedSdi, checkedAt: at } } })
    answers.i1 = { state: "linked", url: "https://fic.test/d", amountMismatch: [], fic: { ...link, sentAt: at.toISOString(), sdi: older } }
    await act(async () => release())
    await within(block).findByRole("link", { name: "View PDF" })
    expect(within(block).getByText("SDI · Sent 31 Dec")).toBeInTheDocument()
  })

  it("keeps Create on when the route says Fatture in Cloud couldn't be reached", async () => {
    answers.create = { error: "unreachable" }
    failing.create = 502
    await click("Send to Fatture in Cloud", await open())
    const review = await dialog()
    await click("Create in Fatture in Cloud", review)
    expect(await within(review).findByRole("alert")).toHaveTextContent("Fatture in Cloud can't be reached. Try again.")
    expect(within(review).getByRole("button", { name: "Create in Fatture in Cloud" })).toBeEnabled()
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

describe("Invoice sheet: a credit note to Fatture in Cloud", () => {
  const note: Invoice = { ...invoice, number: "NC 1/2026", yearMonth: "2026-12", amount: -1000, vat: -220, dueDate: null }
  const original = (id: string, number: string, over: Partial<Invoice> = {}): Invoice => ({ ...invoice, id, number, yearMonth: "2026-12", ...over })
  const linked = { documentId: 800, createdAt: at, sentAt: at }
  const theirs = (date: string, notIssued: string | null = null) => ({ state: "linked", url: null, amountMismatch: [], date, notIssued })
  const review = (...originals: Invoice[]) => reviewWith(newClient(), originals)
  async function reviewWith(client: QueryClient, originals: Invoice[], doc = note) {
    data.getInvoices = [doc, ...originals]
    render(
      <QueryClientProvider client={client}>
        <InvoiceSheet userId="u1" state={{ kind: "edit", invoiceId: "i1" }} onStateChange={() => {}} />
      </QueryClientProvider>,
    )
    await click("Send to Fatture in Cloud", await screen.findByRole("region", { name: "Fatture in Cloud" }))
    const found = await dialog()
    await within(found).findByText(/found in Fatture in Cloud|has no invoice here|nothing to credit/)
    return found
  }
  const line = (box: HTMLElement) => within(box).getByLabelText("Line 1 description")
  const set = (box: HTMLElement, label: string, value: string) => fireEvent.change(within(box).getByLabelText(label), { target: { value } })
  const corrects = (box: HTMLElement) => within(box).getByRole("combobox", { name: "Invoice it corrects" })
  async function pick(box: HTMLElement, name: string) {
    fireEvent.keyDown(corrects(box), { key: "Enter" })
    fireEvent.keyDown(await screen.findByRole("option", { name }), { key: "Enter" })
  }
  const posted = () => JSON.parse(vi.mocked(fetch).mock.calls.find(([url]) => String(url).endsWith("/create"))![1]!.body as string)
  const createButton = (box: HTMLElement) => within(box).getByRole("button", { name: "Create in Fatture in Cloud" })

  it("picks the only invoice of its month, takes its typed date, and posts both", async () => {
    answers.create = { ...created, number: "15", corrects: { number: "14/2026", date: "2026-12-05" } }
    const box = await review(original("o14", "14/2026"), original("o9", "9/2026", { yearMonth: "2026-10" }))
    expect(corrects(box)).toHaveTextContent("14/2026 · €6,100.00")
    expect(await within(box).findByText("The only invoice to this customer for December 2026. Its number and date go on the e-invoice.")).toBeInTheDocument()
    expect(await within(box).findByText("The app has no date for it: type the one printed on it.")).toBeInTheDocument()
    expect(within(box).getByText("Total credited (incl. VAT)")).toBeInTheDocument()
    expect(line(box)).toHaveValue("Credit on invoice 14/2026: consulting services, December 2026")
    set(box, "Credit note date", "2027-01-08")
    fireEvent.click(createButton(box))
    expect(within(box).getByRole("alert")).toHaveTextContent("Fill in the invoice it corrects and its date")

    set(box, "Its date", "2027-01-09")
    expect(within(box).getByText("The invoice can't be dated after the credit note.")).toBeInTheDocument()
    fireEvent.click(createButton(box))
    expect(calls.filter((c) => c.startsWith("POST"))).toEqual([])

    set(box, "Its date", "2026-12-05")
    expect(line(box)).toHaveValue("Credit on invoice 14/2026 of 5 Dec 2026: consulting services, December 2026")
    fireEvent.change(line(box), { target: { value: "Discount" } })
    set(box, "Its date", "2026-12-06")
    expect(line(box)).toHaveValue("Discount")
    set(box, "Its date", "2026-12-05")
    fireEvent.click(createButton(box))
    expect(await within(box).findByText("Invoice 14/2026 of 5 Dec 2026")).toBeInTheDocument()
    expect(posted()).toEqual({
      date: "2027-01-08", lines: [{ name: "Discount", net: 1000 }], vatTypeId: 0, paymentMethodId: 4, paymentAccountId: 7,
      corrects: { invoiceId: "o14", date: "2026-12-05" },
    })
    expect(within(box).getByText("Total credited")).toBeInTheDocument()
    expect(within(box).getByText("€1,220.00 incl. VAT 22%")).toBeInTheDocument()
    expect(within(box).getByText("Once SDI has it, it can't be withdrawn. Check the invoice it corrects and the amount.")).toBeInTheDocument()

    // The sheet behind took the stored VAT again: as a credit note's fields show it, not with its sign.
    const sheet = screen.getByLabelText("Credit note number").closest("form")!
    expect(within(sheet).getByLabelText("VAT")).toHaveValue(220)
    expect(within(sheet).getByText("-€1,220.00")).toBeInTheDocument()
  })

  it("asks which when two share its month, and follows the pick until the line is edited", async () => {
    answers.o14 = theirs("2026-12-31")
    answers.o9 = theirs("2026-12-02", "not_sent")
    const box = await review(original("o14", "14/2026", { fic: linked }), original("o9", "9/2026", { fic: linked }))
    expect(within(box).getByText("2 invoices cover December 2026: pick the one this corrects.")).toBeInTheDocument()
    expect(line(box)).toHaveValue("Consulting services, December 2026")
    await pick(box, "14/2026 of 31 Dec 2026 · €6,100.00")
    expect(line(box)).toHaveValue("Credit on invoice 14/2026 of 31 Dec 2026: consulting services, December 2026")
    expect(within(box).queryByLabelText("Its date")).toBeNull()
    expect(createButton(box)).toBeEnabled()

    await pick(box, "9/2026 of 2 Dec 2026 · €6,100.00")
    expect(line(box)).toHaveValue("Credit on invoice 9/2026 of 2 Dec 2026: consulting services, December 2026")
    expect(within(box).getByRole("alert")).toHaveTextContent("Invoice 9/2026 hasn't reached SDI, so there is nothing to credit")
    expect(createButton(box)).toBeDisabled()
    // One call each, however often they are picked.
    expect(calls.filter((c) => c.includes("/invoices/o"))).toEqual(["GET /api/fic/invoices/o14", "GET /api/fic/invoices/o9"])
  })

  // The note credits €1,220.00 (1,000 net).
  const larger = (number: string, total: string) => `This credit note (€1,220.00) is larger than invoice ${number} (${total}). Check the amount and the invoice.`
  const warning = (box: HTMLElement) => within(box).queryByText(/is larger than invoice/)

  it("warns that the credit note is larger than its invoice, and still creates it", async () => {
    answers.create = created
    answers.o14 = { ...theirs("2026-12-05"), number: "14/FIC" }
    const box = await review(original("o14", "14/2026", { amount: 999.99, vat: 220, fic: linked }))
    const said = await within(box).findByText(larger("14/FIC", "€1,219.99"))
    expect(said.closest("[role=status]")).not.toBeNull()
    expect(createButton(box)).toBeEnabled()
    fireEvent.click(createButton(box))
    await vi.waitFor(() => expect(posted().corrects.invoiceId).toBe("o14"))
  })

  // [case, the invoice's net and VAT, the total warned about, the note's amounts if not those above]
  it.each([
    ["equal", 1000, 220, null],
    // 3.30 + 0.73 is 4.029999999999999 before rounding to cents.
    ["equal once rounded to cents", 3.3, 0.73, null, { amount: -3.3, vat: -0.73 }],
    ["smaller by one cent", 1000.01, 220, null],
    ["of a lower net but a higher total", 900, 400, null],
    ["of a higher net but a lower total", 1100, 0, "€1,100.00"],
  ])("compares the totals with VAT: a note %s", async (_, amount, vat, total, own?: Partial<Invoice>) => {
    const box = await reviewWith(newClient(), [original("o14", "14/2026", { amount, vat })], { ...note, ...own })
    await within(box).findByText("The app has no date for it: type the one printed on it.")
    expect(warning(box)?.textContent ?? null).toBe(total && larger("14/2026", total))
  })

  it.each([
    ["says it with Fatture in Cloud's number once it answers", null, larger("14/FIC", "€610.00")],
    ["never says it of one SDI rejected", "rejected", null],
  ])("says nothing of the size before the invoice is read, and %s", async (_, notIssued, said) => {
    let done = () => {}
    waiting.o14 = new Promise((r) => (done = r))
    answers.o14 = { ...theirs("2026-12-05", notIssued), number: "14/FIC" }
    const box = await review(original("o14", "14/2026", { amount: 500, vat: 110, fic: linked }))
    expect(warning(box)).toBeNull()
    done()
    await within(box).findByText(notIssued ? "SDI rejected invoice 14/FIC, so there is nothing to credit" : said!)
    expect(warning(box)?.textContent ?? null).toBe(said)
  })

  it("follows the invoice picked", async () => {
    answers.o14 = theirs("2026-12-31")
    answers.o9 = theirs("2026-12-02")
    answers.o8 = theirs("2026-12-01")
    const box = await review(
      original("o14", "14/2026", { fic: linked }),
      original("o9", "9/2026", { amount: 500, vat: 110, fic: linked }),
      original("o8", "8/2026", { amount: 100, vat: 22, fic: linked }),
    )
    expect(warning(box)).toBeNull()
    await pick(box, "9/2026 of 2 Dec 2026 · €610.00")
    expect(warning(box)).toHaveTextContent(larger("9/2026", "€610.00"))
    await pick(box, "8/2026 of 1 Dec 2026 · €122.00")
    expect(warning(box)).toHaveTextContent(larger("8/2026", "€122.00"))
    await pick(box, "14/2026 of 31 Dec 2026 · €6,100.00")
    expect(warning(box)).toBeNull()
  })

  it("says only that an invoice never issued has nothing to credit, whatever its size", async () => {
    answers.o14 = theirs("2026-12-31")
    answers.o9 = theirs("2026-12-02", "not_sent")
    const box = await review(original("o14", "14/2026", { fic: linked }), original("o9", "9/2026", { amount: 500, vat: 110, fic: linked }))
    await pick(box, "9/2026 of 2 Dec 2026 · €610.00")
    expect(within(box).getByRole("alert")).toHaveTextContent("Invoice 9/2026 hasn't reached SDI")
    expect(warning(box)).toBeNull()
  })

  it("replaces the form when the only invoice of its month was rejected", async () => {
    answers.o14 = theirs("2026-12-31", "rejected")
    const box = await review(original("o14", "14/2026", { fic: linked }))
    expect(await within(box).findByText("SDI rejected invoice 14/2026, so there is nothing to credit")).toBeInTheDocument()
    expect(within(box).getByText(/A rejected invoice counts as never issued/)).toBeInTheDocument()
    expect(within(box).queryByRole("button", { name: "Create in Fatture in Cloud" })).toBeNull()
    expect(within(box).getAllByRole("button", { name: "Close" }).length).toBeGreaterThan(0)
  })

  it("reads the date from the XML kept with the invoice, not from another document's", async () => {
    const xml = (number: string, date: string) =>
      readFileSync("src/lib/__tests__/fixtures/fattura-pa/standard.xml", "utf-8")
        .replace("<Numero>112/2026</Numero>", `<Numero>${number}</Numero>`)
        .replace(/<Data>[^<]*<\/Data>/, `<Data>${date}</Data>`)
    Object.assign(stored, { other: xml("99/2026", "2026-12-01"), own: xml("14/2026", "2026-12-20") })
    const file = (path: string) => ({ path, name: `${path}.xml`, kind: "xml" as const, size: 1, uploadedAt: at })
    const box = await review(original("o14", "14/2026", { files: [file("other"), file("own")] }))
    expect(await within(box).findByRole("combobox", { name: "Invoice it corrects" })).toBeInTheDocument()
    await vi.waitFor(() => expect(corrects(box)).toHaveTextContent("14/2026 of 20 Dec 2026 · €6,100.00"))
    expect(within(box).queryByLabelText("Its date")).toBeNull()
  })

  const open14 = () => original("o14", "14/2026", { fic: linked })

  it("keeps what was picked and typed when the connection comes back", async () => {
    const box = await review(original("o14", "14/2026"), original("o9", "9/2026"))
    await pick(box, "9/2026 · €6,100.00")
    fireEvent.change(await within(box).findByLabelText("Its date"), { target: { value: "2026-12-02" } })
    fireEvent.change(line(box), { target: { value: "Discount on 9/2026" } })
    const before = calls.length
    act(() => {
      onlineManager.setOnline(false)
      onlineManager.setOnline(true)
    })
    await act(() => new Promise((r) => setTimeout(r, 20)))
    expect(calls.slice(before)).toEqual([])
    expect(corrects(box)).toHaveTextContent("9/2026")
    expect(within(box).getByLabelText("Its date")).toHaveValue("2026-12-02")
    expect(line(box)).toHaveValue("Discount on 9/2026")
  })

  it("says a 409 for the invoice it was given for, and only while that one is picked", async () => {
    answers.o14 = theirs("2026-12-31")
    answers.o9 = theirs("2026-12-02")
    answers.create = { error: "nothing_to_credit", reason: "not_sent" }
    failing.create = 409
    const box = await review(open14(), original("o9", "9/2026", { fic: linked }))
    set(box, "Credit note date", "2027-01-08")
    await pick(box, "14/2026 of 31 Dec 2026 · €6,100.00")
    fireEvent.click(createButton(box))
    expect(await within(box).findByRole("alert")).toHaveTextContent("Invoice 14/2026 hasn't reached SDI, so there is nothing to credit")
    expect(createButton(box)).toBeDisabled()
    await pick(box, "9/2026 of 2 Dec 2026 · €6,100.00")
    expect(within(box).queryByRole("alert")).toBeNull()
    expect(createButton(box)).toBeEnabled()
    await pick(box, "14/2026 of 31 Dec 2026 · €6,100.00")
    expect(within(box).getByRole("alert")).toHaveTextContent("Invoice 14/2026")
    expect(createButton(box)).toBeDisabled()
  })

  it("drops the size warning for an invoice the create refused, and only for that one", async () => {
    answers.o14 = theirs("2026-12-31")
    answers.o9 = theirs("2026-12-02")
    answers.create = { error: "nothing_to_credit", reason: "not_sent" }
    failing.create = 409
    const small = (id: string, number: string) => original(id, number, { amount: 500, vat: 110, fic: linked })
    const box = await review(small("o14", "14/2026"), small("o9", "9/2026"))
    set(box, "Credit note date", "2027-01-08")
    await pick(box, "14/2026 of 31 Dec 2026 · €610.00")
    await vi.waitFor(() => expect(warning(box)).toHaveTextContent(larger("14/2026", "€610.00")))
    fireEvent.click(createButton(box))
    expect(await within(box).findByRole("alert")).toHaveTextContent("Invoice 14/2026 hasn't reached SDI")
    expect(warning(box)).toBeNull()
    await pick(box, "9/2026 of 2 Dec 2026 · €610.00")
    expect(warning(box)).toHaveTextContent(larger("9/2026", "€610.00"))
  })

  it("records that the invoice it corrects had already gone", async () => {
    answers.o14 = { ...theirs("2026-12-31"), fic: { ...link, documentId: 800, sentAt: "2026-12-31T11:00:00.000Z", noticed: true } }
    const client = newClient()
    await reviewWith(client, [original("o14", "14/2026", { fic: { documentId: 800, createdAt: at, sentAt: null } })])
    await vi.waitFor(() => expect(client.getQueriesData<Invoice[]>({ queryKey: ["invoices"] })[0][1]?.find((i) => i.id === "o14")?.fic).toMatchObject({ noticed: true }))
  })

  it("keeps saying it may have been created when another invoice is picked", async () => {
    answers.o14 = theirs("2026-12-31")
    answers.o9 = theirs("2026-12-02")
    answers.create = { error: "maybe_created" }
    failing.create = 502
    const box = await review(open14(), original("o9", "9/2026", { fic: linked }))
    set(box, "Credit note date", "2027-01-08")
    await pick(box, "14/2026 of 31 Dec 2026 · €6,100.00")
    fireEvent.click(createButton(box))
    await within(box).findByText(/it may have been created/)
    await pick(box, "9/2026 of 2 Dec 2026 · €6,100.00")
    expect(within(box).getByText(/it may have been created/)).toBeInTheDocument()
    expect(createButton(box)).toBeDisabled()
  })

  it("names Fatture in Cloud's number, and hints when an edited line doesn't", async () => {
    answers.o14 = { ...theirs("2026-12-31"), number: "15" }
    const box = await review(open14())
    await vi.waitFor(() => expect(corrects(box)).toHaveTextContent("15 of 31 Dec 2026 · €6,100.00"))
    expect(line(box)).toHaveValue("Credit on invoice 15 of 31 Dec 2026: consulting services, December 2026")
    fireEvent.change(line(box), { target: { value: "Discount on 14" } })
    expect(within(box).getByText("This line doesn't name invoice 15.")).toBeInTheDocument()
    expect(line(box)).toHaveValue("Discount on 14")
    fireEvent.change(line(box), { target: { value: "Discount on 15" } })
    expect(within(box).queryByText(/This line doesn't name/)).toBeNull()
  })

  it("lets another invoice be picked when the only one of its month never reached SDI", async () => {
    answers.o14 = { ...theirs("2026-12-31", "not_sent"), number: "15" }
    const box = await review(open14(), original("o9", "9/2026", { yearMonth: "2026-10" }))
    expect(await within(box).findByText("Invoice 15 hasn't reached SDI, so there is nothing to credit")).toBeInTheDocument()
    await click("Pick Another Invoice", box)
    expect(corrects(box)).toHaveTextContent("Pick the invoice")
    expect(within(box).getByText("1 invoice covers December 2026: pick the one this corrects.")).toBeInTheDocument()
    expect(line(box)).toHaveValue("Consulting services, December 2026")
  })

  it("waits for the read, with Create off", async () => {
    let done = () => {}
    waiting.o14 = new Promise((r) => (done = r))
    answers.o14 = theirs("2026-12-31")
    const box = await review(open14())
    expect(createButton(box)).toBeDisabled()
    expect(within(box).getByRole("status")).toHaveTextContent("Reading Fatture in Cloud...")
    done()
    await vi.waitFor(() => expect(createButton(box)).toBeEnabled())
  })

  it("says the read failed, and tries again", async () => {
    answers.o14 = { error: "unreachable" }
    failing.o14 = 502
    const box = await review(open14())
    expect(await within(box).findByRole("alert")).toHaveTextContent("Fatture in Cloud can't be reached. Try again.")
    expect(createButton(box)).toBeDisabled()
    delete failing.o14
    answers.o14 = theirs("2026-12-31")
    await click("Try Again", box)
    await vi.waitFor(() => expect(createButton(box)).toBeEnabled())
  })

  it("holds one never sent and then deleted there, as the read says before the link goes", async () => {
    answers.o14 = { state: "gone", notIssued: "not_sent" }
    const box = await review(open14())
    expect(await within(box).findByText("Invoice 14/2026 hasn't reached SDI, so there is nothing to credit")).toBeInTheDocument()
  })

  it("holds another company's one that was never sent", async () => {
    answers.o14 = { state: "other_company", notIssued: "rejected" }
    const box = await review(open14())
    expect(await within(box).findByText("SDI rejected invoice 14/2026, so there is nothing to credit")).toBeInTheDocument()
  })

  it.each(["TD04", "TD08"])("takes no date from a kept %s with the invoice's own number", async (kind) => {
    stored.note = readFileSync("src/lib/__tests__/fixtures/fattura-pa/standard.xml", "utf-8")
      .replace("<Numero>112/2026</Numero>", "<Numero>14/2026</Numero>")
      .replace("<TipoDocumento>TD01</TipoDocumento>", `<TipoDocumento>${kind}</TipoDocumento>`)
    expect(stored.note).toContain(kind)
    const file = { path: "note", name: "note.xml", kind: "xml" as const, size: 1, uploadedAt: at }
    const box = await review(original("o14", "14/2026", { files: [file] }))
    expect(await within(box).findByLabelText("Its date")).toHaveValue("")
    expect(corrects(box)).not.toHaveTextContent(" of ")
  })

  it("says when no invoice shares its month", async () => {
    const box = await review(original("o9", "9/2026", { yearMonth: "2026-10" }))
    expect(within(box).getByText("No invoice to this customer covers December 2026: pick the one this corrects.")).toBeInTheDocument()
  })

  it.each([
    ["Credit note date", "Credit note date"],
    ["Its date", "Its date"],
  ])("sends nothing with a year before 2000 in %s, said under the field", async (field) => {
    const box = await review(original("o14", "14/2026"))
    fireEvent.change(await within(box).findByLabelText("Its date"), { target: { value: "2026-12-05" } })
    set(box, "Credit note date", "2027-01-08")
    set(box, field, "0202-12-05")
    const input = within(box).getByLabelText(field)
    expect(input).toHaveAttribute("min", "2000-01-01")
    expect(input).toHaveAttribute("aria-invalid", "true")
    expect(input).toHaveAccessibleDescription("Check the year of this date.")
    fireEvent.click(createButton(box))
    expect(calls.filter((c) => c.startsWith("POST"))).toEqual([])
  })

  it("ties the after-the-credit-note error to its date", async () => {
    const box = await review(original("o14", "14/2026"))
    set(box, "Credit note date", "2027-01-08")
    fireEvent.change(await within(box).findByLabelText("Its date"), { target: { value: "2027-01-09" } })
    expect(within(box).getByLabelText("Its date")).toHaveAccessibleDescription("The invoice can't be dated after the credit note.")
  })

  it("offers no Send to SDI when the created one names no invoice, and says why", async () => {
    answers.o14 = theirs("2026-12-31")
    answers.create = { ...created, corrects: null }
    const box = await review(open14())
    set(box, "Credit note date", "2027-01-08")
    await vi.waitFor(() => expect(createButton(box)).toBeEnabled())
    fireEvent.click(createButton(box))
    expect(await within(box).findByText(noReference)).toBeInTheDocument()
    expect(within(box).queryByRole("button", { name: "Send to SDI" })).toBeNull()
  })

  const noReference = "The credit note in Fatture in Cloud doesn't say which invoice it corrects. Add it there, then send it."
  const afterReload = async (corrects_: unknown) => {
    answers.i1 = { state: "linked", url: null, amountMismatch: [], corrects: corrects_ }
    data.getInvoices = [{ ...note, number: "15", fic: { documentId: 901, createdAt: at, sentAt: null } }]
    render(
      <QueryClientProvider client={newClient()}>
        <InvoiceSheet userId="u1" state={{ kind: "edit", invoiceId: "i1" }} onStateChange={() => {}} />
      </QueryClientProvider>,
    )
    return screen.findByRole("region", { name: "Fatture in Cloud" })
  }

  it("says after a reload that it names no invoice, with no Send to SDI", async () => {
    const block = await afterReload(null)
    expect(await within(block).findByText(noReference)).toBeInTheDocument()
    expect(within(block).queryByRole("button", { name: "Send to SDI" })).toBeNull()
  })

  it.each([
    [{ state: "no_reference" }, noReference],
    [{ state: "nothing_to_credit", reason: "rejected", number: "15" }, "SDI rejected invoice 15, so there is nothing to credit"],
  ])("says %o from send in the dialog, and Send goes off", async (held, words) => {
    answers.send = held
    await click("Send to SDI", await afterReload({ number: "14/2026", date: "2026-12-31" }))
    const box = await dialog()
    await click("Send to SDI", box)
    expect(await within(box).findByText(words)).toBeInTheDocument()
    expect(within(box).getByRole("button", { name: "Send to SDI" })).toBeDisabled()
    expect(within(box).queryByText(/You can delete this credit note/)).toBeNull()
  })

  it("says a rejected credit note's hint as a credit note", async () => {
    const sdi = { status: "discarded", reason: "Invalid VAT number", code: "00305", date: "2026-12-16", checkedAt: at }
    data.getInvoices = [{ ...note, fic: { documentId: 901, createdAt: at, sentAt: at, sdi } }]
    render(
      <QueryClientProvider client={newClient()}>
        <InvoiceSheet userId="u1" state={{ kind: "edit", invoiceId: "i1" }} onStateChange={() => {}} />
      </QueryClientProvider>,
    )
    const block = await screen.findByRole("region", { name: "Fatture in Cloud" })
    expect(within(block).getByText("Correct it in Fatture in Cloud and send it again there. The status here follows by itself.")).toBeInTheDocument()
  })

  it("has nothing to correct with no invoice to the customer", async () => {
    const box = await review(original("x", "3/2026", { clientId: "c2" }))
    expect(within(box).getByText("Nordwind Retail has no invoice here to correct. Record it first.")).toBeInTheDocument()
    expect(within(box).queryByRole("button", { name: "Create in Fatture in Cloud" })).toBeNull()
  })

  it("shows the reference again before Send to SDI after a reload", async () => {
    answers.i1 = { state: "linked", url: null, amountMismatch: [], corrects: { number: "14/2026", date: "2026-12-31" } }
    data.getInvoices = [{ ...note, number: "15", fic: { documentId: 901, createdAt: at, sentAt: null } }]
    render(
      <QueryClientProvider client={newClient()}>
        <InvoiceSheet userId="u1" state={{ kind: "edit", invoiceId: "i1" }} onStateChange={() => {}} />
      </QueryClientProvider>,
    )
    await click("Send to SDI", await screen.findByRole("region", { name: "Fatture in Cloud" }))
    const box = await dialog()
    expect(within(box).getByText("Invoice 14/2026 of 31 Dec 2026")).toBeInTheDocument()
    expect(within(box).getByText("€1,220.00 incl. VAT €220.00")).toBeInTheDocument()
  })
})
