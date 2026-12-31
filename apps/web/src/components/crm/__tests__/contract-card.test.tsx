/**
 * The contract dialogs (Edit, Amend, Delete; useContractActions, on a client's page, whose contract
 * cards open them) decide on the hours and the invoices, which chat may have just written:
 * each click fetches them anew, past a cached copy, and opens its dialog only then.
 * Meanwhile the button says it is busy; a failed fetch says so in the card; and only the
 * last click opens anything. Amend Contract is a button on the card, Edit and Delete sit
 * behind its More menu.
 */
import { isoDate } from "@alter-ego/kernel/dates"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { addMonths, endOfMonth, format } from "date-fns"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { ClientPage } from "@/components/crm/client-page"
import { weekMonday } from "@/lib/timecards"

const reads = vi.hoisted(() => ({
  calls: {} as Record<string, number>,
  /** The arguments of each method's last call. */
  args: {} as Record<string, unknown[]>,
  /** getTimecards answers after the page's own read: each call takes the next, "hold" waits for release(). */
  timecards: [] as ("ok" | "fail" | "hold")[],
  held: [] as (() => void)[],
}))
beforeEach(() => {
  reads.calls = {}
  reads.args = {}
  reads.timecards = []
  reads.held = []
})

const now = new Date()
const DATA: Record<string, unknown> = {
  getClients: [
    {
      id: "c1", userId: "u1", name: "Lumon", vatNumber: null, email: null, contactName: null,
      contactPhone: null, notes: null, isActive: true, createdAt: now, updatedAt: now,
    },
  ],
  getEngagements: [
    {
      id: "e1", userId: "u1", clientId: "c1", name: "Migration", opportunityId: null, dailyRate: 700,
      vatApplicable: false, contractedDays: 80, defaultDaysPerMonth: 10, startMonth: null,
      endMonth: null, endDate: null, isActive: true, notes: null, createdAt: now, updatedAt: now,
    },
  ],
}

vi.mock("@/hooks/use-auth", () => ({ useAuth: () => ({ user: { id: "u1" } }) }))
vi.mock("@/lib/backend", () => ({
  getBackend: () => ({
    db: new Proxy(
      {},
      {
        get: (_db, method) => (...args: unknown[]) => {
          const name = String(method)
          reads.calls[name] = (reads.calls[name] ?? 0) + 1
          reads.args[name] = args
          // The page's own first read always answers: only the dialogs' fetches are scripted.
          if (name === "getTimecards" && reads.calls[name] > 1) {
            const answer = reads.timecards.shift() ?? "ok"
            if (answer === "fail") return Promise.reject(new Error("offline"))
            if (answer === "hold") return new Promise((resolve) => reads.held.push(() => resolve([])))
          }
          // The page's own first read of the journal answers; a scripted Error fails the dialog's.
          if (name === "getJournal" && DATA[name] instanceof Error) return reads.calls[name] > 1 ? Promise.reject(DATA[name]) : Promise.resolve([])
          return Promise.resolve(DATA[name] ?? (name.endsWith("Settings") ? null : []))
        },
      },
    ),
  }),
}))
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
  usePathname: () => "/",
}))

async function renderPage() {
  // The app's staleTime: a cached copy under a minute old would otherwise be read as is.
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 60_000 } } })
  render(
    <QueryClientProvider client={client}>
      <ClientPage clientId="c1" />
    </QueryClientProvider>,
  )
  await screen.findByRole("heading", { name: "Lumon", level: 1 })
  return client
}
// hidden: once a dialog is open, Radix hides the page behind it from the accessibility tree.
const button = (name: string) => screen.getByRole("button", { name, hidden: true })
const more = () => button("More actions for Migration")
/** Edit Contract and Delete Contract: the card's More menu, opened from the keyboard as Radix allows in jsdom. */
async function menu(item: "Edit Contract" | "Delete Contract" | "Close Contract") {
  more().focus()
  fireEvent.keyDown(more(), { key: "Enter" })
  fireEvent.click(await screen.findByRole("menuitem", { name: item }))
}

it.each([
  ["Log Time", "/hours?contract=e1"],
  ["All Invoices", "/invoices?customer=c1#invoices"],
])("%s names what it is about", async (name, href) => {
  await renderPage()
  expect(screen.getByRole("link", { name })).toHaveAttribute("href", href)
})

it.each([
  ["not started yet, its first week", 1, "startMonth"],
  // Past the 3 months hours go ahead: the Hours page says so for that week.
  ["starting past what Hours takes, its first week", 5, "startMonth"],
  ["ended but not closed, its last week", -2, "endMonth"],
] as const)("Log Time on a contract %s", async (_label, offset, field) => {
  const saved = DATA.getEngagements as object[]
  const month = format(addMonths(now, offset), "yyyy-MM")
  DATA.getEngagements = [{ ...saved[0], [field]: month }]
  try {
    await renderPage()
    const day = field === "startMonth" ? `${month}-01` : isoDate(endOfMonth(addMonths(now, offset)))
    expect(screen.getByRole("link", { name: "Log Time" })).toHaveAttribute("href", `/hours?week=${weekMonday(day, now)}&contract=e1`)
  } finally {
    DATA.getEngagements = saved
  }
})

describe("The contract dialogs", () => {
  it("opens Amend once the hours are in, its button busy and announced meanwhile", async () => {
    reads.timecards = ["hold"]
    await renderPage()
    fireEvent.click(button("Amend Contract"))
    await waitFor(() => expect(button("Amend Contract")).toHaveAttribute("aria-busy", "true"))
    expect(screen.getByText("Loading the logged hours…")).toBeInTheDocument()
    expect(screen.queryByRole("dialog")).toBeNull()

    act(() => reads.held[0]())
    expect(await screen.findByRole("dialog", { name: "Amend Contract" })).toBeInTheDocument()
    expect(button("Amend Contract")).not.toHaveAttribute("aria-busy")
  })

  it("fetches the hours and invoices again on every click, past a copy still fresh", async () => {
    await renderPage()
    const timecardsBefore = reads.calls.getTimecards
    const invoicesBefore = reads.calls.getInvoices
    fireEvent.click(button("Amend Contract"))
    const dialog = await screen.findByRole("dialog", { name: "Amend Contract" })
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }))
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())

    await menu("Edit Contract")
    await screen.findByRole("dialog", { name: "Edit Contract" })
    expect(reads.calls.getTimecards).toBe(timecardsBefore + 2)
    expect(reads.calls.getInvoices).toBe(invoicesBefore + 2)
  })

  it("says so in the row when the hours fail to load, and opens nothing", async () => {
    reads.timecards = ["fail"]
    await renderPage()
    await menu("Edit Contract")
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Couldn't load the logged hours and invoices, so this contract can't be changed right now. Try again in a moment.",
    )
    expect(screen.queryByRole("dialog")).toBeNull()
    // No dialog will take the focus: the menu hands it back to More, not to the page.
    await waitFor(() => expect(more()).toHaveFocus())
    // The next click tries again.
    await menu("Edit Contract")
    expect(await screen.findByRole("dialog", { name: "Edit Contract" })).toBeInTheDocument()
    expect(screen.queryByRole("alert")).toBeNull()
  })

  it("opens only the last dialog asked for, however the answers arrive", async () => {
    reads.timecards = ["hold"]
    await renderPage()
    fireEvent.click(button("Amend Contract"))
    await menu("Edit Contract")
    await waitFor(() => expect(reads.held).toHaveLength(1))
    act(() => reads.held[0]())
    await screen.findByRole("dialog", { name: "Edit Contract" })
    expect(screen.getAllByRole("dialog")).toHaveLength(1)
  })

  it("Edit Contract writes the field that was changed, and the client with it", async () => {
    await renderPage()
    await menu("Edit Contract")
    const dialog = await screen.findByRole("dialog", { name: "Edit Contract" })
    fireEvent.change(within(dialog).getByLabelText("Name"), { target: { value: "Migration 2" } })
    // jsdom's own step check refuses amounts a browser takes.
    dialog.querySelector("form")!.noValidate = true
    fireEvent.click(within(dialog).getByRole("button", { name: "Save" }))
    await waitFor(() => expect(reads.args.updateEngagement).toStrictEqual(["u1", "e1", { clientId: "c1", name: "Migration 2" }]))
  })

  // #246: chat moves the contract while Edit is open: the save sends the client it has now.
  it("Edit Contract never moves a contract back to the client it was opened on", async () => {
    const saved = DATA.getEngagements as object[]
    const client = await renderPage()
    await menu("Edit Contract")
    const dialog = await screen.findByRole("dialog", { name: "Edit Contract" })
    try {
      DATA.getEngagements = [{ ...saved[0], clientId: "c2" }]
      await act(async () => {
        await client.refetchQueries({ queryKey: ["engagements"] })
        // TanStack notifies on the next task.
        await new Promise((r) => setTimeout(r, 10))
      })
      fireEvent.change(within(dialog).getByLabelText("Name"), { target: { value: "Migration 2" } })
      dialog.querySelector("form")!.noValidate = true
      fireEvent.click(within(dialog).getByRole("button", { name: "Save" }))
      await waitFor(() => expect(reads.args.updateEngagement).toStrictEqual(["u1", "e1", { clientId: "c2", name: "Migration 2" }]))
    } finally {
      DATA.getEngagements = saved
    }
  })

  it("puts focus back on the button that opened a dialog", async () => {
    await renderPage()
    const amend = button("Amend Contract")
    amend.focus()
    fireEvent.click(amend)
    const dialog = await screen.findByRole("dialog", { name: "Amend Contract" })
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }))
    await waitFor(() => expect(amend).toHaveFocus())
  })

  it("names Edit and Delete in the card's More menu, and puts focus back on More", async () => {
    // A menu item is gone once its dialog opens: focus returns to the button that opened the menu.
    await renderPage()
    await menu("Edit Contract")
    const dialog = await screen.findByRole("dialog", { name: "Edit Contract" })
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }))
    await waitFor(() => expect(more()).toHaveFocus())
  })
})

describe("Delete Contract", () => {
  it("says how many journal entries are only on it, and go with it", async () => {
    const entry = (id: string, solutionId: string | null) => ({ id, engagementId: "e1", solutionId })
    DATA.getJournal = [entry("j1", null), entry("j2", null), entry("j3", "s1")]
    try {
      await renderPage()
      await menu("Delete Contract")
      const dialog = await screen.findByRole("alertdialog", { name: "Delete Contract" })
      expect(dialog).toHaveTextContent("So do its invoices. 2 journal entries only on this contract are deleted with it.")
    } finally {
      delete DATA.getJournal
    }
  })
})

describe("Delete Contract without a journal read", () => {
  it("opens nothing when the journal can't be read: the confirm could not say what goes", async () => {
    DATA.getJournal = new Error("offline")
    try {
      await renderPage()
      await menu("Delete Contract")
      await waitFor(() => expect(reads.calls.getJournal).toBeGreaterThan(0))
      await act(() => new Promise((resolve) => setTimeout(resolve, 0)))
      expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument()
    } finally {
      delete DATA.getJournal
    }
  })
})

describe("Close Contract", () => {
  // Hours make Delete a Close; the contract has no start, so it closes on today.
  const contract = (DATA.getEngagements as Record<string, unknown>[])[0]
  const thisMonth = format(now, "yyyy-MM")
  const nextMonth = format(addMonths(now, 1), "yyyy-MM")
  const amendment = (from: string) => ({ from, dailyRate: 800, addedDays: null, lastDay: null, lastDayBefore: null, note: null })
  beforeEach(() => {
    DATA.getTimecards = [
      { id: `e1_${thisMonth}-01`, userId: "u1", engagementId: "e1", date: `${thisMonth}-01`, hours: 8, createdAt: now, updatedAt: now },
    ]
  })
  afterEach(() => {
    delete DATA.getTimecards
    delete contract.amendments
  })

  it("refuses a close that ends before an amendment, and names the fix", async () => {
    contract.amendments = [amendment(nextMonth)]
    await renderPage()
    await menu("Close Contract")
    const dialog = await screen.findByRole("alertdialog", { name: "Close Contract" })
    expect(dialog).toHaveTextContent(
      `The end moves before the ${format(addMonths(now, 1), "MMM yyyy")} amendment: it would never apply. Remove it with Amend Contract first.`,
    )
    expect(within(dialog).queryByRole("button", { name: "Close Contract" })).toBeNull()
  })

  it.each([
    ["no amendments", undefined],
    ["an amendment from this month", [amendment(thisMonth)]],
  ])("closes on today with %s", async (_label, amendments) => {
    contract.amendments = amendments
    await renderPage()
    await menu("Close Contract")
    const dialog = await screen.findByRole("alertdialog", { name: "Close Contract" })
    expect(dialog).not.toHaveTextContent("would never apply")
    fireEvent.click(within(dialog).getByRole("button", { name: "Close Contract" }))
    await waitFor(() => expect(reads.calls.updateEngagement).toBe(1))
    const today = isoDate(new Date())
    expect(reads.args.updateEngagement).toEqual(["u1", "e1", { isActive: false, endDate: today, endMonth: thisMonth }])
  })
})
