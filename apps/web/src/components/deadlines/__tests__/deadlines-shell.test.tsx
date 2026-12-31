/**
 * The Deadlines page on made-up data, on Thursday 15 October 2026 as the mockups
 * draw it: one list card grouped by period, a row's single action, the Next 30
 * days strip, Done's last three, the search, and edit and delete in the dialog.
 */
import { Toaster } from "@alter-ego/ui/ui/toaster"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"

import { client, contract } from "@/components/crm/__tests__/solution-fixtures"
import { DeadlinesShell } from "@/components/deadlines/deadlines-shell"
import { goTo } from "@/test-utils/next-address"

import type { CompanyDeadline, Invoice, Opportunity, Task } from "@/types"

vi.mock("@/hooks/use-auth", () => ({ useAuth: () => ({ user: { id: "u1" } }) }))
const DATA: Record<string, unknown> = {}
const CALLS: [string, unknown[]][] = []
vi.mock("@/lib/backend", () => ({
  getBackend: () => ({
    db: new Proxy(
      {},
      {
        get: (_db, method) =>
          (...args: unknown[]) => {
            CALLS.push([String(method), args])
            return Promise.resolve(DATA[String(method)] ?? [])
          },
      },
    ),
  }),
}))

const off = vi.hoisted(() => new Set<string>())
vi.mock("@/modules", async (actual) => ({
  ...(await actual<Record<string, unknown>>()),
  isModuleOn: (id: string) => !off.has(id),
}))

const at = new Date(2026, 0, 1)
const oct = (d: number) => new Date(2026, 9, d)

const invoice = (o: Partial<Invoice> & Pick<Invoice, "id" | "clientId" | "number" | "amount" | "vat">) =>
  ({
    userId: "u1", engagementId: null, fromMonth: null, yearMonth: "2026-09", dueDate: null, paidDate: null,
    paidAccountId: null, createdAt: at, updatedAt: at, ...o,
  }) as Invoice
const task = (o: Partial<Task> & Pick<Task, "id" | "clientId" | "title">): Task => ({
  userId: "u1", engagementId: null, dueDate: null, notes: null, isDone: false, startedAt: null, labels: [],
  createdAt: at, updatedAt: at, ...o,
})
const deadline = (o: Partial<CompanyDeadline> & Pick<CompanyDeadline, "id" | "title" | "date">): CompanyDeadline => ({
  userId: "u1", kind: "admin", amount: null, notes: null, isDone: false, createdAt: at, updatedAt: at, ...o,
})
const deal: Opportunity = {
  id: "o1", userId: "u1", clientId: "c3", title: "Graph RAG Assistant", stage: "proposal", probability: 40,
  dailyRate: 520, estimatedDaysPerMonth: 8, estimatedDurationMonths: 4, expectedStartMonth: null, vatApplicable: true,
  nextActionDate: oct(17), nextActionNote: "Send revised proposal", notes: null, lostReason: null, closedAt: null,
  engagementId: null, createdAt: at, updatedAt: at,
}

beforeAll(() => {
  // Only Date: the queries' timers stay real.
  vi.useFakeTimers({ toFake: ["Date"] })
  vi.setSystemTime(new Date(2026, 9, 15, 10))
})
afterAll(() => vi.useRealTimers())

afterEach(() => off.clear())
beforeEach(() => {
  CALLS.length = 0
  DATA.getClients = [client("c1", "Nordwind Retail S.p.A."), client("c2", "Lumen Srl"), client("c3", "Vela Analytics Srl")]
  DATA.getEngagements = [contract("e1", "c1", "Product Graph")]
  DATA.getOpportunities = [deal]
  DATA.getInvoices = [
    invoice({ id: "i27", clientId: "c3", number: "27/2026", amount: 1440, vat: 316.8, dueDate: oct(5) }),
    invoice({ id: "i25", clientId: "c1", number: "25/2026", amount: 4160, vat: 915.2, dueDate: oct(31) }),
    invoice({ id: "i26", clientId: "c2", number: "26/2026", amount: 4500, vat: 990, dueDate: oct(31), paidDate: oct(9) }),
  ]
  DATA.getTasks = [
    task({ id: "t1", clientId: "c2", title: "Book forecasting intro call", dueDate: oct(12) }),
    task({ id: "t2", clientId: "c3", title: "Draft Graph RAG proposal", dueDate: oct(17) }),
    task({ id: "t3", clientId: "c2", title: "Send September timesheet", dueDate: oct(3), isDone: true }),
  ]
  DATA.getCompanyDeadlines = [
    deadline({ id: "d1", title: "File F24 for withholding", date: oct(16), kind: "tax", amount: 480 }),
    deadline({ id: "d2", title: "Renew professional insurance", date: new Date(2026, 10, 1), amount: 620 }),
    deadline({ id: "d3", title: "Annual accounts filing", date: new Date(2026, 8, 30), amount: 150, isDone: true }),
    deadline({ id: "d4", title: "Register the trademark", date: new Date(2026, 7, 3), isDone: true }),
  ]
})

async function show() {
  cleanup()
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <DeadlinesShell />
      <Toaster />
    </QueryClientProvider>,
  )
  await screen.findByRole("heading", { name: "Deadlines", level: 1 })
}

const region = (name: string) => screen.getByRole("region", { name })
const row = (name: string) => screen.getByRole("listitem", { name })
const rowNames = (name: string) =>
  within(region(name))
    .getAllByRole("listitem")
    .map((li) => document.getElementById(li.getAttribute("aria-labelledby")!)!.textContent)

describe("the Deadlines list", () => {
  it("is one list grouped by period, overdue first and done last, each period a region with its count and days", async () => {
    await show()
    expect(screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent)).toEqual([
      "Next 30 days", "Overdue", "This week", "This month", "Later", "Done",
    ])
    expect(rowNames("Overdue")).toEqual(["Invoice 27/2026", "Book forecasting intro call"])
    expect(region("Overdue")).toHaveTextContent(/^Overdue2before today/)
    expect(rowNames("This week")).toEqual(["File F24 for withholding", "Draft Graph RAG proposal", "Send revised proposal"])
    expect(region("This week")).toHaveTextContent(/^This week315–18 Oct/)
    expect(rowNames("This month")).toEqual(["Invoice 25/2026"])
    expect(rowNames("Later")).toEqual(["Renew professional insurance"])
  })

  it("gives each row one action, and says whose it is beside its kind", async () => {
    await show()
    const late = row("Invoice 27/2026")
    expect(late).toHaveTextContent("Overdue")
    expect(late).toHaveTextContent("InvoiceVela Analytics Srl")
    expect(late).toHaveTextContent("+€1,756.80")
    expect(within(late).getByRole("button", { name: "Mark Paid" })).toHaveAccessibleDescription("Invoice 27/2026")

    expect(within(row("Book forecasting intro call")).getByRole("button", { name: "Mark Done" })).toBeInTheDocument()

    const mine = row("File F24 for withholding")
    expect(mine).toHaveTextContent("TaxYours")
    expect(mine).toHaveTextContent("−€480.00")
    expect(within(mine).getByText("16 October 2026")).toHaveClass("sr-only")

    const followUp = row("Send revised proposal")
    expect(followUp).toHaveTextContent("Follow-upGraph RAG Assistant · Vela Analytics Srl")
    expect(within(followUp).getByRole("link", { name: "Open Deal" })).toHaveAttribute("href", "/pipeline?client=c3&deal=o1")
    // Derived from the pipeline: nothing to open.
    expect(within(followUp).queryByRole("button")).toBeNull()

    expect(row("Invoice 26/2026")).toHaveTextContent("Paid 9 Oct")
    expect(within(row("Invoice 26/2026")).getByRole("button", { name: "Mark Unpaid" })).toBeInTheDocument()
    expect(row("Send September timesheet")).toHaveTextContent("Done")
    expect(within(row("Send September timesheet")).getByRole("button", { name: "Reopen" })).toBeInTheDocument()
  })

  it("ticks a task done, and reopens a deadline", async () => {
    await show()
    fireEvent.click(within(row("Book forecasting intro call")).getByRole("button", { name: "Mark Done" }))
    fireEvent.click(within(row("Annual accounts filing")).getByRole("button", { name: "Reopen" }))
    await waitFor(() => {
      expect(CALLS).toContainEqual(["updateTask", ["u1", "t1", { isDone: true }]])
      expect(CALLS).toContainEqual(["updateCompanyDeadline", ["u1", "d3", { isDone: false }]])
    })
  })

  it("says a row was marked done, which can file it behind Show All Done, and Undo reopens it", async () => {
    await show()
    // A title no other test marks done: the toast store outlives a test.
    fireEvent.click(within(row("File F24 for withholding")).getByRole("button", { name: "Mark Done" }))
    expect(await screen.findByText("File F24 for withholding marked done.")).toBeInTheDocument()
    fireEvent.click(screen.getByRole("button", { name: "Undo" }))
    await waitFor(() => expect(CALLS).toContainEqual(["updateCompanyDeadline", ["u1", "d1", { isDone: false }]]))
  })

  it("shows the newest three done, then all of them", async () => {
    await show()
    expect(rowNames("Done")).toEqual(["Invoice 26/2026", "Send September timesheet", "Annual accounts filing"])
    fireEvent.click(screen.getByRole("button", { name: "Show All 4 Done" }))
    expect(rowNames("Done")).toHaveLength(4)
    // Focus moves to the first row it brought in, not back to the top of the page.
    expect(within(row("Register the trademark")).getByRole("button", { name: "Register the trademark" })).toHaveFocus()
  })

  it("sums the next 30 days: what comes in, what goes out, and what is late", async () => {
    await show()
    const strip = region("Next 30 days")
    expect(strip).toHaveTextContent("To collect+€6,832.002 invoices")
    expect(strip).toHaveTextContent("To pay−€1,100.002 of your deadlines")
    expect(within(strip).getByRole("link", { name: /Overdue\s*2\s*1 invoice, 1 task/ })).toHaveAttribute("href", "#overdue")
    expect(strip).toHaveTextContent("15 Oct – 14 Nov")
  })

  it("takes an open credit note with no due date off what is to collect", async () => {
    DATA.getInvoices = [...(DATA.getInvoices as Invoice[]), invoice({ id: "n1", clientId: "c1", number: "NC 1/2026", amount: -500, vat: -110 })]
    await show()
    expect(region("Next 30 days")).toHaveTextContent("To collect+€6,222.002 invoices")
  })

  it("takes the Overdue link to the overdue rows from the calendar, and past a search that hid them", async () => {
    await show()
    const overdueLink = () => within(region("Next 30 days")).getByRole("link", { name: /^Overdue/ })
    const search = () => screen.getByRole("searchbox", { name: "Search deadlines" })

    fireEvent.mouseDown(screen.getByRole("tab", { name: "Calendar" }))
    expect(screen.queryByRole("region", { name: "Overdue" })).toBeNull()
    // The browser's own jump would leave a history entry Next cannot go Back to, so the page scrolls itself.
    const scroll = vi.spyOn(Element.prototype, "scrollIntoView")
    expect(fireEvent.click(overdueLink())).toBe(false)
    expect(scroll).toHaveBeenCalledTimes(1)
    expect(scroll.mock.contexts[0]).toBe(region("Overdue"))
    expect(region("Overdue")).toHaveFocus()
    expect(screen.getByRole("tab", { name: "List" })).toHaveAttribute("aria-selected", "true")
    expect(rowNames("Overdue")).toHaveLength(2)

    fireEvent.change(search(), { target: { value: "insurance" } })
    expect(screen.queryByRole("region", { name: "Overdue" })).toBeNull()
    fireEvent.click(overdueLink())
    expect(search()).toHaveValue("")
    expect(rowNames("Overdue")).toHaveLength(2)

    // Already on the list it scrolls once, and past a source filter only when every row is back: before that the
    // page can be too short to get there.
    for (const source of ["", "?source=task"]) {
      act(() => goTo(`/deadlines${source}`))
      scroll.mockClear()
      const rowsAtScroll: number[] = []
      scroll.mockImplementation(function (this: Element) {
        rowsAtScroll.push(this.querySelectorAll("li").length)
      })
      fireEvent.click(overdueLink())
      expect(rowsAtScroll).toEqual([2])
      expect(window.location.search).toBe("")
    }
    scroll.mockRestore()
  })

  it("narrows to a search over titles and clients, and says when nothing matches", async () => {
    await show()
    fireEvent.change(screen.getByRole("searchbox", { name: "Search deadlines" }), { target: { value: "lumen" } })
    expect(rowNames("Overdue")).toEqual(["Book forecasting intro call"])
    expect(screen.queryByRole("region", { name: "This week" })).toBeNull()
    // The strip still counts everything.
    expect(region("Next 30 days")).toHaveTextContent("+€6,832.00")

    fireEvent.change(screen.getByRole("searchbox", { name: "Search deadlines" }), { target: { value: "nothing like it" } })
    expect(screen.getByText("No deadlines match these filters.")).toBeInTheDocument()
    fireEvent.click(screen.getByRole("button", { name: "Show All" }))
    expect(rowNames("Overdue")).toHaveLength(2)
  })

  it("saves only the field of a deadline that was changed", async () => {
    await show()
    fireEvent.click(screen.getByRole("button", { name: "File F24 for withholding" }))
    const dialog = await screen.findByRole("dialog", { name: "Edit Deadline" })
    fireEvent.change(within(dialog).getByLabelText("What's due"), { target: { value: "File F24" } })
    // jsdom's own step check refuses amounts a browser takes.
    dialog.querySelector("form")!.noValidate = true
    fireEvent.click(within(dialog).getByRole("button", { name: "Save" }))
    await waitFor(() => expect(CALLS).toContainEqual(["updateCompanyDeadline", ["u1", "d1", { title: "File F24" }]]))
  })

  it("opens your own deadline to edit it, with Delete in the dialog", async () => {
    await show()
    fireEvent.click(screen.getByRole("button", { name: "File F24 for withholding" }))
    const dialog = await screen.findByRole("dialog", { name: "Edit Deadline" })
    expect(within(dialog).getByLabelText("What's due")).toHaveValue("File F24 for withholding")
    fireEvent.click(within(dialog).getByRole("button", { name: "Delete Deadline" }))
    const confirm = await screen.findByRole("alertdialog", { name: "Delete Deadline" })
    fireEvent.click(within(confirm).getByRole("button", { name: "Delete" }))
    await waitFor(() => expect(CALLS).toContainEqual(["deleteCompanyDeadline", ["u1", "d1"]]))
  })

  it("opens a task in the task dialog", async () => {
    await show()
    fireEvent.click(screen.getByRole("button", { name: "Draft Graph RAG proposal" }))
    expect(await screen.findByRole("dialog")).toHaveTextContent("Draft Graph RAG proposal")
  })
  it("names a run-out month only for a contract still inside its budget (#308)", async () => {
    const capped = (id: string, name: string) => ({
      ...contract(id, "c1", name), contractedDays: 10, startMonth: "2026-10",
    })
    DATA.getEngagements = [capped("over", "Over Budget"), capped("under", "Under Budget")]
    const hours = (engagementId: string, days: number) =>
      Array.from({ length: days }, (_, n) => ({
        id: `${engagementId}${n}`, userId: "u1", engagementId, date: `2026-09-${String(n + 1).padStart(2, "0")}`,
        hours: 8, notes: null, createdAt: at, updatedAt: at,
      }))
    DATA.getTimecards = [...hours("over", 15), ...hours("under", 3)]
    await show()
    expect(await screen.findByText("Under Budget budget used up")).toBeInTheDocument()
    expect(screen.queryByText("Over Budget budget used up")).toBeNull()
    // Its own page, not the whole of Projections.
    expect(within(row("Under Budget budget used up")).getByRole("link", { name: "Open Contract" })).toHaveAttribute("href", "/contracts/under")
  })
})

describe("the Deadlines list without accounting", () => {
  it("has no invoice rows, no Mark Paid, no To collect figure and no Invoice source, and keeps the rest", async () => {
    off.add("accounting")
    await show()
    expect(rowNames("Overdue")).toEqual(["Book forecasting intro call"])
    expect(screen.queryByText("Invoice 25/2026")).toBeNull()
    expect(screen.queryByRole("button", { name: "Mark Paid" })).toBeNull()
    expect(region("Next 30 days")).not.toHaveTextContent("To collect")
    expect(region("Next 30 days")).toHaveTextContent("To pay−€1,100.002 of your deadlines")
    fireEvent.click(screen.getByRole("combobox", { name: "Source" }))
    expect(screen.queryByRole("option", { name: "Invoices" })).toBeNull()
    expect(screen.getByRole("option", { name: "Follow-ups" })).toBeInTheDocument()
  })
})

describe("the Deadlines view is in the address", () => {
  const tab = (name: string) => screen.getByRole("tab", { name })
  async function source(option: string) {
    fireEvent.keyDown(screen.getByRole("combobox", { name: "Source" }), { key: "Enter" })
    fireEvent.keyDown(await screen.findByRole("option", { name: option }), { key: "Enter" })
  }
  const day = () => screen.getByRole("button", { name: /^17 October 2026/ })

  it("writes the view, the source and the picked day, the list with every source clean", async () => {
    await show()
    fireEvent.mouseDown(tab("Calendar"))
    await source("Tasks")
    fireEvent.click(day())
    expect(window.location.search).toBe("?view=calendar&source=task&day=2026-10-17")
    fireEvent.mouseDown(tab("List"))
    await source("All sources")
    // The list and every source are the defaults; the picked day stays picked, as it did on the page.
    expect(window.location.search).toBe("?day=2026-10-17")
  })

  it("opens the address as it was left, on the picked day's month", async () => {
    goTo("/deadlines?view=calendar&source=manual&day=2026-11-01")
    await show()
    expect(tab("Calendar")).toHaveAttribute("aria-selected", "true")
    expect(screen.getByRole("combobox", { name: "Source" })).toHaveTextContent("Yours")
    expect(rowNames("Sunday 1 November 2026")).toEqual(["Renew professional insurance"])
  })

  it("keeps the calendar's month in the address, through a day picked in another month", async () => {
    goTo("/deadlines?view=calendar")
    await show()
    fireEvent.click(screen.getByRole("button", { name: "Next month" }))
    expect(window.location.search).toBe("?view=calendar&month=2026-11")
    cleanup()
    await show()
    expect(screen.getByText("November 2026")).toBeInTheDocument()
    // A grey day of the month after: picked, and the month stays.
    fireEvent.click(screen.getByRole("button", { name: /^1 December 2026/ }))
    expect(window.location.search).toBe("?view=calendar&month=2026-11&day=2026-12-01")
    expect(screen.getByText("November 2026")).toBeInTheDocument()
    fireEvent.click(screen.getByRole("button", { name: "Next month" }))
    // The picked day's own month is the default again.
    expect(window.location.search).toBe("?view=calendar&day=2026-12-01")
    expect(screen.getByText("December 2026")).toBeInTheDocument()
  })

  it("reads a month it does not know as the picked day's", async () => {
    goTo("/deadlines?view=calendar&month=2026-13&day=2026-11-01")
    await show()
    expect(screen.getByText("November 2026")).toBeInTheDocument()
  })

  it("reads a view, a source and a day it does not know as none", async () => {
    goTo("/deadlines?view=grid&source=nope&day=2026-13-40")
    await show()
    expect(tab("List")).toHaveAttribute("aria-selected", "true")
    expect(screen.getByRole("combobox", { name: "Source" })).toHaveTextContent("Source: All")
    expect(rowNames("Overdue")).toHaveLength(2)
  })
})

const hrefs = (scope: HTMLElement, name: string | RegExp) => within(scope).getAllByRole("link", { name }).map((l) => l.getAttribute("href"))

it("names the client of an invoice and of a task as a link", async () => {
  await show()
  expect(hrefs(row("Invoice 25/2026"), "Nordwind Retail S.p.A.")).toEqual(["/clients/c1"])
  expect(hrefs(row("Draft Graph RAG proposal"), "Vela Analytics Srl")).toEqual(["/clients/c3"])
})

it("names a follow-up's client and a contract budget's client as links", async () => {
  DATA.getEngagements = [{ ...contract("e1", "c1", "Product Graph"), contractedDays: 10, startMonth: "2026-10" }]
  DATA.getTimecards = [{ id: "h1", userId: "u1", engagementId: "e1", date: "2026-10-01", hours: 8, notes: null, createdAt: at, updatedAt: at }]
  await show()
  expect(hrefs(row("Send revised proposal"), "Vela Analytics Srl")).toEqual(["/clients/c3"])
  const budget = await screen.findByRole("listitem", { name: "Product Graph budget used up" })
  expect(hrefs(budget, "Nordwind Retail S.p.A.")).toEqual(["/clients/c1"])
  expect(budget).toHaveTextContent("Nordwind Retail S.p.A. · from the plan")
})
