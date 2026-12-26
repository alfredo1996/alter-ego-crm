import { isoDate } from "@alter-ego/kernel/dates"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { act, render, screen, waitFor, within } from "@testing-library/react"
import { addMonths, endOfMonth, format, subDays, subMonths } from "date-fns"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { clearMockFinance, mockFinance } from "../../../adapter-mock"
import { QuickAddFab } from "../../quick-add-fab"
import { RecurringShell } from "../../recurring/recurring-shell"
import { DashboardShell } from "../dashboard-shell"

const toast = vi.fn()
vi.mock("@alter-ego/ui/use-toast", () => ({ useToast: () => ({ toast }) }))
// The host's database is the finance mock itself, so a spy on it is what the page calls.
vi.mock("../../../host", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  useAuth: () => ({ user: { id: "u1" } }),
  getBackend: () => ({ db: mockFinance }),
}))
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
  usePathname: () => "/",
}))

// The app's staleTime: a list the page was handed is fresh, so nothing re-reads it on mount.
const renderShell = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 60_000 } } })}>
      {/* The app layout mounts the phone's + on this route too; its dialog must not read on its own. */}
      <DashboardShell />
      <QuickAddFab />
    </QueryClientProvider>,
  )

describe("DashboardShell, daily writes", () => {
  beforeEach(() => localStorage.clear())

  it("takes no account balance snapshot, and on a day with nothing due reads accounts and categories once each", async () => {
    const db = mockFinance
    const getAccounts = vi.spyOn(db, "getAccounts")
    const getCategories = vi.spyOn(db, "getCategories")
    // The once-a-day net worth snapshot reads the accounts itself; this test counts the page's reads.
    vi.spyOn(db, "takeSnapshot").mockResolvedValue({ id: "s", userId: "u1", date: new Date(), totalAssets: 0, totalLiabilities: 0, netWorth: 0 })
    renderShell()
    await screen.findByRole("heading", { name: "Dashboard" })
    // The due bills run is over and whatever it refreshes has been read.
    await waitFor(() => expect(localStorage.getItem(`alter-ego-generate-due-u1-${isoDate(new Date())}`)).toBe("1"))
    await act(() => new Promise((r) => setTimeout(r, 50)))
    // The dashboard read both; its own hooks and the dialogs reuse them.
    expect(getAccounts).toHaveBeenCalledTimes(1)
    expect(getCategories).toHaveBeenCalledTimes(1)
    expect(db).not.toHaveProperty("takeAccountBalanceSnapshots")
    // Both daily marks are the person's own: another one signing in on this browser gets theirs.
    await waitFor(() => expect(Object.keys(localStorage).sort()).toEqual([`alter-ego-generate-due-u1-${isoDate(new Date())}`, `alter-ego-snapshot-u1-${isoDate(new Date())}`]))
  })
})

describe("DashboardShell, net worth", () => {
  beforeEach(() => {
    localStorage.clear()
    vi.restoreAllMocks()
    clearMockFinance()
  })

  it("takes one snapshot per day, whatever the flags, and says the change since last month end", async () => {
    const db = mockFinance
    await db.createAccount("u1", { name: "Everyday", type: "checking", currency: "USD", balance: 1000 })
    const takeSnapshot = vi.spyOn(db, "takeSnapshot")
    const lastMonthEnd = endOfMonth(subMonths(new Date(), 1))
    vi.spyOn(db, "getNetWorthAt").mockResolvedValue({
      id: "s", userId: "u1", date: lastMonthEnd, totalAssets: 850, totalLiabilities: 0, netWorth: 850,
    })
    const first = renderShell()
    expect(await screen.findByText("Net worth")).toBeInTheDocument()
    expect(await screen.findByText(new RegExp(`^Up .*150.* since ${format(lastMonthEnd, "d MMMM")}$`))).toBeInTheDocument()
    await waitFor(() => expect(localStorage.getItem(`alter-ego-snapshot-u1-${isoDate(new Date())}`)).toBe("1"))
    first.unmount()
    renderShell()
    await screen.findByText("Net worth")
    expect(takeSnapshot).toHaveBeenCalledTimes(1)
  })

  it("takes the snapshot only after the dashboard is in", async () => {
    const db = mockFinance
    await db.createAccount("u1", { name: "Everyday", type: "checking", currency: "USD", balance: 1000 })
    const real = db.getDashboardData.bind(db)
    let release!: () => void
    const gate = new Promise<void>((r) => (release = r))
    vi.spyOn(db, "getDashboardData").mockImplementation(async (...a) => {
      await gate
      return real(...a)
    })
    const takeSnapshot = vi.spyOn(db, "takeSnapshot")
    renderShell()
    await new Promise((r) => setTimeout(r, 50))
    expect(takeSnapshot).not.toHaveBeenCalled()
    release()
    await waitFor(() => expect(takeSnapshot).toHaveBeenCalledTimes(1))
  })

  it("shows no change line for a new user with no snapshot", async () => {
    const db = mockFinance
    await db.createAccount("u1", { name: "Everyday", type: "checking", currency: "USD", balance: 1000 })
    const at = vi.spyOn(db, "getNetWorthAt")
    renderShell()
    await screen.findByText("Net worth")
    await waitFor(() => expect(at).toHaveBeenCalled())
    await at.mock.results[0].value
    expect(screen.queryByText(/since/)).toBeNull()
  })
})

describe("DashboardShell, slow budgets", () => {
  it("shows the page without waiting for budgets, then fills the card", async () => {
    const db = mockFinance
    const account = await db.createAccount("u1", { name: "Everyday", type: "checking", currency: "USD", balance: 100 })
    await db.createTransaction("u1", {
      accountId: account.id, type: "expense", amount: 5, currency: "USD", description: "Coffee beans", date: new Date(),
    })
    await db.createBudget("u1", { name: "Food", amount: 200, currency: "USD", period: "monthly" })
    const real = db.getBudgets.bind(db)
    let release!: () => void
    vi.spyOn(db, "getBudgets").mockImplementation(
      (userId) => new Promise((resolve) => { release = () => resolve(real(userId)) }),
    )

    renderShell()
    // The stat strip, the account tiles and Recent Activity are up while budgets are still out.
    expect(await screen.findByText("Net worth")).toBeInTheDocument()
    expect(screen.getAllByText("Coffee beans").length).toBeGreaterThan(0)
    expect(screen.getByRole("status", { name: "Loading budgets" })).toBeInTheDocument()
    expect(screen.queryByRole("heading", { name: "Budgets" })).not.toBeInTheDocument()

    await act(async () => release())
    expect(await screen.findByRole("heading", { name: "Budgets" })).toBeInTheDocument()
    expect(screen.queryByRole("status", { name: "Loading budgets" })).not.toBeInTheDocument()
  })
})

describe("DashboardShell, budget alerts", () => {
  beforeEach(() => {
    localStorage.clear()
    vi.restoreAllMocks()
    clearMockFinance()
    toast.mockClear()
  })

  it("toasts Budget exceeded for a zero-limit budget with spending, as the card says Over", async () => {
    const db = mockFinance
    const account = await db.createAccount("u1", { name: "Everyday", type: "checking", currency: "USD", balance: 100 })
    await db.createTransaction("u1", {
      accountId: account.id, type: "expense", amount: 20, currency: "USD", description: "Beans", date: new Date(),
    })
    await db.createBudget("u1", { name: "Zero", amount: 0, currency: "USD", period: "monthly" })
    renderShell()
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Budget exceeded", description: '"Zero" has exceeded its limit.' })),
    )
  })
})

describe("DashboardShell, bills past their date", () => {
  beforeEach(() => {
    localStorage.clear()
    vi.restoreAllMocks()
    clearMockFinance()
  })

  it("posts them once, as Recurring does, and shows the new balance and date", async () => {
    const account = await mockFinance.createAccount("u1", { name: "Everyday", type: "checking", currency: "EUR", balance: 1000 })
    const due = subDays(new Date(), 5)
    await mockFinance.createRecurringTransaction("u1", {
      accountId: account.id, type: "expense", amount: 13, currency: "EUR", description: "Phone plan", frequency: "monthly", interval: 1, startDate: due,
    })
    const generate = vi.spyOn(mockFinance, "generateDue")
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 60_000 } } })
    const first = render(<QueryClientProvider client={client}><DashboardShell /></QueryClientProvider>)

    const bills = await screen.findByRole("region", { name: "Upcoming Bills" })
    // The rule list is read again: the bill's next date is a month on.
    await waitFor(() => expect(within(bills).queryByText(/Overdue/)).toBeNull())
    expect(within(bills).getByText(format(addMonths(due, 1), "d MMM"), { exact: false })).toBeInTheDocument()
    await waitFor(() => expect(screen.getAllByText("€987.00").length).toBeGreaterThan(0))
    first.unmount()

    render(<QueryClientProvider client={client}><RecurringShell /></QueryClientProvider>)
    await screen.findByRole("heading", { name: "Recurring Transactions" })
    expect((await screen.findAllByText(format(addMonths(due, 1), "d MMM"), { exact: false })).length).toBeGreaterThan(0)
    expect(generate).toHaveBeenCalledTimes(1)
    expect((await mockFinance.getTransactions("u1")).data).toHaveLength(1)
  })

  it("guards the shared run: a second page mounting while the first posts does not post again", async () => {
    const generate = vi.spyOn(mockFinance, "generateDue")
    renderShell()
    render(<QueryClientProvider client={new QueryClient()}><RecurringShell /></QueryClientProvider>)
    await screen.findByRole("heading", { name: "Dashboard" })
    expect(generate).toHaveBeenCalledTimes(1)
  })
})

describe("DashboardShell, the snapshot and the due bills", () => {
  beforeEach(() => {
    localStorage.clear()
    vi.restoreAllMocks()
    clearMockFinance()
  })

  const billDue = async () => {
    const account = await mockFinance.createAccount("u1", { name: "Everyday", type: "checking", currency: "EUR", balance: 1000 })
    await mockFinance.createRecurringTransaction("u1", {
      accountId: account.id, type: "expense", amount: 13, currency: "EUR", description: "Phone plan", frequency: "monthly", interval: 1, startDate: subDays(new Date(), 5),
    })
  }

  it("waits for the run in progress, so the day's figure counts the bill", async () => {
    await billDue()
    const real = mockFinance.generateDue.bind(mockFinance)
    vi.spyOn(mockFinance, "generateDue").mockImplementation(async (u, d) => {
      await new Promise((r) => setTimeout(r, 300))
      return real(u, d)
    })
    renderShell()
    await waitFor(() => expect(localStorage.getItem(`alter-ego-snapshot-u1-${isoDate(new Date())}`)).toBe("1"))
    expect((await mockFinance.getNetWorthAt("u1", new Date()))?.netWorth).toBe(987)
  })

  it.each([
    ["fails", 0],
    ["never settles, after half a minute", 30_000],
  ])("is still taken when the run %s", async (_, wait) => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    await billDue()
    let fail!: (e: Error) => void
    const run = vi.spyOn(mockFinance, "generateDue").mockImplementation(() => new Promise((_, reject) => (fail = reject)))
    const takeSnapshot = vi.spyOn(mockFinance, "takeSnapshot")
    renderShell()
    await screen.findByText("Net worth")
    await waitFor(() => expect(run).toHaveBeenCalled())
    expect(takeSnapshot).not.toHaveBeenCalled()
    if (wait) await act(() => vi.advanceTimersByTimeAsync(wait))
    else await act(async () => fail(new Error("offline")))
    await waitFor(() => expect(takeSnapshot).toHaveBeenCalledTimes(1))
    // Frees the shared run for the tests after this one.
    await act(async () => fail(new Error("offline")))
    vi.useRealTimers()
  })
})
