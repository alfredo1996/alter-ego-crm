/**
 * The company's /invoices page (Invoices.dc) over a fixed clock (15 Sep 2026): August is the
 * last closed month. The maths is covered in lib/__tests__/invoices.test.ts, the
 * sheet in invoice-sheet.test.tsx and a client's page in client-page.test.tsx;
 * this checks the page shows the figures, the Ready cards and the invoice table,
 * that a Ready card opens the one sheet, and that the Status tabs (?status=), the
 * search and the Customer filter narrow the table.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { act, fireEvent, render, screen, within } from "@testing-library/react"
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"

import { goTo } from "@/test-utils/next-address"

import { BillingShell } from "../billing-shell"
import { SdiReadLine } from "../fic-sdi"


const at = new Date(2026, 8, 1)
const DATA: Record<string, unknown> = {
  getClients: [
    {
      id: "c1", userId: "u1", name: "Acme", vatNumber: null, email: null, contactName: null,
      contactPhone: null, notes: null, isActive: true, createdAt: at, updatedAt: at,
    },
    {
      id: "c2", userId: "u1", name: "Beta", vatNumber: null, email: null, contactName: null,
      contactPhone: null, notes: null, isActive: true, createdAt: at, updatedAt: at,
    },
    // No contract at all, one invoice still owed.
    {
      id: "c3", userId: "u1", name: "Gamma", vatNumber: null, email: null, contactName: null,
      contactPhone: null, notes: null, isActive: true, createdAt: at, updatedAt: at,
    },
  ],
  getEngagements: [
    // €500/day, 16 h logged in August: €1,000, plus Audit's credit note back on the client's balance.
    {
      id: "e1", userId: "u1", clientId: "c1", name: "Platform", opportunityId: null, dailyRate: 500,
      vatApplicable: true, contractedDays: null, defaultDaysPerMonth: 10, startMonth: null,
      endMonth: null, endDate: null, isActive: true, notes: null, createdAt: at, updatedAt: at,
    },
    // Never logged; its credit note (recorded before invoices named their customer) is Acme's.
    {
      id: "e2", userId: "u1", clientId: "c1", name: "Audit", opportunityId: null, dailyRate: 600,
      vatApplicable: true, contractedDays: null, defaultDaysPerMonth: 5, startMonth: null,
      endMonth: null, endDate: null, isActive: true, notes: null, createdAt: at, updatedAt: at,
    },
    // Beta: a quarter logged on one contract and a retainer first logged late in August, invoiced
    // on the client: August's two invoices cover both contracts and run €8,000 ahead.
    {
      id: "e3", userId: "u1", clientId: "c2", name: "Quarterly", opportunityId: null, dailyRate: 500,
      vatApplicable: true, contractedDays: null, defaultDaysPerMonth: 10, startMonth: null,
      endMonth: null, endDate: null, isActive: true, notes: null, createdAt: at, updatedAt: at,
    },
    {
      id: "e4", userId: "u1", clientId: "c2", name: "Retainer", opportunityId: null, dailyRate: 500,
      vatApplicable: true, contractedDays: null, defaultDaysPerMonth: 10, startMonth: null,
      endMonth: null, endDate: null, isActive: true, notes: null, createdAt: at, updatedAt: at,
    },
  ],
  getTimecards: [
    { id: "e1_2026-08-10", userId: "u1", engagementId: "e1", date: "2026-08-10", hours: 16, notes: null, createdAt: at, updatedAt: at },
    // Scheduled after today (15 Sep): it counts from its day on, never as logged in September.
    { id: "e1_2026-09-16", userId: "u1", engagementId: "e1", date: "2026-09-16", hours: 8, notes: null, createdAt: at, updatedAt: at },
    ...["2026-06-15", "2026-07-15", "2026-08-15"].map((date) => (
      { id: `e3_${date}`, userId: "u1", engagementId: "e3", date, hours: 80, notes: null, createdAt: at, updatedAt: at }
    )),
    { id: "e4_2026-08-25", userId: "u1", engagementId: "e4", date: "2026-08-25", hours: 32, notes: null, createdAt: at, updatedAt: at },
  ],
  getInvoices: [
    {
      id: "i1", userId: "u1", engagementId: "e2", number: "NC 1/2026", yearMonth: "2026-08", amount: -500, vat: -110,
      dueDate: null, paidDate: null, createdAt: at, updatedAt: at,
    },
    {
      id: "i2", userId: "u1", clientId: "c2", engagementId: null, number: "16/2026", yearMonth: "2026-08", amount: 15000, vat: 3300,
      dueDate: null, paidDate: null, createdAt: at, updatedAt: at,
    },
    {
      id: "i3", userId: "u1", clientId: "c2", engagementId: null, number: "17/2026", yearMonth: "2026-08", amount: 10000, vat: 2200,
      dueDate: null, paidDate: null, createdAt: at, updatedAt: at,
    },
    {
      id: "i4", userId: "u1", clientId: "c3", engagementId: null, number: "15/2026", yearMonth: "2026-07", amount: 1000, vat: 220,
      dueDate: new Date(2026, 7, 31), paidDate: null, createdAt: at, updatedAt: at,
    },
  ],
}

/** The address the page wrote. */
const address = () => window.location.pathname + window.location.search
vi.mock("@/hooks/use-auth", () => ({ useAuth: () => ({ user: { id: "u1" }, getIdToken: async () => "id-token" }) }))
vi.mock("@/lib/backend", () => ({
  getBackend: () => ({
    db: new Proxy(
      {},
      {
        get: (_db, method) => () => Promise.resolve(DATA[String(method)] ?? []),
      },
    ),
  }),
}))

// Date only: fake timers would stall TanStack and findBy.
beforeAll(() => vi.setSystemTime(new Date(2026, 8, 15)))
afterAll(() => vi.useRealTimers())
beforeEach(() => {
  goTo("/invoices")
})

function renderShell(queries: { staleTime?: number } = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, ...queries } } })
  return render(
    <QueryClientProvider client={client}>
      <BillingShell />
    </QueryClientProvider>,
  )
}

const card = (id: string) => document.getElementById(id) as HTMLElement
/** A figure of the Summary strip: its label's card. */
const figure = (label: string) => within(screen.getByRole("region", { name: "Summary" })).getByText(label).parentElement!
/** The table body's rows, by their number. */
const numbers = () =>
  within(within(card("invoices")).getAllByRole("rowgroup")[1])
    .getAllByRole("row")
    .map((r) => within(r).getAllByRole("button")[0].textContent)

describe("BillingShell for the company", () => {
  it("lists what is ready to invoice and every invoice, with the overdue one a click from its figure", async () => {
    renderShell()
    await screen.findByRole("heading", { name: "Invoices", level: 1 })
    expect(screen.getByRole("button", { name: "Create Invoice" })).toHaveAttribute("aria-haspopup", "dialog")
    expect(figure("To invoice")).toHaveTextContent("€1,500.00")
    expect(figure("To invoice")).toHaveTextContent("net · from hours in ended months · See below")
    expect(within(figure("To invoice")).getByRole("link", { name: "See below" })).toHaveAttribute("href", "#ready")
    expect(figure("Unpaid")).toHaveTextContent("€31,720.00")
    expect(figure("Unpaid")).toHaveTextContent("incl. VAT · 3 invoices")
    // The detail's pill, and a phone's beside the figure (CSS shows one): both open the Overdue tab,
    // whatever tab or customer the table was on.
    const overdue = screen.getAllByRole("link", { name: "1 overdue" })
    expect(overdue).toHaveLength(2)
    for (const link of overdue) expect(link).toHaveAttribute("href", "/invoices?status=overdue#invoices")

    // Beta ran ahead: only Acme's August is ready, and it adds up to the figure.
    expect(card("ready")).toHaveTextContent("Ended months, net · from your logged hours")
    const ready = within(card("ready")).getAllByRole("listitem")
    expect(ready).toHaveLength(1)
    expect(within(ready[0]).getByRole("article", { name: "Acme" })).toHaveTextContent(
      "Acme€1,500.00 + VATAug 2026 · 16 h · Platform",
    )

    // Newest work month first; August's three were recorded together, so they keep their order.
    expect(numbers()).toEqual(["NC 1/2026", "16/2026", "17/2026", "15/2026"])
    const rows = within(within(card("invoices")).getAllByRole("rowgroup")[1]).getAllByRole("row")
    expect(rows[3]).toHaveTextContent("Gamma")
    expect(within(rows[3]).getAllByText("Overdue · due 31 Aug")).not.toHaveLength(0)

    fireEvent.click(within(ready[0]).getByRole("button", { name: "Create Invoice for Acme, August 2026" }))
    const sheet = await screen.findByRole("dialog", { name: "Record Invoice" })
    expect(within(sheet).getByLabelText("Invoice number")).toHaveValue("18/2026")
  })

  it("narrows the invoices by status tab (?status=), search and customer", async () => {
    renderShell()
    await screen.findByRole("heading", { name: "Invoices", level: 1 })
    expect(screen.getByRole("tab", { name: "All 4", selected: true })).toBeInTheDocument()
    expect(screen.getByRole("tab", { name: "Unpaid 4" })).toBeInTheDocument()
    expect(screen.getByRole("tab", { name: "Paid 0" })).toBeInTheDocument()

    fireEvent.mouseDown(screen.getByRole("tab", { name: "Overdue 1" }), { button: 0 })
    expect(address()).toBe("/invoices?status=overdue")
    expect(screen.getByRole("tab", { name: "Overdue 1", selected: true })).toBeInTheDocument()
    expect(numbers()).toEqual(["15/2026"])

    // The search counts in every tab, so the tabs say where the matches are.
    fireEvent.change(screen.getByRole("searchbox", { name: "Search invoices" }), { target: { value: "beta" } })
    expect(screen.getByRole("tab", { name: "All 2" })).toBeInTheDocument()
    expect(card("invoices")).toHaveTextContent("No invoices match these filters.")
    fireEvent.click(screen.getByRole("button", { name: "Show All" }))
    expect(address()).toBe("/invoices")
    expect(screen.getByRole("searchbox", { name: "Search invoices" })).toHaveValue("")
    expect(numbers()).toEqual(["NC 1/2026", "16/2026", "17/2026", "15/2026"])

    // A deep link to a customer: only its invoices, the select saying whose.
    act(() => goTo("/invoices?customer=c3"))
    expect(screen.getByRole("combobox", { name: "Customer" })).toHaveTextContent("Customer: Gamma")
    expect(numbers()).toEqual(["15/2026"])
  })

  it("scrolls to the overdue invoices once they are drawn, from a search that hid them", async () => {
    goTo("/invoices?status=overdue")
    renderShell()
    await screen.findByRole("tab", { name: "Overdue 1", selected: true })
    fireEvent.change(screen.getByRole("searchbox", { name: "Search invoices" }), { target: { value: "beta" } })
    expect(card("invoices")).toHaveTextContent("No invoices match these filters.")
    // What the page held each time it scrolled: a table still empty is too short to scroll to.
    const held: (string | null)[][] = []
    const scroll = vi.spyOn(Element.prototype, "scrollIntoView").mockImplementation(() => void held.push(numbers()))
    try {
      fireEvent.click(screen.getAllByRole("link", { name: "1 overdue" })[0])
      expect(address()).toBe("/invoices?status=overdue")
      expect(held.at(-1)).toEqual(["15/2026"])
    } finally {
      scroll.mockRestore()
    }
  })

  it("offers the month being worked once the ended months are all invoiced", async () => {
    const saved = { ...DATA }
    const timecards = DATA.getTimecards as object[]
    DATA.getTimecards = [
      ...timecards,
      { id: "e1_2026-09-10", userId: "u1", engagementId: "e1", date: "2026-09-10", hours: 8, notes: null, createdAt: at, updatedAt: at },
    ]
    DATA.getInvoices = [
      ...(DATA.getInvoices as object[]),
      {
        id: "i5", userId: "u1", clientId: "c1", engagementId: null, number: "18/2026", yearMonth: "2026-08", amount: 1500,
        vat: 330, dueDate: null, paidDate: null, createdAt: at, updatedAt: at,
      },
    ]
    try {
      renderShell()
      await screen.findByRole("heading", { name: "Invoices", level: 1 })
      expect(figure("To invoice")).toHaveTextContent("€0.00net · ended months are all invoiced")
      expect(figure("Logged in September")).toHaveTextContent("net · 8 h across 1 customer · See below")
      expect(card("ready")).toHaveTextContent("September so far, net · ended months are all invoiced")
      const ready = within(card("ready")).getAllByRole("listitem")
      expect(ready).toHaveLength(1)
      expect(ready[0]).toHaveTextContent("Acme€500.00 + VATSep 2026 · 8 h · Platform")

      fireEvent.click(within(ready[0]).getByRole("button", { name: "Create Invoice for Acme, September 2026" }))
      const sheet = await screen.findByRole("dialog", { name: "Record Invoice" })
      expect(within(sheet).getByRole("combobox", { name: "From" })).toHaveTextContent("Sep 2026")
      expect(within(sheet).getByRole("combobox", { name: "To" })).toHaveTextContent("Sep 2026")
    } finally {
      Object.assign(DATA, saved)
    }
  })

  it("offers no month being worked that an invoice in advance already covers", async () => {
    const saved = { ...DATA }
    DATA.getTimecards = [
      ...(DATA.getTimecards as object[]),
      { id: "e1_2026-09-10", userId: "u1", engagementId: "e1", date: "2026-09-10", hours: 8, notes: null, createdAt: at, updatedAt: at },
    ]
    DATA.getInvoices = [
      ...(DATA.getInvoices as object[]),
      {
        id: "i5", userId: "u1", clientId: "c1", engagementId: null, number: "18/2026", yearMonth: "2026-08", amount: 1500,
        vat: 330, dueDate: null, paidDate: null, createdAt: at, updatedAt: at,
      },
      // September invoiced in advance: €5,000 against the €500 logged so far.
      {
        id: "i6", userId: "u1", clientId: "c1", engagementId: null, number: "19/2026", yearMonth: "2026-09", amount: 5000,
        vat: 1100, dueDate: null, paidDate: null, createdAt: at, updatedAt: at,
      },
    ]
    try {
      renderShell()
      await screen.findByRole("heading", { name: "Invoices", level: 1 })
      expect(figure("Logged in September")).toHaveTextContent("€500.00")
      expect(figure("Logged in September")).not.toHaveTextContent("See below")
      expect(card("ready")).toHaveTextContent("Nothing to invoice: every ended month with hours is invoiced.")
      expect(within(card("ready")).queryByRole("listitem")).toBeNull()
    } finally {
      Object.assign(DATA, saved)
    }
  })

  it("offers only what a part invoice leaves of the month being worked", async () => {
    const saved = { ...DATA }
    DATA.getTimecards = [
      ...(DATA.getTimecards as object[]),
      { id: "e1_2026-09-10", userId: "u1", engagementId: "e1", date: "2026-09-10", hours: 8, notes: null, createdAt: at, updatedAt: at },
    ]
    DATA.getInvoices = [
      ...(DATA.getInvoices as object[]),
      ...[["i5", "2026-08", 1500], ["i6", "2026-09", 200]].map(([id, yearMonth, amount]) => (
        { id, userId: "u1", clientId: "c1", engagementId: null, number: `${id}/2026`, yearMonth, amount, vat: 0, dueDate: null, paidDate: null, createdAt: at, updatedAt: at }
      )),
    ]
    try {
      renderShell()
      await screen.findByRole("heading", { name: "Invoices", level: 1 })
      expect(figure("Logged in September")).toHaveTextContent("€500.00")
      expect(within(card("ready")).getByRole("listitem")).toHaveTextContent("Acme€300.00 + VATSep 2026 · 8 h · Platform")
    } finally {
      Object.assign(DATA, saved)
    }
  })

  it("says where a month under a running invoice is to come from, with no Create Invoice for it", async () => {
    const saved = { ...DATA }
    DATA.getInvoices = [
      { id: "q", userId: "u1", clientId: "c1", engagementId: null, number: "5/2026", fromMonth: "2026-08", yearMonth: "2026-09",
        amount: 1000, vat: 0, dueDate: null, paidDate: null, createdAt: at, updatedAt: at },
    ]
    DATA.getTimecards = (saved.getTimecards as { engagementId: string }[]).filter((t) => t.engagementId === "e1")
    try {
      renderShell()
      await screen.findByRole("heading", { name: "Invoices", level: 1 })
      expect(card("ready")).toHaveTextContent("Acme. Provisional: €500.00 to come from 5/2026 (Aug–Sep 2026)")
      expect(card("ready")).toHaveTextContent("Final once September 2026 ends")
      expect(within(card("ready")).queryByRole("listitem")).toBeNull()
      expect(card("ready")).not.toHaveTextContent("Nothing to invoice")
      expect(figure("To invoice")).toHaveTextContent("€0.00net · from hours in ended months")
    } finally {
      Object.assign(DATA, saved)
    }
  })

  it("offers the month being worked beside a provisional amount without calling ended months all invoiced", async () => {
    const saved = { ...DATA }
    DATA.getInvoices = [
      ...(saved.getInvoices as { clientId?: string }[]).filter((i) => i.clientId === "c2"),
      { id: "q", userId: "u1", clientId: "c1", engagementId: null, number: "5/2026", fromMonth: "2026-08", yearMonth: "2026-09",
        amount: 1000, vat: 0, dueDate: null, paidDate: null, createdAt: at, updatedAt: at },
    ]
    DATA.getTimecards = [
      ...(saved.getTimecards as object[]),
      { id: "e3_2026-09-10", userId: "u1", engagementId: "e3", date: "2026-09-10", hours: 8, notes: null, createdAt: at, updatedAt: at },
    ]
    try {
      renderShell()
      await screen.findByRole("heading", { name: "Invoices", level: 1 })
      expect(card("ready")).toHaveTextContent("September so far, net")
      expect(card("ready")).not.toHaveTextContent("all invoiced")
    } finally {
      Object.assign(DATA, saved)
    }
  })

  it("says so in one line when nothing is ready", async () => {
    const saved = { ...DATA }
    DATA.getTimecards = []
    try {
      renderShell()
      await screen.findByRole("heading", { name: "Invoices", level: 1 })
      expect(card("ready")).toHaveTextContent("Ready to InvoiceNothing to invoice: every ended month with hours is invoiced.")
      expect(within(card("ready")).queryByRole("listitem")).toBeNull()
    } finally {
      Object.assign(DATA, saved)
    }
  })
})

describe("BillingShell: what SDI said", () => {
  const read = (status: string, checkedAt = new Date(2026, 8, 10, 9, 0)) => ({ status, reason: null, code: null, date: null, checkedAt })
  const linked = (sdi?: ReturnType<typeof read>) => ({ documentId: 901, createdAt: at, sentAt: at, sdi })
  const invoice = (number: string, fic: object | null) => ({
    id: number, userId: "u1", clientId: "c3", engagementId: null, number, yearMonth: "2026-08", amount: 100, vat: 22,
    dueDate: null, paidDate: null, fic, createdAt: at, updatedAt: at,
  })
  const original = DATA.getInvoices
  const fetched = vi.fn()
  let refreshed: () => Response
  beforeEach(() => {
    fetched.mockReset().mockImplementation(async () => refreshed())
    refreshed = () => new Response(JSON.stringify({ invoices: [] }))
    vi.stubGlobal("fetch", fetched)
  })
  afterEach(() => {
    DATA.getInvoices = original
    vi.unstubAllGlobals()
  })

  async function chipOf(number: string, words: string) {
    const row = (await within(card("invoices")).findByRole("button", { name: number })).closest("tr")!
    // One for the phone's row, one for the Status column.
    return (await within(row).findAllByText(words))[0]
  }

  it("shows each sent invoice's chip in its tone, and when it was read", async () => {
    DATA.getInvoices = [
      invoice("1", null),
      invoice("2", { documentId: 901, createdAt: at, sentAt: null }),
      invoice("3", linked()),
      invoice("4", linked(read("sent"))),
      invoice("5", linked(read("discarded"))),
    ]
    renderShell()
    await screen.findByRole("heading", { name: "Invoices", level: 1 })
    expect(await chipOf("1", "Recorded by hand, not sent from here")).toHaveClass("bg-muted")
    expect(await chipOf("2", "Not sent")).toHaveClass("bg-muted")
    expect(await chipOf("3", "SDI · Waiting for SDI")).toHaveClass("bg-info-soft")
    expect(await chipOf("4", "SDI · Sent 1 Sep")).toHaveClass("bg-success-soft")
    expect(await chipOf("5", "Rejected by SDI · fix it in Fatture in Cloud")).toHaveClass("bg-danger-soft")
    expect(await screen.findByText("SDI status from Fatture in Cloud, read when this page opened · less than a minute ago")).toBeInTheDocument()
    expect(fetched).toHaveBeenCalledExactlyOnceWith("/api/fic/refresh", { method: "POST", body: "{}", headers: { authorization: "Bearer id-token" } })
  })

  it("puts what the refresh read on the row", async () => {
    DATA.getInvoices = [invoice("3", linked())]
    const fic = { documentId: 901, createdAt: at, sentAt: at, sdi: read("discarded") }
    refreshed = () => new Response(JSON.stringify({ invoices: [{ id: "3", fic }] }))
    renderShell()
    await screen.findByRole("heading", { name: "Invoices", level: 1 })
    expect(await chipOf("3", "Rejected by SDI · fix it in Fatture in Cloud")).toBeInTheDocument()
  })

  it("asks again as a sent invoice's sheet opens over the page", async () => {
    DATA.getInvoices = [invoice("3", linked())]
    // As the app's own client: fresh for a minute.
    renderShell({ staleTime: 60_000 })
    await screen.findByRole("heading", { name: "Invoices", level: 1 })
    await screen.findByText(/read when this page opened/)
    const refreshes = () => fetched.mock.calls.filter(([url]) => url === "/api/fic/refresh").length
    expect(refreshes()).toBe(1)
    fireEvent.click(within(card("invoices")).getByRole("button", { name: "3" }))
    await vi.waitFor(() => expect(refreshes()).toBe(2))
  })

  it("keeps the last status and says so when Fatture in Cloud can't be reached", async () => {
    DATA.getInvoices = [invoice("4", linked(read("pending")))]
    refreshed = () => new Response(JSON.stringify({ error: "rate_limited" }), { status: 429 })
    renderShell()
    await screen.findByRole("heading", { name: "Invoices", level: 1 })
    expect(await screen.findByText("Couldn't reach Fatture in Cloud: showing the status of 10 Sep, 09:00")).toBeInTheDocument()
    expect(await chipOf("4", "SDI · Waiting for SDI")).toBeInTheDocument()
    expect(screen.queryByText(/read when this page opened/)).toBeNull()
  })

  it("waits out Retry-After before asking again, and keeps saying it couldn't reach it", async () => {
    DATA.getInvoices = [invoice("4", linked(read("pending")))]
    refreshed = () => new Response(JSON.stringify({ error: "rate_limited" }), { status: 429, headers: { "retry-after": "120" } })
    renderShell()
    await screen.findByText(/Couldn't reach Fatture in Cloud/)
    const refreshes = () => fetched.mock.calls.filter(([url]) => url === "/api/fic/refresh").length
    const openSheet = async () => {
      fireEvent.click(within(card("invoices")).getByRole("button", { name: "4" }))
      const sheet = await screen.findByRole("dialog")
      expect(await within(sheet).findByText(/Couldn't reach Fatture in Cloud/)).toBeInTheDocument()
      fireEvent.click(within(sheet).getByRole("button", { name: "Close" }))
    }
    await openSheet()
    expect(refreshes()).toBe(1)
    vi.setSystemTime(Date.now() + 121_000)
    fireEvent.click(within(card("invoices")).getByRole("button", { name: "4" }))
    await vi.waitFor(() => expect(refreshes()).toBe(2))
    vi.setSystemTime(new Date(2026, 8, 15))
  })

  it("keeps the time since the read current", () => {
    vi.useFakeTimers({ now: new Date(2026, 8, 15, 9, 0) })
    const { unmount } = render(<SdiReadLine refresh={{ error: null, dataUpdatedAt: Date.now() }} invoices={[]} />)
    expect(screen.getByRole("status")).toHaveTextContent("less than a minute ago")
    act(() => void vi.advanceTimersByTime(5 * 60_000))
    expect(screen.getByRole("status")).toHaveTextContent("5 minutes ago")
    unmount()
    vi.useRealTimers()
    vi.setSystemTime(new Date(2026, 8, 15))
  })

  it("says nothing about SDI and asks nothing when no invoice is in Fatture in Cloud", async () => {
    renderShell()
    await screen.findByRole("heading", { name: "Invoices", level: 1 })
    expect(screen.queryByText(/SDI|Recorded by hand/)).toBeNull()
    expect(fetched).not.toHaveBeenCalled()
  })
})

const hrefs = (scope: HTMLElement, name: string | RegExp) => within(scope).getAllByRole("link", { name }).map((l) => l.getAttribute("href"))

it("names the Ready cards' client and contracts, and the table's customer, as links that open no sheet", async () => {
  renderShell()
  await screen.findByRole("heading", { name: "Invoices", level: 1 })
  const ready = card("ready")
  expect(hrefs(ready, "Acme")).toEqual(["/clients/c1"])
  expect(hrefs(ready, "Platform")).toEqual(["/contracts/e1"])
  const gamma = within(card("invoices")).getAllByRole("link", { name: "Gamma" })
  expect(gamma.map((l) => l.getAttribute("href"))).toEqual(["/clients/c3", "/clients/c3"])
  fireEvent.click(gamma[0])
  fireEvent.click(within(ready).getByRole("link", { name: "Platform" }))
  expect(screen.queryByRole("dialog")).toBeNull()
})
