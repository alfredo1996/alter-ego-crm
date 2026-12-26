import { getCurrentMonthRange, isoDate } from "@alter-ego/kernel/dates"
import { cleanup, screen, within } from "@testing-library/react"
import { subMonths } from "date-fns"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { plain, showIn } from "../../../__tests__/helpers/language"
import { clearMockFinance, mockFinance } from "../../../adapter-mock"
import { ReportsShell } from "../reports-shell"

let search = ""
vi.mock("@alter-ego/ui/use-toast", () => ({ useToast: () => ({ toast: vi.fn() }), toast: vi.fn() }))
vi.mock("../../../host", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  useAuth: () => ({ user: { id: "u1" } }),
  getBackend: () => ({ db: mockFinance }),
}))
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  useSearchParams: () => new URLSearchParams(search),
  usePathname: () => "/reports",
}))

beforeEach(() => {
  localStorage.clear()
  clearMockFinance()
  search = ""
})
afterEach(cleanup)

describe("Reports figures", () => {
  it("shows today's net worth from the accounts, not from the morning's snapshot", async () => {
    const account = await mockFinance.createAccount("u1", { name: "Everyday", type: "checking", currency: "EUR", balance: 1500 })
    await mockFinance.takeSnapshot("u1")
    await mockFinance.createTransaction("u1", { accountId: account.id, type: "expense", amount: 400, currency: "EUR", description: "Sofa", date: new Date() })
    showIn("en", <ReportsShell />)
    const worth = await screen.findByRole("region", { name: "Net Worth" })
    expect(plain(worth.textContent)).toContain("€1,100.00")
    expect(plain(worth.textContent)).not.toContain("€1,500.00")
  })

  it("shows zero when every account is archived, as the Dashboard does", async () => {
    const account = await mockFinance.createAccount("u1", { name: "Everyday", type: "checking", currency: "EUR", balance: 1500 })
    await mockFinance.takeSnapshot("u1")
    // Emptied and archived after the morning's snapshot.
    await mockFinance.createTransaction("u1", { accountId: account.id, type: "expense", amount: 1500, currency: "EUR", description: "Sofa", date: new Date() })
    await mockFinance.updateAccount("u1", account.id, { isArchived: true })
    showIn("en", <ReportsShell />)
    const worth = await screen.findByRole("region", { name: "Net Worth" })
    expect(plain(worth.textContent)).toContain("€0.00")
    expect(plain(worth.textContent)).not.toContain("€1,500.00")
  })

  it("opens the lists on the account the report is filtered to", async () => {
    const account = await mockFinance.createAccount("u1", { name: "Travel Card", type: "checking", currency: "EUR", balance: 100 })
    await mockFinance.createTransaction("u1", { accountId: account.id, type: "expense", amount: 40, currency: "EUR", description: "Train", date: new Date() })
    search = `accts=${account.id}`
    showIn("en", <ReportsShell />)
    const range = getCurrentMonthRange()
    const rest = `accountId=${account.id}&type=expense&dateFrom=${isoDate(range.from)}&dateTo=${isoDate(range.to)}`
    expect(await screen.findByRole("link", { name: "Open in Transactions" })).toHaveAttribute("href", `/transactions?${rest}`)
    const where = screen.getByRole("region", { name: "Where It Went" })
    expect(within(where).getByRole("link", { name: /Uncategorized/ })).toHaveAttribute("href", `/transactions?uncategorized=true&${rest}`)
  })

  it.each([
    ["the current month", 0, 1],
    ["an earlier month", 1, 0],
  ])("shows Budgets This Period for %s: %i months back, %i card", async (_, back, cards) => {
    await mockFinance.createBudget("u1", { name: "Groceries", amount: 100, currency: "EUR", period: "monthly" })
    const month = subMonths(new Date(), back)
    search = `p=monthly&y=${month.getFullYear()}&m=${month.getMonth() + 1}`
    showIn("en", <ReportsShell />)
    await screen.findByRole("region", { name: "Net Worth" })
    expect(screen.queryAllByRole("region", { name: "Budgets This Period" })).toHaveLength(cards)
    expect(screen.queryAllByRole("link", { name: /^Budgets/ })).toHaveLength(cards)
  })
})
